// The stack-commitment rules, pinned to the hand that exposed them.
//
// AnteUp7899 2026-09-13T10-08-59, hand 29: hero 3-bet KsKd to 19.4bb on the
// button, the 3-bettor jammed to 114.6, the solver said RAISE 99 (the stack),
// and the bot clicked Fold. The client offers only Fold and Call against an
// all-in, so the sizing fallback took "the passive line priced by the engine's
// numbers" — and the engine's number was 28% against four opponents, two of
// whom were blinds that had folded twenty seconds earlier. The action record
// reads `solved: RAISE 99, played: FOLD`.

import assert from 'node:assert/strict';
import test from 'node:test';
import { commitsStack, passiveInstead, shoveStandsIn } from './.build/stake-allin.mjs';

const facingJam = { buttons: ['Fold', 'Call 9.52'], toCallBB: 95.2 };

test('a raise that was the stack becomes a call when only a call is on the bar', () => {
  // The recorded decision: equity 0.282 against a 0.409 price — the number
  // the old rule folded on.
  const r = passiveInstead(
    'RAISE',
    'the client is showing no way to size it — no preset row, no amount box',
    { equity: 0.282, requiredEquity: 0.409 },
    facingJam,
    { plannedSizeBB: 99, stackBehindBB: 99 },
  );
  assert.equal(r.action, 'CALL');
  assert.equal(r.sizeBB, 95.2);
  assert.match(r.note, /calling as chosen/);
});

test('an ordinary raise that cannot be sized is still priced by equity', () => {
  // Wanted a 20bb raise off a 99bb stack: not the stack, so the old rule stands.
  const fold = passiveInstead(
    'RAISE',
    'no preset row, no amount box',
    { equity: 0.2, requiredEquity: 0.35 },
    { buttons: ['Fold', 'Call 0.30'], toCallBB: 3 },
    { plannedSizeBB: 20, stackBehindBB: 99 },
  );
  assert.equal(fold.action, 'FOLD');
  const call = passiveInstead(
    'RAISE',
    'no preset row, no amount box',
    { equity: 0.5, requiredEquity: 0.35 },
    { buttons: ['Fold', 'Call 0.30'], toCallBB: 3 },
    { plannedSizeBB: 20, stackBehindBB: 99 },
  );
  assert.equal(call.action, 'CALL');
});

test('without a plan the fallback behaves exactly as before', () => {
  assert.equal(passiveInstead('RAISE', 'why', { equity: 0.282, requiredEquity: 0.409 }, facingJam).action, 'FOLD');
  assert.equal(passiveInstead('RAISE', 'why', { equity: 0.5, requiredEquity: 0.409 }, facingJam).action, 'CALL');
  assert.equal(passiveInstead('BET', 'why', { equity: 0.1, requiredEquity: 0 }, { buttons: ['Fold', 'Check'], toCallBB: 0 }).action, 'CHECK');
  assert.equal(passiveInstead('BET', 'why', { equity: 0.1, requiredEquity: 0 }, { buttons: [], toCallBB: 0 }).action, 'FOLD');
});

test('a stack-sized bet with no call on the bar still checks or folds', () => {
  assert.equal(
    passiveInstead('BET', 'why', { equity: 0.9, requiredEquity: 0 }, { buttons: ['Check', 'Fold'], toCallBB: 0 }, { plannedSizeBB: 40, stackBehindBB: 40 }).action,
    'CHECK',
  );
});

// ── The lone All-In button ────────────────────────────────────────────────

test('a shove chosen after a 3-bet is recognised as the All-In on the bar', () => {
  // 19.4 in front, 99 behind: the engine says 99 (chips behind), shove-to is 118.4.
  assert.equal(shoveStandsIn(99, 118.4, 99), true);
  // And the plain case, nothing in front.
  assert.equal(shoveStandsIn(36.9, 36.9, 36.9), true);
});

test('a raise nowhere near the stack is not a shove', () => {
  assert.equal(shoveStandsIn(20, 118.4, 99), false);
  assert.equal(shoveStandsIn(8, 99, 99), false);
  assert.equal(shoveStandsIn(8, 0, 99), false, 'no shove-to means no shove');
});

// ── The all-in switch sees every stack-off ────────────────────────────────

const presets = [
  { label: '2BB', bb: 2 },
  { label: '2.5BB', bb: 2.5 },
  { label: 'Max', allIn: true },
];

test('a raise pressed through the Max preset is a stack commitment', () => {
  // 09-55-39 hand 5: RAISE 91 with 91 behind, clicked via Max, switch off.
  assert.equal(
    commitsStack({ action: 'RAISE', preset: 'Max', presetsOnScreen: presets, sizeBB: 91, stackBehindBB: 91, toCallBB: 22 }),
    'preset',
  );
});

test('a typed raise sized at the stack is a stack commitment', () => {
  assert.equal(
    commitsStack({ action: 'RAISE', preset: null, presetsOnScreen: null, sizeBB: 99, stackBehindBB: 99, toCallBB: 95.2 }),
    'size',
  );
  assert.equal(
    commitsStack({ action: 'BET', preset: null, presetsOnScreen: [{ label: '50%', potFraction: 0.5 }], sizeBB: 36.9, stackBehindBB: 36.9, toCallBB: 0 }),
    'size',
  );
});

test('the two cases the gate already caught still count', () => {
  assert.equal(commitsStack({ action: 'ALL-IN', preset: null, presetsOnScreen: null, sizeBB: 50, stackBehindBB: 50, toCallBB: 0 }), 'all-in');
  assert.equal(commitsStack({ action: 'CALL', preset: null, presetsOnScreen: null, sizeBB: 0, stackBehindBB: 40, toCallBB: 39.5 }), 'call');
});

test('ordinary actions are not stack commitments', () => {
  assert.equal(commitsStack({ action: 'RAISE', preset: '2.5BB', presetsOnScreen: presets, sizeBB: 2.5, stackBehindBB: 99, toCallBB: 1 }), null);
  assert.equal(commitsStack({ action: 'RAISE', preset: null, presetsOnScreen: presets, sizeBB: 20, stackBehindBB: 99, toCallBB: 5 }), null);
  assert.equal(commitsStack({ action: 'CALL', preset: null, presetsOnScreen: null, sizeBB: 0, stackBehindBB: 99, toCallBB: 95.2 }), null, '96% of the stack is under the 98% line the click path uses');
  assert.equal(commitsStack({ action: 'FOLD', preset: null, presetsOnScreen: null, sizeBB: 0, stackBehindBB: 99, toCallBB: 5 }), null);
  assert.equal(commitsStack({ action: 'CHECK', preset: null, presetsOnScreen: null, sizeBB: 0, stackBehindBB: 99, toCallBB: 0 }), null);
});
