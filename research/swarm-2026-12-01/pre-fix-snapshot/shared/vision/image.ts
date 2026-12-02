/**
 * The smallest useful set of bitmap operations for reading a poker table.
 *
 * Pure, allocation-light, no canvas and no DOM, so the same code runs in the
 * main process, in tests and in a worker. Pixels are BGRA rows exactly as the
 * Windows screen copy hands them over — converting to RGBA first would cost a
 * full pass over every region on every read for nothing.
 */

export interface Bitmap {
  w: number;
  h: number;
  /** BGRA, row-major, stride w*4. */
  data: Uint8Array;
}

/** Perceived brightness, 0-255, one value per pixel. */
export function luminance(b: Bitmap): Float32Array {
  const out = new Float32Array(b.w * b.h);
  const d = b.data;
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = 0.114 * d[p] + 0.587 * d[p + 1] + 0.299 * d[p + 2];
  }
  return out;
}

/**
 * A fixed-size colour summary of a bitmap: each cell the mean RGB of the
 * pixels under it, scaled to 0-1.
 *
 * Area-averaged rather than point-sampled, so a region drawn a pixel or two
 * differently from the one it was taught on, or a table window resized by a
 * few percent, lands on nearly the same vector. That tolerance is what lets
 * one taught card match the same card everywhere it appears.
 */
export function fingerprint(b: Bitmap, gw: number, gh: number): Float32Array {
  const out = new Float32Array(gw * gh * 3);
  const counts = new Float32Array(gw * gh);
  const d = b.data;
  for (let y = 0; y < b.h; y++) {
    const cy = Math.min(gh - 1, Math.floor((y * gh) / b.h));
    for (let x = 0; x < b.w; x++) {
      const cx = Math.min(gw - 1, Math.floor((x * gw) / b.w));
      const c = cy * gw + cx;
      const p = (y * b.w + x) * 4;
      out[c * 3] += d[p + 2];
      out[c * 3 + 1] += d[p + 1];
      out[c * 3 + 2] += d[p];
      counts[c]++;
    }
  }
  for (let c = 0; c < counts.length; c++) {
    const n = counts[c] * 255 || 1;
    out[c * 3] /= n;
    out[c * 3 + 1] /= n;
    out[c * 3 + 2] /= n;
  }
  return out;
}

/** Mean absolute difference between two fingerprints, 0 (identical) to 1. */
export function fingerprintDistance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 1;
  let s = 0;
  for (let i = 0; i < n; i++) s += Math.abs(a[i] - b[i]);
  return s / n;
}

/**
 * A cheap change detector: FNV-1a over a strided sample of the pixels.
 *
 * Most regions do not change between two reads a quarter of a second apart,
 * and an unchanged region needs no OCR. Sampling every few bytes keeps this at
 * microseconds while still catching any digit that changed — a glyph is many
 * pixels wide, and the stride is far smaller than one.
 */
export function quickHash(b: Bitmap): string {
  let h = 0x811c9dc5;
  const d = b.data;
  const step = d.length > 4096 ? 3 : 1;
  for (let i = 0; i < d.length; i += step) {
    h ^= d[i];
    h = Math.imul(h, 0x01000193);
  }
  return `${b.w}x${b.h}:${(h >>> 0).toString(16)}`;
}

/** A sub-rectangle, copied. Clamped to the source. */
export function crop(b: Bitmap, x: number, y: number, w: number, h: number): Bitmap {
  const x0 = Math.max(0, Math.min(b.w, Math.round(x)));
  const y0 = Math.max(0, Math.min(b.h, Math.round(y)));
  const x1 = Math.max(x0, Math.min(b.w, Math.round(x + w)));
  const y1 = Math.max(y0, Math.min(b.h, Math.round(y + h)));
  const cw = x1 - x0;
  const ch = y1 - y0;
  const out = new Uint8Array(cw * ch * 4);
  for (let row = 0; row < ch; row++) {
    const src = ((y0 + row) * b.w + x0) * 4;
    out.set(b.data.subarray(src, src + cw * 4), row * cw * 4);
  }
  return { w: cw, h: ch, data: out };
}
