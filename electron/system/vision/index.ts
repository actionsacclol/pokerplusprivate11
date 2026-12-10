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
 * Clicks go through the OS (SendInput on Windows, CGEvent on macOS) at the boxes' screen positions, after a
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
import type { DetectFrame } from '@shared/vision/autodetect';
import { GlyphBook, normalizeLabel, parseAmount, segment, teach as teachGlyphs, type GlyphSample } from '@shared/vision/ocr';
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
  canTellTurn,
  profileHints,
  profileProblems,
  regionsOf,
  toScreen,
  typedAmount,
  validateProfile,
  type RegionRef,
  type SiteProfile,
} from '@shared/vision/profile';
import { RegionReader, type Books } from '@shared/vision/reader';
import { assemble, type RegionReading } from '@shared/vision/assemble';
import { StackLedger, type LedgerOutput } from '@shared/vision/ledger';
import { TurnLearner } from '@shared/vision/turnLearn';
import { continuePoint, findConfirm, findContinue, panelAmount, type PxRect } from '@shared/vision/confirm';
import { crop as cropBitmap } from '@shared/vision/image';
import { logger } from '../logger';
import * as journal from '../siteJournal';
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
// Bets worked out from stack changes, for sites that print none (ledger.ts),
// and the watcher that learns a bar is only drawn on hero's turn. Both hold
// state across passes, so both start again whenever the table does.
const ledger = new StackLedger();
let lastLedger: LedgerOutput | null = null;
/** The dealer seat the last ledger pass was given, for the journal. */
let lastLedgerDealer: number | null = null;
const turnLearner = new TurnLearner();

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
  writeJson(`books-${profileId}.json`, {
    glyphs: b.glyphs.toJSON(),
    patterns: b.patterns.toJSON(),
  });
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

export function bookSummary(profileId: string): {
  characters: string[];
  glyphs: number;
  groups: Record<string, string[]>;
} {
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
  if (!win) {
    // The first thing that goes wrong on a new machine, and it used to leave
    // nothing behind. Only a count of the other windows: their titles are the
    // user's business and this file is made to be sent.
    journal.note('window-not-found', {
      profileId: profile.id,
      profileName: profile.name,
      titleNeedle: profile.windowTitle,
      askedFor: hwnd ?? null,
      openWindows: wins.length,
    });
    // macOS hides other apps' window titles without Screen Recording; say that
    // rather than "no such window".
    if (native.screenBlocked()) throw new Error(native.error() ?? 'Screen Recording is off for Krypt Poker+.');
    throw new Error(profile.windowTitle ? `No open window has "${profile.windowTitle}" in its title.` : 'Pick the table window.');
  }
  if (active && target && target.hwnd !== win.hwnd) active = false;
  const changed = !target || target.hwnd !== win.hwnd || target.profile.id !== profile.id;
  target = { profile, hwnd: win.hwnd, title: win.title };
  lastCrops = new Map();
  lastRead = null;
  pendingCards = [];
  repairTried.clear();
  reader.invalidate();
  ledger.reset();
  lastLedger = null;
  turnLearner.reset();
  message = `Looking at "${win.title}".`;
  if (changed) {
    resetStats();
    journal.resetGates();
    journal.note('window', {
      ...siteRecord(),
      windowSize: { w: win.w, h: win.h },
    });
    // macOS: ask for the three permissions now, at a moment the user chose,
    // and record which capture/OCR paths this Mac actually has.
    if (process.platform === 'darwin') {
      void native.prepareMac().then(async () => journal.note('mac-helper', { ...(await native.macInfo()), ocrMs: winocr.recentTimings().slice(-5) }));
    }
  }
  if (winocr.supported()) void winocr.warmUp();
  return status();
}

export { target_ as target };

export function openMacPane(which: string): void {
  if (which === 'screen' || which === 'accessibility' || which === 'automation') void native.openPrivacyPane(which);
}

export function repairMacPermissions(): void {
  journal.note('mac-repair-permissions', {});
  native.repairMacPermissions('cc.krypt.poker.plus');
}

/** Make this reader the table the app plays through. */
export function activate(): VisionStatus {
  if (!target) throw new Error('Pick a profile and its window first.');
  const problems = profileProblems(target.profile);
  if (problems.length) {
    journal.note('activate-refused', { ...siteRecord(), problems });
    throw new Error(`The profile is not complete yet: ${problems.join(' ')}`);
  }
  active = true;
  message = `Playing through the screen reader on "${target.title}".`;
  logger.warn(`[vision] active on "${target.title}" with profile "${target.profile.name}"`);
  journal.note('activate', siteRecord());
  // macOS: Accessibility and Automation prompts now, not on the first raise.
  void native.prepareMac();
  return status();
}

export function deactivate(): VisionStatus {
  if (active) flushStats('deactivated');
  active = false;
  message = target ? `Looking at "${target.title}" (not playing through it).` : 'Not set up.';
  return status();
}

