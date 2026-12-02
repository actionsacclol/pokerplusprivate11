import fs from 'node:fs';
const H = JSON.parse(fs.readFileSync('ops-hh-hands.json', 'utf8')).filter(h => Math.abs(h.res) <= 400 && h.heroStack != null && h.heroStack < 400);
for (const [label, f] of [['0.01/0.02 all', h => h.blinds === '0.01/0.02'], ['0.01/0.02 dealt 5-6', h => h.blinds === '0.01/0.02' && h.dealt >= 5 && h.dealt <= 6], ['0.01/0.02 dealt 7-9', h => h.blinds === '0.01/0.02' && h.dealt >= 7], ['0.05/0.1 all', h => h.blinds === '0.05/0.1']]) {
  const l = H.filter(f); const known = l.filter(h => h.rake != null);
  // trim misreads: rake above the published cap + slack is a ledger error, clamp to cap
  const capNow = label.startsWith('0.05') ? 15 : 16;
  const won = known.filter(h => h.heroWon && h.rake > 0);
  const tr = (r) => Math.min(r, capNow);
  const now = 100 * won.reduce((a, h) => a + tr(h.rake), 0) / known.length;
  const at = (cap) => 100 * won.reduce((a, h) => a + Math.min(tr(h.rake), cap), 0) / known.length;
  const pct = (p) => 100 * won.reduce((a, h) => a + tr(h.rake) * p / 7, 0) / known.length;
  const over7 = won.filter(h => h.rake > 7).length, atCap = won.filter(h => h.rake >= capNow - 0.6).length;
  console.log(`${label.padEnd(22)} hands ${known.length}  hero-won raked pots ${won.length} (${(100 * won.length / known.length).toFixed(1)}%)  hero rake now ${now.toFixed(1)} bb/100 | cap 7bb: ${at(7).toFixed(1)} (saves ${(now - at(7)).toFixed(1)}) | cap 4bb: ${at(4).toFixed(1)} | 5% same cap: ${pct(5).toFixed(1)} | 5%+cap 8: ${(100 * won.reduce((a, h) => a + Math.min(tr(h.rake) * 5 / 7, 8), 0) / known.length).toFixed(1)} | 4%+cap 6: ${(100 * won.reduce((a, h) => a + Math.min(tr(h.rake) * 4 / 7, 6), 0) / known.length).toFixed(1)} | pots with rake>7bb: ${over7} (${(100 * over7 / won.length).toFixed(0)}% of raked wins), at cap: ${atCap}`);
  // whole-table view (what the average seat pays)
  const all = known.filter(h => h.rake > 0); const tnow = 100 * all.reduce((a, h) => a + tr(h.rake), 0) / known.length; const t7 = 100 * all.reduce((a, h) => a + Math.min(tr(h.rake), 7), 0) / known.length; const md = l.reduce((a, h) => a + h.dealt, 0) / l.length;
  console.log(`    table rake ${tnow.toFixed(0)} bb/100 over ${md.toFixed(1)} seats = ${(tnow / md).toFixed(1)}/seat; at cap 7: ${(t7 / md).toFixed(1)}/seat (saves ${((tnow - t7) / md).toFixed(1)})`);
}
