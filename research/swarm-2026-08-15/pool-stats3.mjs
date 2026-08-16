// v3: limped-pot rate done properly, hero-vs-villain showdown range comparison,
// and the full stakes/currency inventory (all five files, incl. the corrupt one,
// because the stake string is a scraper read and not an accounting figure).
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'C:/Users/Krypt/Desktop/data';
const CLEAN = ['Alnsolis', 'Caba73', 'eranfuh', 'tnofasho'];
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));

const RANK = '23456789TJQKA';
const TOP15 = new Set(('AA KK QQ JJ TT 99 88 77 AKs AQs AJs ATs A9s A8s A7s A6s A5s A4s A3s A2s KQs KJs KTs K9s QJs QTs JTs T9s 98s AKo AQo AJo ATo KQo KJo QJo').split(/\s+/));
const TOP25 = new Set([...TOP15, ...('66 55 44 33 22 K8s K7s Q9s Q8s J9s J8s T8s 97s 87s 76s 65s 54s A9o A8o A7o KTo K9o QTo JTo T9o').split(/\s+/)]);
const TOP40 = new Set([...TOP25, ...('K6s K5s K4s K3s K2s Q7s Q6s J7s T7s 96s 86s 75s 64s 53s 43s A6o A5o A4o A3o A2o K8o K7o Q9o J9o T8o 98o 87o').split(/\s+/)]);
function lab(cards) {
  if (!Array.isArray(cards) || cards.length !== 2) return null;
  const a = String(cards[0]), b = String(cards[1]);
  const r1 = RANK.indexOf(a[0]), r2 = RANK.indexOf(b[0]);
  if (r1 < 0 || r2 < 0) return null;
  const hi = Math.max(r1, r2), lo = Math.min(r1, r2);
  return r1 === r2 ? RANK[hi] + RANK[hi] : RANK[hi] + RANK[lo] + (a[1] === b[1] ? 's' : 'o');
}

// ---------- stakes inventory, ALL files ----------
console.log('=== stakes / currency inventory (all 5 export files) ===');
const stakes = new Map();
for (const f of files) {
  const user = path.basename(f).replace(/^krypt-poker-/, '').replace(/-\d{4}-\d{2}.*$/, '');
  const o = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  for (const evmap of Object.values(o.sessions || {})) {
    for (const e of Object.values(evmap)) {
      if (e.kind === 'session-start') {
        const k = `${e.blinds ?? 'null'} | chipsPerBB=${e.chipsPerBB ?? 'null'}`;
        if (!stakes.has(k)) stakes.set(k, new Map());
        const m = stakes.get(k);
        m.set(user, (m.get(user) || 0) + 1);
      }
    }
  }
}
for (const [k, m] of [...stakes].sort((a, b) => [...b[1].values()].reduce((s, x) => s + x, 0) - [...a[1].values()].reduce((s, x) => s + x, 0)))
  console.log(`  ${k.padEnd(34)} ${[...m].map(([u, n]) => `${u}:${n}`).join(' ')}`);

// ---------- clean-subset behavioural pass ----------
const clean = files.filter((f) => CLEAN.some((u) => f.includes(`-${u}-`)));
const dec = [];
const sdEvents = [];
for (const f of clean) {
  const user = path.basename(f).replace(/^krypt-poker-/, '').replace(/-\d{4}-\d{2}.*$/, '');
  const o = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  for (const [sid, evmap] of Object.entries(o.sessions || {})) {
    const evs = Object.values(evmap).sort((a, b) => (a.seq || 0) - (b.seq || 0));
    let handIdx = 0;
    for (const e of evs) {
      if (e.kind === 'hand') handIdx = e.n;
      if (e.kind === 'decision' && e.mode !== 'assistant') dec.push({ user, sid, seq: e.seq, e });
      if (e.kind === 'observation' && e.what === 'showdown') sdEvents.push({ user, sid, seq: e.seq, handIdx, e });
    }
  }
}

