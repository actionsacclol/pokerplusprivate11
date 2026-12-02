// Detect on real tables. Each case is screenshots of a real client, the words
// Windows OCR read on them, and a layout measured by hand; see
// tests/fixtures/detect/README.md. Scores are regions right out of all the
// regions the hand-made layout has (score.mjs). The floors are what the
// detector did when these were recorded; a change that lowers one has made
// detection worse on a site where it worked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectLayout, detectFromFrames, textPanels } from './.build/vision.mjs';
import { score, loadFrames } from './fixtures/detect/score.mjs';

const dir = new URL('./fixtures/detect/', import.meta.url);
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, dir), 'utf8'));
const frames = (p) => {
  const bms = loadFrames(new URL(`${p}.frames`, dir));
  const words = read(`${p}.words.json`);
  return bms.map((bitmap, i) => ({ bitmap, words: words[i] }));
};
const POKERTH = { title: 'PokerTH 2.1.9.4 - The Open-Source Texas Holdem Engine', heroName: 'Human Player' };
const SITE247 = { title: 'Free Poker Games - Google Chrome', heroName: '' };
const missed = (s) => s.rows.filter((r) => !r.ok).map((r) => r.region).join(' ');

test('PokerTH, one screenshot: every seat and the button column, no ghost seats', () => {
  const [f] = frames('pokerth/single');
  const d = detectLayout({ bitmap: f.bitmap, words: f.words, ...POKERTH });
  const s = score(d.layout, read('pokerth/truth.json'));
  // The old detector: 4/43, with Player 2's "Raise" and Player 1's "Fold"
  // taken for the action bar and everything below them thrown away.
  assert.ok(s.hit >= 27, `${s.hit}/${s.total}; missed ${missed(s)}`);
  assert.equal(s.ghosts, 0, 'a seat where there is none');
  assert.equal(s.wrongButtons, 0, 'a button where there is none');
  assert.equal(d.layout.seats.length, 6);
  // "Human Player" is two words; the seat is still found by name.
  assert.ok(!d.notes.some((n) => /taken to be the one at the bottom/.test(n)), d.notes.join(' | '));
  for (const id of ['raise', 'call', 'fold']) assert.ok(d.layout.buttons.some((b) => b.id === id), `no ${id} button`);
});

test('PokerTH, a button labelled on two lines keeps to the verb line', () => {
  const [f] = frames('pokerth/single');
  const d = detectLayout({ bitmap: f.bitmap, words: f.words, ...POKERTH });
  // "Raise" over "$80": the reader reads one line, so the box must stop above the amount.
  const raise = d.layout.buttons.find((b) => b.id === 'raise');
  assert.ok(raise.rect.h * 621 < 26, `raise box ${Math.round(raise.rect.h * 621)} px tall`);
});

test('PokerTH, watched over a few hands: the whole layout, dealer chip included', () => {
  const d = detectFromFrames(frames('pokerth/watch'), POKERTH);
  const s = score(d.layout, read('pokerth/truth.json'));
  assert.ok(s.hit >= 42, `${s.hit}/${s.total}; missed ${missed(s)}`);
  assert.equal(s.ghosts, 0);
  assert.equal(s.wrongButtons, 0);
  // PokerTH's chip has no readable "D"; it is found by watching it move.
  assert.ok(d.notes.some((n) => /Dealer chip seen/.test(n)), d.notes.join(' | '));
  // "Check" and "Call" share a button but print at different heights: two boxes.
  const call = d.layout.buttons.find((b) => b.id === 'call');
  const check = d.layout.buttons.find((b) => b.id === 'check');
  assert.ok(call && check, 'call and check both seen');
  assert.equal(d.layout.board.length, 5);
  assert.equal(d.layout.heroCards.length, 2);
});

test('PokerTH: the two hole cards split where the right card starts, not in half', () => {
  const d = detectFromFrames(frames('pokerth/watch'), POKERTH);
  const [a, b] = d.layout.heroCards.map((r) => ({ x: r.x * 1024, w: r.w * 1024 }));
  // The left card shows as a 24 px strip, the right one whole.
  assert.ok(a.w < b.w * 0.75, `left ${Math.round(a.w)} px, right ${Math.round(b.w)} px`);
  assert.ok(Math.abs(b.x - 527) < 6, `right card starts at ${Math.round(b.x)}`);
});

