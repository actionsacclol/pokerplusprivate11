/**
 * The OS's own OCR engine, through one long-lived helper process:
 * Windows.Media.Ocr through PowerShell on Windows, Vision
 * (VNRecognizeTextRequest) through the macOS screen helper script
 * (macSource.ts) on macOS — a second copy of it, so a 200ms read never holds
 * up a click on the first.
 *
 * This is NOT the reader the table is played from. The taught glyph book
 * (shared/vision/ocr.ts) stays that: sub-millisecond, and loud about anything
 * it was not taught. A general engine is slower (~50-250ms a call) and it
 * guesses. What it is good for is the one thing that made setting a site up
 * slow: knowing what a piece of text says without the user typing it in.
 *
 * Three jobs use it:
 *   - auto-detecting a table's layout from one screenshot (where the buttons,
 *     the pot and the stacks are);
 *   - teaching the glyph book a site's font on its own, accepting an OCR
 *     answer only when its character count matches the shapes the glyph
 *     segmenter found — so a dropped decimal point cannot teach "150" for
 *     "1.50";
 *   - repairing a region that reads "?" during play, in the background, so the
 *     next pass reads it — the pass that saw "?" still refuses.
 *
 * Why a second process rather than more ops in native.ts: that helper is C#
 * compiled by Add-Type with the .NET Framework CodeDom compiler, which cannot
 * reference WinRT metadata. PowerShell itself can call WinRT directly, so the
 * OCR loop is plain PowerShell. Nothing to install, nothing to approve.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Bitmap } from '@shared/vision/image';
import type { OcrLine } from '@shared/vision/autodetect';
import { encodeBmp, latinize, parseVisionLines, prepareForOcr } from '@shared/vision/helperImage';
import { lineReader, macScript } from './native';

const isMac = process.platform === 'darwin';
/** What the user is told the engine is called. */
export const ENGINE = isMac ? 'macOS text recognition' : 'Windows OCR';

const CALL_TIMEOUT_MS = 15_000;
const START_TIMEOUT_MS = 30_000;

