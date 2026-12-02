// The hero seat: the shipping engine, fed exactly what the live app feeds it.
//
// `buildSpot` in electron/system/autopilot.ts derives a Spot from the table
// read; this derives the same Spot from the simulated hand, field for field —
// the aggressor's position, the barrel count, whether the villain called a
// 3-bet, the voluntary commitment. Anything that drifts between the two makes
// the simulator test a different bot than the one that plays, so the mapping
// is kept literal rather than clever, and the recorder-side conventions
// (`committedBB` excludes the blind, `facingPreflopRaise` is a 1.05bb bar
// everywhere but the big blind) are reproduced on purpose.

import type { BluffSettings } from '../poker/bluff';
import type { RakeRule } from '../poker/rake';
import { applyProfileCharts, type Position } from '../poker/charts';
import { decide, streetOf, type Decision, type RiskStyle, type Spot, type StrategyTuning, type Street } from '../poker/decision';
import { hashSeed } from './rng';
import { toCallOf, type Actor, type Hand, type SimAction } from './table';

export interface HeroConfig {
  label?: string;
  style: RiskStyle;
  tuning?: StrategyTuning;
  bluff?: BluffSettings;
  /** Equity samples per decision. The app runs 15,000; 3,000 is within a point and five times faster. */
  simIterations?: number;
  /**
   * The rake the hero prices against. Should match the rake the table charges;
   * `simulate` keeps the two in step.
   */
  rake?: RakeRule;
  /** Let the open range see the measured field behind it (default on). False = the pre-2.6.0 engine. */
  behindRead?: boolean;
  /**
   * What hero has been able to measure about each seat, by seat name.
   *
   * The simulator hard-coded `villainObserved: null`, which meant it could not
   * evaluate an opponent read at all — and the `exploit` knob is nothing but an
   * opponent read, so the one profile built around it was unmeasurable. Passing
   * the table's own profiles back in closes that.
   *
   * Deliberately noiseless, and that is the caveat to carry: the read here
   * converges on villain's true frequency instead of on a sample of it, so this
   * measures the value of a PERFECT read of a given size. The existing sample
   * ramp (nothing under 20 hands, full trust at 60) and the ±20-point clamp in
   * `modelResponse` keep that from being a fantasy, but a field result should
   * be expected to come in under a simulated one.
   */
  reads?: Map<string, { hands: number; vpip: number | null; pfr: number | null; foldToCbet: number | null }> | null;
  /**
   * This hero's own preflop ranges, laid over the shipped charts for its
   * decisions only. The overlay is global engine state, so the actor applies
   * it before every solve; with two heroes on paired deals that switches once
   * per hand. Absent means the shipped charts (the simulator never sees the
   * served pack).
   */
  charts?: Record<string, string> | null;
}

/** One hero decision, with what the engine saw and said. */
export interface HeroDecisionLog {
  hand: number;
  street: Street;
  action: Decision['action'];
  sizeBB: number;
  potBB: number;
  toCallBB: number;
  stackBB: number;
  equity: number;
  villains: number;
  position: Position;
  heroWasAggressor: boolean;
  facingPreflopRaise: boolean;
  facingThreeBet: boolean;
  committedBB: number;
  model: Decision['model'];
  reason: string;
}

export interface HeroActor {
  actor: Actor;
  /** Call before each hand: resets the per-hand trail and seeds the decisions. */
  begin(handNo: number): void;
  /** The decisions made in the current hand. */
  trail: HeroDecisionLog[];
}

const EPS = 1e-9;

function toSimAction(d: Decision, toCall: number): SimAction {
  switch (d.action) {
    case 'FOLD':
      return { kind: toCall > EPS ? 'FOLD' : 'CHECK' };
    case 'CHECK':
      return { kind: toCall > EPS ? 'FOLD' : 'CHECK' };
    case 'CALL':
      return { kind: 'CALL' };
    case 'BET':
      return { kind: 'BET', to: d.sizeBB };
    case 'RAISE':
      // The engine's raise size is the street total ("raise to").
      return { kind: 'RAISE', to: d.sizeBB };
    case 'ALL-IN':
      return { kind: 'ALL-IN' };
    default:
      return { kind: toCall > EPS ? 'FOLD' : 'CHECK' };
  }
}

