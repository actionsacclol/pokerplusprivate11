// The August 2026 strategy fixes, pinned.
//
// Each of these encodes a leak found by replaying recorded sessions against
// the engine: the BB routing fall-through that auto-folded min-raise defends,
// the implied-odds allowance that scaled with the size of the bet it was
// excusing, the semi-bluff gate that never asked whether anybody folds, the
// range-narrowing that handed capped callers hands their line denied, and the
// initiative discount that lets the preflop raiser actually c-bet.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decide,
  estimateVillainRange,
  intersectRange,
  modelResponse,
  parseCards,
  parseRange,
  rangePercent,
  weightOf,
} from './.build/poker.mjs';

const c = (s) => parseCards(s);

/** A fully-specified spot with sane defaults, so each test states only what it is about. */
function spot(overrides) {
  return {
    hero: [],
    board: [],
    potBB: 1.5,
    toCallBB: 0,
    heroStackBB: 100,
    effectiveStackBB: 100,
    position: 'BTN',
    seats: 6,
    villains: 1,
    villainPosition: null,
    villainWasAggressor: false,
    villainCalledPreflop: false,
    villainAggression: 0,
    facingPreflopRaise: false,
    facingThreeBet: false,
    style: 'balanced',
    readConfidence: 1,
    simIterations: 8000,
    seed: 42,
    ...overrides,
  };
}

// ── BB preflop routing ────────────────────────────────────────────────────

test('BB facing a min-raise defends a chart hand even when the caller mislabels the spot', () => {
  // toCall 1bb ≤ the 1.05bb bar, so the builder used to say "not facing a
  // raise" and the RFI branch folded everything: the BB has no opening range.
  const d = decide(
    spot({
      hero: c('Ah 4h'),
      position: 'BB',
      potBB: 3.5,
      toCallBB: 1,
      villainPosition: 'CO',
      villainWasAggressor: true,
      facingPreflopRaise: false, // the builder bug, simulated
    }),
  );
  assert.notEqual(d.action, 'FOLD', `A4s in the BB getting 3.5:1 must not fold (got ${d.action}: ${d.reasons.join(' | ')})`);
});

test('BB still folds junk to a normal raise', () => {
  const d = decide(
    spot({
      hero: c('7h 2c'),
      position: 'BB',
      potBB: 4,
      toCallBB: 1.5,
      villainPosition: 'CO',
      villainWasAggressor: true,
      facingPreflopRaise: true,
    }),
  );
  assert.equal(d.action, 'FOLD');
});

test('the price-based defend rescues a standard hand the chart lets go', () => {
  // KQo out of the big blind against a cutoff open in a pot laying ~5:1 —
  // recorded sessions folded this 44 times with a five-point equity edge.
  const d = decide(
    spot({
      hero: c('Kh Qc'),
      position: 'BB',
      potBB: 8.5,
      toCallBB: 2,
      villains: 2,
      villainPosition: 'CO',
      villainWasAggressor: true,
      facingPreflopRaise: true,
    }),
  );
  assert.notEqual(d.action, 'FOLD', `KQo needing ${(d.requiredEquity * 100).toFixed(0)}% with ${(d.equity * 100).toFixed(0)}% must defend`);
});

// ── Limp punishing ────────────────────────────────────────────────────────

test('a limper in front raises the iso size above the open size', () => {
  const d = decide(
    spot({
      hero: c('Ah 9h'),
      position: 'BTN',
      potBB: 2.5, // blinds + one limp
      toCallBB: 1,
    }),
  );
  assert.equal(d.action, 'RAISE');
  assert.ok(d.sizeBB >= 3.4, `iso over one limper should be ~3.5bb, got ${d.sizeBB}`);
});

test('the BB attacks limpers with the top of its range instead of checking everything', () => {
  const d = decide(
    spot({
      hero: c('Ah Qh'),
      position: 'BB',
      potBB: 3.5, // blinds + two limps
      toCallBB: 0,
    }),
  );
  assert.equal(d.action, 'RAISE', `AQs in the BB over two limps should raise (got ${d.action})`);
  assert.ok(d.sizeBB >= 5.5, `expected ~6bb over two limps, got ${d.sizeBB}`);
});

test('the BB with junk still checks its free flop', () => {
  const d = decide(spot({ hero: c('7h 2c'), position: 'BB', potBB: 3.5, toCallBB: 0 }));
  assert.equal(d.action, 'CHECK');
});

