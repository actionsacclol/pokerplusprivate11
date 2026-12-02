/**
 * Screen capture and OS input, through one long-lived PowerShell process.
 *
 * Started once and kept: PowerShell takes about a second to come up and the C#
 * compile another on first run, but after that a command is a pipe round trip
 * — a few milliseconds for a click, ~10-25ms for a multi-region grab. Paying
 * the start-up on every read would make the reader slower than the old vision
 * layer it is meant to beat.
 *
 * Windows only. The rest of the app runs on macOS; this reader does not yet,
 * and says so rather than failing somewhere less obvious.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NATIVE_CS } from './nativeSource';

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

let proc: ChildProcessWithoutNullStreams | null = null;
let ready: Promise<void> | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
let buffer = '';
let workDir = '';
let lastError: string | null = null;

export function configure(dir: string): void {
  workDir = dir;
}

export function supported(): boolean {
  return process.platform === 'win32';
}

export function error(): string | null {
  return lastError;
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

function start(): Promise<void> {
  if (ready) return ready;
  if (!supported()) return Promise.reject(new Error('Screen reading is Windows-only for now.'));
  if (!workDir) return Promise.reject(new Error('Native helper has no working directory.'));

  ready = new Promise<void>((resolve, reject) => {
    fs.mkdirSync(workDir, { recursive: true });
    const file = path.join(workDir, 'krypt-vision.ps1');
    // With a byte-order mark: Windows PowerShell 5.1 reads a mark-less file in
    // the ANSI codepage, and this script embeds a path under the user's profile
    // — a non-ASCII Windows username would arrive mangled and the DLL would
    // never be found.
    fs.writeFileSync(file, `${BOM}${script()}`, 'utf8');

    const child = spawn(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file],
      { windowsHide: true },
    );
    proc = child;
    buffer = '';
    let started = false;
    let stderr = '';

    const timer = setTimeout(() => {
      if (started) return;
      lastError = `The screen helper did not start within ${START_TIMEOUT_MS / 1000}s. ${stderr.trim()}`.trim();
      child.kill();
      reject(new Error(lastError));
    }, START_TIMEOUT_MS);

    child.stdout.setEncoding('ascii');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, '');
        buffer = buffer.slice(nl + 1);
        if (!started) {
          if (line === 'ready') {
            started = true;
            lastError = null;
            clearTimeout(timer);
            resolve();
          }
          continue;
        }
        const sp1 = line.indexOf(' ');
        const sp2 = line.indexOf(' ', sp1 + 1);
        const id = Number(line.slice(0, sp1));
        const status = sp2 < 0 ? line.slice(sp1 + 1) : line.slice(sp1 + 1, sp2);
        const payload = sp2 < 0 ? '' : line.slice(sp2 + 1);
        const p = pending.get(id);
        if (!p) continue;
        pending.delete(id);
        clearTimeout(p.timer);
        if (status === 'ok') p.resolve(payload);
        else p.reject(new Error(payload || 'screen helper error'));
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (c: string) => {
      stderr = (stderr + c).slice(-4000);
    });
    child.on('exit', (code) => {
      const why = `The screen helper exited (code ${code}). ${stderr.trim().split(/\r?\n/).slice(-3).join(' ')}`.trim();
      lastError = why;
      for (const [, p] of pending) {
        clearTimeout(p.timer);
        p.reject(new Error(why));
      }
      pending.clear();
      proc = null;
      ready = null;
      if (!started) {
        clearTimeout(timer);
        reject(new Error(why));
      }
    });
  });
  return ready;
}

async function call(op: string, args: Array<string | number> = [], timeoutMs = CALL_TIMEOUT_MS): Promise<string> {
  await start();
  const child = proc;
  if (!child) throw new Error(lastError ?? 'The screen helper is not running.');
  const id = nextId++;
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`screen helper: ${op} timed out`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    child.stdin.write(`${id} ${op}${args.length ? ' ' + args.join(' ') : ''}\n`);
  });
}

export async function warmUp(): Promise<void> {
  await call('ping');
}

export async function windows(): Promise<WindowInfo[]> {
  const out = await call('windows');
  if (!out) return [];
  return out.split(';').map((row) => {
    const [hwnd, x, y, w, h, title] = row.split(',');
    return { hwnd, x: +x, y: +y, w: +w, h: +h, title: Buffer.from(title ?? '', 'base64').toString('utf8') };
  });
}

/** The window's client area in screen pixels; throws when it is gone or minimised. */
export async function clientRect(hwnd: string): Promise<ScreenRect> {
  const [x, y, w, h] = (await call('rect', [hwnd])).split(',').map(Number);
  return { x, y, w, h };
}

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
  return Buffer.from(await call('png', [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)]), 'base64');
}

export async function glide(x: number, y: number, ms: number): Promise<void> {
  await call('glide', [Math.round(x), Math.round(y), Math.max(0, Math.round(ms))]);
}

export async function click(x: number, y: number, holdMs = 60): Promise<void> {
  await call('click', [Math.round(x), Math.round(y), Math.max(10, Math.round(holdMs))]);
}

export async function typeText(text: string, keyDelayMs = 40): Promise<void> {
  await call('type', [Math.max(0, Math.round(keyDelayMs)), Buffer.from(text, 'utf8').toString('base64')], 30_000);
}

export async function key(combo: string): Promise<void> {
  await call('key', [combo]);
}

export async function focus(hwnd: string): Promise<void> {
  await call('focus', [hwnd]);
}

export async function foreground(): Promise<string> {
  return call('fg');
}

export function shutdown(): void {
  if (proc) {
    try {
      proc.stdin.end();
      proc.kill();
    } catch {
      /* already gone */
    }
  }
  proc = null;
  ready = null;
}
