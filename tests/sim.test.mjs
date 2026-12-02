// The in-house table: does a hand play out by the rules, and does the
// harness on top of it behave — same seed, same result; same strategy on a
// duplicate deal, zero difference; the engine's Spot built the way the app
// builds it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCards } from './.build/poker.mjs';
import {
  bankroll,
  classify,
  MEASURED_RAKE,
  NO_RAKE,
  rakeOf,
  requiredEquityScale,
  limperCallProbability,
  customVillain,
  makeRng,
  makeVillainActor,
  playHand,
  positionsFor,
  postflopStrength,
  preflopRank,
  simulate,
  spotFor,
} from './.build/sim.mjs';

const c = (s) => parseCards(s);
const scripted = (actions) => {
  let i = 0;
  return () => actions[i++] ?? { kind: 'CHECK' };
};
/** A deck that deals the given hole cards (in deal order: left of the button first) then the board. */
function rig(button, holes, board) {
  const n = holes.length;
  const deck = [];
  for (let r = 0; r < 2; r++) for (let k = 1; k <= n; k++) deck.push(holes[(button + k) % n][r]);
  deck.push(...board);
  // Pad with the rest of the deck so runouts never run dry.
  for (let card = 0; card < 52; card++) if (!deck.includes(card)) deck.push(card);
  return deck;
}

// ── Positions and blinds ────────────────────────────────────────────────────

