/**
 * Preflop charts for No-Limit Hold'em cash games.
 *
 * Ranges are keyed by *players left to act behind hero* rather than by a
 * position name, so one table serves 6-max, 8-max and full ring without a
 * separate chart per seat count — a 9-max lojack and a 6-max under-the-gun
 * face the same three opponents and should open the same range.
 *
 * These are solver-shaped ranges rounded to something a human can read, not
 * an exact GTO solution. They are the baseline the decision engine starts
 * from; equity, stack depth and the risk setting move it from there.
 */

import { intersectRange, parseRange, rangePercent, subtractRange, topFraction, unionRange, type Range } from './ranges';
import { orderingFor } from './handOrder';

export type Position = 'UTG' | 'UTG1' | 'UTG2' | 'LJ' | 'HJ' | 'CO' | 'BTN' | 'SB' | 'BB';

export const POSITION_LABELS: Record<Position, string> = {
  UTG: 'Under the gun',
  UTG1: 'UTG+1',
  UTG2: 'UTG+2',
  LJ: 'Lojack',
  HJ: 'Hijack',
  CO: 'Cutoff',
  BTN: 'Button',
  SB: 'Small blind',
  BB: 'Big blind',
};

/** Seats in acting order for a given table size, first to act first. */
export interface PositionAssignment {
  /** Seat index → position, for the seats that are in the hand. */
  positions: Map<number, Position>;
  /** The button was on a seat that is not in the hand, and was walked back. */
  deadButton: boolean;
}

/**
 * Name every seat's position, counting clockwise from the button.
 *
 * Split out of the table reader and made pure because it is the highest-
 * consequence arithmetic in the app that nothing was checking: every preflop
 * chart lookup is keyed on the answer, and being one seat out does not fail —
 * it quietly plays UTG's range on the button.
 *
 * `ring` is every seat in clockwise order; `dealtRing` is the subset actually
 * in the hand, in the same order; `dealerRingIdx` indexes into `ring`.
 *
 * A **dead button** — the marker on a seat that is not in the hand — is a real
 * thing rather than a bad read, and abandoning the whole map over one used to
 * stop the loop outright. The recovery is to count from the nearest seat that
 * *is* in the hand, walking backwards: the acting order after the button is
 * unchanged, and acting order is all a position is.
 */
export function assignPositions(ring: number[], dealtRing: number[], dealerRingIdx: number): PositionAssignment {
  const positions = new Map<number, Position>();
  const n = dealtRing.length;
  if (dealerRingIdx < 0 || dealerRingIdx >= ring.length || n < 2) return { positions, deadButton: false };

  let start = dealtRing.indexOf(ring[dealerRingIdx]);
  let deadButton = false;
  if (start < 0) {
    deadButton = true;
    for (let back = 1; back <= ring.length && start < 0; back++) {
      start = dealtRing.indexOf(ring[(dealerRingIdx - back + ring.length) % ring.length]);
    }
  }
  if (start < 0) return { positions, deadButton };

  // `seatOrder` ends with BTN, SB, BB, so the button maps to index n-3 and the
  // rest follows round. Heads-up has no slot to count from: the button posts
  // the small blind and there is nothing between the two of them.
  const order = seatOrder(n);
  for (let k = 0; k < n; k++) {
    const seatIdx = dealtRing[(start + k) % n];
    positions.set(seatIdx, n === 2 ? (k === 0 ? 'BTN' : 'BB') : order[(((n - 3 + k) % n) + n) % n]);
  }
  return { positions, deadButton };
}

