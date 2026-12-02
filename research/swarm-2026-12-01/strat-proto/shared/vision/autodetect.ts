/**
 * Finding a poker table's layout in one screenshot.
 *
 * Drawing forty boxes by hand was the wall between "works on any site" and
 * anyone actually using it on one. Almost everything those boxes mark can be
 * found from two cheap signals:
 *
 *   - words, from a general OCR pass (Windows' own engine): action verbs give
 *     the button bar, money amounts give the stacks and the pot, a lone "D"
 *     gives the dealer chip, a name next to an amount says that amount is a
 *     stack rather than a bet;
 *   - shapes, from the pixels: card faces are bright, nearly white,
 *     card-proportioned blobs, which finds the board and your hole cards
 *     without reading a single rank.
 *
 * The output is a proposal. Every region is a guess the user sees drawn over
 * the screenshot and can move; regions inferred rather than observed (the
 * dealer spot of a seat that did not have the button, board slots 4-5
 * extrapolated from a flop) are listed in `guessed` so the UI can say so.
 * Nothing here plays: the profile still goes through profileProblems() and
 * the reader still refuses on anything it cannot read.
 *
 * Pure and synchronous — no OCR engine, no screen — so it is tested on
 * synthetic tables and replayed on saved screenshots.
 */
import { luminance, type Bitmap } from './image';
import type { Rect, SiteProfile, VisionButton, VisionSeat } from './profile';

export interface OcrWord {
  text: string;
  /** Pixels in the screenshot. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OcrLine {
  text: string;
  words: OcrWord[];
}

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DetectInput {
  /** The table window's client area, BGRA. */
  bitmap: Bitmap;
  /** OCR words, possibly from several passes (merge them with mergeWords first). */
  words: OcrWord[];
  /** The window title: stakes are often printed in it. */
  title?: string;
  /** Your screen name, to pick your seat. "You" / "Me" are tried as well. */
  heroName?: string;
}

/** A flag region and what it showed when the layout was detected. */
export interface FlagTeach {
  regionId: string;
  label: 'on' | 'off';
}

export interface DetectResult {
  /** The detected parts of a profile; merge onto the user's profile (id, name, title kept). */
  layout: Pick<SiteProfile, 'seats' | 'heroSeat' | 'board' | 'heroCards' | 'buttons' | 'refSize'> &
    Partial<Pick<SiteProfile, 'pot' | 'stake'>>;
  /** Region ids placed by inference rather than seen. */
  guessed: string[];
  /** Flags whose state is known from this screenshot, for teaching on/off straight away. */
  flags: FlagTeach[];
  /** What was found, in plain words, and what was not. */
  notes: string[];
  /** Each detected element in pixels, for drawing the proposal. */
  debug: {
    buttons: PixelRect[];
    stacks: PixelRect[];
    pot: PixelRect | null;
    cards: PixelRect[];
    dealer: PixelRect | null;
  };
}

// ── Words ─────────────────────────────────────────────────────────────────

const ACTION_WORD = /^(fold|check|call|raise|bet|all-?in|allin|shove)$/i;
const PRESET_WORD = /^(min|max|pot|½|1\/2|1\/3|2\/3|3\/4|\d{1,3}%|\d(\.\d)?x|\d(\.\d)?bb)$/i;
const MONEY_WORD = /^[$€£¥₹]?\s?\d[\d.,]*\s?([kKmM]|bb|BB)?$/;
/**
 * For finding where amounts are, not for reading them: a currency sign and a
 * digit is an amount even when OCR made the zeros into letters ("$1,cm").
 */
const MONEY_LOOSE = /^[$€£¥₹]\s?\d[\w.,]*$/;
const isMoney = (t: string): boolean => (MONEY_WORD.test(t) || MONEY_LOOSE.test(t)) && /\d/.test(t);
const POT_WORD = /^(total\s*)?pot:?$/i;
const DEALER_WORD = /^(d|dealer)$/i;
const EMPTY_SEAT_WORD = /^(empty|sit|open|seat|vacant|reserved|join)$/i;
const HERO_WORDS = /^(you|me|hero)$/i;

function clean(t: string): string {
  return t.replace(/^[^\p{L}\p{N}$€£¥₹½]+|[^\p{L}\p{N}%½]+$/gu, '');
}

function area(r: PixelRect): number {
  return Math.max(0, r.w) * Math.max(0, r.h);
}

function intersect(a: PixelRect, b: PixelRect): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return x1 > x0 && y1 > y0 ? (x1 - x0) * (y1 - y0) : 0;
}

function union(a: PixelRect, b: PixelRect): PixelRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function centre(r: PixelRect): { x: number; y: number } {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/**
 * One word list from several OCR passes over the same image (different
 * scales find different words). Earlier passes win where two overlap; a word
 * only a later pass found is added.
 */
export function mergeWords(passes: OcrWord[][]): OcrWord[] {
  const out: OcrWord[] = [];
  for (const pass of passes) {
    for (const w of pass) {
      if (!w.text.trim() || w.w <= 0 || w.h <= 0) continue;
      const clash = out.some((o) => {
        if (intersect(o, w) > 0.3 * Math.min(area(o), area(w))) return true;
        // The same word from another pass, its box a few pixels off (or a
        // different misreading of it): same line, mostly the same columns.
        const h = Math.max(o.h, w.h);
        const sameLine = Math.abs(centre(o).y - centre(w).y) < h * 1.1 && Math.min(o.h, w.h) > h * 0.6;
        const cols = Math.min(o.x + o.w, w.x + w.w) - Math.max(o.x, w.x);
        if (sameLine && cols > Math.min(o.w, w.w) * 0.5) return true;
        // The very same text on the same line, under a word's width over: one
        // word placed twice (an unregistered tile), not two stacks side by side.
        const same = o.text.trim().toLowerCase() === w.text.trim().toLowerCase();
        return same && sameLine && Math.abs(centre(o).x - centre(w).x) < Math.max(o.w, w.w);
      });
      if (!clash) out.push({ ...w, text: w.text.trim() });
    }
  }
  return out;
}

/**
 * Put one OCR tile's words where they really are. When the engine finds
 * slanted text in a tile (a fanned card's rank will do) it straightens the
 * whole tile and reports boxes in the straightened image; turning them back
 * leaves errors of tens of pixels — enough to make a ghost seat out of a
 * player's stack seen twice. The words this tile shares with the whole-window
 * pass say how far it is off: the tile is moved by the median of those
 * offsets. If they disagree with each other, the tile is dropped. A tile
 * sharing no word with the whole-window pass is kept as it is.
 */
export function registerTile(tile: OcrWord[], anchor: OcrWord[]): OcrWord[] {
  const norm = (t: string): string => t.toLowerCase().replace(/\s+/g, '');
  const offs: Array<{ dx: number; dy: number; h: number }> = [];
  for (const w of tile) {
    const t = norm(w.text);
    if (t.length < 2) continue;
    const c = centre(w);
    const near = anchor
      .filter((a) => norm(a.text) === t)
      .map((a) => {
        const ca = centre(a);
        return { dx: ca.x - c.x, dy: ca.y - c.y, d: Math.hypot(ca.x - c.x, ca.y - c.y) };
      })
      .filter((m) => m.d <= Math.max(150, w.h * 8))
      .sort((a, b) => a.d - b.d);
    // Two of the same word in reach ("$998" twice) and neither clearly
    // nearer: too ambiguous to use.
    const best = near.length && (near.length === 1 || near[1].d - near[0].d > w.h * 2) ? near[0] : null;
    if (best) offs.push({ dx: best.dx, dy: best.dy, h: w.h });
  }
  if (!offs.length) return tile;
  const med = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1];
  const dx = med(offs.map((o) => o.dx));
  const dy = med(offs.map((o) => o.dy));
  const h = med(offs.map((o) => o.h));
  const agree = offs.filter((o) => Math.hypot(o.dx - dx, o.dy - dy) < Math.max(4, h * 0.6)).length;
  if (offs.length >= 2 && agree * 2 < offs.length) return [];
  return tile.map((w) => ({ ...w, x: w.x + dx, y: w.y + dy }));
}

