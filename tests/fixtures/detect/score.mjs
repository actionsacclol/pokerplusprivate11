// Scores a detected layout against a hand-measured one, region by region.
//
// Both are in pixels of the same client area. A detected box counts for a
// region when it covers at least half of the true box and is not mostly
// something else (at least 30% of the detected box is the true box), so a
// box drawn round the whole table never scores. Seats are paired by the
// stack box centre; a detected seat with no true seat near it is a ghost.
import zlib from 'node:zlib';
import fs from 'node:fs';

const area = (r) => Math.max(0, r.w) * Math.max(0, r.h);
const inter = (a, b) => {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y), x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  return x1 > x0 && y1 > y0 ? (x1 - x0) * (y1 - y0) : 0;
};
export const hits = (det, truth) => !!det && inter(det, truth) >= 0.5 * area(truth) && inter(det, truth) >= 0.3 * area(det);
const sitsOn = (det, truth) => !!det && inter(det, { x: truth.x - 4, y: truth.y - 4, w: truth.w + 8, h: truth.h + 8 }) >= 0.8 * area(det) && area(det) >= 0.15 * area(truth);
const toPx = (r, W, H) => (r ? { x: r.x * W, y: r.y * H, w: r.w * W, h: r.h * H } : null);

/** Layout from detectLayout (fractions) → per-region verdicts against truth (pixels). */
export function score(layout, truth) {
  const { w: W, h: H } = truth.size;
  const rows = [];
  const seats = layout.seats.map((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, toPx(v, W, H)])));
  const c = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const taken = new Set();
  truth.seats.forEach((t, ti) => {
    let best = -1, bestD = Infinity;
    seats.forEach((s, i) => {
      if (taken.has(i) || !s.stack) return;
      const d = Math.hypot(c(s.stack).x - c(t.stack).x, c(s.stack).y - c(t.stack).y);
      if (d < bestD) { bestD = d; best = i; }
    });
    const ok = best >= 0 && bestD < 45;
    if (ok) taken.add(best);
    const s = ok ? seats[best] : {};
    for (const k of ['stack', 'name', 'bet', 'dealer', 'cards']) {
      if (!t[k]) continue;
      // Cards and the dealer spot are on/off flags: a box that sits on the thing will do.
      const ok = k === 'cards' || k === 'dealer' ? hits(s[k], t[k]) || sitsOn(s[k], t[k]) : hits(s[k], t[k]);
      rows.push({ region: `${ti === truth.heroSeat ? 'hero' : 'seat' + ti}.${k}`, ok });
    }
  });
  const ghosts = seats.length - taken.size;
  const heroOk = layout.seats[layout.heroSeat] && taken.has(layout.heroSeat) && hits(seats[layout.heroSeat].stack, truth.seats[truth.heroSeat].stack);
  rows.push({ region: 'heroSeat', ok: !!heroOk });
  truth.heroCards.forEach((t, i) => rows.push({ region: `hero${i + 1}`, ok: hits(toPx(layout.heroCards?.[i], W, H), t) }));
  truth.board.forEach((t, i) => rows.push({ region: `board${i + 1}`, ok: hits(toPx(layout.board?.[i], W, H), t) }));
  rows.push({ region: 'pot', ok: hits(toPx(layout.pot, W, H), truth.pot) });
  for (const [id, t] of Object.entries(truth.buttons)) {
    const alts = id === 'raise' ? ['raise', 'bet'] : id === 'allin' ? ['allin', 'all-in'] : [id];
    const b = layout.buttons.filter((x) => alts.some((a) => x.id === a || x.id.startsWith(a + '-')));
    // A button box may be narrower than the button as long as it is on it and holds the label.
    const onButton = (r) => { const g = { x: t.x - 6, y: t.y - 6, w: t.w + 12, h: t.h + 12 }; return inter(r, g) >= 0.7 * area(r) && r.w >= 0.4 * t.w && inter(r, t) >= 0.5 * t.h * Math.min(r.w, t.w); };
    rows.push({ region: `button:${id}`, ok: b.some((x) => { const r = toPx(x.rect, W, H); return hits(r, t) || onButton(r); }) });
  }
  const wrongButtons = layout.buttons.filter((b) => !Object.values(truth.buttons).some((t) => inter(toPx(b.rect, W, H), t) > 0)).length;
  return { rows, ghosts, wrongButtons, hit: rows.filter((r) => r.ok).length, total: rows.length };
}

/**
 * Screenshots of one table, stored without an image library: one brotli
 * stream holding a JSON header line, the first frame's BGR bytes, then each
 * later frame as its byte-wise difference from the first (the table barely
 * changes between frames, so those are mostly zeros).
 */
export function loadFrames(file) {
  const buf = zlib.brotliDecompressSync(fs.readFileSync(file));
  const nl = buf.indexOf(10);
  const { w, h, n } = JSON.parse(buf.subarray(0, nl).toString('utf8'));
  const size = w * h * 3;
  const base = buf.subarray(nl + 1, nl + 1 + size);
  const out = [];
  for (let k = 0; k < n; k++) {
    const src = buf.subarray(nl + 1 + k * size, nl + 1 + (k + 1) * size);
    const data = new Uint8Array(w * h * 4);
    for (let i = 0, j = 0; i < size; i += 3, j += 4) {
      data[j] = k ? (base[i] + src[i]) & 255 : src[i];
      data[j + 1] = k ? (base[i + 1] + src[i + 1]) & 255 : src[i + 1];
      data[j + 2] = k ? (base[i + 2] + src[i + 2]) & 255 : src[i + 2];
      data[j + 3] = 255;
    }
    out.push({ w, h, data });
  }
  return out;
}

export function saveFrames(file, bitmaps) {
  const { w, h } = bitmaps[0];
  const size = w * h * 3;
  const body = Buffer.alloc(size * bitmaps.length);
  const bgr = (b) => {
    const o = Buffer.alloc(size);
    for (let i = 0, j = 0; i < size; i += 3, j += 4) {
      o[i] = b.data[j];
      o[i + 1] = b.data[j + 1];
      o[i + 2] = b.data[j + 2];
    }
    return o;
  };
  const base = bgr(bitmaps[0]);
  base.copy(body, 0);
  bitmaps.slice(1).forEach((b, k) => {
    const cur = bgr(b);
    for (let i = 0; i < size; i++) body[(k + 1) * size + i] = (cur[i] - base[i]) & 255;
  });
  const head = Buffer.from(JSON.stringify({ w, h, n: bitmaps.length }) + String.fromCharCode(10));
  fs.writeFileSync(file, zlib.brotliCompressSync(Buffer.concat([head, body]), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24 } }));
}
