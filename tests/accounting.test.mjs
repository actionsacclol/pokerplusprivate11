// The hero-stack read guard, pinned.
//
// This is the fix for the capture bug that made every result total untrustworthy:
// a single spurious high read false-fired the stop-win and left a 1,000bb phantom
// in the session net. The guard must reject the impossible jump, keep the last
// good value, and still let a real large change through once it is confirmed —
// while never getting in the way of ordinary wins and losses.

import assert from 'node:assert/strict';
import test from 'node:test';
import { blindCarryBB, reconcileStack, MAX_BLIND_CARRY_BB } from './.build/accounting.mjs';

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

// ── The blind carry ────────────────────────────────────────────────────────
//
// The settle is held open until the pot award lands, and fires on "a new hand
// appeared" or "four seconds passed", whichever comes first. On the first of
// those the client has already taken hero's blind for the new hand, so the
// settling stack is short by it — hand N was charged hand N+1's blind, and hand
// N+1 never saw its own. Measured on 5,585 hands of 1.6.0 data: a lone preflop
// fold in the big blind averaged -0.487bb where it must be exactly -1.00.
//
// `settle` below is the arithmetic of `settleHand`, so these pin the shape of
// the fix and not just the helper.
function settle({ baseline, stack, carry }) {
  const settleStack = stack + carry;
  return { resultBB: settleStack - baseline, nextBaseline: settleStack };
}

test('a fold in the big blind costs exactly the big blind', () => {
  // 100bb hero. The hand ends, hero folds having posted 1bb, and the settle
  // fires because the next hand was dealt — by which point hero has posted the
  // small blind for it and the stack reads 98.5.
  const carry = blindCarryBB(true, 0.5, true);
  const { resultBB, nextBaseline } = settle({ baseline: 100, stack: 98.5, carry });
  assert.equal(resultBB, -1, 'the hand pays its own blind, not the next one');
  assert.equal(nextBaseline, 99, 'and the next hand starts before its own blind');
});

test('the next hand then pays its own blind too', () => {
  // Continuing: hero folds the small blind, the next hand is dealt and hero
  // posts nothing on the button, so the stack reads 98.5 with no carry.
  const { resultBB } = settle({ baseline: 99, stack: 98.5, carry: blindCarryBB(true, 0, true) });
  assert.equal(resultBB, -0.5, 'the small blind lands on the hand that posted it');
});

test('a fold out of the blinds costs nothing', () => {
  // The failure this fixes was under the gun reading -0.494bb on average
  // because it was being charged the big blind hero posted for the next hand.
  const carry = blindCarryBB(true, 1, true);
  const { resultBB } = settle({ baseline: 100, stack: 99, carry });
  assert.equal(resultBB, 0, 'folding from a live position is free');
});

test('the grace path carries nothing while nothing has been posted', () => {
  // The gap after a sweep, before the client has taken anybody's blind: hero's
  // seat shows no cards, no fold marker and no chip, so it is not dealt in and
  // the settling stack is already right.
  assert.equal(blindCarryBB(false, 0, true), 0);
  const { resultBB } = settle({ baseline: 100, stack: 88, carry: blindCarryBB(false, 0, true) });
  assert.equal(resultBB, -12, 'a real loss settles unchanged');
});

test('the grace path carries the blind once it has been posted', () => {
  // Lifted from iyainaja44's 2026-08-21T23-49-49 frames, hand 5. Hero folds
  // under the gun with 42bb. The pot is swept (pot 0, stack 42), the small
  // blind posts (pot 0.5, stack 42), then hero's big blind posts — pot 1.5,
  // stack 41, a 1bb chip in front of hero — all with the table still reading
  // `no-hand`. The four-second grace expires there; the cards arrive six
  // seconds later. The old gate returned 0 on this path and the hand booked
  // -1, which is what every UTG fold on 1.7.0 averaged half the time.
  const heroDealtIn = true; // a chip in front is how the seat reads as dealt in
  const carry = blindCarryBB(heroDealtIn, 1, true);
  assert.equal(carry, 1);
  const { resultBB, nextBaseline } = settle({ baseline: 42, stack: 41, carry });
  assert.equal(resultBB, 0, 'the UTG fold is free — the blind belongs to the next hand');
  assert.equal(nextBaseline, 42, 'and the next hand starts before its own blind');
  // That next hand: hero folds the big blind, moves to the button, posts nothing.
  const next = settle({ baseline: nextBaseline, stack: 41, carry: blindCarryBB(false, 0, true) });
  assert.equal(next.resultBB, -1, 'so the big blind lands on the hand that posted it');
});

