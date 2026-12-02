// Alone at the table.
//
// On 2026-12-01 a run reached hand 50, the last opponent left, and the loop sat
// "running" at an empty table until it was stopped by hand. The rule: a full
// stretch with no other occupied seat ends the run; anybody sitting down resets it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { ALONE_HALT_MS, AloneWatch, othersSeated } from './.build/stake-alone.mjs';

const seat = (name, o = {}) => ({ name, empty: false, hero: false, ...o });

test('other players are occupied, named seats that are not hero', () => {
  assert.equal(othersSeated([seat('hero', { hero: true }), seat('', { empty: true }), seat('', { empty: true })]), 0);
  assert.equal(othersSeated([seat('hero', { hero: true }), seat('Aofisa'), seat('', { empty: true })]), 1);
  // A seat the client has not filled in is not somebody to play.
  assert.equal(othersSeated([seat('hero', { hero: true }), seat('  ')]), 0);
  // Sitting out still counts: they may sit back in, and the table is not empty.
  assert.equal(othersSeated([seat('hero', { hero: true }), seat('Ghoover'), seat('Aofisa')]), 2);
});

test('the run ends only after a full stretch alone', () => {
  const w = new AloneWatch();
  assert.deepEqual(w.observe(0, 1000), { aloneMs: 0, halt: false });
  assert.equal(w.observe(0, 1000 + ALONE_HALT_MS - 1).halt, false);
  assert.equal(w.observe(0, 1000 + ALONE_HALT_MS).halt, true);
});

test('anybody sitting down starts the wait over', () => {
  const w = new AloneWatch();
  w.observe(0, 0);
  w.observe(0, ALONE_HALT_MS - 5000);
  assert.deepEqual(w.observe(1, ALONE_HALT_MS - 4000), { aloneMs: 0, halt: false });
  // They leave again: the clock starts from there, not from the first time.
  assert.equal(w.observe(0, ALONE_HALT_MS).halt, false);
  assert.equal(w.observe(0, 2 * ALONE_HALT_MS - 1).halt, false);
  assert.equal(w.observe(0, 2 * ALONE_HALT_MS).halt, true);
});

test('a new session does not inherit the last one\'s wait', () => {
  const w = new AloneWatch();
  w.observe(0, 0);
  w.reset();
  assert.equal(w.observe(0, ALONE_HALT_MS + 1).halt, false);
});
