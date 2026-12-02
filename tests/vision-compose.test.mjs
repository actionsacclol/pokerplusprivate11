// A card nobody named, read from a rank and a suit seen on other cards.
// Synthetic card vectors in the reader's own layout: whole-card print
// (16x22 RGB), rank print (8x10 RGB), suit print (8x8 RGB). Each rank and
// suit is its own ink pattern, so two cards of one rank share a rank print
// exactly, the way one client draws one rank in one slot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PatternBook, composeCard } from './.build/vision.mjs';

const WHOLE = 16 * 22 * 3;
const RANK_CELLS = 8 * 10;
const SUIT_CELLS = 8 * 8;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const seedOf = (t) => [...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const PAPER = [0.95, 0.95, 0.95];
const INK = { red: [0.85, 0.1, 0.1], black: [0.1, 0.1, 0.1] };
const isRed = (suit) => suit === 'h' || suit === 'd';

function print(key, cells, ink) {
  const r = rng(seedOf(key));
  const out = [];
  for (let i = 0; i < cells; i++) out.push(...(r() < 0.35 ? ink : PAPER));
  return out;
}

/** A card's vector. `inkSuit` draws the rank in that suit's colour (default: its own). */
function card(label, { inkSuit = label[1], rankKey = label[0], suitKey = label[1] } = {}) {
  const r = rng(seedOf('whole' + label));
  const whole = Array.from({ length: WHOLE }, () => Math.round(r() * 1000) / 1000);
  const ink = isRed(inkSuit) ? INK.red : INK.black;
  return [...whole, ...print('rank' + rankKey, RANK_CELLS, ink), ...print('suit' + suitKey, SUIT_CELLS, isRed(suitKey) ? INK.red : INK.black)];
}
const book = (...labels) => labels.map((label) => ({ label, v: card(label) }));

test('the king of clubs reads from a named king and a named club', () => {
  const samples = book('Ks', '7c');
  assert.equal(composeCard(samples, card('Kc')), 'Kc');
  const m = new PatternBook({ cards: samples }).classify('cards', 'card', card('Kc'));
  assert.equal(m.label, 'Kc');
  assert.equal(m.composed, true);
});

test('a named card still reads as itself, not composed', () => {
  const m = new PatternBook({ cards: book('Ks', '7c', 'Kh') }).classify('cards', 'card', card('Ks'));
  assert.equal(m.label, 'Ks');
  assert.ok(!m.composed);
});

test('a rank or suit not seen yet reads nothing', () => {
  const samples = book('Ks', '7c');
  assert.equal(composeCard(samples, card('Qc')), null, 'no queen named');
  assert.equal(composeCard(samples, card('Kd')), null, 'no diamond named');
});

test('a rank print that fits two ranks reads nothing', () => {
  // Same rank picture named as both a K and a Q: the corner says nothing.
  const samples = [...book('Ks', '7c'), { label: 'Qh', v: card('Qh', { rankKey: 'K', inkSuit: 's' }) }];
  assert.equal(composeCard(samples, card('Kc')), null);
});

test('a corner that looks the same whatever the card is never composes', () => {
  // A fanned hand: the "index" in the right slot is a pip of the left card.
  // Only the 3s has been named there; a different card shows the same corner
  // and would compose to the 3s itself.
  const samples = book('3s');
  const other = card('5c', { rankKey: '3', suitKey: 's', inkSuit: 's' });
  assert.equal(composeCard(samples, other), null);
  assert.equal(new PatternBook({ cards: samples }).classify('cards', 'card', other).label, null);
});

test('a rank in red ink is never a club or spade', () => {
  const samples = [...book('Ks', '7c'), { label: 'Kh', v: card('Kh') }];
  // A red king's rank print next to a club suit: inconsistent, unread.
  const v = card('Kc', { inkSuit: 'h' });
  assert.equal(composeCard(samples.filter((s) => s.label !== 'Kh'), v), null);
});

test('a corner with no suit in it never composes', () => {
  const v = card('Kc');
  for (let i = WHOLE + RANK_CELLS * 3; i < v.length; i++) v[i] = 0;
  assert.equal(composeCard(book('Ks', '7c'), v), null);
});
