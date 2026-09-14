// Measurement-lens probe over one round folder (default: the AnteUp 1.8.0 export).
// Usage: ROUND_DIR=<folder> node research/swarm-2026-09-13/measure-probe.mjs
import { loadAll, hands, bb100, spread, f1, pad, padE, isActed } from '../../scripts/fleet-round/lib.mjs';

const { sessions, runs } = loadAll(process.env.ROUND_DIR ?? 'C:/Users/Krypt/Desktop/pokerai/research/swarm-2026-09-13/anteup');
const EXCLUDE = new Set((process.env.EXCLUDE ?? '').split(',').filter(Boolean));
const all = [...sessions.values()].filter((s) => !EXCLUDE.has(s.id));
const userOf = (s) => s.user.replace('folder:', '');

// ── A. inventory ─────────────────────────────────────────────────────────
console.log('A. SESSIONS');
console.log(padE('id', 21) + padE('user', 12) + padE('ver', 6) + padE('hash', 17) + padE('style', 13) + padE('tuning', 60) + pad('reads', 6) + pad('bluff', 6) + padE(' pack', 14) + padE('blinds', 11) + pad('cpb', 6) + pad('cfgSeats', 9) + pad('hands', 6) + pad('min', 5) + pad('h/hr', 6) + padE('  stop', 20) + pad('limitsEv', 9));
const hashTuning = new Map();
for (const s of all) {
  const st = s.start ?? {};
  const hs = hands(s);
  const end = s.events.find((e) => e.kind === 'session-end');
  const stop = s.events.find((e) => e.kind === 'stop');
  const mins = end ? (end.at - st.at) / 60000 : (s.events.at(-1).at - st.at) / 60000;
  const limitsEv = s.events.filter((e) => e.kind === 'limits').length;
  console.log(padE(s.id, 21) + padE(userOf(s), 12) + padE(st.appVersion, 6) + padE(st.strategyHash, 17) + padE(st.style, 13) + padE(JSON.stringify(st.tuning), 60) + pad(st.useOpponentReads ? 'on' : 'off', 6) + pad(String(st.bluff), 6) + padE(' ' + st.strategyPack, 14) + padE(st.blinds, 11) + pad(st.chipsPerBB, 6) + pad(st.seats, 9) + pad(hs.length, 6) + pad(mins.toFixed(0), 5) + pad(mins > 0 ? ((hs.length / mins) * 60).toFixed(0) : '-', 6) + padE('  ' + (stop?.kind ?? (end ? 'end' : 'none')), 20) + pad(limitsEv, 9));
  const k = st.strategyHash;
  const v = hashTuning.get(k) ?? new Set();
  v.add(`${JSON.stringify(st.tuning)}|reads=${st.useOpponentReads}|bluff=${st.bluff}|pack=${st.strategyPack}`);
  hashTuning.set(k, v);
}
console.log('\nstrategyHash -> distinct (tuning, reads, bluff, pack) combos (must be exactly 1 each if tuning is hashed):');
for (const [k, v] of hashTuning) console.log('  ', k, [...v].join('  ||  '));

// ── B. event kinds ───────────────────────────────────────────────────────
console.log('\nB. EVENT KINDS');
const kinds = {};
for (const s of all) for (const e of s.events) { const k = e.kind + (e.what ? ':' + e.what : '') + (e.kind === 'skip' ? ':' + e.why : '') + (e.kind === 'stop' ? ':' + e.kind2 : ''); kinds[k] = (kinds[k] || 0) + 1; }
for (const [k, v] of Object.entries(kinds).sort((a, b) => b[1] - a[1])) console.log(pad(v, 7), k);
const stops = {};
for (const s of all) for (const e of s.events) if (e.kind === 'stop') { const k = `${e.kind} ${JSON.stringify(Object.keys(e).filter((x) => !['at', 't', 'seq', 'kind'].includes(x)))} ${String(e.message ?? '').slice(0, 70)}`; stops[k] = (stops[k] || 0) + 1; }
console.log('stops:'); for (const [k, v] of Object.entries(stops)) console.log('  ', v, k);

