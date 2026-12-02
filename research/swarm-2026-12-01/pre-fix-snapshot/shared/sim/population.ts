// The opponents the simulator seats: real players, as the fleet measured them.
//
// A simulator is exactly as honest as its opponents. Rather than invent
// archetypes, the population is the fleet's own opponent statistics — one
// profile per (stake, player) with 40+ hands recorded — and a simulated table
// is filled by sampling from that list for the stake being played. A
// 0.01/0.02 table therefore limps and calls the way the measured 0.01/0.02
// pool does (31% VPIP, 13.5% PFR, 52% fold to a c-bet), and a 0.1/0.2 table
// does not, because the numbers came from those tables.
//
// Frequencies the recorder could not support on a thin sample are null in
// the data and are imputed here from the stake's mean, so every seated villain
// has a complete profile. See `population.data.ts` for the generated list.

import { POOL_PROFILES } from './population.data';
import type { Rng } from './rng';

export interface PoolProfile {
  stake: string;
  hands: number;
  /** Voluntarily put money in preflop. */
  vpip: number | null;
  /** Raised preflop. */
  pfr: number | null;
  /** 3-bet when facing a raise. */
  threeBet: number | null;
  /** Folded when 3-bet. */
  foldTo3Bet: number | null;
  /** Continuation-bet the flop as the preflop raiser. */
  cbet: number | null;
  /** Folded to a continuation bet. */
  foldToCbet: number | null;
  /** Share of postflop streets seen on which they bet or raised. */
  agg: number | null;
  /** Went to showdown, of flops seen. */
  wtsd: number | null;
  /** Reached the river, of flops seen. */
  river: number | null;
}

/** A seated villain: every frequency filled in. */
export interface VillainProfile {
  name: string;
  stake: string;
  hands: number;
  vpip: number;
  pfr: number;
  threeBet: number;
  foldTo3Bet: number;
  cbet: number;
  foldToCbet: number;
  agg: number;
  wtsd: number;
}

export const STAKES = ['0.01/0.02', '0.05/0.1', '0.1/0.2', '0.25/0.5', '0.5/1'] as const;
export type Stake = (typeof STAKES)[number];

const FIELDS = ['vpip', 'pfr', 'threeBet', 'foldTo3Bet', 'cbet', 'foldToCbet', 'agg', 'wtsd'] as const;
type Field = (typeof FIELDS)[number];

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

function profilesFor(stake: string): PoolProfile[] {
  const exact = POOL_PROFILES.filter((p) => p.stake === stake && p.vpip !== null && p.pfr !== null);
  if (exact.length >= 30) return exact;
  // Thin stake: borrow the neighbour with the most data rather than invent.
  const all = POOL_PROFILES.filter((p) => p.vpip !== null && p.pfr !== null);
  return all.length ? all : exact;
}

/** Mean of each frequency across a stake's profiles, over the players who have it. */
export function stakeMeans(stake: string): Record<Field, number> {
  const ps = profilesFor(stake);
  const out = {} as Record<Field, number>;
  for (const f of FIELDS) {
    const xs = ps.map((p) => p[f]).filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
    // Fallbacks are the pool-wide figures measured across both fleet rounds.
    const fallback: Record<Field, number> = { vpip: 0.27, pfr: 0.13, threeBet: 0.03, foldTo3Bet: 0.25, cbet: 0.38, foldToCbet: 0.48, agg: 0.5, wtsd: 0.25 };
    out[f] = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : fallback[f];
  }
  return out;
}

/** How many measured profiles back a stake. */
export function poolSize(stake: string): number {
  return POOL_PROFILES.filter((p) => p.stake === stake && p.vpip !== null && p.pfr !== null).length;
}

function fill(p: PoolProfile, means: Record<Field, number>, name: string): VillainProfile {
  const get = (f: Field): number => clamp01(typeof p[f] === 'number' && Number.isFinite(p[f] as number) ? (p[f] as number) : means[f]);
  const vpip = get('vpip');
  // A player cannot raise more often than they play; the recorder's two
  // counters can disagree on a thin sample.
  const pfr = Math.min(vpip, get('pfr'));
  return {
    name,
    stake: p.stake,
    hands: p.hands,
    vpip,
    pfr,
    threeBet: get('threeBet'),
    foldTo3Bet: get('foldTo3Bet'),
    cbet: get('cbet'),
    foldToCbet: get('foldToCbet'),
    agg: get('agg'),
    wtsd: get('wtsd'),
  };
}

