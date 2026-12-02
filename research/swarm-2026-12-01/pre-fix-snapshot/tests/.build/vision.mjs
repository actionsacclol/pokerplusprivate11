var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// shared/vision/image.ts
function luminance(b) {
  const out = new Float32Array(b.w * b.h);
  const d = b.data;
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = 0.114 * d[p] + 0.587 * d[p + 1] + 0.299 * d[p + 2];
  }
  return out;
}
function fingerprint(b, gw, gh) {
  const out = new Float32Array(gw * gh * 3);
  const counts = new Float32Array(gw * gh);
  const d = b.data;
  for (let y = 0; y < b.h; y++) {
    const cy = Math.min(gh - 1, Math.floor(y * gh / b.h));
    for (let x = 0; x < b.w; x++) {
      const cx = Math.min(gw - 1, Math.floor(x * gw / b.w));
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
function fingerprintDistance(a, b) {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 1;
  let s = 0;
  for (let i = 0; i < n; i++) s += Math.abs(a[i] - b[i]);
  return s / n;
}
function quickHash(b) {
  let h = 2166136261;
  const d = b.data;
  const step = d.length > 4096 ? 3 : 1;
  for (let i = 0; i < d.length; i += step) {
    h ^= d[i];
    h = Math.imul(h, 16777619);
  }
  return `${b.w}x${b.h}:${(h >>> 0).toString(16)}`;
}
function crop(b, x, y, w, h) {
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

// shared/vision/ocr.ts
var MIN_CONTRAST = 35;
var GRID_W = 6;
var GRID_H = 8;
var GEOMETRY_WEIGHT = 3;
var GLYPH_ACCEPT = 0.17;
var GLYPH_MARGIN = 0.025;
var SAMPLES_PER_CHAR = 16;
var IGNORE_CHAR = "_";
var EMPTY = { empty: true, glyphs: [], spaceBefore: [], lineHeight: 0, dark: true };
function otsu(lum) {
  const hist = new Float64Array(256);
  for (let i = 0; i < lum.length; i++) hist[Math.max(0, Math.min(255, lum[i] | 0))]++;
  const total = lum.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = -1;
  let t = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      t = i;
    }
  }
  let n0 = 0;
  let s0 = 0;
  for (let i = 0; i <= t; i++) {
    n0 += hist[i];
    s0 += i * hist[i];
  }
  const n1 = total - n0;
  return { t, m0: n0 ? s0 / n0 : 0, m1: n1 ? (sum - s0) / n1 : 255, n0, n1 };
}
function segment(b, polarity = "auto") {
  if (b.w < 3 || b.h < 3) return EMPTY;
  const lum = luminance(b);
  const { t, m0, m1, n0, n1 } = otsu(lum);
  if (m1 - m0 < MIN_CONTRAST) return EMPTY;
  const dark = polarity === "dark" ? true : polarity === "light" ? false : n0 <= n1;
  const cut = Math.max(t, Math.min((m0 + m1) / 2, 255));
  const W = b.w;
  const H = b.h;
  const fg = new Uint8Array(W * H);
  for (let i = 0; i < fg.length; i++) fg[i] = (dark ? lum[i] <= cut : lum[i] > cut) ? 1 : 0;
  for (let y = 0; y < H; y++) {
    let c = 0;
    for (let x = 0; x < W; x++) c += fg[y * W + x];
    if (c > W * 0.85) for (let x = 0; x < W; x++) fg[y * W + x] = 0;
  }
  for (let x = 0; x < W; x++) {
    let c = 0;
    for (let y = 0; y < H; y++) c += fg[y * W + x];
    if (c > H * 0.85) for (let y = 0; y < H; y++) fg[y * W + x] = 0;
  }
  const col = new Int32Array(W);
  for (let x = 0; x < W; x++) {
    let c = 0;
    for (let y = 0; y < H; y++) c += fg[y * W + x];
    col[x] = c;
  }
  const raw = [];
  for (let x = 0; x < W; ) {
    if (col[x] === 0) {
      x++;
      continue;
    }
    const x0 = x;
    let mass = 0;
    while (x < W && col[x] > 0) mass += col[x++];
    const x1 = x - 1;
    let y0 = H;
    let y1 = -1;
    for (let y = 0; y < H; y++) {
      for (let xx = x0; xx <= x1; xx++) {
        if (fg[y * W + xx]) {
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
          break;
        }
      }
    }
    if (mass >= 2 && y1 >= y0) raw.push({ x0, x1, y0, y1, mass });
  }
  {
    const tallestRaw = Math.max(0, ...raw.map((g) => g.y1 - g.y0 + 1));
    for (let i = raw.length - 1; i >= 0; i--) {
      const g = raw[i];
      const atEdge = g.x0 === 0 || g.x1 === W - 1;
      if (atEdge && raw.length > 1 && g.y1 - g.y0 + 1 < tallestRaw * 0.5 && g.x1 - g.x0 + 1 <= tallestRaw * 0.4) raw.splice(i, 1);
    }
  }
  if (raw.length === 0) return EMPTY;
  const tallest = Math.max(...raw.map((g) => g.y1 - g.y0 + 1));
  const strictRuns = (g, frac2) => {
    const strictCut = dark ? m0 + (m1 - m0) * frac2 : m1 - (m1 - m0) * frac2;
    const strict = (x, y) => dark ? lum[y * W + x] <= strictCut : lum[y * W + x] >= strictCut;
    const runs = [];
    let start = -1;
    for (let x = g.x0; x <= g.x1 + 1; x++) {
      let on = false;
      if (x <= g.x1) for (let y = g.y0; y <= g.y1 && !on; y++) on = strict(x, y);
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (x - start >= 2) runs.push([start, x - 1]);
        start = -1;
      }
    }
    return runs;
  };
  for (let i = 0; i < raw.length; i++) {
    const g = raw[i];
    if (g.x1 - g.x0 + 1 <= tallest * 0.75) continue;
    let runs = [];
    for (const frac2 of [0.3, 0.2, 0.12]) {
      runs = strictRuns(g, frac2);
      if (runs.length >= 2) break;
    }
    if (runs.length < 2) continue;
    const parts = [];
    for (let k = 0; k < runs.length; k++) {
      const a = k === 0 ? g.x0 : Math.ceil((runs[k - 1][1] + runs[k][0]) / 2);
      const b2 = k === runs.length - 1 ? g.x1 : Math.ceil((runs[k][1] + runs[k + 1][0]) / 2) - 1;
      let y0 = H;
      let y1 = -1;
      let mass = 0;
      for (let x = a; x <= b2; x++) {
        for (let y = 0; y < H; y++) {
          if (!fg[y * W + x]) continue;
          mass++;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      if (mass >= 2 && y1 >= y0) parts.push({ x0: a, x1: b2, y0, y1, mass });
    }
    if (parts.length >= 2) {
      raw.splice(i, 1, ...parts);
      i--;
    }
  }
  const lineH = Math.max(...raw.map((g) => g.y1 - g.y0 + 1));
  const tall = raw.filter((g) => g.y1 - g.y0 + 1 >= lineH * 0.7);
  const top = Math.min(...tall.map((g) => g.y0));
  const base = Math.max(...tall.map((g) => g.y1));
  const describe = (x0, x1) => {
    let y0 = H;
    let y1 = -1;
    let mass = 0;
    for (let y = 0; y < H; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!fg[y * W + x]) continue;
        mass++;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (mass < 2 || y1 < y0) return null;
    const gw = x1 - x0 + 1;
    const gh = y1 - y0 + 1;
    const v = [];
    for (let cy = 0; cy < GRID_H; cy++) {
      const ya = y0 + Math.floor(cy * gh / GRID_H);
      const yb = Math.max(ya + 1, y0 + Math.ceil((cy + 1) * gh / GRID_H));
      for (let cx = 0; cx < GRID_W; cx++) {
        const xa = x0 + Math.floor(cx * gw / GRID_W);
        const xb = Math.max(xa + 1, x0 + Math.ceil((cx + 1) * gw / GRID_W));
        let on = 0;
        let n = 0;
        for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) {
          on += fg[y * W + x];
          n++;
        }
        v.push(n ? on / n : 0);
      }
    }
    v.push(Math.min(2, gw / gh) / 2 * GEOMETRY_WEIGHT);
    v.push(Math.min(1.5, gh / lineH) * GEOMETRY_WEIGHT);
    v.push((y0 - top) / lineH * GEOMETRY_WEIGHT);
    v.push((base - y1) / lineH * GEOMETRY_WEIGHT);
    return { x0, x1, y0, y1, v };
  };
  const glyphs = [];
  const spaceBefore = [];
  for (let i = 0; i < raw.length; i++) {
    const g = raw[i];
    const d = describe(g.x0, g.x1);
    if (!d) continue;
    glyphs.push(d);
    const gap = glyphs.length === 1 ? 0 : g.x0 - glyphs[glyphs.length - 2].x1 - 1;
    spaceBefore.push(glyphs.length > 1 && gap > Math.max(2, lineH * 0.33));
  }
  const split = (i, partsOrWidths) => {
    const g = glyphs[i];
    const rel = Array.isArray(partsOrWidths) ? partsOrWidths : Array.from({ length: partsOrWidths }, () => 1);
    const parts = rel.length;
    if (!g || parts < 2) return null;
    const w = g.x1 - g.x0 + 1;
    const each = w / parts;
    if (each < 2) return null;
    const solidCut = dark ? m0 + (m1 - m0) * 0.2 : m1 - (m1 - m0) * 0.2;
    const colMass = (x) => {
      let c = 0;
      for (let y = g.y0; y <= g.y1; y++) {
        const i2 = y * W + x;
        if (!fg[i2]) continue;
        c += (dark ? lum[i2] <= solidCut : lum[i2] >= solidCut) ? 10 : 1;
      }
      return c;
    };
    let sx0 = g.x0;
    let sx1 = g.x1;
    while (sx0 < sx1 && colMass(sx0) < 10) sx0++;
    while (sx1 > sx0 && colMass(sx1) < 10) sx1--;
    const sw = sx1 - sx0 + 1;
    if (sw / parts < 2) return null;
    const relSum = rel.reduce((a, b2) => a + b2, 0);
    const cuts = [];
    let acc = 0;
    const reach = Math.max(1, Math.round(sw / parts * 0.15));
    for (let k = 0; k < parts - 1; k++) {
      acc += rel[k];
      const ideal = sx0 + sw * acc / relSum;
      let best = Math.round(ideal);
      let bestD = Infinity;
      for (let x = Math.round(ideal) - reach; x <= Math.round(ideal) + reach; x++) {
        if (x <= g.x0 || x > g.x1) continue;
        if (colMass(x) >= 10) continue;
        const d = Math.abs(x - ideal);
        if (d < bestD) {
          bestD = d;
          best = x;
        }
      }
      cuts.push(best);
    }
    const out = [];
    let from = g.x0;
    for (let k = 0; k <= cuts.length; k++) {
      const to = k < cuts.length ? cuts[k] - 1 : g.x1;
      if (to - from + 1 < 2) return null;
      const d = describe(from, to);
      if (!d) return null;
      out.push(d);
      if (k < cuts.length) from = cuts[k];
    }
    return out;
  };
  if (glyphs.length === 0) return EMPTY;
  return { empty: false, glyphs, spaceBefore, lineHeight: lineH, dark, split };
}
function binarize(b, polarity = "auto") {
  if (b.w < 3 || b.h < 3) return null;
  const lum = luminance(b);
  const { m0, m1, n0, n1 } = otsu(lum);
  if (m1 - m0 < MIN_CONTRAST) return null;
  const dark = polarity === "dark" ? true : polarity === "light" ? false : n0 <= n1;
  const span = Math.max(1, m1 - m0);
  const data = new Uint8Array(b.w * b.h * 4);
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    const f = dark ? (lum[i] - m0) / span : (m1 - lum[i]) / span;
    const v = Math.round(Math.max(0, Math.min(1, f)) * 255);
    data[p] = data[p + 1] = data[p + 2] = v;
    data[p + 3] = 255;
  }
  return { w: b.w, h: b.h, data };
}
function distance(a, b) {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s / n);
}
var GlyphBook = class {
  constructor(samples = []) {
    __publicField(this, "samples");
    this.samples = samples.filter((s) => typeof s?.ch === "string" && Array.isArray(s.v));
  }
  get size() {
    return this.samples.length;
  }
  characters() {
    return [...new Set(this.samples.map((s) => s.ch))].sort();
  }
  /** `slack` above 1 widens the acceptance distance — for proposing an answer to check, never for play. */
  classify(v, slack = 1) {
    let best = null;
    let bestD = Infinity;
    const perChar = /* @__PURE__ */ new Map();
    for (const s of this.samples) {
      const d = distance(v, s.v);
      const cur = perChar.get(s.ch);
      if (cur === void 0 || d < cur) perChar.set(s.ch, d);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (!best) return { ch: null, d: Infinity, margin: 0 };
    let second = Infinity;
    for (const [ch, d] of perChar) if (ch !== best.ch && d < second) second = d;
    const margin = second - bestD;
    const ok = bestD <= GLYPH_ACCEPT * slack && (margin >= GLYPH_MARGIN || bestD < GLYPH_MARGIN);
    return { ch: ok ? best.ch : null, d: bestD, margin };
  }
  learn(ch, v) {
    const same = this.samples.filter((s) => s.ch === ch);
    if (same.some((s) => distance(s.v, v) < 0.01)) return false;
    if (same.length >= SAMPLES_PER_CHAR) {
      const oldest = this.samples.indexOf(same[0]);
      this.samples.splice(oldest, 1);
    }
    this.samples.push({ ch, v: v.map((x) => Math.round(x * 1e3) / 1e3) });
    return true;
  }
  forget(ch) {
    const before = this.samples.length;
    this.samples = this.samples.filter((s) => s.ch !== ch);
    return before - this.samples.length;
  }
  toJSON() {
    return this.samples;
  }
};
function readText(seg, book, slack = 1) {
  if (seg.empty) return { text: "", empty: true, unknown: 0, glyphs: 0 };
  let text = "";
  let unknown = 0;
  for (let i = 0; i < seg.glyphs.length; i++) {
    const m = book.classify(seg.glyphs[i].v, slack);
    if (m.ch === IGNORE_CHAR) continue;
    if (seg.spaceBefore[i] && text.length > 0) text += " ";
    const joined = m.ch !== null && m.d < GLYPH_MARGIN ? null : readJoined(seg, i, book, slack);
    if (m.ch !== null && (!joined || joined.worst >= m.d)) {
      text += m.ch;
      continue;
    }
    if (joined !== null) text += joined.text;
    else {
      unknown++;
      text += "?";
    }
  }
  return { text: text.trim(), empty: false, unknown, glyphs: seg.glyphs.length };
}
function readJoined(seg, i, book, slack = 1) {
  const g = seg.glyphs[i];
  if (!seg.split || !g || g.x1 - g.x0 + 1 < seg.lineHeight * 0.75) return null;
  let best = null;
  const tries = [2, [0.6, 0.4], [0.4, 0.6], 3, 4, 5];
  for (const parts of tries) {
    const pieces = seg.split(i, parts);
    if (!pieces) continue;
    let text = "";
    let worst = 0;
    let ok = true;
    for (const p of pieces) {
      const m = book.classify(p.v, slack);
      if (m.ch === null) {
        ok = false;
        break;
      }
      if (m.ch !== IGNORE_CHAR) text += m.ch;
      worst = Math.max(worst, m.d);
    }
    if (ok && (!best || worst < best.worst)) best = { text, worst };
  }
  return best;
}
function charWeight(ch) {
  if (/[.,:;'`|!]/.test(ch)) return 0.35;
  if (/[1iIlj]/.test(ch)) return 0.6;
  if (/[mwMW%]/.test(ch)) return 1.4;
  if (/[\-()\/]/.test(ch)) return 0.6;
  return 1;
}
function splitTo(seg, n, chars) {
  const gs = seg.glyphs;
  if (gs.length === n) return gs;
  if (gs.length > n || !seg.split) return null;
  const m = gs.length;
  const weights = chars && chars.length === n ? chars.map(charWeight) : Array.from({ length: n }, () => 1);
  const widths = gs.map((g) => g.x1 - g.x0 + 1);
  const scale = widths.reduce((a, b) => a + b, 0) / weights.reduce((a, b) => a + b, 0);
  const INF = Number.POSITIVE_INFINITY;
  const best = Array.from({ length: m + 1 }, () => Array(n + 1).fill(INF));
  const from = Array.from({ length: m + 1 }, () => Array(n + 1).fill(-1));
  best[0][0] = 0;
  for (let j = 1; j <= m; j++) {
    for (let i = j; i <= n - (m - j); i++) {
      let sum = 0;
      for (let k = i - 1; k >= j - 1; k--) {
        sum += weights[k];
        const prev = best[j - 1][k];
        if (prev === INF) continue;
        const d = widths[j - 1] / scale - sum;
        const cost = prev + d * d;
        if (cost < best[j][i]) {
          best[j][i] = cost;
          from[j][i] = k;
        }
      }
    }
  }
  if (best[m][n] === INF) return null;
  const groups = [];
  for (let j = m, i = n; j > 0; j--) {
    const k = from[j][i];
    groups.unshift([k, i]);
    i = k;
  }
  const out = [];
  for (let j = 0; j < m; j++) {
    const [a, b] = groups[j];
    if (b - a === 1) out.push(gs[j]);
    else {
      const pieces = seg.split(j, weights.slice(a, b));
      if (!pieces) return null;
      out.push(...pieces);
    }
  }
  return out.length === n ? out : null;
}
function teach(seg, truth, book, opts = {}) {
  const chars = [...truth.replace(/\s+/g, "")];
  if (seg.empty) return { ok: false, message: "That region looks blank \u2014 nothing to learn from.", learned: 0 };
  const glyphs = chars.length > seg.glyphs.length ? splitTo(seg, chars.length, chars) : seg.glyphs;
  if (!glyphs || chars.length !== glyphs.length) {
    return {
      ok: false,
      message: `The box contains ${seg.glyphs.length} shape(s) but "${truth}" has ${chars.length} character(s). Tighten the box, or type ${IGNORE_CHAR} for each icon or symbol you cannot type.`,
      learned: 0
    };
  }
  const wide = tooWide(glyphs, chars, seg.lineHeight) ?? offProportion(glyphs, chars, book);
  if (wide !== null) {
    return {
      ok: false,
      message: `The shape taught as "${chars[wide]}" is the wrong width for one character \u2014 "${truth}" probably has characters missing or extra, so the letters would not line up with the shapes.`,
      learned: 0
    };
  }
  if (opts.dryRun) return { ok: true, message: `"${truth}" fits the shapes.`, learned: 0 };
  let learned = 0;
  for (let i = 0; i < chars.length; i++) if (book.learn(chars[i], glyphs[i].v)) learned++;
  return { ok: true, message: `Learned ${learned} new shape(s) from "${truth}".`, learned };
}
function tooWide(glyphs, chars, lineH) {
  const idx = glyphs.map((_, i) => i).filter((i) => chars[i] !== IGNORE_CHAR);
  if (idx.length === 0) return null;
  const widths = glyphs.map((g) => g.x1 - g.x0 + 1);
  for (const i of idx) {
    const wgt = charWeight(chars[i]);
    const limit = wgt >= 1.4 ? 1.6 : wgt >= 1 ? 1.05 : wgt >= 0.6 ? 0.85 : 0.5;
    if (widths[i] > lineH * limit) return i;
  }
  if (idx.length < 2) {
    return widths[idx[0]] > lineH * 1.6 ? idx[0] : null;
  }
  const norm = idx.map((i) => widths[i] / charWeight(chars[i]));
  const sorted = [...norm].sort((a, b) => a - b);
  const ref = sorted[sorted.length - 1 >> 1];
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k];
    if (norm[k] > ref * 1.9 && widths[i] > lineH * 0.5) return i;
    if (norm[k] < ref * 0.35) return i;
  }
  return null;
}
function offProportion(glyphs, chars, book) {
  const aspectIndex = GRID_W * GRID_H;
  const known = book.samples.filter((s) => /^[02-9]$/.test(s.ch) && s.v.length > aspectIndex).map((s) => s.v[aspectIndex] / GEOMETRY_WEIGHT * 2).sort((a, b) => a - b);
  if (known.length < 3) return null;
  const ref = known[known.length >> 1];
  for (let i = 0; i < glyphs.length; i++) {
    if (!/^[02-9]$/.test(chars[i])) continue;
    const g = glyphs[i];
    const aspect = Math.min(2, (g.x1 - g.x0 + 1) / (g.y1 - g.y0 + 1));
    if (aspect > ref * 1.35 || aspect < ref * 0.65) return i;
  }
  return null;
}
function parseNumberToken(tok) {
  let s = tok.replace(/\s+/g, "");
  let mult = 1;
  const suffix = /([kKmM])$/.exec(s);
  if (suffix) {
    mult = /k/i.test(suffix[1]) ? 1e3 : 1e6;
    s = s.slice(0, -1);
  }
  if (!/^[0-9][0-9.,]*$/.test(s)) return null;
  const hasDot = s.includes(".");
  const hasComma = s.includes(",");
  if (hasDot && hasComma) {
    if (s.lastIndexOf(".") > s.lastIndexOf(",")) s = s.replace(/,/g, "");
    else s = s.replace(/\./g, "").replace(",", ".");
  } else if (hasComma) {
    if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, "");
    else if ((s.match(/,/g) ?? []).length === 1) s = s.replace(",", ".");
    else return null;
  } else if ((s.match(/\./g) ?? []).length > 1) {
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    else return null;
  }
  const v = Number(s);
  return Number.isFinite(v) ? v * mult : null;
}
var NUMBER_TOKEN = /[0-9][0-9.,]*(?:\s?[kKmM](?![a-zA-Z]))?/g;
function parseAmount(r) {
  if (r.unknown > 0) return null;
  const tokens = r.text.match(NUMBER_TOKEN) ?? [];
  if (tokens.length !== 1) return null;
  return parseNumberToken(tokens[0]);
}
function parseBlinds(r) {
  if (r.unknown > 0) return null;
  const tokens = r.text.match(NUMBER_TOKEN) ?? [];
  if (tokens.length < 2) return null;
  const sb = parseNumberToken(tokens[0]);
  const bb = parseNumberToken(tokens[1]);
  if (sb === null || bb === null || sb <= 0 || bb < sb) return null;
  return { smallBlind: sb, bigBlind: bb };
}
function normalizeLabel(text) {
  return text.replace(/\s+/g, " ").replace(/\b(to|for)\b\s*/gi, "").trim();
}

