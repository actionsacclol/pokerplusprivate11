// Street bets from stacks, for clients that print no bet amounts and a bare
// "Call" button. The first live Any Site check (247freepoker, 2026-12-01) had
// every press refused because the price read as zero; these pin the arithmetic
// that replaces it, and the cases where it must give no number at all.

import assert from 'node:assert/strict';
import test from 'node:test';
import { StackLedger, blindSeats, TurnLearner } from './.build/vision.mjs';

const BL = { sb: 1, bb: 2 };
const occ5 = [true, true, true, true, true];
const pass = (o) => ({ occupied: occ5, boardCount: 0, pot: null, potBlank: false, heroKey: '', dealer: null, blinds: BL, ...o });

test('blind seats are the next two occupied seats after the button', () => {
  assert.deepEqual(blindSeats(3, occ5), { sb: 4, bb: 0 });
  assert.deepEqual(blindSeats(4, [true, false, true, false, true]), { sb: 0, bb: 2 });
  // Heads-up the button is the small blind.
  assert.deepEqual(blindSeats(1, [true, true, false]), { sb: 1, bb: 0 });
  assert.equal(blindSeats(0, [true, false, false]), null);
});

test('an empty pot between hands gives exact starting stacks, blinds included', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000, 1000, 1000, 1000], potBlank: true }));
  // Blinds go in (seat 4 small, seat 1 big), then seat 2 calls; hero (seat 0) faces 2.
  const r = L.observe(pass({ stacks: [1000, 998, 998, 1000, 999], pot: 5 }));
  assert.deepEqual(r.bets, [0, 2, 2, 0, 1]);
  assert.equal(r.source, 'quiet');
  // max 2 - hero 0 = a price of 2, which is what the bar's bare "Call" costs.
});

test('joined preflop with the blinds already in: credited from the button', () => {
  const L = new StackLedger();
  // The live hand: Mike (seat 3) on the button, George (4) small blind, hero (0) big blind.
  const r = L.observe(pass({ stacks: [998, 1000, 1000, 1000, 999], pot: 3, dealer: 3 }));
  assert.deepEqual(r.bets, [2, 0, 0, 0, 1]);
  assert.equal(r.source, 'blinds');
  // Two limps and the small blind completes.
  const r2 = L.observe(pass({ stacks: [998, 998, 998, 1000, 998], pot: 8, dealer: 3 }));
  assert.deepEqual(r2.bets, [2, 2, 2, 0, 2]);
});

test('only the small blind in when first seen: the big blind is watched going in', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000, 1000, 1000, 999], pot: 1, dealer: 3 }));
  const r = L.observe(pass({ stacks: [998, 1000, 1000, 1000, 999], pot: 3, dealer: 3 }));
  assert.deepEqual(r.bets, [2, 0, 0, 0, 1]);
});

test('without the button, money already in gives no number', () => {
  const L = new StackLedger();
  const r = L.observe(pass({ stacks: [998, 1000, 1000, 1000, 999], pot: 3 }));
  assert.deepEqual(r.bets, [null, null, null, null, null]);
  assert.match(r.why, /dealer/);
});

test('a pot that is not the blinds gives no number', () => {
  const L = new StackLedger();
  const r = L.observe(pass({ stacks: [990, 1000, 1000, 1000, 999], pot: 13, dealer: 3 }));
  assert.equal(r.source, null);
  assert.match(r.why, /not the blinds/);
});

test('each street starts from where the last one finished', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000, 1000], occupied: [true, true, true], potBlank: true }));
  L.observe(pass({ stacks: [990, 990, 990], occupied: [true, true, true], pot: 30 }));
  // The flop comes; nobody has bet yet.
  let r = L.observe(pass({ stacks: [990, 990, 990], occupied: [true, true, true], pot: 30, boardCount: 3 }));
  assert.deepEqual(r.bets, [0, 0, 0]);
  assert.equal(r.source, 'street');
  // Seat 1 bets 20; hero faces 20.
  r = L.observe(pass({ stacks: [990, 970, 990], occupied: [true, true, true], pot: 50, boardCount: 3 }));
  assert.deepEqual(r.bets, [0, 20, 0]);
});