export function detach(): void {
  if (target) flushStats('detached');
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

export function connectionState(): {
  connected: boolean;
  frameFound: boolean;
  pageUrl: string | null;
  frameUrl: string | null;
  message: string;
} {
  return {
    connected: isActive(),
    frameFound: isActive(),
    pageUrl: target ? `vision://${target.profile.name}` : null,
    frameUrl: target?.title ?? null,
    message,
  };
}

// ── Reading ─────────────────────────────────────────────────────────────────

async function windowRect(): Promise<{
  x: number;
  y: number;
  w: number;
  h: number;
}> {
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
    ...(rd.match?.parts
      ? {
          parts: {
            whole: Math.round(rd.match.parts.whole * 1000) / 1000,
            rank: Math.round(rd.match.parts.rank * 1000) / 1000,
            suit: Math.round(rd.match.parts.suit * 1000) / 1000,
          },
        }
      : {}),
  };
}

export async function readAll(heroName = ''): Promise<VisionReadResult> {
  let r: VisionReadResult;
  try {
    r = await readAllInner(heroName);
  } catch (err) {
    stats.failed++;
    const msg = (err as Error).message;
    // The same failure on every pass is one line, restated every few minutes.
    if (journal.noteOnChange('read', `failed:${msg}`, 'read-failed', { error: msg, window: target?.title ?? null }, 5_000)) {
      // A covered or vanished window has no picture worth keeping; anything
      // else might, and the grab simply fails if it does not.
      journal.shot('read-failed', diagnosticPng);
    }
    throw err;
  }
  stats.reads++;
  const unknown = r.regions.filter((v) => v.unknown > 0 || (v.kind === 'card' && v.value === null && !v.blank)).map((v) => v.id);
  for (const id of unknown) stats.unknownByRegion.set(id, (stats.unknownByRegion.get(id) ?? 0) + 1);
  if (r.warnings.length || unknown.length) stats.withProblems++;
  stats.msTotal += r.ms.total;
  const signature = JSON.stringify([r.warnings, unknown]);
  const wrote = journal.noteOnChange(
    'read',
    signature,
    r.warnings.length || unknown.length ? 'read-problems' : 'read-clean',
    {
      warnings: r.warnings,
      unreadRegions: unknown.map((id) => {
        const v = r.regions.find((x) => x.id === id)!;
        return {
          id,
          kind: v.kind,
          value: v.value,
          unknown: v.unknown,
          nearest: v.nearest,
          distance: v.distance,
          parts: v.parts,
        };
      }),
      turn: r.notes.turn,
      buttons: r.notes.buttonLabels,
      window: r.window,
      ms: r.ms.total,
    },
    15_000,
  );
  if (wrote && (r.warnings.length || unknown.length)) journal.shot('read-problems', diagnosticPng);
  if (Date.now() - stats.lastFlush > 5 * 60_000) flushStats('periodic');
  return r;
}

// ── What the reader says about itself ───────────────────────────────────────

interface ReadStats {
  since: number;
  lastFlush: number;
  reads: number;
  failed: number;
  withProblems: number;
  msTotal: number;
  unknownByRegion: Map<string, number>;
  presses: number;
  refusedPresses: number;
}

function freshStats(): ReadStats {
  const now = Date.now();
  return {
    since: now,
    lastFlush: now,
    reads: 0,
    failed: 0,
    withProblems: 0,
    msTotal: 0,
    unknownByRegion: new Map(),
    presses: 0,
    refusedPresses: 0,
  };
}

let stats: ReadStats = freshStats();

function resetStats(): void {
  stats = freshStats();
}

/** The tallies since the window was picked, in a shape that can be written down. */
export function readStats(): Record<string, unknown> {
  const worst = [...stats.unknownByRegion.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  return {
    sinceMs: Date.now() - stats.since,
    reads: stats.reads,
    failedReads: stats.failed,
    readsWithProblems: stats.withProblems,
    meanReadMs: stats.reads ? Math.round(stats.msTotal / stats.reads) : null,
    // Which boxes could not be read, and on how many passes: the list that says
    // what to redraw or re-teach on a site nobody here has seen.
    unreadByRegion: Object.fromEntries(worst),
    presses: stats.presses,
    refusedPresses: stats.refusedPresses,
  };
}

/** Write the tallies to the journal (and the session, when one is open). */
export function flushStats(why: string): void {
  stats.lastFlush = Date.now();
  if (stats.reads + stats.failed + stats.presses + stats.refusedPresses === 0) return;
  journal.note('read-stats', { why, ...siteRecord(), ...readStats() });
}

/**
 * What this reader is pointed at, for the record.
 *
 * A screen-read session has no URL. The profile name is whatever the user
 * typed — "New site", often — so the window title is the best name the site
 * has, and the profile's shape (how many seats and buttons, whether it can
 * tell whose turn it is, what was guessed) is what says how far setup got.
 */
export function siteRecord(): Record<string, unknown> {
  if (!target) return { targeted: false };
  const p = target.profile;
  const b = books.get(p.id);
  let glyphs: number | null = null;
  try {
    glyphs = b ? bookSummary(p.id).glyphs : null;
  } catch {
    glyphs = null;
  }
  return {
    targeted: true,
    active,
    profileId: p.id,
    profileName: p.name,
    windowTitle: target.title,
    titleNeedle: p.windowTitle,
    refSize: p.refSize,
    seats: p.seats.length,
    heroSeat: p.heroSeat,
    buttons: p.buttons.map((x) => x.id),
    boardSlots: p.board.length,
    heroCardSlots: p.heroCards.length,
    hasPot: !!p.pot,
    hasBlindsRegion: !!p.blinds,
    typedStake: p.stake ?? null,
    amountsInBB: p.amountsInBB ?? false,
    hasTurnMarker: !!p.turn,
    barOnlyOnTurn: p.barOnlyOnTurn ?? false,
    canTellTurn: canTellTurn(p),
    barOnlyOnTurnLearned: p.barOnlyOnTurnLearned ?? false,
    betsFromStacks: p.seats.some((s) => !s.bet),
    ledger: ledgerState(),
    hasBetInput: !!p.betInput,
    polarity: p.polarity ?? 'auto',
    guessed: p.guessed ?? [],
    problems: profileProblems(p),
    taughtGlyphs: glyphs,
    ocr: winocr.supported(),
  };
}

async function readAllInner(heroName = ''): Promise<VisionReadResult> {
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
  const { raw, notes } = assemble({
    profile: p,
    readings,
    win,
    heroName,
    at: Date.now(),
  });
  applyLedger(p, raw, readings);
  learnTurn(p, raw, readings);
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
    ms: {
      capture: captured - started,
      recognise: done - captured,
      total: done - started,
    },
    window: win,
    warnings,
  };
  return lastRead;
}