/**
 * Seat `n` villains at a table of the given stake, sampled with replacement
 * from the measured population. Deterministic in `rng`.
 */
export interface PoolFilter {
  /** Keep only profiles whose VPIP is at least this. */
  vpipMin?: number;
  /** Keep only profiles whose VPIP is below this. */
  vpipMax?: number;
}

/**
 * The stake's profiles, optionally windowed by VPIP.
 *
 * For asking the question the fleet data cannot: does the bot beat a LOOSE
 * table, or only a tight one? Field CIs on that cut are +-130 bb/100, so the
 * sim is the only instrument that can resolve it. Falls back to the whole
 * pool when the window leaves fewer than ten players, because a table sampled
 * from three profiles is a table of clones and says nothing about a pool.
 */
export function filteredProfiles(stake: string, filter?: PoolFilter): PoolProfile[] {
  const ps = profilesFor(stake);
  if (!filter) return ps;
  const lo = filter.vpipMin ?? -Infinity;
  const hi = filter.vpipMax ?? Infinity;
  const kept = ps.filter((p) => (p.vpip as number) >= lo && (p.vpip as number) < hi);
  return kept.length >= 10 ? kept : ps;
}

export function samplePopulation(stake: string, n: number, rng: Rng, filter?: PoolFilter): VillainProfile[] {
  const ps = filteredProfiles(stake, filter);
  const means = stakeMeans(stake);
  const out: VillainProfile[] = [];
  for (let i = 0; i < n; i++) {
    const p = ps[Math.min(ps.length - 1, Math.floor(rng() * ps.length))];
    out.push(fill(p, means, `v${i + 1}`));
  }
  return out;
}

/** A villain built from explicit frequencies — for tests and for "what if they all played like X". */
export function customVillain(name: string, stake: string, f: Partial<Record<Field, number>>): VillainProfile {
  const means = stakeMeans(stake);
  const p: PoolProfile = { stake, hands: 0, vpip: null, pfr: null, threeBet: null, foldTo3Bet: null, cbet: null, foldToCbet: null, agg: null, wtsd: null, river: null };
  for (const k of FIELDS) if (typeof f[k] === 'number') p[k] = f[k] as number;
  return fill(p, means, name);
}

/**
 * How many players are dealt in, drawn per hand the way the fleet actually
 * found its tables: the 2026-09-01 cohort played 7- to 9-handed 45% of the
 * time and short-handed a quarter of it. Six-max is the exception, not the
 * rule, and three-limper pots do not happen at a six-max rate.
 */
export function sampleSeats(rng: Rng): number {
  const u = rng();
  // 2:4% 3:7% 4:12% 5:17% 6:19% 7:20% 8:14% 9:7%
  if (u < 0.04) return 2;
  if (u < 0.11) return 3;
  if (u < 0.23) return 4;
  if (u < 0.4) return 5;
  if (u < 0.59) return 6;
  if (u < 0.79) return 7;
  if (u < 0.93) return 8;
  return 9;
}

/**
 * Stack depths the pool actually sits with, in big blinds, by stake. The
 * micro tables run short — the 2026-09-01 round's median start stack at
 * 0.01/0.02 was 40bb against 65bb at 0.05/0.1 and up — and that depth is
 * part of what makes the pool the pool.
 */
export function sampleStackBB(stake: string, rng: Rng): number {
  const u = rng();
  if (stake === '0.01/0.02') {
    if (u < 0.3) return 15 + rng() * 15; // 15-30
    if (u < 0.75) return 30 + rng() * 40; // 30-70
    return 70 + rng() * 130; // 70-200
  }
  if (u < 0.15) return 20 + rng() * 20;
  if (u < 0.6) return 40 + rng() * 60;
  return 100 + rng() * 100;
}
