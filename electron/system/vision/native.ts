/**
 * Screen capture and OS input, through one long-lived helper process.
 *
 * Started once and kept: the helper takes about a second to come up (and on
 * Windows the C# compile another on first run), but after that a command is a
 * pipe round trip — a few milliseconds for a click, ~10-25ms for a
 * multi-region grab on Windows. Paying the start-up on every read would make
 * the reader slower than the old vision layer it is meant to beat.
 *
 * Windows: PowerShell compiling C# against user32/GDI (nativeSource.ts).
 * macOS: osascript running JavaScript for Automation against CoreGraphics,
 * AppKit and System Events (macSource.ts). Same line protocol both ways; the
 * differences a caller could see are absorbed here: grab's union picture is
 * cut up in this file, a blank copy is refused, "ctrl" becomes "cmd", and the
 * three macOS permissions are checked before the call that needs them, since
 * every one of them fails silently otherwise.
 */
import { execFile, execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { app, shell, systemPreferences } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NATIVE_CS } from './nativeSource';
import { MAC_JXA } from './macSource';
import { cropRects, lineReader, looksBlank } from '@shared/vision/helperImage';

export { lineReader };

export interface WindowInfo {
  hwnd: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Pending {
  resolve: (payload: string) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const CALL_TIMEOUT_MS = 10_000;
/** The first start compiles the C# — allow for a slow disk and a cold .NET. */
const START_TIMEOUT_MS = 45_000;

const isMac = process.platform === 'darwin';

let proc: ChildProcessWithoutNullStreams | null = null;
let ready: Promise<void> | null = null;
let nextId = 1;
/** The calls waiting on the current process. Each process has its own map, so a dying one rejects only its own. */
let pending = new Map<number, Pending>();
let workDir = '';
let lastError: string | null = null;

export function configure(dir: string): void {
  workDir = dir;
}

export function supported(): boolean {
  return process.platform === 'win32' || isMac;
}

export function error(): string | null {
  return lastError ?? permError;
}

/** UTF-8 byte-order mark, written by code point so no invisible character sits in this file. */
const BOM = String.fromCharCode(0xfeff);

function script(): string {
  const hash = createHash('sha1').update(NATIVE_CS).digest('hex').slice(0, 12);
  const dll = path.join(workDir, `krypt-vision-${hash}.dll`).replace(/'/g, "''");
  // The DLL is keyed by the source hash, so an update recompiles and an
  // unchanged source loads in ~100ms instead of compiling for ~1s.
  return [
    "$ErrorActionPreference = 'Stop'",
    `$dll = '${dll}'`,
    'if (-not (Test-Path $dll)) {',
    "  $src = @'",
    NATIVE_CS,
    "'@",
    '  Add-Type -TypeDefinition $src -ReferencedAssemblies System.Drawing -OutputAssembly $dll -OutputType Library',
    '}',
    'Add-Type -Path $dll',
    '[KryptVision.Host]::Run()',
    '',
  ].join('\r\n');
}

/** The macOS script; the pid lets it step past the app's own capture-protected HUD. */
export function macScript(): string {
  return MAC_JXA.replace('__OWN_PID__', String(process.pid));
}

function spawnHelper(): ChildProcessWithoutNullStreams {
  if (isMac) {
    const file = path.join(workDir, 'krypt-vision-mac.js');
    fs.writeFileSync(file, macScript(), 'utf8');
    return spawn('/usr/bin/osascript', ['-l', 'JavaScript', file]);
  }
  const file = path.join(workDir, 'krypt-vision.ps1');
  // With a byte-order mark: Windows PowerShell 5.1 reads a mark-less file in
  // the ANSI codepage, and this script embeds a path under the user's profile
  // — a non-ASCII Windows username would arrive mangled and the DLL would
  // never be found.
  fs.writeFileSync(file, `${BOM}${script()}`, 'utf8');
  return spawn(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file],
    { windowsHide: true },
  );
}

function start(): Promise<void> {
  if (ready) return ready;
  if (!supported()) return Promise.reject(new Error(`Screen reading is not available on ${process.platform}.`));
  if (!workDir) return Promise.reject(new Error('Native helper has no working directory.'));

  ready = new Promise<void>((resolve, reject) => {
    fs.mkdirSync(workDir, { recursive: true });
    const child = spawnHelper();
    const mine = new Map<number, Pending>();
    proc = child;
    pending = mine;
    calls = 0;
    modeSynced = false;
    let started = false;
    let stderr = '';

    const timer = setTimeout(() => {
      if (started) return;
      lastError = `The screen helper did not start within ${START_TIMEOUT_MS / 1000}s. ${stderr.trim()}`.trim();
      child.kill();
      reject(new Error(lastError));
    }, START_TIMEOUT_MS);

    child.stdout.setEncoding('ascii');
    child.stdout.on(
      'data',
      lineReader((line) => {
        if (!started) {
          if (line === 'ready' || line.startsWith('ready ')) {
            started = true;
            lastError = null;
            clearTimeout(timer);
            resolve();
          }
          return;
        }
        const sp1 = line.indexOf(' ');
        const sp2 = line.indexOf(' ', sp1 + 1);
        const id = Number(line.slice(0, sp1));
        const status = sp2 < 0 ? line.slice(sp1 + 1) : line.slice(sp1 + 1, sp2);
        const payload = sp2 < 0 ? '' : line.slice(sp2 + 1);
        const p = mine.get(id);
        if (!p) return;
        mine.delete(id);
        clearTimeout(p.timer);
        if (status === 'ok') p.resolve(payload);
        else p.reject(new Error(payload || 'screen helper error'));
      }),
    );
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (c: string) => {
      stderr = (stderr + c).slice(-4000);
    });
    // A write to a helper that just died is EPIPE on the stream; its exit
    // handler reports it. Unhandled, it would take the main process down.
    child.stdin.on('error', () => undefined);
    child.on('exit', (code, signal) => {
      const why = `The screen helper exited (${signal ?? `code ${code}`}). ${stderr.trim().split(/\r?\n/).slice(-3).join(' ')}`.trim();
      for (const [, p] of mine) {
        clearTimeout(p.timer);
        p.reject(new Error(why));
      }
      mine.clear();
      if (!started) {
        clearTimeout(timer);
        reject(new Error(why));
      }
      // Only the current process clears the shared state: an old one exiting
      // after a restart must not null out its replacement.
      if (proc === child) {
        if (!retiring.has(child)) lastError = why;
        proc = null;
        ready = null;
      }
      retiring.delete(child);
    });
  });
  return ready;
}

/** Processes stopped on purpose (recycled, unjammed): their exit is not an error to report. */
const retiring = new Set<ChildProcessWithoutNullStreams>();

function retire(): void {
  const child = proc;
  if (!child) return;
  retiring.add(child);
  proc = null;
  ready = null;
  try {
    child.stdin.end();
    child.kill();
  } catch {
    /* already gone */
  }
}

// ── macOS recycling ─────────────────────────────────────────────────────────
// A JXA process that runs for hours holds on to bridge objects it cannot be
// made to free early. Every so often the host looks at its resident size and,
// past a limit, replaces it at the next quiet moment: a ~1s respawn instead of
// a process that grows until the Mac swaps.
const MAC_RSS_LIMIT_KB = 600_000;
let calls = 0;
let recycleWanted = false;
let recycles = 0;
let lastRssKb: number | null = null;

function rssOf(pid: number, cb: (kb: number | null) => void): void {
  execFile('/bin/ps', ['-o', 'rss=', '-p', String(pid)], (e, out) => cb(e ? null : Number(String(out).trim()) || null));
}

function noteCall(): void {
  // Every 25 calls, not 200: the first real-Mac soak (2026-12-10) grew 4.5 MB
  // per grab, so 200 grabs between looks could pass the limit by 900 MB. One
  // ps every 25 calls is noise next to 25 screen copies.
  if (!isMac || !proc || ++calls % 25 !== 0) return;
  const child = proc;
  rssOf(child.pid ?? 0, (kb) => {
    lastRssKb = kb;
    if (kb !== null && kb > MAC_RSS_LIMIT_KB && proc === child) recycleWanted = true;
  });
}

async function call(op: string, args: Array<string | number> = [], timeoutMs = CALL_TIMEOUT_MS): Promise<string> {
  if (recycleWanted && pending.size === 0) {
    recycleWanted = false;
    recycles++;
    retire();
  }
  await start();
  const child = proc;
  if (!child) throw new Error(lastError ?? 'The screen helper is not running.');
  const mine = pending;
  const id = nextId++;
  noteCall();
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      mine.delete(id);
      // On macOS one stuck call (an Apple event waiting on a consent prompt, a
      // slow screencapture) holds the single-threaded helper, and every call
      // queued behind it would time out in turn. Replace it instead.
      if (isMac && proc === child) {
        lastError = `screen helper: ${op} timed out, restarted it`;
        retire();
      }
      reject(new Error(`screen helper: ${op} timed out`));
    }, timeoutMs);
    mine.set(id, { resolve, reject, timer });
    child.stdin.write(`${id} ${op}${args.length ? ' ' + args.join(' ') : ''}\n`);
  });
}

