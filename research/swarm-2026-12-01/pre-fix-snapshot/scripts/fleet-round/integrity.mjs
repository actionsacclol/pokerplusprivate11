import { loadAll, hands, bb100, f1, pad, padE } from './lib.mjs';
const { sessions, runs } = loadAll();
const DEF = '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1}';
const s17 = [...sessions.values()].filter((s) => s.start?.appVersion === (process.env.ROUND_VERSION ?? '1.7.0') && hands(s).length > 0);
const cohortOf = (s) => {
  const st = s.start;
  const bluff = st.bluff ? (st.bluff.enabled ? `L${st.bluff.level}` : 'off') : 'null';
  const tuning = JSON.stringify(st.tuning) === DEF ? 'default' : `custom(${st.style})`;
  return `${st.strategyHash?.slice(0, 5)} bluff=${bluff} ${tuning}`;
};
const userOf = (s) => s.user.replace('folder:', '');

// ── Build identity tests ─────────────────────────────────────────────────
// (a) settle-boundary fix: preflop fold from a non-blind seat must book 0.
// (b) realisation taper: HU initiative spots, nobody bet, eq 0.55-0.65, checked "fold equity is not enough".
const build = new Map();
for (const s of s17) {
  const k = `${s.start.strategyHash} (${userOf(s)})`;
  const b = build.get(k) ?? { nbFold: 0, nbFoldNonZero: 0, nbFoldBB: 0, taperSpots: 0, taperChecks: 0, seatLostObs: 0, sessions: 0, firstAt: Infinity, lastAt: 0 };
  b.sessions++; b.firstAt = Math.min(b.firstAt, s.start.at); b.lastAt = Math.max(b.lastAt, s.start.at);
  b.seatLostObs += s.events.filter((e) => e.kind === 'observation' && e.what === 'seat-emptied-unexplained').length;
  for (const h of hands(s)) {
    const d = h.decisions;
    if (d.length === 1 && d[0].street === 'preflop' && d[0].action === 'FOLD' && !['SB', 'BB'].includes(d[0].position)) {
      b.nbFold++;
      if (Math.abs(h.hand.resultBB ?? 0) > 0.01) { b.nbFoldNonZero++; b.nbFoldBB += h.hand.resultBB; }
    }
    for (const x of d) {
      if (x.street !== 'river' && x.villains === 1 && x.heroWasAggressor && (x.toCallBB ?? 0) === 0 && x.equity >= 0.55 && x.equity <= 0.65) {
        b.taperSpots++;
        if (x.action === 'CHECK' && (x.reasons ?? []).some((r) => /fold equity is not enough/i.test(r))) b.taperChecks++;
      }
    }
  }
  build.set(k, b);
}
console.log('BUILD IDENTITY (per strategyHash+user)');
console.log(padE('hash (user)', 46) + pad('sess', 5) + pad('dates', 14) + pad('nonblind pf folds', 18) + pad('booked!=0', 10) + pad('bb', 8) + pad('taper spots', 12) + pad('checked', 8) + pad('seatLostObs', 12));
for (const [k, b] of [...build].sort()) {
  const d = (t) => new Date(t).toISOString().slice(5, 10);
  console.log(padE(k, 46) + pad(b.sessions, 5) + pad(`${d(b.firstAt)}..${d(b.lastAt)}`, 14) + pad(b.nbFold, 18) + pad(b.nbFoldNonZero, 10) + pad(f1(b.nbFoldBB), 8) + pad(b.taperSpots, 12) + pad(b.taperChecks, 8) + pad(b.seatLostObs, 12));
}

