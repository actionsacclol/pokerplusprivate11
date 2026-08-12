// The hero-stack read guard, pinned.
//
// This is the fix for the capture bug that made every result total untrustworthy:
// a single spurious high read false-fired the stop-win and left a 1,000bb phantom
// in the session net. The guard must reject the impossible jump, keep the last
// good value, and still let a real large change through once it is confirmed —
// while never getting in the way of ordinary wins and losses.

import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileStack } from './.build/accounting.mjs';

// Drive a sequence of reads through the guard, returning the trusted stack after
// each, exactly as the autopilot loop does.
function run(startStack, reads) {
  let state = { stack: startStack, pending: null };
  const out = [];
  for (const [next, pot] of reads) {
    state = reconcileStack(state, next, pot);
    out.push(state.stack);
  }
  return out;
}

test('the reported phantom: a busted stack misread as a huge win is ignored', () => {
  // 99bb hero busts to 0 over a hand; one pass misreads the stack as 562bb. The
  // guard must never trust 562 — that read false-fired the 200bb stop-win.
  const trusted = run(99, [
    [99, 3],
    [562, 1], // the glitch, on a tiny pot
    [0, 0], // the real value: busted
    [0, 0],
  ]);
  assert.deepEqual(trusted, [99, 99, 0, 0]);
  assert.ok(!trusted.includes(562), 'the phantom must never be trusted');
});

test('ordinary losses are trusted immediately', () => {
  // Posting blinds, betting, folding — every decrease is believable.
  const trusted = run(100, [
    [99, 1.5],
    [96, 6],
    [88, 20],
    [88, 0],
  ]);
  assert.deepEqual(trusted, [99, 96, 88, 88]);
});

test('a normal pot win is trusted while the pot is on the felt', () => {
  // Hero wins a 24bb pot at showdown: stack 88 -> 100, pot 24 on the table.
  const trusted = run(88, [[100, 24]]);
  assert.deepEqual(trusted, [100]);
});

test('a real double-up through an all-in is trusted', () => {
  // 50bb all-in heads-up, wins: -> ~100. Bounded by ~2x prev, so it lands at once.
  const trusted = run(50, [[100, 100]]);
  assert.deepEqual(trusted, [100]);
});

test('a genuinely huge multiway win is trusted once a second read confirms it', () => {
  // 50bb hero wins a 4-way all-in for ~200bb after the pot was already swept
  // (pot reads 0). Too big for one sighting, so the first read is held; the
  // second identical read confirms it is real.
  const trusted = run(50, [
    [205, 0], // implausible on a swept pot — held, not trusted
    [205, 0], // confirmed — now trusted
    [205, 0],
  ]);
  assert.deepEqual(trusted, [50, 205, 205]);
});

test('a one-off glitch between good reads never sticks', () => {
  const trusted = run(80, [
    [80, 0],
    [9999, 0], // wild glitch
    [80, 0], // back to real
    [78, 3],
  ]);
  assert.deepEqual(trusted, [80, 80, 80, 78]);
});

test('garbage reads (NaN, negative) are ignored', () => {
  const trusted = run(60, [
    [Number.NaN, 5],
    [-10, 5],
    [60, 5],
    [55, 5],
  ]);
  assert.deepEqual(trusted, [60, 60, 60, 55]);
});

test('results telescope: summed per-hand deltas equal the net change', () => {
  // With the guard, the trusted series is monotone-sane, so measuring each hand
  // as the delta between boundary reads sums exactly to the session net — the
  // property the two accounting paths must share.
  const boundaries = run(100, [
    [100, 0], // start
    [92, 0], // hand 1: -8
    [108, 30], // hand 2: +16 (won a pot)
    [500, 0], // hand 3: GLITCH — ignored
    [104, 0], // hand 3 real: -4
  ]);
  const perHand = [];
  for (let i = 1; i < boundaries.length; i++) perHand.push(boundaries[i] - boundaries[i - 1]);
  const sum = perHand.reduce((a, b) => a + b, 0);
  const net = boundaries[boundaries.length - 1] - boundaries[0];
  assert.equal(sum, net, 'sum of per-hand results must equal the net change');
  assert.equal(net, 4, '100 -> 104 net +4');
  assert.ok(!boundaries.includes(500), 'the glitch never entered the totals');
});
