/**
 * Windows' own OCR engine (Windows.Media.Ocr), through one long-lived
 * PowerShell process.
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
const pending = new Map<number, Pending>();
let workDir = '';
let lastError: string | null = null;
let language: string | null = null;
/** Calls run one at a time; the engine is single-threaded behind the pipe anyway. */
let queue: Promise<unknown> = Promise.resolve();

export function configure(dir: string): void {
  workDir = dir;
}

export function supported(): boolean {
  return process.platform === 'win32';
}

export function error(): string | null {
  return lastError;
}

export function languageTag(): string | null {
  return language;
}

function start(): Promise<void> {
  if (ready) return ready;
  if (!supported()) return Promise.reject(new Error('Windows OCR is only on Windows.'));
  if (!workDir) return Promise.reject(new Error('OCR helper has no working directory.'));
  ready = new Promise<void>((resolve, reject) => {
    fs.mkdirSync(workDir, { recursive: true });
    const file = path.join(workDir, 'krypt-ocr.ps1');
    // Byte-order mark for the same reason as the native helper: PowerShell 5.1
    // reads a mark-less script as ANSI.
    fs.writeFileSync(file, `${String.fromCharCode(0xfeff)}${SCRIPT}`, 'utf8');
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], {
      windowsHide: true,
    });
    proc = child;
    let buffer = '';
    let started = false;
    let stderr = '';
    const timer = setTimeout(() => {
      if (started) return;
      lastError = `Windows OCR did not start within ${START_TIMEOUT_MS / 1000}s. ${stderr.trim()}`.trim();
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
          if (line.startsWith('ready')) {
            started = true;
            language = line.slice(6).trim() || null;
            lastError = null;
            clearTimeout(timer);
            resolve();
          } else if (line === 'noengine') {
            lastError = 'Windows has no OCR language installed. Add an OCR-capable language (e.g. English) under Settings → Time & Language.';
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
        else p.reject(new Error(payload || 'OCR error'));
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (c: string) => {
      stderr = (stderr + c).slice(-4000);
    });
    child.on('exit', (code) => {
      const why = lastError && !started ? lastError : `Windows OCR exited (code ${code}). ${stderr.trim().split(/\r?\n/).slice(-3).join(' ')}`.trim();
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

function call(line: string): Promise<string> {
  const run = async (): Promise<string> => {
    await start();
    const child = proc;
    if (!child) throw new Error(lastError ?? 'Windows OCR is not running.');
    const id = nextId++;
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Windows OCR timed out'));
      }, CALL_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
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