// shared/vision/patterns.ts
var GRID = {
  card: { w: 16, h: 22 },
  flag: { w: 8, h: 8 }
};
var ACCEPT = { card: 0.075, flag: 0.12 };
var RATIO = 0.7;
var SAMPLES_PER_LABEL = 12;
var CARD_NONE = "none";
var CARD_BACK = "back";
var FLAG_ON = "on";
var FLAG_OFF = "off";
var RANK_GRID = { w: 8, h: 10 };
var SUIT_GRID = { w: 8, h: 8 };
var WHOLE_LEN = GRID.card.w * GRID.card.h * 3;
var RANK_LEN = RANK_GRID.w * RANK_GRID.h * 3;
var CORNER_LEN = RANK_LEN + SUIT_GRID.w * SUIT_GRID.h * 3;
var CORNER_ACCEPT = 0.06;
function patternVector(b, kind) {
  const g = GRID[kind];
  const round = (f) => Array.from(f, (x) => Math.round(x * 1e3) / 1e3);
  if (kind !== "card") return round(fingerprint(b, g.w, g.h));
  const face = faceBox(b);
  const base = face ? crop(b, face.x, face.y, face.w, face.h) : b;
  return round(fingerprint(base, g.w, g.h)).concat(face ? cornerIndex(base) : new Array(CORNER_LEN).fill(0));
}
function isFace(d, p) {
  const r = d[p + 2];
  const g = d[p + 1];
  const bl = d[p];
  return Math.min(r, g, bl) > 200 && Math.max(r, g, bl) - Math.min(r, g, bl) < 40;
}
function faceBox(b) {
  if (b.w < 8 || b.h < 8) return null;
  const d = b.data;
  const colWhite = new Array(b.w).fill(0);
  const rowWhite = new Array(b.h).fill(0);
  let white = 0;
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      if (!isFace(d, (y * b.w + x) * 4)) continue;
      colWhite[x]++;
      rowWhite[y]++;
      white++;
    }
  }
  if (white < b.w * b.h * 0.15) return null;
  const first = (v, need) => v.findIndex((n) => n >= need);
  const last = (v, need) => {
    for (let i = v.length - 1; i >= 0; i--) if (v[i] >= need) return i;
    return -1;
  };
  const x0 = first(colWhite, b.h * 0.25);
  const x1 = last(colWhite, b.h * 0.25);
  const y0 = first(rowWhite, b.w * 0.25);
  const y1 = last(rowWhite, b.w * 0.25);
  if (x0 < 0 || y0 < 0 || x1 - x0 < 6 || y1 - y0 < 6) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function inkBlobs(face, ww, wh) {
  const d = face.data;
  const ink = new Uint8Array(ww * wh);
  for (let y = 0; y < wh; y++) {
    for (let x = 0; x < ww; x++) {
      const p = (y * face.w + x) * 4;
      const r = d[p + 2];
      const g = d[p + 1];
      const bl = d[p];
      const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
      const black = lum < 150 && Math.max(r, g, bl) - Math.min(r, g, bl) < 45;
      const red = r > 140 && r - g > 70 && r - bl > 70;
      if (black || red) ink[y * ww + x] = 1;
    }
  }
  const seen = new Uint8Array(ww * wh);
  const out = [];
  const stack = [];
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start] || seen[start]) continue;
    const b = { x0: Infinity, y0: Infinity, x1: -1, y1: -1, n: 0 };
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop();
      const x = i % ww;
      const y = (i - x) / ww;
      b.n++;
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y;
      if (y > b.y1) b.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= ww || ny >= wh) continue;
          const j = ny * ww + nx;
          if (ink[j] && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
    }
    if (b.n >= 3) out.push(b);
  }
  return out;
}
function cornerIndex(face) {
  const zero = () => new Array(CORNER_LEN).fill(0);
  const ww = Math.min(face.w, Math.max(6, Math.round(face.w * 0.5)));
  const wh = Math.min(face.h, Math.max(6, Math.round(face.h * 0.55)));
  const blobs = inkBlobs(face, ww, wh);
  const findIndex = (seed) => {
    const rank2 = { ...seed };
    const rh = seed.y1 - seed.y0 + 1;
    for (let grew = true; grew; ) {
      grew = false;
      for (const b of blobs) {
        if (b.x0 >= rank2.x0 && b.x1 <= rank2.x1 && b.y0 >= rank2.y0 && b.y1 <= rank2.y1) continue;
        const sameLine = Math.abs(b.y0 - rank2.y0) <= rh * 0.25 && Math.abs(b.y1 - rank2.y1) <= rh * 0.25;
        const near = b.x0 > rank2.x1 && b.x0 - rank2.x1 <= rh * 0.5;
        if (sameLine && near) {
          rank2.x1 = Math.max(rank2.x1, b.x1);
          rank2.y0 = Math.min(rank2.y0, b.y0);
          rank2.y1 = Math.max(rank2.y1, b.y1);
          grew = true;
        }
      }
    }
    let suit2 = null;
    for (const b of blobs) {
      if (b.y0 <= rank2.y1) continue;
      if (b.x1 < rank2.x0 || b.x0 > rank2.x1 + rh * 0.3) continue;
      if (b.y0 - rank2.y1 > rh * 0.9) continue;
      if (b.y1 - b.y0 + 1 > rh * 1.5 || b.x1 - b.x0 + 1 > rh * 1.6) continue;
      if (!suit2 || b.y0 < suit2.y0) suit2 = b;
    }
    return { rank: rank2, suit: suit2 };
  };
  const candidates = blobs.filter((b) => b.x0 < face.w * 0.45 && b.y0 < face.h * 0.3 && b.y1 - b.y0 >= 3).sort((a, b) => a.x0 + a.y0 - (b.x0 + b.y0));
  if (!candidates.length) return zero();
  const paired = candidates.map(findIndex).find((c) => c.suit !== null);
  const { rank, suit } = paired ?? findIndex(candidates[0]);
  const print = (b, g) => Array.from(fingerprint(crop(face, b.x0, b.y0, b.x1 - b.x0 + 1, b.y1 - b.y0 + 1), g.w, g.h), (x) => Math.round(x * 1e3) / 1e3);
  const rankV = print(rank, RANK_GRID);
  const suitV = suit ? print(suit, SUIT_GRID) : new Array(CORNER_LEN - RANK_LEN).fill(0);
  return rankV.concat(suitV);
}
function cardDistance(a, b) {
  const d = cardDistances(a, b);
  return Math.max(d.whole, d.corner * (ACCEPT.card / CORNER_ACCEPT));
}
function cardDistances(a, b) {
  const whole = fingerprintDistance(a.slice(0, WHOLE_LEN), b.slice(0, WHOLE_LEN));
  const rank = fingerprintDistance(a.slice(WHOLE_LEN, WHOLE_LEN + RANK_LEN), b.slice(WHOLE_LEN, WHOLE_LEN + RANK_LEN));
  const suit = fingerprintDistance(a.slice(WHOLE_LEN + RANK_LEN), b.slice(WHOLE_LEN + RANK_LEN));
  return { whole, corner: Math.max(rank, suit), rank, suit };
}
function rankShape(v) {
  const out = [];
  for (let i = WHOLE_LEN; i + 2 < WHOLE_LEN + RANK_LEN; i += 3) out.push(1 - Math.min(v[i], v[i + 1], v[i + 2]));
  return out;
}
var RANK_HINT_ACCEPT = 0.12;
function rankHint(book, group, v) {
  if (v.length !== WHOLE_LEN + CORNER_LEN) return null;
  const mine = rankShape(v);
  if (!mine.some((x) => x > 0.3)) return null;
  const perRank = /* @__PURE__ */ new Map();
  for (const s of book.groups[group] ?? []) {
    if (s.v.length !== v.length || !/^[2-9TJQKA][shdc]$/.test(s.label)) continue;
    const d = fingerprintDistance(mine, rankShape(s.v));
    const r = s.label[0];
    if (d < (perRank.get(r) ?? Infinity)) perRank.set(r, d);
  }
  const ranked = [...perRank.entries()].sort((a, b) => a[1] - b[1]);
  if (!ranked.length || ranked[0][1] > RANK_HINT_ACCEPT) return null;
  if (ranked[1] && ranked[0][1] > ranked[1][1] * RATIO) return null;
  return ranked[0][0];
}
var PatternBook = class {
  constructor(groups = {}) {
    __publicField(this, "groups");
    this.groups = {};
    for (const [k, v] of Object.entries(groups ?? {})) {
      if (Array.isArray(v)) this.groups[k] = v.filter((s) => typeof s?.label === "string" && Array.isArray(s.v));
    }
  }
  labels(group) {
    return [...new Set((this.groups[group] ?? []).map((s) => s.label))].sort();
  }
  count(group) {
    return this.groups[group]?.length ?? 0;
  }
  classify(group, kind, v) {
    const samples = this.groups[group] ?? [];
    const perLabel = /* @__PURE__ */ new Map();
    for (const s of samples) {
      if (kind === "card" && s.v.length !== v.length) continue;
      const d = kind === "card" ? cardDistance(v, s.v) : fingerprintDistance(v, s.v);
      const cur = perLabel.get(s.label);
      if (cur === void 0 || d < cur) perLabel.set(s.label, d);
    }
    let best = null;
    let bestD = Infinity;
    for (const [label, d] of perLabel) {
      if (d < bestD) {
        bestD = d;
        best = label;
      }
    }
    let second = Infinity;
    for (const [label, d] of perLabel) if (label !== best && d < second) second = d;
    const accepted = best !== null && bestD <= ACCEPT[kind] && (second === Infinity || bestD <= second * RATIO);
    return { label: accepted ? best : null, nearest: best, d: bestD, dOn: perLabel.get(FLAG_ON) ?? Infinity };
  }
  learn(group, label, v) {
    const list = this.groups[group] ??= [];
    const same = list.filter((s) => s.label === label);
    if (same.some((s) => s.v.length === v.length && fingerprintDistance(s.v, v) < 4e-3)) return false;
    if (same.length >= SAMPLES_PER_LABEL) list.splice(list.indexOf(same[0]), 1);
    list.push({ label, v });
    return true;
  }
  forget(group, label) {
    const list = this.groups[group] ?? [];
    const keep = label === void 0 ? [] : list.filter((s) => s.label !== label);
    this.groups[group] = keep;
    return list.length - keep.length;
  }
  toJSON() {
    return this.groups;
  }
};
function normalizeCardLabel(label) {
  const m = /^\s*(10|[2-9tjqka])\s*([shdc♠♥♦♣])\s*$/i.exec(label);
  if (!m) return null;
  const rank = m[1] === "10" ? "T" : m[1].toUpperCase();
  const suitMap = { "\u2660": "s", "\u2665": "h", "\u2666": "d", "\u2663": "c" };
  const suit = suitMap[m[2]] ?? m[2].toLowerCase();
  return rank + suit;
}
function findMarker(b, guess, book, group, reach = Math.max(guess.w, guess.h) * 1.5) {
  const w = Math.max(2, Math.round(guess.w));
  const h = Math.max(2, Math.round(guess.h));
  const at = (x, y) => {
    if (x < 0 || y < 0 || x + w > b.w || y + h > b.h) return null;
    return book.classify(group, "flag", patternVector(crop(b, x, y, w, h), "flag"));
  };
  let best = null;
  const consider = (x, y) => {
    const m = at(x, y);
    if (m?.label === FLAG_ON && (!best || m.d < best.d)) best = { x, y, d: m.d };
  };
  const gx = Math.round(guess.x);
  const gy = Math.round(guess.y);
  const r = Math.round(reach);
  for (let y = gy - r; y <= gy + r; y += 2) for (let x = gx - r; x <= gx + r; x += 2) consider(x, y);
  if (!best) return null;
  const coarse = best;
  for (let y = coarse.y - 2; y <= coarse.y + 2; y++) for (let x = coarse.x - 2; x <= coarse.x + 2; x++) consider(x, y);
  const found = best;
  return { x: found.x, y: found.y, w, h, d: found.d };
}

