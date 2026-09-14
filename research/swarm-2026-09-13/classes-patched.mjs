import { loadAll, hands, bb100, spread, f1, pad, padE } from '../../scripts/fleet-round/lib.mjs';
const { sessions } = loadAll();
const DEF = '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1}';
const userOf = (s) => s.user.replace('folder:', '');
const cohort = [...sessions.values()].filter((s) => s.start?.appVersion === (process.env.ROUND_VERSION ?? '1.7.0') && hands(s).length > 0 && JSON.stringify(s.start.tuning) === DEF);
const H = cohort.flatMap((s) => hands(s).map((h) => ({ ...h, user: userOf(s), build: (s.start.strategyHash ?? '?????').slice(0, 5), r: h.hand.resultBB ?? 0 })));
const put = (d) => (['RAISE', 'BET', 'ALL-IN'].includes(d.action) ? d.sizeBB : d.action === 'CALL' ? d.toCallBB : 0) ?? 0;
for (const h of H) {
  let fromDec = 0; for (const d of h.decisions) fromDec = Math.max(fromDec, (d.committedBB ?? 0) + put(d));
  h.committed = Math.max(h.hand.heroCommittedBB ?? 0, -h.r, fromDec);
  h.startStack = (h.hand.stackBB ?? 0) - h.r;
  h.stackoff = h.startStack > 1 && h.committed / h.startStack >= 0.4 && h.committed >= 10;
}
const line = (k, xs, w = 58) => { const b = bb100(xs); console.log(padE(k, w) + pad(b.n, 6) + pad(f1(xs.reduce((a, c) => a + c, 0)), 9) + pad(f1(b.rate), 8) + ' +-' + f1(b.ci).padStart(6)); };
const hdr = (w = 58) => console.log(padE('cut', w) + pad('hands', 6) + pad('netBB', 9) + pad('bb/100', 8) + pad('ci95', 9));

// A. is the blind-carry fix in the build? heroCommittedBB on BB/SB fold-only hands
console.log('A. heroCommittedBB on BB/SB fold-only hands (fix present => BB com=1, SB com=0.5)');
for (const b of ['e8daa', 'b4b2c']) for (const pos of ['BB', 'SB']) {
  const xs = H.filter((h) => h.build === b && h.decisions.length === 1 && h.decisions[0].street === 'preflop' && h.decisions[0].action === 'FOLD' && h.decisions[0].position === pos).map((h) => h.hand.heroCommittedBB);
  const dist = {}; for (const x of xs) dist[String(x)] = (dist[String(x)] || 0) + 1;
  console.log(`   ${b} ${pos}: n=${xs.length} com dist=${JSON.stringify(dist)}`);
}
for (const b of ['e8daa', 'b4b2c']) {
  const xs = H.filter((h) => h.build === b && h.decisions[0]?.position === 'BB' && h.decisions[0]?.street === 'preflop').map((h) => h.decisions[0].committedBB);
  const dist = {}; for (const x of xs) dist[String(x)] = (dist[String(x)] || 0) + 1;
  console.log(`   ${b} first preflop decision as BB: decision.committedBB dist=${JSON.stringify(dist)}`);
}

// B. Non-stack-off hands by class
console.log('\nB. NON-STACK-OFF HANDS BY CLASS (1.7.0 default, n=' + H.filter((h) => !h.stackoff).length + ')');
const classify = (h) => {
  const d = h.decisions; if (!d.length) return 'no acted decision';
  const pf = d.filter((x) => x.street === 'preflop'), post = d.filter((x) => x.street !== 'preflop');
  const pfVpip = pf.some((x) => !['FOLD', 'CHECK'].includes(x.action));
  const pfAggr = pf.some((x) => ['RAISE', 'ALL-IN'].includes(x.action));
  if (!post.length) {
    if (!pfVpip) return d[0].position === 'BB' && pf.every((x) => x.action === 'CHECK') ? 'pf: BB walk/check (no flop seen)' : 'pf: fold only';
    if (d[d.length - 1].action === 'FOLD') return pfAggr ? 'pf: raised then folded' : 'pf: called then folded';
    return pfAggr ? 'pf: raised, no postflop decision (took it down / all-in)' : 'pf: called, no postflop decision';
  }
  const postAggr = post.some((x) => ['RAISE', 'BET', 'ALL-IN'].includes(x.action));
  const last = d[d.length - 1];
  const who = pfAggr ? 'PFR' : 'caller';
  if (!postAggr) {
    if (last.action === 'FOLD') return `${who}: flop+, passive, folded`;
    return `${who}: flop+, passive, never folded (check/call to end)`;
  }
  if (last.action === 'FOLD') return `${who}: flop+, aggressed then folded`;
  return `${who}: flop+, aggressed, not folded`;
};
const cls = new Map();
for (const h of H) { if (h.stackoff) continue; const k = classify(h); const a = cls.get(k) ?? []; a.push(h.r); cls.set(k, a); }
hdr(); for (const [k, xs] of [...cls].sort((a, b) => a[1].reduce((p, q) => p + q, 0) - b[1].reduce((p, q) => p + q, 0))) line(k, xs);

