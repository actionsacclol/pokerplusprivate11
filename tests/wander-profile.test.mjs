// The Wander profile's four behavioural knobs.
//
// Each one was asked for because something specific went wrong, and each test
// here is that thing. The load-bearing test is the last group: with every knob
// at zero the engine must play EXACTLY as it did before they existed, because
// that is what keeps Balanced comparable to every hand the fleet has already
// sent and what makes a Wander-vs-Balanced verdict mean anything.

import assert from 'node:assert/strict';
import test from 'node:test';
import { decide, parseCards, vsRaiseCharts, rangePercent } from './.build/poker.mjs';
import { BUILT_IN_PROFILES, hashableTuning } from './.build/sim.mjs';

const c = (s) => parseCards(s);

const OFF = {
  openShift: 0,
  valueGate: 0.61,
  betMargin: 0.03,
  villainTightness: 1,
  isoBase: 2.5,
  blindDefence: 0,
  raiseSizeSense: 0,
  slowplay: 0,
  trapAwareness: 0,
};
const profile = (id) => {
  const p = BUILT_IN_PROFILES.find((x) => x.id === id);
  assert.ok(p, `profile ${id} must exist`);
  return {
    openShift: p.openShift,
    valueGate: p.valueGate,
    betMargin: p.betMargin,
    villainTightness: p.villainTightness,
    isoBase: p.isoBase ?? 2.5,
    blindDefence: p.blindDefence ?? 0,
    raiseSizeSense: p.raiseSizeSense ?? 0,
    slowplay: p.slowplay ?? 0,
    trapAwareness: p.trapAwareness ?? 0,
  };
};
const WANDER = profile('wander');
// Trap awareness ships OFF in every built-in: at 1 it measured -3.3 +-2.0
// bb/100 over 40,000 paired deals. The knob still has to WORK — it is exposed
// as a slider and a field round may yet vindicate it — so these tests drive it
// explicitly rather than through a profile.
const TRAPPY = { ...WANDER, trapAwareness: 1 };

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
    villainPosition: 'BB',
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

// ── Blind defence ─────────────────────────────────────────────────────────

test('the recorded A9s fold is a call under Wander', () => {
  // 2026-09-14, three-handed at 0.05/0.1: hero posts the small blind, the
  // button opens to 2.5, and the engine folded A9s with 39.9% equity against a
  // 33.3% price. Its own solve refuted the fold; the chart made it anyway,
  // because `CALL_SB` is one fixed range for every table size.
  const s = {
    hero: c('9d Ad'),
    position: 'SB',
    seats: 3,
    villains: 2,
    potBB: 4,
    toCallBB: 2,
    committedBB: 0.5,
    villainPosition: 'BTN',
    villainWasAggressor: true,
    villainAggression: 1,
    facingPreflopRaise: true,
  };
  assert.equal(decide(spot({ ...s, tuning: OFF })).action, 'FOLD', 'the old behaviour, pinned so the fix is visible');
  assert.notEqual(decide(spot({ ...s, tuning: WANDER })).action, 'FOLD', 'A9s getting 33% with 40% must continue');
});

test('a short table defends wider than a full one', () => {
  const wide = rangePercent(vsRaiseCharts('BB', 'BTN', 3, 1).call);
  const full = rangePercent(vsRaiseCharts('BB', 'BTN', 9, 1).call);
  const off = rangePercent(vsRaiseCharts('BB', 'BTN', 3, 0).call);
  assert.ok(wide > full, `three-handed must defend wider than nine-handed (${wide} vs ${full})`);
  assert.ok(full > off, 'the dial must widen the full-ring range too');
});

// ── Raise-size sense ──────────────────────────────────────────────────────

test('the same hand calls a standard open and folds an oversized one', () => {
  const at = (to) =>
    decide(
      spot({
        hero: c('Kh Th'),
        potBB: 1.5 + to,
        toCallBB: to,
        villainPosition: 'CO',
        villainWasAggressor: true,
        villainAggression: 1,
        facingPreflopRaise: true,
        tuning: WANDER,
      }),
    ).action;
  assert.equal(at(2.5), 'CALL', 'KTs flats an ordinary button-vs-cutoff open');
  assert.equal(at(4), 'FOLD', 'the same flat against a 4bb open is paying a premium to see a flop');
});

test('the 3-bet range is NOT tightened by the size', () => {
  // A hand that wants to re-raise wants it more once the opener has built the
  // pot, not less. Only the flat is discounted.
  const d = decide(
    spot({
      hero: c('Ac Ad'),
      potBB: 1.5 + 5,
      toCallBB: 5,
      villainPosition: 'CO',
      villainWasAggressor: true,
      villainAggression: 1,
      facingPreflopRaise: true,
      tuning: WANDER,
    }),
  );
  assert.equal(d.action, 'RAISE', `aces must still 3-bet a 5bb open (got ${d.action})`);
});

