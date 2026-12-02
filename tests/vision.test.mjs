// The screen reader's pure half: reading text it was taught, refusing text it
// was not, recognising cards and markers, and assembling a table the existing
// normaliser accepts.
//
// Bitmaps are rendered from a tiny 5x8 font defined here, scaled up and placed
// on a coloured background with noise — the shape of a real client's number
// readout, without needing a screen.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GlyphBook,
  PatternBook,
  assemble,
  blankProfile,
  normalizeCardLabel,
  normalizeLabel,
  parseAmount,
  parseBlinds,
  patternVector,
  cornerBoxes,
  profileProblems,
  canTellTurn,
  profileHints,
  readText,
  regionsOf,
  segment,
  teach,
  validateProfile,
} from './.build/vision.mjs';
import { readPrice } from './.build/stake-price.mjs';

// ── A tiny font ─────────────────────────────────────────────────────────────
// Rows 0-6 are the cap height, row 7 the descender.
const FONT = {
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.', '.....'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.', '.....'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####', '.....'],
  3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.', '.....'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.', '.....'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.', '.....'],
  6: ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.', '.....'],
  7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...', '.....'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.', '.....'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..', '.....'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..', '.....'],
  ',': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..', '.#...'],
  $: ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..', '.....'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.', '.....'],
  a: ['.....', '.....', '.###.', '....#', '.####', '#...#', '.####', '.....'],
  l: ['.##..', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.', '.....'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....', '.....'],
  o: ['.....', '.....', '.###.', '#...#', '#...#', '#...#', '.###.', '.....'],
  d: ['....#', '....#', '.##.#', '#..##', '#...#', '#...#', '.####', '.....'],
  h: ['#....', '#....', '#.##.', '##..#', '#...#', '#...#', '#...#', '.....'],
  e: ['.....', '.....', '.###.', '#...#', '#####', '#....', '.###.', '.....'],
  c: ['.....', '.....', '.###.', '#....', '#....', '#...#', '.###.', '.....'],
  k: ['#....', '#....', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '.....'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#', '.....'],
  i: ['..#..', '.....', '.##..', '..#..', '..#..', '..#..', '.###.', '.....'],
  s: ['.....', '.....', '.####', '#....', '.###.', '....#', '####.', '.....'],
};

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Text drawn the way a client draws a readout: light on a dark pill, with noise. */
function render(text, { scale = 2, pad = 4, fg = [235, 235, 235], bg = [28, 70, 40], noise = 6, seed = 1, extraW = 0 } = {}) {
  const rnd = seeded(seed);
  const cols = [];
  for (const ch of text) {
    if (ch === ' ') {
      cols.push(null, null, null);
      continue;
    }
    const g = FONT[ch];
    if (!g) throw new Error(`no glyph ${ch}`);
    // Tight, like a proportional font: only the columns the glyph inks, then
    // one column of tracking.
    for (let x = 0; x < 5; x++) {
      const col = g.map((row) => row[x] === '#');
      if (col.some(Boolean)) cols.push(col);
    }
    cols.push(null);
  }
  const w = cols.length * scale + pad * 2 + extraW;
  const h = 8 * scale + pad * 2;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cx = Math.floor((x - pad) / scale);
      const cy = Math.floor((y - pad) / scale);
      const col = cx >= 0 && cx < cols.length ? cols[cx] : null;
      const on = col && cy >= 0 && cy < 8 && col[cy];
      const c = on ? fg : bg;
      const n = () => Math.round((rnd() - 0.5) * 2 * noise);
      const p = (y * w + x) * 4;
      data[p] = Math.max(0, Math.min(255, c[2] + n()));
      data[p + 1] = Math.max(0, Math.min(255, c[1] + n()));
      data[p + 2] = Math.max(0, Math.min(255, c[0] + n()));
      data[p + 3] = 255;
    }
  }
  return { w, h, data };
}

