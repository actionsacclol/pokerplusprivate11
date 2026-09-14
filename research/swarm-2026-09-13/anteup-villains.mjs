// Villain river behaviour and shown cards from the 1.8.0 everybody-hand-history (AnteUp7899 export).
import fs from 'node:fs';
const p = await import('file:///C:/Users/Krypt/Desktop/pokerai/tests/.build/poker.mjs');
const o = JSON.parse(fs.readFileSync('research/swarm-2026-09-13/anteup/krypt-poker-AnteUp7899-2026-09-13T06-29-26.json', 'utf8'));
const CARD = (s) => p.parseCard ? p.parseCard(s) : null;
// group by session+hand
const hands = [];
for (const sid of Object.keys(o.sessions)) {
  const ev = Object.values(o.sessions[sid]).sort((a, b) => a.seq - b.seq);
  const start = ev.find((e) => e.kind === 'session-start');
  const by = new Map();
  for (const e of ev) {
    if (!['hand-start', 'act', 'cards', 'hand-end'].includes(e.kind)) continue;
    const h = by.get(e.hand) ?? { sid, stake: start.blinds, hero: start.hero, start: null, acts: [], cards: [], end: null };
    if (e.kind === 'hand-start') h.start = e; else if (e.kind === 'act') h.acts.push(e); else if (e.kind === 'cards') h.cards.push(e); else h.end = e;
    by.set(e.hand, h);
  }
  for (const h of by.values()) if (h.start && h.end) hands.push(h);
}
console.log('hands with start+end:', hands.length, 'with shown cards:', hands.filter((h) => h.cards.length).length);
// rake
const rake = {}; for (const h of hands) { const k = h.stake; const r = rake[k] ??= { n: 0, rake: 0, pot: 0, raked: 0, heroWonRake: 0 }; r.n++; if (Number.isFinite(h.end.rakeBB)) { r.rake += h.end.rakeBB; r.pot += h.end.potBB; r.raked++; } }
console.log('RAKE by stake (bb): ', JSON.stringify(rake));
// villain facing a bet by street: fold/call/raise; separately vs hero bets
const face = {}; const faceHero = {};
for (const h of hands) {
  const heroSeat = h.start.seats.find((s) => s.hero)?.seat;
  let street = null, bettor = null, bet = 0;
  for (const a of h.acts) {
    if (a.street !== street) { street = a.street; bettor = null; bet = 0; }
    const act = a.action;
    if (act === 'POST') { bet = Math.max(bet, a.toBB ?? 0); continue; }
    const facing = bettor !== null && a.seat !== bettor && (a.toBB ?? 0) < bet - 1e-9 || (bettor !== null && a.seat !== bettor && ['FOLD','CALL'].includes(act));
    if (bettor !== null && a.seat !== bettor && a.seat !== heroSeat && street !== 'preflop') {
      const k = street; const g = face[k] ??= { FOLD: 0, CALL: 0, RAISE: 0, other: 0 }; g[['FOLD','CALL','RAISE'].includes(act) ? act : 'other']++;
      if (bettor === heroSeat) { const g2 = faceHero[k] ??= { FOLD: 0, CALL: 0, RAISE: 0, other: 0 }; g2[['FOLD','CALL','RAISE'].includes(act) ? act : 'other']++; }
    }
    if (act === 'BET' || act === 'RAISE') { bettor = a.seat; bet = a.toBB ?? bet; }
  }
}
console.log('villain facing a bet (any bettor), by street:', JSON.stringify(face));
console.log('villain facing HERO bet, by street:', JSON.stringify(faceHero));
// shown cards: classify villain made hand at showdown by their river action
const cat = (cards, board) => { try { const hole = cards.map((c) => p.parseCard(c)); const b = board.map((c) => p.parseCard(c)); const st = p.analyseStrength(hole, b); return { label: st.label, category: p.categoryOf(st.score) }; } catch (e) { return { label: 'err:' + e.message, category: -1 }; } };
const byAct = {};
let shown = 0;
for (const h of hands) {
  if (!h.cards.length || !h.end.board || h.end.board.length < 5) continue;
  for (const c of h.cards) {
    const heroSeat = h.start.seats.find((s) => s.hero)?.seat; if (c.seat === heroSeat) continue;
    const river = h.acts.filter((a) => a.street === 'river' && a.seat === c.seat);
    const turn = h.acts.filter((a) => a.street === 'turn' && a.seat === c.seat);
    const rAct = river.length ? river.map((a) => a.action).join('/') : 'none';
    const cc = cat(c.cards, h.end.board);
    const k = 'river ' + rAct; const g = byAct[k] ??= { n: 0, cats: {} }; g.n++; g.cats[cc.category] = (g.cats[cc.category] || 0) + 1;
    shown++;
  }
}
console.log('shown villain hands at showdown with full board:', shown);
console.log('by villain river action -> category dist (0 high,1 pair,2 two pair,3 trips,4 straight,5 flush,6 full,7 quads,8 sf):');
for (const [k, g] of Object.entries(byAct).sort((a, b) => b[1].n - a[1].n)) console.log('  ', k.padEnd(24), 'n=' + g.n, JSON.stringify(g.cats));