export async function warmUp(): Promise<void> {
  await call('ping');
}

// ── macOS permissions ───────────────────────────────────────────────────────
// All three are granted to the app (osascript's responsible process), and
// each fails quietly: without Screen Recording a copy is the wallpaper and
// other apps' window titles are hidden, without Accessibility a click goes
// nowhere, without Automation the first typed amount waits on a prompt. So
// they are checked before the call that needs them and turned into something
// to act on. The app is ad-hoc signed, so macOS treats every update as a new
// app: a switch can show ON and no longer apply. The messages say so.
let permError: string | null = null;
let screenAsked = false;
let screenOkUntil = 0;
let lastScreenRespawn = 0;
let axAsked = false;
let axTrusted: boolean | null = null;
type Automation = 'unknown' | 'ok' | 'denied' | 'pending';
let automation: Automation = 'unknown';
let automationProbe: Promise<Automation> | null = null;

const STALE =
  ' If it already shows as on (this happens after an update), select Krypt Poker+ in that list, remove it with −, add it again, then quit and reopen the app.';
export const SCREEN_MSG =
  'Screen Recording is off for Krypt Poker+, so it cannot see the table. Turn it on in System Settings → Privacy & Security → Screen Recording, then quit and reopen the app.' +
  STALE;
const AX_MSG =
  'Accessibility is off for Krypt Poker+, so it cannot click or type. Turn it on in System Settings → Privacy & Security → Accessibility.' + STALE;
