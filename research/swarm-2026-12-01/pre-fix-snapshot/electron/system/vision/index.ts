/**
 * The screen reader as a table source: any poker client, read off the pixels.
 *
 * The user draws boxes over a screenshot of their table (a SiteProfile), and
 * teaches it what the boxes say. From then on every pass is:
 *
 *   one native screen copy of every box  (~15-25ms)
 *   → per-box recognition, cached on pixels (sub-ms per changed box)
 *   → assemble() into the extractor's RawTable
 *   → stakeTable.read()'s normalisation, unchanged
 *
 * so the autopilot, the advisor and the MCP server play a screen-read site
 * through exactly the code, and exactly the guards, they play Stake through.
 *
 * Clicks go through the OS (SendInput) at the boxes' screen positions, after a
 * fresh read of the buttons: a label is read off the box at the moment of
 * pressing, never assumed from where it was drawn.
 */
import fs from 'node:fs';
import path from 'node:path';
import { app, nativeImage } from 'electron';
import type { ActionOutcome, ActionPlan } from '@shared/stake/actions';
import type { RawTable } from '@shared/stake/extractor';
import {
  ALL_IN_RE,
  CALL_RE,
  CALL_ZERO_RE,
  CHECK_RE,
  DEAL_ACCEPT_RE,
  DEAL_DECLINE_RE,
  FOLD_RE,
  OPEN_RE,
  RAISE_RE,
  SIT_BACK_RE,
} from '@shared/stake/labels';
import { makeRng, type Rng } from '@shared/poker/humanize';
import type { Bitmap } from '@shared/vision/image';
import { GlyphBook, normalizeLabel, segment, teach as teachGlyphs, type GlyphSample } from '@shared/vision/ocr';
import {
  CARD_BACK,
  CARD_NONE,
  FLAG_OFF,
  FLAG_ON,
  PatternBook,
  findMarker,
  normalizeCardLabel,
  patternVector,
  rankHint,
  type PatternSample,
} from '@shared/vision/patterns';
import {
  profileHints,
  profileProblems,
  regionsOf,
  toScreen,
  validateProfile,
  type RegionRef,
  type SiteProfile,
} from '@shared/vision/profile';
import { RegionReader, type Books } from '@shared/vision/reader';
import { assemble, type RegionReading } from '@shared/vision/assemble';
import { logger } from '../logger';
import * as native from './native';
import * as winocr from './winocr';
import * as autosetup from './autosetup';
import { fingerprintDistance, quickHash } from '@shared/vision/image';

export type { WindowInfo } from './native';
export type { RegionView, VisionReadResult, VisionStatus } from '@shared/vision/types';
import type { RegionView, VisionReadResult, VisionStatus } from '@shared/vision/types';

interface Target {
  profile: SiteProfile;
  hwnd: string;
  title: string;
}

let dir = '';
let profiles: SiteProfile[] = [];
const books = new Map<string, Books>();
let target: Target | null = null;
let active = false;
const reader = new RegionReader();
let lastCrops = new Map<string, Bitmap>();
let lastRead: VisionReadResult | null = null;
let message = 'Not set up.';
let actRng: Rng = makeRng(Date.now() >>> 0);

function root(): string {
  if (!dir) dir = path.join(app.getPath('userData'), 'vision');
  return dir;
}

export function init(): void {
  native.configure(root());
  winocr.configure(root());
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(root(), 'profiles.json'), 'utf8')) as unknown[];
    profiles = (Array.isArray(raw) ? raw : []).map(validateProfile).filter((p): p is SiteProfile => !!p);
  } catch {
    profiles = [];
  }
}

function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(root(), { recursive: true });
  const f = path.join(root(), file);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(data), 'utf8');
  fs.renameSync(`${f}.tmp`, f);
}

function saveProfiles(): void {
  writeJson('profiles.json', profiles);
}

function booksFor(profileId: string): Books {
  let b = books.get(profileId);
  if (b) return b;
  let glyphs: GlyphSample[] = [];
  let patterns: Record<string, PatternSample[]> = {};
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(root(), `books-${profileId}.json`), 'utf8')) as {
      glyphs?: GlyphSample[];
      patterns?: Record<string, PatternSample[]>;
    };
    glyphs = raw.glyphs ?? [];
    patterns = raw.patterns ?? {};
  } catch {
    /* a profile with nothing taught yet */
  }
  b = { glyphs: new GlyphBook(glyphs), patterns: new PatternBook(patterns) };
  books.set(profileId, b);
  return b;
}

