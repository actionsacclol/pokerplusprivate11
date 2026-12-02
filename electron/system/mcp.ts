/**
 * AI access: the app as an MCP server.
 *
 * An outside AI — Cursor, Claude Code, Claude Desktop, Codex, anything that
 * speaks the Model Context Protocol — connects here and gets the app's eyes
 * and hands as tools: read the table, ask the engine, press a button, run the
 * autopilot, write a strategy and measure it on the simulator and on the
 * user's own recorded hands. The protocol itself is in shared/mcp/protocol.ts
 * and knows nothing of Electron; this file is the socket, the auth and the
 * tools.
 *
 * Local only, and off by default. The server binds 127.0.0.1 and refuses any
 * request without the bearer token the AI Access page shows. Reading and
 * strategy authoring need nothing more; anything that moves money — `act`,
 * `autopilot start`, the session limits — additionally needs the user's
 * "allow actions" switch and the same licence the autopilot needs. Clients
 * that can only spawn a command go through the bridge script this file writes
 * next to the settings.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { app } from 'electron';
import {
  BLUFF_MAX_LEVEL,
  BLUFF_MIN_LEVEL,
  BUILT_IN_PROFILES,
  PROFILE_LIMITS,
  type AppSettings,
  type DomTable,
  type McpStatus,
  type SerialisedDecision,
  type StrategyProfile,
} from '@shared/types';
import { McpDispatcher, ToolError, type JsonSchema, type McpResource, type McpTool, type ToolAnnotations } from '@shared/mcp/protocol';
import { BRIDGE_SOURCE, SERVER_INSTRUCTIONS, findingsGuide, strategyGuide, toolsGuide } from '@shared/mcp/guide';
import { actionView, bbText, stripChips } from '@shared/mcp/units';
import { Deadline, effectiveStack, heroCardsKnown, isRoutine, needsOpen, packetView, shouldSitBack, spotKey, type Spot as LiveSpot } from '@shared/mcp/live';
import { summariseSession } from '@shared/analysis/summary';
import type { RecordedDecision, ReplayCandidate, ReplayReport } from '@shared/analysis/replay';
import { activeProfile, allProfiles, profileNotes, RECOMMENDED_PROFILE_ID, tuningOfProfile } from '@shared/poker/profiles';
import { decide, streetOf, type Spot } from '@shared/poker/decision';
import { parseCards } from '@shared/poker/cards';
import {
  applyProfileCharts,
  CHART_KEYS,
  openRange,
  profileChartCount,
  seatOrder,
  shippedCharts,
  strategyPackVersion,
  validateChartOverrides,
  vsRaiseCharts,
  vsThreeBetCharts,
  type Position,
} from '@shared/poker/charts';
import { rangeGrid, rangePercent, type Range } from '@shared/poker/ranges';
import { DEFAULT_PRESET_DRIFT, describeSizing, presetTargetBB, presetsFromLabels } from '@shared/poker/sizing';
import { stableHash } from '@shared/stake/handState';
import { HandHistoryBuilder, type HHEvent } from '@shared/handHistory';
import { ALL_IN_RE } from '@shared/stake/labels';
import { commitsStack } from '@shared/stake/allin';
import type { ActionPlan } from '@shared/stake/actions';
import type { DuplicateStats, SimStats } from '@shared/sim';
import * as autopilot from './autopilot';
import * as engine from './engine';
import * as history from './handHistory';
import * as license from './license';
import { logger } from './logger';
import * as opponents from './opponents';
import * as recorder from './recorder';
import * as runHistory from './runHistory';
import * as stakeTable from './stakeTable';
import * as vision from './vision';
import { regionsOf, toScreen } from '@shared/vision/profile';
import type { ToolContent } from '@shared/mcp/protocol';
import * as store from './settings-store';

let getSettings: () => AppSettings = () => store.load();
let onSettingsChanged: (settings: AppSettings) => void = () => {};
let server: http.Server | null = null;
let listening = false;
let boundPort = 0;
let lastError: string | null = null;
let calls = 0;
let lastCallAt: number | null = null;
let dispatcher: McpDispatcher | null = null;
/** One heavy job at a time; the worker is the one thing here that costs real CPU. */
let workerBusy = false;

const POSITIONS: Position[] = ['UTG', 'UTG1', 'UTG2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const STAKES = ['0.01/0.02', '0.05/0.1', '0.1/0.2', '0.25/0.5', '0.5/1'];
const MAX_BODY = 4 * 1024 * 1024;
const NOTES_CAP = 512 * 1024;

type Ev = Record<string, unknown>;

export function init(get: () => AppSettings, changed: (settings: AppSettings) => void = () => {}): void {
  getSettings = get;
  onSettingsChanged = changed;
  dispatcher = new McpDispatcher({
    serverInfo: { name: 'krypt-poker-plus', version: app.getVersion() },
    instructions: SERVER_INSTRUCTIONS,
    tools: tools(),
    resources: resources(),
    onCall: (tool, ok, client) => {
      logger.info(`[mcp] ${tool} ${ok ? 'ok' : 'failed'}${client ? ` (${client})` : ''}`);
    },
  });
}

/** Start, stop or move the server to match the settings. Safe to call often. */
export async function applySettings(): Promise<void> {
  const s = getSettings();
  if (!s.mcp.token) {
    store.update({ mcp: { ...s.mcp, token: newToken() } });
  }
  const now = getSettings();
  if (!now.mcp.enabled) {
    await stop();
    return;
  }
  if (server && listening && boundPort === now.mcp.port) return;
  await stop();
  writeBridge();
  listen(now.mcp.port);
}

export async function stop(): Promise<void> {
  // An armed deadline must not outlive the connection that asked for it.
  deadline.reset();
  const s = server;
  server = null;
  listening = false;
  boundPort = 0;
  if (!s) return;
  await new Promise<void>((resolve) => s.close(() => resolve()));
  logger.info('[mcp] server closed');
}

export async function regenerateToken(): Promise<void> {
  const s = getSettings();
  store.update({ mcp: { ...s.mcp, token: newToken() } });
  logger.info('[mcp] token regenerated');
}

export function status(): McpStatus {
  const s = getSettings();
  return {
    enabled: s.mcp.enabled,
    listening,
    port: s.mcp.port,
    url: `http://127.0.0.1:${s.mcp.port}/mcp`,
    bridgePath: bridgePath(),
    token: s.mcp.token,
    calls,
    lastCallAt,
    lastClient: dispatcher?.clientName ?? null,
    error: lastError,
    allowActions: s.mcp.allowActions,
    allowStrategyEdits: s.mcp.allowStrategyEdits,
    allowScreenCapture: s.mcp.allowScreenCapture,
  };
}

function newToken(): string {
  return randomBytes(24).toString('base64url');
}

function mcpDir(): string {
  return path.join(app.getPath('userData'), 'mcp');
}

function bridgePath(): string {
  return path.join(mcpDir(), 'krypt-poker-mcp.mjs');
}

function notesPath(): string {
  return path.join(mcpDir(), 'notes.md');
}

/** The stdio bridge, rewritten on every start so it always matches this build. */
function writeBridge(): void {
  try {
    fs.mkdirSync(mcpDir(), { recursive: true });
    fs.writeFileSync(bridgePath(), BRIDGE_SOURCE, 'utf8');
  } catch (err) {
    logger.warn(`[mcp] could not write the bridge script: ${(err as Error)?.message ?? err}`);
  }
}

/** A settings write made on an AI's behalf: through the store, then told to every window. */
function saveSettings(patch: Partial<AppSettings>): AppSettings {
  const next = store.update(patch);
  onSettingsChanged(next);
  return next;
}

function listen(port: number): void {
  const s = http.createServer((req, res) => {
    void handle(req, res).catch((err) => {
      logger.error(`[mcp] request failed: ${(err as Error)?.stack ?? err}`);
      if (!res.headersSent) json(res, 500, { error: 'internal error' });
    });
  });
  s.on('error', (err) => {
    lastError = (err as Error).message;
    listening = false;
    logger.error(`[mcp] cannot listen on 127.0.0.1:${port}: ${lastError}`);
  });
  s.listen(port, '127.0.0.1', () => {
    listening = true;
    boundPort = port;
    lastError = null;
    logger.info(`[mcp] listening on http://127.0.0.1:${port}/mcp`);
  });
  server = s;
}

// ── One request ───────────────────────────────────────────────────────────

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = req.url ?? '/';
  if (url !== '/mcp' && url !== '/mcp/') {
    json(res, 404, { error: 'The MCP endpoint is /mcp.' });
    return;
  }
  // DNS-rebinding guard: a page in a browser could otherwise post here. Real
  // MCP clients send no Origin at all.
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin !== 'null' && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    json(res, 403, { error: 'Origin not allowed.' });
    return;
  }
  if (req.method === 'GET') {
    // Server-initiated streams are not offered; the spec says to answer 405.
    res.writeHead(405, { Allow: 'POST, DELETE' });
    res.end();
    return;
  }
  if (req.method === 'DELETE') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST, DELETE' });
    res.end();
    return;
  }
  if (!authorised(req.headers.authorization)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Bearer realm="krypt-poker-plus"', 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'A bearer token is required. Copy it from the AI Access page.' }));
    return;
  }
  const body = await readBody(req);
  if (body === null) {
    json(res, 413, { error: 'Request body too large.' });
    return;
  }
  const d = dispatcher;
  if (!d) {
    json(res, 503, { error: 'Not initialised.' });
    return;
  }
  calls++;
  lastCallAt = Date.now();
  const reply = await d.handleText(body);
  if (reply === null) {
    res.writeHead(202);
    res.end();
    return;
  }
  json(res, 200, reply);
}

function authorised(header: string | undefined): boolean {
  const token = getSettings().mcp.token;
  if (!token || !header) return false;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return false;
  const given = Buffer.from(m[1]);
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}

function readBody(req: http.IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function json(res: http.ServerResponse, code: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) });
  res.end(text);
}

// ── What the AI sees ──────────────────────────────────────────────────────
//
// Big blinds and nothing else: see shared/mcp/units.ts.

/** get_table's shape version. 2: hand/turn ids, clock, legal sizes, seat status (2026-11-21). */
const TABLE_SCHEMA_VERSION = 2;

/** Ids an AI can pin a decision to, on every live reply. */
function idsOf(t: DomTable): Record<string, unknown> {
  const h = t.hand;
  return {
    tableId: t.tableId,
    handId: h?.handId ?? null,
    handNumber: h?.handNumber ?? null,
    turnId: h?.turnId ?? null,
    seq: h?.seq ?? null,
    stateHash: h?.stateHash ?? null,
  };
}

/**
 * The turn clock.
 *
 * Who is acting comes from the timer the client draws on that seat. The time
 * left is measured, not looked up: the reader sees only the fraction of the
 * bar remaining, and the length of a full bar varies (about 14 s for a betting
 * turn, shorter for other prompts), so seconds appear once two reads of the
 * same clock, at least 0.6 s apart, have given the rate. Before that
 * `fractionRemaining` is filled and `remainingMs` / `deadlineAt` are null —
 * not zero. Until 2026-12-01 none of this was readable at all: the reader was
 * testing the wrong element, and `onClock` was false in every row ever served.
 */
function clockView(t: DomTable, now = Date.now()): Record<string, unknown> {
  const c = t.clock ?? null;
  const marked = c?.seat ?? t.seats.find((s) => (s.onClock || s.active) && !s.empty)?.index ?? null;
  const since = t.hand?.heroTurnSince ?? null;
  const measured = c?.remainingMs ?? null;
  return {
    actingSeat: marked ?? (t.turn === 'ours' ? t.heroIndex : null),
    actingSeatSource: marked !== null ? 'seat-timer' : t.turn === 'ours' ? 'action-bar' : null,
    heroTurnObservedAt: since,
    heroTurnElapsedMs: since !== null ? now - since : null,
    fractionRemaining: c?.fractionRemaining ?? null,
    remainingMs: measured !== null && c?.deadlineAt != null ? Math.max(0, c.deadlineAt - now) : null,
    deadlineAt: c?.deadlineAt ?? null,
    totalMs: c?.totalMs ?? null,
    clockObservedAt: c?.observedSince ?? null,
    timeBank: t.timeBankSec != null ? { availableMs: t.timeBankSec * 1000, inUse: null } : null,
    note:
      marked === null
        ? 'Nobody is on the clock in this read.'
        : measured === null
          ? 'The clock is running but its speed has not been measured yet: read again at least 0.6s later in the same turn for remainingMs and deadlineAt. They are null, not zero.'
          : 'remainingMs is measured from how fast the client\u2019s own timer bar is shrinking in this turn. timeBank shows only on your own turn; whether it is in use is not readable (null).',
  };
}

interface PricedPreset {
  label: string;
  toBB: number | null;
  additionalBB: number | null;
  allIn: boolean;
  enabled: boolean;
}

/** Each sizing preset on screen with what it will put in, as a street total. */
function presetsPriced(t: DomTable): PricedPreset[] {
  const hero = t.seats[t.heroIndex];
  const heroBet = hero?.betBB ?? 0;
  const heroAll = hero ? hero.stackBB + hero.betBB : null;
  return (presetsFromLabels(t.presets) ?? []).map((p) => {
    const to = p.allIn ? heroAll : presetTargetBB(p, t.potBB, t.toCallBB);
    const toBB = to !== null ? r2(heroAll !== null && heroAll > 0 ? Math.min(to, heroAll) : to) : null;
    return {
      label: p.label,
      toBB,
      additionalBB: toBB !== null ? r2(Math.max(0, toBB - heroBet)) : null,
      allIn: !!p.allIn || (toBB !== null && heroAll !== null && heroAll > 0 && toBB >= heroAll - 0.005),
      enabled: true,
    };
  });
}

/** The buttons with both amount conventions, and BET/RAISE with their legal band and presets. */
function actionsView(t: DomTable): Array<Record<string, unknown>> {
  const hero = t.seats[t.heroIndex];
  const heroBet = hero?.betBB ?? 0;
  const heroAll = hero ? r2(hero.stackBB + hero.betBB) : null;
  const lim = t.hand?.betLimits ?? null;
  const presets = presetsPriced(t);
  const out: Array<Record<string, unknown>> = [];
  for (const b of t.buttons) {
    const a = actionView(b, t.chipsPerBB, heroBet);
    if (!a) continue;
    if (a.action !== 'BET' && a.action !== 'RAISE') {
      out.push({ ...a });
      continue;
    }
    out.push({
      ...a,
      minToBB: lim?.minBB != null ? r2(lim.minBB) : null,
      maxToBB: lim?.maxBB != null ? r2(lim.maxBB) : heroAll,
      stepBB: null,
      limitReason: lim?.maxBB != null && heroAll !== null && lim.maxBB < heroAll - 0.005 ? 'table_limit' : 'stack',
      canType: t.hasBetInput,
      presets,
    });
  }
  return out;
}

