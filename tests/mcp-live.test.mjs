// Live play over MCP: the packet an AI decides from, and the deadline that
// plays the engine's answer when the AI is too slow. The races are the point:
// the AI and the deadline must never both press, and a failed press must not
// turn into a clock fold.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Deadline, packetView, spotKey, heroCardsKnown, needsOpen, shouldSitBack, isRoutine } from './.build/mcp-live.mjs';

function fakeTimers() {
  let now = 1000;
  const pending = new Map();
  let seq = 0;
  return {
    now: () => now,
    set: (fn, ms) => {
      const h = ++seq;
      pending.set(h, { fn, at: now + ms });
      return h;
    },
    clear: (h) => pending.delete(h),
    advance(ms) {
      now += ms;
      for (const [h, t] of [...pending]) {
        if (t.at <= now) {
          pending.delete(h);
          t.fn();
        }
      }
    },
    armed: () => pending.size,
  };
}

const ADVICE = {
  action: 'CALL',
  sizeBB: 3,
  equity: 0.41,
  requiredEquity: 0.3,
  ev: 1.234,
  handLabel: 'Top pair',
  reasons: ['a', 'b', 'c', 'd'],
};

function table(over = {}) {
  return {
    tableId: '7',
    heroIndex: 0,
    heroPosition: 'BTN',
    board: ['Qs', 'Jh', '2c'],
    potBB: 12,
    toCallBB: 3,
    heroStackBB: 97,
    chipsPerBB: 0.04,
    bigBlind: 0.04,
    blindsCarried: false,
    cardsFaceDown: false,
    hasBetInput: true,
    openButton: null,
    turn: 'ours',
    sittingOut: false,
    sitOutRequested: false,
    heroStackReadable: true,
    buttons: ['Fold', 'Call0.12', 'Raise0.48'],
    presets: ['1/2 Pot', 'Pot', 'Max', 'Weird 0.40'],
    seats: [
      { index: 0, name: 'me', hero: true, dealtIn: true, folded: false, empty: false, stackBB: 97, betBB: 0, cards: ['Ah', 'Qd'], position: 'BTN' },
      { index: 1, name: 'v1', hero: false, dealtIn: true, folded: false, empty: false, stackBB: 150, betBB: 3, cards: [], position: 'BB', lastAction: 'Bet' },
      { index: 2, name: 'v2', hero: false, dealtIn: true, folded: true, empty: false, stackBB: 80, betBB: 0, cards: [], position: 'SB' },
    ],
    ...over,
  };
}

test('the deadline plays the spot when the AI does not', () => {
  const tm = fakeTimers();
  const fired = [];
  const d = new Deadline(tm, (s) => fired.push(s.id));
  const s = d.issue('k1', ADVICE, 10_000);
  tm.advance(9_999);
  assert.deepEqual(fired, []);
  tm.advance(1);
  assert.deepEqual(fired, [s.id]);
  assert.equal(s.state, 'fallback');
});

test('an AI claim disarms the deadline, and the deadline cannot take a claimed spot', () => {
  const tm = fakeTimers();
  const fired = [];
  const d = new Deadline(tm, (s) => fired.push(s.id));
  d.issue('k1', ADVICE, 10_000);
  assert.ok(d.claim());
  assert.equal(tm.armed(), 0);
  tm.advance(60_000);
  assert.deepEqual(fired, []);
  // And nothing is left to claim twice.
  assert.equal(d.claim(), null);
});

test('once the deadline has fired the AI cannot claim', () => {
  const tm = fakeTimers();
  const d = new Deadline(tm, () => {});
  d.issue('k1', ADVICE, 5_000);
  tm.advance(5_000);
  assert.equal(d.claim(), null);
  assert.equal(d.current.state, 'fallback');
});

test('a press that failed gives the spot back with the time it had left', () => {
  const tm = fakeTimers();
  const fired = [];
  const d = new Deadline(tm, (s) => fired.push(s.id));
  const s = d.issue('k1', ADVICE, 10_000);
  tm.advance(4_000);
  const c = d.claim();
  tm.advance(1_000); // the failed click took a second
  d.release(c);
  assert.equal(s.state, 'open');
  tm.advance(4_999);
  assert.deepEqual(fired, []);
  tm.advance(1);
  assert.deepEqual(fired, [s.id]);
});

