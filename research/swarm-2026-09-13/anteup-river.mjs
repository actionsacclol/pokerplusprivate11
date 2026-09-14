// What this pool BETS and CALLS the river with (1.8.0 everybody-hand-history, AnteUp7899).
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
    const h = by.get(e.hand) ?? { sid, stake: start.blinds, hero: start.hero, start: null, acts: [], cards: [], end: null };
    if (e.kind === 'hand-start') h.start = e; else if (e.kind === 'act') h.acts.push(e); else if (e.kind === 'cards') h.cards.push(e); else h.end = e;
    by.set(e.hand, h);
  }
  for (const h of by.values()) if (h.start && h.end) hands.push(h);
}
const catOf = (cards, board) => { try { const st = p.analyseStrength(cards.map(p.parseCard), board.map(p.parseCard)); return p.categoryOf(st.score); } catch { return -1; } };
const NAMES = ['high card', 'one pair', 'two pair', 'trips', 'straight', 'flush', 'full house', 'quads', 'str.flush'];
const tally = (m, k, c) => { const g = m[k] ??= { n: 0, cats: Array(9).fill(0) }; g.n++; if (c >= 0) g.cats[c]++; };
const show = (title, m) => {
  console.log('\n' + title);
  for (const [k, g] of Object.entries(m).sort((a, b) => b[1].n - a[1].n)) {
    const weak = g.cats[0] + g.cats[1], strong = g.n - weak;
    console.log(`  ${k.padEnd(34)} n=${String(g.n).padStart(3)}  one-pair-or-worse ${String(Math.round((weak / g.n) * 100)).padStart(3)}%  two-pair+ ${String(Math.round((strong / g.n) * 100)).padStart(3)}%   ${g.cats.map((v, i) => v ? `${NAMES[i]}:${v}` : '').filter(Boolean).join(' ')}`);
  }
};
const betters = {}, callers = {}, sizes = [];
for (const h of hands) {
  const board = h.end?.board ?? h.start?.board ?? [];
  if (!Array.isArray(board) || board.length < 5) continue;
  const shownBy = new Map();
  for (const c of h.cards) if (Array.isArray(c.cards) && c.cards.length === 2) shownBy.set(c.seat, c.cards);
  if (!shownBy.size) continue;
  const heroSeat = h.start.seats.find((s) => s.hero)?.seat;
  const river = h.acts.filter((a) => a.street === 'river');
  let bettor = null, bet = 0, potAtBet = h.end?.potBB ?? 0;
  for (const a of river) {
    const act = a.action;
    if (bettor !== null && a.seat !== bettor && a.seat !== heroSeat && shownBy.has(a.seat)) {
      const c = catOf(shownBy.get(a.seat), board);
      if (act === 'CALL') tally(callers, `called a river bet`, c);
      if (act === 'RAISE') tally(betters, `raised the river`, c);
    }
    if ((act === 'BET' || act === 'RAISE' || act === 'ALL-IN') && a.seat !== heroSeat) {
      if (shownBy.has(a.seat)) {
        const c = catOf(shownBy.get(a.seat), board);
        tally(betters, act === 'RAISE' ? 'raised the river' : 'bet the river', c);
        if (Number.isFinite(a.toBB) && a.toBB > 0) sizes.push(a.toBB);
      }
      bettor = a.seat; bet = a.toBB ?? bet;
    }
    if (act === 'CHECK' && bettor === null && a.seat !== heroSeat && shownBy.has(a.seat)) tally(betters, 'checked the river', catOf(shownBy.get(a.seat), board));
  }
}
show('VILLAIN RIVER ACTION -> SHOWDOWN CATEGORY (only seats that showed)', betters);
show('VILLAIN CALLED A RIVER BET -> SHOWDOWN CATEGORY', callers);
sizes.sort((a, b) => a - b);
if (sizes.length) console.log(`\nriver bet size (bb): n=${sizes.length} p25=${sizes[Math.floor(sizes.length * 0.25)]} median=${sizes[Math.floor(sizes.length / 2)]} p75=${sizes[Math.floor(sizes.length * 0.75)]}`);
