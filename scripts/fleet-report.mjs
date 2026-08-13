// What did the fleet's exports actually record — and what do they say?
//
// Reads the single-file exports users send in (krypt-poker-<name>-<stamp>.json)
// and answers the questions the Tier-2 roadmap validates on: how many hands,
// at what corrected winrate, with how many stack-offs, and how many of those
// were -EV when the money went in.
//
// "Corrected" is doing real work here. Two recorder bugs are known and dated,
// and this script undoes both rather than trusting any recorded total:
//
//  - Pre-R-1 sessions (no heroCommittedBB on hand events): per-hand resultBB
//    misses pot awards that landed after the hand event. The session total is
//    taken from the last hand's running netBB, per the established reading
//    rule for old data.
//  - v1.2.0 sessions: awards landing 0.8-2s after the boundary were booked as
//    "rebuy" events and subtracted from the net. Any positive rebuy within 3s
//    of a hand event is added back. Fixed in v1.2.1 by the settle grace; on
//    v1.2.1+ data the correction finds nothing and changes nothing.
//
//   node scripts/fleet-report.mjs <export.json> [more.json ...]
//   node scripts/fleet-report.mjs --dir <folder>   # every krypt-poker-*.json in it

import fs from 'node:fs';
import path from 'node:path';

/** A won pot lands on the stack within a beat or two; a human top-up does not. */
const AWARD_WINDOW_MS = 3000;
/** The roadmap's stack-off line: committing 40%+ of the hand's starting stack. */
const STACKOFF_FRAC = 0.4;

function files() {
  const argv = process.argv.slice(2);
  const di = argv.indexOf('--dir');
  if (di >= 0) {
    const dir = argv[di + 1] ?? '.';
    return fs
      .readdirSync(dir)
      .filter((f) => /^krypt-poker-.*\.json$/.test(f))
      .map((f) => path.join(dir, f));
  }
  return argv;
}

const fmt = (n, w = 8) => (Number.isFinite(n) ? n.toFixed(1) : 'n/a').padStart(w);
const pct = (n, d) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : 'n/a');

const fleet = {
  users: 0,
  hands: 0,
  r1Hands: 0,
  netBB: 0,
  stackoffs: [],
  evCalls: { acted: 0, bad: 0, badBB: 0 },
  allIns: { count: 0, subEq: 0 },
  preflop: { spots: 0, vpip: 0 },
};

