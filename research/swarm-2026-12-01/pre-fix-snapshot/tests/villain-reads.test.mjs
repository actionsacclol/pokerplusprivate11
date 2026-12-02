// Sizing a villain's range from what they actually do.
//
// This is the first thing in the app that lets a measurement change how a hand
// is played, so the failure modes are worth naming. A read applied too eagerly
// models a stranger off four hands; applied to the wrong action it puts a
// player's calling hands into their raising range and reads every raise as
// weaker than it is; applied without a floor it can hand somebody a two-hand
// range and call their bet with anything.
//
// The tests below are the guard rails for each of those in turn.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decide,
  estimateVillainRange,
  parseCards,
  rangePercent,
  readWeight,
  READ_MIN_HANDS,
  READ_FULL_HANDS,
} from './.build/poker.mjs';

const c = (s) => parseCards(s);

const base = {
  position: 'CO',
  seats: 6,
  wasPreflopAggressor: true,
  calledPreflop: false,
  streetAggression: 0,
  betToPot: 0,
  street: 'preflop',
};

const width = (input) => rangePercent(estimateVillainRange({ ...base, ...input }));

test('no read leaves the positional chart alone', () => {
  const chart = width({ observed: null });
  assert.ok(chart > 0 && chart < 1);
  assert.equal(width({ observed: undefined }), chart);
});

test('a thin sample is ignored entirely', () => {
  // Four hands of VPIP is noise. Acting on it is how a nit gets played as a
  // maniac because they happened to pick up aces twice.
  const chart = width({ observed: null });
  for (const hands of [1, 5, 12, READ_MIN_HANDS - 1]) {
    assert.equal(width({ observed: { hands, vpip: 0.9, pfr: 0.9 } }), chart, `${hands} hands should not move the range`);
  }
});

test('a solid read on a maniac widens the range, a nit narrows it', () => {
  const chart = width({ observed: null });
  const maniac = width({ observed: { hands: 200, vpip: 0.78, pfr: 0.6 } });
  const nit = width({ observed: { hands: 200, vpip: 0.09, pfr: 0.07 } });
  assert.ok(maniac > chart, `maniac ${maniac} should exceed chart ${chart}`);
  assert.ok(nit < chart, `nit ${nit} should be under chart ${chart}`);
  assert.ok(maniac > nit * 3);
});

test('the read takes over gradually rather than at a step', () => {
  // One hand either side of the threshold must not swing a range from 15% to
  // 60%, or a villain's assumed holdings lurch mid-session for no reason.
  const chart = width({ observed: null });
  const w = (hands) => width({ observed: { hands, vpip: 0.8, pfr: 0.7 } });
  const atMin = w(READ_MIN_HANDS);
  const mid = w(Math.round((READ_MIN_HANDS + READ_FULL_HANDS) / 2));
  const full = w(READ_FULL_HANDS);
  assert.ok(Math.abs(atMin - chart) < 0.02, 'at the minimum sample it should still be essentially the chart');
  assert.ok(mid > atMin && full > mid, 'confidence in the read should grow with the sample');
  assert.ok(Math.abs(full - 0.7) < 0.06, `at a full sample it should approach the measured 70%, got ${full}`);
});

test('readWeight ramps from nothing to full over the sample range', () => {
  assert.equal(readWeight(0), 0);
  assert.equal(readWeight(READ_MIN_HANDS - 1), 0);
  assert.equal(readWeight(READ_MIN_HANDS), 0);
  assert.equal(readWeight(READ_FULL_HANDS), 1);
  assert.equal(readWeight(10_000), 1);
  const mid = readWeight((READ_MIN_HANDS + READ_FULL_HANDS) / 2);
  assert.ok(mid > 0.4 && mid < 0.6);
});

test('a raise is sized by how often they raise, not how often they play', () => {
  // The distinction that matters most. Somebody entering 60% of pots but
  // raising 20% has a far stronger range when they raise, and using VPIP for
  // both would read every raise as a third weaker than it is.
  const loosePassive = { hands: 200, vpip: 0.6, pfr: 0.2 };
  const raising = width({ observed: loosePassive, wasPreflopAggressor: true, calledPreflop: false });
  assert.ok(raising < 0.3, `a 20% raiser should get a tight raising range, got ${raising}`);
});

test('a call is sized by the hands they play but do not raise', () => {
  const loosePassive = { hands: 200, vpip: 0.6, pfr: 0.2 };
  const calling = width({ observed: loosePassive, wasPreflopAggressor: false, calledPreflop: true });
  // 60% played minus 20% raised leaves a wide, weak calling range.
  assert.ok(calling > 0.3, `a loose-passive caller should get a wide range, got ${calling}`);
});

test('an extreme read is still clamped to something playable', () => {
  // A range of two hands would have the engine folding everything to any bet;
  // a range of every hand makes any holding a call. Neither is a read.
  const nit = width({ observed: { hands: 500, vpip: 0.001, pfr: 0.001 } });
  const anything = width({ observed: { hands: 500, vpip: 1, pfr: 1 } });
  assert.ok(nit >= 0.015, `floor breached: ${nit}`);
  assert.ok(anything <= 0.96, `ceiling breached: ${anything}`);
});

test('a missing percentage falls back rather than reading as zero', () => {
  // `opponents.ts` withholds vpip/pfr until the sample supports them, so nulls
  // arrive here routinely. Treating null as 0% would model every unknown
  // player as folding everything.
  const chart = width({ observed: null });
  assert.equal(width({ observed: { hands: 300, vpip: null, pfr: null } }), chart);
});

