// What did the last session actually capture?
//
// Written because the honest answer for the four sessions before it was "less
// than it looked like". Every opponent read came back a rock off 739 hands, and
// nothing in the app said so: the bet selector was returning nothing, the stats
// derived from it were all zero, and a zero is what a passive table looks like
// too. Nobody was lied to on purpose. There was simply no cheap way to ask.
//
// This is that cheap way. It answers one question per check, out loud, and says
// FAIL rather than printing a number and leaving the reader to notice. Run it
// after a short session before committing to a long one.
//
//   node scripts/inspect-session.mjs            # the newest session
//   node scripts/inspect-session.mjs <id|path>  # a specific one

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';

const USER_DATA = path.join(os.homedir(), 'AppData', 'Roaming', 'Krypt Poker+');
const SESSIONS = path.join(USER_DATA, 'sessions');

function resolveSession(arg) {
  if (arg && fs.existsSync(arg) && fs.statSync(arg).isDirectory()) return arg;
  if (arg && fs.existsSync(path.join(SESSIONS, arg))) return path.join(SESSIONS, arg);
  const ids = fs
    .readdirSync(SESSIONS)
    .filter((d) => fs.existsSync(path.join(SESSIONS, d, 'session.jsonl')))
    .sort();
  if (!ids.length) {
    console.error(`No sessions in ${SESSIONS}`);
    process.exit(1);
  }
  return path.join(SESSIONS, ids[ids.length - 1]);
}

const checks = [];
const check = (ok, name, detail) => checks.push({ ok, name, detail });
const pct = (n, d) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : 'n/a');
const mb = (b) => `${(b / 1024 / 1024).toFixed(1)}MB`;

/** Streamed, not read whole: frames.jsonl reaches hundreds of megabytes. */
async function eachLine(file, fn) {
  if (!fs.existsSync(file)) return 0;
  let n = 0;
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    try {
      fn(JSON.parse(line));
      n++;
    } catch {
      /* a half-written tail is expected on a session that was killed */
    }
  }
  return n;
}

const dir = resolveSession(process.argv[2]);
console.log(`\nSession ${path.basename(dir)}\n${'─'.repeat(60)}`);

// ── The event log ─────────────────────────────────────────────────────────
const kinds = {};
let decisions = 0;
let hands = 0;
let showdowns = 0;
let started = null;
let ended = null;
let stopEvent = null;
const oppSamples = [];
let handsWithCommitted = 0;
let sumResultBB = 0;
let rebuys = 0;
let rebuyBB = 0;
let accountingDriftEvents = 0;
// Hands whose result is larger than the biggest pot that hand's own reads ever
// saw. Every chip hero loses is in the pot, so this cannot happen honestly —
// it is the stack falling on a read the pot does not account for, which is what
// booked a −241bb hand on 2026-08-13 after hero checked every street into 3bb.
// The loss ceiling in reconcileStack stops it at source; this catches any that
// still get through.
const unexplained = [];
// Hands where the only thing hero did was fold preflop. Those cost a blind. Any
// real money on them is a stack misread.
const foldOnlyBroken = [];
let foldOnly = 0;
let maxPot = 0;
let acted = [];

await eachLine(path.join(dir, 'session.jsonl'), (e) => {
  kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  if (e.kind === 'session-start') started = e;
  if (e.kind === 'session-end') ended = e;
  if (e.kind === 'stop') stopEvent = e;
  // How large the pot could have grown, judged from each reading: what was
  // already in it, plus the price hero faced, plus what hero was about to put
  // in. `potBB` on a decision is the pot BEFORE hero acts, so bounding on it
  // alone flags every hand hero raised and won — a raise to 83 into a pot of 36
  // is not a misread, it is a raise.
  if ((e.kind === 'decision' || e.kind === 'action') && Number.isFinite(e.potBB)) {
    maxPot = Math.max(maxPot, e.potBB + (e.toCallBB ?? 0) + (e.sizeBB ?? 0));
  }
  if (e.kind === 'hand') {
    hands++;
    const r = e.resultBB ?? 0;
    if (Number.isFinite(e.resultBB)) sumResultBB += r;
    if (Number.isFinite(e.heroCommittedBB)) {
      handsWithCommitted++;
      // Only what hero PUT IN is bounded by what hero could see. A win is
      // bounded by the villains' money, which no reading of hero's spot
      // constrains, so winning big is never evidence of a misread — the gain
      // side has its own ceiling inside the stack guard.
      if (Math.max(e.heroCommittedBB, -r) > maxPot + 2) {
        unexplained.push({ n: e.n, resultBB: r, committedBB: e.heroCommittedBB, maxPot });
      }
    }
    if (acted.length === 1 && acted[0].street === 'preflop' && acted[0].action === 'FOLD') {
      foldOnly++;
      if (Math.abs(r) > 3 || (e.heroCommittedBB ?? 0) > 3) {
        foldOnlyBroken.push({ n: e.n, resultBB: r, committedBB: e.heroCommittedBB });
      }
    }
    maxPot = 0;
    acted = [];
  }
  if (e.kind === 'rebuy') {
    rebuys++;
    rebuyBB += e.addedBB ?? 0;
  }
  if (e.kind === 'decision') {
    decisions++;
    // Assistant-mode events are previews of spots nobody played.
    if (e.mode !== 'assistant') acted.push(e);
    if (Array.isArray(e.opponents)) oppSamples.push(...e.opponents);
  }
  if (e.kind === 'observation' && e.what === 'showdown') showdowns++;
  if (e.kind === 'observation' && e.what === 'accounting-drift') accountingDriftEvents++;
});

