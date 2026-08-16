// Anatomy of the fleet's stack-offs, for the engine audit.
//
// Answers one question the code review could not answer from the source alone:
// when the money went in big, was hero the aggressor or the caller, was the pot
// heads-up or multiway, and did the engine believe it was playing for hero's own
// stack (effectiveBB === stackBB) or for a shorter opponent's?
//
//   node research/swarm-2026-08-15/stackoff-anatomy.mjs C:/Users/Krypt/Desktop/data
//
// Data rules honoured: CrapsCruz713 excluded, mode==='assistant' decisions
// ignored, rebuy-as-win hands (result >= 20bb on <= 1bb committed) dropped.

import fs from 'node:fs';
import path from 'node:path';

const DIR = process.argv[2] ?? 'C:/Users/Krypt/Desktop/data';
const STACKOFF_FRAC = 0.4;
const PHANTOM_WIN_BB = 20;
const SKIP = /CrapsCruz713/;

const files = fs
  .readdirSync(DIR)
  .filter((f) => /^krypt-poker-.*\.json$/.test(f) && !SKIP.test(f))
  .map((f) => path.join(DIR, f));

const rows = [];
const allIns = [];
let hands = 0;
let actedDecisions = 0;

for (const file of files) {
  const o = JSON.parse(fs.readFileSync(file, 'utf8'));
  const who = /krypt-poker-(.+?)-\d{4}-/.exec(path.basename(file))?.[1] ?? file;

  for (const sid of Object.keys(o.sessions ?? {})) {
    const evs = Object.values(o.sessions[sid]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    let acted = [];
    for (const e of evs) {
      if (e.kind === 'decision' && e.mode !== 'assistant') {
        acted.push(e);
        actedDecisions++;
        if (e.action === 'ALL-IN') {
          allIns.push({
            who,
            sid,
            street: e.street,
            equity: e.equity,
            required: e.requiredEquity,
            villains: e.villains ?? null,
            eff: e.effectiveBB ?? null,
            stack: e.stackBB ?? null,
            committed: e.committedBB ?? null,
            toCall: e.toCallBB ?? null,
            pot: e.potBB ?? null,
            label: e.handLabel,
            reason: (e.reasons ?? [])[0] ?? '',
          });
        }
      }
      if (e.kind !== 'hand') continue;
      hands++;
      const result = e.resultBB ?? 0;
      const committed = e.heroCommittedBB;
      const phantom = Number.isFinite(committed) && result >= PHANTOM_WIN_BB && committed <= 1;
      const startStack = (e.stackBB ?? 0) - result;
      const frac = Number.isFinite(committed) && startStack > 1 ? committed / startStack : 0;
      if (!phantom && Number.isFinite(committed) && frac >= STACKOFF_FRAC && committed >= 10) {
        // The biggest thing hero did in the hand decides aggressor vs caller.
        const rank = { FOLD: 0, CHECK: 1, CALL: 2, BET: 3, RAISE: 4, 'ALL-IN': 5 };
        let top = null;
        for (const d of acted) if (!top || (rank[d.action] ?? 0) > (rank[top.action] ?? 0)) top = d;
        // The decision that actually put the money past the trigger.
        const big = acted.filter((d) => (d.committedBB ?? 0) + (d.toCallBB ?? 0) >= 0.4 * startStack);
        const at = big[0] ?? top;
        rows.push({
          who,
          sid,
          n: e.n,
          committed,
          result,
          startStack,
          frac,
          topAction: top?.action ?? 'n/a',
          street: at?.street ?? 'n/a',
          villains: at?.villains ?? null,
          eff: at?.effectiveBB ?? null,
          stack: at?.stackBB ?? null,
          equity: at?.equity ?? null,
          required: at?.requiredEquity ?? null,
          decisions: acted.length,
        });
      }
      acted = [];
    }
  }
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const line = (label, xs) => {
  const w = xs.filter((r) => r.result > 0);
  const l = xs.filter((r) => r.result <= 0);
  console.log(
    `${label.padEnd(26)} n=${String(xs.length).padStart(3)}  net=${sum(xs.map((r) => r.result)).toFixed(1).padStart(9)}bb  ` +
      `won ${String(w.length).padStart(3)} avg ${(w.length ? sum(w.map((r) => r.result)) / w.length : 0).toFixed(1).padStart(6)}  ` +
      `lost ${String(l.length).padStart(3)} avg ${(l.length ? sum(l.map((r) => r.result)) / l.length : 0).toFixed(1).padStart(7)}`,
  );
};

console.log(`files: ${files.length}, hands: ${hands}, acted decisions: ${actedDecisions}`);
console.log(`\n── Stack-offs (>=40% of starting stack, >=10bb) ──`);
line('all', rows);
line('hero aggressor (BET/RAISE/AI)', rows.filter((r) => r.topAction === 'BET' || r.topAction === 'RAISE' || r.topAction === 'ALL-IN'));
line('hero caller (CALL top)', rows.filter((r) => r.topAction === 'CALL'));
line('heads-up at the big spot', rows.filter((r) => r.villains === 1));
line('multiway at the big spot', rows.filter((r) => r.villains >= 2));
line('eff === stack (hero covered)', rows.filter((r) => r.eff !== null && r.stack !== null && Math.abs(r.eff - r.stack) < 0.01));
line('eff < stack (hero covers)', rows.filter((r) => r.eff !== null && r.stack !== null && r.eff < r.stack - 0.01));
for (const s of ['preflop', 'flop', 'turn', 'river']) line(`street ${s}`, rows.filter((r) => r.street === s));

console.log(`\n── Worst 12 ──`);
for (const r of [...rows].sort((a, b) => a.result - b.result).slice(0, 12)) {
  console.log(
    `  ${r.who.padEnd(10)} #${String(r.n).padStart(4)} ${r.sid}  committed ${r.committed.toFixed(1).padStart(6)}bb of ${r.startStack.toFixed(0).padStart(3)}  ` +
      `result ${r.result.toFixed(1).padStart(7)}  top=${(r.topAction ?? '').padEnd(6)} ${String(r.street).padEnd(7)} ` +
      `villains=${r.villains} eff=${r.eff} stack=${r.stack} eq=${r.equity}`,
  );
}

console.log(`\n── ALL-IN decisions actually acted on (n=${allIns.length}) ──`);
const sub = allIns.filter((a) => Number.isFinite(a.equity) && a.equity < 0.4);
console.log(`under 40% equity: ${sub.length}/${allIns.length}`);
for (const s of ['preflop', 'flop', 'turn', 'river']) {
  const st = allIns.filter((a) => a.street === s);
  const stSub = st.filter((a) => Number.isFinite(a.equity) && a.equity < 0.4);
  const mw = st.filter((a) => (a.villains ?? 1) >= 2);
  console.log(`  ${s.padEnd(8)} n=${String(st.length).padStart(3)}  sub-40%: ${stSub.length}  multiway: ${mw.length}`);
}
console.log('\n  every sub-40% all-in:');
for (const a of sub) {
  console.log(
    `   ${a.who.padEnd(10)} ${a.street.padEnd(7)} eq=${(a.equity * 100).toFixed(1)}% req=${((a.required ?? 0) * 100).toFixed(0)}% ` +
      `villains=${a.villains} eff=${a.eff} stack=${a.stack} committed=${a.committed} toCall=${a.toCall} pot=${a.pot} | ${a.label} | ${String(a.reason).slice(0, 90)}`,
  );
}
