// The commitment gate, pinned to the hands that paid for it.
//
// Two independent datasets agreed on the shape of the losses: everything
// except stack-offs won, and the stack-offs — 6 hands worth 89% of one
// dataset's losses, 63 hands netting -3,483bb across the five-user fleet —
// got there through sequences of individually-plausible actions. These tests
// encode the classes of hand that did the damage: the deep preflop call with
// a medium hand, the top-pair call-down for stacks, the deep semi-bluff jam
// risking multiples of the pot, and the raise nobody at this pool makes
// without the goods. And, just as load-bearing: the hands that are SUPPOSED
// to stack off still do — a gate that folds sets is not discipline.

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
    style: 'balanced',
    readConfidence: 1,
    simIterations: 8000,
    seed: 42,
    ...overrides,
  };
}

// ── Preflop: the 98s/77 class of catastrophe ──────────────────────────────

test('a medium hand does not call off most of a deep stack preflop', () => {
  // The 98s hand called 83bb; the 77 hand called 104. Each call was priced
  // against the wide range that raised, and the money said otherwise.
  const d = decide(
    spot({
      hero: c('9s 8s'),
      position: 'CO',
      potBB: 95,
      toCallBB: 83,
      effectiveStackBB: 112,
      heroStackBB: 112,
      committedBB: 8,
      villainPosition: 'BTN',
      villainWasAggressor: true,
      villainAggression: 2,
      facingPreflopRaise: true,
      facingThreeBet: true,
    }),
  );
  assert.equal(d.action, 'FOLD', `98s facing a stack-committing 3-bet must fold (got ${d.action}: ${d.reasons.join(' | ')})`);
});

test('aces still play for stacks preflop', () => {
  const d = decide(
    spot({
      hero: c('Ah Ad'),
      position: 'CO',
      potBB: 95,
      toCallBB: 83,
      effectiveStackBB: 112,
      heroStackBB: 112,
      committedBB: 8,
      villainPosition: 'BTN',
      villainWasAggressor: true,
      villainAggression: 2,
      facingPreflopRaise: true,
      facingThreeBet: true,
    }),
  );
  assert.notEqual(d.action, 'FOLD', `AA must continue against a stack-committing 3-bet (got ${d.action}: ${d.reasons.join(' | ')})`);
});

// ── Postflop: the top-pair call-down for stacks ───────────────────────────

test('top pair does not call off a deep stack', () => {
  // Deep, and the turn bet commits well past 40% of the hand's starting
  // stack. Against the range that actually bets this big, top pair is a
  // bluff-catcher in a pool that does not bluff for stacks.
  const d = decide(
    spot({
      hero: c('Kh Qd'),
      board: c('Qs 7c 2d 8h'),
      potBB: 44,
      toCallBB: 62,
      effectiveStackBB: 110,
      heroStackBB: 110,
      committedBB: 30,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      villainAggression: 1,
      villainWasAggressor: false,
      heroWasAggressor: true,
    }),
  );
  assert.equal(d.action, 'FOLD', `Deep top pair facing a committing bet must fold (got ${d.action}: ${d.reasons.join(' | ')})`);
});

test('a set still stacks off on the same turn', () => {
  const d = decide(
    spot({
      hero: c('7h 7d'),
      board: c('Qs 7c 2d 8h'),
      potBB: 44,
      toCallBB: 62,
      effectiveStackBB: 110,
      heroStackBB: 110,
      committedBB: 30,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      villainAggression: 1,
      villainWasAggressor: false,
      heroWasAggressor: true,
    }),
  );
  assert.notEqual(d.action, 'FOLD', `A set must not be folded by the gate (got ${d.action}: ${d.reasons.join(' | ')})`);
});

test('short stacks still get top pair in', () => {
  // The gate is deep-stack discipline, not nittiness: at a 24bb starting
  // stack, top pair committing is simply poker.
  //
  // potBB is bet-INCLUSIVE, matching what the table reader actually hands
  // over: villain jammed 14 into 10, so the pot on hero's decision is 24.
  // This test used to pass the pre-bet 10 — which only worked because the
  // old evCall paid hero's call back as profit, and the two errors
  // cancelled. When evCall was corrected the mis-conventioned spot priced
  // as 14-to-win-24 instead of 14-to-win-38 and folded, correctly, given
  // the inputs it was actually handed.
  const d = decide(
    spot({
      hero: c('Ah Jc'),
      board: c('Jd 8c 3s'),
      potBB: 24,
      toCallBB: 14,
      effectiveStackBB: 14,
      heroStackBB: 14,
      committedBB: 10,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      villainAggression: 1,
    }),
  );
  assert.notEqual(d.action, 'FOLD', `Short-stack top pair must still commit (got ${d.action}: ${d.reasons.join(' | ')})`);
});

