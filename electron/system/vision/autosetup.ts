/**
 * One-click setup for a new site, and the reader teaching itself as it plays.
 *
 * detect():   screenshot → Windows OCR (whole window + enlarged tiles) →
 *             detectLayout() → merged onto the profile.
 * teachFlags(): the dealer chip and every opponent's cards are on or off in
 *             the very screenshot detection used, so they are taught from it.
 * teachText(): every text region and button is read by Windows OCR and, when
 *             that answer survives the checks below, taught to the glyph book.
 *
 * The checks are what make an automatic answer safe to learn from:
 *   1. Two OCR reads at different enlargements must agree exactly.
 *   2. The answer must have one character per shape the glyph segmenter found
 *      — "150" for a box holding "1.50" has three characters for four shapes
 *      and is thrown away.
 *   3. Amounts must look like amounts (digits and separators, a currency
 *      sign, k/M/BB); an "O" in a stack is a misread, not a letter.
 *   4. No glyph the book already reads confidently as one character may be
 *      taught as another.
 * An answer failing any of them teaches nothing; the region keeps reading
 * "?" and play keeps refusing on it, exactly as before.
 */
import type { Bitmap } from '@shared/vision/image';
import { crop } from '@shared/vision/image';
import { GlyphBook, IGNORE_CHAR, binarize, readText, segment, splitTo, teach as teachGlyphs, type Polarity, type Segmented } from '@shared/vision/ocr';
import { patternVector, CARD_NONE } from '@shared/vision/patterns';
import { regionsOf, type RegionRef, type SiteProfile } from '@shared/vision/profile';
import type { Books } from '@shared/vision/reader';
import { AMOUNT_REGION, isSubsequence, plausible, undoConfusions } from '@shared/vision/answers';
import {
  alignSeats,
  applyDetection,
  detectFromFrames,
  detectLayout,
  feltColour,
  type DetectFrame,
  layoutShift,
  mergeWords,
  ocrTiles,
  registerTile,
  type DetectResult,
  type OcrWord,
  type FlagTeach,
} from '@shared/vision/autodetect';
import * as winocr from './winocr';

/** Every word on the window: the whole window at two sizes, plus enlarged tiles. */
export async function ocrWindow(b: Bitmap): Promise<OcrWord[]> {
  const flat = (lines: Awaited<ReturnType<typeof winocr.recognize>>): OcrWord[] => lines.flatMap((l) => l.words);
  // The whole-window pass has the steadiest boxes; tiles fill in what it
  // missed, each moved to line up with it first (see registerTile).
  // Both whole-window passes anchor the tiles: a tile whose words the 2x pass
  // missed but the 1x pass saw was otherwise kept unregistered, 24 px off,
  // and made a stack box that cut "$998" to "$99" (247freepoker, live).
  const twice = flat(await winocr.recognize(b, { scale: 2 }));
  const once = flat(await winocr.recognize(b, { scale: 1 }));
  const anchor = mergeWords([twice, once]);
  const tileScale = b.h > 1100 ? 1.8 : 2.4;
  const tiles: OcrWord[] = [];
  for (const t of ocrTiles(b.w, b.h)) {
    const lines = await winocr.recognize(crop(b, t.x, t.y, t.w, t.h), { scale: tileScale });
    const words = lines.flatMap((l) => l.words.map((w) => ({ ...w, x: w.x + t.x, y: w.y + t.y })));
    tiles.push(...registerTile(words, anchor));
  }
  return mergeWords([anchor, tiles]);
}

export function regionPixels(ref: RegionRef, b: Bitmap): { x: number; y: number; w: number; h: number } {
  return {
    x: Math.round(ref.rect.x * b.w),
    y: Math.round(ref.rect.y * b.h),
    w: Math.max(1, Math.round(ref.rect.w * b.w)),
    h: Math.max(1, Math.round(ref.rect.h * b.h)),
  };
}

export function regionCrop(ref: RegionRef, b: Bitmap): Bitmap {
  const r = regionPixels(ref, b);
  return crop(b, r.x, r.y, r.w, r.h);
}

export interface DetectOutcome {
  profile: SiteProfile;
  result: DetectResult;
  words: number;
  ms: number;
}

