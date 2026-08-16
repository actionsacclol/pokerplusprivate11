// Print every acted decision inside the biggest stack-off hands.
//   node research/swarm-2026-08-15/drill-hand.mjs <file.json> <sessionId> <handN>
import fs from 'node:fs';

const [file, sid, nArg] = process.argv.slice(2);
const want = Number(nArg);
const o = JSON.parse(fs.readFileSync(file, 'utf8'));
const evs = Object.values(o.sessions[sid]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));

let acted = [];
for (const e of evs) {
  if (e.kind === 'decision' && e.mode !== 'assistant') acted.push(e);
  if (e.kind === 'action') acted.push(e);
  if (e.kind !== 'hand') continue;
  if (e.n === want) {
    console.log(`hand #${e.n} result=${e.resultBB} committed=${e.heroCommittedBB} endStack=${e.stackBB} aggressor=${e.heroWasAggressor}`);
    for (const d of acted) {
      if (d.kind === 'action') {
        console.log(`   ACTION solved=${d.solved?.action} ${d.solved?.sizeBB}bb -> played=${d.played?.action} ${d.played?.sizeBB}bb exact=${d.played?.exactBB} pot=${d.potBB}`);
        continue;
      }
      console.log(
        `   ${d.street.padEnd(7)} ${String(d.action).padEnd(6)} ${String(d.sizeBB).padStart(6)}bb  pot=${d.potBB} toCall=${d.toCallBB} committed=${d.committedBB} ` +
          `stack=${d.stackBB} eff=${d.effectiveBB} villains=${d.villains} pos=${d.position} eq=${d.equity} req=${d.requiredEquity} conf=${d.confidence}`,
      );
      console.log(`        ${d.handLabel} | ${d.villainRange} | ${(d.reasons ?? []).join(' || ').slice(0, 300)}`);
    }
    process.exit(0);
  }
  acted = [];
}
console.log('hand not found');
