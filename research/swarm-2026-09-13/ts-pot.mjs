// Q1 (money from/to villain classes), Q4 (seat relative to the fish), and
// table-level donor structure, from ts-hh.json (everybody's actions + results).
// Villain profiles are computed FROM THE ACTS in this dataset, not from the
// bot's own reads, so they are independent of readConfidence.
import fs from 'node:fs';

const H = JSON.parse(fs.readFileSync(new URL('./ts-hh.json', import.meta.url), 'utf8'));
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');
function bb100(xs) {
  const n = xs.length; if (n < 2) return { n, rate: NaN, ci: NaN };
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
  return { n, rate: m * 100, ci: (1.96 * sd / Math.sqrt(n)) * 100, sum: m * n, sd };
}
const row = (l, xs) => { const s = bb100(xs); return `| ${l} | ${s.n} | ${f1(s.rate)} | ±${f1(s.ci)} | ${f1(s.sum)} |`; };
const hdr = (n) => `| ${n} | hands | bb/100 | CI95 | total bb |\n|---|---|---|---|---|`;

// ── villain profiles from the acts ──────────────────────────────────────────
const prof = new Map(); // name -> {hands, vpip, pfr, flops, wtsd, net, seen}
const get = (n) => { if (!prof.has(n)) prof.set(n, { name: n, hands: 0, vpip: 0, pfr: 0, flops: 0, net: 0, won: 0 }); return prof.get(n); };
const VP = new Set(['CALL', 'RAISE', 'BET', 'ALL-IN']);
for (const h of H) {
  const bySeat = new Map(h.seats.map((s) => [s.seat, s]));
  const pre = h.acts.filter((a) => a[0] === 'preflop');
  const post = new Set(h.acts.filter((a) => a[0] !== 'preflop').map((a) => a[1]));
  for (const s of h.seats) {
    const p = get(s.name); p.hands++;
    if (pre.some((a) => a[1] === s.seat && VP.has(a[2]))) p.vpip++;
    if (pre.some((a) => a[1] === s.seat && (a[2] === 'RAISE' || a[2] === 'ALL-IN'))) p.pfr++;
    if (post.has(s.seat)) p.flops++;
  }
  for (const r of h.results ?? []) { const p = get(r.name); p.net += r.d; if (r.d > 0) p.won++; }
  h._bySeat = bySeat;
}
const MIN = 25;
function labelOf(p) {
  if (!p || p.hands < MIN) return 'unknown';
  const v = p.vpip / p.hands, r = p.pfr / p.hands, gap = v - r;
  if (v > 0.45) return gap > 0.30 ? 'calling station' : 'maniac';
  if (v > 0.28) return gap > 0.18 ? 'loose passive' : 'loose aggressive';
  if (v > 0.16) return gap > 0.10 ? 'solid' : 'tight aggressive';
  return 'rock';
}
const vpipOf = (p) => (p && p.hands >= MIN ? p.vpip / p.hands : null);
const known = [...prof.values()].filter((p) => p.hands >= MIN);
console.log(`villains profiled: ${prof.size} names, ${known.length} with >=${MIN} observed hands`);
{
  const byLabel = new Map();
  for (const p of known) { const L = labelOf(p); const a = byLabel.get(L) ?? { n: 0, hands: 0, net: 0 }; a.n++; a.hands += p.hands; a.net += p.net; byLabel.set(L, a); }
  console.log('\n### villain population in the replayed tables (their own net over hands we saw)');
  console.log('| label | villains | hands observed | their net bb | their bb/100 |\n|---|---|---|---|---|');
  for (const [L, a] of [...byLabel].sort((x, y) => y[1].hands - x[1].hands)) console.log(`| ${L} | ${a.n} | ${a.hands} | ${f1(a.net)} | ${f1(100 * a.net / a.hands)} |`);
}