const AE_MSG =
  'Krypt Poker+ is not allowed to control System Events, which it types amounts through. Allow it in System Settings → Privacy & Security → Automation.';
const BLANK_MSG =
  'The screen copy came back blank. Screen Recording is probably off (or macOS is waiting for you to re-allow it) — check System Settings → Privacy & Security → Screen Recording.';

function clearPerm(prefix: string): void {
  if (permError?.startsWith(prefix)) permError = null;
}

/** Screen Recording, answered by the helper — the process that captures. */
async function macScreen(ask = false): Promise<boolean> {
  if (!isMac) return true;
  if (Date.now() < screenOkUntil) return true;
  const r = await call('perm', [ask || !screenAsked ? 'ask' : 'check']);
  screenAsked = true;
  const v = /screen=(\S)/.exec(r)?.[1] ?? '?';
  // '?' = the check is not bridged on this macOS: let it through, the blank
  // check below still guards the reads.
  if (v !== '0') {
    screenOkUntil = Date.now() + 30_000;
    clearPerm('Screen Recording');
    return true;
  }
  // A process keeps the answer it started with, so while it says no, replace
  // the helper (at most every 5 s, when idle) and ask a fresh one next time.
  if (Date.now() - lastScreenRespawn > 5_000) {
    lastScreenRespawn = Date.now();
    recycleWanted = true;
  }
  permError = SCREEN_MSG;
  return false;
}

async function needScreen(): Promise<void> {
  if (!(await macScreen())) throw new Error(SCREEN_MSG);
}

function needInput(): void {
  if (!isMac) return;
  // Asks (opens the system prompt) once per run; after that just reports.
  const trusted = systemPreferences.isTrustedAccessibilityClient(!axAsked);
  axAsked = true;
  // Granted while the helper was running: some grants only reach a process
  // that starts after them, so let a fresh helper pick it up.
  if (trusted && axTrusted === false) recycleWanted = true;
  axTrusted = trusted;
  if (trusted) {
    clearPerm('Accessibility');
    return;
  }
  permError = AX_MSG;
  throw new Error(AX_MSG);
}

