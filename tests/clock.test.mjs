// The turn clock.
//
// An AI client's report (2026-11-18) opened with it: `onClock` was false in
// all 8,467,409 seat rows it had recorded, there was no time remaining, and
// about 49 of its turns ended in a time-out fold it could not see coming. The
// reader was testing the wrong element. Found live on 2026-12-01: the acting
// seat carries `.r-seat-timer > .bar > .fill`, a bar scaled from 1 to 0, and
// the length of a full bar is not constant — so the time left is measured from
// how fast this bar is shrinking, never assumed.

import assert from 'node:assert/strict';
import test from 'node:test';
import { ClockTracker, timeBankSeconds } from './.build/stake-clock.mjs';

// Readings taken off the live table: hero's bar, five a second.
const LIVE = [
  [0, 0.991424], [210, 0.976524], [430, 0.961031], [640, 0.945831], [860, 0.930352], [1060, 0.916038],
  [1260, 0.901752], [1460, 0.887145], [1660, 0.872852], [1880, 0.857352], [2080, 0.843052], [2300, 0.827559],
];

test('one reading names the seat and the fraction, and no seconds', () => {
  const c = new ClockTracker();
  const e = c.observe({ seat: 8, fill: 0.99, at: 1000 });
  assert.equal(e.seat, 8);
  assert.equal(e.fractionRemaining, 0.99);
  assert.equal(e.remainingMs, null, 'null, not zero, until the rate is measured');
  assert.equal(e.deadlineAt, null);
});

test('the live bar measures as a 14 second clock', () => {
  const c = new ClockTracker();
  let e;
  for (const [at, fill] of LIVE) e = c.observe({ seat: 8, fill, at: 1_000_000 + at });
  assert.ok(e.totalMs > 13_000 && e.totalMs < 15_000, `total ${e.totalMs}`);
  // 0.8276 of ~14s left.
  assert.ok(e.remainingMs > 11_000 && e.remainingMs < 12_300, `remaining ${e.remainingMs}`);
  assert.equal(e.deadlineAt, 1_000_000 + 2300 + e.remainingMs);
  assert.equal(e.observedSince, 1_000_000);
});

test('readings too close together are not a rate', () => {
  const c = new ClockTracker();
  c.observe({ seat: 3, fill: 0.9, at: 0 });
  assert.equal(c.observe({ seat: 3, fill: 0.88, at: 300 }).remainingMs, null);
  assert.notEqual(c.observe({ seat: 3, fill: 0.85, at: 700 }).remainingMs, null);
});

test('a different seat, a refilled bar or a long gap starts the measurement again', () => {
  const c = new ClockTracker();
  c.observe({ seat: 3, fill: 0.9, at: 0 });
  assert.notEqual(c.observe({ seat: 3, fill: 0.8, at: 1400 }).remainingMs, null);
  // The next player's clock: the old rate says nothing about it.
  assert.equal(c.observe({ seat: 4, fill: 0.99, at: 1600 }).remainingMs, null);
  assert.notEqual(c.observe({ seat: 4, fill: 0.9, at: 2900 }).remainingMs, null);
  // Same seat, bar back up — a new street, or the time bank cutting in.
  assert.equal(c.observe({ seat: 4, fill: 0.98, at: 3100 }).remainingMs, null);
  // And a reader that looked away for ten seconds.
  c.observe({ seat: 4, fill: 0.9, at: 4000 });
  assert.equal(c.observe({ seat: 4, fill: 0.2, at: 14_000 }).remainingMs, null);
});

test('a faster bar is a shorter clock, measured the same way', () => {
  // The two-second prompt seen after a showdown.
  const c = new ClockTracker();
  c.observe({ seat: 2, fill: 0.952168, at: 0 });
  c.observe({ seat: 2, fill: 0.739322, at: 430 });
  const e = c.observe({ seat: 2, fill: 0.528672, at: 850 });
  assert.ok(e.totalMs > 1700 && e.totalMs < 2300, `total ${e.totalMs}`);
  assert.ok(e.remainingMs < 1300);
});

test('nobody on the clock, or a bar that cannot be read, claims nothing about time', () => {
  const c = new ClockTracker();
  c.observe({ seat: 1, fill: 0.9, at: 0 });
  c.observe({ seat: 1, fill: 0.8, at: 1400 });
  const none = c.observe({ seat: null, fill: null, at: 1600 });
  assert.deepEqual([none.seat, none.fractionRemaining, none.remainingMs], [null, null, null]);
  const blind = c.observe({ seat: 1, fill: null, at: 1800 });
  assert.equal(blind.seat, 1, 'who is acting is still known');
  assert.equal(blind.remainingMs, null);
});

test('the time bank is read off the control as printed', () => {
  assert.equal(timeBankSeconds('Time Bank30s'), 30);
  assert.equal(timeBankSeconds('Time Bank 30 s'), 30);
  assert.equal(timeBankSeconds('Time Bank 1m 5s'), 65);
  assert.equal(timeBankSeconds('2m'), 120);
  assert.equal(timeBankSeconds('Time Bank'), null);
  assert.equal(timeBankSeconds(null), null);
});
