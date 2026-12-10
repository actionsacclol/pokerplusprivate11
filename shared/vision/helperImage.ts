/**
 * Pixel plumbing between the macOS screen helper and the reader.
 *
 * The Windows helper hands back each region already cut out of the screen
 * copy. The macOS one is a JavaScript-for-Automation script, where a loop over
 * rows costs a bridge call per row, so it returns the one union picture and
 * the cutting happens here. The OCR side runs the other way: macOS Vision
 * takes an encoded image, not raw rows, so the enlarging, padding and encoding
 * that Windows does inside its PowerShell script happen here too, and Vision's
 * normalised, bottom-up boxes are turned back into the bitmap's own pixels.
 *
 * Pure and Electron-free, so the tests cover it.
 */
import type { Bitmap } from './image';
import type { OcrLine, OcrWord, PixelRect } from './autodetect';

/**
 * Cut each rect out of one BGRA picture of the union of all of them.
 *
 * `stride` is the picture's bytes per row (CoreGraphics may pad rows); `ux`,
 * `uy` is the union's top-left in the same coordinates as the rects.
 */
export function cropRects(
  union: Uint8Array,
  uw: number,
  uh: number,
  stride: number,
  ux: number,
  uy: number,
  rects: PixelRect[],
): Uint8Array[] {
  return rects.map((r) => {
    const out = new Uint8Array(r.w * r.h * 4);
    const rx = r.x - ux;
    const ry = r.y - uy;
    for (let row = 0; row < r.h; row++) {
      const sy = ry + row;
      if (sy < 0 || sy >= uh) continue;
      // Clip columns to the picture; anything outside stays black, as a screen
      // copy past the edge of the desktop does on Windows.
      const x0 = Math.max(0, rx);
      const x1 = Math.min(uw, rx + r.w);
      if (x1 <= x0) continue;
      const src = sy * stride + x0 * 4;
      out.set(union.subarray(src, src + (x1 - x0) * 4), (row * r.w + (x0 - rx)) * 4);
    }
    return out;
  });
}

/** The smallest rect holding all of them (integer rects in, integer rect out). */
export function unionRect(rects: PixelRect[]): PixelRect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export interface Prepared {
  bitmap: Bitmap;
  /** The scale actually used (lowered when the result would pass maxDim). */
  scale: number;
  pad: number;
}

/**
 * Enlarge (bilinear) and surround with the corner colour — what the Windows OCR
 * script does in GDI+, for the same reasons: an engine misses text much under
 * ~20px tall, and a word touching the edge of a tight crop.
 */
