import fs from 'node:fs';
const Hh = JSON.parse(fs.readFileSync('ops-hh-hands.json', 'utf8'));
let hands = Hh.filter(h => Math.abs(h.res) <= 400 && h.heroStack != null && h.heroStack < 400);
const imposs = hands.filter(h => h.res > (h.pot ?? 0) + 0.6); console.log('impossible wins (result > displayed pot):', imposs.length, 'sum', imposs.reduce((a, h) => a + h.res, 0).toFixed(0), 'bb; by stack<40:', imposs.filter(h => h.heroStack < 40).length);
hands = hands.filter(h => !(h.res > (h.pot ?? 0) + 0.6));
let seed = 99; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const rate = (l) => l.length ? 100 * l.reduce((a, h) => a + h.res, 0) / l.length : NaN;
function clusterCI(l, f) { const by = {}; for (const h of l) (by[h.sid] = by[h.sid] || []).push(h); const ids = Object.keys(by); const out = []; for (let b = 0; b < 1000; b++) { let s = []; for (let i = 0; i < ids.length; i++) s = s.concat(by[ids[Math.floor(rnd() * ids.length)]]); out.push(f(s)); } out.sort((a, b) => a - b); return [out[25], out[974]]; }
const show = (label, l) => { if (!l.length) return; const ci = clusterCI(l, rate); console.log(`  ${label.padEnd(34)} n=${String(l.length).padStart(5)} sess=${String(new Set(l.map(h => h.sid)).size).padStart(3)}  ${rate(l).toFixed(1).padStart(7)} bb/100  [${ci[0].toFixed(1)}, ${ci[1].toFixed(1)}]`); };
const diff = (label, a, b) => { const all = a.map(h => ({ ...h, g: 1 })).concat(b.map(h => ({ ...h, g: 0 }))); const f = (s) => rate(s.filter(h => h.g === 1)) - rate(s.filter(h => h.g === 0)); const ci = clusterCI(all, f); console.log(`  DIFF ${label}: ${(rate(a) - rate(b)).toFixed(1)}  [${ci[0].toFixed(1)}, ${ci[1].toFixed(1)}]`); };
show('all (impossible wins removed)', hands);
console.log('== depth, impossible wins removed');
for (const [lo, hi] of [[0, 40], [40, 80], [80, 120], [120, 400]]) show(`stack ${lo}-${hi}bb`, hands.filter(h => h.heroStack >= lo && h.heroStack < hi));
diff('120+ minus <120', hands.filter(h => h.heroStack >= 120), hands.filter(h => h.heroStack < 120));
diff('120+ minus 80-120', hands.filter(h => h.heroStack >= 120), hands.filter(h => h.heroStack >= 80 && h.heroStack < 120));
console.log('  0.01/0.02 only:'); const m = hands.filter(h => h.blinds === '0.01/0.02'); for (const [lo, hi] of [[0, 60], [60, 110], [110, 150], [150, 400]]) show(`  stack ${lo}-${hi}bb`, m.filter(h => h.heroStack >= lo && h.heroStack < hi));
console.log('  by version:'); for (const v of ['1.8.0', '2.5.0']) { const l = hands.filter(h => h.ver === v); show(`  ${v} <120`, l.filter(h => h.heroStack < 120)); show(`  ${v} 120+`, l.filter(h => h.heroStack >= 120)); }
// big-loss anatomy by depth
for (const [lo, hi] of [[0, 120], [120, 400]]) { const l = hands.filter(h => h.heroStack >= lo && h.heroStack < hi); const big = l.filter(h => Math.abs(h.res) >= 40); console.log(`  stack ${lo}-${hi}: |res|>=40bb hands ${big.length} (${(100 * big.length / l.length).toFixed(2)}%), net ${big.reduce((a, h) => a + h.res, 0).toFixed(0)}bb = ${(100 * big.reduce((a, h) => a + h.res, 0) / l.length).toFixed(1)} bb/100; rest ${(100 * l.filter(h => Math.abs(h.res) < 40).reduce((a, h) => a + h.res, 0) / l.length).toFixed(1)} bb/100; wins ${big.filter(h => h.res > 0).length} losses ${big.filter(h => h.res < 0).length}`); }
console.log('== rake at 0.01/0.02 (clean ledgers only): rake vs pot');
const rk = m.filter(h => h.clean && h.rake > 0 && h.pot > 0);
for (const [lo, hi] of [[0, 20], [20, 50], [50, 100], [100, 200], [200, 400], [400, 2000]]) { const l = rk.filter(h => h.pot >= lo && h.pot < hi); if (!l.length) continue; const r = l.map(h => h.rake).sort((a, b) => a - b); console.log(`  pot ${lo}-${hi}bb n=${l.length} median rake ${r[Math.floor(r.length / 2)]} max ${r[r.length - 1]} mean rake/pot ${(100 * l.reduce((a, h) => a + h.rake / h.pot, 0) / l.length).toFixed(1)}%`); }
const top = rk.map(h => h.rake).sort((a, b) => b - a).slice(0, 25); console.log('  top rakes (bb):', top.join(' '));
const rk2 = hands.filter(h => h.blinds === '0.05/0.1' && h.clean && h.rake > 0); console.log('  0.05/0.1 top rakes (bb):', rk2.map(h => h.rake).sort((a, b) => b - a).slice(0, 12).join(' '));
console.log('  hero rake on won pots, clean-ledger hands only, bb/100:', (100 * hands.filter(h => h.clean && h.heroWon).reduce((a, h) => a + h.rake, 0) / hands.filter(h => h.clean).length).toFixed(1), 'clean share', (100 * hands.filter(h => h.clean).length / hands.length).toFixed(0) + '%', '| share of hero-won pots that were raked', (100 * hands.filter(h => h.heroWon && h.rake > 0).length / hands.filter(h => h.heroWon).length).toFixed(0) + '%');
const hw = hands.filter(h => h.heroWon); console.log('  hero wins', (100 * hw.length / hands.length).toFixed(1) + '% of hands; of those no-flop (unraked):', (100 * hw.filter(h => !h.flop).length / hw.length).toFixed(0) + '%');
