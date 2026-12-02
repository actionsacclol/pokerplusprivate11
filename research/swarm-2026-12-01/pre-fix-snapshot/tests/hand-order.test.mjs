// The hand orderings, and building a range from a percentage.
//
// This is the backbone of opponent modelling: a measured VPIP goes in, a set of
// combos comes out. Errors here are invisible and systematic — a range built a
// few per cent too tight shifts every equity calculation against every villain
// in the same direction, and nothing downstream would look wrong.
//
// The trap the tests exist for is combo counting. The 169 classes are not the
// same size: six ways to hold a pair, four suited, twelve offsuit. Counting
// classes instead of combos builds a range that is far too tight in pairs and
// too loose everywhere else, and still reports the right-looking percentage.

import test from 'node:test';
import assert from 'node:assert/strict';
import { SKLANSKY_KARLSON, VS_THREE_RANDOM, orderingFor, topFraction, rangePercent, classCombos } from './.build/poker.mjs';

test('both orderings list all 169 starting hands exactly once', () => {
  for (const [name, ord] of [['Sklansky-Karlson', SKLANSKY_KARLSON], ['vs 3 random', VS_THREE_RANDOM]]) {
    assert.equal(ord.length, 169, name);
    assert.equal(new Set(ord).size, 169, `${name} has duplicates`);
    // Every entry has to be a class `classCombos` understands, or the range
    // built from it silently loses those hands.
    for (const c of ord) assert.ok(classCombos(c).length > 0, `${name}: ${c} expands to nothing`);
  }
});

test('the 169 classes cover all 1326 combos', () => {
  const total = SKLANSKY_KARLSON.reduce((n, c) => n + classCombos(c).length, 0);
  assert.equal(total, 1326);
});

test('aces first, seven-deuce last, in both', () => {
  assert.equal(SKLANSKY_KARLSON[0], 'AA');
  assert.equal(VS_THREE_RANDOM[0], 'AA');
  for (const ord of [SKLANSKY_KARLSON, VS_THREE_RANDOM]) {
    // The worst hand is famously 72o; it need not be dead last in every model,
    // but it has to be in the bottom handful or the ordering is upside down.
    assert.ok(ord.slice(-8).includes('72o'), 'expected 72o near the bottom');
  }
});

test('the multiway ordering prefers pairs where the heads-up one prefers big cards', () => {
  // The substantive difference between the two, and the reason both are kept:
  // against three opponents a pair is already made while AK still has to
  // improve. If this ever inverts, the wrong file has been wired up.
  const skAK = SKLANSKY_KARLSON.indexOf('AKo');
  const skJJ = SKLANSKY_KARLSON.indexOf('JJ');
  const mwAK = VS_THREE_RANDOM.indexOf('AKo');
  const mwJJ = VS_THREE_RANDOM.indexOf('JJ');
  assert.ok(skAK < skJJ, 'heads-up: AKo should outrank JJ');
  assert.ok(mwJJ < mwAK, 'multiway: JJ should outrank AKo');
});

test('orderingFor switches on the number of opponents', () => {
  assert.equal(orderingFor(1), SKLANSKY_KARLSON);
  assert.equal(orderingFor(0), SKLANSKY_KARLSON);
  assert.equal(orderingFor(2), VS_THREE_RANDOM);
  assert.equal(orderingFor(8), VS_THREE_RANDOM);
});

test('a range built from a percentage measures back to that percentage', () => {
  // The round trip that makes the whole thing trustworthy: topFraction is the
  // inverse of rangePercent, so any error in combo counting shows up here.
  for (const f of [0.05, 0.1, 0.15, 0.2, 0.3, 0.45, 0.6, 0.78, 0.9]) {
    const r = topFraction(f, VS_THREE_RANDOM);
    assert.ok(
      Math.abs(rangePercent(r) - f) < 0.005,
      `top ${f} measured back as ${rangePercent(r).toFixed(4)}`,
    );
  }
});

test('a tighter range is a subset of a looser one', () => {
  // Widening a villain's range must only ever add hands. If a class can drop
  // out as the range grows, the model would have somebody playing a hand at
  // 20% frequency and folding it at 40%.
  const tight = topFraction(0.15, VS_THREE_RANDOM);
  const loose = topFraction(0.4, VS_THREE_RANDOM);
  for (const [cls, w] of tight.weights) {
    assert.ok((loose.weights.get(cls) ?? 0) >= w - 1e-9, `${cls} shrank as the range widened`);
  }
});

test('the strongest hands are always in, however tight the range', () => {
  const nit = topFraction(0.02, VS_THREE_RANDOM);
  assert.equal(nit.weights.get('AA'), 1);
  assert.equal(nit.weights.get('72o') ?? 0, 0);
});

test('the boundary class is weighted partially rather than rounded', () => {
  // Rounding the edge class in or out moves the boundary by up to twelve
  // combos — nearly a full per cent — and those edge hands are precisely the
  // marginal ones the boundary exists to place.
  const r = topFraction(0.23, VS_THREE_RANDOM);
  const partial = [...r.weights.values()].filter((w) => w > 0 && w < 1);
  assert.ok(partial.length <= 1, 'at most one class should straddle the boundary');
  assert.ok(Math.abs(rangePercent(r) - 0.23) < 0.005);
});

test('the degenerate fractions behave', () => {
  assert.equal(rangePercent(topFraction(0, VS_THREE_RANDOM)), 0);
  assert.equal(topFraction(-1, VS_THREE_RANDOM).weights.size, 0);
  assert.ok(Math.abs(rangePercent(topFraction(1, VS_THREE_RANDOM)) - 1) < 1e-9);
  assert.ok(Math.abs(rangePercent(topFraction(5, VS_THREE_RANDOM)) - 1) < 1e-9);
});
