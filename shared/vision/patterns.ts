/**
 * Recognising things by how they look: cards, the dealer chip, "your turn".
 *
 * Text gets the glyph reader; everything that is a picture rather than a word
 * gets this. It is the screen-pixel twin of cardBook.ts — a book of taught
 * examples, keyed by label, matched by nearest neighbour — and it keeps that
 * book's rule: a thing that matches nothing well is "unknown", which halts,
 * rather than its closest guess, which plays.
 *
 * Acceptance is two tests. The best match has to be close in absolute terms,
 * and clearly closer than the best match with a *different* label (a ratio
 * test). The second one is what separates the six of hearts from the six of
 * diamonds: both are red, both are sixes, and only the pips differ — close in
 * absolute terms, but never as close to each other as a card is to itself.
 */
import { crop, fingerprint, fingerprintDistance, type Bitmap } from './image';

export type PatternKind = 'card' | 'flag';

const GRID: Record<PatternKind, { w: number; h: number }> = {
  card: { w: 16, h: 22 },
  flag: { w: 8, h: 8 },
};

const ACCEPT: Record<PatternKind, number> = { card: 0.075, flag: 0.12 };
/** Best must be at most this fraction of the distance to the best other label. */
const RATIO = 0.7;
const SAMPLES_PER_LABEL = 12;

/** Labels a card region can carry besides a card: nothing there, or a card back. */
export const CARD_NONE = 'none';
export const CARD_BACK = 'back';
export const FLAG_ON = 'on';
export const FLAG_OFF = 'off';

export interface PatternSample {
  label: string;
  v: number[];
}

export interface PatternMatch {
  label: string | null;
  /** Closest label regardless of acceptance — for the UI's "looks most like". */
  nearest: string | null;
  d: number;
  /** Distance to the nearest sample labelled "on", for picking one dealer among seats. */
  dOn: number;
  /** Cards: the closest sample's whole-card, rank and suit distances, for diagnostics. */
  parts?: { whole: number; rank: number; suit: number };
  /** Cards: read from its rank and suit seen on other cards, not from the card itself (composeCard). */
  composed?: boolean;
}

/**
 * A card's vector is two fingerprints end to end: the whole card, and its
 * corner index on its own.
 *
 * The whole card alone cannot tell ranks of one suit apart — a red diamond
 * the size of the card dominates it, and on a real client the A, K and 6 of
 * diamonds came out 0.028 apart against a match limit of 0.075: an ace that
 * nobody had taught read confidently as the king that had been. The rank is
 * a letter in the corner, so the corner is looked at separately, cut out of
 * the card face and lined up on its own ink so a slot a pixel or two off does
 * not move it.
 */
const RANK_GRID = { w: 8, h: 10 };
const SUIT_GRID = { w: 8, h: 8 };
const WHOLE_LEN = GRID.card.w * GRID.card.h * 3;
const RANK_LEN = RANK_GRID.w * RANK_GRID.h * 3;
const CORNER_LEN = RANK_LEN + SUIT_GRID.w * SUIT_GRID.h * 3;
/**
 * Corner index distance that counts as the same rank and suit.
 *
 * Tight on purpose. A client draws the same card in the same slot the same way
 * every time (247freepoker: 0.000 between repeats), while a DIFFERENT rank of
 * the same suit in that slot can come within 0.043 (a 6d against a taught 8d)
 * to 0.087 (5d/8d). At 0.06 an untaught 6d read as the 8d and the autopilot
 * played 6-2 as 8-2 (live, 2026-12-02). The same card in another slot is 0.2+
 * away (each slot is tilted its own way), so it is no help either: a card is
 * read only where it has been seen, and is otherwise asked for. Asking costs a
 * click; a wrong card costs the hand.
 */
const CORNER_ACCEPT = 0.025;

export function patternVector(b: Bitmap, kind: PatternKind): number[] {
  const g = GRID[kind];
  const round = (f: Float32Array): number[] => Array.from(f, (x) => Math.round(x * 1000) / 1000);
  if (kind !== 'card') return round(fingerprint(b, g.w, g.h));
  // A face card is fingerprinted from its own face, so a slot box a few
  // pixels off from the one it was taught in sees the same card.
  const face = faceBox(b);
  const base = face ? crop(b, face.x, face.y, face.w, face.h) : b;
  return round(fingerprint(base, g.w, g.h)).concat(face ? cornerIndex(base) : new Array<number>(CORNER_LEN).fill(0));
}

