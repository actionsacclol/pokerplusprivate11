import { loadAll, hands, bb100, spread, f1, pad, padE } from './lib.mjs';
const { sessions } = loadAll();
const DEF = '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1}';
const userOf = (s) => s.user.replace('folder:', '');
const s17 = [...sessions.values()].filter((s) => s.start?.appVersion === (process.env.ROUND_VERSION ?? '1.7.0') && hands(s).length > 0);
const cohort = s17.filter((s) => JSON.stringify(s.start.tuning) === DEF);
const H = cohort.flatMap((s) => hands(s).map((h) => ({ ...h, user: userOf(s), build: s.start.strategyHash.slice(0, 5) })));

// 1. Blind attribution by position (fold-only hands), per build
console.log('1. FOLD-ONLY HANDS: mean resultBB by position (BB should be -1.00, SB -0.50, others 0.00)');
const fo = new Map();
for (const h of H) {
  const d = h.decisions;
  if (!(d.length === 1 && d[0].street === 'preflop' && d[0].action === 'FOLD')) continue;
  const k = `${h.build} ${d[0].position}`;
  const a = fo.get(k) ?? []; a.push(h.hand.resultBB ?? 0); fo.set(k, a);
}
for (const [k, xs] of [...fo].sort()) { const sp = spread(xs); const nz = xs.filter((x) => Math.abs(x) > 0.01).length; console.log(`   ${padE(k, 12)} n=${pad(xs.length, 5)} mean=${pad(f1(sp.mean * 100) / 100, 6)}  nonzero=${pad(nz, 4)} (${f1((nz / xs.length) * 100)}%)  distinct=${[...new Set(xs.map((x) => x.toFixed(2)))].slice(0, 6).join(',')}`); }

// 2. Phantom wins
console.log('\n2. PHANTOM WINS (result >= 20bb, heroCommittedBB <= 1)');
for (const h of H) {
  const r = h.hand.resultBB ?? 0, c = h.hand.heroCommittedBB;
  if (!(Number.isFinite(c) && r >= 20 && c <= 1)) continue;
  const acts = h.actions.map((a) => `${a.street}:${a.played?.action}${a.played?.exactBB || ''}`).join(' ');
  const dec = h.decisions.map((d) => `${d.street}:${d.action}${d.sizeBB || ''}(${d.hero?.join('')},eq${(d.equity * 100).toFixed(0)})`).join(' ');
  console.log(`   ${h.sess.id} ${padE(h.user, 12)} n=${pad(h.hand.n, 4)} result=${pad(f1(r), 7)} com=${c} stack=${f1(h.hand.stackBB)} maxPot=${f1(h.maxPot)} | dec: ${dec.slice(0, 80)} | played: ${acts.slice(0, 60)}`);
}