function taughtBook() {
  const book = new GlyphBook();
  for (const [i, s] of ['$1,234.50', '6789', '0', 'Call', 'Fold', 'Check', 'Raise'].entries()) {
    const r = teach(segment(render(s, { seed: 100 + i })), s, book);
    assert.ok(r.ok, r.message);
  }
  return book;
}

// ── Segmentation ────────────────────────────────────────────────────────────

test('a readout splits into one glyph per character, with the space found', () => {
  const seg = segment(render('Call 2.50'));
  assert.equal(seg.empty, false);
  assert.equal(seg.glyphs.length, 8);
  assert.deepEqual(seg.spaceBefore.map((s, i) => (s ? i : -1)).filter((i) => i >= 0), [4]);
});

test('a flat region is blank, not a read of zero characters', () => {
  const flat = render('', { extraW: 40 });
  assert.equal(segment(flat).empty, true);
});

test('a box drawn loose enough to catch the button outline still reads the label', () => {
  const b = render('Fold', { seed: 9 });
  // A 1px light border all the way round.
  for (let x = 0; x < b.w; x++) for (const y of [0, b.h - 1]) b.data.set([235, 235, 235, 255], (y * b.w + x) * 4);
  for (let y = 0; y < b.h; y++) for (const x of [0, b.w - 1]) b.data.set([235, 235, 235, 255], (y * b.w + x) * 4);
  const book = taughtBook();
  assert.equal(readText(segment(b), book).text, 'Fold');
});

// ── Teaching and reading ────────────────────────────────────────────────────

test('taught once, it reads numbers it has never seen whole', () => {
  const book = taughtBook();
  const r = readText(segment(render('$9,876.10', { seed: 7 })), book);
  assert.equal(r.text, '$9,876.10');
  assert.equal(r.unknown, 0);
  assert.equal(parseAmount(r), 9876.1);
});

test('reads through background noise and a different seed', () => {
  const book = taughtBook();
  for (let seed = 20; seed < 30; seed++) {
    const r = readText(segment(render('Call 12.75', { seed, noise: 10 })), book);
    assert.equal(r.text, 'Call 12.75', `seed ${seed}`);
  }
});

test('reads dark text on a light button just as well (polarity is automatic)', () => {
  const book = new GlyphBook();
  const opts = { fg: [20, 20, 20], bg: [230, 220, 200] };
  assert.ok(teach(segment(render('Check', { ...opts, seed: 3 })), 'Check', book).ok);
  assert.equal(readText(segment(render('Check', { ...opts, seed: 4 })), book).text, 'Check');
});

test('a character nobody taught reads as "?", and the amount refuses', () => {
  const book = new GlyphBook();
  teach(segment(render('1234')), '1234', book);
  const r = readText(segment(render('1294')), book);
  assert.equal(r.unknown, 1);
  assert.match(r.text, /\?/);
  assert.equal(parseAmount(r), null);
});

test('the dot and the comma stay apart, though both are small blobs', () => {
  const book = taughtBook();
  assert.equal(readText(segment(render('1.000', { seed: 41 })), book).text, '1.000');
  assert.equal(readText(segment(render('1,000', { seed: 42 })), book).text, '1,000');
});

test('teaching refuses when the answer does not line up with the shapes', () => {
  const book = new GlyphBook();
  const r = teach(segment(render('1234')), '123', book);
  assert.equal(r.ok, false);
  assert.match(r.message, /4 shape/);
  assert.equal(book.size, 0);
});

test('"_" teaches a glyph to skip — an icon in front of a stack', () => {
  const book = taughtBook();
  // "$" stands in for a chip icon here: taught as skip, it vanishes from reads.
  const iconBook = new GlyphBook(book.samples.filter((s) => s.ch !== '$'));
  assert.ok(teach(segment(render('$5', { seed: 50 })), '_5', iconBook).ok);
  assert.equal(readText(segment(render('$80', { seed: 51 })), iconBook).text, '80');
});

