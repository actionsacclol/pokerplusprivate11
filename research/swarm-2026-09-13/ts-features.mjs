// Q2 + Q3: table features vs hero bb/100, and the leave-rule counterfactual.
import fs from 'node:fs';
const C = JSON.parse(fs.readFileSync(new URL('./ts-corpus.json', import.meta.url), 'utf8'));

const CORRUPT_SOURCES = new Set(['krypt-poker-CrapsCruz713-2026-08-15T05-01-24.json']);
const clean = C.hands.filter((h) => !h.excluded && !CORRUPT_SOURCES.has(h.source)
  && !(h.foldOnly && Math.abs(h.result) > 3)
  && !(h.result >= 20 && h.committed <= 1 && !h.allIn && h.nDec > 0)
  && h.villains != null && h.villains >= 1);
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : 'n/a');
function bb100(xs) {
  const n = xs.length; if (n < 2) return { n, rate: NaN, ci: NaN, sd: NaN };
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
  return { n, rate: m * 100, ci: (1.96 * sd / Math.sqrt(n)) * 100, sd };
}
const row = (label, xs) => { const s = bb100(xs); return `| ${label} | ${s.n} | ${f1(s.rate)} | ±${f1(s.ci)} |`; };
const hdr = (name) => `| ${name} | n | bb/100 | CI95 |\n|---|---|---|---|`;

console.log(`clean hands ${clean.length} of ${C.hands.length}; users ${new Set(clean.map((h) => h.user)).size}; sessions ${new Set(clean.map((h) => h.sid)).size}`);
console.log('overall', JSON.stringify(bb100(clean.map((h) => h.result))));

// ── features ────────────────────────────────────────────────────────────────
// ex-ante running limp rate per session (previous hands only)
const bySess = new Map();
for (const h of clean) { if (!bySess.has(h.sid)) bySess.set(h.sid, []); bySess.get(h.sid).push(h); }
for (const hs of bySess.values()) {
  hs.sort((a, b) => a.idx - b.idx);
  let unr = 0, limp = 0;
  for (const h of hs) {
    h.limpRatePrior = unr >= 5 ? limp / unr : null;
    if (h.unraised && h.position !== 'BB') { unr++; if ((h.limpers ?? 0) >= 1) limp++; }
  }
  const tot = hs.filter((h) => h.unraised && h.position !== 'BB');
  const lr = tot.length >= 5 ? tot.filter((h) => (h.limpers ?? 0) >= 1).length / tot.length : null;
  for (const h of hs) h.limpRateSess = lr;
}
for (const h of clean) {
  const known = h.snap.filter((o) => o.hands >= 15 && o.vpip != null);
  h.tableSize = h.villains + 1;
  h.nKnown = known.length;
  h.avgVpip = known.length ? known.reduce((a, o) => a + o.vpip, 0) / known.length : null;
  h.maxVpip = known.length ? Math.max(...known.map((o) => o.vpip)) : null;
  h.nLoose35 = known.filter((o) => o.vpip >= 0.35).length;
  h.nStation40 = h.snap.filter((o) => o.hands >= 40 && (o.label === 'calling station' || o.label === 'maniac')).length;
  h.nStation15 = known.filter((o) => o.label === 'calling station' || o.label === 'maniac').length;
  h.fish405 = known.some((o) => o.vpip >= 0.40 && o.vpip - o.pfr >= 0.25) ? 1 : 0;
  h.nTight = known.filter((o) => o.vpip <= 0.20).length;
  h.fracKnown = h.villains ? known.length / h.villains : 0;
}