test('joined after the flop: nothing until the next hand', () => {
  const L = new StackLedger();
  const r = L.observe(pass({ stacks: [900, 950, 980], occupied: [true, true, true], pot: 120, boardCount: 3 }));
  assert.equal(r.source, null);
  const q = L.observe(pass({ stacks: [900, 1150, 980], occupied: [true, true, true], potBlank: true }));
  assert.equal(q.source, 'quiet');
  const next = L.observe(pass({ stacks: [899, 1148, 980], occupied: [true, true, true], pot: 3 }));
  assert.deepEqual(next.bets, [1, 2, 0]);
});

test('a new hand without an empty pot in between is still noticed', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000, 1000, 1000, 1000], potBlank: true }));
  L.observe(pass({ stacks: [990, 1000, 1000, 1000, 990], pot: 25, boardCount: 5, dealer: 3 }));
  // Hand over, button moves to seat 4, blinds of the next hand already in.
  const r = L.observe(pass({ stacks: [1014, 998, 1000, 1000, 990], pot: 3, dealer: 4 }));
  assert.equal(r.source, 'blinds');
  assert.deepEqual(r.bets, [1, 2, 0, 0, 0]);
});

test('bets that add up to more than the pot are a misread, not a price', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000, 1000], occupied: [true, true, true], potBlank: true }));
  const r = L.observe(pass({ stacks: [1000, 100, 1000], occupied: [true, true, true], pot: 3 }));
  assert.equal(r.source, null);
  assert.match(r.why, /more than/);
});

test('a stack that grows mid-hand starts again from there', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000], occupied: [true, true], potBlank: true }));
  L.observe(pass({ stacks: [990, 990], occupied: [true, true], pot: 20 }));
  L.observe(pass({ stacks: [990, 990], occupied: [true, true], pot: 20, boardCount: 3 }));
  L.observe(pass({ stacks: [980, 990], occupied: [true, true], pot: 30, boardCount: 3 }));
  // The uncalled bet comes back.
  const r = L.observe(pass({ stacks: [990, 990], occupied: [true, true], pot: 30, boardCount: 3 }));
  assert.deepEqual(r.bets, [0, 0]);
});

test('preflop, bets short of the pot by the blinds: the blinds went in before the snapshot', () => {
  const L = new StackLedger();
  // The "empty pot" read already had the blinds out of seats 0 (sb) and 1 (bb).
  L.observe(pass({ stacks: [985, 1131, 1100, 826, 953], potBlank: true, dealer: 4 }));
  const r = L.observe(pass({ stacks: [985, 1131, 1098, 824, 951], pot: 9, dealer: 4 }));
  assert.deepEqual(r.bets, [1, 2, 2, 2, 2]);
  // Hero (seat 0, small blind) owes 1, not 2.
});

test('preflop, bets short of the pot by something that is not the blinds: no number', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000, 1000, 1000, 1000], potBlank: true, dealer: 4 }));
  const r = L.observe(pass({ stacks: [999, 998, 1000, 1000, 1000], pot: 10, dealer: 4 }));
  assert.equal(r.source, null);
  assert.match(r.why, /pot says/);
});

// ── Learning that the bar is only drawn on hero's turn ──────────────────────

const t = (shown, sig = 'a', empty = !shown, heroHasCards = true) => ({ heroHasCards, barShown: shown, barEmpty: empty, tableSig: sig });

test('an empty bar while others act, then the buttons: the bar is turn-only', () => {
  const L = new TurnLearner();
  assert.equal(L.observe(t(false, 'pot 3')), false);
  assert.equal(L.observe(t(false, 'pot 5')), false, 'somebody called');
  assert.equal(L.observe(t(true, 'pot 5')), true, 'the bar arrives for our turn');
  assert.equal(L.observe(t(false, 'pot 7')), false, 'only once');
});

