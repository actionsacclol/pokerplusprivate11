// The block-list matcher, pinned.
//
// The load-bearing rule is the hero exemption: the built-in block on the owner's
// own table name must stop *other* people's bots from sitting with them without
// ever stopping the owner's own run — because at the owner's table that name is
// hero, not an opponent. Everything else here guards the obvious ways that could
// regress: hero matched by accident, folded/empty seats counting, casing.

import assert from 'node:assert/strict';
import test from 'node:test';
import { matchBlockedOpponent, normaliseName } from './.build/blocklist.mjs';

const seat = (over) => ({ name: '', hero: false, empty: false, dealtIn: true, ...over });

test('an opponent on the user list stops the run and is named', () => {
  const m = matchBlockedOpponent([seat({ name: 'hero_seat', hero: true }), seat({ name: 'Villain99' })], ['villain99']);
  assert.ok(m);
  assert.equal(m.hidden, false);
  assert.match(m.message, /Villain99/);
});

test('the built-in block stops an opponent without naming them', () => {
  const m = matchBlockedOpponent([seat({ name: 'someone' }), seat({ name: 'flippedpro' })], []);
  assert.ok(m);
  assert.equal(m.hidden, true);
  assert.doesNotMatch(m.message, /flippedpro/i, 'a hidden block must never print the name');
});

test('the owner is never blocked by their own built-in name', () => {
  // flippedpro sitting as HERO is the owner running their own bot. No block.
  const table = [seat({ name: 'flippedpro', hero: true }), seat({ name: 'randomreg' })];
  assert.equal(matchBlockedOpponent(table, []), null);
});

test('the owner is never blocked by their own user-list name either', () => {
  const table = [seat({ name: 'flippedpro', hero: true }), seat({ name: 'someone_else' })];
  assert.equal(matchBlockedOpponent(table, ['flippedpro']), null);
});

test('matching is case-insensitive and tolerates surrounding space', () => {
  const m = matchBlockedOpponent([seat({ name: '  FlippedPro ' })], []);
  assert.ok(m, 'FlippedPro with odd casing/space is still the built-in block');
  assert.equal(m.hidden, true);
});

test('empty and not-dealt seats are not played against, so a blocked name there does not trip', () => {
  // A blocked player sitting out (empty) or not in this hand (not dealt in) is
  // not somebody hero is playing against, so the loop keeps going. The only
  // other seat is not on any list.
  const table = [
    seat({ name: 'blockedguy', empty: true }),
    seat({ name: 'flippedpro', dealtIn: false }),
    seat({ name: 'nobody_special' }),
  ];
  assert.equal(matchBlockedOpponent(table, ['blockedguy']), null);
});

test('a real dealt opponent still trips even when blocked seats are folded', () => {
  const table = [seat({ name: 'flippedpro', folded: true, empty: true }), seat({ name: 'target' })];
  const m = matchBlockedOpponent(table, ['target']);
  assert.ok(m);
  assert.equal(m.hidden, false);
});

test('an empty user list and no built-in match leaves the loop alone', () => {
  assert.equal(matchBlockedOpponent([seat({ name: 'a' }), seat({ name: 'b' })], []), null);
});

test('normaliseName lowercases and trims', () => {
  assert.equal(normaliseName('  ABc '), 'abc');
});