// ── Q2 buckets ──────────────────────────────────────────────────────────────
function bucketReport(name, keyFn, hands = clean) {
  const m = new Map();
  for (const h of hands) { const k = keyFn(h); if (k == null) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(h.result); }
  const keys = [...m.keys()].sort((a, b) => (typeof a === 'number' ? a - b : String(a).localeCompare(String(b))));
  console.log('\n' + hdr(name));
  for (const k of keys) console.log(row(k, m.get(k)));
}
const sizeBin = (s) => (s <= 4 ? '2-4' : s <= 7 ? '5-7' : '8-9');
console.log('\n## Table size (live, villains+1), all clean hands');
bucketReport('table size', (h) => h.tableSize);
bucketReport('table size bin', (h) => sizeBin(h.tableSize));
console.log('\n### excluding |result|>50 (tail sensitivity)');
bucketReport('table size bin', (h) => sizeBin(h.tableSize), clean.filter((h) => Math.abs(h.result) <= 50));
console.log('\n### by round');
for (const r of ['08-15', '08-21', '09-01', 'root']) bucketReport(`size bin, round ${r}`, (h) => sizeBin(h.tableSize), clean.filter((h) => h.round === r));
console.log('\n### 1.6.0+ only (session-start appVersion)');
const modern = clean.filter((h) => /^1\.[678]\./.test(h.version));
bucketReport('size bin 1.6.0+', (h) => sizeBin(h.tableSize), modern);

console.log('\n## Known villains at the table (snapshot hands>=15)');
bucketReport('nKnown', (h) => Math.min(h.nKnown, 5));
bucketReport('fracKnown', (h) => (h.fracKnown === 0 ? '0' : h.fracKnown < 0.5 ? '<0.5' : h.fracKnown < 1 ? '0.5-1' : '1'));
console.log('\n## Table average VPIP of known villains (hands with >=2 known)');
const k2 = clean.filter((h) => h.nKnown >= 2);
bucketReport('avgVpip', (h) => (h.avgVpip < 0.2 ? '<20' : h.avgVpip < 0.25 ? '20-25' : h.avgVpip < 0.30 ? '25-30' : h.avgVpip < 0.35 ? '30-35' : '35+'), k2);
console.log('\n## Loose villains (VPIP>=35, >=15h) at the table (hands with >=1 known)');
const k1 = clean.filter((h) => h.nKnown >= 1);
bucketReport('nLoose35', (h) => Math.min(h.nLoose35, 3), k1);
bucketReport('nStation15 (label station/maniac, >=15h)', (h) => Math.min(h.nStation15, 2), k1);
bucketReport('nStation40 (label station/maniac, >=40h)', (h) => Math.min(h.nStation40, 2), k1);
bucketReport('fish 40/15 present (vpip>=.40, gap>=.25)', (h) => h.fish405, k1);
bucketReport('maxVpip', (h) => (h.maxVpip < 0.25 ? '<25' : h.maxVpip < 0.35 ? '25-35' : h.maxVpip < 0.45 ? '35-45' : '45+'), k1);
bucketReport('nTight (vpip<=20)', (h) => Math.min(h.nTight, 3), k1);
console.log('\n## Limping at the table');
bucketReport('limpers at hero first decision (unraised, hero not BB)', (h) => (h.unraised && h.position !== 'BB' ? Math.min(h.limpers ?? 0, 3) : null));
bucketReport('session limp rate (ex-post, >=5 unraised obs)', (h) => (h.limpRateSess == null ? null : h.limpRateSess < 0.3 ? '<30%' : h.limpRateSess < 0.5 ? '30-50%' : h.limpRateSess < 0.7 ? '50-70%' : '70%+'));
bucketReport('running limp rate (ex-ante, >=5 prior unraised obs)', (h) => (h.limpRatePrior == null ? null : h.limpRatePrior < 0.3 ? '<30%' : h.limpRatePrior < 0.5 ? '30-50%' : h.limpRatePrior < 0.7 ? '50-70%' : '70%+'));
console.log('\n## Hero depth');
bucketReport('hero stackBB at first decision', (h) => (h.stackBB < 40 ? '<40' : h.stackBB < 80 ? '40-80' : h.stackBB < 120 ? '80-120' : '120+'));
console.log('\n## Stake');
bucketReport('stake', (h) => h.stake);
console.log('\n## Stake x fish present (>=1 known)');
bucketReport('stake|fish', (h) => `${h.stake}|fish=${h.fish405}`, k1);
console.log('\n## nLoose35 within 0.01/0.02 only (>=1 known)');
bucketReport('nLoose35 @ 0.01/0.02', (h) => Math.min(h.nLoose35, 3), k1.filter((h) => h.stake === '0.01/0.02'));
console.log('\n## nLoose35 within 0.05/0.1 + 0.1/0.2 (>=1 known)');
bucketReport('nLoose35 @ 0.05+', (h) => Math.min(h.nLoose35, 3), k1.filter((h) => h.stake === '0.05/0.1' || h.stake === '0.1/0.2'));
console.log('\n## Per-user: fish present vs not (>=1 known)');
for (const u of [...new Set(k1.map((h) => h.user))]) {
  const hs = k1.filter((h) => h.user === u); if (hs.length < 300) continue;
  const a = bb100(hs.filter((h) => h.nLoose35 >= 1).map((h) => h.result)), b = bb100(hs.filter((h) => h.nLoose35 === 0).map((h) => h.result));
  console.log(`| ${u} | loose>=1: ${a.n} ${f1(a.rate)} ±${f1(a.ci)} | loose=0: ${b.n} ${f1(b.rate)} ±${f1(b.ci)} | diff ${f1(a.rate - b.rate)} |`);
}