// ── C. integrity traps ───────────────────────────────────────────────────
console.log('\nC. INTEGRITY TRAPS');
const posStat = new Map();
let corruptFoldOnly = 0, foldOnly = 0, phantomAll = 0, phantomAllBB = 0, phantomNoAllIn = 0, phantomNoAllInBB = 0;
const allinHands = [];
let drift = 0; const driftList = [];
let noEnd = 0; const bigStack = [];
const results = []; const resultsBySess = new Map();
for (const s of all) {
  const hs = hands(s);
  if (!hs.length) continue;
  const sum = hs.reduce((a, h) => a + (h.hand.resultBB ?? 0), 0);
  const lastNet = hs.at(-1).hand.netBB;
  const run = runs.get(s.id);
  if (Math.abs(sum - lastNet) > 2) { drift++; driftList.push(`${s.id} sum=${f1(sum)} lastNet=${f1(lastNet)} run=${f1(run?.netBB)}`); }
  if (!s.events.some((e) => e.kind === 'session-end')) noEnd++;
  for (const h of hs) {
    const r = h.hand.resultBB ?? 0, c = h.hand.heroCommittedBB ?? NaN;
    results.push(r); (resultsBySess.get(s.id) ?? resultsBySess.set(s.id, []).get(s.id)).push(r);
    if ((h.hand.stackBB ?? 0) > 400) bigStack.push(`${s.id} hand ${h.hand.n} stack ${h.hand.stackBB} result ${r}`);
    const d = h.decisions;
    if (d.length === 1 && d[0].street === 'preflop' && d[0].action === 'FOLD') {
      foldOnly++;
      const p = d[0].position;
      const ps = posStat.get(p) ?? { n: 0, sum: 0, vals: {}, com: 0, comNonZero: 0 };
      ps.n++; ps.sum += r; ps.vals[r] = (ps.vals[r] || 0) + 1; ps.com += c || 0; if (c > 0.01) ps.comNonZero++;
      posStat.set(p, ps);
      if (Math.abs(r) > 3 || c > 3) corruptFoldOnly++;
    }
    const hasAllIn = d.some((x) => x.action === 'ALL-IN' || (x.sizeBB && x.stackBB && x.sizeBB >= 0.9 * x.stackBB)) || h.actions.some((a) => a.played?.action === 'ALL-IN');
    if (r >= 20 && c <= 1) { phantomAll++; phantomAllBB += r; if (!hasAllIn) { phantomNoAllIn++; phantomNoAllInBB += r; } }
    if (hasAllIn) allinHands.push({ id: s.id, n: h.hand.n, r, c, maxPot: h.maxPot, dec: d.map((x) => `${x.street}:${x.action}${x.sizeBB ? x.sizeBB : ''}`).join(' ') });
  }
}
console.log('C1 blind attribution (fold-only hands; expected BB -1.00, SB -0.50, others 0.00; heroCommittedBB should be >0 on BB/SB from 1.8.0):');
for (const [p, ps] of [...posStat].sort()) console.log(`   ${padE(p, 4)} n=${pad(ps.n, 4)} mean=${(ps.sum / ps.n).toFixed(3)}  committed mean=${(ps.com / ps.n).toFixed(2)} (nonzero ${ps.comNonZero})  values=${JSON.stringify(ps.vals)}`);
console.log(`C2 stack-read corruption: fold-only hands with |result|>3 or committed>3: ${corruptFoldOnly}/${foldOnly}`);
console.log(`C3 phantom wins (result>=20 & committed<=1): ${phantomAll} (${f1(phantomAllBB)}bb); of which NO all-in/raise-for-stack decision: ${phantomNoAllIn} (${f1(phantomNoAllInBB)}bb)`);
console.log(`C4 all-in hands (${allinHands.length}) — heroCommittedBB vs result:`);
for (const a of allinHands) console.log(`   ${a.id} h${a.n} result=${f1(a.r)} committed=${f1(a.c)} maxPot=${f1(a.maxPot)}  ${a.dec.slice(0, 70)}`);
console.log('C5 rebuys:');
for (const s of all) {
  const evs = s.events;
  for (let i = 0; i < evs.length; i++) {
    const e = evs[i];
    if (e.kind !== 'rebuy') continue;
    let prevHand = null, nextHand = null;
    for (let j = i - 1; j >= 0; j--) if (evs[j].kind === 'hand') { prevHand = evs[j]; break; }
    for (let j = i + 1; j < evs.length; j++) if (evs[j].kind === 'hand') { nextHand = evs[j]; break; }
    console.log(`   ${s.id} seq${e.seq} ${JSON.stringify(Object.fromEntries(Object.entries(e).filter(([k]) => !['at', 't', 'seq', 'kind'].includes(k))))}  prevHand ${prevHand ? `${((e.at - prevHand.at) / 1000).toFixed(1)}s before` : '-'} nextHand ${nextHand ? `${((nextHand.at - e.at) / 1000).toFixed(1)}s after` : '-'}`);
  }
}
console.log('C6 bust halts / seat-emptied-unexplained:');
for (const s of all) {
  const stop = s.events.find((e) => e.kind === 'stop');
  const obs = s.events.filter((e) => e.kind === 'observation' && e.what === 'seat-emptied-unexplained');
  if ((stop && /no chips readable|busted|seat/i.test(stop.message ?? '')) || obs.length) {
    const hs = hands(s); const last = hs.at(-1);
    console.log(`   ${s.id} stop=${stop?.kind}/${String(stop?.message).slice(0, 60)} obs=${obs.length} lastHand result=${f1(last?.hand.resultBB)} committed=${f1(last?.hand.heroCommittedBB)} maxPot=${f1(last?.maxPot)}`);
  }
}
console.log(`C7 failed blind read: hands with stackBB>400: ${bigStack.length}`); for (const b of bigStack.slice(0, 8)) console.log('   ', b);
console.log(`C8 drift |sum(resultBB)-lastNet|>2: ${drift}`); for (const d of driftList) console.log('   ', d);
console.log(`C9 sessions with hands but no session-end: ${noEnd}`);
const sp = bb100(results);
console.log(`C10 per-hand: n=${sp.n} mean=${sp.mean.toFixed(3)} sd=${sp.sd.toFixed(2)} bb/100=${f1(sp.rate)} ±${f1(sp.ci)}`);
const sorted = [...results].sort((a, b) => a - b);
const varTot = results.reduce((a, r) => a + (r - sp.mean) ** 2, 0);
const top5 = sorted.slice(0, 3).concat(sorted.slice(-2));
console.log(`    largest |results|: ${sorted.slice(0, 5).map(f1).join(', ')} ... ${sorted.slice(-5).map(f1).join(', ')}; share of variance in 10 largest-|r|: ${(([...results].sort((a, b) => Math.abs(b - sp.mean) - Math.abs(a - sp.mean)).slice(0, 10).reduce((a, r) => a + (r - sp.mean) ** 2, 0)) / varTot * 100).toFixed(0)}%`);

