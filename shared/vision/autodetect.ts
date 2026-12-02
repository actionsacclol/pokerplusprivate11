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
  return growToPanelInfo(b, r, capX, capY).box;
}

/** growToPanel, and whether each axis ended at a panel's edge on both sides (a button) rather than running out on the felt. */
function growToPanelInfo(b: Bitmap, r: PixelRect, capX: number, capY: number): { box: PixelRect; panelX: boolean; panelY: boolean } {
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(b.w - 1, Math.ceil(r.x + r.w));
  const y1 = Math.min(b.h - 1, Math.ceil(r.y + r.h));
  if (x1 <= x0 || y1 <= y0) return { box: r, panelX: false, panelY: false };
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
  return {
    box: { x: gx0, y: gy0, w: gx1 - gx0 + 1, h: gy1 - gy0 + 1 },
    panelX: !left.capped && !right.capped,
    panelY: !top.capped && !bottom.capped,
  };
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
//
// Two stages. find() reads one screenshot into pixel boxes: the action bar,
// the pot, each seat's stack, name and bet, the cards. assemble() turns boxes
// into a profile: seats in order round the table, the dealer chip spot for
// every seat, each opponent's cards. Detection from several screenshots runs
// find() on each and merges what they saw before assembling, so a button only
// labelled on your turn, a board only dealt on the flop and a dealer chip that
// only ever sits at one seat per hand all end up in one layout.

interface SeatFound {
  stack: PixelRect;
  stackWord: OcrWord;
  name: OcrWord | null;
  /** The whole name line grown to its plate. */
  nameBox: PixelRect | null;
  hero: boolean;
  empty: boolean;
}

interface Found {
  bitmap: Bitmap;
  /** Every word on the screenshot, card corners included. */
  raw: OcrWord[];
  /** Words left after card corners and text panels are taken out. */
  words: OcrWord[];
  felt: [number, number, number];
  buttons: Array<{ id: string; box: PixelRect }>;
  pot: PixelRect | null;
  seats: SeatFound[];
  /** Bet box by index into `seats`. */
  bets: Map<number, PixelRect>;
  heroIdx: number;
  heroCards: PixelRect[];
  /** Board cards actually on the screenshot, left to right. */
  boardRun: PixelRect[];
  cardH: number;
  dealerWords: OcrWord[];
  panels: PixelRect[];
}

const ALLIN_LOOSE = /^all[\s-]?[il1|]n$/i;

function isVerb(t: string): boolean {
  return ACTION_WORD.test(t) || ALLIN_LOOSE.test(t);
}

function verbId(t: string): string {
  return ALLIN_LOOSE.test(t) ? 'all-in' : t.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

/** Words on one line, left to right, broken where the gap is wider than a couple of letters. */
function textLines(words: OcrWord[]): OcrWord[][] {
  const lines: OcrWord[][] = [];
  for (const w of [...words].sort((a, b) => a.x - b.x)) {
    const line = lines.find((l) => {
      const last = l[l.length - 1];
      const h = Math.max(last.h, w.h);
      const gap = w.x - (last.x + last.w);
      return Math.abs(centre(last).y - centre(w).y) < h * 0.5 && gap < h * 2.5 && gap > -h;
    });
    if (line) line.push(w);
    else lines.push([w]);
  }
  return lines;
}

function boxOf(ws: OcrWord[]): PixelRect {
  return ws.slice(1).reduce<PixelRect>((r, w) => union(r, w), { x: ws[0].x, y: ws[0].y, w: ws[0].w, h: ws[0].h });
}

/**
 * Blocks of running text — a hand log, a chat box, a list of hand rankings.
 * Their lines are full of names and amounts ("Player 5 wins $110") and every
 * one of them would otherwise be a seat. A block is four or more lines at a
 * steady spacing with their left edges lined up, most of them several words
 * long. A seat's plate is two or three lines; a button bar is single words.
 */
export function textPanels(words: OcrWord[]): PixelRect[] {
  const lines = textLines(words)
    .map((ws) => ({ ws, box: boxOf(ws) }))
    .sort((a, b) => a.box.y - b.box.y);
  const used = new Set<number>();
  const out: PixelRect[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (used.has(i)) continue;
    const block = [i];
    let last = lines[i];
    for (let j = i + 1; j < lines.length; j++) {
      if (used.has(j)) continue;
      const l = lines[j];
      const h = Math.max(last.box.h, l.box.h);
      const step = centre(l.box).y - centre(last.box).y;
      if (step < h * 0.6) continue;
      if (step > h * 2.2) break;
      if (Math.abs(l.box.x - lines[i].box.x) > h * 1.5) continue;
      block.push(j);
      last = l;
    }
    if (block.length < 4) continue;
    const multi = block.filter((k) => lines[k].ws.length >= 2).length;
    if (multi * 2 < block.length) continue;
    block.forEach((k) => used.add(k));
    const box = block.slice(1).reduce((r, k) => union(r, lines[k].box), lines[block[0]].box);
    const pad = Math.max(...block.map((k) => lines[k].box.h)) * 0.5;
    out.push({ x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 });
  }
  return out;
}

/**
 * Where a card face splits in two. A pair of hole cards drawn overlapping is
 * one white blob; the right card's left edge is a thin line down the left
 * card from its top edge, plain card on both sides of it. Clients draw it
 * dark or light grey (PokerTH), and some cover the lower half of the pair
 * with a hand-name label, so only a run from the top is asked for. Without
 * one the blob is cut in half.
 */
function splitFanned(b: Bitmap, bl: PixelRect): number {
  const x0 = Math.round(bl.x + bl.w * 0.2);
  const x1 = Math.round(bl.x + bl.w * 0.65);
  const lum = (x: number, y: number): number => {
    const [r, g, bb] = px(b, x, y);
    return 0.299 * r + 0.587 * g + 0.114 * bb;
  };
  // The card's own background: the commonest shade inside the pair.
  const hist = new Array<number>(52).fill(0);
  for (let y = Math.round(bl.y + bl.h * 0.1); y < bl.y + bl.h * 0.9; y += 2) {
    for (let x = x0; x <= x1; x += 2) hist[Math.min(51, Math.floor(lum(x, y) / 5))]++;
  }
  const bg = hist.indexOf(Math.max(...hist)) * 5 + 2.5;
  const plain = (x: number, y: number): boolean => Math.abs(lum(x, y) - bg) <= 18;
  const top = Math.round(bl.y + bl.h * 0.04);
  const bottom = Math.round(bl.y + bl.h);
  let best = -1;
  let bestRun = 0;
  for (let x = x0; x <= x1; x++) {
    let y = top;
    while (y < top + 4 && plain(x, y)) y++; // the rounded corner
    if (plain(x, y)) continue;
    const shade = lum(x, y);
    let run = 0;
    let thin = 0;
    for (; y < bottom; y++) {
      const l = lum(x, y);
      if (Math.abs(l - bg) <= 18 || Math.abs(l - shade) > 20) break;
      run++;
      if (plain(x - 1, y) && plain(x + 1, y)) thin++;
    }
    if (run > bestRun && thin >= run * 0.8) {
      bestRun = run;
      best = x;
    }
  }
  return bestRun >= bl.h * 0.3 ? best : Math.round(bl.x + bl.w / 2);
}

function find(input: DetectInput): Found {
  const { bitmap: bmp } = input;
  const W = bmp.w;
  const H = bmp.h;
  const raw = input.words.filter((w) => w.w > 0 && w.h > 0 && w.x + w.w > 0 && w.y + w.h > 0 && w.x < W && w.y < H);
  const panels = textPanels(raw);
  const inPanel = (w: PixelRect): boolean => panels.some((p) => intersect(p, w) > 0.5 * area(w));
  const visible = raw.filter((w) => !inPanel(w));
  // Card faces first: a rank in a card's corner is not an amount.
  const moneyH = visible.filter((w) => isMoney(clean(w.text))).map((w) => w.h).sort((a, b) => a - b);
  const textRef = moneyH.length ? moneyH[moneyH.length >> 1] : H * 0.02;
  const allBlobs = brightBlobs(bmp, Math.max(150, textRef * textRef * 2)).filter((bl) => !inPanel(bl));
  const inCard = (w: OcrWord): boolean =>
    allBlobs.some((bl) => bl.h > textRef * 2.5 && bl.w / bl.h >= 0.45 && bl.w / bl.h <= 1.9 && intersect(bl, w) > 0.6 * area(w) && w.h < bl.h * 0.35);
  const words = joinFragments(visible.filter((w) => !inCard(w)));
  const used = new Set<OcrWord>();
  const felt = feltColour(bmp);

  // 1. The action bar: the tightest group of at least two different verbs,
  // printed on buttons. Clients lay it out as a row or as a column; the
  // words a seat shows after acting ("Fold" by one seat, "Raise" by another)
  // are far apart and sit on the felt, not on a button.
  const verbs = words
    .filter((w) => isVerb(clean(w.text)))
    .map((w) => {
      // Room to reach the edge of a wide button whose label is off to one side.
      const g = growToPanelInfo(bmp, w, Math.round(Math.max(w.w * 2.5, w.h * 6)), Math.round(w.h * 2));
      return { w, box: g.box, panel: g.panelX && g.panelY };
    });
  const groups: Array<typeof verbs> = [];
  for (const v of verbs) {
    const near = (o: (typeof verbs)[number]): boolean => {
      // One bar, one font: a big "Fold" printed over a seat that folded is
      // not a button beside a speech bubble's "Raise".
      if (Math.min(v.w.h, o.w.h) < Math.max(v.w.h, o.w.h) * 0.65) return false;
      const h = Math.max(v.w.h, o.w.h);
      const gx = Math.max(0, Math.max(v.box.x, o.box.x) - Math.min(v.box.x + v.box.w, o.box.x + o.box.w));
      const gy = Math.max(0, Math.max(v.box.y, o.box.y) - Math.min(v.box.y + v.box.h, o.box.y + o.box.h));
      if (gx <= h * 2.5 && gy <= h * 2.5) return true;
      // Buttons spaced out along one row (247freepoker leaves most of a
      // button's width between them): both on buttons, level, and no further
      // apart than a button is wide.
      const level = Math.abs(centre(v.w).y - centre(o.w).y) < h * 0.8;
      return v.panel && o.panel && level && gy === 0 && gx <= Math.max(v.box.w, o.box.w) * 1.2;
    };
    const hit = groups.filter((g) => g.some(near));
    const merged = [v, ...hit.flat()];
    for (const g of hit) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  const distinct = (g: typeof verbs): number => new Set(g.map((v) => verbId(clean(v.w.text)))).size;
  const rank = (g: typeof verbs): number[] => [distinct(g), g.filter((v) => v.panel).length, Math.max(...g.map((v) => centre(v.w).y))];
  const bar =
    groups
      // Buttons are printed on buttons: a group mostly on the felt is the
      // seats' own action words.
      .filter((g) => distinct(g) >= 2 && g.filter((v) => v.panel).length * 2 >= g.length)
      .sort((a, b) => {
        const ra = rank(a);
        const rb = rank(b);
        return rb[0] - ra[0] || rb[1] - ra[1] || rb[2] - ra[2];
      })[0] ?? null;

  const buttons: Array<{ id: string; box: PixelRect }> = [];
  if (bar) {
    const barWords = bar.map((v) => v.w);
    const barH = Math.max(...barWords.map((w) => w.h));
    const barY = Math.min(...barWords.map((w) => w.y));
    const barBottom = Math.max(...barWords.map((w) => w.y + w.h));
    // Sizing presets sit in a row just above (or level with) the bar.
    const barX0 = Math.min(...bar.map((v) => v.box.x));
    const barX1 = Math.max(...bar.map((v) => v.box.x + v.box.w));
    const presets = words.filter(
      (w) => PRESET_WORD.test(clean(w.text)) && w.y > barY - barH * 5 && w.y < barBottom + barH * 2 && !barWords.includes(w),
    );
    // A button set a little apart from the rest (an All-In above the bar) is
    // still one, if it is printed on a button of its own.
    for (const v of verbs) {
      if (barWords.includes(v.w) || !v.panel) continue;
      const c = centre(v.w);
      if (c.y > barY - barH * 5 && c.y < barBottom + barH * 2 && c.x > barX0 - barH * 6 && c.x < barX1 + barH * 6) barWords.push(v.w);
    }
    const taken = new Set<string>();
    for (const w of [...barWords.sort((a, b) => a.x - b.x || a.y - b.y), ...presets.sort((a, b) => a.y - b.y || a.x - b.x)]) {
      let box: PixelRect = { x: w.x, y: w.y, w: w.w, h: w.h };
      const amount = followingNumber(words, w);
      if (amount) {
        box = union(box, amount);
        used.add(amount);
      }
      let grown = growToPanel(bmp, box, Math.round(Math.max(box.w * 1.2, box.h * 3)), Math.round(box.h * 1.6));
      // A label on two lines ("Raise" over "$80"): the box keeps to the
      // verb's line — the reader reads one line — and the amount under it
      // is set aside so it is not taken for a bet.
      const below = words.find(
        (o) => o !== w && isMoney(clean(o.text)) && o.y >= w.y + w.h * 0.6 && o.y < w.y + w.h * 2.2 && Math.abs(centre(o).x - centre(w).x) < Math.max(o.w, w.w),
      );
      if (below) {
        used.add(below);
        const cut = (w.y + w.h + below.y) / 2;
        if (grown.y + grown.h > cut) grown = { ...grown, h: Math.max(w.h, cut - grown.y) };
      }
      const above = words.find(
        (o) => o !== w && !isVerb(clean(o.text)) && o.y + o.h <= w.y + w.h * 0.4 && o.y + o.h > w.y - w.h * 1.2 && Math.abs(centre(o).x - centre(w).x) < Math.max(o.w, w.w),
      );
      if (above) {
        const cut = (above.y + above.h + w.y) / 2;
        if (grown.y < cut) grown = { ...grown, y: cut, h: grown.y + grown.h - cut };
      }
      if (buttons.some((b) => intersect(b.box, grown) > 0.4 * area(grown))) continue;
      used.add(w);
      let id = verbId(clean(w.text)) || `b${buttons.length + 1}`;
      while (taken.has(id)) id = `${id}-2`;
      taken.add(id);
      buttons.push({ id, box: grown });
    }
  }
  const barTop = buttons.length ? Math.min(...buttons.map((b) => b.box.y)) : H;
  const inBar = (w: OcrWord): boolean => buttons.some((b) => intersect(b.box, w) > 0.5 * area(w));

  // An amount printed after a label of its own ("Game: 2", "Bets: $90",
  // "Hand #12") is a counter, not a stack or a bet.
  const labelled = (m: OcrWord): boolean =>
    words.some((t) => {
      if (t === m || isMoney(clean(t.text))) return false;
      const h = Math.max(t.h, m.h);
      const gap = m.x - (t.x + t.w);
      return Math.abs(centre(t).y - centre(m).y) < h * 0.5 && gap > -2 && gap < h * 1.5 && /[:#]$/.test(t.text.trim());
    });

  // 2. Money on the table: every amount outside the bar.
  const money = words.filter((w) => !used.has(w) && !inBar(w) && isMoney(clean(w.text)));

  // 3. The pot: an amount next to the word "Pot", else the biggest amount
  // printed near the middle of the table.
  let pot: PixelRect | null = null;
  const potWord = words.find((w) => POT_WORD.test(clean(w.text)) && !inBar(w));
  if (potWord) {
    const same = followingNumber(words, potWord);
    const under = same
      ? null
      : (money
          .filter((m) => m.y > potWord.y && m.y < potWord.y + potWord.h * 2.5 && Math.abs(centre(m).x - centre(potWord).x) < potWord.w * 2)
          .sort((a, b) => a.y - b.y)[0] ?? null);
    if (same) {
      pot = union(potWord, same);
      used.add(same);
    } else if (under) {
      // "Pot" as a heading with the amount on the line below ("Total: $120"):
      // the box is that one line, its own label included, never the heading.
      const line = textLines(words).find((l) => l.includes(under)) ?? [under];
      pot = boxOf(line.filter((w) => w.x <= under.x + under.w));
      used.add(under);
    } else pot = { ...potWord };
    used.add(potWord);
  } else {
    const central = money.filter((m) => {
      const c = centre(m);
      return c.x > W * 0.2 && c.x < W * 0.8 && c.y > H * 0.08 && c.y < Math.min(barTop, H * 0.7) && !labelled(m);
    });
    const tallest = central.sort((a, b) => b.h - a.h)[0];
    const others = money.filter((m) => m !== tallest).map((m) => m.h).sort((a, b) => a - b);
    const typical = others.length ? others[others.length >> 1] : 0;
    if (tallest && (others.length === 0 || tallest.h >= typical * 1.25)) {
      pot = { ...tallest };
      used.add(tallest);
    }
  }
  if (pot) {
    // Room for the pot to grow by a few digits either side of where it is centred.
    const padX = Math.max(pot.h * 1.5, pot.w * 0.6);
    pot = { x: Math.max(0, pot.x - padX), y: Math.max(0, pot.y - pot.h * 0.2), w: Math.min(W, pot.w + padX * 2), h: pot.h * 1.4 };
    pot.w = Math.min(pot.w, W - pot.x);
  }

  // 4. Seats: an amount with a word (a name, "You") right above or below it
  // is a stack; amounts without one are bets in front of a seat.
  // A seat's last action printed by its stack ("Fold", read as "aFold" over
  // the felt) is not a name: without this the bet under it became a seat.
  const actionLike = (t: string): boolean => /^.?(fold|check|call|raise|bet|all-?in)s?.?$/i.test(clean(t));
  const textWords = words.filter(
    (w) => !used.has(w) && !inBar(w) && !isMoney(clean(w.text)) && !DEALER_WORD.test(clean(w.text)) && !actionLike(w.text),
  );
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
  const lines = textLines(words);
  const lineOf = (w: OcrWord): OcrWord[] => lines.find((l) => l.includes(w)) ?? [w];
  // Most tables print a currency sign on every stack. Where they do, a bare
  // number ("2" of "Hand: 2", a seat number) is not one.
  const signed = (t: string): boolean => /^[$€£¥₹]/.test(clean(t));
  // "Raise $84" in a seat's speech bubble: an amount straight after an action
  // word is what that seat did, never its stack.
  const afterVerb = (m: OcrWord): boolean =>
    words.some((t) => {
      if (t === m || !actionLike(t.text)) return false;
      const h = Math.max(t.h, m.h);
      const gap = m.x - (t.x + t.w);
      return Math.abs(centre(t).y - centre(m).y) < h * 0.5 && gap > -2 && gap < h * 1.5;
    });
  const money2 = money.filter((m) => !used.has(m) && !labelled(m) && !afterVerb(m));
  const wantSign = money2.filter((m) => signed(m.text)).length >= 2;
  // Every seat prints its stack in the same font: an amount far bigger or
  // smaller than the typical one is a logo, a banner or a pot, not a stack.
  const loose = money2.filter((m) => centre(m).y < barTop && (!wantSign || signed(m.text)));
  const hs = loose.map((m) => m.h).sort((a, b) => a - b);
  const typicalH = hs.length ? hs[hs.length >> 1] : 0;
  const candidates = loose.filter((m) => m.h <= typicalH * 1.6 && m.h >= typicalH * 0.6);
  let stackWords = candidates.filter((m) => partnerOf(m));
  if (stackWords.length < 2) stackWords = candidates;
  const seats: SeatFound[] = [];
  for (const m of stackWords) {
    if (seats.some((s) => intersect(s.stack, m) > 0.3 * area(m))) continue;
    const name = partnerOf(m);
    const grown = growToPanel(bmp, m, Math.round(Math.max(m.w * 0.9, m.h * 2.5)), Math.round(m.h * 0.5));
    // Never narrower than the amount with room for three more digits.
    const minW = m.w + m.h * 1.8;
    const stack = grown.w >= minW ? grown : { x: Math.max(0, centre(m).x - minW / 2), y: grown.y, w: Math.min(minW, W), h: grown.h };
    const nameLine = name ? lineOf(name) : [];
    const nameText = nameLine.map((w) => w.text).join(' ').trim();
    const hero =
      !!name &&
      (HERO_WORDS.test(clean(name.text)) ||
        (!!input.heroName && (clean(name.text).toLowerCase() === input.heroName.toLowerCase() || nameText.toLowerCase() === input.heroName.toLowerCase())));
    let nameBox: PixelRect | null = null;
    if (nameLine.length) {
      const nb = boxOf(nameLine);
      nameBox = growToPanel(bmp, nb, Math.round(Math.max(nb.w * 1.5, nb.h * 5)), Math.round(nb.h * 0.3));
      // Never into the stack's line.
      if (intersect(nameBox, stack) > 0) {
        if (nb.y < stack.y) nameBox = { ...nameBox, h: Math.max(nb.h, stack.y - nameBox.y) };
        else {
          const y = stack.y + stack.h;
          nameBox = { ...nameBox, y, h: Math.max(nb.h, nameBox.y + nameBox.h - y) };
        }
      }
    }
    seats.push({ stack, stackWord: m, name, nameBox, hero, empty: false });
    used.add(m);
  }
  // An empty seat shows a "Sit" / "Empty" plate instead of an amount.
  for (const w of words) {
    if (used.has(w) || inBar(w) || !EMPTY_SEAT_WORD.test(clean(w.text))) continue;
    if (seats.some((s) => Math.hypot(centre(s.stack).x - centre(w).x, centre(s.stack).y - centre(w).y) < w.h * 3)) continue;
    const g = growToPanel(bmp, w, Math.round(w.w), Math.round(w.h * 0.5));
    seats.push({ stack: g, stackWord: w, name: null, nameBox: null, hero: false, empty: true });
  }

  // A stack whose name was not read (OCR skips a word now and then): an
  // amount in the stacks' print that is no seat's bet — nowhere between a
  // seat and the middle — and clear of every seat found.
  if (seats.length >= 2) {
    const mid = pot ? centre(pot) : { x: W / 2, y: H / 2 };
    for (const m of candidates) {
      if (used.has(m) || seats.some((s) => Math.hypot(centre(s.stack).x - centre(m).x, centre(s.stack).y - centre(m).y) < m.h * 4)) continue;
      const inward = seats.some((s) => {
        const c = centre(s.stack);
        const d = Math.hypot(c.x - centre(m).x, c.y - centre(m).y);
        return d < Math.max(W, H) * 0.28 && Math.hypot(centre(m).x - mid.x, centre(m).y - mid.y) < Math.hypot(c.x - mid.x, c.y - mid.y);
      });
      if (inward) continue;
      const grown = growToPanel(bmp, m, Math.round(Math.max(m.w * 0.9, m.h * 2.5)), Math.round(m.h * 0.5));
      const minW = m.w + m.h * 1.8;
      const stack = grown.w >= minW ? grown : { x: Math.max(0, centre(m).x - minW / 2), y: grown.y, w: Math.min(minW, W), h: grown.h };
      seats.push({ stack, stackWord: m, name: null, nameBox: null, hero: false, empty: false });
      used.add(m);
    }
  }

  // 5. Bets: the leftover amounts, each owned by its nearest seat.
  const bets = new Map<number, PixelRect>();
  for (const m of money2) {
    if (used.has(m) || centre(m).y >= barTop || (wantSign && !signed(m.text))) continue;
    let bestSeat = -1;
    let bestD = Infinity;
    seats.forEach((s, i) => {
      const d = Math.hypot(centre(s.stack).x - centre(m).x, centre(s.stack).y - centre(m).y);
      if (d < bestD) {
        bestD = d;
        bestSeat = i;
      }
    });
    // A bet sits between its seat and the middle of the table, in the table's own small print.
    const mid = pot ? centre(pot) : { x: W / 2, y: H / 2 };
    const seatC = bestSeat >= 0 ? centre(seats[bestSeat].stack) : mid;
    const towardMiddle = Math.hypot(centre(m).x - mid.x, centre(m).y - mid.y) < Math.hypot(seatC.x - mid.x, seatC.y - mid.y);
    const stackH = bestSeat >= 0 ? seats[bestSeat].stackWord.h : m.h;
    if (bestSeat >= 0 && bestD < Math.max(W, H) * 0.28 && towardMiddle && m.h <= stackH * 1.6 && !bets.has(bestSeat)) {
      const padX = Math.max(m.h * 2, m.w * 0.75);
      bets.set(bestSeat, { x: Math.max(0, m.x - padX), y: Math.max(0, m.y - m.h * 0.2), w: m.w + padX * 2, h: m.h * 1.4 });
      used.add(m);
    }
  }

  // 6. Cards, from pixels.
  const ref = seats.length ? seats.map((s) => s.stack.h).sort((a, b) => a - b)[seats.length >> 1] : H * 0.03;
  const blobs = allBlobs.filter((bl) => {
    if (bl.h < ref * 1.6 || bl.h > H * 0.4) return false;
    if (bl.n / area(bl) < 0.35) return false;
    const aspect = bl.w / bl.h;
    if (aspect < 0.45 || aspect > 1.9) return false;
    // A white speech bubble or a text plate holds a word; a card face holds a rank too small to OCR.
    return !words.some((w) => intersect(w, bl) > 0.5 * area(w) && w.h > bl.h * 0.3);
  });

  let heroIdx = seats.findIndex((s) => s.hero);
  if (heroIdx < 0 && seats.length) {
    // No "You" plate: the seat nearest the bottom middle, where clients put you.
    let best = Infinity;
    seats.forEach((s, i) => {
      const c = centre(s.stack);
      const d = Math.abs(c.x - W / 2) / W + (1 - c.y / H) * 1.5;
      if (d < best) {
        best = d;
        heroIdx = i;
      }
    });
  }
  const heroStack = heroIdx >= 0 ? seats[heroIdx].stack : null;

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
    if (bl.w / bl.h > 0.8) {
      // A fanned or overlapping pair: one blob, two cards side by side (one
      // card on its own is about 0.7 as wide as it is tall).
      const cut = splitFanned(bmp, bl);
      heroCards.push({ x: bl.x, y: bl.y, w: cut - bl.x, h: bl.h }, { x: cut, y: bl.y, w: bl.x + bl.w - cut, h: bl.h });
    }
  }

  const boardBlobs = blobs
    .filter((bl) => !heroBlobs.includes(bl) && bl.w / bl.h <= 0.9 && (!cardH || Math.abs(bl.h - cardH) < cardH * 0.25))
    .sort((a, b) => a.x - b.x);
  // The board is the longest run of same-height cards on one line.
  let boardRun: Blob[] = [];
  for (const bl of boardBlobs) {
    const run = boardBlobs.filter((o) => Math.abs(centre(o).y - centre(bl).y) < bl.h * 0.25 && Math.abs(o.h - bl.h) < bl.h * 0.15);
    if (run.length > boardRun.length) boardRun = run;
  }
  boardRun.sort((a, b) => a.x - b.x);

  const dealerWords = words.filter((w) => DEALER_WORD.test(clean(w.text)) && !inBar(w));
  return {
    bitmap: bmp,
    raw,
    words,
    felt,
    buttons,
    pot,
    seats,
    bets,
    heroIdx,
    heroCards,
    boardRun: boardRun.length >= 3 ? boardRun.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h })) : [],
    cardH,
    dealerWords,
    panels,
  };
}