console.log('\nEvents');
for (const [k, v] of Object.entries(kinds).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${k.padEnd(16)} ${v}`);
}

check(hands > 0, 'hands were played', `${hands} hands, ${decisions} decisions`);

// ── Frames ────────────────────────────────────────────────────────────────
const framesFile = path.join(dir, 'frames.jsonl');
let frames = 0;
let framesWithAnyBet = 0;
let seatSlots = 0;
let seatSlotsWithBetSource = 0;
const betSources = {};
const lastActions = {};
/** Folds seen in the recording itself, which survives a kill where the book does not. */
let foldedFlagObs = 0;
let villainCardsSeen = 0;
let firstAt = null;
let lastAt = null;

// Do the bets add up?
//
// The check that matters, and the one whose absence let a green run hide a
// broken read. "A number arrived" is not "the number is right": the first
// version of this passed every check while every raise on the table was being
// silently dropped, because nothing compared the bets against anything.
//
// `toCall` comes off the Call button's own label and never touches seat
// geometry, so it is a genuinely independent witness. If the biggest villain
// bet minus hero's own does not equal the price of a call, a bet is missing or
// on the wrong player.
let priced = 0;
let pricedOk = 0;
const missExamples = [];
/** Bet-shaped numbers that no seat claimed, by why they were turned down. */
const unclaimed = { potZone: 0, tooFar: 0, other: 0 };
const unclaimedExamples = [];

await eachLine(framesFile, (f) => {
  frames++;
  if (firstAt === null) firstAt = f.at;
  lastAt = f.at;
  let anyBet = false;
  for (const s of f.s ?? []) {
    // [name, stackBB, betBB, betSource, lastAction, flags, position, cards]
    const [, , bet, source, action, flags, , cards] = s;
    if ((flags ?? '').includes('e')) continue; // an empty seat is not a slot
    seatSlots++;
    if (source) {
      seatSlotsWithBetSource++;
      betSources[source] = (betSources[source] ?? 0) + 1;
      if (bet > 0) anyBet = true;
    }
    if (action) lastActions[action] = (lastActions[action] ?? 0) + 1;
    if ((flags ?? '').includes('f')) foldedFlagObs++;
    if (Array.isArray(cards) && cards.length && !(flags ?? '').includes('h')) villainCardsSeen++;
  }
  if (anyBet) framesWithAnyBet++;

  for (const c of f.bc ?? []) {
    if (c.toMiddle < c.potZone) unclaimed.potZone++;
    else if (c.toSeat > c.radius) unclaimed.tooFar++;
    else unclaimed.other++;
    if (unclaimedExamples.length < 6) unclaimedExamples.push(c);
  }

  // Only when hero is facing a live price, which is the one moment the client
  // states the number independently.
  const toCall = f.c ?? 0;
  if (f.st === 'ours' && toCall > 0) {
    const live = (f.s ?? []).filter((s) => !(s[5] ?? '').includes('e'));
    const hero = live.find((s) => (s[5] ?? '').includes('h'));
    const villains = live.filter((s) => !(s[5] ?? '').includes('h')).map((s) => s[2] || 0);
    if (hero && villains.length) {
      priced++;
      const implied = Math.max(...villains) - (hero[2] || 0);
      if (Math.abs(implied - toCall) <= 0.06 * Math.max(1, toCall)) pricedOk++;
      else if (missExamples.length < 5) {
        missExamples.push({ f: f.f, toCall, implied, hero: hero[2] || 0, villains: villains.filter(Boolean) });
      }
    }
  }
});

const frameBytes = fs.existsSync(framesFile) ? fs.statSync(framesFile).size : 0;
const minutes = firstAt && lastAt ? (lastAt - firstAt) / 60000 : 0;

console.log('\nFrames');
console.log(`  captured         ${frames} (${mb(frameBytes)})`);
if (frames > 0) {
  console.log(`  per hand         ${hands > 0 ? (frames / hands).toFixed(1) : 'n/a'}`);
  console.log(`  projected 10k    ${mb(hands > 0 ? (frameBytes / hands) * 10000 : 0)}`);
  console.log(`  rate             ${minutes > 0 ? (frames / minutes).toFixed(0) : '?'} /min`);
}

check(frames > 0, 'table frames are being recorded', `${frames} frames over ${minutes.toFixed(1)} min`);

// A session with no `session-end` has either died or is still going, and the
// difference is entirely in how long ago it last wrote something. Reporting a
// run that is happily recording right now as "the process was killed" is worse
// than not checking at all — it invites a hunt for a failure that has not
// happened.
const sinceLast = lastAt ? (Date.now() - lastAt) / 1000 : Infinity;
const live = ended === null && sinceLast < 180;
if (live) {
  console.log(`\n  ...still running — last frame ${sinceLast.toFixed(0)}s ago. Figures below are a snapshot.`);
} else {
  check(
    ended !== null,
    'the session closed cleanly',
    ended
      ? `reason: ${ended.reason ?? 'n/a'}`
      : `no session-end and nothing written for ${(sinceLast / 60).toFixed(0)} min — the process died. ` +
        'The recording is intact; only the closing summary is missing.',
  );
}

// ── Accounting & policy (the R-1 gates) ───────────────────────────────────
//
// These four are the preconditions the Tier-2 roadmap puts in front of every
// measured hand. A session failing any of them is not evidence about the
// strategy — it is evidence about the capture, and the fix is in the app, not
// at the table.
console.log('\nAccounting & policy');
console.log(`  hands with heroCommittedBB   ${handsWithCommitted}/${hands}`);
console.log(`  rebuys booked                ${rebuys}${rebuys ? ` (${rebuyBB.toFixed(1)}bb total, excluded from results)` : ''}`);
if (started) {
  console.log(`  opponent reads               ${started.useOpponentReads === undefined ? 'not recorded' : started.useOpponentReads}`);
}

check(
  started !== null && started.useOpponentReads === false,
  'opponent reads were off (record-only policy)',
  started === null
    ? 'no session-start event at all'
    : started.useOpponentReads === undefined
      ? 'the session-start event does not carry the flag — this session ran a pre-R-1 build. Update and re-run.'
      : started.useOpponentReads
        ? 'useOpponentReads was TRUE — this session played a per-villain strategy and cannot join the record-only dataset.'
        : 'recorded on the session-start event',
);

check(
  hands === 0 || handsWithCommitted === hands,
  'hand events carry heroCommittedBB',
  hands === 0
    ? 'no hands yet'
    : handsWithCommitted === hands
      ? `all ${hands} hands`
      : `${hands - handsWithCommitted} of ${hands} hands are missing it — a pre-R-1 build, or a broken path. The stack-off audit cannot run on this session.`,
);

check(accountingDriftEvents === 0, 'the two accounting paths agree hand by hand', accountingDriftEvents === 0 ? 'no drift events' : `${accountingDriftEvents} accounting-drift event(s) — totals from this session are not trustworthy`);

// There used to be a check here that any positive rebuy within 3s of a hand
// closing was a pot award misfiled as a deposit. It was wrong, and it was wrong
// in the expensive direction: the hand event is written by settleHand(), which
// runs only after the 4s settle grace, so an award is already inside resultBB by
// the time the event is stamped. The window could therefore only ever flag
// genuine top-ups — and the matching correction in fleet-report.mjs credited one
// user with 861.5bb of their own deposits, reading -5.3 bb/100 where the truth
// was -78.7. Rebuys are money, not results, and no proximity to a hand changes
// that. Removed 2026-08-15.

check(
  unexplained.length === 0,
  'no hand moved more money than its own pot reads can account for',
  unexplained.length === 0
    ? hands === 0
      ? 'no hands yet'
      : `all ${hands} hands are within the pot that was on the felt`
    : `${unexplained.length} hand(s) moved money the pot never held: ${unexplained
        .slice(0, 5)
        .map((u) => `#${u.n} ${u.resultBB}bb vs max pot ${u.maxPot}bb`)
        .join(', ')} — the stack read fell where nothing could have taken it. This is the misread the ` +
      'loss ceiling was built to stop; if it is appearing, the guard is not doing its job.',
);

check(
  foldOnlyBroken.length === 0,
  'hands folded preflop cost no more than a blind',
  foldOnlyBroken.length === 0
    ? `${foldOnly} preflop fold-only hand(s), none carrying real money`
    : `${foldOnlyBroken.length} of ${foldOnly} preflop fold-only hand(s) are booked with real money: ${foldOnlyBroken
        .slice(0, 5)
        .map((u) => `#${u.n} ${u.resultBB}bb`)
        .join(', ')} — hero folded for a blind and cannot have lost this. The stack read is broken; ` +
      'per-hand statistics from this session are measuring the reader.',
);

if (!live && stopEvent && Number.isFinite(stopEvent.netBB)) {
  const gap = Math.abs(sumResultBB - stopEvent.netBB);
  check(
    gap <= 1,
    'per-hand results sum to the session net',
    `sum(resultBB) ${sumResultBB.toFixed(1)}bb vs stop netBB ${stopEvent.netBB.toFixed(1)}bb` +
      (gap <= 1 ? '' : ' — the disagreement that has voided whole datasets before. Halt and fix capture.'),
  );
}

// ── The one that mattered ─────────────────────────────────────────────────
console.log('\nBet extraction');
if (Object.keys(betSources).length === 0) {
  console.log('  nothing read at all');
} else {
  for (const [k, v] of Object.entries(betSources).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${k.padEnd(16)} ${v} (${pct(v, seatSlotsWithBetSource)})`);
  }
}
console.log(`  seat readings    ${seatSlotsWithBetSource} of ${seatSlots} (${pct(seatSlotsWithBetSource, seatSlots)})`);
console.log(`  frames with a live bet on the table: ${framesWithAnyBet} (${pct(framesWithAnyBet, frames)})`);

