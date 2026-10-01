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
import { McpDispatcher, type McpResource, type McpTool } from '@shared/mcp/protocol';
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
import { describeSizing, presetsFromLabels } from '@shared/poker/sizing';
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

function tableView(t: DomTable): Record<string, unknown> {
  // Only presets the sizing mapper understands: they are the ones `act` can
  // click, and none of them is written in table currency.
  const presets = (presetsFromLabels(t.presets) ?? []).map((p) => p.label);
  return {
    at: t.at,
    turn: t.turn,
    board: t.board,
    potBB: r2(t.potBB),
    toCallBB: r2(t.toCallBB),
    anteBB: r2(t.anteBB),
    // False when the blinds did not read and the conversion to bb is a carry
    // or a guess: every amount below is then less certain than it looks.
    stakeVerified: t.bigBlind > 0 && !t.blindsCarried,
    dealtIn: t.dealtIn,
    hero: {
      seat: t.heroIndex,
      position: t.heroPosition,
      stackBB: r2(t.heroStackBB),
      stackReadable: t.heroStackReadable,
      folded: t.heroFolded,
      cards: t.heroIndex >= 0 ? (t.seats[t.heroIndex]?.cards ?? []) : [],
      cardsFaceDown: t.cardsFaceDown,
    },
    seats: t.seats
      .filter((s) => !s.empty)
      .map((s) => ({
        seat: s.index,
        name: s.name,
        stackBB: r2(s.stackBB),
        betBB: r2(s.betBB),
        position: s.position,
        dealtIn: s.dealtIn,
        folded: s.folded,
        onClock: s.active,
        dealer: s.dealer,
        hero: s.hero,
        cards: s.cards,
        badge: s.lastAction,
      })),
    actions: t.buttons.map((b) => actionView(b, t.chipsPerBB)).filter((x) => x !== null),
    presets,
    hasBetInput: t.hasBetInput,
    confirmFold: t.confirmFold,
    // One warning names the carried stake in table currency.
    warnings: t.warnings.map((w) => w.replace(/\s*\([0-9.,]+\/[0-9.,]+\)/, '')),
    blocking: t.blocking,
    unknownCards: t.unknownCards,
  };
}