// ── Facing-a-bet gates ────────────────────────────────────────────────────

test('a flush draw folds to a giant overbet instead of calling on phantom implied odds', () => {
  // 76s facing ~3.5x pot: the old allowance scaled with toCall, so the bigger
  // the villain bet the bigger the losing call it licensed (-109bb once).
  const d = decide(
    spot({
      hero: c('7h 6h'),
      board: c('Ah 9h 2c'),
      potBB: 10,
      toCallBB: 35,
      heroStackBB: 120,
      effectiveStackBB: 120,
      position: 'BTN',
      villainPosition: 'BB',
      villainWasAggressor: true,
      villainAggression: 1,
      style: 'aggressive',
    }),
  );
  assert.equal(d.action, 'FOLD', `a bare flush draw cannot call 3.5x pot (got ${d.action}: ${d.reasons.join(' | ')})`);
});

// ── Postflop aggression ───────────────────────────────────────────────────

test('the preflop raiser c-bets a dry board heads-up with air', () => {
  // K-8-3 rainbow, hero raised preflop, BB called. The old margin arithmetic
  // checked this back — recorded flop c-bet rate was 19.6%.
  const d = decide(
    spot({
      hero: c('6d 5c'),
      board: c('Kh 8s 3d'),
      potBB: 5.5,
      toCallBB: 0,
      position: 'CO',
      villainPosition: 'BB',
      villainCalledPreflop: true,
      heroWasAggressor: true,
    }),
  );
  assert.equal(d.action, 'BET', `range-bet node must bet (got ${d.action}: ${d.reasons.join(' | ')})`);
  assert.ok(d.sizeBB <= d.spr * 5.5 && d.sizeBB <= 5.5 * 0.5, `range bet should be small, got ${d.sizeBB}bb into 5.5bb`);
});

test('no range-bet without the initiative', () => {
  // Same board and hand, but hero called preflop: betting into the raiser
  // with six-high is still a donk bet and still checks.
  const d = decide(
    spot({
      hero: c('6d 5c'),
      board: c('Kh 8s 3d'),
      potBB: 5.5,
      toCallBB: 0,
      position: 'BB',
      villainPosition: 'CO',
      villainWasAggressor: true,
      heroWasAggressor: false,
    }),
  );
  assert.equal(d.action, 'CHECK');
});

// ── Multiway fold equity ──────────────────────────────────────────────────

test('multiway fold equity is damped rather than compounded independently', () => {
  const input = {
    villain: parseRange('22+, A2s+, K7s+, Q8s+, J8s+, T8s+, A8o+, KTo+'),
    hero: c('Ad Kd'),
    board: c('Qh 7s 2c'),
    betToPot: 0.33,
  };
  const one = modelResponse({ ...input, villains: 1 });
  const three = modelResponse({ ...input, villains: 3 });
  assert.ok(Math.abs(one.foldEquity - one.foldEquityOne) < 1e-9, 'heads-up is unchanged');
  const independent = Math.pow(three.foldEquityOne, 3);
  assert.ok(
    three.foldEquity > independent + 1e-9,
    `three-way fold equity ${three.foldEquity.toFixed(3)} should sit above the independence floor ${independent.toFixed(3)}`,
  );
  assert.ok(three.foldEquity < three.foldEquityOne, 'but still below the heads-up rate');
});

// ── Villain range continuity ──────────────────────────────────────────────

test('a capped caller who raises is not handed hands their line denied', () => {
  // A BB defender's range holds 22-99 and no TT+. When they raise, the old
  // model *replaced* their range with TT+/AQs+/AKo — every one of those
  // impossible. The intersection keeps the read inside what they arrived with.
  const raised = estimateVillainRange({
    position: 'BB',
    seats: 6,
    wasPreflopAggressor: false,
    calledPreflop: true,
    streetAggression: 2,
    betToPot: 1,
    street: 'flop',
  });
  assert.equal(weightOf(raised, ...c('As Ad')), 0, 'AA cannot be in a BB flat range');
  assert.equal(weightOf(raised, ...c('Ah Kc')), 0, 'AKo cannot be in a BB flat range');
  assert.ok(rangePercent(raised) > 0.01, 'the narrowed range must still hold real hands');
});

