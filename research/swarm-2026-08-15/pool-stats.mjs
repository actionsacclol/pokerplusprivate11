// Pool profile from the fleet's own opponent book.
//
// Every `decision` event carries an `opponents[]` snapshot: per-villain
// running counters the client accumulated by watching the DOM. The LAST
// snapshot for a given (user, villain) is the largest sample, so we keep the
// snapshot with the highest `hands` per key and treat that as the read.
//
// Keyed by user+name because the same nickname on two users' tables is not
// guaranteed to be the same session of observation (and names repeat).
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'C:/Users/Krypt/Desktop/data';
const CLEAN = ['Alnsolis', 'Caba73', 'eranfuh', 'tnofasho'];
const MIN = Number(process.env.MIN_HANDS || 15);

const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).filter((f) => CLEAN.some((u) => f.includes(`-${u}-`)));

const book = new Map(); // user|name -> best snapshot
const blinds = new Map();
const seatsHist = new Map();
const villainsHist = new Map();
let decisions = 0, live = 0, snapshots = 0;
let sampleSnap = null;

for (const f of files) {
  const user = path.basename(f).replace(/^krypt-poker-/, '').replace(/-\d{4}-\d{2}.*$/, '');
  const o = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  for (const evmap of Object.values(o.sessions || {})) {
    for (const e of Object.values(evmap)) {
      if (e.kind === 'session-start') {
        const k = `${e.blinds} (chipsPerBB ${e.chipsPerBB})`;
        blinds.set(k, (blinds.get(k) || 0) + 1);
        seatsHist.set(e.seats, (seatsHist.get(e.seats) || 0) + 1);
      }
      if (e.kind !== 'decision') continue;
      decisions++;
      if (e.mode !== 'assistant') live++;
      if (typeof e.villains === 'number') villainsHist.set(e.villains, (villainsHist.get(e.villains) || 0) + 1);
      if (!Array.isArray(e.opponents)) continue;
      for (const op of e.opponents) {
        snapshots++;
        if (!sampleSnap && op.hands > 40) sampleSnap = op;
        const key = `${user}|${op.name}`;
        const prev = book.get(key);
        if (!prev || (op.hands || 0) > (prev.hands || 0)) book.set(key, { user, ...op });
      }
    }
  }
}

