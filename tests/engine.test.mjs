import assert from 'node:assert/strict';
import test from 'node:test';
import {
  categoryOf,
  decide,
  evaluateCards,
  FLUSH,
  FULL_HOUSE,
  handEquity,
  openRange,
  parseCards,
  parseRange,
  QUADS,
  rangePercent,
  STRAIGHT,
  STRAIGHT_FLUSH,
  TWO_PAIR,
  weightOf,
  analyseStrength,
  potOdds,
  minDefenceFrequency,
  describeSizing,
  assignPositions,
  parsePresetLabel,
  presetsFromLabels,
  betToPotRatio,
  commitSize,
  realiseEquity,
  estimateVillainRange,
  modelResponse,
  analyseTexture,
  textureBetFraction,
  bettingRange,
} from './.build/poker.mjs';

const c = (s) => parseCards(s);

// ── Evaluator ─────────────────────────────────────────────────────────────

test('evaluator ranks the categories in the right order', () => {
  const straightFlush = evaluateCards(c('As Ks Qs Js Ts 2h 3d'));
  const quads = evaluateCards(c('9s 9h 9d 9c As Kd 2c'));
  const boat = evaluateCards(c('9s 9h 9d As Ad 2c 3h'));
  const flush = evaluateCards(c('As Js 8s 5s 2s Kd Qh'));
  const straight = evaluateCards(c('9s 8h 7d 6c 5s Ad Kh'));

  assert.equal(categoryOf(straightFlush), STRAIGHT_FLUSH);
  assert.equal(categoryOf(quads), QUADS);
  assert.equal(categoryOf(boat), FULL_HOUSE);
  assert.equal(categoryOf(flush), FLUSH);
  assert.equal(categoryOf(straight), STRAIGHT);
  assert.ok(straightFlush > quads);
  assert.ok(quads > boat);
  assert.ok(boat > flush);
  assert.ok(flush > straight);
});

test('the wheel is a straight, and the five plays as the high card', () => {
  const wheel = evaluateCards(c('As 2h 3d 4c 5s Kd Qh'));
  const sixHigh = evaluateCards(c('2h 3d 4c 5s 6h Kd Qs'));
  assert.equal(categoryOf(wheel), STRAIGHT);
  assert.ok(sixHigh > wheel, 'a 6-high straight must beat the wheel');
});

test('a flush and a full house cannot both exist in seven cards', () => {
  // Five hearts plus a pair: the best hand is the flush, and the evaluator
  // must not construct a boat out of cards the flush is using.
  const score = evaluateCards(c('Ah Kh Qh 7h 2h 7d 7c'));
  assert.equal(categoryOf(score), FLUSH);
});

test('two pair breaks ties on the kicker', () => {
  const better = evaluateCards(c('As Ah Ks Kh Qd 2c 3h'));
  const worse = evaluateCards(c('As Ah Ks Kh Jd 2c 3h'));
  assert.equal(categoryOf(better), TWO_PAIR);
  assert.ok(better > worse);
});

test('identical hands score identically, so chops are detectable', () => {
  const a = evaluateCards(c('As Ks 9h 8d 7c 2h 3d'));
  const b = evaluateCards(c('Ah Kh 9s 8c 7d 2s 3c'));
  assert.equal(a, b);
});

// ── Equity ────────────────────────────────────────────────────────────────
//
// Reference numbers are the standard published all-in equities. Monte Carlo at
// 150k trials has a standard error near 0.13%, so a 1% tolerance is generous
// while still catching a genuinely broken simulator.

const EQ_OPTS = { iterations: 150_000, seed: 12345, timeBudgetMs: 30_000 };

test('AA against KK is about 82%', () => {
  const r = handEquity(c('As Ad'), [], 1, { ...EQ_OPTS, villainRanges: [parseRange('KK')] });
  assert.ok(Math.abs(r.equity - 0.823) < 0.01, `expected ~82.3%, got ${(r.equity * 100).toFixed(2)}%`);
});

test('AKs against QQ is about 46%', () => {
  const r = handEquity(c('As Ks'), [], 1, { ...EQ_OPTS, villainRanges: [parseRange('QQ')] });
  assert.ok(Math.abs(r.equity - 0.46) < 0.012, `expected ~46%, got ${(r.equity * 100).toFixed(2)}%`);
});

test('72o against AA is about 12%', () => {
  const r = handEquity(c('7h 2c'), [], 1, { ...EQ_OPTS, villainRanges: [parseRange('AA')] });
  assert.ok(Math.abs(r.equity - 0.123) < 0.012, `expected ~12.3%, got ${(r.equity * 100).toFixed(2)}%`);
});

test('the river is enumerated exactly, not sampled', () => {
  const r = handEquity(c('As Ks'), c('Qs Js Ts 2h 3d'), 1, { villainRanges: [parseRange('random')] });
  assert.equal(r.exact, true);
  // A royal flush cannot lose and cannot chop against a single opponent.
  assert.equal(r.equity, 1);
});

test('equity falls as opponents are added', () => {
  const heads = handEquity(c('As Ad'), [], 1, { iterations: 40_000, seed: 7 });
  const four = handEquity(c('As Ad'), [], 4, { iterations: 40_000, seed: 7 });
  assert.ok(heads.equity > four.equity + 0.2, 'aces should lose a lot of equity four-handed');
});