function tableView(t: DomTable): Record<string, unknown> {
  const h = t.hand;
  const hero = t.seats[t.heroIndex];
  const status = (i: number) => h?.seatStatus[i] ?? null;
  const streetBets = t.seats.reduce((a, s) => a + (s.empty ? 0 : s.betBB), 0);
  const stack = hero?.stackBB ?? t.heroStackBB;
  return {
    schemaVersion: TABLE_SCHEMA_VERSION,
    at: t.at,
    ...idsOf(t),
    view: h?.view ?? (t.seats.length ? 'table' : 'no_table'),
    phase: h?.phase ?? null,
    turn: t.turn,
    clock: clockView(t),
    board: t.board,
    ...(h?.runItTwice ? { boards: h.boards, runItTwice: true } : {}),
    boardComplete: h?.boardComplete ?? null,
    // The pot as the client prints it: the current street's chips are in it.
    potBB: r2(t.potBB),
    potIncludesStreetBets: true,
    streetBetsBB: r2(streetBets),
    potCollectedBB: r2(Math.max(0, t.potBB - streetBets)),
    // The price as printed; callAmountBB is what a call can actually cost.
    toCallBB: r2(t.toCallBB),
    callAmountBB: r2(stack > 0 ? Math.min(t.toCallBB, stack) : t.toCallBB),
    allInCall: stack > 0 && t.toCallBB > 0 && t.toCallBB >= stack - 0.005,
    anteBB: r2(t.anteBB),
    // False when the blinds did not read and the conversion to bb is a carry
    // or a guess: every amount below is then less certain than it looks.
    stakeVerified: t.bigBlind > 0 && !t.blindsCarried,
    dealtIn: t.dealtIn,
    buttonSeat: h && h.dealerSeat >= 0 ? h.dealerSeat : null,
    sbSeat: h && h.sbSeat >= 0 ? h.sbSeat : null,
    bbSeat: h && h.bbSeat >= 0 ? h.bbSeat : null,
    positionSource: h?.positionSource ?? null,
    positionsFrozen: h?.positionsFrozen ?? false,
    hero: {
      seat: t.heroIndex,
      identifiedBy: h?.heroIdentifiedBy ?? (t.heroIndex >= 0 ? 'username' : null),
      status: t.heroIndex < 0 ? 'not_seated' : t.sittingOut ? 'sitting_out' : (status(t.heroIndex)?.status ?? null),
      nameReadable: t.heroIndex >= 0 ? (status(t.heroIndex)?.nameReadable ?? null) : null,
      position: t.heroPosition,
      stackBB: r2(t.heroStackBB),
      stackReadable: t.heroStackReadable,
      betBB: r2(hero?.betBB ?? 0),
      folded: t.heroFolded,
      cards: t.heroIndex >= 0 ? (t.seats[t.heroIndex]?.cards ?? []) : [],
      cardsComplete: h?.holeCardsComplete ?? null,
      cardsFaceDown: t.cardsFaceDown,
      // The client's Open prompt is up, or hero's dealt cards cannot be read:
      // open_cards (or wait_for_turn) reveals them.
      openCardsRequired: needsOpen(t),
      sittingOut: t.sittingOut,
    },
    seats: t.seats
      .filter((s) => !s.empty)
      .map((s) => ({
        seat: s.index,
        name: s.name,
        status: status(s.index)?.status ?? null,
        nameReadable: status(s.index)?.nameReadable ?? null,
        stackBB: r2(s.stackBB),
        betBB: r2(s.betBB),
        position: s.position,
        dealtIn: s.dealtIn,
        folded: s.folded,
        onClock: s.onClock ?? s.active,
        dealer: s.dealer,
        hero: s.hero,
        cards: s.cards,
        badge: s.lastAction,
      })),
    handActions: handActionsFor(t),
    actions: actionsView(t),
    // Labels, as before; presetOptions prices each one.
    presets: (presetsFromLabels(t.presets) ?? []).map((p) => p.label),
    presetOptions: presetsPriced(t),
    hasBetInput: t.hasBetInput,
    confirmFold: t.confirmFold,
    // One warning names the carried stake in table currency.
    warnings: t.warnings.map((w) => w.replace(/\s*\([0-9.,]+\/[0-9.,]+\)/, '')),
    blocking: t.blocking,
    unknownCards: t.unknownCards,
  };
}

// ── The current hand's action history (inferred) ──────────────────────────
//
// The autopilot rebuilds everybody's hand history from its own reads; under
// MCP play nothing did, so get_table had a last-action badge per seat and no
// order or amounts. The same builder, fed from every read this server makes
// while the autopilot is off. Inferred from polled reads: an action between
// two reads is still found (chips moved, or the order passed a seat), but its
// moment is only as exact as the polling.

const mcpHistory = new HandHistoryBuilder();
let historyHand: number | null = null;
let historyActs: Array<Extract<HHEvent, { kind: 'act' }>> = [];
let historyAt = 0;

function feedHistory(t: DomTable): void {
  if (autopilot.isRunning()) return;
  if (t.at <= historyAt) return;
  historyAt = t.at;
  for (const ev of mcpHistory.feed({ ...t, smallBlind: 0.5, bigBlind: 1 })) {
    if (ev.kind === 'hand-start') {
      historyHand = ev.hand;
      historyActs = [];
    } else if (ev.kind === 'act' && ev.hand === historyHand) {
      historyActs.push(ev);
    }
    if (recorder.isRecording()) {
      const { kind, ...data } = ev;
      recorder.write(kind, { ...data, via: 'mcp-reader' });
    }
  }
}

function handActionsFor(t: DomTable): Array<Record<string, unknown>> {
  if (autopilot.isRunning() || !t.hand?.handId) return [];
  return historyActs.map((a, i) => ({
    seq: i + 1,
    street: a.street,
    seat: a.seat,
    name: a.name,
    type: a.action.toLowerCase(),
    amountBB: r2(a.amountBB),
    toBB: r2(a.toBB),
    at: a.at,
    source: 'inferred',
    via: a.via,
  }));
}

async function liveTable(): Promise<DomTable> {
  if (!stakeTable.isConnected()) throw new ToolError('NOT_CONNECTED', 'Not connected to a table. The user connects on the Browser page.');
  let t: DomTable;
  try {
    t = await stakeTable.read(getSettings().tableUsername);
  } catch (err) {
    throw new ToolError('NOT_CONNECTED', `The table could not be read: ${(err as Error).message}`, { reason: 'table_disconnected' });
  }
  feedHistory(t);
  return t;
}

function profileView(p: StrategyProfile, s: AppSettings): Record<string, unknown> {
  return {
    ...p,
    chartSlots: Object.keys(p.charts ?? {}),
    active: s.activeProfileId === p.id,
    notes: profileNotes(p, s).map((n) => ({ level: n.level, text: n.text })),
  };
}

function rangeView(range: Range): Record<string, unknown> {
  // Weights rounded to two places, the same coarsening the fingerprint uses,
  // so the served pack's per-licence watermark never leaves the process.
  const classes: Record<string, number> = {};
  for (const [cls, w] of range.weights) if (w > 0) classes[cls] = Math.round(w * 100) / 100;
  return {
    label: range.label,
    percent: Math.round(rangePercent(range) * 1000) / 10,
    classes,
    grid: rangeGrid(range).map((row) => row.map((c) => ({ cls: c.cls, weight: Math.round(c.weight * 100) / 100 }))),
  };
}

function statsView(s: SimStats | null): Record<string, unknown> | null {
  if (!s) return null;
  return {
    hands: s.hands,
    bb100: r2(s.bb100),
    ci95: r2(s.ci95),
    netBB: r2(s.netBB),
    vpip: r2(s.vpip),
    pfr: r2(s.pfr),
    showdownRate: r2(s.showdownRate),
    stackoffs: s.stackoffs,
    nonStackoff: s.nonStackoff,
    decisions: s.decisions,
  };
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Cards as "Ah Kd" or "AhKd" → the engine's card indexes. */
function cards(text: unknown, what: string): number[] {
  if (typeof text !== 'string') return [];
  const spaced = text.includes(' ') ? text : text.replace(/(..)/g, '$1 ').trim();
  const out = parseCards(spaced);
  if (spaced.trim() && out.length !== spaced.trim().split(/\s+/).length) throw new Error(`${what}: could not read "${text}" — write cards like "Ah Kd".`);
  return out;
}

function position(v: unknown, what: string): Position {
  if (typeof v === 'string' && (POSITIONS as string[]).includes(v)) return v as Position;
  throw new Error(`${what} must be one of ${POSITIONS.join(', ')}.`);
}

// ── The screen reader, for any poker site ─────────────────────────────────
//
// An AI with eyes is the fastest way to set up a new site: it can look at the
// table, propose every box, and name what each one shows. The reading itself
// stays the app's (fast, exact, refusing what it was not taught); the AI is the
// teacher, not the eyes on every hand.

function visionProfileOrThrow(id?: unknown): ReturnType<typeof vision.listProfiles>[number] {
  const want = typeof id === 'string' && id ? id : vision.status().profileId;
  const p = vision.listProfiles().find((x) => x.id === want);
  if (!p) throw new Error(want ? `No screen-reader profile "${want}".` : 'No profile selected: pass profileId, or call vision_target first.');
  return p;
}

function stripDataUrl(url: string): string {
  return url.replace(/^data:image\/png;base64,/, '');
}

function visionTools(): McpTool[] {
  return [
    {
      name: 'vision_status',
      description:
        'The screen reader (plays poker sites other than Stake by reading the screen): whether it is set up, which profile and window it is on, whether the app is playing through it, what the profile is still missing, and what has been taught so far.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: () => {
        const st = vision.status();
        const profiles = vision.listProfiles().map((p) => ({ id: p.id, name: p.name, windowTitle: p.windowTitle, seats: p.seats.length }));
        return {
          ...st,
          profiles,
          ...(st.profileId ? { checklist: vision.problems(st.profileId), taught: vision.bookSummary(st.profileId) } : {}),
        };
      },
    },
    {
      name: 'vision_windows',
      description: 'List the open windows the screen reader could look at (title and client size in pixels).',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: async () => {
        needScreenCapture();
        return (await vision.listWindows()).map((w) => ({ hwnd: w.hwnd, title: w.title, w: w.w, h: w.h }));
      },
    },
    {
      name: 'vision_profile',
      description:
        'Get or save a screen-reader site profile. A profile is boxes drawn over the table window, every box as fractions of the window client area (x, y, w, h all 0-1). ' +
        'Fields: id, name, windowTitle (text the window title contains), refSize {w,h}, heroSeat (index), seats [{stack, bet, dealer, cards, name}], pot, blinds or stake {smallBlind,bigBlind}, amountsInBB, ' +
        'board [5 boxes], heroCards [2 boxes], turn (a marker that looks different on your turn), buttons [{id, rect, fixedLabel?}] (what a button does is read from its label each pass), betInput, amountIsAdded (the amount box takes chips to add rather than the raise-to total), potIncludesBets. ' +
        'Omit profile to get the current one; pass profile to save (whole object). Saving changes no play.',
      inputSchema: {
        type: 'object',
        properties: {
          profileId: { type: 'string' },
          profile: { type: 'object', description: 'The full profile to save.' },
        },
        additionalProperties: false,
      },
      handler: (a) => {
        if (a.profile) {
          // Saving can change which window title the reader looks for.
          needScreenCapture();
          const saved = vision.saveProfile(a.profile);
          return { saved: saved.id, checklist: vision.problems(saved.id) };
        }
        const p = visionProfileOrThrow(a.profileId);
        return { profile: p, checklist: vision.problems(p.id) };
      },
    },
    {
      name: 'vision_target',
      description:
        "Point the screen reader at a profile and its table window (found by the profile's windowTitle, or pass hwnd from vision_windows). Calibration only: the app does not play through it until vision_play.",
      inputSchema: {
        type: 'object',
        required: ['profileId'],
        properties: { profileId: { type: 'string' }, hwnd: { type: 'string' } },
        additionalProperties: false,
      },
      handler: async (a) => {
        needScreenCapture();
        return vision.target(String(a.profileId), typeof a.hwnd === 'string' ? a.hwnd : null);
      },
    },
    {
      name: 'vision_screenshot',
      description:
        "A picture of the table window, with the profile's boxes listed in pixels. Pass region (an id from vision_read, e.g. \"seat3.stack\", \"board2\", \"button:right\") to get just what that box captured on the last read — use it to see what to teach.",
      inputSchema: {
        type: 'object',
        properties: { region: { type: 'string' } },
        additionalProperties: false,
      },
      handler: async (a): Promise<ToolContent> => {
        needScreenCapture();
        if (typeof a.region === 'string' && a.region) {
          const img = vision.regionImages([a.region])[a.region];
          if (!img) throw new Error(`No capture of "${a.region}" yet — call vision_read first.`);
          return {
            __content: [
              { type: 'image', data: stripDataUrl(img), mimeType: 'image/png' },
              { type: 'text', text: `Region ${a.region} as captured on the last read.` },
            ],
          };
        }
        const shot = await vision.calibrationShot();
        const st = vision.status();
        const p = st.profileId ? vision.listProfiles().find((x) => x.id === st.profileId) : null;
        const boxes = p ? regionsOf(p).map((r) => ({ id: r.id, ...toScreen(r.rect, { x: 0, y: 0, w: shot.w, h: shot.h }) })) : [];
        return {
          __content: [
            { type: 'image', data: stripDataUrl(shot.png), mimeType: 'image/png' },
            { type: 'text', text: JSON.stringify({ window: shot.title, size: { w: shot.w, h: shot.h }, boxesInPixels: boxes }) },
          ],
        };
      },
    },
    {
      name: 'vision_detect',
      description:
        'Find the targeted table\'s layout automatically (seats, stacks, bets, names, cards, board, pot, dealer chip, buttons) and teach its font. action "start" with seconds (0-180, default 60) watches the table that long — sit through two or three hands, since buttons are only labelled on your turn and the board only exists after a flop — then merges every screenshot; seconds 0 judges one screenshot. "start" returns at once: poll "status" until running is false to get the result, or "stop" to finish early with what it has seen.',
      inputSchema: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['start', 'status', 'stop'] },
          seconds: { type: 'number', minimum: 0, maximum: 180 },
        },
        additionalProperties: false,
      },
      handler: (a) => {
        needScreenCapture();
        const action = String(a.action);
        if (action === 'stop') return { stopping: vision.stopDetect(), progress: vision.detectProgress() };
        if (action === 'start') {
          if (vision.detectProgress().running) throw new Error('Detection is already running: poll status, or stop it.');
          const seconds = typeof a.seconds === 'number' && Number.isFinite(a.seconds) ? Math.max(0, Math.min(180, a.seconds)) : 60;
          lastDetect = { done: false };
          vision
            .autoDetect(getSettings().tableUsername, { watchSeconds: seconds })
            .then((r) => {
              lastDetect = {
                done: true,
                result: {
                  seats: r.profile.seats.length,
                  buttons: r.profile.buttons.map((b) => b.id),
                  board: r.profile.board.length,
                  heroCards: r.profile.heroCards.length,
                  notes: r.notes,
                  guessed: r.guessed,
                  markersTaught: r.markersTaught,
                  fontTaught: r.font.taught.length,
                  ms: r.ms,
                  checklist: vision.problems(r.profile.id),
                },
              };
            })
            .catch((err: Error) => {
              lastDetect = { done: true, error: err.message };
            });
          return { started: true, seconds, progress: vision.detectProgress() };
        }
        return { progress: vision.detectProgress(), ...lastDetect };
      },
    },
    {
      name: 'vision_read',
      description:
        'Read every box once and report what each one shows: text read (or "?" for characters not taught), card/marker matches, timing, and the table it adds up to (pot, board, your cards, seats, buttons). Unknowns are what vision_teach is for.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: async () => {
        const r = await vision.readAll(getSettings().tableUsername);
        return {
          ms: r.ms,
          warnings: r.warnings,
          regions: r.regions,
          table: {
            pot: r.raw.pot,
            blinds: [r.raw.smallBlind, r.raw.bigBlind],
            board: r.raw.board,
            heroCards: r.raw.seats[r.raw.heroIndex]?.cards ?? [],
            seats: r.raw.seats.map((s) => ({
              seat: s.index + 1,
              name: s.name,
              stack: s.stack,
              bet: s.bet,
              dealer: s.dealer,
              inHand: s.faceDown + s.cards.length > 0,
              empty: s.empty,
            })),
            buttons: r.raw.buttons.map((b) => b.label),
            presets: r.raw.presets.map((b) => b.label),
            yourTurn: r.notes.turn,
          },
        };
      },
    },
    {
      name: 'vision_teach',
      description:
        'Tell the screen reader what a box shows right now (as of the last vision_read). Text boxes and buttons: exactly what it says, e.g. "1,234.50" or "Call 2.50" (use _ for an icon you cannot type). Cards: "Ah", "Td", "none" (empty slot) or "back" (face down). Markers (turn, dealer, seat cards): "on" or "off". Teach each character, card and marker state once and it is known everywhere on this site.',
      inputSchema: {
        type: 'object',
        required: ['region', 'answer'],
        properties: { region: { type: 'string' }, answer: { type: 'string' } },
        additionalProperties: false,
      },
      handler: async (a) => {
        const r = await vision.teachRegion(String(a.region), String(a.answer));
        if (!r.ok) throw new Error(r.message);
        return r.message;
      },
    },
    {
      name: 'vision_play',
      description:
        'Make the screen reader the table the app plays through (on: true), or go back to the browser (on: false). Once on, get_table, solve, wait_for_turn, act and the autopilot all use this window. Needs "allow actions" and a complete profile.',
      inputSchema: {
        type: 'object',
        required: ['on'],
        properties: { on: { type: 'boolean' } },
        additionalProperties: false,
      },
      handler: (a) => {
        needActions();
        if (autopilot.isRunning()) throw new Error('Stop the autopilot before switching table source.');
        return a.on ? vision.activate() : vision.deactivate();
      },
    },
  ];
}

