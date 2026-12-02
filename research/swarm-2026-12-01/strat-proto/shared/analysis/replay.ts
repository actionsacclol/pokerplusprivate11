/**
 * Recorded decisions, put back through the engine under other strategies.
 *
 * Every autopilot decision is written down with the whole spot that produced
 * it, which makes a session a regression corpus: the same hands can be solved
 * again under a candidate profile to see exactly which decisions move. That is
 * the fastest honest answer to "what would my strategy have done differently
 * on my own hands" — and the limit is stated plainly in the report: it says how
 * the actions differ, never whether the different action would have won,
 * because the recording holds the decision and not the rest of the hand.
 *
 * Pure. Lives in shared/ so the MCP `replay` tool can run it on a worker
 * thread and a test can run it on three synthetic records.
 */

import { parseCards } from '../poker/cards';
import { applyProfileCharts, type Position } from '../poker/charts';
import { decide, type RiskStyle, type Spot, type StrategyTuning } from '../poker/decision';

/** One `decision` record from session.jsonl, as loosely as it is stored. */
export interface RecordedDecision {
  session?: string;
  seq?: number;
  at?: number;
  handId?: number;
  street: string;
  hero: string[];
  board?: string[];
  potBB?: number;
  toCallBB?: number;
  stackBB?: number;
  effectiveBB?: number;
  position?: string;
  seats?: number;
  villains?: number;
  villainPosition?: string | null;
  villainWasAggressor?: boolean;
  villainCalledPreflop?: boolean;
  villainAggression?: number;
  facingPreflopRaise?: boolean;
  facingThreeBet?: boolean;
  heroWasAggressor?: boolean | null;
  committedBB?: number;
  readConfidence?: number;
  startEffBB?: number | null;
  preflopRaises?: number | null;
  streetRaises?: number | null;
  villainActed?: boolean | null;
  action: string;
  sizeBB?: number;
  equity?: number;
  handLabel?: string;
}

export interface ReplayCandidate {
  id: string;
  tuning: StrategyTuning;
  /** Range overrides, laid over the shipped charts for this candidate's solves. */
  charts?: Record<string, string> | null;
  style?: RiskStyle;
}

export interface ReplayOptions {
  /** Equity samples per solve. 4,000 is within a point of the app's 15,000 and four times faster. */
  iterations?: number;
  seedBase?: number;
  /** How many disagreeing spots to list in full. */
  maxFlips?: number;
}

export interface ReplayCandidateReport {
  id: string;
  solved: number;
  errors: number;
  actions: Record<string, number>;
  foldShare: number;
  aggressiveShare: number;
  differsFromRecorded: number;
  differsByStreet: Record<string, { total: number; changed: number }>;
}

export interface ReplayFlip {
  session?: string;
  handId?: number;
  street: string;
  hero: string[];
  board: string[];
  potBB: number;
  toCallBB: number;
  villains: number;
  position: string;
  recorded: { action: string; sizeBB: number };
  candidates: Record<string, { action: string; sizeBB: number; equity: number; requiredEquity: number; reason: string }>;
}

export interface ReplayReport {
  decisions: number;
  iterations: number;
  candidates: ReplayCandidateReport[];
  /** Spots where the candidates disagreed with each other. */
  disagreements: number;
  flips: ReplayFlip[];
  reading: string;
}

const STREETS = ['preflop', 'flop', 'turn', 'river'];

/** Rebuild the engine's spot from a recording, exactly where it was written down and stated where it is not. */
export function spotFromRecord(d: RecordedDecision, c: ReplayCandidate, seed: number): Spot {
  const board = parseCards((d.board ?? []).join(' '));
  const toCall = d.toCallBB ?? 0;
  return {
    hero: parseCards(d.hero.join(' ')),
    board,
    potBB: d.potBB ?? 0,
    toCallBB: toCall,
    heroStackBB: d.stackBB ?? 100,
    effectiveStackBB: d.effectiveBB ?? d.stackBB ?? 100,
    position: (d.position ?? 'BTN') as Position,
    seats: d.seats ?? 6,
    villains: Math.max(1, d.villains ?? 1),
    villainPosition: (d.villainPosition ?? null) as Position | null,
    villainWasAggressor: d.villainWasAggressor ?? d.heroWasAggressor === false,
    villainCalledPreflop: d.villainCalledPreflop ?? false,
    villainAggression: d.villainAggression ?? (toCall > 0 ? 1 : 0),
    // The engine's own threshold: every seat but the big blind still has the
    // blind to call in an unopened pot, so `> 0` would call every open a raise.
    facingPreflopRaise: d.facingPreflopRaise ?? (toCall > 1.05 && board.length === 0),
    facingThreeBet: Boolean(d.facingThreeBet),
    heroWasAggressor: d.heroWasAggressor ?? undefined,
    committedBB: d.committedBB ?? 0,
    startEffectiveBB: typeof d.startEffBB === 'number' ? d.startEffBB : undefined,
    preflopRaises: typeof d.preflopRaises === 'number' ? d.preflopRaises : undefined,
    streetRaises: typeof d.streetRaises === 'number' ? d.streetRaises : undefined,
    villainActedThisStreet: typeof d.villainActed === 'boolean' ? d.villainActed : undefined,
    style: c.style ?? 'aggressive',
    tuning: c.tuning,
    readConfidence: d.readConfidence ?? 1,
    simIterations: 4000,
    seed,
  };
}

