// Pool-profile probe: what can the fleet logs tell us about the OPPONENTS?
// Usage: node pool-profile.mjs [--schema]
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'C:/Users/Krypt/Desktop/data';
const CLEAN = ['Alnsolis', 'Caba73', 'eranfuh', 'tnofasho']; // CrapsCruz713 excluded (corrupt stack reads)

function files() {
  return fs.readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .filter((f) => CLEAN.some((u) => f.includes(`-${u}-`)))
    .map((f) => path.join(DIR, f));
}

function* events() {
  for (const f of files()) {
    const user = path.basename(f).replace(/^krypt-poker-/, '').replace(/-\d{4}-\d{2}.*$/, '');
    const o = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const [sid, evmap] of Object.entries(o.sessions || {})) {
      const evs = Object.values(evmap).sort((a, b) => (a.seq || 0) - (b.seq || 0));
      for (const e of evs) yield { user, sid, e };
    }
  }
}

// ---- schema dump ----
if (process.argv.includes('--schema')) {
  const keysByKind = new Map();
  const counts = new Map();
  for (const { e } of events()) {
    counts.set(e.kind, (counts.get(e.kind) || 0) + 1);
    if (!keysByKind.has(e.kind)) keysByKind.set(e.kind, new Map());
    const m = keysByKind.get(e.kind);
    for (const k of Object.keys(e)) {
      if (!m.has(k)) m.set(k, new Set());
      const s = m.get(k);
      if (s.size < 6) s.add(JSON.stringify(e[k])?.slice(0, 90));
    }
  }
  for (const [kind, m] of keysByKind) {
    console.log(`\n=== ${kind}  (${counts.get(kind)}) ===`);
    for (const [k, s] of m) console.log(`  ${k}: ${[...s].join(' | ')}`);
  }
  process.exit(0);
}

// ---- pool metrics ----
const RANK = '23456789TJQKA';
function classifyShowdown(cards) {
  if (!Array.isArray(cards) || cards.length !== 2) return null;
  const [a, b] = cards.map((c) => String(c));
  const r1 = RANK.indexOf(a[0]), r2 = RANK.indexOf(b[0]);
  if (r1 < 0 || r2 < 0) return null;
  const hi = Math.max(r1, r2), lo = Math.min(r1, r2);
  const suited = a[1] === b[1];
  const pair = r1 === r2;
  return { hi, lo, suited, pair, label: pair ? RANK[hi] + RANK[hi] : RANK[hi] + RANK[lo] + (suited ? 's' : 'o') };
}

// Chen-like crude strength ranking: is this hand inside a top-N% opening range?
// We use the standard 169-hand equity-vs-random ordering (Sklansky-Chubukov-ish
// proxy) approximated by preflop all-in equity vs random hand.
// Simpler + defensible: count hands that are in a "tight 15% range" set.
const TOP15 = new Set(('AA KK QQ JJ TT 99 88 77 AKs AQs AJs ATs A9s A8s A7s A6s A5s A4s A3s A2s ' +
  'KQs KJs KTs K9s QJs QTs JTs T9s 98s AKo AQo AJo ATo KQo KJo QJo').split(/\s+/));
const TOP25 = new Set([...TOP15, ...('66 55 44 33 22 K8s K7s Q9s J9s T8s 97s 87s 76s 65s A9o A8o KTo QTo JTo T9o').split(/\s+/)]);

const sd = [];
const decisions = [];
const hands = [];
const villainBets = [];
for (const { user, sid, e } of events()) {
  if (e.kind === 'observation' && e.what === 'showdown') sd.push({ user, sid, e });
  else if (e.kind === 'decision') decisions.push({ user, sid, e });
  else if (e.kind === 'hand') hands.push({ user, sid, e });
}

console.log(`showdown observations: ${sd.length}`);
const byName = new Map();
for (const { e } of sd) {
  const c = classifyShowdown(e.cards);
  if (!c) continue;
  if (!byName.has(e.name)) byName.set(e.name, []);
  byName.get(e.name).push({ ...c, board: e.board });
}
let all = [];
for (const v of byName.values()) all = all.concat(v);
console.log(`parsed villain showdown hands: ${all.length}, distinct villains: ${byName.size}`);
if (all.length) {
  const t15 = all.filter((h) => TOP15.has(h.label)).length;
  const t25 = all.filter((h) => TOP25.has(h.label)).length;
  const pairs = all.filter((h) => h.pair).length;
  const suited = all.filter((h) => h.suited).length;
  // "trash": both cards below T, unpaired, unsuited, gap >= 2
  const trash = all.filter((h) => !h.pair && !h.suited && h.hi < RANK.indexOf('T') && h.hi - h.lo >= 2).length;
  const pct = (n) => ((100 * n) / all.length).toFixed(1);
  console.log(`  in top-15% range : ${t15} (${pct(t15)}%)`);
  console.log(`  in top-25% range : ${t25} (${pct(t25)}%)`);
  console.log(`  pocket pairs     : ${pairs} (${pct(pairs)}%)`);
  console.log(`  suited           : ${suited} (${pct(suited)}%)`);
  console.log(`  offsuit trash    : ${trash} (${pct(trash)}%)`);
  const freq = new Map();
  for (const h of all) freq.set(h.label, (freq.get(h.label) || 0) + 1);
  console.log('  most common shown hands: ' + [...freq].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, n]) => `${k}:${n}`).join(' '));
}

// ---- what hero faces: villain aggression proxy ----
const live = decisions.filter((d) => d.e.mode !== 'assistant');
console.log(`\nlive (non-assistant) decisions: ${live.length} of ${decisions.length}`);
const byStreet = new Map();
for (const { e } of live) {
  const s = e.street || '?';
  if (!byStreet.has(s)) byStreet.set(s, { n: 0, facing: 0, sumRatio: 0, ratios: [] });
  const b = byStreet.get(s);
  b.n++;
  if ((e.toCallBB || 0) > 0.01) {
    b.facing++;
    const potBefore = (e.potBB || 0) - (e.toCallBB || 0);
    if (potBefore > 0.5) { const r = e.toCallBB / potBefore; b.sumRatio += r; b.ratios.push(r); }
  }
}
for (const [s, b] of byStreet) {
  b.ratios.sort((a, x) => a - x);
  const med = b.ratios.length ? b.ratios[Math.floor(b.ratios.length / 2)] : NaN;
  console.log(`  ${s.padEnd(8)} n=${String(b.n).padStart(5)} facing-bet=${((100 * b.facing) / b.n).toFixed(1)}%  median villain bet/pot=${isFinite(med) ? med.toFixed(2) : 'n/a'}  n_sized=${b.ratios.length}`);
}

// hero action mix on live decisions
const act = new Map();
for (const { e } of live) act.set(e.action, (act.get(e.action) || 0) + 1);
console.log('  hero live action mix: ' + [...act].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}:${n} (${((100 * n) / live.length).toFixed(1)}%)`).join('  '));