// ── Numbers ─────────────────────────────────────────────────────────────────

test('amount parsing: separators, suffixes, and refusing two numbers', () => {
  const t = (text) => parseAmount({ text, unknown: 0 });
  assert.equal(t('$1,234.50'), 1234.5);
  assert.equal(t('1.234,50'), 1234.5);
  assert.equal(t('1,50'), 1.5);
  assert.equal(t('12.5K'), 12500);
  assert.equal(t('Call 2.50'), 2.5);
  assert.equal(t('1,000,000'), 1000000);
  assert.equal(t('Pot: 7'), 7);
  assert.equal(t(''), null);
  assert.equal(t('1/2'), null);
  assert.deepEqual(parseBlinds({ text: '$0.01 / $0.02', unknown: 0 }), { smallBlind: 0.01, bigBlind: 0.02 });
  assert.deepEqual(parseBlinds({ text: 'Blinds 25/50', unknown: 0 }), { smallBlind: 25, bigBlind: 50 });
  assert.equal(parseBlinds({ text: '50/25', unknown: 0 }), null);
});

test('button labels are normalised to what the action-bar patterns accept', () => {
  assert.equal(normalizeLabel('Raise to 5'), 'Raise 5');
  assert.equal(normalizeLabel('Bet  2.50'), 'Bet 2.50');
  assert.equal(normalizeLabel('Call 1'), 'Call 1');
});

// ── Cards and markers ───────────────────────────────────────────────────────

function card(rank, red, { seed = 1, dx = 0 } = {}) {
  // A white card with the rank drawn in its colour; a different suit is a
  // different mark under the rank.
  const b = render(rank, { fg: red ? [200, 20, 30] : [20, 20, 20], bg: [250, 250, 250], seed, noise: 4, pad: 6 + dx, extraW: 8 });
  return b;
}

test('cards: taught faces match themselves, not their neighbours', () => {
  const book = new PatternBook();
  book.learn('cards', 'Ah', patternVector(card('1', true), 'card'));
  book.learn('cards', 'As', patternVector(card('1', false), 'card'));
  book.learn('cards', 'Kh', patternVector(card('7', true), 'card'));
  book.learn('cards', 'none', patternVector(render('', { extraW: 40, bg: [28, 70, 40] }), 'card'));
  const look = (b) => book.classify('cards', 'card', patternVector(b, 'card')).label;
  assert.equal(look(card('1', true, { seed: 9 })), 'Ah');
  assert.equal(look(card('1', false, { seed: 9 })), 'As');
  assert.equal(look(card('7', true, { seed: 9 })), 'Kh');
});

test('cards: a face nobody taught is unknown, not its nearest guess', () => {
  const book = new PatternBook();
  book.learn('cards', 'Ah', patternVector(card('1', true), 'card'));
  book.learn('cards', 'As', patternVector(card('1', false), 'card'));
  const m = book.classify('cards', 'card', patternVector(card('8', true), 'card'));
  assert.equal(m.label, null);
  assert.ok(m.nearest);
});

test('cards: a dimmed card (showdown overlay) is never given a taught name', () => {
  const book = new PatternBook();
  book.learn('cards', 'Ah', patternVector(card('1', true), 'card'));
  book.learn('cards', 'Kh', patternVector(card('7', true), 'card'));
  // The client greys the whole board out at showdown: same picture, ~55% bright.
  const dim = (b) => {
    const d = new Uint8Array(b.data);
    for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] * 0.55);
    return { ...b, data: d };
  };
  const m = book.classify('cards', 'card', patternVector(dim(card('8', true, { seed: 3 })), 'card'));
  assert.equal(m.label, null, 'an untaught 8 under the overlay is not the nearest taught card');
  const same = book.classify('cards', 'card', patternVector(dim(card('1', true, { seed: 3 })), 'card'));
  assert.equal(same.label, null, 'nor even a taught one: with no white face there is no corner to check');
});