/** Bright and colourless: card face, not felt, not a red or black pip. */
function isFace(d: Uint8Array, p: number): boolean {
  const r = d[p + 2];
  const g = d[p + 1];
  const bl = d[p];
  return Math.min(r, g, bl) > 200 && Math.max(r, g, bl) - Math.min(r, g, bl) < 40;
}

/** The white card face inside a box: rows and columns that are mostly white. Null when there is none. */
export function faceBox(b: Bitmap): { x: number; y: number; w: number; h: number } | null {
  if (b.w < 8 || b.h < 8) return null;
  const d = b.data;
  const colWhite = new Array<number>(b.w).fill(0);
  const rowWhite = new Array<number>(b.h).fill(0);
  let white = 0;
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      if (!isFace(d, (y * b.w + x) * 4)) continue;
      colWhite[x]++;
      rowWhite[y]++;
      white++;
    }
  }
  if (white < b.w * b.h * 0.15) return null;
  const first = (v: number[], need: number): number => v.findIndex((n) => n >= need);
  const last = (v: number[], need: number): number => {
    for (let i = v.length - 1; i >= 0; i--) if (v[i] >= need) return i;
    return -1;
  };
  const x0 = first(colWhite, b.h * 0.25);
  const x1 = last(colWhite, b.h * 0.25);
  const y0 = first(rowWhite, b.w * 0.25);
  const y1 = last(rowWhite, b.w * 0.25);
  if (x0 < 0 || y0 < 0 || x1 - x0 < 6 || y1 - y0 < 6) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export interface InkBlob {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  n: number;
}

/** Black-or-red ink blobs (8-connected) in the top-left of a card face. */
function inkBlobs(face: Bitmap, ww: number, wh: number): InkBlob[] {
  const d = face.data;
  const ink = new Uint8Array(ww * wh);
  for (let y = 0; y < wh; y++) {
    for (let x = 0; x < ww; x++) {
      const p = (y * face.w + x) * 4;
      const r = d[p + 2];
      const g = d[p + 1];
      const bl = d[p];
      const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
      // Felt showing through a rounded corner is neither black nor red.
      const black = lum < 150 && Math.max(r, g, bl) - Math.min(r, g, bl) < 45;
      const red = r > 140 && r - g > 70 && r - bl > 70;
      if (black || red) ink[y * ww + x] = 1;
    }
  }
  const seen = new Uint8Array(ww * wh);
  const out: InkBlob[] = [];
  const stack: number[] = [];
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start] || seen[start]) continue;
    const b: InkBlob = { x0: Infinity, y0: Infinity, x1: -1, y1: -1, n: 0 };
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % ww;
      const y = (i - x) / ww;
      b.n++;
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y;
      if (y > b.y1) b.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= ww || ny >= wh) continue;
          const j = ny * ww + nx;
          if (ink[j] && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
    }
    if (b.n >= 3) out.push(b);
  }
  return out;
}

/**
 * The corner index of a card face — its rank, and the small suit under it —
 * as two fingerprints, each lined up on its own ink. The rank is the ink
 * nearest the face's top-left corner (with its neighbours on the same line,
 * for a "10"); the suit is the next blob down beneath it. Measured apart so a
 * different suit weighs as much as a different rank: the seven of spades and
 * the seven of clubs share a rank and a black centre pip, and nothing else.
 * All zeros when no index is found.
 */
export function cornerIndex(face: Bitmap): number[] {
  const zero = (): number[] => new Array<number>(CORNER_LEN).fill(0);
  const found = cornerBoxes(face);
  if (!found) return zero();
  const { rank, suit } = found;
  const print = (b: { x0: number; y0: number; x1: number; y1: number }, g: { w: number; h: number }): number[] =>
    Array.from(fingerprint(crop(face, b.x0, b.y0, b.x1 - b.x0 + 1, b.y1 - b.y0 + 1), g.w, g.h), (x) => Math.round(x * 1000) / 1000);
  const rankV = print(rank, RANK_GRID);
  const suitV = suit ? print(suit, SUIT_GRID) : new Array<number>(CORNER_LEN - RANK_LEN).fill(0);
  return rankV.concat(suitV);
}

