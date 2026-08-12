/**
 * Build resources/krypt.ico from resources/krypt.png.
 *
 * The taskbar and NSIS need a multi-size .ico (kryptguidelines §7.2) — a single
 * PNG looks hideous at 16px, and pointing win.icon at a .png fails outright
 * with "invalid icon file".
 *
 * png-to-ico requires a square source, and the Krypt mark is 632x612, so this
 * pads it to a transparent square first. The decoder below handles 8-bit
 * non-interlaced PNG (the mark is RGBA/8/non-interlaced) rather than pulling in
 * an image library for one build step.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import pngToIco from 'png-to-ico';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'resources', 'krypt.png');
const out = path.join(root, 'resources', 'krypt.ico');

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function decodePng(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) {
    if (buf[i] !== sig[i]) throw new Error('not a PNG');
  }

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
    const type = buf.toString('ascii', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') palette = Buffer.from(data);
    else if (type === 'tRNS') trns = Buffer.from(data);
    else if (type === 'IDAT') idat.push(Buffer.from(data));
    else if (type === 'IEND') break;
    p += 12 + len;
  }

  if (bitDepth !== 8) throw new Error(`unsupported bit depth ${bitDepth} (only 8 is handled)`);
  if (interlace !== 0) throw new Error('interlaced PNGs are not handled');
  const ch = CHANNELS[colorType];
  if (!ch) throw new Error(`unsupported colour type ${colorType}`);

  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * ch;
  const lines = Buffer.alloc(height * stride);

  // Undo the per-scanline filters. Each line starts with a filter byte, and
  // filters 1-4 reference the pixel to the left and the line above.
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
      switch (filter) {
        case 0: break;
        case 1: v += a; break;
        case 2: v += b; break;
        case 3: v += (a + b) >> 1; break;
        case 4: {
          const pp = a + b - c;
          const pa = Math.abs(pp - a);
          const pb = Math.abs(pp - b);
          const pc = Math.abs(pp - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          break;
        }
        default: throw new Error(`unknown filter ${filter} on row ${y}`);
      }
      cur[x] = v & 0xff;
    }
  }

  // Normalise everything to RGBA so the padding step has one case to handle.
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0, s = 0, d = 0; i < width * height; i++, s += ch, d += 4) {
    if (colorType === 6) {
      rgba[d] = lines[s]; rgba[d + 1] = lines[s + 1]; rgba[d + 2] = lines[s + 2]; rgba[d + 3] = lines[s + 3];
    } else if (colorType === 2) {
      rgba[d] = lines[s]; rgba[d + 1] = lines[s + 1]; rgba[d + 2] = lines[s + 2]; rgba[d + 3] = 255;
    } else if (colorType === 0) {
      rgba[d] = rgba[d + 1] = rgba[d + 2] = lines[s]; rgba[d + 3] = 255;
    } else if (colorType === 4) {
      rgba[d] = rgba[d + 1] = rgba[d + 2] = lines[s]; rgba[d + 3] = lines[s + 1];
    } else {
      const idx = lines[s];
      rgba[d] = palette[idx * 3]; rgba[d + 1] = palette[idx * 3 + 1]; rgba[d + 2] = palette[idx * 3 + 2];
      rgba[d + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }

  return { width, height, data: rgba };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typed = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  let c = 0xffffffff;
  for (let i = 0; i < typed.length; i++) c = CRC_TABLE[(c ^ typed[i]) & 0xff] ^ (c >>> 8);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0);
  return Buffer.concat([len, typed, crc]);
}

function encodePng({ width, height, data }) {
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
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Centre the mark on a transparent square, so the .ico keeps its proportions. */
function padToSquare(img) {
  const side = Math.max(img.width, img.height, 256);
  const data = Buffer.alloc(side * side * 4); // zeroed = fully transparent
  const ox = Math.floor((side - img.width) / 2);
  const oy = Math.floor((side - img.height) / 2);
  for (let y = 0; y < img.height; y++) {
    const s = y * img.width * 4;
    img.data.copy(data, ((y + oy) * side + ox) * 4, s, s + img.width * 4);
  }
  return { width: side, height: side, data };
}

try {
  const decoded = decodePng(await fs.readFile(src));
  const square = padToSquare(decoded);
  const ico = await pngToIco(encodePng(square));
  await fs.writeFile(out, ico);
  console.log(
    `[make-ico] ${decoded.width}x${decoded.height} → padded to ${square.width}x${square.width} → ${out} (${ico.length} bytes)`,
  );
} catch (err) {
  console.error(`[make-ico] failed: ${err.message}`);
  process.exitCode = 1;
}