/** The last vision_detect started over MCP: still going, or how it ended. */
let lastDetect: { done: boolean; result?: Record<string, unknown>; error?: string } = { done: false };

function needActions(): AppSettings {
  const s = getSettings();
  if (!s.mcp.allowActions) throw new Error('This connection may not act: switch on "Allow actions" on the AI Access page.');
  return s;
}

/**
 * The screen reader's set-up tools can list every open window, point at any of
 * them and return a picture. Until 2.8.0 that needed no permission at all:
 * `vision_windows`, `vision_target` and `vision_screenshot` were classed as
 * read-only, so a connected client could look at anything on the desktop.
 */
function needScreenCapture(): AppSettings {
  const s = getSettings();
  if (!s.mcp.allowScreenCapture) {
    throw new Error('This connection may not look at the screen: switch on "Allow screen capture" on the AI Access page.');
  }
  return s;
}

function needStrategyEdits(): AppSettings {
  const s = getSettings();
  if (!s.mcp.allowStrategyEdits) throw new Error('This connection may not edit strategies: switch on "Allow strategy edits" on the AI Access page.');
  return s;
}

/** A profile from an id, or from an inline object laid over a base profile. */
function resolveProfile(input: unknown, s: AppSettings, what: string): StrategyProfile {
  if (typeof input === 'string') {
    const p = allProfiles(s).find((x) => x.id === input);
    if (!p) throw new Error(`${what}: no profile with id "${input}". Use list_profiles.`);
    return p;
  }
  if (!input || typeof input !== 'object') throw new Error(`${what}: give a profile id or a profile object.`);
  const o = input as Record<string, unknown>;
  const baseId = typeof o.base === 'string' ? o.base : typeof o.id === 'string' ? o.id : 'balanced';
  const base = allProfiles(s).find((x) => x.id === baseId) ?? BUILT_IN_PROFILES.find((x) => x.id === 'balanced')!;
  const merged: StrategyProfile = { ...base, builtIn: undefined, id: typeof o.id === 'string' ? o.id : base.id, name: typeof o.name === 'string' ? o.name : base.name };
  for (const k of Object.keys(PROFILE_LIMITS) as Array<keyof typeof PROFILE_LIMITS>) {
    if (typeof o[k] === 'number') (merged as unknown as Record<string, number>)[k] = o[k] as number;
  }
  if (o.charts && typeof o.charts === 'object') merged.charts = o.charts as Record<string, string>;
  return merged;
}

/** Overrides checked the way the store keeps them, or a readable refusal. */
function checkedCharts(charts: Record<string, string> | undefined, what: string): Record<string, string> | undefined {
  if (!charts) return undefined;
  const { accepted, rejected } = validateChartOverrides(charts);
  if (rejected.length) {
    throw new Error(
      `${what}: chart overrides rejected — ${rejected.map((r) => `${r.key} (${r.reason})`).join('; ')}. Valid slots: ${CHART_KEYS.map((c) => c.key).join(', ')}.`,
    );
  }
  return Object.keys(accepted).length ? accepted : undefined;
}

function candidateOf(p: StrategyProfile, s: AppSettings): ReplayCandidate {
  return { id: p.id, tuning: tuningOfProfile(p), charts: p.charts ?? null, style: s.style };
}

function knobSchema(): Record<string, { type: string; minimum: number; maximum: number; description: string }> {
  const out: Record<string, { type: string; minimum: number; maximum: number; description: string }> = {};
  for (const [k, l] of Object.entries(PROFILE_LIMITS)) {
    out[k] = { type: 'number', minimum: l.min, maximum: l.max, description: `${l.min}..${l.max}, step ${l.step}. See krypt://guide/strategy.` };
  }
  return out;
}

// ── Sessions on disk ──────────────────────────────────────────────────────

function sessionDir(id: string): string {
  return path.join(recorder.folder(), id);
}

/** The session asked for, else the one recording, else the most recent. */
function resolveSessionId(id: unknown): string {
  if (typeof id === 'string' && id) {
    if (!fs.existsSync(path.join(sessionDir(id), 'session.jsonl'))) throw new Error(`No session log for "${id}". Use list_sessions.`);
    return id;
  }
  const cur = recorder.currentSession()?.id;
  if (cur) return cur;
  const latest = recorder.list()[0];
  if (!latest) throw new Error('No session has been recorded yet.');
  return latest.id;
}

function readEvents(id: string): Ev[] {
  const file = path.join(sessionDir(id), 'session.jsonl');
  const out: Ev[] = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as Ev);
    } catch {
      /* a torn last line */
    }
  }
  return out;
}

function loadDecisions(ids: string[], streets: Set<string> | null): RecordedDecision[] {
  const out: RecordedDecision[] = [];
  for (const id of ids) {
    for (const e of readEvents(id)) {
      if (e.kind !== 'decision' || !Array.isArray(e.hero) || e.hero.length !== 2) continue;
      if (streets && !streets.has(String(e.street))) continue;
      out.push({ ...(e as unknown as RecordedDecision), session: id });
    }
  }
  return out;
}

/** Decode a frames.jsonl line into something readable. */
function frameView(f: Ev): Record<string, unknown> {
  const seats = Array.isArray(f.s)
    ? (f.s as unknown[][]).map((t, i) => ({
        seat: i,
        name: t[0],
        stackBB: t[1],
        betBB: t[2],
        betSource: t[3],
        badge: t[4],
        flags: t[5],
        position: t[6],
        cards: t[7] === 0 ? [] : t[7],
      }))
    : [];
  return { seq: f.seq, at: f.at, t: f.t, turn: f.st, board: f.b, potBB: f.p, toCallBB: f.c, seats, ...(f.so ? { sittingOut: true } : {}) };
}

/** The last `limit` frames of a session, or a seq window, without loading a 900MB file into memory. */
async function readFrames(id: string, limit: number, seqFrom: number | null, seqTo: number | null): Promise<Ev[]> {
  const file = path.join(sessionDir(id), 'frames.jsonl');
  if (!fs.existsSync(file)) throw new Error(`Session "${id}" has no frames.jsonl.`);
  if (seqFrom === null && seqTo === null) {
    // Tail: frames run about two kilobytes each.
    const size = fs.statSync(file).size;
    const want = Math.min(size, Math.max(64 * 1024, limit * 3 * 1024));
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(want);
      fs.readSync(fd, buf, 0, want, size - want);
      const lines = buf.toString('utf8').split('\n');
      if (size > want) lines.shift(); // a torn first line
      const out: Ev[] = [];
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          out.push(JSON.parse(line) as Ev);
        } catch {
          /* torn */
        }
      }
      return out.slice(-limit);
    } finally {
      fs.closeSync(fd);
    }
  }
  const out: Ev[] = [];
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let f: Ev;
    try {
      f = JSON.parse(line) as Ev;
    } catch {
      continue;
    }
    const seq = Number(f.seq);
    if (seqFrom !== null && seq < seqFrom) continue;
    if (seqTo !== null && seq > seqTo) break;
    out.push(f);
    if (out.length >= limit) break;
  }
  return out;
}

// ── Live play: one model turn per decision ────────────────────────────────
//
// wait_for_turn → act { next: true } → act { next: true } …, with the engine
// playing any spot the AI is too slow on. Why, and the rules the deadline
// keeps: shared/mcp/live.ts.

const deadline = new Deadline(
  { now: () => Date.now(), set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as NodeJS.Timeout) },
  (spot) => void deadlineFired(spot),
);
/** Who asked for the open spot, for the session record. */
let deadlineClient: string | null = null;
/** Clicks are serialised: the AI's act and the deadline must never both press. */
let clickChain: Promise<unknown> = Promise.resolve();

// ── Who may act ───────────────────────────────────────────────────────────
//
// Any connected client could call act, and a second client once did in the
// middle of somebody's session. A lease makes one client the only one that
// can press: while it is held, act (and an armed wait_for_turn, and autopilot
// start) from anyone without the token is refused. Optional: with no lease
// held nothing changes.

interface Lease {
  token: string;
  owner: string;
  acquiredAt: number;
  expiresAt: number;
}
let lease: Lease | null = null;
const LEASE_DEFAULT_SEC = 60;
const LEASE_MAX_SEC = 3600;

function leaseNow(): Lease | null {
  if (lease && Date.now() >= lease.expiresAt) lease = null;
  return lease;
}

/** Throws LEASE_HELD when another client holds the lease; renews it for the holder. */
function checkLease(token: unknown, what: string): void {
  const l = leaseNow();
  if (!l) return;
  if (typeof token === 'string' && token === l.token) {
    l.expiresAt = Math.max(l.expiresAt, Date.now() + LEASE_DEFAULT_SEC * 1000);
    return;
  }
  throw new ToolError('LEASE_HELD', `${what} refused: "${l.owner}" holds the action lease until ${new Date(l.expiresAt).toISOString()}. Pass its leaseToken, or wait for it to lapse.`, {
    owner: l.owner,
    expiresAt: l.expiresAt,
  });
}

function leaseView(): Record<string, unknown> | null {
  const l = leaseNow();
  return l ? { owner: l.owner, acquiredAt: l.acquiredAt, expiresAt: l.expiresAt } : null;
}

// Retrying an act after an unclear network error must not press twice: the
// same idempotencyKey returns the first call's result (or waits for it).
const actResults = new Map<string, { at: number; result: Promise<Record<string, unknown>> }>();
const ACT_KEY_TTL_MS = 10 * 60 * 1000;

function rememberAct(key: string, result: Promise<Record<string, unknown>>): void {
  const now = Date.now();
  for (const [k, v] of actResults) if (now - v.at > ACT_KEY_TTL_MS || actResults.size > 200) actResults.delete(k);
  actResults.set(key, { at: now, result });
}

/** Bumped to end every wait in progress (stop_all, cancel). */
let waitGeneration = 0;
/** The wait in progress, if any, for get_status. */
let waiting: { client: string | null; since: number; routine: boolean; fallback: boolean } | null = null;

function withClickLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = clickChain.then(fn, fn);
  clickChain = run.catch(() => undefined);
  return run;
}

/**
 * Block until it is hero's turn on a spot other than `notKey`, then hand out
 * a packet and arm the deadline. Returns a 'waiting' result on timeout, so
 * the client can simply call again.
 */
async function waitForTurn(opts: {
  timeoutSec: number;
  deadlineSec: number;
  fallback: boolean;
  notKey?: string | null;
  client: string | null;
  /** Let the engine play routine spots at once; see isRoutine. */
  routine: boolean;
  askMinPotBB: number;
  /** The lease token, when a lease is held: without it nothing is armed or auto-played. */
  leaseToken?: unknown;
}): Promise<Record<string, unknown>> {
  const until = Date.now() + opts.timeoutSec * 1000;
  const generation = waitGeneration;
  // Someone else holds the lease: watch only, whatever was asked for.
  let leaseNote: string | null = null;
  try {
    checkLease(opts.leaseToken, 'Acting');
  } catch (err) {
    opts = { ...opts, fallback: false, routine: false };
    leaseNote = (err as Error).message.replace(/^Acting refused/, 'Routine play and the deadline are off');
  }
  waiting = { client: opts.client, since: Date.now(), routine: opts.routine, fallback: opts.fallback };
  try {
    const r = await waitLoop(opts, until, generation);
    return leaseNote ? { ...r, lease: leaseNote } : r;
  } finally {
    waiting = null;
  }
}

async function waitLoop(
  opts: { timeoutSec: number; deadlineSec: number; fallback: boolean; notKey?: string | null; client: string | null; routine: boolean; askMinPotBB: number },
  until: number,
  generation: number,
): Promise<Record<string, unknown>> {
  let last: DomTable | null = null;
  let skipKey = opts.notKey ?? null;
  const played: string[] = [];
  let lastOpenAt = 0;
  let sitBacks = 0;
  for (;;) {
    if (autopilot.isRunning()) throw new ToolError('AUTOPILOT_RUNNING', 'The autopilot is running. Stop it first (autopilot stop), or let it play.');
    if (generation !== waitGeneration) return { status: 'cancelled', message: 'The wait was cancelled (stop_all or cancel_wait).' };
    const s = getSettings();
    let t = await liveTable();
    // The table-keeping a player does while waiting, which the autopilot
    // does too: open the cards the moment they are dealt (the client's clock
    // is already running behind the Open prompt), and answer a bench. Only
    // with "allow actions": a watch-only connection touches nothing.
    if (s.mcp.allowActions) {
      if (s.autoOpenCards && needsOpen(t) && Date.now() - lastOpenAt > 700) {
        lastOpenAt = Date.now();
        if (await stakeTable.clickOpen()) t = await liveTable();
      }
      if (shouldSitBack(t) && sitBacks < 3) {
        sitBacks++;
        logger.warn(`[mcp] the client has hero sitting out with ${r2(t.heroStackBB)}bb in the seat; clicking back in (${sitBacks}/3)`);
        if (await stakeTable.clickSitBack()) t = await liveTable();
      }
    }
    last = t;
    if (t.turn === 'ours' && !t.blocking && heroCardsKnown(t)) {
      const key = spotKey(t);
      // Asked again about the spot already handed out: same packet, same
      // deadline. Re-arming it would let a model that re-reads forever never
      // be covered. A spot already played but still on screen for a beat is
      // skipped: wait for the next one.
      const open = deadline.openFor(key);
      if (open) return withPlayed(t, packetView(t, open, Date.now(), null), played);
      if (key !== skipKey && !deadline.settled(key)) {
        const advice = await solveNow();
        const previous = deadline.takePrevious();
        // Routine: the engine plays it now and the wait goes on. The AI hears
        // about it in `autoPlayed` on whatever it is handed next.
        if (opts.routine && s.mcp.allowActions && advice && isRoutine(t, advice, { askMinPotBB: opts.askMinPotBB })) {
          deadlineClient = opts.client;
          const spot = deadline.issue(key, advice, null);
          const claimed = deadline.claim();
          try {
            const r = await withClickLock(() =>
              performAct({ action: advice.action, sizeBB: advice.sizeBB, dryRun: false, client: opts.client, via: 'routine', allInGate: true }),
            );
            played.push(`${(t.seats[t.heroIndex]?.cards ?? []).join('')} ${t.heroPosition ?? ''} ${t.board.length ? t.board.join('') + ' ' : ''}${r.action}${r.sizeBB ? ' ' + r.sizeBB : ''}`.trim());
            skipKey = key;
            continue;
          } catch (err) {
            // Could not play it: it is the AI's after all, with a deadline.
            if (claimed) deadline.release(claimed);
            logger.warn(`[mcp] routine play failed, handing the spot over: ${(err as Error).message}`);
            if (spot.state === 'open' && opts.fallback) {
              const again = deadline.issue(key, advice, opts.deadlineSec * 1000);
              return withPlayed(t, packetView(t, again, Date.now(), previous), played);
            }
            return withPlayed(t, packetView(t, spot, Date.now(), previous), played);
          }
        }
        const armed = opts.fallback && s.mcp.allowActions;
        deadlineClient = opts.client;
        const spot = deadline.issue(key, advice, armed ? opts.deadlineSec * 1000 : null);
        return withPlayed(t, packetView(t, spot, Date.now(), previous), played);
      }
    }
    if (Date.now() >= until) {
      const previous = deadline.takePrevious();
      return {
        status: 'waiting',
        ...(last ? idsOf(last) : {}),
        turn: last?.turn ?? null,
        ...(last ? { openCardsRequired: needsOpen(last) } : {}),
        ...(last?.blocking ? { blocking: last.blocking } : {}),
        ...(last?.sittingOut ? { sittingOut: true, sitBackClicks: sitBacks } : {}),
        ...(previous ? { previous } : {}),
        ...(played.length ? { autoPlayed: played } : {}),
        message: 'Not your turn yet. Call wait_for_turn again.',
      };
    }
    await sleep(200);
  }
}

function withPlayed(t: DomTable, packet: Record<string, unknown>, played: string[]): Record<string, unknown> {
  const out = { ...idsOf(t), ...packet, clock: clockView(t), actions: actionsView(t), presetOptions: presetsPriced(t), openCardsRequired: needsOpen(t) };
  return played.length ? { ...out, autoPlayed: played } : out;
}