/** The rank and suit boxes cornerIndex prints, and every candidate it looked at (for tools and tests). */
export function cornerBoxes(face: Bitmap): { rank: InkBlob; suit: InkBlob | null; candidates: InkBlob[] } | null {
  const first = cornerBoxesIn(face, false);
  // No suit within 55% of the face: look again down the whole face, and keep
  // what that finds only when it is the same rank with a suit under it. A box
  // drawn short of a card's foot, over a client with a tall index (PokerTH's
  // "10" fills 27 of 52 rows), had every suit cut off: the corner then said
  // nothing about the suit, and an untaught 10s read as the 10c (live,
  // 2026-12-02). Cards that found a suit before are untouched.
  if (first && !first.suit) {
    const deeper = cornerBoxesIn(face, true);
    if (deeper?.suit && deeper.rank.x0 === first.rank.x0 && deeper.rank.y0 === first.rank.y0) return deeper;
  }
  return first;
}

function cornerBoxesIn(face: Bitmap, deep: boolean): { rank: InkBlob; suit: InkBlob | null; candidates: InkBlob[] } | null {
  // A strip of a card (the left card of a fanned hand, its right part under
  // the other card) is mostly index, and half its width cuts a wide rank in
  // two: PokerTH's J, 24 px of strip with a 17 px glyph, left only a sliver of
  // the J's top bar in the window, no index was found, and the card could
  // never be read however often it was named (live, 2026-12-02).
  const strip = face.w < face.h * 0.5;
  const ww = strip ? face.w : Math.min(face.w, Math.max(6, Math.round(face.w * 0.5)));
  // The same strip is often drawn short of the card's foot (to stay clear of
  // an action label the client prints across it), so its suit sits lower
  // than 55% down. The rules below still keep a centre pip out of the index.
  const wh = strip || deep ? face.h : Math.min(face.h, Math.max(6, Math.round(face.h * 0.55)));
  const blobs = inkBlobs(face, ww, wh);
  // A rank: ink near the top-left with a small suit directly under it. That
  // second part is what tells an index from the corner of another card
  // showing in the same box (the left card of a fanned hand, under the right).
  const findIndex = (seed: InkBlob): { rank: InkBlob; suit: InkBlob | null } => {
    const rank = { ...seed };
    const rh = seed.y1 - seed.y0 + 1;
    // Same line, close by: the "0" of a "10".
    for (let grew = true; grew; ) {
      grew = false;
      for (const b of blobs) {
        if (b.x0 >= rank.x0 && b.x1 <= rank.x1 && b.y0 >= rank.y0 && b.y1 <= rank.y1) continue;
        const sameLine = Math.abs(b.y0 - rank.y0) <= rh * 0.25 && Math.abs(b.y1 - rank.y1) <= rh * 0.25;
        const near = b.x0 > rank.x1 && b.x0 - rank.x1 <= rh * 0.5;
        if (sameLine && near) {
          rank.x1 = Math.max(rank.x1, b.x1);
          rank.y0 = Math.min(rank.y0, b.y0);
          rank.y1 = Math.max(rank.y1, b.y1);
          grew = true;
        }
      }
    }
    // The suit: below the rank, overlapping it across, small (not a centre pip).
    let suit: InkBlob | null = null;
    for (const b of blobs) {
      // Below the rank: its middle under the rank's bottom. On a tilted card
      // the suit's top can share a row or two with the rank's bottom (the
      // diamond under a "10", 247freepoker), which a strict "starts below"
      // test missed, leaving the real index unpaired.
      if (b.y0 + b.y1 <= rank.y1 * 2 || b.y0 < rank.y1 - rh * 0.2) continue;
      if (b.x0 >= rank.x0 && b.x1 <= rank.x1 && b.y0 >= rank.y0 && b.y1 <= rank.y1) continue;
      if (b.x1 < rank.x0 || b.x0 > rank.x1 + rh * 0.3) continue;
      if (b.y0 - rank.y1 > rh * 0.9) continue;
      if (b.y1 - b.y0 + 1 > rh * 1.5 || b.x1 - b.x0 + 1 > rh * 1.6) continue;
      if (!suit || b.y0 < suit.y0) suit = b;
    }
    return { rank, suit };
  };
  const candidates = blobs
    .filter((b) => b.x0 < face.w * 0.45 && b.y0 < face.h * 0.3 && b.y1 - b.y0 >= 3)
    .sort((a, b) => a.x0 + a.y0 - (b.x0 + b.y0));
  if (!candidates.length) return null;
  // A card's own index sits inside a white margin. Ink cut off by the edge of
  // the face box belongs to something else in the box — on a fanned hand, a
  // pip of the card underneath, which came first in this order and was
  // printed as the rank of every card in the right-hand slot (247freepoker,
  // live 2026-12-02). Looked at last, not thrown away.
  const inside = (b: InkBlob): boolean => b.x0 > 0 && b.y0 > 0;
  const ordered = [...candidates.filter(inside), ...candidates.filter((b) => !inside(b))];
  // Of several rank-with-suit pairs, the tightest: a card's own rank and suit
  // sit a pixel or two apart, while a pip of the card underneath only pairs
  // with whatever happens to lie a long way below it (247freepoker: the real
  // index 2 px apart, the neighbour's pip 27 px). Order breaks ties.
  const gap = (c: { rank: InkBlob; suit: InkBlob | null }): number =>
    c.suit ? (c.suit.y0 - c.rank.y1) / Math.max(1, c.rank.y1 - c.rank.y0 + 1) : Infinity;
  // Pairs found inside the margin come first; one touching the edge is only
  // used when there is nothing else.
  const tightest = (list: InkBlob[]): { rank: InkBlob; suit: InkBlob | null } | undefined =>
    list
      .map(findIndex)
      .filter((c) => c.suit !== null)
      .reduce<{ rank: InkBlob; suit: InkBlob | null } | undefined>((best, c) => (!best || gap(c) < gap(best) - 0.05 ? c : best), undefined);
  const paired = tightest(candidates.filter(inside)) ?? tightest(candidates.filter((b) => !inside(b)));
  const { rank, suit } = paired ?? findIndex(ordered[0]);
  return { rank, suit, candidates: ordered };
}

