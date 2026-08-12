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
import { estimateVillainRange, rangePercent, readWeight, READ_MIN_HANDS, READ_FULL_HANDS } from './.build/poker.mjs';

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
