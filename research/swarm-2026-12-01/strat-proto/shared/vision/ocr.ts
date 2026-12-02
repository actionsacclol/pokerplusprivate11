/**
 * Reading text off a poker client, by learning its font.
 *
 * A general OCR engine is the wrong tool here. It is slow (tens to hundreds of
 * milliseconds a region), it guesses, and its worst failure — a confident
 * "15.0" for "1.50" — is the one that loses a stack. A poker client, though,
 * draws every number on the table in one or two fonts at one or two sizes. So
 * this reader learns that font from examples the user types in ("this box says
 * 1,234.50") and from then on matches each character against what it was
 * taught: sub-millisecond per region, and a character it has not been taught
 * comes back as "?" — unknown, loud — never as its nearest guess.
 *
 * The pipeline per region:
 *   1. Threshold (Otsu) and pick the text polarity — text is the minority.
 *   2. Drop border rows/columns (a button's outline is not a character).
 *   3. Split into glyphs on empty columns; a wide gap is a space.
 *   4. Describe each glyph by a coverage grid plus where it sits on the line,
 *      so "." and "," and "-" — all small blobs — stay distinct.
 *   5. Nearest taught example, accepted only when close and unambiguous.
 *
 * Limits, stated: glyphs that touch (no empty column between them) read as
 * one unknown glyph. Every poker client looked at so far tracks its digits
 * apart at table size; if one does not, the region reads "?" and the run
 * refuses rather than misreading.
 */
import { luminance, type Bitmap } from './image';

export type Polarity = 'auto' | 'dark' | 'light';

/** Below this brightness gap between text and background, the region is blank. */
export const MIN_CONTRAST = 35;
const GRID_W = 6;
const GRID_H = 8;
const GEOMETRY_WEIGHT = 3;
/** RMS feature distance under which a glyph may be accepted at all. */
export const GLYPH_ACCEPT = 0.17;
/** The runner-up (a different character) must be at least this much further away. */
export const GLYPH_MARGIN = 0.025;
/** Taught examples kept per character; the oldest goes when a new one arrives. */
const SAMPLES_PER_CHAR = 16;
/** The character a user types for a glyph to be read and then ignored (a chip icon, a currency logo). */
export const IGNORE_CHAR = '_';

export interface Glyph {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  v: number[];
}

export interface Segmented {
  /** No text: the region is flat, or below the contrast floor. */
  empty: boolean;
  glyphs: Glyph[];
  /** spaceBefore[i]: the gap before glyph i is wide enough to be a space. */
  spaceBefore: boolean[];
  lineHeight: number;
  /** Text was dark on light. */
  dark: boolean;
  /**
   * Cut glyph i into `parts` side-by-side glyphs at the faintest columns near
   * equal spacing (or near the given relative widths, one per piece) — for characters that touch even after the strict re-cut.
   * Null when the cut leaves a sliver. Same pixels, same cuts, every time.
   */
  split?: (i: number, parts: number | number[]) => Glyph[] | null;
}

const EMPTY: Segmented = { empty: true, glyphs: [], spaceBefore: [], lineHeight: 0, dark: true };

function otsu(lum: Float32Array): { t: number; m0: number; m1: number; n0: number; n1: number } {
  const hist = new Float64Array(256);
  for (let i = 0; i < lum.length; i++) hist[Math.max(0, Math.min(255, lum[i] | 0))]++;
  const total = lum.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = -1;
  let t = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      t = i;
    }
  }
  let n0 = 0;
  let s0 = 0;
  for (let i = 0; i <= t; i++) {
    n0 += hist[i];
    s0 += i * hist[i];
  }
  const n1 = total - n0;
  return { t, m0: n0 ? s0 / n0 : 0, m1: n1 ? (sum - s0) / n1 : 255, n0, n1 };
}

