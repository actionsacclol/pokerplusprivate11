// What does hero actually bet? Sizing distribution on real hands, 1.6.0+1.7.0 default tuning.
import { loadAll, hands, bb100, f1, pad, padE } from '../../scripts/fleet-round/lib.mjs';
const DEF = '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1}';
const H = [];
for (const [dir, ver] of [['C:/Users/Krypt/Desktop/datapok', '1.6.0'], ['C:/Users/Krypt/Desktop/1.7data', '1.7.0']]) {
  const { sessions } = loadAll(dir);
  for (const s of sessions.values()) {
    if (s.start?.appVersion !== ver || JSON.stringify(s.start.tuning) !== DEF) continue;
    for (const h of hands(s)) H.push({ ...h, r: h.hand.resultBB ?? 0 });
  }
}
const q = (xs, p) => xs.length ? xs.slice().sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))] : NaN;
console.log('A. HERO POSTFLOP BET SIZE AS A FRACTION OF POT, BY STREET AND OPPONENT COUNT');
const m = new Map();
for (const h of H) for (const d of h.decisions ?? []) {
  if (d.street === 'preflop' || d.action !== 'BET' || !(d.potBB > 0) || !(d.sizeBB > 0)) continue;
  const k = `${d.street} ${d.villains === 1 ? 'HU' : 'multi'}`;
  (m.get(k) ?? m.set(k, []).get(k)).push(d.sizeBB / d.potBB);
}
for (const [k, xs] of [...m].sort()) console.log(`   ${padE(k, 14)} n=${pad(xs.length, 4)}  p25=${f1(q(xs, 0.25))}  median=${f1(q(xs, 0.5))}  p75=${f1(q(xs, 0.75))}  p90=${f1(q(xs, 0.9))}  share >0.7 pot=${f1(xs.filter((x) => x > 0.7).length / xs.length * 100)}%`);

console.log('\nB. HERO PREFLOP RAISE SIZE WHEN LIMPERS ARE IN THE POT (iso node)');
const iso = [];
for (const h of H) for (const d of h.decisions ?? []) {
  if (d.street !== 'preflop' || !['RAISE', 'ALL-IN'].includes(d.action) || d.facingPreflopRaise) continue;
  const limp = Math.max(0, Math.round((d.potBB ?? 0) - 1.5));
  if (limp >= 1) iso.push({ size: d.sizeBB, limp, r: h.r });
}
console.log(`   iso spots n=${iso.length}  size p25=${f1(q(iso.map((x) => x.size), 0.25))} median=${f1(q(iso.map((x) => x.size), 0.5))} p75=${f1(q(iso.map((x) => x.size), 0.75))}  share >5.5bb=${f1(iso.filter((x) => x.size > 5.5).length / iso.length * 100)}%`);
const byL = new Map();
for (const x of iso) { const k = Math.min(3, x.limp); (byL.get(k) ?? byL.set(k, []).get(k)).push(x); }
for (const [k, xs] of [...byL].sort((a, b) => a[0] - b[0])) {
  const b = bb100(xs.map((x) => x.r));
  console.log(`   ${k}${k === 3 ? '+' : ''} limper(s): n=${pad(xs.length, 4)} median raise ${f1(q(xs.map((x) => x.size), 0.5))}bb  result ${f1(b.rate)} +-${f1(b.ci)} bb/100`);
}
console.log('\nC. HERO OPENS WITH NO LIMPERS (RFI) FOR COMPARISON');
const rfi = [];
for (const h of H) for (const d of h.decisions ?? []) {
  if (d.street !== 'preflop' || !['RAISE', 'ALL-IN'].includes(d.action) || d.facingPreflopRaise) continue;
  if (Math.max(0, Math.round((d.potBB ?? 0) - 1.5)) === 0) rfi.push({ size: d.sizeBB, r: h.r });
}
const rb = bb100(rfi.map((x) => x.r));
console.log(`   RFI n=${rfi.length} median ${f1(q(rfi.map((x) => x.size), 0.5))}bb  result ${f1(rb.rate)} +-${f1(rb.ci)} bb/100`);
