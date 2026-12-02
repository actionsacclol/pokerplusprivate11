// Read-only. How often is a preflop open recorded by the hand-history builder as a POST (chips already in front when hand-start fires)?
import { loadAll, hands } from '../../scripts/fleet-round/lib.mjs';
const { sessions } = loadAll();
const REL190 = Date.parse('2026-09-13T20:00:00Z');
const vOf = (s) => { const v = s.start?.appVersion ?? '?'; return v === '1.8.0' ? ((s.start.at ?? 0) < REL190 ? '1.8.0 <=09-13' : '1.8.0 >=09-14') : v; };
const out = {};
for (const s of sessions.values()) {
  const v = vOf(s), hero = s.start?.hero;
  const g = (out[v] ??= { hhHands: 0, bigPostHands: 0, bigPosts: 0, heroRaises: 0, heroRaiseSeenAsRaise: 0, heroRaiseSeenAsPost: 0, heroRaiseUnseen: 0, startAfterAction: 0, byPos: {} });
  const starts = s.events.filter((e) => e.kind === 'hand-start');
  const acts = new Map(); for (const e of s.events) if (e.kind === 'act') { const a = acts.get(e.hand) ?? []; a.push(e); acts.set(e.hand, a); }
  for (const h of starts) { g.hhHands++; const big = (acts.get(h.hand) ?? []).filter((a) => a.action === 'POST' && a.amountBB > 1.01); if (big.length) { g.bigPostHands++; g.bigPosts += big.length; } }
  // hero preflop raises from the autopilot's own action log, matched to history by seq
  for (const e of s.events) {
    if (e.kind !== 'action' || e.street !== 'preflop' || e.played?.action !== 'RAISE') continue;
    // the history hand whose hand-start is the nearest by seq (either side, within 40 seq)
    let best = null; for (const h of starts) { if (Math.abs(h.seq - e.seq) <= 60 && (!best || Math.abs(h.seq - e.seq) < Math.abs(best.seq - e.seq))) best = h; }
    // prefer the latest start at or before the action; else a start shortly after it
    const before = starts.filter((h) => h.seq <= e.seq).pop(); const after = starts.find((h) => h.seq > e.seq && h.seq - e.seq <= 12);
    const mine = (h) => (acts.get(h?.hand) ?? []).filter((a) => a.name === hero);
    const inBefore = mine(before).some((a) => a.street === 'preflop' && ['RAISE', 'BET', 'ALL-IN'].includes(a.action) && Math.abs(a.at - e.at) < 8000);
    g.heroRaises++;
    if (inBefore) { g.heroRaiseSeenAsRaise++; continue; }
    const postAfter = after && mine(after).some((a) => a.action === 'POST' && a.amountBB > 1.01);
    const postBefore = mine(before).some((a) => a.action === 'POST' && a.amountBB > 1.01 && Math.abs(a.at - e.at) < 8000);
    if (postAfter || postBefore) { g.heroRaiseSeenAsPost++; if (postAfter) g.startAfterAction++; } else g.heroRaiseUnseen++;
  }
}
for (const [v, g] of Object.entries(out).sort()) console.log(`${v.padEnd(14)} history hands ${g.hhHands}; hands with a POST > 1bb: ${g.bigPostHands} (${((g.bigPostHands / Math.max(1, g.hhHands)) * 100).toFixed(1)}%), ${g.bigPosts} such posts | hero preflop RAISE clicks ${g.heroRaises}: seen as a raise ${g.heroRaiseSeenAsRaise} (${((g.heroRaiseSeenAsRaise / Math.max(1, g.heroRaises)) * 100).toFixed(1)}%), recorded as a POST ${g.heroRaiseSeenAsPost} (hand-start fired after the click: ${g.startAfterAction}), not seen ${g.heroRaiseUnseen}`);