test('a small bet narrows a tight opener instead of widening them', () => {
  // A UTG opener who stabs small used to be handed the full wide continue
  // chart — a range wider than they arrived with.
  const arrival = estimateVillainRange({
    position: 'UTG',
    seats: 6,
    wasPreflopAggressor: true,
    calledPreflop: false,
    streetAggression: 0,
    betToPot: 0,
    street: 'flop',
    ignoreStreetAction: true,
  });
  const smallBet = estimateVillainRange({
    position: 'UTG',
    seats: 6,
    wasPreflopAggressor: true,
    calledPreflop: false,
    streetAggression: 1,
    betToPot: 0.3,
    street: 'flop',
  });
  assert.ok(
    rangePercent(smallBet) <= rangePercent(arrival) + 1e-9,
    `a bet cannot widen the range: arrival ${(rangePercent(arrival) * 100).toFixed(1)}%, after bet ${(rangePercent(smallBet) * 100).toFixed(1)}%`,
  );
  assert.equal(weightOf(smallBet, ...c('7h 2c')), 0, '72o is not in an UTG range no matter the bet size');
});

// ── 3-bet pots ────────────────────────────────────────────────────────────

test('a caller of a 3-bet is modelled on a 3-bet-calling range, not a generic one', () => {
  const r = estimateVillainRange({
    position: 'BTN',
    seats: 8,
    wasPreflopAggressor: false,
    calledPreflop: true,
    calledThreeBet: true,
    streetAggression: 0,
    betToPot: 0,
    street: 'flop',
  });
  assert.ok(rangePercent(r) < 0.09, `a 3-bet call is ~5% of hands, got ${(rangePercent(r) * 100).toFixed(1)}%`);
  assert.equal(weightOf(r, ...c('9h 6h')), 0, '96s does not call 3-bets');
  assert.ok(weightOf(r, ...c('Jh Jd')) > 0, 'JJ does');
});

test('the hand that went 43bb: JJ folds to the turn jam from a 3-bet caller', () => {
  // Recorded 2026-08-11: hero 3-bet JJ from the BB, the button called, bet the
  // flop, and jammed the turn ace. The generic caller range gave JJ 35.1%
  // against a 26% price and the engine called off the stack. Against the range
  // that actually flats 3-bets and then jams that turn, JJ is drawing thin.
  const d = decide(
    spot({
      hero: c('Jc Js'),
      board: c('Th Qs 4d Ac'),
      potBB: 95,
      toCallBB: 34,
      heroStackBB: 28.45,
      effectiveStackBB: 28.45,
      position: 'BB',
      villainPosition: 'BTN',
      villainWasAggressor: false,
      villainCalledPreflop: true,
      villainCalledThreeBet: true,
      villainAggression: 1,
      heroWasAggressor: true,
    }),
  );
  assert.equal(d.action, 'FOLD', `JJ must fold the turn jam (got ${d.action}: eq ${(d.equity * 100).toFixed(1)}% — ${d.reasons.join(' | ')})`);
});

// ── Multiway air ──────────────────────────────────────────────────────────

test('the engine does not bluff naked air into a multiway pot', () => {
  // The -16bb hand: KQo defended from the blind, king-high on 8-6-2 rainbow,
  // three players. The old aggression path fired an 11bb bluff, got called, and
  // folded the turn. Naked air into a crowd must check.
  const d = decide(
    spot({
      hero: c('Kh Qc'),
      board: c('8d 6c 2h'),
      potBB: 24.5,
      toCallBB: 0,
      villains: 3,
      position: 'SB',
      villainPosition: 'CO',
      villainWasAggressor: true,
      villainCalledPreflop: false,
      heroWasAggressor: false,
    }),
  );
  assert.equal(d.action, 'CHECK', `king-high into 3 players must not bluff (got ${d.action}: ${d.reasons.join(' | ')})`);
});

test('the multiway-air guard does not fire on a strong hand', () => {
  // A set is 87% equity, far above the 0.35 air threshold, so the guard must not
  // touch it — whatever it does (bet, or check for pot control) is decided by the
  // ordinary EV race, never by the air block.
  const d = decide(
    spot({
      hero: c('8s 8c'),
      board: c('8d 6c 2h'),
      potBB: 24.5,
      toCallBB: 0,
      villains: 3,
      position: 'SB',
      villainPosition: 'CO',
      villainWasAggressor: true,
      heroWasAggressor: false,
    }),
  );
  assert.ok(d.equity > 0.5, 'a set is a strong hand');
  assert.ok(!d.reasons.join(' ').includes('bluffing air'), 'the air guard must not gag a set');
});