check(
  seatSlotsWithBetSource > 0,
  'player bets are readable',
  seatSlotsWithBetSource > 0
    ? `via ${Object.keys(betSources).join(', ')}`
    : 'NO seat has ever shown a bet — this is the failure that made every opponent a rock. ' +
      'Check the betCandidates list in a snapshot to see what is actually on the page.',
);

console.log('\nDo the bets add up?');
console.log(`  hero faced a priced call in ${priced} frames`);
console.log(`  bets reconcile with the Call button price: ${pricedOk}/${priced} (${pct(pricedOk, priced)})`);
for (const m of missExamples) {
  console.log(
    `    frame ${m.f}: call costs ${m.toCall}bb, but the table only shows ${m.implied}bb ` +
      `(hero ${m.hero}, villains ${m.villains.join(', ') || 'none'})`,
  );
}
// A single stale mid-animation read is normal; a systematic shortfall is a bet
// that is never being seen at all.
check(
  priced < 5 || pricedOk / priced >= 0.85,
  'bets reconcile against an independent source',
  priced < 5
    ? 'too few priced spots to judge — play more hands'
    : `${pct(pricedOk, priced)} agree with the Call button. Anything well under 85% means bets are being ` +
      'missed or landed on the wrong seat, and every villain stat inherits the error.',
);