// C. postflop decision mix; give-up bucket; streets
console.log('\nC. POSTFLOP DECISION MIX (acted, all hands)');
const mix = {}; let postN = 0;
for (const h of H) for (const d of h.decisions) if (d.street !== 'preflop') { postN++; mix[d.action] = (mix[d.action] || 0) + 1; }
console.log('   ' + Object.entries(mix).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${((v / postN) * 100).toFixed(1)}%`).join('  ') + `  (n=${postN})`);
const giveUp = H.filter((h) => h.decisions.some((d) => d.street !== 'preflop') && !h.decisions.some((d) => d.street !== 'preflop' && ['BET', 'RAISE', 'CALL', 'ALL-IN'].includes(d.action)));
hdr(); line('saw flop, never put another chip in (give-up)', giveUp.map((h) => h.r));
line('  of which opened with a preflop raise', giveUp.filter((h) => h.decisions.some((d) => d.street === 'preflop' && ['RAISE', 'ALL-IN'].includes(d.action))).map((h) => h.r));
const sawFlop = H.filter((h) => h.decisions.some((d) => d.street !== 'preflop'));
line('all hands that saw a flop', sawFlop.map((h) => h.r));
line('hands with no postflop decision', H.filter((h) => !h.decisions.some((d) => d.street !== 'preflop')).map((h) => h.r));
line('hand.heroWasAggressor = true', H.filter((h) => h.hand.heroWasAggressor).map((h) => h.r));
line('hand.heroWasAggressor = false', H.filter((h) => !h.hand.heroWasAggressor).map((h) => h.r));

// D. stacks and table sizes per user
console.log('\nD. START STACK AND LIVE TABLE SIZE PER USER');
for (const u of [...new Set(H.map((h) => h.user))]) {
  const hs = H.filter((h) => h.user === u);
  const st = hs.map((h) => h.startStack).filter((x) => x > 0).sort((a, b) => a - b);
  const q = (p) => st[Math.floor(p * (st.length - 1))];
  const vill = hs.map((h) => h.decisions[0]?.villains).filter(Number.isFinite);
  const vd = {}; for (const v of vill) vd[v + 1] = (vd[v + 1] || 0) + 1;
  console.log(`   ${padE(u, 13)} hands=${pad(hs.length, 5)} startStack p10/p50/p90=${q(0.1)}/${q(0.5)}/${q(0.9)}  live table size dist=${JSON.stringify(vd)}`);
}
const so = H.filter((h) => h.stackoff);
const sb = (lo, hi) => so.filter((h) => h.startStack >= lo && h.startStack < hi);
console.log(`   stack-offs by start stack: <30bb n=${sb(0, 30).length} net=${f1(sb(0, 30).reduce((a, h) => a + h.r, 0))}; 30-60 n=${sb(30, 60).length} net=${f1(sb(30, 60).reduce((a, h) => a + h.r, 0))}; 60+ n=${sb(60, 1e9).length} net=${f1(sb(60, 1e9).reduce((a, h) => a + h.r, 0))}`);

// E. facing a preflop raise
console.log('\nE. FACING A PREFLOP RAISE (first preflop decision with facingPreflopRaise)');
const fpr = new Map();
for (const h of H) { const d = h.decisions.find((x) => x.street === 'preflop' && x.facingPreflopRaise); if (!d) continue; const k = d.action === 'RAISE' || d.action === 'ALL-IN' ? '3-bet' : d.action; const a = fpr.get(k) ?? []; a.push(h.r); fpr.set(k, a); }
hdr(); for (const [k, xs] of fpr) line(`facing raise: ${k}`, xs);
const tb = H.map((h) => ({ h, d: h.decisions.find((x) => x.street === 'preflop' && x.facingPreflopRaise && ['RAISE', 'ALL-IN'].includes(x.action)) })).filter((x) => x.d);
line('  3-bet where size >= 90% of stack (jam)', tb.filter((x) => x.d.sizeBB >= 0.9 * x.d.stackBB).map((x) => x.h.r));
line('  3-bet where size < 90% of stack', tb.filter((x) => x.d.sizeBB < 0.9 * x.d.stackBB).map((x) => x.h.r));
line('  3-bet with eq < requiredEquity', tb.filter((x) => x.d.equity < x.d.requiredEquity - 0.02).map((x) => x.h.r));
const fourB = H.map((h) => ({ h, d: h.decisions.find((x) => x.street === 'preflop' && x.facingThreeBet && ['RAISE', 'ALL-IN'].includes(x.action)) })).filter((x) => x.d);
line('4-bet (facingThreeBet, raise/all-in)', fourB.map((x) => x.h.r));
line('  4-bet jam (size >= 90% stack)', fourB.filter((x) => x.d.sizeBB >= 0.9 * x.d.stackBB).map((x) => x.h.r));
line('facing 3-bet: fold', H.filter((h) => h.decisions.some((x) => x.street === 'preflop' && x.facingThreeBet && x.action === 'FOLD')).map((h) => h.r));
line('facing 3-bet: call', H.filter((h) => h.decisions.some((x) => x.street === 'preflop' && x.facingThreeBet && x.action === 'CALL')).map((h) => h.r));

// F. postflop calls, barrels, taper spots
console.log('\nF. POSTFLOP CALLS / BARRELS / TAPER SPOTS');
let acted = 0, bad = 0, badBB = 0; const bar = new Map();
for (const h of H) for (const d of h.decisions) {
  if (d.street === 'preflop') continue;
  if (d.action === 'CALL' && Number.isFinite(d.equity) && Number.isFinite(d.requiredEquity)) { acted++; if (d.equity < d.requiredEquity - 0.02) { bad++; badBB += d.toCallBB ?? 0; } }
  if (d.action === 'CALL' && (d.barrels ?? 0) >= 2) { const k = `call vs barrel #${d.barrels} on ${d.street}`; const a = bar.get(k) ?? []; a.push(h.r); bar.set(k, a); }
}
console.log(`   postflop acted calls=${acted}, -EV (eq < req-0.02)=${bad} (${f1((bad / acted) * 100)}%), ${f1(badBB)}bb`);
hdr(); for (const [k, xs] of [...bar].sort()) line(k, xs);
const taper = new Map();
for (const h of H) for (const d of h.decisions) {
  if (d.street === 'preflop' || d.street === 'river') continue;
  if (d.villains === 1 && d.heroWasAggressor && (d.toCallBB ?? 0) === 0 && d.equity >= 0.5 && d.equity <= 0.65) { const k = `HU initiative, eq 50-65%, ${d.street}: ${d.action}`; const a = taper.get(k) ?? []; a.push(h.r); taper.set(k, a); }
}
for (const [k, xs] of [...taper].sort()) line(k, xs);

