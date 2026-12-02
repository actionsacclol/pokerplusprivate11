// Why does hero fold to 3-bets? Tabulate every facing-3-bet decision of the
// baseline hero by action and the engine's first reason line.
//   node strat-f3b.mjs <hands> <seed>
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const here = path.dirname(process.argv[1]);
const sim = await import(pathToFileURL(path.join(here, 'strat-build', 'base.mjs')).href);
const hands = Number(process.argv[2] ?? 12000), seed = Number(process.argv[3] ?? 3);
const p = sim.BUILT_IN_PROFILES.find((x) => x.id === 'aggressive');
const tuning = { openShift: p.openShift, valueGate: p.valueGate, betMargin: p.betMargin, villainTightness: p.villainTightness, isoBase: p.isoBase ?? sim.DEFAULT_ISO_BASE, blindDefence: 0, raiseSizeSense: 0, slowplay: 0, trapAwareness: 0, exploit: 0, fieldSense: 0 };
const res = sim.simulate({ hands, seats: 'pool', stake: '0.01/0.02', hero: { style: 'balanced', simIterations: 3000, tuning, rake: sim.NO_RAKE, reads: null }, buyInBB: 100, villainStacks: 'pool', seed });
const m = new Map(); let n = 0, opens = 0;
const add = (k, d, r) => { const x = m.get(k) ?? { n: 0, toCall: 0, eq: 0, res: 0, pot: 0 }; x.n++; x.toCall += d.toCallBB; x.eq += d.equity; x.res += r; x.pot += d.potBB; m.set(k, x); };
for (const h of res.hands) {
  const pf = h.trail.filter((d) => d.street === 'preflop');
  if (pf.some((d) => !d.facingPreflopRaise && d.action === 'RAISE')) opens++;
  const d = pf.find((x) => x.facingThreeBet);
  if (!d) continue;
  n++;
  add(`${d.action} | ${d.reason.replace(/[0-9.]+/g, '#').slice(0, 95)}`, d, h.result);
}
console.log(`${hands} hands seed ${seed}: ${opens} opens, ${n} faced a 3-bet (${(n / opens * 100).toFixed(1)}% of opens)`);
for (const [k, x] of [...m].sort((a, b) => b[1].n - a[1].n)) console.log(`${String(x.n).padStart(4)} (${(x.n / n * 100).toFixed(0).padStart(2)}%) toCall ${(x.toCall / x.n).toFixed(1)} pot ${(x.pot / x.n).toFixed(1)} eq ${(x.eq / x.n * 100).toFixed(0)}% net ${(x.res / hands * 100).toFixed(2)} bb/100  ${k}`);