/** § stands for PowerShell's escape character (a backtick), which a template literal cannot hold. */
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation§1' })[0]
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(-1) | Out-Null; $task.Result }
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) { try { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'en-US')) } catch { } }
if ($null -eq $engine) { [Console]::Out.Write("noengine§n"); [Console]::Out.Flush(); exit 3 }
$maxDim = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension
$lang = $engine.RecognizerLanguage.LanguageTag
[Console]::Out.Write("ready $lang§n"); [Console]::Out.Flush()
$inv = [System.Globalization.CultureInfo]::InvariantCulture
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $p = $line.Split(' ')
  $id = $p[0]
  try {
    if ($p[1] -ne 'ocr') { throw "unknown op $($p[1])" }
    $w = [int]$p[2]; $h = [int]$p[3]; $scale = [double]::Parse($p[4], $inv); $pad = [int]$p[5]
    $bytes = [Convert]::FromBase64String($p[6])
    $src = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppRgb)
    $bd = $src.LockBits((New-Object System.Drawing.Rectangle 0, 0, $w, $h), [System.Drawing.Imaging.ImageLockMode]::WriteOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppRgb)
    [System.Runtime.InteropServices.Marshal]::Copy($bytes, 0, $bd.Scan0, [Math]::Min($bytes.Length, $bd.Stride * $h))
    $src.UnlockBits($bd)
    $sw = [int][Math]::Round($w * $scale); $sh = [int][Math]::Round($h * $scale)
    if (($sw + 2 * $pad) -gt $maxDim -or ($sh + 2 * $pad) -gt $maxDim) {
      $fit = [Math]::Min(($maxDim - 2 * $pad) / [double]$w, ($maxDim - 2 * $pad) / [double]$h)
      $scale = $fit; $sw = [int]($w * $scale); $sh = [int]($h * $scale)
    }
    $big = New-Object System.Drawing.Bitmap ($sw + 2 * $pad), ($sh + 2 * $pad), ([System.Drawing.Imaging.PixelFormat]::Format32bppRgb)
    $g = [System.Drawing.Graphics]::FromImage($big)
    $g.Clear($src.GetPixel(0, 0))
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.DrawImage($src, (New-Object System.Drawing.Rectangle $pad, $pad, $sw, $sh), (New-Object System.Drawing.Rectangle 0, 0, $w, $h), [System.Drawing.GraphicsUnit]::Pixel)
    $g.Dispose(); $src.Dispose()
    $ms = New-Object System.IO.MemoryStream
    $big.Save($ms, [System.Drawing.Imaging.ImageFormat]::Bmp); $big.Dispose(); $ms.Position = 0
    $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($ms)
    $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $sb = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Await ($engine.RecognizeAsync($sb)) ([Windows.Media.Ocr.OcrResult])
    $sb.Dispose(); $ms.Dispose()
    $out = New-Object System.Text.StringBuilder
    $angle = 0.0
    if ($null -ne $res.TextAngle) { $angle = [double]$res.TextAngle }
    [void]$out.Append($angle.ToString('0.###', $inv)).Append('#')
    [void]$out.Append(($sw + 2 * $pad).ToString($inv)).Append('x').Append(($sh + 2 * $pad).ToString($inv)).Append('#')
    foreach ($l in $res.Lines) {
      $words = @()
      foreach ($wd in $l.Words) {
        $b = $wd.BoundingRect
        $words += ([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($wd.Text)) + ',' +
          (($b.X - $pad) / $scale).ToString('0.#', $inv) + ',' + (($b.Y - $pad) / $scale).ToString('0.#', $inv) + ',' +
          ($b.Width / $scale).ToString('0.#', $inv) + ',' + ($b.Height / $scale).ToString('0.#', $inv))
      }
      [void]$out.Append(($words -join ' ')).Append(';')
    }
    [Console]::Out.Write("$id ok " + $out.ToString() + "§n")
  } catch {
    $msg = ($_.Exception.Message -replace '[\r\n]+', ' ')
    [Console]::Out.Write("$id err $msg§n")
  }
  [Console]::Out.Flush()
}
`.replace(/§/g, '`');

