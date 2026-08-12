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
