// Is the fold-vs-size gradient confounded by range strength? Villain river/flop bets
// that reached a showdown, bucketed by bet/pot, with the shown holding's category.
import fs from 'node:fs';
const p = await import('file:///C:/Users/Krypt/Desktop/pokerai/tests/.build/poker.mjs');
const o = JSON.parse(fs.readFileSync('research/swarm-2026-09-13/anteup/krypt-poker-AnteUp7899-2026-09-13T06-29-26.json', 'utf8'));
const hands = [];
for (const sid of Object.keys(o.sessions)) {
  const ev = Object.values(o.sessions[sid]).sort((a, b) => a.seq - b.seq);
  const start = ev.find((e) => e.kind === 'session-start');
  const by = new Map();
  for (const e of ev) {
    if (!['hand-start', 'act', 'cards', 'hand-end'].includes(e.kind)) continue;
    const h = by.get(e.hand) ?? { start: null, acts: [], cards: [], end: null, hero: start.hero };
    if (e.kind === 'hand-start') h.start = e; else if (e.kind === 'act') h.acts.push(e); else if (e.kind === 'cards') h.cards.push(e); else h.end = e;
    by.set(e.hand, h);
  }
  for (const h of by.values()) if (h.start && h.end) hands.push(h);
}
const catOf = (c, b) => { try { return p.categoryOf(p.analyseStrength(c.map(p.parseCard), b.map(p.parseCard)).score); } catch { return -1; } };
const B = (r) => (r < 0.4 ? '<0.40 pot' : r < 0.7 ? '0.40-0.70' : r <= 1.05 ? '0.70-1.05' : '>1.05 pot');
const rows = {};
let foldRows = {};
for (const h of hands) {
  const board = h.end?.board ?? [];
  const heroSeat = h.start.seats.find((s) => s.hero)?.seat;
  const shownBy = new Map();
  for (const c of h.cards) if (Array.isArray(c.cards) && c.cards.length === 2) shownBy.set(c.seat, c.cards);
  for (const street of ['flop', 'turn', 'river']) {
    const acts = h.acts.filter((a) => a.street === street);
    // track pot going into the street from hand-end pot is not per-street; approximate with running sum
    let pot = 0; for (const a of h.acts) { if (a.street === street) break; pot += Math.max(0, a.toBB ?? 0); }
    let bettor = null, bet = 0;
    for (const a of acts) {
      const act = a.action;
      if (bettor !== null && a.seat !== bettor && a.seat !== heroSeat && ['FOLD', 'CALL', 'RAISE'].includes(act)) {
        const k = `${street} ${B(bet / Math.max(pot, 0.5))}`;
        const g = foldRows[k] ??= { n: 0, fold: 0 }; g.n++; if (act === 'FOLD') g.fold++;
      }
      if ((act === 'BET' || act === 'ALL-IN' || act === 'RAISE') && a.seat !== heroSeat && bettor === null) {
        bettor = a.seat; bet = a.toBB ?? 0;
        if (board.length === 5 && shownBy.has(a.seat)) {
          const k = `${street} bet ${B(bet / Math.max(pot, 0.5))}`;
          const c = catOf(shownBy.get(a.seat), board);
          const g = rows[k] ??= { n: 0, weak: 0, cats: Array(9).fill(0) }; g.n++; if (c >= 0) { g.cats[c]++; if (c <= 1) g.weak++; }
        }
      }
      pot += Math.max(0, a.toBB ?? 0);
    }
  }
}
console.log('A. SHOWN HOLDING OF THE BETTOR, BY BET/POT  (is a big bet a stronger range?)');
for (const [k, g] of Object.entries(rows).sort()) console.log(`   ${k.padEnd(22)} n=${String(g.n).padStart(3)}  one-pair-or-worse ${String(Math.round(g.weak / g.n * 100)).padStart(3)}%`);
console.log('\nB. VILLAIN FOLD RATE FACING A VILLAIN BET, BY BET/POT (AnteUp only, for shape)');
for (const [k, g] of Object.entries(foldRows).sort()) if (g.n >= 8) console.log(`   ${k.padEnd(22)} n=${String(g.n).padStart(3)}  fold ${String(Math.round(g.fold / g.n * 100)).padStart(3)}%`);
