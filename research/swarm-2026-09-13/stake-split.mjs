import { loadAll, hands, bb100, f1, pad, padE } from '../../scripts/fleet-round/lib.mjs';
const DEF = '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1}';
const H = [];
for (const [dir, ver] of [['C:/Users/Krypt/Desktop/datapok', '1.6.0'], ['C:/Users/Krypt/Desktop/1.7data', '1.7.0']]) {
  const { sessions } = loadAll(dir);
  for (const s of sessions.values()) {
    if (s.start?.appVersion !== ver || JSON.stringify(s.start.tuning) !== DEF) continue;
    const stake = s.start.blinds ?? s.start.stake ?? '?';
    for (const h of hands(s)) H.push({ ...h, stake, r: h.hand.resultBB ?? 0 });
  }
}
const line = (k, xs, w = 46) => { const b = bb100(xs); console.log(padE(k, w) + pad(b.n, 6) + pad(f1(xs.reduce((a, c) => a + c, 0)), 9) + pad(f1(b.rate), 8) + ' +-' + f1(b.ci).padStart(7)); };
console.log(padE('cut', 46) + pad('hands', 6) + pad('netBB', 9) + pad('bb/100', 8) + pad('ci95', 9));
const st = new Map();
for (const h of H) (st.get(h.stake) ?? st.set(h.stake, []).get(h.stake)).push(h.r);
for (const [k, xs] of [...st].sort((a, b) => b[1].length - a[1].length)) if (xs.length > 200) line(`stake ${k}`, xs);
// class x stake for the big stakes
const cls = (h) => {
  const d = h.decisions ?? []; if (!d.length) return 'none';
  const post = d.filter((x) => x.street !== 'preflop');
  const pfAggr = d.some((x) => x.street === 'preflop' && ['RAISE', 'ALL-IN'].includes(x.action));
  const vpip = d.some((x) => x.street === 'preflop' && !['FOLD', 'CHECK'].includes(x.action));
  if (!post.length) return vpip ? (pfAggr ? 'pf: raised' : 'pf: called') : 'pf: folded/walk';
  const agg = post.some((x) => ['BET', 'RAISE', 'ALL-IN'].includes(x.action));
  const folded = d.at(-1).action === 'FOLD';
  return `${pfAggr ? 'PFR' : 'caller'}: ${agg ? 'aggressed' : 'passive'}, ${folded ? 'folded' : 'to the end'}`;
};
for (const target of ['0.01/0.02', '0.05/0.1', '0.1/0.2']) {
  const sub = H.filter((h) => h.stake === target);
  if (sub.length < 300) continue;
  console.log(`\n--- ${target} (${sub.length} hands, ${f1(sub.reduce((a, h) => a + h.r, 0))}bb) ---`);
  const m = new Map(); for (const h of sub) (m.get(cls(h)) ?? m.set(cls(h), []).get(cls(h))).push(h.r);
  for (const [k, xs] of [...m].sort((a, b) => a[1].reduce((p, q) => p + q, 0) - b[1].reduce((p, q) => p + q, 0))) line('  ' + k, xs);
  const flop = sub.filter((h) => (h.decisions ?? []).some((x) => x.street !== 'preflop'));
  console.log(`   saw-flop rate ${f1(flop.length / sub.length * 100)}%  mean live opponents at first decision ${f1(sub.map((h) => h.decisions?.[0]?.villains ?? 0).reduce((a, b) => a + b, 0) / sub.length)}`);
  const vs = sub.map((h) => h.decisions?.find((x) => x.street === 'flop')?.villains).filter(Number.isFinite);
  console.log(`   mean opponents on hero's flop ${f1(vs.reduce((a, b) => a + b, 0) / Math.max(1, vs.length))} (n=${vs.length})`);
}