/** Build the engine's Spot for `seat` from the hand, the way the app builds it from a read. */
export function spotFor(hand: Hand, seatIdx: number, cfg: HeroConfig, seed: number): Spot {
  const me = hand.seats[seatIdx];
  const street = streetOf(hand.board);
  const toCall = toCallOf(hand, seatIdx);
  const villains = hand.seats.filter((s) => s.idx !== seatIdx && !s.folded);
  const villainStacks = villains.map((v) => v.stack).filter((v) => v > 0);
  const effectiveStackBB = villainStacks.length ? Math.min(me.stack, Math.max(...villainStacks)) : me.stack;

  const heroLog = hand.log.filter((l) => l.seat === seatIdx);
  const heroPreflopRaises = heroLog.filter((l) => l.street === 'preflop' && (l.kind === 'RAISE' || l.kind === 'BET'));
  const heroRaisedPreflop = heroPreflopRaises.length > 0;
  const heroThreeBetPreflop = heroPreflopRaises.some((l) => l.currentBetBefore > 1 + EPS);
  let heroBetStreet: Street | null = null;
  for (const l of heroLog) if (l.street !== 'preflop' && (l.kind === 'BET' || l.kind === 'RAISE')) heroBetStreet = l.street;
  const villainBetStreets = new Set<Street>();
  for (const l of heroLog) if (l.street !== 'preflop' && l.toCall > EPS) villainBetStreets.add(l.street);
  if (street !== 'preflop' && toCall > EPS) villainBetStreets.add(street);

  const byBet = [...villains].sort((a, b) => b.street - a.street);
  const aggressor = toCall > EPS && byBet[0] && byBet[0].street > EPS ? byBet[0] : null;
  const focus = aggressor ?? (villains.length === 1 ? villains[0] : null);
  const villainPosition = focus?.position ?? null;

  const heroBet = me.street;
  const heroCommitted = street === 'preflop' ? heroBet > 1.05 : heroBet > EPS;
  const raisedOnHero = heroCommitted && toCall > EPS;
  const preflopAggressorIsVillain = hand.preflopAggressor !== null && hand.preflopAggressor !== seatIdx;

  return {
    hero: me.hole,
    board: hand.board,
    potBB: hand.pot,
    toCallBB: toCall,
    heroStackBB: me.stack,
    effectiveStackBB,
    position: me.position,
    seats: hand.dealtIn,
    villains: Math.max(1, villains.length),
    villainPosition,
    villainWasAggressor: street === 'preflop' ? toCall > EPS : preflopAggressorIsVillain,
    villainCalledPreflop: street !== 'preflop' && (toCall <= EPS || heroRaisedPreflop),
    villainAggression: toCall > EPS ? (raisedOnHero ? 2 : 1) : 0,
    villainBarrels: villainBetStreets.size,
    villainObserved: (() => {
      const r = focus ? cfg.reads?.get(focus.name) : null;
      if (!r) return null;
      return { hands: r.hands, vpip: r.vpip, pfr: r.pfr, threeBet: null, foldToCbet: r.foldToCbet, wtsd: null };
    })(),
    // The field still to act, as the sim's own book has measured it — the
    // same map `villainObserved` reads from, so the hero learns the table at
    // the same rate the app would. `behindRead: false` on the config is the
    // A/B switch: the old engine, for measuring this against.
    behindRead: (() => {
      if (cfg.behindRead === false || street !== 'preflop' || toCall > 1.05) return null;
      const xs = hand.seats
        .filter((s, k) => k !== seatIdx && !s.folded && s.actedAtRaise < 0)
        .map((s) => cfg.reads?.get(s.name))
        .filter((r): r is NonNullable<typeof r> => !!r && r.hands >= 40 && r.vpip !== null);
      if (xs.length < 2) return null;
      return { players: xs.length, vpip: xs.reduce((a, r) => a + (r.vpip as number), 0) / xs.length };
    })(),
    villainCalledThreeBet: street !== 'preflop' && heroThreeBetPreflop && heroRaisedPreflop,
    facingPreflopRaise: street === 'preflop' && (me.position === 'BB' ? toCall > 0.01 : toCall > 1.05),
    facingThreeBet: street === 'preflop' && raisedOnHero,
    heroWasAggressor: heroRaisedPreflop,
    heroBetPriorStreet: street === 'turn' ? heroBetStreet === 'flop' : street === 'river' ? heroBetStreet === 'turn' : false,
    committedBB: Math.max(0, me.total - me.blind),
    style: cfg.style,
    tuning: cfg.tuning,
    bluff: cfg.bluff,
    // The hero prices against the same house the simulated table actually
    // charges. Mismatching these is worse than having neither: a rake-free
    // hero at a raked table overvalues every pot it calls to win, and a raked
    // hero at a free table measures its own correctness as a loss.
    rake: cfg.rake,
    heroPriorBets: (() => {
      if (street === 'preflop' || street === 'flop') return undefined;
      const out: Array<{ boardLen: number; betToPot: number }> = [];
      for (const st of ['flop', 'turn'] as const) {
        if (st === street) break;
        let last: (typeof heroLog)[number] | null = null;
        for (const l of heroLog) if (l.street === st && (l.kind === 'BET' || l.kind === 'RAISE')) last = l;
        if (!last) continue;
        // A bet is its size over the pot it went into; a raise is the increment
        // villain was asked for over the pot once hero has matched the bet.
        const inc = Math.max(0, last.amount - last.toCall);
        const base = Math.max(0.01, last.pot + last.toCall);
        out.push({ boardLen: st === 'flop' ? 3 : 4, betToPot: inc / base });
      }
      return out.length ? out : undefined;
    })(),
    readConfidence: 1,
    simIterations: cfg.simIterations ?? 3000,
    seed,
  };
}

export function makeHeroActor(cfg: HeroConfig, runSeed: number): HeroActor {
  let handNo = 0;
  let decisionNo = 0;
  const trail: HeroDecisionLog[] = [];
  const actor: Actor = (hand, seatIdx) => {
    const seed = hashSeed(runSeed, handNo, decisionNo++, 0x5e0);
    applyProfileCharts(cfg.charts ?? null);
    const spot = spotFor(hand, seatIdx, cfg, seed);
    const d = decide(spot);
    trail.push({
      hand: handNo,
      street: spot.board.length ? streetOf(spot.board) : 'preflop',
      action: d.action,
      sizeBB: d.sizeBB,
      potBB: spot.potBB,
      toCallBB: spot.toCallBB,
      stackBB: spot.heroStackBB,
      equity: d.equity,
      villains: spot.villains,
      position: spot.position,
      heroWasAggressor: spot.heroWasAggressor === true,
      facingPreflopRaise: spot.facingPreflopRaise,
      facingThreeBet: spot.facingThreeBet,
      committedBB: spot.committedBB ?? 0,
      model: d.model,
      reason: d.reasons[0] ?? '',
    });
    return toSimAction(d, spot.toCallBB);
  };
  return {
    actor,
    trail,
    begin(n: number): void {
      handNo = n;
      decisionNo = 0;
      trail.length = 0;
    },
  };
}
