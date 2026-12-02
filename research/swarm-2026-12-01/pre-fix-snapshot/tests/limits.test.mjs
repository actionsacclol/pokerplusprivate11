// Limits edited mid-run, pinned to the session that stopped on a keystroke.
//
// AnteUp7899 2026-09-13T10-01-55: session-start recorded stopLossBB 100; the
// halt three hands later read "Down 1.0bb, at the 1bb stop-loss." The user was
// retyping the limit for the next run and the loop enforced a value the field
// held for a moment.

import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMIT_SETTLE_MS, settleLimits, startLimits } from './.build/limits.mjs';

const base = { stopLossBB: 100, stopWinBB: 200, maxHands: 200, maxMinutes: 120 };
const at = (l, over) => ({ ...l, ...over });

test('the limits at start are enforced at once', () => {
  const s = startLimits(base, 1000);
  const r = settleLimits(s, base, 1001);
  assert.deepEqual(r.limits, base);
  assert.equal(r.changed, false);
  assert.equal(r.pending, false);
});

test('a value passing through the field is never enforced', () => {
  const s = startLimits(base, 0);
  // Typing "400": the field holds 4, then 40, then 400, a few hundred ms apart.
  let r = settleLimits(s, at(base, { stopLossBB: 4 }), 500);
  assert.equal(r.limits.stopLossBB, 100);
  assert.equal(r.pending, true);
  r = settleLimits(s, at(base, { stopLossBB: 40 }), 900);
  assert.equal(r.limits.stopLossBB, 100);
  r = settleLimits(s, at(base, { stopLossBB: 400 }), 1300);
  assert.equal(r.limits.stopLossBB, 100);
  // Still settling just under the window…
  r = settleLimits(s, at(base, { stopLossBB: 400 }), 1300 + LIMIT_SETTLE_MS - 1);
  assert.equal(r.limits.stopLossBB, 100);
  assert.equal(r.changed, false);
  // …and enforced once it has sat still.
  r = settleLimits(s, at(base, { stopLossBB: 400 }), 1300 + LIMIT_SETTLE_MS);
  assert.equal(r.limits.stopLossBB, 400);
  assert.equal(r.changed, true);
  assert.equal(r.pending, false);
});

test('the "1" that ended the session is enforced only if it is left there', () => {
  const s = startLimits(base, 0);
  settleLimits(s, at(base, { stopLossBB: 1 }), 100);
  assert.equal(settleLimits(s, at(base, { stopLossBB: 1 }), 100 + LIMIT_SETTLE_MS - 1).limits.stopLossBB, 100);
  assert.equal(settleLimits(s, at(base, { stopLossBB: 1 }), 100 + LIMIT_SETTLE_MS).limits.stopLossBB, 1, 'left there for three seconds: that is the setting');
});

test('changing back before it settles enforces nothing', () => {
  const s = startLimits(base, 0);
  settleLimits(s, at(base, { stopWinBB: 0 }), 100);
  const r = settleLimits(s, base, 200 + LIMIT_SETTLE_MS);
  assert.deepEqual(r.limits, base);
  assert.equal(r.changed, false);
  assert.equal(r.pending, false);
});

test('changed is reported once per settled edit', () => {
  const s = startLimits(base, 0);
  const edit = at(base, { maxHands: 50 });
  settleLimits(s, edit, 100);
  assert.equal(settleLimits(s, edit, 100 + LIMIT_SETTLE_MS).changed, true);
  assert.equal(settleLimits(s, edit, 200 + LIMIT_SETTLE_MS).changed, false);
});
