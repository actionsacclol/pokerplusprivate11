// Pool profile, v2 — separates the anonymised "Player N" seats from named
// villains, and adds the behavioural measures hero can see directly.
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'C:/Users/Krypt/Desktop/data';
const CLEAN = ['Alnsolis', 'Caba73', 'eranfuh', 'tnofasho'];
const MIN = Number(process.env.MIN_HANDS || 15);
const ANON = /^Player \d+$/;

const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).filter((f) => CLEAN.some((u) => f.includes(`-${u}-`)));

const book = new Map();
const anonBySession = new Map();
const dec = [];   // live decisions
const sdObs = []; // villain showdown reveals
const sessMeta = new Map();

for (const f of files) {
  const user = path.basename(f).replace(/^krypt-poker-/, '').replace(/-\d{4}-\d{2}.*$/, '');
  const o = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  for (const [sid, evmap] of Object.entries(o.sessions || {})) {
    const evs = Object.values(evmap).sort((a, b) => (a.seq || 0) - (b.seq || 0));
    for (const e of evs) {
      if (e.kind === 'session-start') sessMeta.set(`${user}|${sid}`, { blinds: e.blinds, seats: e.seats, table: e.table, chipsPerBB: e.chipsPerBB });
      if (e.kind === 'observation' && e.what === 'showdown') sdObs.push({ user, sid, ...e });
      if (e.kind !== 'decision') continue;
      if (e.mode !== 'assistant') dec.push({ user, sid, e });
      if (!Array.isArray(e.opponents)) continue;
      for (const op of e.opponents) {
        const key = `${user}|${op.name}`;
        const prev = book.get(key);
        if (!prev || (op.hands || 0) > (prev.hands || 0)) book.set(key, { user, sid, ...op });
        if (ANON.test(op.name)) {
          const k = `${user}|${sid}`;
          if (!anonBySession.has(k)) anonBySession.set(k, new Map());
          const m = anonBySession.get(k);
          const p = m.get(op.name);
          if (!p || (op.hands || 0) > (p.hands || 0)) m.set(op.name, op);
        }
      }
    }
  }
}

const all = [...book.values()];
const named = all.filter((v) => !ANON.test(v.name));
const anon = all.filter((v) => ANON.test(v.name));
const qual = (a) => a.filter((v) => (v.hands || 0) >= MIN && v.vpip != null && v.pfr != null);

function report(title, pool) {
  const H = pool.reduce((s, v) => s + v.hands, 0);
  console.log(`\n=== ${title} ===`);
  console.log(`players: ${pool.length}   villain-hands: ${H}`);
  if (!pool.length) return;
  const w = (f) => { let n = 0, d = 0; for (const v of pool) { const x = f(v); if (x != null && isFinite(x)) { n += x * v.hands; d += v.hands; } } return d ? (100 * n) / d : NaN; };
  const u = (f) => { const xs = pool.map(f).filter((x) => x != null && isFinite(x)); return xs.length ? (100 * xs.reduce((a, b) => a + b, 0)) / xs.length : NaN; };
  const med = (f) => { const xs = pool.map(f).filter((x) => x != null && isFinite(x)).sort((a, b) => a - b); return xs.length ? 100 * xs[Math.floor(xs.length / 2)] : NaN; };
  const row = (nm, f) => console.log(`  ${nm.padEnd(14)} hand-wtd ${w(f).toFixed(1).padStart(5)}%   per-player mean ${u(f).toFixed(1).padStart(5)}%   median ${med(f).toFixed(1).padStart(5)}%`);
  row('VPIP', (v) => v.vpip);
  row('PFR', (v) => v.pfr);
  row('gap V-P', (v) => v.vpip - v.pfr);
  row('3bet', (v) => v.threeBet);
  row('fold->3bet', (v) => v.foldTo3Bet);
  row('cbet', (v) => v.cbet);
  row('fold->cbet', (v) => v.foldToCbet);
  const b = (nm, pred) => { const s = pool.filter(pred); console.log(`  ${nm.padEnd(24)} ${String(s.length).padStart(4)} players (${((100 * s.length) / pool.length).toFixed(1)}%)  ${((100 * s.reduce((a, v) => a + v.hands, 0)) / H).toFixed(1)}% of hands`); };
  console.log('  --');
  b('VPIP >= 35%', (v) => v.vpip >= 0.35);
  b('VPIP >= 45%', (v) => v.vpip >= 0.45);
  b('VPIP <= 20%', (v) => v.vpip <= 0.20);
  b('station V>=35 gap>=20', (v) => v.vpip >= 0.35 && v.vpip - v.pfr >= 0.20);
  b('nit V<=15 PFR<=12', (v) => v.vpip <= 0.15 && v.pfr <= 0.12);
  const lab = new Map();
  for (const v of pool) lab.set(v.label, (lab.get(v.label) || 0) + 1);
  console.log('  labels: ' + [...lab].sort((a, b2) => b2[1] - a[1]).map(([k, n]) => `${k}:${n}`).join('  '));
}

