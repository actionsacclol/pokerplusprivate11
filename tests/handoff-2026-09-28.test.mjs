// The 2026-09-28 evidence handoff: a week of one user's 2.6.1 hands, audited
// by their own analyser. Every rule here was a confirmed defect in that audit
// (research/handoff-2026-09-28 in the memory notes; the reply page lists the
// cases by OBS/ASK number). Each test names the case it pins.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyseStrength,
  commitBandOk,
  decide,
  describeSizing,
  estimateVillainRange,
  parseCards,
  presetsFromLabels,
  rangePercent,
} from './.build/poker.mjs';
import { HandHistoryBuilder } from './.build/hand-history.mjs';
import { DealtRingLock, HandEpoch } from './.build/stake-dealt-ring.mjs';

const c = (s) => parseCards(s);

// ── OBS-04: a pot-fraction button is a raise when there is a bet to answer ─

test('OBS-04: facing a bet, the Pot button is priced as call + pot-after-call, not pot', () => {
  const presets = presetsFromLabels(['33%', '50%', '75%', 'Pot']);
  // H345: turn, 4.5 to call into a displayed 31.5, engine wants 31.5.
  // The client's Pot button makes 4.5 + (31.5 + 4.5) = 40.5; its 75% button
  // makes 4.5 + 0.75 × 36 = 31.5 exactly.
  const raise = describeSizing('RAISE', 31.5, 31.5, 'turn', 150, presets, 4.5);
  assert.equal(raise.preset, '75%', 'the button that actually produces 31.5');
  assert.equal(raise.exactBB, 31.5);

  // H57: 4.4 to call into 34, engine wants 34. Pot would put in 42.8.
  const second = describeSizing('RAISE', 34, 34, 'turn', 92, presets, 4.4);
  assert.notEqual(second.preset, 'Pot', 'Pot is 42.8 here, 26% over the engine');
  assert.equal(second.preset, '75%');

  // Nothing to call: a bet, priced as it always was.
  assert.equal(describeSizing('BET', 10, 10, 'turn', 100, presets).preset, 'Pot');
  assert.equal(describeSizing('BET', 10, 10, 'turn', 100, presets, 0).preset, 'Pot');
});

// ── OBS-07: the board's pair is not hero's pair ────────────────────────────

test('OBS-07: a paired board with a kicker is labelled as high card, not top pair', () => {
  const cases = [
    ['Kh Th', 'Ah Ad Qd', /^K high on a paired board/],
    ['Ad Kh', '8s 8d 2s 6c', /^A high on a paired board/],
    ['Ks 4c', '7c 3d 7d 5d', /^K high on a paired board/],
  ];
  for (const [hero, board, re] of cases) {
    const s = analyseStrength(c(hero), c(board));
    assert.match(s.label, re, `${hero} on ${board}`);
    assert.doesNotMatch(s.label, /Top pair/);
    assert.equal(s.madeWithHoleCards, false);
    assert.equal(s.category, 1, 'the evaluator still scores it as a pair — only the reading changes');
  }
});

test('OBS-07: hands hero actually makes keep their labels', () => {
  const tptk = analyseStrength(c('As Ks'), c('Ah 7s 2d'));
  assert.match(tptk.label, /^Top pair, top kicker/);
  assert.equal(tptk.madeWithHoleCards, true);

  const overTwo = analyseStrength(c('Qs Qd'), c('Ah Ad 5c'));
  assert.match(overTwo.label, /^Two pair, As and Qs/);
  assert.equal(overTwo.madeWithHoleCards, true);

  const boat = analyseStrength(c('Ac 7h'), c('7c 7d Ah'));
  assert.equal(boat.madeWithHoleCards, true);

  const doublePaired = analyseStrength(c('Kd Qs'), c('Ah Ad 8s 8c 2d'));
  assert.match(doublePaired.label, /^K high on a double-paired board/);
  assert.equal(doublePaired.madeWithHoleCards, false);

  const tripsOnBoard = analyseStrength(c('Ac 4d'), c('7c 7d 7h'));
  assert.match(tripsOnBoard.label, /^Three of a kind on the board, A high/);
  assert.equal(tripsOnBoard.madeWithHoleCards, false);
});

