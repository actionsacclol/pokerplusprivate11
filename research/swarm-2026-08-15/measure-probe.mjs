// measure-probe.mjs — how fast can each candidate metric give a verdict?
//
//   node research/swarm-2026-08-15/measure-probe.mjs
//
// Reads the four clean fleet exports (CrapsCruz713 excluded per the corrupt-file
// rule), rebuilds hands from the event stream, and answers three questions the
// winrate cannot answer at n=2,762:
//   1. Where does the variance actually live? (variance decomposition by
//      commitment bucket -> the ceiling on what all-in-EV adjustment can buy)
//   2. What is already recorded that a luck-adjusted estimator would need?
//      (hero cards, board, villain showdown cards, all-in coverage)
//   3. How fast do frequency statistics and a model-EV-loss score converge
//      compared to bb/100?
//
// Every number in dossier-measurement.md comes from this file.

import fs from 'node:fs';
import path from 'node:path';

const DIR = 'C:/Users/Krypt/Desktop/data';
const CLEAN = ['Alnsolis', 'Caba73', 'eranfuh', 'tnofasho']; // CrapsCruz713 excluded: 43.8% phantom preflop-fold results

const Z = 1.959964;
const r1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : 'n/a');
const r2 = (n) => (Number.isFinite(n) ? n.toFixed(2) : 'n/a');

/** Rebuild hands: everything between hand event k-1 and hand event k belongs to hand k. */
function handsOf(exp, who) {
  const out = [];
  for (const [sid, map] of Object.entries(exp.sessions ?? {})) {
    const ev = Object.values(map).sort((a, b) => a.seq - b.seq);
    const start = ev.find((e) => e.kind === 'session-start') ?? {};
    let bucket = [];
    for (const e of ev) {
      if (e.kind === 'hand') {
        out.push({ who, sid, hand: e, events: bucket, style: start.style ?? null, reads: start.useOpponentReads ?? null });
        bucket = [];
      } else bucket.push(e);
    }
  }
  return out;
}

const hands = [];
for (const who of CLEAN) {
  const f = fs.readdirSync(DIR).find((x) => x.startsWith(`krypt-poker-${who}-`) && x.endsWith('.json'));
  const exp = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  hands.push(...handsOf(exp, who));
}

// Rule 3: a >=20bb "win" with <=1bb committed is a rebuy booked inside a hand.
const clean = hands.filter((h) => !(h.hand.resultBB >= 20 && (h.hand.heroCommittedBB ?? 0) <= 1));
const dropped = hands.length - clean.length;

