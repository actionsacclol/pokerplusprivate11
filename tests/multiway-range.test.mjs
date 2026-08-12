// Only the player who bet gets the bettor's range.
//
// The bug this pins: `decide()` used to fan the narrowed betting range across
// every villain, so one player's bet made EVERY opponent look like they held the
// top of their range. Heads-up that is a no-op, which is why it survived.
// Multiway it compounds, and the more players in the pot the more certain the
// model became that hero was drawing dead.
//
// The spot below is not invented. It is lifted from a real session recording
// (sessions/2026-08-11T05-31-07, seq 192) where the autopilot folded pocket
// jacks getting 6:1, on a two-tenths-of-a-percent margin.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { decide, handEquity, parseCards } from './.build/poker.mjs';

/** The recorded hand: JJ on Q-6-3-2, BB, 3-handed, facing 5.3bb into 31.7bb. */
function jacksOnQueenHigh(over = {}) {
  return {
    hero: parseCards(['Js', 'Jc']),
    board: parseCards(['6c', 'Qh', '3h', '2c']),
    position: 'BB',
    seats: 3,
    villains: 2,
    potBB: 31.7,
    toCallBB: 5.3,
    heroStackBB: 97.5,
    effectiveStackBB: 54.6,
    style: 'aggressive',
    villainPosition: 'BTN',
    villainAggression: 1,
    villainWasAggressor: false,
    villainCalledPreflop: false,
    heroWasAggressor: true,
    facingThreeBet: false,
    seed: 12345,
    simIterations: 40000,
    ...over,
  };
}

test('the raw equity baseline is nowhere near a fold', () => {
  const hero = parseCards(['Js', 'Jc']);
  const board = parseCards(['6c', 'Qh', '3h', '2c']);
  // No range model at all — just the cards. This is the sanity anchor: whatever
  // the range model does to this number, it has to stay in the same postcode.
  const vs2 = handEquity(hero, board, 2, { iterations: 30000, seed: 1 });
  assert.ok(vs2.equity > 0.45, `JJ vs two random hands should be around half: got ${vs2.equity}`);
});

test('a bet from one villain does not put every villain on a betting range', () => {
  const d = decide(jacksOnQueenHigh());

  // The recorded failure was 14.1% against a required 14.3%. Anything in that
  // region means the range is being applied to more players than bet.
  assert.ok(
    d.equity > 0.25,
    `equity collapsed again — one player bet, so only one villain holds a betting range (got ${d.equity})`,
  );
  assert.ok(d.equity > d.requiredEquity, 'JJ getting 6:1 here is not a fold');
  assert.notEqual(d.action, 'FOLD');
});

test('the collapse scales with the number of players, which is how it hid', () => {
  // Heads-up the old code and the new code agree: filling an array of one is the
  // same array. The regression only appears once a third player is in the pot,
  // which is why it was invisible in heads-up testing.
  const heads = decide(jacksOnQueenHigh({ villains: 1, seats: 2 }));
  const three = decide(jacksOnQueenHigh({ villains: 2 }));
  const four = decide(jacksOnQueenHigh({ villains: 3, seats: 4 }));

  assert.ok(heads.equity > 0.3, `heads-up should be comfortable: ${heads.equity}`);
  // More opponents legitimately lowers equity — the point is that it decays
  // rather than falling off a cliff.
  assert.ok(three.equity < heads.equity, 'more players means less equity');
  assert.ok(four.equity < three.equity, 'and less again');
  assert.ok(
    four.equity > 0.12,
    `four-way should still not read as drawing dead: ${four.equity}`,
  );
});

test('equity stays sane across the streets of this hand', () => {
  // The tell in the recording was that the SAME cards on the SAME board went
  // from 33.9% unopened to 14.1% the instant a bet appeared. A bet should
  // narrow the range, not halve hero's equity.
  const unopened = decide(jacksOnQueenHigh({ toCallBB: 0, villainAggression: 0 }));
  const facingBet = decide(jacksOnQueenHigh());

  assert.ok(unopened.equity > 0.25, `unopened turn: ${unopened.equity}`);
  assert.ok(
    facingBet.equity > unopened.equity * 0.6,
    `a bet should narrow their range, not collapse hero's equity: ` +
      `${unopened.equity} unopened vs ${facingBet.equity} facing a bet`,
  );
});