export function segment(b: Bitmap, polarity: Polarity = 'auto'): Segmented {
  if (b.w < 3 || b.h < 3) return EMPTY;
  const lum = luminance(b);
  const { t, m0, m1, n0, n1 } = otsu(lum);
  if (m1 - m0 < MIN_CONTRAST) return EMPTY;

  const dark = polarity === 'dark' ? true : polarity === 'light' ? false : n0 <= n1;
  // Otsu's criterion is flat anywhere between two well-separated clusters, and
  // the scan returns the first point of that plateau — just above the
  // background, where its noise leaks into the text. The midpoint of the two
  // class means sits in the middle of the gap instead.
  const cut = Math.max(t, Math.min((m0 + m1) / 2, 255));
  const W = b.w;
  const H = b.h;
  const fg = new Uint8Array(W * H);
  for (let i = 0; i < fg.length; i++) fg[i] = (dark ? lum[i] <= cut : lum[i] > cut) ? 1 : 0;

  // A box drawn a little loose catches the button's outline or a divider line.
  // Lines that are nearly solid across the whole region are not text.
  for (let y = 0; y < H; y++) {
    let c = 0;
    for (let x = 0; x < W; x++) c += fg[y * W + x];
    if (c > W * 0.85) for (let x = 0; x < W; x++) fg[y * W + x] = 0;
  }
  for (let x = 0; x < W; x++) {
    let c = 0;
    for (let y = 0; y < H; y++) c += fg[y * W + x];
    if (c > H * 0.85) for (let y = 0; y < H; y++) fg[y * W + x] = 0;
  }

  const col = new Int32Array(W);
  for (let x = 0; x < W; x++) {
    let c = 0;
    for (let y = 0; y < H; y++) c += fg[y * W + x];
    col[x] = c;
  }

  const raw: Array<{ x0: number; x1: number; y0: number; y1: number; mass: number }> = [];
  for (let x = 0; x < W; ) {
    if (col[x] === 0) {
      x++;
      continue;
    }
    const x0 = x;
    let mass = 0;
    while (x < W && col[x] > 0) mass += col[x++];
    const x1 = x - 1;
    let y0 = H;
    let y1 = -1;
    for (let y = 0; y < H; y++) {
      for (let xx = x0; xx <= x1; xx++) {
        if (fg[y * W + xx]) {
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
          break;
        }
      }
    }
    if (mass >= 2 && y1 >= y0) raw.push({ x0, x1, y0, y1, mass });
  }
  // A fleck of something next door (a chip's rim, a border's corner) where a
  // box meets its neighbour: small, and touching the box's left or right edge.
  {
    const tallestRaw = Math.max(0, ...raw.map((g) => g.y1 - g.y0 + 1));
    for (let i = raw.length - 1; i >= 0; i--) {
      const g = raw[i];
      const atEdge = g.x0 === 0 || g.x1 === W - 1;
      if (atEdge && raw.length > 1 && g.y1 - g.y0 + 1 < tallestRaw * 0.5 && g.x1 - g.x0 + 1 <= tallestRaw * 0.4) raw.splice(i, 1);
    }
  }
  if (raw.length === 0) return EMPTY;

  // Small bold fonts touch: anti-aliasing leaves a half-tone bridge between
  // two digits, and "$998" comes out as one shape. A shape wider than a
  // character is looked at again with a stricter cut — only pixels close to
  // the text's own colour — and split wherever that leaves an empty column.
  // Deterministic, so teaching and reading split the same pixels the same way.
  const tallest = Math.max(...raw.map((g) => g.y1 - g.y0 + 1));
  // Stricter and stricter until the shape comes apart (or the cut is so
  // strict it would start eating strokes).
  const strictRuns = (g: (typeof raw)[number], frac: number): Array<[number, number]> => {
    const strictCut = dark ? m0 + (m1 - m0) * frac : m1 - (m1 - m0) * frac;
    const strict = (x: number, y: number): boolean => (dark ? lum[y * W + x] <= strictCut : lum[y * W + x] >= strictCut);
    const runs: Array<[number, number]> = [];
    let start = -1;
    for (let x = g.x0; x <= g.x1 + 1; x++) {
      let on = false;
      if (x <= g.x1) for (let y = g.y0; y <= g.y1 && !on; y++) on = strict(x, y);
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (x - start >= 2) runs.push([start, x - 1]);
        start = -1;
      }
    }
    return runs;
  };
  for (let i = 0; i < raw.length; i++) {
    const g = raw[i];
    if (g.x1 - g.x0 + 1 <= tallest * 0.75) continue;
    let runs: Array<[number, number]> = [];
    for (const frac of [0.3, 0.2, 0.12]) {
      runs = strictRuns(g, frac);
      if (runs.length >= 2) break;
    }
    if (runs.length < 2) continue;
    const parts: typeof raw = [];
    for (let k = 0; k < runs.length; k++) {
      const a = k === 0 ? g.x0 : Math.ceil((runs[k - 1][1] + runs[k][0]) / 2);
      const b = k === runs.length - 1 ? g.x1 : Math.ceil((runs[k][1] + runs[k + 1][0]) / 2) - 1;
      let y0 = H;
      let y1 = -1;
      let mass = 0;
      for (let x = a; x <= b; x++) {
        for (let y = 0; y < H; y++) {
          if (!fg[y * W + x]) continue;
          mass++;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      if (mass >= 2 && y1 >= y0) parts.push({ x0: a, x1: b, y0, y1, mass });
    }
    if (parts.length >= 2) {
      // Look at the pieces again: "1,000" may first come apart as "1," and
      // "000", and the zeros need a stricter cut of their own. Each piece is
      // narrower than what it came from, so this ends.
      raw.splice(i, 1, ...parts);
      i--;
    }
  }

  // Line metrics off the tall glyphs only — digits and capitals — so a comma's
  // descent or a lone dot cannot move where the line is.
  const lineH = Math.max(...raw.map((g) => g.y1 - g.y0 + 1));
  const tall = raw.filter((g) => g.y1 - g.y0 + 1 >= lineH * 0.7);
  const top = Math.min(...tall.map((g) => g.y0));
  const base = Math.max(...tall.map((g) => g.y1));

  const describe = (x0: number, x1: number): Glyph | null => {
    let y0 = H;
    let y1 = -1;
    let mass = 0;
    for (let y = 0; y < H; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!fg[y * W + x]) continue;
        mass++;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (mass < 2 || y1 < y0) return null;
    const gw = x1 - x0 + 1;
    const gh = y1 - y0 + 1;
    const v: number[] = [];
    for (let cy = 0; cy < GRID_H; cy++) {
      const ya = y0 + Math.floor((cy * gh) / GRID_H);
      const yb = Math.max(ya + 1, y0 + Math.ceil(((cy + 1) * gh) / GRID_H));
      for (let cx = 0; cx < GRID_W; cx++) {
        const xa = x0 + Math.floor((cx * gw) / GRID_W);
        const xb = Math.max(xa + 1, x0 + Math.ceil(((cx + 1) * gw) / GRID_W));
        let on = 0;
        let n = 0;
        for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) {
          on += fg[y * W + x];
          n++;
        }
        v.push(n ? on / n : 0);
      }
    }
    v.push((Math.min(2, gw / gh) / 2) * GEOMETRY_WEIGHT);
    v.push(Math.min(1.5, gh / lineH) * GEOMETRY_WEIGHT);
    v.push(((y0 - top) / lineH) * GEOMETRY_WEIGHT);
    v.push(((base - y1) / lineH) * GEOMETRY_WEIGHT);
    return { x0, x1, y0, y1, v };
  };

  const glyphs: Glyph[] = [];
  const spaceBefore: boolean[] = [];
  for (let i = 0; i < raw.length; i++) {
    const g = raw[i];
    const d = describe(g.x0, g.x1);
    if (!d) continue;
    glyphs.push(d);
    const gap = glyphs.length === 1 ? 0 : g.x0 - glyphs[glyphs.length - 2].x1 - 1;
    spaceBefore.push(glyphs.length > 1 && gap > Math.max(2, lineH * 0.33));
  }

  const split = (i: number, partsOrWidths: number | number[]): Glyph[] | null => {
    const g = glyphs[i];
    const rel = Array.isArray(partsOrWidths) ? partsOrWidths : Array.from({ length: partsOrWidths }, () => 1);
    const parts = rel.length;
    if (!g || parts < 2) return null;
    const w = g.x1 - g.x0 + 1;
    const each = w / parts;
    if (each < 2) return null;
    // A bridge between touching characters is half-tone; the hollow of an
    // "0" has few pixels too, but its top and bottom are solid stroke. So a
    // solid pixel costs far more than a faint one.
    const solidCut = dark ? m0 + (m1 - m0) * 0.2 : m1 - (m1 - m0) * 0.2;
    const colMass = (x: number): number => {
      let c = 0;
      for (let y = g.y0; y <= g.y1; y++) {
        const i = y * W + x;
        if (!fg[i]) continue;
        c += (dark ? lum[i] <= solidCut : lum[i] >= solidCut) ? 10 : 1;
      }
      return c;
    };
    // Where the solid ink starts and ends: a faint fringe column on one side
    // would otherwise push every cut toward it.
    let sx0 = g.x0;
    let sx1 = g.x1;
    while (sx0 < sx1 && colMass(sx0) < 10) sx0++;
    while (sx1 > sx0 && colMass(sx1) < 10) sx1--;
    const sw = sx1 - sx0 + 1;
    if (sw / parts < 2) return null;
    const relSum = rel.reduce((a, b) => a + b, 0);
    // Boundaries: the left piece ends at b-1, the right one starts at b. Bold
    // digits that touch have no valley to find, so the cut goes at the
    // proportional position unless a faint seam lies right beside it.
    const cuts: number[] = [];
    let acc = 0;
    const reach = Math.max(1, Math.round((sw / parts) * 0.15));
    for (let k = 0; k < parts - 1; k++) {
      acc += rel[k];
      const ideal = sx0 + (sw * acc) / relSum;
      // Only a column with no solid ink at all is a seam worth moving to —
      // a sparse column inside a "5" or an "0" is still part of it.
      let best = Math.round(ideal);
      let bestD = Infinity;
      for (let x = Math.round(ideal) - reach; x <= Math.round(ideal) + reach; x++) {
        if (x <= g.x0 || x > g.x1) continue;
        if (colMass(x) >= 10) continue;
        const d = Math.abs(x - ideal);
        if (d < bestD) {
          bestD = d;
          best = x;
        }
      }
      cuts.push(best);
    }
    const out: Glyph[] = [];
    let from = g.x0;
    for (let k = 0; k <= cuts.length; k++) {
      const to = k < cuts.length ? cuts[k] - 1 : g.x1;
      if (to - from + 1 < 2) return null;
      const d = describe(from, to);
      if (!d) return null;
      out.push(d);
      if (k < cuts.length) from = cuts[k];
    }
    return out;
  };
  if (glyphs.length === 0) return EMPTY;
  return { empty: false, glyphs, spaceBefore, lineHeight: lineH, dark, split };
}