/**
 * Fill in the bets the site does not print, from how the stacks moved.
 *
 * Only for seats with no bet box: a bet that is printed and read always wins.
 * A seat the ledger cannot account for stays null, which leaves the price
 * guard refusing exactly as before rather than acting on a guess.
 */
function applyLedger(p: SiteProfile, raw: RawTable, readings: Map<string, RegionReading>): void {
  if (p.seats.every((s) => !!s.bet)) return;
  const potR = readings.get('pot');
  const hero = raw.seats[p.heroSeat];
  const heroIds = hero ? hero.cards.filter((c) => c.startsWith('=')).map((c) => c.slice(1)) : [];
  const dealer = raw.seats.findIndex((s) => s.dealer);
  const out = ledger.observe({
    stacks: raw.seats.map((s) => (s.empty ? null : s.stack)),
    occupied: raw.seats.map((s) => !s.empty),
    boardCount: raw.board.length,
    pot: raw.pot,
    potBlank: !!potR && (potR.blank || !!potR.text?.empty),
    heroKey: heroIds.length === 2 ? heroIds.join('') : '',
    dealer: dealer >= 0 ? dealer : null,
    blinds: raw.smallBlind !== null && raw.bigBlind !== null ? { sb: raw.smallBlind, bb: raw.bigBlind } : null,
  });
  lastLedger = out;
  lastLedgerDealer = dealer >= 0 ? dealer : null;
  raw.seats.forEach((seat, k) => {
    if (p.seats[k]?.bet) return;
    const v = out.bets[k];
    if (v === null || v === undefined) return;
    seat.bet = v;
    seat.betSource = 'stacks';
  });
}

/** Whether the targeted profile can say whose turn it is, so a press can be made. */
export function canPress(): boolean {
  return !!target && canTellTurn(target.profile);
}

/** How the stack ledger stands, for the problem report and a blocked read. */
export function ledgerState(): {
  source: string | null;
  why: string | null;
  hand: number;
  startedBy: string | null;
  bets: Array<number | null>;
  dealer: number | null;
} | null {
  return lastLedger
    ? {
        source: lastLedger.source,
        why: lastLedger.why,
        hand: lastLedger.hand,
        startedBy: lastLedger.startedBy ?? null,
        // Seat by seat as the profile numbers them (0 = its first seat).
        bets: lastLedger.bets,
        dealer: lastLedgerDealer,
      }
    : null;
}

/**
 * Watch for a bar that is only drawn on hero's turn, and once it is certain,
 * say so in the profile — the one thing that otherwise stood between a working
 * read and a single press on a new site.
 */
