// Scratch 5: how often does hero get a steal spot, who is in the blinds, and
// what does the 85%-vs-51% fold gap buy? Also hero's own open frequency there.
import fs from 'node:fs';
const H = JSON.parse(fs.readFileSync(new URL('./ts-hh.json', import.meta.url), 'utf8')).sort((a, b) => a.at - b.at);
const PH = /^Player \d+$/;

// rebuild villain vpip/pfr (same as op-exploit)
const V = new Map();
const get = (n) => { let e = V.get(n); if (!e) V.set(n, (e = { hands: 0, vpip: 0, pfr: 0 })); return e; };
for (const h of H) {
  const pre = h.acts.filter((a) => a[0] === 'preflop');
  const entered = new Set(), raised = new Set();
  for (const a of pre) { if (a[2] === 'POST') continue; if (a[2] === 'CALL') entered.add(a[1]); if (['RAISE', 'BET', 'ALL-IN'].includes(a[2])) { entered.add(a[1]); raised.add(a[1]); } }
  for (const s of h.seats) { if (s.hero || !s.name || PH.test(s.name)) continue; const e = get(s.name); e.hands++; if (entered.has(s.seat)) e.vpip++; if (raised.has(s.seat)) e.pfr++; }
}
function labelOf(n) { const s = V.get(n); if (!s || s.hands < 15) return 'unknown'; const v = s.vpip / s.hands, p = s.pfr / s.hands, q = v - p; if (v > 0.45) return q > 0.3 ? 'station' : 'aggro'; if (v > 0.28) return q > 0.18 ? 'station' : 'aggro'; if (v > 0.16) return 'tight'; return 'tight'; }

let spots = 0, opened = 0, comp = {}, heroHands = 0;
const heroByComp = {};
for (const h of H) {
  const hero = h.seats.find((s) => s.hero); if (!hero) continue;
  heroHands++;
  if (!['CO', 'BTN', 'SB'].includes(hero.pos)) continue;
  const pre = h.acts.filter((a) => a[0] === 'preflop');
  // folded to hero: no voluntary action before hero's first act
  const hi = pre.findIndex((a) => a[1] === hero.seat && a[2] !== 'POST');
  if (hi < 0) continue;
  const before = pre.slice(0, hi).filter((a) => a[2] !== 'POST' && a[2] !== 'FOLD');
  if (before.length) continue;
  spots++;
  const act = pre[hi][2];
  const didOpen = ['RAISE', 'BET', 'ALL-IN'].includes(act);
  if (didOpen) opened++;
  const blinds = h.seats.filter((s) => (s.pos === 'SB' || s.pos === 'BB') && !s.hero && s.name && !PH.test(s.name));
  const labs = blinds.map((b) => labelOf(b.name));
  const key = labs.every((l) => l === 'tight') && labs.length ? 'all tight' : labs.some((l) => l === 'station' || l === 'aggro') ? 'any loose' : 'mixed/unknown';
  comp[key] = (comp[key] ?? 0) + 1;
  const e = (heroByComp[key] ??= { n: 0, open: 0 });
  e.n++; if (didOpen) e.open++;
}
console.log('hero hands', heroHands, ' CO/BTN/SB folded-to-hero spots', spots, `(${((spots / heroHands) * 100).toFixed(0)}% of hero hands)`, ' hero opened', opened, `(${((opened / spots) * 100).toFixed(0)}%)`);
console.log('blind composition of those spots:', comp);
for (const [k, e] of Object.entries(heroByComp)) console.log('  ', k.padEnd(16), 'n', e.n, ' hero open rate', ((e.open / e.n) * 100).toFixed(0) + '%');

// EV model for widening
const ev = (f, extraBB = 1.5, lossWhenCalled = 0.5) => (f * f) * extraBB - (1 - f * f) * lossWhenCalled;
for (const f of [0.85, 0.68, 0.51]) console.log(`both blinds fold at ${(f * 100).toFixed(0)}% → P(both fold) ${((f * f) * 100).toFixed(0)}%, EV of a marginal added open ≈ ${ev(f).toFixed(2)} bb`);