// ── Slowplay ──────────────────────────────────────────────────────────────

test('a monster on a dry board checks back sometimes, and not always', () => {
  const actions = [];
  for (let seed = 1; seed <= 40; seed++) {
    actions.push(
      decide(
        spot({
          hero: c('7c 7d'),
          board: c('7h 2s 9d'),
          potBB: 7,
          heroStackBB: 96,
          effectiveStackBB: 96,
          committedBB: 3.5,
          heroWasAggressor: true,
          villainCalledPreflop: true,
          seed,
          tuning: WANDER,
        }),
      ).action,
    );
  }
  const checks = actions.filter((a) => a === 'CHECK').length;
  assert.ok(checks > 4 && checks < 28, `expected a mix around 35%, got ${checks}/40 checks`);
});

test('the same hand always makes the same choice', () => {
  // Frequency play has to be reproducible or no replay, duplicate-deal sim or
  // test can ever compare two strategies.
  const once = () =>
    decide(
      spot({
        hero: c('7c 7d'),
        board: c('7h 2s 9d'),
        potBB: 7,
        heroStackBB: 96,
        effectiveStackBB: 96,
        committedBB: 3.5,
        heroWasAggressor: true,
        villainCalledPreflop: true,
        seed: 3,
        tuning: WANDER,
      }),
    ).action;
  assert.equal(once(), once());
});

test('nothing slowplays on the river, and nothing slowplays a wet board', () => {
  const river = decide(
    spot({
      hero: c('7c 7d'),
      board: c('7h 2s 9d Kc 4h'),
      potBB: 20,
      heroStackBB: 90,
      effectiveStackBB: 90,
      committedBB: 10,
      heroWasAggressor: true,
      villainCalledPreflop: true,
      seed: 1,
      tuning: WANDER,
    }),
  );
  assert.notEqual(river.action, 'CHECK', 'a river check collects nothing later — it is just a bet not made');
  let wetChecks = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const d = decide(
      spot({
        hero: c('7c 7d'),
        board: c('7h 8h 9h'),
        potBB: 7,
        heroStackBB: 96,
        effectiveStackBB: 96,
        committedBB: 3.5,
        heroWasAggressor: true,
        villainCalledPreflop: true,
        seed,
        tuning: WANDER,
      }),
    );
    if (d.action === 'CHECK' && /checking it back/.test(d.reasons.join(' '))) wetChecks++;
  }
  assert.equal(wetChecks, 0, 'a set on a monotone connected board is not safe enough to slowplay');
});

// ── Trap awareness ────────────────────────────────────────────────────────

test('a straight folds when the flush got there and the money says so', () => {
  const s = {
    hero: c('9c 8d'),
    board: c('Jh Th 7h 2s'),
    potBB: 34,
    toCallBB: 16,
    heroStackBB: 150,
    effectiveStackBB: 150,
    committedBB: 10,
    heroWasAggressor: true,
    villainCalledPreflop: true,
    villainAggression: 2,
    villainBarrels: 1,
  };
  assert.equal(decide(spot({ ...s, tuning: OFF })).action, 'CALL', 'the old behaviour, pinned');
  assert.equal(decide(spot({ ...s, tuning: WANDER })).action, 'CALL', 'Wander ships with the knob off');
  assert.equal(decide(spot({ ...s, tuning: TRAPPY })).action, 'FOLD', 'and the knob still works when turned on');
});

test('the nuts never fold to it', () => {
  // A gate that folds the best hand is not discipline, it is a bug. Both of
  // these beat everything the value slice can hold.
  for (const [hero, board] of [
    [c('Ah 4h'), c('Kh 9h 3h 2c')],
    [c('7c 7d'), c('7h 7s 3d Kc')],
  ]) {
    const d = decide(
      spot({
        hero,
        board,
        potBB: 34,
        toCallBB: 16,
        heroStackBB: 150,
        effectiveStackBB: 150,
        committedBB: 10,
        heroWasAggressor: true,
        villainCalledPreflop: true,
        villainAggression: 2,
        villainBarrels: 1,
        tuning: TRAPPY,
      }),
    );
    assert.notEqual(d.action, 'FOLD', `${d.handLabel} must never fold here: ${d.reasons.join(' | ')}`);
  }
});