function saveBooks(profileId: string): void {
  const b = booksFor(profileId);
  writeJson(`books-${profileId}.json`, { glyphs: b.glyphs.toJSON(), patterns: b.patterns.toJSON() });
  reader.invalidate();
}

// ── Profiles ────────────────────────────────────────────────────────────────

export function listProfiles(): SiteProfile[] {
  return profiles;
}

export function saveProfile(raw: unknown): SiteProfile {
  const p = validateProfile(raw);
  if (!p) throw new Error('That profile is not valid.');
  const i = profiles.findIndex((x) => x.id === p.id);
  if (i >= 0) profiles[i] = p;
  else profiles.push(p);
  saveProfiles();
  if (target?.profile.id === p.id) target = { ...target, profile: p };
  reader.invalidate();
  return p;
}

export function deleteProfile(id: string): void {
  if (target?.profile.id === id) detach();
  profiles = profiles.filter((p) => p.id !== id);
  saveProfiles();
  books.delete(id);
  try {
    fs.rmSync(path.join(root(), `books-${id}.json`), { force: true });
  } catch {
    /* nothing to remove */
  }
}

export function bookSummary(profileId: string): { characters: string[]; glyphs: number; groups: Record<string, string[]> } {
  const b = booksFor(profileId);
  const groups: Record<string, string[]> = {};
  for (const g of Object.keys(b.patterns.groups)) groups[g] = b.patterns.labels(g);
  return { characters: b.glyphs.characters(), glyphs: b.glyphs.size, groups };
}

export function forget(profileId: string, what: { character?: string; group?: string; label?: string }): number {
  const b = booksFor(profileId);
  let n = 0;
  if (what.character) n += b.glyphs.forget(what.character);
  if (what.group) n += b.patterns.forget(what.group, what.label);
  saveBooks(profileId);
  return n;
}

// ── Windows and targeting ───────────────────────────────────────────────────

export async function listWindows(): Promise<native.WindowInfo[]> {
  return native.windows();
}

/** Point the reader at a window, for calibration. Does not change what the app plays through. */
export async function target_(profileId: string, hwnd?: string | null): Promise<VisionStatus> {
  const profile = profiles.find((p) => p.id === profileId);
  if (!profile) throw new Error('No such profile.');
  const wins = await native.windows();
  let win = hwnd ? wins.find((w) => w.hwnd === hwnd) : undefined;
  if (!win && profile.windowTitle.trim()) {
    const needle = profile.windowTitle.trim().toLowerCase();
    win = wins.find((w) => w.title.toLowerCase().includes(needle));
  }
  if (!win) throw new Error(profile.windowTitle ? `No open window has "${profile.windowTitle}" in its title.` : 'Pick the table window.');
  if (active && target && target.hwnd !== win.hwnd) active = false;
  target = { profile, hwnd: win.hwnd, title: win.title };
  lastCrops = new Map();
  lastRead = null;
  pendingCards = [];
  repairTried.clear();
  reader.invalidate();
  message = `Looking at "${win.title}".`;
  if (winocr.supported()) void winocr.warmUp();
  return status();
}

export { target_ as target };

/** Make this reader the table the app plays through. */
export function activate(): VisionStatus {
  if (!target) throw new Error('Pick a profile and its window first.');
  const problems = profileProblems(target.profile);
  if (problems.length) throw new Error(`The profile is not complete yet: ${problems.join(' ')}`);
  active = true;
  message = `Playing through the screen reader on "${target.title}".`;
  logger.warn(`[vision] active on "${target.title}" with profile "${target.profile.name}"`);
  return status();
}

export function deactivate(): VisionStatus {
  active = false;
  message = target ? `Looking at "${target.title}" (not playing through it).` : 'Not set up.';
  return status();
}

export function detach(): void {
  active = false;
  target = null;
  lastCrops = new Map();
  lastRead = null;
  message = 'Not set up.';
}

export function isActive(): boolean {
  return active && target !== null;
}

export function status(): VisionStatus {
  return {
    supported: native.supported(),
    targeted: target !== null,
    active: isActive(),
    profileId: target?.profile.id ?? null,
    profileName: target?.profile.name ?? null,
    windowTitle: target?.title ?? null,
    lastReadMs: lastRead?.ms.total ?? null,
    helperError: native.error(),
    message,
  };
}