// shared/vision/profile.ts
function regionsOf(p) {
  const out = [];
  const add = (id, kind, rect, group, label) => {
    if (rect && rect.w > 0 && rect.h > 0) out.push({ id, kind, rect, group, label });
  };
  add("pot", "text", p.pot, "text", "Pot");
  add("blinds", "text", p.blinds, "text", "Blinds");
  add("turn", "flag", p.turn, "turn", "Your turn");
  p.board.forEach((r, i) => add(`board${i + 1}`, "card", r, "cards", `Board ${i + 1}`));
  p.heroCards.forEach((r, i) => add(`hero${i + 1}`, "card", r, "cards", `Your card ${i + 1}`));
  p.seats.forEach((s, i) => {
    const n = i + 1;
    add(`seat${n}.stack`, "text", s.stack, "text", `Seat ${n} stack`);
    add(`seat${n}.bet`, "text", s.bet, "text", `Seat ${n} bet`);
    add(`seat${n}.name`, "text", s.name, "text", `Seat ${n} name`);
    add(`seat${n}.dealer`, "flag", s.dealer, "dealer", `Seat ${n} dealer chip`);
    add(`seat${n}.cards`, "flag", s.cards, "seatCards", `Seat ${n} cards`);
  });
  for (const b of p.buttons) add(`button:${b.id}`, "button", b.rect, "text", `Button ${b.id}`);
  add("betInput", "input", p.betInput, "text", "Amount box");
  return out;
}
function blankProfile(id, name, seats = 6) {
  return {
    id,
    name,
    windowTitle: "",
    refSize: { w: 0, h: 0 },
    heroSeat: 0,
    seats: Array.from({ length: seats }, () => ({})),
    board: [],
    heroCards: [],
    buttons: [],
    stake: null,
    potIncludesBets: true
  };
}
function isRect(r) {
  if (!r || typeof r !== "object") return false;
  const o = r;
  return ["x", "y", "w", "h"].every((k) => typeof o[k] === "number" && Number.isFinite(o[k])) && o.x >= -0.01 && o.y >= -0.01 && o.w > 0 && o.h > 0 && o.x + o.w <= 1.01 && o.y + o.h <= 1.01;
}
function profileProblems(p) {
  const out = [];
  if (!p.windowTitle.trim()) out.push("No window title to find the table by.");
  if (p.seats.length < 2 || p.seats.length > 10) out.push("A table needs 2-10 seats.");
  if (p.heroSeat < 0 || p.heroSeat >= p.seats.length) out.push("Your seat is not one of the seats.");
  if (p.seats.some((s) => !s.stack)) out.push("Every seat needs a stack box \u2014 it is also how the seat is placed on the ring.");
  if (p.heroCards.length !== 2) out.push("Draw both of your hole cards.");
  if (p.board.length !== 5) out.push("Draw all five board card slots.");
  if (!p.pot) out.push("No pot box.");
  if (!p.blinds && !(p.stake && p.stake.bigBlind > 0) && !p.amountsInBB) out.push('Give the stakes: a blinds box, typed-in stakes, or "amounts are in BB".');
  if (!p.seats.some((s) => s.dealer)) out.push("No dealer-chip boxes \u2014 positions cannot be worked out without the button.");
  if (p.buttons.length === 0) out.push("No action buttons.");
  const rects = regionsOf(p);
  for (const r of rects) if (!isRect(r.rect)) out.push(`${r.label}: box is outside the window.`);
  const ids = /* @__PURE__ */ new Set();
  for (const b of p.buttons) {
    if (ids.has(b.id)) out.push(`Two buttons are both called "${b.id}".`);
    ids.add(b.id);
  }
  return out;
}
function profileHints(p) {
  const out = [];
  if (!p.seats.some((s) => s.cards)) {
    out.push("No seat-cards boxes: folded players cannot be told from live ones, so every seated player counts as a villain.");
  }
  if (!p.turn) out.push('No "your turn" box: a turn is inferred from readable action buttons alone.');
  if (!p.seats.some((s) => s.bet)) out.push("No bet boxes: the price comes from the Call button only.");
  if (!p.betInput) out.push("No amount box: only preset sizes can be used.");
  return out;
}
function validateProfile(raw) {
  if (!raw || typeof raw !== "object") return null;
  const o = raw;
  if (typeof o.id !== "string" || !o.id || typeof o.name !== "string") return null;
  const rect = (r) => isRect(r) ? { x: r.x, y: r.y, w: r.w, h: r.h } : void 0;
  const seats = Array.isArray(o.seats) ? o.seats.slice(0, 10) : [];
  return {
    id: o.id,
    name: o.name,
    windowTitle: typeof o.windowTitle === "string" ? o.windowTitle : "",
    refSize: o.refSize && typeof o.refSize.w === "number" && typeof o.refSize.h === "number" ? { w: o.refSize.w, h: o.refSize.h } : { w: 0, h: 0 },
    heroSeat: typeof o.heroSeat === "number" ? Math.floor(o.heroSeat) : 0,
    seats: seats.map((s) => ({
      stack: rect(s?.stack),
      bet: rect(s?.bet),
      dealer: rect(s?.dealer),
      cards: rect(s?.cards),
      name: rect(s?.name)
    })),
    pot: rect(o.pot),
    blinds: rect(o.blinds),
    stake: o.stake && typeof o.stake.bigBlind === "number" && o.stake.bigBlind > 0 && typeof o.stake.smallBlind === "number" ? { smallBlind: o.stake.smallBlind, bigBlind: o.stake.bigBlind, ante: typeof o.stake.ante === "number" ? o.stake.ante : 0 } : null,
    amountsInBB: !!o.amountsInBB,
    board: (Array.isArray(o.board) ? o.board : []).map(rect).filter((r) => !!r).slice(0, 5),
    heroCards: (Array.isArray(o.heroCards) ? o.heroCards : []).map(rect).filter((r) => !!r).slice(0, 2),
    turn: rect(o.turn),
    buttons: (Array.isArray(o.buttons) ? o.buttons : []).filter((b) => b && typeof b.id === "string" && b.id.trim() && isRect(b.rect)).map((b) => ({ id: b.id.trim(), rect: rect(b.rect), ...typeof b.fixedLabel === "string" && b.fixedLabel.trim() ? { fixedLabel: b.fixedLabel.trim() } : {} })),
    betInput: rect(o.betInput),
    polarity: o.polarity === "dark" || o.polarity === "light" ? o.polarity : "auto",
    potIncludesBets: o.potIncludesBets !== false,
    guessed: Array.isArray(o.guessed) ? o.guessed.filter((g) => typeof g === "string").slice(0, 200) : []
  };
}
function toScreen(r, win) {
  return {
    x: Math.round(win.x + r.x * win.w),
    y: Math.round(win.y + r.y * win.h),
    w: Math.max(1, Math.round(r.w * win.w)),
    h: Math.max(1, Math.round(r.h * win.h))
  };
}