test('OBS-07: the stack-off band no longer passes a bare kicker as top pair', () => {
  const kicker = analyseStrength(c('Kh Th'), c('Ah Ad Qd'));
  assert.equal(commitBandOk(kicker, 40, 1, 0.3), false, 'short-stack band, was true on the label');
  assert.equal(commitBandOk(kicker, 80, 1, 0.3), false, 'mid-stack heads-up dry board, was true on the label');
  const real = analyseStrength(c('As Ks'), c('Ah 7s 2d'));
  assert.equal(commitBandOk(real, 40, 1, 0.3), true);
  const boardTwoPair = analyseStrength(c('Kd Qs'), c('Ah Ad 8s 8c 2d'));
  assert.equal(commitBandOk(boardTwoPair, 80, 1, 0.3), false, 'two pair on the board is category 2 and used to pass outright');
});

// ── ASK-01: the raise is named by count ───────────────────────────────────

test('ASK-01: a raise over hero’s 4-bet is described as a 5-bet, not a 3-bet', () => {
  const spot = {
    hero: c('Qs Qd'),
    board: [],
    potBB: 46,
    toCallBB: 118,
    heroStackBB: 118,
    effectiveStackBB: 118,
    position: 'CO',
    seats: 6,
    villains: 1,
    villainPosition: 'BTN',
    villainWasAggressor: true,
    villainCalledPreflop: false,
    villainAggression: 2,
    facingPreflopRaise: true,
    facingThreeBet: true,
    committedBB: 29.8,
    preflopRaises: 4,
    style: 'balanced',
    readConfidence: 1,
    simIterations: 2000,
    seed: 7,
  };
  const d = decide(spot);
  const text = d.reasons.join(' ');
  assert.match(text, /4-bet/, `the count should reach the prose: ${text}`);
  assert.doesNotMatch(text, /4-bet against a 3-bet/);
});

// ── ASK-03: "checked to us" only once they have checked ───────────────────

test('ASK-03: hero first to act on the river does not get the "Checked river" subtraction', () => {
  const base = {
    position: 'BTN',
    seats: 6,
    wasPreflopAggressor: true,
    calledPreflop: false,
    streetAggression: 0,
    betToPot: 0,
    street: 'river',
  };
  const checked = estimateVillainRange({ ...base, villainChecked: true });
  const unknown = estimateVillainRange(base);
  const notYet = estimateVillainRange({ ...base, villainChecked: false });
  assert.equal(checked.label, 'Checked river');
  assert.equal(unknown.label, 'Checked river', 'absent keeps the old behaviour');
  assert.notEqual(notYet.label, 'Checked river');
  assert.ok(rangePercent(notYet) > rangePercent(checked), 'AA and KK are still in a range that has not acted');
});

// ── OBS-03 / OBS-06 / OBS-05: the hand-history builder ────────────────────

const seat = (index, name, over = {}) => ({
  index,
  name,
  stackBB: 100,
  betBB: 0,
  betSource: null,
  lastAction: null,
  empty: false,
  folded: false,
  dealtIn: true,
  active: false,
  dealer: false,
  hero: false,
  position: null,
  cards: [],
  ...over,
});
const read = (at, seats, over = {}) => ({ at, seats, board: [], potBB: 0, turn: 'theirs', heroIndex: 0, bigBlind: 1, smallBlind: 0.5, ...over });
const acts = (events) => events.filter((e) => e.kind === 'act').map((e) => `${e.seat}:${e.action}${e.amountBB ? e.amountBB : ''}`);
const chip = (betBB, stackBB) => ({ betBB, betSource: 'nearest', stackBB });

function threeHanded(mut = {}) {
  return [
    seat(0, 'hero', { hero: true, dealer: true, position: 'BTN', ...(mut[0] ?? {}) }),
    seat(1, 'sb', { position: 'SB', ...(mut[1] ?? {}) }),
    seat(2, 'bb', { position: 'BB', ...(mut[2] ?? {}) }),
  ];
}
const blinds = { 1: chip(0.5, 99.5), 2: chip(1, 99) };

test('OBS-06: chips appearing in front of an all-in seat are an award, never an act', () => {
  const hh = new HandHistoryBuilder();
  hh.feed(read(1000, threeHanded(blinds), { potBB: 1.5 }));
  // Big blind shoves 40 for its stack (it started with 100; make it 40).
  let out = hh.feed(read(2000, threeHanded({ ...blinds, 2: chip(40, 0) }), { potBB: 41.5 }));
  assert.deepEqual(acts(out), ['2:ALL-IN39']);
  // Hero calls, small blind folds.
  out = hh.feed(read(3000, threeHanded({ 0: chip(40, 60), 1: { ...blinds[1], folded: true, lastAction: 'Fold' }, 2: chip(40, 0) }), { potBB: 80.5 }));
  assert.deepEqual(acts(out), ['0:CALL40', '1:FOLD']);
  // Runout. Then the side pot lands in front of the all-in seat while the
  // main pot is still on display: not a river ALL-IN.
  const board = ['Ah', '7c', '2d', 'Ts', '3h'];
  hh.feed(read(4000, threeHanded({ 0: { stackBB: 60 }, 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 0 } }), { board, potBB: 80.5 }));
  out = hh.feed(read(5000, threeHanded({ 0: { stackBB: 60 }, 1: { stackBB: 99.5, folded: true }, 2: chip(40, 0) }), { board, potBB: 80.5 }));
  assert.deepEqual(acts(out), [], 'the all-in seat cannot act; those chips are the pot coming back');
});

