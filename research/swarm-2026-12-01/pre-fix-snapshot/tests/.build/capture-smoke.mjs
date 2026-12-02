import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);
var __defProp = Object.defineProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// electron/system/screenCapture.ts
var screenCapture_exports = {};
__export(screenCapture_exports, {
  capture: () => capture,
  cropCapture: () => cropCapture,
  isAvailable: () => isAvailable,
  virtualScreenBounds: () => virtualScreenBounds
});

// electron/system/logger.ts
var listeners = /* @__PURE__ */ new Set();
var recent = [];
var CAP = 600;
function push(level, line) {
  const entry = { at: Date.now(), level, line };
  recent.push(entry);
  if (recent.length > CAP) recent.splice(0, recent.length - CAP);
  for (const l of listeners) {
    try {
      l(entry);
    } catch {
    }
  }
  const fn = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  fn(`[poker] ${line}`);
}
var logger = {
  info: (line) => push("info", line),
  warn: (line) => push("warn", line),
  error: (line) => push("error", line),
  subscribe: (cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  recent: () => [...recent],
  clear: () => {
    recent.length = 0;
  }
};

// electron/system/screenCapture.ts
var SRCCOPY = 13369376;
var CAPTUREBLT = 1073741824;
var DIB_RGB_COLORS = 0;
var BI_RGB = 0;
var SM_XVIRTUALSCREEN = 76;
var SM_YVIRTUALSCREEN = 77;
var SM_CXVIRTUALSCREEN = 78;
var SM_CYVIRTUALSCREEN = 79;
var native = null;
var loaded = false;
var virtualScreen = { x: 0, y: 0, w: 0, h: 0 };
function load() {
  if (loaded) return native;
  loaded = true;
  if (process.platform !== "win32") return null;
  try {
    const koffi = __require("koffi");
    const user32 = koffi.load("user32.dll");
    const gdi32 = koffi.load("gdi32.dll");
    native = {
      GetDC: user32.func("__stdcall", "GetDC", "void *", ["void *"]),
      ReleaseDC: user32.func("__stdcall", "ReleaseDC", "int", ["void *", "void *"]),
      CreateCompatibleDC: gdi32.func("__stdcall", "CreateCompatibleDC", "void *", ["void *"]),
      CreateCompatibleBitmap: gdi32.func("__stdcall", "CreateCompatibleBitmap", "void *", ["void *", "int", "int"]),
      SelectObject: gdi32.func("__stdcall", "SelectObject", "void *", ["void *", "void *"]),
      BitBlt: gdi32.func("__stdcall", "BitBlt", "int", ["void *", "int", "int", "int", "int", "void *", "int", "int", "uint"]),
      GetDIBits: gdi32.func("__stdcall", "GetDIBits", "int", ["void *", "void *", "uint", "uint", "void *", "void *", "uint"]),
      DeleteObject: gdi32.func("__stdcall", "DeleteObject", "int", ["void *"]),
      DeleteDC: gdi32.func("__stdcall", "DeleteDC", "int", ["void *"]),
      GetSystemMetrics: user32.func("__stdcall", "GetSystemMetrics", "int", ["int"])
    };
    virtualScreen = {
      x: native.GetSystemMetrics(SM_XVIRTUALSCREEN),
      y: native.GetSystemMetrics(SM_YVIRTUALSCREEN),
      w: native.GetSystemMetrics(SM_CXVIRTUALSCREEN),
      h: native.GetSystemMetrics(SM_CYVIRTUALSCREEN)
    };
  } catch (err) {
    logger.error(`[capture] failed to load gdi32/user32 via koffi: ${err.message}`);
    native = null;
  }
  return native;
}
function isAvailable() {
  return load() !== null;
}
function virtualScreenBounds() {
  load();
  return { ...virtualScreen };
}
function capture(region) {
  const g = load();
  if (!g) return null;
  const vs = virtualScreen;
  const rx = region ? Math.round(region.x) : vs.x;
  const ry = region ? Math.round(region.y) : vs.y;
  const rw = region ? Math.round(region.w) : vs.w;
  const rh = region ? Math.round(region.h) : vs.h;
  if (rw <= 0 || rh <= 0 || rw > 3e4 || rh > 3e4) {
    logger.warn(`[capture] bad region ${rw}x${rh}`);
    return null;
  }
  let screenDC = null;
  let memDC = null;
  let bmp = null;
  let oldObj = null;
  try {
    screenDC = g.GetDC(null);
    if (!screenDC) {
      logger.error("[capture] GetDC(NULL) failed");
      return null;
    }
    memDC = g.CreateCompatibleDC(screenDC);
    bmp = g.CreateCompatibleBitmap(screenDC, rw, rh);
    if (!memDC || !bmp) {
      logger.error("[capture] failed to create memory DC/bitmap");
      return null;
    }
    oldObj = g.SelectObject(memDC, bmp);
    if (!g.BitBlt(memDC, 0, 0, rw, rh, screenDC, rx, ry, SRCCOPY | CAPTUREBLT)) {
      logger.warn("[capture] BitBlt failed (capture may be blank)");
    }
    const bi = Buffer.alloc(40);
    bi.writeUInt32LE(40, 0);
    bi.writeInt32LE(rw, 4);
    bi.writeInt32LE(-rh, 8);
    bi.writeUInt16LE(1, 12);
    bi.writeUInt16LE(32, 14);
    bi.writeUInt32LE(BI_RGB, 16);
    const out = Buffer.alloc(rw * rh * 4);
    const lines = g.GetDIBits(memDC, bmp, 0, rh, out, bi, DIB_RGB_COLORS);
    if (lines === 0) {
      logger.warn("[capture] GetDIBits returned 0 lines");
      return null;
    }
    for (let i = 0; i < out.length; i += 4) {
      const b = out[i];
      out[i] = out[i + 2];
      out[i + 2] = b;
      out[i + 3] = 255;
    }
    return { width: rw, height: rh, data: out, originX: rx, originY: ry };
  } catch (err) {
    logger.error(`[capture] capture failed: ${err.message}`);
    return null;
  } finally {
    try {
      if (memDC && oldObj) g.SelectObject(memDC, oldObj);
    } catch {
    }
    try {
      if (bmp) g.DeleteObject(bmp);
    } catch {
    }
    try {
      if (memDC) g.DeleteDC(memDC);
    } catch {
    }
    try {
      if (screenDC) g.ReleaseDC(null, screenDC);
    } catch {
    }
  }
}
function cropCapture(cap, x, y, w, h) {
  const cx = Math.max(0, Math.min(cap.width - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(cap.height - 1, Math.round(y)));
  const cw = Math.max(1, Math.min(cap.width - cx, Math.round(w)));
  const ch = Math.max(1, Math.min(cap.height - cy, Math.round(h)));
  const out = Buffer.alloc(cw * ch * 4);
  const srcStride = cap.width * 4;
  const dstStride = cw * 4;
  for (let row = 0; row < ch; row++) {
    const srcStart = (cy + row) * srcStride + cx * 4;
    cap.data.copy(out, row * dstStride, srcStart, srcStart + dstStride);
  }
  return { width: cw, height: ch, data: out, originX: cap.originX + cx, originY: cap.originY + cy };
}

// electron/system/imaging.ts
var imaging_exports = {};
__export(imaging_exports, {
  binarize: () => binarize,
  captureToBase64: () => captureToBase64,
  captureToDataUri: () => captureToDataUri,
  columnBrightness: () => columnBrightness,
  cropBitmap: () => cropBitmap,
  cropRgba: () => cropRgba,
  decodePng: () => decodePng,
  encodePng: () => encodePng,
  inkBounds: () => inkBounds,
  inkColour: () => inkColour,
  normalise: () => normalise,
  otsu: () => otsu,
  prepareForOcr: () => prepareForOcr,
  segmentCards: () => segmentCards,
  similarity: () => similarity,
  toGray: () => toGray,
  upscale: () => upscale
});
import zlib from "node:zlib";
var CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 4294967295;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ c >>> 8;
  return (c ^ 4294967295) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typed = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed), 0);
  return Buffer.concat([len, typed, crc]);
}
function encodePng(cap) {
  const { width, height, data } = cap;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    data.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 1 })),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}
