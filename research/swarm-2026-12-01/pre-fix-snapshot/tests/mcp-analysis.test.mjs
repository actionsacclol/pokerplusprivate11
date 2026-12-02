// What the MCP tools compute for an AI learning from a session and testing
// a strategy on it: the session summary, the decision replay, and the
// per-hero range overrides in the simulator.
import assert from 'node:assert/strict';
import test from 'node:test';
import { summariseSession } from './.build/analysis-summary.mjs';
import { replayDecisions, spotFromRecord } from './.build/analysis-replay.mjs';
import { simulate, BUILT_IN_PROFILES } from './.build/sim.mjs';
import { applyProfileCharts, chartFingerprint, tuningOfProfile } from './.build/poker.mjs';

const balanced = BUILT_IN_PROFILES.find((p) => p.id === 'balanced');
const aggressive = BUILT_IN_PROFILES.find((p) => p.id === 'aggressive');

function decisionRecord(over = {}) {
  return {
    kind: 'decision',
    street: 'flop',
    hero: ['Ah', 'Kd'],
    board: ['Kh', '7c', '2d'],
    position: 'BTN',
    seats: 6,
    villains: 1,
    potBB: 6.5,
    toCallBB: 4,
    stackBB: 97,
    effectiveBB: 97,
    villainPosition: 'BB',
    villainWasAggressor: false,
    villainCalledPreflop: true,
    villainAggression: 1,
    facingPreflopRaise: false,
    facingThreeBet: false,
    heroWasAggressor: true,
    committedBB: 3,
    readConfidence: 1,
    action: 'CALL',
    sizeBB: 4,
    equity: 0.7,
    handLabel: 'Top pair, top kicker',
    handId: 1,
    ...over,
  };
}

test('a session summary joins decisions to the hands they belong to and reads the ledger only where the rake was seen', () => {
  const events = [
    { kind: 'session-start', at: 1000, appVersion: '2.7.0', strategyHash: 'abc', useOpponentReads: false },
    decisionRecord({ street: 'preflop', board: [], toCallBB: 1, potBB: 1.5, action: 'RAISE', sizeBB: 2.5, facingPreflopRaise: false, handLabel: 'AK offsuit' }),
    decisionRecord({ action: 'CALL' }),
    { kind: 'hand', n: 1, resultBB: 12.5, stackBB: 112.5, netBB: 12.5, heroCommittedBB: 7 },
    { kind: 'hand-start', hand: 1, seats: [{ seat: 0, name: 'hero' }, { seat: 1, name: 'v1' }, { seat: 2, name: 'v2' }] },
    { kind: 'cards', hand: 1, seat: 1, name: 'v1', cards: ['Qs', 'Qd'] },
    { kind: 'hand-end', hand: 1, rakeBB: 0.5, results: [{ seat: 0, name: 'hero', deltaBB: 12.5 }, { seat: 1, name: 'v1', deltaBB: -13 }, { seat: 2, name: 'v2', deltaBB: 0 }] },
    decisionRecord({ street: 'preflop', board: [], toCallBB: 3, potBB: 4.5, action: 'FOLD', sizeBB: 0, facingPreflopRaise: true, position: 'SB', handLabel: 'T7 offsuit', handId: 2 }),
    { kind: 'hand', n: 2, resultBB: -0.5, stackBB: 112, netBB: 12, heroCommittedBB: 0.5 },
    { kind: 'hand-end', hand: 2, rakeBB: null, results: [{ seat: 0, name: 'hero', deltaBB: -0.5 }, { seat: 1, name: 'v1', deltaBB: null }] },
    decisionRecord({ street: 'preflop', board: [], toCallBB: 1, potBB: 1.5, action: 'ALL-IN', sizeBB: 100, position: 'CO', handLabel: 'Pocket QQ', handId: 3 }),
    { kind: 'rebuy', addedBB: 40 },
    { kind: 'hand', n: 3, resultBB: -100, stackBB: 52, netBB: -88, heroCommittedBB: 100 },
    { kind: 'stop', kind2: 'x', reason: 'manual', message: 'Stopped by you.' },
  ];
  const r = summariseSession(events);
  assert.equal(r.hero.hands, 3);
  assert.equal(r.hero.netBB, -88);
  assert.equal(r.hero.bb100, Math.round(((12.5 - 0.5 - 100) / 3) * 100 * 100) / 100);
  assert.equal(r.hero.wonHands, 1);
  assert.equal(r.hero.lostHands, 2);
  assert.equal(r.hero.rebuys, 1);
  assert.equal(r.hero.rebuysBB, 40);
  assert.deepEqual(r.hero.stackoffs, { hands: 1, netBB: -100 }, 'the 100bb shove is the one stack-off');
  assert.equal(r.hero.biggest[0].hand, 3);
  assert.equal(r.decisions.total, 4);
  assert.equal(r.decisions.byStreet.preflop.RAISE, 1);
  assert.equal(r.decisions.byStreet.flop.CALL, 1);
  assert.equal(r.decisions.preflop.hands, 3);
  assert.equal(r.decisions.preflop.vpip, Math.round((2 / 3) * 100) / 100);
  assert.equal(r.decisions.preflop.pfr, Math.round((2 / 3) * 100) / 100);
  assert.equal(r.decisions.preflop.foldToRaise, 1, 'one raise faced, folded');
  assert.equal(r.decisions.byPosition.BTN.netBB, 12.5);
  assert.equal(r.decisions.byPosition.SB.netBB, -0.5);
  assert.equal(r.decisions.byHandClass['Pocket QQ'].netBB, -100);
  assert.equal(r.table.handsSeen, 2);
  assert.equal(r.table.rakeHands, 1, 'the hand with a null rake is left out of the ledger');
  assert.equal(r.table.rakeBB, 0.5);
  assert.equal(r.table.showdownsSeen, 1);
  const v1 = r.table.ledger.find((l) => l.name === 'v1');
  assert.deepEqual(v1, { name: 'v1', hands: 1, netBB: -13, showdowns: 1 });
  assert.equal(r.session.appVersion, '2.7.0');
  assert.ok(r.notes.some((n) => /not a measurement/.test(n)));
});

