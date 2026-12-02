// The hand-history builder: table reads in, everybody's actions out.
//
// Synthetic reads, one per action, in the shape the extractor produces. The
// real validation is the replay of recorded frames (research/hand-history.md);
// these pin the inference rules so a change to one shows up as a failure here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HandHistoryBuilder } from './.build/hand-history.mjs';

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

// Three-handed: seat 0 hero on the button, seat 1 small blind, seat 2 big blind.
function threeHanded(mut = {}) {
  return [
    seat(0, 'hero', { hero: true, dealer: true, position: 'BTN', ...(mut[0] ?? {}) }),
    seat(1, 'sb', { position: 'SB', ...(mut[1] ?? {}) }),
    seat(2, 'bb', { position: 'BB', ...(mut[2] ?? {}) }),
  ];
}

test('a hand opens with a roster and the blinds as posts', () => {
  const hh = new HandHistoryBuilder();
  const out = hh.feed(read(1000, threeHanded({ 1: { betBB: 0.5, betSource: 'nearest', stackBB: 99.5 }, 2: { betBB: 1, betSource: 'nearest', stackBB: 99 } }), { potBB: 1.5 }));
  assert.equal(out[0].kind, 'hand-start');
  assert.equal(out[0].button, 0);
  assert.deepEqual(out[0].seats.map((s) => [s.seat, s.stackBB]), [[0, 100], [1, 100], [2, 100]], 'stacks at the deal include the chips posted');
  assert.deepEqual(acts(out), ['1:POST0.5', '2:POST1']);
});

test('a raise, a call, a fold and a pot pushed to the winner', () => {
  const hh = new HandHistoryBuilder();
  const blinds = { 1: { betBB: 0.5, betSource: 'nearest', stackBB: 99.5 }, 2: { betBB: 1, betSource: 'nearest', stackBB: 99 } };
  hh.feed(read(1000, threeHanded({ ...blinds, 0: { active: true } }), { potBB: 1.5 }));
  // Hero raises to 3 after two seconds on the clock.
  let out = hh.feed(read(3000, threeHanded({ ...blinds, 0: { betBB: 3, betSource: 'nearest', stackBB: 97 }, 1: { ...blinds[1], active: true } }), { potBB: 4.5 }));
  assert.deepEqual(acts(out), ['0:RAISE3']);
  assert.equal(out[0].thinkMs, 2000);
  assert.equal(out[0].potBB, 1.5, 'the pot before the action');
  // Small blind folds, big blind calls — both in one read.
  out = hh.feed(read(4000, threeHanded({ 0: { betBB: 3, betSource: 'nearest', stackBB: 97 }, 1: { betBB: 0.5, betSource: 'nearest', stackBB: 99.5, folded: true }, 2: { betBB: 3, betSource: 'nearest', stackBB: 97 } }), { potBB: 6.5 }));
  assert.deepEqual(acts(out), ['1:FOLD', '2:CALL2']);
  // Flop: big blind checks (badge), hero bets 4, big blind folds, pot pushed to hero.
  out = hh.feed(read(5000, threeHanded({ 0: { stackBB: 97 }, 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 97, lastAction: 'Check' } }), { board: ['Ah', '7c', '2d'], potBB: 6.5 }));
  assert.deepEqual(acts(out), ['2:CHECK']);
  assert.equal(out[0].street, 'flop');
  out = hh.feed(read(6000, threeHanded({ 0: { stackBB: 93, betBB: 4, betSource: 'nearest' }, 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 97, lastAction: 'Check' } }), { board: ['Ah', '7c', '2d'], potBB: 10.5 }));
  assert.deepEqual(acts(out), ['0:BET4']);
  // The fold and the award arrive together: hero's chips in front jump by the pot. That is not a raise.
  out = hh.feed(read(7000, threeHanded({ 0: { stackBB: 93, betBB: 10.5, betSource: 'nearest' }, 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 97, folded: true, lastAction: 'Fold' } }), { board: ['Ah', '7c', '2d'], potBB: 10.5 }));
  assert.deepEqual(acts(out), ['2:FOLD']);
  // Cards gone, pot swept, stacks updated: the hand closes with results and rake.
  out = hh.feed(read(8000, threeHanded({ 0: { stackBB: 103 }, 1: { stackBB: 99.5, folded: true }, 2: { stackBB: 97 } }), { potBB: 0, turn: 'no-hand' }));
  const end = out.find((e) => e.kind === 'hand-end');
  assert.ok(end);
  assert.equal(end.closedBy, 'award');
  assert.deepEqual(end.results.map((r) => [r.seat, r.deltaBB]), [[0, 3], [1, -0.5], [2, -3]]);
  assert.equal(end.rakeBB, 0.5, 'the table lost half a blind to the house');
  assert.deepEqual(end.winners, [0]);
  assert.equal(end.potBB, 10.5);
});

