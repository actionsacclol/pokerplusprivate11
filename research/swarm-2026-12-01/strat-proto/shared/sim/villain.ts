// A villain that plays like a measured player.
//
// No engine, no ranges, no solver: a villain is its recorded frequencies —
// VPIP, PFR, 3-bet, fold-to-3-bet, c-bet, fold-to-c-bet, aggression — applied
// to a hand-strength ranking preflop and a made-hand bucket postflop. That is
// deliberately crude. A model that reasons would be a second bot, and the
// point of the simulator is to play the shipping bot against the pool it
// actually faces, whose defining property (measured on 80k villain-hands) is
// that it does not reason much: it limps 18% of hands, folds to a c-bet
// about half the time whatever the c-bet was, and calls down with a pair.
//
// Every random choice comes from the hand's own RNG, so the same villain in
// the same spot makes the same choice on a duplicate deal.

import { rankOf } from '../poker/cards';
import { handClass } from '../poker/cards';
import { categoryOf, PAIR, TRIPS, TWO_PAIR } from '../poker/evaluator';
import { SKLANSKY_KARLSON } from '../poker/handOrder';
import { analyseStrength } from '../poker/strength';
import type { VillainProfile } from './population';
import type { Rng } from './rng';
import { toCallOf, type Actor, type Hand, type Seat, type SimAction } from './table';

const EPS = 1e-9;

/**
 * How often a limper calls an isolation raise, as a function of what the raise
 * is to, in big blinds.
 *
 * A logistic fitted through two measured points from the fleet's own villain
 * hands: 81% calling a 3.5bb isolation, 44% calling a 6.5bb one. Those are the
 * conservative readings — see the note at the call site for why the wider
 * measured gradient was not used.
 *
 *     logit(call) = ISO_A - ISO_B * raiseToBB
 *
 * Exported so a test can assert the curve still passes through its anchors: if
 * someone flattens it, every isolation-sizing conclusion drawn from the
 * simulator silently becomes meaningless again, which is the state this
 * replaced.
 */
export const ISO_A = 3.4206;
export const ISO_B = 0.5633;

export function limperCallProbability(raiseToBB: number): number {
  if (!(raiseToBB > 0)) return 0.95;
  return 1 / (1 + Math.exp(-(ISO_A - ISO_B * raiseToBB)));
}

/** Where a hand class sits in the preflop ranking: 0 is aces, 1 is 32 offsuit. */
const RANK_FRACTION = new Map<string, number>();
SKLANSKY_KARLSON.forEach((cls, i) => RANK_FRACTION.set(cls, i / (SKLANSKY_KARLSON.length - 1)));

export function preflopRank(hole: readonly number[]): number {
  return RANK_FRACTION.get(handClass(hole[0], hole[1])) ?? 1;
}

/**
 * Knobs the validation run tunes so the simulated pool reproduces the
 * measured one. Defaults are the pool's own frequencies applied literally;
 * `foldScale` exists because the fleet's realised fold-to-bet against the
 * bot's own bets (40% heads-up on the flop) runs under the pool's headline
 * fold-to-c-bet statistic.
 */
export interface VillainCalibration {
  /** Multiplies every fold probability postflop. */
  foldScale: number;
  /** Multiplies the share of hands that call a preflop raise. */
  callScale: number;
  /** Opening size in big blinds before adding a unit per limper. */
  openSize: number;
}

export const DEFAULT_CALIBRATION: VillainCalibration = { foldScale: 0.92, callScale: 1, openSize: 3.2 };

/** Absolute made-hand strength on 0..1 plus draw flags, for the postflop rules. */
export function postflopStrength(hole: number[], board: number[]): { s: number; strongDraw: boolean; weakDraw: boolean } {
  const st = analyseStrength(hole, board);
  const cat = categoryOf(st.score);
  const strongDraw = st.flushDraw === 'draw' || st.flushDraw === 'nut-draw' || st.straightDraw === 'open-ended';
  const weakDraw = !strongDraw && (st.straightDraw === 'gutshot' || st.flushDraw === 'backdoor' || st.overcards >= 2);
  const boardRanks = board.map(rankOf).sort((a, b) => b - a);
  let s: number;
  if (cat >= TRIPS) s = 1;
  else if (cat === TWO_PAIR) s = 0.85;
  else if (cat === PAIR) {
    const r0 = rankOf(hole[0]);
    const r1 = rankOf(hole[1]);
    if (r0 === r1) {
      s = r0 > boardRanks[0] ? 0.75 : r0 > (boardRanks[1] ?? -1) ? 0.5 : 0.35;
    } else {
      const paired = boardRanks.includes(r0) ? r0 : boardRanks.includes(r1) ? r1 : -1;
      if (paired < 0) s = 0.3; // a paired board and nothing of ours
      else if (paired === boardRanks[0]) s = Math.max(r0, r1) >= 10 ? 0.72 : 0.65;
      else if (paired === boardRanks[1]) s = 0.5;
      else s = 0.35;
    }
  } else s = strongDraw ? 0.45 : weakDraw ? 0.25 : 0.1;
  return { s, strongDraw, weakDraw };
}