/** The engine's answer to the spot on screen, or null when it will not give one. */
async function solveNow(): Promise<SerialisedDecision | null> {
  for (let i = 0; i < 6; i++) {
    const r = await engine.analyse();
    if (r.ok && r.advice) return r.advice.decision;
    if (!/already analysing/i.test(r.message)) return null;
    await sleep(120);
  }
  return null;
}

/** The deadline: the AI did not answer in time, so the engine plays the spot. */
async function deadlineFired(p: LiveSpot): Promise<void> {
  const say = (outcome: string): void => {
    p.outcome = outcome;
    logger.info(`[mcp] deadline on decision ${p.id}: ${outcome}`);
  };
  try {
    await withClickLock(async () => {
      const s = getSettings();
      if (autopilot.isRunning()) return say('the autopilot had started, so nothing was pressed');
      if (!s.mcp.enabled || !s.mcp.allowActions) return say('"allow actions" was switched off, so nothing was pressed');
      const t = await liveTable();
      if (t.turn !== 'ours' || spotKey(t) !== p.key) return say('the spot had already moved on, so nothing was pressed');
      if (!p.engine) return say('the engine had no answer, so nothing was pressed');
      if (!(await license.isLicensed())) return say('there is no active licence, so nothing was pressed');
      const r = await performAct({ action: p.engine.action, sizeBB: p.engine.sizeBB, dryRun: false, client: deadlineClient, via: 'deadline', allInGate: true });
      say(`you were too slow, so the engine played ${r.action}${r.sizeBB ? ` ${r.sizeBB}` : ''}`);
    });
  } catch (err) {
    say(`you were too slow; the engine tried ${p.engine?.action ?? 'its answer'} and it failed: ${(err as Error).message}`);
  }
}

interface ActArgs {
  action: string;
  sizeBB: number;
  dryRun: boolean;
  client: string | null;
  via: 'ai' | 'deadline' | 'routine';
  /** Honour "allow all-ins" the way the autopilot does: refuse a stack-off. */
  allInGate: boolean;
  /** Refuse unless the table is still on this hand / this turn / this exact state. */
  expectHandId?: string | null;
  expectTurnId?: string | null;
  expectStateHash?: string | null;
  /** exact: type the size (refuse if it cannot be typed); preset: nearest preset; auto: preset within maxDeviationPct, else type. */
  sizing?: 'exact' | 'preset' | 'auto';
  maxDeviationPct?: number | null;
  /** Refuse instead of moving a typed amount onto the box's min or max. Default: true for exact sizing. */
  failOnClamp?: boolean | null;
  /** How long to watch the table for the action to land. 0 skips the check. */
  confirmMs?: number;
}

type ActResult = Record<string, unknown> & { action: string; sizeBB: number; key: string };

const CONFIRM_DEFAULT_MS = 1500;
const CONFIRM_MAX_MS = 5000;

/** What actually happened after a click, read back off the table. */
interface ActConfirmation {
  status: 'confirmed' | 'timeout' | 'unknown';
  /** Hero's street total after the action, when the street did not end. */
  executedToBB: number | null;
  /** Chips that left hero's stack. */
  executedAdditionalBB: number | null;
  handId: string | null;
  turnId: string | null;
  confirmedAt: number | null;
  /** What the confirming read showed. */
  observed: string;
}

async function confirmAct(before: DomTable, action: string, waitMs: number): Promise<ActConfirmation> {
  const hero0 = before.seats[before.heroIndex];
  const base = { handId: before.hand?.handId ?? null, turnId: before.hand?.turnId ?? null };
  if (waitMs <= 0) return { status: 'unknown', executedToBB: null, executedAdditionalBB: null, ...base, confirmedAt: null, observed: 'not checked (confirmMs: 0)' };
  const until = Date.now() + waitMs;
  let last: DomTable | null = null;
  for (;;) {
    await sleep(150);
    try {
      last = await stakeTable.read(getSettings().tableUsername);
    } catch {
      last = null;
    }
    if (last) {
      const sameHand = (last.hand?.handId ?? null) === base.handId;
      const sameStreet = sameHand && last.board.length === before.board.length;
      const moved = !sameHand || !sameStreet || last.turn !== 'ours' || (last.hand?.turnId ?? null) !== base.turnId;
      const hero = last.seats[last.heroIndex];
      if (moved && hero && hero0) {
        const stackKnown = before.heroStackReadable && last.heroStackReadable && sameHand;
        const added = stackKnown ? r2(Math.max(0, hero0.stackBB - hero.stackBB)) : null;
        const toBB = sameStreet ? r2(hero.betBB) : added !== null ? r2(hero0.betBB + added) : null;
        const folded = action === 'FOLD' ? (hero.folded || !sameHand ? 'hero folded' : 'hero not shown folded') : null;
        return {
          status: 'confirmed',
          executedToBB: action === 'FOLD' ? null : toBB,
          executedAdditionalBB: action === 'FOLD' ? 0 : added,
          ...base,
          confirmedAt: Date.now(),
          observed: [
            !sameHand ? 'a new hand began' : !sameStreet ? 'the street ended' : last.turn !== 'ours' ? 'the turn passed' : 'the spot changed',
            folded,
          ]
            .filter(Boolean)
            .join('; '),
        };
      }
    }
    if (Date.now() >= until) break;
  }
  return {
    status: last ? 'timeout' : 'unknown',
    executedToBB: null,
    executedAdditionalBB: null,
    ...base,
    confirmedAt: null,
    observed: last ? `still hero's turn on the same spot after ${waitMs}ms` : 'the table could not be read',
  };
}

function staleCheck(t: DomTable, a: ActArgs): void {
  const h = t.hand;
  const now = { tableId: t.tableId, handId: h?.handId ?? null, turnId: h?.turnId ?? null, stateHash: h?.stateHash ?? null, turn: t.turn };
  if (a.expectHandId && a.expectHandId !== now.handId) throw new ToolError('STALE_TURN', `The table is on hand ${now.handId ?? 'none'}, not ${a.expectHandId}. Nothing was clicked.`, { reason: 'stale_turn', clicked: [], ...now });
  if (a.expectTurnId && a.expectTurnId !== now.turnId) throw new ToolError('STALE_TURN', `The spot has changed since turnId ${a.expectTurnId} (now ${now.turnId ?? 'not your turn'}). Nothing was clicked.`, { reason: 'stale_turn', clicked: [], ...now });
  if (a.expectStateHash && a.expectStateHash !== now.stateHash) throw new ToolError('STALE_TURN', 'The table has changed since that read. Nothing was clicked.', { reason: 'stale_turn', clicked: [], ...now });
}

/** Press one action at the live table. Shared by the act tool and the deadline. The caller holds the click lock. */
async function performAct(a: ActArgs): Promise<ActResult> {
  const s = getSettings();
  let table = await liveTable();
  if (needsOpen(table) && s.autoOpenCards) {
    if (await stakeTable.clickOpen()) table = await liveTable();
  }
  if (table.turn !== 'ours') throw new ToolError('NOT_HERO_TURN', `It is not the hero's turn (turn: ${table.turn}).`, { turn: table.turn, ...idsOf(table) });
  if (table.blocking) throw new ToolError('READ_BLOCKED', `The read is not usable: ${table.blocking}`);
  staleCheck(table, a);
  const hero = table.seats[table.heroIndex];
  if (!hero) throw new Error('Could not find the hero seat.');
  const key = spotKey(table);
  let action = a.action as ActionPlan['action'];
  const sizeBB = a.sizeBB;
  if ((action === 'BET' || action === 'RAISE') && !(sizeBB > 0)) throw new ToolError('BAD_SIZE', 'BET and RAISE need a positive sizeBB.');
  const eff = effectiveStack(table);
  const street = streetOf(parseCards(table.board.join(' ')));
  const onScreen = presetsFromLabels(table.presets);
  const engineAction = action as 'FOLD' | 'CHECK' | 'CALL' | 'BET' | 'RAISE' | 'ALL-IN';
  const mode = a.sizing ?? 'auto';
  const maxDrift =
    typeof a.maxDeviationPct === 'number'
      ? Math.max(0, a.maxDeviationPct) / 100
      : mode === 'exact'
        ? 0
        : mode === 'preset'
          ? Infinity
          : DEFAULT_PRESET_DRIFT;
  const sizing = describeSizing(engineAction, sizeBB, table.potBB, street, eff, onScreen ?? undefined, table.toCallBB, maxDrift);
  let exactBB = sizing.exactBB;
  let allInIsOneClick = false;
  const heroAll = r2(hero.stackBB + hero.betBB);
  if (action === 'BET' || action === 'RAISE' || action === 'ALL-IN') {
    const sizeable = (sizing.preset !== null && onScreen !== null) || table.hasBetInput;
    if (!sizeable) {
      const shoveOnBar = table.buttons.some((b) => ALL_IN_RE.test(b)) && !(onScreen ?? []).some((p) => p.allIn);
      if (!shoveOnBar || (mode === 'exact' && action !== 'ALL-IN' && sizeBB < heroAll - 0.005)) {
        throw new ToolError('NO_CONTROL', `No sizing control on screen for a ${action} of ${r2(sizeBB)}bb. Nothing was clicked.`, {
          buttons: actionsView(table),
          presets: presetsPriced(table),
        });
      }
      allInIsOneClick = true;
      action = 'ALL-IN';
    }
  }
  // Exact sizing with no box to type in: say what can be bet instead of clicking something else.
  if (mode === 'exact' && (action === 'BET' || action === 'RAISE') && sizing.preset === null && !table.hasBetInput) {
    throw new ToolError('NO_CONTROL', `${r2(sizeBB)}bb cannot be typed (no amount box) and no preset is exactly that. Nothing was clicked.`, {
      presets: presetsPriced(table),
      betLimits: table.hand?.betLimits ?? null,
    });
  }
  if (action === 'ALL-IN' && !allInIsOneClick) exactBB = heroAll;
  const callIsAllIn = action === 'CALL' && table.toCallBB >= hero.stackBB * 0.98;
  // The deadline plays unattended, so it answers to the same switch the
  // autopilot does: a stack-off with "allow all-ins" off is the user's.
  if (a.allInGate && !s.autopilot.allowAllIn) {
    const via = commitsStack({ action: action as typeof engineAction, preset: sizing.preset, presetsOnScreen: onScreen, sizeBB: exactBB, stackBehindBB: hero.stackBB, toCallBB: table.toCallBB });
    if (via) throw new ToolError('ALL_IN_BLOCKED', `${action} here puts the whole stack in and "allow all-ins" is off, so it was left to the user`);
  }
  const plan: ActionPlan = {
    action,
    preset: allInIsOneClick ? null : sizing.preset,
    amount: allInIsOneClick || action === 'FOLD' || action === 'CHECK' || action === 'CALL' ? null : Number((exactBB * table.chipsPerBB).toFixed(2)),
    dryRun: a.dryRun,
    callIsAllIn,
    allInIsOneClick,
    failOnClamp: typeof a.failOnClamp === 'boolean' ? a.failOnClamp : mode === 'exact',
  };
  const outcome = await stakeTable.act(plan);
  // The client asks before a fold it thinks you will regret, and covers
  // the action bar while it asks. Answer it the way the autopilot does:
  // a free check if it offers one, else the fold.
  let foldDialog: string | null = null;
  if (outcome.ok && !plan.dryRun && (action === 'FOLD' || action === 'CHECK')) {
    await sleep(450);
    const after = await stakeTable.read(s.tableUsername);
    if (after.confirmFold) {
      const check = after.confirmFold.canCheck;
      const answer = await stakeTable.act({ action: check ? 'CONFIRM-CHECK' : 'CONFIRM-FOLD', preset: null, amount: null, dryRun: false });
      foldDialog = answer.ok
        ? check
          ? 'the client offered a free check instead of the fold, and it was taken'
          : 'the fold was confirmed'
        : `the client asked to confirm and the answer did not land: ${answer.message}`;
    }
  }

  // What was planned, in the units the request used: the street total.
  const ran = outcome.plan.length ? outcome.plan : [];
  const usedPreset = plan.preset !== null && ran.includes(plan.preset) ? plan.preset : null;
  const typed = !usedPreset && plan.amount !== null && ran.some((l) => /^[0-9.,]+$/.test(l));
  const control = allInIsOneClick ? 'all-in-button' : usedPreset ? 'preset' : typed ? 'typed' : 'button';
  const adjustment = outcome.adjustment
    ? {
        reason: outcome.adjustment.reason,
        requestedBB: r2(outcome.adjustment.requested / table.chipsPerBB),
        appliedBB: r2(outcome.adjustment.applied / table.chipsPerBB),
      }
    : null;
  let plannedToBB: number | null;
  if (action === 'FOLD') plannedToBB = null;
  else if (action === 'CHECK') plannedToBB = r2(hero.betBB);
  else if (action === 'CALL') plannedToBB = r2(hero.betBB + Math.min(table.toCallBB, hero.stackBB));
  else if (action === 'ALL-IN') plannedToBB = heroAll;
  else if (usedPreset) {
    const p = (onScreen ?? []).find((x) => x.label === usedPreset);
    const to = p ? (p.allIn ? heroAll : presetTargetBB(p, table.potBB, table.toCallBB)) : null;
    plannedToBB = to !== null ? r2(Math.min(to, heroAll)) : null;
  } else plannedToBB = adjustment ? adjustment.appliedBB : r2(exactBB);
  const requested = action === 'BET' || action === 'RAISE' || action === 'ALL-IN' ? r2(sizeBB || exactBB) : null;
  const exact = requested === null || plannedToBB === null || action === 'ALL-IN' ? null : Math.abs(plannedToBB - requested) <= Math.max(0.01, requested * 0.005);
  const instruction = `${plan.dryRun ? 'Would click' : 'Clicked'}: ${(plan.dryRun ? outcome.plan : outcome.clicked).map((l) => bbText(l, table.chipsPerBB)).join(' → ') || '(nothing)'}`;

  const result = outcome.ok && !plan.dryRun ? await confirmAct(table, action, a.confirmMs ?? CONFIRM_DEFAULT_MS) : null;

  if (recorder.isRecording()) {
    recorder.write('observation', {
      what: a.via === 'ai' ? 'mcp-act' : `mcp-${a.via}-act`,
      source: a.via === 'ai' ? 'mcp-client' : a.via,
      client: a.client,
      action,
      requestedSizeBB: requested,
      sizeBB: plannedToBB,
      control,
      preset: usedPreset,
      dryRun: plan.dryRun,
      ok: outcome.ok,
      clicked: outcome.clicked,
      handId: table.hand?.handId ?? null,
      turnId: table.hand?.turnId ?? null,
      adjustment,
      foldDialog,
      result,
    });
  }
  logger.info(`[mcp] ${a.via === 'ai' ? '' : a.via + ' '}act ${action}${sizeBB ? ` ${sizeBB}bb` : ''} → ${outcome.ok ? outcome.clicked.join(' → ') || 'planned' : outcome.message}${result ? ` [${result.status}]` : ''}`);
  if (!outcome.ok) {
    const msg = bbText(outcome.message, table.chipsPerBB);
    throw new ToolError(/outside the box's limits|minimum (bet|raise)/i.test(msg) ? 'BAD_SIZE' : 'CLICK_FAILED', msg, {
      clicked: outcome.clicked.map((l) => bbText(l, table.chipsPerBB)),
      ...(table.hand?.betLimits ? { betLimits: table.hand.betLimits } : {}),
    });
  }
  return {
    ok: true,
    dryRun: plan.dryRun,
    action,
    // What was planned, not what was asked for: a preset worth a different
    // amount used to come back here as the request.
    sizeBB: plannedToBB ?? 0,
    requestedSizeBB: requested,
    plannedToBB,
    plannedAdditionalBB: plannedToBB !== null ? r2(Math.max(0, plannedToBB - hero.betBB)) : 0,
    control,
    presetUsed: usedPreset,
    exact,
    ...(adjustment ? { adjustment } : {}),
    ...(typed ? { typedBB: r2((adjustment ? adjustment.appliedBB : exactBB)) } : {}),
    key,
    ...idsOf(table),
    instruction,
    clicked: outcome.clicked.map((l) => bbText(l, table.chipsPerBB)),
    plan: outcome.plan.map((l) => bbText(l, table.chipsPerBB)),
    message: bbText(outcome.message, table.chipsPerBB),
    ...(result ? { result: { ...result, action } } : {}),
    ...(foldDialog ? { foldDialog } : {}),
  };
}

