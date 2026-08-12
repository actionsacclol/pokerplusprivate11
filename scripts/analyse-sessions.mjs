// What do the recorded sessions actually say?
//
// Two very different questions get asked of poker data and they need wildly
// different sample sizes. "Is the strategy profitable" is a question about a
// mean buried in enormous variance — a normal no-limit game swings about
// 100bb per 100 hands, so a few hundred hands says essentially nothing about
// a win rate no matter how the numbers look. "Is the machine doing what it was
// told" is a question about proportions and correctness, and that is answerable
// almost immediately.
//
// So this reports both, and states which is which, because the failure mode
// here is reading a hot streak as evidence and running the bankroll into it.
//
//   node scripts/analyse-sessions.mjs

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';

const SESSIONS = path.join(os.homedir(), 'AppData', 'Roaming', 'Krypt Poker+', 'sessions');

const hands = [];      // one per completed hand: result and the decisions in it
const sessions = [];
let pending = [];      // decisions seen since the last hand boundary

for (const id of fs.readdirSync(SESSIONS).sort()) {
  const file = path.join(SESSIONS, id, 'session.jsonl');
  if (!fs.existsSync(file)) continue;
  let n = 0;
  let net = 0;
  pending = [];
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.kind === 'decision') pending.push(e);
    if (e.kind === 'hand') {
      // Decisions between two hand boundaries belong to the hand that just
      // closed — `seq` is monotonic, so ordering is the join.
      hands.push({ session: id, n: e.n, resultBB: e.resultBB ?? 0, aggressor: e.heroWasAggressor, decisions: pending });
      net = e.netBB ?? net;
      pending = [];
      n++;
    }
  }
  if (n) sessions.push({ id, hands: n, netBB: net });
}

const totalHands = hands.length;
if (!totalHands) { console.log('No completed hands recorded yet.'); process.exit(0); }

const results = hands.map((h) => h.resultBB);
const net = results.reduce((a, b) => a + b, 0);
const mean = net / totalHands;
// Per-hand standard deviation, then the standard error on a 100-hand rate.
const variance = results.reduce((a, r) => a + (r - mean) ** 2, 0) / Math.max(1, totalHands - 1);
const sd = Math.sqrt(variance);
const sePer100 = (sd / Math.sqrt(totalHands)) * 100;
const ratePer100 = mean * 100;

console.log(`\n${'='.repeat(66)}`);
console.log('RESULTS  — the part that needs a lot of hands');
console.log('='.repeat(66));
console.log(`  sessions            ${sessions.length}`);
console.log(`  hands               ${totalHands}`);
console.log(`  net                 ${net >= 0 ? '+' : ''}${net.toFixed(1)}bb`);
console.log(`  win rate            ${ratePer100 >= 0 ? '+' : ''}${ratePer100.toFixed(1)} bb/100`);
console.log(`  std dev             ${(sd * 10).toFixed(0)} bb/100 (per-hand sd ${sd.toFixed(1)})`);
console.log(`  95% interval        ${(ratePer100 - 1.96 * sePer100).toFixed(0)} to ${(ratePer100 + 1.96 * sePer100).toFixed(0)} bb/100`);

// How many hands before the interval is narrower than a meaningful edge?
// A good low-stakes win rate is ~5bb/100; to resolve that you need the half
// width of the interval below it.
const needed = Math.ceil(((1.96 * sd * 100) / 5) ** 2);
console.log(`  hands to resolve a 5bb/100 edge: ~${needed.toLocaleString()}`);
console.log(
  `\n  VERDICT: ${
    Math.abs(ratePer100) > 1.96 * sePer100
      ? 'the interval excludes zero, but treat with suspicion at this sample'
      : 'indistinguishable from zero — this is noise, not a win rate'
  }`,
);

console.log(`\n  per session:`);
for (const s of sessions.slice(-8)) {
  console.log(`    ${s.id}  ${String(s.hands).padStart(4)}h  ${s.netBB >= 0 ? '+' : ''}${s.netBB.toFixed(1)}bb`);
}

// ── The part that IS answerable now ──────────────────────────────────────
console.log(`\n${'='.repeat(66)}`);
console.log('PROCESS  — the part that is answerable now');
console.log('='.repeat(66));

const decisions = hands.flatMap((h) => h.decisions);
const byAction = {};
const byStreet = {};
let eq = 0;
let ev = 0;
let conf = 0;
const holdings = {};

for (const d of decisions) {
  byAction[d.action] = (byAction[d.action] ?? 0) + 1;
  byStreet[d.street] = (byStreet[d.street] ?? 0) + 1;
  eq += d.equity ?? 0;
  ev += d.ev ?? 0;
  conf += d.confidence ?? 0;
  if (d.street === 'preflop' && d.handLabel) holdings[d.handLabel] = (holdings[d.handLabel] ?? 0) + 1;
}

const nd = decisions.length || 1;
console.log(`  decisions           ${decisions.length}  (${(decisions.length / totalHands).toFixed(1)} per hand)`);
console.log(`  action mix          ${Object.entries(byAction).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${((v / nd) * 100).toFixed(0)}%`).join('  ')}`);
console.log(`  by street           ${Object.entries(byStreet).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('  ')}`);
console.log(`  mean equity         ${(eq / nd).toFixed(3)}`);
console.log(`  mean confidence     ${(conf / nd).toFixed(3)}`);

// Hero's own VPIP/PFR, by the same definition applied to the opponents.
const preflop = hands.filter((h) => h.decisions.some((d) => d.street === 'preflop'));
const voluntary = preflop.filter((h) => h.decisions.some((d) => d.street === 'preflop' && d.action !== 'FOLD'));
const raised = preflop.filter((h) => h.decisions.some((d) => d.street === 'preflop' && (d.action === 'RAISE' || d.action === 'ALL-IN')));
console.log(`  hero vpip           ${((voluntary.length / Math.max(1, preflop.length)) * 100).toFixed(1)}%  (${voluntary.length}/${preflop.length})`);
console.log(`  hero pfr            ${((raised.length / Math.max(1, preflop.length)) * 100).toFixed(1)}%`);

const top = Object.entries(holdings).sort((a, b) => b[1] - a[1]).slice(0, 8);
console.log(`  most seen holdings  ${top.map(([k, v]) => `${k}×${v}`).join(', ')}`);

// Do the biggest pots make sense? A single misread hand can dominate the net.
const sorted = [...hands].sort((a, b) => a.resultBB - b.resultBB);
console.log(`\n  worst hands:  ${sorted.slice(0, 3).map((h) => `${h.resultBB.toFixed(1)}bb`).join(', ')}`);
console.log(`  best hands:   ${sorted.slice(-3).reverse().map((h) => `+${h.resultBB.toFixed(1)}bb`).join(', ')}`);
const biggest = Math.max(...results.map(Math.abs));
console.log(`  largest single hand is ${((biggest / Math.max(1, Math.abs(net))) * 100).toFixed(0)}% the size of the whole net result`);
console.log('');
