// Strategy dossier driver (2026-09-13): every variant plays the SAME deals against the
// SAME villains with the SAME engine seeds, so every pairwise difference is paired.
// Imports the built bundles; touches nothing in the repo.
//
//   node research/swarm-2026-09-13/sim-matrix.mjs --stake 0.05/0.1 --seats 6 --seed 1 --deals 1500 --buyin 100
//
import fs from 'node:fs';
import path from 'node:path';

const sim = await import('file:///C:/Users/Krypt/Desktop/pokerai/tests/.build/sim.mjs');
const pk = await import('file:///C:/Users/Krypt/Desktop/pokerai/tests/.build/poker.mjs');

const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
const stake = String(flag('stake', '0.05/0.1'));
const seatsFlag = flag('seats', '6');
const seats = seatsFlag === 'pool' ? 'pool' : Number(seatsFlag);
const seed = Number(flag('seed', 1));
const deals = Number(flag('deals', 1500));
const buyIn = Number(flag('buyin', 100));
const iters = Number(flag('iters', 3000));
const only = flag('only', null); // comma list of variant names
const outDir = String(flag('out', 'research/swarm-2026-09-13/sim-out3'));
fs.mkdirSync(outDir, { recursive: true });

const EPS = 1e-9;
const BAL = pk.tuningForStyle('balanced');
const STEAL = new Set(['CO', 'BTN', 'SB']);
const isStation = (p) => p && p.foldToCbet <= 0.40;
const isRock = (p) => p && p.vpip <= 0.18;

// ── variants ────────────────────────────────────────────────────────────────
// ctx: { profileOf(seatIdx) }
const V = {
  balanced: { style: 'balanced' },
  // pass 3 (2026-09-13): SIZING POLICY, from the opponent-profiling dossier's fold-vs-size gradient
  isoBig: { style: 'balanced', post: isoSize(5.5, 1) },
  isoMid: { style: 'balanced', post: isoSize(4.5, 1) },
  cbet66: { style: 'balanced', post: betSize({ streets: ['flop'], hu: true, frac: 0.66 }) },
  cbet90: { style: 'balanced', post: betSize({ streets: ['flop'], hu: true, frac: 0.90 }) },
  riverBig: { style: 'balanced', post: betSize({ streets: ['river'], hu: false, frac: 0.75 }) },
  turnRiverBig: { style: 'balanced', post: betSize({ streets: ['turn', 'river'], hu: false, frac: 0.75 }) },
  allBig: { style: 'balanced', post: chain(isoSize(5.5, 1), betSize({ streets: ['flop'], hu: true, frac: 0.66 }), betSize({ streets: ['turn', 'river'], hu: false, frac: 0.75 })) },
};
function chain(...fns) { return (spot, d, hand, seatIdx, ctx) => fns.reduce((acc, f) => f(spot, acc, hand, seatIdx, ctx), d); }
function limpersOf(hand, seatIdx) {
  return hand.seats.filter((s) => s.idx !== seatIdx && !s.folded && s.position !== 'BB' && Math.abs((s.street ?? 0) - 1) < 1e-6).length;
}
function isoSize(base, per) {
  return (spot, d, hand, seatIdx) => {
    if (spot.board.length || spot.facingPreflopRaise) return d;
    if (d.action !== 'RAISE' && d.action !== 'ALL-IN') return d;
    const limpers = limpersOf(hand, seatIdx);
    if (limpers < 1) return d;
    const want = Math.min(base + per * limpers, spot.heroStackBB);
    if (want <= d.sizeBB + EPS) return d;
    return { ...d, action: want >= spot.heroStackBB - EPS ? 'ALL-IN' : 'RAISE', sizeBB: want, _flip: `iso-upsized-${limpers}limp` };
  };
}
function betSize({ streets, hu, frac }) {
  return (spot, d) => {
    if (spot.board.length < 3 || spot.toCallBB > EPS) return d;
    if (d.action !== 'BET') return d;
    if (hu && spot.villains !== 1) return d;
    if (!streets.includes(pk.streetOf(spot.board))) return d;
    const want = Math.min(Math.max(d.sizeBB, frac * spot.potBB), spot.heroStackBB);
    if (want <= d.sizeBB + EPS) return d;
    return { ...d, action: want >= spot.heroStackBB - EPS ? 'ALL-IN' : 'BET', sizeBB: want, _flip: `bet-upsized-${pk.streetOf(spot.board)}` };
  };
}