interface Pending {
  resolve: (payload: string) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

let proc: ChildProcessWithoutNullStreams | null = null;
let ready: Promise<void> | null = null;
let nextId = 1;
/** Calls waiting on the current process; each process has its own, so a dying one rejects only its own. */
let pending = new Map<number, Pending>();
/** macOS: Vision did not load here. Stop respawning a helper that cannot read. */
let unavailable = false;
let served = 0;
/** Recent call timings on macOS, for the journal: pixels in, ms taken. */
const timings: Array<{ px: number; ms: number }> = [];
let workDir = '';
let lastError: string | null = null;
let language: string | null = null;
/** Calls run one at a time; the engine is single-threaded behind the pipe anyway. */
let queue: Promise<unknown> = Promise.resolve();

export function configure(dir: string): void {
  workDir = dir;
}

export function supported(): boolean {
  return !unavailable && (process.platform === 'win32' || isMac);
}

export function recentTimings(): Array<{ px: number; ms: number }> {
  return timings.slice();
}

export function error(): string | null {
  return lastError;
}

export function languageTag(): string | null {
  return language;
}

function start(): Promise<void> {
  if (ready) return ready;
  if (!supported()) return Promise.reject(new Error(`OCR is not available on ${process.platform}.`));
  if (!workDir) return Promise.reject(new Error('OCR helper has no working directory.'));
  ready = new Promise<void>((resolve, reject) => {
    fs.mkdirSync(workDir, { recursive: true });
    let child: ChildProcessWithoutNullStreams;
    if (isMac) {
      const file = path.join(workDir, 'krypt-ocr-mac.js');
      fs.writeFileSync(file, macScript(), 'utf8');
      child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', file]);
    } else {
      const file = path.join(workDir, 'krypt-ocr.ps1');
      // Byte-order mark for the same reason as the native helper: PowerShell 5.1
      // reads a mark-less script as ANSI.
      fs.writeFileSync(file, `${String.fromCharCode(0xfeff)}${SCRIPT}`, 'utf8');
      child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], {
        windowsHide: true,
      });
    }
    const mine = new Map<number, Pending>();
    proc = child;
    pending = mine;
    served = 0;
    let started = false;
    let stderr = '';
    const timer = setTimeout(() => {
      if (started) return;
      lastError = `${ENGINE} did not start within ${START_TIMEOUT_MS / 1000}s. ${stderr.trim()}`.trim();
      child.kill();
      reject(new Error(lastError));
    }, START_TIMEOUT_MS);
    child.stdout.setEncoding('ascii');
    child.stdout.on(
      'data',
      lineReader((line) => {
        if (!started) {
          if (line.startsWith('ready')) {
            if (isMac && line.trim() === 'ready') {
              // The helper came up but Vision did not load (before 10.15).
              lastError = 'macOS text recognition needs macOS 10.15 or later.';
              unavailable = true;
              child.kill();
              return;
            }
            started = true;
            language = line.slice(6).trim() || null;
            lastError = null;
            clearTimeout(timer);
            resolve();
          } else if (line === 'noengine') {
            lastError = 'Windows has no OCR language installed. Add an OCR-capable language (e.g. English) under Settings → Time & Language.';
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
        else p.reject(new Error(payload || 'OCR error'));
      }),
    );
    child.stdin.on('error', () => undefined);
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (c: string) => {
      stderr = (stderr + c).slice(-4000);
    });
    child.on('exit', (code, signal) => {
      const why = lastError && !started ? lastError : `${ENGINE} exited (${signal ?? `code ${code}`}). ${stderr.trim().split(/\r?\n/).slice(-3).join(' ')}`.trim();
      for (const [, p] of mine) {
        clearTimeout(p.timer);
        p.reject(new Error(why));
      }
      mine.clear();
      // Only the current process clears the shared state (see native.ts).
      if (proc === child) {
        if (!retiring.has(child)) lastError = why;
        proc = null;
        ready = null;
      }
      retiring.delete(child);
      if (!started) {
        clearTimeout(timer);
        reject(new Error(why));
      }
    });
  });
  return ready;
}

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

/** macOS: replace the long-lived JXA process now and then; see native.ts on why. */
const MAC_RECYCLE_AFTER = 300;

function call(line: string, timeoutMs = CALL_TIMEOUT_MS): Promise<string> {
  const run = async (): Promise<string> => {
    // Inside the serialised queue, so nothing is in flight.
    if (isMac && served >= MAC_RECYCLE_AFTER) retire();
    await start();
    const child = proc;
    if (!child) throw new Error(lastError ?? `${ENGINE} is not running.`);
    const mine = pending;
    const id = nextId++;
    served++;
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        mine.delete(id);
        // macOS: a stuck read holds the helper and every queued call behind it
        // would time out in turn. Replace the helper instead.
        if (isMac && proc === child) retire();
        reject(new Error(`${ENGINE} timed out`));
      }, timeoutMs);
      mine.set(id, { resolve, reject, timer });
      child.stdin.write(`${id} ${line}\n`);
    });
  };
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

/**
 * Lines and words from the helper's reply.
 *
 * The engine straightens skewed text before reading it — a tile full of
 * fanned hole cards comes back with a TextAngle of a few degrees — and then
 * reports every box in the straightened image. Those boxes are rotated back
 * here, about the centre of the image the engine was given; without that, a
 * stack two inches from a tilted card lands forty pixels off.
 */