const CARD_ID = /^[2-9TJQKA][shdc]$/;

/**
 * How red a corner's rank is: 0 for black ink, about 0.35 and up for red
 * (measured on 247freepoker and PokerTH: every black card 0.000, every red
 * one 0.35-0.80). Null when the rank print holds no ink.
 */
function rankRedness(v: number[]): number | null {
  let ink = 0;
  let red = 0;
  for (let i = WHOLE_LEN; i + 2 < WHOLE_LEN + RANK_LEN; i += 3) {
    const dark = 1 - Math.min(v[i], v[i + 1], v[i + 2]);
    if (dark < 0.25) continue;
    ink += dark;
    red += dark * (v[i] - Math.max(v[i + 1], v[i + 2]));
  }
  return ink > 0 ? red / ink : null;
}

/**
 * A card nobody has named, read from its corner: its rank as seen on another
 * card of that rank, its suit as seen on another card of that suit. Naming
 * the seven of clubs and the king of spades in a slot teaches it the king of
 * clubs too, so a site needs about 17 namings per slot instead of 52.
 *
 * Every part must be the same picture (CORNER_ACCEPT, as tight as a whole
 * card's own corner), and unambiguous: a rank print that fits two different
 * ranks, or a suit print that fits two suits, reads nothing. The rank's ink
 * has to be the suit's colour. And no card giving evidence may be the card it
 * adds up to: that is a corner that looks the same whatever the card is (on a
 * fanned hand, a pip of the card underneath taken for the index), which only
 * ever "composes" the card already named in that slot.
 *
 * Checked by hiding each named card and composing it from the rest, on every
 * card named on 247freepoker and PokerTH (2026-12-02): 63 read right, 0 wrong,
 * the rest unknown (a rank or suit not yet seen in that slot).
 */