// ── OLS with session-clustered SE ───────────────────────────────────────────
function ols(rows, names, y, cluster) {
  const p = names.length; const n = rows.length;
  const XtX = Array.from({ length: p }, () => new Array(p).fill(0)); const Xty = new Array(p).fill(0);
  for (let i = 0; i < n; i++) { const x = rows[i]; for (let a = 0; a < p; a++) { Xty[a] += x[a] * y[i]; for (let b = 0; b < p; b++) XtX[a][b] += x[a] * x[b]; } }
  const inv = invert(XtX); if (!inv) return null;
  const beta = inv.map((r) => r.reduce((s, v, j) => s + v * Xty[j], 0));
  // cluster sandwich
  const groups = new Map();
  for (let i = 0; i < n; i++) { const e = y[i] - rows[i].reduce((s, v, j) => s + v * beta[j], 0); const g = cluster[i]; if (!groups.has(g)) groups.set(g, new Array(p).fill(0)); const acc = groups.get(g); for (let a = 0; a < p; a++) acc[a] += rows[i][a] * e; }
  const meat = Array.from({ length: p }, () => new Array(p).fill(0));
  for (const u of groups.values()) for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) meat[a][b] += u[a] * u[b];
  const G = groups.size; const adj = (G / (G - 1)) * ((n - 1) / (n - p));
  const V = mul(mul(inv, meat), inv).map((r) => r.map((v) => v * adj));
  return names.map((nm, j) => ({ name: nm, beta: beta[j], se: Math.sqrt(V[j][j]), t: beta[j] / Math.sqrt(V[j][j]) }));
}
function invert(A) { const n = A.length; const M = A.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]); for (let c = 0; c < n; c++) { let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r; if (Math.abs(M[piv][c]) < 1e-12) return null; [M[c], M[piv]] = [M[piv], M[c]]; const d = M[c][c]; for (let j = 0; j < 2 * n; j++) M[c][j] /= d; for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c]; if (f) for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j]; } } return M.map((r) => r.slice(n)); }
function mul(A, B) { const n = A.length, m = B[0].length, k = B.length; const C = Array.from({ length: n }, () => new Array(m).fill(0)); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { let s = 0; for (let t = 0; t < k; t++) s += A[i][t] * B[t][j]; C[i][j] = s; } return C; }