test('card removal is applied — a blocked range falls back rather than returning zero', () => {
  // Hero holds two of the four aces, so villain can only have one AA combo.
  const r = handEquity(c('As Ah'), [], 1, { iterations: 20_000, seed: 3, villainRanges: [parseRange('AA')] });
  assert.ok(r.samples > 0);
  assert.ok(r.equity > 0.3 && r.equity < 0.7, `AA vs the last AA combo should be near a chop, got ${r.equity}`);
});

// ── Ranges and charts ─────────────────────────────────────────────────────

test('range notation expands the way charts are written', () => {
  const pairs = parseRange('TT+');
  assert.equal(weightOf(pairs, ...c('Ts Th')), 1);
  assert.equal(weightOf(pairs, ...c('As Ah')), 1);
  assert.equal(weightOf(pairs, ...c('9s 9h')), 0);

  const suited = parseRange('A2s+');
  assert.equal(weightOf(suited, ...c('As 5s')), 1);
  assert.equal(weightOf(suited, ...c('As 5h')), 0, 'A5o is not in A2s+');

  const dashed = parseRange('A5s-A2s');
  assert.equal(weightOf(dashed, ...c('As 3s')), 1);
  assert.equal(weightOf(dashed, ...c('As 6s')), 0);
});

test('opening ranges widen as position improves', () => {
  const utg = rangePercent(openRange('UTG', 6));
  const co = rangePercent(openRange('CO', 6));
  const btn = rangePercent(openRange('BTN', 6));
  assert.ok(utg < co, `UTG ${utg} should be tighter than CO ${co}`);
  assert.ok(co < btn, `CO ${co} should be tighter than BTN ${btn}`);
  assert.ok(btn > 0.35 && btn < 0.6, `button range ${btn} is outside the sane band`);
  assert.ok(utg > 0.08 && utg < 0.25, `UTG range ${utg} is outside the sane band`);
});

// ── Hand reading ──────────────────────────────────────────────────────────

test('top pair, flush draws and outs are named correctly', () => {
  const s = analyseStrength(c('As Ks'), c('Ah 7s 2d'));
  assert.match(s.label, /Top pair/);
  assert.equal(s.straightDraw, 'none');

  const draw = analyseStrength(c('As Ks'), c('9s 4s 2d'));
  assert.equal(draw.flushDraw, 'nut-draw');
  assert.ok(draw.outs >= 9, `a nut flush draw should have at least 9 outs, got ${draw.outs}`);

  const oesd = analyseStrength(c('9h 8c'), c('7d 6s 2c'));
  assert.equal(oesd.straightDraw, 'open-ended');
});

// ── Odds ──────────────────────────────────────────────────────────────────

test('pot odds and minimum defence frequency', () => {
  assert.equal(potOdds(10, 20), 1 / 3);
  assert.equal(potOdds(0, 20), 0);
  assert.ok(Math.abs(minDefenceFrequency(1) - 0.5) < 1e-9);
  assert.ok(Math.abs(minDefenceFrequency(0.5) - 2 / 3) < 1e-9);
});

// ── Decisions ─────────────────────────────────────────────────────────────

const baseSpot = {
  hero: c('As Ad'),
  board: [],
  potBB: 1.5,
  // Preflop the big blind is live, so everyone but the big blind is facing a
  // bet of one. It used to be 0 here, which is not a spot that exists — and
  // "folding for free is never right" turned that fiction into a failure.
  toCallBB: 1,
  heroStackBB: 100,
  effectiveStackBB: 100,
  position: 'BTN',
  seats: 6,
  villains: 1,
  villainPosition: null,
  villainWasAggressor: false,
  villainCalledPreflop: false,
  villainAggression: 0,
  facingPreflopRaise: false,
  facingThreeBet: false,
  style: 'balanced',
  readConfidence: 1,
  simIterations: 8000,
  seed: 99,
};

test('aces open from the button', () => {
  const d = decide(baseSpot);
  assert.equal(d.action, 'RAISE');
  assert.ok(d.sizeBB >= 2 && d.sizeBB <= 4);
  assert.equal(d.street, 'preflop');
});

test('72 offsuit folds under the gun', () => {
  const d = decide({ ...baseSpot, hero: c('7h 2c'), position: 'UTG' });
  assert.equal(d.action, 'FOLD');
});

test('a short stack jams rather than min-raising', () => {
  const d = decide({ ...baseSpot, effectiveStackBB: 10, heroStackBB: 10 });
  assert.equal(d.action, 'ALL-IN');
  assert.equal(d.sizeBB, 10);
});

test('a hopeless river call is folded, and the EV explains why', () => {
  const d = decide({
    ...baseSpot,
    hero: c('7h 2c'),
    board: c('As Kd Qh Jc 9s'),
    potBB: 20,
    toCallBB: 15,
    villainWasAggressor: true,
    villainAggression: 1,
  });
  assert.equal(d.action, 'FOLD');
  assert.equal(d.ev, 0);
  assert.ok(d.requiredEquity > 0.4);
  assert.ok(d.reasons.length > 0);
});

test('the nuts on the river is a value raise, not a call', () => {
  const d = decide({
    ...baseSpot,
    hero: c('As Ks'),
    board: c('Qs Js Ts 4d 2c'),
    potBB: 20,
    toCallBB: 8,
    villainWasAggressor: true,
    villainAggression: 1,
  });
  assert.ok(d.action === 'RAISE' || d.action === 'ALL-IN', `expected a raise, got ${d.action}`);
  assert.ok(d.equity > 0.95);
  assert.ok(d.ev > 0);
});