export function prepareForOcr(b: Bitmap, scale: number, pad: number, maxDim = 4096): Prepared {
  let s = scale;
  if (b.w * s + 2 * pad > maxDim || b.h * s + 2 * pad > maxDim) {
    s = Math.min((maxDim - 2 * pad) / b.w, (maxDim - 2 * pad) / b.h);
  }
  const sw = Math.max(1, Math.round(b.w * s));
  const sh = Math.max(1, Math.round(b.h * s));
  const W = sw + 2 * pad;
  const H = sh + 2 * pad;
  const out = new Uint8Array(W * H * 4);
  // Fill with the corner pixel.
  const c0 = b.data[0], c1 = b.data[1], c2 = b.data[2];
  for (let i = 0; i < W * H; i++) {
    out[i * 4] = c0;
    out[i * 4 + 1] = c1;
    out[i * 4 + 2] = c2;
    out[i * 4 + 3] = 255;
  }
  const fx = b.w / sw;
  const fy = b.h / sh;
  for (let y = 0; y < sh; y++) {
    const sy = Math.max(0, Math.min(b.h - 1, (y + 0.5) * fy - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(b.h - 1, y0 + 1);
    const ty = sy - y0;
    for (let x = 0; x < sw; x++) {
      const sx = Math.max(0, Math.min(b.w - 1, (x + 0.5) * fx - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(b.w - 1, x0 + 1);
      const tx = sx - x0;
      const o = ((y + pad) * W + (x + pad)) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const a = b.data[(y0 * b.w + x0) * 4 + ch];
        const bb = b.data[(y0 * b.w + x1) * 4 + ch];
        const c = b.data[(y1 * b.w + x0) * 4 + ch];
        const d = b.data[(y1 * b.w + x1) * 4 + ch];
        out[o + ch] = Math.round((a * (1 - tx) + bb * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty);
      }
      out[o + 3] = 255;
    }
  }
  return { bitmap: { w: W, h: H, data: out }, scale: sw / b.w, pad };
}

/** A 32-bit BI_RGB bottom-up BMP: the plainest thing ImageIO reads. */
export function encodeBmp(b: Bitmap): Uint8Array {
  const rowBytes = b.w * 4;
  const size = 54 + rowBytes * b.h;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  out[0] = 0x42; // B
  out[1] = 0x4d; // M
  v.setUint32(2, size, true);
  v.setUint32(10, 54, true);
  v.setUint32(14, 40, true);
  v.setInt32(18, b.w, true);
  v.setInt32(22, b.h, true);
  v.setUint16(26, 1, true);
  v.setUint16(28, 32, true);
  v.setUint32(30, 0, true);
  v.setUint32(34, rowBytes * b.h, true);
  v.setInt32(38, 2835, true);
  v.setInt32(42, 2835, true);
  for (let y = 0; y < b.h; y++) {
    const src = y * rowBytes;
    out.set(b.data.subarray(src, src + rowBytes), 54 + (b.h - 1 - y) * rowBytes);
  }
  return out;
}

/**
 * The macOS helper's OCR reply → lines in the original bitmap's pixels.
 *
 * Reply: lines separated by `;`, words by ` `, each word
 * `base64(text),nx,ny,nw,nh` in Vision's normalised coordinates (0-1, origin
 * bottom-left) of the prepared image `imgW` x `imgH`.
 */
export function parseVisionLines(payload: string, imgW: number, imgH: number, scale: number, pad: number, decode: (b64: string) => string): OcrLine[] {
  const lines: OcrLine[] = [];
  for (const row of payload.split(';')) {
    if (!row.trim()) continue;
    const words: OcrWord[] = [];
    for (const w of row.split(' ')) {
      if (!w) continue;
      const [t, nx, ny, nw, nh] = w.split(',');
      const text = decode(t ?? '');
      const px = Number(nx) * imgW;
      const pw = Number(nw) * imgW;
      const ph = Number(nh) * imgH;
      const py = (1 - Number(ny) - Number(nh)) * imgH;
      const word = { text, x: (px - pad) / scale, y: (py - pad) / scale, w: pw / scale, h: ph / scale };
      if (word.text && [word.x, word.y, word.w, word.h].every(Number.isFinite)) words.push(word);
    }
    if (words.length) lines.push({ text: words.map((w) => w.text).join(' '), words });
  }
  return lines;
}

// Look-alikes from other scripts that Vision returns for Latin text, whatever
// language it was asked for. Not NFKC: that turns "½" into "1⁄2", which the
// preset-button words depend on. Iota and the Cyrillic I go to "I", not "l":
// "ALL-IN" must stay readable, and amounts already undo I→1.
const LOOKALIKE: Record<string, string> = {
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X',
  'ο': 'o', 'α': 'a', 'ν': 'v', 'ρ': 'p',
  'Ѕ': 'S', 'І': 'I', 'Ј': 'J', 'А': 'A', 'В': 'B', 'Е': 'E', 'З': '3', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'У': 'Y', 'Х': 'X',
  'а': 'a', 'б': '6', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'ѕ': 's', 'і': 'i', 'ј': 'j',
};

/** Vision's Greek/Cyrillic look-alikes and full-width forms, as the Latin the table drew. */
export function latinize(t: string): string {
  return t
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[Ͱ-ϿЀ-ӿ]/g, (c) => LOOKALIKE[c] ?? c);
}

/**
 * Is this picture one flat colour (±3)? A grey or blank screen copy — capture
 * permission gone stale, or a capture API that stopped returning content —
 * must not be read as a table. Samples a grid, so it costs nothing per pass.
 */
export function looksBlank(d: Uint8Array, w: number, h: number, stride: number, grid = 32): boolean {
  if (w < 1 || h < 1) return true;
  const lo = [255, 255, 255];
  const hi = [0, 0, 0];
  for (let gy = 0; gy < grid; gy++) {
    const y = Math.min(h - 1, Math.floor(((gy + 0.5) * h) / grid));
    for (let gx = 0; gx < grid; gx++) {
      const x = Math.min(w - 1, Math.floor(((gx + 0.5) * w) / grid));
      const o = y * stride + x * 4;
      for (let c = 0; c < 3; c++) {
        const v = d[o + c];
        if (v < lo[c]) lo[c] = v;
        if (v > hi[c]) hi[c] = v;
      }
    }
  }
  return hi.every((v, c) => v - lo[c] <= 3);
}

/**
 * Lines out of a pipe. Only the new chunk is searched for a line end: a
 * multi-megabyte reply (a macOS grab is the whole union picture) arrives in
 * hundreds of chunks, and rescanning the growing buffer from the start each
 * time made one long line cost quadratic time.
 */
export function lineReader(onLine: (line: string) => void): (chunk: string) => void {
  let parts: string[] = [];
  return (chunk: string) => {
    let from = 0;
    let nl: number;
    while ((nl = chunk.indexOf('\n', from)) >= 0) {
      parts.push(chunk.slice(from, nl));
      const line = parts.join('').replace(/\r$/, '');
      parts = [];
      from = nl + 1;
      onLine(line);
    }
    if (from < chunk.length) parts.push(chunk.slice(from));
  };
}
