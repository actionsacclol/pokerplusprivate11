// The value-bet tolerance: a hand ahead of the range AND ahead of the callers,
// heads-up on the turn or river, bets unless checking is clearly better.
//
// Every fixture here is a recorded spot, fields and seed as the replay rebuilt
// them (scripts/fleet-round, 2026-09-01), where the engine before this change
// checked and the engine after it bets. Replayed over all 4,067 recorded
// postflop spots on 1.6.0 and 1.7.0 the tolerance moves 16: eight turn, eight
// river, every one heads-up, every one check-to-bet, minimum equity 62%. The
// controls pin what it must not do: manufacture a bluff, reach a multiway pot,
// or bet a hand the model scores as clearly worse off betting.
import assert from 'node:assert/strict';
import test from 'node:test';
import { decide, parseCards } from './.build/poker.mjs';

const c = (s) => parseCards(s);
const TUNING = { openShift: 0, valueGate: 0.61, betMargin: 0.03, villainTightness: 1 };

function spot(overrides) {
  return {
    hero: [],
    board: [],
    potBB: 1.5,
    toCallBB: 0,
    heroStackBB: 100,
    effectiveStackBB: 100,
    position: 'BTN',
    seats: 2,
    villains: 1,
    villainPosition: 'BB',
    villainWasAggressor: false,
    villainCalledPreflop: true,
    villainAggression: 0,
    facingPreflopRaise: false,
    facingThreeBet: false,
    heroWasAggressor: false,
    villainBarrels: 0,
    committedBB: 0,
    style: 'balanced',
    tuning: TUNING,
    readConfidence: 1,
    simIterations: 8000,
    seed: 42,
    ...overrides,
  };
}

const isValueBet = (d) => (d.action === 'BET' || d.action === 'ALL-IN') && /bet for value/.test(d.reasons[0] ?? '');

test('top pair top kicker on the turn, heads-up with the initiative, is bet', () => {
  // nonamesign2, 1.7.0. The recorded engine checked: "Betting 33% is worth
  // 14.75bb against 15.55bb for checking". Recorded result of the check +13.5.
  const d = decide(
    spot({
      hero: c('Qc Ac'),
      board: c('Qd 9d 8s 4s'),
      potBB: 29,
      heroStackBB: 77.5,
      effectiveStackBB: 77.5,
      villainWasAggressor: true,
      heroWasAggressor: true,
      committedBB: 13.5,
      seed: 2117,
    }),
  );
  assert.ok(isValueBet(d), `expected a value bet, got ${d.action}: ${d.reasons.join(' / ')}`);
});

test('an overpair on the turn, out of position, is bet rather than checked to the button', () => {
  // iyainaja44, 1.7.0. Checked in play and lost 9.5bb — checked, faced a bet,
  // folded: the outcome the check EV never prices.
  const d = decide(
    spot({
      hero: c('Ks Kc'),
      board: c('As 7h Jc 4h'),
      potBB: 22.5,
      heroStackBB: 180,
      effectiveStackBB: 40.5,
      position: 'BB',
      villainPosition: 'BTN',
      heroWasAggressor: true,
      committedBB: 9.5,
      seed: 3069,
    }),
  );
  assert.ok(isValueBet(d), `expected a value bet, got ${d.action}: ${d.reasons.join(' / ')}`);
});

test('top pair on the river after barrelling the turn is bet for value', () => {
  // nonamesign2, 1.7.0, 48.8bb pot. Recorded: bet, and won 39.3bb. The engine
  // as replayed would have checked it back.
  const d = decide(
    spot({
      hero: c('Qs As'),
      board: c('5d 9c Ah 7h 8s'),
      potBB: 48.8,
      heroStackBB: 31.8,
      effectiveStackBB: 31.8,
      heroWasAggressor: true,
      villainBarrels: 1,
      committedBB: 20,
      seed: 2382,
    }),
  );
  assert.ok(isValueBet(d), `expected a value bet, got ${d.action}: ${d.reasons.join(' / ')}`);
});

test('two pair on the river, first to act, is bet', () => {
  // harrytides, 1.6.0. Recorded: bet, won 7.7bb.
  const d = decide(
    spot({
      hero: c('7c Js'),
      board: c('Jc 7s 6s Qd Qc'),
      potBB: 10,
      heroStackBB: 103.1,
      effectiveStackBB: 56.5,
      position: 'BB',
      villainPosition: 'BTN',
      committedBB: 4,
      seed: 1558,
    }),
  );
  assert.ok(isValueBet(d), `expected a value bet, got ${d.action}: ${d.reasons.join(' / ')}`);
});

// ── What it must not do ─────────────────────────────────────────────────────

test('the tolerance cannot manufacture a bluff — air on the river still checks', () => {
  const d = decide(spot({ hero: c('7h 2c'), board: c('As Kd Qc 9h 4d'), potBB: 10, seats: 6, villainCalledPreflop: false }));
  assert.equal(d.action, 'CHECK', d.reasons.join(' / '));
});

test('a hand below the value gate gets no tolerance', () => {
  // KK under an ace with the initiative, 59% against the range: not a value
  // hand by the gate, and the model scores checking 8.8% of the pot better.
  const d = decide(
    spot({ hero: c('Ks Kc'), board: c('As 7h Jc 4h'), potBB: 22.5, seats: 6, villainCalledPreflop: false, heroWasAggressor: true }),
  );
  assert.equal(d.action, 'CHECK', d.reasons.join(' / '));
});

test('multiway the tolerance does not apply', () => {
  // The same top pair as the first fixture, into two players on the river:
  // the check EV is honest against a field and the model's answer stands.
  const d = decide(
    spot({ hero: c('Qc Ac'), board: c('Qd 9d 8s 4s 2c'), potBB: 29, seats: 6, villains: 2, villainCalledPreflop: false, heroWasAggressor: true }),
  );
  assert.equal(d.action, 'CHECK', d.reasons.join(' / '));
});