export function connectionState(): { connected: boolean; frameFound: boolean; pageUrl: string | null; frameUrl: string | null; message: string } {
  return {
    connected: isActive(),
    frameFound: isActive(),
    pageUrl: target ? `vision://${target.profile.name}` : null,
    frameUrl: target?.title ?? null,
    message,
  };
}

// ── Reading ─────────────────────────────────────────────────────────────────

async function windowRect(): Promise<{ x: number; y: number; w: number; h: number }> {
  if (!target) throw new Error('No table window selected.');
  return native.clientRect(target.hwnd);
}

/**
 * The table window has to be the thing actually drawn on screen.
 *
 * Capture copies pixels off the screen, not out of the window, so a covered
 * table reads as whatever covers it — and a click goes to whatever is on top.
 * Five points across the client area, every pass; one covered point refuses.
 */
async function assertUncovered(win: { x: number; y: number; w: number; h: number }): Promise<void> {
  if (!target) throw new Error('No table window selected.');
  const pts = [
    [0.5, 0.5],
    [0.15, 0.15],
    [0.85, 0.15],
    [0.15, 0.85],
    [0.85, 0.85],
  ].map(([fx, fy]) => ({ x: win.x + win.w * fx, y: win.y + win.h * fy }));
  const ok = await native.onTop(target.hwnd, pts);
  if (ok.some((v) => !v)) {
    throw new Error('The table window is covered by another window or partly off-screen — bring it to the front and keep it uncovered.');
  }
}

function aspectWarning(p: SiteProfile, win: { w: number; h: number }): string | null {
  if (!p.refSize.w || !p.refSize.h || !win.w || !win.h) return null;
  const a = p.refSize.w / p.refSize.h;
  const b = win.w / win.h;
  if (Math.abs(a - b) / a > 0.03) {
    return (
      `The table window is ${win.w}x${win.h} but the profile was drawn at ${p.refSize.w}x${p.refSize.h} — ` +
      'a different shape, so boxes may sit off their targets. Resize the window back, or redraw.'
    );
  }
  return null;
}

async function capture(refs: RegionRef[], win: { x: number; y: number; w: number; h: number }): Promise<Map<string, Bitmap>> {
  const rects = refs.map((r) => toScreen(r.rect, win));
  const bytes = await native.grab(rects);
  const out = new Map<string, Bitmap>();
  refs.forEach((r, i) => out.set(r.id, { w: rects[i].w, h: rects[i].h, data: bytes[i] }));
  return out;
}

function view(ref: RegionRef, rd: RegionReading): RegionView {
  let value: string | null = null;
  if (rd.text) value = rd.text.empty ? '' : rd.text.text;
  else if (rd.match) value = rd.match.label;
  return {
    id: ref.id,
    kind: ref.kind,
    label: ref.label,
    value,
    blank: rd.blank,
    unknown: rd.text?.unknown ?? 0,
    nearest: rd.match?.nearest ?? null,
    distance: rd.match && Number.isFinite(rd.match.d) ? Math.round(rd.match.d * 1000) / 1000 : null,
  };
}

export async function readAll(heroName = ''): Promise<VisionReadResult> {
  if (!target) throw new Error('No table window selected.');
  const started = Date.now();
  const p = target.profile;
  const win = await windowRect();
  await assertUncovered(win);
  const refs = regionsOf(p);
  const crops = await capture(refs, win);
  const captured = Date.now();
  const b = booksFor(p.id);
  const readings = new Map<string, RegionReading>();
  for (const ref of refs) readings.set(ref.id, reader.read(ref, crops.get(ref.id)!, b, p.polarity ?? 'auto'));
  const { raw, notes } = assemble({ profile: p, readings, win, heroName, at: Date.now() });
  const done = Date.now();
  lastCrops = crops;
  noteUnknowns(p, refs, readings, crops);
  maybeFindDealer(p, readings);
  const warnings: string[] = [];
  const aspect = aspectWarning(p, win);
  if (aspect) warnings.push(aspect);
  for (const u of notes.unreadButtons) warnings.push(`Button ${u} has characters nobody taught yet.`);
  lastRead = {
    raw,
    notes,
    regions: refs.map((r) => view(r, readings.get(r.id)!)),
    ms: { capture: captured - started, recognise: done - captured, total: done - started },
    window: win,
    warnings,
  };
  return lastRead;
}

/** For stakeTable.readRaw: the read, in the extractor's shape. */
export async function readRaw(heroName: string): Promise<RawTable> {
  try {
    return (await readAll(heroName)).raw;
  } catch (err) {
    message = `Read failed: ${(err as Error).message}`;
    throw err;
  }
}