test('247freepoker, one screenshot: no worse than before', () => {
  const [f] = frames('247/single');
  const d = detectLayout({ bitmap: f.bitmap, words: f.words, ...SITE247 });
  const s = score(d.layout, read('247/truth.json'));
  // 17/26 is what the old detector found on this screenshot.
  assert.ok(s.hit >= 17, `${s.hit}/${s.total}; missed ${missed(s)}`);
  assert.equal(s.ghosts, 0);
  for (const id of ['fold', 'check', 'raise']) assert.ok(d.layout.buttons.some((b) => b.id === id), `no ${id} button`);
});

test('247freepoker, watched: seats OCR missed on most frames still found, speech bubbles never a seat', () => {
  const d = detectFromFrames(frames('247/watch'), SITE247);
  const s = score(d.layout, read('247/truth.json'));
  assert.ok(s.hit >= 25, `${s.hit}/${s.total}; missed ${missed(s)}`);
  assert.equal(s.ghosts, 0, '"Raise $84" in a bubble is not a stack');
  assert.equal(s.wrongButtons, 0, 'a big "Fold" over a seat and a bubble are not an action bar');
});

test('PokerTH 10-handed, watched live: the ten real seats, a bet or a plate line never a seat', () => {
  // Recorded during the first live run of Watch & detect (2026-12-02). Hero's
  // name is not one the app knows, as in the app (it passes your table name).
  const d = detectFromFrames(frames('pokerth10/watch'), { ...POKERTH, heroName: 'somebody-else' });
  const at = d.layout.seats.map((s) => ({ x: Math.round((s.stack.x + s.stack.w / 2) * 1024), y: Math.round((s.stack.y + s.stack.h / 2) * 621) }));
  // Stack centres of Human Player and Players 1-9, measured on the screenshots.
  const real = [[525, 378], [318, 378], [111, 343], [111, 90], [318, 55], [525, 55], [731, 53], [941, 90], [941, 341], [732, 376]];
  assert.equal(d.layout.seats.length, 10, JSON.stringify(at));
  for (const [x, y] of real) assert.ok(at.some((c) => Math.abs(c.x - x) < 20 && Math.abs(c.y - y) < 12), `no seat at ${x},${y}: ${JSON.stringify(at)}`);
});

test('a hand log is a text panel; a seat plate and a button column are not', () => {
  const w = (text, x, y, wd = 40, h = 12) => ({ text, x, y, w: wd, h });
  const log = ['Player 5 wins $110', 'Player 5 posts small blind ($10)', 'Human Player posts big blind ($20)', 'Player 1 folds.', 'Player 2 bets $60.'].flatMap((line, i) =>
    line.split(' ').map((t, k) => w(t, 770 + k * 45, 460 + i * 13, 40, 11)),
  );
  const plate = [w('Player', 280, 34), w('4', 322, 35, 6), w('$1,990', 280, 50, 42)];
  const column = [w('Raise', 491, 491), w('$80', 498, 507, 29), w('Call', 498, 535), w('$40', 498, 551, 29), w('Fold', 496, 587)];
  const panels = textPanels([...log, ...plate, ...column]);
  assert.equal(panels.length, 1);
  const p = panels[0];
  assert.ok(p.x < 775 && p.y < 465 && p.y + p.h > 520, JSON.stringify(p));
});

test('a number after its own label ("Game: 2") is a counter, not a seat', () => {
  const W = 800;
  const H = 500;
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 50;
    data[i + 1] = 90;
    data[i + 2] = 20;
    data[i + 3] = 255;
  }
  const w = (text, x, y, wd = 40, h = 14) => ({ text, x, y, w: wd, h });
  const words = [
    w('Ann', 100, 100), w('$500', 100, 118),
    w('Bob', 600, 100), w('$700', 600, 118),
    w('You', 350, 400), w('$900', 350, 418),
    w('Game:', 600, 250, 45), w('2', 650, 250, 8),
    w('Hand:', 600, 268, 45), w('7', 650, 268, 8),
  ];
  const d = detectLayout({ bitmap: { w: W, h: H, data }, words, heroName: '' });
  assert.equal(d.layout.seats.length, 3, d.notes.join(' | '));
});