/** One act, start to finish; the tool's handler wraps it in the idempotency cache. */
async function actOnce(a: Record<string, unknown>, client: string | null, dryRun: boolean): Promise<Record<string, unknown>> {
  // Claim the open spot before anything awaits, so the deadline cannot
  // fire between the AI deciding and the click.
  const claimed = dryRun ? null : deadline.claim();
  let r: ActResult;
  try {
    r = await withClickLock(() =>
      performAct({
        action: String(a.action),
        sizeBB: typeof a.sizeBB === 'number' ? a.sizeBB : 0,
        dryRun,
        client,
        via: 'ai',
        allInGate: false,
        expectHandId: typeof a.expectHandId === 'string' ? a.expectHandId : null,
        expectTurnId: typeof a.expectTurnId === 'string' ? a.expectTurnId : null,
        expectStateHash: typeof a.expectStateHash === 'string' ? a.expectStateHash : null,
        sizing: a.sizing === 'exact' || a.sizing === 'preset' ? a.sizing : 'auto',
        maxDeviationPct: typeof a.maxDeviationPct === 'number' ? a.maxDeviationPct : null,
        failOnClamp: typeof a.failOnClamp === 'boolean' ? a.failOnClamp : null,
        confirmMs: typeof a.confirmMs === 'number' ? Math.min(CONFIRM_MAX_MS, Math.max(0, a.confirmMs)) : CONFIRM_DEFAULT_MS,
      }),
    );
  } catch (err) {
    // Nothing was pressed: hand the spot back to the deadline for
    // whatever time it had left, so a bad size is not a clock fold.
    if (claimed) deadline.release(claimed);
    const cur = deadline.current;
    if (!claimed && cur && cur.state === 'fallback') {
      throw new ToolError('TOO_LATE', `Too late: ${cur.outcome ?? 'the deadline passed and the engine is playing this spot'}. (${(err as Error).message})`);
    }
    throw err;
  }
  const { key, ...acted } = r;
  if (a.next !== true || dryRun) return acted;
  return { ...acted, next: await waitForTurn(waitOpts(a, client, key)) };
}

const WAIT_DEFAULT_SEC = 25;
const WAIT_MAX_SEC = 55;
const DEADLINE_DEFAULT_SEC = 8;
const DEADLINE_MIN_SEC = 2;
const DEADLINE_MAX_SEC = 45;

function waitOpts(a: Record<string, unknown>, client: string | null, notKey: string | null = null) {
  return {
    timeoutSec: typeof a.timeoutSec === 'number' ? Math.min(WAIT_MAX_SEC, Math.max(1, a.timeoutSec)) : WAIT_DEFAULT_SEC,
    deadlineSec: typeof a.deadlineSec === 'number' ? Math.min(DEADLINE_MAX_SEC, Math.max(DEADLINE_MIN_SEC, a.deadlineSec)) : DEADLINE_DEFAULT_SEC,
    fallback: a.fallback !== false,
    notKey,
    client,
    routine: a.routine !== false,
    askMinPotBB: typeof a.askMinPotBB === 'number' ? Math.max(0, a.askMinPotBB) : 0,
    leaseToken: a.leaseToken,
  };
}

/** Everything that can press a button right now, and on whose behalf. */
function automationView(): Record<string, unknown> {
  const cur = deadline.current;
  const armed = cur && cur.state === 'open' && cur.deadlineAt !== null;
  return {
    autopilotRunning: autopilot.isRunning(),
    pendingDeadline: armed
      ? { decisionId: cur.id, owner: deadlineClient, deadlineAt: cur.deadlineAt, engineAction: cur.engine ? `${cur.engine.action}${cur.engine.sizeBB ? ` ${r2(cur.engine.sizeBB)}` : ''}` : null }
      : null,
    waitInProgress: waiting ? { client: waiting.client, since: waiting.since, routinePlay: waiting.routine, deadlineArmed: waiting.fallback } : null,
    lease: leaseView(),
    // Client names come from the handshake and are not per connection: this
    // is whoever initialised last. The lease is the way to tell clients apart.
    lastHandshakeClient: dispatcher?.clientName ?? null,
    note: 'stop_all turns every one of these off. Hero actions are tagged in the session log by source: mcp-client, routine, deadline (MCP); the autopilot writes its own.',
  };
}

/** Session tools say which session they read and whether it is the live one. */
function sessionMeta(id: string): Record<string, unknown> {
  const cur = recorder.currentSession()?.id ?? null;
  return { sessionId: id, isCurrent: id === cur, recording: recorder.isRecording() };
}

/** Profile identity for audit: changes whenever anything that steers the engine changes. */
function profileVersionOf(p: StrategyProfile | null, s: AppSettings): string {
  return stableHash([p ? tuningOfProfile(p) : null, p?.charts ?? null, s.style, s.autopilot.bluff, strategyPackVersion() || null]);
}


// ── The tools ─────────────────────────────────────────────────────────────