test('a replay solves every recorded spot once per candidate on a shared seed and reports where they part', () => {
  const decisions = [
    decisionRecord(),
    decisionRecord({ street: 'preflop', board: [], toCallBB: 1, potBB: 1.5, action: 'FOLD', sizeBB: 0, hero: ['7c', '2d'], position: 'HJ', facingPreflopRaise: false, handId: 2 }),
    decisionRecord({ street: 'river', board: ['Kh', '7c', '2d', 'Ts', '3h'], toCallBB: 30, potBB: 60, hero: ['5c', '5d'], action: 'FOLD', sizeBB: 0, villainAggression: 1, handId: 3 }),
  ];
  const candidates = [
    { id: 'balanced', tuning: tuningOfProfile(balanced) },
    { id: 'aggressive', tuning: tuningOfProfile(aggressive) },
  ];
  const r = replayDecisions(decisions, candidates, { iterations: 1500, maxFlips: 10 });
  assert.equal(r.decisions, 3);
  assert.equal(r.candidates.length, 2);
  for (const c of r.candidates) {
    assert.equal(c.errors, 0);
    assert.equal(c.solved, 3);
    assert.equal(Object.values(c.actions).reduce((a, b) => a + b, 0), 3);
    assert.equal(c.differsByStreet.preflop.total + c.differsByStreet.flop.total + c.differsByStreet.river.total, 3);
  }
  const again = replayDecisions(decisions, candidates, { iterations: 1500, maxFlips: 10 });
  assert.deepEqual(again.candidates, r.candidates, 'same seeds, same answers');
  assert.ok(r.flips.length <= r.disagreements);
  assert.match(r.reading, /never|not which one wins/);

  const spot = spotFromRecord(decisions[0], candidates[0], 7);
  assert.equal(spot.position, 'BTN');
  assert.equal(spot.villainCalledPreflop, true);
  assert.equal(spot.heroWasAggressor, true);
  assert.equal(spot.committedBB, 3);
});

test('a candidate with range overrides solves with them and leaves nothing behind', () => {
  const before = chartFingerprint();
  const wide = { 'rfi:2': '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+, 82o+, 72o+' };
  const open = decisionRecord({ street: 'preflop', board: [], toCallBB: 1, potBB: 1.5, hero: ['7c', '2d'], position: 'HJ', action: 'FOLD', sizeBB: 0, facingPreflopRaise: false });
  const r = replayDecisions([open], [{ id: 'stock', tuning: tuningOfProfile(balanced) }, { id: 'everything', tuning: tuningOfProfile(balanced), charts: wide }], { iterations: 1500 });
  const stock = r.candidates.find((c) => c.id === 'stock');
  const everything = r.candidates.find((c) => c.id === 'everything');
  assert.equal(stock.actions.FOLD, 1, '72o is not an open from the hijack');
  assert.equal(everything.actions.RAISE, 1, 'with every hand in the hijack chart it opens');
  assert.equal(r.disagreements, 1);
  assert.equal(chartFingerprint(), before, 'the overlay is cleared when the replay ends');
});

test('the simulator applies each hero’s own ranges on paired deals', () => {
  applyProfileCharts(null);
  const wide = { 'rfi:0': '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+, 82o+, 72o+, 62o+' };
  const r = simulate({
    hands: 80,
    seats: 2,
    stake: '0.01/0.02',
    buyInBB: 100,
    seed: 5,
    hero: { label: 'A', style: 'aggressive', tuning: tuningOfProfile(balanced), simIterations: 1000 },
    heroB: { label: 'B', style: 'aggressive', tuning: tuningOfProfile(balanced), simIterations: 1000, charts: wide },
  });
  assert.ok(r.statsB.vpip > r.stats.vpip, `B opens everything heads-up: vpip B ${r.statsB.vpip} vs A ${r.stats.vpip}`);
  assert.equal(applyProfileCharts(null), 0);
});