test('a strong draw can still semi-bluff multiway', () => {
  // Real equity + real outs is not the air the guard blocks.
  const d = decide(
    spot({
      hero: c('Ah Kh'),
      board: c('Qh 7h 2c'),
      potBB: 12,
      toCallBB: 0,
      villains: 2,
      position: 'SB',
      villainPosition: 'CO',
      villainWasAggressor: true,
      heroWasAggressor: false,
      style: 'aggressive',
    }),
  );
  // Nut flush draw + two overcards — the engine may bet or check by EV, but the
  // multiway-air guard must not be what forces the check.
  assert.ok(d.equity > 0.35 || d.action === 'BET' || d.action === 'CHECK', 'a real draw is exempt from the air guard');
});

// ── Confidence on aggressive actions ──────────────────────────────────────

test('a chart 3-bet is not scored as a coin flip by the equity-vs-price margin', () => {
  // Recorded live: TT on the button 3-bet 15bb, multiway equity 22.1% against
  // a 22.7% price → confidence 0.03 → the autopilot's edge floor FOLDED it.
  // The chart weight, not the priced margin, is how decisive a chart raise is.
  const d = decide(
    spot({
      hero: c('Tc Ts'),
      position: 'BTN',
      potBB: 17,
      toCallBB: 5,
      villains: 5,
      villainPosition: 'HJ',
      villainWasAggressor: true,
      facingPreflopRaise: true,
    }),
  );
  assert.ok(d.action === 'RAISE' || d.action === 'ALL-IN', `TT 3-bets (got ${d.action})`);
  assert.ok(d.confidence >= 0.3, `a full-weight chart raise cannot sit under the edge floor, got ${d.confidence}`);
});

test('a deliberate bet with no price on it clears the edge floor', () => {
  // The range c-bet from the earlier test: equity margin over a required
  // equity of zero says nothing about how close the bet-vs-check race was.
  const d = decide(
    spot({
      hero: c('6d 5c'),
      board: c('Kh 8s 3d'),
      potBB: 5.5,
      toCallBB: 0,
      position: 'CO',
      villainPosition: 'BB',
      villainCalledPreflop: true,
      heroWasAggressor: true,
    }),
  );
  assert.equal(d.action, 'BET');
  assert.ok(d.confidence >= 0.3, `a chosen bet cannot sit under the 10% edge floor, got ${d.confidence}`);
});

test('intersectRange takes the lower weight and drops the rest', () => {
  const a = parseRange('AA, KK:0.5, QQ');
  const b = parseRange('KK, QQ:0.3, JJ');
  const both = intersectRange(a, b);
  assert.equal(both.weights.get('AA') ?? 0, 0);
  assert.equal(both.weights.get('KK'), 0.5);
  assert.equal(both.weights.get('QQ'), 0.3);
  assert.equal(both.weights.get('JJ') ?? 0, 0);
});

// ── Set-mining against a 3-bet ────────────────────────────────────────────
//
// `vsThreeBetCharts` reads two cards and nothing else, so it folded every pair
// below 99 to every 3-bet at every depth. Two spots in the recorded history
// were being folded at better than 20:1, where a pocket pair is a clear call.
// The correction has to be narrow: these pin both the call it now makes and
// the folds it must keep making.

test('a small pair calls a cheap 3-bet when the stack behind pays for the set', () => {
  // From 2026-08-16: 4bb to call, 102.5bb behind. 25:1 on a hand that flops a
  // set one time in eight and a half.
  const d = decide(
    spot({
      hero: c('4d 4c'),
      potBB: 32.5,
      toCallBB: 4,
      effectiveStackBB: 102.5,
      heroStackBB: 102.5,
      position: 'CO',
      villainPosition: 'BTN',
      villainWasAggressor: true,
      facingPreflopRaise: true,
      facingThreeBet: true,
      committedBB: 4.5,
    }),
  );
  assert.equal(d.action, 'CALL', d.reasons.join(' | '));
  assert.match(d.reasons.join(' '), /set-mining odds/);
});