/**
 * Recorded frequencies are averages over the tables a player was seen at —
 * mostly six to nine handed. Short-handed, everybody plays looser: a 25% VPIP
 * regular is a 45% VPIP player heads-up, because the same hand strength that
 * folds behind six players opens against one. Without this the simulated
 * pool folded to the big blind on 6.5% of hands against 0.4% measured.
 */
export function tableLooseness(dealtIn: number): number {
  switch (Math.max(2, Math.min(9, dealtIn))) {
    case 2:
      return 2.6;
    case 3:
      return 2.0;
    case 4:
      return 1.55;
    case 5:
      return 1.25;
    case 6:
      return 1;
    case 7:
      return 0.95;
    case 8:
      return 0.9;
    default:
      return 0.88;
  }
}

function preflop(hand: Hand, me: Seat, base: VillainProfile, cal: VillainCalibration, rng: Rng): SimAction {
  const loose = tableLooseness(hand.dealtIn);
  const vpip = Math.min(1, base.vpip * loose);
  const p: VillainProfile = { ...base, vpip, pfr: Math.min(vpip, base.pfr * loose), threeBet: Math.min(0.2, base.threeBet * loose) };
  const r = preflopRank(me.hole);
  const toCall = toCallOf(hand, me.idx);
  const raises = hand.log.filter((l) => l.street === 'preflop' && (l.kind === 'RAISE' || l.kind === 'BET')).length;
  const limpers = hand.log.filter((l) => l.street === 'preflop' && l.kind === 'CALL' && l.currentBetBefore <= 1 + EPS).length;
  const callers = hand.log.filter((l) => l.street === 'preflop' && l.kind === 'CALL' && l.currentBetBefore > 1 + EPS).length;
  const allInFacing = toCall >= me.stack - EPS;

  if (allInFacing && toCall > EPS) {
    // Facing a jam: the pool calls short ones wider and big ones with the top.
    // Measured, the bot wins 58% of its stack-offs; a pool that called jams
    // with the top fifth of hands handed it 82% in the first calibration.
    const odds = toCall / (hand.pot + toCall);
    if (r < 0.05) return { kind: 'CALL' };
    if (toCall <= 15 && r < 0.22) return { kind: 'CALL' };
    if (toCall <= 40 && r < 0.12) return { kind: 'CALL' };
    if (odds < 0.3 && r < 0.3) return { kind: 'CALL' };
    return { kind: 'FOLD' };
  }

  // Short stacks shove. The micro pool sits 15-30bb deep a third of the time
  // and its short stacks open-jam and re-jam wide — 78 of the bot's 186
  // measured stack-offs were preflop, most of them against or with a stack
  // under 30bb.
  const behind = me.stack;
  if (behind <= 15 && raises === 0 && !(me.position === 'BB' && toCall <= EPS) && r < 0.15) return { kind: 'ALL-IN' };
  if (behind <= 18 && raises === 1 && r < 0.1) return { kind: 'ALL-IN' };

  if (raises === 0) {
    // The pool limps. On the 2026-09-01 round, by the time the bot acted in
    // an unopened pot somebody had already limped 63% of the time and two or
    // more had 36% of the time; 61% of the bot's own raises were isolations
    // over limpers. So a villain first in raises with the top of its range
    // and limps with the rest of what it plays, and once a limper is in,
    // over-limping is the default and isolating is what the top does.
    const inBB = me.position === 'BB' && toCall <= EPS;
    const raiseP = Math.min(p.vpip, inBB ? p.pfr * 1.0 : limpers > 0 ? p.pfr * 2.0 : p.pfr * 1.2);
    if (r < raiseP) {
      const to = cal.openSize + limpers * 1 + rng() * 1.5;
      return { kind: 'RAISE', to: Math.round(to * 2) / 2 };
    }
    if (inBB) return { kind: 'CHECK' };
    // Over-limping snowballs: each limper already in makes the next one
    // likelier. The multipliers sit well above 1 on purpose — the pool the
    // bot actually sits with is looser than the regulars whose statistics
    // survive the 40-hand bar (see research/simulator.md), and the hero-side
    // observables (limpers before the bot acts, players on its flops) are
    // what these are fitted to.
    const limpShare = Math.min(0.6, limpers >= 2 ? p.vpip * 1.8 : limpers === 1 ? p.vpip * 1.6 : p.vpip * 1.4);
    if (r < limpShare * cal.callScale) return { kind: 'CALL' };
    return { kind: 'FOLD' };
  }
  if (raises === 1) {
    const openTo = hand.currentBet;
    // Bigger opens thin the callers, but only gently: the fleet's 5-6bb
    // isolation raises at 0.01/0.02 still saw the flop against 2.4 players.
    const sizeFactor = Math.pow(3 / Math.max(3, openTo), 0.3);
    if (r < p.threeBet) {
      const to = openTo * 3 + callers * openTo;
      return { kind: 'RAISE', to: Math.round(to * 2) / 2 };
    }
    // A limper facing the isolation raise, priced.
    //
    // This used to be `rng() < 0.85` — a flat 85% call whatever the raise was,
    // with the `sizeFactor` computed directly above it applied to everyone
    // *except* the limpers. Forcing hero to iso at 3.8, 6.7 and 9.2bb produced
    // a limper fold rate of 21% / 21% / 21%, which made the simulator
    // structurally incapable of evaluating any change to isolation sizing —
    // and isolation sizing is the single biggest strategy candidate the
    // 2026-09-13 swarm produced. A model with no price term cannot be evidence
    // about price.
    //
    // The curve is a logistic in the raise-to size, anchored on the fleet's own
    // measured fold rates. The conservative pair is used deliberately: the
    // wider gradient (19% folding at <=3.5bb against 69% above 5.5bb, n=886)
    // pools bet sizes across spots, while adversarial review put the operative
    // 3.5-to-6.5bb comparison at 19% against 56% on n=25. Anchoring on the
    // smaller effect makes any isolation gain the simulator reports a floor
    // rather than a hopeful number.
    const limped = me.street > EPS && me.street > me.blind + EPS;
    if (limped) {
      const callP = Math.max(0.02, Math.min(0.95, limperCallProbability(openTo) * cal.callScale));
      return rng() < callP ? { kind: 'CALL' } : { kind: 'FOLD' };
    }
    const crowd = 1 + 0.15 * callers;
    const callShare = Math.min(0.6, p.vpip * 1.3 * sizeFactor * crowd * cal.callScale);
    if (r < callShare) return { kind: 'CALL' };
    // The big blind gets a price the others do not.
    if (me.position === 'BB' && toCall <= 3 && r < Math.min(0.7, p.vpip * 1.5 * crowd * cal.callScale)) return { kind: 'CALL' };
    return { kind: 'FOLD' };
  }
  if (raises === 2) {
    if (r < 0.03) {
      const to = hand.currentBet * 2.3;
      return to >= me.stack * 0.5 ? { kind: 'ALL-IN' } : { kind: 'RAISE', to: Math.round(to) };
    }
    if (r < 0.06) return { kind: 'CALL' };
    if (rng() < p.foldTo3Bet) return { kind: 'FOLD' };
    if (toCall <= me.stack * 0.6 && r < 0.4) return { kind: 'CALL' };
    return { kind: 'FOLD' };
  }
  // Four-bet and beyond: premiums only.
  if (r < 0.015) return { kind: 'ALL-IN' };
  if (r < 0.04 && toCall <= me.stack * 0.5) return { kind: 'CALL' };
  return { kind: 'FOLD' };
}

