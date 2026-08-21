// Which recorder owns the session file.
//
// The failure this pins: `recorder.start()` supersedes whatever is open and
// `recorder.stop()` closes it, and both halves of the app call them. Arming the
// advisor while the autopilot was running rolled the rest of that run into a
// fresh session carrying the advisor's metadata — no table, no blinds, no
// starting stack, no chipsPerBB, no limits, no strategyHash — and switching the
// advisor off ended the autopilot's recording under "stopped listening".
//
// On the 2026-08-21 fleet round that was 11 of 85 sessions and 564 hands, 10%
// of the cohort, autopilot play that no stake or strategy cut can reach.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mayTakeSession } from './.build/recording.mjs';

test('nothing is recording, so anyone may start', () => {
  assert.equal(mayTakeSession(null, 'autopilot'), true);
  assert.equal(mayTakeSession(null, 'assistant'), true);
});

test('the advisor never takes the session from the autopilot', () => {
  // Both halves of the bug: arming the advisor mid-run must not replace the
  // session, and switching it off must not close it.
  assert.equal(mayTakeSession('autopilot', 'assistant'), false);
});

test('the autopilot supersedes an advisor session', () => {
  // Unchanged, and deliberately so — the autopilot's metadata is a superset of
  // the advisor's, so nothing is lost by the swap. This is the ordering that
  // always worked: start advising, then start the autopilot.
  assert.equal(mayTakeSession('assistant', 'autopilot'), true);
});

test('each may restart its own', () => {
  assert.equal(mayTakeSession('autopilot', 'autopilot'), true);
  assert.equal(mayTakeSession('assistant', 'assistant'), true);
});

test('the rule is asymmetric — exactly one pairing is refused', () => {
  // Guards against a future simplification to "the second caller always wins"
  // or "the first caller always wins": either would reintroduce one half of the
  // bug while looking tidier.
  const pairs = [
    [null, 'autopilot'],
    [null, 'assistant'],
    ['autopilot', 'autopilot'],
    ['autopilot', 'assistant'],
    ['assistant', 'autopilot'],
    ['assistant', 'assistant'],
  ];
  const refused = pairs.filter(([open, by]) => !mayTakeSession(open, by));
  assert.deepEqual(refused, [['autopilot', 'assistant']]);
});