/**
 * The region as dark text on a light ground, contrast-stretched — what a
 * general OCR engine reads best. Not thresholded: hard black-on-white made
 * Windows OCR return nothing at all on small bold digits that it read fine in
 * colour, so the anti-aliased edges are kept as greys. Same polarity choice as
 * segment(). Null when the region is blank.
 */
export function binarize(b: Bitmap, polarity: Polarity = 'auto'): Bitmap | null {
  if (b.w < 3 || b.h < 3) return null;
  const lum = luminance(b);
  const { m0, m1, n0, n1 } = otsu(lum);
  if (m1 - m0 < MIN_CONTRAST) return null;
  const dark = polarity === 'dark' ? true : polarity === 'light' ? false : n0 <= n1;
  const span = Math.max(1, m1 - m0);
  const data = new Uint8Array(b.w * b.h * 4);
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    const f = dark ? (lum[i] - m0) / span : (m1 - lum[i]) / span;
    const v = Math.round(Math.max(0, Math.min(1, f)) * 255);
    data[p] = data[p + 1] = data[p + 2] = v;
    data[p + 3] = 255;
  }
  return { w: b.w, h: b.h, data };
}

function distance(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s / n);
}

export interface GlyphSample {
  ch: string;
  v: number[];
}

export interface GlyphMatch {
  ch: string | null;
  d: number;
  margin: number;
}