// ── D. hand-history coverage ────────────────────────────────────────────
console.log('\nD. HAND-HISTORY COVERAGE (1.8.0 events)');
let hStart = 0, hEnd = 0, acts = 0, cards = 0, heroHands = 0;
const closedBy = {}; let rakeNull = 0, rakeSet = 0; const rakeNullWhy = {}; const rakes = []; const rakeByStake = new Map();
const seatsAtDeal = {}; const stackAvg = [];
let limpHands = 0, limpCount = 0;
for (const s of all) {
  const hs = hands(s); heroHands += hs.length;
  const stake = s.start?.blinds;
  const evs = s.events;
  const starts = evs.filter((e) => e.kind === 'hand-start');
  hStart += starts.length; hEnd += evs.filter((e) => e.kind === 'hand-end').length;
  acts += evs.filter((e) => e.kind === 'act').length; cards += evs.filter((e) => e.kind === 'cards').length;
  for (const e of starts) {
    const n = e.seats?.length ?? 0; seatsAtDeal[n] = (seatsAtDeal[n] || 0) + 1;
    const st = (e.seats ?? []).map((x) => x.stackBB ?? x.stack).filter(Number.isFinite);
    if (st.length) stackAvg.push(st.reduce((a, b) => a + b, 0) / st.length);
  }
  // limps per hand from the act stream
  let cur = null, raised = false, limps = 0;
  for (const e of evs) {
    if (e.kind === 'hand-start') { if (cur !== null) { limpHands++; limpCount += limps; } cur = e.hand; raised = false; limps = 0; }
    if (e.kind === 'act' && e.street === 'preflop') { if (e.action === 'RAISE' || e.action === 'ALL-IN') raised = true; else if (e.action === 'CALL' && !raised) limps++; }
  }
  if (cur !== null) { limpHands++; limpCount += limps; }
  for (const e of evs) {
    if (e.kind !== 'hand-end') continue;
    closedBy[e.closedBy] = (closedBy[e.closedBy] || 0) + 1;
    if (e.rakeBB == null) {
      rakeNull++;
      const anyNull = (e.results ?? []).some((r) => r.deltaBB == null);
      const sum = (e.results ?? []).reduce((a, r) => a + (r.deltaBB ?? 0), 0);
      const why = e.closedBy !== 'award' ? `closedBy=${e.closedBy}` : anyNull ? 'a seat unreadable' : sum > 0.01 ? `table gained ${f1(sum)}bb` : 'other';
      rakeNullWhy[why] = (rakeNullWhy[why] || 0) + 1;
    } else { rakeSet++; rakes.push(e.rakeBB / Math.max(e.potBB, 0.01)); (rakeByStake.get(stake) ?? rakeByStake.set(stake, []).get(stake)).push({ rake: e.rakeBB, pot: e.potBB }); }
  }
}
console.log(`hero hand events ${heroHands}; hand-start ${hStart}; hand-end ${hEnd}; act ${acts}; cards ${cards}`);
console.log('closedBy:', closedBy);
console.log(`rakeBB set ${rakeSet} / null ${rakeNull} (${((rakeNull / (rakeSet + rakeNull)) * 100).toFixed(0)}% null); null reasons:`, rakeNullWhy);
const rs = [...rakes].sort((a, b) => a - b);
if (rs.length) console.log(`rake/pot where set: p10 ${(rs[Math.floor(rs.length * 0.1)] * 100).toFixed(1)}% p50 ${(rs[Math.floor(rs.length * 0.5)] * 100).toFixed(1)}% p90 ${(rs[Math.floor(rs.length * 0.9)] * 100).toFixed(1)}%`);
for (const [k, v] of rakeByStake) console.log(`   ${k}: n=${v.length} Σrake/Σpot=${((v.reduce((a, x) => a + x.rake, 0) / v.reduce((a, x) => a + x.pot, 0)) * 100).toFixed(1)}%`);
console.log('seats at deal (from hand-start):', seatsAtDeal);
if (stackAvg.length) { const sa = spread(stackAvg); console.log(`avg table stack at deal: mean ${sa.mean.toFixed(1)}bb sd ${sa.sd.toFixed(1)}`); }
console.log(`limps per hand (act stream): ${(limpCount / Math.max(limpHands, 1)).toFixed(2)} over ${limpHands} hands`);

