import { loadAll, hands, bb100, f1, pad, padE } from './lib.mjs';
const { sessions } = loadAll();
const DEF = '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1}';
const cohort = [...sessions.values()].filter((s) => s.start?.appVersion === (process.env.ROUND_VERSION ?? '1.7.0') && hands(s).length > 0 && JSON.stringify(s.start.tuning) === DEF);
const H = cohort.flatMap((s) => hands(s).map((h) => ({ ...h, user: s.user.replace('folder:', ''), r: h.hand.resultBB ?? 0 })));
const put = (d) => (['RAISE', 'BET', 'ALL-IN'].includes(d.action) ? d.sizeBB : d.action === 'CALL' ? d.toCallBB : 0) ?? 0;
for (const h of H) {
  let fromDec = 0; for (const d of h.decisions) fromDec = Math.max(fromDec, (d.committedBB ?? 0) + put(d));
  h.committed = Math.max(h.hand.heroCommittedBB ?? 0, -h.r, fromDec);
  h.startStack = (h.hand.stackBB ?? 0) - h.r;
  h.stackoff = h.startStack > 1 && h.committed / h.startStack >= 0.4 && h.committed >= 10;
}
const trail = (h) => h.decisions.map((d) => `${d.street[0]}:${d.action}${d.sizeBB ? d.sizeBB : ''}${d.toCallBB ? `/c${d.toCallBB}` : ''}(eq${Math.round(d.equity * 100)}${d.model ? `,fe${Math.round(d.model.foldEquity * 100)},ec${Math.round(d.model.eqCalled * 100)}` : ''}${d.street !== 'preflop' ? `,v${d.villains}` : ''})`).join(' ');
const show = (h) => console.log(`   ${padE(h.user, 12)} ${pad(f1(h.r), 7)}bb stk=${pad(f1(h.startStack), 6)} ${h.decisions[0]?.hero?.join('')} [${h.decisions.find((d) => d.street === 'river')?.board?.join('') ?? h.decisions[h.decisions.length - 1]?.board?.join('')}] ${trail(h).slice(0, 150)}`);

// (a) PFR, postflop passive with at least one call, ended in fold, non-stack-off
const pfAggr = (h) => h.decisions.some((x) => x.street === 'preflop' && ['RAISE', 'ALL-IN'].includes(x.action));
const post = (h) => h.decisions.filter((x) => x.street !== 'preflop');
const a = H.filter((h) => !h.stackoff && pfAggr(h) && post(h).length && !post(h).some((x) => ['BET', 'RAISE', 'ALL-IN'].includes(x.action)) && post(h).some((x) => x.action === 'CALL') && h.decisions[h.decisions.length - 1].action === 'FOLD');
console.log(`(a) PFR, postflop passive, called at least once, then folded: n=${a.length} net=${f1(a.reduce((s, h) => s + h.r, 0))}`);
for (const h of [...a].sort((x, y) => x.r - y.r).slice(0, 12)) show(h);
const a2 = H.filter((h) => !h.stackoff && pfAggr(h) && post(h).length && !post(h).some((x) => ['BET', 'RAISE', 'ALL-IN', 'CALL'].includes(x.action)) && h.decisions[h.decisions.length - 1].action === 'FOLD');
console.log(`    PFR, check-fold only (no call): n=${a2.length} net=${f1(a2.reduce((s, h) => s + h.r, 0))} mean=${f1(a2.reduce((s, h) => s + h.r, 0) / a2.length)}`);
const openSizes = {}; for (const h of a2) { const o = h.decisions.find((x) => x.street === 'preflop' && x.action === 'RAISE'); if (o) openSizes[o.sizeBB] = (openSizes[o.sizeBB] || 0) + 1; }
console.log('    open sizes in those hands:', JSON.stringify(Object.fromEntries(Object.entries(openSizes).sort((x, y) => y[1] - x[1]).slice(0, 8))));
const vcount = {}; for (const h of a2) { const f = post(h)[0]; vcount[f.villains] = (vcount[f.villains] || 0) + 1; }
console.log('    villains on the flop in those hands:', JSON.stringify(vcount));

