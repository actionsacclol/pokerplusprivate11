// Fold a fleet export's recorded opponents into `shared/sim/population.data.ts`.
//
//   node scripts/extract-population.mjs <export.json> [more.json ...]
//   node scripts/extract-population.mjs --dry <export.json>
//
// The simulator is exactly as honest as its opponents, and its opponents are
// the fleet's own measured villains — one profile per (stake, player) with 40+
// hands. This script adds villains from a NEW export to that list. It does not
// regenerate the file from scratch, and that restriction is deliberate; see
// "Why this appends" below.
//
// ## The rules, and where they come from
//
// The field formulas are the ones the app itself uses (`electron/system/
// opponents.ts`, `view()`), so a profile here means the same thing the Players
// page means. Sample floors match the header of the file being written:
// fold-to-3-bet needs 5 faced, c-bet and fold-to-c-bet need 8, went-to-showdown
// needs 8 flops seen. Below a floor the field is null, and `population.ts`
// imputes it from the stake's mean rather than inventing a number.
//
// Generic seat labels ("Player 1", "Player 7") are dropped. They are not
// players — they are whatever unnamed seat sat there, aggregated across every
// session, which is why one export carries nine of them at ~6,000 hands each.
// The 2026-09-01 extract excluded them too: no profile in the shipped list has
// more than 1,740 hands, and every raw record above 2,000 is one of these.
//
// ## Why this appends rather than regenerating
//
// `agg` cannot be reproduced. The shipped values are full-precision ratios
// whose numerator is clearly `flopAgg + turnAgg + riverAgg` but whose
// denominator matches no combination of the counters an export carries — for
// the one profile that could be traced back to its source record (RichBtich,
// 991 hands) the denominator is 304 against a flop-seen count of 190 and a
// river count of 92. Five candidate formulas were fitted against the shipped
// distribution and none reproduced it: the closest sat 13% high at the median.
//
// Regenerating under a guessed formula would therefore move every villain's
// postflop bet frequency for reasons that have nothing to do with the new data,
// and `agg` drives `villainBet` directly. So the existing profiles are copied
// through untouched, and a villain this script adds carries `agg: null` and is
// imputed at the stake mean. A villain who was ALREADY in the pool and now has
// a bigger sample keeps their old `agg` while the rest of their numbers are
// refreshed — same player, so their aggression is the best estimate available.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = path.join(root, 'shared', 'sim', 'population.data.ts');

// The exports the shipped list was built from. A villain seen in any of these
// is already represented, so adding them again would weight the pool toward
// whoever happened to send two exports.
const PRIOR_DIRS = [
  'C:/Users/Krypt/Desktop/data',
  'C:/Users/Krypt/Desktop/datapok',
  'C:/Users/Krypt/Desktop/1.7data',
];

const MIN_HANDS = 40;
const GENERIC = /^player\s*\d+$/i;

const argv = process.argv.slice(2);
const dry = argv.includes('--dry');
const inputs = argv.filter((a) => !a.startsWith('--'));
if (!inputs.length) {
  console.error('usage: node scripts/extract-population.mjs [--dry] <export.json> [...]');
  process.exit(1);
}

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const opponentsOf = (j) => Object.values(j.opponents || {}).flat().filter((o) => o && o.name);

/** A rate, or null when the denominator is too thin to mean anything. */
const rate = (num, den, floor) => (den >= floor ? num / den : null);
const r3 = (x) => (x === null ? null : Math.round(x * 1000) / 1000);

/** One opponent record as the simulator's PoolProfile. `agg` is never derived — see the header. */
function toProfile(o, stake) {
  return {
    stake,
    hands: o.hands,
    vpip: r3(rate(o.vpipHands, o.hands, 15)),
    pfr: r3(rate(o.pfrHands, o.hands, 15)),
    threeBet: r3(rate(o.threeBetHands, o.hands, 15)),
    foldTo3Bet: r3(rate(o.foldedToThreeBetHands, o.facedThreeBetHands, 5)),
    cbet: r3(rate(o.cbetHands, o.cbetChanceHands, 8)),
    foldToCbet: r3(rate(o.foldedToCbetHands, o.facedCbetHands, 8)),
    agg: null,
    wtsd: rate(o.showdowns, o.sawFlopHands, 8),
    river: rate(o.reachedRiverHands, o.sawFlopHands, 8),
  };
}

/**
 * Which stake a villain was met at.
 *
 * Opponent records carry no stake — they are one book per player, kept across
 * every table. The runs do, so a villain is placed at the stake of the runs
 * whose clock overlaps the window they were seen in, by weight of hands. An
 * export with one stake in it answers this trivially; a mixed one does not, and
 * guessing "the biggest stake in the file" would file a 0.1/0.2 regular under
 * micro.
 */
function stakeResolver(j) {
  const runs = Object.values(j.runs || {}).flat().filter((r) => r && r.blinds && r.startedAt);
  const byStake = {};
  for (const r of runs) byStake[r.blinds] = (byStake[r.blinds] || 0) + (r.hands || 0);
  const dominant = Object.entries(byStake).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return (o) => {
    if (!o.firstSeen || !o.lastSeen || !runs.length) return dominant;
    const w = {};
    for (const r of runs) {
      const end = r.endedAt ?? r.startedAt;
      if (end < o.firstSeen || r.startedAt > o.lastSeen) continue;
      w[r.blinds] = (w[r.blinds] || 0) + (r.hands || 0);
    }
    const best = Object.entries(w).sort((a, b) => b[1] - a[1])[0];
    return best ? best[0] : dominant;
  };
}