const VERBS = ['fold', 'check', 'call', 'raise', 'bet', 'allin'];

function isSubsequence(a: string, b: string): boolean {
  let i = 0;
  for (const ch of b) if (i < a.length && a[i] === ch) i++;
  return i === a.length;
}

/**
 * Put back words OCR broke in two — a mouse cursor resting on "Check" reads
 * as "Ch" and "k". Pieces on one line, close together, are joined when the
 * result is an action word, allowing for the letters the obstruction hid.
 * Single words are never fuzzy-matched: a player called "Cal" stays a name.
 */
export function joinFragments(words: OcrWord[]): OcrWord[] {
  const out = [...words].sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 0; i < out.length; i++) {
    for (let j = 0; j < out.length; j++) {
      if (i === j) continue;
      const a = out[i];
      const b = out[j];
      if (!a || !b) continue;
      const h = Math.max(a.h, b.h);
      const gap = b.x - (a.x + a.w);
      if (Math.abs(centre(a).y - centre(b).y) > h * 0.5 || gap < -2 || gap > h * 2) continue;
      const joined = (clean(a.text) + clean(b.text)).toLowerCase();
      if (joined.length < 3 || /\d/.test(joined)) continue;
      const verb = VERBS.find((v) => v === joined || (v[0] === joined[0] && v.length - joined.length <= 2 && isSubsequence(joined, v)));
      if (!verb) continue;
      out[i] = { text: verb, ...unionRect(a, b) };
      out.splice(j, 1);
      if (j < i) i--;
      j = -1;
    }
  }
  return out;
}

function unionRect(a: PixelRect, b: PixelRect): PixelRect {
  return union(a, b);
}

/** OCR splits "Call 2.50" into two words; for a button the amount belongs to the verb. */
function followingNumber(words: OcrWord[], w: OcrWord): OcrWord | null {
  let best: OcrWord | null = null;
  for (const o of words) {
    if (o === w || !isMoney(clean(o.text))) continue;
    const sameLine = Math.abs(centre(o).y - centre(w).y) < w.h * 0.6;
    const gap = o.x - (w.x + w.w);
    if (sameLine && gap >= -2 && gap < w.h * 1.5 && (!best || o.x < best.x)) best = o;
  }
  return best;
}

/**
 * Overlapping tiles covering a window, for OCR. The engine finds text in a
 * small, enlarged tile that it skips in the whole window — a stack plate next
 * to a card, a pot in a big font — so setup reads the window both ways.
 */
export function ocrTiles(W: number, H: number, nx = 3, ny = 3, overlap = 0.15): PixelRect[] {
  const tw = Math.ceil((W / nx) * (1 + overlap * 2));
  const th = Math.ceil((H / ny) * (1 + overlap * 2));
  const out: PixelRect[] = [];
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const x = Math.max(0, Math.min(W - tw, Math.round((ix * W) / nx - (tw - W / nx) / 2)));
      const y = Math.max(0, Math.min(H - th, Math.round((iy * H) / ny - (th - H / ny) / 2)));
      out.push({ x, y, w: Math.min(tw, W - x), h: Math.min(th, H - y) });
    }
  }
  return out;
}

// ── Pixels ────────────────────────────────────────────────────────────────

function px(b: Bitmap, x: number, y: number): [number, number, number] {
  const p = (y * b.w + x) * 4;
  return [b.data[p + 2], b.data[p + 1], b.data[p]];
}

function colourDist(a: [number, number, number], c: [number, number, number]): number {
  return Math.max(Math.abs(a[0] - c[0]), Math.abs(a[1] - c[1]), Math.abs(a[2] - c[2]));
}

/** The dominant colour of the window — the felt, on every table looked at. */
export function feltColour(b: Bitmap): [number, number, number] {
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  const step = Math.max(1, Math.floor(Math.sqrt((b.w * b.h) / 40000)));
  for (let y = 0; y < b.h; y += step) {
    for (let x = 0; x < b.w; x += step) {
      const [r, g, bl] = px(b, x, y);
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (bl >> 4);
      const c = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      c.n++;
      c.r += r;
      c.g += g;
      c.b += bl;
      counts.set(key, c);
    }
  }
  let best = { n: 0, r: 0, g: 0, b: 0 };
  for (const c of counts.values()) if (c.n > best.n) best = c;
  return best.n ? [best.r / best.n, best.g / best.n, best.b / best.n] : [0, 0, 0];
}

/**
 * Grow a word's box out to the panel it is printed on (a button, a stack
 * plate), so the region still holds a longer label later ("Raise to 1,250"
 * where the screenshot said "Raise").
 *
 * Each edge moves out one line at a time while the new line looks like the
 * one before it — compared pixel by pixel, so a button with a vertical
 * gradient is followed across, and its edge (a border, a shadow, the felt)
 * stops it. Growth starts a couple of pixels clear of the word so the
 * anti-aliased edge of the text is not mistaken for the panel's edge. An axis
 * that runs all the way to its cap on both sides had no panel — the text sits
 * straight on the felt — and gets a fixed margin instead.
 */
