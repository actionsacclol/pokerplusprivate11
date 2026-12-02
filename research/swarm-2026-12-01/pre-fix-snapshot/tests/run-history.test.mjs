// The run history: one row per autopilot run.
//
// The interesting behaviour is not "does it store a thing" — it is which row a
// stop closes when two runs overlap, and what happens to a run the app never
// got to close. Both are states a long unattended session actually reaches.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

let dir;
let runs;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-runs-'));
  process.env.KRYPT_TEST_USERDATA = dir;
  runs = await import('./.build/run-history.mjs');
});

after(() => {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* a locked temp dir is not a test failure */
  }
});

function begin(id, startedAt = 1_000) {
  runs.begin({ id, startedAt, startStackBB: 100, chipsPerBB: 0.02, seats: 6, blinds: '0.01/0.02' });
}

function finish(id, over = {}) {
  runs.finish(id, {
    endedAt: 5_000,
    hands: 42,
    actions: 40,
    endStackBB: 112,
    netBB: 12,
    chipsPerBB: 0.02,
    breaksTaken: 1,
    mixedActions: 3,
    stopKind: 'manual',
    stopMessage: 'Stopped by the user.',
    ...over,
  });
}

test('a run is listed the moment it starts, before it has ended', () => {
  runs.clear();
  begin('run-a');
  const [r] = runs.list();
  assert.equal(r.id, 'run-a');
  assert.equal(r.endedAt, null);
  assert.equal(r.stopKind, null, 'an open run has no stop reason yet');
  assert.equal(r.hands, 0);
  // The end stack starts at the start stack rather than zero, so a run that has
  // not acted yet reads as level rather than as having lost its whole stack.
  assert.equal(r.endStackBB, 100);
  assert.equal(r.netBB, 0);
});

test('finishing writes the final tallies onto that run', () => {
  runs.clear();
  begin('run-a');
  finish('run-a');
  const [r] = runs.list();
  assert.equal(r.endedAt, 5_000);
  assert.equal(r.hands, 42);
  assert.equal(r.actions, 40);
  assert.equal(r.netBB, 12);
  assert.equal(r.stopKind, 'manual');
  assert.equal(r.breaksTaken, 1);
  assert.equal(r.mixedActions, 3);
});

test('a stop closes its own run, not whichever one is newest', () => {
  runs.clear();
  begin('run-a', 1_000);
  begin('run-b', 2_000);
  // The late stop from the *first* run arrives after the second has begun —
  // which is exactly what a restart does. Closing "the newest" would put run-a's
  // numbers onto run-b and leave run-a open forever.
  finish('run-a', { hands: 7 });

  const list = runs.list();
  const a = list.find((r) => r.id === 'run-a');
  const b = list.find((r) => r.id === 'run-b');
  assert.equal(a.hands, 7, 'run-a took its own tallies');
  assert.equal(a.endedAt, 5_000);
  assert.equal(b.endedAt, null, 'run-b is untouched and still running');
  assert.equal(b.hands, 0);
});

test('finishing an unknown id invents nothing', () => {
  runs.clear();
  begin('run-a');
  finish('run-that-never-started');
  const list = runs.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'run-a');
  assert.equal(list[0].endedAt, null);
});

test('progress updates an open run and leaves a closed one alone', () => {
  runs.clear();
  begin('run-a');
  runs.progress('run-a', { hands: 5, actions: 4, endStackBB: 90, netBB: -10, chipsPerBB: 0.02 });
  assert.equal(runs.list()[0].hands, 5);
  assert.equal(runs.list()[0].netBB, -10);

  finish('run-a', { hands: 42 });
  runs.progress('run-a', { hands: 999, actions: 999, endStackBB: 1, netBB: 1, chipsPerBB: 0.02 });
  assert.equal(runs.list()[0].hands, 42, 'a closed run is not reopened by a late progress call');
});

test('newest first', () => {
  runs.clear();
  begin('older', 1_000);
  begin('newer', 2_000);
  assert.deepEqual(
    runs.list().map((r) => r.id),
    ['newer', 'older'],
  );
});

test('a run the app never closed is repaired on the next load, not left running', async () => {
  runs.clear();
  begin('crashed', 1_000);

  // Simulate the next launch: a fresh module instance reading the same file.
  // The run was never finished, so on disk it still has endedAt null and no
  // stop reason — indistinguishable, without this repair, from the run that is
  // happening right now.
  const second = await import(`./.build/run-history.mjs?reload=${Date.now()}`);
  const [r] = second.list();
  assert.equal(r.id, 'crashed');
  assert.equal(r.stopKind, 'interrupted');
  assert.match(r.stopMessage, /closed before this run was stopped/i);
  // The end time is genuinely unknown, so it stays null rather than being
  // invented from the time the app happened to restart.
  assert.equal(r.endedAt, null);
});