/** The taught font. One per site profile — two sites' "7"s have nothing to do with each other. */
export class GlyphBook {
  samples: GlyphSample[];

  constructor(samples: GlyphSample[] = []) {
    this.samples = samples.filter((s) => typeof s?.ch === 'string' && Array.isArray(s.v));
  }

  get size(): number {
    return this.samples.length;
  }

  characters(): string[] {
    return [...new Set(this.samples.map((s) => s.ch))].sort();
  }

  /** `slack` above 1 widens the acceptance distance — for proposing an answer to check, never for play. */
  classify(v: number[], slack = 1): GlyphMatch {
    let best: GlyphSample | null = null;
    let bestD = Infinity;
    const perChar = new Map<string, number>();
    for (const s of this.samples) {
      const d = distance(v, s.v);
      const cur = perChar.get(s.ch);
      if (cur === undefined || d < cur) perChar.set(s.ch, d);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (!best) return { ch: null, d: Infinity, margin: 0 };
    let second = Infinity;
    for (const [ch, d] of perChar) if (ch !== best.ch && d < second) second = d;
    const margin = second - bestD;
    const ok = bestD <= GLYPH_ACCEPT * slack && (margin >= GLYPH_MARGIN || bestD < GLYPH_MARGIN);
    return { ch: ok ? best.ch : null, d: bestD, margin };
  }

  learn(ch: string, v: number[]): boolean {
    const same = this.samples.filter((s) => s.ch === ch);
    if (same.some((s) => distance(s.v, v) < 0.01)) return false;
    if (same.length >= SAMPLES_PER_CHAR) {
      const oldest = this.samples.indexOf(same[0]);
      this.samples.splice(oldest, 1);
    }
    this.samples.push({ ch, v: v.map((x) => Math.round(x * 1000) / 1000) });
    return true;
  }

  forget(ch: string): number {
    const before = this.samples.length;
    this.samples = this.samples.filter((s) => s.ch !== ch);
    return before - this.samples.length;
  }

  toJSON(): GlyphSample[] {
    return this.samples;
  }
}

export interface ReadText {
  text: string;
  empty: boolean;
  /** Glyphs nothing taught matched. Any at all makes the text unusable as a number. */
  unknown: number;
  glyphs: number;
}

export function readText(seg: Segmented, book: GlyphBook, slack = 1): ReadText {
  if (seg.empty) return { text: '', empty: true, unknown: 0, glyphs: 0 };
  let text = '';
  let unknown = 0;
  for (let i = 0; i < seg.glyphs.length; i++) {
    const m = book.classify(seg.glyphs[i].v, slack);
    if (m.ch === IGNORE_CHAR) continue;
    if (seg.spaceBefore[i] && text.length > 0) text += ' ';
    const joined = m.ch !== null && m.d < GLYPH_MARGIN ? null : readJoined(seg, i, book, slack);
    // A wide shape that only loosely matches one character may be two that
    // touch: take whichever reading matches better.
    if (m.ch !== null && (!joined || joined.worst >= m.d)) {
      text += m.ch;
      continue;
    }
    if (joined !== null) text += joined.text;
    else {
      unknown++;
      text += '?';
    }
  }
  return { text: text.trim(), empty: false, unknown, glyphs: seg.glyphs.length };
}

/**
 * An unknown glyph wide enough to be several touching characters: try it as
 * 2-5 of them and take the split where every piece is a confident match —
 * the closest such split if more than one works. Null when none does.
 */
function readJoined(seg: Segmented, i: number, book: GlyphBook, slack = 1): { text: string; worst: number } | null {
  const g = seg.glyphs[i];
  if (!seg.split || !g || g.x1 - g.x0 + 1 < seg.lineHeight * 0.75) return null;
  let best: { text: string; worst: number } | null = null;
  const tries: Array<number | number[]> = [2, [0.6, 0.4], [0.4, 0.6], 3, 4, 5];
  for (const parts of tries) {
    const pieces = seg.split(i, parts);
    if (!pieces) continue;
    let text = '';
    let worst = 0;
    let ok = true;
    for (const p of pieces) {
      const m = book.classify(p.v, slack);
      if (m.ch === null) {
        ok = false;
        break;
      }
      if (m.ch !== IGNORE_CHAR) text += m.ch;
      worst = Math.max(worst, m.d);
    }
    if (ok && (!best || worst < best.worst)) best = { text, worst };
  }
  return best;
}

/** Rough relative width of a character in a UI font: enough to place a cut. */
function charWeight(ch: string): number {
  if (/[.,:;'`|!]/.test(ch)) return 0.35;
  if (/[1iIlj]/.test(ch)) return 0.6;
  if (/[mwMW%]/.test(ch)) return 1.4;
  if (/[\-()\/]/.test(ch)) return 0.6;
  return 1;
}

/**
 * The glyph list with touching characters cut apart so there are exactly as
 * many as `chars` — the characters assigned to shapes in order so each
 * shape's width matches the widths its characters should have, then each
 * shape cut in those proportions. Null when it cannot be done.
 */
export function splitTo(seg: Segmented, n: number, chars?: string[]): Glyph[] | null {
  const gs = seg.glyphs;
  if (gs.length === n) return gs;
  if (gs.length > n || !seg.split) return null;
  const m = gs.length;
  const weights = chars && chars.length === n ? chars.map(charWeight) : Array.from({ length: n }, () => 1);
  const widths = gs.map((g) => g.x1 - g.x0 + 1);
  const scale = widths.reduce((a, b) => a + b, 0) / weights.reduce((a, b) => a + b, 0);
  // best[j][i]: cost of putting the first i characters into the first j shapes.
  const INF = Number.POSITIVE_INFINITY;
  const best: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(INF));
  const from: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(-1));
  best[0][0] = 0;
  for (let j = 1; j <= m; j++) {
    for (let i = j; i <= n - (m - j); i++) {
      let sum = 0;
      for (let k = i - 1; k >= j - 1; k--) {
        sum += weights[k];
        const prev = best[j - 1][k];
        if (prev === INF) continue;
        const d = widths[j - 1] / scale - sum;
        const cost = prev + d * d;
        if (cost < best[j][i]) {
          best[j][i] = cost;
          from[j][i] = k;
        }
      }
    }
  }
  if (best[m][n] === INF) return null;
  const groups: Array<[number, number]> = [];
  for (let j = m, i = n; j > 0; j--) {
    const k = from[j][i];
    groups.unshift([k, i]);
    i = k;
  }
  const out: Glyph[] = [];
  for (let j = 0; j < m; j++) {
    const [a, b] = groups[j];
    if (b - a === 1) out.push(gs[j]);
    else {
      const pieces = seg.split(j, weights.slice(a, b));
      if (!pieces) return null;
      out.push(...pieces);
    }
  }
  return out.length === n ? out : null;
}

export interface TeachResult {
  ok: boolean;
  message: string;
  learned: number;
}

/**
 * Learn a region's glyphs from what the user says it reads.
 *
 * Spaces in the answer are ignored (they are gaps, not glyphs). "_" stands
 * for a glyph to skip — a chip icon or a currency logo the user cannot type.
 * The count has to match exactly; a mismatch means the box caught something
 * extra, and guessing the alignment would teach the wrong shapes.
 */
export function teach(seg: Segmented, truth: string, book: GlyphBook, opts: { dryRun?: boolean } = {}): TeachResult {
  const chars = [...truth.replace(/\s+/g, '')];
  if (seg.empty) return { ok: false, message: 'That region looks blank — nothing to learn from.', learned: 0 };
  const glyphs = chars.length > seg.glyphs.length ? splitTo(seg, chars.length, chars) : seg.glyphs;
  if (!glyphs || chars.length !== glyphs.length) {
    return {
      ok: false,
      message:
        `The box contains ${seg.glyphs.length} shape(s) but "${truth}" has ${chars.length} character(s). ` +
        `Tighten the box, or type ${IGNORE_CHAR} for each icon or symbol you cannot type.`,
      learned: 0,
    };
  }
  const wide = tooWide(glyphs, chars, seg.lineHeight) ?? offProportion(glyphs, chars, book);
  if (wide !== null) {
    return {
      ok: false,
      message:
        `The shape taught as "${chars[wide]}" is the wrong width for one character — "${truth}" probably has ` +
        `characters missing or extra, so the letters would not line up with the shapes.`,
      learned: 0,
    };
  }
  if (opts.dryRun) return { ok: true, message: `"${truth}" fits the shapes.`, learned: 0 };
  let learned = 0;
  for (let i = 0; i < chars.length; i++) if (book.learn(chars[i], glyphs[i].v)) learned++;
  return { ok: true, message: `Learned ${learned} new shape(s) from "${truth}".`, learned };
}

/**
 * Index of a glyph that is too wide to be the one character it is being
 * taught as, or null. A box showing "$1,000" whose three zeros touch, taught
 * from an answer that dropped two of them ("$1,0"), would otherwise learn the
 * whole "000" as one "0" — and read every 1,000 as 1 from then on.
 */
function tooWide(glyphs: Glyph[], chars: string[], lineH: number): number | null {
  const idx = glyphs.map((_, i) => i).filter((i) => chars[i] !== IGNORE_CHAR);
  if (idx.length === 0) return null;
  const widths = glyphs.map((g) => g.x1 - g.x0 + 1);
  // Absolute: a character is never much wider than its line is tall — a digit
  // runs ~0.5-0.7 of it, a comma well under half. Holds for any font size.
  for (const i of idx) {
    const wgt = charWeight(chars[i]);
    const limit = wgt >= 1.4 ? 1.6 : wgt >= 1 ? 1.05 : wgt >= 0.6 ? 0.85 : 0.5;
    if (widths[i] > lineH * limit) return i;
  }
  if (idx.length < 2) {
    // Nothing to compare against: only refuse a shape far wider than its line is tall.
    return widths[idx[0]] > lineH * 1.6 ? idx[0] : null;
  }
  // Each width over the width its character should have, compared with the
  // lower median — the upper one can be the very shape that is too wide.
  const norm = idx.map((i) => widths[i] / charWeight(chars[i]));
  const sorted = [...norm].sort((a, b) => a - b);
  const ref = sorted[(sorted.length - 1) >> 1];
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k];
    if (norm[k] > ref * 1.9 && widths[i] > lineH * 0.5) return i;
    if (norm[k] < ref * 0.35) return i;
  }
  return null;
}