test('OBS-03: a fold marker after the river betting has closed is a muck, not a fold', () => {
  const hh = new HandHistoryBuilder();
  const board = ['Ah', '7c', '2d', 'Ts', '3h'];
  hh.feed(read(1000, threeHanded(blinds), { potBB: 1.5 }));
  hh.feed(read(2000, threeHanded({ ...blinds, 0: chip(3, 97) }), { potBB: 4.5 }));
  hh.feed(read(3000, threeHanded({ 0: chip(3, 97), 1: { ...blinds[1], folded: true, lastAction: 'Fold' }, 2: chip(3, 97) }), { potBB: 6.5 }));
  // River straight away for brevity: big blind checks, hero bets 8, big blind calls.
  let out = hh.feed(read(4000, threeHanded({ 0: { stackBB: 97 }, 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 97, lastAction: 'Check' } }), { board, potBB: 6.5 }));
  assert.deepEqual(acts(out), ['2:CHECK']);
  out = hh.feed(read(5000, threeHanded({ 0: chip(8, 89), 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 97, lastAction: 'Check' } }), { board, potBB: 14.5 }));
  assert.deepEqual(acts(out), ['0:BET8'], 'a pot-sized opening bet by a seat with no clock marker is a bet, not the award');
  out = hh.feed(read(6000, threeHanded({ 0: chip(8, 89), 1: { stackBB: 99.5, folded: true }, 2: chip(8, 89) }), { board, potBB: 22.5 }));
  assert.deepEqual(acts(out), ['2:CALL8']);
  // Showdown: hero loses, hero's cards are taken away and the seat reads folded.
  out = hh.feed(read(7000, threeHanded({ 0: { ...chip(8, 89), folded: true }, 1: { stackBB: 99.5, folded: true }, 2: { ...chip(8, 89), cards: ['Tc', '3c'] } }), { board, potBB: 22.5 }));
  assert.deepEqual(acts(out), [], 'hero paid the call; the marker afterwards is the muck');
  assert.ok(out.some((e) => e.kind === 'cards' && e.seat === 2));
});

test('OBS-03: an all-in seat whose cards clear is not written as a fold', () => {
  const hh = new HandHistoryBuilder();
  hh.feed(read(1000, threeHanded(blinds), { potBB: 1.5 }));
  hh.feed(read(2000, threeHanded({ ...blinds, 2: chip(40, 0) }), { potBB: 41.5 }));
  hh.feed(read(3000, threeHanded({ 0: chip(40, 60), 1: { ...blinds[1], folded: true, lastAction: 'Fold' }, 2: chip(40, 0) }), { potBB: 80.5 }));
  const out = hh.feed(read(4000, threeHanded({ 0: { stackBB: 60 }, 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 0, folded: true } }), { board: ['Ah', '7c', '2d'], potBB: 80.5 }));
  assert.deepEqual(acts(out), []);
});

test('OBS-05: a stack that rises mid-hand with the pot unchanged is funding, not result', () => {
  const hh = new HandHistoryBuilder();
  hh.feed(read(1000, threeHanded(blinds), { potBB: 1.5 }));
  hh.feed(read(2000, threeHanded({ ...blinds, 0: chip(3, 97) }), { potBB: 4.5 }));
  hh.feed(read(3000, threeHanded({ 0: chip(3, 97), 1: { ...blinds[1], folded: true, lastAction: 'Fold' }, 2: chip(3, 97) }), { potBB: 6.5 }));
  const flop = { board: ['Ah', '7c', '2d'], potBB: 6.5 };
  hh.feed(read(4000, threeHanded({ 0: { stackBB: 97 }, 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 97 } }), flop));
  // The client tops hero up by 73 with the pot still on the table.
  hh.feed(read(5000, threeHanded({ 0: { stackBB: 170 }, 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 97 } }), flop));
  // Big blind takes it down; pot swept.
  const out = hh.feed(read(6000, threeHanded({ 0: { stackBB: 170 }, 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 103.5 } }), { potBB: 0, turn: 'no-hand' }));
  const end = out.find((e) => e.kind === 'hand-end');
  assert.ok(end);
  const hero = end.results.find((r) => r.seat === 0);
  assert.equal(hero.deltaBB, -3, 'the hand cost the 3 that went in, not -3 + 73');
  assert.equal(hero.fundedBB, 73);
  assert.deepEqual(end.winners, [2]);
  assert.equal(end.rakeBB, 0);
});