test('an empty bar on a table where nothing moved does not count', () => {
  const L = new TurnLearner();
  for (let i = 0; i < 5; i++) L.observe(t(false, 'still'));
  assert.equal(L.observe(t(true, 'still')), false, 'a bar that was merely slow to draw proves nothing');
});

test('one empty pass is an animation gap, not other players acting', () => {
  const L = new TurnLearner();
  L.observe(t(true, 'a'));
  L.observe(t(false, 'b'));
  assert.equal(L.observe(t(true, 'c')), false);
});

test('pre-action boxes in the bar stop the learning for good', () => {
  const L = new TurnLearner();
  for (let i = 0; i < 3; i++) L.observe(t(false, 'x' + i, false));
  L.observe(t(false, 'p1'));
  L.observe(t(false, 'p2'));
  assert.equal(L.observe(t(true, 'p2')), false);
  assert.equal(L.state().done, false);
});

test('passes without hero cards do not count', () => {
  const L = new TurnLearner();
  L.observe(t(false, 'a', true, false));
  L.observe(t(false, 'b', true, false));
  assert.equal(L.observe(t(true, 'b', false, true)), false);
});

test('a pot that never blanks, read late: the last hand\'s stacks, when they add up', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000, 1000, 1000, 1000], potBlank: true }));
  // Last hand ends; the river pot was pushed to seat 1, and the read saw it.
  L.observe(pass({ stacks: [990, 990, 1000, 1000, 1000], pot: 20, boardCount: 5, dealer: 2 }));
  L.observe(pass({ stacks: [990, 1010, 1000, 1000, 1000], pot: 20, boardCount: 5, dealer: 2 }));
  // Next hand, first read already after a call: sb 1, bb 2, seat 1 called 2.
  const r = L.observe(pass({ stacks: [990, 1008, 1000, 999, 998], pot: 5, dealer: 2 }));
  assert.equal(r.source, 'carried');
  assert.deepEqual(r.bets, [0, 2, 0, 1, 2]);
});

test('the last hand\'s stacks are not used when the drops do not make the pot', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000, 1000, 1000, 1000], potBlank: true }));
  L.observe(pass({ stacks: [990, 990, 1000, 1000, 1000], pot: 20, boardCount: 5, dealer: 2 }));
  // The pot had not been pushed yet at the last read: seat 1 "grows" now.
  const r = L.observe(pass({ stacks: [990, 1008, 1000, 999, 998], pot: 5, dealer: 2 }));
  assert.notEqual(r.source, 'carried');
  assert.equal(r.source, null);
});

test('carried stacks use each seat\'s last read when its plate went grey at showdown', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000, 1000, 1000, 1000], potBlank: true }));
  L.observe(pass({ stacks: [999, 990, 1000, 1000, 990], pot: 21, boardCount: 0, dealer: 2 }));
  // Showdown: the folded seats 0, 2 and 3 stop reading; seat 1 is paid.
  L.observe(pass({ stacks: [null, 1011, null, null, 990], pot: 21, boardCount: 5, dealer: 2 }));
  const r = L.observe(pass({ stacks: [999, 1009, 1000, 999, 988], pot: 5, dealer: 3 }));
  assert.equal(r.source, 'carried');
  assert.deepEqual(r.bets, [0, 2, 0, 1, 2]);
});

test('hero\'s cards identified late in a hand do not start a phantom new hand', () => {
  const occ = [true, true, true];
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000, 1000], occupied: occ, potBlank: true }));
  L.observe(pass({ stacks: [1000, 999, 998], occupied: occ, pot: 3, heroKey: '7sJh' }));
  L.observe(pass({ stacks: [1000, 1002, 998], occupied: occ, potBlank: true }));
  // New hand; hero's first card is not named yet.
  L.observe(pass({ stacks: [1000, 1001, 996], occupied: occ, pot: 3 }));
  const r = L.observe(pass({ stacks: [996, 1001, 996], occupied: occ, pot: 7, heroKey: '2h7d' }));
  assert.equal(r.source, 'quiet', 'still the hand that started from the empty pot');
  assert.deepEqual(r.bets, [4, 1, 2]);
});

