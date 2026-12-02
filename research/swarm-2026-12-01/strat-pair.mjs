// Pair two (or more seeds of two) strat-run outputs deal for deal.
//   node strat-pair.mjs A.json B.json [A2.json B2.json ...]
// Reports B − A in bb/100 with a paired 95% CI, the count of deals that differ,
// and the same difference split by whether EITHER arm stacked off on the deal
// (committed >= 40% of start stack and >= 10bb — session.ts:161) and by tag.
import fs from 'node:fs';

const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const verbose = process.argv.includes('--tags');
const so = (h) => h.s > 1 && h.c / h.s >= 0.4 && h.c >= 10;
const stat = (xs, nAll) => {
  // Mean over ALL deals (zeros included for deals outside the slice), so slices add up to the total.
  const n = nAll ?? xs.length;
  const sum = xs.reduce((a, b) => a + b, 0);
  const mean = sum / n;
  const ss = xs.reduce((a, b) => a + (b - mean) ** 2, 0) + (n - xs.length) * mean * mean;
  const sd = Math.sqrt(ss / Math.max(1, n - 1));
  return { bb100: mean * 100, ci: (1.96 * sd * 100) / Math.sqrt(n), sum };
};
let all = [], soD = [], nsD = [], n = 0, differ = 0, bWins = 0, aWins = 0;
const perSeed = [];
const tagD = new Map();
let label = '';
for (let i = 0; i + 1 < files.length; i += 2) {
  const A = JSON.parse(fs.readFileSync(files[i], 'utf8'));
  const B = JSON.parse(fs.readFileSync(files[i + 1], 'utf8'));
  for (const k of ['hands', 'seed', 'stake', 'seats', 'buyIn']) if (JSON.stringify(A.meta[k]) !== JSON.stringify(B.meta[k])) throw new Error(`not a pair: ${k} differs (${files[i]} / ${files[i + 1]})`);
  if (JSON.stringify(A.meta.poolFilter) !== JSON.stringify(B.meta.poolFilter)) throw new Error('not a pair: pool filter differs');
  label = `${JSON.stringify(A.meta.cfg)}@${A.meta.engine}  vs  ${JSON.stringify(B.meta.cfg)}@${B.meta.engine}`;
  const ds = [];
  for (let j = 0; j < A.rows.length; j++) {
    const a = A.rows[j], b = B.rows[j];
    const d = b.r - a.r;
    ds.push(d);
    n++;
    if (a.a !== b.a || Math.abs(d) > 1e-9) differ++;
    if (d > 1e-9) bWins++; else if (d < -1e-9) aWins++;
    if (so(a) || so(b)) soD.push(d); else nsD.push(d);
    if (Math.abs(d) > 1e-9 || a.a !== b.a) {
      const tags = new Set([...a.t.map((t) => `A.${t}`), ...b.t.map((t) => `B.${t}`)]);
      for (const t of tags) { const x = tagD.get(t) ?? []; x.push(d); tagD.set(t, x); }
    }
  }
  all = all.concat(ds);
  const s = stat(ds);
  perSeed.push(`seed ${A.meta.seed}: ${s.bb100.toFixed(2)} ±${s.ci.toFixed(2)} (A ${A.stats.bb100.toFixed(1)}, B ${B.stats.bb100.toFixed(1)}; VPIP ${(A.stats.vpip * 100).toFixed(1)}→${(B.stats.vpip * 100).toFixed(1)}, PFR ${(A.stats.pfr * 100).toFixed(1)}→${(B.stats.pfr * 100).toFixed(1)}; SO ${A.stats.stackoffs.n}/${A.stats.stackoffs.won}→${B.stats.stackoffs.n}/${B.stats.stackoffs.won}; nonSO ${A.stats.nonStackoff.bb100.toFixed(1)}→${B.stats.nonStackoff.bb100.toFixed(1)})`);
}
const T = stat(all), S = stat(soD, n), N = stat(nsD, n);
console.log(label);
console.log(`  B − A = ${T.bb100.toFixed(2)} ±${T.ci.toFixed(2)} bb/100 over ${n} paired deals; ${differ} deals differ (B ahead ${bWins}, A ahead ${aWins}) ${Math.abs(T.bb100) > T.ci ? 'RESOLVED' : 'not resolved'}`);
console.log(`  split: stack-off-in-either-arm ${S.bb100.toFixed(2)} ±${S.ci.toFixed(2)} (${soD.length} deals) | neither stacked off ${N.bb100.toFixed(2)} ±${N.ci.toFixed(2)}`);
for (const p of perSeed) console.log('  ' + p);
if (verbose) {
  const rows = [...tagD.entries()].map(([t, xs]) => ({ t, n: xs.length, s: stat(xs, n) })).sort((x, y) => Math.abs(y.s.bb100) - Math.abs(x.s.bb100)).slice(0, 14);
  for (const r of rows) console.log(`    tag ${r.t.padEnd(18)} ${String(r.n).padStart(5)} differing deals  ${r.s.bb100.toFixed(2)} ±${r.s.ci.toFixed(2)} bb/100 of all deals`);
}
