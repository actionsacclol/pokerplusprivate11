import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actionHumanize,
  breakDurationMs,
  DEFAULT_HUMANIZE,
  DEFAULT_MIX,
  HUMANIZE_PRESETS,
  idleProfile,
  jitterSizeBB,
  makeRng,
  marginalityOf,
  mixFrequency,
  nextBreakAfter,
  pickMixed,
  pollDelay,
  potPressureOf,
  shapeLimit,
  shouldDodgePreset,
  shouldTimeOutFold,
  thinkTime,
} from './.build/poker.mjs';

// The point of the model is that timing stops being a constant. So most of
// what is worth pinning is not a specific number — it is an *ordering*: a fold
// is faster than a shove, the river is slower than preflop, a coin-flip spot is
// slower than an obvious one. Those are the properties that make the loop look
// like a person, and the ones a refactor could silently invert.

const H = (over = {}) => ({ ...DEFAULT_HUMANIZE, ...over });

/** A spot with no snap and no tank, so two calls draw identical noise. */
const QUIET = { snapChance: 0, tankChance: 0 };

const spot = (over = {}) => ({
  action: 'CALL',
  street: 'flop',
  confidence: 0.9,
  equity: 0.6,
  requiredEquity: 0.3,
  potBB: 10,
  effectiveStackBB: 100,
  elapsedMin: 0,
  // Past the warm-up and not rattled, so the base tests measure the spot.
  handsPlayed: 999,
  tiltHandsLeft: 0,
  ...over,
});

const M = (over = {}) => ({ ...DEFAULT_MIX, ...over });

// ── The generator ─────────────────────────────────────────────────────────

test('the seeded generator is uniform-ish and reproducible', () => {
  const a = makeRng(12345);
  const b = makeRng(12345);
  const draws = [];
  for (let i = 0; i < 5000; i++) {
    const v = a();
    assert.equal(v, b(), 'same seed must replay the same stream');
    assert.ok(v >= 0 && v < 1, `draw ${v} outside [0, 1)`);
    draws.push(v);
  }
  const mean = draws.reduce((s, v) => s + v, 0) / draws.length;
  assert.ok(Math.abs(mean - 0.5) < 0.02, `mean ${mean} is not close to 0.5`);
});

test('a zero seed still produces a usable stream', () => {
  // 0 is the "fresh every session" sentinel at the settings layer, but the
  // generator itself must never degenerate to a constant if it sees one.
  const rng = makeRng(0);
  const first = rng();
  assert.ok(first >= 0 && first < 1);
  assert.notEqual(first, rng());
});

// ── Think time ────────────────────────────────────────────────────────────

test('humanisation off returns the flat base and nothing else', () => {
  const rng = makeRng(1);
  for (let i = 0; i < 20; i++) {
    const t = thinkTime(spot(), H({ enabled: false, baseThinkMs: 700 }), rng);
    assert.equal(t.ms, 700);
    assert.equal(t.kind, 'normal');
  }
});

test('folds go in faster than raises, and raises faster than shoves', () => {
  const h = H(QUIET);
  const at = (action) => thinkTime(spot({ action }), h, makeRng(99)).ms;
  assert.ok(at('FOLD') < at('CALL'), 'a fold should be quicker than a call');
  assert.ok(at('CALL') < at('RAISE'), 'a call should be quicker than a raise');
  assert.ok(at('RAISE') < at('ALL-IN'), 'a raise should be quicker than a shove');
});

test('later streets are slower', () => {
  const h = H(QUIET);
  const at = (street) => thinkTime(spot({ street }), h, makeRng(7)).ms;
  assert.ok(at('preflop') < at('flop'));
  assert.ok(at('flop') < at('turn'));
  assert.ok(at('turn') < at('river'));
});

test('a spot that is nearly break-even takes longer than an obvious one', () => {
  const h = H(QUIET);
  const obvious = thinkTime(spot({ equity: 0.92, requiredEquity: 0.2, confidence: 0.99 }), h, makeRng(3)).ms;
  const knifeEdge = thinkTime(spot({ equity: 0.34, requiredEquity: 0.33, confidence: 0.62 }), h, makeRng(3)).ms;
  assert.ok(knifeEdge > obvious, `${knifeEdge}ms should exceed ${obvious}ms`);
});

