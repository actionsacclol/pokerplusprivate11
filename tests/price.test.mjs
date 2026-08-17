// What a call costs, and which evidence decides it.
//
// Two failures live here and they pull in opposite directions, which is why
// both are pinned rather than one being traded for the other:
//
//  - a priced call read as free, which is how the solver came to treat a bet as
//    a free card and play a whole hand off the wrong number; and
//  - a free street read as priced, which is how a checkable flop stopped the
//    run with "there is no Call button on screen" — a real session, and the
//    reason the derivation no longer gets to outvote the action bar.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readBlinds, readPot, readPrice } from './.build/stake-price.mjs';

/** The action bar as the extractor hands it over. */
const bar = (...labels) => labels.map((label) => ({ label, disabled: false }));

test('the Call button is the price, exactly as labelled', () => {
  const p = readPrice({ buttons: bar('Fold', 'Call0.38', 'Raise0.76'), ours: true, maxBet: 0.38, heroBet: 0 });
  assert.equal(p.toCall, 0.38);
  assert.equal(p.source, 'call-button');
  assert.equal(p.blocking, null);
});

test('a stale chip cannot invent a price on a street the client says is free', () => {
  // The session that produced this test. Flop, everybody checked, and one seat
  // still had its preflop chip drawn beside it — booked to that seat by
  // position, because that is the only way bet ownership can be decided. Hero's
  // own chip did not read at all, so `maxBet - heroBet` came out at a big
  // blind. The bar said Check. The bar is right.
  const p = readPrice({ buttons: bar('Bet0.02', 'Check', 'Fold'), ours: true, maxBet: 0.02, heroBet: 0 });
  assert.equal(p.toCall, 0);
  assert.equal(p.source, 'check-button');
  assert.equal(p.blocking, null, 'a checkable street must not stop the run');
});

test("hero's own blind failing to read does not turn a limped pot into a price", () => {
  // The preflop shape of the same miss: hero is the big blind, the limpers
  // matched it, and hero's posted chip is the one the read lost.
  const p = readPrice({ buttons: bar('Check', 'Bet0.10', 'Fold'), ours: true, maxBet: 0.1, heroBet: 0 });
  assert.equal(p.toCall, 0);
  assert.equal(p.blocking, null);
});

test('a Call on screen with a price of nothing still refuses to produce a read', () => {
  // The original invariant, untouched. An unparsed amount must never surface as
  // a free card.
  const p = readPrice({ buttons: bar('Fold', 'Call'), ours: true, maxBet: 0, heroBet: 0 });
  assert.equal(p.blocking !== null, true);
  assert.match(p.blocking, /offering a Call/i);
  assert.match(p.blocking, /Fold, Call/, 'the blocking message names the buttons actually seen');
});

test('`Call 0` is a check wearing another label, not a broken read', () => {
  for (const label of ['Call0', 'Call 0.00', 'Call $0']) {
    const p = readPrice({ buttons: bar('Fold', label), ours: true, maxBet: 0, heroBet: 0 });
    assert.equal(p.toCall, 0, label);
    assert.equal(p.blocking, null, `${label} must not read as a priced call`);
  }
});

test('a call too big to call is labelled All in, and that is not a broken read', () => {
  // With no Call button and no Check, the price has to come from the chips —
  // this is the one shape where the derivation is the only evidence there is,
  // and blocking it would refuse every short stack facing a shove.
  const p = readPrice({ buttons: bar('Fold', 'All in12.50'), ours: true, maxBet: 40, heroBet: 0 });
  assert.equal(p.toCall, 40);
  assert.equal(p.source, 'bets');
  assert.equal(p.blocking, null);
});

test('a price with no button of any kind behind it is unreadable, and says so', () => {
  const p = readPrice({ buttons: [], ours: true, maxBet: 2, heroBet: 0 });
  assert.equal(p.blocking !== null, true);
  assert.match(p.blocking, /no action button/i);
  assert.match(p.blocking, /none/, 'an empty bar is reported as empty rather than omitted');
});