export function replayDecisions(decisions: RecordedDecision[], candidates: ReplayCandidate[], opts: ReplayOptions = {}): ReplayReport {
  const iterations = Math.max(1000, Math.min(15000, opts.iterations ?? 4000));
  const seedBase = opts.seedBase ?? 1000;
  const maxFlips = opts.maxFlips ?? 20;
  const reports = new Map<string, ReplayCandidateReport>();
  for (const c of candidates) {
    reports.set(c.id, {
      id: c.id,
      solved: 0,
      errors: 0,
      actions: {},
      foldShare: 0,
      aggressiveShare: 0,
      differsFromRecorded: 0,
      differsByStreet: Object.fromEntries(STREETS.map((s) => [s, { total: 0, changed: 0 }])),
    });
  }
  const flips: ReplayFlip[] = [];
  let disagreements = 0;

  decisions.forEach((d, i) => {
    if (!Array.isArray(d.hero) || d.hero.length !== 2) return;
    // One seed per spot, shared by every candidate: a difference is strategy,
    // not two draws of the same Monte Carlo.
    const seed = seedBase + i;
    const outcomes: Record<string, { action: string; sizeBB: number; equity: number; requiredEquity: number; reason: string }> = {};
    for (const c of candidates) {
      const r = reports.get(c.id)!;
      try {
        applyProfileCharts(c.charts ?? null);
        const spot = spotFromRecord(d, c, seed);
        spot.simIterations = iterations;
        const out = decide(spot);
        r.solved++;
        r.actions[out.action] = (r.actions[out.action] ?? 0) + 1;
        const street = STREETS.includes(d.street) ? d.street : 'preflop';
        r.differsByStreet[street].total++;
        if (out.action !== d.action) {
          r.differsFromRecorded++;
          r.differsByStreet[street].changed++;
        }
        outcomes[c.id] = { action: out.action, sizeBB: out.sizeBB, equity: out.equity, requiredEquity: out.requiredEquity, reason: out.reasons[0] ?? '' };
      } catch {
        r.errors++;
      }
    }
    const distinct = new Set(Object.values(outcomes).map((o) => o.action));
    if (distinct.size > 1) {
      disagreements++;
      if (flips.length < maxFlips) {
        flips.push({
          session: d.session,
          handId: d.handId,
          street: d.street,
          hero: d.hero,
          board: d.board ?? [],
          potBB: d.potBB ?? 0,
          toCallBB: d.toCallBB ?? 0,
          villains: d.villains ?? 1,
          position: d.position ?? '?',
          recorded: { action: d.action, sizeBB: d.sizeBB ?? 0 },
          candidates: outcomes,
        });
      }
    }
  });
  applyProfileCharts(null);

  for (const r of reports.values()) {
    const total = r.solved || 1;
    r.foldShare = round3((r.actions.FOLD ?? 0) / total);
    r.aggressiveShare = round3(((r.actions.BET ?? 0) + (r.actions.RAISE ?? 0) + (r.actions['ALL-IN'] ?? 0)) / total);
  }

  return {
    decisions: decisions.length,
    iterations,
    candidates: [...reports.values()],
    disagreements,
    flips,
    reading:
      'How differently each profile would have acted on these recorded spots — not which one wins. The recording holds the decision, not the result, and nothing here models opponents reacting to a different line. Candidates share one seed per spot, so a difference is strategy rather than sampling noise.',
  };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