// ── hero hands ──────────────────────────────────────────────────────────────
const heroHands = H.filter((h) => h.heroResult != null && h.seats.some((s) => s.hero));
console.log(`\nhero hands with a result: ${heroHands.length} (users ${[...new Set(heroHands.map((h) => h.user))].join(', ')})`);
for (const h of heroHands) {
  const hero = h.seats.find((s) => s.hero);
  h._hero = hero;
  const pre = h.acts.filter((a) => a[0] === 'preflop');
  h._heroVpip = pre.some((a) => a[1] === hero.seat && VP.has(a[2]));
  h._vill = h.seats.filter((s) => !s.hero);
  h._inPot = h._vill.filter((s) => pre.some((a) => a[1] === s.seat && VP.has(a[2])));
  h._sawFlop = h._vill.filter((s) => h.acts.some((a) => a[0] !== 'preflop' && a[1] === s.seat));
  h._heroFlop = h.acts.some((a) => a[0] !== 'preflop' && a[1] === hero.seat);
  h._labels = h._vill.map((s) => labelOf(prof.get(s.name)));
  h._vpips = h._vill.map((s) => vpipOf(prof.get(s.name)));
  h._maxVpip = Math.max(-1, ...h._vpips.filter((v) => v != null));
  h._nLoose = h._vpips.filter((v) => v != null && v >= 0.40).length;
  h._nKnown = h._vpips.filter((v) => v != null).length;
}
const played = heroHands.filter((h) => h._heroVpip);
console.log(`hero VPIP hands ${played.length} (${f1(100 * played.length / heroHands.length)}%)`);
console.log('\n## Q1a Hero result by the class of the villains IN THE POT (hero voluntarily in)');
console.log(hdr('pot composition'));
const cls = (L) => (L === 'calling station' || L === 'loose passive' ? 'loose-passive' : L === 'maniac' || L === 'loose aggressive' ? 'loose-aggro' : L === 'unknown' ? 'unknown' : 'tight');
for (const k of ['loose-passive', 'loose-aggro', 'tight', 'unknown']) {
  const sel = played.filter((h) => h._inPot.some((s) => cls(labelOf(prof.get(s.name))) === k));
  console.log(row(`>=1 ${k} in pot`, sel.map((h) => h.heroResult)));
}
console.log('\n### heads-up pots (hero + exactly one villain voluntarily in) — money transferred per villain class');
console.log(hdr('villain class'));
const hu = played.filter((h) => h._inPot.length === 1);
for (const k of ['calling station', 'loose passive', 'maniac', 'loose aggressive', 'solid', 'tight aggressive', 'rock', 'unknown']) {
  const sel = hu.filter((h) => labelOf(prof.get(h._inPot[0].name)) === k);
  if (sel.length) console.log(row(k, sel.map((h) => h.heroResult)));
}
console.log('\n### heads-up pots by villain VPIP band (>=25 observed hands)');
console.log(hdr('villain VPIP'));
for (const [lab, lo, hi] of [['<25%', 0, 0.25], ['25-35%', 0.25, 0.35], ['35-45%', 0.35, 0.45], ['45%+', 0.45, 9]]) {
  const sel = hu.filter((h) => { const v = vpipOf(prof.get(h._inPot[0].name)); return v != null && v >= lo && v < hi; });
  if (sel.length) console.log(row(lab, sel.map((h) => h.heroResult)));
}
console.log('\n### heads-up pots by villain VPIP−PFR gap');
console.log(hdr('gap'));
for (const [lab, lo, hi] of [['<10pt', -1, 0.10], ['10-25pt', 0.10, 0.25], ['25pt+', 0.25, 9]]) {
  const sel = hu.filter((h) => { const p = prof.get(h._inPot[0].name); if (!p || p.hands < MIN) return false; const g = (p.vpip - p.pfr) / p.hands; return g >= lo && g < hi; });
  if (sel.length) console.log(row(lab, sel.map((h) => h.heroResult)));
}
console.log('\n### multiway pots (hero + 2 or more villains voluntarily in)');
console.log(hdr('pot'));
const mw = played.filter((h) => h._inPot.length >= 2);
console.log(row('all multiway', mw.map((h) => h.heroResult)));
console.log(row('  >=1 VPIP40 villain in pot', mw.filter((h) => h._inPot.some((s) => (vpipOf(prof.get(s.name)) ?? 0) >= 0.40)).map((h) => h.heroResult)));
console.log(row('  no VPIP40 villain in pot', mw.filter((h) => !h._inPot.some((s) => (vpipOf(prof.get(s.name)) ?? 0) >= 0.40)).map((h) => h.heroResult)));

console.log('\n## Q1b Hero result by TABLE composition (observable at the deal, no pot conditioning)');
console.log(hdr('table'));
for (const [lab, fn] of [
  ['fish at table (VPIP>=40, >=25h)', (h) => h._nLoose >= 1],
  ['2+ fish at table', (h) => h._nLoose >= 2],
  ['no fish, >=2 known', (h) => h._nLoose === 0 && h._nKnown >= 2],
  ['maxVpip >= 50%', (h) => h._maxVpip >= 0.50],
]) console.log(row(lab, heroHands.filter(fn).map((h) => h.heroResult)));

console.log('\n### hero bb/100 by number of fish at the table');
console.log(hdr('#fish (VPIP>=40)'));
for (const k of [0, 1, 2, 3]) console.log(row(String(k), heroHands.filter((h) => h._nKnown >= 2 && Math.min(h._nLoose, 3) === k).map((h) => h.heroResult)));