function weakCatcher(spot, d) {
  const st = d.strength ?? pk.analyseStrength(spot.hero, spot.board);
  if (!st) return false;
  if (st.category > pk.PAIR) return false;
  if (st.flushDraw === 'flush' || st.flushDraw === 'four' || st.straightDraw === 'open') return false;
  if ((st.outs ?? 0) >= 8) return false;
  return true;
}
// Facing a bet with a bluff-catcher: demand a pad over the raw price.
function calldown({ betToPot, barrels, pad, either }) {
  return (spot, d) => {
    if (spot.board.length < 3 || spot.toCallBB <= EPS) return d;
    if (d.action !== 'CALL') return d;
    const b2p = spot.potBB > EPS ? spot.toCallBB / spot.potBB : 0;
    const bigBet = betToPot > 0 && b2p >= betToPot;
    const manyBarrels = barrels > 0 && (spot.villainBarrels ?? 0) >= barrels;
    const hit = either ? (bigBet || manyBarrels) : (betToPot > 0 ? bigBet : true) && (barrels > 0 ? manyBarrels : true);
    if (!hit) return d;
    if (!weakCatcher(spot, d)) return d;
    const required = spot.toCallBB / (spot.potBB + spot.toCallBB);
    if (d.equity >= required + pad) return d;
    return { ...d, action: 'FOLD', sizeBB: 0, _flip: 'calldown->fold' };
  };
}
function riverBluffOff(spot, d) {
  if (spot.board.length < 5) return d;
  const value = d.model && d.model.eqCalled >= 0.5;
  if (spot.toCallBB <= EPS && (d.action === 'BET' || d.action === 'ALL-IN') && !value) {
    return { ...d, action: 'CHECK', sizeBB: 0, _flip: 'river-bluff->check' };
  }
  return d;
}
function wetUpsizeOnly(spot, d) {
  if (spot.board.length < 3) return d;
  const value = d.model && d.model.eqCalled >= 0.5;
  if (d.action !== 'BET' || !value || d.equity < 0.61) return d;
  const tex = pk.analyseTexture(spot.board);
  if (tex.wetness <= 0.5) return d;
  const size = Math.min(Math.max(d.sizeBB, 0.75 * spot.potBB), spot.heroStackBB);
  if (size <= d.sizeBB + EPS) return d;
  return { ...d, action: size >= spot.heroStackBB - EPS ? 'ALL-IN' : 'BET', sizeBB: size, _flip: 'wet-value-upsized' };
}

function focusVillain(hand, seatIdx) {
  const villains = hand.seats.filter((s) => s.idx !== seatIdx && !s.folded);
  const toCall = sim.toCallOf(hand, seatIdx);
  const byBet = [...villains].sort((a, b) => b.street - a.street);
  const aggressor = toCall > EPS && byBet[0] && byBet[0].street > EPS ? byBet[0] : null;
  return aggressor ?? (villains.length === 1 ? villains[0] : null);
}

// (a) station exploit: thin value one class wider HU, zero river bluffs, bigger value bets on wet boards
function stationPre(cond) {
  return (spot, hand, seatIdx, ctx) => {
    if (spot.villains !== 1 || spot.board.length < 3) return spot;
    if (cond) { const f = focusVillain(hand, seatIdx); if (!f || !isStation(ctx.profileOf(f.idx))) return spot; }
    return { ...spot, tuning: { ...BAL, valueGate: 0.55 } };
  };
}
function stationPost(cond) {
  return (spot, d, hand, seatIdx, ctx) => {
    if (spot.board.length < 3) return d;
    if (cond) { const f = focusVillain(hand, seatIdx); if (!f || !isStation(ctx.profileOf(f.idx))) return d; }
    const street = pk.streetOf(spot.board);
    const value = d.model && d.model.eqCalled >= 0.5;
    if (street === 'river' && spot.toCallBB <= EPS && (d.action === 'BET' || d.action === 'ALL-IN') && !value) {
      return { ...d, action: 'CHECK', sizeBB: 0, _flip: 'river-bluff->check' };
    }
    if (d.action === 'BET' && value && d.equity >= 0.61) {
      const tex = pk.analyseTexture(spot.board);
      if (tex.wetness > 0.5) {
        const want = Math.max(d.sizeBB, 0.75 * spot.potBB);
        const size = Math.min(want, spot.heroStackBB);
        if (size > d.sizeBB + EPS) return { ...d, action: size >= spot.heroStackBB - EPS ? 'ALL-IN' : 'BET', sizeBB: size, _flip: 'wet-value-upsized' };
      }
    }
    return d;
  };
}
// (b) nit exploit: wider steals vs rocks, fold more to their raises
function nitPre(cond) {
  return (spot, hand, seatIdx, ctx) => {
    if (spot.board.length || spot.facingPreflopRaise || !STEAL.has(spot.position)) return spot;
    if (cond) {
      const blinds = hand.seats.filter((s) => s.idx !== seatIdx && !s.folded && (s.position === 'SB' || s.position === 'BB'));
      if (!blinds.length || !blinds.every((b) => isRock(ctx.profileOf(b.idx)))) return spot;
    }
    return { ...spot, tuning: { ...BAL, openShift: -1 } };
  };
}
function nitPost(cond) {
  return (spot, d, hand, seatIdx, ctx) => {
    const pre = spot.board.length === 0;
    const facingRaise = pre ? spot.facingThreeBet : spot.villainAggression >= 2;
    if (!facingRaise || d.action !== 'CALL' || spot.toCallBB <= EPS) return d;
    if (cond) { const f = focusVillain(hand, seatIdx); if (!f || !isRock(ctx.profileOf(f.idx))) return d; }
    if (d.equity < 0.55) return { ...d, action: 'FOLD', sizeBB: 0, _flip: 'call-vs-raise->fold' };
    return d;
  };
}