test('risk style moves the threshold, not the maths', () => {
  const spot = {
    ...baseSpot,
    hero: c('Ah Qd'),
    position: 'HJ',
  };
  const tight = decide({ ...spot, style: 'conservative' });
  const loose = decide({ ...spot, style: 'aggressive' });
  // Both see the same equity; only the action gate differs.
  assert.ok(Math.abs(tight.equity - loose.equity) < 0.05);
  assert.ok(['FOLD', 'RAISE'].includes(tight.action));
  assert.equal(loose.action, 'RAISE');
});

// ── Never fold for nothing ────────────────────────────────────────────────
//
// When there is no bet to call, checking is free and can only gain — you keep
// the hand's equity, you see the next card, you might win at showdown. Folding
// gives all of it away to save nothing. There is no hand and no position where
// it is right, and the client itself had to step in and ask whether we were
// sure, which is where this came from.

test('the worst hand in poker checks rather than folding when it is free', () => {
  // 72o in the big blind after a family limp pot. The old rule only caught
  // this in the big blind; every other seat could still muck a free flop.
  const bb = decide({ ...baseSpot, hero: c('7h 2c'), position: 'BB', toCallBB: 0, potBB: 5 });
  assert.equal(bb.action, 'CHECK');
  assert.equal(bb.sizeBB, 0);
});

test('no position can fold a free flop', () => {
  for (const position of ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']) {
    const d = decide({ ...baseSpot, hero: c('7h 2c'), position, toCallBB: 0, potBB: 5 });
    assert.notEqual(d.action, 'FOLD', `${position} folded with nothing to call`);
  }
});

test('no street can fold a free card either', () => {
  const boards = { flop: c('As Kd 9c'), turn: c('As Kd 9c 4h'), river: c('As Kd 9c 4h 2s') };
  for (const [street, board] of Object.entries(boards)) {
    const d = decide({ ...baseSpot, hero: c('7h 2c'), board, toCallBB: 0, potBB: 8, position: 'BB' });
    assert.notEqual(d.action, 'FOLD', `folded on the ${street} with nothing to call`);
  }
});

test('a real bet is still folded to', () => {
  // The rule must not have quietly turned every fold into a check.
  const d = decide({ ...baseSpot, hero: c('7h 2c'), board: c('As Kd 9c'), toCallBB: 6, potBB: 8, position: 'BB' });
  assert.equal(d.action, 'FOLD');
});

test('the reasoning says why it checked, not just that it did', () => {
  const d = decide({ ...baseSpot, hero: c('7h 2c'), position: 'UTG', toCallBB: 0, potBB: 5 });
  assert.equal(d.action, 'CHECK');
  assert.ok(
    d.reasons.some((r) => /no bet to you|free/i.test(r)),
    `no reason explained the check: ${JSON.stringify(d.reasons)}`,
  );
});

// ── Positions around the button ───────────────────────────────────────────
//
// The highest-consequence arithmetic in the app, and nothing was checking it.
// Every preflop chart lookup is keyed on the answer, and being one seat out
// does not fail — it quietly plays UTG's range on the button.

/** Seat index → position, as a plain object, for readable assertions. */
const posOf = (ring, dealtRing, dealerRingIdx) =>
  Object.fromEntries(assignPositions(ring, dealtRing, dealerRingIdx).positions);

test('six-handed positions count clockwise from the button', () => {
  const ring = [0, 1, 2, 3, 4, 5];
  assert.deepEqual(posOf(ring, ring, 0), { 0: 'BTN', 1: 'SB', 2: 'BB', 3: 'UTG', 4: 'HJ', 5: 'CO' });
  // Move the button one seat and everything rotates with it.
  assert.deepEqual(posOf(ring, ring, 3), { 3: 'BTN', 4: 'SB', 5: 'BB', 0: 'UTG', 1: 'HJ', 2: 'CO' });
});

test('heads-up, the button is the small blind', () => {
  const ring = [2, 5];
  assert.deepEqual(posOf(ring, ring, 0), { 2: 'BTN', 5: 'BB' });
});

test('players who are not in the hand do not take up a position', () => {
  // Six seats, two of them sitting out. The four who are dealt in play
  // four-handed positions, not six-handed ones.
  const ring = [0, 1, 2, 3, 4, 5];
  const dealt = [0, 2, 3, 5];
  assert.deepEqual(posOf(ring, dealt, 0), { 0: 'BTN', 2: 'SB', 3: 'BB', 5: 'CO' });
});

test('a dead button counts from the nearest seat that is in the hand', () => {
  // The exact failure from a live table: the chip landed on a seat that was
  // sitting out, and the whole position map was abandoned — which stopped the
  // loop with "the dealer button was not found" while also reporting that it
  // had been found. A button on an out player is ordinary poker.
  const ring = [0, 1, 2, 3, 4, 5];
  const dealt = [0, 2, 3, 5];

  const assigned = assignPositions(ring, dealt, 1); // seat 1 is not dealt in
  assert.equal(assigned.deadButton, true);
  assert.equal(assigned.positions.size, 4, 'every dealt-in seat must still get a position');
  // Walking back from seat 1 reaches seat 0, so the answer matches a live
  // button there — the acting order after it is what a position describes.
  assert.deepEqual(Object.fromEntries(assigned.positions), { 0: 'BTN', 2: 'SB', 3: 'BB', 5: 'CO' });
});

test('the walk-back wraps around the top of the ring', () => {
  const ring = [0, 1, 2, 3];
  const dealt = [1, 2, 3];
  const assigned = assignPositions(ring, dealt, 0); // seat 0 is out; walk back to 3
  assert.equal(assigned.deadButton, true);
  assert.deepEqual(Object.fromEntries(assigned.positions), { 3: 'BTN', 1: 'SB', 2: 'BB' });
});

