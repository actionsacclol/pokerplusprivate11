import { loadAll, hands, bb100, f1, pad, padE } from './lib.mjs';
const DEF = '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1}';
function build(dir, version, round) {
  const { sessions } = loadAll(dir);
  const cohort = [...sessions.values()].filter((s) => s.start?.appVersion === version && hands(s).length > 0 && JSON.stringify(s.start.tuning) === DEF && !s.start.useOpponentReads && !(s.start.bluff?.enabled));
  return cohort.flatMap((s) => hands(s).map((h) => ({ ...h, round, user: s.user.replace('folder:', ''), r: h.hand.resultBB ?? 0, blinds: s.start.blinds })));
}
const ALL = [...build(process.env.PREV_DIR ?? 'C:/Users/Krypt/Desktop/datapok', process.env.PREV_VERSION ?? '1.6.0', '1.6.0'), ...build(process.env.ROUND_DIR ?? 'C:/Users/Krypt/Desktop/1.7data', process.env.ROUND_VERSION ?? '1.7.0', '1.7.0')];
const stat = (xs) => { const b = bb100(xs); return `n=${pad(b.n, 5)} net=${pad(f1(xs.reduce((a, c) => a + c, 0)), 8)} ${pad(f1(b.rate), 7)} ±${f1(b.ci).padStart(5)}  mean/hand=${f1(b.mean)}`; };
// hero's first preflop action is a RAISE that is not facing a raise (an open or an iso)
const opens = ALL.map((h) => ({ h, d: h.decisions.find((x) => x.street === 'preflop') })).filter((x) => x.d && x.d.action === 'RAISE' && !x.d.facingPreflopRaise);
console.log(`OPENS/ISOS (first preflop decision is RAISE, not facing a raise): ${opens.length}`);
const sizeBand = (s) => (s <= 3 ? '<=3bb' : s <= 4 ? '3-4bb' : s <= 5 ? '4-5bb' : s <= 6 ? '5-6bb' : '>6bb');
for (const b of ['<=3bb', '3-4bb', '4-5bb', '5-6bb', '>6bb']) {
  const v = opens.filter((x) => sizeBand(x.d.sizeBB) === b);
  const limp = v.filter((x) => x.d.villainCalledPreflop).length;
  const flop = v.filter((x) => x.h.decisions.some((q) => q.street !== 'preflop'));
  const vill = flop.map((x) => x.h.decisions.find((q) => q.street !== 'preflop').villains);
  const mv = vill.length ? vill.reduce((a, c) => a + c, 0) / vill.length : 0;
  const whiff = flop.filter((x) => !x.h.decisions.some((q) => q.street !== 'preflop' && ['BET', 'RAISE', 'CALL', 'ALL-IN'].includes(q.action)));
  console.log(`  ${padE(b, 6)} ${stat(v.map((x) => x.h.r))} | over limper(s) ${limp} | saw flop ${flop.length} (mean villains ${f1(mv)}) | check-fold/gave up ${whiff.length} net=${f1(whiff.reduce((a, x) => a + x.h.r, 0))}`);
}
console.log('by limpers present (villainCalledPreflop):');
for (const lim of [false, true]) console.log(`  limp=${lim}: ${stat(opens.filter((x) => !!x.d.villainCalledPreflop === lim).map((x) => x.h.r))}`);
console.log('by round:');
for (const r of ['1.6.0', '1.7.0']) console.log(`  ${r}: ${stat(opens.filter((x) => x.h.round === r).map((x) => x.h.r))}  | sizes ${JSON.stringify(Object.fromEntries(['<=3bb', '3-4bb', '4-5bb', '5-6bb', '>6bb'].map((b) => [b, opens.filter((x) => x.h.round === r && sizeBand(x.d.sizeBB) === b).length])))}`);
console.log('by stake:');
for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2']) console.log(`  ${st}: ${stat(opens.filter((x) => x.h.blinds === st).map((x) => x.h.r))}`);
console.log('by number of villains seeing the flop (opens that saw a flop):');
for (const v of [1, 2, 3, 4, 5]) {
  const s = opens.filter((x) => { const f = x.h.decisions.find((q) => q.street !== 'preflop'); return f && (v === 5 ? f.villains >= 5 : f.villains === v); });
  console.log(`  ${v === 5 ? '5+' : v} villain(s): ${stat(s.map((x) => x.h.r))}`);
}
// the reasons the engine gave for the biggest opens
const big = opens.filter((x) => x.d.sizeBB > 5);
const reasons = {}; for (const x of big) { const r = (x.d.reasons?.[0] ?? '').replace(/[AKQJT2-9]{2}[so]?( offsuit| suited)?/g, 'XX').replace(/\d+(\.\d+)?/g, 'N').slice(0, 80); reasons[r] = (reasons[r] || 0) + 1; }
console.log('reasons on opens > 5bb:', Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${v}x "${k}"`).join(' | '));
