// Why do stack-offs win 53% of the time and still lose money?
//
// The fleet's 2,762 clean hands contain 57 stack-offs (>=40% of the hand's
// starting stack, >=10bb committed). They win 53% of the time, average +28.6bb
// when they win and -60.8bb when they lose. This script reconstructs each one
// from its decision trail and tests four explanations:
//
//   (a) hero is the COVERED player — the money hero can win is capped by the
//       villain's stack, while the money hero can lose is capped by hero's own.
//       `effectiveBB` on every decision event is min(heroStack, deepest live
//       villain) (electron/system/autopilot.ts:2088), so effectiveBB < stackBB
//       means hero covers the table and effectiveBB == stackBB means hero is
//       covered. That is the test, directly.
//   (b) hero gets in with worse equity than they realise.
//   (c) the losses arrive by CALL and the wins by RAISE/ALL-IN.
//   (d) reverse implied odds: committing on flop/turn with a draw that misses.
//
// Data rules applied, all four from the corrected fleet reading:
//   - CrapsCruz713 is excluded by the caller (its stack reads are broken).
//   - decisions with mode === 'assistant' are previews of spots nobody played.
//   - resultBB >= 20 with heroCommittedBB <= 1 is a rebuy booked as a win.
//   - rebuy events are deposits, never winnings.
//
//   node scripts/stackoff-forensics.mjs <export.json> [...]        # table + aggregates
//   node scripts/stackoff-forensics.mjs --json <export.json> [...] # rows as JSON

import fs from 'node:fs';
import path from 'node:path';

const STACKOFF_FRAC = 0.4;
const MIN_COMMIT_BB = 10;
const PHANTOM_WIN_BB = 20;
/** effectiveBB within this of hero's stack means no villain is shorter. */
const COVER_EPS = 0.5;

const cardsKey = (d) => (Array.isArray(d?.hero) && d.hero.length === 2 ? [...d.hero].sort().join('') : null);

const argv = process.argv.slice(2);
const asJson = argv.includes('--json');
const files = argv.filter((a) => !a.startsWith('--'));

const rows = [];

