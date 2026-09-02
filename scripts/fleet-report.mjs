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
//    "rebuy" events and subtracted from the net. That was corrected here by
//    adding back any positive rebuy within 3s of a hand event -- a rule that is
//    WRONG on v1.2.1+ data and has been removed. The hand event is written by
//    settleHand(), which runs only after SETTLE_GRACE_MS (4s) has expired, so a
//    pot award is already inside resultBB by the time the event is stamped. The
//    3s window can therefore only ever catch genuine post-settle top-ups, and
//    adding those back credits the player with their own deposit -- 861.5bb of
//    it for one user on 2026-08-15 data, which alone moved that user from
//    -78.7 to -5.3 bb/100. Rebuys are now counted as rebuys, never as winnings.
//
// A third failure is detected rather than corrected, because it is a recorder
// bug and not an accounting one: a failed stack read returns 0 (stakeTable's
// num() coerces an absent value to zero), the stack guard believes any decrease
// unconditionally, and the hand books as a bust. The next read restores the
// stack and books a phantom win. Hands whose only acted decision was a preflop
// FOLD cannot cost more than a blind, so they identify the damage exactly; a
// file past PHANTOM_ALERT_PCT of them is reported as corrupt and its per-hand
// statistics should not be used.
//
//   node scripts/fleet-report.mjs <export.json> [more.json ...]
//   node scripts/fleet-report.mjs --dir <folder>   # every krypt-poker-*.json in it

import fs from 'node:fs';
import path from 'node:path';

/** The roadmap's stack-off line: committing 40%+ of the hand's starting stack. */
const STACKOFF_FRAC = 0.4;
/** A "win" this big with nothing committed is a top-up landing inside a hand. */
const PHANTOM_WIN_BB = 20;
/** Share of preflop-folded hands booked as real money before a file is suspect. */
const PHANTOM_ALERT_PCT = 2;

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
  // Split by street: preflop is scored against immediate pot odds, which no
  // preflop call should be scored against -- a 1bb call closing the action has
  // implied odds and multiway equity realisation that requiredEquity ignores,
  // so every one of them reads as -EV. Postflop is the honest signal.
  evCalls: { acted: 0, bad: 0, badBB: 0, actedPost: 0, badPost: 0 },
  allIns: { count: 0, subEq: 0 },
  preflop: { spots: 0, vpip: 0 },
  corrupt: [],
  results: [],
  unexplained: 0,
  unexplainedBB: 0,
};

/**
 * Mean, sd and the 95% half-width, in bb/100, measured from the hands rather
 * than assumed.
 *
 * This used to be a hardcoded `sd = 39.2 bb/hand` "working figure from the
 * roadmap". Measured, it is ~11 — 110 bb/100, which is where 6-max actually
 * sits. The 39.2 was roughly the *corrupt* file's spread, so the constant was
 * an artefact of the stack-read bug and every error bar the project ever quoted
 * was about 3.4x too wide. That made the work look unmeasurable when a decisive
 * winrate verdict is a few thousand hands away.
 */
function spread(xs) {
  const n = xs.length;
  if (n < 2) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  return { n, sd, halfBB100: (1.96 * sd * 100) / Math.sqrt(n) };
}

