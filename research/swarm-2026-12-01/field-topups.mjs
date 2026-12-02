// Read-only. Outside money inside hand.resultBB on pre-2.7.0 builds — the airtight subset only:
//  (A) hero's last acted decision of the hand is FOLD, so the hand cannot pay hero anything; any booked result above -(chips in) is funding.
//  (B) the booked win exceeds the largest pot hero ever saw in the hand by > 2bb AND hero never shoved (pot can still grow after a shove).
// (An earlier version tested "hero not among hand-end winners"; it is blind here because the pre-2.7 builder infers winners from stack rises.)
import { loadAll, hands } from '../../scripts/fleet-round/lib.mjs';
const { sessions } = loadAll();
const out = {};
for (const s of sessions.values()) {
  const v = s.start?.appVersion ?? '?'; if (v === '?') continue;
  const g = (out[v] ??= { hands: 0, A: 0, Abb: 0, B: 0, Bbb: 0, round: 0, ex: [], rebuyEvents: 0, rebuyBB: 0, net: 0 });
  for (const e of s.events) if (e.kind === 'rebuy') { g.rebuyEvents++; g.rebuyBB += e.addedBB ?? 0; }
  for (const h of hands(s)) {
    g.hands++; const r = h.hand.resultBB ?? 0; g.net += r;
    const d = h.decisions; if (!d.length) continue;
    const last = d[d.length - 1];
    const shoved = d.some((x) => x.action === 'ALL-IN') || h.actions.some((a) => /max|all/i.test(a.preset ?? '') || a.played?.action === 'ALL-IN');
    const stackAfter = h.hand.stackBB ?? 0;
    const isRound = Math.abs(stackAfter - Math.round(stackAfter)) < 0.011 && Math.round(stackAfter) % 25 === 0 || Math.abs(stackAfter - 99) < 0.011;
    let hit = null;
    if (last.action === 'FOLD' && r > 1) { g.A++; g.Abb += r + Math.max(0, h.hand.heroCommittedBB ?? 0); hit = 'A fold'; }
    else if (!shoved && r > h.maxPot + 2) { g.B++; g.Bbb += r; hit = 'B > pot'; }
    if (hit) { if (isRound) g.round++; g.ex.push(`${s.id} n=${h.hand.n} [${hit}] booked +${r} (committed ${h.hand.heroCommittedBB}, max pot seen ${h.maxPot}) stack after ${stackAfter} dec=[${d.map((x) => `${x.street[0]}:${x.action}`).join(' ')}]`); }
  }
}
for (const [v, g] of Object.entries(out).sort()) {
  const bb = g.Abb + g.Bbb;
  console.log(`${v}: hands ${g.hands}, net ${g.net.toFixed(1)}bb (${((g.net / g.hands) * 100).toFixed(1)} bb/100). Impossible wins: (A) after a fold ${g.A} hands +${g.Abb.toFixed(1)}bb; (B) above the pot ${g.B} hands +${g.Bbb.toFixed(1)}bb; stack landed on a round buy-in in ${g.round}/${g.A + g.B}. Removing them: net ${(g.net - bb).toFixed(1)}bb = ${(((g.net - bb) / g.hands) * 100).toFixed(1)} bb/100 (shift ${((-bb / g.hands) * 100).toFixed(1)}). Explicit rebuy events ${g.rebuyEvents} (${g.rebuyBB.toFixed(1)}bb, already outside results).`);
  for (const e of g.ex) console.log('    ' + e);
}