for (const file of files()) {
  const o = JSON.parse(fs.readFileSync(file, 'utf8'));
  const who = /krypt-poker-(.+?)-\d{4}-/.exec(path.basename(file))?.[1] ?? path.basename(file);
  const user = {
    hands: 0,
    r1Hands: 0,
    netBB: 0,
    suspectBB: 0,
    legitRebuyBB: 0,
    preR1Sessions: 0,
    r1Sessions: 0,
    readsOn: 0,
    stackoffs: [],
    evCalls: { acted: 0, bad: 0, badBB: 0 },
    allIns: { count: 0, subEq: 0 },
    preflop: { spots: 0, vpip: 0 },
  };

  for (const sid of Object.keys(o.sessions ?? {})) {
    const evs = Object.values(o.sessions[sid]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    const handEvents = evs.filter((e) => e.kind === 'hand');
    if (handEvents.length === 0) continue;

    const start = evs.find((e) => e.kind === 'session-start');
    const isR1 = handEvents.some((e) => Number.isFinite(e.heroCommittedBB));
    if (start?.useOpponentReads === true) user.readsOn++;

    let sumResult = 0;
    let lastHandAt = 0;
    let suspect = 0;
    for (const e of evs) {
      if (e.kind === 'hand') {
        sumResult += e.resultBB ?? 0;
        lastHandAt = e.at ?? 0;
        if (Number.isFinite(e.heroCommittedBB)) {
          // The hand's starting stack is its ending stack minus its result —
          // both recorded at the same settle, so the division is consistent
          // even where a late award is missing from both sides.
          const startStack = (e.stackBB ?? 0) - (e.resultBB ?? 0);
          const frac = startStack > 1 ? e.heroCommittedBB / startStack : 0;
          if (frac >= STACKOFF_FRAC && e.heroCommittedBB >= 10) {
            user.stackoffs.push({ who, sid, committedBB: e.heroCommittedBB, resultBB: e.resultBB ?? 0, frac });
          }
        }
      }
      if (e.kind === 'rebuy' && (e.addedBB ?? 0) > 0 && lastHandAt > 0 && (e.at ?? 0) - lastHandAt < AWARD_WINDOW_MS) {
        suspect += e.addedBB;
      } else if (e.kind === 'rebuy' && (e.addedBB ?? 0) > 0) {
        user.legitRebuyBB += e.addedBB;
      }
      // Only decisions the loop acted on. 85% of decision events in assistant
      // mode are previews of spots nobody played; counting them ruined a whole
      // generation of statistics.
      if (e.kind === 'decision' && e.mode !== 'assistant') {
        if (e.street === 'preflop') {
          user.preflop.spots++;
          if (e.action && e.action !== 'FOLD' && e.action !== 'CHECK') user.preflop.vpip++;
        }
        if (e.action === 'CALL' && Number.isFinite(e.equity) && Number.isFinite(e.requiredEquity)) {
          user.evCalls.acted++;
          if (e.equity < e.requiredEquity - 0.02) {
            user.evCalls.bad++;
            user.evCalls.badBB += e.toCallBB ?? 0;
          }
        }
        if (e.action === 'ALL-IN' || (Number.isFinite(e.sizeBB) && Number.isFinite(e.stackBB) && e.sizeBB >= e.stackBB * 0.98)) {
          user.allIns.count++;
          if (Number.isFinite(e.equity) && e.equity < 0.4) user.allIns.subEq++;
        }
      }
    }

    let net;
    if (isR1) {
      net = sumResult + suspect;
      user.suspectBB += suspect;
      user.r1Sessions++;
      user.r1Hands += handEvents.length;
    } else {
      // Old schema: the running total on the last hand event, which absorbs
      // the award lag in aggregate where per-hand results do not.
      net = handEvents[handEvents.length - 1].netBB ?? sumResult;
      user.preR1Sessions++;
    }
    user.hands += handEvents.length;
    user.netBB += net;
  }

  console.log(`\n${who}  (app ${o.appVersion ?? '?'}, exported ${String(o.exportedAt ?? '').slice(0, 10)})`);
  console.log(
    `  hands ${String(user.hands).padStart(5)}  (${user.r1Hands} on R-1 capture)   sessions ${user.r1Sessions} new / ${user.preR1Sessions} old` +
      (user.readsOn ? `   !! ${user.readsOn} session(s) ran with opponent reads ON` : ''),
  );
  console.log(
    `  corrected net ${fmt(user.netBB)}bb  (${fmt(user.hands ? (user.netBB / user.hands) * 100 : NaN)} bb/100)` +
      `   awards un-misfiled +${user.suspectBB.toFixed(1)}bb   real top-ups ${user.legitRebuyBB.toFixed(1)}bb`,
  );
  console.log(
    `  stack-offs (>=40% stack, >=10bb) ${user.stackoffs.length}  net ${fmt(user.stackoffs.reduce((n, s) => n + s.resultBB, 0))}bb` +
      `   acted calls ${user.evCalls.acted}, -EV ${user.evCalls.bad} (${pct(user.evCalls.bad, user.evCalls.acted)})` +
      `   all-ins ${user.allIns.count}, sub-40%-eq ${user.allIns.subEq}`,
  );
  if (user.preflop.spots > 20) {
    console.log(`  preflop acted spots ${user.preflop.spots}, entered ${pct(user.preflop.vpip, user.preflop.spots)}`);
  }

  fleet.users++;
  fleet.hands += user.hands;
  fleet.r1Hands += user.r1Hands;
  fleet.netBB += user.netBB;
  fleet.stackoffs.push(...user.stackoffs);
  fleet.evCalls.acted += user.evCalls.acted;
  fleet.evCalls.bad += user.evCalls.bad;
  fleet.evCalls.badBB += user.evCalls.badBB;
  fleet.allIns.count += user.allIns.count;
  fleet.allIns.subEq += user.allIns.subEq;
  fleet.preflop.spots += user.preflop.spots;
  fleet.preflop.vpip += user.preflop.vpip;
}

console.log(`\n${'─'.repeat(72)}`);
console.log(`FLEET  ${fleet.users} users, ${fleet.hands} hands (${fleet.r1Hands} on R-1 capture)`);
console.log(`  corrected net ${fmt(fleet.netBB)}bb   ${fmt(fleet.hands ? (fleet.netBB / fleet.hands) * 100 : NaN)} bb/100`);
// The honest error bar, so a hot or cold fleet week is never mistaken for a
// strategy verdict. sd ~= 39.2bb/hand is the working figure from the roadmap.
if (fleet.hands > 0) {
  const half = (1.96 * 3920) / Math.sqrt(fleet.hands);
  console.log(`  CI95 on that winrate: ±${half.toFixed(0)} bb/100 at n=${fleet.hands}`);
}
console.log(
  `  stack-offs ${fleet.stackoffs.length} (${((fleet.stackoffs.length / Math.max(1, fleet.r1Hands)) * 100).toFixed(1)}/100 R-1 hands)   ` +
    `net of those hands ${fmt(fleet.stackoffs.reduce((n, s) => n + s.resultBB, 0))}bb`,
);
console.log(
  `  acted -EV calls ${fleet.evCalls.bad}/${fleet.evCalls.acted} (${pct(fleet.evCalls.bad, fleet.evCalls.acted)})   ` +
    `all-ins ${fleet.allIns.count}, sub-40%-eq ${fleet.allIns.subEq} (${pct(fleet.allIns.subEq, fleet.allIns.count)})`,
);
if (fleet.preflop.spots > 0) {
  console.log(`  preflop acted spots ${fleet.preflop.spots}, entered ${pct(fleet.preflop.vpip, fleet.preflop.spots)}`);
}

const worst = fleet.stackoffs
  .filter((s) => s.resultBB < 0)
  .sort((a, b) => a.resultBB - b.resultBB)
  .slice(0, 10);
if (worst.length) {
  console.log('\n  worst stack-off losses:');
  for (const s of worst) {
    console.log(
      `    ${s.who.padEnd(12)} ${s.sid}  committed ${fmt(s.committedBB, 6)}bb (${(s.frac * 100).toFixed(0)}% of stack)  result ${fmt(s.resultBB, 7)}bb`,
    );
  }
}
console.log(`\n  5k-hand Tier-1 validation: ${fleet.r1Hands}/5000 R-1 hands (${pct(fleet.r1Hands, 5000)})`);