/**
 * Automation → System Events, asked in a separate, short-lived process: the
 * first Apple event shows a consent prompt and blocks until it is answered,
 * which in the helper would hold every read behind it. `processes.length`
 * has to reach System Events; a name lookup can be answered locally.
 */
export function probeAutomation(): Promise<Automation> {
  if (!isMac) return Promise.resolve('ok');
  if (automation === 'ok') return Promise.resolve('ok');
  if (automationProbe) return automationProbe;
  automationProbe = new Promise<Automation>((resolve) => {
    execFile(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', '-e', "Application('System Events').processes.length"],
      { timeout: 120_000 },
      (err, _out, stderr) => {
        if (!err) automation = 'ok';
        else automation = /-1743|not authori[sz]ed|not allowed/i.test(String(stderr)) ? 'denied' : 'pending';
        if (automation === 'ok') clearPerm('Krypt Poker+ is not allowed');
        else if (automation === 'denied') permError = AE_MSG;
        automationProbe = null;
        resolve(automation);
      },
    );
  });
  return automationProbe;
}

async function needAutomation(): Promise<void> {
  if (!isMac) return;
  const a = automation === 'ok' ? 'ok' : await probeAutomation();
  if (a !== 'ok') throw new Error(a === 'denied' ? AE_MSG : 'Waiting for macOS to allow Krypt Poker+ to control System Events — answer the prompt, then try again.');
}

/**
 * Ask for everything up front, at a moment the user chose (picking the table,
 * turning play on), instead of in the middle of a hand. Never throws.
 */
export async function prepareMac(): Promise<void> {
  if (!isMac) return;
  try {
    await macScreen(true);
  } catch {
    /* reported through error() */
  }
  try {
    needInput();
  } catch {
    /* reported through error() */
  }
  void probeAutomation();
}

/** True when macOS is withholding Screen Recording — window titles are then app names only. */
export function screenBlocked(): boolean {
  return isMac && permError === SCREEN_MSG;
}

// ── Windows and capture ─────────────────────────────────────────────────────

export async function windows(): Promise<WindowInfo[]> {
  // Without Screen Recording macOS hides other apps' window titles; ask now,
  // so the prompt comes up and a missing title gets the right explanation.
  if (isMac) await macScreen().catch(() => false);
  const out = await call('windows');
  if (!out) return [];
  return out.split(';').map((row) => {
    const [hwnd, x, y, w, h, title] = row.split(',');
    return { hwnd, x: +x, y: +y, w: +w, h: +h, title: Buffer.from(title ?? '', 'base64').toString('utf8') };
  });
}

/** The window's client area in screen pixels (on macOS its whole frame, in points); throws when it is gone or minimised. */
export async function clientRect(hwnd: string): Promise<ScreenRect> {
  const [x, y, w, h] = (await call('rect', [hwnd])).split(',').map(Number);
  return { x, y, w, h };
}

// The macOS capture path. 'cg' is fast; 'sc' (the screencapture tool) is slow
// but keeps working where 'cg' stops. Latched: the two give slightly different
// pixels on Retina, and a glyph book taught on one should not be read on a mix.
let macMode: 'cg' | 'sc' | null = null;
let modeSynced = false;
// Crash fallbacks, in order: the first crash mid-grab turns off the helper's
// object adoption (own=0: leaks, but never crashed in CI; the resident-size
// recycle bounds it), the second also moves to the screencapture path.
let grabCrashes = 0;
let blankStreak = 0;
let lastGrabMs: { capture: number; total: number } | null = null;

