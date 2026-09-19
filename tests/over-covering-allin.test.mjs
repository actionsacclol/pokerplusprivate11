// A price hero cannot be charged.
//
// `toCallBB` is what the table asks for, and the table asks the same of every
// seat no matter what any of them has behind. When a deeper player moves in
// over hero, the raw figure is larger than hero's whole stack — and the engine
// took it literally: pot odds on money hero cannot put in, and a commitment
// gate measuring the exposure against a stack hero does not have. One recorded
// decision announced "this call puts 63bb of a 39bb stack in" and folded
// pocket jacks at a quoted 38% when the real price was 32%.
//
// The fixtures are that export (AnteUp7899, 2026-09-14, 1.8.0), not invented
// numbers.

import assert from 'node:assert/strict';
import test from 'node:test';
import { decide, parseCards } from './.build/poker.mjs';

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
    readConfidence: 1,
    simIterations: 8000,
    seed: 42,
    ...overrides,
  };
}

test('a jam that over-covers hero is priced at what hero can actually put in', () => {
  // The hand itself: hero opens to 12.5bb over two limpers with 38.5bb behind,
  // the hijack limper jams to 62.5. Hero can call 26 and no more; the other
  // 24bb goes back to its owner. 26 into a pot of 56.5 is 32%, not the 38% the
  // raw figure quotes, and jacks are a long way past either.
  const d = decide(
    spot({
      hero: c('Jh Jc'),
      potBB: 80.5,
      toCallBB: 50,
      heroStackBB: 26,
      effectiveStackBB: 26,
      position: 'BTN',
      seats: 6,
      villains: 1,
      committedBB: 12.5,
      villainPosition: 'HJ',
      villainWasAggressor: true,
      villainAggression: 2,
      facingPreflopRaise: true,
      facingThreeBet: true,
    }),
  );
  assert.notEqual(d.action, 'FOLD', `JJ at 32% getting 48% must not fold (got ${d.action}: ${d.reasons.join(' | ')})`);
  assert.ok(d.sizeBB <= 26.01, `the call cannot exceed the 26bb hero has behind — got ${d.sizeBB}bb`);
  assert.ok(
    d.requiredEquity < 0.36,
    `the price must be the one hero can be charged, not the uncalled excess — got ${(d.requiredEquity * 100).toFixed(1)}%`,
  );
});

test('the uncalled excess comes out of the pot, not just off the call', () => {
  // Capping the call alone would be worse than not capping it: hero would be
  // priced as though the 24bb it cannot match were winnable. Same spot, and the
  // required equity has to sit between the two arithmetics — above the 24% a
  // naive clamp gives and below the 38% the raw figure gives.
  const d = decide(
    spot({
      hero: c('Jh Jc'),
      potBB: 80.5,
      toCallBB: 50,
      heroStackBB: 26,
      effectiveStackBB: 26,
      committedBB: 12.5,
      villainPosition: 'HJ',
      villainWasAggressor: true,
      villainAggression: 2,
      facingPreflopRaise: true,
      facingThreeBet: true,
    }),
  );
  assert.ok(
    d.requiredEquity > 0.28 && d.requiredEquity < 0.36,
    `expected ~32% (26 into 56.5), got ${(d.requiredEquity * 100).toFixed(1)}%`,
  );
});

test('a price hero can pay in full is left exactly alone', () => {
  // The correction must be invisible everywhere else. Same shape, deep enough
  // to cover the jam.
  //
  // Deep enough, too, that the preflop commitment gate stays asleep: 62.5bb in
  // is under 40% of a 212.5bb stack. That gate now reports its own floor as
  // `requiredEquity` when it fires (see the next test), so leaving it armed
  // here would test two things at once and tell us which neither.
  const raw = spot({
    hero: c('Jh Jc'),
    potBB: 80.5,
    toCallBB: 50,
    heroStackBB: 200,
    effectiveStackBB: 200,
    committedBB: 12.5,
    villainPosition: 'HJ',
    villainWasAggressor: true,
    villainAggression: 2,
    facingPreflopRaise: true,
    facingThreeBet: true,
  });
  const d = decide(raw);
  assert.ok(
    Math.abs(d.requiredEquity - 50 / 130.5) < 0.005,
    `an affordable call keeps the ordinary pot odds — got ${(d.requiredEquity * 100).toFixed(1)}%`,
  );
});

test('a commitment-gate fold reports the numbers the gate actually used', () => {
  // The fold that made users call these decisions broken. Against the chart's
  // wide 3-betting range JJ has ~48% and the raw price is ~37%, so the record
  // read "eq=47.7% req=36.6% action=FOLD" — a 48% hand mucking at a 37% price.
  // The gate did not decide on those numbers: it priced JJ against the pool's
  // stack-off range and against the whole-stack breakeven. Whatever the fold
  // is worth, the record has to show the arithmetic that produced it.
  const d = decide(
    spot({
      hero: c('Jh Jd'),
      potBB: 162.5,
      toCallBB: 94,
      heroStackBB: 100.5,
      effectiveStackBB: 100.5,
      committedBB: 28.5,
      position: 'BTN',
      villainPosition: 'UTG',
      villainWasAggressor: true,
      villainAggression: 2,
      facingPreflopRaise: true,
      facingThreeBet: true,
    }),
  );
  assert.equal(d.action, 'FOLD', `the gate should still fold this (got ${d.action})`);
  assert.ok(
    d.requiredEquity > d.equity,
    `a fold must not report more equity (${(d.equity * 100).toFixed(1)}%) than the price it folded to (${(d.requiredEquity * 100).toFixed(1)}%)`,
  );
  assert.ok(
    d.equity < 0.45,
    `equity must be the one measured against the stack-off range, not the chart's ~48% (got ${(d.equity * 100).toFixed(1)}%)`,
  );
});

test('the postflop gate stops claiming hero committed more than hero has', () => {
  // The same defect on a later street: hero bets 25 of an 86bb stack on the
  // flop with jacks and the nut-flush draw, gets raised to 108.5 by a 252bb
  // stack, and the gate announced "125bb of an 86bb stack". Whatever the gate
  // decides, it has to decide it about a real number.
  const d = decide(
    spot({
      hero: c('Jc Js'),
      board: c('8c 9c 2c'),
      potBB: 167,
      toCallBB: 83.5,
      heroStackBB: 45,
      effectiveStackBB: 45,
      committedBB: 41,
      position: 'BB',
      villainPosition: 'BTN',
      villainWasAggressor: true,
      villainAggression: 2,
      villainCalledPreflop: true,
    }),
  );
  const claim = d.reasons.join(' ').match(/puts (\d+)bb of a (\d+)bb stack in/);
  if (claim) {
    assert.ok(
      Number(claim[1]) <= Number(claim[2]) + 0.01,
      `the gate cannot commit more than the stack it is measuring against — "${claim[0]}"`,
    );
  }
  assert.ok(d.sizeBB <= 45.01, `no line may risk more than the 45bb behind — got ${d.sizeBB}bb`);
});
