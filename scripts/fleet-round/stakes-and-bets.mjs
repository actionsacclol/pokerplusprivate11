import { loadAll, hands, bb100, f1, pad, padE } from './lib.mjs';
const DEF = '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1}';
const put = (d) => (['RAISE', 'BET', 'ALL-IN'].includes(d.action) ? d.sizeBB : d.action === 'CALL' ? d.toCallBB : 0) ?? 0;
function build(dir, version, round) {
  const { sessions } = loadAll(dir);
  const cohort = [...sessions.values()].filter((s) => s.start?.appVersion === version && hands(s).length > 0 && JSON.stringify(s.start.tuning) === DEF && !s.start.useOpponentReads && !(s.start.bluff?.enabled));
  const H = cohort.flatMap((s) => hands(s).map((h) => ({ ...h, round, user: s.user.replace('folder:', ''), r: h.hand.resultBB ?? 0, blinds: s.start.blinds })));
  for (const h of H) {
    let fromDec = 0; for (const d of h.decisions) fromDec = Math.max(fromDec, (d.committedBB ?? 0) + put(d));
    h.committed = Math.max(h.hand.heroCommittedBB ?? 0, -h.r, fromDec);
    h.startStack = (h.hand.stackBB ?? 0) - h.r;
    h.stackoff = h.startStack > 1 && h.committed / h.startStack >= 0.4 && h.committed >= 10;
  }
  return H;
}
const ALL = [...build(process.env.PREV_DIR ?? 'C:/Users/Krypt/Desktop/datapok', process.env.PREV_VERSION ?? '1.6.0', '1.6.0'), ...build(process.env.ROUND_DIR ?? 'C:/Users/Krypt/Desktop/1.7data', process.env.ROUND_VERSION ?? '1.7.0', '1.7.0')];
const stat = (xs) => { const b = bb100(xs); return `n=${pad(b.n, 5)} net=${pad(f1(xs.reduce((a, c) => a + c, 0)), 8)} ${pad(f1(b.rate), 7)} ±${f1(b.ci).padStart(5)}`; };

console.log('1. STAKE, pooled across both rounds (default tuning, reads off)');
for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2']) console.log(`   ${padE(st, 10)} ${stat(ALL.filter((h) => h.blinds === st).map((h) => h.r))}`);
console.log('   within-user: nonamesign2 (both rounds) by stake');
for (const st of ['0.01/0.02', '0.05/0.1']) console.log(`     ${padE(st, 10)} ${stat(ALL.filter((h) => h.user === 'nonamesign2' && h.blinds === st).map((h) => h.r))}`);
console.log('   within-user: every user with >150 hands at two stakes');
for (const u of [...new Set(ALL.map((h) => h.user))]) {
  const sts = [...new Set(ALL.filter((h) => h.user === u).map((h) => h.blinds))].filter((st) => ALL.filter((h) => h.user === u && h.blinds === st).length > 150);
  if (sts.length < 2) continue;
  console.log(`     ${u}: ` + sts.map((st) => `${st} ${stat(ALL.filter((h) => h.user === u && h.blinds === st).map((h) => h.r))}`).join('  |  '));
}
console.log('\n2. START STACK (pooled), all hands and stack-offs');
for (const [lo, hi] of [[0, 30], [30, 60], [60, 100], [100, 1e9]]) {
  const xs = ALL.filter((h) => h.startStack >= lo && h.startStack < hi);
  console.log(`   ${padE(`${lo}-${hi === 1e9 ? '' : hi}bb`, 10)} all ${stat(xs.map((h) => h.r))}   | stack-offs ${stat(xs.filter((h) => h.stackoff).map((h) => h.r))}   | rounds ${['1.6.0', '1.7.0'].map((r) => `${r}:${xs.filter((h) => h.round === r).length}`).join(' ')}`);
}
console.log('\n3. AGGRESSOR HANDS (hand.heroWasAggressor) decomposed by round');
for (const r of ['1.6.0', '1.7.0']) {
  const A = ALL.filter((h) => h.round === r && h.hand.heroWasAggressor);
  console.log(`   ${r}: all ${stat(A.map((h) => h.r))} | stack-off ${stat(A.filter((h) => h.stackoff).map((h) => h.r))} | not ${stat(A.filter((h) => !h.stackoff).map((h) => h.r))}`);
}
console.log('\n4. HU FLOP/TURN VALUE BETS (eqCalled >= 0.6): outcome by round, stake and stack');
const vb = [];
for (const h of ALL) h.decisions.forEach((x, i) => {
  if (x.street === 'preflop' || x.street === 'river' || !['BET', 'RAISE'].includes(x.action) || !x.model || x.villains !== 1 || x.model.eqCalled < 0.6) return;
  if (vb.some((v) => v.h === h)) return; // one per hand
  vb.push({ h, x, folded: i === h.decisions.length - 1 && h.r > 0 });
});
const vbLine = (label, f) => { const v = vb.filter(f); const folded = v.filter((q) => q.folded), called = v.filter((q) => !q.folded); console.log(`   ${padE(label, 26)} n=${pad(v.length, 4)} mean=${pad(f1(v.reduce((a, q) => a + q.h.r, 0) / (v.length || 1)), 6)}/hand | folded ${pad(folded.length, 3)} mean=${pad(f1(folded.reduce((a, q) => a + q.h.r, 0) / (folded.length || 1)), 6)} | not folded ${pad(called.length, 3)} mean=${pad(f1(called.reduce((a, q) => a + q.h.r, 0) / (called.length || 1)), 6)} won ${called.filter((q) => q.h.r > 0).length}`); };
for (const r of ['1.6.0', '1.7.0']) vbLine(`round ${r}`, (q) => q.h.round === r);
for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2']) vbLine(`stake ${st}`, (q) => q.h.blinds === st);
for (const [lo, hi] of [[0, 30], [30, 60], [60, 100], [100, 1e9]]) vbLine(`stack ${lo}-${hi === 1e9 ? '' : hi}`, (q) => q.h.startStack >= lo && q.h.startStack < hi);
for (const u of [...new Set(ALL.map((h) => h.user))]) vbLine(`user ${u}`, (q) => q.h.user === u);
console.log('\n5. AIR BETS (eqCalled < 0.3) HU flop/turn, one per hand: by round and user');
const ab = [];
for (const h of ALL) h.decisions.forEach((x, i) => {
  if (x.street === 'preflop' || x.street === 'river' || !['BET', 'RAISE'].includes(x.action) || !x.model || x.villains !== 1 || x.model.eqCalled >= 0.3) return;
  if (ab.some((v) => v.h === h)) return;
  ab.push({ h, x, folded: i === h.decisions.length - 1 && h.r > 0 });
});
const abLine = (label, f) => { const v = ab.filter(f); const folded = v.filter((q) => q.folded); console.log(`   ${padE(label, 26)} n=${pad(v.length, 4)} predFE=${f1((v.reduce((a, q) => a + q.x.model.foldEquity, 0) / (v.length || 1)) * 100)}% realised=${f1((folded.length / (v.length || 1)) * 100)}% net=${pad(f1(v.reduce((a, q) => a + q.h.r, 0)), 7)} mean=${f1(v.reduce((a, q) => a + q.h.r, 0) / (v.length || 1))}/hand`); };
for (const r of ['1.6.0', '1.7.0']) abLine(`round ${r}`, (q) => q.h.round === r);
abLine('both rounds', () => true);
for (const u of [...new Set(ALL.map((h) => h.user))]) abLine(`user ${u}`, (q) => q.h.user === u);