async function macGrab(clean: ScreenRect[], args: number[]): Promise<Uint8Array[]> {
  await needScreen();
  if (!modeSynced) {
    modeSynced = true;
    if (grabCrashes >= 1) await call('opts', ['own=0']);
    if (macMode === 'sc') await call('mode', ['sc']);
  }
  const t0 = Date.now();
  let reply: string;
  try {
    reply = await call('grab', args);
  } catch (e) {
    // The helper died inside a copy: step down (see grabCrashes) so the
    // respawned helper does not die the same way on every frame. A recycle
    // never retires a helper mid-call and a timeout rejects with its own
    // message, so an exit here is a crash.
    if (String((e as Error)?.message ?? '').startsWith('The screen helper exited')) {
      grabCrashes++;
      modeSynced = false;
      if (grabCrashes >= 2 && macMode !== 'sc') {
        macMode = 'sc';
        modeSwitches++;
      }
    }
    throw e;
  }
  const [w, h, st, mode, ms, b64] = reply.split(' ');
  const [uw, uh, stride] = [Number(w), Number(h), Number(st)];
  if (mode === 'cg' || mode === 'sc') macMode = mode;
  const data = Buffer.from(b64 ?? '', 'base64');
  lastGrabMs = { capture: Number(ms) || 0, total: Date.now() - t0 };
  if (!(uw > 0 && uh > 0) || data.length < stride * (uh - 1) + uw * 4) throw new Error('screen helper: short screen copy');
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.length);
  // One empty box can be one colour; a whole table cannot.
  if ((clean.length >= 3 || uw * uh >= 40_000) && looksBlank(bytes, uw, uh, stride)) {
    blankStreak++;
    // Twice in a row on the fast path: try the screencapture tool once. Keep
    // it only if it sees something; otherwise the problem is permission.
    if (blankStreak >= 2 && macMode === 'cg') {
      await call('mode', ['sc']);
      const again = await call('grab', args);
      const [w2, h2, st2, , , b2] = again.split(' ');
      const d2 = Buffer.from(b2 ?? '', 'base64');
      const ok2 = Number(w2) > 0 && d2.length >= Number(st2) * (Number(h2) - 1) + Number(w2) * 4;
      if (ok2 && !looksBlank(new Uint8Array(d2.buffer, d2.byteOffset, d2.length), Number(w2), Number(h2), Number(st2))) {
        macMode = 'sc';
        blankStreak = 0;
        modeSwitches++;
        return cropRects(new Uint8Array(d2.buffer, d2.byteOffset, d2.length), Number(w2), Number(h2), Number(st2), Math.min(...clean.map((r) => r.x)), Math.min(...clean.map((r) => r.y)), clean);
      }
      await call('mode', ['cg']);
    }
    screenOkUntil = 0;
    throw new Error(BLANK_MSG);
  }
  blankStreak = 0;
  return cropRects(bytes, uw, uh, stride, Math.min(...clean.map((r) => r.x)), Math.min(...clean.map((r) => r.y)), clean);
}
let modeSwitches = 0;

/**
 * Several screen rectangles from one copy of the screen, as BGRA rows.
 *
 * One copy rather than one per region for the same reason the DOM extractor
 * reads the whole table in one evaluation: regions sampled milliseconds apart
 * can describe a table that never existed.
 */
export async function grab(rects: ScreenRect[]): Promise<Uint8Array[]> {
  if (rects.length === 0) return [];
  const clean = rects.map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)) }));
  const args: number[] = [clean.length];
  for (const r of clean) args.push(r.x, r.y, r.w, r.h);
  if (isMac) return macGrab(clean, args);
  const bytes = Buffer.from(await call('grab', args), 'base64');
  const out: Uint8Array[] = [];
  let off = 0;
  for (const r of clean) {
    const len = r.w * r.h * 4;
    out.push(new Uint8Array(bytes.buffer, bytes.byteOffset + off, len));
    off += len;
  }
  return out;
}

/** For each screen point: is this window the one actually on top there? */
export async function onTop(hwnd: string, points: Array<{ x: number; y: number }>): Promise<boolean[]> {
  if (points.length === 0) return [];
  const args: Array<string | number> = [hwnd, points.length];
  for (const pt of points) args.push(Math.round(pt.x), Math.round(pt.y));
  const out = await call('hit', args);
  return [...out].map((c) => c === '1');
}

export async function png(r: ScreenRect): Promise<Buffer> {
  await needScreen();
  return Buffer.from(await call('png', [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)]), 'base64');
}

// ── Input ───────────────────────────────────────────────────────────────────

export async function glide(x: number, y: number, ms: number): Promise<void> {
  needInput();
  await call('glide', [Math.round(x), Math.round(y), Math.max(0, Math.round(ms))]);
}

export async function click(x: number, y: number, holdMs = 60): Promise<void> {
  needInput();
  await call('click', [Math.round(x), Math.round(y), Math.max(10, Math.round(holdMs))]);
}