test('a pot worth most of the stack takes longer than a small one', () => {
  const h = H(QUIET);
  const small = thinkTime(spot({ potBB: 4, effectiveStackBB: 200 }), h, makeRng(5)).ms;
  const big = thinkTime(spot({ potBB: 180, effectiveStackBB: 200 }), h, makeRng(5)).ms;
  assert.ok(big > small, `${big}ms should exceed ${small}ms`);
});

test('a long session drifts slower, and the ramp stops at the horizon', () => {
  const h = H({ ...QUIET, fatiguePct: 0.5, fatigueHorizonMin: 60 });
  const fresh = thinkTime(spot({ elapsedMin: 0 }), h, makeRng(11)).ms;
  const tired = thinkTime(spot({ elapsedMin: 60 }), h, makeRng(11)).ms;
  const exhausted = thinkTime(spot({ elapsedMin: 600 }), h, makeRng(11)).ms;
  assert.ok(tired > fresh);
  assert.equal(exhausted, tired, 'the ramp must saturate rather than run away');
});

test('the floor and ceiling are never crossed', () => {
  const h = H({ minThinkMs: 500, maxThinkMs: 2000, baseThinkMs: 8000, thinkSpread: 1.2, tankChance: 0.5, tankMaxMs: 60_000 });
  const rng = makeRng(4242);
  for (let i = 0; i < 3000; i++) {
    const t = thinkTime(spot({ action: 'ALL-IN', street: 'river' }), h, rng);
    assert.ok(t.ms >= 500 && t.ms <= 2000, `${t.ms}ms escaped the clamp`);
  }
});

test('a snap is near the floor and skips the difficulty terms entirely', () => {
  const h = H({ snapChance: 1, minThinkMs: 300, baseThinkMs: 5000 });
  const rng = makeRng(8);
  for (let i = 0; i < 200; i++) {
    // A river spot for most of the stack, at a hair over indifference — every
    // difficulty term at its maximum. A snap ignores all of them, because the
    // decision was made before the action ever arrived.
    const t = thinkTime(
      { ...spot(), action: 'FOLD', street: 'river', potBB: 200, effectiveStackBB: 200, confidence: 0.5, equity: 0.33, requiredEquity: 0.33 },
      h,
      rng,
    );
    assert.equal(t.kind, 'snap');
    assert.ok(t.ms >= 300 && t.ms <= 560, `${t.ms}ms is not a snap`);
  }
});

test('the snap chance is a rate for the average action, not a ceiling on it', () => {
  // Bias scales the configured chance rather than replacing it, so a raise
  // snaps well under the number in the box and a fold somewhat over it.
  const h = H({ snapChance: 0.2 });
  const rate = (action) => {
    const rng = makeRng(555);
    let n = 0;
    for (let i = 0; i < 4000; i++) if (thinkTime(spot({ action }), h, rng).kind === 'snap') n++;
    return n / 4000;
  };
  assert.ok(rate('RAISE') < 0.12, `raises snapped at ${rate('RAISE')}`);
  assert.ok(rate('FOLD') > 0.28, `folds snapped at ${rate('FOLD')}`);
});

test('a tank lands above the ordinary think and is reported as one', () => {
  const h = H({ snapChance: 0, tankChance: 1, tankMinMs: 4000, tankMaxMs: 6000, maxThinkMs: 30_000 });
  const rng = makeRng(9);
  for (let i = 0; i < 200; i++) {
    const t = thinkTime(spot(), h, rng);
    assert.equal(t.kind, 'tank');
    assert.ok(t.ms >= 4000, `${t.ms}ms is not a tank`);
  }
});

test('snaps favour releases over raises', () => {
  // Same chance, same stream: the bias is the only thing that can differ.
  const h = H({ snapChance: 0.3 });
  const count = (action) => {
    const rng = makeRng(2024);
    let n = 0;
    for (let i = 0; i < 2000; i++) if (thinkTime(spot({ action }), h, rng).kind === 'snap') n++;
    return n;
  };
  assert.ok(count('FOLD') > count('RAISE'), 'folds should snap more often than raises');
});

