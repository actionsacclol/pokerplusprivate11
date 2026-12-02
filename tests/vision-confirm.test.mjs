// The second press of a two-step raise (Raise opens a slider panel, OK on the
// panel makes the raise). Laid out as 247freepoker drew it, live 2026-12-02.

import assert from 'node:assert/strict';
import test from 'node:test';
import { continuePoint, findConfirm, findContinue, panelAmount } from './.build/vision.mjs';

const bar = [
  { x: 200, y: 735, w: 150, h: 48 }, // Fold
  { x: 411, y: 735, w: 150, h: 48 }, // Call
  { x: 623, y: 735, w: 150, h: 48 }, // Raise
];
const w = (text, x, y, ww = 30, h = 18) => ({ text, x, y, w: ww, h });

test('the OK at the end of the slider is the confirm', () => {
  const words = [w('$2', 80, 710), w('OK', 916, 752), w('$8', 450, 210), w('John', 70, 300)];
  const c = findConfirm(words, bar);
  assert.equal(c?.text, 'OK');
  assert.equal(panelAmount(words, c, bar), 2);
});

test('a Raise still drawn in its own box is never the confirm', () => {
  assert.equal(findConfirm([w('Raise', 660, 750, 60)], bar), null);
});

test('a confirm word that was already on screen before the press is not the panel', () => {
  const ad = w('Go', 1100, 160);
  assert.equal(findConfirm([ad], bar, [ad]), null);
  assert.equal(findConfirm([ad, w('Confirm', 900, 750, 70)], bar, [ad])?.text, 'Confirm');
});

test('of two candidates, the one by the bar', () => {
  const far = w('OK', 600, 100);
  const near = w('OK', 930, 755);
  assert.equal(findConfirm([far, near], bar), near);
});

test('punctuation and case do not matter; other words do', () => {
  assert.equal(findConfirm([w('ok!', 900, 750)], bar)?.text, 'ok!');
  assert.equal(findConfirm([w('Cancel', 900, 750)], bar), null);
});

test('Windows OCR reads the OK as "0K": still the confirm', () => {
  // Exactly what winocr returned for the live panel screenshot.
  const words = [w('You', 468, 620, 34, 13), w('$4', 92, 729, 21, 16), w('0K', 916, 756, 31, 17)];
  const c = findConfirm(words, bar);
  assert.equal(c?.text, '0K');
  assert.equal(panelAmount(words, c, bar), 4);
});

const line = (text, x, y) => ({ text, words: text.split(' ').map((t, i) => w(t, x + i * 60, y, 55, 20)) });

test('the between-hands prompt is found and pointed at', () => {
  const c = findContinue([line('$12', 440, 200), line('Press anywhere to continue', 330, 420)], bar);
  assert.equal(c?.text, 'Press anywhere to continue');
  assert.equal(c.y, 420);
  assert.ok(findContinue([line('Click to continue', 330, 420)], bar));
  assert.ok(findContinue([line('Next hand', 330, 420)], bar));
});

test('a "continue" in other copy, or inside the bar, is not the prompt', () => {
  assert.equal(findContinue([line('Continue reading about roulette odds', 990, 120)], bar), null);
  assert.equal(findContinue([line('Mastering Solitaire', 990, 120), line('Fold Check Raise', 210, 745)], bar), null);
  assert.equal(findContinue([{ text: 'Continue', words: [w('Continue', 640, 750, 80, 20)] }], bar), null);
});

test('the prompt as Windows OCR read it live: "Press anywhere continue" (no "to")', () => {
  const c = findContinue([line('Deal Again', 353, 128), line('Press anywhere continue', 332, 775)], []);
  assert.equal(c?.text, 'Press anywhere continue');
});

test('"press anywhere" is clicked on the felt above the bar, a button prompt in its middle', () => {
  // 247: prompt printed over the hidden bar (boxes y 735..783); the felt above it took the click live.
  const hit = { text: '( Press anywhere to continue )', x: 318, y: 772, w: 333, h: 24 };
  const first = continuePoint(hit, bar, 0);
  assert.ok(first.y < 735 && first.y > 680, `felt point ${first.y}`);
  assert.ok(!bar.some((k) => first.x >= k.x && first.x <= k.x + k.w && first.y >= k.y && first.y <= k.y + k.h));
  assert.equal(continuePoint(hit, bar, 1).y, 772 + 12);
  const button = { text: 'Next hand', x: 440, y: 400, w: 90, h: 24 };
  assert.equal(continuePoint(button, bar, 0).y, 412);
  assert.ok(continuePoint(button, bar, 1).y < 735);
});
