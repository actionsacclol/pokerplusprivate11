// Opponent-profiling dossier, scratch 3: exploit denominators from the 1.8.0
// everybody-hand-history in the AnteUp7899 export (hand-start / act / cards /
// hand-end), joined to the export's own opponent labels.
// Usage: node research/swarm-2026-09-13/op-anteup-hh.mjs
import fs from 'node:fs';

const FILE = process.env.HH_FILE ?? 'C:/Users/Krypt/Desktop/krypt-poker-AnteUp7899-2026-09-13T06-29-26.json';
const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const HERO = /krypt-poker-(.+?)-\d{4}-/.exec(FILE)[1];

// ── evaluator (same as op-label-profile) ──────────────────────────────────
const RANKS = '23456789TJQKA';
const parse = (c) => ({ r: RANKS.indexOf(c[0]), s: c[1] });
function rank5(cs) {
  const rs = cs.map((c) => c.r).sort((a, b) => b - a);
  const flush = cs.every((c) => c.s === cs[0].s);
  const uniq = [...new Set(rs)];
  let straight = false;
  if (uniq.length === 5) { if (uniq[0] - uniq[4] === 4) straight = true; else if (uniq.join() === '12,3,2,1,0') straight = true; }
  const counts = {}; for (const r of rs) counts[r] = (counts[r] || 0) + 1;
  const groups = Object.entries(counts).map(([r, n]) => [n, +r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  if (straight && flush) return 8; if (groups[0][0] === 4) return 7; if (groups[0][0] === 3 && groups[1][0] === 2) return 6;
  if (flush) return 5; if (straight) return 4; if (groups[0][0] === 3) return 3; if (groups[0][0] === 2 && groups[1][0] === 2) return 2;
  if (groups[0][0] === 2) return 1; return 0;
}
function best7(cards) {
  const cs = cards.map(parse); let best = -1;
  for (let a = 0; a < cs.length; a++) for (let b = a + 1; b < cs.length; b++) for (let c = b + 1; c < cs.length; c++) for (let d = c + 1; d < cs.length; d++) for (let e = d + 1; e < cs.length; e++) best = Math.max(best, rank5([cs[a], cs[b], cs[c], cs[d], cs[e]]));
  return best;
}
const CAT = ['high', 'pair', '2pair', 'trips', 'str', 'flush', 'boat', 'quads', 'sf'];

function labelOf(s) {
  if (!s || s.hands < 15) return 'unknown';
  const vpip = s.vpipHands / s.hands, pfr = s.pfrHands / s.hands, passive = vpip - pfr;
  if (vpip > 0.45) return passive > 0.3 ? 'calling station' : 'maniac';
  if (vpip > 0.28) return passive > 0.18 ? 'loose passive' : 'loose aggressive';
  if (vpip > 0.16) return passive > 0.1 ? 'solid' : 'tight aggressive';
  return 'rock';
}
const label = (name) => labelOf(j.opponents?.[name]);
// coarse buckets for the exploit questions
const coarse = (L) => (L === 'calling station' || L === 'loose passive') ? 'station' : (L === 'maniac' || L === 'loose aggressive') ? 'aggro' : (L === 'rock' || L === 'tight aggressive' || L === 'solid') ? 'tight' : 'unknown';

// ── build hands ────────────────────────────────────────────────────────────
const hands = [];
for (const sid of Object.keys(j.sessions)) {
  const ev = Object.values(j.sessions[sid]).sort((a, b) => a.seq - b.seq);
  const byHand = new Map();
  for (const e of ev) {
    if (!['hand-start', 'act', 'cards', 'hand-end'].includes(e.kind)) continue;
    const h = byHand.get(e.hand) ?? { sid, n: e.hand, start: null, acts: [], cards: new Map(), end: null };
    byHand.set(e.hand, h);
    if (e.kind === 'hand-start') h.start = e; else if (e.kind === 'act') h.acts.push(e); else if (e.kind === 'cards') h.cards.set(e.name, e.cards); else h.end = e;
  }
  for (const h of byHand.values()) if (h.start && h.end) hands.push(h);
}
console.log(`${HERO}: hands with start+end ${hands.length}; acts ${hands.reduce((a, h) => a + h.acts.length, 0)}; shown ${hands.reduce((a, h) => a + h.cards.size, 0)}`);

const tally = () => ({});
const bump = (t, k, f) => { const e = (t[k] ??= { n: 0, fold: 0, call: 0, raise: 0 }); e.n++; e[f]++; };
const show = (title, t, keys) => {
  console.log('\n' + title);
  for (const k of keys ?? Object.keys(t).sort()) { const e = t[k]; if (!e) continue; console.log('  ' + String(k).padEnd(18), 'n', String(e.n).padStart(4), ' fold', ((e.fold / e.n) * 100).toFixed(0).padStart(3) + '%', ' call', ((e.call / e.n) * 100).toFixed(0).padStart(3) + '%', ' raise', ((e.raise / e.n) * 100).toFixed(0).padStart(3) + '%'); }
};
const resp = (a) => (a === 'FOLD' ? 'fold' : a === 'CALL' || a === 'CHECK' ? 'call' : 'raise');

// A. limp → iso → limper response; B. steals; C. fold to c-bet by size; D. river responses; F. river bettor strength
const limpFold = tally(), limpFoldBySize = tally(), stealResp = tally(), stealRespBB = tally(), f2cb = tally(), f2cbSize = tally(), riverResp = tally(), riverRespHero = tally();
const riverCallShown = {}, riverBetShown = {}, riverCheckShown = {};
let limpedPots = 0, isoPots = 0, stealAttempts = 0, heroRiverBets = 0, heroRiverBetCalled = 0, heroRiverBetWon = 0, heroRiverBetLost = 0;
const heroRiverBetByLabel = {};

for (const h of hands) {
  const seatsIn = new Set(h.start.seats.map((s) => s.name));
  const pos = new Map(h.start.seats.map((s) => [s.name, s.position]));
  const pre = h.acts.filter((a) => a.street === 'preflop');
  // preflop walk
  let raised = false, limpers = [], firstRaiser = null, isoAct = null;
  const respondedToIso = new Set();
  let voluntaryBefore = 0;
  for (const a of pre) {
    if (a.action === 'POST') continue;
    if (!raised) {
      if (a.action === 'CALL') { limpers.push(a.name); voluntaryBefore++; }
      else if (a.action === 'RAISE' || a.action === 'ALL-IN') {
        raised = true; firstRaiser = a;
        if (limpers.length) { isoAct = a; isoPots++; }
        else if (['CO', 'BTN', 'SB'].includes(pos.get(a.name)) && voluntaryBefore === 0) { stealAttempts++; a._steal = true; }
      }
    } else if (isoAct && limpers.includes(a.name) && !respondedToIso.has(a.name) && a.name !== isoAct.name) {
      respondedToIso.add(a.name);
      const L = coarse(label(a.name));
      bump(limpFold, L, resp(a.action)); bump(limpFold, 'ALL', resp(a.action));
      const sz = isoAct.toBB <= 3.5 ? '<=3.5bb' : isoAct.toBB <= 5.5 ? '3.5-5.5bb' : '>5.5bb';
      bump(limpFoldBySize, sz, resp(a.action));
    } else if (firstRaiser?._steal && ['SB', 'BB'].includes(pos.get(a.name)) && a.name !== firstRaiser.name) {
      const L = coarse(label(a.name));
      bump(stealResp, L, resp(a.action)); bump(stealResp, 'ALL', resp(a.action));
      if (pos.get(a.name) === 'BB') bump(stealRespBB, L, resp(a.action));
    }
  }
  if (limpers.length) limpedPots++;
  // limpers who never acted again vs the iso (order-inferred fold missed?) are ignored.

  // C. flop c-bet: first flop action by the last preflop raiser is a BET
  const lastRaiser = [...pre].reverse().find((a) => a.action === 'RAISE' || a.action === 'ALL-IN')?.name;
  const flop = h.acts.filter((a) => a.street === 'flop');
  const firstBet = flop.find((a) => a.action === 'BET');
  if (firstBet && firstBet.name === lastRaiser) {
    const size = firstBet.potBB > 0 ? firstBet.amountBB / firstBet.potBB : 0;
    const sz = size < 0.4 ? '<0.4 pot' : size < 0.7 ? '0.4-0.7 pot' : '>=0.7 pot';
    const seen = new Set();
    for (const a of flop) {
      if (a.seq <= firstBet.seq || a.name === firstBet.name || seen.has(a.name)) continue;
      seen.add(a.name);
      const L = coarse(label(a.name));
      bump(f2cb, L, resp(a.action)); bump(f2cb, 'ALL', resp(a.action));
      bump(f2cbSize, sz, resp(a.action));
      if (firstBet.name === HERO) bump(f2cb, 'ALL vs HERO', resp(a.action));
    }
  }

  // D/F. river
  const river = h.acts.filter((a) => a.street === 'river');
  const board = h.end.board ?? [];
  const cat = (name) => (h.cards.get(name) && board.length === 5 ? CAT[best7([...h.cards.get(name), ...board])] : null);
  const rBet = river.find((a) => a.action === 'BET' || a.action === 'RAISE' || a.action === 'ALL-IN');
  if (rBet) {
    const seen = new Set();
    for (const a of river) {
      if (a.seq <= rBet.seq || a.name === rBet.name || seen.has(a.name)) continue;
      seen.add(a.name);
      const L = coarse(label(a.name));
      bump(riverResp, L, resp(a.action)); bump(riverResp, 'ALL', resp(a.action));
      if (rBet.name === HERO) { bump(riverRespHero, L, resp(a.action)); bump(riverRespHero, 'ALL', resp(a.action)); }
      if (a.action === 'CALL') { const c = cat(a.name); if (c) (riverCallShown[L] ??= {})[c] = ((riverCallShown[L] ??= {})[c] ?? 0) + 1; }
    }
    if (rBet.name !== HERO) { const c = cat(rBet.name); if (c) { const L = coarse(label(rBet.name)); (riverBetShown[L] ??= {})[c] = ((riverBetShown[L] ??= {})[c] ?? 0) + 1; } }
    if (rBet.name === HERO && rBet.action === 'BET') {
      heroRiverBets++;
      const heroDelta = h.end.results.find((r) => r.name === HERO)?.deltaBB ?? 0;
      const callers = river.filter((a) => a.seq > rBet.seq && a.action === 'CALL');
      if (callers.length) { heroRiverBetCalled++; if (heroDelta > 0) heroRiverBetWon++; else heroRiverBetLost++; }
      const opp = h.start.seats.filter((s) => s.name !== HERO && river.some((a) => a.name === s.name)).map((s) => coarse(label(s.name)));
      for (const L of opp) { const e = (heroRiverBetByLabel[L] ??= { bets: 0, called: 0, wonCalled: 0 }); e.bets++; if (callers.length) { e.called++; if (heroDelta > 0) e.wonCalled++; } }
    }
  }
}
console.log(`limped pots ${limpedPots} (${((limpedPots / hands.length) * 100).toFixed(0)}% of hands); iso-raised limped pots ${isoPots}; steal attempts (CO/BTN/SB first in) ${stealAttempts}`);
show('A. Limper response to an iso-raise, by limper type', limpFold, ['tight', 'station', 'aggro', 'unknown', 'ALL']);
show('   ...by iso size (raise-to)', limpFoldBySize);
show('B. Blind response to a CO/BTN/SB steal (SB+BB), by blind type', stealResp, ['tight', 'station', 'aggro', 'unknown', 'ALL']);
show('   BB only', stealRespBB, ['tight', 'station', 'aggro', 'unknown']);
show('C. Response to a flop c-bet, by responder type', f2cb, ['tight', 'station', 'aggro', 'unknown', 'ALL', 'ALL vs HERO']);
show('   ...by c-bet size', f2cbSize);
show('D. Response to a river bet/raise (anyone bettor), by responder type', riverResp, ['tight', 'station', 'aggro', 'unknown', 'ALL']);
show('   hero as river bettor', riverRespHero, ['tight', 'station', 'aggro', 'unknown', 'ALL']);
console.log(`\nHero river BETs ${heroRiverBets}: called ${heroRiverBetCalled}, won when called ${heroRiverBetWon}, lost when called ${heroRiverBetLost}`);
for (const [L, e] of Object.entries(heroRiverBetByLabel)) console.log('  vs', L.padEnd(10), 'bets', e.bets, 'called', e.called, 'won-when-called', e.wonCalled);
const showCats = (title, o) => { console.log('\n' + title); for (const [L, m] of Object.entries(o)) { const n = Object.values(m).reduce((a, b) => a + b, 0); console.log('  ' + L.padEnd(10), 'n', String(n).padStart(3), Object.entries(m).sort((a, b) => b[1] - a[1]).map(([c, k]) => `${c}:${k}`).join(' ')); } };
showCats('E. What river CALLERS showed (survivors only), by type', riverCallShown);
showCats('F. What villain river BETTORS showed, by type', riverBetShown);

// G. villain think-time and stack: bots? (median thinkMs per villain with 30+ acts)
const tt = new Map();
for (const h of hands) for (const a of h.acts) if (a.thinkMs != null && a.name !== HERO && a.action !== 'POST') (tt.get(a.name) ?? tt.set(a.name, []).get(a.name)).push(a.thinkMs);
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const rows = [...tt].filter(([, xs]) => xs.length >= 30).map(([n, xs]) => ({ n, k: xs.length, med: med(xs), sd: Math.sqrt(xs.reduce((a, x) => a + (x - xs.reduce((p, q) => p + q, 0) / xs.length) ** 2, 0) / xs.length) })).sort((a, b) => a.med - b.med);
console.log('\nG. Villain think time (ms) with 30+ timed acts: name acts median sd');
for (const r of rows.slice(0, 8)) console.log('  ' + r.n.padEnd(18), String(r.k).padStart(4), String(r.med).padStart(6), String(Math.round(r.sd)).padStart(6), label(r.n));
console.log('  ...'); for (const r of rows.slice(-3)) console.log('  ' + r.n.padEnd(18), String(r.k).padStart(4), String(r.med).padStart(6), String(Math.round(r.sd)).padStart(6), label(r.n));
