// Can the engine be blamed for each stack-off? Compare what the hand cost with
// what the recorded decisions actually put in. A hand that committed 241bb
// through four CHECK decisions was not an engine decision at all.
//   node research/swarm-2026-08-15/attribution.mjs C:/Users/Krypt/Desktop/data
import fs from 'node:fs';
import path from 'node:path';

const DIR = process.argv[2] ?? 'C:/Users/Krypt/Desktop/data';
const files = fs
  .readdirSync(DIR)
  .filter((f) => /^krypt-poker-.*\.json$/.test(f) && !/CrapsCruz713/.test(f))
  .map((f) => path.join(DIR, f));

const rows = [];
for (const file of files) {
  const o = JSON.parse(fs.readFileSync(file, 'utf8'));
  const who = /krypt-poker-(.+?)-\d{4}-/.exec(path.basename(file))?.[1] ?? file;
  for (const sid of Object.keys(o.sessions ?? {})) {
    const evs = Object.values(o.sessions[sid]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    let acted = [];
    for (const e of evs) {
      if (e.kind === 'decision' && e.mode !== 'assistant') acted.push(e);
      if (e.kind !== 'hand') continue;
      const result = e.resultBB ?? 0;
      const committed = e.heroCommittedBB;
      const start = (e.stackBB ?? 0) - result;
      if (Number.isFinite(committed) && committed >= 10 && start > 1 && committed / start >= 0.4 && !(result >= 20 && committed <= 1)) {
        // The most the recorded decisions can account for: calls add up, and a
        // bet/raise is a raise-to, so the largest one stands for the street.
        let visible = 0;
        for (const d of acted) {
          if (d.action === 'CALL') visible += d.toCallBB ?? 0;
          else if (d.action === 'BET' || d.action === 'RAISE' || d.action === 'ALL-IN') visible = Math.max(visible, d.sizeBB ?? 0);
        }
        rows.push({ who, sid, n: e.n, committed, result, visible, decisions: acted.length });
      }
      acted = [];
    }
  }
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const unexplained = rows.filter((r) => r.visible < r.committed * 0.5);
console.log(`stack-offs: ${rows.length}, net ${sum(rows.map((r) => r.result)).toFixed(1)}bb`);
console.log(`  where the recorded decisions account for < half the money: ${unexplained.length}, net ${sum(unexplained.map((r) => r.result)).toFixed(1)}bb`);
for (const r of unexplained.sort((a, b) => a.result - b.result)) {
  console.log(`   ${r.who.padEnd(10)} #${String(r.n).padStart(4)} ${r.sid} committed=${r.committed.toFixed(1)} visible=${r.visible.toFixed(1)} result=${r.result.toFixed(1)} decisions=${r.decisions}`);
}
const explained = rows.filter((r) => r.visible >= r.committed * 0.5);
console.log(`  explained by the engine's own actions: ${explained.length}, net ${sum(explained.map((r) => r.result)).toFixed(1)}bb`);
const w = explained.filter((r) => r.result > 0);
const l = explained.filter((r) => r.result <= 0);
console.log(`   won ${w.length} avg ${(sum(w.map((r) => r.result)) / (w.length || 1)).toFixed(1)}  lost ${l.length} avg ${(sum(l.map((r) => r.result)) / (l.length || 1)).toFixed(1)}`);
