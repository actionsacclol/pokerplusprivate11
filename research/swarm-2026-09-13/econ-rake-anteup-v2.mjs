// Rake vs the CONTESTED pot (sum of losers' losses = winners' gains + rake), which excludes returned uncalled bets.
// Then project each site's published cap table onto the measured pot distribution.
import fs from 'node:fs';
const F = 'C:/Users/Krypt/Desktop/krypt-poker-AnteUp7899-2026-09-13T06-29-26.json';
const j = JSON.parse(fs.readFileSync(F, 'utf8'));
const rows = [];
for (const [sid, evmap] of Object.entries(j.sessions)) {
  const evs = Object.values(evmap).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const st = evs.find((e) => e.kind === 'session-start') ?? {};
  if (st.blinds === '25/50') continue;
  const starts = new Map(); for (const e of evs) if (e.kind === 'hand-start') starts.set(e.hand, e);
  for (const e of evs) if (e.kind === 'hand-end' && e.rakeBB != null) {
    const hs = starts.get(e.hand);
    const losses = (e.results ?? []).filter((r) => r.deltaBB < 0).reduce((s, r) => s - r.deltaBB, 0);
    const gains = (e.results ?? []).filter((r) => r.deltaBB > 0).reduce((s, r) => s + r.deltaBB, 0);
    const heroDelta = e.results?.find((r) => r.name === st.hero)?.deltaBB ?? 0;
    rows.push({ blinds: st.blinds, cpb: st.chipsPerBB, pot: losses, potMax: e.potBB, gains, rake: e.rakeBB, players: hs?.seats?.length ?? null, sawFlop: (e.board?.length ?? 0) >= 3, heroDelta });
  }
}
const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a');
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const ok = rows.filter((r) => r.pot > 0 && r.rake >= 0 && r.rake / r.pot <= 0.15);
console.log(`rows with rake ${rows.length}; usable (contested pot>0, 0<=rake/pot<=15%) ${ok.length}; dropped ${rows.length - ok.length}`);
console.log('\nA. rake / contested pot, flop seen, by pot band (all stakes pooled, bb):');
for (const [lo, hi] of [[0, 5], [5, 10], [10, 20], [20, 40], [40, 80], [80, 150], [150, 1e9]]) {
  const S = ok.filter((r) => r.sawFlop && r.pot >= lo && r.pot < hi); if (!S.length) continue;
  const per = S.map((r) => r.rake / r.pot);
  console.log(`  ${`${lo}-${hi === 1e9 ? '' : hi}bb`.padEnd(10)} n ${String(S.length).padStart(3)} total ${f(100 * S.reduce((s, r) => s + r.rake, 0) / S.reduce((s, r) => s + r.pot, 0), 1)}%  p25 ${f(100 * q(per, 0.25), 1)} p50 ${f(100 * q(per, 0.5), 1)} p75 ${f(100 * q(per, 0.75), 1)}  mean rake ${f(S.reduce((s, r) => s + r.rake, 0) / S.length)}bb`);
}
console.log('\nB. no-flop hands: n', ok.filter((r) => !r.sawFlop).length, 'rake>0 on', ok.filter((r) => !r.sawFlop && r.rake > 0.001).length, '-> no flop, no drop');
console.log('\nC. by stake: rake/contested pot (flop hands), table rake bb/100 (all measurable hands), per-seat share, hero paid');
for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2']) {
  const S = ok.filter((r) => r.blinds === st), Fl = S.filter((r) => r.sawFlop);
  const tr = S.reduce((s, r) => s + r.rake, 0), pl = S.map((r) => r.players).filter(Boolean), mp = pl.reduce((a, b) => a + b, 0) / pl.length;
  const heroPaid = S.filter((r) => r.heroDelta > 0).reduce((s, r) => s + r.rake, 0);
  console.log(`  ${st.padEnd(10)} n ${S.length} flop ${Fl.length} (${f(100 * Fl.length / S.length, 0)}%) | rake/pot ${f(100 * Fl.reduce((s, r) => s + r.rake, 0) / Fl.reduce((s, r) => s + r.pot, 0), 1)}% | table rake ${f(100 * tr / S.length, 1)} bb/100 | players ${f(mp, 1)} -> ${f(100 * tr / S.length / mp, 1)} bb/100 per seat | hero paid ${f(100 * heroPaid / S.length, 1)} bb/100 (won ${S.filter((r) => r.heroDelta > 0).length}/${S.length}) | mean contested pot (flop) ${f(Fl.reduce((s, r) => s + r.pot, 0) / Fl.length, 1)}bb`);
}
// D. project cap tables onto the measured flop-pot distribution (0.05/0.1 + 0.1/0.2 + 0.01/0.02 pooled, in bb), 7% rake, no flop no drop.
const capUSD = { // stake.com (thespike 2026): [2p, 3-4p, 5+p] in $
  '0.01/0.02': [0.16, 0.26, 0.32, 0.02], '0.05/0.1': [0.75, 1.20, 1.50, 0.1], '0.1/0.2': [1.20, 1.92, 2.40, 0.2], '0.25/0.5': [2.50, 4.00, 5.00, 0.5], '0.5/1': [3.00, 3.96, 6.00, 1], '1/2': [4.00, 5.00, 7.00, 2], '2.5/5': [5.00, 7.00, 10.00, 5] };