for (const file of files) {
  const o = JSON.parse(fs.readFileSync(file, 'utf8'));
  const who = /krypt-poker-(.+?)-\d{4}-/.exec(path.basename(file))?.[1] ?? path.basename(file);

  for (const sid of Object.keys(o.sessions ?? {})) {
    const evs = Object.values(o.sessions[sid]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    const start = evs.find((e) => e.kind === 'session-start');

    // Everything that happened since the last hand boundary belongs to the hand
    // the next 'hand' event closes.
    let acted = [];
    let seen = [];
    let shown = [];
    for (const e of evs) {
      // Acted decisions drive strategy questions; EVERY decision, previews
      // included, is a real observation of hero's stack and is kept for the
      // accounting check.
      if (e.kind === 'decision') {
        seen.push(e);
        if (e.mode !== 'assistant') acted.push(e);
      }
      if (e.kind === 'observation' && e.what === 'showdown') shown.push(e);
      if (e.kind !== 'hand') continue;

      const result = e.resultBB ?? 0;
      const committed = e.heroCommittedBB;
      const phantom = Number.isFinite(committed) && result >= PHANTOM_WIN_BB && committed <= 1;
      const startStack = (e.stackBB ?? 0) - result;
      const frac = Number.isFinite(committed) && startStack > 1 ? committed / startStack : 0;

      if (!phantom && Number.isFinite(committed) && frac >= STACKOFF_FRAC && committed >= MIN_COMMIT_BB) {
        rows.push(reconstruct({ who, sid, start, hand: e, acted, seen, shown, startStack, frac }));
      }
      acted = [];
      seen = [];
      shown = [];
    }
  }
}

/**
 * The decision at which the hand became a stack-off: the first acted decision
 * whose own projected outlay carries hero past the 40% line. `committedBB` is
 * what hero already had in when the decision was taken; the decision itself
 * adds a call or a raise on top.
 */
function commitmentOf(acted, startStack) {
  const outlay = (d) => {
    const prior = d.committedBB ?? 0;
    if (d.action === 'CALL') return prior + (d.toCallBB ?? 0);
    if (d.action === 'RAISE' || d.action === 'ALL-IN' || d.action === 'BET') return prior + (d.sizeBB ?? 0);
    return prior;
  };
  // Only a decision that puts money in can carry hero past the line. Scoring a
  // CHECK as the commitment blamed the street hero arrived on rather than the
  // street hero paid on, and moved five of the largest losses onto 'CHECK'.
  const paid = acted.filter(
    (d) =>
      (d.action === 'CALL' && (d.toCallBB ?? 0) > 0) ||
      ((d.action === 'RAISE' || d.action === 'ALL-IN' || d.action === 'BET') && (d.sizeBB ?? 0) > 0),
  );
  if (!paid.length) return acted.filter((d) => d.action && d.action !== 'FOLD').pop() ?? null;
  const line = startStack * STACKOFF_FRAC;
  return paid.find((d) => outlay(d) >= line) ?? paid[paid.length - 1];
}

/**
 * What hero's own decision trail says the hand can have cost.
 *
 * Every decision event carries hero's stack at the moment it was taken, so the
 * deepest point of the hand is observable independently of the accounting the
 * recorder booked. A decision's own outlay is added on top, because the stack
 * on the event is read *before* the click. If the recorder's heroCommittedBB is
 * far above this, the hand did not cost what the file says it cost — the stack
 * read moved without hero moving any chips, which is the same failure that
 * condemned CrapsCruz713 and is not confined to that file.
 */
function accountedCommitBB(seen) {
  const withStack = seen.filter((d) => Number.isFinite(d.stackBB));
  if (withStack.length < 1) return null;
  const first = withStack[0].stackBB;
  let best = 0;
  for (const d of withStack) {
    const own =
      d.action === 'CALL'
        ? d.toCallBB ?? 0
        : d.action === 'RAISE' || d.action === 'ALL-IN' || d.action === 'BET'
          ? d.sizeBB ?? 0
          : 0;
    best = Math.max(best, first - d.stackBB + own);
  }
  return best;
}

function reconstruct({ who, sid, start, hand, acted: allActed, seen: allSeen, shown, startStack, frac }) {
  const seen = truncateAtHand(allSeen);
  const acted = truncateAtHand(allActed);
  const c = commitmentOf(acted, startStack);
  const result = hand.resultBB ?? 0;
  const accounted = accountedCommitBB(seen);
  const streets = [...new Set(acted.filter((d) => d.action && d.action !== 'FOLD').map((d) => d.street))];
  const lastAct = acted.filter((d) => d.action && d.action !== 'FOLD').pop() ?? null;
  return {
    who,
    sid,
    n: hand.n,
    style: start?.style ?? null,
    seats: c?.seats ?? null,
    villains: c?.villains ?? null,
    street: c?.street ?? null,
    lastStreet: lastAct?.street ?? null,
    action: c?.action ?? null,
    lastAction: lastAct?.action ?? null,
    equity: Number.isFinite(c?.equity) ? c.equity : null,
    requiredEquity: Number.isFinite(c?.requiredEquity) ? c.requiredEquity : null,
    handLabel: c?.handLabel ?? null,
    hero: c?.hero ?? null,
    board: lastAct?.board ?? c?.board ?? null,
    // The covered test. stackBB is hero's stack at that decision; effectiveBB
    // is min(hero, deepest live villain).
    stackAtDecisionBB: Number.isFinite(c?.stackBB) ? c.stackBB : null,
    effectiveBB: Number.isFinite(c?.effectiveBB) ? c.effectiveBB : null,
    covered: Number.isFinite(c?.effectiveBB) && Number.isFinite(c?.stackBB) ? c.effectiveBB >= c.stackBB - COVER_EPS : null,
    potAtDecisionBB: Number.isFinite(c?.potBB) ? c.potBB : null,
    toCallBB: Number.isFinite(c?.toCallBB) ? c.toCallBB : null,
    spr: Number.isFinite(c?.spr) ? c.spr : null,
    committedBB: hand.heroCommittedBB,
    startStackBB: startStack,
    frac,
    resultBB: result,
    won: result > 0,
    heroWasAggressor: hand.heroWasAggressor ?? null,
    decisions: acted.filter((d) => d.action && d.action !== 'FOLD').length,
    showdowns: shown.length,
    accountedBB: accounted,
    verdict: verdictOf(accounted, hand.heroCommittedBB ?? 0, result, acted, seen),
    seenDecisions: seen.length,
    at: hand.at,
  };
}

/**
 * Can hero's own decisions account for what the file says this hand did?
 *
 * `heroCommittedBB` is the high-water mark of the trusted stack's fall
 * (electron/system/autopilot.ts:196-202), so a stack read that momentarily
 * returns a garbage low value books hero's whole stack as committed without
 * hero moving a chip. That inflation is what admits a hand to the stack-off
 * set, so it cannot be assumed away.
 *
 *  'commit-inflated'    the booked commitment exceeds anything the decisions
 *                       put in AND the result does not corroborate it either.
 *                       Not a stack-off; a normal hand wearing one's clothes.
 *  'loss-unaccountable' hero is booked losing more than hero's decisions can
 *                       have put at risk. You cannot lose chips you never bet.
 *  'ok'                 the trail, the commitment and the result agree — or
 *                       the trail is thin but the result corroborates the
 *                       commitment, which is the incomplete-capture case.
 *
 * 20% slack plus 3bb absorbs blinds posted before the first decision, sizing
 * rounding, and the rake-free chip granularity of the table.
 */
/**
 * Hero holds one pair of cards per hand. Decisions after the reader's idea of
 * hero's hand changes are not this hand: either the next hand has begun (the
 * hand event is written after a 4s settle grace, so the next hand's first reads
 * legitimately precede it in seq order) or the reader has lost hero's seat and
 * is describing somebody else. Both make everything after the change unusable
 * as evidence about this hand, so the trail is cut there.
 */
function truncateAtHand(seen) {
  const first = seen.map(cardsKey).find(Boolean);
  if (!first) return seen;
  const cut = seen.findIndex((d) => cardsKey(d) && cardsKey(d) !== first);
  return cut < 0 ? seen : seen.slice(0, cut);
}

function verdictOf(accounted, committed, result, acted, seen) {
  if (accounted === null || seen.length === 0) return 'unknown';
  const ceiling = accounted * 1.2 + 3;
  // A loss bigger than everything hero can have put in is the recorder, not
  // the hand. Checked-down hands with 0 accounted outlay are the clearest case.
  if (result < -ceiling) return 'loss-unaccountable';
  // The result corroborating the booked commitment rescues a thin trail: a
  // hand that won or lost ~what it says it committed did commit it, whether or
  // not every click was captured.
  if (committed > ceiling && Math.abs(result) < committed * 0.7) return 'commit-inflated';
  return 'ok';
}

// ── aggregation ───────────────────────────────────────────────────────────
// --clean drops the stack-offs whose recorded cost hero's own decisions cannot
// account for, so the strategy questions are asked of hands that happened.
const keep = argv.includes('--clean') ? rows.filter((r) => r.verdict === 'ok' || r.verdict === 'unknown') : rows;
const won = keep.filter((r) => r.won);
const lost = keep.filter((r) => !r.won);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const med = (xs) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const num = (xs, f) => xs.map(f).filter(Number.isFinite);
const sumOf = (xs, f) => num(xs, f).reduce((a, b) => a + b, 0);
const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : 'n/a');
const f2 = (n) => (Number.isFinite(n) ? n.toFixed(2) : 'n/a');
const pc = (a, b) => (b ? `${((a / b) * 100).toFixed(0)}%` : 'n/a');
/** Abramowitz & Stegun 7.1.26, good to ~1e-7 — enough for a p-value. */
function erfc(x) {
  const z = Math.abs(x);
  const t = 1 / (1 + z / 2);
  const r =
    t *
    Math.exp(
      -z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 +
        t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}

if (asJson) {
  console.log(JSON.stringify(rows, null, 1));
  process.exit(0);
}

console.log(`STACK-OFFS  ${keep.length} across ${new Set(rows.map((r) => r.who)).size} users`);
console.log(
  `  won ${won.length} (${pc(won.length, keep.length)})  avg ${f1(mean(won.map((r) => r.resultBB)))}bb   ` +
    `lost ${lost.length}  avg ${f1(mean(lost.map((r) => r.resultBB)))}bb   net ${f1(keep.reduce((n, r) => n + r.resultBB, 0))}bb`,
);

console.log('\n── (0) DO THE BOOKS BALANCE? ─────────────────────────────────');
const bad = rows.filter((r) => r.verdict !== 'ok' && r.verdict !== 'unknown');
const good = rows.filter((r) => r.verdict === 'ok' || r.verdict === 'unknown');
console.log(
  `  ${bad.length}/${rows.length} stack-offs record money hero's own decision trail cannot account for` +
    `   (they carry ${f1(sumOf(bad, (r) => r.resultBB))}bb of the ${f1(sumOf(rows, (r) => r.resultBB))}bb total)`,
);
for (const r of [...bad].sort((a, b) => a.resultBB - b.resultBB)) {
  console.log(
    `    ${r.verdict.padEnd(18)} ${r.who.padEnd(10)} ${r.sid} n=${String(r.n).padStart(4)}  booked ${f1(r.committedBB).padStart(6)}bb committed / ` +
      `${f1(r.resultBB).padStart(7)}bb result;  decisions account for only ${f1(r.accountedBB)}bb over ${r.seenDecisions} reads`,
  );
}
console.log(
  `  the ${good.length} whose books balance: won ${good.filter((r) => r.won).length} (${pc(good.filter((r) => r.won).length, good.length)}), ` +
    `avg win ${f1(mean(good.filter((r) => r.won).map((r) => r.resultBB)))}bb, avg loss ${f1(mean(good.filter((r) => r.resultBB < 0).map((r) => r.resultBB)))}bb, net ${f1(sumOf(good, (r) => r.resultBB))}bb`,
);

console.log('\n── (a) COVERED PLAYER ────────────────────────────────────────');
for (const [label, set] of [['won', won], ['lost', lost]]) {
  const eff = num(set, (r) => r.effectiveBB);
  const stk = num(set, (r) => r.stackAtDecisionBB);
  const ratio = num(set, (r) => (r.stackAtDecisionBB > 0 ? r.effectiveBB / r.stackAtDecisionBB : NaN));
  const cov = set.filter((r) => r.covered === true).length;
  const known = set.filter((r) => r.covered !== null).length;
  console.log(
    `  ${label.padEnd(4)} n=${String(set.length).padStart(2)}  hero stack ${f1(mean(stk))}bb  effective ${f1(mean(eff))}bb  ` +
      `eff/stack ${f2(mean(ratio))} (med ${f2(med(ratio))})  hero COVERED in ${cov}/${known} (${pc(cov, known)})`,
  );
}
console.log(
  `  committed:  won ${f1(mean(num(won, (r) => r.committedBB)))}bb   lost ${f1(mean(num(lost, (r) => r.committedBB)))}bb` +
    `      start stack: won ${f1(mean(num(won, (r) => r.startStackBB)))}bb  lost ${f1(mean(num(lost, (r) => r.startStackBB)))}bb`,
);
// A won stack-off pays hero at most what the villains could match. If wins are
// small because the money opposite hero was small, |result| tracks effectiveBB.
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
// Ratio of sums, not mean of ratios: a 12bb pot must not weigh the same as a
// 240bb one when the question is where the money went.
const rs = (set, top, bot) => sum(num(set, top)) / sum(num(set, bot));
console.log(
  `  Σresult/Σeffective:  won ${f2(rs(won, (r) => r.resultBB, (r) => r.effectiveBB))}   ` +
    `lost ${f2(rs(lost, (r) => -r.resultBB, (r) => r.effectiveBB))}`,
);
console.log(
  `  Σresult/Σcommitted:  won ${f2(rs(won, (r) => r.resultBB, (r) => r.committedBB))}   ` +
    `lost ${f2(rs(lost, (r) => -r.resultBB, (r) => r.committedBB))}`,
);
// riskBB is the money genuinely in play: hero cannot lose more than the pot
// the deepest villain can build, nor win more than that villain can pay.
const risk = (r) => Math.min(r.committedBB ?? Infinity, r.effectiveBB ?? Infinity);
console.log(
  `  Σresult/Σrisk (min(committed,eff)):  won ${f2(rs(won, (r) => r.resultBB, risk))}   ` +
    `lost ${f2(rs(lost, (r) => -r.resultBB, risk))}   mean risk: won ${f1(mean(num(won, risk)))}bb  lost ${f1(mean(num(lost, risk)))}bb`,
);
const capped = (set) => set.filter((r) => Number.isFinite(r.effectiveBB) && r.committedBB > r.effectiveBB + COVER_EPS);
console.log(
  `  committed MORE than the deepest villain could pay (win capped): won ${capped(won).length}/${won.length}, lost ${capped(lost).length}/${lost.length}`,
);

// How much of the +avgWin / -avgLoss gap survives if the two sides are put on
// the same amount of money at risk? Pay every win at the losses' rate per bb
// of risk and see what the gap becomes.
const wRate = rs(won, (r) => r.resultBB, risk);
const lRate = rs(lost, (r) => -r.resultBB, risk);
const gap = mean(lost.map((r) => -r.resultBB)) - mean(won.map((r) => r.resultBB));
const gapRisk = lRate * mean(num(lost, risk)) - lRate * mean(num(won, risk));
console.log(
  `\n  GAP DECOMPOSITION  raw gap (avg loss − avg win) = ${f1(gap)}bb\n` +
    `    money-at-risk term (same ${f2(lRate)} bb-per-bb rate, different risk sizes): ${f1(gapRisk)}bb  = ${pc(gapRisk, gap)} of the gap\n` +
    `    payout-rate term (wins pay ${f2(wRate)}/bb vs losses cost ${f2(lRate)}/bb at equal size): ${f1(gap - gapRisk)}bb  = ${pc(gap - gapRisk, gap)}`,
);

// Is the size difference real or is it 57 samples? Bootstrap the mean risk in
// each group and report how often the ordering flips.
let flips = 0;
const boot = (set, f) => {
  const xs = num(set, f);
  let t = 0;
  for (let i = 0; i < xs.length; i++) t += xs[(Math.random() * xs.length) | 0];
  return t / xs.length;
};
const B = 20000;
const diffs = [];
for (let i = 0; i < B; i++) {
  const d = boot(lost, risk) - boot(won, risk);
  diffs.push(d);
  if (d <= 0) flips++;
}
diffs.sort((a, b) => a - b);
console.log(
  `  bootstrap on mean risk (lost − won): ${f1(mean(diffs))}bb, CI95 [${f1(diffs[B * 0.025 | 0])}, ${f1(diffs[B * 0.975 | 0])}], ` +
    `p(no difference or reversed) = ${(flips / B).toFixed(3)}`,
);

// Would shuffling which stack-offs won produce this asymmetry anyway? Hold the
// 46 amounts at risk fixed, deal the wins at random, and see how often chance
// alone separates the sides this far.
{
  const risks = num(keep, risk);
  const obs = mean(num(lost, risk)) - mean(num(won, risk));
  const k = won.length;
  let ge = 0;
  const P = 20000;
  for (let i = 0; i < P; i++) {
    const s = [...risks];
    for (let j = s.length - 1; j > 0; j--) {
      const t = (Math.random() * (j + 1)) | 0;
      [s[j], s[t]] = [s[t], s[j]];
    }
    const w = s.slice(0, k);
    const l = s.slice(k);
    if (mean(l) - mean(w) >= obs) ge++;
  }
  console.log(`  permutation test, wins reassigned at random: p(gap this large by chance) = ${(ge / P).toFixed(3)}`);
}

console.log('\n── (b) EQUITY AT COMMITMENT ──────────────────────────────────');
for (const [label, set] of [['won', won], ['lost', lost]]) {
  const eq = num(set, (r) => r.equity);
  const req = num(set, (r) => r.requiredEquity);
  const under = set.filter((r) => Number.isFinite(r.equity) && Number.isFinite(r.requiredEquity) && r.equity < r.requiredEquity - 0.02).length;
  console.log(
    `  ${label.padEnd(4)} equity ${f2(mean(eq))} (med ${f2(med(eq))}, n=${eq.length})  required ${f2(mean(req))}  ` +
      `below required: ${under}/${set.length}   sub-40%: ${set.filter((r) => r.equity < 0.4).length}`,
  );
}

// The equity model's own scorecard. Money goes in at a claimed equity; the
// hand then either wins or does not. Over enough spots the two must agree, and
// where they do not the range model is wrong in a nameable direction.
console.log('  calibration — claimed equity vs how often the hand actually won:');
for (const [lo, hi] of [[0, 0.4], [0.4, 0.6], [0.6, 0.8], [0.8, 1.01]]) {
  const set = keep.filter((r) => Number.isFinite(r.equity) && r.equity >= lo && r.equity < hi);
  if (!set.length) continue;
  const w = set.filter((r) => r.won).length;
  console.log(
    `    equity ${lo.toFixed(1)}–${hi === 1.01 ? '1.0' : hi.toFixed(1)}  n=${String(set.length).padStart(2)}  ` +
      `claimed ${f2(mean(num(set, (r) => r.equity)))}  actually won ${w}/${set.length} = ${f2(w / set.length)}  ` +
      `shortfall ${f2(mean(num(set, (r) => r.equity)) - w / set.length)}   net ${f1(sumOf(set, (r) => r.resultBB))}bb`,
  );
}
const overall = mean(num(keep, (r) => r.equity));
console.log(
  `    ALL          n=${keep.length}  claimed ${f2(overall)}  actually won ${won.length}/${keep.length} = ${f2(won.length / keep.length)}  ` +
    `shortfall ${f2(overall - won.length / keep.length)}  (SE on the realised rate ≈ ${f2(Math.sqrt(0.25 / keep.length))})`,
);
// Is the overconfidence real at this sample size? Score the favourites — the
// stack-offs the model said hero was ahead in — against a binomial null.
for (const bar of [0.6, 0.7]) {
  const fav = keep.filter((r) => Number.isFinite(r.equity) && r.equity >= bar);
  const w = fav.filter((r) => r.won).length;
  const claim = mean(num(fav, (r) => r.equity));
  const se = Math.sqrt((claim * (1 - claim)) / fav.length);
  const z = (w / fav.length - claim) / se;
  console.log(
    `\n  committed at ${(bar * 100).toFixed(0)}%+ claimed equity: n=${fav.length}, claimed ${f2(claim)}, actually won ${w} (${f2(w / fav.length)})` +
      `  z=${z.toFixed(2)}, p=${(0.5 * erfc(-z / Math.SQRT2)).toFixed(4)} one-sided` +
      `\n     net ${f1(sumOf(fav, (r) => r.resultBB))}bb; the losses inside it total ${f1(sumOf(fav.filter((r) => !r.won), (r) => r.resultBB))}bb`,
  );
}

// What hero was actually holding when the stack went in and did not come back.
console.log('\n  what the losing stack-offs were holding at the moment of commitment:');
{
  const m = new Map();
  for (const r of lost) {
    const k = r.handLabel ?? 'unknown';
    const v = m.get(k) ?? { n: 0, bb: 0 };
    v.n++;
    v.bb += r.resultBB;
    m.set(k, v);
  }
  for (const [k, v] of [...m].sort((a, b) => a[1].bb - b[1].bb).slice(0, 12)) {
    console.log(`    ${k.padEnd(42)} n=${v.n}  ${f1(v.bb).padStart(8)}bb`);
  }
}

console.log('\n── (c) ACTION / STREET AT COMMITMENT ─────────────────────────');
const byKey = (set, f) => {
  const m = new Map();
  for (const r of set) {
    const k = String(f(r));
    const v = m.get(k) ?? { n: 0, bb: 0 };
    v.n++;
    v.bb += r.resultBB;
    m.set(k, v);
  }
  return m;
};
for (const [name, f] of [['action', (r) => r.action], ['street', (r) => r.street], ['last street acted', (r) => r.lastStreet], ['aggressor', (r) => r.heroWasAggressor]]) {
  const all = byKey(keep, f);
  const w = byKey(won, f);
  console.log(`  by ${name}:`);
  for (const [k, v] of [...all].sort((a, b) => a[1].bb - b[1].bb)) {
    console.log(`    ${k.padEnd(10)} n=${String(v.n).padStart(2)}  won ${String(w.get(k)?.n ?? 0).padStart(2)} (${pc(w.get(k)?.n ?? 0, v.n)})  net ${f1(v.bb).padStart(8)}bb  avg ${f1(v.bb / v.n).padStart(7)}bb`);
  }
}

console.log('\n── (d) STREET OF COMMITMENT vs OUTCOME ───────────────────────');
for (const st of ['preflop', 'flop', 'turn', 'river']) {
  const set = keep.filter((r) => r.street === st);
  if (!set.length) continue;
  const w = set.filter((r) => r.won);
  console.log(
    `  ${st.padEnd(8)} n=${String(set.length).padStart(2)}  won ${w.length} (${pc(w.length, set.length)})  ` +
      `avg win ${f1(mean(w.map((r) => r.resultBB)))}  avg loss ${f1(mean(set.filter((r) => !r.won).map((r) => r.resultBB)))}  ` +
      `mean equity ${f2(mean(num(set, (r) => r.equity)))}`,
  );
}

console.log('\n── PER-STACK-OFF ROWS ────────────────────────────────────────');
console.log('user         session                   n   street  action    eq   req   commit  start   eff  cov  result  aggr');
for (const r of [...keep].sort((a, b) => a.resultBB - b.resultBB)) {
  console.log(
    `${r.who.padEnd(12)} ${String(r.sid).padEnd(24)} ${String(r.n).padStart(4)}  ${String(r.street).padEnd(7)} ${String(r.action).padEnd(7)} ` +
      `${f2(r.equity).padStart(5)} ${f2(r.requiredEquity).padStart(5)} ${f1(r.committedBB).padStart(7)} ${f1(r.startStackBB).padStart(6)} ${f1(r.effectiveBB).padStart(6)} ` +
      `${r.covered === null ? ' ? ' : r.covered ? ' Y ' : ' n '} ${f1(r.resultBB).padStart(7)}  ${r.heroWasAggressor ? 'Y' : 'n'}`,
  );
}
