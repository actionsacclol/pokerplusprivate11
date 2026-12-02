import { loadAll } from '../../scripts/fleet-round/lib.mjs';
const { sessions } = loadAll();
const out = {};
for (const s of sessions.values()) {
  const v = s.start?.appVersion ?? '?', hero = s.start?.hero;
  const starts = s.events.filter((e) => e.kind === 'hand-start');
  if (!starts.length) continue;
  const acts = new Map(); for (const e of s.events) if (e.kind === 'act') { const a = acts.get(e.hand) ?? []; a.push(e); acts.set(e.hand, a); }
  let lastDec = null;
  for (const e of s.events) {
    if (e.kind === 'decision') lastDec = e;
    if (e.kind !== 'action' || e.street !== 'preflop' || e.played?.action !== 'RAISE' || !lastDec) continue;
    const d = lastDec;
    // first to act = nobody acted before hero: pot is just the blinds and no raise in front
    const firstIn = !d.facingPreflopRaise && d.potBB <= 1.5 + 1e-9 && (d.toCallBB ?? 0) <= 1 + 1e-9;
    const key = `${v} | ${firstIn ? 'first to act preflop (pot = blinds)' : 'others acted first'}`;
    const g = (out[key] ??= { n: 0, asPost: 0, startAfter: 0, posUTG: 0 });
    g.n++;
    const after = starts.find((h) => h.seq > e.seq && h.seq - e.seq <= 12);
    const before = starts.filter((h) => h.seq <= e.seq).pop();
    const mine = (h) => (acts.get(h?.hand) ?? []).filter((a) => a.name === hero);
    const seen = mine(before).some((a) => a.street === 'preflop' && ['RAISE', 'BET', 'ALL-IN'].includes(a.action) && Math.abs(a.at - e.at) < 8000);
    if (!seen && ((after && mine(after).some((a) => a.action === 'POST' && a.amountBB > 1.01)) || mine(before).some((a) => a.action === 'POST' && a.amountBB > 1.01 && Math.abs(a.at - e.at) < 8000))) { g.asPost++; if (after) g.startAfter++; }
  }
}
for (const [k, g] of Object.entries(out).sort()) console.log(`${k.padEnd(52)} hero RAISE clicks ${String(g.n).padStart(4)}, recorded as POST ${g.asPost} (${((g.asPost / g.n) * 100).toFixed(1)}%), hand-start after the click ${g.startAfter}`);
