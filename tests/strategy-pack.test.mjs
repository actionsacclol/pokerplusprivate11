// The served strategy pack: charts fetched per-session by a licensed seat and
// laid over the shipped ones in memory. These tests pin the mechanism the
// crack-resistance story rests on — overrides take effect, garbage cannot
// poison a chart, and clearing restores the shipped strategy exactly.

import assert from 'node:assert/strict';
import test from 'node:test';
import { applyStrategyPack, decide, openRange, parseCards, strategyPackVersion, weightOf } from './.build/poker.mjs';

const c = (s) => parseCards(s);

test('a pack override changes the chart in force, and clearing restores it', () => {
  try {
    const [sevenH, twoC] = c('7h 2c');
    assert.equal(weightOf(openRange('BTN', 6), sevenH, twoC), 0, '72o must not be a shipped button open');

    const applied = applyStrategyPack({ version: 'test-1', charts: { 'rfi:0': 'AA, 72o' } });
    assert.equal(applied, 1);
    assert.equal(strategyPackVersion(), 'test-1');
    assert.equal(weightOf(openRange('BTN', 6), sevenH, twoC), 1, 'the served chart is the one in force');
  } finally {
    applyStrategyPack(null);
  }
  assert.equal(strategyPackVersion(), '');
  const [sevenH, twoC] = c('7h 2c');
  assert.equal(weightOf(openRange('BTN', 6), sevenH, twoC), 0, 'clearing the pack restores the shipped chart');
});

test('a malformed pack entry is refused and the shipped chart survives', () => {
  try {
    const applied = applyStrategyPack({ version: 'bad', charts: { 'rfi:0': ')(this is not a range' } });
    assert.equal(applied, 0, 'nothing usable, nothing applied');
    const [ace1, ace2] = c('Ah Ad');
    assert.equal(weightOf(openRange('BTN', 6), ace1, ace2), 1, 'aces still open — the shipped chart is intact');
  } finally {
    applyStrategyPack(null);
  }
});

test('the pack reaches decisions, not just lookups', () => {
  const spot = {
    hero: c('Qh Qs'),
    board: [],
    potBB: 13,
    toCallBB: 6.5,
    heroStackBB: 97.5,
    effectiveStackBB: 97.5,
    position: 'CO',
    seats: 6,
    villains: 1,
    villainPosition: 'BTN',
    villainWasAggressor: true,
    villainCalledPreflop: false,
    villainAggression: 2,
    facingPreflopRaise: true,
    facingThreeBet: true,
    committedBB: 2.5,
    style: 'balanced',
    readConfidence: 1,
    simIterations: 6000,
    seed: 7,
  };
  try {
    assert.equal(decide(spot).action, 'RAISE', 'QQ 4-bets on the shipped chart');
    // A served pack that moves QQ out of the 4-bet range changes the decision
    // — the caches between the pack and the engine all cleared.
    applyStrategyPack({ version: 'test-2', charts: { 'vs3b:4b': 'KK+', 'vs3b:call': 'QQ, JJ, TT:0.6, AQs' } });
    assert.equal(decide(spot).action, 'CALL', 'the served chart decided, not the shipped one');
  } finally {
    applyStrategyPack(null);
  }
});
