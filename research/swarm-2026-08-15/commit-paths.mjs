// Which code path put the money in? For every acted decision that committed
// 40%+ of hero's stack in one action, record whether it came through the
// gate-eligible CALL path (toCall > 0) or the gate-blind BET path (toCall == 0),
// and how often a raise was escalated to a jam by commitSize().
//   node research/swarm-2026-08-15/commit-paths.mjs C:/Users/Krypt/Desktop/data
import fs from 'node:fs';
import path from 'node:path';

const DIR = process.argv[2] ?? 'C:/Users/Krypt/Desktop/data';
const files = fs
  .readdirSync(DIR)
  .filter((f) => /^krypt-poker-.*\.json$/.test(f) && !/CrapsCruz713/.test(f))
  .map((f) => path.join(DIR, f));

const big = { callPath: 0, betPath: 0 };
const jamlike = [];
let raises = 0;

for (const file of files) {
  const o = JSON.parse(fs.readFileSync(file, 'utf8'));
  const who = /krypt-poker-(.+?)-\d{4}-/.exec(path.basename(file))?.[1] ?? file;
  for (const sid of Object.keys(o.sessions ?? {})) {
    for (const e of Object.values(o.sessions[sid])) {
      if (e.kind !== 'decision' || e.mode === 'assistant') continue;
      const eff = e.effectiveBB ?? 0;
      const size = e.sizeBB ?? 0;
      const aggressive = e.action === 'BET' || e.action === 'RAISE' || e.action === 'ALL-IN';
      if (aggressive) raises++;
      // One action that risks 40%+ of what is behind.
      const risked = e.action === 'CALL' ? e.toCallBB ?? 0 : aggressive ? size : 0;
      if (eff > 0 && risked >= 0.4 * eff && risked >= 10) {
        if ((e.toCallBB ?? 0) > 0) big.callPath++;
        else big.betPath++;
      }
      // A raise that came out at (near) the whole stack: commitSize/clampBet.
      if (aggressive && eff > 0 && size >= eff * 0.9 && size >= 20) {
        jamlike.push({ who, sid, street: e.street, action: e.action, size, eff, pot: e.potBB, toCall: e.toCallBB, eq: e.equity, label: e.handLabel });
      }
    }
  }
}

console.log(`aggressive acted decisions: ${raises}`);
console.log(`single actions risking 40%+ of the effective stack:`);
console.log(`  through a CALL/RAISE facing a bet (gate-eligible path): ${big.callPath}`);
console.log(`  through a BET with nothing to call (no gate at all):    ${big.betPath}`);
console.log(`\nraises/bets that came out at 90%+ of the effective stack (n=${jamlike.length}):`);
for (const j of jamlike) {
  console.log(
    `  ${j.who.padEnd(10)} ${j.sid} ${j.street.padEnd(7)} ${j.action.padEnd(6)} ${String(j.size).padStart(6)}bb of eff ${String(j.eff).padStart(6)} ` +
      `pot=${j.pot} toCall=${j.toCall} eq=${j.eq} | ${j.label}`,
  );
}