function toSimAction(d, toCall) {
  switch (d.action) {
    case 'CALL': return { kind: 'CALL' };
    case 'BET': return { kind: 'BET', to: d.sizeBB };
    case 'RAISE': return { kind: 'RAISE', to: d.sizeBB };
    case 'ALL-IN': return { kind: 'ALL-IN' };
    default: return { kind: toCall > EPS ? 'FOLD' : 'CHECK' };
  }
}

function makeHero(name, runSeed) {
  const v = V[name];
  const cfg = { label: name, style: v.style, bluff: v.bluff, simIterations: iters };
  let handNo = 0, decisionNo = 0, ctx = null;
  const trail = [];
  const flips = {};
  const actor = (hand, seatIdx) => {
    const s = sim.hashSeed(runSeed, handNo, decisionNo++, 0x5e0);
    let spot = sim.spotFor(hand, seatIdx, cfg, s);
    if (v.pre) spot = v.pre(spot, hand, seatIdx, ctx);
    let d = pk.decide(spot);
    if (v.post) d = v.post(spot, d, hand, seatIdx, ctx);
    if (d._flip) flips[d._flip] = (flips[d._flip] ?? 0) + 1;
    trail.push({
      hand: handNo, street: spot.board.length ? pk.streetOf(spot.board) : 'preflop', action: d.action, sizeBB: d.sizeBB,
      potBB: spot.potBB, toCallBB: spot.toCallBB, stackBB: spot.heroStackBB, equity: d.equity, villains: spot.villains,
      position: spot.position, heroWasAggressor: spot.heroWasAggressor === true, facingPreflopRaise: spot.facingPreflopRaise,
      facingThreeBet: spot.facingThreeBet, committedBB: spot.committedBB ?? 0, model: d.model, reason: d.reasons[0] ?? '',
    });
    return toSimAction(d, spot.toCallBB);
  };
  return { name, actor, trail, flips, begin(n, c) { handNo = n; decisionNo = 0; trail.length = 0; ctx = c; } };
}

