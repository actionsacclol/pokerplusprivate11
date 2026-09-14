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
const line = (k, xs, w = 44) => { const b = bb100(xs); console.log(padE(k, w) + pad(b.n, 6) + pad(f1(xs.reduce((a, c) => a + c, 0)), 9) + pad(f1(b.rate), 8) + ' +-' + f1(b.ci).padStart(7)); };
console.log('THIN VALUE MISSED: HU, checked to hero, turn/river, hero equity band -> action (hand net)');
console.log(padE('cut', 44) + pad('hands', 6) + pad('netBB', 9) + pad('bb/100', 8) + pad('ci95', 9));
const m = new Map();
for (const h of H) for (const d of h.decisions ?? []) {
  if (d.street !== 'turn' && d.street !== 'river') continue;
  if (d.villains !== 1 || (d.toCallBB ?? 0) > 0 || !Number.isFinite(d.equity)) continue;
  const b = d.equity < 0.5 ? 'eq <50' : d.equity < 0.65 ? 'eq 50-65' : d.equity < 0.8 ? 'eq 65-80' : 'eq 80+';
  const act = ['BET', 'ALL-IN'].includes(d.action) ? 'BET' : d.action;
  const k = `${d.street} ${b} ${act}`;
  (m.get(k) ?? m.set(k, []).get(k)).push(h.r);
}
for (const [k, xs] of [...m].sort()) line(k, xs);
// per-decision value: how much did hero put in and what came back
console.log('\nSAME SPOTS, mean hand result per decision (not bb/100):');
for (const [k, xs] of [...m].sort()) if (xs.length >= 8) console.log(`   ${padE(k, 26)} n=${pad(xs.length, 4)} mean ${f1(xs.reduce((a, b2) => a + b2, 0) / xs.length)}bb/hand`);