test('spread of zero removes the noise but keeps the model', () => {
  const h = H({ ...QUIET, thinkSpread: 0 });
  const rng = makeRng(1);
  const first = thinkTime(spot(), h, rng).ms;
  for (let i = 0; i < 50; i++) assert.equal(thinkTime(spot(), h, rng).ms, first);
});

test('the distribution is right-skewed, not symmetric', () => {
  // Human latency has a floor and a tail. A symmetric spread would put the mean
  // on the median; a log-normal one pulls it above.
  const h = H({ ...QUIET, thinkSpread: 0.6, minThinkMs: 0, maxThinkMs: 10 ** 6 });
  const rng = makeRng(31337);
  const draws = [];
  for (let i = 0; i < 20_000; i++) draws.push(thinkTime(spot(), h, rng).ms);
  draws.sort((a, b) => a - b);
  const median = draws[Math.floor(draws.length / 2)];
  const mean = draws.reduce((s, v) => s + v, 0) / draws.length;
  assert.ok(mean > median * 1.05, `mean ${mean} should sit well above median ${median}`);
});

// ── The two difficulty signals ────────────────────────────────────────────

test('marginality peaks at indifference and stays inside 0–1', () => {
  const near = marginalityOf({ confidence: 0.7, equity: 0.5, requiredEquity: 0.5 });
  const far = marginalityOf({ confidence: 0.7, equity: 0.9, requiredEquity: 0.2 });
  assert.ok(near > far);
  for (const m of [near, far, marginalityOf({ confidence: 2, equity: -1, requiredEquity: 5 })]) {
    assert.ok(m >= 0 && m <= 1, `${m} is outside 0–1`);
  }
});

test('pot pressure is the fraction of the stack at risk', () => {
  assert.equal(potPressureOf(0, 100), 0);
  assert.equal(potPressureOf(50, 100), 0.5);
  assert.equal(potPressureOf(500, 100), 1, 'a pot past the stack cannot exceed full pressure');
  assert.equal(potPressureOf(10, 0), 1, 'an unknown stack is treated as fully committed');
});

// ── Polling ───────────────────────────────────────────────────────────────

test('the poll gap jitters but never drops under the loop floor', () => {
  const h = H({ pollJitterPct: 0.9 });
  const rng = makeRng(77);
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const ms = pollDelay(500, h, rng);
    assert.ok(ms >= 400, `${ms}ms is below the 400ms floor`);
    seen.add(ms);
  }
  assert.ok(seen.size > 50, 'the poll gap is not actually varying');
  assert.equal(pollDelay(100, H({ enabled: false }), rng), 400, 'the floor applies with humanisation off too');
});

// ── Sizing ────────────────────────────────────────────────────────────────

test('size jitter stays inside the bounds that keep the bet legal', () => {
  const h = H({ sizeJitterPct: 0.25 });
  const rng = makeRng(2);
  for (let i = 0; i < 2000; i++) {
    const v = jitterSizeBB(10, h, rng, { minBB: 9, maxBB: 11 });
    assert.ok(v >= 9 && v <= 11, `${v}bb escaped the bounds`);
  }
});

test('size jitter does nothing when it is off, zeroed, or the size is zero', () => {
  const rng = makeRng(2);
  const bounds = { minBB: 0, maxBB: 1000 };
  assert.equal(jitterSizeBB(7.5, H({ enabled: false }), rng, bounds), 7.5);
  assert.equal(jitterSizeBB(7.5, H({ sizeJitterPct: 0 }), rng, bounds), 7.5);
  assert.equal(jitterSizeBB(0, H(), rng, bounds), 0);
});

test('size jitter actually moves the number off the round one', () => {
  const h = H({ sizeJitterPct: 0.06 });
  const rng = makeRng(19);
  const values = new Set();
  for (let i = 0; i < 200; i++) values.add(jitterSizeBB(6, h, rng, { minBB: 0, maxBB: 100 }));
  assert.ok(values.size > 50, 'every bet came out the same size');
  for (const v of values) assert.ok(Math.abs(v - 6) <= 6 * 0.06 + 1e-9, `${v}bb drifted past the margin`);
});