export function growToPanel(b: Bitmap, r: PixelRect, capX: number, capY: number): PixelRect {
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(b.w - 1, Math.ceil(r.x + r.w));
  const y1 = Math.min(b.h - 1, Math.ceil(r.y + r.h));
  if (x1 <= x0 || y1 <= y0) return r;
  const SKIP = 2;
  const STEP_LIMIT = 16;

  const colDiff = (xa: number, xb: number, ya: number, yb: number): number => {
    let s = 0;
    for (let y = ya; y <= yb; y++) s += colourDist(px(b, xa, y), px(b, xb, y));
    return s / Math.max(1, yb - ya + 1);
  };
  const rowDiff = (ya: number, yb: number, xa: number, xb: number): number => {
    let s = 0;
    for (let x = xa; x <= xb; x++) s += colourDist(px(b, x, ya), px(b, x, yb));
    return s / Math.max(1, xb - xa + 1);
  };

  const grow = (horizontal: boolean, edge: number, dir: -1 | 1, cap: number, lo: number, hi: number): { at: number; capped: boolean } => {
    const limit = horizontal ? b.w : b.h;
    let prev = edge + dir * SKIP;
    if (prev < 0 || prev >= limit) return { at: Math.max(0, Math.min(limit - 1, edge)), capped: false };
    for (let k = 1; k <= cap; k++) {
      const next = prev + dir;
      if (next < 0 || next >= limit) return { at: prev, capped: false };
      const d = horizontal ? colDiff(next, prev, lo, hi) : rowDiff(next, prev, lo, hi);
      if (d > STEP_LIMIT) return { at: prev, capped: false };
      prev = next;
    }
    return { at: prev, capped: true };
  };

  const left = grow(true, x0, -1, capX, y0, y1);
  const right = grow(true, x1, 1, capX, y0, y1);
  const top = grow(false, y0, -1, capY, left.at, right.at);
  const bottom = grow(false, y1, 1, capY, left.at, right.at);

  let gx0 = left.at;
  let gx1 = right.at;
  let gy0 = top.at;
  let gy1 = bottom.at;
  if (left.capped && right.capped) {
    gx0 = Math.max(0, x0 - Math.round(r.w * 0.6));
    gx1 = Math.min(b.w - 1, x1 + Math.round(r.w * 0.6));
  }
  if (top.capped && bottom.capped) {
    gy0 = Math.max(0, y0 - Math.round(r.h * 0.3));
    gy1 = Math.min(b.h - 1, y1 + Math.round(r.h * 0.3));
  }
  // One pixel inside the panel's edge: its border is not part of the label.
  if (gx1 - gx0 > r.w + 4) {
    gx0++;
    gx1--;
  }
  if (gy1 - gy0 > r.h + 4) {
    gy0++;
    gy1--;
  }
  return { x: gx0, y: gy0, w: gx1 - gx0 + 1, h: gy1 - gy0 + 1 };
}

interface Blob extends PixelRect {
  n: number;
}

/**
 * Connected blobs of near-white pixels, on a 2x-downsampled grid. Card faces
 * are the brightest large things on a poker table; a fanned pair of hole
 * cards comes out as one wide blob.
 */
export function brightBlobs(b: Bitmap, minPx: number): Blob[] {
  const s = 2;
  const W = Math.floor(b.w / s);
  const H = Math.floor(b.h / s);
  const lum = luminance(b);
  const on = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sx = x * s;
      const sy = y * s;
      const i = sy * b.w + sx;
      const [r, g, bl] = px(b, sx, sy);
      const sat = Math.max(r, g, bl) - Math.min(r, g, bl);
      if (lum[i] >= 195 && sat <= 50) on[y * W + x] = 1;
    }
  }
  const seen = new Uint8Array(W * H);
  const out: Blob[] = [];
  const stack: number[] = [];
  for (let start = 0; start < on.length; start++) {
    if (!on[start] || seen[start]) continue;
    let minX = W;
    let minY = H;
    let maxX = 0;
    let maxY = 0;
    let n = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % W;
      const y = (i / W) | 0;
      n++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const j of nb) {
        if (j >= 0 && on[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (n * s * s >= minPx) out.push({ x: minX * s, y: minY * s, w: (maxX - minX + 1) * s, h: (maxY - minY + 1) * s, n: n * s * s });
  }
  return out;
}

/** Share of the box's pixels that are clearly not felt. */
function nonFeltShare(b: Bitmap, r: PixelRect, felt: [number, number, number]): number {
  const x0 = Math.max(0, Math.round(r.x));
  const y0 = Math.max(0, Math.round(r.y));
  const x1 = Math.min(b.w, Math.round(r.x + r.w));
  const y1 = Math.min(b.h, Math.round(r.y + r.h));
  let n = 0;
  let off = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      n++;
      if (colourDist(px(b, x, y), felt) > 60) off++;
    }
  }
  return n ? off / n : 0;
}

/**
 * The bounding box of the non-felt pixels in a search window, ignoring the
 * boxes in `exclude` (the seat's own stack plate and name). This is where a
 * seat's face-down cards are drawn.
 */
function nonFeltBox(b: Bitmap, win: PixelRect, felt: [number, number, number], exclude: PixelRect[]): PixelRect | null {
  const x0 = Math.max(0, Math.round(win.x));
  const y0 = Math.max(0, Math.round(win.y));
  const x1 = Math.min(b.w, Math.round(win.x + win.w));
  const y1 = Math.min(b.h, Math.round(win.y + win.h));
  if (x1 - x0 < 4 || y1 - y0 < 4) return null;
  const cols = new Array<number>(x1 - x0).fill(0);
  const rows = new Array<number>(y1 - y0).fill(0);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (exclude.some((e) => x >= e.x && x < e.x + e.w && y >= e.y && y < e.y + e.h)) continue;
      if (colourDist(px(b, x, y), felt) > 60) {
        cols[x - x0]++;
        rows[y - y0]++;
      }
    }
  }
  // The densest run of columns and rows: chips beside the cards are narrower
  // and shorter, so they fall below the cut and drop out.
  const run = (v: number[], need: number): [number, number] | null => {
    let best: [number, number] | null = null;
    let s = -1;
    for (let i = 0; i <= v.length; i++) {
      const ok = i < v.length && v[i] >= need;
      if (ok && s < 0) s = i;
      if (!ok && s >= 0) {
        if (!best || i - s > best[1] - best[0]) best = [s, i];
        s = -1;
      }
    }
    return best;
  };
  const cx = run(cols, Math.max(3, (y1 - y0) * 0.35));
  const cy = run(rows, Math.max(3, (x1 - x0) * 0.25));
  if (!cx || !cy) return null;
  return { x: x0 + cx[0], y: y0 + cy[0], w: cx[1] - cx[0], h: cy[1] - cy[0] };
}

// ── The detector ──────────────────────────────────────────────────────────

interface SeatFound {
  stack: PixelRect;
  stackWord: OcrWord;
  name: OcrWord | null;
  hero: boolean;
  empty: boolean;
}