// shared/stake/labels.ts
var AMOUNT = "\\s*[$\u20AC\xA3]?\\s*[0-9.,]*$";
var FOLD_RE = new RegExp("^fold" + AMOUNT, "i");
var CHECK_RE = new RegExp("^check" + AMOUNT, "i");
var CALL_RE = new RegExp("^call" + AMOUNT, "i");
var RAISE_RE = new RegExp("^(raise|bet|all[\\s-]?in)" + AMOUNT, "i");
var ALL_IN_RE = new RegExp("^all[\\s-]?in" + AMOUNT, "i");
var ACTION_RE = new RegExp("^(fold|check|call|bet|raise|all[\\s-]?in)" + AMOUNT, "i");
var PRESET_RE = /^(max|pot|all[\s-]?in|shove|jam|[0-9]+\s*\/\s*[0-9]+(\s*pot)?|[0-9]+(\.[0-9]+)?\s*(bb|%)(\s*pot)?|[0-9]+(\.[0-9]+)?x)$/i;
var OPEN_RE = /^(open|show\s*cards?|reveal)$/i;
var SIT_BACK_RE = /^(i\s*[’']?\s*m\s*back|i\s*am\s*back)$/i;
var DEAL_ACCEPT_RE = /^(run\s*it\s*(twice|thrice|[2-9]\s*times?)|run\s*(twice|thrice|[2-9]\s*times?)|accept(\s*deal)?|agree)$/i;
var DEAL_DECLINE_RE = /^(decline(\s*deal)?|reject|run\s*(it\s*)?once|no\s*deal)$/i;

// shared/vision/assemble.ts
function px(r, win) {
  return { x: Math.round(r.x * win.w), y: Math.round(r.y * win.h), w: Math.round(r.w * win.w), h: Math.round(r.h * win.h) };
}
function cardToken(rd, id) {
  if (!rd) return { token: null, back: false };
  const label = rd.match?.label ?? null;
  if (label === CARD_BACK) return { token: null, back: true };
  if (label === CARD_NONE) return { token: null, back: false };
  if (label !== null) {
    const card = normalizeCardLabel(label);
    return { token: card ? `=${card}` : `?${id}`, back: false };
  }
  return { token: rd.blank ? null : `?${id}`, back: false };
}
function assemble(input) {
  const { profile: p, readings, win } = input;
  const get = (id) => readings.get(id);
  const flagOn = (id) => {
    const r = get(id);
    if (!r) return null;
    return r.match?.label === FLAG_ON;
  };
  const turnOn = p.turn ? flagOn("turn") : null;
  const heroCards = [];
  let heroBacks = 0;
  p.heroCards.forEach((_, i) => {
    const c = cardToken(get(`hero${i + 1}`), `hero${i + 1}`);
    if (c.token) heroCards.push(c.token);
    if (c.back) heroBacks++;
  });
  const heroHasCards = heroCards.length + heroBacks > 0;
  const board = [];
  for (let i = 0; i < p.board.length; i++) {
    const c = cardToken(get(`board${i + 1}`), `board${i + 1}`);
    if (!c.token) break;
    board.push(c.token);
  }
  if (board.length === 1 || board.length === 2) board.push("?dealing");
  const seats = [];
  const dealerCandidates = [];
  p.seats.forEach((s, k) => {
    const n = k + 1;
    const hero = k === p.heroSeat;
    const stackR = get(`seat${n}.stack`);
    const betR = get(`seat${n}.bet`);
    const nameR = get(`seat${n}.name`);
    const cardsR = get(`seat${n}.cards`);
    const dealerR = get(`seat${n}.dealer`);
    const stackText = stackR?.text;
    const stackBlank = !stackText || stackText.empty;
    const stack = stackText && !stackText.empty ? parseAmount(stackText) : null;
    let bet = null;
    let betSource = null;
    if (betR?.text) {
      if (betR.text.empty) {
        bet = 0;
        betSource = "vision";
      } else {
        bet = parseAmount(betR.text);
        betSource = bet === null ? null : "vision";
      }
    }
    let faceDown = 0;
    let cards = [];
    if (hero) {
      cards = heroCards;
      faceDown = heroBacks;
    } else if (p.seats[k].cards) {
      faceDown = cardsR?.match?.label === FLAG_ON ? 2 : 0;
    } else {
      faceDown = heroHasCards && !stackBlank ? 2 : 0;
    }
    const name = hero ? input.heroName || "Hero" : nameR?.text && !nameR.text.empty && nameR.text.unknown === 0 && nameR.text.text ? nameR.text.text : `Seat ${n}`;
    const empty = hero ? stackBlank && !heroHasCards : stackBlank && faceDown === 0 && !((bet ?? 0) > 0);
    if (dealerR?.match?.label === FLAG_ON) dealerCandidates.push({ seat: k, d: dealerR.match.dOn });
    const anchor = s.stack ?? s.bet ?? s.cards ?? s.dealer ?? { x: 0.5, y: 0.5, w: 0, h: 0 };
    const a = px(anchor, win);
    seats.push({
      index: k,
      name,
      stack,
      bet,
      betSource,
      lastAction: null,
      empty,
      folded: false,
      active: hero ? turnOn === true : false,
      dealer: false,
      cards,
      faceDown,
      x: a.x + a.w / 2,
      y: a.y + a.h / 2,
      classes: ""
    });
  });
  if (dealerCandidates.length > 0) {
    dealerCandidates.sort((a, b) => a.d - b.d);
    seats[dealerCandidates[0].seat].dealer = true;
  }
  const buttons = [];
  const presets = [];
  let openButton = null;
  let sitBackButton = null;
  let dealAccept = null;
  let dealDecline = null;
  const unreadButtons = [];
  const buttonLabels = {};
  const barLive = turnOn !== false;
  for (const b of p.buttons) {
    const r = get(`button:${b.id}`)?.text;
    let label = null;
    if (r && !r.empty) {
      if (b.fixedLabel) label = b.fixedLabel;
      else if (r.unknown === 0) label = normalizeLabel(r.text);
      else unreadButtons.push(`${b.id}: "${r.text}"`);
    }
    buttonLabels[b.id] = label;
    if (!label) continue;
    const box = px(b.rect, win);
    const btn = { label, x: box.x, y: box.y, w: box.w, h: box.h, disabled: false };
    if (OPEN_RE.test(label)) openButton = btn;
    else if (SIT_BACK_RE.test(label)) sitBackButton = btn;
    else if (DEAL_ACCEPT_RE.test(label)) dealAccept = btn;
    else if (DEAL_DECLINE_RE.test(label)) dealDecline = btn;
    else if (PRESET_RE.test(label) && !ACTION_RE.test(label)) {
      if (barLive) presets.push(btn);
    } else if (ACTION_RE.test(label)) {
      if (barLive) buttons.push(btn);
    }
  }
  const canSize = buttons.some((b) => RAISE_RE.test(b.label));
  const betInput = p.betInput && barLive && canSize ? { label: "", ...px(p.betInput, win), disabled: false, min: null, max: null } : null;
  let smallBlind = null;
  let bigBlind = null;
  if (p.amountsInBB) {
    smallBlind = 0.5;
    bigBlind = 1;
  } else if (p.stake && p.stake.bigBlind > 0) {
    smallBlind = p.stake.smallBlind;
    bigBlind = p.stake.bigBlind;
  } else {
    const br = get("blinds")?.text;
    const blinds = br ? parseBlinds(br) : null;
    if (blinds) {
      smallBlind = blinds.smallBlind;
      bigBlind = blinds.bigBlind;
    }
  }
  const potR = get("pot")?.text;
  let pot = potR && !potR.empty ? parseAmount(potR) : null;
  if (pot !== null && p.potIncludesBets === false) {
    pot += seats.reduce((a, s) => a + (s.bet ?? 0), 0);
  }
  const raw = {
    ok: true,
    url: `vision://${p.name}`,
    tableId: `vision:${p.id}`,
    seatCount: seats.length,
    seats,
    board,
    pot,
    pots: [],
    smallBlind,
    bigBlind,
    ante: p.stake?.ante ? p.stake.ante : null,
    buttons,
    presets,
    betInput,
    openButton,
    sitBackButton,
    sitOutRequested: false,
    dealAccept,
    dealDecline,
    confirmFold: null,
    dealerPoint: null,
    dealerCandidates: [],
    betCandidates: [],
    heroIndex: p.heroSeat,
    tables: { total: 1, visible: 1 },
    at: input.at
  };
  return { raw, notes: { unreadButtons, buttonLabels, turn: turnOn } };
}
function findButton(labels, re) {
  for (const [id, label] of Object.entries(labels)) if (label && re.test(label)) return id;
  return null;
}

// shared/vision/reader.ts
var RegionReader = class {
  constructor() {
    __publicField(this, "cache", /* @__PURE__ */ new Map());
  }
  invalidate() {
    this.cache.clear();
  }
  read(ref, bmp, books, polarity = "auto") {
    const hash = quickHash(bmp);
    const hit = this.cache.get(ref.id);
    if (hit && hit.hash === hash) return hit.reading;
    const reading = readRegion(ref, bmp, books, polarity);
    this.cache.set(ref.id, { hash, reading });
    return reading;
  }
};
function readRegion(ref, bmp, books, polarity = "auto") {
  const seg = segment(bmp, polarity);
  switch (ref.kind) {
    case "text":
    case "button":
      return { text: readText(seg, books.glyphs), blank: seg.empty };
    case "card":
      return { match: books.patterns.classify(ref.group, "card", patternVector(bmp, "card")), blank: seg.empty };
    case "flag":
      return { match: books.patterns.classify(ref.group, "flag", patternVector(bmp, "flag")), blank: seg.empty };
    default:
      return { blank: seg.empty };
  }
}

// shared/vision/autodetect.ts
var ACTION_WORD = /^(fold|check|call|raise|bet|all-?in|allin|shove)$/i;
var PRESET_WORD = /^(min|max|pot|½|1\/2|1\/3|2\/3|3\/4|\d{1,3}%|\d(\.\d)?x|\d(\.\d)?bb)$/i;
var MONEY_WORD = /^[$€£¥₹]?\s?\d[\d.,]*\s?([kKmM]|bb|BB)?$/;
var MONEY_LOOSE = /^[$€£¥₹]\s?\d[\w.,]*$/;
var isMoney = (t) => (MONEY_WORD.test(t) || MONEY_LOOSE.test(t)) && /\d/.test(t);
var POT_WORD = /^(total\s*)?pot:?$/i;
var DEALER_WORD = /^(d|dealer)$/i;
var EMPTY_SEAT_WORD = /^(empty|sit|open|seat|vacant|reserved|join)$/i;
var HERO_WORDS = /^(you|me|hero)$/i;
function clean(t) {
  return t.replace(/^[^\p{L}\p{N}$€£¥₹½]+|[^\p{L}\p{N}%½]+$/gu, "");
}
function area(r) {
  return Math.max(0, r.w) * Math.max(0, r.h);
}
function intersect(a, b) {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return x1 > x0 && y1 > y0 ? (x1 - x0) * (y1 - y0) : 0;
}
function union(a, b) {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
function centre(r) {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}
function mergeWords(passes) {
  const out = [];
  for (const pass of passes) {
    for (const w of pass) {
      if (!w.text.trim() || w.w <= 0 || w.h <= 0) continue;
      const clash = out.some((o) => {
        if (intersect(o, w) > 0.3 * Math.min(area(o), area(w))) return true;
        const h = Math.max(o.h, w.h);
        const sameLine = Math.abs(centre(o).y - centre(w).y) < h * 1.1 && Math.min(o.h, w.h) > h * 0.6;
        const cols = Math.min(o.x + o.w, w.x + w.w) - Math.max(o.x, w.x);
        if (sameLine && cols > Math.min(o.w, w.w) * 0.5) return true;
        const same = o.text.trim().toLowerCase() === w.text.trim().toLowerCase();
        return same && sameLine && Math.abs(centre(o).x - centre(w).x) < Math.max(o.w, w.w);
      });
      if (!clash) out.push({ ...w, text: w.text.trim() });
    }
  }
  return out;
}
function registerTile(tile, anchor) {
  const norm = (t) => t.toLowerCase().replace(/\s+/g, "");
  const offs = [];
  for (const w of tile) {
    const t = norm(w.text);
    if (t.length < 2) continue;
    const c = centre(w);
    const near = anchor.filter((a) => norm(a.text) === t).map((a) => {
      const ca = centre(a);
      return { dx: ca.x - c.x, dy: ca.y - c.y, d: Math.hypot(ca.x - c.x, ca.y - c.y) };
    }).filter((m) => m.d <= Math.max(150, w.h * 8)).sort((a, b) => a.d - b.d);
    const best = near.length && (near.length === 1 || near[1].d - near[0].d > w.h * 2) ? near[0] : null;
    if (best) offs.push({ dx: best.dx, dy: best.dy, h: w.h });
  }
  if (!offs.length) return tile;
  const med = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
  const dx = med(offs.map((o) => o.dx));
  const dy = med(offs.map((o) => o.dy));
  const h = med(offs.map((o) => o.h));
  const agree = offs.filter((o) => Math.hypot(o.dx - dx, o.dy - dy) < Math.max(4, h * 0.6)).length;
  if (offs.length >= 2 && agree * 2 < offs.length) return [];
  return tile.map((w) => ({ ...w, x: w.x + dx, y: w.y + dy }));
}
var VERBS = ["fold", "check", "call", "raise", "bet", "allin"];
function isSubsequence(a, b) {
  let i = 0;
  for (const ch of b) if (i < a.length && a[i] === ch) i++;
  return i === a.length;
}
function joinFragments(words) {
  const out = [...words].sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 0; i < out.length; i++) {
    for (let j = 0; j < out.length; j++) {
      if (i === j) continue;
      const a = out[i];
      const b = out[j];
      if (!a || !b) continue;
      const h = Math.max(a.h, b.h);
      const gap = b.x - (a.x + a.w);
      if (Math.abs(centre(a).y - centre(b).y) > h * 0.5 || gap < -2 || gap > h * 2) continue;
      const joined = (clean(a.text) + clean(b.text)).toLowerCase();
      if (joined.length < 3 || /\d/.test(joined)) continue;
      const verb = VERBS.find((v) => v === joined || v[0] === joined[0] && v.length - joined.length <= 2 && isSubsequence(joined, v));
      if (!verb) continue;
      out[i] = { text: verb, ...unionRect(a, b) };
      out.splice(j, 1);
      if (j < i) i--;
      j = -1;
    }
  }
  return out;
}
function unionRect(a, b) {
  return union(a, b);
}
function followingNumber(words, w) {
  let best = null;
  for (const o of words) {
    if (o === w || !isMoney(clean(o.text))) continue;
    const sameLine = Math.abs(centre(o).y - centre(w).y) < w.h * 0.6;
    const gap = o.x - (w.x + w.w);
    if (sameLine && gap >= -2 && gap < w.h * 1.5 && (!best || o.x < best.x)) best = o;
  }
  return best;
}
function ocrTiles(W, H, nx = 3, ny = 3, overlap = 0.15) {
  const tw = Math.ceil(W / nx * (1 + overlap * 2));
  const th = Math.ceil(H / ny * (1 + overlap * 2));
  const out = [];
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const x = Math.max(0, Math.min(W - tw, Math.round(ix * W / nx - (tw - W / nx) / 2)));
      const y = Math.max(0, Math.min(H - th, Math.round(iy * H / ny - (th - H / ny) / 2)));
      out.push({ x, y, w: Math.min(tw, W - x), h: Math.min(th, H - y) });
    }
  }
  return out;
}
function px2(b, x, y) {
  const p = (y * b.w + x) * 4;
  return [b.data[p + 2], b.data[p + 1], b.data[p]];
}
function colourDist(a, c) {
  return Math.max(Math.abs(a[0] - c[0]), Math.abs(a[1] - c[1]), Math.abs(a[2] - c[2]));
}
function feltColour(b) {
  const counts = /* @__PURE__ */ new Map();
  const step = Math.max(1, Math.floor(Math.sqrt(b.w * b.h / 4e4)));
  for (let y = 0; y < b.h; y += step) {
    for (let x = 0; x < b.w; x += step) {
      const [r, g, bl] = px2(b, x, y);
      const key = r >> 4 << 8 | g >> 4 << 4 | bl >> 4;
      const c = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      c.n++;
      c.r += r;
      c.g += g;
      c.b += bl;
      counts.set(key, c);
    }
  }
  let best = { n: 0, r: 0, g: 0, b: 0 };
  for (const c of counts.values()) if (c.n > best.n) best = c;
  return best.n ? [best.r / best.n, best.g / best.n, best.b / best.n] : [0, 0, 0];
}
function growToPanel(b, r, capX, capY) {
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(b.w - 1, Math.ceil(r.x + r.w));
  const y1 = Math.min(b.h - 1, Math.ceil(r.y + r.h));
  if (x1 <= x0 || y1 <= y0) return r;
  const SKIP = 2;
  const STEP_LIMIT = 16;
  const colDiff = (xa, xb, ya, yb) => {
    let s = 0;
    for (let y = ya; y <= yb; y++) s += colourDist(px2(b, xa, y), px2(b, xb, y));
    return s / Math.max(1, yb - ya + 1);
  };
  const rowDiff = (ya, yb, xa, xb) => {
    let s = 0;
    for (let x = xa; x <= xb; x++) s += colourDist(px2(b, x, ya), px2(b, x, yb));
    return s / Math.max(1, xb - xa + 1);
  };
  const grow = (horizontal, edge, dir, cap, lo, hi) => {
    const limit = horizontal ? b.w : b.h;
    let prev = edge + dir * SKIP;
    if (prev < 0 || prev >= limit) return { at: Math.max(0, Math.min(limit - 1, edge)), capped: false };
    for (let k = 1; k <= cap; k++) {
      const next = prev + dir;
      if (next < 0 || next >= limit) return { at: prev, capped: false };
      const d = horizontal ? colDiff(next, prev, lo, hi) : rowDiff(next, prev, lo, hi);
      if (d > STEP_LIMIT) return { at: prev, capped: false };
      prev = next;
    }
    return { at: prev, capped: true };
  };
  const left = grow(true, x0, -1, capX, y0, y1);
  const right = grow(true, x1, 1, capX, y0, y1);
  const top = grow(false, y0, -1, capY, left.at, right.at);
  const bottom = grow(false, y1, 1, capY, left.at, right.at);
  let gx0 = left.at;
  let gx1 = right.at;
  let gy0 = top.at;
  let gy1 = bottom.at;
  if (left.capped && right.capped) {
    gx0 = Math.max(0, x0 - Math.round(r.w * 0.6));
    gx1 = Math.min(b.w - 1, x1 + Math.round(r.w * 0.6));
  }
  if (top.capped && bottom.capped) {
    gy0 = Math.max(0, y0 - Math.round(r.h * 0.3));
    gy1 = Math.min(b.h - 1, y1 + Math.round(r.h * 0.3));
  }
  if (gx1 - gx0 > r.w + 4) {
    gx0++;
    gx1--;
  }
  if (gy1 - gy0 > r.h + 4) {
    gy0++;
    gy1--;
  }
  return { x: gx0, y: gy0, w: gx1 - gx0 + 1, h: gy1 - gy0 + 1 };
}
function brightBlobs(b, minPx) {
  const s = 2;
  const W = Math.floor(b.w / s);
  const H = Math.floor(b.h / s);
  const lum = luminance(b);
  const on = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sx = x * s;
      const sy = y * s;
      const i = sy * b.w + sx;
      const [r, g, bl] = px2(b, sx, sy);
      const sat = Math.max(r, g, bl) - Math.min(r, g, bl);
      if (lum[i] >= 195 && sat <= 50) on[y * W + x] = 1;
    }
  }
  const seen = new Uint8Array(W * H);
  const out = [];
  const stack = [];
  for (let start = 0; start < on.length; start++) {
    if (!on[start] || seen[start]) continue;
    let minX = W;
    let minY = H;
    let maxX = 0;
    let maxY = 0;
    let n = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop();
      const x = i % W;
      const y = i / W | 0;
      n++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const j of nb) {
        if (j >= 0 && on[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (n * s * s >= minPx) out.push({ x: minX * s, y: minY * s, w: (maxX - minX + 1) * s, h: (maxY - minY + 1) * s, n: n * s * s });
  }
  return out;
}
function nonFeltShare(b, r, felt) {
  const x0 = Math.max(0, Math.round(r.x));
  const y0 = Math.max(0, Math.round(r.y));
  const x1 = Math.min(b.w, Math.round(r.x + r.w));
  const y1 = Math.min(b.h, Math.round(r.y + r.h));
  let n = 0;
  let off = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      n++;
      if (colourDist(px2(b, x, y), felt) > 60) off++;
    }
  }
  return n ? off / n : 0;
}
function nonFeltBox(b, win, felt, exclude) {
  const x0 = Math.max(0, Math.round(win.x));
  const y0 = Math.max(0, Math.round(win.y));
  const x1 = Math.min(b.w, Math.round(win.x + win.w));
  const y1 = Math.min(b.h, Math.round(win.y + win.h));
  if (x1 - x0 < 4 || y1 - y0 < 4) return null;
  const cols = new Array(x1 - x0).fill(0);
  const rows = new Array(y1 - y0).fill(0);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (exclude.some((e) => x >= e.x && x < e.x + e.w && y >= e.y && y < e.y + e.h)) continue;
      if (colourDist(px2(b, x, y), felt) > 60) {
        cols[x - x0]++;
        rows[y - y0]++;
      }
    }
  }
  const run = (v, need) => {
    let best = null;
    let s = -1;
    for (let i = 0; i <= v.length; i++) {
      const ok = i < v.length && v[i] >= need;
      if (ok && s < 0) s = i;
      if (!ok && s >= 0) {
        if (!best || i - s > best[1] - best[0]) best = [s, i];
        s = -1;
      }
    }
    return best;
  };
  const cx = run(cols, Math.max(3, (y1 - y0) * 0.35));
  const cy = run(rows, Math.max(3, (x1 - x0) * 0.25));
  if (!cx || !cy) return null;
  return { x: x0 + cx[0], y: y0 + cy[0], w: cx[1] - cx[0], h: cy[1] - cy[0] };
}
function detectLayout(input) {
  const { bitmap: bmp } = input;
  const W = bmp.w;
  const H = bmp.h;
  const visible = input.words.filter((w) => w.w > 0 && w.h > 0 && w.x + w.w > 0 && w.y + w.h > 0 && w.x < W && w.y < H);
  const moneyH = visible.filter((w) => isMoney(clean(w.text))).map((w) => w.h).sort((a, b) => a - b);
  const textRef = moneyH.length ? moneyH[moneyH.length >> 1] : H * 0.02;
  const allBlobs = brightBlobs(bmp, Math.max(150, textRef * textRef * 2));
  const inCard = (w) => allBlobs.some((bl) => bl.h > textRef * 2.5 && bl.w / bl.h >= 0.45 && bl.w / bl.h <= 1.9 && intersect(bl, w) > 0.6 * area(w) && w.h < bl.h * 0.35);
  const words = joinFragments(visible.filter((w) => !inCard(w)));
  const notes = [];
  const guessed = [];
  const flags = [];
  const used = /* @__PURE__ */ new Set();
  const felt = feltColour(bmp);
  const verbs = words.filter((w) => ACTION_WORD.test(clean(w.text)));
  const rows = [];
  for (const v of verbs.sort((a, b) => a.y - b.y)) {
    const row = rows.find((r) => Math.abs(centre(r[0]).y - centre(v).y) < Math.max(r[0].h, v.h) * 0.8);
    if (row) row.push(v);
    else rows.push([v]);
  }
  const distinct = (r) => new Set(r.map((w) => clean(w.text).toLowerCase())).size;
  const bar = rows.filter((r) => distinct(r) >= 2).sort((a, b) => centre(b[0]).y - centre(a[0]).y)[0] ?? null;
  const buttons = [];
  const buttonPx = [];
  if (bar) {
    const barH = Math.max(...bar.map((w) => w.h));
    const barY = Math.min(...bar.map((w) => w.y));
    const presets = words.filter(
      (w) => PRESET_WORD.test(clean(w.text)) && w.y > barY - barH * 5 && w.y < barY + barH * 2 && !bar.includes(w)
    );
    const taken = /* @__PURE__ */ new Set();
    for (const w of [...bar.sort((a, b) => a.x - b.x), ...presets.sort((a, b) => a.y - b.y || a.x - b.x)]) {
      let box = { x: w.x, y: w.y, w: w.w, h: w.h };
      const amount = followingNumber(words, w);
      if (amount) {
        box = union(box, amount);
        used.add(amount);
      }
      const grown = growToPanel(bmp, box, Math.round(Math.max(box.w * 1.2, box.h * 3)), Math.round(box.h * 1.6));
      if (buttonPx.some((b) => intersect(b, grown) > 0.4 * area(grown))) continue;
      used.add(w);
      let id = clean(w.text).toLowerCase().replace(/[^a-z0-9]+/g, "-") || `b${buttons.length + 1}`;
      while (taken.has(id)) id = `${id}-2`;
      taken.add(id);
      buttonPx.push(grown);
      buttons.push({ id, rect: frac(grown, W, H) });
    }
    notes.push(`Action buttons: ${buttons.map((b) => b.id).join(", ")}.`);
  } else {
    notes.push("No action buttons found \u2014 take the screenshot while it is your turn (Fold / Check / Call / Raise showing).");
  }
  const barTop = buttonPx.length ? Math.min(...buttonPx.map((b) => b.y)) : H;
  const inBar = (w) => buttonPx.some((b) => intersect(b, w) > 0.5 * area(w));
  const money = words.filter((w) => !used.has(w) && !inBar(w) && isMoney(clean(w.text)));
  let potPx = null;
  const potWord = words.find((w) => POT_WORD.test(clean(w.text)) && !inBar(w));
  if (potWord) {
    const next = followingNumber(words, potWord) ?? money.filter((m) => m.y > potWord.y && m.y < potWord.y + potWord.h * 2.5 && Math.abs(centre(m).x - centre(potWord).x) < potWord.w * 2).sort((a, b) => a.y - b.y)[0] ?? null;
    if (next) {
      potPx = union(potWord, next);
      used.add(next);
    } else potPx = { ...potWord };
    used.add(potWord);
  } else {
    const central = money.filter((m) => {
      const c = centre(m);
      return c.x > W * 0.2 && c.x < W * 0.8 && c.y > H * 0.08 && c.y < Math.min(barTop, H * 0.7);
    });
    const tallest = central.sort((a, b) => b.h - a.h)[0];
    const others = money.filter((m) => m !== tallest).map((m) => m.h).sort((a, b) => a - b);
    const typical = others.length ? others[others.length >> 1] : 0;
    if (tallest && (others.length === 0 || tallest.h >= typical * 1.25)) {
      potPx = { ...tallest };
      used.add(tallest);
    }
  }
  if (potPx) {
    const padX = Math.max(potPx.h * 1.5, potPx.w * 0.6);
    potPx = { x: Math.max(0, potPx.x - padX), y: Math.max(0, potPx.y - potPx.h * 0.2), w: Math.min(W, potPx.w + padX * 2), h: potPx.h * 1.4 };
    potPx.w = Math.min(potPx.w, W - potPx.x);
    notes.push("Pot found.");
  } else {
    notes.push("No pot found \u2014 draw the pot box by hand (it is usually only printed once there is a bet).");
  }
  const textWords = words.filter((w) => !used.has(w) && !inBar(w) && !isMoney(clean(w.text)) && !DEALER_WORD.test(clean(w.text)));
  const partnerOf = (m) => {
    let best = null;
    let bestD = Infinity;
    for (const t2 of textWords) {
      const dx = Math.abs(centre(t2).x - centre(m).x);
      const dy = Math.abs(centre(t2).y - centre(m).y);
      if (dx > Math.max(m.w, t2.w) * 0.9 || dy > Math.max(m.h, t2.h) * 2.6 || dy < Math.min(m.h, t2.h) * 0.5) continue;
      if (dy + dx * 0.5 < bestD) {
        bestD = dy + dx * 0.5;
        best = t2;
      }
    }
    return best;
  };
  const loose = money.filter((m) => !used.has(m) && centre(m).y < barTop);
  const hs = loose.map((m) => m.h).sort((a, b) => a - b);
  const typicalH = hs.length ? hs[hs.length >> 1] : 0;
  const candidates = loose.filter((m) => m.h <= typicalH * 1.6 && m.h >= typicalH * 0.6);
  let stackWords = candidates.filter((m) => partnerOf(m));
  if (stackWords.length < 2) stackWords = candidates;
  const seatsFound = [];
  for (const m of stackWords) {
    if (seatsFound.some((s) => intersect(s.stack, m) > 0.3 * area(m))) continue;
    const name = partnerOf(m);
    const grown = growToPanel(bmp, m, Math.round(Math.max(m.w * 0.9, m.h * 2.5)), Math.round(m.h * 0.5));
    const minW = m.w + m.h * 1.8;
    const stack = grown.w >= minW ? grown : { x: Math.max(0, centre(m).x - minW / 2), y: grown.y, w: Math.min(minW, W), h: grown.h };
    const hero = !!name && (HERO_WORDS.test(clean(name.text)) || !!input.heroName && clean(name.text).toLowerCase() === input.heroName.toLowerCase());
    seatsFound.push({ stack, stackWord: m, name, hero, empty: false });
    used.add(m);
  }
  for (const w of words) {
    if (used.has(w) || inBar(w) || !EMPTY_SEAT_WORD.test(clean(w.text))) continue;
    if (seatsFound.some((s) => Math.hypot(centre(s.stack).x - centre(w).x, centre(s.stack).y - centre(w).y) < w.h * 3)) continue;
    const g = growToPanel(bmp, w, Math.round(w.w), Math.round(w.h * 0.5));
    seatsFound.push({ stack: g, stackWord: w, name: null, hero: false, empty: true });
  }
  const bets = /* @__PURE__ */ new Map();
  for (const m of money) {
    if (used.has(m) || centre(m).y >= barTop) continue;
    let bestSeat = -1;
    let bestD = Infinity;
    seatsFound.forEach((s, i) => {
      const d = Math.hypot(centre(s.stack).x - centre(m).x, centre(s.stack).y - centre(m).y);
      if (d < bestD) {
        bestD = d;
        bestSeat = i;
      }
    });
    const mid = potPx ? centre(potPx) : { x: W / 2, y: H / 2 };
    const seatC = bestSeat >= 0 ? centre(seatsFound[bestSeat].stack) : mid;
    const towardMiddle = Math.hypot(centre(m).x - mid.x, centre(m).y - mid.y) < Math.hypot(seatC.x - mid.x, seatC.y - mid.y);
    const stackH = bestSeat >= 0 ? seatsFound[bestSeat].stackWord.h : m.h;
    if (bestSeat >= 0 && bestD < Math.max(W, H) * 0.28 && towardMiddle && m.h <= stackH * 1.6 && !bets.has(bestSeat)) {
      const padX = Math.max(m.h * 1.5, m.w * 0.5);
      bets.set(bestSeat, { x: Math.max(0, m.x - padX), y: Math.max(0, m.y - m.h * 0.2), w: m.w + padX * 2, h: m.h * 1.4 });
      used.add(m);
    }
  }
  const ref = seatsFound.length ? seatsFound.map((s) => s.stack.h).sort((a, b) => a - b)[seatsFound.length >> 1] : H * 0.03;
  const blobs = allBlobs.filter((bl) => {
    if (bl.h < ref * 1.6 || bl.h > H * 0.4) return false;
    if (bl.n / area(bl) < 0.35) return false;
    const aspect = bl.w / bl.h;
    if (aspect < 0.45 || aspect > 1.9) return false;
    return !words.some((w) => intersect(w, bl) > 0.5 * area(w) && w.h > bl.h * 0.3);
  });
  let heroIdx = seatsFound.findIndex((s) => s.hero);
  if (heroIdx < 0 && seatsFound.length) {
    let best = Infinity;
    seatsFound.forEach((s, i) => {
      const c = centre(s.stack);
      const d = Math.abs(c.x - W / 2) / W + (1 - c.y / H) * 1.5;
      if (d < best) {
        best = d;
        heroIdx = i;
      }
    });
    if (heroIdx >= 0) notes.push("Your seat was taken to be the one at the bottom middle \u2014 check it.");
  }
  const heroStack = heroIdx >= 0 ? seatsFound[heroIdx].stack : null;
  const singles = blobs.filter((bl) => bl.w / bl.h <= 0.9);
  const cardH = singles.length ? singles.map((s) => s.h).sort((a, b) => a - b)[singles.length >> 1] : 0;
  const nearHero = (bl) => !!heroStack && Math.abs(centre(bl).x - centre(heroStack).x) < Math.max(heroStack.w, bl.w) * 1.2 && bl.y + bl.h > heroStack.y - Math.max(bl.h, ref) * 0.8 && bl.y < heroStack.y + heroStack.h;
  const heroBlobs = blobs.filter(nearHero).sort((a, b) => a.x - b.x);
  const heroCards = [];
  if (heroBlobs.length >= 2) heroCards.push(heroBlobs[0], heroBlobs[1]);
  else if (heroBlobs.length === 1) {
    const bl = heroBlobs[0];
    if (bl.w / bl.h > 0.95) {
      heroCards.push({ x: bl.x, y: bl.y, w: bl.w / 2, h: bl.h }, { x: bl.x + bl.w / 2, y: bl.y, w: bl.w / 2, h: bl.h });
    }
  }
  if (heroCards.length === 2) notes.push("Your two cards found.");
  else notes.push("Your hole cards were not found \u2014 take the screenshot while you hold cards.");
  const boardBlobs = blobs.filter((bl) => !heroBlobs.includes(bl) && bl.w / bl.h <= 0.9 && (!cardH || Math.abs(bl.h - cardH) < cardH * 0.25)).sort((a, b) => a.x - b.x);
  let boardRun = [];
  for (const bl of boardBlobs) {
    const run = boardBlobs.filter((o) => Math.abs(centre(o).y - centre(bl).y) < bl.h * 0.25 && Math.abs(o.h - bl.h) < bl.h * 0.15);
    if (run.length > boardRun.length) boardRun = run;
  }
  const board = [];
  if (boardRun.length >= 3) {
    boardRun.sort((a, b) => a.x - b.x);
    const steps = boardRun.slice(1).map((bl, i) => bl.x - boardRun[i].x).sort((a, b) => a - b);
    const step = steps[steps.length >> 1];
    const w = Math.round(boardRun.map((b) => b.w).sort((a, b) => a - b)[boardRun.length >> 1]);
    const h = Math.round(boardRun.map((b) => b.h).sort((a, b) => a - b)[boardRun.length >> 1]);
    const y = Math.round(boardRun.map((b) => b.y).sort((a, b) => a - b)[boardRun.length >> 1]);
    for (let k = 0; k < 5; k++) board.push({ x: Math.round(boardRun[0].x + k * step), y, w, h });
    for (let k = boardRun.length; k < 5; k++) guessed.push(`board${k + 1}`);
    notes.push(boardRun.length === 5 ? "Board found." : `Board found from ${boardRun.length} cards; the other slots are spaced out from those.`);
  } else {
    notes.push("No board on the screenshot \u2014 run detection again after a flop to place the board.");
  }
  const cx = board.length ? centre(union(board[0], board[4])).x : potPx ? centre(potPx).x : W / 2;
  const cy = board.length ? centre(board[0]).y : potPx ? centre(potPx).y + H * 0.1 : H / 2;
  const angle = (s) => {
    const c = centre(s.stack);
    return Math.atan2(c.y - cy, c.x - cx);
  };
  const heroSeat = heroIdx >= 0 ? seatsFound[heroIdx] : null;
  const ordered = [...seatsFound].sort((a, b) => {
    const base = heroSeat ? angle(heroSeat) : Math.PI / 2;
    const norm = (t2) => (t2 - base + Math.PI * 4) % (Math.PI * 2);
    return norm(angle(a)) - norm(angle(b));
  });
  const dWords = words.filter((w) => DEALER_WORD.test(clean(w.text)) && !inBar(w));
  let dealerPx = null;
  let dealerSeat = -1;
  for (const d of dWords) {
    ordered.forEach((s, i) => {
      const dist = Math.hypot(centre(s.stack).x - centre(d).x, centre(s.stack).y - centre(d).y);
      const reach = Math.max(s.stack.w * 1.6, s.stack.h * 6);
      if (dist < reach && (dealerSeat < 0 || dist < Math.hypot(centre(ordered[dealerSeat].stack).x - centre(d).x, centre(ordered[dealerSeat].stack).y - centre(d).y))) {
        dealerSeat = i;
        const size = Math.max(d.w, d.h) * 2.2;
        dealerPx = { x: centre(d).x - size / 2, y: centre(d).y - size / 2, w: size, h: size };
      }
    });
  }
  const seats = ordered.map(() => ({}));
  const seatIndex = /* @__PURE__ */ new Map();
  ordered.forEach((s, i) => seatIndex.set(s, i));
  ordered.forEach((s, i) => {
    seats[i].stack = frac(s.stack, W, H);
    const orig = seatsFound.indexOf(s);
    const bet = bets.get(orig);
    if (bet) seats[i].bet = frac(bet, W, H);
  });
  if (dealerPx && dealerSeat >= 0) {
    const dp = dealerPx;
    const ref0 = centre(ordered[dealerSeat].stack);
    const off = { x: centre(dp).x - ref0.x, y: centre(dp).y - ref0.y };
    const refSide = Math.sign(ref0.x - cx) || 1;
    const refHalf = Math.sign(ref0.y - cy) || 1;
    ordered.forEach((s, i) => {
      const c = centre(s.stack);
      let box;
      if (i === dealerSeat) box = dp;
      else {
        const side = Math.sign(c.x - cx) || 1;
        const half = Math.sign(c.y - cy) || 1;
        const nearMiddle = Math.abs(c.x - cx) < W * 0.08;
        const ox = nearMiddle ? off.x : off.x * (side === refSide ? 1 : -1);
        const oy = Math.abs(off.y) > dp.h ? off.y * (half === refHalf ? 1 : -1) : off.y;
        box = { x: c.x + ox - dp.w / 2, y: c.y + oy - dp.h / 2, w: dp.w, h: dp.h };
        guessed.push(`seat${i + 1}.dealer`);
      }
      box = clampPx(box, W, H);
      if (box.w > 2 && box.h > 2) {
        seats[i].dealer = frac(box, W, H);
        flags.push({ regionId: `seat${i + 1}.dealer`, label: i === dealerSeat ? "on" : "off" });
      }
    });
    notes.push("Dealer chip found; the other seats\u2019 chip spots are estimated until the button reaches them.");
  } else {
    notes.push("No dealer chip found \u2014 positions need it. Draw one seat\u2019s dealer box by hand, or run detection again on another hand.");
  }
  const cardBack = cardH || ref * 4;
  ordered.forEach((s, i) => {
    if (s === heroSeat || s.empty) return;
    const st = s.stack;
    const searchWin = {
      x: centre(st).x - Math.max(st.w, cardBack) * 1.1,
      y: st.y - cardBack * 1.4,
      w: Math.max(st.w, cardBack) * 2.2,
      h: cardBack * 1.4 + st.h * 0.5
    };
    const exclude = [st, ...s.name ? [growToPanel(bmp, s.name, 4, 4)] : [], ...buttonPx];
    const box = nonFeltBox(bmp, searchWin, felt, exclude);
    if (!box || box.h < ref * 1.2) return;
    const inner = clampPx({ x: box.x + box.w * 0.2, y: box.y + box.h * 0.15, w: box.w * 0.6, h: box.h * 0.5 }, W, H);
    seats[i].cards = frac(inner, W, H);
    flags.push({ regionId: `seat${i + 1}.cards`, label: nonFeltShare(bmp, inner, felt) > 0.5 ? "on" : "off" });
  });
  const withCards = ordered.map((s, i) => ({ s, i, c: seats[i].cards })).filter((x) => !!x.c && !guessed.includes(`seat${x.i + 1}.cards`));
  if (withCards.length) {
    const r0 = withCards[0];
    const rc = { x: r0.c.x * W, y: r0.c.y * H, w: r0.c.w * W, h: r0.c.h * H };
    const st0 = centre(r0.s.stack);
    const off = { x: rc.x + rc.w / 2 - st0.x, y: rc.y + rc.h / 2 - st0.y };
    const refSide = Math.sign(st0.x - cx) || 1;
    ordered.forEach((s, i) => {
      if (s === heroSeat || s.empty || seats[i].cards) return;
      const c = centre(s.stack);
      const side = Math.sign(c.x - cx) || 1;
      const nearMiddle = Math.abs(c.x - cx) < W * 0.08 || Math.abs(off.x) < rc.w * 0.25;
      const ox = nearMiddle ? off.x : off.x * (side === refSide ? 1 : -1);
      const box = clampPx({ x: c.x + ox - rc.w / 2, y: c.y + off.y - rc.h / 2, w: rc.w, h: rc.h }, W, H);
      if (box.w <= 2 || box.h <= 2) return;
      seats[i].cards = frac(box, W, H);
      guessed.push(`seat${i + 1}.cards`);
      if (nonFeltShare(bmp, box, felt) < 0.35) flags.push({ regionId: `seat${i + 1}.cards`, label: "off" });
    });
  }
  let stake;
  const t = /([$€£]?\s?\d[\d.,]*)\s*\/\s*([$€£]?\s?\d[\d.,]*)/.exec(input.title ?? "");
  if (t) {
    const sb = Number(t[1].replace(/[^\d.]/g, ""));
    const bb = Number(t[2].replace(/[^\d.]/g, ""));
    if (sb > 0 && bb >= sb) {
      stake = { smallBlind: sb, bigBlind: bb, ante: 0 };
      notes.push(`Stakes ${sb}/${bb} read from the window title.`);
    }
  }
  const heroOrdered = heroSeat ? ordered.indexOf(heroSeat) : 0;
  notes.unshift(`${ordered.length} seat(s) found${heroSeat ? "" : " (none of them marked as yours)"}.`);
  return {
    layout: {
      seats,
      heroSeat: Math.max(0, heroOrdered),
      board: board.map((r) => frac(r, W, H)),
      heroCards: heroCards.map((r) => frac(r, W, H)),
      buttons,
      refSize: { w: W, h: H },
      ...potPx ? { pot: frac(potPx, W, H) } : {},
      ...stake ? { stake } : {}
    },
    guessed,
    flags,
    notes,
    debug: { buttons: buttonPx, stacks: ordered.map((s) => s.stack), pot: potPx, cards: [...heroCards, ...board], dealer: dealerPx }
  };
}
function clampPx(r, W, H) {
  const x = Math.max(0, Math.min(W - 1, r.x));
  const y = Math.max(0, Math.min(H - 1, r.y));
  return { x, y, w: Math.max(0, Math.min(W - x, r.w - (x - r.x))), h: Math.max(0, Math.min(H - y, r.h - (y - r.y))) };
}
function frac(r, W, H) {
  const c = clampPx(r, W, H);
  const round = (v) => Math.round(v * 1e4) / 1e4;
  return { x: round(c.x / W), y: round(c.y / H), w: round(c.w / W), h: round(c.h / H) };
}
function layoutShift(p, L) {
  const pairs = [];
  for (const [oi, ni] of matchSeats(p.seats, L.seats, 0.1)) pairs.push([p.seats[oi].stack, L.seats[ni].stack]);
  if (pairs.length < 2) return null;
  const centre2 = (r) => [r.x + r.w / 2, r.y + r.h / 2];
  const ds = pairs.map(([a, b]) => {
    const [ax, ay] = centre2(a);
    const [bx, by] = centre2(b);
    return [bx - ax, by - ay];
  });
  const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const dx = median(ds.map((d) => d[0]));
  const dy = median(ds.map((d) => d[1]));
  if (Math.abs(dx) < 6e-3 && Math.abs(dy) < 6e-3) return null;
  const agree = ds.filter((d) => Math.abs(d[0] - dx) < 0.01 && Math.abs(d[1] - dy) < 0.01).length;
  if (agree < 2 || agree * 3 < ds.length * 2) return null;
  return { dx, dy };
}
function matchSeats(old, fresh, tol, shift = { dx: 0, dy: 0 }) {
  const c = (r) => [r.x + r.w / 2, r.y + r.h / 2];
  const cand = [];
  old.forEach((o, oi) => {
    if (!o.stack) return;
    const [ox, oy] = c(o.stack);
    fresh.forEach((f, ni) => {
      if (!f.stack) return;
      const [fx, fy] = c(f.stack);
      const d = Math.hypot(fx - (ox + shift.dx), fy - (oy + shift.dy));
      if (d < tol) cand.push([oi, ni, d]);
    });
  });
  cand.sort((a, b) => a[2] - b[2]);
  const usedO = /* @__PURE__ */ new Set();
  const usedN = /* @__PURE__ */ new Set();
  const out = [];
  for (const [oi, ni] of cand) {
    if (usedO.has(oi) || usedN.has(ni)) continue;
    usedO.add(oi);
    usedN.add(ni);
    out.push([oi, ni]);
  }
  return out;
}
function alignSeats(p, d) {
  const L = d.layout;
  if (!L.seats.length || L.seats.length >= p.seats.length) return d;
  const shift = layoutShift(p, L) ?? { dx: 0, dy: 0 };
  const pairs = matchSeats(p.seats, L.seats, 0.05, shift);
  if (pairs.length !== L.seats.length) return d;
  const toOld = new Map(pairs.map(([oi, ni]) => [ni, oi]));
  const seats = p.seats.map(() => ({}));
  for (const [ni, oi] of toOld) seats[oi] = L.seats[ni];
  const remap = (id) => {
    const m = /^seat(\d+)\.(.+)$/.exec(id);
    if (!m) return id;
    const oi = toOld.get(Number(m[1]) - 1);
    return oi === void 0 ? null : `seat${oi + 1}.${m[2]}`;
  };
  const missing = p.seats.length - L.seats.length;
  return {
    ...d,
    layout: { ...L, seats, heroSeat: toOld.get(L.heroSeat) ?? p.heroSeat },
    guessed: d.guessed.map(remap).filter((x) => x !== null),
    flags: d.flags.flatMap((f) => {
      const id = remap(f.regionId);
      return id ? [{ ...f, regionId: id }] : [];
    }),
    notes: [...d.notes, `${missing} seat(s) not showing this time (folded or away) \u2014 kept from before.`]
  };
}
function shiftProfile(p, dx, dy) {
  const mv = (r) => r && {
    ...r,
    x: Math.max(0, Math.min(1 - r.w, Math.round((r.x + dx) * 1e4) / 1e4)),
    y: Math.max(0, Math.min(1 - r.h, Math.round((r.y + dy) * 1e4) / 1e4))
  };
  return {
    ...p,
    pot: mv(p.pot),
    blinds: mv(p.blinds),
    turn: mv(p.turn),
    betInput: mv(p.betInput),
    board: p.board.map((r) => mv(r)),
    heroCards: p.heroCards.map((r) => mv(r)),
    seats: p.seats.map((s) => ({ stack: mv(s.stack), bet: mv(s.bet), dealer: mv(s.dealer), cards: mv(s.cards), name: mv(s.name) })),
    buttons: p.buttons.map((b) => ({ ...b, rect: mv(b.rect) }))
  };
}
function applyDetection(p0, d) {
  const shift = layoutShift(p0, d.layout);
  const p = shift ? shiftProfile(p0, shift.dx, shift.dy) : p0;
  const oldGuess = new Set(p.guessed ?? []);
  const newGuess = new Set(d.guessed);
  const guessed = /* @__PURE__ */ new Set();
  const choose = (id, oldR, newR) => {
    if (!newR) {
      if (oldR && oldGuess.has(id)) guessed.add(id);
      return oldR;
    }
    if (oldR && newGuess.has(id) && !oldGuess.has(id)) return oldR;
    if (newGuess.has(id)) guessed.add(id);
    return newR;
  };
  const L = d.layout;
  const sameSeats = L.seats.length === 0 || p.seats.length === L.seats.length;
  const seatSource = L.seats.length ? L.seats : p.seats;
  const seats = seatSource.map((s, i) => {
    const old = sameSeats ? p.seats[i] : void 0;
    const fresh = L.seats.length ? s : void 0;
    const pick = (k) => choose(`seat${i + 1}.${k}`, old?.[k], fresh?.[k]);
    return { stack: pick("stack"), bet: pick("bet"), dealer: pick("dealer"), cards: pick("cards"), name: old?.name };
  });
  const board = [];
  for (let i = 0; i < 5; i++) {
    const r = choose(`board${i + 1}`, p.board[i], L.board.length === 5 ? L.board[i] : void 0);
    if (r) board.push(r);
  }
  return {
    ...p,
    refSize: L.refSize,
    seats,
    heroSeat: L.seats.length ? L.heroSeat : p.heroSeat,
    board,
    heroCards: L.heroCards.length === 2 ? L.heroCards : p.heroCards,
    buttons: L.buttons.length ? mergeButtons(p.buttons, L.buttons) : p.buttons,
    pot: L.pot ?? p.pot,
    stake: p.stake && p.stake.bigBlind > 0 ? p.stake : L.stake ?? p.stake ?? null,
    guessed: [...guessed]
  };
}
function mergeButtons(old, found) {
  const overlaps = (a, b) => intersect(a, b) > 0.3 * Math.min(area(a), area(b));
  const kept = old.filter((o) => !found.some((f) => overlaps(f.rect, o.rect)));
  const ids = new Set(kept.map((b) => b.id));
  const out = [...kept];
  for (const f of found) {
    let id = f.id;
    while (ids.has(id)) id = `${id}-2`;
    ids.add(id);
    out.push({ ...f, id });
  }
  return out;
}