export function composeCard(samples: PatternSample[], v: number[]): string | null {
  if (v.length !== WHOLE_LEN + CORNER_LEN || !hasSuit(v)) return null;
  const redness = rankRedness(v);
  if (redness === null) return null;
  const ranks = new Map<string, string[]>();
  const suits = new Map<string, string[]>();
  for (const s of samples) {
    if (!CARD_ID.test(s.label) || s.v.length !== v.length || !hasSuit(s.v)) continue;
    const d = cardDistances(v, s.v);
    if (d.rank <= CORNER_ACCEPT) (ranks.get(s.label[0]) ?? ranks.set(s.label[0], []).get(s.label[0])!).push(s.label);
    if (d.suit <= CORNER_ACCEPT) (suits.get(s.label[1]) ?? suits.set(s.label[1], []).get(s.label[1])!).push(s.label);
  }
  if (ranks.size !== 1 || suits.size !== 1) return null;
  const [[rank, byRank]] = [...ranks];
  const [[suit, bySuit]] = [...suits];
  const card = rank + suit;
  if (byRank.includes(card) || bySuit.includes(card)) return null;
  const red = suit === 'h' || suit === 'd';
  if (red ? redness < 0.15 : redness > 0.1) return null;
  return card;
}

/** Whether a card vector carries a corner index (a white face was found). */
function hasCorner(v: number[]): boolean {
  for (let i = WHOLE_LEN; i < v.length; i++) if (v[i] !== 0) return true;
  return false;
}

/** Whether a card vector's corner found a suit under the rank. */
function hasSuit(v: number[]): boolean {
  for (let i = WHOLE_LEN + RANK_LEN; i < v.length; i++) if (v[i] !== 0) return true;
  return false;
}

/** A card with no suit in its corner is only read when its whole print is this close: the same picture. */
const SAME_PICTURE = 0.01;

/** Distance between two card vectors: the worse of whole card and corner, on one scale. */
function cardDistance(a: number[], b: number[]): number {
  const d = cardDistances(a, b);
  return Math.max(d.whole, d.corner * (ACCEPT.card / CORNER_ACCEPT));
}

/** For tools: the whole card, and the worse of rank and suit. */
export function cardDistances(a: number[], b: number[]): { whole: number; corner: number; rank: number; suit: number } {
  const whole = fingerprintDistance(a.slice(0, WHOLE_LEN), b.slice(0, WHOLE_LEN));
  const rank = fingerprintDistance(a.slice(WHOLE_LEN, WHOLE_LEN + RANK_LEN), b.slice(WHOLE_LEN, WHOLE_LEN + RANK_LEN));
  const suit = fingerprintDistance(a.slice(WHOLE_LEN + RANK_LEN), b.slice(WHOLE_LEN + RANK_LEN));
  return { whole, corner: Math.max(rank, suit), rank, suit };
}

/** A rank print as ink only: black and red ink alike come out near 1, card face near 0. */
function rankShape(v: number[]): number[] {
  const out: number[] = [];
  for (let i = WHOLE_LEN; i + 2 < WHOLE_LEN + RANK_LEN; i += 3) out.push(1 - Math.min(v[i], v[i + 1], v[i + 2]));
  return out;
}

/** Rank shapes closer than this count as the same rank (same rank measured 0.07, different ranks 0.18+ live). */
const RANK_HINT_ACCEPT = 0.12;

/**
 * Which rank a card nobody has named yet probably is, from the rank letter of
 * cards already named — the seven of clubs looks like the seven of spades in
 * the corner, whatever the suit. A HINT for the person naming it (the rank is
 * pre-picked; they still choose and confirm), never a read: suits are not
 * hinted at all, because a spade and a club in a small corner index measured
 * closer to each other than two spades.
 */
export function rankHint(book: PatternBook, group: string, v: number[]): string | null {
  if (v.length !== WHOLE_LEN + CORNER_LEN) return null;
  const mine = rankShape(v);
  if (!mine.some((x) => x > 0.3)) return null;
  const perRank = new Map<string, number>();
  for (const s of book.groups[group] ?? []) {
    if (s.v.length !== v.length || !/^[2-9TJQKA][shdc]$/.test(s.label)) continue;
    const d = fingerprintDistance(mine, rankShape(s.v));
    const r = s.label[0];
    if (d < (perRank.get(r) ?? Infinity)) perRank.set(r, d);
  }
  const ranked = [...perRank.entries()].sort((a, b) => a[1] - b[1]);
  if (!ranked.length || ranked[0][1] > RANK_HINT_ACCEPT) return null;
  if (ranked[1] && ranked[0][1] > ranked[1][1] * RATIO) return null;
  return ranked[0][0];
}