test('card labels normalise from the ways people type them', () => {
  assert.equal(normalizeCardLabel('ah'), 'Ah');
  assert.equal(normalizeCardLabel('10s'), 'Ts');
  assert.equal(normalizeCardLabel('K♦'), 'Kd');
  assert.equal(normalizeCardLabel('Kx'), null);
});

// ── Profiles ────────────────────────────────────────────────────────────────

const R = (x, y, w = 0.08, h = 0.04) => ({ x, y, w, h });

function threeHanded() {
  const p = blankProfile('t', 'Test site', 3);
  p.windowTitle = 'Test Poker';
  p.refSize = { w: 1000, h: 700 };
  p.heroSeat = 0;
  p.seats = [
    { stack: R(0.45, 0.85), bet: R(0.45, 0.7), dealer: R(0.4, 0.75, 0.03, 0.03), cards: R(0.5, 0.78) },
    { stack: R(0.1, 0.3), bet: R(0.2, 0.35), dealer: R(0.2, 0.25, 0.03, 0.03), cards: R(0.12, 0.22) },
    { stack: R(0.8, 0.3), bet: R(0.7, 0.35), dealer: R(0.7, 0.25, 0.03, 0.03), cards: R(0.8, 0.22) },
  ];
  p.pot = R(0.45, 0.4);
  p.stake = { smallBlind: 0.01, bigBlind: 0.02 };
  p.board = [0, 1, 2, 3, 4].map((i) => R(0.3 + i * 0.08, 0.48, 0.06, 0.1));
  p.heroCards = [R(0.45, 0.75, 0.05, 0.08), R(0.5, 0.75, 0.05, 0.08)];
  p.turn = R(0.45, 0.95, 0.1, 0.02);
  p.buttons = [
    { id: 'left', rect: R(0.6, 0.9) },
    { id: 'middle', rect: R(0.7, 0.9) },
    { id: 'right', rect: R(0.8, 0.9) },
    { id: 'half', rect: R(0.7, 0.85, 0.04, 0.03) },
    { id: 'pot', rect: R(0.75, 0.85, 0.04, 0.03), fixedLabel: 'Pot' },
  ];
  p.betInput = R(0.85, 0.85);
  return p;
}

test('a profile with everything drawn has no problems; regions get stable ids', () => {
  const p = validateProfile(threeHanded());
  assert.ok(p);
  assert.deepEqual(profileProblems(p), []);
  const ids = regionsOf(p).map((r) => r.id);
  for (const id of ['pot', 'turn', 'board1', 'board5', 'hero2', 'seat2.stack', 'seat3.dealer', 'seat1.cards', 'button:right', 'betInput']) {
    assert.ok(ids.includes(id), id);
  }
});

test('a profile missing the essentials says what is missing', () => {
  const p = blankProfile('x', 'X', 6);
  const problems = profileProblems(p).join(' ');
  assert.match(problems, /window title/);
  assert.match(problems, /stack box/);
  assert.match(problems, /hole cards/);
  assert.match(problems, /dealer/);
});

test('validateProfile drops boxes outside the window and keeps the rest', () => {
  const p = threeHanded();
  p.pot = { x: 0.95, y: 0.5, w: 0.2, h: 0.1 };
  const v = validateProfile(p);
  assert.equal(v.pot, undefined);
  assert.equal(v.board.length, 5);
});

// ── Assembly ────────────────────────────────────────────────────────────────

const txt = (text, unknown = 0) => ({ text: { text, empty: text === '', unknown, glyphs: text.length }, blank: text === '' });
const pat = (label, dOn = 0.01) => ({ match: { label, nearest: label, d: 0.01, dOn }, blank: label === null });