test('one misread pot on the flop does not start a new hand', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000], occupied: [true, true], potBlank: true }));
  L.observe(pass({ stacks: [995, 995], occupied: [true, true], pot: 10 }));
  L.observe(pass({ stacks: [995, 995], occupied: [true, true], pot: 10, boardCount: 3 }));
  L.observe(pass({ stacks: [995, 949], occupied: [true, true], pot: 56, boardCount: 3 }));
  const flicker = L.observe(pass({ stacks: [995, 949], occupied: [true, true], pot: 5, boardCount: 3 }));
  assert.equal(flicker.source, null);
  const r = L.observe(pass({ stacks: [995, 949], occupied: [true, true], pot: 56, boardCount: 3 }));
  assert.deepEqual(r.bets, [0, 46]);
  assert.equal(r.source, 'street');
  assert.equal(r.hand, flicker.hand);
});

test('a dealer chip that moves with a board out is ignored', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000], occupied: [true, true], potBlank: true, dealer: 0 }));
  L.observe(pass({ stacks: [995, 995], occupied: [true, true], pot: 10, dealer: 0 }));
  L.observe(pass({ stacks: [995, 995], occupied: [true, true], pot: 10, boardCount: 3, dealer: 0 }));
  const a = L.observe(pass({ stacks: [995, 975], occupied: [true, true], pot: 30, boardCount: 3, dealer: 1 }));
  const b = L.observe(pass({ stacks: [995, 975], occupied: [true, true], pot: 30, boardCount: 3, dealer: 1 }));
  assert.deepEqual(b.bets, [0, 20]);
  assert.equal(a.hand, b.hand);
});

test('a dealer move preflop starts a new hand once a second read agrees', () => {
  const L = new StackLedger();
  L.observe(pass({ stacks: [1000, 1000], occupied: [true, true], potBlank: true, dealer: 0 }));
  const h1 = L.observe(pass({ stacks: [995, 995], occupied: [true, true], pot: 10, dealer: 0 })).hand;
  const first = L.observe(pass({ stacks: [995, 995], occupied: [true, true], pot: 10, dealer: 1 }));
  assert.equal(first.hand, h1);
  const second = L.observe(pass({ stacks: [995, 995], occupied: [true, true], pot: 10, dealer: 1 }));
  assert.equal(second.hand, h1 + 1);
  assert.equal(second.startedBy, 'dealer moved');
  const L2 = new StackLedger();
  L2.observe(pass({ stacks: [1000, 1000], occupied: [true, true], potBlank: true }));
  assert.equal(L2.observe(pass({ stacks: [995, 995], occupied: [true, true], pot: 10 })).startedBy, 'first pass');
  L2.observe(pass({ stacks: [1005, 995], occupied: [true, true], potBlank: true }));
  assert.equal(L2.observe(pass({ stacks: [1000, 990], occupied: [true, true], pot: 10 })).startedBy, 'pot emptied');
});

test('blinds are not credited while the dealer chip is still moving', () => {
  const L = new StackLedger();
  // Last hand's dealer was seat 3; the blinds of the new hand are already out.
  L.observe(pass({ stacks: [985, 1131, 1100, 826, 953], potBlank: true, dealer: 3 }));
  // Mid-slide the chip reads at seat 3 again on one pass, then 4: no credit until two agree.
  const moving = L.observe(pass({ stacks: [985, 1131, 1100, 826, 953], pot: 3, dealer: 4 }));
  assert.equal(moving.source, null);
  assert.match(moving.why, /dealer/);
  const settled = L.observe(pass({ stacks: [985, 1131, 1100, 826, 953], pot: 3, dealer: 4 }));
  assert.deepEqual(settled.bets, [1, 2, 0, 0, 0]);
});
