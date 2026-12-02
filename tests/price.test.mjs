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
import { readBlinds, readPot, readPrice, resolveStake } from './.build/stake-price.mjs';
import { evBet, evCall, rakeOf } from './.build/poker.mjs';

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

// ── Carrying the stake across a pass that could not read it ──────────────
//
// AnteUp7899 2026-09-13T01-00-23: the first pass read 25/50, every later one
// read nothing, and the table fell back to chipsPerBB = 1. Five hands were
// booked at their chip deltas (−5, −5, −53.5, −30, −7.5 = "−101bb"), the
// 100bb stop-loss fired, and the real loss was 106 chips.

test('a pass that reads the blinds is believed as read, never as carried', () => {
  const now = { smallBlind: 0.05, bigBlind: 0.1 };
  assert.deepEqual(resolveStake(now, { smallBlind: 25, bigBlind: 50, tableId: '1575161' }, '1575161'), {
    stake: now,
    carried: false,
  });
});

test('a failed read at the same table keeps the last stake that read there', () => {
  const last = { smallBlind: 25, bigBlind: 50, tableId: '1575161' };
  assert.deepEqual(resolveStake(null, last, '1575161'), { stake: { smallBlind: 25, bigBlind: 50 }, carried: true });
});

test('a failed read at a different table, or before any read, gets no stake', () => {
  const last = { smallBlind: 25, bigBlind: 50, tableId: '1575161' };
  assert.deepEqual(resolveStake(null, last, '1414002'), { stake: null, carried: false }, 'not the same table');
  assert.deepEqual(resolveStake(null, null, '1575161'), { stake: null, carried: false }, 'nothing ever read');
});

// ── Antes are dead money, not limpers ─────────────────────────────────────
//
// The engine infers preflop limpers from how far the pot exceeds the dead
// money, and every site assumed 1.5 — a half-blind plus a blind. Making the
// blind regex accept "25/50/5" (2026-09-13) let ante tables reach that
// arithmetic for the first time, where the ante everybody posted reads as a
// limper who is not there: an iso sized for a phantom field, and a big blind
// "attacking limpers" on a folded-around pot.

test('a stake with an ante still reads as its blinds', () => {
  assert.deepEqual(readBlinds(25, 50), { smallBlind: 25, bigBlind: 50 });
});

test('the dead money on an ante table is the blinds plus every ante', () => {
  // 8-handed, 0.1bb ante: 1.5 + 0.8 = 2.3bb before anybody acts.
  const dead = (sb, bb, ante, dealtIn) => sb / bb + 1 + (ante > 0 ? (ante / bb) * dealtIn : 0);
  assert.equal(dead(0.05, 0.1, 0.01, 8).toFixed(2), '2.30');
  // No ante: exactly the 1.5 the engine always assumed.
  assert.equal(dead(0.05, 0.1, 0, 6), 1.5);
  // A room that spreads 0.02/0.05 posts 0.4bb in the small, not 0.5.
  assert.equal(dead(0.02, 0.05, 0, 6).toFixed(2), '1.40');
});

// ── The house's cut, in the pricing ───────────────────────────────────────
//
// The engine could not see the rake at all: `grep -rn rake shared/` hit only
// the recorder. Measured on two independent 1.8.0 exports, hero pays 21-26
// bb/100 while netting about +4 — so the bot was pricing every call against a
// pot it would only collect part of, and undervaluing every pot it could take
// down before a flop, which the house never touches.

test('a call is worth less when the pot will be taxed', () => {
  const free = evCall(0.5, 10, 5);
  const raked = evCall(0.5, 10, 5, 0.07);
  assert.ok(raked < free, 'the same call cannot be worth more at a raked table');
  assert.equal(evCall(0.5, 10, 5, 0), free, 'no rake reproduces the old number exactly');
});

test('the risk is paid in full and only the winnings are taxed', () => {
  // 50% to win 10, paying 5. Free: 0.5*10 - 0.5*5 = 2.5.
  // At 7%: 0.5*10*0.93 - 0.5*5 = 2.15.
  assert.equal(evCall(0.5, 10, 5).toFixed(4), '2.5000');
  assert.equal(evCall(0.5, 10, 5, 0.07).toFixed(4), '2.1500');
});

test('a preflop pot taken down before a flop is collected whole', () => {
  // The asymmetry that makes aggression genuinely more valuable: the fold-out
  // branch is untaxed, the called-and-won branch is not.
  const uncontestedFree = evBet(3, 4, 1, 0.5, 0.07, 0);
  const uncontestedTaxed = evBet(3, 4, 1, 0.5, 0.07, 0.07);
  assert.ok(uncontestedFree > uncontestedTaxed, 'no flop, no drop must favour the bet that ends it');
  assert.equal(uncontestedFree.toFixed(4), '4.0000', 'the whole pot, with certainty of a fold');
});

test('rake never turns a bet into a better bet', () => {
  const free = evBet(5, 10, 0.4, 0.5);
  const raked = evBet(5, 10, 0.4, 0.5, 0.07, 0.07);
  assert.ok(raked < free);
});

test('a nonsense rake cannot invert a price', () => {
  assert.equal(evCall(0.5, 10, 5, NaN).toFixed(4), '2.5000', 'not a number is no rake');
  assert.equal(evCall(0.5, 10, 5, -1).toFixed(4), '2.5000', 'negative is no rake');
  // Clamped at half the pot, so a broken cap table cannot make winning worthless.
  assert.ok(evCall(1, 10, 0, 5) >= 5);
});

test('the cap makes a big pot proportionally cheaper to win', () => {
  const small = rakeOf(100, true) / 100;
  const huge = rakeOf(2000, true) / 2000;
  assert.ok(huge < small, 'once the cap binds the effective rate falls');
});

// ── A rounded Call label, and the exact chips beside it ──────────────────────
//
// "Call2.40K" is the client rounding to ten chips. The button decides there is
// a call; when the chips on the felt say the same thing to within that
// rounding, they are the exact price.

test('an abbreviated Call is priced from the chips when they agree with it', () => {
  const p = readPrice({ buttons: bar('Fold', 'Call2.44K', 'Raise4.88K'), ours: true, maxBet: 2437, heroBet: 0 });
  assert.equal(p.toCall, 2437);
  assert.equal(p.source, 'call-button');
  assert.equal(p.blocking, null);
});

test('an abbreviated Call stands on its own when the chips disagree or are missing', () => {
  // Hero is short: the bet is 9,000 but the call is for the 2,400 hero has.
  const short = readPrice({ buttons: bar('Fold', 'Call2.40K'), ours: true, maxBet: 9000, heroBet: 0 });
  assert.equal(short.toCall, 2400);
  // The chips did not read at all.
  const blind = readPrice({ buttons: bar('Fold', 'Call2K', 'Raise4K'), ours: true, maxBet: 0, heroBet: 0 });
  assert.equal(blind.toCall, 2000);
  assert.equal(blind.blocking, null);
});

test('an exact Call label is never second-guessed by the chips', () => {
  const p = readPrice({ buttons: bar('Fold', 'Call600', 'Raise1200'), ours: true, maxBet: 610, heroBet: 0 });
  assert.equal(p.toCall, 600);
});
