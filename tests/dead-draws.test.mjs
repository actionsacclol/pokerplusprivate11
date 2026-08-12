// Draws need a card to come.
//
// Every hand here is one the bot actually played, taken from the recordings in
// userdata. On the river it read four-to-a-flush and one-off-a-straight as live
// draws, which set `strongDraw` in decision.ts — and `strongDraw` is the
// exemption written into both anti-spew guards, so on the river they were
// switched off. The engine then reasoned "Semi-bluff with 0 outs: you either
// take it down now or improve to the best hand" about a hand that could not
// improve, because the hand was over.

import assert from 'node:assert/strict';
import test from 'node:test';
import { analyseStrength, decide, parseCards } from './.build/poker.mjs';

const c = (s) => parseCards(s);

test('four to a flush on a finished board is a busted draw, not a draw', () => {
  // The 56.5bb bet. Board has three diamonds, hero holds the ace of diamonds
  // and a three: ace-high, 1% equity, and the engine called it a nut flush draw.
  const s = analyseStrength(c('Ad 3c'), c('Qd Jh 8d 4h 6d'));
  assert.equal(s.flushDraw, 'none', `got "${s.flushDraw}" — the board is complete`);
  assert.equal(s.outs, 0);
  assert.ok(!/draw/i.test(s.label), `the label still advertises a draw: "${s.label}"`);
});

test('a straight that needs a card nobody will deal is not a gutshot', () => {
  // 9-T-J-K-A: only a queen completes it and there is no card to come. Hero
  // holds a pair of aces here, which is what this hand actually is.
  const s = analyseStrength(c('3s Ad'), c('9s Ts Jh As Kd'));
  assert.equal(s.straightDraw, 'none', `got "${s.straightDraw}"`);
  assert.equal(s.flushDraw, 'none', 'three board spades plus one in hand is still not five');
  assert.ok(!/draw|gutshot/i.test(s.label), `label: "${s.label}"`);
});

test('the same cards one street earlier are still a real draw', () => {
  // The guard is board length, not the shape of the hand: drop the river and
  // every one of these comes back. A fix that killed draws outright would pass
  // the tests above and break the engine.
  // Same three board diamonds as the river hand above, one card sooner.
  const s = analyseStrength(c('Ad 3c'), c('Qd Jh 8d 6d'));
  assert.equal(s.flushDraw, 'nut-draw');
  assert.ok(s.outs > 0, 'a live draw has outs');
});

test('a backdoor flush needs two cards, so the turn cannot have one', () => {
  // Three to a suit with two cards to come is a runner-runner; with one card
  // left it is nothing, and `board.length <= 4` used to call it a backdoor.
  const flop = analyseStrength(c('Ad 3c'), c('Qd Jh 8d'));
  assert.equal(flop.flushDraw, 'backdoor', 'two cards to come is a real backdoor');
  const turn = analyseStrength(c('Ad 3c'), c('Qd Jh 8d 4h'));
  assert.equal(turn.flushDraw, 'none', 'one card to come cannot run out a backdoor');
});

test('the river no longer semi-bluffs a dead draw into a field', () => {
  // The multiway-air guard reads `!strongDraw`, so a dead draw switched it off
  // and let naked air bet into two players on the river.
  const d = decide({
    hero: c('Ad 3c'),
    board: c('Qd Jh 8d 4h 6d'),
    potBB: 20,
    toCallBB: 0,
    heroStackBB: 100,
    effectiveStackBB: 100,
    position: 'BTN',
    seats: 6,
    villains: 2,
    villainPosition: null,
    villainWasAggressor: false,
    villainCalledPreflop: false,
    villainAggression: 0,
    facingPreflopRaise: false,
    facingThreeBet: false,
    style: 'balanced',
    readConfidence: 1,
    simIterations: 4000,
    seed: 42,
  });
  assert.ok(['CHECK', 'FOLD'].includes(d.action), `ace-high into two players should give up, got ${d.action} ${d.sizeBB}bb: ${d.reasons.join(' | ')}`);
  assert.ok(
    !d.reasons.some((r) => /semi-bluff/i.test(r)),
    `a finished board cannot be semi-bluffed: ${d.reasons.join(' | ')}`,
  );
});