function learnTurn(p: SiteProfile, raw: RawTable, readings: Map<string, RegionReading>): void {
  if (p.turn || p.barOnlyOnTurn || p.turnLearning === 'off' || p.buttons.length === 0) return;
  const hero = raw.seats[p.heroSeat];
  const heroHasCards = !!hero && (hero.cards.length > 0 || hero.faceDown > 0);
  const barEmpty = p.buttons.every((b) => {
    const r = readings.get(`button:${b.id}`);
    return !r || r.blank || !r.text || r.text.empty;
  });
  const tableSig = JSON.stringify([raw.pot, raw.board.length, raw.seats.map((x) => x.stack)]);
  const learned = turnLearner.observe({
    heroHasCards,
    barShown: raw.buttons.length > 0,
    barEmpty,
    tableSig,
  });
  if (!learned) return;
  try {
    saveProfile({ ...p, barOnlyOnTurn: true, barOnlyOnTurnLearned: true });
    logger.warn(`[vision] learned that "${p.name}" draws its action buttons only on your turn — presses are now allowed`);
    journal.note('learned-turn', {
      profileId: p.id,
      profileName: p.name,
      ...turnLearner.state(),
    });
  } catch (err) {
    logger.warn(`[vision] could not save the learned turn rule: ${(err as Error).message}`);
  }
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

/**
 * A picture for the problem report: the table, or nothing.
 *
 * Capture copies pixels off the screen, so a covered table window photographs
 * whatever covers it. The first live check (2026-12-01) put a different browser
 * window, address bar and all, into a file whose whole purpose is to be sent to
 * somebody else. So a diagnostic picture is only taken when the table is the
 * window on top across a grid of the whole client area (a point every ~95 px at
 * a typical size, far finer than the five points a read checks), and is
 * otherwise skipped. The journal line that asked for it is still written.
 */
export async function diagnosticPng(): Promise<Buffer | null> {
  if (!target) return null;
  try {
    const win = await windowRect();
    const COLS = 14;
    const ROWS = 10;
    const pts: Array<{ x: number; y: number }> = [];
    for (let iy = 0; iy < ROWS; iy++) {
      for (let ix = 0; ix < COLS; ix++)
        pts.push({
          x: win.x + (win.w * (ix + 0.5)) / COLS,
          y: win.y + (win.h * (iy + 0.5)) / ROWS,
        });
    }
    const ok = await native.onTop(target.hwnd, pts);
    if (ok.length !== pts.length || ok.some((v) => !v)) return null;
    return await native.png(win);
  } catch {
    return null;
  }
}

/** Calibration screenshot: the image plus the size the boxes will be drawn against. */
export async function calibrationShot(): Promise<{
  png: string;
  w: number;
  h: number;
  title: string;
}> {
  if (!target) throw new Error('No table window selected.');
  const win = await windowRect();
  const png = await native.png(win);
  return {
    png: `data:image/png;base64,${png.toString('base64')}`,
    w: win.w,
    h: win.h,
    title: target.title,
  };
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
async function grabWindow(): Promise<{
  bmp: Bitmap;
  win: { x: number; y: number; w: number; h: number };
}> {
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

/** How a watched detection is getting on, for the setup page to show. */
export interface DetectProgress {
  running: boolean;
  /** Seconds asked for; 0 for a one-screenshot detection. */
  seconds: number;
  startedAt: number;
  /** Screenshots kept so far (only ones that differ from the last are kept). */
  shots: number;
  /** Screenshots skipped because another window covered the table. */
  covered: number;
}

let detectProgressState: DetectProgress = { running: false, seconds: 0, startedAt: 0, shots: 0, covered: 0 };
let stopWatching = false;

export function detectProgress(): DetectProgress {
  return { ...detectProgressState };
}

/** Ends a watched detection early; it still detects from what it has seen. */
export function stopDetect(): boolean {
  if (!detectProgressState.running) return false;
  stopWatching = true;
  return true;
}

/** Share of a sparse pixel grid that changed by more than a little. */
function changedShare(a: Bitmap, b: Bitmap): number {
  if (a.w !== b.w || a.h !== b.h) return 1;
  let n = 0;
  let d = 0;
  for (let y = 4; y < a.h; y += 8) {
    for (let x = 4; x < a.w; x += 8) {
      const i = (y * a.w + x) * 4;
      n++;
      if (Math.abs(a.data[i] - b.data[i]) > 40 || Math.abs(a.data[i + 1] - b.data[i + 1]) > 40 || Math.abs(a.data[i + 2] - b.data[i + 2]) > 40) d++;
    }
  }
  return n ? d / n : 0;
}

const WATCH_MAX_SECONDS = 180;
const WATCH_MAX_FRAMES = 24;

/**
 * Find the layout of the targeted table, merge it onto the profile, and teach
 * everything the screenshots settle: the dealer chip, opponents' cards, empty
 * board slots and the font of every amount and button.
 *
 * With `watchSeconds` it watches the table for that long — a few hands —
 * instead of judging one moment: buttons are only labelled on your turn, the
 * board only exists after the flop, and the dealer chip is only ever at one
 * seat, so one screenshot never shows a whole table.
 */
export async function autoDetect(heroName = '', opts: { watchSeconds?: number } = {}): Promise<AutoDetectResult> {
  if (detectProgressState.running) throw new Error('Detection is already running.');
  // Setup is where an unfamiliar site fails first, and it used to fail into a
  // toast. Whatever happens here is written down, with a picture of the table.
  journal.shot('detect', diagnosticPng);
  const seconds = Math.max(0, Math.min(WATCH_MAX_SECONDS, Math.round(opts.watchSeconds ?? 0)));
  detectProgressState = { running: true, seconds, startedAt: Date.now(), shots: 0, covered: 0 };
  stopWatching = false;
  try {
    const r = await autoDetectInner(heroName, seconds);
    journal.note('detect', {
      ...siteRecord(),
      watchSeconds: seconds,
      shots: detectProgressState.shots,
      words: r.words,
      ms: r.ms,
      notes: r.notes,
      markersTaught: r.markersTaught,
      fontTaught: r.font.taught.length,
      fontSkipped: r.font.skipped,
    });
    return r;
  } catch (err) {
    journal.note('detect-failed', {
      ...siteRecord(),
      watchSeconds: seconds,
      error: (err as Error).message,
    });
    throw err;
  } finally {
    detectProgressState = { ...detectProgressState, running: false };
    stopWatching = false;
  }
}

/** Screenshots of the table over `seconds`, each read by Windows OCR as it is taken. */
async function watchFrames(seconds: number): Promise<DetectFrame[]> {
  const frames: DetectFrame[] = [];
  const end = Date.now() + seconds * 1000;
  const every = Math.max(2000, Math.round((seconds * 1000) / WATCH_MAX_FRAMES));
  let lastError: Error | null = null;
  while (!stopWatching && (Date.now() < end || frames.length === 0)) {
    const t0 = Date.now();
    try {
      const { bmp } = await grabWindow();
      const prev = frames[frames.length - 1]?.bitmap;
      // The window was resized: what was seen so far is a different layout.
      if (prev && (prev.w !== bmp.w || prev.h !== bmp.h)) frames.length = 0;
      if (!prev || changedShare(prev, bmp) > 0.003 || prev.w !== bmp.w) {
        frames.push({ bitmap: bmp, words: await autosetup.ocrWindow(bmp) });
        if (frames.length > WATCH_MAX_FRAMES) frames.splice(1, 1);
        detectProgressState.shots = frames.length;
      }
    } catch (err) {
      // Something covered the table for a moment: skip that screenshot.
      lastError = err as Error;
      detectProgressState.covered++;
      if (Date.now() >= end && frames.length === 0) throw lastError;
    }
    // Never spin: wait out the interval, or what is left of the watch. Past
    // the end with nothing kept there is one more try a whole interval later
    // (a covered table used to be retried as fast as the loop could go).
    const left = end - Date.now();
    const wait = Math.max(0, Math.min(every - (Date.now() - t0), left > 0 ? left : every));
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
  if (!frames.length) throw lastError ?? new Error('No screenshot of the table could be taken.');
  return frames;
}

async function autoDetectInner(heroName: string, seconds: number): Promise<AutoDetectResult> {
  if (!target) throw new Error('Pick the table window first.');
  if (!winocr.supported()) throw new Error(`Automatic setup needs the system OCR engine, which is not available on ${process.platform}.`);
  let bmp: Bitmap;
  let out: autosetup.DetectOutcome;
  if (seconds > 0) {
    const t0 = Date.now();
    const frames = await watchFrames(seconds);
    bmp = frames[frames.length - 1].bitmap;
    out = autosetup.detectFrames(target.profile, frames, target.title, heroName, Date.now() - t0);
  } else {
    bmp = (await grabWindow()).bmp;
    detectProgressState.shots = 1;
    out = await autosetup.detect(target.profile, bmp, target.title, heroName);
  }
  // Cards waiting to be named were cut from the old boxes; the new ones queue their own.
  pendingCards = [];
  const p = saveProfile({
    ...out.profile,
    windowTitle: target.profile.windowTitle || target.title,
  });
  const b = booksFor(p.id);
  const markersTaught = autosetup.teachFromShot(p, bmp, out.result, b);
  const font = await autosetup.teachText(p, cropsOf(p, bmp), b);
  saveBooks(p.id);
  logger.info(
    `[vision] auto-detect on "${target.title}": ${out.words} words, ${out.ms}ms; font taught ${font.taught.length}, skipped ${font.skipped.length}`,
  );
  return {
    profile: p,
    notes: out.result.notes,
    guessed: p.guessed ?? [],
    markersTaught,
    font,
    words: out.words,
    ms: out.ms,
  };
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
    const hits: Array<{
      id: string;
      at: NonNullable<ReturnType<typeof findMarker>>;
    }> = [];
    for (const id of guessed) {
      const ref = refs.get(id);
      if (!ref) continue;
      // The guess mirrors the seat where the chip was first seen, and some
      // clients draw the chip on the same side of every nameplate rather than
      // the side facing the middle (247freepoker, live 2026-12-02: the chip sat
      // right of the left-hand seats' plates, the guess left of them, out of
      // reach for good). So the spot on the other side of the seat's stack box
      // is searched as well.
      const px = autosetup.regionPixels(ref, bmp);
      const n = Number(/^seat(\d+)\./.exec(id)?.[1] ?? 0) - 1;
      const stack = p.seats[n]?.stack;
      const tries = [px];
      if (stack) {
        const cx = (stack.x + stack.w / 2) * bmp.w;
        tries.push({ ...px, x: Math.round(2 * cx - (px.x + px.w)) });
      }
      for (const t of tries) {
        const at = findMarker(bmp, t, b.patterns, ref.group);
        if (at && !hits.some((h) => h.id === id && h.at.d <= at.d)) {
          const k = hits.findIndex((h) => h.id === id);
          if (k >= 0) hits.splice(k, 1);
          hits.push({ id, at });
        }
      }
    }
    hits.sort((x, y) => x.at.d - y.at.d);
    if (!hits.length || (hits[1] && hits[1].at.d < hits[0].at.d * 1.5)) return;
    const { id, at } = hits[0];
    if (target?.profile.id !== p.id) return;
    const cur = target.profile;
    const n = Number(/^seat(\d+)\./.exec(id)![1]) - 1;
    const seats = cur.seats.map((s, i) =>
      i === n
        ? {
            ...s,
            dealer: {
              x: at.x / bmp.w,
              y: at.y / bmp.h,
              w: at.w / bmp.w,
              h: at.h / bmp.h,
            },
          }
        : s,
    );
    saveProfile({
      ...cur,
      seats,
      guessed: (cur.guessed ?? []).filter((g) => g !== id),
    });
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
    pending: pendingCards.map(({ v, ...rest }) => ({
      ...rest,
      rankHint: target ? rankHint(booksFor(target.profile.id).patterns, rest.group, v) : null,
    })),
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
  // A rank or suit named here can complete cards still waiting: the 7c and the
  // Ks named reads the Kc. Those are read now and stop waiting.
  const before = pendingCards.length;
  pendingCards = pendingCards.filter((x) => b.patterns.classify(x.group, 'card', x.v).label === null);
  const alsoRead = before - pendingCards.length;
  saveBooks(target.profile.id);
  return {
    ok: true,
    message: `${c.label} learned as ${label}.${alsoRead ? ` ${alsoRead} other waiting card(s) now read from the ranks and suits named so far.` : ''}`,
  };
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
    if (!label)
      return {
        ok: false,
        message: `"${a}" is not a card. Use e.g. "Ah", "Td", "none" or "back".`,
      };
    b.patterns.learn(ref.group, label, patternVector(bmp, 'card'));
    result = { ok: true, message: `${ref.label} learned as ${label}.` };
  } else if (ref.kind === 'flag') {
    const lower = a.toLowerCase();
    const label = ['on', 'yes', 'true', '1'].includes(lower) ? FLAG_ON : ['off', 'no', 'false', '0'].includes(lower) ? FLAG_OFF : null;
    if (!label) return { ok: false, message: 'A marker is "on" or "off".' };
    b.patterns.learn(ref.group, label, patternVector(bmp, 'flag'));
    result = { ok: true, message: `${ref.label} learned as ${label}.` };
  } else {
    return {
      ok: false,
      message: 'The amount box has nothing to learn — it is only clicked and typed into.',
    };
  }
  if (result.ok) saveBooks(p.id);
  return result;
}

export function problems(profileId: string): {
  problems: string[];
  hints: string[];
} {
  const p = profiles.find((x) => x.id === profileId);
  if (!p) return { problems: ['No such profile.'], hints: [] };
  return { problems: profileProblems(p), hints: profileHints(p) };
}

// ── Acting ──────────────────────────────────────────────────────────────────

/**
 * Between arriving over a button and checking that nothing covers it. Longer
 * than the HUD's 120 ms hover poll: with the cursor parked, whatever the HUD
 * decided about taking the mouse has settled before the check, so the check
 * describes the moment of the click (it used to run before the glide).
 */
const SETTLE_MIN_MS = 150;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, Math.max(0, ms)));
}

