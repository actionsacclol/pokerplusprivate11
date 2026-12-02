// The reader teaching itself: touching characters cut apart, OCR answers that
// do not fit the shapes refused, the usual OCR confusions in amounts undone,
// and a layout found from words and pixels alone.
//
// Small bold amounts on real clients touch: "$1,000" segments as "$", "1",
// ",", "000". These are rendered here with no tracking between repeated
// characters, which fuses them the same way.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alignSeats,
  applyDetection,
  blankProfile,
  layoutShift,
  GlyphBook,
  PatternBook,
  cardDistances,
  crop,
  detectLayout,
  findMarker,
  isSubsequence,
  plausible,
  mergeWords,
  patternVector,
  rankHint,
  readText,
  registerTile,
  segment,
  splitTo,
  teach,
  undoConfusions,
} from './.build/vision.mjs';

const FONT = {
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.', '.....'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.', '.....'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.', '.....'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.', '.....'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..', '.....'],
  ',': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..', '.#...'],
  $: ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..', '.....'],
};

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Like the main test font, but a repeated character touches its twin. */
function renderTouching(text, { scale = 2, pad = 4, fg = [240, 240, 240], bg = [150, 10, 10], noise = 5, seed = 1 } = {}) {
  const rnd = seeded(seed);
  const cols = [];
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const g = FONT[chars[i]];
    if (!g) throw new Error(`no glyph ${chars[i]}`);
    // Full width so twins share a solid edge, as bold digits do.
    for (let x = 0; x < 5; x++) {
      const col = g.map((row) => row[x] === '#');
      if (col.some(Boolean) || chars[i] === chars[i + 1] || chars[i] === chars[i - 1]) cols.push(col);
    }
    if (chars[i + 1] !== chars[i]) cols.push(null);
  }
  const w = cols.length * scale + pad * 2;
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

// ── Touching characters ─────────────────────────────────────────────────────

test('twins really do touch in the rendering — fewer shapes than characters', () => {
  const seg = segment(renderTouching('$1,000'));
  assert.ok(seg.glyphs.length < 6, `got ${seg.glyphs.length} shapes`);
});

test('a fused amount teaches from its full answer, one shape per character', () => {
  const book = new GlyphBook();
  const seg = segment(renderTouching('$1,000'));
  const pieces = splitTo(seg, 6, [...'$1,000']);
  assert.ok(pieces, 'splitTo found a cut');
  assert.equal(pieces.length, 6);
  const r = teach(seg, '$1,000', book);
  assert.ok(r.ok, r.message);
});

test('an OCR answer that dropped repeated zeros is refused, not learned as a wide "0"', () => {
  const book = new GlyphBook();
  for (const short of ['$1,0', '$1,00']) {
    const r = teach(segment(renderTouching('$1,000')), short, book);
    assert.equal(r.ok, false, `"${short}" was taught`);
  }
  assert.equal(book.size, 0);
});

test('a dry run checks without learning', () => {
  const book = new GlyphBook();
  const r = teach(segment(renderTouching('$1,000')), '$1,000', book, { dryRun: true });
  assert.ok(r.ok, r.message);
  assert.equal(book.size, 0);
});

test('taught once, it reads other amounts whose digits touch', () => {
  const book = new GlyphBook();
  assert.ok(teach(segment(renderTouching('$1,000', { seed: 3 })), '$1,000', book).ok);
  assert.ok(teach(segment(renderTouching('$998', { seed: 4 })), '$998', book).ok);
  assert.ok(teach(segment(renderTouching('$5', { seed: 5 })), '$5', book).ok);
  for (const [text, seed] of [['$1,000', 11], ['$100', 12], ['$5,000', 13], ['$9,000', 14], ['$155', 15]]) {
    const r = readText(segment(renderTouching(text, { seed })), book);
    assert.equal(r.text, text);
    assert.equal(r.unknown, 0);
  }
});

test('more characters than shapes, but the shapes cannot hold them: no cut', () => {
  const seg = segment(renderTouching('$5'));
  assert.equal(splitTo(seg, 1), null);
});

// ── OCR answers ─────────────────────────────────────────────────────────────

const stack = { id: 'seat2.stack', kind: 'text' };
const button = { id: 'button:fold', kind: 'button' };