// (b) PFR aggressed then folded
const b = H.filter((h) => !h.stackoff && pfAggr(h) && post(h).some((x) => ['BET', 'RAISE', 'ALL-IN'].includes(x.action)) && h.decisions[h.decisions.length - 1].action === 'FOLD');
console.log(`\n(b) PFR, bet postflop, then folded: n=${b.length} net=${f1(b.reduce((s, h) => s + h.r, 0))}`);
for (const h of [...b].sort((x, y) => x.r - y.r).slice(0, 12)) show(h);
const cb = b.map((h) => post(h).find((x) => ['BET', 'RAISE'].includes(x.action))).filter((x) => x?.model);
console.log(`    first postflop bet in those hands: mean predicted FE=${f1((cb.reduce((s, x) => s + x.model.foldEquity, 0) / cb.length) * 100)}%, mean eqCalled=${f1((cb.reduce((s, x) => s + x.model.eqCalled, 0) / cb.length) * 100)}%, villains dist=${JSON.stringify(cb.reduce((m, x) => ((m[x.villains] = (m[x.villains] || 0) + 1), m), {}))}`);

// (c) BB pricing check: BB first preflop decision facing a raise
console.log('\n(c) BB FACING A RAISE: price the engine saw');
const bb = H.map((h) => h.decisions[0]).filter((d) => d && d.street === 'preflop' && d.position === 'BB' && d.facingPreflopRaise && !d.facingThreeBet);
const pairs = {}; for (const d of bb) { const k = `pot${d.potBB}/call${d.toCallBB}/com${d.committedBB}`; pairs[k] = (pairs[k] || 0) + 1; }
console.log('    top (potBB/toCallBB/committedBB):', Object.entries(pairs).sort((x, y) => y[1] - x[1]).slice(0, 10).map(([k, v]) => `${k}=${v}`).join('  '));
const acts = {}; for (const d of bb) acts[d.action] = (acts[d.action] || 0) + 1;
console.log(`    n=${bb.length} actions=${JSON.stringify(acts)} mean requiredEquity=${f1((bb.reduce((s, d) => s + d.requiredEquity, 0) / bb.length) * 100)}%`);
const sb = H.map((h) => h.decisions[0]).filter((d) => d && d.street === 'preflop' && d.position === 'SB' && d.facingPreflopRaise && !d.facingThreeBet);
const sacts = {}; for (const d of sb) sacts[d.action] = (sacts[d.action] || 0) + 1;
console.log(`    SB facing raise: n=${sb.length} actions=${JSON.stringify(sacts)} mean requiredEquity=${f1((sb.reduce((s, d) => s + d.requiredEquity, 0) / sb.length) * 100)}%`);
const btn = H.map((h) => h.decisions[0]).filter((d) => d && d.street === 'preflop' && d.position === 'BTN' && d.facingPreflopRaise && !d.facingThreeBet);
const bacts = {}; for (const d of btn) bacts[d.action] = (bacts[d.action] || 0) + 1;
console.log(`    BTN facing raise: n=${btn.length} actions=${JSON.stringify(bacts)} mean requiredEquity=${f1((btn.reduce((s, d) => s + d.requiredEquity, 0) / btn.length) * 100)}%`);
// which reasons does BB fold with?
const reasons = {}; for (const d of bb.filter((x) => x.action === 'FOLD')) { const r = (d.reasons?.[0] ?? '').replace(/[A-Z0-9]{2,3}( offsuit| suited)?/g, 'XX').replace(/\d+(\.\d+)?/g, 'N').slice(0, 70); reasons[r] = (reasons[r] || 0) + 1; }
console.log('    BB fold reasons:', Object.entries(reasons).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, v]) => `${v}x "${k}"`).join(' | '));
// BB hands folded vs a single raise, with equity >= requiredEquity (i.e. priced in but folded by chart)
const pricedIn = bb.filter((d) => d.action === 'FOLD' && d.equity >= d.requiredEquity + 0.05);
console.log(`    BB folds with equity >= required+5%: ${pricedIn.length}/${bb.filter((d) => d.action === 'FOLD').length}; sample: ${pricedIn.slice(0, 6).map((d) => `${d.hero.join('')} eq${Math.round(d.equity * 100)} req${Math.round(d.requiredEquity * 100)} v${d.villains}`).join(', ')}`);