test('a failed press with no deadline armed still reopens the spot', () => {
  const tm = fakeTimers();
  const d = new Deadline(tm, () => assert.fail('nothing is armed'));
  const s = d.issue('k1', ADVICE, null);
  d.release(d.claim());
  assert.equal(s.state, 'open');
  assert.equal(d.openFor('k1'), s);
  tm.advance(120_000);
});

test('no engine answer means nothing is armed', () => {
  const tm = fakeTimers();
  const d = new Deadline(tm, () => assert.fail('no answer to play'));
  const s = d.issue('k1', null, 10_000);
  assert.equal(s.deadlineAt, null);
  tm.advance(60_000);
});

test('a new spot replaces the old one and its timer', () => {
  const tm = fakeTimers();
  const fired = [];
  const d = new Deadline(tm, (s) => fired.push(s.key));
  d.issue('k1', ADVICE, 10_000);
  d.issue('k2', ADVICE, 10_000);
  assert.equal(tm.armed(), 1);
  tm.advance(10_000);
  assert.deepEqual(fired, ['k2']);
});

test('settled spots are skipped, open ones are repeated', () => {
  const d = new Deadline(fakeTimers(), () => {});
  const s = d.issue('k1', ADVICE, 10_000);
  assert.equal(d.openFor('k1'), s);
  assert.equal(d.settled('k1'), false);
  d.claim();
  assert.equal(d.openFor('k1'), null);
  assert.equal(d.settled('k1'), true);
  assert.equal(d.settled('k2'), false);
});

test('the AI hears once that it was too slow', () => {
  const tm = fakeTimers();
  const d = new Deadline(tm, (s) => {
    s.outcome = 'you were too slow, so the engine played CALL 3';
  });
  const s = d.issue('k1', ADVICE, 1_000);
  tm.advance(1_000);
  assert.equal(d.takePrevious(), `decision ${s.id}: you were too slow, so the engine played CALL 3`);
  assert.equal(d.takePrevious(), null);
});

test('reset forgets the spot and its timer', () => {
  const tm = fakeTimers();
  const d = new Deadline(tm, () => assert.fail('reset'));
  d.issue('k1', ADVICE, 1_000);
  d.reset();
  assert.equal(d.current, null);
  tm.advance(5_000);
});

test('the packet is bb-only and compact', () => {
  const tm = fakeTimers();
  const d = new Deadline(tm, () => {});
  const t = table();
  const s = d.issue(spotKey(t), ADVICE, 10_000);
  const p = packetView(t, s, tm.now() + 2_500, null);
  assert.equal(p.status, 'your-turn');
  assert.equal(p.secondsLeft, 7.5);
  assert.equal(p.atDeadline, 'the engine plays CALL 3');
  assert.equal(p.street, 'flop');
  assert.deepEqual(p.heroCards, ['Ah', 'Qd']);
  assert.equal(p.effectiveStackBB, 97);
  assert.deepEqual(p.actions, [
    { action: 'FOLD', amountBB: null },
    { action: 'CALL', amountBB: 3 },
    { action: 'RAISE', amountBB: 12 },
  ]);
  // Only presets act can click; nothing in table currency.
  assert.deepEqual(p.presets, ['1/2 Pot', 'Pot', 'Max']);
  assert.equal(p.opponents.length, 1);
  assert.deepEqual(p.opponents[0], { name: 'v1', position: 'BB', stackBB: 150, betBB: 3, last: 'Bet' });
  assert.equal(p.foldedCount, 1);
  assert.equal(p.engine.ev, 1.23);
  assert.equal(p.engine.why.length, 3);
  assert.equal('stakeVerified' in p, false);
  assert.doesNotMatch(JSON.stringify(p), /chipsPerBB|0\.12|0\.48|0\.04/);
});

test('an unverified stake is flagged in the packet', () => {
  const d = new Deadline(fakeTimers(), () => {});
  const t = table({ blindsCarried: true });
  const p = packetView(t, d.issue(spotKey(t), ADVICE, null), 0, null);
  assert.equal(p.stakeVerified, false);
  assert.equal(p.secondsLeft, null);
});

