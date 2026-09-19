// The open range looks at who is still to act.
//
// Measured on the simulator's pool split by looseness (2026-09-18): the same
// Aggressive opens made +33 bb/100 at tight tables and −83 at loose ones.
// Take-downs fell from 13.4 to 2.0 bb/100 of all hands and the raiser then
// check-folded multiway for −14. `openRange` already scaled with the NUMBER of
// players behind; `Spot.behindRead` lets it see what they are, and
// `behindTighten` turns that into the same whole-seat shift `openShift` is.
//
// Two things are pinned here: the thresholds, and that it can only ever
// tighten — a read must never widen a profile past what its owner set.

import assert from 'node:assert/strict';
import test from 'node:test';
import { behindTighten, decide, parseCards, rangePercent, openRange, tuningForStyle } from './.build/poker.mjs';
import { BUILT_IN_PROFILES, RECOMMENDED_PROFILE_ID, DEFAULT_SETTINGS } from './.build/sim.mjs';

const c = (s) => parseCards(s);

test('at the shipped default of 0 the read is never consulted', () => {
  // The A/B was a wash (0.0 +-2.5 loose, -1.1 +-1.5 mixed), so the released
  // engine has to be the measured one: whatever the field looks like, dial 0
  // opens exactly what the profile says.
  for (const read of [null, { players: 5, vpip: 0.9 }, { players: 2, vpip: 0.5 }]) {
    assert.equal(behindTighten(read, 0), 0);
    assert.equal(behindTighten(read, undefined), 0, 'a profile saved before the knob existed is at 0');
  }
});

test('no read, a thin read, or a tight field leaves the open alone', () => {
  assert.equal(behindTighten(null, 1), 0);
  assert.equal(behindTighten(undefined, 1), 0);
  assert.equal(behindTighten({ players: 1, vpip: 0.9 }, 1), 0, 'one readable player is not a field');
  assert.equal(behindTighten({ players: 4, vpip: 0.24 }, 1), 0, 'the pool median is not loose');
  assert.equal(behindTighten({ players: 4, vpip: 0.37 }, 1), 0, 'just under the first threshold');
});

test('a loose field tightens one seat, a very loose one two, and never more', () => {
  assert.equal(behindTighten({ players: 2, vpip: 0.38 }, 1), 1);
  assert.equal(behindTighten({ players: 3, vpip: 0.45 }, 1), 1);
  assert.equal(behindTighten({ players: 2, vpip: 0.5 }, 1), 2);
  assert.equal(behindTighten({ players: 5, vpip: 0.9 }, 1), 2, 'two seats is the ceiling');
  assert.equal(behindTighten({ players: 5, vpip: 0.9 }, 0.5), 1, 'half a dial is half the shift');
});

test('it only ever tightens — a read cannot widen a profile', () => {
  for (const vpip of [0, 0.1, 0.24, 0.38, 0.5, 1]) {
    assert.ok(behindTighten({ players: 4, vpip }, 1) >= 0, `vpip ${vpip} must not widen`);
  }
});

test('a hand at the edge of the button range opens into a tight field and folds into a loose one', () => {
  // KTo is in the button's 49% range at shift 0 and out of the 21% range at
  // shift +2, so the read is the only thing that changes the decision.
  const at0 = openRange('BTN', 6, 0);
  const at2 = openRange('BTN', 6, 2);
  assert.ok(rangePercent(at2) < rangePercent(at0), 'two seats tighter must be a narrower range');
  const spot = (behindRead) => ({
    hero: c('Kh Td'),
    board: [],
    potBB: 1.5,
    toCallBB: 1,
    heroStackBB: 100,
    effectiveStackBB: 100,
    position: 'BTN',
    seats: 6,
    villains: 5,
    villainPosition: null,
    villainWasAggressor: false,
    villainCalledPreflop: false,
    villainAggression: 0,
    facingPreflopRaise: false,
    facingThreeBet: false,
    readConfidence: 1,
    simIterations: 2000,
    seed: 7,
    behindRead,
    tuning: { ...tuningForStyle('balanced'), fieldSense: 1 },
  });
  const tight = decide(spot({ players: 3, vpip: 0.2 }));
  const loose = decide(spot({ players: 3, vpip: 0.55 }));
  assert.equal(tight.action, 'RAISE', `KTo should open the button into a tight field (got ${tight.action})`);
  assert.equal(loose.action, 'FOLD', `KTo should not open into a 55%-VPIP field (got ${loose.action}: ${loose.reasons.join(' | ')})`);
  assert.ok(loose.reasons.some((r) => /tightened 2 seats/.test(r)), 'the fold has to say why');
});

// ── The release defaults ──────────────────────────────────────────────────

test('2.6.0 ships Aggressive as the default profile, and it is the recommended one', () => {
  assert.equal(DEFAULT_SETTINGS.activeProfileId, 'aggressive');
  assert.equal(DEFAULT_SETTINGS.activeProfileId, RECOMMENDED_PROFILE_ID, 'the default and the recommendation must agree');
  assert.equal(DEFAULT_SETTINGS.style, 'aggressive', 'the style fallback must match the profile');
  assert.ok(BUILT_IN_PROFILES.some((p) => p.id === DEFAULT_SETTINGS.activeProfileId));
});
