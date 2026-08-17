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
  for (const [next, pot, readable = true, maxLoss = Number.POSITIVE_INFINITY] of reads) {
    state = reconcileStack(state, next, pot, readable, maxLoss);
    out.push(state.stack);
  }
  return out;
}

test('the reported phantom: a busted stack misread as a huge win is ignored', () => {
  // 99bb hero busts to 0 over a hand; one pass misreads the stack as 562bb. The
  // guard must never trust 562 — that read false-fired the 200bb stop-win. The
  // bust is genuine and the 205bb pot accounts for it, so it lands at once.
  const trusted = run(99, [
    [99, 3, true, 205],
    [562, 1, true, 205], // the glitch, on a tiny pot
    [0, 0, true, 205], // the real value: busted, and the pot says so
    [0, 0, true, 205],
  ]);
  assert.deepEqual(trusted, [99, 99, 0, 0]);
  assert.ok(!trusted.includes(562), 'the phantom must never be trusted');
});

test('a fall to zero the pot cannot explain waits for a second read', () => {
  // The bug this pins: stakeTable's num() turns an unread stack into 0, the
  // guard used to believe every decrease on sight, and the hand booked as a
  // bust. The recovering read then booked a phantom win of the same size —
  // 43.8% of one 2026-08-15 export's preflop-folded hands carried real money
  // this way. Hero folded preflop, so the pot never held more than 5bb and a
  // 115bb fall is not something that happened at this table.
  const trusted = run(115, [
    [115, 5, true, 5],
    [0, 5, true, 5], // the read failed — held, not banked
    [115, 5, true, 5], // it was there all along
    [114.5, 6, true, 6],
  ]);
  assert.deepEqual(trusted, [115, 115, 115, 114.5]);
  assert.ok(!trusted.includes(0), 'an unexplained zero is never trusted');
});

test('the -241bb hand: a stack cannot fall by more than the pot ever held', () => {
  // Caba73 2026-08-13T01-10-30 hand 20, the largest single loss in the fleet and
  // 19% of all variance across 2,552 hands. Hero CHECKED every street with the
  // pot reading 3bb throughout, then one pass read the stack 240bb lower. It
  // booked -241bb. Nothing that checks four streets into a 3bb pot can lose
  // 240bb, and the pot says so on every read.
  const trusted = run(273.5, [
    [273.5, 3, true, 3], // preflop, checked
    [273.5, 3, true, 3], // flop, checked
    [273.5, 3, true, 3], // turn, checked
    [273.5, 3, true, 3], // river, checked
    [33.5, 3, true, 3], // the impossible fall — held, not banked
  ]);
  assert.deepEqual(trusted, [273.5, 273.5, 273.5, 273.5, 273.5]);
  assert.ok(!trusted.includes(33.5), 'a 240bb loss into a 3bb pot is never trusted');
});

test('a genuine stack-off is trusted at once, because the pot vouches for it', () => {
  // The mirror case, and the one that must not regress: hero calls off 80bb and
  // the pot holds 165bb. The loss is entirely accounted for, so it lands on the
  // first read — no confirmation delay on real poker.
  const trusted = run(80, [[0, 165, true, 165]]);
  assert.deepEqual(trusted, [0]);
});

test('the swept pot at a boundary still vouches for the hand it just ended', () => {
  // The pot is swept before the losing stack is read, so the live pot is 0 by
  // then. Bounding on the hand's HIGH-WATER pot rather than the current read is
  // what keeps a genuine loss from being held and booked at the wrong number.
  const trusted = run(100, [
    [100, 40, true, 40],
    [60, 0, true, 40], // lost 40 into a pot that held 40; pot now swept
  ]);
  assert.deepEqual(trusted, [100, 60]);
});

test('an unreadable stack is not evidence of anything', () => {
  // Distinct from a zero read: the client printed nothing at all. It must not
  // move the trusted value and must not occupy the pending slot either, or a
  // genuine change arriving next pass would be confirmed against garbage.
  const trusted = run(100, [
    [0, 0, false], // nothing printed
    [0, 0, false],
    [96, 4], // real again
  ]);
  assert.deepEqual(trusted, [100, 100, 96]);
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

// ── A folded hero's loss is bounded by what they put in, not by the pot ────
//
// The loss ceiling shipped 2026-08-15 bounds a fall by the hand's high-water
// pot. That is right while hero is in the hand and wrong the moment hero folds:
// the pot goes on growing on other players' money while hero's exposure is
// frozen. CrapsCruz713's 2026-08-16 export still booked -96.5bb and -128bb on
// hands whose only action was a preflop fold, because those pots got big enough
// to cover the phantom bust. 48 hands in that file clear the pot ceiling; 44
// more sat under it and needed this.

test('a folded hero cannot lose more than they committed, however big the pot', () => {
  // Hero folded the big blind for 1bb. The others build a 100bb pot around them,
  // then a failed read prints the stack as 0.
  const s = reconcileStack({ stack: 99, pending: null }, 0, 100, true, 100, 1);
  assert.equal(s.stack, 99, 'the fall is refused — hero has 1bb at risk, not 99');
  assert.equal(s.pending, 0, 'and it is held for a confirming read rather than banked');
});

test('the real 2026-08-16 phantom busts are refused', () => {
  // Both taken from CrapsCruz713's export: preflop folds booked at -96.5 and
  // -128bb against pots that were large enough to pass the old rule.
  for (const [stack, potReached] of [[96.5, 100], [128, 140]]) {
    const s = reconcileStack({ stack, pending: null }, 0, potReached, true, potReached, 1);
    assert.equal(s.stack, stack, `a ${stack}bb fall on a folded hand must not be banked`);
  }
});

test('a folded hero who genuinely committed a lot is still believed', () => {
  // Hero put in 40bb and then folded to a river shove. The fall to 59 is real
  // and has to land — the ceiling is hero's own commitment, not zero.
  const s = reconcileStack({ stack: 99, pending: null }, 59, 120, true, 120, 40);
  assert.equal(s.stack, 59, 'a fall inside what hero actually committed is believed at once');
});

test('the pot rule still governs while hero is in the hand', () => {
  // Unchanged behaviour: null means hero has not folded, so the high-water pot
  // is the ceiling and a genuine bust into a big pot lands immediately.
  const s = reconcileStack({ stack: 99, pending: null }, 0, 100, true, 100, null);
  assert.equal(s.stack, 0, 'a real bust into a pot that accounts for it is believed');
});