test('a live button is not reported as a dead one', () => {
  const ring = [0, 1, 2];
  assert.equal(assignPositions(ring, ring, 1).deadButton, false);
});

test('nothing is invented when there is nobody to deal positions to', () => {
  const ring = [0, 1, 2, 3];
  // Nobody in the hand at all.
  assert.equal(assignPositions(ring, [], 0).positions.size, 0);
  // One player is not a hand.
  assert.equal(assignPositions(ring, [2], 0).positions.size, 0);
  // A button index that is not in the ring.
  assert.equal(assignPositions(ring, ring, -1).positions.size, 0);
  assert.equal(assignPositions(ring, ring, 99).positions.size, 0);
});

test('every dealt-in seat gets exactly one position, at every table size', () => {
  for (let size = 2; size <= 9; size++) {
    const ring = Array.from({ length: size }, (_, i) => i);
    for (let button = 0; button < size; button++) {
      const { positions } = assignPositions(ring, ring, button);
      assert.equal(positions.size, size, `${size}-handed, button ${button}`);
      const names = [...positions.values()];
      assert.equal(new Set(names).size, size, `${size}-handed, button ${button}: duplicated a position`);
      assert.equal(positions.get(ring[button]), 'BTN', `${size}-handed: the button seat must be BTN`);
    }
  }
});

// ── Reading the client's own preset labels ────────────────────────────────
//
// The built-in preset lists are what this client was *expected* to render.
// Matching against them is guesswork, and a preset resolved from a label the
// page does not actually show is a preset that cannot be clicked — which is
// exactly how folds and calls kept working while every raise failed.

test('the wordings a client might use for a pot fraction all parse', () => {
  for (const [label, fraction] of [
    ['Pot', 1],
    ['POT', 1],
    ['75%', 0.75],
    ['50 %', 0.5],
    ['33%', 0.33],
    ['1/2', 0.5],
    ['3/4', 0.75],
    ['2/3', 2 / 3],
    ['1 / 2', 0.5],
  ]) {
    const p = parsePresetLabel(label);
    assert.ok(p, `"${label}" was not understood`);
    assert.ok(Math.abs(p.potFraction - fraction) < 1e-9, `"${label}" priced at ${p.potFraction}`);
    assert.equal(p.label, label, 'the label must survive verbatim — it is what gets clicked');
  }
});

test('big-blind multiples parse, in both spellings', () => {
  for (const [label, bb] of [
    ['2BB', 2],
    ['2.5BB', 2.5],
    ['3 bb', 3],
    ['2.5x', 2.5],
    ['3X', 3],
  ]) {
    const p = parsePresetLabel(label);
    assert.ok(p, `"${label}" was not understood`);
    assert.equal(p.bb, bb);
  }
});

test('every way a client says all-in is recognised as one', () => {
  for (const label of ['Max', 'MAX', 'All in', 'All-in', 'Allin', 'Shove', 'Jam']) {
    const p = parsePresetLabel(label);
    assert.ok(p, `"${label}" was not understood`);
    assert.equal(p.allIn, true, `"${label}" should be an all-in`);
  }
});

test('a label that cannot be priced is not offered at all', () => {
  // An unrecognised label is a button whose size is unknown, and betting an
  // unknown size is the thing this whole file exists to prevent.
  for (const label of ['', '   ', 'Raise', 'Bet', 'Fold', '?', 'Auto', '0%', '1/0']) {
    assert.equal(parsePresetLabel(label), null, `"${label}" should not have been priced`);
  }
});

test('a screen with no readable presets falls back rather than reporting none', () => {
  // null, not an empty array: "the client offers no presets" and "I could not
  // read the ones it offers" call for different behaviour, and collapsing them
  // would silently drop the built-in list.
  assert.equal(presetsFromLabels([]), null);
  assert.equal(presetsFromLabels(['Raise', 'Fold']), null);

  const some = presetsFromLabels(['Fold', '1/2', 'Pot', 'All in']);
  assert.equal(some.length, 3);
  assert.deepEqual(some.map((p) => p.label), ['1/2', 'Pot', 'All in']);
});

test('sizes are priced against the labels actually on screen', () => {
  // A client that writes fractions instead of percentages. The built-in list
  // would find nothing here and every raise would fail.
  const presets = presetsFromLabels(['1/3', '1/2', '3/4', 'Pot', 'All in']);

  const half = describeSizing('BET', 5, 10, 'flop', 100, presets);
  assert.equal(half.preset, '1/2', 'it should click the button the client renders');

  const potted = describeSizing('BET', 10, 10, 'turn', 100, presets);
  assert.equal(potted.preset, 'Pot');

  // And an all-in has somewhere to go postflop, which with the built-in list
  // it does not — that list has no Max after the flop.
  const shove = describeSizing('ALL-IN', 80, 20, 'river', 80, presets);
  assert.equal(shove.preset, 'All in');
});

test('an all-in with no all-in button says to type it rather than picking Pot', () => {
  const presets = presetsFromLabels(['1/2', '3/4', 'Pot']);
  const shove = describeSizing('ALL-IN', 80, 20, 'river', 80, presets);
  assert.equal(shove.preset, null, 'Pot is not a shove and must not stand in for one');
  assert.equal(shove.exactBB, 80);
});

// ── Sizing, in the client's own buttons ───────────────────────────────────