for (const file of files()) {
  const o = JSON.parse(fs.readFileSync(file, 'utf8'));
  const who = /krypt-poker-(.+?)-\d{4}-/.exec(path.basename(file))?.[1] ?? path.basename(file);
  const user = {
    hands: 0,
    r1Hands: 0,
    netBB: 0,
    legitRebuyBB: 0,
    preR1Sessions: 0,
    r1Sessions: 0,
    readsOn: 0,
    stackoffs: [],
    evCalls: { acted: 0, bad: 0, badBB: 0, actedPost: 0, badPost: 0 },
    allIns: { count: 0, subEq: 0 },
    preflop: { spots: 0, vpip: 0 },
    phantomWinBB: 0,
    phantomWins: 0,
    // Hands whose only acted decision was a preflop fold, and how many of those
    // were booked as real money. The second number over the first is the file's
    // stack-misread rate.
    foldOnly: 0,
    foldOnlyBroken: 0,
    results: [],
    // Hands whose result is bigger than the largest pot their own reads ever
    // saw. Every chip hero loses is in the pot, so this cannot happen; it is the
    // stack falling on a read the pot does not account for. Fixed at source on
    // 2026-08-15 by the loss ceiling in reconcileStack — these are the hands
    // recorded before that guard existed.
    unexplained: 0,
    unexplainedBB: 0,
  };

  for (const sid of Object.keys(o.sessions ?? {})) {
    const evs = Object.values(o.sessions[sid]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    const handEvents = evs.filter((e) => e.kind === 'hand');
    if (handEvents.length === 0) continue;

    const start = evs.find((e) => e.kind === 'session-start');
    const isR1 = handEvents.some((e) => Number.isFinite(e.heroCommittedBB));
    if (start?.useOpponentReads === true) user.readsOn++;

    let sumResult = 0;
    // The decisions the loop acted on since the last hand boundary, so a hand
    // can be checked against what hero actually did in it.
    let acted = [];
    // The biggest pot this hand's reads ever saw — assistant-mode events count,
    // because a preview is still a reading of the same felt.
    let maxPot = 0;
    for (const e of evs) {
      // What the pot could have reached, not what it read. `potBB` on a decision
      // is the pot BEFORE hero acts, so the price hero faced and the size hero
      // was about to put in both still have to land in it. Bounding on the bare
      // reading flagged every hand hero raised and won.
      if ((e.kind === 'decision' || e.kind === 'action') && Number.isFinite(e.potBB)) {
        maxPot = Math.max(maxPot, e.potBB + (e.toCallBB ?? 0) + (e.sizeBB ?? 0));
      }
      if (e.kind === 'hand') {
        const result = e.resultBB ?? 0;
        const committed = e.heroCommittedBB;
        // Only what hero put in is bounded by what hero could see: a win is
        // paid out of villains' stacks, which no reading of hero's own spot
        // constrains. Flagging big wins here was reading raises as misreads.
        const unexplained = Number.isFinite(committed) && Math.max(committed, -result) > maxPot + 2;
        if (unexplained) {
          user.unexplained++;
          user.unexplainedBB += result;
        }
        maxPot = 0;
        // A top-up made after the next hand is dealt is invisible to the
        // recorder's between-hands rebuy check and lands inside that hand's
        // result. You cannot win 20bb having never put a chip in, so this is a
        // deposit and it is not poker winnings.
        //
        // Unless the chip went in as a shove. `heroCommittedBB` reads 0 on
        // all-in hands — the commit accumulator never sees the jam land, the
        // seat's chips vanish with the seat — so on the 2026-09-01 round this
        // rule as first written labelled 11 real wins (TT jams 14bb, wins 25;
        // AA raises for the stack, wins 35.5) as deposits: 568bb stripped from
        // a -635bb cohort. A hand with an all-in, or a raise for nine-tenths
        // of the stack, put its money in whatever the accumulator says.
        const shoved = acted.some(
          (d) => d.action === 'ALL-IN' || (Number.isFinite(d.sizeBB) && Number.isFinite(d.stackBB) && d.sizeBB >= d.stackBB * 0.9),
        );
        const phantom = Number.isFinite(committed) && result >= PHANTOM_WIN_BB && committed <= 1 && !shoved;
        if (phantom) {
          user.phantomWins++;
          user.phantomWinBB += result;
        } else {
          sumResult += result;
          // Kept so the error bar can be measured rather than assumed. Only R-1
          // hands: on the old schema per-hand results do not carry the award, so
          // their spread is the recorder's, not the game's.
          if (isR1) user.results.push(result);
        }

        // Hero folded preflop and did nothing else: the hand cost a blind, and
        // any larger figure on it is the stack reading wrong.
        if (acted.length === 1 && acted[0].street === 'preflop' && acted[0].action === 'FOLD') {
          user.foldOnly++;
          if (Math.abs(result) > 3 || (committed ?? 0) > 3) user.foldOnlyBroken++;
        }
        acted = [];

        if (Number.isFinite(committed) && !phantom) {
          // The hand's starting stack is its ending stack minus its result —
          // both recorded at the same settle, so the division is consistent
          // even where a late award is missing from both sides.
          const startStack = (e.stackBB ?? 0) - result;
          const frac = startStack > 1 ? committed / startStack : 0;
          if (frac >= STACKOFF_FRAC && committed >= 10) {
            user.stackoffs.push({ who, sid, committedBB: committed, resultBB: result, frac, unexplained });
          }
        }
      }
      // Money moving between hands is a deposit or a withdrawal, never a result.
      // See the header: the award-misfiling window that used to live here could
      // only ever catch genuine top-ups, and adding them back paid the player
      // their own money.
      if (e.kind === 'rebuy' && (e.addedBB ?? 0) > 0) user.legitRebuyBB += e.addedBB;
      // Only decisions the loop acted on. 85% of decision events in assistant
      // mode are previews of spots nobody played; counting them ruined a whole
      // generation of statistics.
      if (e.kind === 'decision' && e.mode !== 'assistant') {
        acted.push(e);
        if (e.street === 'preflop') {
          user.preflop.spots++;
          if (e.action && e.action !== 'FOLD' && e.action !== 'CHECK') user.preflop.vpip++;
        }
        if (e.action === 'CALL' && Number.isFinite(e.equity) && Number.isFinite(e.requiredEquity)) {
          const bad = e.equity < e.requiredEquity - 0.02;
          user.evCalls.acted++;
          if (bad) {
            user.evCalls.bad++;
            user.evCalls.badBB += e.toCallBB ?? 0;
          }
          if (e.street !== 'preflop') {
            user.evCalls.actedPost++;
            if (bad) user.evCalls.badPost++;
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
      net = sumResult;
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
      `   top-ups (not winnings) ${user.legitRebuyBB.toFixed(1)}bb` +
      (user.phantomWins ? `   + ${user.phantomWinBB.toFixed(1)}bb over ${user.phantomWins} hand(s) held out as top-ups booked as wins` : ''),
  );
  console.log(
    `  stack-offs (>=40% stack, >=10bb) ${user.stackoffs.length}  net ${fmt(user.stackoffs.reduce((n, s) => n + s.resultBB, 0))}bb` +
      `   acted calls ${user.evCalls.acted}, -EV ${user.evCalls.bad} (${pct(user.evCalls.bad, user.evCalls.acted)})` +
      `   all-ins ${user.allIns.count}, sub-40%-eq ${user.allIns.subEq}`,
  );
  if (user.unexplained) {
    console.log(
      `  !! ${user.unexplained} hand(s) lost or won more than the biggest pot their own reads ever saw` +
        `, net ${user.unexplainedBB.toFixed(1)}bb — the stack fell where the pot cannot account for it.`,
    );
  }
  const us = spread(user.results);
  if (us) {
    const wr = (user.netBB / user.hands) * 100;
    console.log(
      `  CI95 ±${us.halfBB100.toFixed(0)} bb/100 on ${us.n} R-1 hands` +
        `   interval [${(wr - us.halfBB100).toFixed(1)}, ${(wr + us.halfBB100).toFixed(1)}]` +
        `${wr + us.halfBB100 < 0 ? '  (losing, significant)' : '  (not significant)'}`,
    );
  }
  console.log(
    `  postflop -EV calls ${user.evCalls.badPost}/${user.evCalls.actedPost} (${pct(user.evCalls.badPost, user.evCalls.actedPost)})` +
      `  — the preflop share of the line above is scored on immediate pot odds and is not a leak`,
  );
  if (user.preflop.spots > 20) {
    console.log(`  preflop acted spots ${user.preflop.spots}, entered ${pct(user.preflop.vpip, user.preflop.spots)}`);
  }
  // The stack-misread rate. Above a couple of percent the per-hand numbers in
  // this file describe the reader, not the player.
  const brokenPct = user.foldOnly > 0 ? (user.foldOnlyBroken / user.foldOnly) * 100 : 0;
  if (brokenPct >= PHANTOM_ALERT_PCT) {
    fleet.corrupt.push(who);
    console.log(
      `  !! CORRUPT: ${user.foldOnlyBroken}/${user.foldOnly} (${brokenPct.toFixed(1)}%) of preflop-folded hands booked real money.\n` +
        `     A failed stack read returns 0 and the guard believes every decrease, so these hands\n` +
        `     book as busts and the recovering read books a phantom win. Per-hand statistics from\n` +
        `     this file — stack-offs above all — are measuring the reader. Exclude it.`,
    );
  }

  // A file that fails the stack-read check is reported on its own line and then
  // left out of every fleet total. Averaging a corrupt file into the fleet is
  // how one user's reader became the fleet's winrate.
  if (brokenPct >= PHANTOM_ALERT_PCT) continue;

  fleet.users++;
  fleet.hands += user.hands;
  fleet.r1Hands += user.r1Hands;
  fleet.netBB += user.netBB;
  fleet.stackoffs.push(...user.stackoffs);
  fleet.evCalls.acted += user.evCalls.acted;
  fleet.evCalls.bad += user.evCalls.bad;
  fleet.evCalls.badBB += user.evCalls.badBB;
  fleet.evCalls.actedPost += user.evCalls.actedPost;
  fleet.evCalls.badPost += user.evCalls.badPost;
  fleet.results.push(...user.results);
  fleet.unexplained += user.unexplained;
  fleet.unexplainedBB += user.unexplainedBB;
  fleet.allIns.count += user.allIns.count;
  fleet.allIns.subEq += user.allIns.subEq;
  fleet.preflop.spots += user.preflop.spots;
  fleet.preflop.vpip += user.preflop.vpip;
}

console.log(`\n${'─'.repeat(72)}`);
console.log(`FLEET  ${fleet.users} users, ${fleet.hands} hands (${fleet.r1Hands} on R-1 capture)`);
console.log(`  corrected net ${fmt(fleet.netBB)}bb   ${fmt(fleet.hands ? (fleet.netBB / fleet.hands) * 100 : NaN)} bb/100`);
// The honest error bar, so a hot or cold fleet week is never mistaken for a
// strategy verdict — measured from these hands, not assumed. See spread().
const fs95 = spread(fleet.results);
if (fs95) {
  const wr = (fleet.netBB / fleet.hands) * 100;
  console.log(
    `  CI95 on that winrate: ±${fs95.halfBB100.toFixed(0)} bb/100 at n=${fs95.n} R-1 hands ` +
      `(measured sd ${fs95.sd.toFixed(1)} bb/hand = ${(fs95.sd * 10).toFixed(0)} bb/100)`,
  );
  console.log(`    interval [${(wr - fs95.halfBB100).toFixed(1)}, ${(wr + fs95.halfBB100).toFixed(1)}] bb/100`);
  // What it would take to actually settle the question, at this spread.
  const need = (half) => Math.round((1.96 * fs95.sd * 100 / half) ** 2);
  console.log(`    to resolve ±25 bb/100: ${need(25).toLocaleString()} hands   ±10: ${need(10).toLocaleString()}`);
  // One hand can carry a fifth of the variance, and one of those turned out to
  // be a misread. A verdict that rests on a handful of hands is not a verdict.
  const mean = fleet.results.reduce((a, b) => a + b, 0) / fs95.n;
  const tot = fleet.results.reduce((a, b) => a + (b - mean) ** 2, 0);
  const top = [...fleet.results].sort((a, b) => Math.abs(b - mean) - Math.abs(a - mean));
  const share = (k) => ((top.slice(0, k).reduce((a, b) => a + (b - mean) ** 2, 0) / tot) * 100).toFixed(0);
  console.log(`    variance concentration: largest hand ${share(1)}%, top 5 ${share(5)}%, top 10 ${share(10)}%`);
}
console.log(
  `  stack-offs ${fleet.stackoffs.length} (${((fleet.stackoffs.length / Math.max(1, fleet.r1Hands)) * 100).toFixed(1)}/100 R-1 hands)   ` +
    `net of those hands ${fmt(fleet.stackoffs.reduce((n, s) => n + s.resultBB, 0))}bb`,
);
if (fleet.unexplained) {
  console.log(
    `  ${fleet.unexplained} hand(s) (${pct(fleet.unexplained, fleet.r1Hands)}) moved more money than their own pot reads\n` +
      `  can account for, net ${fleet.unexplainedBB.toFixed(1)}bb — ${pct(Math.abs(fleet.unexplainedBB), Math.abs(fleet.netBB))} of the fleet total.\n` +
      `  These are stack misreads, not poker. Recorded before the loss ceiling shipped 2026-08-15;\n` +
      `  they should be excluded from any per-hand conclusion, the stack-off line above included.`,
  );
}
console.log(
  `  acted -EV calls ${fleet.evCalls.bad}/${fleet.evCalls.acted} (${pct(fleet.evCalls.bad, fleet.evCalls.acted)})   ` +
    `all-ins ${fleet.allIns.count}, sub-40%-eq ${fleet.allIns.subEq} (${pct(fleet.allIns.subEq, fleet.allIns.count)})`,
);
console.log(
  `  of those, postflop ${fleet.evCalls.badPost}/${fleet.evCalls.actedPost} (${pct(fleet.evCalls.badPost, fleet.evCalls.actedPost)})` +
    ` — the honest fold-model number; preflop calls are scored on immediate pot odds and always read as -EV`,
);
if (fleet.preflop.spots > 0) {
  console.log(`  preflop acted spots ${fleet.preflop.spots}, entered ${pct(fleet.preflop.vpip, fleet.preflop.spots)}`);
}
if (fleet.corrupt.length) {
  console.log(
    `\n  ${fleet.corrupt.length} file(s) excluded from every total above, having failed the\n` +
      `  stack-read check: ${fleet.corrupt.join(', ')}.`,
  );
}

const worst = fleet.stackoffs
  .filter((s) => s.resultBB < 0)
  .sort((a, b) => a.resultBB - b.resultBB)
  .slice(0, 10);
if (worst.length) {
  console.log('\n  worst stack-off losses:');
  for (const s of worst) {
    console.log(
      `    ${s.who.padEnd(12)} ${s.sid}  committed ${fmt(s.committedBB, 6)}bb (${(s.frac * 100).toFixed(0)}% of stack)  result ${fmt(s.resultBB, 7)}bb` +
        (s.unexplained ? '   <- MISREAD, not a poker decision' : ''),
    );
  }
  const real = worst.filter((s) => !s.unexplained).length;
  if (real < worst.length) {
    console.log(
      `    (${worst.length - real} of these ${worst.length} moved more money than the pot ever held.\n` +
        `     Read the unmarked ones as strategy; the marked ones are the reader.)`,
    );
  }
}
console.log(`\n  5k-hand Tier-1 validation: ${fleet.r1Hands}/5000 R-1 hands (${pct(fleet.r1Hands, 5000)})`);