test('the usual OCR slips in an amount are put back', () => {
  assert.equal(undoConfusions('$1,om'), '$1,000');
  assert.equal(undoConfusions('sl,ooo'), '$1,000');
  assert.equal(undoConfusions('$1,0O0'), '$1,000');
  assert.equal(undoConfusions('$998'), '$998');
  // A real million suffix is left alone.
  assert.equal(undoConfusions('$1.5m'), '$1.5m');
});

test('an amount box only takes amounts; a button only takes a label', () => {
  assert.deepEqual(plausible(stack, '$1,000'), { ok: true, text: '$1,000' });
  assert.equal(plausible(stack, 'Fold').ok, false);
  assert.equal(plausible(stack, 'Mike').ok, false);
  assert.deepEqual(plausible(button, '— Fold —'), { ok: true, text: 'Fold' });
  assert.equal(plausible(button, '$12').ok, false);
});

test('subsequence: what OCR saw, in order, inside the font\'s reading', () => {
  assert.ok(isSubsequence('$1,0', '$1,000'));
  assert.ok(!isSubsequence('$1,9', '$1,000'));
});

// ── Layout from one screenshot ──────────────────────────────────────────────

function table(W, H, paint) {
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [r, g, b] = paint(x, y);
      const p = (y * W + x) * 4;
      data[p] = b;
      data[p + 1] = g;
      data[p + 2] = r;
      data[p + 3] = 255;
    }
  }
  return { w: W, h: H, data };
}

test('a table found from words: the action bar, the pot and the seats', () => {
  const W = 1000;
  const H = 700;
  const panels = [
    { x: 560, y: 620, w: 120, h: 50 },
    { x: 700, y: 620, w: 120, h: 50 },
    { x: 840, y: 620, w: 120, h: 50 },
  ];
  const inPanel = (x, y) => panels.some((p) => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h);
  const bitmap = table(W, H, (x, y) => (inPanel(x, y) ? [200, 40, 40] : [20, 90, 50]));
  const word = (text, x, y, w = 40, h = 14) => ({ text, x, y, w, h });
  const words = [
    word('Fold', 600, 638),
    word('Check', 735, 638, 50),
    word('Raise', 880, 638),
    word('Pot:', 450, 300, 30),
    word('$6', 485, 300, 20),
    // Hero, bottom middle; two opponents, left and right.
    word('Hero', 470, 560),
    word('$998', 470, 580),
    word('John', 80, 300),
    word('$998', 80, 320),
    word('Mike', 860, 300),
    word('$1,000', 860, 320, 50),
  ];
  const d = detectLayout({ bitmap, words, title: 'Hold\'em $1/$2', heroName: 'Hero' });
  const ids = d.layout.buttons.map((b) => b.id).sort();
  assert.deepEqual(ids, ['check', 'fold', 'raise']);
  assert.ok(d.layout.pot, 'pot found');
  assert.equal(d.layout.seats.length, 3, d.notes.join('\n'));
  // Hero's stack is the bottom-middle one.
  const hero = d.layout.seats[d.layout.heroSeat];
  assert.ok(hero.stack && hero.stack.y > 0.75, 'hero seat at the bottom');
  // Buttons grew out to their panels, not just the word.
  const fold = d.layout.buttons.find((b) => b.id === 'fold');
  assert.ok(fold.rect.w * W > 80, `fold box ${Math.round(fold.rect.w * W)}px wide`);
});

test('an OCR tile that came back shifted is moved onto the whole-window words, not doubled', () => {
  const whole = [
    { text: 'George', x: 810, y: 641, w: 47, h: 12 },
    { text: '$998', x: 818, y: 613, w: 32, h: 16 },
  ];
  // The tile straightened slanted text and its boxes came back 25px right, 45px down.
  const tile = [
    { text: 'George', x: 835, y: 686, w: 47, h: 12 },
    { text: '$998', x: 843, y: 658, w: 32, h: 16 },
    { text: 'Call', x: 847, y: 720, w: 26, h: 11 },
  ];
  const fixed = registerTile(tile, whole);
  const merged = mergeWords([whole, fixed]);
  assert.equal(merged.filter((w) => w.text === '$998').length, 1, 'one stack, not a ghost seat');
  const call = merged.find((w) => w.text === 'Call');
  assert.ok(call && Math.abs(call.x - 822) < 2 && Math.abs(call.y - 675) < 2, 'the tile-only word moved with it');
});

