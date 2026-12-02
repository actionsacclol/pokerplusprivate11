import fs from 'node:fs';
const Hh = JSON.parse(fs.readFileSync('ops-hh-hands.json', 'utf8'));
const Sm = JSON.parse(fs.readFileSync('ops-hh-sess.json', 'utf8'));
// integrity: drop absurd results
const hands = Hh.filter(h => Math.abs(h.res) <= 400 && h.heroStack != null && h.heroStack < 400);
console.log('hands kept', hands.length, 'of', Hh.length, 'users', [...new Set(hands.map(h => h.user))], 'versions', JSON.stringify(hands.reduce((a, h) => (a[h.ver] = (a[h.ver] || 0) + 1, a), {})), 'blinds', JSON.stringify(hands.reduce((a, h) => (a[h.blinds] = (a[h.blinds] || 0) + 1, a), {})));
const sd = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
console.log('per-hand sd', sd(hands.map(h => h.res)).toFixed(2), 'overall bb/100', (100 * hands.reduce((a, h) => a + h.res, 0) / hands.length).toFixed(1));
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
function rate(l) { return l.length ? 100 * l.reduce((a, h) => a + h.res, 0) / l.length : NaN; }
function clusterCI(l, f) { // bootstrap over sessions for statistic f(list)
  const by = {}; for (const h of l) (by[h.sid] = by[h.sid] || []).push(h); const ids = Object.keys(by); const out = [];
  for (let b = 0; b < 1000; b++) { let s = []; for (let i = 0; i < ids.length; i++) s = s.concat(by[ids[Math.floor(rnd() * ids.length)]]); out.push(f(s)); }
  out.sort((a, b) => a - b); return [out[25], out[974]];
}
const show = (label, l) => { const ci = clusterCI(l, rate); console.log(`  ${label.padEnd(34)} n=${String(l.length).padStart(5)} sess=${String(new Set(l.map(h => h.sid)).size).padStart(3)}  ${rate(l).toFixed(1).padStart(7)} bb/100  CI95(session-boot) [${ci[0].toFixed(1)}, ${ci[1].toFixed(1)}]`); };
const diff = (label, a, b) => { const all = a.map(h => ({ ...h, g: 1 })).concat(b.map(h => ({ ...h, g: 0 }))); const f = (s) => rate(s.filter(h => h.g === 1)) - rate(s.filter(h => h.g === 0)); const ci = clusterCI(all, f); console.log(`  DIFF ${label}: ${(rate(a) - rate(b)).toFixed(1)}  CI95 [${ci[0].toFixed(1)}, ${ci[1].toFixed(1)}]`); };
console.log('\n== A. loose player known at the table at the deal (causal: villain VPIP>=40% over >=20 prior hands in this user\'s own history)');
const scored = hands.filter(h => h.nKnown >= 2);
show('all hands', hands); show('>=2 villains known', scored);
show('loose (VPIP>=40) present', scored.filter(h => h.nLoose >= 1)); show('no loose present', scored.filter(h => h.nLoose === 0)); diff('loose - none', scored.filter(h => h.nLoose >= 1), scored.filter(h => h.nLoose === 0));
show('passive fish present', scored.filter(h => h.nFish >= 1)); show('no passive fish', scored.filter(h => h.nFish === 0)); diff('fish - none', scored.filter(h => h.nFish >= 1), scored.filter(h => h.nFish === 0));
show('2+ loose', scored.filter(h => h.nLoose >= 2));
console.log('  share of scored hands with a loose player:', (100 * scored.filter(h => h.nLoose >= 1).length / scored.length).toFixed(1) + '%', ' with passive fish:', (100 * scored.filter(h => h.nFish >= 1).length / scored.length).toFixed(1) + '%', ' scored share of all:', (100 * scored.length / hands.length).toFixed(1) + '%');
console.log('\n== B. table average VPIP terciles (known villains)');
const sv = [...scored].sort((a, b) => a.avgVpip - b.avgVpip); const t1 = sv[Math.floor(sv.length / 3)].avgVpip, t2 = sv[Math.floor(2 * sv.length / 3)].avgVpip;
show(`tight  avgVPIP < ${(100 * t1).toFixed(0)}%`, scored.filter(h => h.avgVpip < t1)); show(`middle`, scored.filter(h => h.avgVpip >= t1 && h.avgVpip < t2)); show(`loose  avgVPIP >= ${(100 * t2).toFixed(0)}%`, scored.filter(h => h.avgVpip >= t2)); diff('loose tercile - tight tercile', scored.filter(h => h.avgVpip >= t2), scored.filter(h => h.avgVpip < t1));
console.log('\n== C. by players dealt in');
for (const [lo, hi, lab] of [[2, 2, 'heads-up (2)'], [3, 4, '3-4'], [5, 6, '5-6'], [7, 9, '7-9']]) { const l = hands.filter(h => h.dealt >= lo && h.dealt <= hi); if (!l.length) continue; show(`dealt ${lab}`, l); const won = l.filter(h => h.heroWon && h.rake != null); const rk = 100 * won.reduce((a, h) => a + h.rake, 0) / l.length; const flopSeen = l.filter(h => h.flop).length / l.length; const tableRake = 100 * l.filter(h => h.rake != null).reduce((a, h) => a + h.rake, 0) / l.filter(h => h.rake != null).length; console.log(`      rake on pots hero won ${rk.toFixed(1)} bb/100 | table rake ${tableRake.toFixed(0)} bb/100 -> per seat ${(tableRake / ((lo + hi) / 2)).toFixed(1)} | hand reached flop ${(100 * flopSeen).toFixed(0)}% | hero won ${(100 * l.filter(h => h.heroWon).length / l.length).toFixed(1)}% | rake null ${(100 * l.filter(h => h.rake == null).length / l.length).toFixed(0)}% | sd ${sd(l.map(h => h.res)).toFixed(1)}`); }
console.log('\n== D. by stake'); for (const b of [...new Set(hands.map(h => h.blinds))]) { const l = hands.filter(h => h.blinds === b); if (l.length < 100) continue; show(`blinds ${b}`, l); const rk = 100 * l.filter(h => h.heroWon && h.rake != null).reduce((a, h) => a + h.rake, 0) / l.length; const raked = l.filter(h => h.rake > 0); console.log(`      rake on pots hero won ${rk.toFixed(1)} bb/100; mean rake when raked ${(raked.reduce((a, h) => a + h.rake, 0) / raked.length).toFixed(2)}bb; max rake ${Math.max(...raked.map(h => h.rake)).toFixed(1)}bb; p99 ${[...raked.map(h => h.rake)].sort((a, b) => a - b)[Math.floor(raked.length * .99)]}`); }
console.log('\n== E. by hero start-of-hand stack'); for (const [lo, hi] of [[0, 40], [40, 80], [80, 120], [120, 400]]) show(`stack ${lo}-${hi}bb`, hands.filter(h => h.heroStack >= lo && h.heroStack < hi));
console.log('\n== F. leave-rule replay: from hand N on, stay only while a loose player is known present');
for (const N of [15, 30]) { const elig = scored.filter(h => h.n > N); const stay = elig.filter(h => h.nLoose >= 1), leave = elig.filter(h => h.nLoose === 0); show(`N=${N} stay (loose present)`, stay); show(`N=${N} would-leave (none)`, leave); diff(`stay-leave N=${N}`, stay, leave); console.log(`    volume cut ${(100 * leave.length / elig.length).toFixed(0)}%`); }
console.log('\n== G. roster churn and table death');
let pairs = 0, gone = 0, looseStay = 0, looseN = 0; const endDealt = [], meanDealt = [];
for (const s of Sm) { const r = s.roster; if (r.length >= 5) { endDealt.push(Math.min(...s.lastDealt)); meanDealt.push(s.meanDealt); } for (let i = 20; i + 40 < r.length; i += 40) { const a = new Set(r[i].names), b = new Set(r[i + 40].names); for (const n of a) { pairs++; if (!b.has(n)) gone++; } } }
console.log(`  named villains present at hand k that are gone 40 hands later: ${(100 * gone / pairs).toFixed(1)}% (n=${pairs})`);
const hist = {}; for (const d of endDealt) hist[d] = (hist[d] || 0) + 1; console.log('  players dealt in (min of last 3 deals) when the session ended:', JSON.stringify(hist), ' vs session mean dealt', (meanDealt.reduce((a, b) => a + b, 0) / meanDealt.length).toFixed(1));
const byMsg = {}; for (const s of Sm) { if (s.roster.length < 5) continue; const k = (s.msg || 'none').slice(0, 34); (byMsg[k] = byMsg[k] || []).push(Math.min(...s.lastDealt)); } for (const [k, v] of Object.entries(byMsg).sort((a, b) => b[1].length - a[1].length)) console.log(`    ${k.padEnd(36)} n=${String(v.length).padStart(3)} mean dealt at end ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)}  ended <=2 dealt: ${v.filter(x => x <= 2).length}`);
