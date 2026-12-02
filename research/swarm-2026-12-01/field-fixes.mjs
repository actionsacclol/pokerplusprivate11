// Read-only regression checks for the fixes memory marks "field-unverified". ROUND_DIR=<stage> node field-fixes.mjs
import fs from 'node:fs';
import path from 'node:path';
import { loadAll, hands, DIR } from '../../scripts/fleet-round/lib.mjs';
const { sessions } = loadAll();
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : 'n/a'), f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : 'n/a');
const padE = (s, w) => String(s).padEnd(w), pad = (s, w) => String(s).padStart(w);
const AGG = new Set(['RAISE', 'BET', 'ALL-IN']);
// "1.8.0" is two builds: real 1.8.0 and the first 1.9.0 builds (stale version string, shipped 2026-09-13). Split on date.
const REL190 = Date.parse('2026-09-13T20:00:00Z');
const vOf = (s) => { const v = s.start?.appVersion ?? '?'; return v === '1.8.0' ? ((s.start.at ?? 0) < REL190 ? '1.8.0 <=09-13' : '1.8.0 >=09-14') : v; };
const tally = () => new Map();
const inc = (m, k, n = 1) => m.set(k, (m.get(k) ?? 0) + n);

function hh(s) {
  const m = new Map();
  for (const e of s.events) {
    if (e.kind === 'hand-start') m.set(e.hand, { n: e.hand, start: e, acts: [], end: null, cards: [] });
    else if (e.kind === 'act') m.get(e.hand)?.acts.push(e);
    else if (e.kind === 'cards') m.get(e.hand)?.cards.push(e);
    else if (e.kind === 'hand-end') { const h = m.get(e.hand); if (h) h.end = e; }
  }
  return [...m.values()].sort((a, b) => a.start.at - b.start.at);
}
const findHH = (list, at) => { let best = null; for (const h of list) { if (h.start.at <= at + 1500) best = h; else break; } return best; };