report(`NAMED villains, >= ${MIN} hands`, qual(named));
report(`ANONYMISED "Player N" seats, >= ${MIN} hands`, qual(anon));

console.log('\n=== where the anonymised seats come from ===');
for (const [k, m] of [...anonBySession].sort((a, b) => [...b[1].values()].reduce((s, v) => s + v.hands, 0) - [...a[1].values()].reduce((s, v) => s + v.hands, 0)).slice(0, 6)) {
  const meta = sessMeta.get(k) || {};
  const vs = [...m.values()];
  console.log(`  ${k}  table=${meta.table} blinds=${meta.blinds} seats=${meta.seats}  ${vs.length} anon seats, ${vs.reduce((s, v) => s + v.hands, 0)} seat-hands`);
  console.log('    ' + vs.map((v) => `${v.name}:${v.hands}h V${(100 * v.vpip).toFixed(0)}/P${(100 * v.pfr).toFixed(0)}`).join('  '));
}

// ================= what hero directly observes =================
console.log('\n=== hero-observable pool behaviour (live decisions only) ===');
console.log(`live decisions: ${dec.length}`);

// table size at the first preflop decision of each hand
const pf = dec.filter((d) => d.e.street === 'preflop');
const seatHist = new Map();
for (const { e } of pf) seatHist.set(e.seats, (seatHist.get(e.seats) || 0) + 1);
console.log('seats at preflop decisions: ' + [...seatHist].sort((a, b) => a[0] - b[0]).map(([k, n]) => `${k}:${((100 * n) / pf.length).toFixed(0)}%`).join(' '));

// Limped vs raised pots: hero's preflop decision facing exactly 1bb to call
// with a pot at or below (1.5 + limpers) means nobody raised.
let unopened = 0, limped = 0, raised = 0, threeBetPots = 0;
for (const { e } of pf) {
  const c = e.toCallBB || 0;
  if (c <= 0.01) unopened++;
  else if (c <= 1.05) limped++;
  else raised++;
  if (e.facingThreeBet) threeBetPots++;
}
console.log(`preflop spots: no bet to call ${unopened} (${((100 * unopened) / pf.length).toFixed(1)}%), exactly-1bb (limped/BB-vs-limp) ${limped} (${((100 * limped) / pf.length).toFixed(1)}%), facing a raise ${raised} (${((100 * raised) / pf.length).toFixed(1)}%)`);
console.log(`facingThreeBet flagged on ${threeBetPots} (${((100 * threeBetPots) / pf.length).toFixed(1)}%) of preflop decisions`);

// Villain bet sizing by street (bet/pot they present to hero)
console.log('\nvillain bet sizing presented to hero (toCall / pot-before-the-bet):');
for (const s of ['preflop', 'flop', 'turn', 'river']) {
  const rs = [];
  let n = 0, facing = 0;
  for (const { e } of dec) {
    if (e.street !== s) continue;
    n++;
    if ((e.toCallBB || 0) > 0.01) {
      facing++;
      const before = (e.potBB || 0) - (e.toCallBB || 0);
      if (before > 0.4) rs.push(e.toCallBB / before);
    }
  }
  rs.sort((a, b) => a - b);
  const q = (p) => (rs.length ? rs[Math.floor(p * rs.length)] : NaN);
  const over = rs.filter((r) => r > 1.0).length;
  console.log(`  ${s.padEnd(8)} n=${String(n).padStart(4)} facing a bet ${((100 * facing) / n).toFixed(1)}%  p25=${q(0.25)?.toFixed(2)} med=${q(0.5)?.toFixed(2)} p75=${q(0.75)?.toFixed(2)} p90=${q(0.9)?.toFixed(2)}  overbets(>1x pot) ${over}/${rs.length} = ${((100 * over) / (rs.length || 1)).toFixed(1)}%`);
}

