/**
 * Build build/icon.png — the icon electron-builder uses for macOS and Linux.
 *
 * Windows has had resources/krypt.ico for a while (see make-ico.mjs). The other
 * two platforms want a square PNG in the buildResources directory, and
 * electron-builder is strict about it: at least 512x512, and exactly square, or
 * the .icns generation fails the whole build. The Krypt mark is 632x612, so
 * neither condition holds and there was nothing to point mac or linux at.
 *
 * Padded to 1024 rather than scaled up. The mark stays at its native
 * resolution — no resampling, nothing to go soft — and lands centred on a
 * transparent canvas, which is how macOS icons are drawn anyway: the visual
 * weight sits inside a margin rather than filling the tile edge to edge.
 *
 * 1024 because that is the largest size an .icns carries, so every smaller
 * variant electron-builder derives is a downscale rather than a stretch.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from './lib/png.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'resources', 'krypt.png');
const outDir = path.join(root, 'build');
const out = path.join(outDir, 'icon.png');

const SIDE = 1024;

/** Centre the mark on a transparent square of `side`, without resampling it. */
function padToSquare(img, side) {
  if (img.width > side || img.height > side) {
    throw new Error(`source ${img.width}x${img.height} is larger than the ${side}px canvas`);
  }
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
  const square = padToSquare(decoded, SIDE);
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(out, encodePng(square, 9));
  console.log(`[make-icons] ${decoded.width}x${decoded.height} → centred on ${SIDE}x${SIDE} → ${out}`);
} catch (err) {
  console.error(`[make-icons] failed: ${err.message}`);
  process.exitCode = 1;
}