const T1 = {}, T1b = {}, T2 = {}, T4 = {}, T5 = {}, T6 = {}, T7 = {}, T8 = {}, T9 = {}, T3 = {}, TM = {};
for (const s of sessions.values()) {
  const v = vOf(s), hero = s.start?.hero, list = hh(s), hs = hands(s);
  const tm = (TM[v] ??= { sess: 0, assistant: 0, assistantDec: 0, mcpActs: 0, handsInAssistant: 0, sinceLast: 0, acts: 0, thinkMs: 0 });
  tm.sess++;
  if (s.start?.mode === 'assistant') { tm.assistant++; tm.assistantDec += s.events.filter((e) => e.kind === 'decision').length; tm.handsInAssistant += hs.length; }
  for (const e of s.events) { if (e.kind === 'observation' && /^mcp-/.test(e.what ?? '')) tm.mcpActs++; if (e.kind === 'act' && e.action !== 'POST') { tm.acts++; if (e.sinceLastMs != null) tm.sinceLast++; if (e.thinkMs != null) tm.thinkMs++; } }
  // T8
  const t8 = (T8[v] ??= { sess: 0, withHands: 0, cpb1: 0, cpb1Hands: 0, blindsNull: 0, blindStops: [], stakeStops: 0, stops: 0 });
  t8.sess++; if (hs.length) t8.withHands++;
  if (hs.length && s.start?.chipsPerBB === 1) { t8.cpb1++; t8.cpb1Hands += hs.length; }
  if (hs.length && !s.start?.blinds) t8.blindsNull++;
  for (const e of s.events) if (e.kind === 'stop') { t8.stops++; if (/Could not read the blinds/.test(e.message ?? '')) t8.blindStops.push(`${s.id} hands=${e.handsPlayed} net=${f1(e.netBB)} blinds=${s.start?.blinds} t=${Math.round(e.t / 1000)}s`); if (/stake changed/.test(e.message ?? '')) t8.stakeStops++; }
  // T9
  const t9 = (T9[v] ??= { limitsEvents: 0, slStops: [], edits: [] });
  for (const e of s.events) {
    if (e.kind === 'limits') { t9.limitsEvents++; const stop = s.events.find((q) => q.kind === 'stop'); t9.edits.push(`${s.id} t=${Math.round(e.t / 1000)}s stopLoss=${e.stopLossBB} stopWin=${e.stopWinBB} maxHands=${e.maxHands} | session then: hands=${hs.length}, stop="${(stop?.message ?? 'none').slice(0, 60)}" at t=${stop ? Math.round(stop.t / 1000) : '?'}s net=${f1(stop?.netBB)}`); }
    if (e.kind === 'stop' && /stop-loss|stop-win/i.test(e.message ?? '')) t9.slStops.push(`${s.id} "${e.message}" limit=${s.start?.limits?.stopLossBB} hands=${e.handsPlayed} chipsPerBB=${s.start?.chipsPerBB} blinds=${s.start?.blinds}`);
  }
  // T3
  const t3 = (T3[v] ??= { rebuys: 0, notes: tally(), handEndFunded: 0, handEnds: 0, matchedPot: 0, actAfterAllIn: 0, foldAfterRiverCall: 0, potLtMatched: 0, hhHands: 0 });
  for (const e of s.events) if (e.kind === 'rebuy') { t3.rebuys++; inc(t3.notes, e.note ?? '(none)'); }
  for (const h of list) {
    t3.hhHands++;
    if (h.end) { t3.handEnds++; if ('matchedPotBB' in h.end) t3.matchedPot++; if ((h.end.results ?? []).some((r) => (r.fundedBB ?? 0) > 0)) t3.handEndFunded++; if ((h.end.matchedPotBB ?? 0) > (h.end.potBB ?? 0) + 0.05) t3.potLtMatched++; }
    const allin = new Set(), rivCall = new Set();
    for (const a of h.acts) {
      if (allin.has(a.seat) && a.action !== 'POST') t3.actAfterAllIn++;
      if (a.action === 'FOLD' && rivCall.has(a.seat)) t3.foldAfterRiverCall++;
      if (a.action === 'ALL-IN') allin.add(a.seat);
      if (a.street === 'river' && a.action === 'CALL') rivCall.add(a.seat);
    }
  }
  // T7 over ALL decisions (assistant ones too): the label is computed either way
  for (const x of s.events) {
    if (x.kind !== 'decision') continue;
    const g7 = (T7[v] ??= { post: 0, pairedBoard: 0, pairedNoHeroPair: 0, bad: 0, ex: [], good: [] });
    if (x.street !== 'preflop' && x.board?.length >= 3 && x.hero?.length === 2) {
      g7.post++;
      const br = x.board.map((c) => c[0]), hr = x.hero.map((c) => c[0]);
      const paired = new Set(br).size < br.length;
      const heroPairs = hr[0] === hr[1] || hr.some((r) => br.includes(r));
      if (paired) g7.pairedBoard++;
      if (paired && !heroPairs) { g7.pairedNoHeroPair++; if (g7.good.length < 4) g7.good.push(`${x.hero.join('')} on ${x.board.join('')} -> "${x.handLabel}"`); }
      if (!heroPairs && /\b(top pair|second pair|middle pair|bottom pair|weak pair|overpair|two pair|trips|set)\b/i.test(x.handLabel ?? '') && !/board/i.test(x.handLabel ?? '')) { g7.bad++; if (g7.ex.length < 4) g7.ex.push(`${s.id} ${x.hero.join('')} on ${x.board.join('')} -> "${x.handLabel}" ${x.action}`); }
    }
  }
  let first = true;
  for (const h of hs) {
    const d = h.decisions;
    const hx = d.length ? findHH(list, d[0].at) : null;
    // T1
    if (d.length === 1 && d[0].street === 'preflop' && d[0].action === 'FOLD' && hx && hx.end && hx.end.at >= d[0].at - 1500) {
      const posts = hx.acts.filter((a) => a.action === 'POST' && a.name === hero);
      const post = posts.reduce((a, b) => a + (b.amountBB ?? 0), 0);
      const cls = post === 0 ? 'no post (expect 0.00)' : Math.abs(post - 0.5) < 0.01 ? 'SB post (expect -0.50)' : Math.abs(post - 1) < 0.01 ? 'BB post (expect -1.00)' : `other post`;
      const g = ((T1[v] ??= {})[cls] ??= { n: 0, sum: 0, exact: 0, zero: 0, zeroFirst: 0, pos: 0, posSum: 0, hhSum: 0, hhN: 0 });
      const r = h.hand.resultBB ?? 0;
      g.n++; g.sum += r; if (Math.abs(r + post) < 0.011) g.exact++; if (Math.abs(r) < 0.011) { g.zero++; if (first) g.zeroFirst++; } if (r > 0.011) { g.pos++; g.posSum += r; }
      const hd = hx.end.results?.find((x) => x.name === hero)?.deltaBB; if (Number.isFinite(hd)) { g.hhSum += hd; g.hhN++; }
    }
    first = false;
    // T1b
    if (hx?.end && d.length) {
      const hd = hx.end.results?.find((x) => x.name === hero)?.deltaBB;
      if (Number.isFinite(hd)) { const g = (T1b[v] ??= { n: 0, agree: 0, absDiff: 0, big: 0 }); g.n++; const df = Math.abs(hd - (h.hand.resultBB ?? 0)); if (df < 0.06) g.agree++; g.absDiff += df; if (df > 5) g.big++; }
    }
    for (const x of d) {
      // T5
      const g5 = (T5[v] ??= { n: 0, over: 0, overFold: 0, capped: 0, uncapped: 0, neither: 0, ex: [] });
      if ((x.toCallBB ?? 0) > 0) {
        g5.n++;
        if (x.toCallBB > (x.stackBB ?? Infinity) + 0.05 && x.stackBB > 0) {
          g5.over++; if (x.action === 'FOLD') g5.overFold++;
          const unc = x.toCallBB / (x.potBB + x.toCallBB), cap = x.stackBB / (x.potBB - (x.toCallBB - x.stackBB) + x.stackBB);
          const du = Math.abs(unc - x.requiredEquity), dc = Math.abs(cap - x.requiredEquity);
          const distinguishable = Math.abs(unc - cap) > 0.01;
          if (!distinguishable || Math.min(du, dc) > 0.01) g5.neither++; else if (dc < du) g5.capped++; else g5.uncapped++;
          if (g5.ex.length < 3 && distinguishable) g5.ex.push(`${s.id} ${x.street} ${x.hero?.join('')} toCall=${x.toCallBB} stack=${x.stackBB} pot=${x.potBB} req=${x.requiredEquity} (uncapped ${f2(unc)}, capped ${f2(cap)}) eq=${x.equity} ${x.action}`);
        }
      }
    }
    // T4
    const pf = d.filter((x) => x.street === 'preflop');
    if (pf.length >= 2 && AGG.has(pf[0].action) && hx) {
      const x = pf[1];
      const folded = new Set(hx.acts.filter((a) => a.action === 'FOLD' && a.at <= x.at).map((a) => a.seat));
      const dealt = (hx.start.seats ?? []).filter((q) => !q.hero && q.position).map((q) => q.seat);
      const live = dealt.filter((q) => !folded.has(q)).length;
      const g = (T4[v] ??= { n: 0, vSum: 0, liveSum: 0, over: 0, exact: 0, v1: 0, dist: tally(), prem: [] });
      g.n++; g.vSum += x.villains ?? 0; g.liveSum += live; if ((x.villains ?? 0) > live) g.over++; if (x.villains === live) g.exact++; if (x.villains === 1) g.v1++; inc(g.dist, `${x.villains} rec / ${live} hist`);
      if (x.hero && x.hero[0][0] === x.hero[1][0] && 'AK'.includes(x.hero[0][0])) g.prem.push(`${x.hero.join('')} v=${x.villains} live=${live} eq=${f2(x.equity)} ${x.action}`);
    }
    // T6
    for (const a of h.actions) {
      if (!a.preset || !['RAISE', 'BET'].includes(a.played?.action)) continue;
      const hx2 = findHH(list, a.at); if (!hx2) continue;
      const obsAct = hx2.acts.filter((q) => q.name === hero && q.street === a.street && ['RAISE', 'BET', 'ALL-IN'].includes(q.action) && Math.abs(q.at - a.at) < 6000).sort((p, q) => Math.abs(p.at - a.at) - Math.abs(q.at - a.at))[0];
      const kind = `${a.street === 'preflop' ? 'preflop' : 'postflop'} ${a.played.action} ${/pot/i.test(a.preset) ? 'pot-%' : /bb/i.test(a.preset) ? 'N-BB' : 'other'}`;
      const g = ((T6[v] ??= {})[kind] ??= { n: 0, matched: 0, ok: 0, under: 0, over: 0, diffs: [], ex: [] });
      g.n++;
      if (obsAct) {
        g.matched++; const df = obsAct.toBB - a.played.exactBB; const tol = Math.max(0.6, 0.1 * obsAct.toBB);
        g.diffs.push(df / Math.max(0.5, obsAct.toBB));
        if (Math.abs(df) <= tol) g.ok++; else { if (df > 0) g.under++; else g.over++; if (g.ex.length < 3) g.ex.push(`${s.id} ${a.street} preset="${a.preset}" logged exactBB=${a.played.exactBB} observed toBB=${obsAct.toBB}`); }
      }
    }
  }
  // T2 position constancy from frames (raw folders only)
  const fp = path.join(DIR, s.id, 'frames.jsonl');
  if (fs.existsSync(fp) && fs.statSync(fp).size > 0 && list.length) {
    const g = (T2[v] ??= { hands: 0, rotated: 0, heroRot: 0, seatHandPairs: 0, seatRot: 0, frames: 0, dealerMoves: 0, decHands: 0, decPosChange: 0, ex: [] });
    const frames = fs.readFileSync(fp, 'utf8').trim().split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    let fi = 0;
    for (const h of list) {
      if (!h.end) continue;
      const seen = new Map(); const dealers = new Set(); let n = 0;
      while (fi < frames.length && frames[fi].at < h.start.at) fi++;
      let j = fi;
      for (; j < frames.length && frames[j].at <= h.end.at; j++) {
        const fr = frames[j];
        const inHand = fr.st !== 'no-hand'; // superseded by field-poslock.mjs for the detailed read
        if (!inHand) continue;
        n++;
        fr.s.forEach((q, i) => {
          if (!q[0] || q[5].includes('e')) return;
          if (q[5].includes('D')) dealers.add(i);
          if (!q[6]) return;
          const k = `${i}|${q[0]}`; const st = seen.get(k) ?? { set: new Set(), hero: q[5].includes('h') }; st.set.add(q[6]); seen.set(k, st);
        });
      }
      if (n < 3) continue;
      g.hands++; g.frames += n;
      let rot = false, hrot = false;
      for (const [k, st] of seen) { g.seatHandPairs++; if (st.set.size > 1) { g.seatRot++; rot = true; if (st.hero) hrot = true; if (g.ex.length < 4) g.ex.push(`${s.id} H${h.n} seat ${k}: ${[...st.set].join(' -> ')}`); } }
      if (rot) g.rotated++; if (hrot) g.heroRot++; if (dealers.size > 1) g.dealerMoves++;
    }
    // decision-level: hero position / villainPosition constant per engine handId
    const byHand = new Map();
    for (const e of s.events) if (e.kind === 'decision' && e.handId != null) { const q = byHand.get(e.handId) ?? { pos: new Set() }; if (e.position) q.pos.add(e.position); byHand.set(e.handId, q); }
    for (const q of byHand.values()) { g.decHands++; if (q.pos.size > 1) g.decPosChange++; }
  }
}
const med = (xs) => { const a = [...xs].sort((p, q) => p - q); return a.length ? a[Math.floor(a.length / 2)] : NaN; };
const builds = [...new Set([...sessions.values()].map(vOf))].sort();
console.log(`STAGE ${DIR}\ncohorts: ${builds.join(' | ')}   ("1.8.0 >=09-14" may be 1.9.0 builds reporting a stale version string)`);
console.log('\nT0 MODES');
for (const v of builds) { const g = TM[v]; console.log(`  ${padE(v, 14)} sessions ${g.sess}, assistant-mode ${g.assistant} (decisions ${g.assistantDec}, hand events ${g.handsInAssistant}), mcp-act observations ${g.mcpActs}; non-post acts ${g.acts}: sinceLastMs set ${g.sinceLast} (${f1((g.sinceLast / Math.max(1, g.acts)) * 100)}%), thinkMs set ${g.thinkMs}`); }
console.log('\nT1 BLIND CARRY — fold-only hands grouped by what hero actually POSTED (hand-history), booked hand.resultBB');
for (const v of builds) for (const [k, g] of Object.entries(T1[v] ?? {}).sort()) console.log(`  ${padE(v, 14)} ${padE(k, 24)} n=${pad(g.n, 5)} mean=${pad(f2(g.sum / g.n), 6)}  ==-post ${pad(f1((g.exact / g.n) * 100), 5)}%  ==0 ${pad(g.zero, 4)} (first hand of session: ${g.zeroFirst})  >0: ${g.pos} hands, +${f1(g.posSum)}bb  | history ledger mean=${f2(g.hhSum / g.hhN)}`);
console.log('\nT1b LEDGER AGREEMENT — autopilot hand.resultBB vs hand-history hero deltaBB (hands with a decision)');
for (const v of builds) { const g = T1b[v]; if (g) console.log(`  ${padE(v, 14)} n=${pad(g.n, 5)} agree(<=0.05bb) ${f1((g.agree / g.n) * 100)}%  mean |diff| ${f2(g.absDiff / g.n)}bb  |diff|>5bb: ${g.big}`); }
console.log('\nT2 POSITION LOCK — frames.jsonl, per hand: does any occupied seat carry more than one position label while cards are out?');
for (const v of builds) { const g = T2[v]; if (g) { console.log(`  ${padE(v, 14)} hands ${g.hands} (${g.frames} in-hand frames): a seat changed label in ${g.rotated} hands (${f1((g.rotated / Math.max(1, g.hands)) * 100)}%), hero's own label in ${g.heroRot}; seat-hand pairs ${g.seatHandPairs}, rotated ${g.seatRot}; dealer flag on >1 seat in ${g.dealerMoves} hands; decision.position changed inside an engine hand: ${g.decPosChange}/${g.decHands}`); for (const e of g.ex) console.log('         ' + e); } }
console.log('\nT3 TOP-UPS / BUILDER RULES');
for (const v of builds) { const g = T3[v]; if (g) console.log(`  ${padE(v, 14)} rebuy events ${g.rebuys} ${JSON.stringify([...g.notes])}  history hands ${g.hhHands}, hand-ends ${g.handEnds}, with matchedPotBB ${g.matchedPot}, with fundedBB>0 ${g.handEndFunded}, matched>pot ${g.potLtMatched};  act after ALL-IN by same seat ${g.actAfterAllIn};  FOLD after river CALL ${g.foldAfterRiverCall}`); }
console.log('\nT4 LIVE VILLAINS in re-raised pots — hero opened, then decides again preflop');
for (const v of builds) { const g = T4[v]; if (g) { console.log(`  ${padE(v, 14)} n=${g.n} mean recorded villains ${f2(g.vSum / g.n)} vs ${f2(g.liveSum / g.n)} un-folded by history; recorded > history ${g.over} (${f1((g.over / g.n) * 100)}%), equal ${f1((g.exact / g.n) * 100)}%`); console.log('         ' + [...g.dist].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k}: ${n}`).join(' | ')); console.log('         AA/KK: ' + g.prem.slice(0, 12).join(' ; ')); } }
console.log('\nT5 OVER-COVERING PRICE — acted decisions with toCallBB > hero stack; which price does requiredEquity match?');
for (const v of builds) { const g = T5[v]; if (g) { console.log(`  ${padE(v, 14)} facing-bet decisions ${g.n}, toCall > stack ${g.over} (FOLD ${g.overFold}); requiredEquity matches the CAPPED price ${g.capped}, the UNCAPPED price ${g.uncapped}, indistinguishable/other ${g.neither}`); for (const e of g.ex) console.log('         ' + e); } }
console.log('\nT6 PRESET SIZING — logged played.exactBB vs hero\'s observed act.toBB; "off" = beyond max(0.6bb, 10%)');
for (const v of builds) for (const [k, g] of Object.entries(T6[v] ?? {}).sort()) { console.log(`  ${padE(v, 14)} ${padE(k, 22)} clicks ${pad(g.n, 4)}, matched ${pad(g.matched, 4)}, ok ${pad(g.ok, 4)} (${f1((g.ok / Math.max(1, g.matched)) * 100)}%), logged LESS than observed ${g.under}, logged MORE ${g.over}, median rel diff ${f2(med(g.diffs))}`); for (const e of g.ex) console.log('         ' + e); }
console.log('\nT7 BOARD PAIR LABELLED AS HERO\'S — all postflop decisions; hero has no pocket pair and pairs no board card, yet the label claims a made pair+');
for (const v of builds) { const g = T7[v]; if (g) { console.log(`  ${padE(v, 14)} postflop decisions ${g.post}, paired boards ${g.pairedBoard}, paired board & hero pairs nothing ${g.pairedNoHeroPair}, mislabelled ${g.bad} (${f1((g.bad / Math.max(1, g.pairedNoHeroPair)) * 100)}% of those)`); for (const e of g.ex) console.log('         BAD  ' + e); for (const e of g.good.slice(0, 3)) console.log('         e.g. ' + e); } }
console.log('\nT8 FAILED BLIND READ');
for (const v of builds) { const g = T8[v]; if (g) { console.log(`  ${padE(v, 14)} sessions ${g.sess} (with hands ${g.withHands}); chipsPerBB==1 with hands: ${g.cpb1} sessions / ${g.cpb1Hands} hands; blinds null with hands: ${g.blindsNull}; stops ${g.stops}: "could not read the blinds" ${g.blindStops.length}, "stake changed" ${g.stakeStops}`); for (const e of g.blindStops) console.log('         ' + e); } }
console.log('\nT9 STOP-LOSS / LIMITS');
for (const v of builds) { const g = T9[v]; if (g) { console.log(`  ${padE(v, 14)} limits events ${g.limitsEvents}; stop-loss/stop-win stops ${g.slStops.length}`); for (const e of [...g.edits, ...g.slStops]) console.log('         ' + e); } }