export function latest(): VisionReadResult | null {
  return lastRead;
}

export async function screenshotPng(): Promise<Buffer | null> {
  if (!target) return null;
  try {
    return await native.png(await windowRect());
  } catch (err) {
    logger.warn(`[vision] screenshot failed: ${(err as Error).message}`);
    return null;
  }
}

/** Calibration screenshot: the image plus the size the boxes will be drawn against. */
export async function calibrationShot(): Promise<{ png: string; w: number; h: number; title: string }> {
  if (!target) throw new Error('No table window selected.');
  const win = await windowRect();
  const png = await native.png(win);
  return { png: `data:image/png;base64,${png.toString('base64')}`, w: win.w, h: win.h, title: target.title };
}

function bitmapPng(b: Bitmap): string {
  // nativeImage wants BGRA, which is exactly what the screen copy produced.
  const img = nativeImage.createFromBitmap(Buffer.from(b.data.buffer, b.data.byteOffset, b.data.byteLength), { width: b.w, height: b.h });
  return img.toDataURL();
}

/** The last captured pixels of each region, for the teaching view. */
export function regionImages(ids?: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, bmp] of lastCrops) {
    if (ids && !ids.includes(id)) continue;
    if (bmp.w > 0 && bmp.h > 0) out[id] = bitmapPng(bmp);
  }
  return out;
}

// ── Automatic setup and self-teaching ───────────────────────────────────────

/** The whole table window, one screen copy, after checking it is uncovered. */
async function grabWindow(): Promise<{ bmp: Bitmap; win: { x: number; y: number; w: number; h: number } }> {
  const win = await windowRect();
  await assertUncovered(win);
  const [data] = await native.grab([win]);
  return { bmp: { w: win.w, h: win.h, data: new Uint8Array(data) }, win };
}

function cropsOf(p: SiteProfile, bmp: Bitmap): Map<string, Bitmap> {
  const out = new Map<string, Bitmap>();
  for (const ref of regionsOf(p)) out.set(ref.id, autosetup.regionCrop(ref, bmp));
  return out;
}

export interface AutoDetectResult {
  profile: SiteProfile;
  notes: string[];
  guessed: string[];
  markersTaught: number;
  font: autosetup.TeachReport;
  words: number;
  ms: number;
}

/**
 * Find the layout of the targeted table from a screenshot, merge it onto the
 * profile, and teach everything the screenshot settles: the dealer chip,
 * opponents' cards, empty board slots and the font of every amount and button.
 */
export async function autoDetect(heroName = ''): Promise<AutoDetectResult> {
  if (!target) throw new Error('Pick the table window first.');
  if (!winocr.supported()) throw new Error('Automatic setup uses Windows OCR and is Windows-only.');
  const { bmp } = await grabWindow();
  const out = await autosetup.detect(target.profile, bmp, target.title, heroName);
  // Cards waiting to be named were cut from the old boxes; the new ones queue their own.
  pendingCards = [];
  const p = saveProfile({ ...out.profile, windowTitle: target.profile.windowTitle || target.title });
  const b = booksFor(p.id);
  const markersTaught = autosetup.teachFromShot(p, bmp, out.result, b);
  const font = await autosetup.teachText(p, cropsOf(p, bmp), b);
  saveBooks(p.id);
  logger.info(`[vision] auto-detect on "${target.title}": ${out.words} words, ${out.ms}ms; font taught ${font.taught.length}, skipped ${font.skipped.length}`);
  return { profile: p, notes: out.result.notes, guessed: p.guessed ?? [], markersTaught, font, words: out.words, ms: out.ms };
}

/** Teach the font of every text box and button from what is on screen now. */
export async function autoTeach(): Promise<autosetup.TeachReport> {
  if (!target) throw new Error('Pick the table window first.');
  const p = target.profile;
  const { bmp } = await grabWindow();
  const report = await autosetup.teachText(p, cropsOf(p, bmp), booksFor(p.id));
  if (report.taught.length) saveBooks(p.id);
  return report;
}

// While playing: a text region reading "?" is handed to Windows OCR in the
// background. The pass that saw "?" has already refused; the next one reads.
const repairTried = new Map<string, string>();
let repairing = false;
let lastRepair: autosetup.TeachReport | null = null;