// ── E. decision.villains vs live count from the act stream ──────────────
console.log('\nE. decision.villains vs act-stream live count (preflop)');
const mism = { plain: { n: 0, bad: 0, over: 0 }, facingRaise: { n: 0, bad: 0, over: 0 }, threeBetPlus: { n: 0, bad: 0, over: 0 } };
for (const s of all) {
  const evs = s.events;
  let roster = null, folded = new Set(), heroName = s.start?.hero;
  for (const e of evs) {
    if (e.kind === 'hand-start') { roster = e.seats ?? []; folded = new Set(); }
    if (e.kind === 'act' && e.action === 'FOLD') folded.add(e.seat);
    if (isActed(e) && e.street === 'preflop' && roster) {
      const live = roster.filter((x) => !x.hero && x.name !== heroName && !folded.has(x.seat)).length;
      const bucket = e.facingThreeBet ? 'threeBetPlus' : e.facingPreflopRaise ? 'facingRaise' : 'plain';
      mism[bucket].n++; if (e.villains !== live) { mism[bucket].bad++; if (e.villains > live) mism[bucket].over++; }
    }
  }
}
for (const [k, v] of Object.entries(mism)) console.log(`   ${padE(k, 13)} n=${pad(v.n, 4)} mismatch=${pad(v.bad, 4)} (over-counted ${v.over})  ${v.n ? ((v.bad / v.n) * 100).toFixed(0) : '-'}%`);

