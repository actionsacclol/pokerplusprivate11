// Rake measured from 1.8.0 hand-end.rakeBB in the AnteUp export, by stake, pot band, preflop-vs-flop.
import fs from 'node:fs';
const F = 'C:/Users/Krypt/Desktop/krypt-poker-AnteUp7899-2026-09-13T06-29-26.json';
const j = JSON.parse(fs.readFileSync(F, 'utf8'));
const rows = [];
for (const [sid, evmap] of Object.entries(j.sessions)) {
  const evs = Object.values(evmap).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const st = evs.find((e) => e.kind === 'session-start') ?? {};
  const starts = new Map();
  for (const e of evs) if (e.kind === 'hand-start') starts.set(e.hand, e);
  const acts = new Map();
  for (const e of evs) if (e.kind === 'act') { if (!acts.has(e.hand)) acts.set(e.hand, []); acts.get(e.hand).push(e); }
  for (const e of evs) if (e.kind === 'hand-end') {
    const hs = starts.get(e.hand);
    const A = acts.get(e.hand) ?? [];
    const heroName = st.hero;
    const heroDelta = e.results?.find((r) => r.name === heroName)?.deltaBB ?? null;
    const sumDelta = (e.results ?? []).reduce((s, r) => s + (r.deltaBB ?? 0), 0);
    const players = hs?.seats?.length ?? null;
    const heroPut = A.filter((a) => a.name === heroName).reduce((s, a) => s + (a.amountBB ?? 0), 0);
    const sawFlop = (e.board?.length ?? 0) >= 3;
    const streets = new Set(A.map((a) => a.street));
    rows.push({ sid, blinds: st.blinds, cpb: st.chipsPerBB, hand: e.hand, pot: e.potBB, rake: e.rakeBB, closedBy: e.closedBy, players, heroDelta, sumDelta, heroWon: (e.winners ?? []).some((w) => hs?.seats?.[w]?.hero || e.results?.[w]?.name === heroName), heroPut, sawFlop, board: e.board?.length ?? 0, nRes: e.results?.length ?? 0 });
  }
}
const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a');
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
console.log(`hand-end rows ${rows.length}; rakeBB set on ${rows.filter((r) => r.rake != null).length}`);
console.log('\nnull rakeBB by closedBy:');
const nb = {}; for (const r of rows) { const k = `${r.closedBy}|rake ${r.rake == null ? 'null' : 'set'}`; nb[k] = (nb[k] ?? 0) + 1; } console.log(nb);
console.log('\nBy stake (rake set only):');
for (const st of [...new Set(rows.map((r) => r.blinds))]) {
  const R = rows.filter((r) => r.blinds === st);
  const S = R.filter((r) => r.rake != null);
  const pot = S.reduce((s, r) => s + r.pot, 0), rake = S.reduce((s, r) => s + r.rake, 0);
  const per = S.map((r) => (r.pot > 0 ? r.rake / r.pot : 0));
  console.log(`  ${st.padEnd(10)} hands ${R.length} measurable ${S.length} | rake/pot total ${f(100 * rake / pot, 1)}% | per-hand p10 ${f(100 * q(per, 0.1), 1)} p50 ${f(100 * q(per, 0.5), 1)} p90 ${f(100 * q(per, 0.9), 1)} | rake bb/100 from table ${f(100 * rake / S.length, 1)} | mean pot ${f(pot / S.length, 1)}bb | rake>0 on ${S.filter((r) => r.rake > 0.01).length}`);
}
console.log('\nPreflop-only vs saw-flop (rake set), all stakes:');
for (const [lab, fn] of [['no flop', (r) => !r.sawFlop], ['flop+', (r) => r.sawFlop]]) {
  const S = rows.filter((r) => r.rake != null && fn(r));
  const pot = S.reduce((s, r) => s + r.pot, 0), rake = S.reduce((s, r) => s + r.rake, 0);
  console.log(`  ${lab.padEnd(8)} n ${S.length} rake/pot ${f(100 * rake / pot, 1)}% | rake==0: ${S.filter((r) => Math.abs(r.rake) < 0.01).length} | rake<0: ${S.filter((r) => r.rake < -0.01).length} | mean pot ${f(pot / S.length, 1)}`);
}
console.log('\nPot-size band (saw flop, rake set, 0<=rake/pot<=0.2 i.e. dropping obvious misreads):');
const clean = rows.filter((r) => r.rake != null && r.sawFlop && r.pot > 0 && r.rake / r.pot >= -0.001 && r.rake / r.pot <= 0.2);
for (const [lo, hi] of [[0, 5], [5, 10], [10, 20], [20, 40], [40, 80], [80, 1e9]]) {
  const S = clean.filter((r) => r.pot >= lo && r.pot < hi);
  if (!S.length) continue;
  const pot = S.reduce((s, r) => s + r.pot, 0), rake = S.reduce((s, r) => s + r.rake, 0);
  const per = S.map((r) => r.rake / r.pot);
  console.log(`  ${`${lo}-${hi === 1e9 ? '' : hi}bb`.padEnd(9)} n ${String(S.length).padStart(3)} rake/pot ${f(100 * rake / pot, 1)}% p50 ${f(100 * q(per, 0.5), 1)}% | mean rake ${f(rake / S.length)}bb | max rake ${f(Math.max(...S.map((r) => r.rake)))}bb`);
}
console.log(`\nclean rows ${clean.length}; rake/pot total ${f(100 * clean.reduce((s, r) => s + r.rake, 0) / clean.reduce((s, r) => s + r.pot, 0), 2)}%; misread rows (rake/pot >20% or <0) ${rows.filter((r) => r.rake != null && r.sawFlop && r.pot > 0 && (r.rake / r.pot > 0.2 || r.rake / r.pot < -0.001)).length}`);
console.log('\nRake paid by hero (pots hero won), by stake, and table rake per 100 hands, on clean+noflop rows:');
for (const st of [...new Set(rows.map((r) => r.blinds))]) {
  const R = rows.filter((r) => r.blinds === st && r.rake != null && !(r.sawFlop && r.pot > 0 && (r.rake / r.pot > 0.2 || r.rake / r.pot < -0.001)));
  const heroWon = R.filter((r) => r.heroDelta > 0);
  const heroRake = heroWon.reduce((s, r) => s + r.rake, 0);
  const tableRake = R.reduce((s, r) => s + r.rake, 0);
  const players = R.map((r) => r.players).filter(Boolean);
  console.log(`  ${st.padEnd(10)} n ${R.length} | table rake ${f(100 * tableRake / R.length, 1)} bb/100 | hero won ${heroWon.length} pots, paid ${f(heroRake, 1)}bb = ${f(100 * heroRake / R.length, 1)} bb/100 | mean players ${f(players.reduce((a, b) => a + b, 0) / players.length, 1)} | table rake / mean players = ${f(100 * tableRake / R.length / (players.reduce((a, b) => a + b, 0) / players.length), 1)} bb/100 fair share`);
}
console.log('\nSanity: sum of results vs -rake (should match when rake measured), first 12 clean rows:');
for (const r of clean.slice(0, 12)) console.log(`  ${r.blinds} h${r.hand} pot ${f(r.pot, 1)} rake ${f(r.rake, 2)} (${f(100 * r.rake / r.pot, 1)}%) sumDelta ${f(r.sumDelta, 2)} players ${r.players} board ${r.board}`);
console.log('\nPer-hand rake in bb at 0.05/0.1 vs published cap ($0.75 HU / $1.20 3+ / $1.50 5+ = 7.5/12/15bb): max rake seen', f(Math.max(...clean.filter((r) => r.blinds === '0.05/0.1').map((r) => r.rake))), 'bb; pots >= 100bb:', clean.filter((r) => r.blinds === '0.05/0.1' && r.pot >= 100).map((r) => `${f(r.pot, 0)}:${f(r.rake, 1)}`).join(' '));
console.log('0.1/0.2 max rake', f(Math.max(...clean.filter((r) => r.blinds === '0.1/0.2').map((r) => r.rake))), 'bb; pots >= 60bb:', clean.filter((r) => r.blinds === '0.1/0.2' && r.pot >= 60).map((r) => `${f(r.pot, 0)}:${f(r.rake, 1)}`).join(' '));
console.log('\nHero wager per hand (sum of hero act amountBB) by stake:');
for (const st of [...new Set(rows.map((r) => r.blinds))]) { const R = rows.filter((r) => r.blinds === st); console.log(`  ${st.padEnd(10)} n ${R.length} mean ${f(R.reduce((s, r) => s + r.heroPut, 0) / R.length, 2)} bb/hand`); }