/** Cards nothing taught matches, kept for the user to name with one click. */
export interface PendingCard {
  id: string;
  regionId: string;
  label: string;
  group: string;
  v: number[];
  png: string;
  nearest: string | null;
  seenAt: number;
}
let pendingCards: PendingCard[] = [];
const PENDING_MAX = 40;

function noteUnknowns(p: SiteProfile, refs: RegionRef[], readings: Map<string, RegionReading>, crops: Map<string, Bitmap>): void {
  const unread: string[] = [];
  for (const ref of refs) {
    const rd = readings.get(ref.id);
    const bmp = crops.get(ref.id);
    if (!rd || rd.blank || !bmp) continue;
    if ((ref.kind === 'text' || ref.kind === 'button') && (rd.text?.unknown ?? 0) > 0 && !ref.id.endsWith('.name')) {
      const hash = quickHash(bmp);
      if (repairTried.get(ref.id) !== hash) {
        repairTried.set(ref.id, hash);
        unread.push(ref.id);
      }
    }
    if (ref.kind === 'card' && rd.match && rd.match.label === null) addPending(ref, bmp, rd.match.nearest);
  }
  if (unread.length && !repairing && winocr.supported()) {
    repairing = true;
    const profileId = p.id;
    const snapshot = new Map(unread.map((id) => [id, crops.get(id)!]));
    void autosetup
      .teachText(p, snapshot, booksFor(profileId), unread)
      .then((r) => {
        lastRepair = r;
        if (r.taught.length) {
          saveBooks(profileId);
          logger.info(`[vision] taught itself: ${r.taught.join('; ')}`);
        }
      })
      .catch((err) => logger.warn(`[vision] self-teach failed: ${(err as Error).message}`))
      .finally(() => {
        repairing = false;
      });
  }
}

// A dealer spot that was estimated (mirrored from the seat that had the
// button at setup) can sit a few pixels off the chip. When no seat reads the
// button, look around each estimated spot for the taught chip; one clear find
// moves that box onto it and marks it seen. Two finds, or none, change nothing.
let lastDealerSearch = 0;
let searchingDealer = false;

function maybeFindDealer(p: SiteProfile, readings: Map<string, RegionReading>): void {
  const guessed = (p.guessed ?? []).filter((id) => /^seat\d+\.dealer$/.test(id));
  if (!guessed.length || searchingDealer || Date.now() - lastDealerSearch < 4000) return;
  const anyOn = [...readings.entries()].some(([id, rd]) => /\.dealer$/.test(id) && rd.match?.label === FLAG_ON);
  if (anyOn) return;
  lastDealerSearch = Date.now();
  searchingDealer = true;
  void (async () => {
    const { bmp } = await grabWindow();
    const b = booksFor(p.id);
    const refs = new Map(regionsOf(p).map((r) => [r.id, r]));
    const hits: Array<{ id: string; at: NonNullable<ReturnType<typeof findMarker>> }> = [];
    for (const id of guessed) {
      const ref = refs.get(id);
      if (!ref) continue;
      const at = findMarker(bmp, autosetup.regionPixels(ref, bmp), b.patterns, ref.group);
      if (at) hits.push({ id, at });
    }
    hits.sort((x, y) => x.at.d - y.at.d);
    if (!hits.length || (hits[1] && hits[1].at.d < hits[0].at.d * 1.5)) return;
    const { id, at } = hits[0];
    if (target?.profile.id !== p.id) return;
    const cur = target.profile;
    const n = Number(/^seat(\d+)\./.exec(id)![1]) - 1;
    const seats = cur.seats.map((s, i) =>
      i === n ? { ...s, dealer: { x: at.x / bmp.w, y: at.y / bmp.h, w: at.w / bmp.w, h: at.h / bmp.h } } : s,
    );
    saveProfile({ ...cur, seats, guessed: (cur.guessed ?? []).filter((g) => g !== id) });
    logger.info(`[vision] found the dealer chip for ${id} ${Math.round(at.d * 1000) / 1000} from the taught one; box moved`);
  })()
    .catch((err) => logger.warn(`[vision] dealer search failed: ${(err as Error).message}`))
    .finally(() => {
      searchingDealer = false;
    });
}

function addPending(ref: RegionRef, bmp: Bitmap, nearest: string | null): void {
  const v = patternVector(bmp, 'card');
  if (pendingCards.some((c) => c.group === ref.group && c.regionId === ref.id && fingerprintDistance(c.v, v) < 0.02)) return;
  pendingCards.push({
    id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    regionId: ref.id,
    label: ref.label,
    group: ref.group,
    v,
    png: bitmapPng(bmp),
    nearest,
    seenAt: Date.now(),
  });
  if (pendingCards.length > PENDING_MAX) pendingCards = pendingCards.slice(-PENDING_MAX);
}