test('the spot key moves when the price, board or cards do', () => {
  const k = spotKey(table());
  assert.notEqual(spotKey(table({ toCallBB: 6 })), k);
  assert.notEqual(spotKey(table({ board: ['Qs', 'Jh', '2c', '9d'] })), k);
  assert.equal(spotKey(table()), k);
  assert.equal(heroCardsKnown(table()), true);
  assert.equal(heroCardsKnown(table({ cardsFaceDown: true })), false);
});

// The first live session: hero's cards sat behind the client's Open prompt in
// a widget outside the seat, the turn never read as ours, and the clock ran
// out. The prompt is opened whenever it shows, whoever's turn it is.
test('cards behind the Open prompt are opened before the turn arrives', () => {
  const dealt = table({ turn: 'no-hand', openButton: { x: 1, y: 1 }, seats: table().seats.map((x) => (x.hero ? { ...x, cards: [] } : x)) });
  assert.equal(needsOpen(dealt), true);
  // Live hand, hero's cards unreadable, prompt not found: still try.
  assert.equal(needsOpen(table({ turn: 'theirs', seats: table().seats.map((x) => (x.hero ? { ...x, cards: [] } : x)) })), true);
  // Nothing to open: cards read, or no hand, or hero folded.
  assert.equal(needsOpen(table()), false);
  assert.equal(needsOpen(table({ turn: 'no-hand', seats: table().seats.map((x) => (x.hero ? { ...x, cards: [] } : x)) })), false);
  assert.equal(needsOpen(table({ turn: 'theirs', seats: table().seats.map((x) => (x.hero ? { ...x, cards: [], folded: true } : x)) })), false);
});

test('a bench with chips is answered; a sit-out the user asked for is not', () => {
  assert.equal(shouldSitBack(table({ sittingOut: true })), true);
  assert.equal(shouldSitBack(table({ sittingOut: true, sitOutRequested: true })), false);
  assert.equal(shouldSitBack(table({ sittingOut: true, heroStackBB: 0 })), false);
  assert.equal(shouldSitBack(table({ sittingOut: true, heroStackReadable: false })), false);
  assert.equal(shouldSitBack(table()), false);
});

test('routine: preflop chart folds, small pots, never a stack-off', () => {
  const pre = table({ board: [], potBB: 1.5, toCallBB: 1 });
  const fold = { ...ADVICE, action: 'FOLD', sizeBB: 0 };
  const rules = { askMinPotBB: 0 };
  assert.equal(isRoutine(pre, fold, rules), true);
  // A preflop fold with real money of hero's in (facing a 3-bet) is the AI's.
  const invested = table({ board: [], seats: table().seats.map((x) => (x.hero ? { ...x, betBB: 3 } : x)) });
  assert.equal(isRoutine(invested, fold, rules), false);
  // Postflop is the AI's by default…
  assert.equal(isRoutine(table(), ADVICE, rules), false);
  assert.equal(isRoutine(table(), fold, rules), false);
  // …unless the pot is under the line.
  assert.equal(isRoutine(table({ potBB: 4 }), ADVICE, { askMinPotBB: 5 }), true);
  assert.equal(isRoutine(table({ potBB: 6 }), ADVICE, { askMinPotBB: 5 }), false);
  // A stack-off is always the AI's, however small the pot.
  assert.equal(isRoutine(table({ potBB: 2 }), { ...ADVICE, action: 'ALL-IN', sizeBB: 97 }, { askMinPotBB: 50 }), false);
  assert.equal(isRoutine(table({ potBB: 2, toCallBB: 95 }), { ...ADVICE, action: 'CALL', sizeBB: 95 }, { askMinPotBB: 50 }), false);
  assert.equal(isRoutine(table({ potBB: 2 }), { ...ADVICE, action: 'RAISE', sizeBB: 90 }, { askMinPotBB: 50 }), false);
  // No engine answer, nothing to play.
  assert.equal(isRoutine(pre, null, rules), false);
});