function tools(): McpTool[] {
  return annotate([
    {
      name: 'get_status',
      description:
        'Where things stand: browser connection, engine, autopilot state, licence, the live strategy profile and what this connection is allowed to do. Call this first.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: async () => {
        const s = getSettings();
        const lic = await license.status();
        const p = activeProfile(s);
        const conn = stakeTable.connectionState();
        return {
          app: { version: app.getVersion() },
          browser: { connected: conn.connected, frameFound: conn.frameFound, pageUrl: conn.pageUrl, message: conn.message },
          engine: engine.status(),
          autopilot: stripChips(autopilot.state()),
          licence: { licensed: lic.licensed, fresh: lic.fresh, plan: lic.plan, reason: lic.reason },
          strategy: {
            activeProfileId: s.activeProfileId,
            activeProfile: p ? p.name : `(style: ${s.style})`,
            style: s.style,
            useOpponentReads: s.useOpponentReads,
            strategyPack: strategyPackVersion() || null,
            chartOverridesInForce: profileChartCount(),
            bluff: s.autopilot.bluff,
            limits: { stopLossBB: s.autopilot.stopLossBB, stopWinBB: s.autopilot.stopWinBB, maxHands: s.autopilot.maxHands, maxMinutes: s.autopilot.maxMinutes, allowAllIn: s.autopilot.allowAllIn },
          },
          recording: recorder.currentSession(),
          permissions: { allowActions: s.mcp.allowActions, allowStrategyEdits: s.mcp.allowStrategyEdits, allowScreenCapture: s.mcp.allowScreenCapture },
          tableUsername: s.tableUsername,
          automation: automationView(),
        };
      },
    },
    {
      name: 'get_table',
      description:
        'Read the live table right now. Ids to pin a decision to (tableId, handId, handNumber, turnId, seq, stateHash; Krypt’s own, not the site’s game id), view and phase, whose turn it is and the clock as far as it can be seen (the client’s countdown is not readable yet, so deadline fields are null), every seat (name, status, stack, chips in front, position, folded, shown cards), the button/SB/BB seats with positionSource, the board (boards at run-it-twice), pot (potBB includes this street’s bets; streetBetsBB, potCollectedBB), toCallBB and callAmountBB (capped at the stack), this hand’s actions so far (handActions, inferred from reads), and the buttons with legal sizes: CALL/ALL-IN with additionalBB and toBB, BET/RAISE with minToBB, maxToBB and every preset priced as toBB. Every amount is a plain number of big blinds; a null means it could not be read, never zero.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: async () => tableView(await liveTable()),
    },
    {
      name: 'wait_for_change',
      description:
        'Read-only: block until the table differs from a read you already have (pass its stateHash), then return the new get_table snapshot. Never clicks, never opens cards, never arms anything. Returns { changed: false } with the current snapshot when timeoutMs passes first. Cheaper than polling get_table.',
      inputSchema: {
        type: 'object',
        properties: {
          sinceStateHash: { type: 'string', description: 'stateHash from your last get_table. Omit to return as soon as anything is read.' },
          timeoutMs: { type: 'integer', minimum: 100, maximum: 55000, description: 'Default 10000.' },
        },
        additionalProperties: false,
      },
      handler: async (a) => {
        const until = Date.now() + (typeof a.timeoutMs === 'number' ? a.timeoutMs : 10000);
        const since = typeof a.sinceStateHash === 'string' ? a.sinceStateHash : null;
        const generation = waitGeneration;
        for (;;) {
          const t = await liveTable();
          const changed = since === null || t.hand?.stateHash !== since;
          if (changed || Date.now() >= until || generation !== waitGeneration) return { changed, table: tableView(t) };
          await sleep(120);
        }
      },
    },
    {
      name: 'open_cards',
      description: "Click the client's Open prompt so hero's dealt cards can be read. Reveals nothing to opponents and moves no chips. Needs \"allow actions\". Returns whether the cards read afterwards.",
      inputSchema: { type: 'object', properties: { leaseToken: { type: 'string' } }, additionalProperties: false },
      handler: async (a) => {
        needActions();
        checkLease(a.leaseToken, 'open_cards');
        const before = await liveTable();
        if (!needsOpen(before)) return { clicked: false, message: 'Nothing to open: the cards already read, or no hand is dealt.', ...idsOf(before), cards: before.seats[before.heroIndex]?.cards ?? [] };
        const clicked = await withClickLock(() => stakeTable.clickOpen());
        const after = await liveTable();
        return { clicked, cardsRead: !needsOpen(after), cards: after.seats[after.heroIndex]?.cards ?? [], ...idsOf(after) };
      },
    },
    {
      name: 'set_seat_state',
      description:
        "Sit back in after the client benched hero (a time-out, a missed blind), with the chips already in the seat. Not a rebuy: no money moves. Sitting out is left to the user. Needs \"allow actions\".",
      inputSchema: {
        type: 'object',
        required: ['sitIn'],
        properties: { sitIn: { type: 'boolean', description: 'true: click back in. false is not supported (sit out from the client).' }, leaseToken: { type: 'string' } },
        additionalProperties: false,
      },
      handler: async (a) => {
        needActions();
        checkLease(a.leaseToken, 'set_seat_state');
        if (a.sitIn !== true) throw new ToolError('UNSUPPORTED', 'Sitting out is the user\'s to do from the client; only sitIn: true is supported.');
        const t = await liveTable();
        if (!t.sittingOut) return { clicked: false, sittingOut: false, message: 'Hero is not sitting out.' };
        const clicked = await withClickLock(() => stakeTable.clickSitBack());
        const after = await liveTable();
        return { clicked, sittingOut: after.sittingOut };
      },
    },
    {
      name: 'lease',
      description:
        'Make this client the only one that can act. acquire returns a token; while the lease is held, act, open_cards, set_seat_state and autopilot start from anyone without the token are refused (LEASE_HELD), and wait_for_turn without it only watches. Every act with the token renews it. release gives it up; state shows who holds it. The user can always break it with stop_all.',
      inputSchema: {
        type: 'object',
        required: ['command'],
        properties: {
          command: { type: 'string', enum: ['acquire', 'release', 'state'] },
          ttlSec: { type: 'integer', minimum: 5, maximum: LEASE_MAX_SEC, description: `How long it lasts without an act. Default ${LEASE_DEFAULT_SEC}.` },
          owner: { type: 'string', description: 'A name for whoever holds it. Default: the client name from the handshake.' },
          leaseToken: { type: 'string', description: 'For release, or to re-acquire (extend) your own lease.' },
        },
        additionalProperties: false,
      },
      handler: (a, ctx) => {
        const l = leaseNow();
        if (a.command === 'state') return { lease: leaseView() };
        if (a.command === 'release') {
          if (!l) return { released: false, lease: null, message: 'No lease is held.' };
          if (a.leaseToken !== l.token) throw new ToolError('LEASE_HELD', `Only the holder ("${l.owner}") can release the lease.`, { owner: l.owner, expiresAt: l.expiresAt });
          lease = null;
          return { released: true, lease: null };
        }
        needActions();
        if (l && a.leaseToken !== l.token) throw new ToolError('LEASE_HELD', `"${l.owner}" already holds the lease until ${new Date(l.expiresAt).toISOString()}.`, { owner: l.owner, expiresAt: l.expiresAt });
        const ttl = (typeof a.ttlSec === 'number' ? a.ttlSec : LEASE_DEFAULT_SEC) * 1000;
        const now = Date.now();
        lease = { token: l?.token ?? randomBytes(16).toString('base64url'), owner: typeof a.owner === 'string' && a.owner ? a.owner.slice(0, 60) : (ctx.client ?? 'mcp client'), acquiredAt: l?.acquiredAt ?? now, expiresAt: now + ttl };
        return { leaseToken: lease.token, owner: lease.owner, expiresAt: lease.expiresAt };
      },
    },
    {
      name: 'stop_all',
      description:
        'Turn every automation off at once: stop the autopilot, disarm any wait_for_turn deadline (whoever armed it), end every wait in progress, and drop the lease. Needs no permission: stopping is always allowed. Returns what was running.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: () => {
        const was = automationView();
        if (autopilot.isRunning()) autopilot.stop('Stopped by stop_all from an AI client.');
        deadline.reset();
        waitGeneration++;
        lease = null;
        logger.warn('[mcp] stop_all: autopilot stopped, deadline disarmed, waits cancelled, lease dropped');
        return { stopped: was, now: automationView() };
      },
    },
    {
      name: 'cancel_wait',
      description: 'End any wait_for_turn / wait_for_change in progress (they return status "cancelled") and disarm a deadline that has not fired. The autopilot is left alone.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: () => {
        const had = waiting !== null;
        waitGeneration++;
        const open = deadline.current;
        const disarmed = !!open && open.state === 'open' && open.deadlineAt !== null;
        if (disarmed) deadline.reset();
        return { cancelledWait: had, deadlineDisarmed: disarmed };
      },
    },
    {
      name: 'inspect_table_markup',
      description:
        "Diagnostics: what the reader sees in the table's page markup this instant — each seat's class list and name, every timer/countdown-like element with the seat it sits nearest and how full it is, the dealer-chip candidates, and the board grouped by row. For fixing reads (the turn clock, the dealer button) against a live table; not for play.",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: async () => {
        if (!stakeTable.isConnected()) throw new ToolError('NOT_CONNECTED', 'Not connected to a table. The user connects on the Browser page.');
        const raw = await stakeTable.readRaw(getSettings().tableUsername);
        return {
          tableId: raw.tableId,
          seats: raw.seats.map((x, i) => ({ seat: i, name: x.name, classes: x.classes, empty: x.empty, active: x.active, dealer: x.dealer, cards: x.cards.length, faceDown: x.faceDown })),
          timerCandidates: raw.timerCandidates ?? [],
          dealerCandidates: raw.dealerCandidates,
          dealerPoint: raw.dealerPoint,
          boardRows: (raw.boardRows ?? []).map((r) => r.length),
          betInput: raw.betInput ? { min: raw.betInput.min !== null ? 'set' : null, max: raw.betInput.max !== null ? 'set' : null, disabled: raw.betInput.disabled } : null,
          presets: raw.presets.map((b) => ({ label: b.label, disabled: b.disabled })),
        };
      },
    },
    ...visionTools(),
    {
      name: 'solve',
      description:
        "Read the live table and run the engine on it as the advisor would. Returns the recommended action and size, equity, required equity, EV, the reasons, and the alternatives it priced. Fails when it is not the hero's turn.",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: async () => {
        const r = await engine.analyse();
        if (!r.ok || !r.advice) throw new Error(r.message);
        return { at: r.advice.at, turn: r.advice.read.turn, decision: r.advice.decision };
      },
    },
    {
      name: 'solve_spot',
      description:
        'Run the engine on a spot you describe, with the live profile or a named one (its range overrides included). Use it to test a strategy without a table. Cards like "Ah Kd"; board like "Qs Jh 2c". Amounts in big blinds; sizes are raise-to for the street.',
      inputSchema: {
        type: 'object',
        required: ['heroCards', 'potBB', 'toCallBB', 'heroStackBB', 'position'],
        properties: {
          heroCards: { type: 'string', description: 'Two cards, e.g. "Ah Kd".' },
          board: { type: 'string', description: 'Zero, three, four or five cards, e.g. "Qs Jh 2c".' },
          potBB: { type: 'number', minimum: 0, description: 'Displayed pot, including the bet being faced.' },
          toCallBB: { type: 'number', minimum: 0 },
          heroStackBB: { type: 'number', minimum: 0, description: 'Chips behind.' },
          effectiveStackBB: { type: 'number', minimum: 0, description: 'Defaults to heroStackBB.' },
          position: { type: 'string', enum: POSITIONS },
          seats: { type: 'integer', minimum: 2, maximum: 9, description: 'Players dealt in. Default 6.' },
          villains: { type: 'integer', minimum: 1, maximum: 8, description: 'Opponents still in. Default 1.' },
          villainPosition: { type: 'string', enum: POSITIONS },
          villainWasAggressor: { type: 'boolean', description: 'Did the opponent take the last raise before the flop. Default: preflop, true when there is a price to call; postflop, false (they called).' },
          villainCalledPreflop: { type: 'boolean', description: 'Did the opponent call before the flop. Default postflop: the opposite of villainWasAggressor.' },
          heroWasAggressor: { type: 'boolean', description: 'Did hero take the last raise before the flop. Default postflop: the opposite of villainWasAggressor.' },
          villainAggression: { type: 'integer', minimum: 0, maximum: 2, description: '0 no bet, 1 a bet to hero, 2 a raise. Default from toCallBB.' },
          facingPreflopRaise: { type: 'boolean' },
          facingThreeBet: { type: 'boolean' },
          preflopRaises: { type: 'integer', minimum: 0, maximum: 6 },
          committedBB: { type: 'number', minimum: 0, description: 'What the hand has already cost hero.' },
          profileId: { type: 'string', description: 'Solve with this profile instead of the live one.' },
          iterations: { type: 'integer', minimum: 1000, maximum: 30000, description: 'Equity samples. Default 6000.' },
          seed: { type: 'integer' },
          heroStreetBetBB: { type: 'number', minimum: 0, description: "Hero's chips already in front this street, so the answer can be given as both a street total and chips added. Default 0." },
        },
        additionalProperties: false,
      },
      handler: (a) => {
        const s = getSettings();
        const hero = cards(a.heroCards, 'heroCards');
        if (hero.length !== 2) throw new Error('heroCards must be exactly two cards.');
        const board = cards(a.board ?? '', 'board');
        if (![0, 3, 4, 5].includes(board.length)) throw new Error('board must have 0, 3, 4 or 5 cards.');
        const toCall = Number(a.toCallBB);
        const heroStack = Number(a.heroStackBB);
        const street = streetOf(board);
        const live = activeProfile(s);
        const profile = typeof a.profileId === 'string' ? resolveProfile(a.profileId, s, 'profileId') : live;
        // Who had the initiative, when the caller did not say. The same
        // reading the autopilot makes. Preflop, "facing a raise" is the
        // engine's own bar — the big blind faces one at any price, every
        // other seat only above the blind it still owes in an unopened pot —
        // and a raise faced is the opponent's. Postflop an opponent not known
        // to have raised is one who called, and then hero was the raiser.
        const heroPos = position(a.position, 'position');
        const facingPreflopRaise =
          typeof a.facingPreflopRaise === 'boolean'
            ? a.facingPreflopRaise
            : street === 'preflop' && (heroPos === 'BB' ? toCall > 0.01 : toCall > 1.05);
        const villainWasAggressor =
          typeof a.villainWasAggressor === 'boolean' ? a.villainWasAggressor : street === 'preflop' ? facingPreflopRaise : false;
        const villainCalledPreflop =
          typeof a.villainCalledPreflop === 'boolean' ? a.villainCalledPreflop : street !== 'preflop' && !villainWasAggressor;
        const heroWasAggressor =
          typeof a.heroWasAggressor === 'boolean' ? a.heroWasAggressor : street !== 'preflop' && !villainWasAggressor;
        const applied: string[] = [];
        if (typeof a.seats !== 'number') applied.push('seats=6');
        if (typeof a.villains !== 'number') applied.push('villains=1');
        if (typeof a.effectiveStackBB !== 'number') applied.push('effectiveStackBB=heroStackBB');
        if (typeof a.facingPreflopRaise !== 'boolean') applied.push(`facingPreflopRaise=${facingPreflopRaise}`);
        if (typeof a.villainWasAggressor !== 'boolean') applied.push(`villainWasAggressor=${villainWasAggressor}`);
        if (typeof a.villainCalledPreflop !== 'boolean') applied.push(`villainCalledPreflop=${villainCalledPreflop}`);
        if (typeof a.heroWasAggressor !== 'boolean') applied.push(`heroWasAggressor=${heroWasAggressor}`);
        if (typeof a.villainAggression !== 'number') applied.push(`villainAggression=${toCall > 0 ? 1 : 0}`);
        if (typeof a.facingThreeBet !== 'boolean') applied.push('facingThreeBet=false');
        if (typeof a.committedBB !== 'number') applied.push('committedBB=0');
        if (typeof a.iterations !== 'number') applied.push('iterations=6000');
        if (typeof a.seed !== 'number') applied.push('seed=1');
        const spot: Spot = {
          hero,
          board,
          potBB: Number(a.potBB),
          toCallBB: toCall,
          heroStackBB: heroStack,
          effectiveStackBB: typeof a.effectiveStackBB === 'number' ? a.effectiveStackBB : heroStack,
          position: heroPos,
          seats: typeof a.seats === 'number' ? a.seats : 6,
          villains: typeof a.villains === 'number' ? a.villains : 1,
          villainPosition: a.villainPosition !== undefined ? position(a.villainPosition, 'villainPosition') : null,
          villainWasAggressor,
          villainCalledPreflop,
          heroWasAggressor,
          villainAggression: typeof a.villainAggression === 'number' ? a.villainAggression : toCall > 0 ? 1 : 0,
          facingPreflopRaise,
          facingThreeBet: typeof a.facingThreeBet === 'boolean' ? a.facingThreeBet : false,
          preflopRaises: typeof a.preflopRaises === 'number' ? a.preflopRaises : undefined,
          committedBB: typeof a.committedBB === 'number' ? a.committedBB : 0,
          style: s.style,
          tuning: profile ? tuningOfProfile(profile) : undefined,
          bluff: s.autopilot.bluff,
          readConfidence: 1,
          simIterations: typeof a.iterations === 'number' ? a.iterations : 6000,
          seed: typeof a.seed === 'number' ? a.seed : 1,
        };
        // A named profile's ranges, for this solve only; the live profile's
        // come back afterwards. Same thread, synchronous solve, so nothing
        // else can run in between.
        if (profile && profile !== live) applyProfileCharts(profile.charts ?? null);
        let d;
        try {
          d = decide(spot);
        } finally {
          if (profile && profile !== live) applyProfileCharts(live?.charts ?? null);
        }
        const streetBet = typeof a.heroStreetBetBB === 'number' ? a.heroStreetBetBB : 0;
        // The engine's sizeBB is chips added for CALL and the stack behind for
        // ALL-IN, and the street total for BET/RAISE. Both are given here.
        const additionalBB =
          d.action === 'CALL' || d.action === 'ALL-IN' ? r2(d.sizeBB) : d.action === 'BET' || d.action === 'RAISE' ? r2(Math.max(0, d.sizeBB - streetBet)) : 0;
        const totalBB = d.action === 'FOLD' ? null : d.action === 'CHECK' ? r2(streetBet) : d.action === 'CALL' || d.action === 'ALL-IN' ? r2(streetBet + d.sizeBB) : r2(d.sizeBB);
        return {
          profile: profile ? profile.id : `(style: ${s.style})`,
          profileVersion: profileVersionOf(profile, s),
          settings: { style: s.style, bluff: s.autopilot.bluff, tuning: profile ? tuningOfProfile(profile) : null, chartOverrides: Object.keys(profile?.charts ?? {}), strategyPack: strategyPackVersion() || null },
          appliedDefaults: applied,
          positionUsed: heroPos,
          seatsUsed: spot.seats,
          street: d.street,
          action: d.action,
          sizeBB: d.sizeBB,
          totalBB,
          additionalBB,
          sizeConvention: 'sizeBB: street total for BET/RAISE, chips added for CALL, stack behind for ALL-IN. totalBB / additionalBB give both for every action.',
          equity: d.equity,
          requiredEquity: d.requiredEquity,
          ev: d.ev,
          spr: Number.isFinite(d.spr) ? d.spr : null,
          hand: { label: d.handLabel, category: d.strength.category, madeWithHoleCards: d.strength.madeWithHoleCards, outs: d.outs },
          villainRange: { label: d.villainRangeLabel, percent: d.villainRangePercent },
          confidence: d.confidence,
          chartWeight: d.chartWeight,
          model: d.model,
          reasons: d.reasons,
          alternatives: d.alternatives,
          exactEquity: d.exact,
          ms: d.ms,
        };
      },
    },
    {
      name: 'wait_for_turn',
      description:
        "Live play, fast: blocks until it is the hero's turn, then returns one compact packet with everything needed to decide: cards, board, position, pot, price, stacks, live opponents, the legal actions as { action, amountBB }, and the engine's own answer already solved. Every amount is a plain number of big blinds. Answer with act. While the packet is open a deadline runs: if you have not acted by then, the engine plays its answer for you (secondsLeft and atDeadline say when and what). Routine spots (preflop chart folds, by default) are played by the engine without waking you, listed in autoPlayed. It also opens your cards and clicks back in after a sit-out while it waits. Returns status 'waiting' if the turn does not come within timeoutSec; just call again. Needs \"allow actions\" for the deadline to be armed.",
      inputSchema: {
        type: 'object',
        properties: {
          timeoutSec: { type: 'number', minimum: 1, maximum: WAIT_MAX_SEC, description: `How long to wait for the turn. Default ${WAIT_DEFAULT_SEC}.` },
          deadlineSec: {
            type: 'number',
            minimum: DEADLINE_MIN_SEC,
            maximum: DEADLINE_MAX_SEC,
            description: `Seconds you get before the engine plays the spot. Default ${DEADLINE_DEFAULT_SEC}. Keep it well inside the table's own clock.`,
          },
          fallback: { type: 'boolean', description: 'false: no deadline, the client’s own clock decides. Default true.' },
          routine: { type: 'boolean', description: 'Default true: the engine plays routine spots at once (preflop chart folds, and pots under askMinPotBB) and you are only woken for the rest; autoPlayed lists what it played. false: every spot is yours.' },
          askMinPotBB: { type: 'number', minimum: 0, description: 'With routine: pots smaller than this go to the engine too. Default 0 (only chart folds).' },
          leaseToken: { type: 'string', description: 'While a lease is held, without its token the wait only watches: no deadline, no routine play.' },
        },
        additionalProperties: false,
      },
      handler: (a, ctx) => {
        const s = getSettings();
        if (!stakeTable.isConnected()) throw new Error('Not connected to a table. The user connects on the Browser page.');
        if (a.fallback !== false && !s.mcp.allowActions) throw new Error('This connection may not act: switch on "Allow actions" on the AI Access page, or pass fallback: false to only watch.');
        return waitForTurn(waitOpts(a, ctx.client));
      },
    },
    {
      name: 'act',
      description:
        'Press a button at the live table: FOLD, CHECK, CALL, BET, RAISE or ALL-IN. sizeBB is the raise-to total for the street, in big blinds. sizing chooses how: "auto" (default) clicks a preset within maxDeviationPct (default 20) of sizeBB, else types it; "exact" types it and refuses rather than bet a different amount; "preset" takes the nearest preset. Guard a click to the spot you decided on with expectHandId / expectTurnId (from get_table or wait_for_turn): on a mismatch nothing is clicked and the error is STALE_TURN. idempotencyKey makes a retry safe: the same key returns the first result. The reply says what was planned (sizeBB = plannedToBB, the street total; requestedSizeBB is what you asked for; control = preset / typed / all-in-button / button) and, after a real click, result.status (confirmed / timeout / unknown) with executedToBB read back off the table. Opens face-down cards first when the user allows that, and answers the client\'s "are you sure you want to fold" dialog. With next: true it then waits for your following turn and returns its packet, exactly as wait_for_turn would. Needs "allow actions" and a licence, and the leaseToken when a lease is held. dryRun shows the plan, including any min/max adjustment, without clicking.',
      inputSchema: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['FOLD', 'CHECK', 'CALL', 'BET', 'RAISE', 'ALL-IN'] },
          sizeBB: { type: 'number', minimum: 0, description: 'For BET and RAISE: the raise-to amount for the street.' },
          sizing: { type: 'string', enum: ['auto', 'exact', 'preset'], description: 'How sizeBB is put in. Default auto.' },
          maxDeviationPct: { type: 'number', minimum: 0, maximum: 1000, description: 'auto/preset: the widest gap between a preset and sizeBB at which the preset is clicked. Default 20 for auto.' },
          failOnClamp: { type: 'boolean', description: 'Refuse instead of moving a typed amount onto the table minimum or maximum. Default true with sizing exact, else false.' },
          expectHandId: { type: 'string', description: 'Refuse (STALE_TURN) unless the table is still on this hand.' },
          expectTurnId: { type: 'string', description: 'Refuse (STALE_TURN) unless this is still the same decision point.' },
          expectStateHash: { type: 'string', description: 'Refuse (STALE_TURN) unless nothing on the table has changed since that read.' },
          idempotencyKey: { type: 'string', description: 'Any unique string per intended action. A repeat with the same key returns the original result without clicking.' },
          confirmMs: { type: 'integer', minimum: 0, maximum: CONFIRM_MAX_MS, description: `How long to watch the table for the action to land. Default ${CONFIRM_DEFAULT_MS}; 0 skips it.` },
          leaseToken: { type: 'string', description: 'Required while a lease is held (see lease).' },
          dryRun: { type: 'boolean', description: 'Plan only; click nothing.' },
          next: { type: 'boolean', description: 'After acting, wait for the next turn and return its packet. Default false.' },
          timeoutSec: { type: 'number', minimum: 1, maximum: WAIT_MAX_SEC, description: `With next: how long to wait. Default ${WAIT_DEFAULT_SEC}.` },
          deadlineSec: { type: 'number', minimum: DEADLINE_MIN_SEC, maximum: DEADLINE_MAX_SEC, description: `With next: the deadline on the next spot. Default ${DEADLINE_DEFAULT_SEC}.` },
          fallback: { type: 'boolean', description: 'With next: false disarms the deadline on the next spot.' },
          routine: { type: 'boolean', description: 'With next: default true: the engine plays routine spots at once (preflop chart folds, and pots under askMinPotBB) and you are only woken for the rest; autoPlayed lists what it played. false: every spot is yours.' },
          askMinPotBB: { type: 'number', minimum: 0, description: 'With routine: pots smaller than this go to the engine too. Default 0 (only chart folds).' },
        },
        additionalProperties: false,
      },
      handler: async (a, ctx) => {
        needActions();
        if (!(await license.isLicensed())) throw new ToolError('NOT_LICENSED', 'Acting needs an active licence, the same one the autopilot needs.');
        if (autopilot.isRunning()) throw new ToolError('AUTOPILOT_RUNNING', 'The autopilot is running. Stop it first (autopilot stop) — two hands on one mouse is how sessions end.');
        checkLease(a.leaseToken, 'act');
        const dryRun = a.dryRun === true;
        const idem = typeof a.idempotencyKey === 'string' && a.idempotencyKey && !dryRun ? a.idempotencyKey : null;
        if (idem) {
          const seen = actResults.get(idem);
          if (seen) return { ...(await seen.result), replayed: true, idempotencyKey: idem };
        }
        const run = actOnce(a, ctx.client, dryRun);
        if (idem) rememberAct(idem, run);
        return run;
      },
    },
    {
      name: 'autopilot',
      description:
        'Control the unattended loop: "start" (optionally with a profileId to make live first), "stop", or "state". Starting needs "allow actions" and a licence confirmed by the server.',
      inputSchema: {
        type: 'object',
        required: ['command'],
        properties: {
          command: { type: 'string', enum: ['start', 'stop', 'state'] },
          profileId: { type: 'string', description: 'With start: activate this profile before starting.' },
          leaseToken: { type: 'string', description: 'With start, while a lease is held.' },
        },
        additionalProperties: false,
      },
      handler: async (a) => {
        if (a.command === 'state') return stripChips(autopilot.state());
        if (a.command === 'stop') {
          autopilot.stop('Stopped by the AI client.');
          // "Stop" means nothing plays: an armed deadline from any client goes too.
          const disarmed = deadline.current?.state === 'open' && deadline.current.deadlineAt !== null;
          deadline.reset();
          return { ...stripChips(autopilot.state()), deadlineDisarmed: disarmed };
        }
        needActions();
        checkLease(a.leaseToken, 'autopilot start');
        if (typeof a.profileId === 'string') {
          const s = needStrategyEdits();
          if (!allProfiles(s).some((p) => p.id === a.profileId)) throw new Error(`No profile "${a.profileId}".`);
          saveSettings({ activeProfileId: a.profileId });
        }
        const allowed = await license.assertRunnable();
        if (!allowed.ok) throw new Error(allowed.message);
        const r = await autopilot.start();
        if (!r.ok) throw new Error(r.message);
        return { message: r.message, state: stripChips(autopilot.state()) };
      },
    },
    {
      name: 'configure_play',
      description:
        'Change how the app plays, apart from the profile: opponent reads on or off, the bluff dial, the risk style (need "allow strategy edits"); the session limits and the all-in switch (need "allow actions"). Returns what is in force afterwards. Omitted fields are left alone.',
      inputSchema: {
        type: 'object',
        properties: {
          useOpponentReads: { type: 'boolean', description: 'Size villain ranges from what each player has been doing. The record-only rule: measured sessions play the same strategy regardless of who sat down.' },
          bluffEnabled: { type: 'boolean' },
          bluffLevel: { type: 'integer', minimum: BLUFF_MIN_LEVEL, maximum: BLUFF_MAX_LEVEL, description: `${BLUFF_MIN_LEVEL}..${BLUFF_MAX_LEVEL}. Heads-up it buys something; multiway it does not; the top is not a winning setting.` },
          style: { type: 'string', enum: ['conservative', 'balanced', 'aggressive'], description: 'The risk style the profile knobs sit on. Rarely worth changing.' },
          stopLossBB: { type: 'number', minimum: 0, description: 'Stop once down this many bb from the session start. 0 disables.' },
          stopWinBB: { type: 'number', minimum: 0, description: '0 disables.' },
          maxHands: { type: 'integer', minimum: 0 },
          maxMinutes: { type: 'integer', minimum: 0 },
          allowAllIn: { type: 'boolean', description: 'Let the autopilot stack off unattended. Off, it stops and hands the spot to the user.' },
        },
        additionalProperties: false,
      },
      handler: (a) => {
        const s = getSettings();
        const patch: Partial<AppSettings> = {};
        const ap = { ...s.autopilot };
        let touchedAutopilot = false;
        if (a.useOpponentReads !== undefined || a.bluffEnabled !== undefined || a.bluffLevel !== undefined || a.style !== undefined) needStrategyEdits();
        if (a.stopLossBB !== undefined || a.stopWinBB !== undefined || a.maxHands !== undefined || a.maxMinutes !== undefined || a.allowAllIn !== undefined) needActions();
        if (typeof a.useOpponentReads === 'boolean') patch.useOpponentReads = a.useOpponentReads;
        if (typeof a.style === 'string') patch.style = a.style as AppSettings['style'];
        if (typeof a.bluffEnabled === 'boolean' || typeof a.bluffLevel === 'number') {
          ap.bluff = {
            ...ap.bluff,
            ...(typeof a.bluffEnabled === 'boolean' ? { enabled: a.bluffEnabled } : {}),
            ...(typeof a.bluffLevel === 'number' ? { level: a.bluffLevel } : {}),
          };
          touchedAutopilot = true;
        }
        for (const k of ['stopLossBB', 'stopWinBB', 'maxHands', 'maxMinutes'] as const) {
          if (typeof a[k] === 'number') {
            ap[k] = a[k] as number;
            touchedAutopilot = true;
          }
        }
        if (typeof a.allowAllIn === 'boolean') {
          ap.allowAllIn = a.allowAllIn;
          touchedAutopilot = true;
        }
        if (touchedAutopilot) patch.autopilot = ap;
        if (Object.keys(patch).length === 0) throw new Error('Nothing to change: give at least one field.');
        const next = saveSettings(patch);
        return {
          useOpponentReads: next.useOpponentReads,
          style: next.style,
          bluff: next.autopilot.bluff,
          limits: { stopLossBB: next.autopilot.stopLossBB, stopWinBB: next.autopilot.stopWinBB, maxHands: next.autopilot.maxHands, maxMinutes: next.autopilot.maxMinutes },
          allowAllIn: next.autopilot.allowAllIn,
          note: autopilot.isRunning() ? 'The autopilot is running; limit changes settle after a few seconds of no further edits.' : undefined,
        };
      },
    },
    {
      name: 'list_profiles',
      description: 'Every strategy profile (built-ins and the user\'s own) with their knobs and range overrides, which one is live, the knob limits and the recommended one.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: () => {
        const s = getSettings();
        return {
          activeProfileId: s.activeProfileId,
          recommendedProfileId: RECOMMENDED_PROFILE_ID,
          limits: PROFILE_LIMITS,
          chartSlots: CHART_KEYS,
          profiles: allProfiles(s).map((p) => profileView(p, s)),
        };
      },
    },
    {
      name: 'save_profile',
      description:
        'Create or update one of the user\'s strategy profiles. Give a name, the knobs to set (unset knobs come from "base", default balanced) and optionally "charts": chart slot → range notation. Built-ins cannot be edited; copy one by naming it as base. Read krypt://guide/strategy first.',
      inputSchema: {
        type: 'object',
        required: ['name'],
        properties: {
          id: { type: 'string', description: 'Update an existing profile of yours; omit to create.' },
          name: { type: 'string' },
          base: { type: 'string', description: 'Profile id whose knobs fill in whatever you do not set. Default balanced.' },
          ...knobSchema(),
          charts: { type: 'object', description: 'Chart slot → range notation. See list_profiles.chartSlots.' },
          activate: { type: 'boolean', description: 'Make it the live profile after saving.' },
        },
        additionalProperties: false,
      },
      handler: (a) => {
        const s = needStrategyEdits();
        const id = typeof a.id === 'string' && a.id ? a.id : `ai-${slug(String(a.name))}-${randomBytes(2).toString('hex')}`;
        if (BUILT_IN_PROFILES.some((b) => b.id === id)) throw new Error('The built-in profiles cannot be edited — save under a new name with this one as base.');
        const profile = resolveProfile({ ...a, id }, s, 'profile');
        profile.name = String(a.name).slice(0, 40);
        delete profile.builtIn;
        profile.charts = checkedCharts(profile.charts, 'save_profile');
        const mine = s.strategyProfiles ?? [];
        const at = mine.findIndex((p) => p.id === id);
        const next = at >= 0 ? mine.map((p, i) => (i === at ? profile : p)) : [...mine, profile];
        const saved = saveSettings({ strategyProfiles: next, ...(a.activate === true ? { activeProfileId: id } : {}) });
        const stored = allProfiles(saved).find((p) => p.id === id);
        if (!stored) throw new Error('The profile did not survive validation.');
        return { created: at < 0, profile: profileView(stored, saved), tuning: tuningOfProfile(stored) };
      },
    },
    {
      name: 'delete_profile',
      description: 'Delete one of the user\'s profiles. If it was live, Balanced becomes live.',
      inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } }, additionalProperties: false },
      handler: (a) => {
        const s = needStrategyEdits();
        const id = String(a.id);
        if (BUILT_IN_PROFILES.some((b) => b.id === id)) throw new Error('Built-in profiles cannot be deleted.');
        if (!(s.strategyProfiles ?? []).some((p) => p.id === id)) throw new Error(`No profile "${id}".`);
        const saved = saveSettings({
          strategyProfiles: (s.strategyProfiles ?? []).filter((p) => p.id !== id),
          ...(s.activeProfileId === id ? { activeProfileId: 'balanced' } : {}),
        });
        return { deleted: id, activeProfileId: saved.activeProfileId };
      },
    },
    {
      name: 'activate_profile',
      description: 'Make a profile the live one. The autopilot plays it from its next decision; tell the user.',
      inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } }, additionalProperties: false },
      handler: (a) => {
        const s = needStrategyEdits();
        const id = String(a.id);
        const p = allProfiles(s).find((x) => x.id === id);
        if (!p) throw new Error(`No profile "${id}".`);
        const saved = saveSettings({ activeProfileId: id });
        return { activeProfileId: saved.activeProfileId, profile: profileView(p, saved), tuning: tuningOfProfile(p) };
      },
    },
    {
      name: 'get_range',
      description:
        'The preflop range in force for a spot, as a 13x13 grid with weights: "open" (first in), "vs-raise" (3-bet and call ranges facing one raise) or "vs-3bet" (4-bet and call after opening). Reflects the live profile\'s overrides.',
      inputSchema: {
        type: 'object',
        required: ['kind', 'position'],
        properties: {
          kind: { type: 'string', enum: ['open', 'vs-raise', 'vs-3bet'] },
          position: { type: 'string', enum: POSITIONS, description: "Hero's seat." },
          raiser: { type: 'string', enum: POSITIONS, description: 'For vs-raise: the opener\'s seat. Default CO.' },
          seats: { type: 'integer', minimum: 2, maximum: 9, description: 'Default 6.' },
        },
        additionalProperties: false,
      },
      handler: (a) => {
        const s = getSettings();
        const seats = typeof a.seats === 'number' ? a.seats : 6;
        const hero = position(a.position, 'position');
        const p = activeProfile(s);
        if (a.kind === 'open') return { seatOrder: seatOrder(seats), open: rangeView(openRange(hero, seats, p?.openShift ?? 0)) };
        if (a.kind === 'vs-raise') {
          const raiser = a.raiser !== undefined ? position(a.raiser, 'raiser') : 'CO';
          const c = vsRaiseCharts(hero, raiser, seats, p?.blindDefence ?? 0);
          return { seatOrder: seatOrder(seats), threeBet: rangeView(c.threeBet), call: rangeView(c.call) };
        }
        const c = vsThreeBetCharts();
        return { fourBet: rangeView(c.threeBet), call: rangeView(c.call) };
      },
    },
    {
      name: 'simulate',
      description:
        'Play profile A (and optionally B) against the fleet\'s measured opponent pool on the same deals and report bb/100 with 95% intervals and, for two profiles, the paired difference. Knobs and range overrides both count; the simulator runs on the shipped charts, never the served pack. Takes about ten seconds per thousand paired hands, off the main thread. Refused while the autopilot is running.',
      inputSchema: {
        type: 'object',
        required: ['profileA'],
        properties: {
          profileA: { type: ['string', 'object'], description: 'A profile id, or an object {base?, ...knobs, charts?}.' },
          profileB: { type: ['string', 'object'], description: 'Optional second profile for a paired comparison.' },
          hands: { type: 'integer', minimum: 100, maximum: 4000, description: 'Default 1000.' },
          stake: { type: 'string', enum: STAKES, description: 'Default 0.01/0.02.' },
          seats: { type: ['integer', 'string'], description: '2-9, or "pool" (default) for the measured table-size mix.' },
          seed: { type: 'integer', description: 'Default 1. Same seed, same deals.' },
          iterations: { type: 'integer', minimum: 1000, maximum: 15000, description: 'Equity samples per decision. Default 3000.' },
        },
        additionalProperties: false,
      },
      handler: async (a) => {
        if (autopilot.isRunning()) throw new Error('Not while the autopilot is running.');
        const s = getSettings();
        const pa = resolveProfile(a.profileA, s, 'profileA');
        const pb = a.profileB !== undefined ? resolveProfile(a.profileB, s, 'profileB') : null;
        pa.charts = checkedCharts(pa.charts, 'profileA');
        if (pb) pb.charts = checkedCharts(pb.charts, 'profileB');
        const hands = typeof a.hands === 'number' ? a.hands : 1000;
        const iterations = typeof a.iterations === 'number' ? a.iterations : 3000;
        const seatsIn = a.seats;
        const seats: number | 'pool' = typeof seatsIn === 'number' && seatsIn >= 2 && seatsIn <= 9 ? seatsIn : 'pool';
        const heroOf = (p: StrategyProfile, label: string) => ({
          label,
          style: s.style,
          tuning: tuningOfProfile(p),
          bluff: s.autopilot.bluff,
          simIterations: iterations,
          charts: p.charts ?? null,
        });
        const sim = {
          hands,
          seats,
          stake: typeof a.stake === 'string' ? a.stake : '0.01/0.02',
          buyInBB: 100,
          seed: typeof a.seed === 'number' ? a.seed : 1,
          hero: heroOf(pa, 'A'),
          ...(pb ? { heroB: heroOf(pb, 'B') } : {}),
        };
        const started = Date.now();
        const out = (await runWorker({ kind: 'simulate', sim })) as SimWorkerResult;
        return {
          hands,
          seats,
          stake: sim.stake,
          seed: sim.seed,
          iterations,
          poolSize: out.poolSize,
          A: { profile: pa.id, chartSlots: Object.keys(pa.charts ?? {}), ...statsView(out.stats) },
          ...(pb ? { B: { profile: pb.id, chartSlots: Object.keys(pb.charts ?? {}), ...statsView(out.statsB) } } : {}),
          ...(out.duplicate
            ? {
                paired: {
                  diffBB100: r2(out.duplicate.diffBB100),
                  ci95: r2(out.duplicate.diffCI95),
                  aWins: out.duplicate.aWins,
                  bWins: out.duplicate.bWins,
                  ties: out.duplicate.ties,
                  reading: 'B minus A per deal. Inside the interval is noise.',
                },
              }
            : {}),
          ms: Date.now() - started,
          caveat: 'Opponents are recorded frequencies that never adapt. Compare strategies; never quote this as a winrate.',
        };
      },
    },
    {
      name: 'replay',
      description:
        'Put the user\'s own recorded decisions back through the engine under a candidate profile (and optionally a second) and report which decisions would have changed: action mix, differences from what was played by street, and the spots where the candidates disagree. Says how differently a profile would act on real hands, never whether it would have won. Off the main thread; about a second per hundred decisions.',
      inputSchema: {
        type: 'object',
        required: ['profileA'],
        properties: {
          profileA: { type: ['string', 'object'], description: 'A profile id, or an object {base?, ...knobs, charts?}.' },
          profileB: { type: ['string', 'object'] },
          sessionId: { type: 'string', description: 'One session; default the most recent ones.' },
          sessions: { type: 'integer', minimum: 1, maximum: 10, description: 'How many recent sessions when sessionId is not given. Default 2.' },
          maxDecisions: { type: 'integer', minimum: 20, maximum: 1500, description: 'The most recent this many decisions. Default 400.' },
          streets: { type: 'array', items: { type: 'string', enum: ['preflop', 'flop', 'turn', 'river'] }, description: 'Only these streets.' },
          iterations: { type: 'integer', minimum: 1000, maximum: 15000, description: 'Equity samples per solve. Default 4000.' },
          maxFlips: { type: 'integer', minimum: 0, maximum: 100, description: 'How many disagreeing spots to list. Default 20.' },
        },
        additionalProperties: false,
      },
      handler: async (a) => {
        if (autopilot.isRunning()) throw new Error('Not while the autopilot is running.');
        const s = getSettings();
        const pa = resolveProfile(a.profileA, s, 'profileA');
        const pb = a.profileB !== undefined ? resolveProfile(a.profileB, s, 'profileB') : null;
        pa.charts = checkedCharts(pa.charts, 'profileA');
        if (pb) pb.charts = checkedCharts(pb.charts, 'profileB');
        const ids =
          typeof a.sessionId === 'string'
            ? [resolveSessionId(a.sessionId)]
            : recorder
                .list()
                .slice(0, typeof a.sessions === 'number' ? a.sessions : 2)
                .map((x) => x.id);
        if (!ids.length) throw new Error('No session has been recorded yet.');
        const streets = Array.isArray(a.streets) && a.streets.length ? new Set(a.streets.map(String)) : null;
        const all = loadDecisions(ids, streets);
        const max = typeof a.maxDecisions === 'number' ? a.maxDecisions : 400;
        const decisions = all.slice(-max);
        if (!decisions.length) throw new Error(`No recorded decisions in ${ids.join(', ')}${streets ? ' on those streets' : ''}.`);
        const candidates = [candidateOf(pa, s), ...(pb ? [candidateOf(pb, s)] : [])];
        if (pb && pb.id === pa.id) candidates[1].id = `${pb.id} (B)`;
        const started = Date.now();
        const report = (await runWorker({
          kind: 'replay',
          decisions,
          candidates,
          opts: { iterations: typeof a.iterations === 'number' ? a.iterations : 4000, maxFlips: typeof a.maxFlips === 'number' ? a.maxFlips : 20 },
        })) as ReplayReport;
        return { sessions: ids, decisionsAvailable: all.length, ...report, ms: Date.now() - started };
      },
    },
    {
      name: 'list_sessions',
      description: 'Recorded sessions on this machine, newest first: id (the folder name), when, how many log records and whether raw frames exist. The current recording is flagged.',
      inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Default 30.' } }, additionalProperties: false },
      handler: (a) => {
        const limit = typeof a.limit === 'number' ? a.limit : 30;
        const cur = recorder.currentSession()?.id ?? null;
        return {
          current: cur,
          folder: recorder.folder(),
          sessions: recorder.list().slice(0, limit).map((x) => ({ ...x, recording: x.id === cur })),
        };
      },
    },
    {
      name: 'session_summary',
      description:
        'One session, summarised the way the fleet reports read it: hero hands, net and bb/100 with its 95% interval, stack-offs, biggest hands, rebuys, the action mix by street, preflop VPIP/PFR, results by position and by hand class, the table\'s rake and per-player ledger. Default: the session recording now, else the most recent.',
      inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, additionalProperties: false },
      handler: (a) => {
        const id = resolveSessionId(a.sessionId);
        const report = summariseSession(readEvents(id));
        return stripChips({ ...sessionMeta(id), ...report, session: { ...report.session, id: report.session.id ?? id } });
      },
    },
    {
      name: 'get_session_events',
      description:
        'The raw session log, newest last: decisions, actions, hand results, rebuys, and everybody\'s inferred hand history (hand-start, act, cards, hand-end). Filter by kinds or by the hero hand number.',
      inputSchema: {
        type: 'object',
        properties: {
          kinds: { type: 'array', items: { type: 'string' }, description: 'e.g. ["decision","action","hand"] or ["hand-start","act","cards","hand-end"].' },
          handId: { type: 'integer', description: 'Only records of this hero hand number.' },
          limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Default 100.' },
          sessionId: { type: 'string', description: 'A past session folder name; default the current or most recent session.' },
          sinceSeq: { type: 'integer', minimum: 0, description: 'Only records with a seq above this: pass lastSeq from the previous call to follow the log.' },
          requireCurrent: { type: 'boolean', description: 'Fail instead of falling back to an older session when nothing is recording now.' },
        },
        additionalProperties: false,
      },
      handler: (a) => {
        const limit = typeof a.limit === 'number' ? a.limit : 100;
        const kinds = Array.isArray(a.kinds) ? new Set(a.kinds.map(String)) : null;
        if (a.requireCurrent === true && !recorder.currentSession()) throw new ToolError('NOT_FOUND', 'No session is recording now (recording may be switched off in Settings).');
        const id = resolveSessionId(a.sessionId);
        const since = typeof a.sinceSeq === 'number' ? a.sinceSeq : null;
        const all = readEvents(id);
        const events = all.filter((e) => {
          if (since !== null && !(Number(e.seq) > since)) return false;
          if (kinds && !kinds.has(String(e.kind))) return false;
          if (typeof a.handId === 'number' && e.handId !== a.handId && !(e.kind === 'hand' && e.n === a.handId)) return false;
          return true;
        });
        const lastSeq = all.reduce((m, e) => (Number.isFinite(Number(e.seq)) ? Math.max(m, Number(e.seq)) : m), since ?? 0);
        return { ...sessionMeta(id), total: events.length, lastSeq, events: stripChips(events.slice(-limit)) };
      },
    },
    {
      name: 'get_frames',
      description:
        'Raw table reads from a session\'s frames.jsonl, about one per second: every seat\'s stack, chips in front, badge, flags and shown cards, plus board, pot and price. The ground truth under every other record. Default: the last 60 frames of the current or most recent session; or a seq window (seq is shared with the session log, so a decision\'s seq places it among the frames).',
      inputSchema: {
        type: 'object',
        properties: {
          sessionId: { type: 'string' },
          limit: { type: 'integer', minimum: 1, maximum: 300, description: 'Default 60.' },
          seqFrom: { type: 'integer', minimum: 0 },
          seqTo: { type: 'integer', minimum: 0 },
        },
        additionalProperties: false,
      },
      handler: async (a) => {
        const id = resolveSessionId(a.sessionId);
        const limit = typeof a.limit === 'number' ? a.limit : 60;
        const frames = await readFrames(id, limit, typeof a.seqFrom === 'number' ? a.seqFrom : null, typeof a.seqTo === 'number' ? a.seqTo : null);
        return {
          ...sessionMeta(id),
          count: frames.length,
          flags: 'e empty · f folded · d dealt in · a on the clock · D dealer · h hero',
          frames: frames.map(frameView),
        };
      },
    },
    {
      name: 'get_hands',
      description: "The app's own recent decisions (what it saw, what it recommended, at what equity) and the session's aggregate stats.",
      inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Default 50.' } }, additionalProperties: false },
      handler: (a) => stripChips({ hands: history.list(typeof a.limit === 'number' ? a.limit : 50), stats: history.stats() }),
    },
    {
      name: 'get_opponents',
      description: 'Per-player reads the app has built: hands seen, VPIP, PFR, showdowns and the cards they showed. atTable limits it to the seats at the current table.',
      inputSchema: {
        type: 'object',
        properties: {
          atTable: { type: 'boolean', description: 'Only players at the table read most recently.' },
          limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Default 50, most recently seen first.' },
        },
        additionalProperties: false,
      },
      handler: (a) => {
        const limit = typeof a.limit === 'number' ? a.limit : 50;
        const latest = engine.latestTable();
        const list = a.atTable === true && latest ? opponents.atTable(latest) : opponents.list();
        return { players: stripChips([...list].sort((x, y) => y.lastSeen - x.lastSeen).slice(0, limit)) };
      },
    },
    {
      name: 'get_runs',
      description: 'Past autopilot runs: when, how many hands, the result in big blinds, and why each one stopped.',
      inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Default 20.' } }, additionalProperties: false },
      handler: (a) => ({ runs: stripChips(runHistory.list(typeof a.limit === 'number' ? a.limit : 20)) }),
    },
    {
      name: 'get_log',
      description: "The app's recent log lines: what the reader, the autopilot and this server have been saying. The first place to look when something refuses.",
      inputSchema: {
        type: 'object',
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 600, description: 'Default 120.' },
          level: { type: 'string', enum: ['info', 'warn', 'error'], description: 'Only this level and above.' },
        },
        additionalProperties: false,
      },
      handler: (a) => {
        const limit = typeof a.limit === 'number' ? a.limit : 120;
        const rank = { info: 0, warn: 1, error: 2 } as const;
        const min = typeof a.level === 'string' ? rank[a.level as keyof typeof rank] : 0;
        return { lines: logger.recent().filter((l) => rank[l.level] >= min).slice(-limit) };
      },
    },
    {
      name: 'read_notes',
      description: 'Your own notebook on this install: whatever you or another AI client wrote with write_note — reads on the user, strategies tried, what was measured. Read it at the start of a session.',
      inputSchema: { type: 'object', properties: { tail: { type: 'integer', minimum: 500, maximum: 200000, description: 'Characters from the end. Default 20000.' } }, additionalProperties: false },
      handler: (a) => {
        const p = notesPath();
        const text = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
        const tail = typeof a.tail === 'number' ? a.tail : 20000;
        return { path: p, totalChars: text.length, text: text.slice(-tail) };
      },
    },
    {
      name: 'write_note',
      description: 'Append to your notebook on this install (markdown, up to 4000 characters per note). Timestamped and tagged with the client that wrote it. The notebook is capped; the oldest notes fall off.',
      inputSchema: { type: 'object', required: ['text'], properties: { text: { type: 'string' } }, additionalProperties: false },
      handler: (a, ctx) => {
        const text = String(a.text).trim().slice(0, 4000);
        if (!text) throw new Error('Nothing to write.');
        fs.mkdirSync(mcpDir(), { recursive: true });
        const p = notesPath();
        let body = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
        body += `\n## ${new Date().toISOString()}${ctx.client ? ` — ${ctx.client}` : ''}\n${text}\n`;
        if (body.length > NOTES_CAP) {
          const cut = body.indexOf('\n## ', body.length - NOTES_CAP);
          body = cut > 0 ? body.slice(cut) : body.slice(-NOTES_CAP);
        }
        fs.writeFileSync(p, body, 'utf8');
        return { path: p, totalChars: body.length };
      },
    },
  ]);
}