test('an all-in is never talked out of its preset', () => {
  const h = H({ presetDodgeChance: 1 });
  const rng = makeRng(3);
  for (let i = 0; i < 100; i++) {
    assert.equal(shouldDodgePreset('ALL-IN', h, rng), false);
    // Nor is anything that has no size to type in the first place.
    assert.equal(shouldDodgePreset('FOLD', h, rng), false);
    assert.equal(shouldDodgePreset('CHECK', h, rng), false);
    assert.equal(shouldDodgePreset('CALL', h, rng), false);
  }
  assert.equal(shouldDodgePreset('RAISE', h, rng), true);
  assert.equal(shouldDodgePreset('BET', h, rng), true);
  assert.equal(shouldDodgePreset('RAISE', H({ presetDodgeChance: 0 }), rng), false);
  assert.equal(shouldDodgePreset('RAISE', H({ enabled: false, presetDodgeChance: 1 }), rng), false);
});

// ── Breaks ────────────────────────────────────────────────────────────────

test('breaks are off unless asked for, and never land on a fixed schedule', () => {
  const rng = makeRng(6);
  assert.equal(nextBreakAfter(H({ breakEveryHands: 0 }), rng), Infinity);
  assert.equal(nextBreakAfter(H({ enabled: false, breakEveryHands: 40 }), rng), Infinity);

  const h = H({ breakEveryHands: 40, breakHandsJitter: 10 });
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const n = nextBreakAfter(h, rng);
    assert.ok(n >= 30 && n <= 50, `${n} hands is outside the jitter band`);
    assert.ok(Number.isInteger(n));
    seen.add(n);
  }
  assert.ok(seen.size > 5, 'the break interval is not varying');
});

test('a break is at least one hand away even when the jitter would go negative', () => {
  const rng = makeRng(6);
  const h = H({ breakEveryHands: 2, breakHandsJitter: 500 });
  for (let i = 0; i < 500; i++) assert.ok(nextBreakAfter(h, rng) >= 1);
});

test('break length stays inside its range', () => {
  const rng = makeRng(6);
  const h = H({ breakMinMs: 20_000, breakMaxMs: 90_000 });
  for (let i = 0; i < 500; i++) {
    const ms = breakDurationMs(h, rng);
    assert.ok(ms >= 20_000 && ms <= 90_000, `${ms}ms is outside the range`);
  }
});

// ── Page-side config ──────────────────────────────────────────────────────

test('the click profile is absent entirely when humanisation is off', () => {
  assert.equal(actionHumanize(H({ enabled: false }), makeRng(1)), null);
});

test('the click profile never hands the page an inverted range', () => {
  const rng = makeRng(1);
  // A hand-edited settings file can put max below min; `uniform` would collapse
  // to a constant rather than fail, so the inversion has to be caught here.
  const a = actionHumanize(H({ pressMinMs: 200, pressMaxMs: 10, typeKeyMinMs: 90, typeKeyMaxMs: 5, stepGapMinMs: 700, stepGapMaxMs: 0 }), rng);
  assert.ok(a.pressMaxMs >= a.pressMinMs);
  assert.ok(a.typeKeyMaxMs >= a.typeKeyMinMs);
  assert.ok(a.stepGapMaxMs >= a.stepGapMinMs);
});

test('each click draws a fresh page-side seed', () => {
  const rng = makeRng(1);
  const seeds = new Set();
  for (let i = 0; i < 200; i++) seeds.add(actionHumanize(H(), rng).seed);
  assert.ok(seeds.size > 190, 'two clicks in a session would replay the same offsets');
});

// ── Presets ───────────────────────────────────────────────────────────────

test('the presets are ordered from least to most human-looking', () => {
  const { off, subtle, human, distracted } = HUMANIZE_PRESETS;
  assert.equal(off.enabled, false);
  assert.ok(subtle.baseThinkMs < human.baseThinkMs);
  assert.ok(human.baseThinkMs < distracted.baseThinkMs);
  assert.ok(subtle.thinkSpread < human.thinkSpread);
  assert.ok(human.thinkSpread < distracted.thinkSpread);
  assert.ok(subtle.tankChance < distracted.tankChance);
});

