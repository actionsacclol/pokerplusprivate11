// Replay recorded decisions through the current engine, under several strategies.
//
//   node scripts/replay-sessions.mjs                 # every session
//   node scripts/replay-sessions.mjs 2026-08-11      # sessions whose id starts with this
//
// Every autopilot decision is recorded with the whole spot that produced it —
// hole cards, board, position, pot, price, opponent count, who had the
// initiative. That makes the recordings a regression corpus: the same hands can
// be put back through a changed engine to see exactly which decisions move,
// instead of guessing at slider positions and watching a graph for an hour.
//
// Two things this can and cannot tell you:
//
//   It CAN say how often a profile would have acted differently, and on which
//   hands. That is a real, checkable statement about your own play.
//
//   It CANNOT say whether the different action would have won more money. The
//   recording holds the decision, not the rest of the hand or the result, and
//   nothing here simulates opponents reacting. A profile that folds less is not
//   thereby better; it is just different, and the point is to see the size and
//   shape of the difference before trusting it with a bankroll.
//
// Determinism matters here: every profile solves each spot with the SAME seed,
// so a difference in the output is a difference in strategy rather than two
// draws of the same Monte Carlo.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.join(os.homedir(), 'AppData', 'Roaming', 'Krypt Poker+', 'sessions');
const ENGINE = path.join(process.cwd(), 'tests', '.build', 'poker.mjs');

if (!fs.existsSync(ENGINE)) {
  console.error('Engine bundle missing — run `node scripts/build-tests.mjs` first.');
  process.exit(1);
}
const { decide, parseCards } = await import(`file://${ENGINE.replace(/\\/g, '/')}`);

/**
 * The strategies to compare.
 *
 * The three built-ins, plus two deliberately past them at either end. The
 * outliers are not recommendations — they are there so the middle three have
 * something to be measured against, and so a knob that turns out to change
 * nothing is obvious rather than merely suspected.
 */
const STRATEGIES = [
  { name: 'Tight', openShift: 1, valueGate: 0.68, betMargin: 0.08, villainTightness: 1 },
  { name: 'Balanced', openShift: 0, valueGate: 0.61, betMargin: 0.03, villainTightness: 1 },
  { name: 'Aggressive', openShift: -1, valueGate: 0.55, betMargin: 0, villainTightness: 0.8 },
  { name: 'Nit (edge)', openShift: 2, valueGate: 0.85, betMargin: 0.15, villainTightness: 1 },
  { name: 'Station (edge)', openShift: -2, valueGate: 0.45, betMargin: 0, villainTightness: 0.5 },
];

function sessions(filter) {
  if (!fs.existsSync(ROOT)) return [];
  return fs
    .readdirSync(ROOT)
    .filter((d) => (filter ? d.startsWith(filter) : true))
    .filter((d) => fs.existsSync(path.join(ROOT, d, 'session.jsonl')))
    .sort();
}

/** Every `decision` event across the chosen sessions, with its session id. */
function loadDecisions(filter) {
  const out = [];
  for (const id of sessions(filter)) {
    const file = path.join(ROOT, id, 'session.jsonl');
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line) continue;
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        continue;
      }
      if (o.kind === 'decision' && Array.isArray(o.hero) && o.hero.length === 2) out.push({ ...o, session: id });
    }
  }
  return out;
}

/**
 * Rebuild the Spot from a recording.
 *
 * Four fields the engine wants were never recorded — `villainWasAggressor`,
 * `villainCalledPreflop`, `facingPreflopRaise` and `readConfidence`. They are
 * inferred where the recording implies them and defaulted where it does not,
 * which is stated here rather than buried: it means preflop replays are
 * approximate, and postflop ones (where those fields matter least) are close to
 * exact. Worth fixing in the recorder, and noted at the end of the run.
 */
function toSpot(d, tuning, seed) {
  return {
    hero: parseCards(d.hero),
    board: parseCards(d.board ?? []),
    potBB: d.potBB ?? 0,
    toCallBB: d.toCallBB ?? 0,
    heroStackBB: d.stackBB ?? 100,
    effectiveStackBB: d.effectiveBB ?? d.stackBB ?? 100,
    position: d.position ?? 'BTN',
    seats: d.seats ?? 6,
    villains: Math.max(1, d.villains ?? 1),
    villainPosition: d.villainPosition ?? null,
    // Recorded since 2026-08-11; inferred for anything older, which is why the
    // summary still prints the caveat when it sees a session without them.
    villainWasAggressor: d.villainWasAggressor ?? Boolean(d.heroWasAggressor === false),
    villainCalledPreflop: d.villainCalledPreflop ?? false,
    villainAggression: d.villainAggression ?? 0,
    // > 1.05, not > 0: in an unopened pot every seat but the BB still has the
    // big blind to call, so `> 0` labels every RFI spot as facing a raise and
    // the opening ranges are never consulted at all. This is the threshold the
    // engine itself uses (engine.ts, autopilot.ts).
    facingPreflopRaise:
      d.facingPreflopRaise ?? ((d.toCallBB ?? 0) > 1.05 && (d.board?.length ?? 0) === 0),
    facingThreeBet: Boolean(d.facingThreeBet),
    heroWasAggressor: d.heroWasAggressor,
    // Recorded since the commitment gate shipped; older recordings replay the
    // gate on the current call alone, which understates it on multi-action
    // hands — stated rather than hidden, like the fields above.
    committedBB: d.committedBB ?? 0,
    style: 'balanced',
    tuning,
    readConfidence: d.readConfidence ?? 1,
    simIterations: 8000,
    seed,
  };
}