test('preflop sizes map onto the big-blind presets', () => {
  const exact = describeSizing('RAISE', 2.5, 1.5, 'preflop', 100);
  assert.equal(exact.preset, '2.5BB');
  assert.match(exact.instruction, /2\.5BB/);

  // 2.4bb is 4% off the 2.5BB button — well inside the tolerance.
  const near = describeSizing('RAISE', 2.4, 1.5, 'preflop', 100);
  assert.equal(near.preset, '2.5BB');
  assert.ok(near.drift < 0.1);
});

test('a 3-bet has no preset close enough, so it says to type it', () => {
  const threeBet = describeSizing('RAISE', 7.5, 3.5, 'preflop', 100);
  assert.equal(threeBet.preset, null, 'no preflop preset is within 20% of 7.5bb');
  assert.match(threeBet.instruction, /Type 7\.5/);
});

test('postflop sizes map onto the pot-fraction presets', () => {
  // Half of a 10bb pot is exactly the 50% button.
  const half = describeSizing('BET', 5, 10, 'flop', 100);
  assert.equal(half.preset, '50%');

  // Three quarters of a 12bb pot is 9 — the 75% button.
  const threeQuarters = describeSizing('BET', 9, 12, 'turn', 100);
  assert.equal(threeQuarters.preset, '75%');

  // A tiny stab into a big pot matches nothing sensible.
  const tiny = describeSizing('BET', 1, 40, 'river', 100);
  assert.equal(tiny.preset, null);
});

test('an all-in preflop is the Max button', () => {
  const jam = describeSizing('ALL-IN', 14, 1.5, 'preflop', 14);
  assert.equal(jam.preset, 'Max');

  // A "raise" for 99% of the stack is a jam, whatever it was labelled.
  const effectivelyAllIn = describeSizing('RAISE', 13.9, 1.5, 'preflop', 14);
  assert.equal(effectivelyAllIn.preset, 'Max');
});

test('an all-in postflop names the slider, because there is no Max button', () => {
  // Stake offers 33/50/75/Pot after the flop and no all-in preset, so telling
  // the user to click one would be pointing at something not on screen.
  const jam = describeSizing('ALL-IN', 40, 12, 'turn', 40);
  assert.equal(jam.preset, null);
  assert.match(jam.instruction, /slider/i);
  assert.match(jam.instruction, /40bb/);
});

test('the passive actions name their own button', () => {
  assert.match(describeSizing('FOLD', 0, 10, 'flop', 100).instruction, /Fold/);
  assert.match(describeSizing('CHECK', 0, 10, 'flop', 100).instruction, /Check/);
  assert.match(describeSizing('CALL', 3, 10, 'flop', 100).instruction, /Call \(3bb\)/);
});

test('a low-confidence read is flagged in the output', () => {
  const d = decide({ ...baseSpot, readConfidence: 0.4 });
  assert.ok(d.confidence < 0.75, `confidence should be dragged down, got ${d.confidence}`);
  assert.ok(d.reasons.some((r) => /confidence/i.test(r)));
});

// ── Bet sizing is read against the pot it was bet into ────────────────────
//
// The table reader adds the current street's bets to the pot before handing it
// over, because pot odds computed against a pot missing the bet you are being
// asked to call are wrong. But that made every *other* consumer wrong instead:
// dividing the bet by the inclusive figure reported a pot-sized bet as half
// pot, and the "large bet" branch of the range estimator — the one that reads a
// big barrel as a strong range — needed a 5.7x overbet to reach, so it never
// ran at all.

test('a pot-sized bet reads as a pot-sized bet', () => {
  // Villain bets 10 into 10. The reader hands over a pot of 20 and a call of 10.
  assert.ok(Math.abs(betToPotRatio(10, 20) - 1) < 1e-9);
  assert.ok(Math.abs(betToPotRatio(5, 15) - 0.5) < 1e-9);
  assert.ok(Math.abs(betToPotRatio(3, 12) - 1 / 3) < 1e-9);
  assert.equal(betToPotRatio(0, 20), 0);
});

test('a big bet narrows the range it is read as coming from', () => {
  const range = (toCall, pot) =>
    estimateVillainRange({
      position: 'CO',
      seats: 6,
      wasPreflopAggressor: true,
      calledPreflop: false,
      streetAggression: 1,
      betToPot: betToPotRatio(toCall, pot),
      street: 'flop',
    });

  const small = rangePercent(range(2, 8)); // a third of the pot
  const big = rangePercent(range(10, 20)); // pot sized
  assert.ok(big < small, `a pot bet should read tighter than a small one (${big} vs ${small})`);
  // The tight branch has to be reachable at all — it used to need a 5.7x overbet.
  assert.ok(big < 0.1, `a pot-sized bet should read as a strong range, got ${(big * 100).toFixed(0)}%`);
});

// ── Villain ranges are never empty ────────────────────────────────────────
//
// The big blind never opens the pot, so its opening range is deliberately
// empty — and the villain estimator used to reach for exactly that whenever the
// opponent was in the big blind, which is the single most common opponent there
// is. An empty range falls through the equity solver as "any two cards": the
// widest possible read, and the one that talks you into every call.

test('every seat produces a villain range with hands in it', () => {
  for (const position of ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']) {
    for (const [wasAggressor, called] of [
      [true, false],
      [false, true],
      [false, false],
    ]) {
      const r = estimateVillainRange({
        position,
        seats: 6,
        wasPreflopAggressor: wasAggressor,
        calledPreflop: called,
        streetAggression: 0,
        betToPot: 0,
        street: 'flop',
      });
      const pct = rangePercent(r);
      assert.ok(pct > 0.01, `${position} (aggressor=${wasAggressor}) produced a ${(pct * 100).toFixed(1)}% range`);
      assert.ok(pct < 1, `${position} produced every hand in the deck`);
    }
  }
});