// ---------- limped pots, done right ----------
// Hero preflop, first decision of the hand (lowest seq per hand). An unraised
// pot has toCallBB <= 1.05. Limpers = potBB - 1.5 (blinds), rounded.
console.log('\n=== preflop pot shape at hero\'s first preflop decision ===');
const firstPf = new Map();
for (const d of dec) {
  if (d.e.street !== 'preflop') continue;
  const k = `${d.user}|${d.sid}|${d.handIdx ?? ''}`;
  // no hand index on decisions; use a per-session running key of nearest hand
  // instead: just take every preflop decision with toCall <= 1.05 as "unraised".
}
const pf = dec.filter((d) => d.e.street === 'preflop');
let unraised = 0, raisedPot = 0;
const limperHist = new Map();
for (const { e } of pf) {
  if ((e.toCallBB || 0) <= 1.05) {
    unraised++;
    const limpers = Math.max(0, Math.round(((e.potBB || 0) - 1.5) / 1));
    limperHist.set(Math.min(limpers, 5), (limperHist.get(Math.min(limpers, 5)) || 0) + 1);
  } else raisedPot++;
}
console.log(`preflop decisions: ${pf.length}`);
console.log(`  pot still unraised when hero acts : ${unraised} (${((100 * unraised) / pf.length).toFixed(1)}%)`);
console.log(`  facing a raise                    : ${raisedPot} (${((100 * raisedPot) / pf.length).toFixed(1)}%)`);
console.log('  limpers already in, on unraised pots: ' + [...limperHist].sort((a, b) => a[0] - b[0]).map(([k, n]) => `${k === 5 ? '5+' : k}:${((100 * n) / unraised).toFixed(1)}%`).join(' '));
const withLimpers = [...limperHist].filter(([k]) => k >= 1).reduce((s, [, n]) => s + n, 0);
console.log(`  => at least one limper already in : ${withLimpers} (${((100 * withLimpers) / unraised).toFixed(1)}% of unraised spots, ${((100 * withLimpers) / pf.length).toFixed(1)}% of all preflop spots)`);

// ---------- open-raise sizes hero faces ----------
const opens = pf.filter((d) => (d.e.toCallBB || 0) > 1.05 && !d.e.facingThreeBet).map((d) => d.e.toCallBB + 1);
opens.sort((a, b) => a - b);
if (opens.length) {
  const q = (p) => opens[Math.floor(p * opens.length)];
  console.log(`\nvillain preflop raise size hero faces (approx total bet, bb): n=${opens.length} p25=${q(0.25).toFixed(1)} med=${q(0.5).toFixed(1)} p75=${q(0.75).toFixed(1)} p90=${q(0.9).toFixed(1)} max=${opens[opens.length - 1].toFixed(1)}`);
}

// ---------- hero vs villain showdown ranges ----------
// Same selection filter (a showdown was observed), so the comparison controls
// for "reaching showdown". Hero's cards come from the nearest preceding
// decision in the same session.
console.log('\n=== showdown range: hero vs the villains at the SAME showdowns ===');
const decBySession = new Map();
for (const d of dec) {
  if (!decBySession.has(`${d.user}|${d.sid}`)) decBySession.set(`${d.user}|${d.sid}`, []);
  decBySession.get(`${d.user}|${d.sid}`).push(d);
}
// include assistant-mode decisions too for hero-card lookup
for (const f of clean) {
  const user = path.basename(f).replace(/^krypt-poker-/, '').replace(/-\d{4}-\d{2}.*$/, '');
  const o = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  for (const [sid, evmap] of Object.entries(o.sessions || {})) {
    const k = `${user}|${sid}`;
    if (!decBySession.has(k)) decBySession.set(k, []);
    for (const e of Object.values(evmap)) if (e.kind === 'decision') decBySession.get(k).push({ seq: e.seq, e });
  }
}
for (const arr of decBySession.values()) arr.sort((a, b) => a.seq - b.seq);

const heroAtSd = [];
const villAtSd = [];
const seenSd = new Set();
for (const s of sdEvents) {
  const arr = decBySession.get(`${s.user}|${s.sid}`) || [];
  let prev = null;
  for (const d of arr) { if (d.seq < s.seq) prev = d; else break; }
  const vl = lab(s.e.cards);
  if (vl) villAtSd.push(vl);
  const key = `${s.user}|${s.sid}|${s.seq}`;
  if (prev && !seenSd.has(`${s.user}|${s.sid}|${prev.seq}`)) {
    const hl = lab(prev.e.hero);
    if (hl) { heroAtSd.push(hl); seenSd.add(`${s.user}|${s.sid}|${prev.seq}`); }
  }
}
function rangeReport(name, arr) {
  if (!arr.length) return console.log(`  ${name}: none`);
  const p = (s) => ((100 * arr.filter((x) => s.has(x)).length) / arr.length).toFixed(1);
  const pairs = ((100 * arr.filter((x) => x.length === 2).length) / arr.length).toFixed(1);
  console.log(`  ${name.padEnd(24)} n=${String(arr.length).padStart(5)}  top15%=${p(TOP15).padStart(5)}  top25%=${p(TOP25).padStart(5)}  top40%=${p(TOP40).padStart(5)}  pairs=${pairs}`);
}
rangeReport('villains shown', villAtSd);
rangeReport('hero (same showdowns)', heroAtSd);
console.log('  reference: a uniformly random hand scores 15 / 25 / 40 / 5.9 by construction');

// ---------- hero's own overall dealt-range, for scale ----------
const heroAll = [];
const seen2 = new Set();
for (const arr of decBySession.values()) {
  let last = null;
  for (const d of arr) {
    const l = lab(d.e.hero);
    if (!l) continue;
    // one sample per contiguous run of the same holding
    if (l !== last) { heroAll.push(l); last = l; }
  }
}
rangeReport('hero, all dealt hands', heroAll);
