// The bluff dial.
//
// A user-facing knob that loosens the engine's aggression, off by default. The
// property that matters more than any other is the first one: OFF must be the
// engine exactly as it was before the dial existed. Everything else here is
// about the dial being monotone and honest — turning it up must never make the
// bot tighter, and the two hard refusals must survive the bottom half of the
// range, because the pool data says multiway bluffs lose.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BLUFF_MAX_LEVEL,
  BLUFF_MIN_LEVEL,
  DEFAULT_BLUFF,
  bluffRelief,
  decide,
  describeBluff,
  parseCards,
} from './.build/poker.mjs';

const c = (s) => parseCards(s);

function spot(overrides) {
  return {
    hero: [],
    board: [],
    potBB: 1.5,
    toCallBB: 0,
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
    seed: 42,
    ...overrides,
  };
}

const OFF = { marginRelief: 0, multiwayAirFloor: 0.35, donkAirFloor: 0.45 };

test('the dial ships off', () => {
  assert.equal(DEFAULT_BLUFF.enabled, false);
});

test('off is the engine of before the dial existed', () => {
  // The constants these three replace, verbatim. If someone edits a literal in
  // decision.ts without editing this, the two drift apart silently and every
  // default install quietly changes strategy.
  assert.deepEqual(bluffRelief(undefined), OFF);
  assert.deepEqual(bluffRelief(null), OFF);
  assert.deepEqual(bluffRelief({ enabled: false, level: 10 }), OFF);
  assert.deepEqual(bluffRelief(DEFAULT_BLUFF), OFF);
});

test('a disabled dial ignores its level entirely', () => {
  // So the number sitting behind a switch that is off cannot change the
  // strategy hash, and every default install pools together.
  for (let level = BLUFF_MIN_LEVEL; level <= BLUFF_MAX_LEVEL; level++) {
    assert.deepEqual(bluffRelief({ enabled: false, level }), OFF, `level ${level} leaked through the switch`);
  }
});

test('turning it up never makes it tighter', () => {
  let prev = bluffRelief({ enabled: true, level: BLUFF_MIN_LEVEL });
  for (let level = BLUFF_MIN_LEVEL + 1; level <= BLUFF_MAX_LEVEL; level++) {
    const r = bluffRelief({ enabled: true, level });
    assert.ok(r.marginRelief >= prev.marginRelief, `margin relief went backwards at ${level}`);
    assert.ok(r.multiwayAirFloor <= prev.multiwayAirFloor, `multiway floor went up at ${level}`);
    assert.ok(r.donkAirFloor <= prev.donkAirFloor, `donk floor went up at ${level}`);
    prev = r;
  }
});

test('the refusals survive the bottom half of the dial', () => {
  // The multiway guard exists for a measured reason: the pool folds 48.5% to a
  // c-bet, and two players both folding needs 50% at a third pot. A user who
  // nudges this to 2 or 3 is asking for more stabs, not for air into a crowd.
  for (const level of [1, 2, 3]) {
    const r = bluffRelief({ enabled: true, level });
    assert.ok(r.multiwayAirFloor > 0.3, `level ${level} already gutted the multiway refusal (${r.multiwayAirFloor})`);
  }
});

test('the top of the dial does give the refusals away', () => {
  // It is a degen setting and it says so. A dial that promised danger and
  // delivered a rounding difference would be the more dishonest failure.
  const r = bluffRelief({ enabled: true, level: BLUFF_MAX_LEVEL });
  assert.ok(r.multiwayAirFloor <= 0.12, `expected the multiway floor to fall away, got ${r.multiwayAirFloor}`);
  assert.ok(r.marginRelief >= 0.25, `expected real margin relief, got ${r.marginRelief}`);
});

test('a level outside the range is clamped, not obeyed', () => {
  // A hand-edited settings file is the threat here: `level: 500` would ask for
  // relief worth five pots.
  const high = bluffRelief({ enabled: true, level: 500 });
  assert.deepEqual(high, bluffRelief({ enabled: true, level: BLUFF_MAX_LEVEL }));
  const low = bluffRelief({ enabled: true, level: -3 });
  assert.deepEqual(low, bluffRelief({ enabled: true, level: BLUFF_MIN_LEVEL }));
});

test('the description tracks the switch and the level', () => {
  assert.match(describeBluff({ enabled: false, level: 10 }), /^Off/);
  assert.notEqual(describeBluff({ enabled: true, level: 1 }), describeBluff({ enabled: true, level: 10 }));
});