// ── what the pool already knows ───────────────────────────────────────────
const src = fs.readFileSync(TARGET, 'utf8');
const open = src.indexOf('[{');
const close = src.lastIndexOf('}]');
if (open < 0 || close < 0) throw new Error('could not find POOL_PROFILES array in ' + TARGET);
const existing = JSON.parse(src.slice(open, close + 2));

// Every villain the shipped list was built from, at their biggest snapshot.
const prior = new Map();
for (const dir of PRIOR_DIRS) {
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    let j;
    try { j = readJson(path.join(dir, f)); } catch { continue; }
    for (const o of opponentsOf(j)) {
      if (GENERIC.test(o.name)) continue;
      const p = prior.get(o.name);
      if (!p || o.hands > p.hands) prior.set(o.name, o);
    }
  }
}

/** Find the shipped profile that came from this old record, by its own numbers. */
function locate(o) {
  const vpip = r3(rate(o.vpipHands, o.hands, 15));
  const pfr = r3(rate(o.pfrHands, o.hands, 15));
  const hits = existing
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.hands === o.hands && p.vpip === vpip && p.pfr === pfr);
  return hits.length === 1 ? hits[0].i : -1;
}

// ── fold in each export ───────────────────────────────────────────────────
const out = existing.map((p) => ({ ...p }));
let added = 0, refreshed = 0, skippedSmall = 0, skippedGeneric = 0, skippedStale = 0, unmatched = 0;
const addedByStake = {};

for (const file of inputs) {
  const j = readJson(file);
  const stakeOf = stakeResolver(j);
  for (const o of opponentsOf(j)) {
    if (GENERIC.test(o.name)) { skippedGeneric++; continue; }
    if (o.hands < MIN_HANDS) { skippedSmall++; continue; }
    const stake = stakeOf(o);
    if (!stake) continue;

    const old = prior.get(o.name);
    if (!old) {
      out.push(toProfile(o, stake));
      added++;
      addedByStake[stake] = (addedByStake[stake] || 0) + 1;
      continue;
    }
    // Seen before. Only worth anything if this snapshot is the bigger one.
    if (o.hands <= old.hands) { skippedStale++; continue; }
    const at = locate(old);
    if (at < 0) {
      // The old snapshot never made the list (too few hands, or filtered), so
      // this is effectively a new villain rather than a replacement.
      out.push(toProfile(o, stake));
      added++;
      unmatched++;
      addedByStake[stake] = (addedByStake[stake] || 0) + 1;
      continue;
    }
    const keepAgg = out[at].agg;           // same player: their old aggression still applies
    out[at] = { ...toProfile(o, out[at].stake), agg: keepAgg };
    refreshed++;
  }
}

// ── report ────────────────────────────────────────────────────────────────
const withFold = (list, stake) =>
  list.filter((p) => p.stake === stake && p.foldToCbet !== null).length;
console.log(`profiles: ${existing.length} -> ${out.length}  (+${added} added, ${refreshed} refreshed in place)`);
console.log(`  skipped: ${skippedSmall} under ${MIN_HANDS} hands, ${skippedGeneric} generic seat labels, ${skippedStale} already in the pool with a bigger sample`);
if (unmatched) console.log(`  ${unmatched} known villains had no shipped profile to replace and were appended instead`);
console.log('  added by stake:', addedByStake);
for (const s of ['0.01/0.02', '0.05/0.1', '0.1/0.2', '0.25/0.5', '0.5/1']) {
  const a = existing.filter((p) => p.stake === s).length;
  const b = out.filter((p) => p.stake === s).length;
  if (a || b) console.log(`  ${s.padEnd(10)} ${String(a).padStart(4)} -> ${String(b).padStart(4)} profiles | foldToCbet ${String(withFold(existing, s)).padStart(3)} -> ${String(withFold(out, s)).padStart(3)}`);
}

if (dry) { console.log('\n--dry: nothing written'); process.exit(0); }

const stamp = new Date().toISOString().slice(0, 10);
const header = `// Generated by scripts/extract-population.mjs from the fleet's recorded opponent
// statistics: one profile per (stake, player) with ${MIN_HANDS}+ hands, the snapshot with
// the most hands. Frequencies are null where the sample was too thin to trust
// (fold-to-3-bet under 5 faced, c-bet/fold-to-c-bet under 8) and are imputed
// from the stake's mean in population.ts.
//
// Base list extracted 2026-09-01 (855 profiles). Extended ${stamp} from later
// exports; villains added after the base carry agg: null, because the original
// agg formula could not be reproduced from the counters an export holds — see
// the header of scripts/extract-population.mjs.
//
// ${out.length} profiles. Regenerate rather than edit.
import type { PoolProfile } from './population';

export const POOL_PROFILES: readonly PoolProfile[] = `;

fs.writeFileSync(TARGET, header + JSON.stringify(out) + ';\n', 'utf8');
console.log(`\nwrote ${TARGET}`);