function flopReadings(overrides = {}) {
  const m = new Map(
    Object.entries({
      pot: txt('0.15'),
      turn: pat('on'),
      board1: pat('Ah'),
      board2: pat('Kd'),
      board3: pat('7c'),
      board4: pat('none'),
      board5: pat('none'),
      hero1: pat('Qs'),
      hero2: pat('Qh'),
      'seat1.stack': txt('1.80'),
      'seat1.bet': txt(''),
      'seat1.dealer': pat('off', 0.3),
      'seat1.cards': pat('on'),
      'seat2.stack': txt('2.10'),
      'seat2.bet': txt('0.06'),
      'seat2.dealer': pat('on', 0.02),
      'seat2.cards': pat('on'),
      'seat3.stack': txt('1.95'),
      'seat3.bet': txt(''),
      'seat3.dealer': pat('off', 0.4),
      'seat3.cards': pat('off'),
      'button:left': txt('Fold'),
      'button:middle': txt('Call 0.06'),
      'button:right': txt('Raise to 0.18'),
      'button:half': txt(''),
      'button:pot': txt('xx'),
      ...overrides,
    }),
  );
  return m;
}

test('assembled flop: cards, dealer, folded seat, bar and price all land', () => {
  const p = validateProfile(threeHanded());
  const { raw, notes } = assemble({ profile: p, readings: flopReadings(), win: { x: 0, y: 0, w: 1000, h: 700 }, heroName: 'me', at: 1 });
  assert.equal(raw.ok, true);
  assert.deepEqual(raw.board, ['=Ah', '=Kd', '=7c']);
  assert.deepEqual(raw.seats[0].cards, ['=Qs', '=Qh']);
  assert.equal(raw.seats[0].name, 'me');
  assert.equal(raw.seats[0].active, true);
  assert.equal(raw.seats[1].dealer, true);
  assert.equal(raw.seats.filter((s) => s.dealer).length, 1);
  assert.equal(raw.seats[1].faceDown, 2);
  assert.equal(raw.seats[2].faceDown, 0, 'seat 3 has no cards: folded');
  assert.equal(raw.seats[1].bet, 0.06);
  assert.equal(raw.seats[0].bet, 0);
  assert.equal(raw.pot, 0.15);
  assert.deepEqual(raw.buttons.map((b) => b.label), ['Fold', 'Call 0.06', 'Raise 0.18']);
  assert.deepEqual(raw.presets.map((b) => b.label), ['Pot']);
  assert.ok(raw.betInput);
  assert.equal(raw.bigBlind, 0.02);
  assert.equal(notes.turn, true);
  // And the shared price logic reads the call off the assembled bar.
  const price = readPrice({ buttons: raw.buttons, ours: true, maxBet: 0.06, heroBet: 0 });
  assert.equal(price.toCall, 0.06);
});

test('turn marker off: the bar is not offered, so pre-action boxes cannot pass for a turn', () => {
  const p = validateProfile(threeHanded());
  const { raw } = assemble({ profile: p, readings: flopReadings({ turn: pat('off') }), win: { x: 0, y: 0, w: 1000, h: 700 }, heroName: 'me', at: 1 });
  assert.equal(raw.buttons.length, 0);
  assert.equal(raw.presets.length, 0);
  assert.equal(raw.betInput, null);
  assert.equal(raw.seats[0].active, false);
});

test('an unknown card blocks rather than shortens the board; a flat slot is empty', () => {
  const p = validateProfile(threeHanded());
  const unknown = { match: { label: null, nearest: 'Ah', d: 0.2, dOn: Infinity }, blank: false };
  const flat = { match: { label: null, nearest: 'Ah', d: 0.3, dOn: Infinity }, blank: true };
  const a = assemble({ profile: p, readings: flopReadings({ board2: unknown }), win: { x: 0, y: 0, w: 1000, h: 700 }, heroName: 'me', at: 1 }).raw;
  assert.deepEqual(a.board, ['=Ah', '?board2', '=7c']);
  const b = assemble({ profile: p, readings: flopReadings({ board1: flat, board2: flat, board3: flat }), win: { x: 0, y: 0, w: 1000, h: 700 }, heroName: 'me', at: 1 }).raw;
  assert.deepEqual(b.board, []);
});