// ── Through the engine ────────────────────────────────────────────────────

test('a spot the default checks is bet at the top of the dial', () => {
  // Recorded: K9s on Qc 5d 2c 5c Ah, river, heads-up, hero raised preflop.
  // 34.9% equity — king-high with no pair. The default checks it, level 2 still
  // checks it, level 10 fires. Lifted from the replay so it genuinely moves.
  const air = spot({
    hero: c('Kh 9h'),
    board: c('Qc 5d 2c 5c Ah'),
    potBB: 20,
    toCallBB: 0,
    heroStackBB: 26,
    effectiveStackBB: 26,
    position: 'BB',
    seats: 2,
    villains: 1,
    villainPosition: 'BTN',
    villainCalledPreflop: true,
    heroWasAggressor: true,
    committedBB: 9.5,
  });
  assert.equal(decide(air).action, 'CHECK', 'the default must not bluff this');
  assert.equal(decide({ ...air, bluff: { enabled: true, level: 2 } }).action, 'CHECK', 'level 2 must not either');
  const degen = decide({ ...air, bluff: { enabled: true, level: 10 } });
  assert.ok(degen.action === 'BET' || degen.action === 'ALL-IN', `expected a bluff at level 10, got ${degen.action}`);
});

test('a marginal flop the default checks is bet at the top of the dial', () => {
  // Recorded: A6 on Jh Qs 6h, bottom pair with an ace, 53% equity heads-up.
  const marginal = spot({
    hero: c('6c As'),
    board: c('Jh Qs 6h'),
    potBB: 14.1,
    toCallBB: 0,
    heroStackBB: 135.4,
    effectiveStackBB: 135.4,
    seats: 2,
    villains: 1,
    villainPosition: 'BB',
    villainCalledPreflop: true,
    heroWasAggressor: true,
    committedBB: 4.8,
  });
  assert.equal(decide(marginal).action, 'CHECK');
  const degen = decide({ ...marginal, bluff: { enabled: true, level: 10 } });
  assert.ok(degen.action === 'BET' || degen.action === 'ALL-IN', `expected a bet at level 10, got ${degen.action}`);
});

test('the dial cannot make a fold into a call — it only reaches bets', () => {
  // Facing a bet with a hand that is priced out, at the most degenerate
  // setting. The dial touches the margin a *bet* has to clear and the two air
  // refusals; nothing in it reaches the calling price, and a knob that quietly
  // widened calldowns would be a different and much more expensive feature.
  const priced = spot({
    hero: c('7c 2d'),
    board: c('Ah Kd 5s'),
    potBB: 10,
    toCallBB: 8,
    heroStackBB: 90,
    effectiveStackBB: 90,
    seats: 2,
    villains: 1,
    villainPosition: 'BB',
    villainWasAggressor: true,
    villainCalledPreflop: true,
  });
  assert.equal(decide(priced).action, 'FOLD');
  assert.equal(decide({ ...priced, bluff: { enabled: true, level: 10 } }).action, 'FOLD');
});

test('air into a crowd survives a middling dial and only goes in at the top', () => {
  // Recorded: AJ on 6s 3c 3d Qh, three villains, 15.3% equity, hero not the
  // aggressor. This is the shape the multiway refusal exists for — the pool
  // folds 48.5% to a c-bet and two players both folding needs 50% each, so it
  // is a losing bet and the dial must make you ask for it explicitly.
  const crowd = spot({
    hero: c('Jd Ac'),
    board: c('6s 3c 3d Qh'),
    potBB: 4,
    toCallBB: 0,
    heroStackBB: 65,
    effectiveStackBB: 65,
    position: 'BB',
    seats: 4,
    villains: 3,
    villainWasAggressor: true,
    villainCalledPreflop: true,
    heroWasAggressor: false,
    committedBB: 1,
  });
  assert.equal(decide(crowd).action, 'CHECK', 'the default must never bet this');
  for (const level of [2, 3, 4]) {
    assert.equal(
      decide({ ...crowd, bluff: { enabled: true, level } }).action,
      'CHECK',
      `level ${level} should not be putting air into three players`,
    );
  }
  const degen = decide({ ...crowd, bluff: { enabled: true, level: 10 } });
  assert.ok(degen.action === 'BET' || degen.action === 'ALL-IN', `level 10 promised degeneracy, got ${degen.action}`);
});