const res = clean.map((h) => h.hand.resultBB ?? 0);
const n = res.length;
const net = res.reduce((a, b) => a + b, 0);
const mean = net / n;
const sd = Math.sqrt(res.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
const ciHalf = ((Z * sd) / Math.sqrt(n)) * 100; // in bb/100

console.log(`\n== BASELINE ==============================================`);
console.log(`hands ${n} (dropped ${dropped} rebuy-as-win), net ${r1(net)}bb, ${r1(mean * 100)} bb/100`);
console.log(`sd ${r2(sd)} bb/hand, CI95 +/-${r1(ciHalf)} bb/100`);
const needFor = (w) => Math.ceil(((Z * sd * 100) / w) ** 2);
console.log(`n for +/-25 bb/100: ${needFor(25).toLocaleString()};  +/-10: ${needFor(10).toLocaleString()};  +/-5: ${needFor(5).toLocaleString()}`);

// -- 1. Where does the variance live? ---------------------------------------
console.log(`\n== VARIANCE DECOMPOSITION ================================`);
const SS = res.reduce((a, b) => a + (b - mean) ** 2, 0);
const startStack = (h) => (h.hand.stackBB ?? 0) - (h.hand.resultBB ?? 0);
const buckets = [
  ['stack-off (>=40% start, >=10bb)', (h) => (h.hand.heroCommittedBB ?? 0) >= 0.4 * startStack(h) && (h.hand.heroCommittedBB ?? 0) >= 10],
  ['commit >= 20bb', (h) => (h.hand.heroCommittedBB ?? 0) >= 20],
  ['commit 5-20bb', (h) => (h.hand.heroCommittedBB ?? 0) >= 5 && (h.hand.heroCommittedBB ?? 0) < 20],
  ['commit < 5bb', (h) => (h.hand.heroCommittedBB ?? 0) < 5],
  ['|result| >= 30bb', (h) => Math.abs(h.hand.resultBB ?? 0) >= 30],
  ['hand contained a played ALL-IN', (h) => h.events.some((e) => e.kind === 'action' && e.played?.action === 'ALL-IN')],
];
for (const [label, pred] of buckets) {
  const sel = clean.filter(pred);
  const ss = sel.reduce((a, h) => a + ((h.hand.resultBB ?? 0) - mean) ** 2, 0);
  const sum = sel.reduce((a, h) => a + (h.hand.resultBB ?? 0), 0);
  console.log(
    `${label.padEnd(34)} n=${String(sel.length).padStart(5)} (${r1((sel.length / n) * 100).padStart(5)}%)  ` +
      `net ${r1(sum).padStart(9)}bb  var share ${r1((ss / SS) * 100).padStart(5)}%`,
  );
}

// Residual sd if a bucket's result were replaced by its own conditional mean
// (i.e. that bucket perfectly luck-adjusted): the ceiling on any estimator that
// only de-noises that bucket.
function residualSd(pred) {
  const sel = clean.filter(pred);
  const bm = sel.length ? sel.reduce((a, h) => a + (h.hand.resultBB ?? 0), 0) / sel.length : 0;
  const vals = clean.map((h) => (pred(h) ? bm : h.hand.resultBB ?? 0));
  const m = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / (vals.length - 1));
}
console.log(`\nCeiling on bucket-only luck adjustment (result -> bucket mean):`);
for (const [label, pred] of [
  ['played ALL-IN hands', (h) => h.events.some((e) => e.kind === 'action' && e.played?.action === 'ALL-IN')],
  ['stack-offs (>=40%/10bb)', (h) => (h.hand.heroCommittedBB ?? 0) >= 0.4 * startStack(h) && (h.hand.heroCommittedBB ?? 0) >= 10],
  ['every hand reaching showdown', (h) => h.events.some((e) => e.kind === 'observation' && e.what === 'showdown')],
]) {
  const s2 = residualSd(pred);
  console.log(
    `  ${label.padEnd(30)} sd ${r2(sd)} -> ${r2(s2)}  (${r1((1 - (s2 / sd) ** 2) * 100).padStart(5)}% var removed, ` +
      `n for +/-25 bb/100: ${Math.ceil(((Z * s2 * 100) / 25) ** 2).toLocaleString()})`,
  );
}

// -- 2. What is recorded for a luck-adjusted estimator? ---------------------
console.log(`\n== COVERAGE FOR ALL-IN EV ================================`);
let allInHands = 0, allInWithShowdown = 0, allInWithBoard = 0, sdObs = 0, handsWithSdObs = 0;
let decHero = 0, decBoard = 0, decTotal = 0;
for (const h of clean) {
  const ai = h.events.some((e) => e.kind === 'action' && e.played?.action === 'ALL-IN');
  const shows = h.events.filter((e) => e.kind === 'observation' && e.what === 'showdown');
  if (shows.length) handsWithSdObs++;
  sdObs += shows.length;
  if (ai) {
    allInHands++;
    if (shows.length) allInWithShowdown++;
    if (shows.some((s) => (s.board ?? []).length === 5)) allInWithBoard++;
  }
  for (const e of h.events) {
    if (e.kind !== 'decision' || e.mode === 'assistant') continue;
    decTotal++;
    if ((e.hero ?? []).length === 2) decHero++;
    if (Array.isArray(e.board)) decBoard++;
  }
}
console.log(`acted decisions ${decTotal}; with hero cards ${decHero}; with board array ${decBoard}`);
console.log(`hands with >=1 showdown observation (villain cards): ${handsWithSdObs} (${r1((handsWithSdObs / n) * 100)}% of hands), ${sdObs} villain hands total`);
console.log(`hands containing a played ALL-IN: ${allInHands}; of those with a villain showdown: ${allInWithShowdown}; with a full 5-card board: ${allInWithBoard}`);