test('a big blind that called holds a defending range, not every hand', () => {
  const r = estimateVillainRange({
    position: 'BB',
    seats: 6,
    wasPreflopAggressor: false,
    calledPreflop: true,
    streetAggression: 0,
    betToPot: 0,
    street: 'flop',
  });
  const pct = rangePercent(r);
  // Wide, because a big blind defends wide — but not all 1326 combos.
  assert.ok(pct > 0.2 && pct < 0.75, `BB defend range should be wide but real, got ${(pct * 100).toFixed(0)}%`);
});

// ── Fold equity comes off the board, not off a straight line ──────────────

const BB_DEFEND = parseRange(
  '22-99, A2s-ATs, K2s+, Q6s+, J7s+, T7s+, 96s+, 85s+, 75s+, 64s+, 54s, A8o-AJo, KTo+, QTo+, JTo, T9o',
);

const foldsTo = (boardText, betToPot = 0.33, villains = 1) =>
  modelResponse({ villain: BB_DEFEND, hero: c('Kh 9d'), board: c(boardText), betToPot, villains }).foldEquity;

test('a dry ace-high board folds out far more than a connected low one', () => {
  const dry = foldsTo('As 7d 2c');
  const wet = foldsTo('9s 8s 7d');
  assert.ok(dry > 0.45, `a third-pot stab at A72r should fold out plenty, got ${(dry * 100).toFixed(0)}%`);
  assert.ok(wet < 0.3, `987 with a flush draw should barely fold, got ${(wet * 100).toFixed(0)}%`);
  assert.ok(dry - wet > 0.2, 'the two boards must not produce similar answers');
});

test('bigger bets fold out more of the same range', () => {
  const board = 'As 7d 2c';
  const third = foldsTo(board, 0.33);
  const pot = foldsTo(board, 1);
  const over = foldsTo(board, 2);
  assert.ok(pot > third, `pot-sized should fold more than a third (${pot} vs ${third})`);
  assert.ok(over > pot, `an overbet should fold more than pot (${over} vs ${pot})`);
});

test('every extra opponent is another player who has to fold', () => {
  const heads = foldsTo('As 7d 2c', 0.5, 1);
  const three = foldsTo('As 7d 2c', 0.5, 3);
  assert.ok(three < heads, 'three opponents cannot be as easy to fold out as one');
  // But they do not fold independently either: the same board misses the same
  // ranges, so the raw power `heads^3` is a floor the damped exponent sits
  // above. Independence was the old model, and it priced multiway bets so
  // pessimistically the engine stopped making them.
  assert.ok(three > heads ** 3 + 1e-9, 'the independence floor is a floor, not the estimate');
  assert.ok(Math.abs(three - heads ** (1 + 0.7 * 2)) < 1e-9, 'the damped exponent is the model');
});

test('the range that continues is stronger than the range that was bet into', () => {
  const model = modelResponse({
    villain: BB_DEFEND,
    hero: c('Kh 9d'),
    board: c('As 7d 2c'),
    betToPot: 0.75,
    villains: 1,
  });
  assert.ok(model.continuing, 'something has to continue against three quarters of the pot');

  const vsAll = handEquity(c('Kh 9d'), c('As 7d 2c'), 1, { villainRanges: [BB_DEFEND], iterations: 20000, seed: 5 });
  const vsCalled = handEquity(c('Kh 9d'), c('As 7d 2c'), 1, {
    villainExpansions: [model.continuing],
    iterations: 20000,
    seed: 5,
  });
  assert.ok(
    vsCalled.equity < vsAll.equity - 0.05,
    `king high must do worse against the hands that call (${vsCalled.equity}) than against all of them (${vsAll.equity})`,
  );
});

// ── The continuation bet ──────────────────────────────────────────────────
//
// The old engine asked "is my hand good enough to bet?" and so never bet
// anything that was not already winning. That threw away the whole of the
// continuation bet — a raise before the flop and an ace-high board is a pot you
// take away most of the time you ask for it, with any two cards.

const cbetSpot = {
  ...baseSpot,
  potBB: 6,
  toCallBB: 0,
  villainPosition: 'BB',
  villainWasAggressor: false,
  villainCalledPreflop: true,
  heroWasAggressor: true,
  simIterations: 12000,
};

test('air continuation-bets a dry ace-high board', () => {
  const d = decide({ ...cbetSpot, hero: c('Kh 9d'), board: c('As 7d 2c') });
  assert.equal(d.action, 'BET', `expected a c-bet, got ${d.action}: ${JSON.stringify(d.reasons)}`);
  // Small, because nothing is drawing and there is nothing to charge for.
  assert.ok(d.sizeBB <= 6 * 0.45, `a dry board should take a small size, got ${d.sizeBB}bb into 6`);
  assert.ok(d.equity < 0.55, 'this is a bluff, not a value bet');
});

test('the same air checks on a board that hit the calling range', () => {
  const d = decide({ ...cbetSpot, hero: c('Kh 9d'), board: c('Ts 9h 8c') });
  assert.equal(d.action, 'CHECK', `expected a check, got ${d.action} ${d.sizeBB}bb: ${JSON.stringify(d.reasons)}`);
});