const capSC = { // stake.us (worldpokerdeals): [2p, 3+p, 5+p] in SC
  '0.01/0.02': [0.25, 0.5, 0.75, 0.02], '0.05/0.1': [0.75, 1, 1.5, 0.1], '0.1/0.2': [0.75, 1.25, 2, 0.2], '0.25/0.5': [1, 2.5, 3, 0.5], '0.5/1': [1, 2.5, 3.5, 1], '1/2': [1, 2.5, 3.5, 2], '2.5/5': [1.25, 3, 4, 5] };
const capOf = (tbl, st, players) => { const [c2, c3, c5, bb] = tbl[st]; return (players >= 5 ? c5 : players >= 3 ? c3 : c2) / bb; };
const all = ok.filter((r) => r.players);
console.log(`\nD. projected table rake bb/100 by stake if the measured pot distribution (n=${all.length} hands, ${all.filter((r) => r.sawFlop).length} flops) were played at each stake (7%, no-flop-no-drop, published caps):`);
console.log('  stake       stake.com cap(bb, 5+) rake bb/100  per seat | stake.us cap(bb, 5+) rake bb/100  per seat | cap binds % of flop pots (.com/.us)');
const mp = all.reduce((s, r) => s + r.players, 0) / all.length;
for (const st of Object.keys(capUSD)) {
  let rc = 0, ru = 0, bc = 0, bu = 0, nf = 0;
  for (const r of all) { if (!r.sawFlop) continue; nf++; const raw = 0.07 * r.pot; const cc = capOf(capUSD, st, r.players), cu = capOf(capSC, st, r.players); rc += Math.min(raw, cc); ru += Math.min(raw, cu); if (raw > cc) bc++; if (raw > cu) bu++; }
  console.log(`  ${st.padEnd(10)}  ${f(capUSD[st][2] / capUSD[st][3], 1).padStart(6)}bb            ${f(100 * rc / all.length, 1).padStart(6)}    ${f(100 * rc / all.length / mp, 1).padStart(5)}  |  ${f(capSC[st][2] / capSC[st][3], 1).padStart(6)}bb           ${f(100 * ru / all.length, 1).padStart(6)}    ${f(100 * ru / all.length / mp, 1).padStart(5)}  |  ${f(100 * bc / nf, 0)}% / ${f(100 * bu / nf, 0)}%`);
}
// validation: predicted vs measured at 0.05/0.1 on its own hands
const S5 = ok.filter((r) => r.blinds === '0.05/0.1' && r.players);
let pred = 0; for (const r of S5) if (r.sawFlop) pred += Math.min(0.07 * r.pot, capOf(capUSD, '0.05/0.1', r.players));
console.log(`\n  validation 0.05/0.1: predicted ${f(100 * pred / S5.length, 1)} bb/100 vs measured ${f(100 * S5.reduce((s, r) => s + r.rake, 0) / S5.length, 1)} bb/100 (n=${S5.length}); mean players ${f(mp, 1)}`);
console.log('\nE. rake as % of contested pot by table size (flop hands):');
for (const [lo, hi] of [[2, 2], [3, 4], [5, 6], [7, 9]]) { const S = ok.filter((r) => r.sawFlop && r.players >= lo && r.players <= hi); if (S.length) console.log(`  ${lo}-${hi} players n ${S.length} rake/pot ${f(100 * S.reduce((s, r) => s + r.rake, 0) / S.reduce((s, r) => s + r.pot, 0), 1)}%`); }