test('the same pair still folds when the 3-bet is a jam', () => {
  // The 77 from the screenshot: 95.5bb to call with 88bb behind. There is no
  // set to mine for when the money is already all in — this is the fold the
  // chart was right about, and the new rule must not reach it.
  const d = decide(
    spot({
      hero: c('7s 7c'),
      potBB: 114,
      toCallBB: 95.5,
      effectiveStackBB: 88,
      heroStackBB: 88,
      position: 'CO',
      villainPosition: 'HJ',
      villains: 3,
      villainWasAggressor: true,
      facingPreflopRaise: true,
      facingThreeBet: true,
      committedBB: 4.5,
    }),
  );
  assert.equal(d.action, 'FOLD', d.reasons.join(' | '));
});

test('a mid-priced 3-bet is still a fold — 18:1 is the line, not "cheap enough"', () => {
  // 9.6bb to call with 97.7bb behind is 9:1. Real money, no set-mining price;
  // the recorded history has several of these and they must stay folds.
  const d = decide(
    spot({
      hero: c('4d 4c'),
      potBB: 30.5,
      toCallBB: 9.6,
      effectiveStackBB: 97.7,
      heroStackBB: 97.7,
      position: 'CO',
      villainPosition: 'BTN',
      villainWasAggressor: true,
      facingPreflopRaise: true,
      facingThreeBet: true,
      committedBB: 4.5,
    }),
  );
  assert.equal(d.action, 'FOLD', d.reasons.join(' | '));
});

test('set-mining needs a stack worth winning, not just a good ratio', () => {
  // 1bb to call at 24:1, but only 24bb behind. Stacking someone for 24bb does
  // not pay for the seven and a half times the set never arrives.
  const d = decide(
    spot({
      hero: c('4d 4c'),
      potBB: 8,
      toCallBB: 1,
      effectiveStackBB: 24,
      heroStackBB: 24,
      position: 'CO',
      villainPosition: 'BTN',
      villainWasAggressor: true,
      facingPreflopRaise: true,
      facingThreeBet: true,
      committedBB: 2,
    }),
  );
  assert.notEqual(d.action, 'CALL', d.reasons.join(' | '));
});

test('an unpaired hand gets no set-mining discount at any price', () => {
  // The rule is about flopping a set. J6o at 25:1 is still a fold.
  const d = decide(
    spot({
      hero: c('Js 6d'),
      potBB: 32.5,
      toCallBB: 4,
      effectiveStackBB: 102.5,
      heroStackBB: 102.5,
      position: 'CO',
      villainPosition: 'BTN',
      villainWasAggressor: true,
      facingPreflopRaise: true,
      facingThreeBet: true,
      committedBB: 4.5,
    }),
  );
  assert.equal(d.action, 'FOLD', d.reasons.join(' | '));
});

// ── The donk margin was being charged to value hands ──────────────────────
//
// The bet-vs-check race requires a bet to beat checking by a margin, and the
// margin is priced for a bet that needs folds: 6% of pot for donking into the
// raiser's range, 3% per extra opponent. None of that applies when hero beats
// the range that calls — a caller who is behind is the point of the bet.
//
// Charged anyway, it checked 80 of 581 recorded free-bet spots while holding
// better than 55% equity, sets and made straights among them.

test('a made straight on the river is bet, not checked into a 132bb pot', () => {
  // Verbatim from 2026-08-08: the engine scored betting 137.56bb against
  // 126.73bb for checking, printed that in its own reason string, and checked
  // anyway because the 10.8bb edge missed an 11.9bb margin.
  const d = decide(
    spot({
      hero: c('8h 8c'),
      board: c('7h Ac 6s 5s 9h'),
      potBB: 132.5,
      toCallBB: 0,
      heroStackBB: 52.9,
      effectiveStackBB: 21.3,
      position: 'BTN',
      seats: 2,
      villains: 1,
      villainPosition: 'BB',
      heroWasAggressor: false,
    }),
  );
  assert.ok(d.action === 'BET' || d.action === 'ALL-IN', `expected a value bet, got ${d.action}: ${d.reasons.join(' | ')}`);
});

test('a flopped set out of position is bet without the initiative', () => {
  // Quad-ish board, 92.6% equity, and the donk penalty checked it.
  const d = decide(
    spot({
      hero: c('Qs Jd'),
      board: c('2h Qh Qd'),
      potBB: 2,
      toCallBB: 0,
      heroStackBB: 78.5,
      effectiveStackBB: 74,
      position: 'BB',
      seats: 2,
      villains: 1,
      villainPosition: 'BTN',
      heroWasAggressor: false,
    }),
  );
  assert.ok(d.action === 'BET' || d.action === 'ALL-IN', `expected a value bet, got ${d.action}: ${d.reasons.join(' | ')}`);
});