test('a made hand still bets, and bets bigger than the bluff does', () => {
  const bluff = decide({ ...cbetSpot, hero: c('Kh 9d'), board: c('As 7d 2c') });
  const value = decide({ ...cbetSpot, hero: c('Ac Kd'), board: c('As 7d 2c') });
  assert.equal(value.action, 'BET');
  assert.ok(value.sizeBB > bluff.sizeBB, `value should size up (${value.sizeBB}bb vs ${bluff.sizeBB}bb)`);
});

test('checking is not treated as worth nothing', () => {
  // The old rule compared a bet against zero, which is what made every marginal
  // bet look free. A hand with real equity that cannot profitably bet must show
  // the equity it keeps by checking.
  const d = decide({ ...cbetSpot, hero: c('Kh 9d'), board: c('Ts 9h 8c') });
  assert.equal(d.action, 'CHECK');
  assert.ok(d.ev > 0, `checking with equity in a 6bb pot is worth something, got ${d.ev}`);
});

// ── Committing rather than leaving a token stack ──────────────────────────

test('a raise that would leave a token stack behind is just an all-in', () => {
  // 10bb behind, raising to 7.5 leaves 2.5 — a raise nobody folds to, held by a
  // stack too short to fold with.
  assert.equal(commitSize(7.5, 10, 11.5), 10);
  // Deep, the same raise keeps its size.
  assert.equal(commitSize(7.5, 100, 11.5), 7.5);
});

test('a short stack facing a raise jams instead of raising to most of it', () => {
  const d = decide({
    ...baseSpot,
    hero: c('Ah Jh'),
    heroStackBB: 10,
    effectiveStackBB: 10,
    potBB: 4,
    toCallBB: 2.5,
    facingPreflopRaise: true,
    villainPosition: 'CO',
    position: 'BTN',
  });
  assert.equal(d.action, 'ALL-IN', `expected a re-jam, got ${d.action} ${d.sizeBB}bb`);
  assert.equal(d.sizeBB, 10);
});

test('a hand outside the re-jam range still folds', () => {
  const d = decide({
    ...baseSpot,
    hero: c('7h 2c'),
    heroStackBB: 10,
    effectiveStackBB: 10,
    potBB: 4,
    toCallBB: 2.5,
    facingPreflopRaise: true,
    villainPosition: 'CO',
    position: 'BTN',
  });
  assert.equal(d.action, 'FOLD');
});

// ── Realised equity ───────────────────────────────────────────────────────

test('realised equity costs the marginal hands and leaves the extremes alone', () => {
  assert.equal(realiseEquity(0.5, 1), 0.5, 'a factor of one changes nothing');
  assert.ok(realiseEquity(0.5, 0.84) < 0.5, 'a marginal hand out of position realises less');
  // The nuts realise everything, and a hand with nothing has nothing to lose.
  assert.ok(realiseEquity(0.99, 0.84) > 0.98);
  assert.ok(realiseEquity(0.01, 0.84) > 0.005);
  assert.ok(realiseEquity(0.5, 0.84) < realiseEquity(0.85, 0.84), 'it must stay monotonic in equity');
});

// ── Preflop frequencies actually reach the mixer ──────────────────────────

test('an opening range carried at a frequency offers the alternative', () => {
  // The mixing layer can only mix into a line the engine put on the record. The
  // open branch offered none, so every chart weight below 1 was played as if it
  // were 1 and the frequency in the chart meant nothing.
  const mixed = decide({ ...baseSpot, hero: c('Ah 5h'), position: 'CO' });
  if (mixed.action === 'RAISE' && mixed.chartWeight < 0.95) {
    assert.ok(mixed.alternatives.length > 0, 'a frequency hand must offer something to mix into');
  }
  // A hand the chart always opens does not need one.
  const always = decide({ ...baseSpot, hero: c('As Ad'), position: 'CO' });
  assert.equal(always.action, 'RAISE');
});

// ── Board texture ─────────────────────────────────────────────────────────

test('texture separates the boards a player would play differently', () => {
  const dry = analyseTexture(c('As 7d 2c'));
  const wet = analyseTexture(c('Qs Js Ts'));
  assert.ok(dry.rainbow && !dry.paired);
  assert.ok(dry.wetness < 0.35, `A72r should be dry, got ${dry.wetness}`);
  assert.ok(wet.wetness > 0.7, `QJTss should be soaking, got ${wet.wetness}`);
  assert.ok(dry.aggressorAdvantage > 0, 'an ace-high board belongs to whoever raised');
  assert.ok(analyseTexture(c('7s 6d 5c')).aggressorAdvantage < 0, 'a low connected board does not');

  const paired = analyseTexture(c('4h 4d 2s'));
  assert.ok(paired.paired && !paired.tripsOnBoard);
  assert.ok(analyseTexture(c('4h 4d 4s')).tripsOnBoard);
  assert.ok(analyseTexture(c('Ah Kh 2h')).monotone);
  assert.ok(analyseTexture(c('Ah Kh 2c')).twoTone);
});

test('wet boards ask for a bigger bet than dry ones', () => {
  const dry = textureBetFraction(analyseTexture(c('As 7d 2c')), 2);
  const wet = textureBetFraction(analyseTexture(c('Qs Js Ts')), 2);
  assert.ok(wet > dry + 0.2, `wet should size up (${wet} vs ${dry})`);
  assert.ok(dry >= 0.25 && wet <= 1);
});

