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
import {
  BUILT_IN_PROFILES,
  needsOpponentReads,
  profileNeedingReads,
  profileNotes,
  RECOMMENDED_PROFILE_ID,
} from './.build/sim.mjs';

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

// ── The way back from a hand-tuned profile ───────────────────────────────
//
// The 2026-09-18 round: nineteen sessions, two users, not one on default
// tuning — twenty-odd strategy hashes in a week, several carrying knobs the
// project has already measured as losing. The panel could copy a built-in but
// had no route back to one, so a drifted profile stayed drifted.

test('the recommended profile is a real built-in', () => {
  assert.ok(byId(RECOMMENDED_PROFILE_ID), `RECOMMENDED_PROFILE_ID must name a built-in (got ${RECOMMENDED_PROFILE_ID})`);
});

test('every built-in ships trap awareness off, so none of them warns about it', () => {
  // The knob measured -3.3 +-2.0 bb/100 over 40,000 paired deals. If a
  // built-in ever picks it up, this test is the thing that argues about it.
  for (const p of BUILT_IN_PROFILES) {
    const notes = profileNotes(p, settings(p.id, false));
    assert.ok(
      !notes.some((n) => /Trap awareness/.test(n.text)),
      `${p.name} should not be carrying trap awareness (got ${p.trapAwareness})`,
    );
  }
});

test('a hand-tuned profile with trap awareness on is warned, with a fix attached', () => {
  const drifted = { ...byId('balanced'), id: 'mine', name: 'Mine', builtIn: undefined, trapAwareness: 0.35 };
  const notes = profileNotes(drifted, settings('mine', false));
  const trap = notes.find((n) => /Trap awareness/.test(n.text));
  assert.ok(trap, 'a profile with trapAwareness > 0 must be warned about');
  assert.equal(trap.level, 'warn');
  assert.equal(trap.fix.trapAwareness, 0, 'the warning has to carry the one-click correction');
});

test('reads on with the exploit dial at zero is an info note, not a warning', () => {
  // The opposite mistake to Predator-with-reads-off, and much cheaper: the
  // user is paying for reads and not spending them. Worth saying once; not
  // worth an amber banner.
  const notes = profileNotes(byId('balanced'), settings('balanced', true));
  const idle = notes.find((n) => /Play the player/.test(n.text));
  assert.ok(idle, 'should mention that the one read that measured positive is off');
  assert.equal(idle.level, 'info');
  assert.equal(idle.fix, undefined, 'an info note must not silently rewrite the profile');
});

test('a clean profile with reads off says nothing at all', () => {
  assert.deepEqual(profileNotes(byId('balanced'), settings('balanced', false)), []);
});