// 3. Stack-off audit
console.log('\n3. STACK-OFFS (committed >= 40% of start stack and >= 10bb; committed = max(recorded, -result, from decisions))');
const so = [];
for (const h of H) {
  const r = h.hand.resultBB ?? 0;
  let fromDec = 0;
  for (const d of h.decisions) {
    const put = ['RAISE', 'BET', 'ALL-IN'].includes(d.action) ? d.sizeBB : d.action === 'CALL' ? d.toCallBB : 0;
    fromDec = Math.max(fromDec, (d.committedBB ?? 0) + (put ?? 0));
  }
  const committed = Math.max(h.hand.heroCommittedBB ?? 0, -r, fromDec);
  const startStack = (h.hand.stackBB ?? 0) - r;
  if (startStack > 1 && committed / startStack >= 0.4 && committed >= 10) {
    // the committing decision: first decision whose cumulative put-in crosses 40% of start stack
    let commitDec = null;
    for (const d of h.decisions) {
      const put = ['RAISE', 'BET', 'ALL-IN'].includes(d.action) ? d.sizeBB : d.action === 'CALL' ? d.toCallBB : 0;
      if ((d.committedBB ?? 0) + (put ?? 0) >= 0.4 * startStack) { commitDec = d; break; }
    }
    so.push({ h, r, committed, startStack, commitDec });
  }
}
const won = so.filter((x) => x.r > 0), lost = so.filter((x) => x.r <= 0);
console.log(`   ${so.length} stack-offs (${f1((so.length / H.length) * 100)}% of hands): won ${won.length} for +${f1(won.reduce((a, x) => a + x.r, 0))}bb, lost ${lost.length} for ${f1(lost.reduce((a, x) => a + x.r, 0))}bb, net ${f1(so.reduce((a, x) => a + x.r, 0))}bb`);
const by = (label, keyFn) => {
  const m = new Map();
  for (const x of so) { const k = keyFn(x); const g = m.get(k) ?? { n: 0, w: 0, net: 0 }; g.n++; if (x.r > 0) g.w++; g.net += x.r; m.set(k, g); }
  console.log(`   by ${label}:`); for (const [k, g] of [...m].sort((a, b) => a[1].net - b[1].net)) console.log(`      ${padE(k, 28)} n=${pad(g.n, 3)} won=${pad(g.w, 3)} net=${pad(f1(g.net), 8)}`);
};
by('committing street:action', (x) => x.commitDec ? `${x.commitDec.street}:${x.commitDec.action}` : '(no decision crossed)');
by('user', (x) => x.h.user);
by('-EV at commitment (eq < req)', (x) => x.commitDec ? (Number.isFinite(x.commitDec.requiredEquity) && x.commitDec.requiredEquity > 0 ? (x.commitDec.equity < x.commitDec.requiredEquity - 0.02 ? '-EV' : '+EV') : 'no price (bet/raise)') : 'n/a');
by('villains at commitment', (x) => x.commitDec ? `${x.commitDec.villains} villain(s)` : 'n/a');
by('equity band at commitment', (x) => x.commitDec ? `eq ${Math.floor(x.commitDec.equity * 10) * 10}-${Math.floor(x.commitDec.equity * 10) * 10 + 10}%` : 'n/a');
console.log('   worst 15:');
for (const x of [...so].sort((a, b) => a.r - b.r).slice(0, 15)) {
  const d = x.commitDec;
  console.log(`      ${x.h.sess.id} ${padE(x.h.user, 12)} ${pad(f1(x.r), 7)}bb stack=${f1(x.startStack)} | ${d ? `${d.street} ${d.action}${d.sizeBB || ''} ${d.hero?.join('')} [${d.board?.join('')}] eq=${(d.equity * 100).toFixed(0)} req=${(d.requiredEquity * 100).toFixed(0)} v=${d.villains} spr=${d.spr} pot=${d.potBB} toCall=${d.toCallBB} | ${(d.reasons ?? [])[0]?.slice(0, 70)}` : x.h.decisions.map((q) => q.street + ':' + q.action).join(' ')}`);
}
console.log('   best 8:');
for (const x of [...so].sort((a, b) => b.r - a.r).slice(0, 8)) {
  const d = x.commitDec;
  console.log(`      ${x.h.sess.id} ${padE(x.h.user, 12)} ${pad(f1(x.r), 7)}bb stack=${f1(x.startStack)} | ${d ? `${d.street} ${d.action}${d.sizeBB || ''} ${d.hero?.join('')} [${d.board?.join('')}] eq=${(d.equity * 100).toFixed(0)} req=${(d.requiredEquity * 100).toFixed(0)} v=${d.villains}` : ''}`);
}
// non-stack-off bb/100
const rest = H.filter((h) => !so.some((x) => x.h === h)).map((h) => h.hand.resultBB ?? 0);
const b = bb100(rest); console.log(`   non-stack-off hands: n=${b.n} net=${f1(rest.reduce((a, c) => a + c, 0))} ${f1(b.rate)} ±${f1(b.ci)} bb/100`);

// 4. eranfuh (1.4.1, reads on) for the record
console.log('\n4. eranfuh 1.4.1 darwin, opponent reads ON — NOT poolable');
const er = [...sessions.values()].filter((s) => s.user === 'eranfuh' && s.start?.useOpponentReads && hands(s).length);
const byStake = new Map();
for (const s of er) for (const h of hands(s)) { const a = byStake.get(s.start.blinds) ?? []; a.push(h.hand.resultBB ?? 0); byStake.set(s.start.blinds, a); }
const all = [...byStake.values()].flat(); const ba = bb100(all);
console.log(`   all: n=${ba.n} net=${f1(all.reduce((a, c) => a + c, 0))} ${f1(ba.rate)} ±${f1(ba.ci)}`);
for (const [k, xs] of [...byStake].sort((a, b) => b[1].length - a[1].length)) { const q = bb100(xs); console.log(`   ${padE(k, 10)} n=${pad(q.n, 5)} net=${pad(f1(xs.reduce((a, c) => a + c, 0)), 8)} ${pad(f1(q.rate), 7)} ±${f1(q.ci)}`); }
const erFo = er.flatMap((s) => hands(s)).filter((h) => h.decisions.length === 1 && h.decisions[0].street === 'preflop' && h.decisions[0].action === 'FOLD');
console.log(`   fold-only hands booked > 3bb: ${erFo.filter((h) => Math.abs(h.hand.resultBB ?? 0) > 3).length}/${erFo.length}; phantom wins: ${er.flatMap((s) => hands(s)).filter((h) => (h.hand.resultBB ?? 0) >= 20 && (h.hand.heroCommittedBB ?? 99) <= 1).length}`);
