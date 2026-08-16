// Did the commitment gate ever get the inputs it needs, and did it ever fire?
//   node research/swarm-2026-08-15/gate-reach.mjs C:/Users/Krypt/Desktop/data
import fs from 'node:fs';
import path from 'node:path';

const DIR = process.argv[2] ?? 'C:/Users/Krypt/Desktop/data';
const files = fs
  .readdirSync(DIR)
  .filter((f) => /^krypt-poker-.*\.json$/.test(f) && !/CrapsCruz713/.test(f))
  .map((f) => path.join(DIR, f));

let acted = 0;
let withCommitted = 0;
let committedNonZero = 0;
let gateFired = 0;
let honestFired = 0;
const perUser = {};
const fired = [];

const GATE = /prices as a stack-off|Money this big from this pool/;
const HONEST = /raise from this pool is a value hand/;

for (const file of files) {
  const o = JSON.parse(fs.readFileSync(file, 'utf8'));
  const who = /krypt-poker-(.+?)-\d{4}-/.exec(path.basename(file))?.[1] ?? file;
  perUser[who] = { acted: 0, withCommitted: 0, nonZero: 0, gate: 0 };
  for (const sid of Object.keys(o.sessions ?? {})) {
    for (const e of Object.values(o.sessions[sid])) {
      if (e.kind !== 'decision' || e.mode === 'assistant') continue;
      acted++;
      perUser[who].acted++;
      if (Number.isFinite(e.committedBB)) {
        withCommitted++;
        perUser[who].withCommitted++;
        if (e.committedBB > 0) {
          committedNonZero++;
          perUser[who].nonZero++;
        }
      }
      const r = (e.reasons ?? []).join(' ');
      if (GATE.test(r)) {
        gateFired++;
        perUser[who].gate++;
        fired.push({ who, sid, street: e.street, action: e.action, committed: e.committedBB, toCall: e.toCallBB, eff: e.effectiveBB });
      }
      if (HONEST.test(r)) honestFired++;
    }
  }
}

console.log(`acted decisions: ${acted}`);
console.log(`  with a committedBB field: ${withCommitted} (${((withCommitted / acted) * 100).toFixed(1)}%)`);
console.log(`  of those, committedBB > 0: ${committedNonZero}`);
console.log(`  commitment gate fired:     ${gateFired}`);
console.log(`  honest-raise overlay fired:${honestFired}`);
for (const [who, v] of Object.entries(perUser)) {
  console.log(`  ${who.padEnd(11)} acted=${String(v.acted).padStart(5)} withCommitted=${String(v.withCommitted).padStart(5)} nonZero=${String(v.nonZero).padStart(4)} gate=${v.gate}`);
}
for (const f of fired.slice(0, 20)) console.log(`   fired: ${f.who} ${f.street} ${f.action} committed=${f.committed} toCall=${f.toCall} eff=${f.eff}`);