// ── Annotations and output schemas ────────────────────────────────────────

/** Tools that change nothing anywhere. */
const READ_ONLY = new Set([
  'get_status', 'get_table', 'wait_for_change', 'solve', 'solve_spot', 'list_profiles', 'get_range', 'simulate', 'replay',
  'list_sessions', 'session_summary', 'get_session_events', 'get_frames', 'get_hands', 'get_opponents', 'get_runs', 'get_log',
  'read_notes', 'inspect_table_markup', 'vision_status', 'vision_read',
]);
/** Tools that can move money at the table (directly, or by arming something that will). */
const MONEY = new Set(['act', 'wait_for_turn', 'autopilot', 'vision_play']);

const NUM: JsonSchema = { type: 'number' };
const NUM_OR_NULL: JsonSchema = { type: ['number', 'null'] };
const STR_OR_NULL: JsonSchema = { type: ['string', 'null'] };
const IDS = {
  tableId: STR_OR_NULL,
  handId: STR_OR_NULL,
  handNumber: NUM_OR_NULL,
  turnId: STR_OR_NULL,
  seq: NUM_OR_NULL,
  stateHash: STR_OR_NULL,
};

const OUTPUT_SCHEMAS: Record<string, McpTool['outputSchema']> = {
  get_table: {
    type: 'object',
    properties: {
      schemaVersion: NUM,
      at: NUM,
      ...IDS,
      view: { type: 'string', enum: ['table', 'no_table'] },
      phase: { type: ['string', 'null'], enum: ['between_hands', 'dealing', 'betting', 'showdown', null] },
      turn: { type: 'string', enum: ['ours', 'theirs', 'unknown', 'no-hand'] },
      clock: { type: 'object' },
      board: { type: 'array', items: { type: 'string' } },
      boards: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
      runItTwice: { type: 'boolean' },
      potBB: NUM,
      potIncludesStreetBets: { type: 'boolean' },
      streetBetsBB: NUM,
      potCollectedBB: NUM,
      toCallBB: NUM,
      callAmountBB: NUM,
      allInCall: { type: 'boolean' },
      anteBB: NUM,
      stakeVerified: { type: 'boolean' },
      buttonSeat: NUM_OR_NULL,
      sbSeat: NUM_OR_NULL,
      bbSeat: NUM_OR_NULL,
      positionSource: { type: ['string', 'null'] },
      positionsFrozen: { type: 'boolean' },
      hero: { type: 'object' },
      seats: { type: 'array', items: { type: 'object' } },
      handActions: { type: 'array', items: { type: 'object' } },
      actions: { type: 'array', items: { type: 'object' } },
      presets: { type: 'array', items: { type: 'string' } },
      presetOptions: { type: 'array', items: { type: 'object' } },
      hasBetInput: { type: 'boolean' },
      warnings: { type: 'array', items: { type: 'string' } },
      blocking: STR_OR_NULL,
      unknownCards: NUM,
    },
    required: ['schemaVersion', 'turn', 'board', 'potBB', 'toCallBB', 'hero', 'seats', 'actions'],
  },
  act: {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      dryRun: { type: 'boolean' },
      action: { type: 'string' },
      sizeBB: NUM,
      requestedSizeBB: NUM_OR_NULL,
      plannedToBB: NUM_OR_NULL,
      plannedAdditionalBB: NUM,
      control: { type: 'string', enum: ['preset', 'typed', 'all-in-button', 'button'] },
      presetUsed: STR_OR_NULL,
      exact: { type: ['boolean', 'null'] },
      adjustment: { type: 'object' },
      typedBB: NUM,
      ...IDS,
      instruction: { type: 'string' },
      clicked: { type: 'array', items: { type: 'string' } },
      plan: { type: 'array', items: { type: 'string' } },
      message: { type: 'string' },
      result: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['confirmed', 'timeout', 'unknown'] },
          action: { type: 'string' },
          executedToBB: NUM_OR_NULL,
          executedAdditionalBB: NUM_OR_NULL,
          handId: STR_OR_NULL,
          turnId: STR_OR_NULL,
          confirmedAt: NUM_OR_NULL,
          observed: { type: 'string' },
        },
      },
      foldDialog: { type: 'string' },
      replayed: { type: 'boolean' },
      next: { type: 'object' },
    },
    required: ['ok', 'dryRun', 'action', 'sizeBB', 'control'],
  },
};