// ── Integrity per session ────────────────────────────────────────────────
console.log('\nINTEGRITY');
let drift = 0, driftList = [], maxPotBad = 0, maxPotBadBB = 0, phantom = 0, phantomBB = 0, rebuyBB = 0, rebuys = 0, noEndWithHands = [];
const bustAudit = [];
for (const s of s17) {
  const hs = hands(s);
  const sum = hs.reduce((a, h) => a + (h.hand.resultBB ?? 0), 0);
  const lastNet = hs[hs.length - 1].hand.netBB;
  const run = runs.get(s.id);
  const runNet = run?.netBB;
  const dr = Math.abs(sum - lastNet);
  if (dr > 2) { drift++; driftList.push(`${s.id} ${userOf(s)} sum=${f1(sum)} lastNet=${f1(lastNet)} run=${f1(runNet)}`); }
  for (const h of hs) {
    const r = h.hand.resultBB ?? 0, c = h.hand.heroCommittedBB;
    if (Number.isFinite(c) && Math.max(c, -r) > h.maxPot + 2) { maxPotBad++; maxPotBadBB += r; }
    if (Number.isFinite(c) && r >= 20 && c <= 1) { phantom++; phantomBB += r; }
  }
  for (const e of s.events) if (e.kind === 'rebuy' && (e.addedBB ?? 0) > 0) { rebuys++; rebuyBB += e.addedBB; }
  if (!s.events.some((e) => e.kind === 'session-end')) noEndWithHands.push(`${s.id} ${userOf(s)} hands=${hs.length} net=${f1(sum)}`);
  const stop = s.events.find((e) => e.kind === 'stop');
  if (stop && /no chips readable/.test(stop.message)) {
    const last = hs[hs.length - 1];
    const r = last.hand.resultBB ?? 0, c = last.hand.heroCommittedBB ?? NaN;
    const startStack = (last.hand.stackBB ?? 0) - r;
    bustAudit.push({ id: s.id, user: userOf(s), r, c, maxPot: last.maxPot, startStack, endStack: last.hand.stackBB, decisions: last.decisions.map((d) => `${d.street}:${d.action}${d.sizeBB ? d.sizeBB : ''}`).join(' ') });
  }
}
console.log(`sessions with |sum(resultBB) - last netBB| > 2bb: ${drift}/${s17.length}`); for (const d of driftList) console.log('   ', d);
console.log(`maxPot-impossible hands: ${maxPotBad} (${f1(maxPotBadBB)}bb)   phantom wins: ${phantom} (${f1(phantomBB)}bb)   rebuys: ${rebuys} (${f1(rebuyBB)}bb, excluded by construction)`);
console.log(`sessions with hands but no session-end: ${noEndWithHands.length}`); for (const d of noEndWithHands) console.log('   ', d);
console.log(`\nBUST-HALT AUDIT ("no chips readable" stops): ${bustAudit.length} sessions`);
console.log(padE('session', 22) + padE('user', 14) + pad('result', 8) + pad('committed', 10) + pad('maxPot', 8) + pad('startStk', 9) + pad('endStk', 8) + '  last hand decisions');
let unexplainedBust = 0, unexplainedBustBB = 0;
for (const b of bustAudit.sort((a, b) => a.r - b.r)) {
  const flag = -b.r > b.maxPot + 2 ? ' <-- loss exceeds pot' : '';
  if (flag) { unexplainedBust++; unexplainedBustBB += b.r; }
  console.log(padE(b.id, 22) + padE(b.user, 14) + pad(f1(b.r), 8) + pad(f1(b.c), 10) + pad(f1(b.maxPot), 8) + pad(f1(b.startStack), 9) + pad(f1(b.endStack), 8) + '  ' + b.decisions.slice(0, 60) + flag);
}
console.log(`bust halts where the booked loss exceeds the hand's pot ceiling: ${unexplainedBust}, ${f1(unexplainedBustBB)}bb`);

// ── Winrate by cohort ────────────────────────────────────────────────────
console.log('\nWINRATE (1.7.0, resultBB per hand, CI95 from measured spread)');
const groups = new Map();
const push = (k, h) => { const g = groups.get(k) ?? []; g.push(h); groups.set(k, g); };
const allDefault = [];
for (const s of s17) {
  const c = cohortOf(s); const u = userOf(s);
  for (const h of hands(s)) {
    const r = h.hand.resultBB ?? 0;
    push(`cohort ${c}`, r);
    push(`user ${u} [${c}]`, r);
    push(`stake ${s.start.blinds} [${c.includes('default') ? 'default' : 'custom'}]`, r);
    if (c.includes('default')) { allDefault.push(r); push(`stake ${s.start.blinds} (default tuning, all builds)`, r); push(`user ${u} (default tuning, all builds)`, r); }
  }
}
const line = (k, xs) => { const b = bb100(xs); console.log(padE(k, 62) + pad(b.n, 6) + pad(f1(xs.reduce((a, c) => a + c, 0)), 9) + pad(f1(b.rate), 8) + ' ±' + f1(b.ci).padStart(6) + pad(f1(b.sd), 7)); };
console.log(padE('cut', 62) + pad('hands', 6) + pad('netBB', 9) + pad('bb/100', 8) + pad('ci95', 8) + pad('sd/h', 7));
line('ALL 1.7.0 default tuning, bluff off/null, all builds', allDefault);
const sorted = [...allDefault].sort((a, b) => b - a);
line('  … minus the 10 largest wins', sorted.slice(10));
line('  … minus the 10 largest losses', sorted.slice(0, -10));
line('  … trimmed both (10 each)', sorted.slice(10, -10));
for (const [k, xs] of [...groups].sort()) line(k, xs);