// ── Several screenshots ───────────────────────────────────────────────────

export interface DetectFrame {
  bitmap: Bitmap;
  words: OcrWord[];
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : 0;
}

function medianBox(rs: PixelRect[]): PixelRect {
  const x0 = median(rs.map((r) => r.x));
  const y0 = median(rs.map((r) => r.y));
  const x1 = median(rs.map((r) => r.x + r.w));
  const y1 = median(rs.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Group boxes that are the same place on different screenshots. */
function clusterBoxes<T>(items: T[], box: (t: T) => PixelRect, same: (a: PixelRect, b: PixelRect) => boolean): T[][] {
  const groups: T[][] = [];
  for (const it of items) {
    const g = groups.find((gr) => same(box(gr[0]), box(it)));
    if (g) g.push(it);
    else groups.push([it]);
  }
  return groups;
}

const sameLine = (a: PixelRect, b: PixelRect): boolean =>
  Math.abs(centre(a).y - centre(b).y) < Math.max(a.h, b.h) * 0.8 && Math.abs(centre(a).x - centre(b).x) < Math.max(a.w, b.w) * 0.6;

const sameBox = (a: PixelRect, b: PixelRect): boolean => intersect(a, b) > 0.5 * Math.min(area(a), area(b));

/**
 * The dealer chip, found by watching it move. On a client whose chip has no
 * readable "D" it is still the one round, mostly white token that sits by a
 * different seat from one hand to the next, at most once per screenshot and
 * looking the same wherever it is. Returns its box per seat it was seen at.
 */
function movingChip(found: Found[], seats: PixelRect[], textH: number): Map<number, PixelRect[]> {
  const out = new Map<number, PixelRect[]>();
  if (found.length < 3 || seats.length < 2) return out;
  type Cand = { f: number; box: PixelRect; seat: number; sig: number[] };
  const cands: Cand[] = [];
  found.forEach((fd, f) => {
    const b = fd.bitmap;
    for (const bl of brightBlobs(b, Math.max(40, textH * textH))) {
      const s = Math.max(bl.w, bl.h);
      if (s < textH * 1.5 || s > textH * 4.5) continue;
      if (bl.w / bl.h < 0.75 || bl.w / bl.h > 1.33) continue;
      const fill = bl.n / area(bl);
      // A disc covers π/4 of its box; a card or a plate nearly all of it.
      if (fill < 0.55 || fill > 0.9) continue;
      if (fd.panels.some((p) => intersect(p, bl) > 0)) continue;
      if (fd.raw.some((w) => intersect(w, bl) > 0.5 * area(w) && w.h > bl.h * 0.45)) continue;
      let seat = -1;
      let bestD = Infinity;
      seats.forEach((st, i) => {
        const d = Math.hypot(centre(st).x - centre(bl).x, centre(st).y - centre(bl).y);
        if (d < bestD) {
          bestD = d;
          seat = i;
        }
      });
      if (seat < 0 || bestD > Math.max(seats[seat].w * 2.5, textH * 10)) continue;
      // An 8x8 thumbnail of its brightness, to tell the same token from another.
      const sig: number[] = [];
      for (let gy = 0; gy < 8; gy++) {
        for (let gx = 0; gx < 8; gx++) {
          const [r, g, bb] = px(b, Math.min(b.w - 1, Math.round(bl.x + ((gx + 0.5) * bl.w) / 8)), Math.min(b.h - 1, Math.round(bl.y + ((gy + 0.5) * bl.h) / 8)));
          sig.push(0.299 * r + 0.587 * g + 0.114 * bb);
        }
      }
      cands.push({ f, box: { x: bl.x, y: bl.y, w: bl.w, h: bl.h }, seat, sig });
    }
  });
  const alike = (a: number[], b: number[]): boolean => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length < 28;
  const groups: Cand[][] = [];
  for (const c of cands) {
    const g = groups.find((gr) => alike(gr[0].sig, c.sig) && Math.abs(gr[0].box.w - c.box.w) < textH);
    if (g) g.push(c);
    else groups.push([c]);
  }
  const ok = groups.filter((g) => {
    const perFrame = new Map<number, number>();
    for (const c of g) perFrame.set(c.f, (perFrame.get(c.f) ?? 0) + 1);
    const seatsSeen = new Set(g.map((c) => c.seat));
    // The token stays put within a hand: each seat it visits shows it in one spot.
    const steady = [...seatsSeen].every((s) => {
      const at = g.filter((c) => c.seat === s).map((c) => c.box);
      const m = medianBox(at);
      return at.filter((r) => sameBox(r, m)).length * 2 >= at.length;
    });
    return seatsSeen.size >= 2 && [...perFrame.values()].every((n) => n === 1) && perFrame.size * 2 >= found.length && steady;
  });
  if (ok.length !== 1) return out;
  for (const c of ok[0]) out.set(c.seat, [...(out.get(c.seat) ?? []), c.box]);
  return out;
}

interface Merged {
  W: number;
  H: number;
  frames: Found[];
  buttons: Array<{ id: string; box: PixelRect }>;
  pot: PixelRect | null;
  seats: Array<SeatFound & { seen: number; bet: PixelRect | null; members: Array<{ f: number; i: number }> }>;
  heroIdx: number;
  heroGuessed: boolean;
  heroCards: PixelRect[];
  board: PixelRect[];
  boardSeen: number[];
  cardH: number;
  dealer: Map<number, PixelRect[]>;
}

function merge(found: Found[]): Merged {
  const n = found.length;
  const W = found[0].bitmap.w;
  const H = found[0].bitmap.h;
  // A seat must show in a fair share of the screenshots: a one-off amount
  // (a win banner, a side-pot label) does not make a seat.
  const need = n <= 2 ? 1 : Math.max(2, Math.ceil(n * 0.3));
  const all = found.flatMap((fd, f) => fd.seats.map((s, i) => ({ f, i, s })));
  // A name over or under an amount, seen on two screenshots, is a seat even
  // when OCR missed it on the rest (a plate under a "Fold" banner reads
  // now and then). A bare amount has to show on a fair share of them.
  const clustered = clusterBoxes(all, (m) => m.s.stack, sameLine);
  const framesOf = (g: typeof all): number => new Set(g.map((m) => m.f)).size;
  const strong = clustered.filter((g) => framesOf(g) >= need);
  // Seats stand a seat apart. Of two candidates closer than 0.6 of the usual
  // gap between seats, the one seen on more screenshots is the seat; the
  // other is that seat's own bet or a second line of its plate (a 10-handed
  // PokerTH game, live 2026-12-02: a bet under one plate and a line above it,
  // read as seats on 2-3 of 34 screenshots, pushed a real seat out at the
  // 10-seat cap; in a 10-screenshot sample the plate line passed the 30% bar).
  const at = (g: typeof all): { x: number; y: number } => centre(medianBox(g.map((m) => m.s.stack)));
  const gaps = strong
    .map((g, i) => Math.min(...strong.filter((_, j) => j !== i).map((o) => Math.hypot(at(g).x - at(o).x, at(g).y - at(o).y))))
    .filter(Number.isFinite);
  const clear = gaps.length ? median(gaps) * 0.6 : 0;
  const qualifies = (g: typeof all): boolean => {
    if (framesOf(g) >= need) return true;
    const named = new Set(g.filter((m) => m.s.name).map((m) => m.f)).size;
    return named >= 2 && named * 2 >= framesOf(g);
  };
  const groups: typeof clustered = [];
  for (const g of clustered.filter(qualifies).sort((p, q) => framesOf(q) - framesOf(p))) {
    const c = at(g);
    if (groups.every((o) => Math.hypot(c.x - at(o).x, c.y - at(o).y) >= clear)) groups.push(g);
  }
  const seats: Merged['seats'] = groups.map((g) => {
    const stacks = g.map((m) => m.s.stack);
    let stack = medianBox(stacks);
    const widest = g.reduce((a, m) => (m.s.stackWord.w > a.s.stackWord.w ? m : a), g[0]);
    const minW = widest.s.stackWord.w + widest.s.stackWord.h * 1.8;
    if (stack.w < minW) stack = { ...stack, x: Math.max(0, centre(stack).x - minW / 2), w: minW };
    const named = g.filter((m) => m.s.nameBox);
    const heroVotes = g.filter((m) => m.s.hero).length;
    return {
      stack,
      stackWord: widest.s.stackWord,
      name: named[0]?.s.name ?? null,
      nameBox: named.length ? medianBox(named.map((m) => m.s.nameBox!)) : null,
      hero: heroVotes > 0,
      empty: g.every((m) => m.s.empty),
      seen: new Set(g.map((m) => m.f)).size,
      bet: null as PixelRect | null,
      members: g.map((m) => ({ f: m.f, i: m.i })),
    };
  });

  // Bets. On a screenshot where a seat's stack was not read, its bet is
  // claimed by the next seat over; each spot a bet was printed in goes to
  // the seat that claimed it most often, and each seat keeps its commonest spot.
  const claims: Array<{ seat: number; box: PixelRect }> = [];
  seats.forEach((st, k) => {
    for (const mm of st.members) {
      const b = found[mm.f].bets.get(mm.i);
      if (b) claims.push({ seat: k, box: b });
    }
  });
  const spots = clusterBoxes(claims, (c) => c.box, sameLine);
  const bySeat = new Map<number, Array<typeof claims>>();
  for (const spot of spots) {
    const votes = new Map<number, number>();
    for (const c of spot) votes.set(c.seat, (votes.get(c.seat) ?? 0) + 1);
    const owner = [...votes].sort((a, b) => b[1] - a[1])[0][0];
    bySeat.set(owner, [...(bySeat.get(owner) ?? []), spot.filter((c) => c.seat === owner)]);
  }
  for (const [k, list] of bySeat) {
    const spot = list.sort((a, b) => b.length - a.length)[0];
    // One sighting in a long watch is not enough to place a bet box.
    if (spot.length < 2 && n >= 4) continue;
    const bets = spot.map((c) => c.box);
    const c = { x: median(bets.map((b) => centre(b).x)), y: median(bets.map((b) => centre(b).y)) };
    const w = Math.max(...bets.map((b) => b.w));
    const h = median(bets.map((b) => b.h));
    seats[k].bet = { x: Math.max(0, c.x - w / 2), y: Math.max(0, c.y - h / 2), w, h };
  }

  let heroIdx = seats.findIndex((s) => s.hero);
  const heroGuessed = heroIdx < 0;
  if (heroIdx < 0 && seats.length) {
    let best = Infinity;
    seats.forEach((s, i) => {
      const c = centre(s.stack);
      const d = Math.abs(c.x - W / 2) / W + (1 - c.y / H) * 1.5;
      if (d < best) {
        best = d;
        heroIdx = i;
      }
    });
  }

  // Buttons: every label seen on any screenshot, each in the spot it was seen
  // in most. "Check" and "Call" can share a button and still be printed at
  // different heights, so they stay two boxes.
  const btns = found.flatMap((fd) => fd.buttons);
  const byId = new Map<string, PixelRect[]>();
  for (const b of btns) byId.set(b.id.replace(/(-2)+$/, ''), [...(byId.get(b.id.replace(/(-2)+$/, '')) ?? []), b.box]);
  let buttons: Merged['buttons'] = [];
  for (const [id, boxes] of byId) {
    const best = clusterBoxes(boxes, (r) => r, sameBox).sort((a, b) => b.length - a.length)[0];
    buttons.push({ id, box: medianBox(best) });
  }
  // A "bar" seen once, far from where the bar was every other time, was a
  // seat's action words read as buttons: keep the buttons near the main bar.
  if (buttons.length > 1) {
    const counts = buttons.map((b) => btns.filter((o) => sameBox(o.box, b.box)).length);
    const top = buttons[counts.indexOf(Math.max(...counts))].box;
    // The main bar: every frame's bar that holds the button seen most.
    let region: PixelRect | null = null;
    for (const fd of found) {
      if (!fd.buttons.length || !fd.buttons.some((b) => sameBox(b.box, top))) continue;
      const bar = fd.buttons.slice(1).reduce((r, b) => union(r, b.box), fd.buttons[0].box);
      region = region ? union(region, bar) : bar;
    }
    const R = region ?? top;
    const gap = (r: PixelRect): number =>
      Math.hypot(Math.max(0, R.x - (r.x + r.w), r.x - (R.x + R.w)), Math.max(0, R.y - (r.y + r.h), r.y - (R.y + R.h)));
    buttons = buttons.filter((b) => gap(b.box) < top.h * 4);
  }

  const pots = found.map((fd) => fd.pot).filter((p): p is PixelRect => !!p);
  const pot = pots.length ? medianBox(clusterBoxes(pots, (r) => r, sameBox).sort((a, b) => b.length - a.length)[0]) : null;

  // Hole cards: the pair seen most, in its usual spot. On a client that
  // prints your last action across your cards ("Call" over the right card),
  // the boxes stop above it, or the word would be part of every card.
  const pairs = found.filter((fd) => fd.heroCards.length === 2).map((fd) => fd.heroCards);
  let heroCards: PixelRect[] = [];
  if (pairs.length) {
    const g = clusterBoxes(pairs, (p) => union(p[0], p[1]), sameBox).sort((a, b) => b.length - a.length)[0];
    heroCards = [medianBox(g.map((p) => p[0])), medianBox(g.map((p) => p[1]))];
    let cut = Infinity;
    for (const fd of found) {
      for (const w of fd.raw) {
        if (!isVerb(clean(w.text)) && !/^(check|bet|call|raise|fold|all)/i.test(clean(w.text))) continue;
        for (const c of heroCards) {
          if (intersect(c, w) > 0.4 * area(w) && w.y > c.y + c.h * 0.45) cut = Math.min(cut, w.y - 2);
        }
      }
    }
    if (Number.isFinite(cut)) heroCards = heroCards.map((c) => ({ ...c, h: Math.max(c.h * 0.5, cut - c.y) }));
  }

  // The board: each slot where a card was ever seen, the rest spaced out from them.
  const seenCards = found.flatMap((fd) => fd.boardRun);
  const slots = clusterBoxes(seenCards, (r) => r, sameBox)
    .map((g) => medianBox(g))
    .sort((a, b) => a.x - b.x);
  const board: PixelRect[] = [];
  const boardSeen: number[] = [];
  if (slots.length >= 3) {
    const lineY = median(slots.map((s) => centre(s).y));
    const row = slots.filter((s) => Math.abs(centre(s).y - lineY) < s.h * 0.25);
    if (row.length >= 3) {
      const steps = row.slice(1).map((s, i) => s.x - row[i].x).sort((a, b) => a - b);
      const step = steps[0] > 0 ? median(steps.filter((s) => s < steps[0] * 1.5)) : median(steps);
      const w = Math.round(median(row.map((s) => s.w)));
      const h = Math.round(median(row.map((s) => s.h)));
      const y = Math.round(median(row.map((s) => s.y)));
      const x0 = row[0].x;
      for (let k = 0; k < 5; k++) {
        const x = Math.round(x0 + k * step);
        board.push({ x, y, w, h });
        if (row.some((s) => Math.abs(s.x - x) < step * 0.3)) boardSeen.push(k);
      }
    }
  }

  const cardH = median(found.map((fd) => fd.cardH).filter((h) => h > 0));

  // The dealer chip: a "D" by a seat where one was read, and the chip
  // watched moving where it was not.
  const dealer = new Map<number, PixelRect[]>();
  found.forEach((fd) => {
    for (const d of fd.dealerWords) {
      let best = -1;
      let bestD = Infinity;
      seats.forEach((s, i) => {
        const dist = Math.hypot(centre(s.stack).x - centre(d).x, centre(s.stack).y - centre(d).y);
        if (dist < Math.max(s.stack.w * 1.6, s.stack.h * 6) && dist < bestD) {
          bestD = dist;
          best = i;
        }
      });
      if (best < 0) continue;
      const size = Math.max(d.w, d.h) * 2.2;
      dealer.set(best, [...(dealer.get(best) ?? []), { x: centre(d).x - size / 2, y: centre(d).y - size / 2, w: size, h: size }]);
    }
  });
  if (!dealer.size) {
    const textH = median(seats.map((s) => s.stackWord.h));
    for (const [k, v] of movingChip(found, seats.map((s) => s.stack), textH)) dealer.set(k, v);
  }

  return { W, H, frames: found, buttons, pot, seats, heroIdx, heroGuessed, heroCards, board, boardSeen, cardH, dealer };
}

/**
 * Copy a box found at some seats to the seats it was not seen at. Seats on a
 * table share one plate design, turned to face the middle: the offset from
 * the stack is taken from the nearest seat that showed the box, flipped top
 * to bottom across the table and side to side across its middle when the
 * seat is on the other half.
 */
function fromNeighbour(
  seat: PixelRect,
  known: Array<{ stack: PixelRect; box: PixelRect }>,
  mid: { x: number; y: number },
  W: number,
): PixelRect | null {
  if (!known.length) return null;
  const c = centre(seat);
  const side = (p: { x: number; y: number }): number => (Math.abs(p.x - mid.x) < W * 0.08 ? 0 : Math.sign(p.x - mid.x));
  const half = (p: { x: number; y: number }): number => Math.sign(p.y - mid.y) || 1;
  // Same half and side first, then same half, then anything.
  const score = (k: { stack: PixelRect }): number => {
    const kc = centre(k.stack);
    return (half(kc) === half(c) ? 0 : 2) + (side(kc) === side(c) ? 0 : 1) + Math.hypot(kc.x - c.x, kc.y - c.y) / (W * 10);
  };
  const ref = [...known].sort((a, b) => score(a) - score(b))[0];
  const rc = centre(ref.stack);
  const off = { x: centre(ref.box).x - rc.x, y: centre(ref.box).y - rc.y };
  // Whether the table mirrors its plates is learned where the box was seen
  // on both sides (247freepoker keeps the dealer chip on the right of every
  // plate; most clients turn it toward the middle). Unseen, assume mirrored.
  const offs = known.map((k) => ({ c: centre(k.stack), o: { x: centre(k.box).x - centre(k.stack).x, y: centre(k.box).y - centre(k.stack).y }, h: k.box.h, w: k.box.w }));
  const vote = (differ: (a: (typeof offs)[number], b: (typeof offs)[number]) => boolean | null): boolean | null => {
    let yes = 0;
    let no = 0;
    for (let i = 0; i < offs.length; i++) {
      for (let j = i + 1; j < offs.length; j++) {
        const v = differ(offs[i], offs[j]);
        if (v === true) yes++;
        else if (v === false) no++;
      }
    }
    return yes + no === 0 ? null : yes > no;
  };
  const mirrorsX = vote((a, b) =>
    side(a.c) !== 0 && side(b.c) !== 0 && side(a.c) !== side(b.c) && Math.abs(a.o.x) > a.w * 0.5 && Math.abs(b.o.x) > b.w * 0.5
      ? Math.sign(a.o.x) !== Math.sign(b.o.x)
      : null,
  );
  const mirrorsY = vote((a, b) =>
    half(a.c) !== half(b.c) && Math.abs(a.o.y) > a.h * 0.5 && Math.abs(b.o.y) > b.h * 0.5 ? Math.sign(a.o.y) !== Math.sign(b.o.y) : null,
  );
  const flipY = half(rc) !== half(c) && (mirrorsY ?? Math.abs(off.y) > ref.box.h);
  const flipX = side(rc) !== 0 && side(c) !== 0 && side(rc) !== side(c) && (mirrorsX ?? true);
  const ox = flipX ? -off.x : off.x;
  const oy = flipY ? -off.y : off.y;
  return { x: c.x + ox - ref.box.w / 2, y: c.y + oy - ref.box.h / 2, w: ref.box.w, h: ref.box.h };
}

function assemble(m: Merged, input: { title?: string }): DetectResult {
  const { W, H } = m;
  const notes: string[] = [];
  const guessed: string[] = [];
  const flags: FlagTeach[] = [];
  const last = m.frames[m.frames.length - 1];
  const bmp = last.bitmap;
  const felt = last.felt;
  const many = m.frames.length > 1;

  if (m.buttons.length) notes.push(`Action buttons: ${m.buttons.map((b) => b.id).join(', ')}.`);
  else notes.push(many ? 'No action buttons seen — keep watching until it is your turn (Fold / Check / Call / Raise showing).' : 'No action buttons found — take the screenshot while it is your turn (Fold / Check / Call / Raise showing).');
  notes.push(m.pot ? 'Pot found.' : 'No pot found — draw the pot box by hand (it is usually only printed once there is a bet).');
  if (m.heroGuessed && m.heroIdx >= 0) notes.push('Your seat was taken to be the one at the bottom middle — check it.');
  notes.push(m.heroCards.length === 2 ? 'Your two cards found.' : many ? 'Your hole cards were never seen — keep watching while you are dealt in.' : 'Your hole cards were not found — take the screenshot while you hold cards.');
  if (m.board.length) {
    for (let k = 0; k < 5; k++) if (!m.boardSeen.includes(k)) guessed.push(`board${k + 1}`);
    notes.push(m.boardSeen.length === 5 ? 'Board found.' : `Board found from ${m.boardSeen.length} cards; the other slots are spaced out from those.`);
  } else {
    notes.push(many ? 'No flop seen — keep watching until a board is dealt.' : 'No board on the screenshot — run detection again after a flop to place the board.');
  }

  // Order the seats around the table, starting from you, clockwise.
  const cx = m.board.length ? centre(union(m.board[0], m.board[4])).x : m.pot ? centre(m.pot).x : W / 2;
  const cy = m.board.length ? centre(m.board[0]).y : m.pot ? centre(m.pot).y + H * 0.1 : H / 2;
  const mid = { x: cx, y: cy };
  const angle = (s: { stack: PixelRect }): number => Math.atan2(centre(s.stack).y - cy, centre(s.stack).x - cx);
  const heroSeat = m.heroIdx >= 0 ? m.seats[m.heroIdx] : null;
  const base = heroSeat ? angle(heroSeat) : Math.PI / 2;
  const norm = (t: number): number => (t - base + Math.PI * 4) % (Math.PI * 2);
  const ordered = [...m.seats].sort((a, b) => norm(angle(a)) - norm(angle(b)));

  const seats: VisionSeat[] = ordered.map((s) => ({
    stack: frac(s.stack, W, H),
    ...(s.nameBox ? { name: frac(s.nameBox, W, H) } : {}),
    ...(s.bet ? { bet: frac(s.bet, W, H) } : {}),
  }));

  // Bets and names at seats that never showed one, copied from seats that did.
  const knownBets = ordered.filter((s) => s.bet).map((s) => ({ stack: s.stack, box: s.bet! }));
  const knownNames = ordered.filter((s) => s.nameBox).map((s) => ({ stack: s.stack, box: s.nameBox! }));
  ordered.forEach((s, i) => {
    if (s.empty) return;
    if (!s.bet && knownBets.length) {
      const b = fromNeighbour(s.stack, knownBets, mid, W);
      if (b) {
        const r = clampPx(b, W, H);
        if (r.w > 2 && r.h > 2) {
          seats[i].bet = frac(r, W, H);
          guessed.push(`seat${i + 1}.bet`);
        }
      }
    }
    if (!s.nameBox && knownNames.length >= 2) {
      const b = fromNeighbour(s.stack, knownNames, mid, W);
      if (b) {
        const r = clampPx(b, W, H);
        if (r.w > 2 && r.h > 2) {
          seats[i].name = frac(r, W, H);
          guessed.push(`seat${i + 1}.name`);
        }
      }
    }
  });

  // The dealer chip: seats where it was seen keep that box; the others get
  // the box copied from the nearest seat where it was.
  const seen = new Map<number, PixelRect>();
  for (const [k, boxes] of m.dealer) seen.set(ordered.indexOf(m.seats[k]), medianBox(boxes));
  // Where the chip is on the last screenshot, for teaching on/off from it.
  let chipNow = -1;
  for (const [k, boxes] of m.dealer) {
    const box = medianBox(boxes);
    if (nonFeltShare(bmp, box, felt) > 0.5 && boxes.length) {
      const lastHas = last.dealerWords.some((d) => intersect(d, box) > 0) || brightShare(bmp, box) > 0.4;
      if (lastHas) chipNow = ordered.indexOf(m.seats[k]);
    }
  }
  if (seen.size) {
    const known = [...seen].map(([i, box]) => ({ stack: ordered[i].stack, box }));
    ordered.forEach((s, i) => {
      let box = seen.get(i) ?? fromNeighbour(s.stack, known, mid, W);
      if (!box) return;
      if (!seen.has(i)) guessed.push(`seat${i + 1}.dealer`);
      box = clampPx(box, W, H);
      if (box.w > 2 && box.h > 2) {
        seats[i].dealer = frac(box, W, H);
        if (chipNow >= 0) flags.push({ regionId: `seat${i + 1}.dealer`, label: i === chipNow ? 'on' : 'off' });
      }
    });
    notes.push(
      seen.size >= ordered.length
        ? 'Dealer chip seen at every seat.'
        : `Dealer chip seen at ${seen.size} seat(s); the other seats’ chip spots are copied from those until the button reaches them.`,
    );
  } else {
    notes.push(
      many
        ? 'No dealer chip seen — keep watching for a few hands, or draw one seat’s dealer box by hand.'
        : 'No dealer chip found — positions need it. Draw one seat’s dealer box by hand, or run detection again on another hand.',
    );
  }

  // Each opponent's face-down cards: the non-felt block just above the
  // stack plate, or below it on clients that draw them there. Looked for on
  // every screenshot; the spot found most often wins.
  const cardBack = m.cardH || median(ordered.map((s) => s.stack.h)) * 4;
  const ref = median(ordered.map((s) => s.stack.h));
  const allButtons = m.buttons.map((b) => b.box);
  ordered.forEach((s, i) => {
    if (s === heroSeat || s.empty) return;
    const st = s.stack;
    const exclude = [st, ...(s.nameBox ? [s.nameBox] : []), ...(s.bet ? [s.bet] : []), ...allButtons];
    const above: PixelRect = {
      x: centre(st).x - Math.max(st.w, cardBack) * 1.1,
      y: st.y - cardBack * 1.4,
      w: Math.max(st.w, cardBack) * 2.2,
      h: cardBack * 1.4 + st.h * 0.5,
    };
    const below: PixelRect = { ...above, y: st.y + st.h * 0.5 };
    const finds: PixelRect[] = [];
    for (const fd of m.frames) {
      const box = nonFeltBox(fd.bitmap, above, fd.felt, exclude) ?? nonFeltBox(fd.bitmap, below, fd.felt, exclude);
      if (box && box.h >= ref * 1.2) finds.push(box);
    }
    if (!finds.length) return;
    const box = medianBox(clusterBoxes(finds, (r) => r, sameBox).sort((a, b) => b.length - a.length)[0]);
    // The middle of the block: robust to the cards shifting a few pixels.
    const inner = clampPx({ x: box.x + box.w * 0.2, y: box.y + box.h * 0.15, w: box.w * 0.6, h: box.h * 0.5 }, W, H);
    seats[i].cards = frac(inner, W, H);
    flags.push({ regionId: `seat${i + 1}.cards`, label: nonFeltShare(bmp, inner, felt) > 0.5 ? 'on' : 'off' });
  });

  // A seat that had already folded on every screenshot shows no cards to
  // find. Its box goes where a seat that does show cards has them. With no
  // card-sized block there it is taught "off" — unless something big is in
  // the box, in which case it is left for the reader to learn.
  const withCards = ordered
    .map((s, i) => ({ s, i, c: seats[i].cards }))
    .filter((x): x is { s: (typeof ordered)[number]; i: number; c: Rect } => !!x.c && !guessed.includes(`seat${x.i + 1}.cards`));
  if (withCards.length) {
    const known = withCards.map((x) => ({ stack: x.s.stack, box: { x: x.c.x * W, y: x.c.y * H, w: x.c.w * W, h: x.c.h * H } }));
    ordered.forEach((s, i) => {
      if (s === heroSeat || s.empty || seats[i].cards) return;
      const b = fromNeighbour(s.stack, known, mid, W);
      if (!b) return;
      const box = clampPx(b, W, H);
      if (box.w <= 2 || box.h <= 2) return;
      seats[i].cards = frac(box, W, H);
      guessed.push(`seat${i + 1}.cards`);
      if (nonFeltShare(bmp, box, felt) < 0.35) flags.push({ regionId: `seat${i + 1}.cards`, label: 'off' });
    });
  }

  // Stakes from the window title, when the client prints them there.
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
  notes.unshift(
    `${ordered.length} seat(s) found${heroSeat && !m.heroGuessed ? '' : ' (none of them marked as yours)'}${many ? ` over ${m.frames.length} screenshots` : ''}.`,
  );
  const dealerPx = seen.size ? [...seen.values()][0] : null;

  return {
    layout: {
      seats,
      heroSeat: Math.max(0, heroOrdered),
      board: m.board.map((r) => frac(r, W, H)),
      heroCards: m.heroCards.map((r) => frac(r, W, H)),
      buttons: m.buttons.map((b) => ({ id: b.id, rect: frac(b.box, W, H) })),
      refSize: { w: W, h: H },
      ...(m.pot ? { pot: frac(m.pot, W, H) } : {}),
      ...(stake ? { stake } : {}),
    },
    guessed,
    flags,
    notes,
    debug: { buttons: m.buttons.map((b) => b.box), stacks: ordered.map((s) => s.stack), pot: m.pot, cards: [...m.heroCards, ...m.board], dealer: dealerPx },
  };
}

/** Share of the box that is near-white. */
function brightShare(b: Bitmap, r: PixelRect): number {
  const x0 = Math.max(0, Math.round(r.x));
  const y0 = Math.max(0, Math.round(r.y));
  const x1 = Math.min(b.w, Math.round(r.x + r.w));
  const y1 = Math.min(b.h, Math.round(r.y + r.h));
  let n = 0;
  let on = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      n++;
      const [rr, g, bb] = px(b, x, y);
      if (0.299 * rr + 0.587 * g + 0.114 * bb >= 195 && Math.max(rr, g, bb) - Math.min(rr, g, bb) <= 50) on++;
    }
  }
  return n ? on / n : 0;
}

/** The layout of one screenshot. */
export function detectLayout(input: DetectInput): DetectResult {
  return assemble(merge([find(input)]), input);
}

/**
 * The layout from several screenshots of the same table, oldest first —
 * a few hands watched rather than one moment. Every frame is read on its
 * own; a seat has to show in a fair share of them, a button only needs to
 * have been labelled once, the board comes from the frames where it was
 * dealt and the dealer chip from where it was seen sitting. On/off flags are
 * taught from the last frame.
 */
export function detectFromFrames(frames: DetectFrame[], opts: { title?: string; heroName?: string } = {}): DetectResult {
  if (!frames.length) throw new Error('detectFromFrames needs at least one screenshot');
  const W = frames[0].bitmap.w;
  const H = frames[0].bitmap.h;
  const same = frames.filter((f) => f.bitmap.w === W && f.bitmap.h === H);
  return assemble(merge(same.map((f) => find({ bitmap: f.bitmap, words: f.words, title: opts.title, heroName: opts.heroName }))), opts);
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
    return { stack: pick('stack'), bet: pick('bet'), dealer: pick('dealer'), cards: pick('cards'), name: pick('name') };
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