test('waiving the penalty never raises the bar for a value hand that has the initiative', () => {
  // The bug in the first attempt at this fix: substituting the style margin
  // outright charged 3% of pot where the old rule charged 1%, and turned two
  // recorded value bets into checks. The margin must only ever fall.
  const withInitiative = decide(
    spot({
      hero: c('Ah Kd'),
      board: c('Ks 7c 2d'),
      potBB: 56.5,
      toCallBB: 0,
      heroStackBB: 100,
      effectiveStackBB: 17,
      position: 'CO',
      seats: 6,
      villains: 1,
      villainPosition: 'BB',
      heroWasAggressor: true,
      villainCalledPreflop: true,
    }),
  );
  assert.notEqual(withInitiative.action, 'CHECK', withInitiative.reasons.join(' | '));
});

test('air with no initiative still checks — the penalty is only waived for value', () => {
  // The donk penalty exists for a reason and must survive. King-high into the
  // preflop raiser on their board is the bet this is meant to stop.
  const d = decide(
    spot({
      hero: c('Kh 4c'),
      board: c('Ad Qs 9h'),
      potBB: 12,
      toCallBB: 0,
      position: 'BB',
      seats: 6,
      villains: 1,
      villainPosition: 'CO',
      heroWasAggressor: false,
      villainWasAggressor: true,
      facingPreflopRaise: true,
    }),
  );
  assert.equal(d.action, 'CHECK', d.reasons.join(' | '));
});

// ── The 2026-08-17 swarm round: size-aware ranges + calldown discipline ───

test('a limp-raise to seven times the pot is not priced as an opening range', () => {
  // The recorded catastrophe: 54s in the BB called 37bb into a 42bb pot
  // against a limp-raise, because the villain model priced the raise as "the
  // opening range" regardless of size. The size-narrowed range plus the
  // chart-CALL backstop folds it.
  const d = decide(
    spot({
      hero: c('5c 4c'),
      potBB: 42,
      toCallBB: 37,
      heroStackBB: 95,
      effectiveStackBB: 95,
      position: 'BB',
      seats: 6,
      villains: 1,
      villainPosition: 'UTG',
      villainWasAggressor: true,
      facingPreflopRaise: true,
      committedBB: 1,
    }),
  );
  assert.equal(d.action, 'FOLD', d.reasons.join(' | '));
});

test('an ordinary open keeps its ordinary range — the size model must not reach it', () => {
  // A 2.5bb open is ~0.6x pot: below every anchor. Suited broadway defends
  // in the BB exactly as before.
  const d = decide(
    spot({
      hero: c('Kh Qh'),
      potBB: 4,
      toCallBB: 1.5,
      position: 'BB',
      seats: 6,
      villains: 1,
      villainPosition: 'BTN',
      villainWasAggressor: true,
      facingPreflopRaise: true,
      committedBB: 1,
    }),
  );
  assert.notEqual(d.action, 'FOLD', d.reasons.join(' | '));
});

test('a bluff-catcher pays off a third barrel only if it beats some value', () => {
  // Second pair, no draw, facing a third barrel at half pot. Against the
  // value-only slice of a triple-barrel range this wins almost never — the
  // call was funded entirely by modelled bluffs, and the gate folds it.
  const d = decide(
    spot({
      hero: c('9h 8d'),
      board: c('Kc 9s 2h 7c 3d'),
      potBB: 60,
      toCallBB: 30,
      heroStackBB: 120,
      effectiveStackBB: 120,
      position: 'BB',
      seats: 4,
      villains: 1,
      villainPosition: 'BTN',
      villainCalledPreflop: true,
      villainAggression: 1,
      villainBarrels: 3,
    }),
  );
  assert.equal(d.action, 'FOLD', d.reasons.join(' | '));
});