async function liveTable(): Promise<DomTable> {
  if (!stakeTable.isConnected()) throw new Error('Not connected to a table. The user connects on the Browser page.');
  return stakeTable.read(getSettings().tableUsername);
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

function needActions(): AppSettings {
  const s = getSettings();
  if (!s.mcp.allowActions) throw new Error('This connection may not act: switch on "Allow actions" on the AI Access page.');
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
}): Promise<Record<string, unknown>> {
  const until = Date.now() + opts.timeoutSec * 1000;
  let last: DomTable | null = null;
  let skipKey = opts.notKey ?? null;
  const played: string[] = [];
  let lastOpenAt = 0;
  let sitBacks = 0;
  for (;;) {
    if (autopilot.isRunning()) throw new Error('The autopilot is running. Stop it first (autopilot stop), or let it play.');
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
      if (open) return withPlayed(packetView(t, open, Date.now(), null), played);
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
              return withPlayed(packetView(t, again, Date.now(), previous), played);
            }
            return withPlayed(packetView(t, spot, Date.now(), previous), played);
          }
        }
        const armed = opts.fallback && s.mcp.allowActions;
        deadlineClient = opts.client;
        const spot = deadline.issue(key, advice, armed ? opts.deadlineSec * 1000 : null);
        return withPlayed(packetView(t, spot, Date.now(), previous), played);
      }
    }
    if (Date.now() >= until) {
      const previous = deadline.takePrevious();
      return {
        status: 'waiting',
        turn: last?.turn ?? null,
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

function withPlayed(packet: Record<string, unknown>, played: string[]): Record<string, unknown> {
  return played.length ? { ...packet, autoPlayed: played } : packet;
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
}

type ActResult = Record<string, unknown> & { action: string; sizeBB: number; key: string };

/** Press one action at the live table. Shared by the act tool and the deadline. The caller holds the click lock. */
async function performAct(a: ActArgs): Promise<ActResult> {
  const s = getSettings();
  let table = await liveTable();
  if (needsOpen(table) && s.autoOpenCards) {
    if (await stakeTable.clickOpen()) table = await liveTable();
  }
  if (table.turn !== 'ours') throw new Error(`It is not the hero's turn (turn: ${table.turn}).`);
  if (table.blocking) throw new Error(`The read is not usable: ${table.blocking}`);
  const hero = table.seats[table.heroIndex];
  if (!hero) throw new Error('Could not find the hero seat.');
  const key = spotKey(table);
  let action = a.action as ActionPlan['action'];
  const sizeBB = a.sizeBB;
  if ((action === 'BET' || action === 'RAISE') && !(sizeBB > 0)) throw new Error('BET and RAISE need a positive sizeBB.');
  const eff = effectiveStack(table);
  const street = streetOf(parseCards(table.board.join(' ')));
  const onScreen = presetsFromLabels(table.presets);
  const engineAction = action as 'FOLD' | 'CHECK' | 'CALL' | 'BET' | 'RAISE' | 'ALL-IN';
  const sizing = describeSizing(engineAction, sizeBB, table.potBB, street, eff, onScreen ?? undefined, table.toCallBB);
  let exactBB = sizing.exactBB;
  let allInIsOneClick = false;
  if (action === 'BET' || action === 'RAISE' || action === 'ALL-IN') {
    const sizeable = (sizing.preset !== null && onScreen !== null) || table.hasBetInput;
    if (!sizeable) {
      const shoveOnBar = table.buttons.some((b) => ALL_IN_RE.test(b)) && !(onScreen ?? []).some((p) => p.allIn);
      if (!shoveOnBar) throw new Error(`No sizing control on screen for a ${action}. Buttons: ${bbText(table.buttons.join(', '), table.chipsPerBB) || 'none'}.`);
      allInIsOneClick = true;
      action = 'ALL-IN';
    }
  }
  if (action === 'ALL-IN' && !allInIsOneClick) exactBB = Number((hero.stackBB + hero.betBB).toFixed(2));
  const callIsAllIn = action === 'CALL' && table.toCallBB >= hero.stackBB * 0.98;
  // The deadline plays unattended, so it answers to the same switch the
  // autopilot does: a stack-off with "allow all-ins" off is the user's.
  if (a.allInGate && !s.autopilot.allowAllIn) {
    const via = commitsStack({ action: action as typeof engineAction, preset: sizing.preset, presetsOnScreen: onScreen, sizeBB: exactBB, stackBehindBB: hero.stackBB, toCallBB: table.toCallBB });
    if (via) throw new Error(`${action} here puts the whole stack in and "allow all-ins" is off, so it was left to the user`);
  }
  const plan: ActionPlan = {
    action,
    preset: allInIsOneClick ? null : sizing.preset,
    amount: allInIsOneClick || action === 'FOLD' || action === 'CHECK' || action === 'CALL' ? null : Number((exactBB * table.chipsPerBB).toFixed(2)),
    dryRun: a.dryRun,
    callIsAllIn,
    allInIsOneClick,
  };
  const outcome = await stakeTable.act(plan);
  // The client asks before a fold it thinks you will regret, and covers
  // the action bar while it asks. Answer it the way the autopilot does:
  // a free check if it offers one, else the fold.
  let confirmed: string | null = null;
  if (outcome.ok && !plan.dryRun && (action === 'FOLD' || action === 'CHECK')) {
    await sleep(450);
    const after = await stakeTable.read(s.tableUsername);
    if (after.confirmFold) {
      const check = after.confirmFold.canCheck;
      const answer = await stakeTable.act({ action: check ? 'CONFIRM-CHECK' : 'CONFIRM-FOLD', preset: null, amount: null, dryRun: false });
      confirmed = answer.ok
        ? check
          ? 'the client offered a free check instead of the fold, and it was taken'
          : 'the fold was confirmed'
        : `the client asked to confirm and the answer did not land: ${answer.message}`;
    }
  }
  if (recorder.isRecording()) {
    recorder.write('observation', {
      what: a.via === 'ai' ? 'mcp-act' : `mcp-${a.via}-act`,
      client: a.client,
      action,
      sizeBB: exactBB,
      preset: plan.preset,
      dryRun: plan.dryRun,
      ok: outcome.ok,
      clicked: outcome.clicked,
      confirmed,
    });
  }
  logger.info(`[mcp] ${a.via === 'ai' ? '' : a.via + ' '}act ${action}${sizeBB ? ` ${sizeBB}bb` : ''} → ${outcome.ok ? outcome.clicked.join(' → ') || 'planned' : outcome.message}`);
  if (!outcome.ok) throw new Error(bbText(outcome.message, table.chipsPerBB));
  return {
    ok: true,
    dryRun: plan.dryRun,
    action,
    sizeBB: exactBB,
    key,
    instruction: sizing.instruction,
    clicked: outcome.clicked.map((l) => bbText(l, table.chipsPerBB)),
    plan: outcome.plan.map((l) => bbText(l, table.chipsPerBB)),
    message: bbText(outcome.message, table.chipsPerBB),
    ...(confirmed ? { confirmed } : {}),
  };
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
  };
}

// ── The tools ─────────────────────────────────────────────────────────────

function tools(): McpTool[] {
  return [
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
          permissions: { allowActions: s.mcp.allowActions, allowStrategyEdits: s.mcp.allowStrategyEdits },
          tableUsername: s.tableUsername,
        };
      },
    },
    {
      name: 'get_table',
      description:
        'Read the live table right now: every seat (name, stack, chips in front, position, folded, on the clock, shown cards), the board, pot, price to call, whose turn it is, and the buttons as { action, amountBB } and the sizing presets on screen. Every amount is a plain number of big blinds.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: async () => tableView(await liveTable()),
    },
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
        return {
          profile: profile ? profile.id : `(style: ${s.style})`,
          street: d.street,
          action: d.action,
          sizeBB: d.sizeBB,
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
        'Press a button at the live table: FOLD, CHECK, CALL, BET, RAISE or ALL-IN. sizeBB is the raise-to total for the street, in big blinds; the app maps it onto the client\'s preset buttons or types it. Opens face-down cards first when the user allows that, and answers the client\'s "are you sure you want to fold" dialog. With next: true it then waits for your following turn and returns its packet, exactly as wait_for_turn would: one call per decision. Needs "allow actions" and a licence. Refuses when it is not the hero\'s turn or the autopilot is running. dryRun shows the plan without clicking.',
      inputSchema: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['FOLD', 'CHECK', 'CALL', 'BET', 'RAISE', 'ALL-IN'] },
          sizeBB: { type: 'number', minimum: 0, description: 'For BET and RAISE: the raise-to amount for the street.' },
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
        if (!(await license.isLicensed())) throw new Error('Acting needs an active licence, the same one the autopilot needs.');
        if (autopilot.isRunning()) throw new Error('The autopilot is running. Stop it first (autopilot stop) — two hands on one mouse is how sessions end.');
        const dryRun = a.dryRun === true;
        // Claim the open spot before anything awaits, so the deadline cannot
        // fire between the AI deciding and the click.
        const claimed = dryRun ? null : deadline.claim();
        let r: ActResult;
        try {
          r = await withClickLock(() =>
            performAct({ action: String(a.action), sizeBB: typeof a.sizeBB === 'number' ? a.sizeBB : 0, dryRun, client: ctx.client, via: 'ai', allInGate: false }),
          );
        } catch (err) {
          const message = (err as Error).message;
          // Nothing was pressed: hand the spot back to the deadline for
          // whatever time it had left, so a bad size is not a clock fold.
          if (claimed) deadline.release(claimed);
          const cur = deadline.current;
          if (!claimed && cur && cur.state === 'fallback') {
            throw new Error(`Too late: ${cur.outcome ?? 'the deadline passed and the engine is playing this spot'}. (${message})`);
          }
          throw err;
        }
        const { key, ...acted } = r;
        if (a.next !== true || dryRun) return acted;
        return { ...acted, next: await waitForTurn(waitOpts(a, ctx.client, key)) };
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
        },
        additionalProperties: false,
      },
      handler: async (a) => {
        if (a.command === 'state') return stripChips(autopilot.state());
        if (a.command === 'stop') {
          autopilot.stop('Stopped by the AI client.');
          return stripChips(autopilot.state());
        }
        needActions();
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
        return stripChips({ sessionId: id, ...report, session: { ...report.session, id: report.session.id ?? id } });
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
        },
        additionalProperties: false,
      },
      handler: (a) => {
        const limit = typeof a.limit === 'number' ? a.limit : 100;
        const kinds = Array.isArray(a.kinds) ? new Set(a.kinds.map(String)) : null;
        const id = resolveSessionId(a.sessionId);
        const events = readEvents(id).filter((e) => {
          if (kinds && !kinds.has(String(e.kind))) return false;
          if (typeof a.handId === 'number' && e.handId !== a.handId && !(e.kind === 'hand' && e.n === a.handId)) return false;
          return true;
        });
        return { sessionId: id, total: events.length, events: stripChips(events.slice(-limit)) };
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
          sessionId: id,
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
  ];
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