export async function detect(profile: SiteProfile, shot: Bitmap, title: string, heroName: string): Promise<DetectOutcome> {
  const t0 = Date.now();
  const words = await ocrWindow(shot);
  const result = alignSeats(profile, detectLayout({ bitmap: shot, words, title, heroName }));
  const moved = layoutShift(profile, result.layout);
  if (moved) {
    result.notes.push(
      `The table moved (${Math.round(moved.dx * shot.w)}, ${Math.round(moved.dy * shot.h)} px) since the last detection — every box was moved with it.`,
    );
  }
  const next = applyDetection(profile, result);
  return { profile: next, result, words: words.length, ms: Date.now() - t0 };
}

/**
 * Detection from screenshots taken over a few hands, each already read by
 * ocrWindow. `shot` for teaching afterwards is the last of them.
 */
export function detectFrames(profile: SiteProfile, frames: DetectFrame[], title: string, heroName: string, ms: number): DetectOutcome {
  const last = frames[frames.length - 1].bitmap;
  const result = alignSeats(profile, detectFromFrames(frames, { title, heroName }));
  const moved = layoutShift(profile, result.layout);
  if (moved) {
    result.notes.push(
      `The table moved (${Math.round(moved.dx * last.w)}, ${Math.round(moved.dy * last.h)} px) since the last detection — every box was moved with it.`,
    );
  }
  const next = applyDetection(profile, result);
  return { profile: next, result, words: frames.reduce((n, f) => n + f.words.length, 0), ms };
}

/**
 * Teach what the detection screenshot showed: dealer chip on/off per seat,
 * opponents' cards on/off, and the board slots it saw empty as "none". Also a
 * plain-felt "off" for every seat-cards box — on most tables an opponent who
 * folded leaves exactly that.
 */
export function teachFromShot(profile: SiteProfile, shot: Bitmap, d: DetectResult, books: Books): number {
  const refs = new Map(regionsOf(profile).map((r) => [r.id, r]));
  let n = 0;
  const flags: FlagTeach[] = d.flags;
  for (const f of flags) {
    const ref = refs.get(f.regionId);
    if (!ref || ref.kind !== 'flag') continue;
    if (books.patterns.learn(ref.group, f.label, patternVector(regionCrop(ref, shot), 'flag'))) n++;
  }
  const felt = feltColour(shot);
  for (const ref of refs.values()) {
    if (ref.group !== 'seatCards') continue;
    const r = regionPixels(ref, shot);
    if (books.patterns.learn(ref.group, 'off', patternVector(solid(r.w, r.h, felt), 'flag'))) n++;
  }
  for (const id of d.guessed) {
    if (!/^board\d$/.test(id)) continue;
    const ref = refs.get(id);
    if (ref && books.patterns.learn(ref.group, CARD_NONE, patternVector(regionCrop(ref, shot), 'card'))) n++;
  }
  return n;
}

function solid(w: number, h: number, c: [number, number, number]): Bitmap {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = c[2];
    data[i + 1] = c[1];
    data[i + 2] = c[0];
    data[i + 3] = 255;
  }
  return { w, h, data };
}

// ── Teaching the font ───────────────────────────────────────────────────────

export interface TeachReport {
  taught: string[];
  skipped: Array<{ id: string; why: string }>;
}

/**
 * Read text regions with Windows OCR and teach the glyph book from them.
 *
 * `only` limits it to some region ids (the background repair passes the ones
 * that just read "?"); otherwise every text region and button that has
 * something drawn in it and any glyph the book cannot read is tried.
 */
export async function teachText(
  profile: SiteProfile,
  crops: Map<string, Bitmap>,
  books: Books,
  only?: string[],
): Promise<TeachReport> {
  const polarity: Polarity = profile.polarity ?? 'auto';
  const report: TeachReport = { taught: [], skipped: [] };
  for (const ref of regionsOf(profile)) {
    if (ref.kind !== 'text' && ref.kind !== 'button') continue;
    if (only && !only.includes(ref.id)) continue;
    if (/\.name$/.test(ref.id)) continue;
    const bmp = crops.get(ref.id);
    if (!bmp) continue;
    const seg = segment(bmp, polarity);
    if (seg.empty) continue;
    const already = seg.glyphs.every((g) => books.glyphs.classify(g.v).ch !== null);
    if (already) continue;
    const r = await answerFor(ref, bmp, seg, polarity, books.glyphs);
    if (!r.ok) {
      report.skipped.push({ id: ref.id, why: r.why });
      continue;
    }
    const t = teachGlyphs(seg, r.text, books.glyphs);
    if (t.ok) report.taught.push(`${ref.id}: ${r.text}`);
    else report.skipped.push({ id: ref.id, why: t.message });
  }
  return report;
}