if (unclaimed.potZone + unclaimed.tooFar + unclaimed.other > 0) {
  console.log('\nBet-shaped numbers no seat claimed');
  console.log(`  inside the pot zone   ${unclaimed.potZone}   (correct — that is the pot)`);
  console.log(`  further than radius   ${unclaimed.tooFar}   (a chip drawn past the limit, or not a bet)`);
  console.log(`  other                 ${unclaimed.other}`);
  for (const c of unclaimedExamples) {
    console.log(
      `    "${c.text}" ${c.classes} — ${c.toSeat}px from the nearest seat (limit ${c.radius}), ` +
        `${c.toMiddle}px from the middle (pot zone ${c.potZone})`,
    );
  }
}

console.log('\nAction badges');
if (Object.keys(lastActions).length === 0) console.log('  none seen');
else for (const [k, v] of Object.entries(lastActions).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(16)} ${v}`);
check(Object.keys(lastActions).length > 0, 'action badges are readable', `${Object.keys(lastActions).length} distinct labels`);

console.log('\nShowdowns');
console.log(`  observation events   ${showdowns}`);
console.log(`  frames showing villain cards  ${villainCardsSeen}`);
check(
  showdowns > 0 || villainCardsSeen > 0,
  'showdowns are captured',
  showdowns > 0 || villainCardsSeen > 0
    ? 'villain cards reached the log'
    : 'none seen — expected in a short, fold-heavy run; only a real concern over a long one',
);

// ── The opponent book ─────────────────────────────────────────────────────
const bookFile = path.join(USER_DATA, 'opponents.json');
if (fs.existsSync(bookFile)) {
  const bk = JSON.parse(fs.readFileSync(bookFile, 'utf8'));
  const players = Object.values(bk);
  const withHands = players.filter((p) => (p.hands ?? 0) >= 10);
  const moved = withHands.filter((p) => (p.vpipHands ?? 0) > 0 || (p.pfrHands ?? 0) > 0 || (p.maxBetBB ?? 0) > 0);
  console.log('\nOpponent book');
  console.log(`  players          ${players.length} (${withHands.length} with 10+ hands)`);
  console.log(`  with any action recorded  ${moved.length}`);
  // Most recently seen, not most hands. Sorting by hands puts the biggest
  // historical records on top, and those are exactly the ones accumulated
  // before a fix — a screen full of veterans reading 0% says nothing about
  // whether collection is working *now*.
  for (const p of withHands.sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0)).slice(0, 5)) {
    console.log(
      `    ${String(p.name).padEnd(16)} ${String(p.hands).padStart(4)}h  ` +
        `vpip ${pct(p.vpipHands, p.hands).padStart(6)}  pfr ${pct(p.pfrHands, p.hands).padStart(6)}  ` +
        `maxbet ${(p.maxBetBB ?? 0).toFixed(1)}bb  sd ${p.showdowns ?? 0}`,
    );
  }
  // Folds, specifically. `.folded-cards` never matched on this client, so for
  // 8,783 player-hands nobody ever folded as far as the app was concerned:
  // folded players counted as live villains, and every fold-to-a-bet figure sat
  // at zero looking like a table of calling stations. A denominator with no
  // numerator anywhere is the signature, so it is worth its own check.
  const folded = players.reduce((n, p) => n + (p.foldedHands ?? 0), 0);
  const faced = players.reduce((n, p) => n + (p.facedCbetHands ?? 0) + (p.facedThreeBetHands ?? 0), 0);
  const foldedTo = players.reduce((n, p) => n + (p.foldedToCbetHands ?? 0) + (p.foldedToThreeBetHands ?? 0), 0);
  console.log(`  folds recorded   ${folded} in the book, ${foldedFlagObs} seat readings in the frames`);
  console.log(`  faced a bet ${faced}, folded to it ${foldedTo}`);

  // Judged on the frames, not the book. The book is only written on a hand
  // boundary and can be empty for reasons that have nothing to do with fold
  // detection — a session killed early loses whatever had not been committed —
  // and reporting that as "folds are broken" sends the next hour in exactly the
  // wrong direction. The recording is written as it happens and always survives.
  check(
    foldedFlagObs > 0 || frames === 0,
    'folds are being detected',
    foldedFlagObs > 0
      ? `${foldedFlagObs} folded-seat readings in the recording`
      : 'NOT ONE fold in the whole recording. Folded players are being counted as live villains, ' +
        'and every fold-to-a-bet statistic is stuck at zero.',
  );
  // Hands were played and committed, but nothing reached the book.
  check(
    hands < 2 || players.length > 0,
    'the opponent book is being written',
    players.length > 0
      ? `${players.length} players on record`
      : `${hands} hands played and the book is empty — stats are being held in memory and lost when the ` +
        'process dies rather than written on each hand boundary.',
  );
  check(
    faced < 10 || foldedTo > 0,
    'fold-to-a-bet has a numerator',
    faced < 10
      ? 'too few spots to judge yet'
      : `${foldedTo} folds against ${faced} chances. A hard zero here means the fold is seen but never ` +
        'attributed to the street it happened on.',
  );

  check(
    withHands.length === 0 || moved.length > 0,
    'opponent statistics are accumulating',
    withHands.length === 0
      ? 'nobody has 10+ hands yet — play more before trusting this check'
      : `${moved.length}/${withHands.length} established players have non-zero action counts`,
  );
}

// ── Verdict ───────────────────────────────────────────────────────────────
console.log(`\n${'─'.repeat(60)}`);
let failed = 0;
for (const c of checks) {
  if (!c.ok) failed++;
  console.log(`  ${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`);
  if (c.detail) console.log(`        ${c.detail}`);
}
console.log(
  failed === 0
    ? '\nEverything checked is being captured. Safe to start the long run.\n'
    : `\n${failed} check(s) failed — fix these before a long run, or the hands are spent collecting nothing.\n`,
);
process.exit(failed === 0 ? 0 : 1);