// ── The range that bets, on this board ────────────────────────────────────
//
// The chart lookup could say "a pot-sized bet means a tight range" but never
// which tight range, because it had never seen the board. Holding trip nines
// on J-8-9-9-K against a pot-sized jam, it assigned villain TT+/AQs+/AKo —
// hands that mostly lose to trips — and reported 82% equity on a board where
// the money going in is boats and a straight.

const ARRIVING = estimateVillainRange({
  position: 'BTN', seats: 2, wasPreflopAggressor: true, calledPreflop: false,
  streetAggression: 1, betToPot: 1, street: 'river', ignoreStreetAction: true,
});

const betRange = (hero, board, betToPot) =>
  bettingRange({ villain: ARRIVING, hero: c(hero), board: c(board), betToPot, streetsToCome: 5 - c(board).length });

test('a range arriving on the street is not narrowed twice for the same bet', () => {
  const narrowed = estimateVillainRange({
    position: 'BTN', seats: 2, wasPreflopAggressor: true, calledPreflop: false,
    streetAggression: 1, betToPot: 1, street: 'river',
  });
  assert.ok(rangePercent(ARRIVING) > rangePercent(narrowed),
    'ignoreStreetAction must return the wider, pre-action range');
});

test('bigger bets come from narrower ranges', () => {
  const small = betRange('9h Ac', 'Jc 8s 9s 9d Kd', 0.33);
  const pot = betRange('9h Ac', 'Jc 8s 9s 9d Kd', 1);
  const over = betRange('9h Ac', 'Jc 8s 9s 9d Kd', 2);
  assert.ok(small.combos.length > pot.combos.length, 'a third-pot bet is wider than a pot bet');
  assert.ok(pot.combos.length > over.combos.length, 'a pot bet is wider than an overbet');
});

test('the betting range is polarised, not just the top of the range', () => {
  // Some of what bets has to be worse than the hands that check, or there is
  // nothing to call down. A range with no bluffs makes every call a mistake.
  const r = betRange('9h Ac', 'Jc 8s 9s 9d Kd', 1);
  const board = c('Jc 8s 9s 9d Kd');
  const scores = r.combos.map((combo) => evaluateCards([...combo, ...board]));
  const best = Math.max(...scores);
  const worst = Math.min(...scores);
  assert.ok(categoryOf(best) >= TWO_PAIR, 'the top of a betting range should be a real hand');
  assert.ok(categoryOf(worst) < categoryOf(best), 'a betting range with no weak hands is not polarised');
});

test('a board that makes the nuts prices trips lower than a chart does', () => {
  const hero = c('9h Ac');
  const board = c('Jc 8s 9s 9d Kd');
  const charted = estimateVillainRange({
    position: 'BTN', seats: 2, wasPreflopAggressor: true, calledPreflop: false,
    streetAggression: 1, betToPot: 1, street: 'river',
  });
  const vsChart = handEquity(hero, board, 1, { villainRanges: [charted], iterations: 30000, seed: 5 });
  const vsBoard = handEquity(hero, board, 1, { villainExpansions: [betRange('9h Ac', 'Jc 8s 9s 9d Kd', 1)], iterations: 30000, seed: 5 });
  assert.ok(vsBoard.equity < vsChart.equity - 0.08,
    `board-aware should be materially more pessimistic (${vsBoard.equity} vs ${vsChart.equity})`);
});

test('the nuts stay the nuts however the range is built', () => {
  // The narrowing must not turn a hand that cannot lose into a fold.
  const r = betRange('Qh Th', 'Jc 9s 8d 2c 3h', 1);
  const eq = handEquity(c('Qh Th'), c('Jc 9s 8d 2c 3h'), 1, { villainExpansions: [r], iterations: 20000, seed: 5 });
  assert.ok(eq.equity > 0.9, `a straight on this board should still be way ahead, got ${eq.equity}`);
});

test('preflop has no board to read, so no betting range is built', () => {
  assert.equal(bettingRange({ villain: ARRIVING, hero: c('As Ks'), board: [], betToPot: 1, streetsToCome: 5 }), null);
});

// ── The dead button, as it was actually dealt (2026-12-01, Madison #1) ───────
//
// The chip sat on a player who was sitting out. The reader matched it to the
// nearest seat *in the hand* — the next one round — so every position moved by
// one: hero, posting the big blind, was "SB"; the seat that straddled was
// "BB", and its 2bb read as a raise that pocket nines folded to. The reader
// now names the seat from the client's own dealer-spot markup, in the hand or
// not, and this rule counts back from there. These are the real seats.
test('a button on a sitting-out seat leaves the blinds where they were posted', () => {
  // Clockwise by the client's own seat numbers; values are the reader's indexes.
  const ring = [1, 5, 2, 6, 8, 7, 3, 4, 0];
  const dealt = [5, 6, 8, 7, 4, 0]; // 1 reserved, 2 sitting out (and holding the chip), 3 empty
  const HERO = 8;
  const right = posOf(ring, dealt, ring.indexOf(2));
  assert.equal(right[6], 'SB', 'the seat that posted the small blind');
  assert.equal(right[HERO], 'BB', 'hero posted the big blind');
  assert.equal(right[7], 'UTG', 'the straddle sits under the gun');
  assert.equal(right[5], 'BTN', 'the last seat in the hand before the chip acts last');
  assert.equal(assignPositions(ring, dealt, ring.indexOf(2)).deadButton, true);
  // What the nearest-dealt-seat guess produced: one seat round, for everybody.
  const wrong = posOf(ring, dealt, ring.indexOf(6));
  assert.equal(wrong[HERO], 'SB');
  assert.equal(wrong[7], 'BB');
});