export class PatternBook {
  groups: Record<string, PatternSample[]>;

  constructor(groups: Record<string, PatternSample[]> = {}) {
    this.groups = {};
    for (const [k, v] of Object.entries(groups ?? {})) {
      if (Array.isArray(v)) this.groups[k] = v.filter((s) => typeof s?.label === 'string' && Array.isArray(s.v));
    }
  }

  labels(group: string): string[] {
    return [...new Set((this.groups[group] ?? []).map((s) => s.label))].sort();
  }

  count(group: string): number {
    return this.groups[group]?.length ?? 0;
  }

  classify(group: string, kind: PatternKind, v: number[]): PatternMatch {
    const samples = this.groups[group] ?? [];
    const perLabel = new Map<string, number>();
    const perLabelParts = new Map<string, { whole: number; rank: number; suit: number }>();
    for (const s of samples) {
      // A card taught before the corner index existed has no corner to
      // compare: it is not used (the card reads as unknown until re-taught),
      // never matched on the whole card alone.
      if (kind === 'card' && s.v.length !== v.length) continue;
      const d = kind === 'card' ? cardDistance(v, s.v) : fingerprintDistance(v, s.v);
      const cur = perLabel.get(s.label);
      if (cur === undefined || d < cur) {
        perLabel.set(s.label, d);
        if (kind === 'card') {
          const p = cardDistances(v, s.v);
          perLabelParts.set(s.label, { whole: p.whole, rank: p.rank, suit: p.suit });
        }
      }
    }
    let best: string | null = null;
    let bestD = Infinity;
    for (const [label, d] of perLabel) {
      if (d < bestD) {
        bestD = d;
        best = label;
      }
    }
    let second = Infinity;
    for (const [label, d] of perLabel) if (label !== best && d < second) second = d;
    const accepted = best !== null && bestD <= ACCEPT[kind] && (second === Infinity || bestD <= second * RATIO);
    // A card whose white face could not be found has no corner index, and the
    // whole card alone cannot tell ranks apart. At showdown this client dims
    // the board, the face test fails, and the dimmed 8h, Ad, 4c and 2c all read
    // confidently as cards that had been taught (live, 2026-12-02). Without a
    // corner it can still be an empty slot or a card back, never a named card.
    if (accepted && kind === 'card' && best !== null && CARD_ID.test(best) && !hasCorner(v)) {
      return { label: null, nearest: best, d: bestD, dOn: perLabel.get(FLAG_ON) ?? Infinity, parts: perLabelParts.get(best) };
    }
    // A corner with no suit in it cannot tell a spade from a club: the black
    // suits differ only in a small pip, which moves the whole-card print by
    // about half the accept limit (10s against a taught 10c: 0.037, live
    // PokerTH 2026-12-02, read as the 10c). Then only the very same picture
    // is that card; the same card redrawn in the same box measures 0.000.
    if (accepted && kind === 'card' && best !== null && CARD_ID.test(best) && !hasSuit(v) && (perLabelParts.get(best)?.whole ?? 1) > SAME_PICTURE) {
      return { label: null, nearest: best, d: bestD, dOn: perLabel.get(FLAG_ON) ?? Infinity, parts: perLabelParts.get(best) };
    }
    // The corner found has to be this card's own rank. Where hero's two cards
    // are fanned, the right card's box also holds the left card's edge, and
    // the "index" found first can be a pip of the LEFT card, the same picture
    // whatever the right card is. Every card then matches on the corner, and
    // only the whole card is left to decide: a 5c read as a 3s that had been
    // taught in that slot (247freepoker, live 2026-12-02; rank distance 0.001
    // to both the 3s and the Qd). A corner that fits two different ranks says
    // nothing. (Different ranks measured as close as 0.043 apart in one slot,
    // so this is only safe with the tight CORNER_ACCEPT above.)
    if (accepted && kind === 'card' && best !== null && CARD_ID.test(best)) {
      for (const [label, p] of perLabelParts) {
        if (label === best || !CARD_ID.test(label) || label[0] === best[0]) continue;
        if (p.rank <= CORNER_ACCEPT) {
          return { label: null, nearest: best, d: bestD, dOn: perLabel.get(FLAG_ON) ?? Infinity, parts: perLabelParts.get(best) };
        }
      }
    }
    if (!accepted && kind === 'card') {
      const composed = composeCard(samples, v);
      if (composed) return { label: composed, nearest: composed, d: bestD, dOn: perLabel.get(FLAG_ON) ?? Infinity, composed: true };
    }
    return { label: accepted ? best : null, nearest: best, d: bestD, dOn: perLabel.get(FLAG_ON) ?? Infinity, parts: best ? perLabelParts.get(best) : undefined };
  }

