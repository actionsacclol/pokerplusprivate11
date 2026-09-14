// Pool the paired per-deal deltas across seeds (and optionally stakes/seat counts).
import fs from 'node:fs'; import path from 'node:path';
const dir = process.argv[2];
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
const runs = files.map((f) => ({ f, o: JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }));
const stat = (xs) => { const n = xs.length, m = xs.reduce((a, b) => a + b, 0) / n; const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)); return { n, bb100: m * 100, ci: 1.96 * sd * 100 / Math.sqrt(n) }; };
const groups = new Map();
for (const { o } of runs) {
  for (const key of [`${o.stake} ${o.seats}-max`, `ALL ${o.stake}`, 'ALL']) {
    const g = groups.get(key) ?? { base: [], d: new Map(), ms: 0 };
    g.base.push(...o.results.balanced); g.ms += o.ms;
    for (const n of Object.keys(o.results)) {
      if (n === 'balanced') continue;
      const arr = g.d.get(n) ?? []; arr.push(...o.results[n].map((v, i) => v - o.results.balanced[i])); g.d.set(n, arr);
    }
    groups.set(key, g);
  }
}
for (const [k, g] of groups) {
  const b = stat(g.base);
  console.log(`\n${k}  (${b.n} deals, ${(g.ms / 1000 / 60).toFixed(1)} min cpu)   balanced ${b.bb100.toFixed(1)} ±${b.ci.toFixed(1)} bb/100`);
  const rows = [...g.d].map(([n, xs]) => [n, stat(xs)]).sort((a, z) => z[1].bb100 - a[1].bb100);
  for (const [n, s] of rows) {
    const sig = Math.abs(s.bb100) > s.ci ? (s.bb100 > 0 ? '  **' : '  --') : '';
    console.log(`   ${n.padEnd(14)} ${s.bb100.toFixed(1).padStart(7)} ±${s.ci.toFixed(1).padStart(5)}${sig}`);
  }
}