function captureToDataUri(cap) {
  return `data:image/png;base64,${encodePng(cap).toString("base64")}`;
}
var PNG_CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
function decodePng(buf) {
  try {
    const sig = [137, 80, 78, 71, 13, 10, 26, 10];
    for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) return null;
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = 0;
    let interlace = 0;
    const idat = [];
    let palette = null;
    let trns = null;
    let p = 8;
    while (p < buf.length) {
      const len = buf.readUInt32BE(p);
      const type = buf.toString("ascii", p + 4, p + 8);
      const data = buf.subarray(p + 8, p + 8 + len);
      if (type === "IHDR") {
        width = data.readUInt32BE(0);
        height = data.readUInt32BE(4);
        bitDepth = data[8];
        colorType = data[9];
        interlace = data[12];
      } else if (type === "PLTE") palette = Buffer.from(data);
      else if (type === "tRNS") trns = Buffer.from(data);
      else if (type === "IDAT") idat.push(Buffer.from(data));
      else if (type === "IEND") break;
      p += 12 + len;
    }
    const ch = PNG_CHANNELS[colorType];
    if (bitDepth !== 8 || interlace !== 0 || !ch) return null;
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const stride = width * ch;
    const lines = Buffer.alloc(height * stride);
    for (let y = 0; y < height; y++) {
      const filter = raw[y * (stride + 1)];
      const inRow = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
      const cur = lines.subarray(y * stride, y * stride + stride);
      const prev = y > 0 ? lines.subarray((y - 1) * stride, y * stride) : null;
      for (let x = 0; x < stride; x++) {
        const a = x >= ch ? cur[x - ch] : 0;
        const b = prev ? prev[x] : 0;
        const c = prev && x >= ch ? prev[x - ch] : 0;
        let v = inRow[x];
        if (filter === 1) v += a;
        else if (filter === 2) v += b;
        else if (filter === 3) v += a + b >> 1;
        else if (filter === 4) {
          const pp = a + b - c;
          const pa = Math.abs(pp - a);
          const pb = Math.abs(pp - b);
          const pc = Math.abs(pp - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        } else if (filter !== 0) return null;
        cur[x] = v & 255;
      }
    }
    const rgba = Buffer.alloc(width * height * 4);
    for (let i = 0, s = 0, d = 0; i < width * height; i++, s += ch, d += 4) {
      if (colorType === 6) {
        rgba[d] = lines[s];
        rgba[d + 1] = lines[s + 1];
        rgba[d + 2] = lines[s + 2];
        rgba[d + 3] = lines[s + 3];
      } else if (colorType === 2) {
        rgba[d] = lines[s];
        rgba[d + 1] = lines[s + 1];
        rgba[d + 2] = lines[s + 2];
        rgba[d + 3] = 255;
      } else if (colorType === 0) {
        rgba[d] = rgba[d + 1] = rgba[d + 2] = lines[s];
        rgba[d + 3] = 255;
      } else if (colorType === 4) {
        rgba[d] = rgba[d + 1] = rgba[d + 2] = lines[s];
        rgba[d + 3] = lines[s + 1];
      } else if (palette) {
        const idx = lines[s];
        rgba[d] = palette[idx * 3];
        rgba[d + 1] = palette[idx * 3 + 1];
        rgba[d + 2] = palette[idx * 3 + 2];
        rgba[d + 3] = trns && idx < trns.length ? trns[idx] : 255;
      }
    }
    return { width, height, data: rgba, originX: 0, originY: 0 };
  } catch {
    return null;
  }
}
function captureToBase64(cap) {
  return encodePng(cap).toString("base64");
}
function toGray(cap) {
  const { width, height, data } = cap;
  const out = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29 >> 8;
  }
  return { width, height, data: out };
}
function otsu(gray) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.data.length; i++) hist[gray.data[i]]++;
  const total = gray.data.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let bestT = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      bestT = t;
    }
  }
  return bestT;
}
function binarize(gray, threshold, inkIsDark = true) {
  const bits = new Uint8Array(gray.data.length);
  for (let i = 0; i < bits.length; i++) {
    const dark = gray.data[i] < threshold;
    bits[i] = (inkIsDark ? dark : !dark) ? 1 : 0;
  }
  return { width: gray.width, height: gray.height, bits };
}
function inkBounds(bm) {
  let minX = bm.width;
  let minY = bm.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < bm.height; y++) {
    const row = y * bm.width;
    for (let x = 0; x < bm.width; x++) {
      if (!bm.bits[row + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}
function cropBitmap(bm, box) {
  const bits = new Uint8Array(box.w * box.h);
  for (let y = 0; y < box.h; y++) {
    const src = (box.y + y) * bm.width + box.x;
    bits.set(bm.bits.subarray(src, src + box.w), y * box.w);
  }
  return { width: box.w, height: box.h, bits };
}
function normalise(bm, w, h) {
  const bits = new Uint8Array(w * h);
  if (bm.width === 0 || bm.height === 0) return { width: w, height: h, bits };
  for (let y = 0; y < h; y++) {
    const sy0 = Math.floor(y * bm.height / h);
    const sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * bm.height / h));
    for (let x = 0; x < w; x++) {
      const sx0 = Math.floor(x * bm.width / w);
      const sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * bm.width / w));
      let ink = 0;
      let n = 0;
      for (let sy = sy0; sy < sy1 && sy < bm.height; sy++) {
        for (let sx = sx0; sx < sx1 && sx < bm.width; sx++) {
          ink += bm.bits[sy * bm.width + sx];
          n++;
        }
      }
      bits[y * w + x] = n > 0 && ink * 2 >= n ? 1 : 0;
    }
  }
  return { width: w, height: h, bits };
}
function similarity(a, b) {
  if (a.width !== b.width || a.height !== b.height) return 0;
  let inter = 0;
  let union = 0;
  let same = 0;
  for (let i = 0; i < a.bits.length; i++) {
    const x = a.bits[i];
    const y = b.bits[i];
    if (x && y) inter++;
    if (x || y) union++;
    if (x === y) same++;
  }
  const jaccard = union > 0 ? inter / union : 0;
  const agreement = same / a.bits.length;
  return jaccard * 0.75 + agreement * 0.25;
}
function columnBrightness(gray) {
  const out = new Float32Array(gray.width);
  for (let x = 0; x < gray.width; x++) {
    let sum = 0;
    for (let y = 0; y < gray.height; y++) sum += gray.data[y * gray.width + x];
    out[x] = sum / gray.height;
  }
  return out;
}
function segmentCards(gray, minWidthRatio = 0.05) {
  const cols = columnBrightness(gray);
  let lo = 255;
  let hi = 0;
  for (const v of cols) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (hi - lo < 18) return [];
  const cut = lo + (hi - lo) * 0.55;
  const minWidth = Math.max(6, Math.floor(gray.width * minWidthRatio));
  const boxes = [];
  let start = -1;
  for (let x = 0; x <= gray.width; x++) {
    const bright = x < gray.width && cols[x] >= cut;
    if (bright && start < 0) start = x;
    else if (!bright && start >= 0) {
      const w = x - start;
      if (w >= minWidth) boxes.push({ x: start, y: 0, w, h: gray.height });
      start = -1;
    }
  }
  return boxes;
}
function cropRgba(cap, box) {
  const x = Math.max(0, Math.min(cap.width - 1, Math.round(box.x)));
  const y = Math.max(0, Math.min(cap.height - 1, Math.round(box.y)));
  const w = Math.max(1, Math.min(cap.width - x, Math.round(box.w)));
  const h = Math.max(1, Math.min(cap.height - y, Math.round(box.h)));
  const out = Buffer.alloc(w * h * 4);
  for (let row = 0; row < h; row++) {
    const src = (y + row) * cap.width * 4 + x * 4;
    cap.data.copy(out, row * w * 4, src, src + w * 4);
  }
  return { width: w, height: h, data: out, originX: cap.originX + x, originY: cap.originY + y };
}
function inkColour(cap, darkerThan = 160) {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let p = 0; p < cap.data.length; p += 4) {
    const luma = cap.data[p] * 77 + cap.data[p + 1] * 150 + cap.data[p + 2] * 29 >> 8;
    if (luma > darkerThan) continue;
    r += cap.data[p];
    g += cap.data[p + 1];
    b += cap.data[p + 2];
    n++;
  }
  if (n === 0) return { r: 0, g: 0, b: 0 };
  return { r: r / n, g: g / n, b: b / n };
}
function upscale(cap, factor) {
  const f = Math.max(1, Math.round(factor));
  if (f === 1) return cap;
  const w = cap.width * f;
  const h = cap.height * f;
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = y / f | 0;
    for (let x = 0; x < w; x++) {
      const sx = x / f | 0;
      const src = (sy * cap.width + sx) * 4;
      const dst = (y * w + x) * 4;
      out[dst] = cap.data[src];
      out[dst + 1] = cap.data[src + 1];
      out[dst + 2] = cap.data[src + 2];
      out[dst + 3] = 255;
    }
  }
  return { width: w, height: h, data: out, originX: cap.originX, originY: cap.originY };
}
function prepareForOcr(cap, scale = 3) {
  const big = upscale(cap, scale);
  const gray = toGray(big);
  const t = otsu(gray);
  let darkCount = 0;
  for (let i = 0; i < gray.data.length; i++) if (gray.data[i] < t) darkCount++;
  const textIsDark = darkCount * 2 < gray.data.length;
  const out = Buffer.alloc(big.width * big.height * 4);
  for (let i = 0, p = 0; i < gray.data.length; i++, p += 4) {
    const isText = textIsDark ? gray.data[i] < t : gray.data[i] >= t;
    const v = isText ? 0 : 255;
    out[p] = v;
    out[p + 1] = v;
    out[p + 2] = v;
    out[p + 3] = 255;
  }
  return { width: big.width, height: big.height, data: out, originX: cap.originX, originY: cap.originY };
}
export {
  screenCapture_exports as cap,
  imaging_exports as img
};