const filter = process.argv[2];
const decisions = loadDecisions(filter);

if (decisions.length === 0) {
  console.error(filter ? `No recorded decisions matching "${filter}".` : 'No recorded decisions found.');
  process.exit(1);
}

console.log(`Replaying ${decisions.length} recorded decisions from ${sessions(filter).length} session(s).\n`);

const results = new Map();
for (const s of STRATEGIES) results.set(s.name, { actions: {}, changed: 0, folds: 0, byStreet: {} });

const flips = [];

decisions.forEach((d, i) => {
  // One seed per SPOT, shared by every strategy: the differences below are then
  // strategy, not sampling noise.
  const seed = 1000 + i;
  const perStrategy = {};

  for (const s of STRATEGIES) {
    const { name, ...tuning } = s;
    let out;
    try {
      out = decide(toSpot(d, tuning, seed));
    } catch {
      continue;
    }
    const r = results.get(name);
    r.actions[out.action] = (r.actions[out.action] ?? 0) + 1;
    if (out.action === 'FOLD') r.folds++;
    if (out.action !== d.action) r.changed++;
    r.byStreet[d.street] = r.byStreet[d.street] ?? { total: 0, changed: 0 };
    r.byStreet[d.street].total++;
    if (out.action !== d.action) r.byStreet[d.street].changed++;
    perStrategy[name] = out;
  }

  // Hands where the strategies genuinely disagree with each other are the ones
  // worth reading; where they all agree, the knobs are not the deciding factor.
  const distinct = new Set(Object.values(perStrategy).map((o) => o.action));
  if (distinct.size > 1) {
    flips.push({ d, perStrategy, spread: distinct.size });
  }
});

const pad = (s, n) => String(s).padEnd(n);
console.log(pad('STRATEGY', 16) + pad('FOLD%', 8) + pad('DIFFERS FROM RECORDED', 24) + 'ACTION MIX');
console.log('-'.repeat(96));
for (const s of STRATEGIES) {
  const r = results.get(s.name);
  const total = Object.values(r.actions).reduce((a, b) => a + b, 0) || 1;
  const mix = Object.entries(r.actions)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${((v / total) * 100).toFixed(0)}%`)
    .join('  ');
  console.log(
    pad(s.name, 16) +
      pad(`${((r.folds / total) * 100).toFixed(1)}%`, 8) +
      pad(`${r.changed} of ${total} (${((r.changed / total) * 100).toFixed(0)}%)`, 24) +
      mix,
  );
}

// Differences from the RECORDED action, not between the strategies — the two
// are easy to confuse and say different things. Balanced reading 0/1034 preflop
// is the tell that this is the former: the recordings were made on balanced
// settings, so it agrees with itself.
console.log('\nHow often each strategy differs from what was recorded, by street:');
const streets = ['preflop', 'flop', 'turn', 'river'];
console.log(pad('', 16) + streets.map((s) => pad(s, 12)).join(''));
for (const s of STRATEGIES) {
  const r = results.get(s.name);
  console.log(
    pad(s.name, 16) +
      streets
        .map((st) => {
          const b = r.byStreet[st];
          return pad(b ? `${b.changed}/${b.total}` : '-', 12);
        })
        .join(''),
  );
}

console.log(`\n${flips.length} spot(s) where the strategies chose differently from each other.`);
for (const f of flips.slice(0, 12)) {
  const { d, perStrategy } = f;
  const cards = d.hero.join('') + (d.board?.length ? ` on ${d.board.join(' ')}` : '');
  console.log(`\n  ${d.street.padEnd(7)} ${cards}`);
  console.log(
    `    pot ${d.potBB}bb, to call ${d.toCallBB}bb, ${d.villains} opp` +
      `${d.villains === 1 ? '' : 's'} — recorded: ${d.action}`,
  );
  for (const s of STRATEGIES) {
    const o = perStrategy[s.name];
    if (!o) continue;
    console.log(
      `      ${pad(s.name, 16)} ${pad(o.action + (o.sizeBB ? ` ${o.sizeBB}bb` : ''), 14)}` +
        `eq ${(o.equity * 100).toFixed(1)}%  needs ${(o.requiredEquity * 100).toFixed(1)}%`,
    );
  }
}
if (flips.length > 12) console.log(`\n  … and ${flips.length - 12} more.`);

const exact = decisions.filter((d) => d.facingPreflopRaise !== undefined).length;
console.log(
  '\nRead this as "how differently would it have acted", not "which one wins".\n' +
    'The recording holds the decision, not the result, and nothing here models\n' +
    'opponents reacting to a different line.',
);
if (exact < decisions.length) {
  console.log(
    `\n${decisions.length - exact} of ${decisions.length} decisions predate the recorder writing ` +
      'villainWasAggressor / villainCalledPreflop / facingPreflopRaise /\n' +
      'readConfidence, so those are inferred. Sessions recorded from now on replay exactly.',
  );
}