function regress(title, hands, feats) {
  const users = [...new Set(hands.map((h) => h.user))].sort(); const stakes = [...new Set(hands.map((h) => h.stake))].sort();
  const names = ['const', ...feats.map((f) => f[0]), ...users.slice(1).map((u) => 'u:' + u), ...stakes.slice(1).map((s) => 's:' + s)];
  const rows = hands.map((h) => [1, ...feats.map((f) => f[1](h)), ...users.slice(1).map((u) => (h.user === u ? 1 : 0)), ...stakes.slice(1).map((s) => (h.stake === s ? 1 : 0))]);
  const r = ols(rows, names, hands.map((h) => h.result), hands.map((h) => h.sid));
  console.log(`\n### OLS: ${title} (n=${hands.length}, sessions=${new Set(hands.map((h) => h.sid)).size}; coefficients in bb/hand, SE clustered by session; user+stake dummies not shown)`);
  console.log('| term | β (bb/hand) | β×100 (bb/100 per unit) | SE×100 | t |\n|---|---|---|---|---|');
  for (const c of r.filter((c) => !c.name.startsWith('u:') && !c.name.startsWith('s:'))) console.log(`| ${c.name} | ${f2(c.beta)} | ${f1(c.beta * 100)} | ${f1(c.se * 100)} | ${f2(c.t)} |`);
}
regress('table-size only', clean, [['tableSize', (h) => h.tableSize]]);
regress('villain composition (hands with >=1 known villain)', k1, [['nLoose35', (h) => h.nLoose35], ['nTight', (h) => h.nTight], ['nUnknown', (h) => h.villains - h.nKnown], ['tableSize', (h) => h.tableSize], ['fish405', (h) => h.fish405]]);
regress('avg VPIP (>=2 known)', k2, [['avgVpip×10', (h) => h.avgVpip * 10], ['tableSize', (h) => h.tableSize], ['nKnown', (h) => h.nKnown]]);
regress('limp rate ex-ante (>=5 prior unraised obs)', clean.filter((h) => h.limpRatePrior != null), [['limpRatePrior×10', (h) => h.limpRatePrior * 10], ['tableSize', (h) => h.tableSize]]);
regress('hero depth', clean.filter((h) => h.stackBB != null), [['stack/100', (h) => h.stackBB / 100], ['tableSize', (h) => h.tableSize]]);
regress('everything ex-ante (>=1 known, limp prior known)', k1.filter((h) => h.limpRatePrior != null && h.stackBB != null), [['nLoose35', (h) => h.nLoose35], ['nTight', (h) => h.nTight], ['nUnknown', (h) => h.villains - h.nKnown], ['tableSize', (h) => h.tableSize], ['limpRatePrior×10', (h) => h.limpRatePrior * 10], ['stack/100', (h) => h.stackBB / 100]]);