/**
 * Index of a digit whose proportions are unlike the digits already taught, or
 * null. A font's digits share one width (or nearly), so once a few are known
 * a "0" cut out of "000" a third too wide — an OCR answer one zero short —
 * stands out. Needs three taught digits before it says anything; "1" is left
 * out, being narrow in most fonts.
 */
function offProportion(glyphs: Glyph[], chars: string[], book: GlyphBook): number | null {
  const aspectIndex = GRID_W * GRID_H;
  const known = book.samples
    .filter((s) => /^[02-9]$/.test(s.ch) && s.v.length > aspectIndex)
    .map((s) => ((s.v[aspectIndex] / GEOMETRY_WEIGHT) * 2))
    .sort((a, b) => a - b);
  if (known.length < 3) return null;
  const ref = known[known.length >> 1];
  for (let i = 0; i < glyphs.length; i++) {
    if (!/^[02-9]$/.test(chars[i])) continue;
    const g = glyphs[i];
    const aspect = Math.min(2, (g.x1 - g.x0 + 1) / (g.y1 - g.y0 + 1));
    if (aspect > ref * 1.35 || aspect < ref * 0.65) return i;
  }
  return null;
}

// ── Turning text into numbers ──────────────────────────────────────────────

function parseNumberToken(tok: string): number | null {
  let s = tok.replace(/\s+/g, '');
  let mult = 1;
  const suffix = /([kKmM])$/.exec(s);
  if (suffix) {
    mult = /k/i.test(suffix[1]) ? 1e3 : 1e6;
    s = s.slice(0, -1);
  }
  if (!/^[0-9][0-9.,]*$/.test(s)) return null;
  const hasDot = s.includes('.');
  const hasComma = s.includes(',');
  if (hasDot && hasComma) {
    // Whichever comes last is the decimal mark.
    if (s.lastIndexOf('.') > s.lastIndexOf(',')) s = s.replace(/,/g, '');
    else s = s.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
    else if ((s.match(/,/g) ?? []).length === 1) s = s.replace(',', '.');
    else return null;
  } else if ((s.match(/\./g) ?? []).length > 1) {
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    else return null;
  }
  const v = Number(s);
  return Number.isFinite(v) ? v * mult : null;
}