test('a flop caught mid-deal is held as unknown, not solved as a one-card board', () => {
  const p = validateProfile(threeHanded());
  const { raw } = assemble({ profile: p, readings: flopReadings({ board2: pat('none'), board3: pat('none') }), win: { x: 0, y: 0, w: 1000, h: 700 }, heroName: 'me', at: 1 });
  assert.deepEqual(raw.board, ['=Ah', '?dealing']);
});

test('a button label with an untaught character is left off the bar and reported', () => {
  const p = validateProfile(threeHanded());
  const { raw, notes } = assemble({ profile: p, readings: flopReadings({ 'button:middle': txt('Ca?l 0.06', 1) }), win: { x: 0, y: 0, w: 1000, h: 700 }, heroName: 'me', at: 1 });
  assert.deepEqual(raw.buttons.map((b) => b.label), ['Fold', 'Raise 0.18']);
  assert.equal(notes.unreadButtons.length, 1);
});

test('an unreadable stack is null (never zero), and an unreadable bet is unread', () => {
  const p = validateProfile(threeHanded());
  const { raw } = assemble({
    profile: p,
    readings: flopReadings({ 'seat1.stack': txt('1.?0', 1), 'seat2.bet': txt('0.?6', 1) }),
    win: { x: 0, y: 0, w: 1000, h: 700 },
    heroName: 'me',
    at: 1,
  });
  assert.equal(raw.seats[0].stack, null);
  assert.equal(raw.seats[1].bet, null);
  assert.equal(raw.seats[1].betSource, null);
});

test('the pot can be told it excludes the bets in front', () => {
  const p = validateProfile({ ...threeHanded(), potIncludesBets: false });
  const { raw } = assemble({ profile: p, readings: flopReadings(), win: { x: 0, y: 0, w: 1000, h: 700 }, heroName: 'me', at: 1 });
  assert.equal(Math.round(raw.pot * 100) / 100, 0.21);
});

// ── Whose turn it is, before anything is pressed ─────────────────────────────
//
// A profile with no turn marker reads any verb in a button box as hero's turn.
// On a client that draws "Check/Fold" tick-boxes where the action bar goes,
// that is every pass. Reading is one thing; pressing needs the marker, or the
// user's word that the buttons only appear on their turn.

test('a profile cannot press until it can tell whose turn it is', () => {
  const withMarker = validateProfile(threeHanded());
  assert.equal(canTellTurn(withMarker), true, 'a drawn turn marker is enough');

  const bare = validateProfile({ ...threeHanded(), turn: undefined });
  assert.equal(canTellTurn(bare), false, 'no marker and no confirmation: read-only');
  assert.match(profileHints(bare).join(' '), /buttons are pressed once the app has watched/);
  assert.deepEqual(profileProblems(bare), [], 'it is still a complete profile for advice');

  const confirmed = validateProfile({ ...threeHanded(), turn: undefined, barOnlyOnTurn: true });
  assert.equal(canTellTurn(confirmed), true, 'the user said the bar only appears on their turn');
  assert.equal(validateProfile({ ...threeHanded(), turn: undefined, barOnlyOnTurn: 'yes' }).barOnlyOnTurn, false, 'only a real true counts');
});