test('OBS-06: the matched pot leaves out the uncalled part of a shove, and the return is not funding', () => {
  const hh = new HandHistoryBuilder();
  // Big blind has 35 in total.
  hh.feed(read(1000, threeHanded({ ...blinds, 2: chip(1, 34) }), { potBB: 1.5 }));
  // Hero shoves 100.
  let out = hh.feed(read(2000, threeHanded({ ...blinds, 0: chip(100, 0), 2: chip(1, 34) }), { potBB: 101.5 }));
  assert.deepEqual(acts(out), ['0:ALL-IN100']);
  // Small blind folds, big blind calls all-in for 35.
  out = hh.feed(read(3000, threeHanded({ 0: chip(100, 0), 1: { ...blinds[1], folded: true, lastAction: 'Fold' }, 2: chip(35, 0) }), { potBB: 135.5 }));
  assert.deepEqual(acts(out), ['1:FOLD', '2:ALL-IN34']);
  // The uncalled 65 comes back to hero: stack up, pot down by the same.
  out = hh.feed(read(4000, threeHanded({ 0: chip(35, 65), 1: { stackBB: 99.5, folded: true }, 2: chip(35, 0) }), { potBB: 70.5 }));
  assert.deepEqual(acts(out), []);
  hh.feed(read(5000, threeHanded({ 0: { stackBB: 65 }, 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 0 } }), { board: ['Ah', '7c', '2d', 'Ts', '3h'], potBB: 70.5 }));
  out = hh.feed(read(6000, threeHanded({ 0: { stackBB: 65 }, 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 70.5 } }), { potBB: 0, turn: 'no-hand' }));
  const end = out.find((e) => e.kind === 'hand-end');
  assert.equal(end.potBB, 135.5, 'the display figure keeps the uncalled excess');
  assert.equal(end.matchedPotBB, 70.5, 'what was actually played for');
  const hero = end.results.find((r) => r.seat === 0);
  assert.equal(hero.deltaBB, -35);
  assert.equal(hero.fundedBB, undefined, 'the returned 65 is explained by the pot falling');
});

test('the builder answers what hero’s vantage cannot: raise count, street aggression, who has acted, start stacks', () => {
  const hh = new HandHistoryBuilder();
  hh.feed(read(1000, threeHanded(blinds), { potBB: 1.5 }));
  assert.deepEqual([...hh.startStacks().entries()], [[0, 100], [1, 100], [2, 100]]);
  assert.equal(hh.preflopRaises(), 0);
  hh.feed(read(2000, threeHanded({ ...blinds, 0: chip(3, 97) }), { potBB: 4.5 }));
  assert.equal(hh.preflopRaises(), 1, 'the open');
  hh.feed(read(3000, threeHanded({ 0: chip(3, 97), 1: chip(10, 90), ...{ 2: blinds[2] } }), { potBB: 14.5 }));
  assert.equal(hh.preflopRaises(), 2, 'the 3-bet');
  hh.feed(read(4000, threeHanded({ 0: chip(3, 97), 1: chip(10, 90), 2: { ...blinds[2], folded: true, lastAction: 'Fold' } }), { potBB: 14.5 }));
  hh.feed(read(5000, threeHanded({ 0: chip(10, 90), 1: chip(10, 90), 2: { stackBB: 99, folded: true } }), { potBB: 21.5 }));
  // Flop: seat 1 bets 5, then (a third player would raise; here seat 1's bet
  // is the only aggression) — hero has not acted, seat 1 has.
  const flop = { board: ['Ah', '7c', '2d'], potBB: 21.5 };
  hh.feed(read(6000, threeHanded({ 0: { stackBB: 90 }, 1: { stackBB: 90 }, 2: { stackBB: 99, folded: true } }), flop));
  assert.equal(hh.streetAggressiveActs(0), 0);
  hh.feed(read(7000, threeHanded({ 0: { stackBB: 90 }, 1: chip(5, 85), 2: { stackBB: 99, folded: true } }), { ...flop, potBB: 26.5 }));
  assert.equal(hh.streetAggressiveActs(0), 1, 'one bet by an opponent');
  assert.equal(hh.seatActed(1), true);
  assert.equal(hh.seatActed(0), false);
  assert.equal(hh.preflopRaises(), 2, 'the preflop count survives the street change');
});