// Villain shove frequency: hero facing >= 20bb to call
const bigFace = dec.filter((d) => (d.e.toCallBB || 0) >= 20);
console.log(`\nhero faced >=20bb to call on ${bigFace.length} live decisions (${((100 * bigFace.length) / dec.length).toFixed(2)}%)`);
const bigByStreet = new Map();
for (const d of bigFace) bigByStreet.set(d.e.street, (bigByStreet.get(d.e.street) || 0) + 1);
console.log('  by street: ' + [...bigByStreet].map(([k, n]) => `${k}:${n}`).join(' '));

// ================= showdown reveals =================
const RANK = '23456789TJQKA';
const TOP15 = new Set(('AA KK QQ JJ TT 99 88 77 AKs AQs AJs ATs A9s A8s A7s A6s A5s A4s A3s A2s KQs KJs KTs K9s QJs QTs JTs T9s 98s AKo AQo AJo ATo KQo KJo QJo').split(/\s+/));
const TOP25 = new Set([...TOP15, ...('66 55 44 33 22 K8s K7s Q9s Q8s J9s J8s T8s 97s 87s 76s 65s 54s A9o A8o A7o KTo K9o QTo JTo T9o').split(/\s+/)]);
function label(cards) {
  if (!Array.isArray(cards) || cards.length !== 2) return null;
  const a = String(cards[0]), b = String(cards[1]);
  const r1 = RANK.indexOf(a[0]), r2 = RANK.indexOf(b[0]);
  if (r1 < 0 || r2 < 0) return null;
  const hi = Math.max(r1, r2), lo = Math.min(r1, r2), suited = a[1] === b[1], pair = r1 === r2;
  return { hi, lo, suited, pair, s: pair ? RANK[hi] + RANK[hi] : RANK[hi] + RANK[lo] + (suited ? 's' : 'o') };
}
const shown = sdObs.map((o) => label(o.cards)).filter(Boolean);
console.log(`\n=== villain showdown reveals ===`);
console.log(`showdown observations: ${sdObs.length}, parsed: ${shown.length}`);
if (shown.length) {
  const p = (n) => `${n} (${((100 * n) / shown.length).toFixed(1)}%)`;
  console.log(`  in a top-15% range : ${p(shown.filter((h) => TOP15.has(h.s)).length)}`);
  console.log(`  in a top-25% range : ${p(shown.filter((h) => TOP25.has(h.s)).length)}`);
  console.log(`  pocket pairs       : ${p(shown.filter((h) => h.pair).length)}`);
  console.log(`  suited             : ${p(shown.filter((h) => h.suited).length)}`);
  console.log(`  both cards < T, unpaired, offsuit, gapped : ${p(shown.filter((h) => !h.pair && !h.suited && h.hi < RANK.indexOf('T') && h.hi - h.lo >= 2).length)}`);
  console.log(`  contains an ace    : ${p(shown.filter((h) => h.hi === RANK.indexOf('A')).length)}`);
  const freq = new Map();
  for (const h of shown) freq.set(h.s, (freq.get(h.s) || 0) + 1);
  console.log('  top 20 shown: ' + [...freq].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, n]) => `${k}:${n}`).join(' '));
  // river-complete showdowns only (5-card board) = went the distance
  const riverSd = sdObs.filter((o) => Array.isArray(o.board) && o.board.length === 5).map((o) => label(o.cards)).filter(Boolean);
  console.log(`  showdowns on a complete 5-card board: ${riverSd.length}; top-25% ${(100 * riverSd.filter((h) => TOP25.has(h.s)).length / (riverSd.length || 1)).toFixed(1)}%`);
}