test('a trapped hand cannot escape by raising instead of calling', () => {
  // The historical barrel gate only ever stopped a call, which is right for a
  // bluff-catcher. Raising a hand the value slice has beaten is the same
  // mistake and costs more, so this flag has to gate both.
  const d = decide(
    spot({
      hero: c('9c 8d'),
      board: c('Jh Th 7h 2s'),
      potBB: 34,
      toCallBB: 16,
      heroStackBB: 150,
      effectiveStackBB: 150,
      committedBB: 10,
      heroWasAggressor: true,
      villainCalledPreflop: true,
      villainAggression: 2,
      villainBarrels: 1,
      tuning: TRAPPY,
    }),
  );
  assert.ok(!['RAISE', 'ALL-IN'].includes(d.action), `got ${d.action}`);
});

// ── The profiles themselves ───────────────────────────────────────────────

test('Wander and Anchor exist and differ in the ways they claim to', () => {
  const w = profile('wander');
  const a = profile('anchor');
  assert.ok(w.openShift < 0 && a.openShift > 0, 'Wander opens wider, Anchor tighter');
  assert.ok(w.slowplay > 0 && a.slowplay === 0, 'only Wander slowplays');
  assert.equal(w.trapAwareness, 0, 'trap awareness ships off — it measured -3.3 +-2.0 bb/100 at full strength');
  assert.equal(a.trapAwareness, 0, 'and off in Anchor for the same reason');
  assert.ok(w.raiseSizeSense > 0 && a.raiseSizeSense > 0, 'raise-size sense is a correction, not a style — both have it');
  assert.ok(a.valueGate > w.valueGate, 'Anchor demands more before putting money in');
});

test('every knob at zero reproduces the old engine exactly', () => {
  // The whole comparison rests on this. If Balanced moved, every hand the fleet
  // has already sent stops being a baseline.
  const spots = [
    { hero: c('9d Ad'), position: 'SB', seats: 3, villains: 2, potBB: 4, toCallBB: 2, committedBB: 0.5, villainPosition: 'BTN', villainWasAggressor: true, villainAggression: 1, facingPreflopRaise: true },
    { hero: c('Kh Th'), potBB: 5.5, toCallBB: 4, villainPosition: 'CO', villainWasAggressor: true, villainAggression: 1, facingPreflopRaise: true },
    { hero: c('7c 7d'), board: c('7h 2s 9d'), potBB: 7, heroStackBB: 96, effectiveStackBB: 96, committedBB: 3.5, heroWasAggressor: true, villainCalledPreflop: true },
    { hero: c('9c 8d'), board: c('Jh Th 7h 2s'), potBB: 34, toCallBB: 16, heroStackBB: 150, effectiveStackBB: 150, committedBB: 10, heroWasAggressor: true, villainCalledPreflop: true, villainAggression: 2, villainBarrels: 1 },
  ];
  for (const s of spots) {
    const withKnobs = decide(spot({ ...s, tuning: OFF }));
    const withNone = decide(spot({ ...s, style: 'balanced' }));
    assert.equal(withKnobs.action, withNone.action, `${withKnobs.handLabel}: knobs-at-zero must equal no-tuning`);
    assert.equal(withKnobs.sizeBB, withNone.sizeBB, `${withKnobs.handLabel}: size must match too`);
  }
});

test('turning a knob on changes the cohort key; leaving it off does not', () => {
  // `strategyHash` is the fleet's cohort key. Adding fields to StrategyTuning
  // changed the hashed JSON for every profile, which would have orphaned
  // Balanced from every hand the fleet has already sent — for a set of knobs
  // that are switched off. `hashableTuning` drops defaults so that cannot
  // happen, and this is the test that says so.
  const off = JSON.stringify(hashableTuning({ ...OFF }));
  assert.equal(off, '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1,"isoBase":2.5}');
  const on = JSON.stringify(hashableTuning(WANDER));
  assert.ok(on.includes('slowplay'), 'a profile that uses a knob must hash differently');
  assert.ok(on.includes('blindDefence'), 'and every knob it uses must be in there');
  assert.ok(!on.includes('trapAwareness'), 'a knob left at its default must not reach the cohort key');
  assert.ok(JSON.stringify(hashableTuning(TRAPPY)).includes('trapAwareness'), 'but turning it on must change the key');
  assert.notEqual(off, on);
  // Anchor uses two of the four; the two it leaves off must not appear.
  const anchor = JSON.stringify(hashableTuning(profile('anchor')));
  assert.ok(anchor.includes('raiseSizeSense'));
  assert.ok(!anchor.includes('slowplay') && !anchor.includes('blindDefence') && !anchor.includes('trapAwareness'));
});
