// One row per variant against a baseline: the raw paired delta, the same delta
// with stack-offs repriced to what the FIELD pays for them, and the delta on
// deals where neither arm stacked off.
//
// Why: the simulator's hero wins ~78% of its stack-offs for ~+23bb each. The
// fleet measured 85 stack-offs for +1,473bb on 1.6.0 (+17.3bb each, 61 won) and
// 186 for +1,117bb on 1.7.0 (+6.0bb each; research/simulator.md puts that
// round's stack-off win rate at 58%) — pooled +9.6bb each (memory:
// fleet-2026-08-21, fleet-2026-09-01). Any change that gets more
// stacks in is therefore paid ~2.4x too much here.
//
// The haircut: on every deal where an arm stacked off AND won, replace the
// result r by its expectation if a fraction (1 − f) of those wins had instead
// lost everything the arm committed:  r' = f·r − (1 − f)·committed.  f is
// solved PER SEED ON THE BASELINE ARM so the baseline's mean result per
// stack-off equals the field figure P, and the same f is applied to both arms.
// Crude and strategy-independent — it prices an extra stack-off at the field's
// rate, nothing more — so it is reported beside the raw number, never instead.
//
//   node strat-table.mjs <seeds e.g. 3,11> <hands> <baseName> <variant> [variant...]
import fs from 'node:fs';
import path from 'node:path';
const [seedsArg, hands, baseName, ...variants] = process.argv.slice(2);
const dir = path.join(path.dirname(process.argv[1]), 'strat-out');
const seeds = seedsArg.split(',');
const load = (name, seed) => { const f = path.join(dir, `${name}-s${seed}-n${hands}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
const so = (h) => h.s > 1 && h.c / h.s >= 0.4 && h.c >= 10;
const TARGETS = [17.3, 9.6, 6.0]; // bb per stack-off: 1.6.0 round, pooled, 1.7.0 round
const stat = (xs) => { const n = xs.length; const m = xs.reduce((a, b) => a + b, 0) / n; const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)); return { m: m * 100, ci: (196 * sd) / Math.sqrt(n) }; };
const f2 = (s) => `${s.m >= 0 ? '+' : ''}${s.m.toFixed(1)} ±${s.ci.toFixed(1)}`;
const sign = (s) => (Math.abs(s.m) > s.ci ? (s.m > 0 ? 'POS' : 'NEG') : '~0');
const solveF = (A, P) => {
  const aso = A.rows.filter(so);
  const n = aso.length;
  const L = aso.filter((h) => h.r <= 0).reduce((a, h) => a + h.r, 0) / n;
  const W = aso.filter((h) => h.r > 0).reduce((a, h) => a + h.r, 0) / n;
  const C = aso.filter((h) => h.r > 0).reduce((a, h) => a + h.c, 0) / n;
  return Math.max(0, Math.min(1, (P - L + C) / (W + C)));
};
console.log(`baseline "${baseName}", ${hands} deals per seed, seeds ${seeds.join('+')} — B − A, bb/100, 95% paired CI`);
for (const seed of seeds) {
  const A = load(baseName, seed);
  if (!A) continue;
  const aso = A.rows.filter(so);
  const w = aso.filter((h) => h.r > 0).length / aso.length;
  const each = aso.reduce((a, h) => a + h.r, 0) / aso.length;
  const parts = TARGETS.map((P) => { const f = solveF(A, P); const tot = (A.rows.reduce((a, h) => a + (so(h) && h.r > 0 ? f * h.r - (1 - f) * h.c : h.r), 0) / A.rows.length) * 100; return `P=${P}: f=${f.toFixed(2)} (≈${(w * f * 100).toFixed(0)}% won) → baseline ${tot.toFixed(1)} bb/100`; });
  console.log(`  seed ${seed}: raw ${A.stats.bb100.toFixed(1)} bb/100; ${aso.length} stack-offs (${((aso.length / A.rows.length) * 100).toFixed(1)}% of hands), won ${(w * 100).toFixed(0)}%, ${each.toFixed(1)}bb each | ${parts.join(' | ')}`);
}
console.log(['variant', 'deals', 'raw', ...TARGETS.map((P) => `SO@${P}bb`), 'no-SO deals', 'differ', 'SO n A→B', 'signs raw/hi/mid/lo/noSO'].join(' | '));
for (const v of variants) {
  const raw = [], ns = [], hc = TARGETS.map(() => []);
  let differ = 0, soA = 0, soB = 0;
  const used = [];
  for (const seed of seeds) {
    const A = load(baseName, seed), B = load(v, seed);
    if (!A || !B) continue;
    used.push(seed);
    const fs_ = TARGETS.map((P) => solveF(A, P));
    for (let i = 0; i < A.rows.length; i++) {
      const a = A.rows[i], b = B.rows[i];
      const d = b.r - a.r;
      raw.push(d);
      ns.push(so(a) || so(b) ? 0 : d);
      fs_.forEach((f, k) => { const adj = (h) => (so(h) && h.r > 0 ? f * h.r - (1 - f) * h.c : h.r); hc[k].push(adj(b) - adj(a)); });
      if (a.a !== b.a || Math.abs(d) > 1e-9) differ++;
      if (so(a)) soA++;
      if (so(b)) soB++;
    }
  }
  if (!raw.length) { console.log(`${v} | (no data)`); continue; }
  const R = stat(raw), N = stat(ns), H = hc.map(stat);
  console.log([v, `${raw.length} (s${used.join('+')})`, f2(R), ...H.map(f2), f2(N), differ, `${soA}→${soB}`, [R, ...H, N].map(sign).join('/')].join(' | '));
}