export function seatOrder(seats: number): Position[] {
  switch (Math.max(2, Math.min(9, Math.round(seats)))) {
    case 2:
      return ['BTN', 'BB'];
    case 3:
      return ['BTN', 'SB', 'BB'];
    case 4:
      return ['CO', 'BTN', 'SB', 'BB'];
    case 5:
      return ['HJ', 'CO', 'BTN', 'SB', 'BB'];
    case 6:
      return ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
    case 7:
      return ['UTG', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
    case 8:
      return ['UTG', 'UTG1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
    default:
      return ['UTG', 'UTG1', 'UTG2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
  }
}

/** How many players still act after hero preflop (blinds included). */
export function playersBehind(position: Position, seats: number): number {
  const order = seatOrder(seats);
  const idx = order.indexOf(position);
  // A seat this table shape does not contain is a labelling failure, and a
  // failure has to read as the tightest answer, not the loosest. Returning 0
  // said "nobody left to act", which handed an unresolvable seat the BUTTON's
  // opening range — 49.3% at six-handed — and, since the flat tiers key on this
  // too, the button's flatting range with it. No export currently trips it
  // (0 of 8,741 preflop decisions), so this is a guard rather than a fix.
  if (idx < 0) return Math.max(0, order.length - 1);
  // The blinds act last preflop, so "behind" is simply the rest of the order.
  return order.length - 1 - idx;
}

/** True when hero acts after `other` on every postflop street. */
export function isInPosition(hero: Position, other: Position, seats: number): boolean {
  // Postflop order runs SB, BB, then the rest — the blinds are first, not last.
  const order = seatOrder(seats);
  const rotate = (p: Position): number => {
    const i = order.indexOf(p);
    if (i < 0) return 99;
    const blinds = order.length - 2;
    return i >= blinds ? i - blinds : i + 2;
  };
  return rotate(hero) > rotate(other);
}

// ── Raise-first-in ────────────────────────────────────────────────────────
// Index = players left to act behind hero. 0 is the button (nobody behind but
// the blinds have already been counted out of the order), 8 is a full-ring UTG.

const RFI_NOTATION: string[] = [
  // 0 behind — button, ~45%
  '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 95s+, 84s+, 74s+, 63s+, 53s+, 43s, A2o+, K7o+, Q8o+, J8o+, T8o+, 98o, 87o',
  // 1 behind — cutoff, ~27%
  '22+, A2s+, K5s+, Q7s+, J8s+, T8s+, 97s+, 86s+, 75s+, 65s, 54s, A8o+, KTo+, QTo+, JTo',
  // 2 behind — hijack, ~21%
  '22+, A2s+, K8s+, Q9s+, J9s+, T8s+, 97s+, 87s, 76s, 65s, ATo+, KJo+, QJo',
  // 3 behind — lojack, ~18%
  '22+, A2s+, K9s+, QTs+, J9s+, T9s, 98s, 87s, 76s, ATo+, KJo+, QJo',
  // 4 behind, ~16%
  '33+, A7s+, A5s-A2s, K9s+, QTs+, JTs, T9s, 98s, AJo+, KQo',
  // 5 behind, ~14%
  '44+, A8s+, A5s-A3s, KTs+, QTs+, JTs, T9s, AJo+, KQo',
  // 6 behind, ~13%
  '55+, A9s+, A5s-A4s, KTs+, QJs, JTs, AJo+, KQo',
  // 7 behind, ~12%
  '66+, A9s+, A5s, KTs+, QJs, JTs, AJo+, KQo',
  // 8 behind — full-ring UTG, ~11%
  '66+, ATs+, KTs+, QJs, JTs, AJo+, KQo',
];

/** Small blind open-raise when the pot is folded to it (~44%, raise-or-fold). */
const SB_RFI =
  '22+, A2s+, K2s+, Q5s+, J7s+, T7s+, 96s+, 85s+, 75s+, 64s+, 54s, A2o+, K8o+, Q9o+, J9o+, T9o, 98o';

const rfiCache = new Map<string, Range>();

function cached(key: string, build: () => Range): Range {
  const hit = rfiCache.get(key);
  if (hit) return hit;
  const r = build();
  rfiCache.set(key, r);
  return r;
}

// ── The served strategy pack ──────────────────────────────────────────────
//
// The notations below are the SHIPPED charts — frozen at the version current
// when the pack mechanism landed. A licensed session fetches the live pack
// from the server and lays it over them, in memory only; strategy improvements
// after this point land in the pack, not here. That inversion is the point:
// a cracked build keeps these charts forever, and what it is missing is not a
// check it can patch out but data it never receives — the one protection that
// does not fight the attacker for control of their own machine.

let packCharts: Record<string, string> | null = null;
let packVersion = '';
/**
 * The live profile's own ranges, above the pack. A user (or their AI, through
 * the MCP tools) can write any slot in `CHART_KEYS`; whatever they do not
 * write keeps the served or shipped chart. Set by the settings store whenever
 * the active profile changes, so the engine, the fingerprint and the Strategy
 * page all see the same ranges.
 */
let profileCharts: Record<string, string> | null = null;
/**
 * The object the overlay was last applied from, by identity. The simulator
 * and the replay switch overlays per hero, per decision; re-parsing and
 * clearing the cache on every call would be most of the work, so the same
 * object twice in a row is a no-op.
 */
let profileChartsSource: unknown = null;

/** The notation actually in force for a chart slot. */
function notation(key: string, shipped: string): string {
  return profileCharts?.[key] ?? packCharts?.[key] ?? shipped;
}

/**
 * Every chart slot a profile may override, with what it is for. The slot names
 * are the same ones the served pack uses, so the guide, the validator and the
 * fingerprint all speak of one thing.
 */
export const CHART_KEYS: ReadonlyArray<{ key: string; what: string }> = [
  { key: 'rfi:0', what: 'Open-raise with 0 players behind (the button). About 45% of hands.' },
  { key: 'rfi:1', what: 'Open-raise with 1 behind (cutoff). About 27%.' },
  { key: 'rfi:2', what: 'Open-raise with 2 behind (hijack). About 21%.' },
  { key: 'rfi:3', what: 'Open-raise with 3 behind (lojack). About 17%.' },
  { key: 'rfi:4', what: 'Open-raise with 4 behind. About 15%.' },
  { key: 'rfi:5', what: 'Open-raise with 5 behind. About 14%.' },
  { key: 'rfi:6', what: 'Open-raise with 6 behind. About 13%.' },
  { key: 'rfi:7', what: 'Open-raise with 7 behind. About 12%.' },
  { key: 'rfi:8', what: 'Open-raise with 8 behind (full-ring UTG). About 11%.' },
  { key: 'rfi:SB', what: 'Small blind open-raise when folded to it (raise or fold).' },
  { key: 'vsr:IP:3b-value', what: '3-bet for value in position against one raise.' },
  { key: 'vsr:IP:3b-bluff', what: '3-bet bluffs in position. This pool folds to 3-bets only 22-27%, so keep it near empty.' },
  { key: 'vsr:IP:call', what: 'Flat a raise in position with only the blinds behind (the button).' },
  { key: 'vsr:IP+1:call', what: 'Flat a raise in position with one live seat behind.' },
  { key: 'vsr:IP+2:call', what: 'Flat a raise in position with two or more behind. Shipped empty: raise or fold.' },
  { key: 'vsr:OOP:3b-value', what: '3-bet for value out of position (not the blinds).' },
  { key: 'vsr:OOP:3b-bluff', what: '3-bet bluffs out of position.' },
  { key: 'vsr:OOP:call', what: 'Flat a raise out of position, no live seats behind.' },
  { key: 'vsr:OOP+1:call', what: 'Flat a raise out of position with one live seat behind.' },
  { key: 'vsr:OOP+2:call', what: 'Flat a raise out of position with two or more behind. Shipped empty.' },
  { key: 'vsr:BB:3b-value', what: 'Big blind 3-bet for value.' },
  { key: 'vsr:BB:3b-bluff', what: 'Big blind 3-bet bluffs.' },
  { key: 'vsr:BB:call', what: 'Big blind defend by calling (blindDefence 0; the wider tiers are built in).' },
  { key: 'vsr:SB:3b-value', what: 'Small blind 3-bet for value.' },
  { key: 'vsr:SB:3b-bluff', what: 'Small blind 3-bet bluffs.' },
  { key: 'vsr:SB:call', what: 'Small blind flat (blindDefence 0).' },
  { key: 'vs3b:4b', what: '4-bet after opening and being 3-bet. Value only in the shipped chart.' },
  { key: 'vs3b:call', what: 'Call a 3-bet after opening.' },
];

/** Is this a slot a profile may write? */
export function isChartKey(key: string): boolean {
  return CHART_KEYS.some((c) => c.key === key);
}

/**
 * Check a set of overrides the way the store will keep them: known slots,
 * notation that parses, nothing absurdly long. An empty string is accepted
 * and means "no hands" — the shipped charts use it too.
 */
export function validateChartOverrides(charts: unknown): {
  accepted: Record<string, string>;
  rejected: Array<{ key: string; reason: string }>;
} {
  const accepted: Record<string, string> = {};
  const rejected: Array<{ key: string; reason: string }> = [];
  if (!charts || typeof charts !== 'object') return { accepted, rejected };
  for (const [key, value] of Object.entries(charts as Record<string, unknown>)) {
    if (!isChartKey(key)) {
      rejected.push({ key, reason: 'not a chart slot — see CHART_KEYS' });
      continue;
    }
    if (typeof value !== 'string') {
      rejected.push({ key, reason: 'the notation must be a string' });
      continue;
    }
    if (value.length > 2000) {
      rejected.push({ key, reason: 'longer than 2000 characters' });
      continue;
    }
    // Token by token, because the parser skips what it does not recognise: a
    // whole notation of typos would otherwise "parse" to no hands at all and
    // quietly play as an empty range.
    const bad = value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .find((tok) => {
        try {
          return parseRange(tok).weights.size === 0;
        } catch {
          return true;
        }
      });
    if (bad !== undefined) {
      rejected.push({ key, reason: `unrecognised hand "${bad}" — write hands like 22+, A2s+, KTs+, AJo:0.5` });
      continue;
    }
    accepted[key] = value.trim();
  }
  return { accepted, rejected };
}

/**
 * Lay the live profile's ranges over the pack (or clear with null). Returns
 * how many slots are in force. Every entry is expected to have passed
 * `validateChartOverrides` already; anything that still fails to parse is
 * dropped rather than allowed to take the engine down.
 */
export function applyProfileCharts(charts: Record<string, string> | null | undefined): number {
  const source = charts ?? null;
  if (source === profileChartsSource) return profileChartCount();
  profileChartsSource = source;
  if (!charts || typeof charts !== 'object') {
    if (profileCharts !== null) rfiCache.clear();
    profileCharts = null;
    return 0;
  }
  const { accepted } = validateChartOverrides(charts);
  profileCharts = Object.keys(accepted).length > 0 ? accepted : null;
  rfiCache.clear();
  return Object.keys(accepted).length;
}

/** How many profile slots are in force right now. */
export function profileChartCount(): number {
  return profileCharts ? Object.keys(profileCharts).length : 0;
}

/**
 * Lay a served pack over the shipped charts (or clear with null).
 *
 * Every entry must parse to a non-empty range to be accepted — per entry, not
 * all-or-nothing, so a malformed slot in a served pack degrades exactly one
 * chart back to its shipped value instead of taking the pack down. Returns
 * how many entries took effect, which is the caller's log line.
 */
export function applyStrategyPack(pack: { version?: unknown; charts?: unknown } | null): number {
  const incoming = pack?.charts;
  if (!incoming || typeof incoming !== 'object') {
    packCharts = null;
    packVersion = '';
    rfiCache.clear();
    return 0;
  }
  const accepted: Record<string, string> = {};
  for (const [key, value] of Object.entries(incoming as Record<string, unknown>)) {
    if (typeof key !== 'string' || typeof value !== 'string' || value.length > 2000) continue;
    try {
      if (parseRange(value).weights.size > 0) accepted[key] = value;
    } catch {
      /* one bad slot must not sink the pack */
    }
  }
  packCharts = Object.keys(accepted).length > 0 ? accepted : null;
  packVersion = packCharts ? String(pack?.version ?? 'unversioned') : '';
  rfiCache.clear();
  return Object.keys(accepted).length;
}

/** Which pack is in force, '' when running on the shipped charts. */
export function strategyPackVersion(): string {
  return packVersion;
}

/**
 * Every chart notation currently in force, flattened to one string.
 *
 * The raw material for the session's strategyHash. Hashed together with the
 * app version it answers the question no export so far has been able to:
 * which strategy produced these hands? Sessions with different hashes must
 * never be pooled into one winrate — that is how a fleet report averaged
 * three different bots into one meaningless number.
 *
 * Built from the pack overlay when one is in force, so a served chart change
 * moves the hash exactly as a shipped one does.
 */
/**
 * The charts this build ships with, by slot — the starting point a strategy
 * author edits from. Deliberately the SHIPPED notation and never the served
 * pack's: the pack is watermarked per licence, and handing it out through a
 * tool would make leaking it a copy-paste.
 */
export function shippedCharts(): Record<string, string> {
  const out: Record<string, string> = {
    'rfi:SB': SB_RFI,
    'vsr:IP:3b-value': THREE_BET_VALUE_IP,
    'vsr:IP:3b-bluff': THREE_BET_BLUFF_IP,
    'vsr:IP:call': CALL_IP,
    'vsr:IP+1:call': CALL_IP_ONE_BEHIND,
    'vsr:IP+2:call': CALL_IP_MANY_BEHIND,
    'vsr:OOP:3b-value': THREE_BET_VALUE_OOP,
    'vsr:OOP:3b-bluff': THREE_BET_BLUFF_OOP,
    'vsr:OOP:call': CALL_OOP,
    'vsr:OOP+1:call': CALL_IP_ONE_BEHIND,
    'vsr:OOP+2:call': CALL_IP_MANY_BEHIND,
    'vsr:BB:3b-value': THREE_BET_VALUE_BB,
    'vsr:BB:3b-bluff': THREE_BET_BLUFF_BB,
    'vsr:BB:call': CALL_BB,
    'vsr:SB:3b-value': THREE_BET_VALUE_SB,
    'vsr:SB:3b-bluff': THREE_BET_BLUFF_SB,
    'vsr:SB:call': CALL_SB,
    'vs3b:4b': VS3B_FOUR_BET,
    'vs3b:call': VS3B_CALL,
  };
  RFI_NOTATION.forEach((r, i) => {
    out[`rfi:${i}`] = r;
  });
  return out;
}

export function chartFingerprint(): string {
  const shipped: Record<string, string> = {
    'rfi:SB': SB_RFI,
    'vsr:IP:3b-value': THREE_BET_VALUE_IP,
    'vsr:IP:3b-bluff': THREE_BET_BLUFF_IP,
    'vsr:IP:call': CALL_IP,
    'vsr:IP+1:call': CALL_IP_ONE_BEHIND,
    'vsr:IP+2:call': CALL_IP_MANY_BEHIND,
    'vsr:OOP:3b-value': THREE_BET_VALUE_OOP,
    'vsr:OOP:3b-bluff': THREE_BET_BLUFF_OOP,
    'vsr:OOP:call': CALL_OOP,
    // Served by the pack and consulted below, so they belong in the
    // fingerprint: without them a pack could change the out-of-position
    // flatting ranges — the cold-call spots that cost this project more than
    // any other — and every session would go on reporting the same hash.
    'vsr:OOP+1:call': CALL_IP_ONE_BEHIND,
    'vsr:OOP+2:call': CALL_IP_MANY_BEHIND,
    'vsr:BB:3b-value': THREE_BET_VALUE_BB,
    'vsr:BB:3b-bluff': THREE_BET_BLUFF_BB,
    'vsr:BB:call': CALL_BB,
    'vsr:SB:3b-value': THREE_BET_VALUE_SB,
    'vsr:SB:3b-bluff': THREE_BET_BLUFF_SB,
    'vsr:SB:call': CALL_SB,
    'vs3b:4b': VS3B_FOUR_BET,
    'vs3b:call': VS3B_CALL,
  };
  RFI_NOTATION.forEach((r, i) => {
    shipped[`rfi:${i}`] = r;
  });
  // The charts in force, and only those. The pack's version string used to be
  // hashed in as well, which split every session into "pack" and "no pack"
  // cohorts even when the pack was byte-for-byte the shipped charts — which it
  // is, since the 2026-08-17 sync. Two sessions playing the same ranges get
  // the same fingerprint; `session-start.strategyPack` still says whether a
  // pack was in force.
  //
  // Fractional weights are rounded before they are hashed, and that rounding is
  // load-bearing rather than tidiness. Every served pack is watermarked per
  // licence: `scout-strategy.ts` nudges each ":0.4" frequency by a deterministic
  // ±0.002 derived from the licence id, so a leaked pack identifies the key that
  // fetched it. Hashing the notation verbatim folds that watermark into
  // `strategyHash` — and the moment the pack is actually served, every user
  // would report a hash nobody else shares and the fleet's cohort key would
  // degenerate to one cohort per user, silently, with no error anywhere.
  //
  // Two decimal places is far coarser than the ±0.002 watermark and far finer
  // than any strategically meaningful change: 0.40 stays 0.40 for every licence,
  // while a real move to 0.45 still changes the hash.
  const parts: string[] = [];
  for (const key of Object.keys(shipped).sort()) parts.push(`${key}=${deWatermark(notation(key, shipped[key]))}`);
  return parts.join('\n');
}

/**
 * A range notation with its fractional weights rounded to two decimals, so the
 * per-licence watermark cannot reach anything that compares two strategies.
 *
 * Only the weights are touched; the hands themselves are left exactly as
 * written, because a pack that changes which hands are in a range is a
 * different strategy and must fingerprint as one.
 */
function deWatermark(notation: string): string {
  return notation.replace(/:(\d*\.\d+)/g, (_, frac: string) => `:${Number.parseFloat(frac).toFixed(2)}`);
}

/** The open-raising range for a seat that is first in. */
/**
 * The opening range for a seat, optionally shifted wider or tighter.
 *
 * `shift` moves the lookup along the table above, which is ordered by players
 * left to act: negative opens like a seat closer to the button (wider),
 * positive like a seat further from it (tighter). One step is roughly the gap
 * between the hijack at 21% and the cutoff at 27%.
 *
 * Shifting the lookup rather than filtering the result is the whole point. The
 * setting this replaced compared each hand's chart WEIGHT against a threshold,
 * and measured against 1,034 recorded preflop decisions that turned out to move
 * seven of them: 99.3% of weights are exactly 0 or exactly 1, so a threshold
 * anywhere in the middle is a threshold nothing crosses. Every range here is
 * hand-curated, so stepping between them widens with real hands in a sensible
 * order instead of inventing a percentile.
 *
 * SB and BB are unaffected: the blinds have their own ranges, and "open one
 * seat wider" has no meaning in a seat with nobody left to act.
 */
export function openRange(position: Position, seats: number, shift = 0): Range {
  if (position === 'BB') return cached('rfi:BB', () => parseRange('', 'BB (no RFI)'));
  if (position === 'SB') return cached('rfi:SB', () => parseRange(notation('rfi:SB', SB_RFI), 'SB open'));
  const step = Math.round(Number.isFinite(shift) ? shift : 0);
  const behind = Math.max(
    0,
    Math.min(RFI_NOTATION.length - 1, playersBehind(position, seats) - 2 + step),
  );
  return cached(`rfi:${behind}`, () => parseRange(notation(`rfi:${behind}`, RFI_NOTATION[behind]), `${position} open`));
}

// ── Facing a single raise ─────────────────────────────────────────────────

const THREE_BET_VALUE_IP = 'TT+, AQs+, AKo';
// The bluff tiers below are deliberately near-empty. This pool folds to a
// 3-bet 22–27% of the time (measured over 66k villain-hands) against the
// ~60% a bluff needs at these sizes — a 3-bet bluff here is not thin, it is
// dead, and it then plays a bloated pot out of position with ace-five high.
// A token weight is kept on the best candidate rather than an empty string so
// the pack machinery (which rejects empty ranges) can still override the slot.
const THREE_BET_BLUFF_IP = 'A5s:0.05';
const CALL_IP = '22-99, ATs-AJs, KTs+, QTs+, J9s+, T9s, 98s, 87s, 76s, 65s, AQo, AJo:0.6, KQo';

// Flatting is a function of how many players can still enter the pot, not just
// of where hero sits relative to the raiser. `CALL_IP` above is the range for
// the seat that closes it — the button, with only the blinds left. One more
// live seat behind cuts it to the hands that can stand a multiway flop: pairs
// that set-mine and suited broadways with nut potential, nothing that flops a
// second-best draw. Two or more, and there is no flatting range at all.
//
// Measured on 1,805 clean hands: cold-calls with 4+ players behind ran −1012
// bb/100 across 21 hands, and 3 behind −419 across 8, while RAISING from those
// same seats ran +131 bb/100 across 87. The old chart lookup could not see the
// difference, because `isInPosition` compares hero against the raiser alone and
// counts nobody still to act — so UTG1 facing an UTG open at a nine-handed table
// scored as "in position" and got the button's flatting range with seven players
// behind it.
const CALL_IP_ONE_BEHIND = '22-99, ATs-AJs, KTs+, QTs+, JTs, AQo';
const CALL_IP_MANY_BEHIND = '';

const THREE_BET_VALUE_OOP = 'JJ+, AQs+, AKo';
const THREE_BET_BLUFF_OOP = 'A5s:0.05';
const CALL_OOP = '55-TT, AJs, ATs:0.5, KQs, KJs, QJs, JTs, T9s, AQo:0.7';

const THREE_BET_VALUE_BB = 'TT+, AJs+, AQo+';
const THREE_BET_BLUFF_BB = 'A5s:0.05';
const CALL_BB =
  '22-99, A2s-ATs, K2s+, Q6s+, J7s+, T7s+, 96s+, 85s+, 75s+, 64s+, 54s, A8o-AJo, KTo+, QTo+, JTo, T9o';

const THREE_BET_VALUE_SB = 'TT+, AJs+, AQo+';
const THREE_BET_BLUFF_SB = 'A5s:0.05';
const CALL_SB = '22-99, ATs-AJs, KQs, KJs, QJs, JTs, AQo:0.5';

// ── Defending the blinds wider ────────────────────────────────────────────
//
// The blinds were the one part of the preflop tree that varied with nothing.
// `CALL_SB` and `CALL_BB` above are single fixed ranges: the same defence
// against a nine-max under-the-gun open and against a button open three-handed,
// where the raiser holds half the deck. That is not a small gap — recorded on
// 2026-09-14, hero folded A9s in the small blind to a button open at a
// three-handed table with 39.9% equity against a 33.3% price, a fold the
// engine's own equity solve refuted on the spot.
//
// Steps rather than a percentile, for the reason `openRange` already gives:
// every range in this file is hand-curated, so stepping between curated ranges
// widens with real hands in a sensible order instead of inventing a cut-off.
// Each step is roughly the gap between one seat and the next.
//
// The small blind widens harder than the big blind because it starts far
// tighter and has the most ground to make up; the big blind's range was already
// measured as about right and only reaches for the offsuit broadways and
// connectors that play a single raised pot.
const SB_DEFEND: string[] = [
  CALL_SB,
  // +1
  '22-TT, A2s-AJs, K9s+, Q9s+, J9s+, T9s, 98s, 87s, AQo:0.8, AJo:0.5, KQo:0.6',
  // +2 — three-handed and heads-up territory, where the opener is half the deck
  '22-JJ, A2s+, K6s+, Q8s+, J8s+, T8s+, 97s+, 86s+, 76s, 65s, 54s, ATo+, KJo+, QJo, JTo:0.5',
];
const BB_DEFEND: string[] = [
  CALL_BB,
  // +1
  '22-TT, A2s-ATs, K2s+, Q4s+, J6s+, T6s+, 95s+, 84s+, 74s+, 63s+, 53s+, A7o-AJo, KTo+, Q9o+, J9o+, T9o, 98o:0.5',
  // +2
  '22-JJ, A2s+, K2s+, Q2s+, J4s+, T5s+, 94s+, 83s+, 73s+, 62s+, 52s+, 43s, A2o+, K8o+, Q9o+, J9o+, T8o+, 98o, 87o:0.5',
];

/**
 * Which defending tier a blind is on, given the dial and the table.
 *
 * The free extra step at four seats or fewer is the table-size awareness the
 * charts never had. It is deliberately a step rather than a separate table:
 * short-handed does not need a different *kind* of range, it needs the one that
 * sits a seat or two wider, which is exactly what these tiers are.
 */
function defendTier(blindDefence: number, seats: number, tiers: string[]): number {
  const step = Math.round(Number.isFinite(blindDefence) ? blindDefence : 0);
  if (step <= 0) return 0;
  return Math.max(0, Math.min(tiers.length - 1, step + (seats <= 4 ? 1 : 0)));
}

export interface VsRaiseCharts {
  threeBet: Range;
  call: Range;
}

/**
 * Hero's response to one raise, by hero's seat relative to the raiser AND to
 * everyone still to act.
 *
 * The blinds keep their own buckets: they close (or all but close) the action,
 * and BB defence measures fine as it is. Every other seat is tiered by
 * `playersBehind`, which counts the blinds — so 2 is the button, 3 is the
 * cutoff, and 4 or more is any earlier seat.
 */
export function vsRaiseCharts(hero: Position, raiser: Position, seats: number, blindDefence = 0): VsRaiseCharts {
  const behind = playersBehind(hero, seats);
  const seat = hero === 'BB' ? 'BB' : hero === 'SB' ? 'SB' : isInPosition(hero, raiser, seats) ? 'IP' : 'OOP';
  // Only the flatting range is tiered; the 3-bet range is hero's whole reason to
  // be in the pot from an early seat and is left to the existing chart.
  const flatTier = seat === 'BB' || seat === 'SB' ? '' : behind >= 4 ? '+2' : behind === 3 ? '+1' : '';
  const key = `vsr:${seat}`;
  const threeBet = cached(`${key}:3b`, () => {
    switch (key) {
      case 'vsr:BB':
        return unionRange(
          parseRange(notation('vsr:BB:3b-value', THREE_BET_VALUE_BB)),
          parseRange(notation('vsr:BB:3b-bluff', THREE_BET_BLUFF_BB)),
          'BB 3-bet',
        );
      case 'vsr:SB':
        return unionRange(
          parseRange(notation('vsr:SB:3b-value', THREE_BET_VALUE_SB)),
          parseRange(notation('vsr:SB:3b-bluff', THREE_BET_BLUFF_SB)),
          'SB 3-bet',
        );
      case 'vsr:IP':
        return unionRange(
          parseRange(notation('vsr:IP:3b-value', THREE_BET_VALUE_IP)),
          parseRange(notation('vsr:IP:3b-bluff', THREE_BET_BLUFF_IP)),
          '3-bet in position',
        );
      default:
        return unionRange(
          parseRange(notation('vsr:OOP:3b-value', THREE_BET_VALUE_OOP)),
          parseRange(notation('vsr:OOP:3b-bluff', THREE_BET_BLUFF_OOP)),
          '3-bet out of position',
        );
    }
  });
  // The blinds' tier, resolved before the cache key so two tables of different
  // sizes cannot share one cached range.
  const bbTier = key === 'vsr:BB' ? defendTier(blindDefence, seats, BB_DEFEND) : 0;
  const sbTier = key === 'vsr:SB' ? defendTier(blindDefence, seats, SB_DEFEND) : 0;
  const blindKey = key === 'vsr:BB' ? `/d${bbTier}` : key === 'vsr:SB' ? `/d${sbTier}` : '';
  const call = cached(`${key}${flatTier}${blindKey}:call`, () => {
    switch (key) {
      case 'vsr:BB':
        // Tier 0 keeps the served slot, so a pack can still override the
        // default defence; the wider tiers are local to the build, because a
        // pack that has never heard of them cannot serve them.
        return bbTier === 0
          ? parseRange(notation('vsr:BB:call', CALL_BB), 'BB defend')
          : parseRange(BB_DEFEND[bbTier], `BB defend +${bbTier}`);
      case 'vsr:SB':
        return sbTier === 0
          ? parseRange(notation('vsr:SB:call', CALL_SB), 'SB flat')
          : parseRange(SB_DEFEND[sbTier], `SB defend +${sbTier}`);
      case 'vsr:IP':
        if (flatTier === '+2') return parseRange(notation('vsr:IP+2:call', CALL_IP_MANY_BEHIND), 'No flat — raise or fold');
        if (flatTier === '+1') return parseRange(notation('vsr:IP+1:call', CALL_IP_ONE_BEHIND), 'Call in position, one seat behind');
        return parseRange(notation('vsr:IP:call', CALL_IP), 'Call in position');
      default:
        if (flatTier === '+2') return parseRange(notation('vsr:OOP+2:call', CALL_IP_MANY_BEHIND), 'No flat — raise or fold');
        if (flatTier === '+1') return parseRange(notation('vsr:OOP+1:call', CALL_IP_ONE_BEHIND), 'Call out of position, one seat behind');
        return parseRange(notation('vsr:OOP:call', CALL_OOP), 'Call out of position');
    }
  });
  return { threeBet, call };
}

// Value-only. The A5s/A4s 4-bet bluffs asked opponents to fold to a 4-bet
// when they will not fold to a 3-bet; against a 21% continue range they were
// lighting money on fire twice.
const VS3B_FOUR_BET = 'QQ+, AKs, AKo:0.7';
const VS3B_CALL = 'JJ, TT:0.6, 99:0.3, AQs, AJs:0.5, KQs:0.5, AQo:0.3';

/** Hero's response to a 3-bet after opening. */
export function vsThreeBetCharts(): VsRaiseCharts {
  return {
    threeBet: cached('vs3b:4b', () => parseRange(notation('vs3b:4b', VS3B_FOUR_BET), '4-bet')),
    call: cached('vs3b:call', () => parseRange(notation('vs3b:call', VS3B_CALL), 'Call 3-bet')),
  };
}

// ── Short-stack push/fold ─────────────────────────────────────────────────
// Nash-flavoured jamming ranges for the sub-15bb spots that show up constantly
// in low-stakes games. Keyed by effective stack in big blinds.

const SHOVE_BY_STACK: Array<{ maxBB: number; byBehind: string[] }> = [
  {
    maxBB: 8,
    byBehind: [
      '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 86s+, 75s+, 64s+, 54s, A2o+, K5o+, Q8o+, J8o+, T8o+, 98o',
      '22+, A2s+, K5s+, Q7s+, J8s+, T8s+, 97s+, 87s, 76s, A2o+, K8o+, Q9o+, J9o+, T9o',
      '22+, A2s+, K7s+, Q9s+, J9s+, T9s, 98s, A5o+, K9o+, QTo+, JTo',
      '22+, A2s+, K9s+, QTs+, JTs, A7o+, KTo+, QJo',
      '22+, A4s+, KTs+, QJs, A9o+, KJo+',
    ],
  },
  {
    maxBB: 12,
    byBehind: [
      '22+, A2s+, K2s+, Q6s+, J7s+, T7s+, 97s+, 86s+, 76s, 65s, A2o+, K7o+, Q9o+, J9o+, T9o',
      '22+, A2s+, K6s+, Q8s+, J8s+, T8s+, 97s+, 87s, A2o+, K9o+, QTo+, JTo',
      '22+, A2s+, K8s+, Q9s+, J9s+, T9s, A7o+, KTo+, QJo',
      '22+, A4s+, KTs+, QJs, A9o+, KJo+',
      '33+, A7s+, A5s, KJs+, ATo+, KQo',
    ],
  },
  {
    maxBB: 15,
    byBehind: [
      '22+, A2s+, K5s+, Q8s+, J8s+, T8s+, 97s+, 87s, A2o+, K9o+, QTo+, JTo',
      '22+, A2s+, K8s+, Q9s+, J9s+, T9s, A5o+, KTo+, QJo',
      '22+, A4s+, K9s+, QTs+, JTs, A8o+, KJo+',
      '33+, A7s+, A5s, KTs+, QJs, ATo+, KQo',
      '55+, A9s+, KJs+, AJo+',
    ],
  },
];

/** Jamming range for a short stack that is first into the pot; null if too deep. */
export function shoveRange(position: Position, seats: number, effectiveBB: number): Range | null {
  const tier = SHOVE_BY_STACK.find((t) => effectiveBB <= t.maxBB);
  if (!tier) return null;
  const behind = position === 'SB' ? 0 : Math.max(0, Math.min(tier.byBehind.length - 1, playersBehind(position, seats) - 2));
  return cached(`shove:${tier.maxBB}:${behind}`, () => parseRange(tier.byBehind[behind], `Jam ${effectiveBB.toFixed(0)}bb`));
}

// ── Villain range estimation (feeds the postflop equity calc) ─────────────

/** A measured read on one player, as `opponents.ts` reports it. */
export interface ObservedVillain {
  /** Hands seen. The number that decides whether the rest is worth anything. */
  hands: number;
  /** Fraction of hands entered voluntarily, or null when the sample is thin. */
  vpip: number | null;
  /** Fraction raised preflop. */
  pfr: number | null;
  /** Fraction of raise-facing spots 3-bet, or null when the sample is thin. */
  threeBet?: number | null;
  /**
   * How often they fold when they face a continuation bet, or null when thin.
   *
   * The first stat here that is not about how WIDE they are. Everything above
   * resizes villain's range, and resizing the range is measurably close to
   * useless against this pool: the fitted population's VPIP runs 16.7% at the
   * first quartile and 35.7% at the third, and the chart already sits in the
   * middle of that, so a read moves the width by a few points and the decision
   * not at all. Measured on the 2026-09-13 exports, reads changed 7 of 331
   * decisions and 0 of 252 preflop ones.
   *
   * The exploitable variance is in how they RESPOND, and it is not small:
   * fold-to-c-bet runs 37.5% at the first quartile and 62.5% at the third — a
   * 25-point spread that decides directly whether a bluff is free money or a
   * donation. That number was being collected and thrown away, because nothing
   * downstream of `ObservedVillain` could see it.
   */
  foldToCbet?: number | null;
  /**
   * How often they reach showdown once they have seen a flop, or null when thin.
   *
   * The other half: fold-to-c-bet says how much to bluff, this says how thin to
   * value bet. A player who takes 30% of their flops to showdown pays off a
   * thinner value range than one who takes 18%, and the pool's quartiles are
   * 18.3% and 29.8%.
   */
  wtsd?: number | null;
}

/**
 * Below this many hands a measured frequency is noise wearing a percentage
 * sign, and the chart is the better guess. Above it the read takes over
 * gradually rather than at a step, so one hand either side of the threshold
 * cannot swing a range from 15 per cent to 60.
 */
export const READ_MIN_HANDS = 20;
export const READ_FULL_HANDS = 60;

/**
 * How far to trust a read over the chart: 0 at the minimum sample, 1 once it is
 * solid. Deliberately linear — there is no evidence for a fancier curve, and an
 * honest ramp is easier to reason about when a range looks wrong.
 */
export function readWeight(hands: number): number {
  if (hands < READ_MIN_HANDS) return 0;
  if (hands >= READ_FULL_HANDS) return 1;
  return (hands - READ_MIN_HANDS) / (READ_FULL_HANDS - READ_MIN_HANDS);
}

export interface VillainRangeInput {
  /** Villain's seat, when we know it. */
  position?: Position | null;
  seats: number;
  /** Did they take the preflop initiative? */
  wasPreflopAggressor: boolean;
  /** Did they call a raise rather than make one? */
  calledPreflop: boolean;
  /**
   * The raise they called was a 3-bet. Callers of 3-bets hold a twentieth of
   * the deck, not the quarter an ordinary caller does, and modelling one as
   * the other inflates hero's equity on every street of a 3-bet pot.
   */
  calledThreeBet?: boolean;
  /** Villain's aggression on the current street: 0 = passive, 1 = bet, 2 = raised. */
  streetAggression: number;
  /** Bet size as a fraction of the pot, when they bet. */
  betToPot: number;
  /**
   * Preflop only: villain's raise as a multiple of the pot it was made into.
   *
   * The number the preflop range model has never had, and the reason
   * stack-offs survived every fold-model fix: a 37bb limp-raise and a 2.5bb
   * open were both priced as “the opening range”. Nobody's opening range
   * makes it seven times the pot. 0 (or absent) leaves the range untouched,
   * so postflop callers that cannot know it are unaffected.
   */
  raiseToPot?: number;
  /** 1 = open raise, 2 = 3-bet, 3+ = 4-bet and beyond. Defaults to 1. */
  raiseNumber?: number;
  street: 'preflop' | 'flop' | 'turn' | 'river';
  /**
   * Return the range they arrive on this street with, before this street's
   * betting narrows it.
   *
   * Used by the caller that intends to do its own, board-aware narrowing —
   * applying both would tighten the range twice for the same bet.
   */
  ignoreStreetAction?: boolean;
  /**
   * Whether the opponent has acted on this street. With no bet live and this
   * explicitly false, the river's "they checked, so no AA/KK" subtraction is
   * skipped: hero is first to act and villain has said nothing yet. Absent
   * keeps the subtraction, as every caller before 2026-09-28 got.
   */
  villainChecked?: boolean;
  /**
   * What this particular player has actually been doing, when enough of them
   * has been seen to mean anything.
   *
   * Everything above this line describes how somebody in that seat *ought* to
   * play. That is the right starting guess and the wrong finishing one: the
   * charts assume an opponent who folds the hands they should fold, and the two
   * mistakes that decide a low-stakes game are playing far too many hands and
   * never folding once money is in. Recorded play at this app's own tables has
   * had a player entering 78 per cent of pots sitting next to two entering 7,
   * and giving both of them a button-opening range models neither.
   */
  observed?: ObservedVillain | null;
}

const CONTINUE_TIGHT = 'TT+, AQs+, AKo';
const CONTINUE_MEDIUM = '77+, ATs+, KTs+, QTs+, JTs, T9s, AJo+, KQo';
const CONTINUE_WIDE =
  '22+, A2s+, K7s+, Q8s+, J8s+, T8s+, 97s+, 86s+, 76s, 65s, A8o+, KTo+, QTo+, JTo';
/**
 * What a call of a 3-bet arrives with: strong pairs and big broadway, a few
 * slowplayed monsters, and very little else. About 5% of hands — the range
 * that flat-called 30 big blinds is not the range that flat-called two and a
 * half.
 */
const THREE_BET_CALLER =
  'AA:0.15, KK:0.2, QQ:0.4, JJ, TT, 99:0.6, 88:0.4, AQs, AJs, ATs:0.4, KQs:0.6, QJs:0.3, JTs:0.3, AQo:0.5, AKo:0.2';

/**
 * What a seat that *raised* holds.
 *
 * Everywhere but the big blind that is the opening range. The big blind never
 * opens — the pot is never folded to it — so `openRange('BB')` is deliberately
 * empty, and reaching for it here handed the equity solver a range with nothing
 * in it. A raise out of the big blind is a 3-bet, so that is the chart it gets.
 */
function raiserRange(position: Position, seats: number): Range {
  if (position === 'BB') {
    return cached('villain:bb-raise', () =>
      unionRange(parseRange(THREE_BET_VALUE_BB), parseRange(THREE_BET_BLUFF_BB), 'BB raise'),
    );
  }
  return openRange(position, seats);
}

/**
 * What a seat that *called* a raise holds.
 *
 * The blinds are the common case and the one that was wrong: a big blind that
 * called did not open the pot, so subtracting 3-bets from an opening range it
 * never had produced an empty range — and an empty range falls through the
 * equity solver as "any two cards", which is the widest possible read and the
 * one that talks you into every call. They defend, so they get a defending
 * range.
 */
function callerRange(position: Position | null | undefined, seats: number): Range {
  if (position === 'BB') return cached('villain:bb-call', () => parseRange(CALL_BB, 'BB defend'));
  if (position === 'SB') return cached('villain:sb-call', () => parseRange(CALL_SB, 'SB flat'));
  // A caller in a seat that could have opened has the opening range minus the
  // hands they would have 3-bet instead.
  const opener = position ? openRange(position, seats) : parseRange(CONTINUE_WIDE);
  return subtractRange(opener, parseRange(THREE_BET_VALUE_IP), 'Caller');
}

/**
 * A defensible guess at what villain holds, used as the opponent range for the
 * equity solve. Deliberately conservative: assuming a villain is wider than
 * they are inflates hero equity and turns a fold into a call, which is the
 * expensive direction to be wrong in.
 */
export function estimateVillainRange(input: VillainRangeInput): Range {
  const { position, seats, wasPreflopAggressor, calledPreflop, streetAggression, betToPot, street } = input;

  let base: Range;
  if (position && wasPreflopAggressor) {
    base = raiserRange(position, seats);
  } else if (calledPreflop && input.calledThreeBet) {
    base = cached('villain:3b-call', () => parseRange(THREE_BET_CALLER, 'Called a 3-bet'));
  } else if (calledPreflop) {
    base = callerRange(position, seats);
  } else {
    base = parseRange(CONTINUE_WIDE, 'Unknown');
  }

  // Replace the chart's assumption with what this player actually does, to the
  // extent the sample supports it.
  //
  // The frequency used has to match the action taken, which is the whole trick.
  // Somebody who raises 30 per cent of hands and enters 60 is holding a very
  // different range when they raise than when they limp, and using VPIP for
  // both would put their calling hands into their raising range and read every
  // raise as far weaker than it is. So a raise is sized by PFR and a call by
  // the gap between the two — the hands they play but do not raise.
  const observed = input.observed;
  // Set when the width below came from this player's *measured* 3-bet
  // frequency. The absolute 3-bet cap further down is a statement about the
  // pool, not about a player we have actually counted — see its comment.
  let measuredThreeBetWidth: number | null = null;
  // A read never overrides a 3-bet call: VPIP measures how often they play
  // ordinary pots, and no read makes a 30bb flat out of a 60% VPIP wide.
  if (observed && observed.hands >= READ_MIN_HANDS && !input.calledThreeBet) {
    const weight = readWeight(observed.hands);
    const vpip = observed.vpip;
    const pfr = observed.pfr;
    let measured: number | null = null;
    let what = '';

    if (wasPreflopAggressor && (input.raiseNumber ?? 1) >= 2 && observed.threeBet != null && observed.threeBet > 0) {
      // A 3-bettor's width is their 3-bet frequency. PFR would blend in every
      // ordinary open they ever made — a 13% PFR player with a 3% 3-bet is
      // more than four times tighter here than the old blend believed, and
      // this pool's measured 3-bet is 3.35% against a PFR near 14. Wired now,
      // while reads are still off, so flipping them on later does not flip
      // this bug on with them.
      measured = observed.threeBet;
      what = '3-bets';
    } else if (wasPreflopAggressor && pfr !== null && pfr > 0) {
      measured = pfr;
      what = 'raises';
    } else if (calledPreflop && vpip !== null && pfr !== null) {
      const calling = Math.max(0.01, vpip - pfr);
      measured = calling;
      what = 'limps and calls';
    } else if (vpip !== null && vpip > 0) {
      measured = vpip;
      what = 'plays';
    }

    if (measured !== null) {
      // Blend the widths rather than the ranges. Two ranges built from an
      // ordering are nested, so mixing their widths and rebuilding gives the
      // same answer as mixing the ranges themselves and costs one pass instead
      // of a union over 169 classes.
      const chartWidth = rangePercent(base);
      const width = chartWidth + (measured - chartWidth) * weight;
      const ordering = orderingFor(Math.max(1, seats - 1));
      base = topFraction(
        Math.min(0.95, Math.max(0.02, width)),
        ordering,
        `${(measured * 100).toFixed(0)}% ${what} (${observed.hands} hands)`,
      );
      if (what === '3-bets') measuredThreeBetWidth = rangePercent(base);
    }
  }

  // Last line of defence. An empty range is not a read, it is the absence of
  // one, and every consumer downstream treats it as "any two cards" — the
  // widest read available and the one that argues for calling everything.
  if (base.weights.size === 0) base = parseRange(CONTINUE_WIDE, 'Unknown');

  // ── Raise size narrows the preflop range ───────────────────────────────────
  //
  // Applied after the read blend, so a measured width is narrowed the same way
  // a chart width is. The anchors are deliberately loose at the bottom — an
  // ordinary open or 3-bet (about 0.6–1.2× pot) is untouched, and the
  // multiplier only bites where the recorded catastrophes live: the limp-raise
  // to seven times the pot that was priced as a 27% opening range and paid off
  // with 54s. A 3-bet or later is additionally capped at 4% absolute width —
  // the 1,020 measured profiles 3-bet 2.5% hand-weighted (median 2.1%), so 4%
  // sits around their 75th percentile and no *unknown* seat should read wider.
  //
  // But the cap runs after the read blend, and a flat cap there overrides the
  // one thing that is not a guess. The measured spread is real — p90 is 6.8%
  // and p99 12.6% — so a player actually counted at 12% was being folded to as
  // though they held the top 4%, which is the read saying one thing and the
  // clamp doing another. A counted player gets their own width; everybody else
  // still gets the pool's.
  if (street === 'preflop' && wasPreflopAggressor && (input.raiseToPot ?? 0) > 0) {
    const rtp = input.raiseToPot as number;
    const m =
      rtp <= 1.3
        ? 1
        : rtp <= 2
          ? 1 - ((rtp - 1.3) / 0.7) * 0.45
          : rtp <= 3
            ? 0.55 - (rtp - 2) * 0.3
            : Math.max(0.12, 0.25 - (rtp - 3) * 0.05);
    let width = rangePercent(base) * m;
    if ((input.raiseNumber ?? 1) >= 2) width = Math.min(width, measuredThreeBetWidth ?? 0.04);
    if (width < rangePercent(base) - 1e-9) {
      const ordering = orderingFor(Math.max(1, seats - 1));
      const label = `${base.label}, sized ×${rtp.toFixed(1)} pot`;
      // Intersect keeps the chart's shape; the plain top-fraction is only the
      // fallback for a base too small to survive the cut.
      const cut = intersectRange(base, topFraction(Math.max(0.005, width), ordering), label);
      base = rangePercent(cut) >= 0.004 ? cut : topFraction(Math.max(0.02, width), ordering, label);
    }
  }

  if (street === 'preflop' || input.ignoreStreetAction) return base;

  // Postflop aggression narrows the range. Bet sizing narrows it further: a
  // pot-sized turn barrel is a much stronger signal than a third-pot stab.
  //
  // Narrows — it does not *replace*. These used to swap the arrival range for
  // a fixed chart, which cut both ways and both ways were wrong: a capped
  // caller who check-raised was assigned TT+/AQs+ — hands their preflop line
  // already denied them, making their raise look far stronger than their range
  // allows — and a tight opener who bet small was handed the full wide chart,
  // making the bet look weaker than the range behind it. The fixed charts stay
  // as the *shape* of the narrowing; the intersection keeps it inside what
  // they arrived with, and when the two barely overlap, the strongest slice of
  // the range they do have is the honest read.
  const narrow = (target: Range, label: string): Range => {
    const both = intersectRange(base, target, label);
    if (rangePercent(both) >= 0.015) return both;
    const ordering = orderingFor(Math.max(1, seats - 1));
    for (const frac of [0.05, 0.1, 0.2, 0.35, 0.5, 0.75]) {
      const cut = intersectRange(base, topFraction(frac, ordering), label);
      if (rangePercent(cut) >= 0.015) return cut;
    }
    return base;
  };
  if (streetAggression >= 2) {
    return narrow(unionRange(parseRange(CONTINUE_TIGHT), parseRange('A5s-A2s:0.3')), 'Raised');
  }
  if (streetAggression === 1) {
    if (betToPot >= 0.85) return narrow(parseRange(CONTINUE_TIGHT), 'Large bet');
    if (betToPot >= 0.5) return narrow(parseRange(CONTINUE_MEDIUM), 'Half-pot+ bet');
    return narrow(parseRange(CONTINUE_WIDE), 'Small bet');
  }
  // Checked to us — they still hold their whole continuing range, minus the
  // very top of it on later streets where they would nearly always bet.
  //
  // Only when they actually checked. Hero first to act on the river sees no
  // bet either, and the subtraction was applied there too, labelled "Checked
  // river" on a decision made before villain had done anything.
  if (street === 'river' && input.villainChecked !== false) return subtractRange(base, parseRange('AA, KK'), 'Checked river');
  return base;
}