// ── Q3: leave-rule counterfactual ───────────────────────────────────────────
console.log('\n## Q3 leave-rule counterfactual (score at hand N from the snapshot; evaluated on hands AFTER N only)');
const sessArr = [...bySess.values()].map((hs) => hs.sort((a, b) => a.idx - b.idx));
function scoreAt(hs, N, scorer) { const h = hs.find((x) => x.idx === N) ?? hs.filter((x) => x.idx <= N).pop(); return h ? scorer(h) : null; }
const scorers = {
  nLoose35: (h) => (h.nKnown >= 1 ? h.nLoose35 : null),
  avgVpip: (h) => (h.nKnown >= 2 ? h.avgVpip : null),
  maxVpip: (h) => (h.nKnown >= 1 ? h.maxVpip : null),
  looseMinusTight: (h) => (h.nKnown >= 1 ? h.nLoose35 - h.nTight : null),
  combo: (h) => (h.nKnown >= 1 ? h.nLoose35 + (h.fish405 ? 1 : 0) + (h.limpRatePrior != null && h.limpRatePrior >= 0.5 ? 1 : 0) : null),
};
function evalPolicy(N, scorerName, theta, hands = sessArr) {
  const keep = [], drop = [], undefinedS = [];
  for (const hs of hands) {
    const after = hs.filter((x) => x.idx > N); if (!after.length) continue;
    const s = scoreAt(hs, N, scorers[scorerName]);
    if (s == null) { undefinedS.push(...after); continue; }
    (s >= theta ? keep : drop).push(...after);
  }
  return { keep: bb100(keep.map((h) => h.result)), drop: bb100(drop.map((h) => h.result)), undef: bb100(undefinedS.map((h) => h.result)), keepS: keep, dropS: drop };
}
function clusterBootDiff(N, scorerName, theta, B = 400) {
  // resample sessions with replacement; statistic = keep rate − drop rate (bb/100)
  const diffs = [];
  for (let b = 0; b < B; b++) {
    const sample = Array.from({ length: sessArr.length }, () => sessArr[Math.floor(Math.random() * sessArr.length)]);
    const r = evalPolicy(N, scorerName, theta, sample);
    if (r.keep.n > 50 && r.drop.n > 50) diffs.push(r.keep.rate - r.drop.rate);
  }
  diffs.sort((a, b) => a - b);
  return diffs.length ? { lo: diffs[Math.floor(0.025 * diffs.length)], hi: diffs[Math.floor(0.975 * diffs.length)], nb: diffs.length } : null;
}
for (const N of [1, 10, 20, 30]) {
  console.log(`\n### N=${N}`);
  console.log('| scorer | θ (keep if ≥) | kept n | kept bb/100 | dropped n | dropped bb/100 | undefined n | undef bb/100 | keep−drop | boot CI95 (by session) |\n|---|---|---|---|---|---|---|---|---|---|');
  const grid = { nLoose35: [1, 2], avgVpip: [0.25, 0.30, 0.35], maxVpip: [0.35, 0.45], looseMinusTight: [0, 1], combo: [1, 2] };
  for (const [sc, thetas] of Object.entries(grid)) for (const th of thetas) {
    const r = evalPolicy(N, sc, th);
    const cb = clusterBootDiff(N, sc, th);
    console.log(`| ${sc} | ${th} | ${r.keep.n} | ${f1(r.keep.rate)} ±${f1(r.keep.ci)} | ${r.drop.n} | ${f1(r.drop.rate)} ±${f1(r.drop.ci)} | ${r.undef.n} | ${f1(r.undef.rate)} ±${f1(r.undef.ci)} | ${f1(r.keep.rate - r.drop.rate)} | ${cb ? `[${f1(cb.lo)}, ${f1(cb.hi)}]` : 'n/a'} |`);
  }
}
// leave-one-user-out check for the headline rule
console.log('\n### Leave-one-user-out: nLoose35≥1 at N=20 (keep−drop on the held-out user)');
console.log('| held-out user | kept n | kept bb/100 | dropped n | dropped bb/100 | diff |\n|---|---|---|---|---|---|');
for (const u of [...new Set(clean.map((h) => h.user))]) {
  const r = evalPolicy(20, 'nLoose35', 1, sessArr.filter((hs) => hs[0].user === u));
  if (r.keep.n + r.drop.n < 200) continue;
  console.log(`| ${u} | ${r.keep.n} | ${f1(r.keep.rate)} ±${f1(r.keep.ci)} | ${r.drop.n} | ${f1(r.drop.rate)} ±${f1(r.drop.ci)} | ${f1(r.keep.rate - r.drop.rate)} |`);
}
// within-session persistence of the score: does nLoose35 at hand 20 predict nLoose35 at hand 50?
{
  let same = 0, tot = 0;
  for (const hs of sessArr) { const a = scoreAt(hs, 20, scorers.nLoose35), b = scoreAt(hs, 50, scorers.nLoose35); if (a == null || b == null || !hs.some((x) => x.idx >= 50)) continue; tot++; if ((a >= 1) === (b >= 1)) same++; }
  console.log(`\nscore stability: nLoose35≥1 at hand 20 agrees with hand 50 in ${same}/${tot} sessions`);
}
// session length distribution
{
  const lens = sessArr.map((hs) => hs.length).sort((a, b) => a - b);
  const q = (p) => lens[Math.floor(p * (lens.length - 1))];
  console.log(`session lengths (clean): n=${lens.length} p25=${q(0.25)} p50=${q(0.5)} p75=${q(0.75)} p90=${q(0.9)} max=${q(1)}; hands in sessions >20 hands: ${sessArr.filter((hs) => hs.length > 20).reduce((a, hs) => a + hs.length, 0)}`);
}