test('no preset can sit longer than a client action clock', () => {
  // A "human" pause that outlasts the timer folds the hand rather than
  // disguising it, which is the one way this feature can lose money.
  for (const [name, p] of Object.entries(HUMANIZE_PRESETS)) {
    assert.ok(p.maxThinkMs <= 25_000, `${name} could sit for ${p.maxThinkMs}ms`);
    assert.ok(p.maxThinkMs >= p.minThinkMs, `${name} has an inverted think range`);
    assert.ok(p.tankMaxMs >= p.tankMinMs, `${name} has an inverted tank range`);
    assert.ok(p.breakMaxMs >= p.breakMinMs, `${name} has an inverted break range`);
    assert.ok(p.sizeJitterPct <= 0.25, `${name} jitters sizes into a different strategy`);
  }
});

test('the shipped default is on, and its riskier knobs are not', () => {
  assert.equal(DEFAULT_HUMANIZE.enabled, true);
  // These can cost money rather than just look robotic: dodging a preset needs
  // an amount box that may not exist, a break sits out live hands, and enough
  // timeouts gets you removed from some tables. None should happen to somebody
  // who never opened the section.
  assert.equal(DEFAULT_HUMANIZE.presetDodgeChance, 0);
  assert.equal(DEFAULT_HUMANIZE.breakEveryHands, 0);
  assert.equal(DEFAULT_HUMANIZE.foldTimeoutChance, 0);
  // And the two mixes that can lose a pot rather than a sliver of EV.
  assert.equal(DEFAULT_MIX.allowFold, false);
  assert.equal(DEFAULT_MIX.allowAggression, false);
});

// ── Warm-up and tilt ──────────────────────────────────────────────────────

test('the first hands of a session are slower, and the ramp wears off', () => {
  const h = H({ ...QUIET, warmupHands: 10, warmupPct: 0.5 });
  const at = (handsPlayed) => thinkTime(spot({ handsPlayed }), h, makeRng(21)).ms;
  assert.ok(at(0) > at(5), 'the first hand should be the slowest');
  assert.ok(at(5) > at(9));
  assert.equal(at(10), at(200), 'past the ramp there is nothing left of it');
});

test('a rattled stretch shifts tempo in whichever direction is configured', () => {
  const base = thinkTime(spot(), H({ ...QUIET, tiltPct: 0.4 }), makeRng(22)).ms;
  const slower = thinkTime(spot({ tiltHandsLeft: 3 }), H({ ...QUIET, tiltPct: 0.4 }), makeRng(22)).ms;
  const faster = thinkTime(spot({ tiltHandsLeft: 3 }), H({ ...QUIET, tiltPct: -0.4 }), makeRng(22)).ms;
  assert.ok(slower > base, 'a positive tilt should slow it down');
  assert.ok(faster < base, 'a negative tilt should speed it up');
});

test('a tilt setting can never invert the think into a negative one', () => {
  const rng = makeRng(23);
  for (let i = 0; i < 500; i++) {
    assert.ok(thinkTime(spot({ tiltHandsLeft: 5 }), H({ tiltPct: -5 }), rng).ms >= 0);
  }
});

// ── Session shape ─────────────────────────────────────────────────────────

test('shaping only ever trims a limit, never extends it', () => {
  const h = H({ sessionShapePct: 0.5 });
  const rng = makeRng(24);
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const v = shapeLimit(200, h, rng);
    assert.ok(v <= 200, `${v} overran the limit that was actually asked for`);
    assert.ok(v >= 100, `${v} trimmed past the configured fraction`);
    seen.add(v);
  }
  assert.ok(seen.size > 20, 'every session would end on the same number');
});

test('a disabled limit stays disabled rather than being invented', () => {
  const rng = makeRng(24);
  assert.equal(shapeLimit(0, H({ sessionShapePct: 0.5 }), rng), 0);
  assert.equal(shapeLimit(200, H({ enabled: false }), rng), 200);
  assert.equal(shapeLimit(200, H({ sessionShapePct: 0 }), rng), 200);
});