test('a disabled button is not on offer', () => {
  // The client greys the bar out between decisions. A disabled Check is not the
  // client saying the card is free, and a disabled Call is not a price.
  const p = readPrice({
    buttons: [
      { label: 'Check', disabled: true },
      { label: 'Fold', disabled: true },
    ],
    ours: true,
    maxBet: 2,
    heroBet: 0,
  });
  assert.equal(p.toCall, 2);
  assert.equal(p.source, 'bets');
});

test('the chips decide it on everybody else turn, where there is no bar to ask', () => {
  const p = readPrice({ buttons: [], ours: false, maxBet: 3, heroBet: 1 });
  assert.equal(p.toCall, 2);
  assert.equal(p.source, 'bets');
  assert.equal(p.blocking, null, 'nothing is being acted on, so nothing is blocked');
});

test('the blinds are the pot, not twice the blinds', () => {
  // Ground truth, and the measurement that overturned the old rule: with 0.5
  // and 1 posted and nobody yet to act, the client's readout is 1.5 — it counts
  // the chips in front of people already. Adding them made it 3.
  assert.equal(readPot(1.5, 1.5), 1.5);
});

test('a chip the client has not swept yet is not extra money', () => {
  // Flop, everybody checked, one stale preflop chip still drawn beside a seat.
  // It is already inside the 6bb the client is reporting.
  assert.equal(readPot(6, 1), 6);
});

test('a live bet is inside the readout too, so a raise is priced off the real pot', () => {
  assert.equal(readPot(8, 2), 8);
});

test("hero's own chip failing to read cannot shrink the pot", () => {
  // The miss that started this: hero is the big blind and their posted chip did
  // not read. The readout never depended on it, so nothing is lost.
  assert.equal(readPot(1.5, 1), 1.5);
});

test('the chips are a floor when the readout is missing', () => {
  // First frame of a hand, or a readout that did not parse. A pot of zero with
  // money visibly on the table is worse than the money on the table.
  assert.equal(readPot(0, 1.5), 1.5);
  assert.equal(readPot(0, 0), 0, 'and nothing on either side is still nothing');
});

test('a price is never negative, however the chips read', () => {
  // Hero having more in front of them than anyone else is a normal moment — the
  // read can land between a raise and the client redrawing the others — and it
  // owes nothing rather than owing a negative amount.
  const p = readPrice({ buttons: [], ours: false, maxBet: 1, heroBet: 4 });
  assert.equal(p.toCall, 0);
});

// ── The stake ─────────────────────────────────────────────────────────────
//
// A blind pair is believed as a pair or not at all. The page-side scan used to
// keep the last `.value` shaped like "n/n" with only `bb > sb` guarding it, so a
// stray "0/1" produced bigBlind = 1 on a 0.02 table — and the mid-session stake
// guard read that as a stake change and ended the run. Ten sessions, ~280 hands,
// two of them while ahead.

test('a real stake reads as itself', () => {
  assert.deepEqual(readBlinds(0.01, 0.02), { smallBlind: 0.01, bigBlind: 0.02 });
  assert.deepEqual(readBlinds(0.05, 0.1), { smallBlind: 0.05, bigBlind: 0.1 });
  assert.deepEqual(readBlinds(1, 2), { smallBlind: 1, bigBlind: 2 });
  // Rooms do spread 2.5x, so the ratio window has to reach it.
  assert.deepEqual(readBlinds(0.02, 0.05), { smallBlind: 0.02, bigBlind: 0.05 });
});

test('the "0/1" element that ended ten sessions is refused', () => {
  assert.equal(readBlinds(0, 1), null, 'a zero small blind is not a small blind');
});

test('a counter that happens to look like a stake is refused', () => {
  assert.equal(readBlinds(5, 6), null, 'a 5/6 seat counter is not a 1.2x stake');
  assert.equal(readBlinds(1, 9), null, 'a 1/9 ratio is not a stake anybody spreads');
  assert.equal(readBlinds(2, 2), null, 'the big blind is bigger than the small one');
  assert.equal(readBlinds(3, 1), null, 'and never smaller');
});

test('a blind that was never printed stays unread', () => {
  assert.equal(readBlinds(null, null), null);
  assert.equal(readBlinds(0.01, null), null, 'half a pair is not a stake');
  assert.equal(readBlinds(null, 0.02), null);
  assert.equal(readBlinds(NaN, 0.02), null);
  assert.equal(readBlinds(-0.01, 0.02), null);
});