export interface SelfTeachState {
  pending: Array<Omit<PendingCard, 'v'> & { rankHint: string | null }>;
  lastRepair: autosetup.TeachReport | null;
  ocr: { language: string | null; error: string | null };
}

export function selfTeachState(): SelfTeachState {
  return {
    pending: pendingCards.map(({ v, ...rest }) => ({ ...rest, rankHint: target ? rankHint(booksFor(target.profile.id).patterns, rest.group, v) : null })),
    lastRepair,
    ocr: { language: winocr.languageTag(), error: winocr.error() },
  };
}

/** Name a waiting card ("Ah", "none", "back"); every waiting copy of the same image goes with it. */
export function nameCard(pendingId: string, answer: string): { ok: boolean; message: string } {
  if (!target) throw new Error('No table window selected.');
  const c = pendingCards.find((x) => x.id === pendingId);
  if (!c) return { ok: false, message: 'That card is no longer waiting.' };
  const a = answer.trim();
  const lower = a.toLowerCase();
  const label = lower === CARD_NONE || lower === 'empty' ? CARD_NONE : lower === CARD_BACK ? CARD_BACK : normalizeCardLabel(a);
  if (!label) return { ok: false, message: `"${a}" is not a card.` };
  const b = booksFor(target.profile.id);
  b.patterns.learn(c.group, label, c.v);
  pendingCards = pendingCards.filter((x) => !(x.group === c.group && x.regionId === c.regionId && fingerprintDistance(x.v, c.v) < 0.03));
  saveBooks(target.profile.id);
  return { ok: true, message: `${c.label} learned as ${label}.` };
}

export function dropPendingCards(): void {
  pendingCards = [];
}

// ── Teaching ────────────────────────────────────────────────────────────────

/**
 * Tell the reader what a region shows right now.
 *
 * Text and buttons: type exactly what it says ("Call 2.50"; "_" for an icon).
 * Cards: "Ah", "Td", "none" for an empty slot, "back" for a face-down card.
 * Flags: "on" or "off".
 */
export async function teachRegion(regionId: string, answer: string): Promise<{ ok: boolean; message: string }> {
  if (!target) throw new Error('No table window selected.');
  const p = target.profile;
  const ref = regionsOf(p).find((r) => r.id === regionId);
  if (!ref) throw new Error(`No region "${regionId}" in this profile.`);
  let bmp = lastCrops.get(regionId);
  if (!bmp) {
    const crops = await capture([ref], await windowRect());
    bmp = crops.get(regionId)!;
  }
  const b = booksFor(p.id);
  const a = answer.trim();
  let result: { ok: boolean; message: string };
  if (ref.kind === 'text' || ref.kind === 'button') {
    const r = teachGlyphs(segment(bmp, p.polarity ?? 'auto'), a, b.glyphs);
    result = { ok: r.ok, message: r.message };
  } else if (ref.kind === 'card') {
    const lower = a.toLowerCase();
    const label = lower === CARD_NONE || lower === 'empty' ? CARD_NONE : lower === CARD_BACK ? CARD_BACK : normalizeCardLabel(a);
    if (!label) return { ok: false, message: `"${a}" is not a card. Use e.g. "Ah", "Td", "none" or "back".` };
    b.patterns.learn(ref.group, label, patternVector(bmp, 'card'));
    result = { ok: true, message: `${ref.label} learned as ${label}.` };
  } else if (ref.kind === 'flag') {
    const lower = a.toLowerCase();
    const label = ['on', 'yes', 'true', '1'].includes(lower) ? FLAG_ON : ['off', 'no', 'false', '0'].includes(lower) ? FLAG_OFF : null;
    if (!label) return { ok: false, message: 'A marker is "on" or "off".' };
    b.patterns.learn(ref.group, label, patternVector(bmp, 'flag'));
    result = { ok: true, message: `${ref.label} learned as ${label}.` };
  } else {
    return { ok: false, message: 'The amount box has nothing to learn — it is only clicked and typed into.' };
  }
  if (result.ok) saveBooks(p.id);
  return result;
}

export function problems(profileId: string): { problems: string[]; hints: string[] } {
  const p = profiles.find((x) => x.id === profileId);
  if (!p) return { problems: ['No such profile.'], hints: [] };
  return { problems: profileProblems(p), hints: profileHints(p) };
}

