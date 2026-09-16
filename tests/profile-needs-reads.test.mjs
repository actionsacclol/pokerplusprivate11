// A profile that cannot play as advertised has to say so.
//
// Predator's whole point is `exploit`, which moves fold equity toward a
// villain's MEASURED fold-to-c-bet. `exploitRead` returns null when
// `useOpponentReads` is off — so with reads off the dial is not weaker, it is
// inert, and the bot plays plain Balanced while the picker still says Predator.
// Reads are off by default, so that was the out-of-the-box experience.
//
// The fix is a warning rather than a silent flip of the setting: reads off is
// the record-only rule every measured session depends on, and turning it on
// behind the user's back would change `strategyHash` and quietly move them into
// a different cohort. These tests pin the predicate both surfaces read from, so
// the header and the Strategy page cannot drift apart about it — which is the
// exact bug this class of thing produced once before, when the header said
// Balanced while the engine played Aggressive.

import assert from 'node:assert/strict';
import test from 'node:test';
import { BUILT_IN_PROFILES, needsOpponentReads, profileNeedingReads } from './.build/sim.mjs';

const byId = (id) => BUILT_IN_PROFILES.find((p) => p.id === id);
const settings = (activeProfileId, useOpponentReads) => ({
  activeProfileId,
  useOpponentReads,
  strategyProfiles: [],
});

test('only the exploit profile needs reads', () => {
  assert.equal(needsOpponentReads(byId('predator')), true);
  for (const id of ['tight', 'balanced', 'aggressive', 'wander', 'anchor']) {
    assert.equal(needsOpponentReads(byId(id)), false, `${id} must not claim to need reads`);
  }
});

test('a profile with no exploit field at all is not flagged', () => {
  // Every profile saved before the knob existed. Absent means off, and off
  // needs nothing — a legacy profile must not start warning after an update.
  assert.equal(needsOpponentReads({ id: 'old', name: 'Old', openShift: 0 }), false);
});

test('the warning fires for Predator with reads off, and only then', () => {
  assert.equal(profileNeedingReads(settings('predator', false))?.id, 'predator');
  assert.equal(profileNeedingReads(settings('predator', true)), null);
  assert.equal(profileNeedingReads(settings('balanced', false)), null);
  assert.equal(profileNeedingReads(settings('wander', false)), null);
});

test('a custom profile that turns exploit on is flagged like a built-in', () => {
  const mine = { id: 'mine', name: 'Mine', openShift: 0, exploit: 0.4 };
  const s = { activeProfileId: 'mine', useOpponentReads: false, strategyProfiles: [mine] };
  assert.equal(profileNeedingReads(s)?.id, 'mine');
  assert.equal(profileNeedingReads({ ...s, useOpponentReads: true }), null);
});

test('an unknown or deleted active profile warns about nothing', () => {
  // `tuningFor` falls back to the risk style here, which needs no reads. A
  // warning pointing at a profile that is not there would be worse than none.
  assert.equal(profileNeedingReads(settings('deleted-profile', false)), null);
});

test('the exploit dial at zero does not trip it', () => {
  // The slider exists on every profile; sitting at its default is not a claim
  // on reads. Anchor ships `exploit: 0` explicitly, so this is a real case.
  assert.equal(needsOpponentReads({ id: 'z', name: 'Z', openShift: 0, exploit: 0 }), false);
  assert.equal(needsOpponentReads(byId('anchor')), false);
});