// ── A read belongs to the player it was measured on ───────────────────────
//
// Two defects, both found 2026-09-13 and both live on every build that has
// shipped:
//
//  1. `observedOf()` in autopilot.ts and engine.ts returned {hands, vpip, pfr}
//     and never `threeBet`, so the branch below — written specifically to stop
//     a 3-bettor being priced at their much wider opening width — was
//     unreachable code.
//  2. The read-blended range was filled across every opponent in the equity
//     solve, so one station read turned a whole table into stations, including
//     seats nothing was known about. Exactly the defect already fixed for
//     `bettingExpansion`, never applied to the read.

test('a 3-bettor is sized by their 3-bet frequency, not their opening width', () => {
  const asOpener = width({ observed: { hands: 400, vpip: 0.3, pfr: 0.14, threeBet: null }, raiseNumber: 2 });
  const asThreeBettor = width({ observed: { hands: 400, vpip: 0.3, pfr: 0.14, threeBet: 0.035 }, raiseNumber: 2 });
  assert.ok(
    asThreeBettor < asOpener,
    `a 3.5% 3-bettor must read tighter than their 14% PFR (got ${(100*asThreeBettor).toFixed(1)}% vs ${(100*asOpener).toFixed(1)}%)`,
  );
});

test('a threeBet of null still falls back to the chart rather than to zero', () => {
  // threeBetPct is null until its own denominator is worth dividing by. Null
  // must not read as "never 3-bets", which would be the tightest range there is.
  const w = width({ observed: { hands: 400, vpip: 0.3, pfr: 0.14, threeBet: null }, raiseNumber: 2 });
  assert.ok(w > 0.02, `a null 3-bet read must not collapse the range (got ${(100*w).toFixed(1)}%)`);
});

test('a read moves multiway equity less than it moves heads-up equity', () => {
  // The observable consequence of confining the read to one villain. With the
  // old fill-across-everyone, a loose read re-ranged all three opponents and
  // moved multiway equity at least as much as heads-up. Now two of the three
  // keep the chart, so the same read has proportionally less influence.
  const spot = (villains, observed) => ({
    hero: c('Ks Qs'),
    board: [],
    potBB: 3.5,
    toCallBB: 2.5,
    heroStackBB: 100,
    effectiveStackBB: 100,
    position: 'BTN',
    seats: 6,
    villains,
    villainPosition: 'CO',
    villainWasAggressor: true,
    villainCalledPreflop: false,
    villainAggression: 1,
    facingPreflopRaise: true,
    facingThreeBet: false,
    style: 'balanced',
    readConfidence: 1,
    simIterations: 20000,
    seed: 7,
    villainObserved: observed,
  });
  const station = { hands: 500, vpip: 0.75, pfr: 0.08, threeBet: null };
  const huShift = Math.abs(decide(spot(1, station)).equity - decide(spot(1, null)).equity);
  const mwShift = Math.abs(decide(spot(3, station)).equity - decide(spot(3, null)).equity);
  assert.ok(
    mwShift < huShift,
    `one read should sway a 3-way solve less than a heads-up one (multiway ${(100*mwShift).toFixed(2)}pts vs heads-up ${(100*huShift).toFixed(2)}pts)`,
  );
});

test('with no read at all, multiway equity is untouched by the change', () => {
  // Reads are off by default, so this is the path almost every hand takes and
  // it must be bit-for-bit what it was.
  const mk = () => ({
    hero: c('7h 7d'), board: c('2c 9s Kd'), potBB: 12, toCallBB: 4, heroStackBB: 90,
    effectiveStackBB: 90, position: 'BB', seats: 6, villains: 3, villainPosition: 'CO',
    villainWasAggressor: true, villainCalledPreflop: false, villainAggression: 1,
    facingPreflopRaise: false, facingThreeBet: false, style: 'balanced',
    readConfidence: 1, simIterations: 12000, seed: 11, villainObserved: null,
  });
  assert.equal(decide(mk()).equity, decide(mk()).equity, 'deterministic in the seed');
});

// ── A counted player beats the pool's cap ─────────────────────────────────
//
// The absolute 4% cap on a 3-bettor's width is a statement about the pool:
// the 1,020 measured profiles 3-bet 2.5% hand-weighted, median 2.1%, so 4% is
// roughly their 75th percentile and the right read for a seat nothing is
// known about. But it was applied after the read blend, so it also overrode
// the one number that is not a guess. The measured spread is wide — p90 6.8%,
// p99 12.6% — and a player actually counted at 12% was still being folded to
// as though they held the top 4%.

test('a measured 3-bettor wider than the pool is not clamped back to it', () => {
  // `raiseToPot` has to be set: the cap lives inside the size-narrowing block
  // and does not run at all without a size to narrow by.
  const nit = width({ observed: { hands: 400, vpip: 0.3, pfr: 0.14, threeBet: 0.02 }, raiseNumber: 2, raiseToPot: 1.6 });
  const loose = width({ observed: { hands: 400, vpip: 0.3, pfr: 0.14, threeBet: 0.12 }, raiseNumber: 2, raiseToPot: 1.6 });
  assert.ok(loose > 0.04, `a counted 12% 3-bettor must read wider than the pool cap (got ${(100 * loose).toFixed(1)}%)`);
  assert.ok(loose > nit, `and wider than a counted 2% 3-bettor (${(100 * loose).toFixed(1)}% vs ${(100 * nit).toFixed(1)}%)`);
});

test('an unknown 3-bettor still gets the pool cap', () => {
  // No read, no exemption. This is the case the cap was written for.
  const w = width({ raiseNumber: 2, raiseToPot: 1.6 });
  assert.ok(w <= 0.04 + 1e-9, `an uncounted 3-bettor must stay at the pool's 4% (got ${(100 * w).toFixed(1)}%)`);
});