// ── The deep semi-bluff jam (the Qh8h hand) ───────────────────────────────

test('a deep draw does not raise-jam multiples of the pot', () => {
  // Qh8h jammed 115.5bb into a ~42bb pot at 47% equity — the single biggest
  // recorded loss. The draw may call at a price; it may not stack off deep on
  // fold equity this pool does not grant.
  const d = decide(
    spot({
      hero: c('Qh 8h'),
      board: c('Ah 9h 4c 2s'),
      potBB: 42,
      toCallBB: 20,
      effectiveStackBB: 115,
      heroStackBB: 115,
      committedBB: 45,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      villainAggression: 1,
    }),
  );
  assert.ok(
    d.action === 'CALL' || d.action === 'FOLD',
    `A deep flush draw facing a bet may call or fold, never jam (got ${d.action} ${d.sizeBB}bb: ${d.reasons.join(' | ')})`,
  );
});

// ── The honest-raise overlay ──────────────────────────────────────────────

test('a substantial raise folds out one pair even below the commitment trigger', () => {
  // 54s stacked off at 56% of stack through a raise the 40% trigger never
  // saw. This pool raises value, and a raise-sized turn raise is priced
  // against that value — one pair is a bluff-catcher there whatever the
  // model said about a first bet the same size. (A SMALL flop raise is
  // different: the raise-narrowed range still holds draws and worse pairs,
  // and top pair may peel one at a price — that call goes through the
  // honest-equity escape hatch, on numbers, not by rule.)
  const d = decide(
    spot({
      hero: c('Th 9c'),
      board: c('9s 6d 2c Kh'),
      potBB: 64,
      toCallBB: 22,
      effectiveStackBB: 120,
      heroStackBB: 120,
      committedBB: 10,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      villainAggression: 2,
    }),
  );
  assert.equal(d.action, 'FOLD', `Top pair weak kicker facing a real turn raise must fold (got ${d.action}: ${d.reasons.join(' | ')})`);
});

test('the overlay leaves a strong draw its price', () => {
  const d = decide(
    spot({
      hero: c('Ah Kh'),
      board: c('Qh 7h 2c'),
      potBB: 30,
      toCallBB: 9,
      effectiveStackBB: 120,
      heroStackBB: 120,
      committedBB: 6,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      villainAggression: 2,
    }),
  );
  assert.notEqual(d.action, 'FOLD', `The nut flush draw getting 4:1 must not be overlay-folded (got ${d.action}: ${d.reasons.join(' | ')})`);
});

// ── Re-raise sizing keys on the raise, not hero's increment ───────────────

test('a BB 3-bet is sized off the open plus the caller, not the 1.5bb increment', () => {
  // The recorded hand: QQ in the BB, 2.5bb open, one caller. The engine
  // 3-bet to 6bb — toCall (1.5bb after the posted blind) times 3.8 — a
  // min-click-looking raise into a multiway pot. Off the open, out of
  // position, with a caller, this is 4x+ the open.
  const d = decide(
    spot({
      hero: c('Qh Qs'),
      position: 'BB',
      potBB: 6,
      toCallBB: 1.5,
      effectiveStackBB: 95,
      heroStackBB: 95,
      committedBB: 1,
      villainPosition: 'CO',
      villainWasAggressor: true,
      villainAggression: 1,
      facingPreflopRaise: true,
    }),
  );
  assert.equal(d.action, 'RAISE', `QQ must 3-bet (got ${d.action}: ${d.reasons.join(' | ')})`);
  assert.ok(d.sizeBB >= 10, `The 3-bet must charge the open and the caller — expected 10bb+, got ${d.sizeBB}bb`);
});

test('a 4-bet is sized off the 3-bet, not the increment over the open', () => {
  const d = decide(
    spot({
      hero: c('Ah Kh'),
      position: 'CO',
      potBB: 13,
      toCallBB: 6.5,
      effectiveStackBB: 97.5,
      heroStackBB: 97.5,
      committedBB: 2.5,
      villainPosition: 'BTN',
      villainWasAggressor: true,
      villainAggression: 2,
      facingPreflopRaise: true,
      facingThreeBet: true,
    }),
  );
  assert.equal(d.action, 'RAISE', `AKs must 4-bet (got ${d.action}: ${d.reasons.join(' | ')})`);
  assert.ok(d.sizeBB >= 18 && d.sizeBB < 97.5, `The 4-bet should be ~2.3x the 9bb 3-bet, not 2.3x the increment — got ${d.sizeBB}bb`);
});

