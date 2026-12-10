// The macOS screen helper returns one union picture and Vision's normalised
// boxes; these pin the cutting, the encoding and the box mapping that turn
// them into what the Windows helper hands over directly.

import assert from 'node:assert/strict';
import test from 'node:test';
import { cropRects, unionRect, encodeBmp, prepareForOcr, parseVisionLines } from './.build/vision.mjs';

const px = (b, x, y) => Array.from(b.data.subarray((y * b.w + x) * 4, (y * b.w + x) * 4 + 4));

test('regions are cut out of the union picture, honouring a padded stride', () => {
  // 4x3 union with stride 20 (4 bytes of row padding); each pixel's blue = x, green = y.
  const uw = 4, uh = 3, stride = 20;
  const u = new Uint8Array(stride * uh);
  for (let y = 0; y < uh; y++) for (let x = 0; x < uw; x++) u.set([x, y, 9, 255], y * stride + x * 4);
  const rects = [{ x: 101, y: 51, w: 2, h: 2 }, { x: 100, y: 50, w: 1, h: 1 }];
  assert.deepEqual(unionRect(rects), { x: 100, y: 50, w: 3, h: 3 });
  const [a, b] = cropRects(u, uw, uh, stride, 100, 50, rects);
  assert.deepEqual(Array.from(a), [1, 1, 9, 255, 2, 1, 9, 255, 1, 2, 9, 255, 2, 2, 9, 255]);
  assert.deepEqual(Array.from(b), [0, 0, 9, 255]);
});

test('a region past the edge of the picture is black there, not shifted', () => {
  const u = new Uint8Array(2 * 1 * 4).fill(7);
  const [a] = cropRects(u, 2, 1, 8, 0, 0, [{ x: 1, y: 0, w: 2, h: 1 }]);
  assert.deepEqual(Array.from(a), [7, 7, 7, 7, 0, 0, 0, 0]);
});

test('BMP is bottom-up 32-bit with the right header', () => {
  const b = { w: 2, h: 2, data: new Uint8Array([1, 1, 1, 255, 2, 2, 2, 255, 3, 3, 3, 255, 4, 4, 4, 255]) };
  const bmp = encodeBmp(b);
  const v = new DataView(bmp.buffer);
  assert.equal(String.fromCharCode(bmp[0], bmp[1]), 'BM');
  assert.equal(v.getUint32(2, true), bmp.length);
  assert.equal(v.getInt32(18, true), 2);
  assert.equal(v.getInt32(22, true), 2);
  assert.equal(v.getUint16(28, true), 32);
  // First stored row is the bottom row of the picture.
  assert.deepEqual(Array.from(bmp.subarray(54, 62)), [3, 3, 3, 255, 4, 4, 4, 255]);
});

test('prepareForOcr enlarges and pads with the corner colour', () => {
  const b = { w: 2, h: 1, data: new Uint8Array([10, 20, 30, 255, 200, 200, 200, 255]) };
  const p = prepareForOcr(b, 2, 3);
  assert.equal(p.bitmap.w, 2 * 2 + 6);
  assert.equal(p.bitmap.h, 1 * 2 + 6);
  assert.deepEqual(px(p.bitmap, 0, 0), [10, 20, 30, 255]);
  assert.deepEqual(px(p.bitmap, 3, 3), [10, 20, 30, 255]); // first source pixel, no blending at the edge
  assert.deepEqual(px(p.bitmap, 6, 3), [200, 200, 200, 255]);
  // Clamped to maxDim.
  const big = prepareForOcr({ w: 1000, h: 10, data: new Uint8Array(1000 * 10 * 4) }, 6, 0, 2000);
  assert.equal(big.bitmap.w, 2000);
  assert.equal(big.scale, 2);
});

test("Vision's bottom-up normalised boxes map back to the source bitmap's pixels", () => {
  const enc = (s) => Buffer.from(s, 'utf8').toString('base64');
  // Prepared image 220x120 = a 100x50 bitmap at scale 2 with pad 10.
  // A word at source (20,5) size 30x10 → prepared (50,20) 60x20 → normalised
  // x=50/220, w=60/220, h=20/120, y (bottom-up) = 1 - (20+20)/120.
  const nx = 50 / 220, nw = 60 / 220, nh = 20 / 120, ny = 1 - 40 / 120;
  const payload = `${enc('Call')},${nx},${ny},${nw},${nh} ${enc('1.50')},${nx},${ny},${nw},${nh};;`;
  const lines = parseVisionLines(payload, 220, 120, 2, 10, (t) => Buffer.from(t, 'base64').toString('utf8'));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, 'Call 1.50');
  const w = lines[0].words[0];
  for (const [k, want] of Object.entries({ x: 20, y: 5, w: 30, h: 10 })) assert.ok(Math.abs(w[k] - want) < 1e-9, `${k}=${w[k]}`);
});

test('latinize maps Vision look-alikes back to Latin, and leaves ½ alone', async () => {
  const { latinize } = await import('./.build/vision.mjs');
  assert.equal(latinize('$1,ООО'), '$1,OOO'); // Cyrillic O
  assert.equal(latinize('ALL-ІN'), 'ALL-IN'); // Cyrillic I must not become l
  assert.equal(latinize('Ϲall'), 'Ϲall'); // unmapped stays as is
  assert.equal(latinize('½ Pot'), '½ Pot');
  assert.equal(latinize('１.５０'), '1.50'); // full-width
  assert.equal(latinize('Fold'), 'Fold');
});

test('looksBlank catches a flat copy and passes a real one', async () => {
  const { looksBlank } = await import('./.build/vision.mjs');
  const w = 200, h = 100, stride = w * 4;
  const flat = new Uint8Array(stride * h).fill(128);
  assert.equal(looksBlank(flat, w, h, stride), true);
  const noisy = flat.slice();
  for (let i = 0; i < noisy.length; i += 4) noisy[i] = 128 + ((i >> 2) % 2); // ±1: still flat
  assert.equal(looksBlank(noisy, w, h, stride), true);
  const table = flat.slice();
  for (let y = 40; y < 60; y++) for (let x = 0; x < w; x++) table.set([20, 200, 20, 255], y * stride + x * 4);
  assert.equal(looksBlank(table, w, h, stride), false);
});

test('lineReader splits lines across chunks, CRLF included, and only on newlines', async () => {
  const { lineReader } = await import('./.build/vision.mjs');
  const got = [];
  const feed = lineReader((l) => got.push(l));
  feed('1 ok pa');
  feed('rt');
  feed('ial\r\n2 ok\n3 ');
  assert.deepEqual(got, ['1 ok partial', '2 ok']);
  feed('err x\n\n');
  assert.deepEqual(got, ['1 ok partial', '2 ok', '3 err x', '']);
  // A long line in many chunks comes out whole.
  const long = 'A'.repeat(100_000);
  for (let i = 0; i < long.length; i += 4096) feed(long.slice(i, i + 4096));
  feed('\n');
  assert.equal(got.at(-1), long);
});