function annotate(list: McpTool[]): McpTool[] {
  return list.map((t) => {
    const readOnly = READ_ONLY.has(t.name);
    const annotations: ToolAnnotations = {
      readOnlyHint: readOnly,
      destructiveHint: !readOnly && MONEY.has(t.name),
      idempotentHint: readOnly,
      openWorldHint: MONEY.has(t.name),
    };
    return { ...t, annotations, ...(OUTPUT_SCHEMAS[t.name] ? { outputSchema: OUTPUT_SCHEMAS[t.name] } : {}) };
  });
}

function resources(): McpResource[] {
  return [
    {
      uri: 'krypt://guide/tools',
      name: 'How to use the Krypt Poker+ tools',
      description: 'Which tool for what, the house rules, and what needs permission.',
      mimeType: 'text/markdown',
      read: () => toolsGuide(),
    },
    {
      uri: 'krypt://guide/strategy',
      name: 'Writing a strategy',
      description: 'Every knob with its limits and what has been measured, the range notation, the chart slots, and how to test a profile.',
      mimeType: 'text/markdown',
      read: () =>
        strategyGuide({
          limits: PROFILE_LIMITS as unknown as Record<string, { min: number; max: number; step: number }>,
          chartKeys: CHART_KEYS,
          shipped: shippedCharts(),
          builtIns: BUILT_IN_PROFILES,
          recommendedId: RECOMMENDED_PROFILE_ID,
        }),
    },
    {
      uri: 'krypt://guide/findings',
      name: 'What has been measured',
      description: 'The findings behind the defaults: the pool, the rake, which knobs move the winrate and which do not, and where the losses come from.',
      mimeType: 'text/markdown',
      read: () => findingsGuide(),
    },
    {
      uri: 'krypt://table',
      name: 'The live table',
      description: 'The same snapshot get_table returns, as JSON.',
      mimeType: 'application/json',
      read: async () => JSON.stringify(tableView(await liveTable()), null, 2),
    },
    {
      uri: 'krypt://status',
      name: 'App status',
      description: 'Connection, autopilot, licence and live strategy, as JSON.',
      mimeType: 'application/json',
      read: async () => {
        const t = tools().find((x) => x.name === 'get_status')!;
        return JSON.stringify(await t.handler({}, { client: dispatcher?.clientName ?? null }), null, 2);
      },
    },
    {
      uri: 'krypt://notes',
      name: 'Your notebook',
      description: 'What read_notes returns, as text.',
      mimeType: 'text/markdown',
      read: () => (fs.existsSync(notesPath()) ? fs.readFileSync(notesPath(), 'utf8').slice(-20000) : ''),
    },
  ];
}

function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'profile'
  );
}

interface SimWorkerResult {
  stats: SimStats;
  statsB: SimStats | null;
  duplicate: DuplicateStats | null;
  poolSize: number;
}

/** A heavy job on the worker thread, so neither the UI nor a live loop stalls. One at a time. */
function runWorker(job: Record<string, unknown>): Promise<unknown> {
  if (workerBusy) return Promise.reject(new Error('A simulation or replay is already running; wait for it.'));
  workerBusy = true;
  return new Promise((resolve, reject) => {
    const file = path.join(__dirname, 'simWorker.js');
    if (!fs.existsSync(file)) {
      workerBusy = false;
      reject(new Error('The simulator worker is not in this build.'));
      return;
    }
    const w = new Worker(file, { workerData: job });
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      workerBusy = false;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      void w.terminate();
      finish(() => reject(new Error('The job took longer than ten minutes and was stopped.')));
    }, 10 * 60 * 1000);
    w.on('message', (m: { result?: unknown; error?: string; progress?: unknown }) => {
      if (m.error) finish(() => reject(new Error(m.error)));
      else if (m.result !== undefined) finish(() => resolve(m.result));
    });
    w.on('error', (err) => finish(() => reject(err)));
    w.on('exit', (code) => {
      if (code !== 0) finish(() => reject(new Error(`The worker exited with code ${code}.`)));
    });
  });
}