test('a seat the action passed by must have checked, and a stale badge is not a new check', () => {
  const hh = new HandHistoryBuilder();
  // Flop already: seat 1 acts first postflop, seat 2 next, hero last.
  const flop = { board: ['Kd', '9s', '4c'], potBB: 9 };
  hh.feed(read(1000, threeHanded({ 1: { lastAction: 'Check' }, 2: { lastAction: 'Check' } }), { ...flop, turn: 'theirs' }));
  // Seat 2 bets before any read caught seat 1 acting: seat 1 checked.
  let out = hh.feed(read(2000, threeHanded({ 1: { lastAction: 'Check' }, 2: { betBB: 5, betSource: 'nearest', stackBB: 95 } }), flop));
  assert.deepEqual(acts(out), ['1:CHECK', '2:BET5']);
  assert.equal(out[0].via, 'order');
  // Turn: seat 1's "Check" badge is still there from the flop. Not a check —
  // and the hero, whose flop call was never read, is not invented either.
  out = hh.feed(read(3000, threeHanded({ 1: { lastAction: 'Check' }, 2: { stackBB: 95 }, 0: { stackBB: 95 } }), { board: ['Kd', '9s', '4c', '2h'], potBB: 19 }));
  assert.deepEqual(acts(out), []);
  // Seat 2 bets the turn: seat 1, passed by again, checked again.
  out = hh.feed(read(4000, threeHanded({ 1: { lastAction: 'Check' }, 2: { betBB: 10, betSource: 'nearest', stackBB: 85 }, 0: { stackBB: 95 } }), { board: ['Kd', '9s', '4c', '2h'], potBB: 29 }));
  assert.deepEqual(acts(out), ['1:CHECK', '2:BET10']);
});

test('shown cards are recorded once, and a hand dealt over an unfinished one closes it', () => {
  const hh = new HandHistoryBuilder();
  hh.feed(read(1000, threeHanded(), { potBB: 1.5 }));
  let out = hh.feed(read(2000, threeHanded({ 2: { cards: ['As', 'Kd'] } }), { board: ['Kd', '9s', '4c', '2h', '7d'], potBB: 20 }));
  const shown = out.filter((e) => e.kind === 'cards');
  assert.equal(shown.length, 1);
  assert.deepEqual(shown[0].cards, ['As', 'Kd']);
  out = hh.feed(read(3000, threeHanded({ 2: { cards: ['As', 'Kd'] } }), { board: ['Kd', '9s', '4c', '2h', '7d'], potBB: 20 }));
  assert.equal(out.filter((e) => e.kind === 'cards').length, 0, 'not repeated');
  // A fresh deal with an empty board while the old hand never saw its pot cleared.
  out = hh.feed(read(4000, threeHanded({ 1: { betBB: 0.5, betSource: 'nearest' }, 2: { betBB: 1, betSource: 'nearest' } }), { board: [], potBB: 1.5 }));
  assert.equal(out[0].kind, 'hand-end');
  assert.equal(out[0].closedBy, 'next-hand');
  assert.equal(out[0].rakeBB, null, 'no award seen, no rake claimed');
  assert.equal(out[1].kind, 'hand-start');
  assert.equal(out[1].hand, 2);
});

test('flush closes an open hand at the stop', () => {
  const hh = new HandHistoryBuilder();
  hh.feed(read(1000, threeHanded(), { potBB: 1.5 }));
  const out = hh.flush(2000);
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, 'hand-end');
  assert.equal(out[0].closedBy, 'flush');
  assert.equal(hh.flush(3000).length, 0);
});


// ── Time since the previous action ────────────────────────────────────────
//
// `thinkMs` was null on all 102,205 acts across the 2026-09-18 corpus: the
// seat's on-the-clock marker never matched the client, so the clock was
// never seen. `sinceLastMs` needs no marker — the builder already knows when
// it saw each action — and it is the signal that separates humans from
// machines. It is measured from the deal for the first action, from the
// previous observed action after that, and is null on inferred `order`
// checks, whose moment is unknown by construction.