/**
 * What the region says, by a vote of six OCR reads — the region as captured
 * and contrast-stretched, each at three enlargements. Small bold amounts are
 * where the engine wobbles ("$1,om", "sl,ooo", "$1,0"); in an amount box the
 * common letter-for-digit swaps are put back before counting.
 *
 * The shapes then get a say: an answer is only taken if its characters line
 * up with the shapes in the box (count, widths, proportions of digits already
 * known) and no shape the font already reads disagrees. Candidates are tried
 * most-voted first and need two votes; if two answers with the same votes
 * both fit, nothing is taught.
 */
async function answerFor(
  ref: RegionRef,
  bmp: Bitmap,
  seg: Segmented,
  polarity: Polarity,
  book: GlyphBook,
): Promise<{ ok: true; text: string } | { ok: false; why: string }> {
  const clean = binarize(bmp, polarity);
  if (!clean) return { ok: false, why: 'blank' };
  const base = Math.max(2, Math.min(5, 36 / Math.max(6, seg.lineHeight)));
  const votes = new Map<string, number>();
  const seen: string[] = [];
  for (const scale of [base, base * 1.35, base * 1.8]) {
    for (const img of [bmp, clean]) {
      const lines = await winocr.recognize(img, { scale: Math.min(6, scale), pad: 16 });
      const raw = lines.map((l) => l.text).join(' ');
      seen.push(raw);
      const p = plausible(ref, AMOUNT_REGION.test(ref.id) ? undoConfusions(raw) : raw);
      if (p.ok) votes.set(p.text, (votes.get(p.text) ?? 0) + 1);
    }
  }
  const ranked = [...votes.entries()].sort((x, y) => y[1] - x[1]);
  if (!ranked.length) return { ok: false, why: `nothing plausible read (${seen.filter(Boolean).slice(0, 3).map((t) => `"${t}"`).join(', ') || 'blank'})` };
  const tally = ranked.slice(0, 3).map(([t, c]) => `"${t}"x${c}`).join(', ');
  const fits: Array<[string, number]> = [];
  const why: string[] = [];
  for (const [text, n] of ranked) {
    if (n < 2) break;
    const clash = conflicts(seg, text, book);
    const dry = clash ? null : teachGlyphs(seg, text, book, { dryRun: true });
    if (clash || !dry?.ok) {
      why.push(`"${text}": ${clash ?? dry?.message}`);
      continue;
    }
    fits.push([text, n]);
  }
  if (!fits.length) {
    // The font as a second witness. OCR on small bold amounts tends to drop
    // repeated characters ("$1,0" for "$1,000"); the font already taught
    // elsewhere may read the box a touch outside its strict limit. If that
    // reading fits the shapes and OCR's answer is it with characters missing,
    // the two agree on everything OCR did see.
    const loose = readText(seg, book, LOOSE_SLACK);
    if (loose.unknown === 0 && loose.text) {
      const p = plausible(ref, loose.text);
      const backed = ranked.some(([t, n]) => n >= 2 && t.length * 2 >= loose.text.length && isSubsequence(t.replace(/\s+/g, ''), loose.text.replace(/\s+/g, '')));
      if (p.ok && backed && teachGlyphs(seg, p.text, book, { dryRun: true }).ok) return { ok: true, text: p.text };
    }
    return { ok: false, why: why.length ? why[0] : `OCR could not agree (${tally})` };
  }
  if (fits[1] && fits[1][1] === fits[0][1]) return { ok: false, why: `two answers fit equally (${tally})` };
  return { ok: true, text: fits[0][0] };
}

/** How far past the strict match limit the font may propose an answer for OCR to back. */
const LOOSE_SLACK = 1.6;

/** A shape the book already reads one way must not be taught as another. */
function conflicts(seg: Segmented, text: string, book: GlyphBook): string | null {
  const chars = [...text.replace(/\s+/g, '')];
  const glyphs = splitTo(seg, chars.length, chars);
  if (!glyphs) return `"${text}" cannot be matched to the ${seg.glyphs.length} shape(s) in the box`;
  for (let i = 0; i < chars.length; i++) {
    const m = book.classify(glyphs[i].v);
    if (m.ch !== null && m.ch !== IGNORE_CHAR && m.ch !== chars[i]) {
      return `OCR says "${chars[i]}" where the taught font reads "${m.ch}"`;
    }
  }
  return null;
}
