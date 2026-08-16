// Commitment theory, measured against the fleet.
//
// Question this answers: when the bot puts a big fraction of its stack in,
// what was the SPR, what hand class was it, what equity did the engine claim,
// and what actually happened? The theory dossier needs those four columns to
// test solver/GTO commitment consensus against what this bot actually does.
//
// Data rules (all four from the corrected fleet reading):
//   - CrapsCruz713 is excluded by the CALLER (its stack reads are broken).
//   - decisions with mode === 'assistant' are previews nobody played.
//   - resultBB >= 20 with heroCommittedBB <= 1 is a rebuy booked as a win.
//   - rebuy events are deposits, never winnings.
//
//   node research/swarm-2026-08-15/commitment-theory.mjs <export.json> [...]

import fs from 'node:fs';
import path from 'node:path';

const STACKOFF_FRAC = 0.4;   // matches COMMIT_TRIGGER_FRAC in shared/poker/decision.ts:253
const MIN_COMMIT_BB = 10;    // matches the fleet stack-off definition
const PHANTOM_WIN_BB = 20;

const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));

/** Every hand: {who, sid, n, resultBB, startEff, decisions[]} */
const hands = [];

for (const file of files) {
  const o = JSON.parse(fs.readFileSync(file, 'utf8'));
  const who = /krypt-poker-(.+?)-\d{4}-/.exec(path.basename(file))?.[1] ?? path.basename(file);
  for (const sid of Object.keys(o.sessions ?? {})) {
    const evs = Object.values(o.sessions[sid]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    let acted = [];
    for (const e of evs) {
      if (e.kind === 'decision' && e.mode !== 'assistant') acted.push(e);
      if (e.kind === 'hand') {
        hands.push({ who, sid, n: e.n, resultBB: e.resultBB ?? 0, netBB: e.netBB,
                     committedBB: e.heroCommittedBB, stackBB: e.stackBB, decisions: acted });
        acted = [];
      }
    }
  }
}

const clean = hands.filter((h) => !(h.resultBB >= PHANTOM_WIN_BB && h.committedBB <= 1));
const bad = hands.length - clean.length;

// Start-of-hand effective depth: the first decision of the hand knows both
// hero's stack and the effective stack before any money moved this street.
const startEffOf = (h) => {
  const d = h.decisions[0];
  if (!d) return null;
  return Math.max(0, (d.effectiveBB ?? d.stackBB ?? 0) + (d.committedBB ?? 0));
};

// The decision at which the hand crossed the commitment line.
const commitPoint = (h) => {
  const se = startEffOf(h);
  if (!se) return null;
  for (const d of h.decisions) {
    const amount = d.action === 'CALL' ? (d.toCallBB ?? 0)
      : d.action === 'RAISE' || d.action === 'BET' || d.action === 'ALL_IN' ? (d.sizeBB ?? 0) : 0;
    const total = (d.committedBB ?? 0) + amount;
    if (total >= MIN_COMMIT_BB && total >= STACKOFF_FRAC * Math.max(1, se)) return { d, total, startEff: se };
  }
  return null;
};

/** SPR the way solvers mean it: effective stack / pot at the START of the flop. */
const flopSpr = (h) => {
  const f = h.decisions.find((d) => d.street === 'flop');
  if (!f) return null;
  // d.spr is effectiveBB/potBB at the moment of the decision; the first flop
  // decision of the hand is the closest thing in the log to the flop SPR.
  return Number.isFinite(f.spr) ? f.spr : null;
};

// A stack-off is defined the same way scripts/fleet-report.mjs:141-149 defines
// it — at the HAND level, off heroCommittedBB — so the count reconciles with
// the canonical fleet number (57). The decision trail is then attached where
// the recorder captured one; on pre-R-1 sessions it often did not.
const stackoffs = [];
for (const h of clean) {
  if (!Number.isFinite(h.committedBB)) continue;
  const startStack = (h.stackBB ?? 0) - h.resultBB;
  const frac = startStack > 1 ? h.committedBB / startStack : 0;
  if (!(frac >= STACKOFF_FRAC && h.committedBB >= MIN_COMMIT_BB)) continue;
  const cp = commitPoint(h);
  const d = cp?.d ?? h.decisions[h.decisions.length - 1] ?? null;
  stackoffs.push({ ...h, frac, startStack, total: cp?.total ?? h.committedBB,
                   startEff: cp?.startEff ?? startEffOf(h), flopSpr: flopSpr(h),
                   commitSpr: d?.spr, street: d?.street, label: d?.handLabel ?? '?',
                   action: d?.action, equity: d?.equity, required: d?.requiredEquity,
                   villains: d?.villains, reconstructed: !!cp });
}
console.log(`stack-offs with a reconstructible commit decision: ` +
            `${stackoffs.filter((h) => h.reconstructed).length}/${stackoffs.length}` +
            `  (no decision trail at all: ${stackoffs.filter((h) => !h.decisions.length).length})`);

const sum = (a) => a.reduce((x, y) => x + y, 0);
const fmt = (x, n = 1) => (x == null || !Number.isFinite(x) ? '  -' : x.toFixed(n));

console.log(`files=${files.length} hands=${hands.length} clean=${clean.length} phantom-dropped=${bad}`);
console.log(`total net (clean) = ${fmt(sum(clean.map((h) => h.resultBB)))}bb over ${clean.length} hands` +
            ` = ${fmt(100 * sum(clean.map((h) => h.resultBB)) / clean.length)} bb/100`);
console.log(`stack-offs = ${stackoffs.length}, net ${fmt(sum(stackoffs.map((h) => h.resultBB)))}bb`);
const soKey = new Set(stackoffs.map((h) => `${h.who}|${h.sid}|${h.n}`));
const rest = clean.filter((h) => !soKey.has(`${h.who}|${h.sid}|${h.n}`));
console.log(`everything else = ${rest.length} hands, net ${fmt(sum(rest.map((h) => h.resultBB)))}bb` +
            ` = ${fmt(100 * sum(rest.map((h) => h.resultBB)) / Math.max(1, rest.length))} bb/100\n`);

// ── 1. By the SPR at which the commitment happened ────────────────────────
const bands = [
  ['SPR <= 1', (s) => s <= 1],
  ['SPR 1-2',  (s) => s > 1 && s <= 2],
  ['SPR 2-4',  (s) => s > 2 && s <= 4],
  ['SPR 4-7',  (s) => s > 4 && s <= 7],
  ['SPR 7-13', (s) => s > 7 && s <= 13],
  ['SPR 13+',  (s) => s > 13],
];
const table = (rows, keyName, keyOf) => {
  console.log(`${keyName.padEnd(26)}  n   won   net(bb)  avg   avgWin  avgLoss  meanEq  realWin%`);
  for (const [name, xs] of rows) {
    if (!xs.length) { console.log(`${name.padEnd(26)}  0`); continue; }
    const w = xs.filter((h) => h.resultBB > 0);
    const l = xs.filter((h) => h.resultBB <= 0);
    const eqs = xs.map((h) => h.equity).filter(Number.isFinite);
    console.log(
      `${name.padEnd(26)} ${String(xs.length).padStart(2)} ${String(w.length).padStart(4)} ` +
      `${fmt(sum(xs.map((h) => h.resultBB))).padStart(9)} ${fmt(sum(xs.map((h) => h.resultBB)) / xs.length).padStart(6)} ` +
      `${fmt(w.length ? sum(w.map((h) => h.resultBB)) / w.length : null).padStart(7)} ` +
      `${fmt(l.length ? sum(l.map((h) => h.resultBB)) / l.length : null).padStart(8)} ` +
      `${fmt(eqs.length ? 100 * sum(eqs) / eqs.length : null).padStart(7)} ` +
      `${fmt(100 * w.length / xs.length).padStart(8)}`);
  }
  console.log('');
};

console.log('── commitment SPR (effective/pot at the committing decision) ──');
table(bands.map(([n, f]) => [n, stackoffs.filter((h) => Number.isFinite(h.commitSpr) && f(h.commitSpr))]), 'band');

console.log('── flop SPR (the SPR solver theory actually indexes on) ──');
table(bands.map(([n, f]) => [n, stackoffs.filter((h) => Number.isFinite(h.flopSpr) && f(h.flopSpr))]), 'band');

// ── 2. By start-of-hand effective depth (what commitBandOk uses) ──────────
const depths = [
  ['<= 25bb',   (s) => s <= 25],
  ['25-40bb',   (s) => s > 25 && s <= 40],
  ['40-100bb',  (s) => s > 40 && s <= 100],
  ['100bb+',    (s) => s > 100],
];
console.log('── start-of-hand effective depth (shared/poker/decision.ts:297 commitBandOk keys on this) ──');
table(depths.map(([n, f]) => [n, stackoffs.filter((h) => f(h.startEff))]), 'depth');

// ── 3. By street and action ───────────────────────────────────────────────
console.log('── street the commitment happened on ──');
table(['preflop', 'flop', 'turn', 'river'].map((s) => [s, stackoffs.filter((h) => h.street === s)]), 'street');

console.log('── action that crossed the line ──');
table(['CALL', 'RAISE', 'BET', 'ALL_IN'].map((a) => [a, stackoffs.filter((h) => h.action === a)]), 'action');

// ── 4. Hand class at the commitment point ─────────────────────────────────
const classOf = (l) => {
  if (/Four of a kind|Straight flush/.test(l)) return 'quads+';
  if (/Full house/.test(l)) return 'full house';
  if (/^Flush/.test(l)) return 'flush';
  if (/^Straight/.test(l)) return 'straight';
  if (/Three of a kind/.test(l)) return 'set/trips';
  if (/Two pair/.test(l)) return 'two pair';
  if (/^Overpair/.test(l)) return 'overpair';
  if (/^Top pair, top kicker/.test(l)) return 'TPTK';
  if (/^Top pair, good/.test(l)) return 'TP good kicker';
  if (/^Top pair, weak/.test(l)) return 'TP WEAK kicker';
  if (/^Top pair/.test(l)) return 'TP mid kicker';
  if (/^(Second|Third|Weak) pair|^Pair of|^Pocket/.test(l)) return 'weak pair';
  if (/draw|gutshot/.test(l)) return 'draw only';
  if (/high/.test(l)) return 'air';
  return `other: ${l}`;
};
const classes = [...new Set(stackoffs.map((h) => classOf(h.label)))].sort();
console.log('── hand class when the money went in ──');
table(classes.map((c) => [c, stackoffs.filter((h) => classOf(h.label) === c)]), 'class');

// ── 5. Equity calibration: claimed vs realised ────────────────────────────
const eqBands = [
  ['claimed < 40%',  (e) => e < 0.40],
  ['40-50%',         (e) => e >= 0.40 && e < 0.50],
  ['50-60%',         (e) => e >= 0.50 && e < 0.60],
  ['60-75%',         (e) => e >= 0.60 && e < 0.75],
  ['75%+',           (e) => e >= 0.75],
];
console.log('── claimed equity at the committing decision vs how often the hand actually won ──');
table(eqBands.map(([n, f]) => [n, stackoffs.filter((h) => Number.isFinite(h.equity) && f(h.equity))]), 'claimed');

const eqAll = stackoffs.filter((h) => Number.isFinite(h.equity));
console.log(`calibration: mean claimed equity ${fmt(100 * sum(eqAll.map((h) => h.equity)) / eqAll.length)}%` +
            `  actual win rate ${fmt(100 * eqAll.filter((h) => h.resultBB > 0).length / eqAll.length)}%` +
            `  (n=${eqAll.length})\n`);

// ── 6. Heads-up vs multiway ───────────────────────────────────────────────
console.log('── villains live at the commitment point ──');
table([['heads-up', stackoffs.filter((h) => h.villains === 1)],
       ['multiway (2+)', stackoffs.filter((h) => h.villains >= 2)]], 'players');

// ── 7. The whole population of acted decisions, for base rates ────────────
const allActed = clean.flatMap((h) => h.decisions);
const post = allActed.filter((d) => d.street !== 'preflop');
console.log(`acted decisions: ${allActed.length} (postflop ${post.length})`);
const sprs = post.map((d) => d.spr).filter(Number.isFinite).sort((a, b) => a - b);
const pct = (p) => sprs[Math.floor(p * (sprs.length - 1))];
console.log(`postflop SPR distribution: p10=${fmt(pct(0.1))} p25=${fmt(pct(0.25))} median=${fmt(pct(0.5))}` +
            ` p75=${fmt(pct(0.75))} p90=${fmt(pct(0.9))} (n=${sprs.length})`);
const flops = clean.map((h) => h.decisions.find((d) => d.street === 'flop')).filter(Boolean)
  .map((d) => d.spr).filter(Number.isFinite).sort((a, b) => a - b);
const fp = (p) => flops[Math.floor(p * (flops.length - 1))];
console.log(`first-flop-decision SPR: p10=${fmt(fp(0.1))} p25=${fmt(fp(0.25))} median=${fmt(fp(0.5))}` +
            ` p75=${fmt(fp(0.75))} p90=${fmt(fp(0.9))} (n=${flops.length})`);

// ── 7b. The medium-strength band, which theory says must never stack off ──
const mid = stackoffs.filter((h) => Number.isFinite(h.equity) && h.equity >= 0.5 && h.equity < 0.75);
const wins = mid.filter((h) => h.resultBB > 0).length;
const wilson = (k, n, z = 1.96) => {
  if (!n) return [0, 0];
  const p = k / n, d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d;
  const h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [c - h, c + h];
};
const [lo, hi] = wilson(wins, mid.length);
console.log(`\nmedium-strength commits (claimed equity 50-75%): n=${mid.length}, ` +
            `mean claim ${fmt(100 * sum(mid.map((h) => h.equity)) / mid.length)}%, ` +
            `actually won ${wins}/${mid.length} = ${fmt(100 * wins / mid.length)}% ` +
            `[Wilson 95%: ${fmt(100 * lo)}-${fmt(100 * hi)}%], net ${fmt(sum(mid.map((h) => h.resultBB)))}bb`);

// ── 7c. Stale decision trails: a pot that never moves is a broken read ────
let stale = 0;
for (const h of stackoffs) {
  const pots = [...new Set(h.decisions.map((d) => d.potBB))];
  if (h.decisions.length >= 3 && pots.length === 1) stale++;
}
const noCommitField = stackoffs.filter((h) => h.decisions.some((d) => !Number.isFinite(d.committedBB))).length;
console.log(`stack-offs whose whole decision trail shows ONE frozen pot size: ${stale}/${stackoffs.length}`);
console.log(`stack-offs with any decision missing committedBB (gate input): ${noCommitField}/${stackoffs.length}`);

// ── 7d. The geometric commitment ladder, derived ──────────────────────────
// k equal bets of f x pot, each called, triple-ish the pot every round. After k
// rounds the pot is (1+2f)^k and each player has put in ((1+2f)^k - 1)/2 pots.
// So the SPR at which exactly k bets get the stacks in is that number.
console.log('\n── how many bets it takes to get stacks in, by flop SPR ──');
console.log('bet size   1 bet   2 bets  3 bets  4 bets   (SPR at which the stacks are exactly all-in)');
for (const [name, f] of [['33% pot', 1 / 3], ['half pot', 0.5], ['2/3 pot', 2 / 3], ['pot', 1]]) {
  const m = 1 + 2 * f;
  const row = [1, 2, 3, 4].map((k) => fmt((Math.pow(m, k) - 1) / 2, 2).padStart(7)).join(' ');
  console.log(`${name.padEnd(10)} ${row}`);
}
console.log('required equity to call the last bet: f/(1+2f) =',
  [0.33, 0.5, 0.67, 1, 1.5, 2].map((f) => `${f}x:${(100 * f / (1 + 2 * f)).toFixed(1)}%`).join('  '));
console.log('multiway per-player fold frequency = alpha^(1/n), alpha = f/(1+f):');
for (const f of [0.5, 1]) {
  const a = f / (1 + f);
  console.log(`  ${f}x pot (alpha ${(100 * a).toFixed(1)}%): ` +
    [1, 2, 3].map((n) => `${n} defender(s) each folds ${(100 * Math.pow(a, 1 / n)).toFixed(1)}%`).join(', '));
}

// ── 8. Per-stack-off dump for the dossier ────────────────────────────────
console.log('\n── every stack-off ──');
console.log('who        session               n     startEff flopSPR cSPR street  act    total  eq%  req%  result  class');
for (const h of stackoffs.sort((a, b) => a.resultBB - b.resultBB)) {
  console.log(
    `${h.who.padEnd(10)} ${h.sid.padEnd(21)} ${String(h.n).padStart(4)} ${fmt(h.startEff).padStart(8)} ` +
    `${fmt(h.flopSpr).padStart(7)} ${fmt(h.commitSpr).padStart(4)} ${(h.street ?? '?').padEnd(7)} ` +
    `${(h.action ?? '?').padEnd(6)} ${fmt(h.total).padStart(6)} ${fmt(100 * h.equity, 0).padStart(4)} ` +
    `${fmt(100 * h.required, 0).padStart(5)} ${fmt(h.resultBB).padStart(7)}  ${h.reconstructed ? ' ' : '~'}${classOf(h.label)}`);
}