// ── Q4 seat relative to the loosest villain ────────────────────────────────
const ORDER = ['SB', 'BB', 'UTG', 'UTG1', 'UTG2', 'LJ', 'HJ', 'CO', 'BTN'];
function preflopOrderIndex(pos) { const i = ORDER.indexOf(pos); return i < 0 ? null : i; }
console.log('\n## Q4 seat relative to the loosest villain (>=25 observed hands, VPIP>=40)');
console.log(hdr('fish position relative to hero'));
const seatHands = heroHands.filter((h) => {
  const cands = h._vill.map((s) => ({ s, v: vpipOf(prof.get(s.name)) })).filter((x) => x.v != null && x.v >= 0.40);
  if (!cands.length) return false;
  cands.sort((a, b) => b.v - a.v);
  h._fish = cands[0].s;
  return true;
});
function relSeat(h) {
  // ring order by seat index, clockwise; how many seats after the fish does hero act?
  const seats = h.seats.map((s) => s.seat).sort((a, b) => a - b);
  const i = seats.indexOf(h._fish.seat), j = seats.indexOf(h._hero.seat);
  if (i < 0 || j < 0) return null;
  const n = seats.length;
  return ((j - i) + n) % n; // 1 = hero immediately left of the fish (acts right after him)
}
const buckets = new Map();
for (const h of seatHands) {
  const d = relSeat(h); if (d == null) continue;
  const n = h.seats.length;
  const key = d === 1 ? 'fish immediately on hero’s right' : d === n - 1 ? 'fish immediately on hero’s left' : d <= n / 2 ? 'fish elsewhere on the right' : 'fish elsewhere on the left';
  if (!buckets.has(key)) buckets.set(key, []);
  buckets.get(key).push(h.heroResult);
}
for (const [k, v] of buckets) console.log(row(k, v));
console.log('\n### same, restricted to hands hero voluntarily played');
{
  const b2 = new Map();
  for (const h of seatHands.filter((x) => x._heroVpip)) {
    const d = relSeat(h); if (d == null) continue; const n = h.seats.length;
    const key = d <= n / 2 ? 'fish acts before hero (on his right)' : 'fish acts after hero (on his left)';
    if (!b2.has(key)) b2.set(key, []); b2.get(key).push(h.heroResult);
  }
  console.log(hdr('fish side'));
  for (const [k, v] of b2) console.log(row(k, v));
}
console.log('\n### positional: hero position when a fish is at the table');
{
  const b3 = new Map();
  for (const h of seatHands) { const k = h._hero.pos ?? '?'; if (!b3.has(k)) b3.set(k, []); b3.get(k).push(h.heroResult); }
  console.log(hdr('hero position'));
  for (const k of ORDER) if (b3.has(k)) console.log(row(k, b3.get(k)));
}

// ── table-level donor structure ────────────────────────────────────────────
console.log('\n## Table donor structure: per table-session, villains’ own net over the hands we observed');
const tables = new Map();
for (const h of H) {
  const k = `${h.user}|${h.sid}|${h.table}`;
  const t = tables.get(k) ?? { k, user: h.user, hands: 0, heroHands: 0, heroNet: 0, villNet: new Map(), rake: 0 };
  t.hands++; t.rake += h.rake ?? 0;
  if (h.heroResult != null) { t.heroHands++; t.heroNet += h.heroResult; }
  for (const r of h.results ?? []) { if (h.seats.find((s) => s.name === r.name)?.hero) continue; t.villNet.set(r.name, (t.villNet.get(r.name) ?? 0) + r.d); }
  tables.set(k, t);
}
console.log('| table-session | hands | hero bb/100 | biggest villain loser (bb) | # villains losing >20bb | rake bb |\n|---|---|---|---|---|---|');
for (const t of [...tables.values()].filter((t) => t.heroHands >= 40).sort((a, b) => b.hands - a.hands).slice(0, 16)) {
  const nets = [...t.villNet.values()].sort((a, b) => a - b);
  console.log(`| ${t.k.slice(0, 44)} | ${t.heroHands} | ${f1(100 * t.heroNet / t.heroHands)} | ${f1(nets[0])} | ${nets.filter((v) => v < -20).length} | ${f1(t.rake)} |`);
}
// does "a villain is stuck" predict hero's forward result?
console.log('\n### ex-ante: a villain down >25bb in the first 30 hands → hero bb/100 on hands 31+');
{
  const A = [], B = [];
  for (const t of tables.values()) {
    const hs = H.filter((h) => `${h.user}|${h.sid}|${h.table}` === t.k).sort((a, b) => a.hand - b.hand);
    if (hs.length < 60) continue;
    const first = hs.slice(0, 30), rest = hs.slice(30).filter((h) => h.heroResult != null);
    if (rest.length < 20) continue;
    const net = new Map();
    for (const h of first) for (const r of h.results ?? []) { if (h.seats.find((s) => s.name === r.name)?.hero) continue; net.set(r.name, (net.get(r.name) ?? 0) + r.d); }
    const stuck = [...net.values()].some((v) => v < -25);
    (stuck ? A : B).push(...rest.map((h) => h.heroResult));
  }
  console.log(hdr('first-30 signal'));
  console.log(row('a villain stuck >25bb', A));
  console.log(row('nobody stuck', B));
}
