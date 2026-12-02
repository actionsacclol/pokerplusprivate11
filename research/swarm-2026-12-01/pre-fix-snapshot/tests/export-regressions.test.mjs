// The spots that actually cost money, taken from a real export.
//
// Alnsolis 2026-08-16: 1,815 recorded hands, −187.9bb once the ten stack-misread
// hands are removed. Two mechanisms accounted for more than the whole of that
// loss, and both are pinned here — with the counter-cases beside them, because a
// fix that folds every big spot and cold-calls nothing is not an improvement,
// it is a different way to lose.
//
//  1. Cold-calling a raise with players still to act. 93 hands, −318.7bb. The
//     chart lookup could not see the difference between the button and UTG1,
//     because `isInPosition` compares hero against the raiser and counts nobody
//     behind. Raising from those same seats ran +131 bb/100.
//  2. Calling a raise that asks for most of the stack. The range model narrowed
//     by pot fraction but never by what the raise cost, so a J-high flush on a
//     three-spade board priced at 82% and top pair at 58.8%.

import assert from 'node:assert/strict';
import test from 'node:test';
import { decide, parseCards, vsRaiseCharts, weightOf, playersBehind } from './.build/poker.mjs';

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

// ── 1. The cold-call range now counts who is still to act ─────────────────

test('the flat range empties out with three or more players behind', () => {
  // UTG1 at a nine-handed table has seven seats behind it and used to be handed
  // the button's flatting range, J9s included. That one hand lost 143bb.
  const early = vsRaiseCharts('UTG1', 'UTG', 9);
  for (const hand of [c('Js 9s'), c('Qs Ts'), c('8s 7s'), c('6s 5s'), c('5h 5c')]) {
    assert.equal(
      weightOf(early.call, hand[0], hand[1]),
      0,
      `nothing flats from UTG1 with ${playersBehind('UTG1', 9)} behind — got a weight for ${hand.join('')}`,
    );
  }
});

test('the button keeps its flatting range', () => {
  // The counter-case. Flatting in the seat that closes the action is the one
  // place it measured fine (−76 bb/100 from the blinds, which is normal), and a
  // fix that deletes it has overreached.
  const btn = vsRaiseCharts('BTN', 'CO', 6);
  assert.ok(weightOf(btn.call, ...c('Js 9s')) > 0, 'J9s still flats on the button');
  assert.ok(weightOf(btn.call, ...c('7h 7d')) > 0, 'pocket sevens still flat on the button');
});

test('the cutoff flats only what stands a multiway flop', () => {
  const co = vsRaiseCharts('CO', 'UTG', 6);
  assert.ok(weightOf(co.call, ...c('8h 8d')) > 0, 'pairs still set-mine from the cutoff');
  assert.ok(weightOf(co.call, ...c('As Js')) > 0, 'suited broadway still flats from the cutoff');
  assert.equal(weightOf(co.call, ...c('6s 5s')), 0, '65s does not flat with a seat still behind');
});

test('an early seat with a real hand still enters — by raising', () => {
  // The point is not to fold more from UTG1, it is to stop calling there.
  const d = decide(
    spot({
      hero: c('Ah Ks'),
      position: 'UTG1',
      seats: 9,
      potBB: 3.5,
      toCallBB: 2,
      villains: 7,
      villainPosition: 'UTG',
      villainWasAggressor: true,
      villainAggression: 2,
      facingPreflopRaise: true,
    }),
  );
  assert.equal(d.action, 'RAISE', `AKo must 3-bet from UTG1, not flat (got ${d.action}: ${d.reasons.join(' | ')})`);
});

test('the J9s hand that lost 143bb is no longer a call', () => {
  const d = decide(
    spot({
      hero: c('Js 9s'),
      position: 'UTG1',
      seats: 9,
      potBB: 3.5,
      toCallBB: 2,
      villains: 7,
      villainPosition: 'UTG',
      villainWasAggressor: true,
      villainAggression: 2,
      facingPreflopRaise: true,
    }),
  );
  assert.equal(d.action, 'FOLD', `J9s from UTG1 with seven behind must fold (got ${d.action}: ${d.reasons.join(' | ')})`);
});