console.log('=== corpus ===');
console.log(`decision events: ${decisions}  (live/non-assistant: ${live})`);
console.log(`opponent snapshots embedded: ${snapshots}`);
console.log(`distinct (user,villain) keys: ${book.size}`);
console.log('\nstakes seen (session-start blinds -> n sessions):');
for (const [k, n] of [...blinds].sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${n}`);
console.log('\ntable size at session start (seats -> n):');
for (const [k, n] of [...seatsHist].sort((a, b) => a[0] - b[0])) console.log(`  ${k} seats: ${n}`);
console.log('\nvillains in hand at decision time (villains -> n decisions):');
const vt = [...villainsHist].reduce((s, [, n]) => s + n, 0);
for (const [k, n] of [...villainsHist].sort((a, b) => a[0] - b[0])) console.log(`  ${k}: ${n} (${((100 * n) / vt).toFixed(1)}%)`);
console.log('\nfull fields on a rich snapshot:');
console.log(JSON.stringify(sampleSnap, null, 1));

const pool = [...book.values()].filter((v) => (v.hands || 0) >= MIN && v.vpip != null && v.pfr != null);
console.log(`\n=== pool profile (villains with >= ${MIN} observed hands) ===`);
console.log(`qualifying villains: ${pool.length} of ${book.size}`);
const totalHands = pool.reduce((s, v) => s + v.hands, 0);
console.log(`total observed villain-hands in that set: ${totalHands}`);

function stats(arr, name, mult = 100) {
  const xs = arr.filter((x) => x != null && isFinite(x)).map((x) => x * mult).sort((a, b) => a - b);
  if (!xs.length) return console.log(`  ${name}: no data`);
  const q = (p) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  console.log(`  ${name.padEnd(18)} n=${String(xs.length).padStart(4)}  mean=${mean.toFixed(1)}  p10=${q(0.1).toFixed(1)}  med=${q(0.5).toFixed(1)}  p90=${q(0.9).toFixed(1)}`);
}

// unweighted (per player) and hand-weighted (per hand you face them)
console.log('\n-- per-player (unweighted) --');
stats(pool.map((v) => v.vpip), 'VPIP %');
stats(pool.map((v) => v.pfr), 'PFR %');
stats(pool.map((v) => v.vpip - v.pfr), 'VPIP-PFR gap');
stats(pool.map((v) => v.threeBet), '3bet %');
stats(pool.map((v) => v.foldTo3Bet), 'fold to 3bet %');
stats(pool.map((v) => v.cbet), 'cbet %');
stats(pool.map((v) => v.foldToCbet), 'fold to cbet %');

const wsum = (f) => {
  let num = 0, den = 0;
  for (const v of pool) { const x = f(v); if (x != null && isFinite(x)) { num += x * v.hands; den += v.hands; } }
  return den ? (100 * num) / den : NaN;
};
console.log('\n-- hand-weighted pool averages (what hero actually faces) --');
console.log(`  VPIP        ${wsum((v) => v.vpip).toFixed(1)}%`);
console.log(`  PFR         ${wsum((v) => v.pfr).toFixed(1)}%`);
console.log(`  3bet        ${wsum((v) => v.threeBet).toFixed(1)}%`);
console.log(`  fold to 3b  ${wsum((v) => v.foldTo3Bet).toFixed(1)}%`);
console.log(`  cbet        ${wsum((v) => v.cbet).toFixed(1)}%`);
console.log(`  fold to cb  ${wsum((v) => v.foldToCbet).toFixed(1)}%`);

console.log('\n-- label distribution (client\'s own classifier) --');
const lab = new Map(), labH = new Map();
for (const v of pool) { lab.set(v.label, (lab.get(v.label) || 0) + 1); labH.set(v.label, (labH.get(v.label) || 0) + v.hands); }
for (const [k, n] of [...lab].sort((a, b) => b[1] - a[1]))
  console.log(`  ${String(k).padEnd(16)} ${String(n).padStart(4)} players (${((100 * n) / pool.length).toFixed(1)}%)  ${((100 * labH.get(k)) / totalHands).toFixed(1)}% of villain-hands`);

console.log('\n-- buckets --');
const b = (pred) => { const n = pool.filter(pred).length; const h = pool.filter(pred).reduce((s, v) => s + v.hands, 0); return `${n} (${((100 * n) / pool.length).toFixed(1)}% of players, ${((100 * h) / totalHands).toFixed(1)}% of hands)`; };
console.log(`  VPIP >= 40%        : ${b((v) => v.vpip >= 0.40)}`);
console.log(`  VPIP >= 50%        : ${b((v) => v.vpip >= 0.50)}`);
console.log(`  VPIP >= 60%        : ${b((v) => v.vpip >= 0.60)}`);
console.log(`  VPIP <= 20%        : ${b((v) => v.vpip <= 0.20)}`);
console.log(`  PFR/VPIP < 0.5     : ${b((v) => v.vpip > 0 && v.pfr / v.vpip < 0.5)}`);
console.log(`  PFR <= 10%         : ${b((v) => v.pfr <= 0.10)}`);
console.log(`  3bet <= 3%         : ${b((v) => v.threeBet != null && v.threeBet <= 0.03)}`);
console.log(`  station(V>=40,gap>=25): ${b((v) => v.vpip >= 0.40 && v.vpip - v.pfr >= 0.25)}`);

console.log('\n-- top 25 most-observed villains --');
for (const v of [...pool].sort((a, b2) => b2.hands - a.hands).slice(0, 25))
  console.log(`  ${v.name.padEnd(20)} ${String(v.hands).padStart(4)}h  VPIP ${(100 * v.vpip).toFixed(0).padStart(3)}  PFR ${(100 * v.pfr).toFixed(0).padStart(3)}  3b ${v.threeBet == null ? ' - ' : (100 * v.threeBet).toFixed(0).padStart(3)}  f2cb ${v.foldToCbet == null ? ' - ' : (100 * v.foldToCbet).toFixed(0).padStart(3)}  sd ${String(v.showdowns ?? '-').padStart(3)}  ${v.label ?? ''}`);