// shared/vision/answers.ts
var AMOUNT_REGION = /^(pot|blinds|seat\d+\.(stack|bet))$/;
var AMOUNT_WORDS = /\b(pot|total|main|side|blinds?|stack|bb)\b:?/gi;
function plausible(ref, text) {
  let t = text.replace(/[—–−]/g, "-").replace(/[‘’]/g, "'").trim().replace(/^[-–—_|.·•\s]+|[-–—_|·•\s]+$/g, "");
  if (!t) return { ok: false, why: "nothing read" };
  if (AMOUNT_REGION.test(ref.id)) {
    const core = t.replace(AMOUNT_WORDS, "").replace(/\s+/g, "");
    if (!/\d/.test(core)) return { ok: false, why: `"${t}" has no digits` };
    if (!/^[$€£¥₹]?[\d.,/$€£¥₹]+([kKmM]|BB|bb)?$/.test(core)) return { ok: false, why: `"${t}" does not look like an amount` };
  } else if (ref.kind === "button") {
    if (!/^[A-Za-z½]/.test(t) && !PRESET_RE.test(t)) return { ok: false, why: `"${t}" does not look like a button label` };
  }
  return { ok: true, text: t };
}
function isSubsequence2(short, long) {
  let j = 0;
  for (let i = 0; i < long.length && j < short.length; i++) if (long[i] === short[j]) j++;
  return j === short.length;
}
function undoConfusions(t) {
  for (let i = 0; i < 8; i++) {
    const next = undoOnce(t);
    if (next === t) break;
    t = next;
  }
  return t;
}
function undoOnce(t) {
  return t.replace(/^[sS](?=[\dlIoO|])/, "$").replace(/(?<=[\d$€£,.])[oOQD]|[oOQD](?=[\d,.])/g, "0").replace(/(?<=[\d$€£,.])[lI|!]|[lI|!](?=[\d,.])/g, "1").replace(/(?<=,\d)m(?![\d])/g, "00").replace(/(?<=[\d,.])[oO]/g, "0");
}
export {
  AMOUNT_REGION,
  CARD_BACK,
  CARD_NONE,
  FLAG_OFF,
  FLAG_ON,
  GLYPH_ACCEPT,
  GLYPH_MARGIN,
  GlyphBook,
  IGNORE_CHAR,
  MIN_CONTRAST,
  PatternBook,
  RegionReader,
  alignSeats,
  applyDetection,
  assemble,
  binarize,
  blankProfile,
  brightBlobs,
  cardDistances,
  cornerIndex,
  crop,
  detectLayout,
  feltColour,
  findButton,
  findMarker,
  fingerprint,
  fingerprintDistance,
  growToPanel,
  isSubsequence2 as isSubsequence,
  joinFragments,
  layoutShift,
  luminance,
  matchSeats,
  mergeWords,
  normalizeCardLabel,
  normalizeLabel,
  ocrTiles,
  parseAmount,
  parseBlinds,
  patternVector,
  plausible,
  profileHints,
  profileProblems,
  quickHash,
  rankHint,
  readRegion,
  readText,
  regionsOf,
  registerTile,
  segment,
  shiftProfile,
  splitTo,
  teach,
  toScreen,
  undoConfusions,
  validateProfile
};