// ── Walking away from a fold ──────────────────────────────────────────────

test('only a fold facing a bet is ever left to the clock', () => {
  const h = H({ foldTimeoutChance: 1 });
  const rng = makeRng(25);
  assert.equal(shouldTimeOutFold('FOLD', 3, h, rng), true);
  // A timeout with nothing to call checks rather than folds, which throws away
  // a free card for no realism at all.
  assert.equal(shouldTimeOutFold('FOLD', 0, h, rng), false);
  for (const action of ['CHECK', 'CALL', 'BET', 'RAISE', 'ALL-IN']) {
    assert.equal(shouldTimeOutFold(action, 3, h, rng), false, `${action} must never be left to the clock`);
  }
  assert.equal(shouldTimeOutFold('FOLD', 3, H({ foldTimeoutChance: 0 }), rng), false);
  assert.equal(shouldTimeOutFold('FOLD', 3, H({ enabled: false, foldTimeoutChance: 1 }), rng), false);
});

// ── Cursor drift ──────────────────────────────────────────────────────────

test('idle drift fires at roughly the configured rate and is off when zeroed', () => {
  const rng = makeRng(26);
  let fired = 0;
  for (let i = 0; i < 4000; i++) if (idleProfile(H({ idleChance: 0.25 }), rng)) fired++;
  assert.ok(fired / 4000 > 0.2 && fired / 4000 < 0.3, `drifted on ${fired / 4000} of passes`);

  assert.equal(idleProfile(H({ idleChance: 0 }), rng), null);
  assert.equal(idleProfile(H({ idleMoves: 0 }), rng), null);
  assert.equal(idleProfile(H({ enabled: false, idleChance: 1 }), rng), null);
});

// ── Mixing ────────────────────────────────────────────────────────────────

const CHOSEN = {
  action: 'RAISE',
  sizeBB: 9,
  ev: 2,
  street: 'flop',
  potBB: 10,
  chartWeight: 1,
  alternatives: [{ action: 'CALL', sizeBB: 3, ev: 1.9 }],
};

/** How often a spot mixes, over enough draws for the rate to mean something. */
function mixRate(input, m, seed = 4242, n = 4000) {
  const rng = makeRng(seed);
  let mixed = 0;
  for (let i = 0; i < n; i++) if (pickMixed(input, m, rng).mixed) mixed++;
  return mixed / n;
}

test('mixing off always returns the line the solver chose', () => {
  const rng = makeRng(1);
  for (let i = 0; i < 200; i++) {
    const r = pickMixed(CHOSEN, M({ enabled: false }), rng);
    assert.equal(r.mixed, false);
    assert.equal(r.action, 'RAISE');
    assert.equal(r.sizeBB, 9);
  }
});

test('a mix only ever picks a line the engine itself offered', () => {
  const rng = makeRng(2);
  for (let i = 0; i < 2000; i++) {
    const r = pickMixed(CHOSEN, M({ maxFrequency: 0.5 }), rng);
    assert.ok(r.action === 'RAISE' || r.action === 'CALL', `invented ${r.action}`);
    if (r.mixed) assert.equal(r.sizeBB, 3, 'a mix must carry its own size, not the one it replaced');
  }
});

test('big pots always get the best line', () => {
  const input = { ...CHOSEN, potBB: 200 };
  assert.equal(mixRate(input, M({ maxPotBB: 40, maxFrequency: 0.5 })), 0);
  // And with the guard lifted, the same spot does mix — so it was the guard.
  assert.ok(mixRate(input, M({ maxPotBB: 0, maxFrequency: 0.5 })) > 0);
});

test('an expensive deviation is not a mix', () => {
  // The alternative gives up 1.5bb against a 0.4bb allowance.
  const pricey = { ...CHOSEN, alternatives: [{ action: 'CALL', sizeBB: 3, ev: 0.5 }] };
  assert.equal(mixRate(pricey, M({ maxCostBB: 0.4, maxFrequency: 0.5 })), 0);
  assert.ok(mixRate(pricey, M({ maxCostBB: 2, maxFrequency: 0.5 })) > 0);
});