test('every observed action carries the time since the previous one', () => {
  const hh = new HandHistoryBuilder();
  const blinds = { 1: { betBB: 0.5, betSource: 'nearest', stackBB: 99.5 }, 2: { betBB: 1, betSource: 'nearest', stackBB: 99 } };
  let out = hh.feed(read(1000, threeHanded(blinds), { potBB: 1.5 }));
  assert.ok(out.filter((e) => e.kind === 'act').every((e) => e.action === 'POST' && e.sinceLastMs === null), 'posts at the deal carry no timing');
  // Hero raises 2.4s after the deal — with no clock ever seen on the seat.
  out = hh.feed(read(3400, threeHanded({ ...blinds, 0: { betBB: 3, betSource: 'nearest', stackBB: 97 } }), { potBB: 4.5 }));
  assert.deepEqual(acts(out), ['0:RAISE3']);
  assert.equal(out[0].thinkMs, null, 'the clock was never seen, so thinkMs stays honest');
  assert.equal(out[0].sinceLastMs, 2400, 'measured from the deal');
  // Small blind folds and big blind calls in one read 1.1s later: the first
  // action seen gets the gap, the second was seen in the same instant.
  out = hh.feed(read(4500, threeHanded({ 0: { betBB: 3, betSource: 'nearest', stackBB: 97 }, 1: { betBB: 0.5, betSource: 'nearest', stackBB: 99.5, folded: true }, 2: { betBB: 3, betSource: 'nearest', stackBB: 97 } }), { potBB: 6.5 }));
  assert.deepEqual(acts(out), ['1:FOLD', '2:CALL2']);
  assert.equal(out[0].sinceLastMs, 1100);
  assert.equal(out[1].sinceLastMs, 0);
});

test('an inferred check has no timing of its own', () => {
  const hh = new HandHistoryBuilder();
  const blinds = { 1: { betBB: 0.5, betSource: 'nearest', stackBB: 99.5 }, 2: { betBB: 1, betSource: 'nearest', stackBB: 99 } };
  hh.feed(read(1000, threeHanded(blinds), { potBB: 1.5 }));
  hh.feed(read(2000, threeHanded({ ...blinds, 0: { betBB: 1, betSource: 'nearest', stackBB: 99 } }), { potBB: 2.5 }));
  hh.feed(read(3000, threeHanded({ 0: { betBB: 1, betSource: 'nearest', stackBB: 99 }, 1: { betBB: 1, betSource: 'nearest', stackBB: 99 }, 2: { betBB: 1, betSource: 'nearest', stackBB: 99 } }), { potBB: 3 }));
  // Flop. Hero (button, last to act) bets — the two seats before it must have checked.
  const flop = { board: ['Ah', '7d', '2c'], potBB: 3 };
  const out = hh.feed(read(9000, threeHanded({ 0: { betBB: 2, betSource: 'nearest', stackBB: 97 }, 1: { stackBB: 99 }, 2: { stackBB: 99 } }), { ...flop, potBB: 5 }));
  const inferred = out.filter((e) => e.kind === 'act' && e.via === 'order');
  assert.ok(inferred.length >= 1, 'the passed-over seats are inferred to have checked');
  assert.ok(inferred.every((e) => e.sinceLastMs === null), 'and carry no timing');
  const bet = out.find((e) => e.kind === 'act' && e.action === 'BET');
  assert.ok(bet && bet.sinceLastMs > 0, 'the observed bet does');
});

// ── An open made before the hand was seen to start ───────────────────────────
//
// Since 2.7.0 a hand does not open until cards are seen. A hero who is first to
// act can have clicked by then, so the first read of the hand already shows the
// raise in front of the seat. It used to be written down as "POST 2.5" and then
// a CHECK — three of hero's five opens in the one 2.7.0 session on record.

test('chips beyond a big blind at the deal are an action, not a post', () => {
  const hh = new HandHistoryBuilder();
  const out = hh.feed(
    read(
      1000,
      threeHanded({
        0: { betBB: 2.5, betSource: 'nearest', stackBB: 97.5 },
        1: { betBB: 0.5, betSource: 'nearest', stackBB: 99.5 },
        2: { betBB: 1, betSource: 'nearest', stackBB: 99 },
      }),
      { potBB: 4 },
    ),
  );
  assert.deepEqual(acts(out), ['1:POST0.5', '2:POST1', '0:RAISE2.5']);
  const raise = out.find((e) => e.kind === 'act' && e.action === 'RAISE');
  assert.equal(raise.toBB, 2.5);
  assert.equal(raise.sinceLastMs, null, 'made before the hand was seen, so there is no clock for it');
});

test('a blind that raised before the deal read is a post plus a raise', () => {
  const hh = new HandHistoryBuilder();
  const out = hh.feed(
    read(
      1000,
      threeHanded({
        1: { betBB: 3, betSource: 'nearest', stackBB: 97 },
        2: { betBB: 1, betSource: 'nearest', stackBB: 99 },
      }),
      { potBB: 4 },
    ),
  );
  assert.deepEqual(acts(out), ['1:POST0.5', '2:POST1', '1:RAISE2.5']);
});