// G. model field sample + fold-equity calibration on flop/turn
console.log('\nG. MODEL FIELD');
const withModel = H.flatMap((h) => h.decisions.filter((d) => d.model)).slice(0, 1);
console.log('   sample model:', JSON.stringify(withModel[0]?.model).slice(0, 500));
const bets = [];
for (const h of H) {
  const d = h.decisions;
  d.forEach((x, i) => {
    if (x.street === 'preflop' || x.street === 'river' || !['BET', 'RAISE'].includes(x.action) || !x.model) return;
    const fe = x.model.foldEquity ?? x.model.fe ?? x.model.foldChance ?? null; if (fe == null) return;
    const last = i === d.length - 1;
    bets.push({ fe, folded: last && h.r > 0, street: x.street, v: x.villains });
  });
}
if (bets.length) {
  const band = (fe) => `${Math.floor(fe * 5) * 20}-${Math.floor(fe * 5) * 20 + 20}%`;
  const m = new Map(); for (const b of bets) { const k = `${b.v === 1 ? 'HU' : 'multi'} ${b.street} pred ${band(b.fe)}`; const g = m.get(k) ?? { n: 0, f: 0, p: 0 }; g.n++; g.f += b.folded ? 1 : 0; g.p += b.fe; m.set(k, g); }
  console.log('   fold-equity calibration (flop/turn bets; realised = bet was the last decision and hand won):');
  for (const [k, g] of [...m].sort()) console.log(`      ${padE(k, 28)} n=${pad(g.n, 4)} predicted=${f1((g.p / g.n) * 100)}% realised=${f1((g.f / g.n) * 100)}%`);
}
console.log(`   showdown observations: ${cohort.reduce((a, s) => a + s.events.filter((e) => e.kind === 'observation' && e.what === 'showdown').length, 0)}`);
