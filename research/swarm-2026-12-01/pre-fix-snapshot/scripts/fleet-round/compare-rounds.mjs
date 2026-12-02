// Same method on both rounds: 1.6.0 (Desktop/datapok) vs 1.7.0 (Desktop/1.7data).
import { loadAll, hands, bb100, f1, pad, padE } from './lib.mjs';
const DEF = '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1}';
const put = (d) => (['RAISE', 'BET', 'ALL-IN'].includes(d.action) ? d.sizeBB : d.action === 'CALL' ? d.toCallBB : 0) ?? 0;
function build(dir, version) {
  const { sessions } = loadAll(dir);
  const cohort = [...sessions.values()].filter((s) => s.start?.appVersion === version && hands(s).length > 0 && JSON.stringify(s.start.tuning) === DEF && !s.start.useOpponentReads && !(s.start.bluff?.enabled));
  const H = cohort.flatMap((s) => hands(s).map((h) => ({ ...h, user: s.user.replace('folder:', ''), r: h.hand.resultBB ?? 0, blinds: s.start.blinds })));
  for (const h of H) {
    let fromDec = 0; for (const d of h.decisions) fromDec = Math.max(fromDec, (d.committedBB ?? 0) + put(d));
    h.committed = Math.max(h.hand.heroCommittedBB ?? 0, -h.r, fromDec);
    h.startStack = (h.hand.stackBB ?? 0) - h.r;
    h.stackoff = h.startStack > 1 && h.committed / h.startStack >= 0.4 && h.committed >= 10;
  }
  return { cohort, H };
}
const A = build(process.env.PREV_DIR ?? 'C:/Users/Krypt/Desktop/datapok', process.env.PREV_VERSION ?? '1.6.0');
const B = build(process.env.ROUND_DIR ?? 'C:/Users/Krypt/Desktop/1.7data', process.env.ROUND_VERSION ?? '1.7.0');
const classify = (h) => {
  const d = h.decisions; if (!d.length) return 'no acted decision';
  const pf = d.filter((x) => x.street === 'preflop'), post = d.filter((x) => x.street !== 'preflop');
  const pfVpip = pf.some((x) => !['FOLD', 'CHECK'].includes(x.action));
  const pfAggr = pf.some((x) => ['RAISE', 'ALL-IN'].includes(x.action));
  if (!post.length) {
    if (!pfVpip) return 'pf: fold only / BB check';
    if (d[d.length - 1].action === 'FOLD') return pfAggr ? 'pf: raised then folded' : 'pf: called then folded';
    return pfAggr ? 'pf: raised, took it down' : 'pf: called, no postflop decision';
  }
  const postAggr = post.some((x) => ['RAISE', 'BET', 'ALL-IN'].includes(x.action));
  const last = d[d.length - 1];
  const who = pfAggr ? 'PFR' : 'caller';
  if (!postAggr) return last.action === 'FOLD' ? `${who}: postflop passive, folded` : `${who}: postflop passive, not folded`;
  return last.action === 'FOLD' ? `${who}: postflop aggressed then folded` : `${who}: postflop aggressed, not folded`;
};
const stat = (xs) => { const b = bb100(xs); return { n: b.n, net: xs.reduce((a, c) => a + c, 0), rate: b.rate, ci: b.ci }; };
const cell = (s) => `${pad(s.n, 5)} ${pad(f1(s.net), 8)} ${pad(f1(s.rate), 7)} ±${f1(s.ci).padStart(5)}`;
const row = (label, fa, fb) => console.log(padE(label, 44) + cell(stat(A.H.filter(fa).map((h) => h.r))) + '   |' + cell(stat(B.H.filter(fb ?? fa).map((h) => h.r))));
console.log(padE('', 44) + padE('   1.6.0 (08-21 round)', 32) + '   |' + '   1.7.0 (09-01 round)');
console.log(padE('cut', 44) + pad('hands', 5) + pad('netBB', 9) + pad('bb/100', 8) + pad('ci95', 7) + '   |' + pad('hands', 5) + pad('netBB', 9) + pad('bb/100', 8) + pad('ci95', 7));
row('ALL (default tuning, reads off, bluff off)', () => true);
row('stack-offs (>=40% of start stack, >=10bb)', (h) => h.stackoff);
row('non-stack-off', (h) => !h.stackoff);
const classes = [...new Set([...A.H, ...B.H].map(classify))].sort((a, b) => stat(B.H.filter((h) => classify(h) === a).map((h) => h.r)).net - stat(B.H.filter((h) => classify(h) === b).map((h) => h.r)).net);
console.log('--- non-stack-off by class ---');
for (const c of classes) row('  ' + c, (h) => !h.stackoff && classify(h) === c);
console.log('--- stakes ---');
for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2']) row('  ' + st, (h) => h.blinds === st);
console.log('--- users ---');
for (const u of [...new Set([...A.H, ...B.H].map((h) => h.user))]) row('  ' + u, (h) => h.user === u);
console.log('--- give-up / aggression ---');
const giveUp = (h) => h.decisions.some((d) => d.street !== 'preflop') && !h.decisions.some((d) => d.street !== 'preflop' && ['BET', 'RAISE', 'CALL', 'ALL-IN'].includes(d.action));
row('  saw flop, never put a chip in', giveUp);
row('  heroWasAggressor=true', (h) => h.hand.heroWasAggressor);
row('  heroWasAggressor=false', (h) => !h.hand.heroWasAggressor);
for (const [name, X] of [['1.6.0', A], ['1.7.0', B]]) {
  const mix = {}; let n = 0;
  for (const h of X.H) for (const d of h.decisions) if (d.street !== 'preflop') { n++; mix[d.action] = (mix[d.action] || 0) + 1; }
  const st = X.H.map((h) => h.startStack).filter((x) => x > 0).sort((a, b) => a - b);
  const vpip = X.H.filter((h) => h.decisions.some((d) => d.street === 'preflop' && !['FOLD', 'CHECK'].includes(d.action))).length;
  const pfr = X.H.filter((h) => h.decisions.some((d) => d.street === 'preflop' && ['RAISE', 'ALL-IN'].includes(d.action))).length;
  console.log(`${name}: postflop mix ` + Object.entries(mix).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${((v / n) * 100).toFixed(0)}%`).join(' ') + ` | start stack p50=${st[Math.floor(st.length / 2)]} | VPIP ${((vpip / X.H.length) * 100).toFixed(1)}% PFR ${((pfr / X.H.length) * 100).toFixed(1)}% | showdowns ${X.cohort.reduce((a, s) => a + s.events.filter((e) => e.kind === 'observation' && e.what === 'showdown').length, 0)} | users ${[...new Set(X.H.map((h) => h.user))].join(',')}`);
}
console.log('--- fold-equity calibration, HU flop/turn bets by predicted band (pred -> realised, n) ---');
for (const [name, X] of [['1.6.0', A], ['1.7.0', B]]) {
  const m = new Map();
  for (const h of X.H) h.decisions.forEach((x, i) => {
    if (x.street === 'preflop' || x.street === 'river' || !['BET', 'RAISE'].includes(x.action) || !x.model || x.villains !== 1) return;
    const fe = x.model.foldEquity; if (fe == null) return;
    const band = fe < 0.4 ? '<40' : fe < 0.6 ? '40-60' : '60+';
    const k = `${x.street} ${band}`; const g = m.get(k) ?? { n: 0, f: 0, p: 0 }; g.n++; g.f += i === h.decisions.length - 1 && h.r > 0 ? 1 : 0; g.p += fe; m.set(k, g);
  });
  console.log(`${name}: ` + [...m].sort().map(([k, g]) => `${k}: ${f1((g.p / g.n) * 100)}->${f1((g.f / g.n) * 100)} (${g.n})`).join(' | '));
}
console.log('--- bet economics by eqCalled band (flop+turn bets, HU): n, realised fold%, hand net bb, mean bb ---');
for (const [name, X] of [['1.6.0', A], ['1.7.0', B]]) {
  const m = new Map();
  for (const h of X.H) h.decisions.forEach((x, i) => {
    if (x.street === 'preflop' || x.street === 'river' || !['BET', 'RAISE'].includes(x.action) || !x.model || x.villains !== 1) return;
    const e = x.model.eqCalled; if (e == null) return;
    const band = e < 0.3 ? 'air <30' : e < 0.45 ? 'weak 30-45' : e < 0.6 ? 'mid 45-60' : 'value 60+';
    const g = m.get(band) ?? { n: 0, f: 0, net: 0 }; g.n++; g.f += i === h.decisions.length - 1 && h.r > 0 ? 1 : 0; g.net += h.r; m.set(band, g);
  });
  console.log(`${name}: ` + [...m].sort().map(([k, g]) => `${k}: n=${g.n} fold=${f1((g.f / g.n) * 100)}% net=${f1(g.net)} (${f1(g.net / g.n)}/hand)`).join(' | '));
}