test('cards: a corner that fits two different ranks names neither (fanned hand, left pip in the box)', () => {
  // Vectors built directly: the whole-card part differs, the corner part is the
  // same picture for both taught cards, as when the corner found is a pip of
  // the neighbouring card rather than this card's own rank.
  const len = patternVector(card('1', true), 'card').length;
  const whole = 16 * 22 * 3; // the whole-card print comes first (GRID.card, three channels)
  assert.ok(len > whole);
  const seq = seeded(7);
  const corner = Array.from({ length: len - whole }, () => seq());
  const wholeA = Array.from({ length: whole }, () => seq());
  const wholeB = Array.from({ length: whole }, () => seq());
  const book = new PatternBook();
  book.learn('cards', '3s', wholeA.concat(corner));
  book.learn('cards', 'Qd', wholeB.concat(corner));
  const near = wholeA.map((x) => Math.min(1, x + 0.02)).concat(corner);
  const m = book.classify('cards', 'card', near);
  assert.equal(m.nearest, '3s');
  assert.equal(m.label, null, 'the corner does not tell a 3 from a queen, so it is not reading a rank');
  // Control: give each its own corner and the same read is accepted.
  const book2 = new PatternBook();
  const cornerB = corner.map((x) => 1 - x);
  book2.learn('cards', '3s', wholeA.concat(corner));
  book2.learn('cards', 'Qd', wholeB.concat(cornerB));
  assert.equal(book2.classify('cards', 'card', near).label, '3s');
});

test('cards: the corner index is the tight rank-over-suit pair, not a neighbour pip with ink far below it', () => {
  // A white face. Top-left: a big solid pip of the card underneath (not
  // touching the edge), with a speck of ink far below it. Further right: this
  // card's own rank glyph, its small suit two pixels under it.
  const W = 120, H = 130;
  const data = new Uint8Array(W * H * 4).fill(250);
  const ink = (x0, y0, x1, y1) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const p = (y * W + x) * 4;
      data[p] = 20; data[p + 1] = 20; data[p + 2] = 20; data[p + 3] = 255;
    }
  };
  ink(2, 7, 24, 38); // neighbour pip
  ink(2, 64, 8, 70); // speck far below it
  ink(46, 7, 50, 27); ink(46, 7, 62, 10); // this card's rank: an "F"-ish glyph
  ink(40, 30, 54, 44); // its suit, right under
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const found = cornerBoxes({ w: W, h: H, data });
  assert.ok(found);
  assert.equal(found.rank.x0, 46, 'the rank is this card\'s own glyph');
  assert.equal(found.suit.y0, 30);
});

test('cards: a narrow strip of a fanned card finds a rank wider than half the strip (PokerTH J)', () => {
  // The visible 24 px of a left hole card whose right part lies under the
  // other card. PokerTH's J spans x 2-18: its top bar and stem sit right of
  // the half-width line that used to bound the search.
  const W = 24, H = 52;
  const data = new Uint8Array(W * H * 4).fill(250);
  const ink = (x0, y0, x1, y1) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const p = (y * W + x) * 4;
      data[p] = 20; data[p + 1] = 20; data[p + 2] = 20;
    }
  };
  ink(10, 4, 18, 7); // top bar
  ink(13, 8, 15, 28); // stem
  ink(2, 21, 5, 27); ink(3, 26, 15, 30); // hook
  ink(4, 34, 14, 44); // spade under it
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const found = cornerBoxes({ w: W, h: H, data });
  assert.ok(found, 'an index is found');
  assert.equal(found.rank.x0, 2);
  assert.equal(found.rank.x1, 18, 'the whole J, not a sliver of its bar');
  assert.ok(found.suit, 'the spade under it is the suit');
  assert.equal(found.suit.y0, 34);
  const v = patternVector({ w: W, h: H, data }, 'card');
  assert.ok(v.slice(-192 - 240).some((x) => x !== 0), 'the vector carries a corner, so the card can be read');
});

test('cards: a suit below 55% of a short box is still found (PokerTH tall "10")', () => {
  const W = 47, H = 52;
  const data = new Uint8Array(W * H * 4).fill(250);
  const ink = (x0, y0, x1, y1) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const p = (y * W + x) * 4;
      data[p] = 20; data[p + 1] = 20; data[p + 2] = 20;
    }
  };
  ink(2, 4, 4, 30); ink(8, 4, 16, 30); // a tall "10" (a solid 0 is fine here)
  ink(4, 33, 14, 44); // its suit, below 55% of the box
  ink(30, 10, 44, 48); // the picture frame / pips to the right
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const found = cornerBoxes({ w: W, h: H, data });
  assert.ok(found?.suit, 'the suit is found on a second, deeper look');
  assert.equal(found.suit.y0, 33);
  assert.equal(found.rank.x0, 2);
});

