// Read-only. Headline cohorts with three intervals: naive per-hand, session-clustered (t, G-1 df), session bootstrap (percentile, 20k).
// The verdict uses the WIDEST of the three.  ROUND_DIR=<stage> node field-ci.mjs
import { loadAll, hands } from '../../scripts/fleet-round/lib.mjs';
const { sessions } = loadAll();
const AGG = new Set(['RAISE', 'BET', 'ALL-IN']);
const rows = [];
for (const s of sessions.values()) for (const h of hands(s)) {
  const d = h.decisions, post = d.some((x) => x.street !== 'preflop'), chips = d.filter((x) => x.street === 'preflop').some((x) => x.action === 'CALL' || AGG.has(x.action));
  // CORRECT=1: replace the airtight impossible wins (see field-topups.mjs) with minus the chips hero had in.
  let r0 = h.hand.resultBB ?? 0;
  if (process.env.CORRECT && d.length) {
    const last = d[d.length - 1];
    const shoved = d.some((x) => x.action === 'ALL-IN') || h.actions.some((q) => /max|all/i.test(q.preset ?? '') || q.played?.action === 'ALL-IN');
    if ((last.action === 'FOLD' && r0 > 1) || (!shoved && r0 > h.maxPot + 2)) r0 = -Math.max(0, h.hand.heroCommittedBB ?? 0);
  }
  rows.push({ sid: s.id, v: s.start?.appVersion ?? '?', user: s.user.replace('folder:', ''), r: r0, bucket: post ? 'postflop' : chips ? 'pf-chips-in' : 'pf-folded' });
}
const T = [0, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
const tq = (df) => (df <= 30 ? T[df] : df <= 40 ? 2.021 : df <= 60 ? 2.0 : df <= 120 ? 1.98 : 1.96);
let seed = 20261201; const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function est(label, sel, den = sel) {
  const S = new Map(), N = new Map();
  for (const x of rows) { if (!den(x)) continue; N.set(x.sid, (N.get(x.sid) ?? 0) + 1); S.set(x.sid, (S.get(x.sid) ?? 0) + (sel(x) ? x.r : 0)); }
  const ids = [...N.keys()], G = ids.length; if (G < 2) return;
  const n = ids.reduce((a, k) => a + N.get(k), 0), sum = ids.reduce((a, k) => a + S.get(k), 0), m = sum / n;
  const xs = rows.filter(den).map((x) => (sel(x) ? x.r : 0));
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
  const naive = (1.96 * sd) / Math.sqrt(n) * 100;
  const se = Math.sqrt((G / (G - 1)) * ids.reduce((a, k) => a + (S.get(k) - m * N.get(k)) ** 2, 0)) / n;
  const clus = tq(G - 1) * se * 100;
  const bs = []; for (let b = 0; b < 20000; b++) { let s = 0, c = 0; for (let i = 0; i < G; i++) { const k = ids[(rnd() * G) | 0]; s += S.get(k); c += N.get(k); } bs.push((s / c) * 100); }
  bs.sort((a, b) => a - b); const lo = bs[Math.floor(0.025 * bs.length)], hi = bs[Math.floor(0.975 * bs.length)];
  const rate = m * 100; const worstLo = Math.min(rate - naive, rate - clus, lo), worstHi = Math.max(rate + naive, rate + clus, hi);
  const verdict = worstLo > 0 ? 'RESOLVED +' : worstHi < 0 ? 'RESOLVED -' : 'unresolved';
  console.log(`${label.padEnd(46)} ${String(n).padStart(5)} hands ${String(G).padStart(3)} sess  net ${sum.toFixed(1).padStart(8)}  ${rate.toFixed(1).padStart(7)} bb/100 | naive ±${naive.toFixed(1).padStart(5)} | clustered-t ±${clus.toFixed(1).padStart(5)} | bootstrap [${lo.toFixed(1)}, ${hi.toFixed(1)}] | sd ${sd.toFixed(2)} | ${verdict}`);
}
const builds = [...new Set(rows.map((x) => x.v))].filter((v) => v !== '?').sort();
console.log('WINRATE (cohort = all recorded autopilot hands on sessions whose session-start reports that appVersion; resultBB per hand)');
for (const v of builds) est(`build ${v}`, (x) => x.v === v);
for (const v of builds) for (const u of [...new Set(rows.filter((x) => x.v === v).map((x) => x.user))]) est(`build ${v}, user ${u}`, (x) => x.v === v && x.user === u);
est('1.8.0 + 2.5.0 pooled', (x) => x.v !== '?');
console.log('\nTHREE BUCKETS — rate inside the bucket (per 100 hands OF THAT BUCKET)');
for (const v of [...builds, 'pooled']) for (const b of ['postflop', 'pf-chips-in', 'pf-folded']) est(`${v} ${b}`, (x) => (v === 'pooled' ? x.v !== '?' : x.v === v) && x.bucket === b);
console.log('\nTHREE BUCKETS — contribution to the cohort winrate (per 100 hands DEALT; the three rows sum to the cohort rate)');
for (const v of [...builds, 'pooled']) for (const b of ['postflop', 'pf-chips-in', 'pf-folded']) est(`${v} ${b}`, (x) => x.bucket === b, (x) => (v === 'pooled' ? x.v !== '?' : x.v === v));