// ── 2. A raise that costs the stack is priced as one ──────────────────────

test('a non-nut flush folds to a near-stack turn raise', () => {
  // Td7sAsKs, hero holds Js9s: an ace-king-high flush that only the queen of
  // spades beats — which is exactly the hand that raises 109.5bb here. The old
  // model ranked the top 22% of villain's range and found hero ahead of 82% of
  // it, because most of that bucket was worse flushes hero beats and none of it
  // was the jam villain actually had.
  const d = decide(
    spot({
      hero: c('Js 9s'),
      board: c('Td 7s As Ks'),
      potBB: 168,
      toCallBB: 109.5,
      effectiveStackBB: 131,
      heroStackBB: 131,
      committedBB: 33.5,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      villainAggression: 2,
    }),
  );
  assert.equal(d.action, 'FOLD', `the fifth-nut flush folds to a near-stack raise (got ${d.action}: ${d.reasons.join(' | ')})`);
});

test('top pair top kicker folds to a near-stack turn raise', () => {
  // 2dAh7s9d, hero holds AKo, having bet the turn and been raised to 86bb of a
  // 154.5bb stack. The recorded hand priced this at 58.8% and called for
  // −132.5bb.
  //
  // Honest note: this reconstruction folds with or without the squeeze — the
  // recorded spot carried villain reads and an exact pot this cannot recover,
  // so it pins the behaviour we want but does not reproduce the original
  // mispricing. The flush test above is the one that discriminates.
  const d = decide(
    spot({
      hero: c('Ac Kd'),
      board: c('2d Ah 7s 9d'),
      potBB: 105.5,
      toCallBB: 86,
      effectiveStackBB: 154.5,
      heroStackBB: 154.5,
      committedBB: 48,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      villainAggression: 2,
    }),
  );
  assert.equal(d.action, 'FOLD', `TPTK folds to a near-stack turn raise (got ${d.action}: ${d.reasons.join(' | ')})`);
});

test('a set still stacks off against the same raise', () => {
  // The counter-case, and the one that matters: the squeeze is meant to fold
  // hero's bluff-catchers, not hero's monsters. Same board, same price, a set.
  const d = decide(
    spot({
      hero: c('9c 9h'),
      board: c('2d Ah 7s 9d'),
      potBB: 105.5,
      toCallBB: 86,
      effectiveStackBB: 154.5,
      heroStackBB: 154.5,
      committedBB: 48,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      villainAggression: 2,
    }),
  );
  assert.notEqual(d.action, 'FOLD', `a set must still go in (got ${d.action}: ${d.reasons.join(' | ')})`);
});

test('an ordinary small raise is not priced as a stack-off', () => {
  // Same hand and board, but the raise asks for 12bb of a 154.5bb stack. The
  // stack-fraction squeeze must not reach it, or every small raise folds out
  // hero's whole range.
  const d = decide(
    spot({
      hero: c('Ac Kd'),
      board: c('2d Ah 7s 9d'),
      potBB: 40,
      toCallBB: 12,
      effectiveStackBB: 154.5,
      heroStackBB: 154.5,
      committedBB: 14,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      villainAggression: 2,
    }),
  );
  assert.notEqual(d.action, 'FOLD', `TPTK calls a small raise (got ${d.action}: ${d.reasons.join(' | ')})`);
});