const NUMBER_TOKEN = /[0-9][0-9.,]*(?:\s?[kKmM](?![a-zA-Z]))?/g;

/**
 * The amount in a piece of read text: "$1,234.50" → 1234.5, "12.5K" → 12500.
 *
 * Null when there is no number, when any glyph was unknown, or when there is
 * more than one number in the text — "which one did you mean" is not a
 * question to answer by guessing.
 */
export function parseAmount(r: Pick<ReadText, 'text' | 'unknown'>): number | null {
  if (r.unknown > 0) return null;
  const tokens = r.text.match(NUMBER_TOKEN) ?? [];
  if (tokens.length !== 1) return null;
  return parseNumberToken(tokens[0]);
}

/** "0.01/0.02", "$1 / $2", "Blinds 25/50" → the pair, or null. */
export function parseBlinds(r: Pick<ReadText, 'text' | 'unknown'>): { smallBlind: number; bigBlind: number } | null {
  if (r.unknown > 0) return null;
  const tokens = r.text.match(NUMBER_TOKEN) ?? [];
  if (tokens.length < 2) return null;
  const sb = parseNumberToken(tokens[0]!);
  const bb = parseNumberToken(tokens[1]!);
  if (sb === null || bb === null || sb <= 0 || bb < sb) return null;
  return { smallBlind: sb, bigBlind: bb };
}

/**
 * A button's text in the shape the action-bar patterns expect.
 *
 * "Raise to 5" → "Raise 5": the shared labels accept an amount after the verb
 * but not a preposition, and the meaning is the same.
 */
export function normalizeLabel(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\b(to|for)\b\s*/gi, '')
    .trim();
}