export function detectLayout(input: DetectInput): DetectResult {
  const { bitmap: bmp } = input;
  const W = bmp.w;
  const H = bmp.h;
  const visible = input.words.filter((w) => w.w > 0 && w.h > 0 && w.x + w.w > 0 && w.y + w.h > 0 && w.x < W && w.y < H);
  // Card faces first: a rank in a card's corner is not an amount.
  const moneyH = visible.filter((w) => isMoney(clean(w.text))).map((w) => w.h).sort((a, b) => a - b);
  const textRef = moneyH.length ? moneyH[moneyH.length >> 1] : H * 0.02;
  const allBlobs = brightBlobs(bmp, Math.max(150, textRef * textRef * 2));
  const inCard = (w: OcrWord): boolean =>
    allBlobs.some((bl) => bl.h > textRef * 2.5 && bl.w / bl.h >= 0.45 && bl.w / bl.h <= 1.9 && intersect(bl, w) > 0.6 * area(w) && w.h < bl.h * 0.35);
  const words = joinFragments(visible.filter((w) => !inCard(w)));
  const notes: string[] = [];
  const guessed: string[] = [];
  const flags: FlagTeach[] = [];
  const used = new Set<OcrWord>();
  const felt = feltColour(bmp);

  // 1. The action bar: the lowest row holding at least two different verbs.
  // Speech bubbles ("Call" beside a seat) are one verb each, never a row.
  const verbs = words.filter((w) => ACTION_WORD.test(clean(w.text)));
  const rows: OcrWord[][] = [];
  for (const v of verbs.sort((a, b) => a.y - b.y)) {
    const row = rows.find((r) => Math.abs(centre(r[0]).y - centre(v).y) < Math.max(r[0].h, v.h) * 0.8);
    if (row) row.push(v);
    else rows.push([v]);
  }
  const distinct = (r: OcrWord[]): number => new Set(r.map((w) => clean(w.text).toLowerCase())).size;
  const bar = rows.filter((r) => distinct(r) >= 2).sort((a, b) => centre(b[0]).y - centre(a[0]).y)[0] ?? null;

  const buttons: VisionButton[] = [];
  const buttonPx: PixelRect[] = [];
  if (bar) {
    const barH = Math.max(...bar.map((w) => w.h));
    const barY = Math.min(...bar.map((w) => w.y));
    // Sizing presets sit in a row just above (or level with) the bar.
    const presets = words.filter(
      (w) => PRESET_WORD.test(clean(w.text)) && w.y > barY - barH * 5 && w.y < barY + barH * 2 && !bar.includes(w),
    );
    const taken = new Set<string>();
    for (const w of [...bar.sort((a, b) => a.x - b.x), ...presets.sort((a, b) => a.y - b.y || a.x - b.x)]) {
      let box: PixelRect = { x: w.x, y: w.y, w: w.w, h: w.h };
      const amount = followingNumber(words, w);
      if (amount) {
        box = union(box, amount);
        used.add(amount);
      }
      const grown = growToPanel(bmp, box, Math.round(Math.max(box.w * 1.2, box.h * 3)), Math.round(box.h * 1.6));
      if (buttonPx.some((b) => intersect(b, grown) > 0.4 * area(grown))) continue;
      used.add(w);
      let id = clean(w.text).toLowerCase().replace(/[^a-z0-9]+/g, '-') || `b${buttons.length + 1}`;
      while (taken.has(id)) id = `${id}-2`;
      taken.add(id);
      buttonPx.push(grown);
      buttons.push({ id, rect: frac(grown, W, H) });
    }
    notes.push(`Action buttons: ${buttons.map((b) => b.id).join(', ')}.`);
  } else {
    notes.push('No action buttons found — take the screenshot while it is your turn (Fold / Check / Call / Raise showing).');
  }
  const barTop = buttonPx.length ? Math.min(...buttonPx.map((b) => b.y)) : H;
  const inBar = (w: OcrWord): boolean => buttonPx.some((b) => intersect(b, w) > 0.5 * area(w));

  // 2. Money on the table: every amount outside the bar.
  const money = words.filter((w) => !used.has(w) && !inBar(w) && isMoney(clean(w.text)));

  // 3. The pot: an amount next to the word "Pot", else the biggest amount
  // printed near the middle of the table.
  let potPx: PixelRect | null = null;
  const potWord = words.find((w) => POT_WORD.test(clean(w.text)) && !inBar(w));
  if (potWord) {
    const next =
      followingNumber(words, potWord) ??
      money
        .filter((m) => m.y > potWord.y && m.y < potWord.y + potWord.h * 2.5 && Math.abs(centre(m).x - centre(potWord).x) < potWord.w * 2)
        .sort((a, b) => a.y - b.y)[0] ??
      null;
    if (next) {
      potPx = union(potWord, next);
      used.add(next);
    } else potPx = { ...potWord };
    used.add(potWord);
  } else {
    const central = money.filter((m) => {
      const c = centre(m);
      return c.x > W * 0.2 && c.x < W * 0.8 && c.y > H * 0.08 && c.y < Math.min(barTop, H * 0.7);
    });
    const tallest = central.sort((a, b) => b.h - a.h)[0];
    const others = money.filter((m) => m !== tallest).map((m) => m.h).sort((a, b) => a - b);
    const typical = others.length ? others[others.length >> 1] : 0;
    if (tallest && (others.length === 0 || tallest.h >= typical * 1.25)) {
      potPx = { ...tallest };
      used.add(tallest);
    }
  }
  if (potPx) {
    // Room for the pot to grow by a few digits either side of where it is centred.
    const padX = Math.max(potPx.h * 1.5, potPx.w * 0.6);
    potPx = { x: Math.max(0, potPx.x - padX), y: Math.max(0, potPx.y - potPx.h * 0.2), w: Math.min(W, potPx.w + padX * 2), h: potPx.h * 1.4 };
    potPx.w = Math.min(potPx.w, W - potPx.x);
    notes.push('Pot found.');
  } else {
    notes.push('No pot found — draw the pot box by hand (it is usually only printed once there is a bet).');
  }

  // 4. Seats: an amount with a word (a name, "You") right above or below it
  // is a stack; amounts without one are bets in front of a seat.
  const textWords = words.filter((w) => !used.has(w) && !inBar(w) && !isMoney(clean(w.text)) && !DEALER_WORD.test(clean(w.text)));
  const partnerOf = (m: OcrWord): OcrWord | null => {
    let best: OcrWord | null = null;
    let bestD = Infinity;
    for (const t of textWords) {
      const dx = Math.abs(centre(t).x - centre(m).x);
      const dy = Math.abs(centre(t).y - centre(m).y);
      if (dx > Math.max(m.w, t.w) * 0.9 || dy > Math.max(m.h, t.h) * 2.6 || dy < Math.min(m.h, t.h) * 0.5) continue;
      if (dy + dx * 0.5 < bestD) {
        bestD = dy + dx * 0.5;
        best = t;
      }
    }
    return best;
  };
  // Every seat prints its stack in the same font: an amount far bigger or
  // smaller than the typical one is a logo, a banner or a pot, not a stack.
  const loose = money.filter((m) => !used.has(m) && centre(m).y < barTop);
  const hs = loose.map((m) => m.h).sort((a, b) => a - b);
  const typicalH = hs.length ? hs[hs.length >> 1] : 0;
  const candidates = loose.filter((m) => m.h <= typicalH * 1.6 && m.h >= typicalH * 0.6);
  let stackWords = candidates.filter((m) => partnerOf(m));
  if (stackWords.length < 2) stackWords = candidates;
  const seatsFound: SeatFound[] = [];
  for (const m of stackWords) {
    if (seatsFound.some((s) => intersect(s.stack, m) > 0.3 * area(m))) continue;
    const name = partnerOf(m);
    const grown = growToPanel(bmp, m, Math.round(Math.max(m.w * 0.9, m.h * 2.5)), Math.round(m.h * 0.5));
    // Never narrower than the amount with room for three more digits.
    const minW = m.w + m.h * 1.8;
    const stack =
      grown.w >= minW ? grown : { x: Math.max(0, centre(m).x - minW / 2), y: grown.y, w: Math.min(minW, W), h: grown.h };
    const hero = !!name && (HERO_WORDS.test(clean(name.text)) || (!!input.heroName && clean(name.text).toLowerCase() === input.heroName.toLowerCase()));
    seatsFound.push({ stack, stackWord: m, name, hero, empty: false });
    used.add(m);
  }
  // An empty seat shows a "Sit" / "Empty" plate instead of an amount.
  for (const w of words) {
    if (used.has(w) || inBar(w) || !EMPTY_SEAT_WORD.test(clean(w.text))) continue;
    if (seatsFound.some((s) => Math.hypot(centre(s.stack).x - centre(w).x, centre(s.stack).y - centre(w).y) < w.h * 3)) continue;
    const g = growToPanel(bmp, w, Math.round(w.w), Math.round(w.h * 0.5));
    seatsFound.push({ stack: g, stackWord: w, name: null, hero: false, empty: true });
  }

  // 5. Bets: the leftover amounts, each owned by its nearest seat.
  const bets = new Map<number, PixelRect>();
  for (const m of money) {
    if (used.has(m) || centre(m).y >= barTop) continue;
    let bestSeat = -1;
    let bestD = Infinity;
    seatsFound.forEach((s, i) => {
      const d = Math.hypot(centre(s.stack).x - centre(m).x, centre(s.stack).y - centre(m).y);
      if (d < bestD) {
        bestD = d;
        bestSeat = i;
      }
    });
    // A bet sits between its seat and the middle of the table, in the table's own small print.
    const mid = potPx ? centre(potPx) : { x: W / 2, y: H / 2 };
    const seatC = bestSeat >= 0 ? centre(seatsFound[bestSeat].stack) : mid;
    const towardMiddle = Math.hypot(centre(m).x - mid.x, centre(m).y - mid.y) < Math.hypot(seatC.x - mid.x, seatC.y - mid.y);
    const stackH = bestSeat >= 0 ? seatsFound[bestSeat].stackWord.h : m.h;
    if (bestSeat >= 0 && bestD < Math.max(W, H) * 0.28 && towardMiddle && m.h <= stackH * 1.6 && !bets.has(bestSeat)) {
      const padX = Math.max(m.h * 1.5, m.w * 0.5);
      bets.set(bestSeat, { x: Math.max(0, m.x - padX), y: Math.max(0, m.y - m.h * 0.2), w: m.w + padX * 2, h: m.h * 1.4 });
      used.add(m);
    }
  }

  // 6. Cards, from pixels.
  const ref = seatsFound.length ? seatsFound.map((s) => s.stack.h).sort((a, b) => a - b)[seatsFound.length >> 1] : H * 0.03;
  const blobs = allBlobs.filter((bl) => {
    if (bl.h < ref * 1.6 || bl.h > H * 0.4) return false;
    if (bl.n / area(bl) < 0.35) return false;
    const aspect = bl.w / bl.h;
    if (aspect < 0.45 || aspect > 1.9) return false;
    // A white speech bubble or a text plate holds a word; a card face holds a rank too small to OCR.
    return !words.some((w) => intersect(w, bl) > 0.5 * area(w) && w.h > bl.h * 0.3);
  });

  let heroIdx = seatsFound.findIndex((s) => s.hero);
  if (heroIdx < 0 && seatsFound.length) {
    // No "You" plate: the seat nearest the bottom middle, where clients put you.
    let best = Infinity;
    seatsFound.forEach((s, i) => {
      const c = centre(s.stack);
      const d = Math.abs(c.x - W / 2) / W + (1 - c.y / H) * 1.5;
      if (d < best) {
        best = d;
        heroIdx = i;
      }
    });
    if (heroIdx >= 0) notes.push('Your seat was taken to be the one at the bottom middle — check it.');
  }
  const heroStack = heroIdx >= 0 ? seatsFound[heroIdx].stack : null;

  const singles = blobs.filter((bl) => bl.w / bl.h <= 0.9);
  const cardH = singles.length ? singles.map((s) => s.h).sort((a, b) => a - b)[singles.length >> 1] : 0;
  const nearHero = (bl: Blob): boolean =>
    !!heroStack &&
    Math.abs(centre(bl).x - centre(heroStack).x) < Math.max(heroStack.w, bl.w) * 1.2 &&
    bl.y + bl.h > heroStack.y - Math.max(bl.h, ref) * 0.8 &&
    bl.y < heroStack.y + heroStack.h;

  const heroBlobs = blobs.filter(nearHero).sort((a, b) => a.x - b.x);
  const heroCards: PixelRect[] = [];
  if (heroBlobs.length >= 2) heroCards.push(heroBlobs[0], heroBlobs[1]);
  else if (heroBlobs.length === 1) {
    const bl = heroBlobs[0];
    if (bl.w / bl.h > 0.95) {
      // A fanned or overlapping pair: one blob, two cards side by side.
      heroCards.push({ x: bl.x, y: bl.y, w: bl.w / 2, h: bl.h }, { x: bl.x + bl.w / 2, y: bl.y, w: bl.w / 2, h: bl.h });
    }
  }
  if (heroCards.length === 2) notes.push('Your two cards found.');
  else notes.push('Your hole cards were not found — take the screenshot while you hold cards.');

  const boardBlobs = blobs
    .filter((bl) => !heroBlobs.includes(bl) && bl.w / bl.h <= 0.9 && (!cardH || Math.abs(bl.h - cardH) < cardH * 0.25))
    .sort((a, b) => a.x - b.x);
  // The board is the longest run of same-height cards on one line.
  let boardRun: Blob[] = [];
  for (const bl of boardBlobs) {
    const run = boardBlobs.filter((o) => Math.abs(centre(o).y - centre(bl).y) < bl.h * 0.25 && Math.abs(o.h - bl.h) < bl.h * 0.15);
    if (run.length > boardRun.length) boardRun = run;
  }
  const board: PixelRect[] = [];
  if (boardRun.length >= 3) {
    boardRun.sort((a, b) => a.x - b.x);
    const steps = boardRun.slice(1).map((bl, i) => bl.x - boardRun[i].x).sort((a, b) => a - b);
    const step = steps[steps.length >> 1];
    const w = Math.round(boardRun.map((b) => b.w).sort((a, b) => a - b)[boardRun.length >> 1]);
    const h = Math.round(boardRun.map((b) => b.h).sort((a, b) => a - b)[boardRun.length >> 1]);
    const y = Math.round(boardRun.map((b) => b.y).sort((a, b) => a - b)[boardRun.length >> 1]);
    for (let k = 0; k < 5; k++) board.push({ x: Math.round(boardRun[0].x + k * step), y, w, h });
    for (let k = boardRun.length; k < 5; k++) guessed.push(`board${k + 1}`);
    notes.push(boardRun.length === 5 ? 'Board found.' : `Board found from ${boardRun.length} cards; the other slots are spaced out from those.`);
  } else {
    notes.push('No board on the screenshot — run detection again after a flop to place the board.');
  }

  // 7. Order the seats around the table, starting from you, clockwise.
  const cx = board.length ? centre(union(board[0], board[4])).x : potPx ? centre(potPx).x : W / 2;
  const cy = board.length ? centre(board[0]).y : potPx ? centre(potPx).y + H * 0.1 : H / 2;
  const angle = (s: SeatFound): number => {
    const c = centre(s.stack);
    return Math.atan2(c.y - cy, c.x - cx);
  };
  const heroSeat = heroIdx >= 0 ? seatsFound[heroIdx] : null;
  const ordered = [...seatsFound].sort((a, b) => {
    const base = heroSeat ? angle(heroSeat) : Math.PI / 2;
    const norm = (t: number): number => (t - base + Math.PI * 4) % (Math.PI * 2);
    return norm(angle(a)) - norm(angle(b));
  });

  // 8. The dealer chip: a lone "D" next to a seat. The other seats' spots are
  // the same offset, mirrored to their side of the table.
  const dWords = words.filter((w) => DEALER_WORD.test(clean(w.text)) && !inBar(w));
  let dealerPx: PixelRect | null = null;
  let dealerSeat = -1;
  for (const d of dWords) {
    ordered.forEach((s, i) => {
      const dist = Math.hypot(centre(s.stack).x - centre(d).x, centre(s.stack).y - centre(d).y);
      const reach = Math.max(s.stack.w * 1.6, s.stack.h * 6);
      if (dist < reach && (dealerSeat < 0 || dist < Math.hypot(centre(ordered[dealerSeat].stack).x - centre(d).x, centre(ordered[dealerSeat].stack).y - centre(d).y))) {
        dealerSeat = i;
        const size = Math.max(d.w, d.h) * 2.2;
        dealerPx = { x: centre(d).x - size / 2, y: centre(d).y - size / 2, w: size, h: size };
      }
    });
  }

  const seats: VisionSeat[] = ordered.map(() => ({}));
  const seatIndex = new Map<SeatFound, number>();
  ordered.forEach((s, i) => seatIndex.set(s, i));
  ordered.forEach((s, i) => {
    seats[i].stack = frac(s.stack, W, H);
    const orig = seatsFound.indexOf(s);
    const bet = bets.get(orig);
    if (bet) seats[i].bet = frac(bet, W, H);
  });

  if (dealerPx && dealerSeat >= 0) {
    const dp: PixelRect = dealerPx;
    const ref0 = centre(ordered[dealerSeat].stack);
    const off = { x: centre(dp).x - ref0.x, y: centre(dp).y - ref0.y };
    const refSide = Math.sign(ref0.x - cx) || 1;
    const refHalf = Math.sign(ref0.y - cy) || 1;
    ordered.forEach((s, i) => {
      const c = centre(s.stack);
      let box: PixelRect;
      if (i === dealerSeat) box = dp;
      else {
        const side = Math.sign(c.x - cx) || 1;
        const half = Math.sign(c.y - cy) || 1;
        // Seats near the vertical centre line keep the horizontal offset as is.
        const nearMiddle = Math.abs(c.x - cx) < W * 0.08;
        const ox = nearMiddle ? off.x : off.x * (side === refSide ? 1 : -1);
        const oy = Math.abs(off.y) > dp.h ? off.y * (half === refHalf ? 1 : -1) : off.y;
        box = { x: c.x + ox - dp.w / 2, y: c.y + oy - dp.h / 2, w: dp.w, h: dp.h };
        guessed.push(`seat${i + 1}.dealer`);
      }
      box = clampPx(box, W, H);
      if (box.w > 2 && box.h > 2) {
        seats[i].dealer = frac(box, W, H);
        flags.push({ regionId: `seat${i + 1}.dealer`, label: i === dealerSeat ? 'on' : 'off' });
      }
    });
    notes.push('Dealer chip found; the other seats’ chip spots are estimated until the button reaches them.');
  } else {
    notes.push('No dealer chip found — positions need it. Draw one seat’s dealer box by hand, or run detection again on another hand.');
  }

  // 9. Each opponent's face-down cards: the non-felt block just above (or
  // over) the stack plate.
  const cardBack = cardH || ref * 4;
  ordered.forEach((s, i) => {
    if (s === heroSeat || s.empty) return;
    const st = s.stack;
    const searchWin: PixelRect = {
      x: centre(st).x - Math.max(st.w, cardBack) * 1.1,
      y: st.y - cardBack * 1.4,
      w: Math.max(st.w, cardBack) * 2.2,
      h: cardBack * 1.4 + st.h * 0.5,
    };
    const exclude = [st, ...(s.name ? [growToPanel(bmp, s.name, 4, 4)] : []), ...buttonPx];
    const box = nonFeltBox(bmp, searchWin, felt, exclude);
    if (!box || box.h < ref * 1.2) return;
    // The middle of the block: robust to the cards shifting a few pixels.
    const inner = clampPx({ x: box.x + box.w * 0.2, y: box.y + box.h * 0.15, w: box.w * 0.6, h: box.h * 0.5 }, W, H);
    seats[i].cards = frac(inner, W, H);
    flags.push({ regionId: `seat${i + 1}.cards`, label: nonFeltShare(bmp, inner, felt) > 0.5 ? 'on' : 'off' });
  });

  // A seat that had already folded shows no cards to find. Its box goes where
  // a seat that does show cards has them, mirrored across the table like the
  // dealer spot. With no card-sized block there it is taught "off" from this
  // screenshot — unless something big is in the box, in which case it is
  // left for the reader to learn rather than guessed.
  const withCards = ordered
    .map((s, i) => ({ s, i, c: seats[i].cards }))
    .filter((x): x is { s: SeatFound; i: number; c: Rect } => !!x.c && !guessed.includes(`seat${x.i + 1}.cards`));
  if (withCards.length) {
    const r0 = withCards[0];
    const rc = { x: r0.c.x * W, y: r0.c.y * H, w: r0.c.w * W, h: r0.c.h * H };
    const st0 = centre(r0.s.stack);
    const off = { x: rc.x + rc.w / 2 - st0.x, y: rc.y + rc.h / 2 - st0.y };
    const refSide = Math.sign(st0.x - cx) || 1;
    ordered.forEach((s, i) => {
      if (s === heroSeat || s.empty || seats[i].cards) return;
      const c = centre(s.stack);
      const side = Math.sign(c.x - cx) || 1;
      const nearMiddle = Math.abs(c.x - cx) < W * 0.08 || Math.abs(off.x) < rc.w * 0.25;
      const ox = nearMiddle ? off.x : off.x * (side === refSide ? 1 : -1);
      const box = clampPx({ x: c.x + ox - rc.w / 2, y: c.y + off.y - rc.h / 2, w: rc.w, h: rc.h }, W, H);
      if (box.w <= 2 || box.h <= 2) return;
      seats[i].cards = frac(box, W, H);
      guessed.push(`seat${i + 1}.cards`);
      if (nonFeltShare(bmp, box, felt) < 0.35) flags.push({ regionId: `seat${i + 1}.cards`, label: 'off' });
    });
  }

  // 10. Stakes from the window title, when the client prints them there.
  let stake: SiteProfile['stake'] | undefined;
  const t = /([$€£]?\s?\d[\d.,]*)\s*\/\s*([$€£]?\s?\d[\d.,]*)/.exec(input.title ?? '');
  if (t) {
    const sb = Number(t[1].replace(/[^\d.]/g, ''));
    const bb = Number(t[2].replace(/[^\d.]/g, ''));
    if (sb > 0 && bb >= sb) {
      stake = { smallBlind: sb, bigBlind: bb, ante: 0 };
      notes.push(`Stakes ${sb}/${bb} read from the window title.`);
    }
  }

  const heroOrdered = heroSeat ? ordered.indexOf(heroSeat) : 0;
  notes.unshift(`${ordered.length} seat(s) found${heroSeat ? '' : ' (none of them marked as yours)'}.`);

  return {
    layout: {
      seats,
      heroSeat: Math.max(0, heroOrdered),
      board: board.map((r) => frac(r, W, H)),
      heroCards: heroCards.map((r) => frac(r, W, H)),
      buttons,
      refSize: { w: W, h: H },
      ...(potPx ? { pot: frac(potPx, W, H) } : {}),
      ...(stake ? { stake } : {}),
    },
    guessed,
    flags,
    notes,
    debug: { buttons: buttonPx, stacks: ordered.map((s) => s.stack), pot: potPx, cards: [...heroCards, ...board], dealer: dealerPx },
  };
}