export async function typeText(text: string, keyDelayMs = 40): Promise<void> {
  needInput();
  await needAutomation();
  await call('type', [Math.max(0, Math.round(keyDelayMs)), Buffer.from(text, 'utf8').toString('base64')], 30_000);
}

/**
 * A key or chord, e.g. "ctrl+a". On macOS "ctrl" is sent as Command: the
 * callers mean the platform's shortcut modifier (select-all), not Control.
 */
export async function key(combo: string): Promise<void> {
  needInput();
  await needAutomation();
  await call('key', [isMac ? combo.split('+').map((k) => (k.toLowerCase() === 'ctrl' ? 'cmd' : k)).join('+') : combo]);
}

export async function focus(hwnd: string): Promise<boolean> {
  return (await call('focus', isMac ? [hwnd, automation === 'ok' ? 1 : 0] : [hwnd])) !== '0';
}

export async function foreground(): Promise<string> {
  return call('fg');
}

/**
 * macOS only (a no-op on Windows, where clicking a window always brings it
 * forward): make sure the table window is the front window before the first
 * click of an action. A click on a background window of the active browser
 * can be spent on making it key, pressing nothing.
 */
export async function ensureFront(hwnd: string, settleMs = 250): Promise<void> {
  if (!isMac) return;
  if ((await foreground()) === hwnd) return;
  await focus(hwnd).catch(() => false);
  await new Promise((r) => setTimeout(r, settleMs));
  if ((await foreground()) !== hwnd) throw new Error('the table window is not in front — bring it to the front and keep it there');
}

/**
 * macOS only: keys go to the front app, not to the window that was clicked.
 * If the click on the amount box did not bring the table forward, Cmd+A and
 * Backspace would land in whatever is in front — the user's editor included.
 */
export async function assertFront(hwnd: string): Promise<void> {
  if (!isMac) return;
  if ((await foreground()) !== hwnd) throw new Error('the table window did not take focus, so nothing was typed');
}

/** What the macOS helper reports about itself, for the site journal. Null on Windows. */
export async function macInfo(): Promise<Record<string, string | number | null> | null> {
  if (!isMac) return null;
  const out: Record<string, string | number | null> = {};
  try {
    for (const kv of (await call('info')).split(' ')) {
      const i = kv.indexOf('=');
      if (i > 0) out[kv.slice(0, i)] = kv.slice(i + 1);
    }
    if (typeof out.os === 'string') out.os = Buffer.from(out.os, 'base64').toString('utf8');
  } catch (e) {
    out.error = (e as Error).message;
  }
  out.captureMode = macMode;
  out.modeSwitches = modeSwitches;
  out.grabCaptureMs = lastGrabMs?.capture ?? null;
  out.grabTotalMs = lastGrabMs?.total ?? null;
  out.recycles = recycles;
  out.rssKb = lastRssKb;
  out.automation = automation;
  out.accessibility = axTrusted === null ? null : axTrusted ? 'yes' : 'no';
  return out;
}

const PANES = {
  screen: 'Privacy_ScreenCapture',
  accessibility: 'Privacy_Accessibility',
  automation: 'Privacy_Automation',
} as const;
export type MacPane = keyof typeof PANES;

/** Opens System Settings at one of the three privacy lists. */
export async function openPrivacyPane(which: MacPane): Promise<void> {
  if (!isMac || !(which in PANES)) return;
  await shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${PANES[which]}`);
}

/**
 * For the grants an update left stale (the switch shows ON, macOS no longer
 * applies it): clear this app's own entries — no admin rights needed for the
 * current user — and relaunch, so macOS asks again. Only ever from the user's
 * button: it also wipes grants that still work.
 */
export function repairMacPermissions(bundleId: string): void {
  if (!isMac) return;
  for (const svc of ['ScreenCapture', 'Accessibility', 'PostEvent', 'AppleEvents']) {
    try {
      execFileSync('/usr/bin/tccutil', ['reset', svc, bundleId], { timeout: 10_000 });
    } catch {
      /* a service this macOS does not know */
    }
  }
  retire();
  app.relaunch();
  app.exit(0);
}

export function shutdown(): void {
  retire();
}