test('a tile whose shared words disagree on the shift is dropped', () => {
  const whole = [
    { text: 'Fold', x: 100, y: 600, w: 40, h: 14 },
    { text: 'Raise', x: 400, y: 600, w: 40, h: 14 },
    { text: 'Check', x: 250, y: 600, w: 50, h: 14 },
  ];
  const tile = [
    { text: 'Fold', x: 100, y: 600, w: 40, h: 14 },
    { text: 'Raise', x: 460, y: 680, w: 40, h: 14 },
    { text: 'Check', x: 200, y: 520, w: 50, h: 14 },
  ];
  assert.deepEqual(registerTile(tile, whole), []);
});

// ── Cards: the rank is in the corner ────────────────────────────────────────

/**
 * A card the way most clients draw one: a white face on felt, the rank in the
 * top-left corner with a small suit under it, and one big suit pip in the
 * middle. Two cards of one suit differ only in that corner letter.
 */
function cardOnFelt(rank, suit, { ox = 0, oy = 0, seed = 1 } = {}) {
  const rnd = seeded(seed);
  const W = 70;
  const H = 94;
  const cw = 56;
  const ch = 80;
  const red = suit === 'd';
  const ink = red ? [205, 15, 25] : [15, 15, 15];
  const glyph = FONT[rank];
  const inSuit = (x, y, cx, cy, r) =>
    suit === 'd' ? Math.abs(x - cx) + Math.abs(y - cy) <= r : (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  return table(W, H, (x, y) => {
    const n = () => Math.round((rnd() - 0.5) * 6);
    const cx = x - 7 - ox;
    const cy = y - 7 - oy;
    if (cx < 0 || cy < 0 || cx >= cw || cy >= ch) return [20 + n(), 90 + n(), 50 + n()];
    if (cx === 0 || cy === 0 || cx === cw - 1 || cy === ch - 1) return [190, 190, 190];
    // Rank: the 5x8 font at 2x, from (4,4).
    const gx = Math.floor((cx - 4) / 2);
    const gy = Math.floor((cy - 4) / 2);
    if (gx >= 0 && gx < 5 && gy >= 0 && gy < 7 && glyph[gy][gx] === '#') return ink;
    // Small suit under it, and the big pip.
    if (inSuit(cx, cy, 9, 25, 4)) return ink;
    if (inSuit(cx, cy, 28, 45, 13)) return ink;
    return [248 + n() / 3, 248 + n() / 3, 248 + n() / 3];
  });
}

test('cards: one suit, different ranks — close as whole cards, told apart by the corner', () => {
  const nine = patternVector(cardOnFelt('9', 'd'), 'card');
  const eight = patternVector(cardOnFelt('8', 'd'), 'card');
  // The trap this guards against: as whole cards these are near-identical.
  assert.ok(cardDistances(nine, eight).whole < 0.075, `whole ${cardDistances(nine, eight).whole}`);
  const book = new PatternBook();
  book.learn('cards', '9d', nine);
  const m = book.classify('cards', 'card', eight);
  assert.equal(m.label, null, 'an untaught 8 must not read as the taught 9');
});

test('cards: one rank, different suits are told apart by the small suit', () => {
  const book = new PatternBook();
  book.learn('cards', '9d', patternVector(cardOnFelt('9', 'd'), 'card'));
  const m = book.classify('cards', 'card', patternVector(cardOnFelt('9', 's'), 'card'));
  assert.equal(m.label, null);
});

test('cards: the same card a few pixels over in its box still matches', () => {
  const book = new PatternBook();
  book.learn('cards', '9d', patternVector(cardOnFelt('9', 'd'), 'card'));
  for (const [ox, oy] of [[3, 0], [-3, 2], [2, -3], [-4, -4]]) {
    const m = book.classify('cards', 'card', patternVector(cardOnFelt('9', 'd', { ox, oy, seed: 7 }), 'card'));
    assert.equal(m.label, '9d', `offset ${ox},${oy}: d=${m.d}`);
  }
});

test('cards: a card taught before the corner print existed is ignored, never half-matched', () => {
  const book = new PatternBook({ cards: [{ label: '9d', v: patternVector(cardOnFelt('9', 'd'), 'card').slice(0, 16 * 22 * 3) }] });
  const m = book.classify('cards', 'card', patternVector(cardOnFelt('9', 'd'), 'card'));
  assert.equal(m.label, null);
});

// ── Markers: an estimated spot finds the real one ───────────────────────────

function feltWithChip(chip) {
  return table(240, 160, (x, y) => {
    if (chip) {
      const r = Math.hypot(x - chip.x, y - chip.y);
      if (r <= 6) return [240, 240, 240];
      if (r <= 11) return [200, 20, 30];
    }
    return [20, 90, 50];
  });
}

test('a dealer spot guessed a little off finds the chip, and only a chip', () => {
  const taught = feltWithChip({ x: 60, y: 60 });
  const book = new PatternBook();
  book.learn('dealer', 'on', patternVector(crop(taught, 48, 48, 24, 24), 'flag'));
  book.learn('dealer', 'off', patternVector(crop(taught, 150, 100, 24, 24), 'flag'));
  // The chip on another seat, 14px right and 9px down from where it was guessed.
  const now = feltWithChip({ x: 170, y: 90 });
  const at = findMarker(now, { x: 144, y: 69, w: 24, h: 24 }, book, 'dealer');
  assert.ok(at, 'found');
  assert.ok(Math.abs(at.x - 158) <= 1 && Math.abs(at.y - 78) <= 1, `at ${at.x},${at.y}`);
  assert.equal(findMarker(feltWithChip(null), { x: 144, y: 69, w: 24, h: 24 }, book, 'dealer'), null);
});

test('rank hint: a new card gets the rank of a named card with the same letter, in either colour', () => {
  const book = new PatternBook();
  book.learn('cards', '9s', patternVector(cardOnFelt('9', 's'), 'card'));
  book.learn('cards', '8s', patternVector(cardOnFelt('8', 's'), 'card'));
  book.learn('cards', '1s', patternVector(cardOnFelt('1', 's'), 'card'));
  // A red nine nobody named: the ink is red, the letter is the same.
  assert.equal(rankHint(book, 'cards', patternVector(cardOnFelt('9', 'd', { ox: 2, oy: 1, seed: 4 }), 'card')), '9');
  assert.equal(rankHint(book, 'cards', patternVector(cardOnFelt('8', 'd', { seed: 5 }), 'card')), '8');
});

test('rank hint: no hint for a rank nobody has named yet', () => {
  const book = new PatternBook();
  book.learn('cards', '9s', patternVector(cardOnFelt('9', 's'), 'card'));
  book.learn('cards', '1s', patternVector(cardOnFelt('1', 's'), 'card'));
  assert.equal(rankHint(book, 'cards', patternVector(cardOnFelt('5', 'd'), 'card')), null);
  // "none" and "back" samples never give a rank.
  const empty = new PatternBook();
  empty.learn('cards', 'none', patternVector(cardOnFelt('5', 'd'), 'card'));
  assert.equal(rankHint(empty, 'cards', patternVector(cardOnFelt('5', 'd'), 'card')), null);
});

test('a table that moved: boxes detection did not find again move with the ones it did', () => {
  const p = blankProfile('t', 't', 3);
  const box = (x, y) => ({ x, y, w: 0.06, h: 0.03 });
  p.seats = [{ stack: box(0.4, 0.7), dealer: box(0.5, 0.72) }, { stack: box(0.1, 0.4) }, { stack: box(0.7, 0.4) }];
  p.heroCards = [box(0.42, 0.55), box(0.47, 0.55)];
  p.pot = box(0.4, 0.3);
  const dy = 56 / 912;
  const layout = {
    seats: p.seats.map((s) => ({ stack: { ...s.stack, y: s.stack.y + dy } })),
    heroSeat: 0,
    board: [],
    heroCards: p.heroCards.map((r) => ({ ...r, y: r.y + dy })),
    buttons: [],
    refSize: { w: 1304, h: 912 },
  };
  const s = layoutShift(p, layout);
  assert.ok(s && Math.abs(s.dy - dy) < 1e-6 && Math.abs(s.dx) < 1e-6);
  const next = applyDetection(p, { layout, flags: [], guessed: [], notes: [] });
  assert.ok(Math.abs(next.pot.y - (0.3 + dy)) < 1e-3, `pot moved: ${next.pot.y}`);
  assert.ok(Math.abs(next.seats[0].dealer.y - (0.72 + dy)) < 1e-3, 'an unfound dealer box moved too');
});

test('a table that did not move, or whose boxes disagree, is left alone', () => {
  const p = blankProfile('t', 't', 3);
  const box = (x, y) => ({ x, y, w: 0.06, h: 0.03 });
  p.seats = [{ stack: box(0.4, 0.7) }, { stack: box(0.1, 0.4) }, { stack: box(0.7, 0.4) }];
  p.heroCards = [];
  const same = { seats: p.seats.map((s) => ({ stack: { ...s.stack } })), heroSeat: 0, board: [], heroCards: [], buttons: [], refSize: { w: 1, h: 1 } };
  assert.equal(layoutShift(p, same), null);
  const mixed = { ...same, seats: [{ stack: box(0.4, 0.75) }, { stack: box(0.1, 0.4) }, { stack: box(0.75, 0.4) }] };
  assert.equal(layoutShift(p, mixed), null);
});

test('a seat hidden by a fold is kept, and the others keep their numbers', () => {
  const p = blankProfile('t', 't', 3);
  const box = (x, y) => ({ x, y, w: 0.06, h: 0.03 });
  p.seats = [{ stack: box(0.4, 0.7) }, { stack: box(0.1, 0.4), cards: box(0.1, 0.33) }, { stack: box(0.7, 0.4), dealer: box(0.78, 0.42) }];
  p.heroCards = [box(0.42, 0.55), box(0.47, 0.55)];
  // Seat 2 folded: its stack is under the bubble. Detection numbers the rest 1, 2.
  const d = {
    layout: { seats: [{ stack: box(0.4, 0.7) }, { stack: box(0.7, 0.4), dealer: box(0.78, 0.42) }], heroSeat: 0, board: [], heroCards: p.heroCards, buttons: [], refSize: { w: 1304, h: 912 } },
    flags: [{ regionId: 'seat2.dealer', label: 'on' }],
    guessed: [],
    notes: [],
  };
  const a = alignSeats(p, d);
  assert.equal(a.layout.seats.length, 3);
  assert.deepEqual(a.flags, [{ regionId: 'seat3.dealer', label: 'on' }]);
  const next = applyDetection(p, a);
  assert.equal(next.seats.length, 3);
  assert.deepEqual(next.seats[1].stack, box(0.1, 0.4), 'the folded seat is still there');
  assert.deepEqual(next.seats[1].cards, box(0.1, 0.33));
});

test('hole-card boxes alone never move the table', () => {
  const p = blankProfile('t', 't', 3);
  const box = (x, y) => ({ x, y, w: 0.06, h: 0.03 });
  p.seats = [{ stack: box(0.4, 0.7) }, { stack: box(0.1, 0.4) }, { stack: box(0.7, 0.4) }];
  p.heroCards = [box(0.42, 0.55), box(0.47, 0.55)];
  p.pot = box(0.4, 0.3);
  const layout = { seats: [{ stack: box(0.4, 0.7) }], heroSeat: 0, board: [], heroCards: p.heroCards.map((r) => ({ ...r, y: r.y + 0.03 })), buttons: [], refSize: { w: 1, h: 1 } };
  assert.equal(layoutShift(p, layout), null);
});

test('one word seen twice a little apart on the same line is one word, the first pass\'s', () => {
  const whole = [{ text: '$998', x: 862.5, y: 364, w: 32.5, h: 13.5 }];
  const tile = [{ text: '$998', x: 838.6, y: 361.2, w: 32.5, h: 13.8 }];
  const m = mergeWords([whole, tile]);
  assert.equal(m.length, 1);
  assert.equal(m[0].x, 862.5);
  // Two different stacks side by side on one line stay two.
  assert.equal(mergeWords([[{ text: '$998', x: 100, y: 10, w: 30, h: 12 }], [{ text: '$998', x: 160, y: 10, w: 30, h: 12 }]]).length, 2);
});