export function parseLines(payload: string, scale = 1, pad = 0): OcrLine[] {
  const lines: OcrLine[] = [];
  let body = payload;
  let angle = 0;
  let imgW = 0;
  let imgH = 0;
  const m = /^(-?[\d.]+)#(\d+)x(\d+)#/.exec(payload);
  if (m) {
    angle = Number(m[1]) || 0;
    imgW = Number(m[2]);
    imgH = Number(m[3]);
    body = payload.slice(m[0].length);
  }
  const rad = (-angle * Math.PI) / 180;
  const unrotate = (x: number, y: number, w: number, h: number): { x: number; y: number } => {
    if (!angle || !imgW) return { x, y };
    // Box centre in the engine's (padded, scaled) pixels, rotated back.
    const cx = (x * scale + pad) + (w * scale) / 2 - imgW / 2;
    const cy = (y * scale + pad) + (h * scale) / 2 - imgH / 2;
    const rx = cx * Math.cos(rad) - cy * Math.sin(rad) + imgW / 2;
    const ry = cx * Math.sin(rad) + cy * Math.cos(rad) + imgH / 2;
    return { x: (rx - pad - (w * scale) / 2) / scale, y: (ry - pad - (h * scale) / 2) / scale };
  };
  for (const row of body.split(';')) {
    if (!row.trim()) continue;
    const words = row
      .split(' ')
      .filter(Boolean)
      .map((w) => {
        const [t, x, y, ww, hh] = w.split(',');
        const at = unrotate(+x, +y, +ww, +hh);
        return { text: Buffer.from(t ?? '', 'base64').toString('utf8'), x: at.x, y: at.y, w: +ww, h: +hh };
      })
      .filter((w) => w.text && [w.x, w.y, w.w, w.h].every(Number.isFinite));
    if (words.length) lines.push({ text: words.map((w) => w.text).join(' '), words });
  }
  return lines;
}

/**
 * Read a bitmap. `scale` enlarges it first (the engine misses text much under
 * ~20px tall); `pad` surrounds it with its own corner colour, which the engine
 * needs to find a word that touches the edge of a tight crop. Boxes come back
 * in the bitmap's own pixels.
 */
export async function recognize(b: Bitmap, opts: { scale?: number; pad?: number } = {}): Promise<OcrLine[]> {
  if (b.w < 2 || b.h < 2) return [];
  const scale = Math.max(0.25, Math.min(6, opts.scale ?? 1));
  const pad = Math.max(0, Math.min(64, Math.round(opts.pad ?? 0)));
  if (isMac) {
    // Vision takes an encoded picture, so the enlarging and padding the
    // PowerShell script does happen here; its boxes come back normalised. The
    // picture goes by file: a whole window at 2x is ~25 MB, which as one
    // base64 line on the pipe cost seconds before Vision even started.
    const prep = prepareForOcr(b, scale, pad);
    const px = prep.bitmap.w * prep.bitmap.h;
    const file = path.join(workDir, `ocr-${process.pid}-${nextId}.bmp`);
    const t0 = Date.now();
    await fs.promises.mkdir(workDir, { recursive: true });
    await fs.promises.writeFile(file, encodeBmp(prep.bitmap));
    let payload: string;
    try {
      // Vision takes 1-2.5 s on a whole window on recent Macs and ~5 s on old
      // Intel ones; give big pictures room.
      payload = await call(`ocrf ${Buffer.from(file, 'utf8').toString('base64')}`, px > 3_000_000 ? 45_000 : CALL_TIMEOUT_MS);
    } finally {
      fs.promises.rm(file, { force: true }).catch(() => undefined);
    }
    timings.push({ px, ms: Date.now() - t0 });
    if (timings.length > 50) timings.shift();
    return parseVisionLines(payload, prep.bitmap.w, prep.bitmap.h, prep.scale, prep.pad, (t) => latinize(Buffer.from(t, 'base64').toString('utf8')));
  }
  const bytes = Buffer.from(b.data.buffer, b.data.byteOffset, b.w * b.h * 4).toString('base64');
  const payload = await call(`ocr ${b.w} ${b.h} ${scale.toFixed(3)} ${pad} ${bytes}`);
  return parseLines(payload, scale, pad);
}

/** Starts the engine ahead of time; resolves false (with error()) when it cannot run here. */
export async function warmUp(): Promise<boolean> {
  try {
    await start();
    return true;
  } catch {
    return false;
  }
}

export function shutdown(): void {
  retire();
}