// ── harness (mirrors shared/sim/session.ts setupDeal/playOne) ───────────────
const names = only ? only.split(',') : Object.keys(V);
const runSeed = sim.hashSeed(seed, 11);
const heroes = names.map((n) => makeHero(n, runSeed));
const tableRng = sim.makeRng(sim.hashSeed(seed, 0, 2));
const seatRng = sim.makeRng(sim.hashSeed(seed, 0, 5));
let table = sim.samplePopulation(stake, 8, tableRng);
const churn = 40;
const per = Object.fromEntries(names.map((n) => [n, []]));
const t0 = Date.now();
let decisions = 0;
for (let i = 0; i < deals; i++) {
  if (i > 0 && i % churn === 0) {
    const seat = Math.floor(tableRng() * table.length);
    table = table.map((p, k) => (k === seat ? sim.samplePopulation(stake, 1, tableRng)[0] : p));
  }
  const n = seats === 'pool' ? sim.sampleSeats(seatRng) : Math.max(2, Math.min(9, seats));
  const deck = sim.shuffle(pk.fullDeck(), sim.makeRng(sim.hashSeed(seed, i, 1)));
  const stackRng = sim.makeRng(sim.hashSeed(seed, i, 3));
  const stacks = [buyIn];
  for (let k = 1; k < n; k++) stacks.push(Math.round(sim.sampleStackBB(stake, stackRng) * 2) / 2);
  const profiles = table.slice(0, n - 1);
  const villainSeed = sim.hashSeed(seed, i, 4);
  const ctx = { profileOf: (idx) => profiles[idx - 1] };
  for (const h of heroes) {
    const vrng = sim.makeRng(villainSeed);
    const actors = [h.actor];
    for (let k = 1; k < n; k++) actors.push(sim.makeVillainActor(profiles[k - 1], vrng, sim.DEFAULT_CALIBRATION));
    h.begin(i, ctx);
    const out = sim.playHand({ stacks: [...stacks], names: ['hero', ...profiles.map((p) => p.name)], button: i % n, deck: [...deck], actors, heroSeat: 0 });
    let vv = new Set(), vr = new Set();
    for (const l of out.log) { if (l.street !== 'preflop' || l.seat === 0) continue; if ((l.kind === 'CALL' && l.amount > 0) || l.kind === 'RAISE' || l.kind === 'BET') vv.add(l.seat); if (l.kind === 'RAISE' || l.kind === 'BET') vr.add(l.seat); }
    const trail = [...h.trail];
    decisions += trail.length;
    per[h.name].push({ hand: i, result: out.results[0], startStack: stacks[0], committed: out.committed[0], showdown: out.showdown && !out.folded[0], streetReached: out.streetReached, potMax: out.potMax, villainsDealt: n - 1, trail, villainVpip: vv.size, villainPfr: vr.size, heroBets: [] });
  }
  if (i % 100 === 0) process.stderr.write(`\r${stake} ${seats} s${seed}: ${i}/${deals}`);
}
const ms = Date.now() - t0;
process.stderr.write(`\r${stake} ${seats} s${seed}: done in ${(ms / 1000).toFixed(0)}s\n`);

const stat = (xs) => { const n = xs.length; const net = xs.reduce((a, b) => a + b, 0); const m = net / n; const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)); return { n, net, bb100: m * 100, ci95: (1.96 * sd * 100) / Math.sqrt(n), sd }; };
const summary = {};
for (const n of names) summary[n] = sim.summarise(per[n], decisions, ms);
const paired = {};
for (const n of names) if (n !== 'balanced') paired[n] = stat(per[n].map((h, i) => h.result - per.balanced[i].result));
const flips = Object.fromEntries(heroes.map((h) => [h.name, h.flips]));
// share of villains flagged
const flagged = { station: 0, rock: 0, n: 0 };
for (const p of sim.samplePopulation(stake, 400, sim.makeRng(99))) { flagged.n++; if (isStation(p)) flagged.station++; if (isRock(p)) flagged.rock++; }

const out = { stake, seats, seed, deals, buyIn, ms, summary: Object.fromEntries(names.map((n) => [n, { bb100: summary[n].bb100, ci95: summary[n].ci95, vpip: summary[n].vpip, pfr: summary[n].pfr, showdown: summary[n].showdownRate, stackoffs: summary[n].stackoffs, giveUp: summary[n].giveUp, mix: summary[n].postflopMix, postN: summary[n].postflopDecisions, classes: summary[n].classes }])), paired, flips, flagged, results: Object.fromEntries(names.map((n) => [n, per[n].map((h) => h.result)])) };
const file = path.join(outDir, `${stake.replace('/', '_')}-${seats}-s${seed}.json`);
fs.writeFileSync(file, JSON.stringify(out));
console.log(`\n${stake} ${seats}-handed seed ${seed} (${deals} deals, ${(ms / 1000).toFixed(0)}s) — balanced ${summary.balanced.bb100.toFixed(1)} ±${summary.balanced.ci95.toFixed(1)}`);
for (const [n, s] of Object.entries(paired)) console.log(`  ${n.padEnd(13)} B−A ${s.bb100.toFixed(1).padStart(7)} ±${s.ci95.toFixed(1).padStart(5)}   flips ${JSON.stringify(flips[n])}`);
console.log(`  flagged share of pool: station ${(flagged.station / flagged.n * 100).toFixed(0)}%  rock ${(flagged.rock / flagged.n * 100).toFixed(0)}%`);