function between(rng: Rng, lo: number, hi: number): number {
  return lo + (hi - lo) * rng();
}

function formatAmount(v: number): string {
  return String(Math.round(v * 100) / 100);
}

/** Whether two button labels say the same thing once the amounts are taken out. */
function sameVerb(a: string, b: string): boolean {
  const words = (s: string): string =>
    s
      .toLowerCase()
      .replace(/[^a-z]+/g, ' ')
      .trim();
  return words(a) === words(b);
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
  const outcome = await actInner(plan);
  if (plan.dryRun) return outcome;
  if (outcome.ok) {
    stats.presses++;
    return outcome;
  }
  stats.refusedPresses++;
  // A refusal is the reader declining to press, which is the right behaviour
  // and also exactly what a user reports as "it just sat there". The buttons
  // it could and could not read go with it.
  const wrote = journal.noteOnChange(
    'press',
    `${plan.action}:${outcome.message}`,
    'press-refused',
    {
      action: plan.action,
      preset: plan.preset ?? null,
      amount: plan.amount ?? null,
      message: outcome.message,
      available: outcome.available,
      presets: outcome.presets,
      probe: (outcome.probe ?? []).slice(0, 12),
    },
    3_000,
  );
  // The prompts the loop tries on every pass (reveal cards, sit back in) miss
  // most of the time by design; a picture of those is a picture of nothing.
  if (wrote && !['OPEN', 'SIT-BACK', 'DEAL-ACCEPT', 'DEAL-DECLINE'].includes(plan.action)) journal.shot('press-refused', diagnosticPng);
  return outcome;
}