test('an unread bet is not a zero bet, and is never carried', () => {
  // Same rule as the stack guard above: this client draws no chips for a seat
  // that has not posted, which is indistinguishable from chips that were
  // missed. Guessing either way is how phantom money gets booked.
  assert.equal(blindCarryBB(true, 1, false), 0, 'no source means no evidence');
  assert.equal(blindCarryBB(true, Number.NaN, true), 0);
  assert.equal(blindCarryBB(true, -3, true), 0);
});

test('a voluntary bet cannot be carried back into the previous hand', () => {
  // If a pass somehow arrives late enough to see hero already raising in the
  // new hand, the old hand must not be credited with the raise. The cap is a
  // missed-blind post: a small and a big blind together.
  assert.equal(blindCarryBB(true, 12, true), MAX_BLIND_CARRY_BB);
  assert.equal(MAX_BLIND_CARRY_BB, 1.5);
});

test('results still telescope to the session net across a carry', () => {
  // The tripwire in settleHand compares the sum of per-hand results against the
  // stack's own story. The carry moves both sides together or it has broken the
  // thing it was meant to fix.
  let baseline = 100;
  let sum = 0;
  // Three hands: fold the BB, fold the SB, win 10bb on the button.
  const passes = [
    { stack: 98.5, carry: 0.5 }, // settled as the next hand was dealt
    { stack: 98.5, carry: 0 },   // settled on the grace, hero out of the blinds
    { stack: 108.5, carry: 0 },
  ];
  for (const p of passes) {
    const { resultBB, nextBaseline } = settle({ baseline, stack: p.stack, carry: p.carry });
    sum += resultBB;
    baseline = nextBaseline;
  }
  assert.equal(sum, 8.5, 'a blind, a blind and a 10bb pot');
  assert.equal(baseline - 100, 8.5, "and the stack's own story agrees");
});

// ── Bust, or a seat that emptied with chips in it ──────────────────────────
//
// When the client benches hero and prints no chips for five passes running,
// the autopilot used to write the stack to zero and book the hand as a bust,
// on the reasoning that a client does not bench a player who has chips. On the
// 2026-08-21 fleet round that path wrote 12 hands worth -605.8bb — a third of
// the whole cohort's net — and several of them had hero raising 2.5bb preflop
// with nothing else on the record before the seat emptied. A player who is
// moved, kicked or dropped still has their chips.
//
// The decision now goes through the same ceiling as every other pass: hero
// cannot lose more than the hand's pot ever held. `bench` is that call.
function bench(heldStack, potCeiling) {
  return reconcileStack({ stack: heldStack, pending: null }, 0, potCeiling, true, potCeiling).stack === 0;
}

test('a real bust is still booked — the pot accounts for the stack', () => {
  // nonamesign2 2026-08-18T00-49-34 hand 78: hero shoved the river, the pot
  // reached 357.5bb, and the seat emptied. That is a bust and it has to land,
  // or the loss appears nowhere — the 2026-08-16 failure, where a 75.5bb
  // stack-off was recorded as -5bb.
  assert.equal(bench(107, 357.5), true);
});

test('a 2.5bb preflop raise does not explain a 42bb seat', () => {
  // whaenth 2026-08-18T16-40-56 hand 15: `p:RAISE` and nothing else on the
  // record, then the seat emptied and -42.2bb was booked against it. The pot
  // this hand reached cannot have taken a 42bb stack.
  assert.equal(bench(42.2, 6), false);
});

test('the other unexplained seats from that round are all refused', () => {
  // xanntu 2026-08-19T15-24-13 h46, nonamesign2 h27, h13, h128 — each a small
  // preflop pot against a stack many times its size.
  for (const [held, pot] of [[64, 12], [32, 5], [31.5, 7], [28.5, 4]]) {
    assert.equal(bench(held, pot), false, `${held}bb must not be booked against a ${pot}bb pot`);
  }
});

test('a stack already known to be zero needs no pot at all', () => {
  // The ordinary bust: the hand settled at zero before the bench arrived, so
  // there is nothing left to book and no evidence is required.
  assert.equal(bench(0, 0), true);
});

test('an all-in that got there is booked even on a modest pot', () => {
  // Hero is short and shoves 12bb into a pot that reaches 26. The fall is
  // inside what the pot held, so it lands at once.
  assert.equal(bench(12, 26), true);
});