function clampPx(r: PixelRect, W: number, H: number): PixelRect {
  const x = Math.max(0, Math.min(W - 1, r.x));
  const y = Math.max(0, Math.min(H - 1, r.y));
  return { x, y, w: Math.max(0, Math.min(W - x, r.w - (x - r.x))), h: Math.max(0, Math.min(H - y, r.h - (y - r.y))) };
}

function frac(r: PixelRect, W: number, H: number): Rect {
  const c = clampPx(r, W, H);
  const round = (v: number): number => Math.round(v * 10000) / 10000;
  return { x: round(c.x / W), y: round(c.y / H), w: round(c.w / W), h: round(c.h / H) };
}

/**
 * Merge a detection onto an existing profile.
 *
 * Detection runs more than once — once on a preflop screenshot, again after a
 * flop for the board, again when the button moves — so a later run must not
 * throw away what an earlier one saw. A region the new run only guessed never
 * replaces one the old profile has that was not a guess.
 */
/**
 * How far the whole table moved since the profile was made, as a fraction of
 * the window — or null if it did not, or the boxes found again disagree.
 *
 * A browser bar sliding in over the page ("… started debugging this
 * browser", a translate prompt, a download shelf), a scroll or a zoom moves
 * every box by the same amount. Detection finds most of them again; the rest
 * (a pot not printed right now, the board before the flop) would stay where
 * the table used to be and read the felt. Pairs are the seat stacks and hole
 * cards seen both times; at least two must agree within a few pixels.
 */