function postflop(hand: Hand, me: Seat, p: VillainProfile, cal: VillainCalibration, rng: Rng): SimAction {
  const toCall = toCallOf(hand, me.idx);
  const { s, strongDraw, weakDraw } = postflopStrength(me.hole, hand.board);
  const street = hand.street;
  const river = street === 'river';
  const pot = hand.pot;

  if (toCall <= EPS) {
    // Nobody has bet. Was this villain the aggressor coming in?
    const priorAggressor = street === 'flop' ? hand.preflopAggressor === me.idx : lastBettorBefore(hand, street) === me.idx;
    let bet: number;
    if (street === 'flop' && priorAggressor) {
      bet = s >= 0.7 ? Math.max(p.cbet, 0.85) : s >= 0.45 ? Math.min(1, p.cbet + 0.15) : strongDraw ? Math.min(1, p.cbet + 0.1) : p.cbet * 0.85;
    } else if (s >= 0.85) bet = 0.8;
    else if (s >= 0.7) bet = 0.3 + p.agg * 0.5;
    else if (s >= 0.45 || strongDraw) bet = river ? p.agg * 0.2 : p.agg * 0.35;
    else bet = river ? p.agg * 0.08 : p.agg * 0.12;
    if (rng() < bet) {
      // Pool sizing: around half to three-quarters of the pot, with the
      // micro-stakes min-bet showing up now and then.
      const minBet = rng() < 0.15 && pot > 3;
      const size = minBet ? 1 : Math.max(1, pot * (0.45 + rng() * 0.3));
      return { kind: 'BET', to: Math.round(size * 2) / 2 };
    }
    return { kind: 'CHECK' };
  }

  // Facing a bet.
  const odds = toCall / (pot + toCall);
  const allInFacing = toCall >= me.stack - EPS;
  const overbet = toCall > pot - toCall;
  const streetFold = street === 'flop' ? 0 : street === 'turn' ? 0.2 : 0.3;
  const raiseTo = (mult: number): SimAction => {
    const to = hand.currentBet * mult;
    return to >= me.stack * 0.6 + me.street ? { kind: 'ALL-IN' } : { kind: 'RAISE', to: Math.round(to * 2) / 2 };
  };

  // A bet that commits the stack, or dwarfs the pot, is not an ordinary bet.
  // The pool pays those off less than its call-down habit suggests: the bot
  // won 58% of its measured stack-offs, and a pool that called every big bet
  // with one pair handed it 88%.
  const bigBet = allInFacing || toCall >= me.stack * 0.5 || toCall >= (pot - toCall) * 0.9;
  if (s >= 0.85) {
    if (bigBet && river && rng() < 0.2) return { kind: 'FOLD' };
    return rng() < p.agg * 0.6 ? raiseTo(3) : { kind: 'CALL' };
  }
  if (s >= 0.7) {
    if (bigBet && rng() < (river ? 0.6 : 0.45)) return { kind: 'FOLD' };
    return rng() < p.agg * 0.2 ? raiseTo(2.8) : { kind: 'CALL' };
  }
  if (strongDraw && !river) {
    if (odds <= 0.36 || rng() < 0.4) return { kind: 'CALL' };
    return { kind: 'FOLD' };
  }
  let fold: number;
  if (s >= 0.45) fold = p.foldToCbet * 0.7 + streetFold * 0.6 + (allInFacing ? 0.25 : 0);
  else if (s >= 0.3 || weakDraw) fold = p.foldToCbet + streetFold + (allInFacing ? 0.35 : 0);
  else fold = p.foldToCbet + 0.3 + streetFold + (allInFacing ? 0.4 : 0) - (street === 'flop' && odds < 0.25 ? 0.1 : 0);
  if (overbet && s < 0.7) fold += 0.15;
  fold = Math.max(0, Math.min(1, fold * cal.foldScale));
  return rng() < fold ? { kind: 'FOLD' } : { kind: 'CALL' };
}

/** Who bet or raised last on the street before `street`, if anyone. */
function lastBettorBefore(hand: Hand, street: Hand['street']): number | null {
  if (street === 'preflop') return null;
  const prev = street === 'turn' ? 'flop' : street === 'river' ? 'turn' : 'preflop';
  let who: number | null = null;
  for (const l of hand.log) if (l.street === prev && (l.kind === 'BET' || l.kind === 'RAISE')) who = l.seat;
  return who;
}

/** An actor for one villain. `rng` should be per-hand so duplicate deals replay identically. */
export function makeVillainActor(profile: VillainProfile, rng: Rng, calibration: VillainCalibration = DEFAULT_CALIBRATION): Actor {
  return (hand, seatIdx) => {
    const me = hand.seats[seatIdx];
    return hand.street === 'preflop' ? preflop(hand, me, profile, calibration, rng) : postflop(hand, me, profile, calibration, rng);
  };
}