test('a villain raising another villain’s bet counts as two aggressive acts on the street', () => {
  const hh = new HandHistoryBuilder();
  const four = (mut = {}) => [
    seat(0, 'hero', { hero: true, position: 'CO', ...(mut[0] ?? {}) }),
    seat(1, 'btn', { dealer: true, position: 'BTN', ...(mut[1] ?? {}) }),
    seat(2, 'sb', { position: 'SB', ...(mut[2] ?? {}) }),
    seat(3, 'bb', { position: 'BB', ...(mut[3] ?? {}) }),
  ];
  const b = { 2: chip(0.5, 99.5), 3: chip(1, 99) };
  hh.feed(read(1000, four(b), { potBB: 1.5 }));
  // Everybody limps to the flop.
  hh.feed(read(2000, four({ ...b, 0: chip(1, 99), 1: chip(1, 99), 2: chip(1, 99), 3: chip(1, 99) }), { potBB: 4 }));
  const flop = { board: ['Kd', '9s', '4c'], potBB: 4 };
  hh.feed(read(3000, four({ 0: { stackBB: 99 }, 1: { stackBB: 99 }, 2: { stackBB: 99 }, 3: { stackBB: 99 } }), flop));
  // Small blind bets 6, big blind raises to 12, hero to act.
  hh.feed(read(4000, four({ 0: { stackBB: 99 }, 1: { stackBB: 99 }, 2: chip(6, 93), 3: { stackBB: 99 } }), { ...flop, potBB: 10 }));
  hh.feed(read(5000, four({ 0: { stackBB: 99 }, 1: { stackBB: 99 }, 2: chip(6, 93), 3: chip(12, 87) }), { ...flop, potBB: 22 }));
  assert.equal(hh.streetAggressiveActs(0), 2, 'a bet and a raise, neither hero’s');
});

// ── OBS-01: the ring is held for the hand ─────────────────────────────────

test('OBS-01: a seat that folds stays in the ring until the next deal', () => {
  const lock = new DealtRingLock();
  const ring = [0, 1, 2, 3];
  const pass = (dealt, empty = []) =>
    ring.map((i) => ({ index: i, name: `p${i}`, empty: empty.includes(i), dealtNow: dealt.includes(i) }));
  assert.deepEqual(lock.resolve('t#1', ring, pass([0, 1, 2, 3])), [0, 1, 2, 3]);
  // The button folds: no cards, no chip, no marker.
  assert.deepEqual(lock.resolve('t#1', ring, pass([0, 1, 2])), [0, 1, 2, 3], 'still in the hand, still holds a position');
  // A seat seen late (its card backs drew a pass after the others) joins.
  const lateLock = new DealtRingLock();
  assert.deepEqual(lateLock.resolve('t#2', ring, pass([0, 1])), [0, 1]);
  assert.deepEqual(lateLock.resolve('t#2', ring, pass([0, 1, 2])), [0, 1, 2]);
  // Leaving the table drops the seat; a new occupant is not the old player.
  assert.deepEqual(lock.resolve('t#1', ring, pass([0, 1, 2], [3])), [0, 1, 2]);
  const swapped = pass([0, 1, 2]);
  swapped[2] = { ...swapped[2], name: 'somebody-else', dealtNow: false };
  assert.deepEqual(lock.resolve('t#1', ring, swapped), [0, 1]);
  // The next deal starts from what is dealt now.
  assert.deepEqual(lock.resolve('t#3', ring, pass([1, 2, 3])), [1, 2, 3]);
});

test('OBS-01: a hand epoch turns over on the deal, on a board reset and on a table change', () => {
  const ep = new HandEpoch();
  const idle = ep.observe('t', false, 0);
  assert.equal(ep.observe('t', false, 0), idle, 'still between hands');
  const dealt = ep.observe('t', true, 0);
  assert.notEqual(dealt, idle);
  assert.equal(ep.observe('t', true, 3), dealt, 'the flop is the same hand');
  assert.equal(ep.observe('t', true, 5), dealt);
  const next = ep.observe('t', true, 0);
  assert.notEqual(next, dealt, 'a new hand dealt straight over the last one');
  assert.notEqual(ep.observe('u', true, 0), next, 'another table');
});