// ── 3. A barrel is not the same as the barrel before it ───────────────────
//
// The largest replicating leak in the corpus, and the only finding that held up
// across two independent users: hands where hero check-called one or more
// streets were 2.8% of all hands and 60% of all losses, with the damage rising
// monotonically — -821 bb/100 at one street called, -1,043 at two, -2,128 at
// three. The line is always the same shape:
//   p:CALL f:CHECK f:CALL t:CHECK t:CALL r:CHECK r:CALL
// defend the blind, then bluff-catch out of position while somebody bets every
// street. `villainAggression` only ever described the street in front of it, so
// the third barrel was priced at the first barrel's width.
//
// Both spots below are real hands from harrytides 2026-08-17.

test('two pair folds to a third barrel it would call as a first', () => {
  const spotAt = (barrels) =>
    spot({
      hero: c('Kc As'),
      board: c('Qd Qh Ah Kh 9s'),
      potBB: 88.9,
      toCallBB: 15,
      heroStackBB: 190.6,
      effectiveStackBB: 190.6,
      committedBB: 20,
      position: 'BB',
      seats: 3,
      villains: 2,
      villainPosition: 'CO',
      villainCalledPreflop: true,
      villainAggression: 1,
      villainBarrels: barrels,
    });
  assert.equal(decide(spotAt(1)).action, 'CALL', 'one bet is still a call — the squeeze must not reach it');
  assert.equal(decide(spotAt(2)).action, 'FOLD', 'the second barrel folds it (recorded hand: -31bb)');
});

test('an underpair folds to a barrelled turn it would call as a stab', () => {
  const spotAt = (barrels) =>
    spot({
      hero: c('Qh Qd'),
      board: c('Kc 2h 8h 6s'),
      potBB: 148.5,
      toCallBB: 49.5,
      heroStackBB: 32.5,
      effectiveStackBB: 32.5,
      committedBB: 40,
      position: 'SB',
      seats: 3,
      villains: 2,
      villainPosition: 'BTN',
      villainCalledPreflop: true,
      villainAggression: 1,
      villainBarrels: barrels,
    });
  assert.equal(decide(spotAt(1)).action, 'CALL', 'a single bet leaves this a call');
  assert.equal(decide(spotAt(3)).action, 'FOLD', 'three barrels fold it (recorded hand: -55.5bb)');
});

test('the squeeze folds bluff-catchers, never monsters', () => {
  // The counter-case, and the one that decides whether this is discipline or
  // just a tighter way to lose. Same price, same three barrels, real hands.
  const strong = [
    ['nut straight', c('Qh Jh'), c('Ah Kd Ts 4c 2s')],
    ['top set', c('Ac Ad'), c('As 8h 3c 7d 2s')],
    ['ace-high flush', c('Ah 5h'), c('Kh 9h 2h 7c 3d')],
  ];
  for (const [name, hero, board] of strong) {
    const d = decide(
      spot({
        hero,
        board,
        potBB: 90,
        toCallBB: 30,
        heroStackBB: 120,
        effectiveStackBB: 120,
        committedBB: 25,
        position: 'BB',
        seats: 2,
        villains: 1,
        villainPosition: 'BTN',
        villainCalledPreflop: true,
        villainAggression: 1,
        villainBarrels: 3,
      }),
    );
    assert.notEqual(d.action, 'FOLD', `a ${name} must never fold to three barrels (got ${d.action}: ${d.reasons.join(' | ')})`);
  }
});

test('a spot with no barrel count behaves exactly as one barrel', () => {
  // Backward compatibility: every existing caller omits the field, and none of
  // them may change behaviour because of it.
  const make = (extra) =>
    spot({
      hero: c('Kc As'),
      board: c('Qd Qh Ah Kh 9s'),
      potBB: 88.9,
      toCallBB: 15,
      heroStackBB: 190.6,
      effectiveStackBB: 190.6,
      committedBB: 20,
      position: 'BB',
      seats: 3,
      villains: 2,
      villainPosition: 'CO',
      villainCalledPreflop: true,
      villainAggression: 1,
      ...extra,
    });
  assert.equal(decide(make({})).action, decide(make({ villainBarrels: 1 })).action);
});