// -- 3. Model-EV-loss score (computable from what is already recorded) ------
console.log(`\n== MODEL EV-LOSS SCORE ===================================`);
// EV(call) = eq*(pot+toCall) - toCall ;  EV(fold) = 0.  Both in bb.
// Charged only where the engine's own numbers say the other choice was better.
let lossTotal = 0, callsScored = 0, foldsScored = 0, badCalls = 0, badFolds = 0;
const perHandLoss = [];
const byStreet = {};
for (const h of clean) {
  let hl = 0;
  for (const e of h.events) {
    if (e.kind !== 'decision' || e.mode === 'assistant') continue;
    const toCall = e.toCallBB ?? 0, pot = e.potBB ?? 0, eq = e.equity;
    if (!(toCall > 0) || typeof eq !== 'number') continue;
    const evCall = eq * (pot + toCall) - toCall;
    let loss = 0;
    if (e.action === 'CALL' || e.action === 'ALL-IN') { callsScored++; if (evCall < 0) { loss = -evCall; badCalls++; } }
    else if (e.action === 'FOLD') { foldsScored++; if (evCall > 0) { loss = evCall; badFolds++; } }
    if (loss > 0) {
      hl += loss;
      byStreet[e.street] = byStreet[e.street] ?? { loss: 0, k: 0 };
      byStreet[e.street].loss += loss;
      byStreet[e.street].k++;
    }
  }
  lossTotal += hl;
  perHandLoss.push(hl);
}
const lMean = lossTotal / n;
const lSd = Math.sqrt(perHandLoss.reduce((a, b) => a + (b - lMean) ** 2, 0) / (n - 1));
console.log(`scored ${callsScored} calls (${badCalls} -EV, ${r1((badCalls / callsScored) * 100)}%) and ${foldsScored} folds facing a bet (${badFolds} -EV, ${r1((badFolds / foldsScored) * 100)}%)`);
console.log(`model EV loss ${r1(lossTotal)}bb over ${n} hands = ${r1(lMean * 100)} bb/100 forgone`);
console.log(`per-hand EV-loss sd ${r2(lSd)} vs result sd ${r2(sd)} -> CI95 +/-${r1(((Z * lSd) / Math.sqrt(n)) * 100)} bb/100 at n=${n}`);
console.log(`n for +/-5 bb/100 on the EV-loss score: ${Math.ceil(((Z * lSd * 100) / 5) ** 2).toLocaleString()}  (vs ${needFor(5).toLocaleString()} for winrate)`);
for (const [s, v] of Object.entries(byStreet).sort((a, b) => b[1].loss - a[1].loss))
  console.log(`  ${s.padEnd(8)} ${r1(v.loss).padStart(8)}bb over ${v.k} charged decisions`);

// -- 4. Frequency statistics and how fast THEY converge --------------------
console.log(`\n== FREQUENCY STATISTICS ==================================`);
const S = {};
const bump = (k, num, den) => { S[k] = S[k] ?? { n: 0, d: 0 }; S[k].n += num; S[k].d += den; };
const AGG = ['BET', 'RAISE', 'ALL-IN'];
const VP = ['CALL', 'BET', 'RAISE', 'ALL-IN'];
for (const h of clean) {
  const acted = h.events.filter((e) => e.kind === 'decision' && e.mode !== 'assistant');
  const pre = acted.filter((e) => e.street === 'preflop');
  const post = acted.filter((e) => e.street !== 'preflop');
  if (pre.length) {
    const vp = pre.some((e) => VP.includes(e.action));
    bump('VPIP', vp ? 1 : 0, 1);
    bump('PFR', pre.some((e) => AGG.includes(e.action)) ? 1 : 0, 1);
    const f3 = pre.find((e) => e.facingThreeBet);
    if (f3) bump('Fold to 3-bet', f3.action === 'FOLD' ? 1 : 0, 1);
    bump('Saw flop | VPIP', post.length ? 1 : 0, vp ? 1 : 0);
  }
  const flop = post.filter((e) => e.street === 'flop');
  if (flop.length && h.hand.heroWasAggressor) {
    const spot = flop.find((e) => (e.toCallBB ?? 0) === 0);
    if (spot) bump('C-bet flop (as PF aggr)', AGG.includes(spot.action) ? 1 : 0, 1);
  }
  if (post.length) {
    bump('Reached river | saw flop', post.some((e) => e.street === 'river') ? 1 : 0, 1);
    bump('WTSD | saw flop', h.events.some((e) => e.kind === 'observation' && e.what === 'showdown') ? 1 : 0, 1);
  }
}
console.log('statistic                     rate      n      CI95    n for +/-5pp   n for +/-2pp');
for (const [k, v] of Object.entries(S)) {
  if (!v.d) continue;
  const p = v.n / v.d;
  const half = Z * Math.sqrt((p * (1 - p)) / v.d) * 100;
  const need = (w) => Math.ceil((Z ** 2 * p * (1 - p)) / (w / 100) ** 2);
  console.log(
    `${k.padEnd(28)} ${(p * 100).toFixed(1).padStart(5)}% ${String(v.d).padStart(6)}  +/-${half.toFixed(1).padStart(4)}pp ${String(need(5)).padStart(11)} ${String(need(2)).padStart(14)}`,
  );
}
console.log();