test('cards: with no suit in the corner, a same-rank card a little different is not named (10s vs taught 10c)', () => {
  const N = 1056, R = 240, S = 192;
  const taught = [...new Array(N).fill(0.5), ...Array.from({ length: R }, (_, i) => (i % 7) / 7), ...new Array(S).fill(0)];
  const book = new PatternBook({ cards: [{ label: 'Tc', v: taught }] });
  const other = taught.map((x, i) => (i < N ? x + 0.037 : x));
  const m = book.classify('cards', 'card', other);
  assert.equal(m.label, null, 'a black suit cannot be told apart without the suit pip');
  assert.equal(m.nearest, 'Tc');
  assert.equal(book.classify('cards', 'card', taught).label, 'Tc', 'the same picture still reads');
  // With a suit in the corner the usual limit applies.
  const suited = [...taught.slice(0, N + R), ...new Array(S).fill(0.3)];
  const book2 = new PatternBook({ cards: [{ label: 'Tc', v: suited }] });
  assert.equal(book2.classify('cards', 'card', suited.map((x, i) => (i < N ? x + 0.037 : x))).label, 'Tc');
});

test('an untaught 6d is not read as the 8d taught in the same slot (live 247freepoker vectors)', async () => {
  const { readFileSync } = await import('node:fs');
  const fx = JSON.parse(readFileSync(new URL('./fixtures/vision-247-6d-vs-8d.json', import.meta.url), 'utf8'));
  const book = new PatternBook({ cards: [{ label: '8d', v: fx.taught8d }] });
  // The whole cards are 0.001 apart; only the rank corner (0.043) differs.
  const m = book.classify('cards', 'card', fx.live6d);
  assert.equal(m.label, null);
  assert.equal(m.nearest, '8d');
  // The 8d itself, seen again in that slot, still reads.
  assert.equal(book.classify('cards', 'card', fx.taught8d).label, '8d');
});

test('typedAmount: whole-chip stakes type whole numbers', async () => {
  const { typedAmount } = await import('./.build/vision.mjs');
  assert.equal(typedAmount(370.4, 20, { added: false, smallBlind: 10, bigBlind: 20 }), 370);
  assert.equal(typedAmount(0.47, 0, { added: false, smallBlind: 0.01, bigBlind: 0.02 }), 0.47);
  assert.equal(typedAmount(1.234, 0, { added: false, smallBlind: 0.5, bigBlind: 1 }), 1.23);
  assert.equal(typedAmount(6.6, 0, { added: false, smallBlind: null, bigBlind: null }), 6.6, 'unknown stakes keep cents');
});

test('typedAmount: a box that takes the chips to add gets the raise less what is in front (PokerTH)', async () => {
  const { typedAmount, validateProfile } = await import('./.build/vision.mjs');
  // Raise to 370 from the big blind (20 in): type 350, not 370 (which went in as 390).
  assert.equal(typedAmount(370.4, 20, { added: true, smallBlind: 10, bigBlind: 20 }), 350);
  assert.equal(typedAmount(370, null, { added: true, smallBlind: 10, bigBlind: 20 }), null, 'unread bet: nothing is typed');
  assert.equal(typedAmount(20, 20, { added: true, smallBlind: 10, bigBlind: 20 }), null, 'nothing to add');
  const p = validateProfile({ id: 'x', name: 'x', seats: [{}, {}], board: [], heroCards: [], buttons: [], amountIsAdded: true });
  assert.equal(p.amountIsAdded, true, 'the option survives saving');
  assert.equal(validateProfile({ id: 'x', name: 'x', seats: [{}, {}], board: [], heroCards: [], buttons: [] }).amountIsAdded, undefined);
});