test('six-max positions rotate from the button', () => {
  assert.deepEqual(positionsFor(0, 6), ['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO']);
  assert.deepEqual(positionsFor(3, 6), ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']);
});

test('heads-up the button is the small blind and acts first preflop', () => {
  assert.deepEqual(positionsFor(0, 2), ['BTN', 'BB']);
  const out = playHand({
    stacks: [100, 100],
    names: ['a', 'b'],
    button: 0,
    deck: rig(0, [c('Ah Kh'), c('2c 7d')], c('3s 8s Jc Qd 4h')),
    actors: [scripted([{ kind: 'FOLD' }]), scripted([])],
  });
  assert.equal(out.log[0].seat, 0, 'the button acts first heads-up');
  assert.deepEqual(out.results, [-0.5, 0.5], 'folding the button loses the small blind');
});

test('everybody folds to the big blind, who wins the blinds without a showdown', () => {
  const out = playHand({
    stacks: [100, 100, 100],
    names: ['btn', 'sb', 'bb'],
    button: 0,
    deck: rig(0, [c('Ah Kh'), c('2c 7d'), c('9s 9d')], c('3s 8s Jc Qd 4h')),
    actors: [scripted([{ kind: 'FOLD' }]), scripted([{ kind: 'FOLD' }]), scripted([])],
  });
  assert.equal(out.showdown, false);
  assert.deepEqual(out.results.map((r) => Math.round(r * 100) / 100), [0, -0.5, 0.5]);
  assert.equal(out.streetReached, 'preflop');
});

// ── Betting rules ───────────────────────────────────────────────────────────

test('a raise below the minimum is lifted to the minimum', () => {
  // BTN raises to 3 (a 2bb raise over the 1bb blind); SB tries to re-raise to
  // 4, which is a 1bb raise — less than the last raise of 2 — so it becomes 5.
  const out = playHand({
    stacks: [100, 100, 100],
    names: ['btn', 'sb', 'bb'],
    button: 0,
    deck: rig(0, [c('Ah Kh'), c('Qc Qd'), c('9s 9d')], c('3s 8s Jc 2d 4h')),
    rake: NO_RAKE,
    actors: [scripted([{ kind: 'RAISE', to: 3 }, { kind: 'FOLD' }]), scripted([{ kind: 'RAISE', to: 4 }]), scripted([{ kind: 'FOLD' }])],
  });
  const sbRaise = out.log.find((l) => l.seat === 1 && l.kind === 'RAISE');
  assert.equal(sbRaise.to, 5, 'min re-raise is the last raise size again');
});

test('a short all-in that is not a full raise does not reopen the action', () => {
  // BTN opens to 4 (a 3bb raise); SB (6bb) jams to 6 — a 2bb raise, short of
  // the 3bb minimum, so it does not reopen the betting; BB calls the 6; back
  // on BTN, who already acted against this raise level and may only call.
  const out = playHand({
    stacks: [100, 6, 100],
    names: ['btn', 'sb', 'bb'],
    button: 0,
    deck: rig(0, [c('Ah Kh'), c('Qc Qd'), c('9s 9d')], c('3s 8s Jc 2d 4h')),
    rake: NO_RAKE,
    actors: [
      scripted([{ kind: 'RAISE', to: 4 }, { kind: 'RAISE', to: 30 }, { kind: 'CHECK' }, { kind: 'CHECK' }, { kind: 'CHECK' }]),
      scripted([{ kind: 'ALL-IN' }]),
      scripted([{ kind: 'CALL' }, { kind: 'CHECK' }, { kind: 'CHECK' }, { kind: 'CHECK' }]),
    ],
  });
  const btnPreflop = out.log.filter((l) => l.seat === 0 && l.street === 'preflop').map((l) => l.kind);
  assert.deepEqual(btnPreflop, ['RAISE', 'CALL'], 'the re-raise is not allowed — it is a call');
  assert.equal(out.showdown, true);
  assert.equal(out.results.reduce((a, b) => a + b, 0).toFixed(6), '0.000000', 'chips are conserved');
  assert.deepEqual(out.committed, [6, 6, 6]);
});

test('side pots pay each level to the best hand eligible for it', () => {
  // Button (10bb) has 22 and the board pairs deuces; SB (50bb) has AA; BB (100bb) has KK.
  // Everyone shoves. Main pot 30 to the quads, side pot 80 to the aces, 50 back to the kings.
  const out = playHand({
    stacks: [10, 50, 100],
    names: ['btn', 'sb', 'bb'],
    button: 0,
    deck: rig(0, [c('2c 2d'), c('Ah As'), c('Kh Ks')], c('2h 2s 7c 9d Jh')),
    rake: NO_RAKE,
    actors: [scripted([{ kind: 'ALL-IN' }]), scripted([{ kind: 'ALL-IN' }]), scripted([{ kind: 'ALL-IN' }])],
  });
  assert.deepEqual(out.results.map((r) => Math.round(r * 100) / 100), [20, 30, -50]);
  assert.deepEqual(out.winners, [0, 1]);
  assert.deepEqual(out.committed, [10, 50, 100]);
});

test('a tie splits the pot', () => {
  // Board plays: both hole cards are below a board straight.
  const out = playHand({
    stacks: [100, 100],
    names: ['a', 'b'],
    button: 0,
    deck: rig(0, [c('2c 3d'), c('2h 3s')], c('5c 6d 7h 8s 9c')),
    rake: NO_RAKE,
    actors: [scripted([{ kind: 'CALL' }, { kind: 'CHECK' }, { kind: 'CHECK' }, { kind: 'CHECK' }]), scripted([{ kind: 'CHECK' }, { kind: 'CHECK' }, { kind: 'CHECK' }, { kind: 'CHECK' }])],
  });
  assert.equal(out.showdown, true);
  assert.deepEqual(out.results, [0, 0]);
  assert.equal(out.streetReached, 'river');
});

test('an uncalled bet comes back to the bettor', () => {
  const out = playHand({
    stacks: [100, 100],
    names: ['a', 'b'],
    button: 0,
    deck: rig(0, [c('Ah Kh'), c('2c 7d')], c('3s 8s Jc Qd 4h')),
    actors: [scripted([{ kind: 'RAISE', to: 30 }]), scripted([{ kind: 'FOLD' }])],
  });
  assert.deepEqual(out.results, [1, -1], 'the button wins the big blind and gets its own 30 back');
});

// ── Villains ────────────────────────────────────────────────────────────────

test('preflop ranking runs from aces to seven-deuce', () => {
  assert.equal(preflopRank(c('Ah As')), 0);
  assert.equal(preflopRank(c('3h 2c')), 1);
  assert.ok(preflopRank(c('Ah Kh')) < preflopRank(c('Jh Th')));
});

test('postflop strength buckets made hands sensibly', () => {
  assert.equal(postflopStrength(c('Ah Ad'), c('As 7c 2d')).s, 1, 'trips');
  assert.ok(postflopStrength(c('Ah Kd'), c('As 7c 2d')).s >= 0.7, 'top pair top kicker');
  assert.ok(postflopStrength(c('7h 6d'), c('As 7c 2d')).s < 0.6, 'second pair is not top pair');
  assert.ok(postflopStrength(c('Qh Jh'), c('Th 9h 2d')).strongDraw, 'flush draw + open-ender');
  assert.ok(postflopStrength(c('3h 2c'), c('As Kc 9d')).s < 0.2, 'air');
});

test('a villain that never plays folds every button', () => {
  const nit = customVillain('nit', '0.05/0.1', { vpip: 0, pfr: 0 });
  const out = playHand({
    stacks: [100, 100],
    names: ['hero', 'nit'],
    button: 1,
    deck: rig(1, [c('2c 7d'), c('Ah Kh')], c('3s 8s Jc Qd 4h')),
    actors: [scripted([]), makeVillainActor(nit, makeRng(1))],
  });
  assert.deepEqual(out.results, [0.5, -0.5]);
});

test('a villain that plays everything raises the button', () => {
  const maniac = customVillain('maniac', '0.05/0.1', { vpip: 1, pfr: 1 });
  const out = playHand({
    stacks: [100, 100],
    names: ['hero', 'maniac'],
    button: 1,
    deck: rig(1, [c('2c 7d'), c('3h 8c')], c('3s 8s Jc Qd 4h')),
    actors: [scripted([{ kind: 'FOLD' }]), makeVillainActor(maniac, makeRng(1))],
  });
  assert.equal(out.log[0].kind, 'RAISE');
  assert.ok(out.log[0].to >= 3, 'an open, not a limp');
});

// ── The hero's Spot ─────────────────────────────────────────────────────────

test('the Spot handed to the engine matches how the app derives it', () => {
  let captured = null;
  const cfg = { style: 'balanced', simIterations: 500 };
  const hero = (hand, seat) => {
    captured = spotFor(hand, seat, cfg, 7);
    return { kind: 'FOLD' };
  };
  // Three-handed, hero in the big blind, button opens to 3, small blind folds.
  playHand({
    stacks: [100, 100, 100],
    names: ['btn', 'sb', 'hero'],
    button: 0,
    deck: rig(0, [c('Ah Kh'), c('2c 7d'), c('Qs Jd')], c('3s 8s Jc Qd 4h')),
    actors: [scripted([{ kind: 'RAISE', to: 3 }]), scripted([{ kind: 'FOLD' }]), hero],
  });
  assert.ok(captured);
  assert.equal(captured.position, 'BB');
  assert.equal(captured.toCallBB, 2, 'the blind is already in');
  assert.equal(captured.potBB, 4.5, 'pot includes the raise and both blinds');
  assert.equal(captured.villains, 1, 'the small blind has folded');
  assert.equal(captured.villainPosition, 'BTN');
  assert.equal(captured.facingPreflopRaise, true);
  assert.equal(captured.facingThreeBet, false);
  assert.equal(captured.villainWasAggressor, true);
  assert.equal(captured.committedBB, 0, 'the blind does not count as voluntary');
  assert.equal(captured.heroStackBB, 99);
  assert.equal(captured.seats, 3);
});

// ── The harness ─────────────────────────────────────────────────────────────

test('the same seed plays the same hands', () => {
  const cfg = { hands: 40, seats: 6, stake: '0.01/0.02', hero: { style: 'balanced', simIterations: 400 }, buyInBB: 100, seed: 3 };
  const a = simulate(cfg);
  const b = simulate(cfg);
  assert.equal(a.stats.netBB, b.stats.netBB);
  assert.deepEqual(a.hands.map((h) => h.result), b.hands.map((h) => h.result));
});

test('a strategy against itself on duplicate deals is a dead heat', () => {
  const hero = { style: 'balanced', simIterations: 400 };
  const r = simulate({ hands: 40, seats: 6, stake: '0.01/0.02', hero, heroB: { ...hero }, buyInBB: 100, seed: 5 });
  assert.equal(r.duplicate.diffBB100, 0);
  assert.equal(r.duplicate.ties, 40);
});

test('the hand classifier matches the fleet report', () => {
  const d = (street, action) => ({ street, action });
  assert.equal(classify([d('preflop', 'FOLD')]), 'pf: fold only / BB check');
  assert.equal(classify([d('preflop', 'RAISE'), d('preflop', 'FOLD')]), 'pf: raised then folded');
  assert.equal(classify([d('preflop', 'RAISE')]), 'pf: raised, took it down');
  assert.equal(classify([d('preflop', 'RAISE'), d('flop', 'CHECK'), d('flop', 'FOLD')]), 'PFR: postflop passive, folded');
  assert.equal(classify([d('preflop', 'CALL'), d('flop', 'BET'), d('turn', 'BET')]), 'caller: postflop aggressed, not folded');
});

test('the bankroll bootstrap ruins a loser and never a winner', () => {
  const winner = bankroll({ results: [1, 2, 0.5], bankrollBB: 500, sessions: 20, handsPerSession: 100, buyInBB: 100, stopLossBB: 0, stopWinBB: 0, paths: 50, seed: 1 });
  assert.equal(winner.ruin, 0);
  assert.ok(winner.p5 > 500);
  const loser = bankroll({ results: [-1, -2, -0.5], bankrollBB: 300, sessions: 20, handsPerSession: 100, buyInBB: 100, stopLossBB: 0, stopWinBB: 0, paths: 50, seed: 1 });
  assert.equal(loser.ruin, 1);
  const stopped = bankroll({ results: [-1], bankrollBB: 1000, sessions: 3, handsPerSession: 100, buyInBB: 100, stopLossBB: 20, stopWinBB: 0, paths: 10, seed: 1 });
  assert.equal(stopped.meanSessionHands, 20, 'the stop-loss ends the session');
});

// ── The house's cut ───────────────────────────────────────────────────────
//
// The simulated table awarded the whole pot until 2026-09-13. That flattered
// every absolute winrate it produced, but the serious consequence was that it
// made the simulator unable to evaluate any rake-aware change: a hero that
// correctly declines a marginal call because the pot will be taxed simply
// loses EV in a model where the pot is not taxed, so the right change would
// have measured as a regression.

test('no flop, no drop', () => {
  assert.equal(rakeOf(40, false), 0, 'a pot that never saw a flop is not raked');
  assert.ok(rakeOf(40, true) > 0);
});

test('the rake is a percentage, capped', () => {
  assert.equal(rakeOf(100, true, { percent: 0.07, capBB: 30, noFlopNoDrop: true }).toFixed(2), '7.00');
  assert.equal(rakeOf(1000, true, { percent: 0.07, capBB: 30, noFlopNoDrop: true }), 30, 'the cap binds');
  assert.equal(rakeOf(40, true, NO_RAKE), 0, 'and it can be switched off entirely');
});

test('a raked hand loses exactly the rake from the table', () => {
  // The property the real-export estimator relies on: the sum of every seat's
  // result is minus the rake, because the drop is the money that left.
  const out = playHand({
    stacks: [100, 100],
    names: ['a', 'b'],
    button: 0,
    deck: rig(0, [c('Ah As'), c('Kh Ks')], c('2c 7d 9h Jc 3s')),
    actors: [
      scripted([{ kind: 'RAISE', to: 4 }, { kind: 'BET', to: 6 }, { kind: 'CHECK' }, { kind: 'CHECK' }]),
      scripted([{ kind: 'CALL' }, { kind: 'CALL' }, { kind: 'CHECK' }, { kind: 'CHECK' }]),
    ],
  });
  const sum = out.results.reduce((a, b) => a + b, 0);
  assert.ok(out.rakeBB > 0, 'a hand that saw a flop was raked');
  assert.equal(sum.toFixed(6), (-out.rakeBB).toFixed(6), 'the table is down exactly the rake');
});

test('an uncalled bet is not raked', () => {
  // Betting into a table that folds must not be taxed — no cardroom does it,
  // and doing so would charge hero for aggression that won nothing extra.
  const out = playHand({
    stacks: [100, 100],
    names: ['a', 'b'],
    button: 0,
    deck: rig(0, [c('Ah As'), c('Kh Ks')], c('2c 7d 9h Jc 3s')),
    actors: [
      scripted([{ kind: 'RAISE', to: 4 }, { kind: 'BET', to: 40 }]),
      scripted([{ kind: 'CALL' }, { kind: 'FOLD' }]),
    ],
  });
  // The pot was 8 when the flop came; the 40 went in uncalled and came back.
  assert.ok(out.rakeBB <= 8 * 0.07 + 1e-9, `only the contested 8bb is rakeable, took ${out.rakeBB}`);
});

test('rake-aware pricing makes a call need more equity, never less', () => {
  assert.equal(requiredEquityScale(10, 5, NO_RAKE), 1, 'no rake, no correction');
  const s = requiredEquityScale(10, 5);
  assert.ok(s > 1 && s < 1.2, `a modest correction, got ${s}`);
});

// ── The limper's price ────────────────────────────────────────────────────
//
// `rng() < 0.85` regardless of the raise size, with the sizeFactor computed
// directly above it applied to everyone except the limpers. Forcing isolation
// raises at 3.8 / 6.7 / 9.2bb produced fold rates of 21% / 21% / 21%, so the
// simulator could not evaluate isolation sizing at all — which is the single
// biggest strategy candidate the 2026-09-13 swarm produced.

test('the limper call curve passes through its measured anchors', () => {
  assert.equal((100 * limperCallProbability(3.5)).toFixed(0), '81', '19% fold to a 3.5bb iso');
  assert.equal((100 * limperCallProbability(6.5)).toFixed(0), '44', '56% fold to a 6.5bb iso');
});

test('a bigger isolation raise always folds out more limpers', () => {
  let prev = 1;
  for (const size of [2, 3, 3.5, 4, 5, 6, 7, 8, 10]) {
    const p = limperCallProbability(size);
    assert.ok(p < prev, `call rate must fall as the raise grows (${size}bb gave ${p} after ${prev})`);
    prev = p;
  }
});

test('the curve stays a probability at absurd sizes', () => {
  assert.ok(limperCallProbability(200) >= 0 && limperCallProbability(200) < 0.01);
  assert.ok(limperCallProbability(0.5) > 0.9 && limperCallProbability(0.5) <= 1);
});

// ── The default hero is the one the app ships ────────────────────────────────
//
// Until 2026-12-01 `simulate` handed every hero the table's rake to price and a
// perfect read of every opponent. The app does neither by default, so every
// comparison was between two bots nobody runs (−7.4 ±5.1 bb/100 apart on
// paired deals). Both are now an explicit opt-in per hero.

test('the default hero prices no rake and has no reads; each is an opt-in', () => {
  const base = { style: 'balanced', simIterations: 300 };
  const run = (hero, heroB) => simulate({ hands: 200, seats: 6, stake: '0.01/0.02', hero, heroB, buyInBB: 100, seed: 9 });

  // Same deals, same seed. A default hero must match the explicit "blind, no
  // reads" one hand for hand, and opting in to the rake must play differently.
  const dflt = run({ ...base }, { ...base, rakeAware: false, useReads: false });
  assert.equal(dflt.duplicate.ties, 200, 'the default IS rake-blind with reads off');

  const aware = run({ ...base }, { ...base, rakeAware: true });
  assert.ok(aware.duplicate.ties < 200, 'a rake-aware hero is a different bot from the default one');

  // rakeAware prices exactly the rule the table charges.
  const explicit = run({ ...base, rakeAware: true }, { ...base, rake: MEASURED_RAKE });
  assert.equal(explicit.duplicate.ties, 200);
});