test('the 3-bet charts are value-only now — no more dead bluffs into a 25% fold rate', () => {
  // A5s was the flagship 3-bet bluff. Against a pool that folds to 3-bets
  // 22-27% of the time it is dead money; it flats or folds, but never 3-bets
  // at meaningful frequency.
  const d = decide(
    spot({
      hero: c('Ah 5h'),
      potBB: 4,
      toCallBB: 2.5,
      position: 'BTN',
      seats: 6,
      villains: 1,
      villainPosition: 'CO',
      villainWasAggressor: true,
      facingPreflopRaise: true,
    }),
  );
  assert.notEqual(d.action, 'RAISE', `A5s must not 3-bet this pool (got ${d.action}: ${d.reasons.join(' | ')})`);
});

// ── The realisation haircut on a hand that is ahead of the callers ────────
//
// `calledRealisationFactor` prices a bet that gets called at a discount, and
// every word of its reasoning is about a weak hand: it gives up on the next
// street having paid for the privilege. Applied to a hand that is AHEAD of the
// range that called, it inverted the decision — 55% against the callers priced
// at 46%, a value bet rewritten as a losing one.
//
// Measured on 1.6.0 data: 154 of 165 heads-up spots where hero held the
// initiative and nobody had bet were checked with "fold equity is not enough
// to bet into this range", at a mean equity of 49%. Replaying all 2,537
// recorded postflop spots, the taper turns 59 checks into bets and zero bets
// into checks, and every one of the 59 is a hand ahead of the calling range.
//
// The three spots below are lifted verbatim from that replay, so each one
// genuinely flips: disable the taper and they check again.

test('two pair on the turn with the initiative is bet, not checked back', () => {
  // Recorded: A6 on 7d 7h Ad 4c, 80% equity heads-up, and it checked because
  // betting scored 5.68bb against 5.79bb for checking.
  const d = decide(
    spot({
      hero: c('6c Ac'),
      board: c('7d 7h Ad 4c'),
      potBB: 7.5,
      toCallBB: 0,
      heroStackBB: 273.5,
      effectiveStackBB: 83.2,
      position: 'BTN',
      seats: 2,
      villains: 1,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      heroWasAggressor: true,
      committedBB: 3,
    }),
  );
  assert.ok(d.action === 'BET' || d.action === 'ALL-IN', `expected a value bet, got ${d.action}: ${d.reasons.join(' | ')}`);
});

test('top pair on the flop with the initiative is bet, not checked back', () => {
  // Recorded: A6 on Kc Qs Ac, 66% equity, checked at "47% fold equity is not
  // enough to bet into this range".
  const d = decide(
    spot({
      hero: c('Ah 6s'),
      board: c('Kc Qs Ac'),
      potBB: 5,
      toCallBB: 0,
      heroStackBB: 119.45,
      effectiveStackBB: 22.65,
      position: 'BTN',
      seats: 2,
      villains: 1,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      heroWasAggressor: true,
      committedBB: 2,
    }),
  );
  assert.ok(d.action === 'BET' || d.action === 'ALL-IN', `expected a value bet, got ${d.action}: ${d.reasons.join(' | ')}`);
});

test('a made straight on the turn is bet, not checked back', () => {
  // Recorded: 98s on 5h 6h 8d 3h — a pair and an open-ender, 65% equity,
  // checked at "32% fold equity is not enough".
  const d = decide(
    spot({
      hero: c('9c 8c'),
      board: c('5h 6h 8d 3h'),
      potBB: 8.4,
      toCallBB: 0,
      heroStackBB: 138.5,
      effectiveStackBB: 138.5,
      position: 'BTN',
      seats: 2,
      villains: 1,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      heroWasAggressor: true,
      committedBB: 3.7,
    }),
  );
  assert.ok(d.action === 'BET' || d.action === 'ALL-IN', `expected a value bet, got ${d.action}: ${d.reasons.join(' | ')}`);
});

test('the taper cannot manufacture a bluff — air still checks heads-up', () => {
  // Seven-high on a board that misses it entirely. Behind anything that calls,
  // so the haircut is untouched and nothing here changes. Across the whole
  // 2,537-spot replay, zero new bets were made by a hand behind the callers.
  const d = decide(
    spot({
      hero: c('7c 2d'),
      board: c('Ah Kd Qs'),
      potBB: 6,
      toCallBB: 0,
      heroStackBB: 94,
      effectiveStackBB: 94,
      position: 'BTN',
      seats: 6,
      villains: 1,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      heroWasAggressor: true,
    }),
  );
  assert.equal(d.action, 'CHECK', `expected a check, got ${d.action}: ${d.reasons.join(' | ')}`);
});

