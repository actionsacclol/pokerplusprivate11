import { loadAll, hands, f1, pad, padE } from './lib.mjs';
const { sessions, dupes, runs } = loadAll();
console.log(`sessions: ${sessions.size}   duplicates across sources: ${dupes.length}`);
for (const d of dupes.slice(0, 10)) console.log('  dupe', d.id, d.a, d.aEv, 'vs', d.b, d.bEv);

// Per user x appVersion x strategyHash x bluff
const groups = new Map();
const flags = [];
for (const s of sessions.values()) {
  const st = s.start ?? {};
  const hs = hands(s);
  const key = [s.user, st.appVersion ?? '?', st.strategyHash ?? '?', st.bluff ? `${st.bluff.enabled ? st.bluff.level : 'off'}` : 'null', st.useOpponentReads ? 'reads' : '-'].join(' | ');
  const g = groups.get(key) ?? { key, sessions: 0, hands: 0, net: 0, noEnd: 0, seatLost: 0, foldOnly: 0, foldOnlyBroken: 0, r1: 0, heroes: new Set(), stakes: new Map(), styles: new Set(), first: Infinity, last: 0 };
  g.sessions++;
  g.hands += hs.length;
  g.heroes.add(st.hero);
  g.styles.add(st.style);
  g.stakes.set(st.blinds, (g.stakes.get(st.blinds) ?? 0) + hs.length);
  g.first = Math.min(g.first, st.at ?? Infinity);
  g.last = Math.max(g.last, st.at ?? 0);
  const hasEnd = s.events.some((e) => e.kind === 'session-end');
  if (!hasEnd) g.noEnd++;
  for (const h of hs) {
    const r = h.hand.resultBB ?? 0;
    g.net += r;
    if (Number.isFinite(h.hand.heroCommittedBB)) g.r1++;
    if (h.decisions.length === 1 && h.decisions[0].street === 'preflop' && h.decisions[0].action === 'FOLD') {
      g.foldOnly++;
      if (Math.abs(r) > 3 || (h.hand.heroCommittedBB ?? 0) > 3) g.foldOnlyBroken++;
    }
  }
  g.seatLost += s.events.filter((e) => e.kind === 'observation' && e.what === 'seat-emptied-unexplained').length;
  groups.set(key, g);
}
const rows = [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
console.log('\n' + padE('user | appVersion | strategyHash | bluff | reads', 62) + pad('sess', 5) + pad('hands', 7) + pad('r1', 6) + pad('netBB', 9) + pad('bb/100', 8) + pad('noEnd', 6) + pad('seatLost', 9) + pad('foldOnlyBad', 12) + '  heroes / stakes / styles / dates');
for (const g of rows) {
  const stakes = [...g.stakes.entries()].map(([k, v]) => `${k}:${v}`).join(',');
  const d = (t) => (Number.isFinite(t) && t > 0 ? new Date(t).toISOString().slice(5, 10) : '?');
  console.log(padE(g.key, 62) + pad(g.sessions, 5) + pad(g.hands, 7) + pad(g.r1, 6) + pad(f1(g.net), 9) + pad(g.hands ? f1((g.net / g.hands) * 100) : '-', 8) + pad(g.noEnd, 6) + pad(g.seatLost, 9) + pad(`${g.foldOnlyBroken}/${g.foldOnly}`, 12) + `  ${[...g.heroes].join('/')} | ${stakes} | ${[...g.styles].join('/')} | ${d(g.first)}..${d(g.last)}`);
}
// 1.7.0 hand-event fields
const s17 = [...sessions.values()].find((s) => s.start?.appVersion === (process.env.ROUND_VERSION ?? '1.7.0') && hands(s).length > 5);
if (s17) {
  const hs = hands(s17);
  console.log('\n1.7.0 hand event keys:', Object.keys(hs[3].hand).join(','));
  console.log('1.7.0 decision keys:', Object.keys(hs.find((h) => h.decisions.length)?.decisions[0] ?? {}).join(','));
  const ev = s17.events;
  const kinds = {}; for (const e of ev) kinds[e.kind + (e.what ? ':' + e.what : '')] = (kinds[e.kind + (e.what ? ':' + e.what : '')] || 0) + 1;
  console.log('1.7.0 session event kinds:', kinds);
}
console.log('\nruns in exports:', runs.size);