export function layoutShift(p: SiteProfile, L: DetectResult['layout']): { dx: number; dy: number } | null {
  // Seat stacks only: they are printed boxes whose size does not change. The
  // hole cards' detected boxes vary with the fan and the board beside them —
  // 24 px "moves" of a table that never moved came from them.
  const pairs: Array<[Rect, Rect]> = [];
  for (const [oi, ni] of matchSeats(p.seats, L.seats, 0.1)) pairs.push([p.seats[oi].stack!, L.seats[ni].stack!]);
  if (pairs.length < 2) return null;
  const centre = (r: Rect): [number, number] => [r.x + r.w / 2, r.y + r.h / 2];
  const ds = pairs.map(([a, b]) => {
    const [ax, ay] = centre(a);
    const [bx, by] = centre(b);
    return [bx - ax, by - ay] as [number, number];
  });
  const median = (xs: number[]): number => {
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const dx = median(ds.map((d) => d[0]));
  const dy = median(ds.map((d) => d[1]));
  if (Math.abs(dx) < 0.006 && Math.abs(dy) < 0.006) return null;
  const agree = ds.filter((d) => Math.abs(d[0] - dx) < 0.01 && Math.abs(d[1] - dy) < 0.01).length;
  if (agree < 2 || agree * 3 < ds.length * 2) return null;
  return { dx, dy };
}

/**
 * Pairs [old index, new index] of seats whose stacks are the same box, nearest
 * first, each seat used once. `tol` is the largest centre distance (fraction of
 * the window); `shift` is how far the table moved, if known.
 */
export function matchSeats(
  old: VisionSeat[],
  fresh: VisionSeat[],
  tol: number,
  shift: { dx: number; dy: number } = { dx: 0, dy: 0 },
): Array<[number, number]> {
  const c = (r: Rect): [number, number] => [r.x + r.w / 2, r.y + r.h / 2];
  const cand: Array<[number, number, number]> = [];
  old.forEach((o, oi) => {
    if (!o.stack) return;
    const [ox, oy] = c(o.stack);
    fresh.forEach((f, ni) => {
      if (!f.stack) return;
      const [fx, fy] = c(f.stack);
      const d = Math.hypot(fx - (ox + shift.dx), fy - (oy + shift.dy));
      if (d < tol) cand.push([oi, ni, d]);
    });
  });
  cand.sort((a, b) => a[2] - b[2]);
  const usedO = new Set<number>();
  const usedN = new Set<number>();
  const out: Array<[number, number]> = [];
  for (const [oi, ni] of cand) {
    if (usedO.has(oi) || usedN.has(ni)) continue;
    usedO.add(oi);
    usedN.add(ni);
    out.push([oi, ni]);
  }
  return out;
}

/**
 * A detection that found fewer seats than the profile has, all of them seats
 * it already knows, is the same table with someone not showing — a player who
 * folded and whose stack is hidden under the "Fold" bubble, or who stepped
 * away. Renumber its seats onto the profile's so the missing ones are kept,
 * not the whole ring thrown away for a smaller one.
 */
export function alignSeats(p: SiteProfile, d: DetectResult): DetectResult {
  const L = d.layout;
  if (!L.seats.length || L.seats.length >= p.seats.length) return d;
  const shift = layoutShift(p, L) ?? { dx: 0, dy: 0 };
  const pairs = matchSeats(p.seats, L.seats, 0.05, shift);
  if (pairs.length !== L.seats.length) return d;
  const toOld = new Map(pairs.map(([oi, ni]) => [ni, oi]));
  const seats: VisionSeat[] = p.seats.map(() => ({}));
  for (const [ni, oi] of toOld) seats[oi] = L.seats[ni];
  const remap = (id: string): string | null => {
    const m = /^seat(\d+)\.(.+)$/.exec(id);
    if (!m) return id;
    const oi = toOld.get(Number(m[1]) - 1);
    return oi === undefined ? null : `seat${oi + 1}.${m[2]}`;
  };
  const missing = p.seats.length - L.seats.length;
  return {
    ...d,
    layout: { ...L, seats, heroSeat: toOld.get(L.heroSeat) ?? p.heroSeat },
    guessed: d.guessed.map(remap).filter((x): x is string => x !== null),
    flags: d.flags.flatMap((f) => {
      const id = remap(f.regionId);
      return id ? [{ ...f, regionId: id }] : [];
    }),
    notes: [...d.notes, `${missing} seat(s) not showing this time (folded or away) — kept from before.`],
  };
}

/** Every box of a profile moved by the same amount. */
export function shiftProfile(p: SiteProfile, dx: number, dy: number): SiteProfile {
  const mv = (r: Rect | undefined): Rect | undefined =>
    r && {
      ...r,
      x: Math.max(0, Math.min(1 - r.w, Math.round((r.x + dx) * 10000) / 10000)),
      y: Math.max(0, Math.min(1 - r.h, Math.round((r.y + dy) * 10000) / 10000)),
    };
  return {
    ...p,
    pot: mv(p.pot),
    blinds: mv(p.blinds),
    turn: mv(p.turn),
    betInput: mv(p.betInput),
    board: p.board.map((r) => mv(r)!),
    heroCards: p.heroCards.map((r) => mv(r)!),
    seats: p.seats.map((s) => ({ stack: mv(s.stack), bet: mv(s.bet), dealer: mv(s.dealer), cards: mv(s.cards), name: mv(s.name) })),
    buttons: p.buttons.map((b) => ({ ...b, rect: mv(b.rect)! })),
  };
}

export function applyDetection(p0: SiteProfile, d: DetectResult): SiteProfile {
  // The table moved: carry every box along first, so the ones this pass
  // did not find again are where the table is now, not where it was.
  const shift = layoutShift(p0, d.layout);
  const p = shift ? shiftProfile(p0, shift.dx, shift.dy) : p0;
  const oldGuess = new Set(p.guessed ?? []);
  const newGuess = new Set(d.guessed);
  const guessed = new Set<string>();
  /** Observed beats guessed; otherwise the newer detection wins. */
  const choose = (id: string, oldR: Rect | undefined, newR: Rect | undefined): Rect | undefined => {
    if (!newR) {
      if (oldR && oldGuess.has(id)) guessed.add(id);
      return oldR;
    }
    if (oldR && newGuess.has(id) && !oldGuess.has(id)) return oldR;
    if (newGuess.has(id)) guessed.add(id);
    return newR;
  };
  const L = d.layout;
  // A different seat count is a different layout: the old seats do not carry over.
  const sameSeats = L.seats.length === 0 || p.seats.length === L.seats.length;
  const seatSource = L.seats.length ? L.seats : p.seats;
  const seats: VisionSeat[] = seatSource.map((s, i) => {
    const old = sameSeats ? p.seats[i] : undefined;
    const fresh = L.seats.length ? s : undefined;
    const pick = (k: keyof VisionSeat): Rect | undefined => choose(`seat${i + 1}.${k}`, old?.[k], fresh?.[k]);
    return { stack: pick('stack'), bet: pick('bet'), dealer: pick('dealer'), cards: pick('cards'), name: old?.name };
  });
  const board: Rect[] = [];
  for (let i = 0; i < 5; i++) {
    const r = choose(`board${i + 1}`, p.board[i], L.board.length === 5 ? L.board[i] : undefined);
    if (r) board.push(r);
  }
  return {
    ...p,
    refSize: L.refSize,
    seats,
    heroSeat: L.seats.length ? L.heroSeat : p.heroSeat,
    board,
    heroCards: L.heroCards.length === 2 ? L.heroCards : p.heroCards,
    buttons: L.buttons.length ? mergeButtons(p.buttons, L.buttons) : p.buttons,
    pot: L.pot ?? p.pot,
    stake: p.stake && p.stake.bigBlind > 0 ? p.stake : L.stake ?? p.stake ?? null,
    guessed: [...guessed],
  };
}

/** New buttons replace old ones they overlap; old ones elsewhere (a preset row seen earlier) stay. */
function mergeButtons(old: VisionButton[], found: VisionButton[]): VisionButton[] {
  const overlaps = (a: Rect, b: Rect): boolean => intersect(a, b) > 0.3 * Math.min(area(a), area(b));
  const kept = old.filter((o) => !found.some((f) => overlaps(f.rect, o.rect)));
  const ids = new Set(kept.map((b) => b.id));
  const out = [...kept];
  for (const f of found) {
    let id = f.id;
    while (ids.has(id)) id = `${id}-2`;
    ids.add(id);
    out.push({ ...f, id });
  }
  return out;
}