async function actInner(plan: ActionPlan): Promise<ActionOutcome> {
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

  // Nothing that costs chips is pressed on a profile that cannot say whose
  // turn it is. The reader used to take any readable verb in a button box as
  // "our turn", which on a client with pre-select checkboxes is every pass.
  const passiveAction = ['OPEN', 'SIT-BACK', 'DEAL-ACCEPT', 'DEAL-DECLINE'].includes(plan.action);
  if (!passiveAction && !plan.dryRun && !canTellTurn(p)) {
    return blank(
      'This site profile cannot tell whose turn it is: draw the "your turn" marker, or confirm on the Any Site page that the buttons only appear on your turn. Nothing was pressed.',
    );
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

  type Step = { kind: 'click'; id: string; label: string } | { kind: 'type'; amount: number } | { kind: 'confirm' };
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
        const raw = lastRead?.raw ?? null;
        const typed = typedAmount(plan.amount, raw ? (raw.seats[raw.heroIndex]?.bet ?? null) : null, {
          added: p.amountIsAdded === true,
          smallBlind: raw?.smallBlind ?? null,
          bigBlind: raw?.bigBlind ?? null,
        });
        if (typed === null) {
          return blank(
            p.amountIsAdded
              ? `This site's amount box takes the chips to add, and what you already have in front of you could not be read. Nothing was pressed.`
              : `${plan.amount} is not an amount that can be typed. Nothing was pressed.`,
            { available },
          );
        }
        steps.push({ kind: 'type', amount: typed });
        sized = true;
      }
      if (!sized && plan.preset) return missing(plan.preset);
      const confirm = find(RAISE_RE);
      if (!confirm) return missing(plan.action === 'BET' ? 'Bet' : 'Raise');
      steps.push({ kind: 'click', id: confirm, label: labels.get(confirm)! });
      if (!sized && plan.confirmStep) {
        if (!winocr.supported())
          return blank(
            'Raise opens a second step here, and finding its confirm needs text recognition, which is not available. Nothing was pressed.',
            { available },
          );
        steps.push({ kind: 'confirm' });
      }
    }
  }

  const planText = steps.map((s) => (s.kind === 'type' ? `type ${formatAmount(s.amount)}` : s.kind === 'confirm' ? 'confirm' : s.label));
  if (plan.dryRun) {
    return {
      ok: true,
      message: `Would press: ${planText.join(' → ')}`,
      clicked: [],
      plan: planText,
      available,
      presets: [],
      scanned: labels.size,
      probe: [],
    };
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

  /** What one box reads right now, as text — for checks made between steps. */
  const textNow = async (ref: RegionRef): Promise<{ text: string; unknown: number; empty: boolean } | null> => {
    const again = await capture([ref], win);
    const rd = reader.read({ ...ref, kind: 'text' }, again.get(ref.id)!, b, p.polarity ?? 'auto');
    return rd.text ?? null;
  };

  const clicked: string[] = [];
  try {
    // macOS: a click on a background window of the active browser can be
    // spent on making it key, pressing nothing. No-op on Windows.
    await native.ensureFront(target.hwnd);
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if (i > 0) await sleep(gap());
      if (s.kind === 'confirm') {
        const pressed = await pressConfirm(p, win, rng, press);
        clicked.push(pressed);
        continue;
      }
      if (s.kind === 'click') {
        const def = p.buttons.find((x) => x.id === s.id)!;
        // The labels were read once, before the first step. By a later step up
        // to a second has passed and the bar may be a different bar — the hand
        // ended, the clock ran out, a "Sit out" control now sits in that spot.
        // The click is by coordinate, so look again before it is spent.
        if (i > 0) {
          const ref = refs.find((r) => r.id === `button:${s.id}`);
          const now = ref ? await textNow(ref) : null;
          if (!now || now.empty) throw new Error(`the "${s.label}" button is no longer on screen`);
          // By its words, not its numbers: typing a size is supposed to change
          // the amount printed on the confirm button.
          if (!def.fixedLabel && now.unknown === 0 && now.text && !sameVerb(normalizeLabel(now.text), s.label)) {
            throw new Error(`the "${s.label}" button now reads "${normalizeLabel(now.text)}"`);
          }
        }
        const pt = pointIn(toScreen(def.rect, win));
        // Checked at the exact pixel, at the moment of pressing: a popup that
        // appeared since the read would otherwise take the click.
        await native.glide(pt.x, pt.y, between(rng, 110, 320));
        await sleep(between(rng, SETTLE_MIN_MS, SETTLE_MIN_MS + 80));
        const [mine] = await native.onTop(target.hwnd, [pt]);
        if (!mine) throw new Error(`something is covering the "${s.label}" button`);
        await native.click(pt.x, pt.y, press());
        clicked.push(s.label);
      } else {
        const pt = pointIn(toScreen(p.betInput!, win));
        await native.glide(pt.x, pt.y, between(rng, 110, 320));
        await sleep(between(rng, SETTLE_MIN_MS, SETTLE_MIN_MS + 80));
        const [mine] = await native.onTop(target.hwnd, [pt]);
        if (!mine) throw new Error('something is covering the amount box');
        await native.click(pt.x, pt.y, press());
        await sleep(between(rng, 60, 160));
        // macOS sends keys to the front app, not the clicked window: never type
        // select-all + backspace into whatever else might be in front.
        await native.assertFront(target.hwnd);
        await native.key('ctrl+a');
        await native.key('backspace');
        const text = formatAmount(s.amount);
        await native.typeText(text, keyDelay());
        clicked.push(`type ${text}`);
        // Read the box back before anything confirms it. The keystrokes can go
        // nowhere (the click did not focus the box), or land in a box that
        // drops the decimal point or wants a decimal comma — 47.4 becomes 474
        // — and the confirm button would send whatever is in there. When the
        // box cannot be read (a caret, an untaught input font) this says
        // nothing either way, and the check after the action is what is left.
        await sleep(between(rng, 90, 170));
        const boxRef = regionsOf(p).find((r) => r.id === 'betInput');
        const shown = boxRef ? await textNow(boxRef) : null;
        const shownAmount = shown && !shown.empty ? parseAmount(shown) : null;
        if (shown && shown.empty) throw new Error(`typed ${text} but the amount box is empty`);
        if (shownAmount !== null && Math.abs(shownAmount - s.amount) > Math.max(0.011, s.amount * 0.01)) {
          throw new Error(`typed ${text} but the amount box shows ${shownAmount}`);
        }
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
  return {
    ok: true,
    message: clicked.join(' → '),
    clicked,
    plan: planText,
    available,
    presets: [],
    scanned: labels.size,
    probe: [],
  };
}

/**
 * The second press of a two-step raise (see @shared/vision/confirm): read the
 * words around the action bar, press the confirm the panel drew, and check the
 * panel went away. Throws, with the reason, when any of that fails; the panel
 * is then left open for the person to finish, since closing it means knowing a
 * control this site has not shown us.
 */
async function pressConfirm(p: SiteProfile, win: { x: number; y: number; w: number; h: number }, rng: Rng, press: () => number): Promise<string> {
  // The bottom part of the window: the bar's row and a margin above it.
  const look = async (): Promise<{ words: OcrWord2[]; known: PxRect[] }> => {
    const { bmp } = await grabWindow();
    const known: PxRect[] = p.buttons.map((b) => ({
      x: b.rect.x * bmp.w,
      y: b.rect.y * bmp.h,
      w: b.rect.w * bmp.w,
      h: b.rect.h * bmp.h,
    }));
    const barTop = known.length ? Math.min(...known.map((k) => k.y)) : bmp.h * 0.6;
    const y0 = Math.max(0, Math.round(barTop - bmp.h * 0.15));
    const part = cropBitmap(bmp, 0, y0, bmp.w, bmp.h - y0);
    const lines = await winocr.recognize(part, { scale: 2 });
    const words = lines.flatMap((l) => l.words.map((w) => ({ ...w, y: w.y + y0 })));
    return { words, known };
  };
  let seen: { words: OcrWord2[]; known: PxRect[] } | null = null;
  let target_: OcrWord2 | null = null;
  // The panel may still be sliding in: a few looks, briefly apart.
  for (let tries = 0; tries < 4 && !target_; tries++) {
    await sleep(between(rng, 260, 420));
    seen = await look();
    target_ = findConfirm(seen.words, seen.known);
  }
  // The session stops on this. On a client with no turn clock the panel then
  // sits open and the hand never moves, so the message says what to do.
  if (!target_ || !seen) {
    throw new Error(
      'pressed Raise, but no confirm button (OK, Confirm, Bet…) appeared. The raise panel may still be open on the table: finish or cancel it by hand, then send a problem report so this site can be fixed',
    );
  }
  const amount = panelAmount(seen.words, target_, seen.known);
  const pt = {
    x: win.x + target_.x + target_.w * between(rng, 0.3, 0.7),
    y: win.y + target_.y + target_.h * between(rng, 0.3, 0.7),
  };
  if (!target) throw new Error('the table window is no longer targeted');
  await native.glide(pt.x, pt.y, between(rng, 110, 320));
  await sleep(between(rng, SETTLE_MIN_MS, SETTLE_MIN_MS + 80));
  const [mine] = await native.onTop(target.hwnd, [pt]);
  if (!mine) throw new Error(`something is covering the "${target_.text}" button`);
  await native.click(pt.x, pt.y, press());
  // Gone means it took. Still there means the click did nothing.
  await sleep(between(rng, 450, 650));
  const after = await look();
  const still = findConfirm(after.words, after.known);
  if (still && Math.abs(still.x - target_.x) < target_.w && Math.abs(still.y - target_.y) < target_.h) {
    throw new Error(`pressed "${target_.text}" but the raise panel is still open`);
  }
  journal.note('confirm-step', {
    word: target_.text,
    amount,
    at: { x: target_.x, y: target_.y },
  });
  return amount !== null ? `${target_.text} (${formatAmount(amount)})` : target_.text;
}

type OcrWord2 = { text: string; x: number; y: number; w: number; h: number };

/**
 * Between hands: if the table is waiting for a click ("Press anywhere to
 * continue"), click it. Returns what was clicked, or null when there was no
 * such prompt (or no way to look for one). The autopilot calls this only while
 * the bar has been gone for a while, and not often: one window read by Windows
 * OCR each time.
 */
let continueAttempts = 0;

export async function pressContinue(): Promise<string | null> {
  if (!target || !winocr.supported()) return null;
  const p = target.profile;
  const { bmp, win } = await grabWindow();
  const lines = await winocr.recognize(bmp, { scale: 1.5 });
  // The bar's boxes are NOT excluded: this is only asked while the bar is
  // hidden, and 247freepoker prints its prompt right where Fold and Check
  // sit during a hand (live, 2026-12-02).
  const hit = findContinue(lines, []);
  if (!hit) {
    continueAttempts = 0;
    return null;
  }
  const rng = actRng;
  const known: PxRect[] = p.buttons.map((b) => ({ x: b.rect.x * bmp.w, y: b.rect.y * bmp.h, w: b.rect.w * bmp.w, h: b.rect.h * bmp.h }));
  const at = continuePoint(hit, known, continueAttempts++, () => rng());
  const pt = { x: win.x + at.x, y: win.y + at.y };
  await native.ensureFront(target.hwnd);
  await native.glide(pt.x, pt.y, between(rng, 140, 380));
  await sleep(between(rng, SETTLE_MIN_MS, SETTLE_MIN_MS + 90));
  const [mine] = await native.onTop(target.hwnd, [pt]);
  if (!mine) throw new Error(`something is covering the "${hit.text}" prompt`);
  await native.click(pt.x, pt.y, between(rng, 50, 110));
  journal.note('continue-click', { text: hit.text, attempt: continueAttempts, at: { x: Math.round(at.x), y: Math.round(at.y) } });
  return hit.text;
}

export function shutdown(): void {
  native.shutdown();
  winocr.shutdown();
}
