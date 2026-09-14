// Opponent-profiling dossier, scratch 2: what each client label actually does,
// pooled over every export's `opponents` block (counts, not rates), plus the
// showdown-strength distribution per label from the capped `shown` arrays.
// Usage: node research/swarm-2026-09-13/op-label-profile.mjs
import fs from 'node:fs';
import path from 'node:path';

const D = 'C:/Users/Krypt/Desktop';
const files = [
  'krypt-poker-AnteUp7899-2026-09-13T06-29-26.json',
  'krypt-poker-eranfuh-2026-08-17T00-20-26.json',
  'krypt-poker-harrytides-2026-08-24T07-10-27.json',
  ...fs.readdirSync(path.join(D, 'datapok')).map((f) => 'datapok/' + f),
  ...fs.readdirSync(path.join(D, 'data')).filter((f) => f.endsWith('.json')).map((f) => 'data/' + f),
  ...fs.readdirSync(path.join(D, '1.7data')).filter((f) => f.endsWith('.json')).map((f) => '1.7data/' + f),
];
const userOf = (f) => { const m = /krypt-poker-(.+?)-\d{4}-/.exec(path.basename(f))[1]; return m === 'CrapsCrus713' ? 'CrapsCruz713' : m; };

// ── tiny 7-card evaluator ──────────────────────────────────────────────────
const RANKS = '23456789TJQKA';
const parse = (c) => ({ r: RANKS.indexOf(c[0]), s: c[1] });
function rank5(cs) {
  const rs = cs.map((c) => c.r).sort((a, b) => b - a);
  const flush = cs.every((c) => c.s === cs[0].s);
  const uniq = [...new Set(rs)];
  let straight = false, top = -1;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) { straight = true; top = uniq[0]; }
    else if (uniq.join() === '12,3,2,1,0') { straight = true; top = 3; }
  }
  const counts = {}; for (const r of rs) counts[r] = (counts[r] || 0) + 1;
  const groups = Object.entries(counts).map(([r, n]) => [n, +r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  let cat;
  if (straight && flush) cat = 8; else if (groups[0][0] === 4) cat = 7; else if (groups[0][0] === 3 && groups[1][0] === 2) cat = 6;
  else if (flush) cat = 5; else if (straight) cat = 4; else if (groups[0][0] === 3) cat = 3; else if (groups[0][0] === 2 && groups[1][0] === 2) cat = 2;
  else if (groups[0][0] === 2) cat = 1; else cat = 0;
  return cat;
}
function best7(cards) {
  const cs = cards.map(parse);
  let best = -1;
  for (let a = 0; a < cs.length; a++) for (let b = a + 1; b < cs.length; b++) for (let c = b + 1; c < cs.length; c++) for (let d = c + 1; d < cs.length; d++) for (let e = d + 1; e < cs.length; e++) {
    best = Math.max(best, rank5([cs[a], cs[b], cs[c], cs[d], cs[e]]));
  }
  return best;
}
const CAT = ['high', 'pair', 'two pair', 'trips', 'straight', 'flush', 'full house', 'quads', 'str flush'];

// ── label exactly as opponents.ts viewOf ───────────────────────────────────
function labelOf(s) {
  if (s.hands < 15) return null;
  const vpip = s.vpipHands / s.hands, pfr = s.pfrHands / s.hands, passive = vpip - pfr;
  if (vpip > 0.45) return passive > 0.3 ? 'calling station' : 'maniac';
  if (vpip > 0.28) return passive > 0.18 ? 'loose passive' : 'loose aggressive';
  if (vpip > 0.16) return passive > 0.1 ? 'solid' : 'tight aggressive';
  return 'rock';
}

// best snapshot per (user, villain)
const pairs = new Map();
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(path.join(D, f), 'utf8'));
  const u = userOf(f);
  for (const [name, s] of Object.entries(j.opponents ?? {})) {
    if (/^Player \d+$/.test(name)) continue;
    const k = u + '|' + name;
    const prev = pairs.get(k);
    if (!prev || s.hands > prev.hands) pairs.set(k, { ...s, user: u });
  }
}
const MIN = +(process.env.MIN_HANDS ?? 40);
const agg = {};
const shownSeen = new Set();
const F = ['hands', 'vpipHands', 'pfrHands', 'sawFlopHands', 'postflopAggHands', 'facedCbetHands', 'foldedToCbetHands', 'cbetChanceHands', 'cbetHands', 'facedThreeBetHands', 'foldedToThreeBetHands', 'threeBetHands', 'openRaiseHands', 'reachedRiverHands', 'showdowns', 'flopAggHands', 'turnAggHands', 'riverAggHands', 'foldedHands'];
let pairsUsed = 0;
for (const s of pairs.values()) {
  if (s.hands < MIN) continue;
  const L = labelOf(s); if (!L) continue;
  pairsUsed++;
  const a = (agg[L] ??= { players: 0, cats: new Array(9).fill(0), shownN: 0, stealPos: 0, stealOpen: 0 });
  a.players++;
  for (const f of F) a[f] = (a[f] ?? 0) + (s[f] ?? 0);
  for (const p of ['CO', 'BTN', 'SB']) { a.stealPos += s.posHands?.[p] ?? 0; a.stealOpen += s.posOpenRaise?.[p] ?? 0; }
  for (const sh of s.shown ?? []) {
    const key = s.name + '|' + sh.at;
    if (shownSeen.has(key)) continue; shownSeen.add(key);
    if (!sh.board || sh.board.length < 5 || sh.cards.length !== 2) continue;
    a.cats[best7([...sh.cards, ...sh.board])]++; a.shownN++;
  }
}
const totHands = Object.values(agg).reduce((x, a) => x + a.hands, 0);
console.log(`pairs with >=${MIN} hands and a label: ${pairsUsed}; villain-hands ${totHands}`);
const pct = (n, d) => (d ? ((n / d) * 100).toFixed(0).padStart(3) + '%' : '  - ');
console.log('\nlabel'.padEnd(17), 'players', 'vHands'.padStart(7), 'share', 'VPIP', 'PFR ', 'f2cb', '(n)'.padStart(6), 'f23b', '(n)'.padStart(5), 'cbet', 'steal', 'flop%', 'rivr%', 'sd%rv', 'aggF', 'aggT', 'aggR');
const order = ['rock', 'tight aggressive', 'solid', 'loose aggressive', 'loose passive', 'maniac', 'calling station'];
for (const L of order) {
  const a = agg[L]; if (!a) continue;
  console.log(L.padEnd(17), String(a.players).padStart(7), String(a.hands).padStart(7), pct(a.hands, totHands), pct(a.vpipHands, a.hands), pct(a.pfrHands, a.hands), pct(a.foldedToCbetHands, a.facedCbetHands), String(a.facedCbetHands).padStart(6), pct(a.foldedToThreeBetHands, a.facedThreeBetHands), String(a.facedThreeBetHands).padStart(5), pct(a.cbetHands, a.cbetChanceHands), pct(a.stealOpen, a.stealPos), pct(a.sawFlopHands, a.hands), pct(a.reachedRiverHands, a.sawFlopHands), pct(a.showdowns, a.reachedRiverHands), pct(a.flopAggHands, a.sawFlopHands), pct(a.turnAggHands, a.sawFlopHands), pct(a.riverAggHands, a.reachedRiverHands));
}
console.log('\nShowdown strength on complete boards (share of shown hands), by label — survivorship-biased toward winners');
console.log('label'.padEnd(17), 'n'.padStart(5), ...CAT.map((c) => c.padStart(10)), ' | <=1pair', '2p+');
for (const L of order) {
  const a = agg[L]; if (!a || !a.shownN) continue;
  const weak = (a.cats[0] + a.cats[1]) / a.shownN;
  console.log(L.padEnd(17), String(a.shownN).padStart(5), ...a.cats.map((c) => ((c / a.shownN) * 100).toFixed(0).padStart(9) + '%'), ' | ', (weak * 100).toFixed(0) + '%'.padEnd(5), ((1 - weak) * 100).toFixed(0) + '%');
}