// ── The gate prices coolers as coolers ────────────────────────────────────

test('two pair heads-up still goes in deep', () => {
  const d = decide(
    spot({
      hero: c('Qd 8d'),
      board: c('Qs 8c 3h 2s'),
      potBB: 50,
      toCallBB: 70,
      effectiveStackBB: 120,
      heroStackBB: 120,
      committedBB: 35,
      villainPosition: 'BB',
      villainCalledPreflop: true,
      villainAggression: 1,
    }),
  );
  assert.notEqual(d.action, 'FOLD', `Top two pair must still stack off deep HU (got ${d.action}: ${d.reasons.join(' | ')})`);
});

// ── The gate must not fold the option it still has ────────────────────────
//
// Round 2026-09-18. The gate's floor is the better of the incremental price
// and a whole-stack breakeven, and on the flop the second of those assumes a
// commitment hero has not made: two cards are still to come and two decisions
// with them. Priced as though the rest of the stack always follows, an
// overpair on 5c2h8c folded to 27.5 into 110.5 — a call the engine's own
// `evC` put at +14.07bb, logged with the note "the incremental price said
// call; the commitment said no". 41.5bb, the fourth-largest loss in the round.

test('an overpair facing a small flop raise keeps its turn decision', () => {
  const d = decide(
    spot({
      hero: c('Jh Jc'),
      board: c('5c 2h 8c'),
      potBB: 110.5,
      toCallBB: 27.5,
      heroStackBB: 194,
      effectiveStackBB: 126,
      committedBB: 41.5,
      position: 'BB',
      villainPosition: 'CO',
      villainWasAggressor: true,
      villainAggression: 2,
      facingPreflopRaise: true,
    }),
  );
  assert.notEqual(
    d.action,
    'FOLD',
    `an overpair getting 4:1 on the flop with two cards to come must not be folded by the commitment gate (${d.reasons.join(' | ')})`,
  );
});

test('the river keeps the full-stack price — there is no option left to value', () => {
  // The same floor is correct once there is nothing to fold to. A weak pair
  // facing a near-pot river bet that commits the stack is still a fold.
  const d = decide(
    spot({
      hero: c('7h 7c'),
      board: c('Ad Kc 9s 4h 2d'),
      potBB: 90,
      toCallBB: 60,
      heroStackBB: 120,
      effectiveStackBB: 120,
      committedBB: 30,
      villainPosition: 'CO',
      villainWasAggressor: true,
      villainAggression: 3,
      facingPreflopRaise: true,
    }),
  );
  assert.equal(d.action, 'FOLD', `underpair on a river stack-off must still fold (got ${d.action}: ${d.reasons.join(' | ')})`);
});

// ── A jam range is a heads-up range ───────────────────────────────────────
//
// `JAM_PREMIUM` exists so `commitSize` may escalate a deep re-raise into the
// all-in it already is. AKo is in it because it is happy to get one caller.
// With a field still live nothing checked that, and a 42bb 3-bet from the SB
// became an 88bb shove of an 88bb stack into five opponents — the single
// biggest pot lost in the 2026-09-18 round, at -68.5bb.

test('a 3-bet into a live field is not escalated to a shove', () => {
  const d = decide(
    spot({
      hero: c('Ah Kd'),
      potBB: 21.5,
      toCallBB: 5.5,
      heroStackBB: 88,
      effectiveStackBB: 88,
      committedBB: 0.5,
      position: 'SB',
      villains: 5,
      villainPosition: 'HJ',
      villainWasAggressor: true,
      villainAggression: 1,
      facingPreflopRaise: true,
    }),
  );
  assert.equal(d.action, 'RAISE', `AKo should still 3-bet (got ${d.action})`);
  assert.ok(d.sizeBB < 88, `but not for the whole 88bb stack into five opponents — got ${d.sizeBB}bb`);
});

test('heads-up, the same escalation still happens', () => {
  // The guard is about the field, not about the hand. Remove the field and
  // the original behaviour has to survive intact.
  const d = decide(
    spot({
      hero: c('Ah Kd'),
      potBB: 21.5,
      toCallBB: 5.5,
      heroStackBB: 88,
      effectiveStackBB: 88,
      committedBB: 0.5,
      position: 'SB',
      villains: 1,
      villainPosition: 'HJ',
      villainWasAggressor: true,
      villainAggression: 1,
      facingPreflopRaise: true,
    }),
  );
  assert.ok(d.sizeBB >= 88, `heads-up AKo should still get the jam — got ${d.action} ${d.sizeBB}bb`);
});
