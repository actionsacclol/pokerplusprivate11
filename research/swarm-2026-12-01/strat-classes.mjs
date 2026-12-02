// Class and tag ledger for one strat-run output: where the bb/100 sits.
import fs from 'node:fs';
const A = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const n = A.rows.length;
const so = (h) => h.s > 1 && h.c / h.s >= 0.4 && h.c >= 10;
const agg = (key) => {
  const m = new Map();
  for (const h of A.rows) for (const k of key(h)) { const x = m.get(k) ?? { n: 0, net: 0, sq: 0 }; x.n++; x.net += h.r; x.sq += h.r * h.r; m.set(k, x); }
  return [...m.entries()].sort((a, b) => a[1].net - b[1].net);
};
const line = ([k, x]) => `  ${String(k).padEnd(44)} ${String(x.n).padStart(6)} hands ${(x.n / n * 100).toFixed(1).padStart(5)}%  net ${x.net.toFixed(0).padStart(7)}bb  ${(x.net / n * 100).toFixed(2).padStart(7)} bb/100 of all  (${(x.net / x.n * 100).toFixed(0)} per 100 own)`;
console.log(`${process.argv[2]}: ${n} hands, ${A.stats.bb100.toFixed(1)} bb/100`);
console.log(' by class (stack-offs separated):');
for (const e of agg((h) => [so(h) ? 'STACK-OFF' : h.k])) console.log(line(e));
console.log(' by preflop tag (a hand can carry several):');
for (const e of agg((h) => (h.t.length ? [...new Set(h.t)] : ['(no vpip tag)']))) console.log(line(e));
console.log(' non-stack-off hands that saw a flop, by villains on the flop:');
for (const e of agg((h) => (!so(h) && h.v > 0 ? [`flop vs ${Math.min(h.v, 4)}${h.v >= 4 ? '+' : ''}`] : []))) console.log(line(e));