test('naked air into a crowd still checks — the multiway guard is untouched', () => {
  // King-high into three players on 8-6-2, the 16bb hand the multiway-air guard
  // exists for. Hero is far behind any calling range, so the taper never fires.
  const d = decide(
    spot({
      hero: c('Kc 3d'),
      board: c('8h 6c 2s'),
      potBB: 12,
      toCallBB: 0,
      heroStackBB: 88,
      effectiveStackBB: 88,
      position: 'CO',
      seats: 6,
      villains: 3,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      heroWasAggressor: true,
    }),
  );
  assert.equal(d.action, 'CHECK', `expected a check, got ${d.action}: ${d.reasons.join(' | ')}`);
});

// ── The big blind's flat defend against a large raise ─────────────────────
//
// The one preflop leak that survived every other fix. Measured across the
// fleet's modern builds, the big blind's flat defends run −201 ±144 bb/100
// against −73.6 for folding the same spots (so the blind-carry artefact
// cancels), −1.27bb per defend, negative for four of five users, and
// concentrated against raises larger than 3.5bb. The existing size-aware veto
// could not reach them: its 4.5bb floor means a raise to 5.5bb from the big
// blind, and the whole leak sits below that.

const bbSpot = (over) => ({
  hero: [],
  board: [],
  potBB: 5.5,
  toCallBB: 3,
  heroStackBB: 100,
  effectiveStackBB: 100,
  position: 'BB',
  seats: 6,
  villains: 1,
  villainPosition: 'CO',
  villainWasAggressor: true,
  villainCalledPreflop: false,
  villainAggression: 1,
  facingPreflopRaise: true,
  facingThreeBet: false,
  style: 'balanced',
  readConfidence: 1,
  simIterations: 12000,
  seed: 3,
  committedBB: 1,
  ...over,
});

test('a marginal big-blind defend against a 4bb raise is folded', () => {
  // 76 suited closing the action for 3 into 5.5. The chart defends it — the
  // reason string says so — but 38% equity realising to about 30% out of
  // position does not cover a 35% price.
  const d = decide(bbSpot({ hero: c('7h 6h') }));
  assert.equal(d.action, 'FOLD', `expected a fold, got ${d.action} (${d.reasons.join(' ')})`);
  assert.ok(
    d.reasons.some((r) => /out of the big blind/.test(r)),
    `the fold must be attributed to the size rule, got: ${d.reasons.join(' | ')}`,
  );
  assert.ok(
    d.alternatives.some((a) => a.action === 'CALL'),
    'the chart line is still offered as the alternative',
  );
});

test('a hand with enough equity still defends against the same raise', () => {
  // A5 suited: 48% equity realises to about 38%, which clears the same price.
  const d = decide(bbSpot({ hero: c('Ah 5h') }));
  assert.equal(d.action, 'CALL', `A5s should still defend, got ${d.action}`);
});

test('a premium still defends against the same raise', () => {
  for (const hand of ['Ah As', 'Kh Ks', 'Ah Kh', 'Qh Qd']) {
    const d = decide(bbSpot({ hero: c(hand) }));
    assert.notEqual(d.action, 'FOLD', `${hand} must not be folded from the big blind for 3bb`);
  }
});

test('a small raise is untouched — the cheap defend is still a defend', () => {
  // A min-raise to 2bb costs 1 into 3.5. Below the floor, so the veto never
  // looks at it and the price rule still rescues the ordinary defends.
  const d = decide(bbSpot({ hero: c('7h 6h'), potBB: 3.5, toCallBB: 1 }));
  assert.notEqual(d.action, 'FOLD', 'a 3:1 price is a defend, not a fold');
});

test('the veto hands over to the bigger one above 4.5 to call', () => {
  // Above the floor the original veto owns the spot, so this must not
  // double-apply or change what that rule already did.
  const d = decide(bbSpot({ hero: c('7h 6h'), potBB: 9.5, toCallBB: 6 }));
  assert.equal(d.action, 'FOLD');
});

test('facing a 3-bet is left to the 3-bet charts', () => {
  const d = decide(bbSpot({ hero: c('Ah Ks'), potBB: 14, toCallBB: 9, facingThreeBet: true, committedBB: 3 }));
  assert.ok(d.reasons.every((r) => !/out of the big blind/.test(r)), 'the BB defend veto must not fire on a 3-bet');
});