// ── F. opponent reads: which decisions consumed one ─────────────────────
console.log('\nF. OPPONENT READS');
for (const s of all) {
  const decs = s.events.filter(isActed);
  const applied = decs.filter((d) => (d.reasons ?? []).some((r) => /\(\d+ hands\)/.test(r)));
  const withOpp = decs.filter((d) => (d.opponents ?? []).length);
  const labels = {}; for (const d of decs) for (const o of d.opponents ?? []) labels[o.label ?? 'null'] = (labels[o.label ?? 'null'] || 0) + 1;
  const known = decs.filter((d) => (d.opponents ?? []).some((o) => o.hands >= 40)).length;
  console.log(`   ${s.id} reads=${s.start?.useOpponentReads ? 'on ' : 'off'} decisions=${decs.length} withOpponentsList=${withOpp.length} anyVillain>=40h=${known} readAppliedByReasonText=${applied.length} labels=${JSON.stringify(labels)}`);
}

// ── G. table size: settings vs live ─────────────────────────────────────
console.log('\nG. TABLE SIZE settings.seats vs decision.villains+1 (first preflop decision per hand)');
const tbl = {};
for (const s of all) for (const h of hands(s)) { const d = h.decisions.find((x) => x.street === 'preflop'); if (!d) continue; const k = `cfg ${s.start.seats} -> live ${d.villains + 1}`; tbl[k] = (tbl[k] || 0) + 1; }
for (const [k, v] of Object.entries(tbl).sort()) console.log('   ', pad(v, 4), k);

// ── H. keys ─────────────────────────────────────────────────────────────
console.log('\nH. KEYS');
const s0 = all.find((s) => hands(s).length > 5);
const h0 = hands(s0).find((h) => h.decisions.length);
console.log('hand:', Object.keys(h0.hand).join(','));
console.log('decision:', Object.keys(h0.decisions[0]).join(','));
const act0 = s0.events.find((e) => e.kind === 'action'); console.log('action:', JSON.stringify(act0).slice(0, 400));
const hs0 = s0.events.find((e) => e.kind === 'hand-start'); console.log('hand-start:', JSON.stringify(hs0).slice(0, 500));
const a0 = s0.events.find((e) => e.kind === 'act'); console.log('act:', JSON.stringify(a0));
const he0 = s0.events.find((e) => e.kind === 'hand-end'); console.log('hand-end:', JSON.stringify(he0).slice(0, 600));
const sk0 = all.flatMap((s) => s.events).find((e) => e.kind === 'skip'); console.log('skip:', JSON.stringify(sk0));