// ── Acting ──────────────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, Math.max(0, ms)));
}

function between(rng: Rng, lo: number, hi: number): number {
  return lo + (hi - lo) * rng();
}

function formatAmount(v: number): string {
  return String(Math.round(v * 100) / 100);
}

function sameLabel(a: string, b: string): boolean {
  const n = (s: string): string => s.toLowerCase().replace(/\s+/g, '');
  return n(a) === n(b);
}

/**
 * Press what the plan asks for, reading the buttons again first.
 *
 * Same contract as the in-page action script: resolve every step before
 * pressing anything, refuse rather than improvise, and report exactly what
 * was pressed. A raise is size-then-confirm, and the size has to resolve
 * before the confirm is ever touched.
 */
export async function act(plan: ActionPlan): Promise<ActionOutcome> {
  const blank = (msg: string, extra: Partial<ActionOutcome> = {}): ActionOutcome => ({
    ok: false,
    message: msg,
    clicked: [],
    plan: [],
    available: [],
    presets: [],
    scanned: 0,
    probe: [],
    ...extra,
  });
  if (!target) return blank('No table window selected.');
  const p = target.profile;

  let win: { x: number; y: number; w: number; h: number };
  try {
    win = await windowRect();
  } catch (err) {
    return blank(`The table window: ${(err as Error).message}`);
  }

  try {
    await assertUncovered(win);
  } catch (err) {
    return blank(`${(err as Error).message} Nothing was pressed.`);
  }

  // A fresh read of the bar, the turn marker and the amount box only — a
  // handful of boxes, a few milliseconds.
  const refs = regionsOf(p).filter((r) => r.kind === 'button' || r.id === 'turn');
  const crops = await capture(refs, win);
  const b = booksFor(p.id);
  const labels = new Map<string, string>();
  for (const ref of refs) {
    const rd = reader.read(ref, crops.get(ref.id)!, b, p.polarity ?? 'auto');
    if (ref.id === 'turn') {
      const passive = ['OPEN', 'SIT-BACK', 'DEAL-ACCEPT', 'DEAL-DECLINE'].includes(plan.action);
      if (rd.match?.label !== FLAG_ON && !passive) return blank('The turn marker says it is not your turn. Nothing was pressed.');
      continue;
    }
    const id = ref.id.slice('button:'.length);
    const def = p.buttons.find((x) => x.id === id);
    const t = rd.text;
    if (!def || !t || t.empty) continue;
    if (def.fixedLabel) labels.set(id, def.fixedLabel);
    else if (t.unknown === 0 && t.text) labels.set(id, normalizeLabel(t.text));
  }
  const available = [...labels.values()];
  const find = (re: RegExp): string | null => {
    for (const [id, label] of labels) if (re.test(label)) return id;
    return null;
  };

  type Step = { kind: 'click'; id: string; label: string } | { kind: 'type'; amount: number };
  const steps: Step[] = [];
  const need = (id: string | null, label: string): boolean => {
    if (!id) return false;
    steps.push({ kind: 'click', id, label });
    return true;
  };
  const missing = (what: string): ActionOutcome =>
    blank(`No "${what}" button on screen (read: ${available.join(', ') || 'nothing'}). Nothing was pressed.`, { available });

  switch (plan.action) {
    case 'FOLD':
      if (!need(find(FOLD_RE), 'Fold')) return missing('Fold');
      break;
    case 'CHECK':
      if (!need(find(CHECK_RE) ?? find(CALL_ZERO_RE), 'Check')) return missing('Check');
      break;
    case 'CALL':
      if (!need(find(CALL_RE) ?? (plan.callIsAllIn ? find(ALL_IN_RE) : null), 'Call')) return missing('Call');
      break;
    case 'OPEN':
      if (!need(find(OPEN_RE), 'Open')) return missing('Open');
      break;
    case 'SIT-BACK':
      if (!need(find(SIT_BACK_RE), "I'm back")) return missing("I'm back");
      break;
    case 'DEAL-ACCEPT':
      if (!need(find(DEAL_ACCEPT_RE), 'Accept')) return missing('Accept');
      break;
    case 'DEAL-DECLINE':
      if (!need(find(DEAL_DECLINE_RE), 'Decline')) return missing('Decline');
      break;
    case 'CONFIRM-CHECK':
      if (!need(find(CHECK_RE), 'Check')) return missing('Check');
      break;
    case 'CONFIRM-FOLD':
      if (!need(find(FOLD_RE), 'Fold')) return missing('Fold');
      break;
    default: {
      // BET / RAISE / ALL-IN
      if (plan.action === 'ALL-IN' && plan.allInIsOneClick) {
        if (!need(find(ALL_IN_RE), 'All-In')) return missing('All-In');
        break;
      }
      let sized = false;
      if (plan.preset) {
        for (const [id, label] of labels) {
          if (sameLabel(label, plan.preset)) {
            steps.push({ kind: 'click', id, label });
            sized = true;
            break;
          }
        }
      }
      if (!sized && plan.amount !== null) {
        if (!p.betInput) {
          return blank(
            plan.preset
              ? `The "${plan.preset}" preset is not on screen and the profile has no amount box. Nothing was pressed.`
              : 'The profile has no amount box to type the size into. Nothing was pressed.',
            { available },
          );
        }
        steps.push({ kind: 'type', amount: plan.amount });
        sized = true;
      }
      if (!sized && plan.preset) return missing(plan.preset);
      const confirm = find(RAISE_RE);
      if (!confirm) return missing(plan.action === 'BET' ? 'Bet' : 'Raise');
      steps.push({ kind: 'click', id: confirm, label: labels.get(confirm)! });
    }
  }

  const planText = steps.map((s) => (s.kind === 'type' ? `type ${formatAmount(s.amount)}` : s.label));
  if (plan.dryRun) {
    return { ok: true, message: `Would press: ${planText.join(' → ')}`, clicked: [], plan: planText, available, presets: [], scanned: labels.size, probe: [] };
  }

  const h = plan.human;
  const rng = h ? makeRng(h.seed) : actRng;
  const press = (): number => (h ? between(rng, h.pressMinMs, h.pressMaxMs) : between(rng, 50, 110));
  const gap = (): number => (h ? between(rng, h.stepGapMinMs, h.stepGapMaxMs) : between(rng, 180, 420));
  const keyDelay = (): number => (h ? between(rng, h.typeKeyMinMs, h.typeKeyMaxMs) : between(rng, 40, 110));
  const pointIn = (r: { x: number; y: number; w: number; h: number }): { x: number; y: number } => ({
    // The middle 60% of the box, never its edge: a box drawn a pixel loose
    // must not put the click on the button next door.
    x: r.x + r.w * between(rng, 0.2, 0.8),
    y: r.y + r.h * between(rng, 0.25, 0.75),
  });

  const clicked: string[] = [];
  try {
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if (i > 0) await sleep(gap());
      if (s.kind === 'click') {
        const def = p.buttons.find((x) => x.id === s.id)!;
        const pt = pointIn(toScreen(def.rect, win));
        // Checked at the exact pixel, at the moment of pressing: a popup that
        // appeared since the read would otherwise take the click.
        const [mine] = await native.onTop(target.hwnd, [pt]);
        if (!mine) throw new Error(`something is covering the "${s.label}" button`);
        await native.glide(pt.x, pt.y, between(rng, 110, 320));
        await sleep(between(rng, 30, 110));
        await native.click(pt.x, pt.y, press());
        clicked.push(s.label);
      } else {
        const pt = pointIn(toScreen(p.betInput!, win));
        const [mine] = await native.onTop(target.hwnd, [pt]);
        if (!mine) throw new Error('something is covering the amount box');
        await native.glide(pt.x, pt.y, between(rng, 110, 320));
        await native.click(pt.x, pt.y, press());
        await sleep(between(rng, 60, 160));
        await native.key('ctrl+a');
        await native.key('backspace');
        const text = formatAmount(s.amount);
        await native.typeText(text, keyDelay());
        clicked.push(`type ${text}`);
      }
    }
  } catch (err) {
    return {
      ok: false,
      message: `Stopped after pressing ${clicked.join(' → ') || 'nothing'}: ${(err as Error).message}`,
      clicked,
      plan: planText,
      available,
      presets: [],
      scanned: labels.size,
      probe: [],
    };
  }
  logger.warn(`[vision] ${plan.action} — ${clicked.join(' → ')}`);
  actRng = makeRng((rng() * 0xffffffff) >>> 0);
  return { ok: true, message: clicked.join(' → '), clicked, plan: planText, available, presets: [], scanned: labels.size, probe: [] };
}

export function shutdown(): void {
  native.shutdown();
  winocr.shutdown();
}