  learn(group: string, label: string, v: number[]): boolean {
    const list = (this.groups[group] ??= []);
    const same = list.filter((s) => s.label === label);
    if (same.some((s) => s.v.length === v.length && fingerprintDistance(s.v, v) < 0.004)) return false;
    if (same.length >= SAMPLES_PER_LABEL) list.splice(list.indexOf(same[0]), 1);
    list.push({ label, v });
    return true;
  }

  forget(group: string, label?: string): number {
    const list = this.groups[group] ?? [];
    const keep = label === undefined ? [] : list.filter((s) => s.label !== label);
    this.groups[group] = keep;
    return list.length - keep.length;
  }

  toJSON(): Record<string, PatternSample[]> {
    return this.groups;
  }
}

/** "Ah", "td", "10s" → "Ah"/"Td"/"Ts"; anything else null. */
export function normalizeCardLabel(label: string): string | null {
  const m = /^\s*(10|[2-9tjqka])\s*([shdc♠♥♦♣])\s*$/i.exec(label);
  if (!m) return null;
  const rank = m[1] === '10' ? 'T' : m[1].toUpperCase();
  const suitMap: Record<string, string> = { '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' };
  const suit = suitMap[m[2]] ?? m[2].toLowerCase();
  return rank + suit;
}

/**
 * Where a taught marker really is, near where it was guessed to be.
 *
 * A dealer spot estimated by mirroring another seat's is usually a few pixels
 * off — enough to read "unknown" on the hand the button first reaches that
 * seat. This slides a box of the same size around the guess and returns the
 * position that matches the taught "on" best, if that match is one the book
 * would accept. Null otherwise: nothing is moved on a hunch.
 */
export function findMarker(
  b: Bitmap,
  guess: { x: number; y: number; w: number; h: number },
  book: PatternBook,
  group: string,
  reach = Math.max(guess.w, guess.h) * 1.5,
): { x: number; y: number; w: number; h: number; d: number } | null {
  const w = Math.max(2, Math.round(guess.w));
  const h = Math.max(2, Math.round(guess.h));
  const at = (x: number, y: number): PatternMatch | null => {
    if (x < 0 || y < 0 || x + w > b.w || y + h > b.h) return null;
    return book.classify(group, 'flag', patternVector(crop(b, x, y, w, h), 'flag'));
  };
  let best: { x: number; y: number; d: number } | null = null;
  const consider = (x: number, y: number): void => {
    const m = at(x, y);
    if (m?.label === FLAG_ON && (!best || m.d < best.d)) best = { x, y, d: m.d };
  };
  const gx = Math.round(guess.x);
  const gy = Math.round(guess.y);
  const r = Math.round(reach);
  for (let y = gy - r; y <= gy + r; y += 2) for (let x = gx - r; x <= gx + r; x += 2) consider(x, y);
  if (!best) return null;
  const coarse: { x: number; y: number; d: number } = best;
  for (let y = coarse.y - 2; y <= coarse.y + 2; y++) for (let x = coarse.x - 2; x <= coarse.x + 2; x++) consider(x, y);
  const found: { x: number; y: number; d: number } = best;
  return { x: found.x, y: found.y, w, h, d: found.d };
}
