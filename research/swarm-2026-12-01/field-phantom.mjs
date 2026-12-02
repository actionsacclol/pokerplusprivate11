// Read-only. List hands the autopilot ledger booked that the hand cannot explain: fold-only hands booking > +3bb, and "result >= 20 with committed <= 1".
import { loadAll, hands } from '../../scripts/fleet-round/lib.mjs';
const { sessions } = loadAll();
const tot = {};
for (const s of sessions.values()) {
  const v = s.start?.appVersion ?? '?', hero = s.start?.hero; if (v === '?') continue;
  const ends = s.events.filter((e) => e.kind === 'hand-end');
  const hs = hands(s);
  hs.forEach((h, i) => {
    const d = h.decisions, r = h.hand.resultBB ?? 0, c = h.hand.heroCommittedBB;
    const foldOnly = d.length === 1 && d[0].street === 'preflop' && d[0].action === 'FOLD';
    const noDec = d.length === 0;
    const kind = foldOnly && r > 3 ? 'fold-only booked a win' : noDec && Math.abs(r) > 3 ? 'no decision, |result|>3' : Number.isFinite(c) && r >= 20 && c <= 1 ? 'win>=20 with committed<=1' : null;
    if (!kind) return;
    const g = (tot[`${v} ${kind}`] ??= { n: 0, bb: 0 }); g.n++; g.bb += r;
    // history: hero delta in the hand-end nearest before this hand event, and in the one before that
    const prior = ends.filter((e) => e.seq < h.hand.seq).slice(-2).map((e) => `H${e.hand}:${e.results?.find((x) => x.name === hero)?.deltaBB ?? '?'}(${e.closedBy})`).join(' ');
    const rebuy = h.events.filter((e) => e.kind === 'rebuy').map((e) => `rebuy+${e.addedBB}`).join(' ');
    const allin = d.some((x) => x.action === 'ALL-IN') || h.actions.some((a) => /max|all/i.test(a.preset ?? ''));
    const prev = hs[i - 1];
    console.log(`${v} ${s.id} n=${h.hand.n} ${kind}: result=${r} committed=${c} stack=${h.hand.stackBB} maxPot=${h.maxPot} allin=${allin} dec=[${d.map((x) => `${x.street[0]}:${x.action}${x.sizeBB || ''}`).join(' ')}] | history hero deltas ${prior} | prev hand result=${prev?.hand.resultBB} ${rebuy}`);
  });
}
console.log(JSON.stringify(tot, null, 1));