test('cheaper deviations happen more often than dear ones', () => {
  const free = { ...CHOSEN, alternatives: [{ action: 'CALL', sizeBB: 3, ev: 2 }] };
  const dear = { ...CHOSEN, alternatives: [{ action: 'CALL', sizeBB: 3, ev: 1.65 }] };
  const m = M({ maxCostBB: 0.4, maxFrequency: 0.5 });
  assert.ok(mixRate(free, m) > mixRate(dear, m), 'the cost taper is not doing anything');
});

test('folds and raises are fenced off unless they are asked for', () => {
  const intoFold = { ...CHOSEN, alternatives: [{ action: 'FOLD', sizeBB: 0, ev: 2 }] };
  assert.equal(mixRate(intoFold, M({ maxFrequency: 0.5 })), 0);
  assert.ok(mixRate(intoFold, M({ maxFrequency: 0.5, allowFold: true })) > 0);

  const intoShove = { ...CHOSEN, action: 'CALL', alternatives: [{ action: 'ALL-IN', sizeBB: 100, ev: 2 }] };
  assert.equal(mixRate(intoShove, M({ maxFrequency: 0.5 })), 0);
  assert.ok(mixRate(intoShove, M({ maxFrequency: 0.5, allowAggression: true })) > 0);
});

test('a less committal alternative passes without needing the aggression switch', () => {
  // RAISE → CALL and BET → CHECK are the mixes the engine annotates itself.
  const softer = { ...CHOSEN, action: 'BET', alternatives: [{ action: 'CHECK', sizeBB: 0, ev: 2 }] };
  assert.ok(mixRate(softer, M({ maxFrequency: 0.4 })) > 0);
});

test('preflop takes its frequency from the chart weight, not a knob', () => {
  // The chart plays a 0.62-weight hand this way 62% of the time, so the
  // alternative is due the other 38% — a number nobody has to invent.
  const pre = { ...CHOSEN, street: 'preflop', chartWeight: 0.62, ev: 0 };
  assert.ok(Math.abs(mixFrequency(pre, pre.alternatives[0], M()) - 0.38) < 1e-9);
  const rate = mixRate(pre, M({ maxFrequency: 0.5 }));
  assert.ok(Math.abs(rate - 0.38) < 0.03, `mixed at ${rate}, expected about 0.38`);
});

test('a hand the chart always plays one way is never mixed', () => {
  const pure = { ...CHOSEN, street: 'preflop', chartWeight: 1, ev: 0 };
  assert.equal(mixRate(pure, M({ maxFrequency: 0.5 })), 0);
});

test('the ceiling caps the chart frequency rather than the other way round', () => {
  const pre = { ...CHOSEN, street: 'preflop', chartWeight: 0.2, ev: 0 };
  // The chart would mix 80% of the time; the ceiling is what stops it.
  const rate = mixRate(pre, M({ maxFrequency: 0.25 }));
  assert.ok(Math.abs(rate - 0.25) < 0.03, `mixed at ${rate}, expected about 0.25`);
});

test('nothing to mix into is not an error, just the best line', () => {
  const rng = makeRng(5);
  const alone = { ...CHOSEN, alternatives: [] };
  const r = pickMixed(alone, M({ maxFrequency: 0.5 }), rng);
  assert.equal(r.mixed, false);
  assert.equal(r.action, 'RAISE');
  assert.match(r.note, /no alternative/);
});

test('an alternative identical to the chosen line is not a mix', () => {
  const same = { ...CHOSEN, alternatives: [{ action: 'RAISE', sizeBB: 9, ev: 2 }] };
  assert.equal(mixRate(same, M({ maxFrequency: 0.5 })), 0);
});

test('the same seed replays the same mixing decisions', () => {
  const a = mixRate(CHOSEN, M({ maxFrequency: 0.4 }), 999);
  const b = mixRate(CHOSEN, M({ maxFrequency: 0.4 }), 999);
  assert.equal(a, b);
});
