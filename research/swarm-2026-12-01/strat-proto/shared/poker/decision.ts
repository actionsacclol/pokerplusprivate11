/**
 * The decision engine.
 *
 * Takes a fully-read table state and returns an action, a size, the numbers
 * behind it, and the reasoning in plain English. Everything here is
 * deterministic given the same spot and seed — no model call, no network, and
 * no dependence on anything in `electron/`, so it is directly unit-testable.
 *
 * Preflop runs off charts (§charts.ts) because charts are what solvers agree
 * on and what a player can memorise. Postflop runs off equity against an
 * estimated villain range, compared to the price being offered.
 */

import type { Card } from './cards';
import { prettyCards, rankOf } from './cards';
import {
  estimateVillainRange,
  isInPosition,
  openRange,
  readWeight,
  shoveRange,
  vsRaiseCharts,
  vsThreeBetCharts,
  type ObservedVillain,
  type Position,
  type VillainRangeInput,
} from './charts';
import { handEquity } from './equity';
import {
  betToPotRatio,
  clampBet,
  commitSize,
  evBet,
  evCall,
  potOdds,
  realiseEquity,
  spr as sprOf,
  tidyBet,
} from './odds';
import { bluffRelief, type BluffSettings } from './bluff';
import { rakeOf, type RakeRule } from './rake';
import { parseRange, rangePercent, unionRange, weightOf, type Range } from './ranges';
import { bettingRange, modelResponse, type ContinueModel } from './response';
import { analyseStrength, type HandStrength } from './strength';
import { expandRange, type ExpandedRange } from './ranges';
import { continueBar, continueValue } from './response';
import { analyseTexture, describeTexture, textureBetFraction } from './texture';

export type Street = 'preflop' | 'flop' | 'turn' | 'river';
export type ActionKind = 'FOLD' | 'CHECK' | 'CALL' | 'BET' | 'RAISE' | 'ALL-IN';
export type RiskStyle = 'conservative' | 'balanced' | 'aggressive';

export interface Spot {
  hero: Card[];
  board: Card[];
  potBB: number;
  toCallBB: number;
  heroStackBB: number;
  effectiveStackBB: number;
  position: Position;
  seats: number;
  /** Opponents still in the hand, excluding hero. */
  villains: number;
  /**
   * The dead money posted before anybody acts, in big blinds: the blinds, plus
   * every player's ante when the table spreads one.
   *
   * Preflop limpers are inferred from how far the pot exceeds this figure, and
   * every site below assumed 1.5 — a half-blind plus a blind, nothing else.
   * That is right on the cash tables this bot has played and wrong the moment
   * an ante appears: an 8-handed table posting a tenth-blind ante puts 0.8bb
   * extra in before the deal, which reads as a limper who is not there, and a
   * big-blind ante reads as one on every single hand. The consequences are an
   * iso-raise sized for a field that does not exist and a big blind attacking
   * limpers who never limped.
   *
   * Optional and 1.5 when absent, so every existing caller and every test
   * prices exactly as it did before.
   */
  deadBB?: number;
  /**
   * The house's cut at this table.
   *
   * Absent means "price as though the game were free", which is what every
   * caller did before 2026-09-13 and is still what the pure-engine tests do.
   * The app supplies the measured structure, because a bot that prices calls
   * against a pot it will only collect 93% of is systematically paying to see
   * cards it should have folded — and, more interestingly, undervaluing every
   * pot it can take down before a flop is dealt, which the house never taxes.
   */
  rake?: RakeRule;
  villainPosition?: Position | null;
  villainWasAggressor: boolean;
  villainCalledPreflop: boolean;
  /**
   * The preflop call they made was a call of a 3-bet. A different animal from
   * an ordinary caller — a twentieth of the deck, not a quarter — and pricing
   * one as the other is how an underpair got 70% equity on a board that had
   * it crushed.
   */
  villainCalledThreeBet?: boolean;
  /** Villain action on the current street: 0 passive, 1 bet, 2 raised. */
  villainAggression: number;
  /**
   * How many postflop streets villain has bet into hero this hand, this one
   * included. 1 is a single stab; 3 is a player who has fired every street.
   *
   * `villainAggression` sees only the street in front of it, so three barrels
   * were priced as three unrelated bets and hero check-called them one at a
   * time. Across the two clean exports those hands were 2.8% of all hands and
   * 60% of all losses, with the damage rising monotonically in the number of
   * streets called: −821 bb/100 at one, −1,043 at two, −2,128 at three.
   * Optional, and 0 when absent, so existing callers price exactly as before.
   */
  villainBarrels?: number;
  /**
   * The measured read on the villain being faced, when there is one worth
   * having. Absent means fall back to the positional chart.
   */
  villainObserved?: ObservedVillain | null;
  /**
   * The seats still to act preflop, as the book has measured them: how many
   * carry a usable read and their mean VPIP. Null when reads are off or fewer
   * than two of them are readable.
   *
   * Exists because an open's value is mostly whether it wins the blinds, and
   * that is decided by who is left behind it. On the simulator's measured
   * pool split by looseness, the same Aggressive opens made +33 bb/100 at
   * tight tables and -83 at loose ones: take-downs fell from 13.4 to 2.0
   * bb/100 of all hands, and the raiser then check-folded multiway for -14.
   * `openRange` already scales with the NUMBER of players behind; this lets
   * it see what they are.
   */
  behindRead?: { players: number; vpip: number } | null;
  facingPreflopRaise: boolean;
  facingThreeBet: boolean;
  /**
   * Hero took the last raise before the flop, so hero owns the initiative.
   *
   * Postflop this is most of the difference between a bet that should be made
   * most of the time and one that should barely be made at all: the range that
   * raised is the range the board's big cards belong to, and the range that
   * called is the one that has to prove something. Optional so an unset caller
   * keeps the old, cautious behaviour rather than silently claiming initiative
   * it does not have.
   */
  heroWasAggressor?: boolean;
  /**
   * Hero bet or raised the previous postflop street and was called. Initiative
   * earned mid-hand counts the same as initiative from the preflop raise: the
   * story being told is "I have it", and the streets where that story pays are
   * exactly the ones a single bet has already set up. Optional for the same
   * reason `heroWasAggressor` is.
   */
  heroBetPriorStreet?: boolean;
  /**
   * Big blinds hero has already put into this hand, across every street so
   * far. The commitment gate keys on it: the historical catastrophes were
   * multi-action sequences — bet, get raised, call; call a street, call
   * another — where no single action looked like a stack-off but the sum was
   * one. Each action alone slipped every per-action guard. Optional, and 0
   * when absent, so assistant reads and existing tests price the single
   * action in front of them exactly as before.
   */
  committedBB?: number;
  /**
   * The effective stack when the hand was dealt: the smaller of hero's
   * starting stack and the deepest live opponent's, in big blinds.
   *
   * The engine used to reconstruct it as `effectiveStackBB + committedBB`,
   * which is right until the opponent is all-in: their stack then reads zero,
   * `effectiveStackBB` falls back to whoever else still has chips, and a
   * river call of 19.7 against a shove was described as "100bb of a 83bb
   * stack" at a table where both players had started with a hundred. The
   * figure also picks the depth tier for the stack-off band. Optional; absent
   * falls back to the reconstruction, and the reconstruction is always a
   * floor on it.
   */
  startEffectiveBB?: number;
  /**
   * How many raises have gone in before the flop this hand, hero's included:
   * 1 an open, 2 a 3-bet, 3 a 4-bet, and so on. Counted from the table's own
   * hand history. Absent means unknown, and `facingThreeBet` decides alone —
   * which is how a 5-bet shove over hero's 4-bet was described as "a 4-bet
   * against a 3-bet" and priced at a 3-bettor's width.
   */
  preflopRaises?: number;
  /**
   * Aggressive actions by opponents on the current postflop street: bets and
   * raises, not calls. `villainAggression` sees only hero's own vantage —
   * "a bet to me" or "raised over my bet" — so a villain raising another
   * villain's bet, with hero yet to act, read as a single small bet. Absent
   * means unknown.
   */
  streetRaises?: number;
  /**
   * Whether the opponent being faced has acted on this street. With no bet
   * live the river range model used to subtract the hands that "would nearly
   * always bet" and call the result "Checked river" even when hero was first
   * to act and villain had done nothing yet. Absent means unknown, and the
   * subtraction stands.
   */
  villainActedThisStreet?: boolean;
  style: RiskStyle;
  /**
   * Explicit tuning, from the active strategy profile. Absent falls back to the
   * style-derived defaults, so anything constructing a Spot without one behaves
   * exactly as it did before profiles existed.
   */
  tuning?: StrategyTuning;
  /**
   * The user's bluff dial. Absent or disabled leaves every threshold at the
   * constant it was before the dial existed — see `shared/poker/bluff.ts`.
   */
  bluff?: BluffSettings;
  /**
   * PROTOTYPE (range carry): hero's bets/raises on EARLIER postflop streets of
   * this hand that were called, oldest first. `boardLen` is the board the bet
   * was made on (3 flop, 4 turn), `betToPot` its size against the pot before it.
   */
  heroPriorBets?: Array<{ boardLen: number; betToPot: number }>;
  /** How much the vision layer trusts its own read, 0..1. */
  readConfidence: number;
  simIterations?: number;
  seed?: number;
}

/** Prototype switches (research/swarm-2026-12-01). All off = shipping behaviour. */
function PROTO(): Record<string, any> {
  return ((globalThis as any).__PROTO ?? {}) as Record<string, any>;
}

export interface DecisionOption {
  action: ActionKind;
  sizeBB: number;
  ev: number;
  note?: string;
}

export interface Decision {
  action: ActionKind;
  sizeBB: number;
  street: Street;
  equity: number;
  requiredEquity: number;
  ev: number;
  spr: number;
  outs: number;
  handLabel: string;
  villainRangeLabel: string;
  villainRangePercent: number;
  confidence: number;
  /**
   * How much of the chart's weight this hand carries in the line that was
   * chosen, preflop. It is a *frequency*: 0.62 means the chart plays this hand
   * this way 62% of the time and the other way the rest of it, which the
   * reasoning already says out loud ("mix in a call sometimes") without ever
   * handing anyone the number. 1 postflop, where no chart is involved.
   */
  chartWeight: number;
  reasons: string[];
  alternatives: DecisionOption[];
  strength: HandStrength;
  exact: boolean;
  ms: number;
  /**
   * The model internals behind the decision, surfaced for the recorder.
   *
   * These numbers have always been computed and then thrown away, which is why
   * every leak hunt so far has meant replaying whole sessions through a
   * rebuilt engine to recover figures the engine had in hand at the moment it
   * acted. Logged instead, a leak localizes with a grep: which calls were made
   * against how much modelled fold equity, what the engine believed it beat
   * when called, how many barrels it had already paid off.
   *
   * Null postflop when no bet/raise plan was priced, and always null preflop
   * — the chart is the model there.
   */
  model: {
    /** Chance every villain folds to the priced bet/raise, per the response model. */
    foldEquity: number;
    /** Hero's equity against the slice of the range that continues. */
    eqCalled: number;
  } | null;
  /** Villain's bet as a fraction of the pot it was bet into. 0 when unpriced. */
  betToPot: number;
  /** Postflop streets villain has barrelled into hero this hand, this one included. */
  barrels: number;
}

export function streetOf(board: Card[]): Street {
  if (board.length >= 5) return 'river';
  if (board.length === 4) return 'turn';
  if (board.length >= 3) return 'flop';
  return 'preflop';
}

/**
 * The four numbers that decide how loose or tight this thing plays.
 *
 * They were three ternaries on `style` scattered through this file, which meant
 * the only way to play a shade wider was to edit the source and rebuild — and
 * that "aggressive" moved the value gate but did nothing whatever to whether
 * hero continues against a bet, which is the half most people mean by
 * aggressive.
 *
 * A spot may now carry an explicit set. When it does not, the style-derived
 * defaults below apply and behaviour is exactly what it was, which is what
 * keeps every existing test honest.
 */
export interface StrategyTuning {
  /**
   * Shifts the opening range along the positional table: negative opens like a
   * seat nearer the button (wider), positive like one further away (tighter).
   *
   * This replaced a chart-weight threshold that measured, against 1,034 recorded
   * preflop decisions, as moving seven of them — 99.3% of chart weights are
   * exactly 0 or 1, so no threshold in between ever bit. See openRange.
   */
  openShift: number;
  /** Equity a made hand needs before betting or raising for value. */
  valueGate: number;
  /**
   * How much better than checking a bet has to look before it is taken, as a
   * fraction of the pot. 0 bets on any edge; higher demands a real one.
   */
  betMargin: number;
  /**
   * How tightly a villain's range is narrowed when they bet, 0..1, where 1 is
   * the full narrowing and lower keeps their range wider.
   *
   * This is the one that decides whether hero folds getting a price. Model a
   * bettor as always holding the top of their range and every marginal call
   * looks bad; the fix for the multiway collapse made this matter, and there is
   * no single right answer against an unknown pool, so it is a dial.
   */
  villainTightness: number;
  /**
   * What an isolation raise over limpers is raised to: this many big blinds,
   * plus one more for every limper.
   *
   * Separate from the ordinary open size because the two are answering
   * different questions. An open is priced against players yet to act; an
   * isolation raise is priced against players who have already put money in
   * and are deciding whether to put in more, and this pool answers that
   * question by the price.
   *
   * Measured over 886 villain hands: a limper facing an isolation of 3.5bb or
   * less folds 19% of the time, and one facing more than 5.5bb folds 69%.
   * Adversarial review put the narrower, more careful 3.5-to-6.5bb comparison
   * at 19% against 56%. Either way the pool is strongly price-elastic, which
   * is the opposite of what the tier-2 roadmap assumed when it proposed this
   * change for the opposite reason.
   *
   * Default 2.5 reproduces the old behaviour exactly — `2.5 + limpers` is what
   * the code did before this became a knob — so the dial has to be moved
   * deliberately and no existing profile changes under anyone.
   */
  isoBase: number;
  /**
   * How much wider the blinds defend, in curated steps: 0 is the historical
   * range, 1 and 2 step out along `SB_DEFEND`/`BB_DEFEND`.
   *
   * The blinds' vs-raise charts are the one part of the preflop tree that never
   * varied with anything. `CALL_SB` and `CALL_BB` are single fixed ranges, so a
   * three-handed table defended its blinds on nine-max ranges — recorded on
   * 2026-09-14, hero folded A9s in the small blind to a button open at 39.9%
   * equity against a 33.3% price, a fold the engine's own numbers refuted. A
   * step above 0 also buys a free extra step at four seats or fewer, because
   * that is where the gap is worst and where the raiser's range is widest.
   *
   * Optional-by-default (0) so every profile saved before this existed plays
   * exactly as it did.
   */
  blindDefence: number;
  /**
   * How hard the preflop continuing range tightens as the open grows, 0..1.
   *
   * The vs-raise charts answer "is this hand a continue against a raise" and
   * cannot see the size, so a 2.2x and a 5x open were met with the same range.
   * There are two size-aware vetoes downstream but both are floors — one at
   * 4.5bb to call, one big-blind-only — and neither reaches the ordinary 4bb
   * open that this pool makes constantly. At 1 the flatting range is cut
   * roughly in half against a 5bb open and left alone against a 2.5bb one; the
   * 3-bet range is never tightened, because a hand that wants to re-raise wants
   * it more when the opener has already built the pot.
   */
  raiseSizeSense: number;
  /**
   * How often a monster checks instead of betting when hero has the initiative
   * heads-up on a dry board, 0..0.6.
   *
   * Only ever applies to hands that are not in danger — trips or better, or an
   * overpair on a board with no flush and no open-ended straight — and only
   * when there is enough behind for the check to buy a later street. Deciding
   * it by a seeded hash of the hand rather than a live random keeps a replay
   * reproducible: the same hand always makes the same choice.
   */
  slowplay: number;
  /**
   * How hard hero folds strong-looking hands that the value half of villain's
   * line has beaten, 0..1.
   *
   * The existing barrel gate asks exactly the right question — "if this is
   * never a bluff, what do I beat?" — but only of one-pair hands facing a
   * second barrel. The hands that actually cost the money are the ones that
   * look far too good to fold: the third-best flush, top two on a board that
   * got there, a set under a set. At 1 the same question is asked of every
   * made hand facing real money, with the bar set by how much of villain's
   * value slice hero is still ahead of, and genuine nuts exempt.
   */
  trapAwareness: number;
  /**
   * How hard to play the opponent rather than the average opponent, 0..1.
   *
   * Gates the two reads that actually reach a decision: a measured
   * fold-to-continuation-bet moves hero's fold equity, and a measured
   * went-to-showdown moves how thin hero value bets. Both are heads-up only and
   * both are clamped to a band around the model.
   *
   * Everything that came before this resized villain's RANGE from their VPIP,
   * and that is the reason opponent reads have never done anything: this pool's
   * VPIP runs 16.7% to 35.7% across the quartiles with the chart sitting in the
   * middle, so the width barely moves and the decision does not move at all —
   * measured at 7 changed decisions in 331. Response frequencies are where the
   * variance is: fold-to-c-bet spans 37.5% to 62.5%, went-to-showdown 18.3% to
   * 29.8%, and both were being collected and discarded.
   *
   * Still requires `useOpponentReads`; this decides how far to go once a read is
   * allowed at all, and being in the tuning means it is in `strategyHash`, so an
   * exploiting session can never pool with a non-exploiting one.
   */
  exploit: number;
  /**
   * How far the open range tightens into a field the book has measured loose,
   * 0..1. At 1 a field averaging 38% VPIP costs one seat and 50% costs two;
   * at 0 the read is never consulted. See `Spot.behindRead`.
   *
   * Ships at 0. Paired against itself off on 40,000 deals it measured 0.0
   * +-2.5 at a loose pool and -1.1 +-1.5 at the mixed one: it does what it
   * says (opens fell three points into loose fields, the give-up bleed
   * improved 3.3 bb/100) and the simulator's over-generous stack-off payoff
   * handed the same amount back. That is a wash in the only instrument that
   * can measure it, so it is a dial for the field to try, not a default.
   */
  fieldSense: number;
}

export function tuningForStyle(style: RiskStyle): StrategyTuning {
  return {
    openShift: style === 'conservative' ? 1 : style === 'aggressive' ? -1 : 0,
    valueGate: style === 'conservative' ? 0.68 : style === 'aggressive' ? 0.55 : 0.61,
    betMargin: style === 'conservative' ? 0.08 : style === 'aggressive' ? 0 : 0.03,
    villainTightness: 1,
    isoBase: DEFAULT_ISO_BASE,
    blindDefence: 0,
    raiseSizeSense: 0,
    slowplay: 0,
    trapAwareness: 0,
    exploit: 0,
    fieldSense: 0,
  };
}

/**
 * A stable pseudo-random in [0,1) for one decision.
 *
 * Frequency-based play needs a coin, and the coin cannot be `Math.random()`:
 * every test, every replay and every duplicate-deal simulation depends on the
 * same spot producing the same answer twice. Hashing the seed together with the
 * cards and the board gives a number that is fixed for a given hand and street
 * and uncorrelated between them.
 */
/** A 0..1 dial, with anything absent or unparseable reading as off. */
function dial01(v: number | undefined): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v as number)) : 0;
}

function spotCoin(spot: Spot, salt: number): number {
  let h = ((spot.seed ?? 0) ^ salt) >>> 0;
  for (const c of [...spot.hero, ...spot.board]) h = (Math.imul(h ^ (c + 0x9e37), 0x85eb) + 0xc2b2) >>> 0;
  h ^= h >>> 15;
  return (h >>> 8) / 0x1000000;
}

/**
 * The isolation base in force when nothing says otherwise.
 *
 * Deliberately the historical value. Changing this changes how ~9% of all
 * hands are played, so it moves only when a measurement says to and when the
 * release it ships in is one where the effect can be attributed.
 */
export const DEFAULT_ISO_BASE = 2.5;

function tuningOf(spot: Spot): StrategyTuning {
  return spot.tuning ?? tuningForStyle(spot.style);
}

/**
 * The share of a pot the house will take, as a fraction, honouring the cap.
 *
 * A fraction rather than an amount because that is what the EV functions want,
 * and computing it per pot is what makes the cap bind correctly: on a big pot
 * the drop stops growing, so the effective rate falls and a large pot is
 * proportionally cheaper to win than a medium one.
 */
function rakeFractionOf(spot: Spot, potBB: number): number {
  const rule = spot.rake;
  if (!rule || !(potBB > 0)) return 0;
  return rakeOf(potBB, true, rule) / potBB;
}

/**
 * The rake on a pot won *now*, without another card being dealt.
 *
 * Preflop that is zero under no-flop-no-drop — a raise everyone folds to is
 * collected whole. Postflop the flop has already come, so the pot is raked
 * whoever wins it and whenever.
 */
function rakeIfUncontestedOf(spot: Spot, potBB: number, street: Street): number {
  if (street === 'preflop' && spot.rake?.noFlopNoDrop !== false) return 0;
  return rakeFractionOf(spot, potBB);
}

/**
 * Chart weight hero must meet for the chart action to be the recommendation.
 *
 * Fixed at a half — play the hands the chart plays more often than not. It was
 * briefly a setting, until replaying real sessions showed the charts are all
 * but binary and the dial was inert. Range width is `openShift` now.
 */
function weightGate(_spot: Spot): number {
  return 0.5;
}

/** Equity a made hand needs before the engine bets or raises for value. */
function valueGate(spot: Spot, villains: number): number {
  // Every extra opponent means another chance to be beaten; ask for more.
  return Math.min(0.9, tuningOf(spot).valueGate + Math.max(0, villains - 1) * 0.07);
}

/*
 * Went-to-showdown was wired here — value bet thinner against somebody measured
 * to pay off — and then measured at **0 spots moved out of 18**, so it was cut
 * rather than shipped.
 *
 * Two reasons, both worth keeping written down. The value gate barely controls
 * whether hero bets: the BET/CHECK decision is an EV comparison against
 * checking, and the gate only labels the result and enables the value
 * tolerance. And it is redundant anyway — a station's low fold-to-c-bet already
 * tells `modelResponse` that more of their range continues, which is the same
 * statement about the same player arriving by a path that demonstrably works.
 *
 * Shipping it would have repeated the exact mistake this whole change exists to
 * fix: a read that is collected, plumbed, displayed, and never moves a
 * decision. `ObservedVillain.wtsd` is kept because it costs nothing and is the
 * natural input to scoring a TABLE, which is where it belongs.
 */

/**
 * The opponent-specific read in force for this decision, or null.
 *
 * One place, so the value gate and the fold-equity model can never disagree
 * about whether a read is live or how much of it to believe. `readWeight` is
 * the existing sample ramp — nothing below 20 hands, full trust at 60 — and the
 * `exploit` dial then scales it, so a profile at 0 is bit-identical to the
 * engine before any of this existed.
 */
function exploitRead(spot: Spot): { foldToCbet: number | null; weight: number } | null {
  const o = spot.villainObserved;
  if (!o) return null;
  // `dial01` rather than a bare clamp, because a tuning that is missing the
  // field entirely yields undefined, `Math.min(1, undefined)` is NaN, and every
  // comparison against NaN is false — so the guards below would all fall
  // through and the feature would be disabled silently, with no error
  // anywhere. That is exactly what happened: the simulator's profile mapping
  // was not updated when this knob was added, and 30,000 paired hands came back
  // byte-identical while appearing to test it.
  const dial = dial01(tuningOf(spot).exploit);
  if (dial <= 0) return null;
  const weight = readWeight(o.hands) * dial;
  if (!(weight > 0)) return null;
  return { foldToCbet: o.foldToCbet ?? null, weight };
}

/**
 * A price hero cannot actually be charged, corrected to the one it can.
 *
 * `toCallBB` is what the table asks for, and the table asks the same of every
 * seat regardless of what any of them has behind. When a deeper player moves
 * in over hero, the raw figure is therefore bigger than hero's whole stack —
 * and every consumer of it in this file took it literally. The pot odds were
 * computed on money hero cannot put in, the commitment gate measured the
 * exposure as a multiple of a stack hero does not have (one recorded hand
 * announced "this call puts 63bb of a 39bb stack in"), and the result was a
 * fold at a price that was never on offer.
 *
 * Both halves have to move together. Capping the call alone would price the
 * uncalled excess as though hero could win it: it goes back to its owner, or
 * into a side pot hero has no claim on, so it comes out of the pot as well.
 * Measured on AnteUp7899's 2026-09-14 export, this touches 5 of 279 recorded
 * decisions and flips exactly one — pocket jacks folding to a limper's 62.5bb
 * jam with 26bb behind, quoted 38% when the real price was 32% and holding
 * 48%.
 *
 * `heroStackBB` rather than `effectiveStackBB` deliberately: the effective
 * figure is a read of somebody else's stack and can collapse (one hand in the
 * same export solved at `effectiveBB: 0.5` with 87.5bb in front of hero),
 * which would turn this correction into a fresh source of nonsense prices.
 * What hero has behind is hero's own number and is the real ceiling.
 */
function pricedToStack(spot: Spot): Spot {
  const behind = spot.heroStackBB;
  const excess = spot.toCallBB - behind;
  if (!Number.isFinite(behind) || behind < 0 || !(excess > 0.01)) return spot;
  return { ...spot, toCallBB: behind, potBB: Math.max(0, spot.potBB - excess) };
}

export function decide(rawSpot: Spot): Decision {
  const started = Date.now();
  const spot = pricedToStack(rawSpot);
  const street = streetOf(spot.board);
  const strength = analyseStrength(spot.hero, spot.board);
  return street === 'preflop'
    ? decidePreflop(spot, strength, started)
    : decidePostflop(spot, street, strength, started);
}

// ── The commitment gate ───────────────────────────────────────────────────
//
// Six stack-offs were 89% of one dataset's losses; the five-user fleet showed
// 63 hands past 40% commitment netting −3,483bb against a fleet total of
// −142bb. Everything except the stack-offs wins. Every one of those hands got
// there past the per-action guards, because no single call looked like the
// stack-off it summed to — so this gate prices the *hand's* commitment, not
// the action's, and it asks the question the pool answers plainly: money this
// big from these players is a value hand, so what does hero beat?

/**
 * Set-mining a pocket pair against a 3-bet: how much must still be behind,
 * as a multiple of the call.
 *
 * A set flops 11.8% of the time — about one in eight and a half — and the
 * standard price for chasing that is 15-20x the call in chips you can still
 * win. 18 is deliberately the tight end of that band.
 */
const SET_MINE_RATIO = 18;
/** ...and never for a stack too small to be worth stacking anyone off with. */
const SET_MINE_MIN_BEHIND_BB = 25;

/**
 * The effective stack at the deal, in big blinds — the depth the commitment
 * gate measures against. The recorded figure when the caller had one, never
 * less than the reconstruction (chips behind plus what the hand has cost),
 * which a misread start stack must not undercut.
 */
function startEffectiveOf(spot: Spot, eff: number, committed: number): number {
  const rebuilt = eff + committed;
  const recorded = spot.startEffectiveBB;
  return typeof recorded === 'number' && Number.isFinite(recorded) && recorded > rebuilt ? recorded : rebuilt;
}

/** Committing more than this fraction of the hand's starting stack is a stack-off. */
const COMMIT_TRIGGER_FRAC = 0.4;
/**
 * ...but never fuss over short-stack pots; the gate is for real money. The
 * smallest recorded catastrophe committed 34.5bb — at 25bb and below, top
 * pair going in is not a leak, it is the correct play for the stack, and a
 * gate that reaches down there folds hands short stacks live on.
 */
const COMMIT_MIN_BB = 25;
/**
 * What this pool is holding when the money goes in preflop. Measured, not
 * assumed: the pool 3-bets 3.5% of hands and half its showdowns after big
 * pots are two-pair-plus. A preflop call that commits the stack is priced
 * against this, not against the wide range that merely raised.
 */
const PREFLOP_COMMIT_RANGE = parseRange('AA,KK,QQ,JJ,AKs,AKo', 'preflop stack-off value');
/** Hands that may let `commitSize` escalate a deep preflop raise into a jam. */
const JAM_PREMIUM = parseRange('AA,KK,QQ,AKs,AKo', '4-bet-jam value');

/**
 * The equity a committing action must clear: the better of the incremental
 * price and the price of the whole remaining stack.
 *
 * Two formulas because they answer different questions and each under-asks
 * alone. Incremental pot odds ignore that at 40% committed the rest of the
 * stack usually follows; the remaining-stack breakeven — invest `eff` more
 * beyond this call, final pot `pot + 2·eff − toCall` — ignores that the pot
 * already holds money hero no longer owns. The max of the two is the honest
 * ask, plus a margin: a committing decision at exactly breakeven is a leak
 * priced as a coin flip.
 */
function commitFloor(toCall: number, pot: number, eff: number, foldsRemain = false): number {
  const rest = Math.max(0, eff);
  const breakeven = rest > 0 ? rest / Math.max(0.01, pot + 2 * rest - Math.min(toCall, rest)) : 0;
  const incremental = potOdds(toCall, pot) + 0.03;
  if (!foldsRemain) return Math.max(incremental, breakeven);
  // Two cards still to come and money behind: the remaining-stack breakeven
  // assumes the rest of the stack follows this call, and on the flop it does
  // not have to. Hero keeps two more decisions, and the option to fold a turn
  // is worth real money — pricing it at zero is what folded an overpair on
  // 5c2h8c facing 27.5 into 110.5, a call this engine's own `evC` scored at
  // +14.07bb, with the note "the incremental price said call; the commitment
  // said no". Splitting the two is the honest ask while the option exists: at
  // this SPR the stack follows often, and often is not always.
  return Math.max(incremental, (incremental + breakeven) / 2);
}

/**
 * The made-hand classes that may stack off, by the depth of the stack being
 * risked. Start-of-hand depth rather than the SPR at the decision, and
 * deliberately: by the time the gate matters the pot is huge and the
 * decision-point SPR is tiny, which would read every deep catastrophe as a
 * short-stack commit. The money that was lost was lost DEEP — 373bb, 287bb,
 * 241bb — and depth is the thing that decides what a call-down needs to beat.
 */
export function commitBandOk(strength: HandStrength, startEff: number, villains: number, wetness: number): boolean {
  // A hand the board made is not a hand. KhTh on AhAdQd was labelled "Top
  // pair, top kicker" and cleared this band on the strength of a kicker; so
  // did AK on 8-8-2-6 and K4 on 7-3-7-5. The label is fixed, and the flag is
  // tested here directly so the band never again depends on the wording.
  if (!strength.madeWithHoleCards) return false;
  // Two pair and better may always put a short or medium stack in.
  if (strength.category >= 3) return true;
  const topPairPlus = strength.category >= 2 || /^(Overpair|Top pair)/.test(strength.label);
  if (startEff <= 40) return topPairPlus;
  if (startEff <= 100) {
    if (strength.category >= 2) return true;
    // TPTK-class hands may still commit a mid stack heads-up on a dry board —
    // multiway or on wet boards, top pair is a bluff-catcher, not a stack.
    return villains === 1 && wetness < 0.55 && /^(Overpair|Top pair)/.test(strength.label);
  }
  // Deep: two-pair-plus heads-up, sets-plus multiway. A 100bb+ pot from this
  // pool is two pair or better about half the time it shows down.
  return villains === 1 ? strength.category >= 2 : strength.category >= 3;
}

/**
 * How many seats tighter to open into a measured-loose field. See
 * `Spot.behindRead` for the measurement this answers.
 */
export function behindTighten(read: Spot['behindRead'], dial: number): number {
  const d = dial01(dial);
  if (d <= 0 || !read || read.players < 2) return 0;
  const seats = read.vpip >= 0.5 ? 2 : read.vpip >= 0.38 ? 1 : 0;
  return Math.round(seats * d);
}

// ── Preflop ───────────────────────────────────────────────────────────────

/**
 * One villain's read, applied to that villain and to nobody else.
 *
 * `estimateVillainRange` blends a measured read into the positional chart, and
 * the result was then filled across every opponent in the equity solve:
 * `new Array(villains).fill(villainRange)`. With one player read as a 60%-VPIP
 * station, hero was solved against a table of identical stations — including
 * the seats nothing whatsoever is known about.
 *
 * This is the same defect, and the same fix, as the one already documented a
 * few lines below for `bettingExpansion`: the narrowed betting range belongs to
 * the player who bet, and a read belongs to the player it was measured on.
 * Everyone else keeps the chart, which is the honest statement that they have
 * told us nothing.
 *
 * Heads-up this is a no-op, which is why it survived. With reads off — still
 * the default — it is also a no-op, because the blended range and the chart
 * range are then the same object's worth of information. It bites exactly where
 * it did the damage: multiway, with a read.
 */
function readRanges(
  blended: Range,
  villains: number,
  spot: Spot,
  chartInput: Omit<VillainRangeInput, 'observed'>,
): Range[] {
  if (villains <= 1 || !spot.villainObserved) return new Array(villains).fill(blended);
  const chartOnly = estimateVillainRange({ ...chartInput, observed: null });
  return Array.from({ length: villains }, (_, i) => (i === 0 ? blended : chartOnly));
}

function decidePreflop(spot: Spot, strength: HandStrength, started: number): Decision {
  const [a, b] = spot.hero;
  const gate = weightGate(spot);
  const reasons: string[] = [];
  const alternatives: DecisionOption[] = [];

  const eff = spot.effectiveStackBB;
  const pot = spot.potBB;
  const toCall = spot.toCallBB;
  // Blinds plus antes, so "how far does the pot exceed the dead money" means
  // limpers rather than the ante everybody posted. See `Spot.deadBB`.
  const dead = spot.deadBB ?? 1.5;
  const required = potOdds(toCall, pot);
  const committed = Math.max(0, spot.committedBB ?? 0);
  const startEff = startEffectiveOf(spot, eff, committed);
  const commitCall =
    toCall > 0 && committed + toCall >= COMMIT_MIN_BB && committed + toCall >= COMMIT_TRIGGER_FRAC * Math.max(1, startEff);
  // The raise hero is answering, numbered: 1 an open, 2 a 3-bet, 3 a 4-bet.
  // The table's count when it is known, else the old two-state guess.
  const raiseNumber = Math.max(spot.preflopRaises ?? 0, spot.facingThreeBet ? 2 : 1);
  /**
   * What hero already has in front preflop — the posted blind, a limp, or the
   * raise now being 3-bet over. Falls back to the seat's blind when the
   * tracker is absent (assistant reads), because the alternative is sizing
   * re-raises off `toCall`, which is hero's *increment*: from the BB a 2.5bb
   * open costs 1.5bb to call, and a "3-bet" keyed on that came out at 6bb
   * into a raised, called pot — the min-click-looking raise that then makes
   * every later street play wrong.
   */
  const inFront = Math.max(committed, spot.position === 'BB' ? 1 : spot.position === 'SB' ? 0.5 : 0);

  let action: ActionKind = 'FOLD';
  let sizeBB = 0;
  let chartName = '';
  let chartWeight = 0;

  // The big blind already has the blind in, so *any* live amount to call
  // preflop means somebody raised. The callers' `toCall > 1.05bb` test exists
  // so that other seats do not read a limp as a raise, but applied to the BB it
  // routed every min-raise and limp-complete into the open-raise branch — where
  // the BB has no opening range — and auto-folded hands getting better than
  // 3:1. 41 of 43 recorded BB decisions at that price were folds for exactly
  // this reason.
  const facingRaise = spot.facingPreflopRaise || (spot.position === 'BB' && toCall > 0);

  // Short-stack jam charts take priority — with 12bb behind there is no
  // postflop to play, and a 2.5x open just commits the stack in the worst way.
  const jam = !facingRaise ? shoveRange(spot.position, spot.seats, eff) : null;

  // The same is true facing a raise, and used not to be handled at all: the
  // vs-raise chart would raise to three times the open and leave two and a half
  // blinds behind. There is no separate re-jam chart, so the jamming range is
  // everything the chart would have continued with — at this depth there is no
  // postflop to play, so the distinction between raising and calling a hand has
  // nothing left to mean.
  const reJamDepth = facingRaise && !spot.facingThreeBet && eff <= 15;

  if (jam) {
    chartWeight = weightOf(jam, a, b);
    chartName = jam.label;
    if (chartWeight >= gate) {
      action = 'ALL-IN';
      sizeBB = eff;
      reasons.push(`${eff.toFixed(0)}bb effective — this is a jam-or-fold stack, and ${strength.label} is in the ${chartName} range.`);
    } else {
      reasons.push(`${eff.toFixed(0)}bb effective is jam-or-fold territory, and ${strength.label} is outside the jamming range.`);
    }
  } else if (reJamDepth) {
    const charts = vsRaiseCharts(spot.position, spot.villainPosition ?? 'CO', spot.seats, tuningOf(spot).blindDefence);
    const reJam = unionRange(charts.threeBet, charts.call, 'Re-jam');
    chartName = reJam.label;
    chartWeight = weightOf(reJam, a, b);
    if (chartWeight >= gate) {
      action = 'ALL-IN';
      sizeBB = eff;
      reasons.push(
        `${eff.toFixed(0)}bb effective facing a raise — raising to anything short of all-in leaves a stack too small to fold with, so ${strength.label} goes in.`,
      );
      alternatives.push({ action: 'FOLD', sizeBB: 0, ev: 0 });
    } else {
      reasons.push(`${eff.toFixed(0)}bb effective is re-jam-or-fold, and ${strength.label} is outside that range.`);
    }
  } else if (spot.facingThreeBet) {
    const charts = vsThreeBetCharts();
    const fourBetW = weightOf(charts.threeBet, a, b);
    const callW = weightOf(charts.call, a, b);
    chartName = '4-bet chart';
    chartWeight = Math.max(fourBetW, callW);
    if (fourBetW >= gate) {
      action = 'RAISE';
      // 2.3x the 3-bet's SIZE, not 2.3x hero's increment — hero's open is
      // already in front, so `toCall` understates the 3-bet by exactly that
      // much and the old 4-bet arrived visibly small.
      const threeBetTo = toCall + inFront;
      const target = clampBet(threeBetTo * 2.3, toCall * 2, eff);
      let size = commitSize(target, eff, pot + toCall * 4.6);
      // `commitSize` turning a deep 4-bet into a jam is how AKo once went in
      // for 95.5bb at 194bb deep. Escalation to all-in is for hands that want
      // the call; anything else keeps the ordinary 4-bet size and a decision.
      //
      // And only heads-up. `JAM_PREMIUM` is a heads-up 4-bet-jam range: AKo is
      // in it because it is fine getting one caller, not five. With a field
      // still live the same membership shoved 88bb of an 88bb stack into five
      // opponents — see the 3-bet branch below, same guard, same reason.
      if (size >= eff && startEff > 40 && (spot.villains > 1 || weightOf(JAM_PREMIUM, a, b) < gate)) size = target;
      sizeBB = tidyBet(size);
      // Named by count, not by branch: this branch answers every raise over
      // hero's raise, and "a 4-bet against a 3-bet" was written on a decision
      // facing a 5-bet shove.
      reasons.push(`${strength.label} is a ${raiseNumber + 1}-bet against a ${raiseNumber}-bet at this depth.`);
      alternatives.push({ action: 'CALL', sizeBB: toCall, ev: 0, note: 'flatting keeps their bluffs in' });
    } else if (callW >= gate) {
      action = 'CALL';
      sizeBB = toCall;
      reasons.push(
        `${strength.label} plays well enough postflop to call the ${raiseNumber}-bet, but is not strong enough to ${raiseNumber + 1}-bet.`,
      );
    } else {
      reasons.push(`${strength.label} is not in the continuing range against a ${raiseNumber}-bet.`);
    }
  } else if (facingRaise) {
    const raiser = spot.villainPosition ?? 'CO';
    const charts = vsRaiseCharts(spot.position, raiser, spot.seats, tuningOf(spot).blindDefence);
    const threeBetW = weightOf(charts.threeBet, a, b);
    // ── The size of the raise, which the chart cannot see ─────────────────
    //
    // `vsRaiseCharts` answers "is this a continue against a raise" and has no
    // idea whether the raise was 2.2x or 5x. Two vetoes downstream do look at
    // size, but both are floors — one needs 4.5bb to call, the other is big
    // blind only — and neither reaches the ordinary 4bb open this pool makes
    // constantly. A flat is the action that suffers: it is priced on implied
    // odds and position, and a raise half again as big destroys both at once
    // while the chart carries on offering the same hands.
    //
    // So the flatting weight is discounted by how far the open exceeds an
    // ordinary one. `openTo` is the raise-to figure, the 2.5bb baseline is what
    // this engine itself opens for, and the discount is linear and capped: at
    // full sense a 5bb open halves the flatting range and a 7bb open closes it.
    // The 3-bet range is deliberately untouched — a hand that wants to re-raise
    // wants it more once the opener has built the pot, not less.
    const sizeSense = Math.max(0, Math.min(1, tuningOf(spot).raiseSizeSense));
    const openTo = toCall + inFront;
    const oversize = Math.max(0, openTo - 2.5) / 2.5;
    const flatDiscount = sizeSense > 0 ? Math.max(0, 1 - sizeSense * oversize) : 1;
    const callW = weightOf(charts.call, a, b) * flatDiscount;
    chartName = charts.threeBet.label;
    chartWeight = Math.max(threeBetW, callW);
    const ip = isInPosition(spot.position, raiser, spot.seats);

    if (threeBetW >= gate) {
      action = 'RAISE';
      // Sized off the OPEN, with a unit added per caller — the two things the
      // `toCall`-keyed formula ignored. A 3-bet exists to charge the opener
      // and deny the callers their price; 2.4x from the blinds does neither,
      // and whatever hand makes it (value or bluff) then plays a bloated
      // multiway pot it built itself.
      const openTo = toCall + inFront;
      const callers = Math.max(0, Math.min(3, Math.round((pot - dead - openTo) / Math.max(1, openTo))));
      // 4x/5x, up from 3x/4x. The 3-bet range above is now value-only, and a
      // value range against a pool that folds to 3-bets 22-27% of the time
      // wants the pot big while it is ahead — the small "keep their bluffs in"
      // sizing was priced for a pool that re-bluffs, and this one does not.
      const target = clampBet(openTo * (ip ? 4 : 5) + callers * openTo, toCall * 2, eff);
      let size = commitSize(target, eff, pot + target * 2);
      // Same escalation guard as the 4-bet: deep stacks only jam with the
      // hands that are jamming for value, and only heads-up.
      //
      // Multiway is where this went wrong in the field. From the SB with five
      // live opponents and 88bb behind, a 42bb 3-bet was escalated to the full
      // 88bb because `commitSize` measured the 46bb left against a pot its own
      // `pot + target * 2` argument had inflated. AKo cleared `JAM_PREMIUM`, so
      // nothing stopped it. The hand was a 68.5bb loss and the biggest single
      // pot in the round.
      if (size >= eff && startEff > 40 && (spot.villains > 1 || weightOf(JAM_PREMIUM, a, b) < gate)) size = target;
      sizeBB = tidyBet(size);
      reasons.push(
        `${strength.label} 3-bets here${threeBetW < 0.9 ? ` (a ${(threeBetW * 100).toFixed(0)}% frequency hand — mix in a call sometimes)` : ''}.`,
      );
      if (callW >= gate) alternatives.push({ action: 'CALL', sizeBB: toCall, ev: 0, note: 'the mixed alternative' });
    } else if (callW >= gate) {
      action = 'CALL';
      sizeBB = toCall;
      reasons.push(
        ip
          ? `${strength.label} flats in position — you realise your equity and keep their range wide.`
          : `${strength.label} defends here, but out of position it is a call rather than a 3-bet.`,
      );
      if (flatDiscount < 1) {
        reasons.push(
          `A ${openTo.toFixed(1)}bb open is ${(oversize * 100).toFixed(0)}% bigger than a standard one, so the flatting range is ` +
            `${(flatDiscount * 100).toFixed(0)}% of its usual width — this hand still clears it.`,
        );
      }
    } else if (flatDiscount < 1 && weightOf(charts.call, a, b) >= gate) {
      reasons.push(
        `${strength.label} is in the flatting range against a standard open, but this one is ${openTo.toFixed(1)}bb — ` +
          `too big to call out of a range that has to make its money postflop. Folding rather than paying a premium to see a flop.`,
      );
      alternatives.push({ action: 'CALL', sizeBB: toCall, ev: 0, note: 'the chart line, which cannot see the raise size' });
    } else {
      reasons.push(`${strength.label} is outside the defending range against a ${raiser} open.`);
    }

  } else {
    // Open tighter into a field that has been measured loose. Only ever
    // tightens, only with a real read on at least two of the seats behind, and
    // in whole seats so it is the same knob `openShift` already is. The
    // thresholds sit against the pool: median VPIP is 24%, the loose window
    // the loss was measured on averaged 50%.
    const looseBehind = behindTighten(spot.behindRead, tuningOf(spot).fieldSense ?? 0);
    const rfi = openRange(spot.position, spot.seats, tuningOf(spot).openShift + looseBehind);
    chartWeight = weightOf(rfi, a, b);
    chartName = rfi.label;
    // Money in front with nobody raising is a limp, and a limped field is
    // raised bigger, not at the open size: every limp left uncharged is a
    // cheap flop handed to the widest range at the table.
    const limpers = toCall > 0 ? Math.max(0, Math.min(3, Math.round(pot - dead))) : 0;
    if (chartWeight >= gate) {
      action = 'RAISE';
      // With limpers in, this is an isolation raise and is priced as one; with
      // none it is an ordinary open and keeps the open size. The small blind
      // pays half a blind more either way, because it acts first every street
      // afterwards.
      const positionBump = spot.position === 'SB' ? 0.5 : 0;
      // PROTOTYPE — the open size, which is a constant in the shipping engine.
      const base = limpers > 0 ? tuningOf(spot).isoBase : Number(PROTO().openSize) || 2.5;
      const openSize = base + positionBump;
      sizeBB = tidyBet(clampBet(openSize + limpers, 2, eff));
      reasons.push(
        limpers > 0
          ? `${strength.label} raises over the limp${limpers > 1 ? 's' : ''} — ${sizeBB}bb charges every caller instead of inviting the field along.`
          : `${strength.label} is a standard open from ${spot.position} (${(rangePercent(rfi) * 100).toFixed(0)}% range).`,
      );
      if (looseBehind > 0) {
        reasons.push(
          `The ${spot.behindRead!.players} readable players behind average ${(spot.behindRead!.vpip * 100).toFixed(0)}% VPIP, ` +
            `so this opens ${looseBehind} seat${looseBehind > 1 ? 's' : ''} tighter — a raise here rarely wins the blinds and usually plays multiway.`,
        );
      }
      // The chart weight is a frequency, and a hand carried at 0.55 is one the
      // chart folds nearly half the time. Without an alternative on the record
      // the mixing layer has nothing to mix into, so every eligible hand opened
      // every single time and the frequency in the chart meant nothing.
      if (chartWeight < 0.95) {
        alternatives.push({
          action: toCall > 0 ? 'FOLD' : 'CHECK',
          sizeBB: 0,
          ev: 0,
          note: `opened ${(chartWeight * 100).toFixed(0)}% of the time`,
        });
      }
    } else if (spot.position === 'BB' && toCall <= 0) {
      // The BB never opens, so the RFI chart is empty here — but a field of
      // limpers is still worth attacking with the top of the range, and the
      // 3-bet chart is the value-heavy shape that does it.
      const bbLimpers = Math.max(0, Math.min(4, Math.round(pot - dead)));
      const iso = vsRaiseCharts('BB', 'CO', spot.seats, tuningOf(spot).blindDefence).threeBet;
      const isoW = weightOf(iso, a, b);
      if (bbLimpers > 0 && isoW >= gate) {
        action = 'RAISE';
        chartName = iso.label;
        chartWeight = isoW;
        sizeBB = tidyBet(clampBet(4 + bbLimpers, 2, eff));
        reasons.push(`${strength.label} raises the limp${bbLimpers > 1 ? 's' : ''} from the big blind — limpers pay to see their flop.`);
        alternatives.push({ action: 'CHECK', sizeBB: 0, ev: 0, note: 'take the free flop instead' });
      } else {
        action = 'CHECK';
        reasons.push('No raise to you in the big blind — take the free flop.');
      }
    } else {
      reasons.push(
        `${strength.label} is not in the ${(rangePercent(rfi) * 100).toFixed(0)}% opening range from ${spot.position}` +
          (looseBehind > 0 ? ` — tightened ${looseBehind} seat${looseBehind > 1 ? 's' : ''} for the ${(spot.behindRead!.vpip * 100).toFixed(0)}%-VPIP field behind` : '') +
          '.',
      );
    }
  }

  // Equity is informational preflop — the chart already encodes it — but the
  // HUD shows it, and it is the sanity check when a chart lookup looks wrong.
  const villainRange = estimateVillainRange({
    position: spot.villainPosition ?? null,
    seats: spot.seats,
    wasPreflopAggressor: facingRaise,
    calledPreflop: spot.villainCalledPreflop,
    observed: spot.villainObserved ?? null,
    streetAggression: 0,
    betToPot: 0,
    // The raise's size, which the preflop range model never saw before: a
    // 2.5bb open and a 37bb limp-raise were the same “opening range”, and
    // 54s once called 37bb off the back of that. betToPotRatio handles the
    // bet-inclusive pot convention.
    raiseToPot: facingRaise && toCall > 0 ? betToPotRatio(toCall, pot) : 0,
    raiseNumber,
    street: 'preflop',
  });
  const eq = handEquity(spot.hero, [], Math.max(1, spot.villains), {
    iterations: spot.simIterations ?? 6000,
    seed: spot.seed,
    // The read belongs to the player it is about. See `readRanges`.
    villainRanges: readRanges(villainRange, Math.max(1, spot.villains), spot, {
      position: spot.villainPosition ?? null,
      seats: spot.seats,
      wasPreflopAggressor: facingRaise,
      calledPreflop: spot.villainCalledPreflop,
      streetAggression: 0,
      betToPot: 0,
      raiseToPot: facingRaise && toCall > 0 ? betToPotRatio(toCall, pot) : 0,
      raiseNumber,
      street: 'preflop',
    }),
    timeBudgetMs: 120,
  });

  // The veto in the other direction: a chart CALL that cannot beat the range
  // this raise actually represents.
  //
  // The charts answer "is this hand in the calling range against an ordinary
  // raise" — they cannot see the size, and the size-narrowed villain range
  // above can. When the raise is big enough that hero's equity against the
  // narrowed range no longer covers the price, the chart's call is a call
  // against an opponent who is not at the table. All three recorded
  // catastrophic big calls (54s for 37bb among them) pass the chart and fail
  // this test. The small-slack margin (−0.02) keeps borderline standard calls
  // exactly where the chart put them; the 4.5bb floor keeps single-raised
  // pots out of it entirely. Set-mining, re-jams and the BB price defend are
  // untouched — set-mining runs after this and may still rescue a pair on
  // implied odds, which is a different argument than beating the range.
  if (action === 'CALL' && facingRaise && toCall > 4.5 && !reJamDepth && eq.equity < required - 0.02) {
    action = 'FOLD';
    sizeBB = 0;
    reasons.push(
      `The chart calls here, but a raise this size represents ${(rangePercent(villainRange) * 100).toFixed(1)}% of hands ` +
        `and ${strength.label} wins ${(eq.equity * 100).toFixed(1)}% against that — short of the ${(required * 100).toFixed(0)}% price. Folding.`,
    );
    alternatives.push({ action: 'CALL', sizeBB: toCall, ev: 0, note: 'the chart line, priced against an ordinary raise' });
  }

  /**
   * The same veto, lowered for the big blind, where the flat defend is the one
   * preflop leak that survived every other fix.
   *
   * Measured across the fleet's modern builds: the big blind's flat defends run
   * −201 ±144 bb/100 against −73.6 for folding the same spots, which is −1.27bb
   * every time it happens, negative for four of five users, and concentrated
   * against raises larger than 3.5bb. The veto above cannot reach them — its
   * 4.5bb floor was set to keep single-raised pots out entirely, and from the
   * big blind a raise to 5.5bb is what it takes to cost 4.5 to call. The whole
   * leak sits in the gap below it.
   *
   * Two differences from the veto above, both because of where hero is sitting:
   * the floor drops to 2.5 to call (a raise to 3.5bb, where the measurement
   * says the damage starts), and equity is discounted by the same 0.8
   * realisation factor the defend rule below already uses, because the big
   * blind plays every remaining street out of position and closing the action
   * once does not change that.
   *
   * Deliberately narrow: only the big blind, only a single raise, and the
   * defend rule below still rescues a hand the price genuinely justifies.
   */
  if (
    action === 'CALL' &&
    spot.position === 'BB' &&
    facingRaise &&
    !spot.facingThreeBet &&
    !reJamDepth &&
    toCall > (Number(PROTO().bbVetoFloor) || 2.5) &&
    toCall <= 4.5 &&
    !PROTO().noBBVeto &&
    eq.equity * 0.8 < required - 0.02
  ) {
    action = 'FOLD';
    sizeBB = 0;
    reasons.push(
      `A raise to ${(toCall + inFront).toFixed(1)}bb is big enough that ${strength.label} does not hold its price out of the big blind — ` +
        `${(eq.equity * 100).toFixed(1)}% equity realises to about ${(eq.equity * 80).toFixed(0)}% from out of position, against a ${(required * 100).toFixed(0)}% price. Folding.`,
    );
    alternatives.push({ action: 'CALL', sizeBB: toCall, ev: 0, note: 'the chart line, which cannot see the raise size' });
  }

  // The chart is the plan; the price is the veto. Out of the big blind against
  // a small raise the pot lays odds the chart never sees — a min-raise offers
  // better than 3:1 — so a hand the chart folds still defends when its equity,
  // discounted for playing the rest of the hand out of position, clears the
  // price with a couple of points to spare. Recorded play folded 82.8% of BB
  // spots facing a raise, including standard defends with a five-point edge.
  if (
    action === 'FOLD' &&
    spot.position === 'BB' &&
    facingRaise &&
    !spot.facingThreeBet &&
    !reJamDepth &&
    required <= 0.3 &&
    !PROTO().noBBPriceDefend &&
    eq.equity * 0.8 >= required + 0.02
  ) {
    action = 'CALL';
    sizeBB = toCall;
    reasons.push(
      `Getting ${(required * 100).toFixed(0)}% on the call with ${(eq.equity * 100).toFixed(1)}% equity — the price makes this a defend even though the chart lets it go.`,
    );
  } else if (action === 'FOLD' && spot.position === 'BB' && facingRaise && required <= 0.25) {
    reasons.push(`You are getting ${(required * 100).toFixed(0)}% — closing the action this cheaply is close, but this hand plays too badly out of position to defend profitably.`);
  }

  // The same veto, for the one hand class the 3-bet chart is systematically
  // wrong about: a small pocket pair being offered set-mining odds.
  //
  // `vsThreeBetCharts` is a pure lookup — it reads two cards and nothing else —
  // so it folds 66 to a 9bb 3-bet with 90bb behind exactly as fast as it folds
  // 66 to a 100bb jam. The second is a clear fold. The first is a clear call,
  // and it was being folded: a set arrives 11.8% of the time and the stack
  // behind pays for it many times over.
  //
  // Priced off the chips still to be won rather than the pot, because a set is
  // paid by the stack, not by what is already in the middle. 18x the call is
  // the conservative end of the usual 15-20x, and this pool's 3-betting range
  // is value-heavy enough to pay a set off, so the conservative end is the
  // right one to sit on: the correction should be narrow, not a licence to
  // start calling 3-bets. Across every session on disk exactly two spots clear
  // it — 55 at 22:1 and 44 at 25:1 — and the 77 that folded to a 22x jam still
  // folds, which is the shape this is meant to have.
  const setMineBehind = Math.max(0, eff - toCall);
  if (
    action === 'FOLD' &&
    spot.facingThreeBet &&
    rankOf(a) === rankOf(b) &&
    toCall > 0 &&
    setMineBehind >= SET_MINE_MIN_BEHIND_BB &&
    setMineBehind >= toCall * SET_MINE_RATIO
  ) {
    action = 'CALL';
    sizeBB = toCall;
    reasons.push(
      `${strength.label} is not in the chart's continuing range, but ${toCall.toFixed(1)}bb to call with ` +
        `${setMineBehind.toFixed(0)}bb behind is ${(setMineBehind / toCall).toFixed(0)}:1 — set-mining odds. ` +
        'Calling to flop a set, and folding when it misses.',
    );
    alternatives.push({ action: 'FOLD', sizeBB: 0, ev: 0, note: 'the chart line' });
  }

  // ── The commitment gate, preflop ──────────────────────────────────────────
  //
  // Half the historical catastrophe money went in on preflop CALLS — 98s
  // calling 83bb, 77 calling 104bb — that no chart endorses and no per-action
  // guard saw, because each call was priced against the wide range that
  // raised. A call that commits the stack is not played against that range:
  // the money says villain has the top of it, so the call is priced against
  // the pool's measured stack-off range instead, and it has to clear the
  // whole-stack price, not the increment's.
  // What this gate decided on, when it fires. The record has to carry the
  // numbers the *decision* used, not the ones the chart line used: reported
  // against the chart's wide range, a correct fold here reads as
  // "eq=47.7% req=36.6% action=FOLD" — a 48% hand mucking at a 37% price.
  // That is unreadable in a hand history and it is what has users calling
  // these folds broken even where the fold is right.
  let reportedEq: { equity: number; exact: boolean; samples: number } | null = null;
  let reportedRequired: number | null = null;
  if (action === 'CALL' && commitCall) {
    const floor = commitFloor(toCall, pot, eff);
    const vsValue = handEquity(spot.hero, [], 1, {
      iterations: Math.max(2000, Math.round((spot.simIterations ?? 6000) / 2)),
      seed: spot.seed,
      villainRanges: [PREFLOP_COMMIT_RANGE],
      timeBudgetMs: 120,
    });
    if (vsValue.equity < floor) {
      action = 'FOLD';
      sizeBB = 0;
      reportedEq = vsValue;
      reportedRequired = floor;
      reasons.push(
        `This call puts ${(committed + toCall).toFixed(0)}bb of a ${startEff.toFixed(0)}bb stack in. Money this big from this pool is ${PREFLOP_COMMIT_RANGE.label} — ` +
          `${strength.label} wins ${(vsValue.equity * 100).toFixed(0)}% against that and needs ${(floor * 100).toFixed(0)}%. Folding, whatever the chart said about a smaller pot.`,
      );
    }
  }

  let ev: number;
  if (action === 'CALL') {
    // A preflop call brings a flop, so the pot hero is calling to win will be
    // raked even though the fold-out case above would not have been.
    ev = evCall(eq.equity, pot, toCall, rakeFractionOf(spot, pot + toCall));
    reasons.push(`${(eq.equity * 100).toFixed(1)}% equity against their range, needing ${(required * 100).toFixed(0)}% to call.`);
    alternatives.push({ action: 'FOLD', sizeBB: 0, ev: 0 });
  } else if (action === 'FOLD') {
    ev = 0;
  } else {
    ev = eq.equity * (pot + sizeBB) - (1 - eq.equity) * sizeBB;
    alternatives.push({ action: 'FOLD', sizeBB: 0, ev: 0 });
  }

  return finish(
    spot,
    'preflop',
    action,
    sizeBB,
    reportedEq ?? eq,
    reportedRequired ?? required,
    ev,
    strength,
    villainRange,
    reasons,
    alternatives,
    started,
    chartName,
    chartWeight,
  );
}

// ── Postflop ──────────────────────────────────────────────────────────────

/**
 * How much of hero's raw equity survives to the showdown.
 *
 * In position, nearly all of it: hero sees every action before deciding and is
 * never bet off the best hand without having had the option. Out of position
 * with two streets left, a good deal less. On the river there is nothing left
 * to navigate, so equity and realised equity are the same thing.
 */
function realisationFactor(inPosition: boolean | null, streetsToCome: number): number {
  if (streetsToCome <= 0) return 1;
  const base = inPosition === true ? 0.97 : inPosition === null ? 0.9 : 0.84;
  // One street left is half the navigating of two.
  return streetsToCome === 1 ? base + (1 - base) * 0.45 : base;
}

/**
 * The same thing, for a bet that got called.
 *
 * Much worse, and it has to be modelled separately or the whole bet/check
 * comparison tilts toward betting. Being called is not neutral news: the range
 * still in front of you is the strong half of the one you bet into, the
 * initiative you had is spent, and the hand that called is the one that gets to
 * decide how the turn goes. A weak hand that bets and gets called does not go
 * on to collect its share of the pot — it gives up on the next street, having
 * paid for the privilege. Treating that at 97% of raw equity was what had the
 * engine betting deuces into a board that had just been called on.
 */
function calledRealisationFactor(inPosition: boolean | null, streetsToCome: number): number {
  if (streetsToCome <= 0) return 1;
  const base = inPosition === true ? 0.82 : inPosition === null ? 0.75 : 0.68;
  return streetsToCome === 1 ? base + (1 - base) * 0.45 : base;
}

/**
 * ...but only for the hand the factor above was written about.
 *
 * Every word of that reasoning is about a *weak* hand: it gives up on the next
 * street having paid for the privilege, the range still in front of it is the
 * strong half of the one it bet into. None of it describes a hand that is ahead
 * of the players who called. That hand is not navigating later streets, it is
 * being paid on them, and a caller who is behind is the entire point of the bet.
 *
 * Applied there anyway, the haircut is severe enough to invert the decision at
 * exactly the threshold where it matters most. A hand with 55% against the
 * calling range prices at `realiseEquity(0.55, 0.82)` = 46% — a value bet
 * rewritten as a losing one, three points below a coin flip, by a factor whose
 * own documentation says it is for hands that have to give up.
 *
 * The recorded cost, on 1.6.0 data: 154 of 165 heads-up spots where hero held
 * the initiative and nobody had bet were checked with the reason "fold equity
 * is not enough to bet into this range", at a mean equity of 49%. Among them a
 * turn with two pair at 80% equity, checked because betting scored 5.68bb
 * against 5.79bb for checking. Checking with the initiative heads-up earned
 * 0.03-0.73 bb/hand across those spots; betting in comparable ones earned
 * 3.97-10.20.
 *
 * This is the same argument the margin already makes — `valueBet` waives the
 * donk and crowd penalties on `eqCalled >= 0.5` for precisely this reason. It
 * was simply never carried into the equity the plan is priced on. The taper
 * runs over ten points rather than switching at 50, so a hand either side of
 * the line is not two different strategies, and it can only ever *raise*
 * `eqCalled` for a hand already ahead of the callers: it cannot manufacture a
 * bluff, and multiway air is untouched.
 */
function aheadOfCallersFactor(rawEqCalled: number, factor: number): number {
  if (rawEqCalled <= 0.5) return factor;
  const t = Math.min(1, (rawEqCalled - 0.5) / 0.1);
  return factor + (1 - factor) * t;
}

/** A costed line: put `total` in, and here is what it is worth. */
interface BetPlan {
  total: number;
  ev: number;
  foldEquity: number;
  /** Hero's equity against the hands that do not fold. */
  eqCalled: number;
  fraction: number;
}

function decidePostflop(spot: Spot, street: Street, strength: HandStrength, started: number): Decision {
  const pot = Math.max(0.01, spot.potBB);
  const toCall = Math.max(0, spot.toCallBB);
  const eff = Math.max(0, spot.effectiveStackBB);
  const required = potOdds(toCall, pot);
  const committed = Math.max(0, spot.committedBB ?? 0);
  const startEff = startEffectiveOf(spot, eff, committed);
  const commitCall =
    toCall > 0 && committed + toCall >= COMMIT_MIN_BB && committed + toCall >= COMMIT_TRIGGER_FRAC * Math.max(1, startEff);
  // The pot handed in already contains villain's bet, so the bet has to be
  // measured against what was there before it — see `betToPotRatio`.
  const betToPot = betToPotRatio(toCall, pot);
  const reasons: string[] = [];
  const alternatives: DecisionOption[] = [];

  const villainRange = estimateVillainRange({
    position: spot.villainPosition ?? null,
    seats: spot.seats,
    wasPreflopAggressor: spot.villainWasAggressor,
    calledPreflop: spot.villainCalledPreflop,
    calledThreeBet: spot.villainCalledThreeBet ?? false,
    streetAggression: spot.villainAggression,
    observed: spot.villainObserved ?? null,
    betToPot,
    street,
    villainChecked: spot.villainActedThisStreet,
  });

  const villains = Math.max(1, spot.villains);

  /**
   * What they can actually have, given they bet.
   *
   * The chart says "a pot-sized bet means a tight range"; it cannot say which
   * tight range, because it has never seen the board. Ranking the range they
   * arrived with by what each holding makes on these five cards can, and the
   * difference is the difference between calling a hundred blinds with trips
   * on a board full of straights and folding them.
   */
  // Resolved once per decision, so every consumer sees the same read.
  const exploitReadHere = exploitRead(spot);

  const bettingInput =
    toCall > 0 && spot.board.length >= 3
      ? {
          villain: estimateVillainRange({
            position: spot.villainPosition ?? null,
            seats: spot.seats,
            wasPreflopAggressor: spot.villainWasAggressor,
            calledPreflop: spot.villainCalledPreflop,
            calledThreeBet: spot.villainCalledThreeBet ?? false,
            streetAggression: spot.villainAggression,
            observed: spot.villainObserved ?? null,
            betToPot,
            street,
            ignoreStreetAction: true,
          }),
          hero: spot.hero,
          board: spot.board,
          betToPot,
          streetsToCome: 5 - spot.board.length,
          // A bet that puts a stack in is value nearly every time this pool
          // makes it, whatever fraction of the pot the arithmetic says it was
          // — and a bet that *commits* hero's stack is priced the same way.
          // The flop used to be exempt outright, which priced deep flop jams
          // against the wide arrival range; the exemption survives only for
          // short stacks, where a flop jam genuinely is wide — overcards,
          // draws, any pair — and honest-ranging it would fold the hands a
          // short stack lives on.
          jam: (toCall >= eff * 0.9 && (street !== 'flop' || startEff > 40)) || commitCall,
          // How much of hero's stack this costs, which is the other half of what
          // makes a raise frightening. The two biggest losses in 1,805 recorded
          // hands were raises taking 84% and 56% of the stack that both slipped
          // under the `jam` threshold above and were priced as ordinary raises.
          stackFraction: eff > 0 ? toCall / eff : 0,
          // How many streets they have now bet into hero. The single largest
          // replicating leak in the corpus is hero calling these down one
          // street at a time, each call priced as though it were the first.
          barrels: spot.villainBarrels ?? 0,
          // A raise over a bet gets the raise treatment — tighter value,
          // near-zero bluffs — so the equity on the HUD is the equity the
          // decision actually uses. Short stacks are exempt for the same
          // reason as flop jams: a 25bb check-raise is genuinely wide.
          raise: spot.villainAggression >= 2 && startEff > 40,
          // 1 is the full narrowing. Lower keeps the bettor's range wider, which
          // is the dial between "a bet means a hand" and "this pool bets a lot".
          tightness: tuningOf(spot).villainTightness,
          // How many players the bet was made into — the crowd squeezes both
          // the value width and (much harder) the bluff share.
          villains,
        }
      : null;
  // PROTOTYPE — range carry. Heads-up only: the range that reaches this street
  // after calling hero's earlier bet(s) is the continuing slice of the range it
  // had then, on the board it had then, at the price it was offered. The
  // shipping engine restarts from the preflop base on every street.
  let carried: ExpandedRange | null = null;
  if (PROTO().carry && villains === 1 && spot.board.length >= 4 && spot.heroPriorBets && spot.heroPriorBets.length) {
    const arrival = estimateVillainRange({
      position: spot.villainPosition ?? null,
      seats: spot.seats,
      wasPreflopAggressor: spot.villainWasAggressor,
      calledPreflop: spot.villainCalledPreflop,
      calledThreeBet: spot.villainCalledThreeBet ?? false,
      streetAggression: spot.villainAggression,
      observed: spot.villainObserved ?? null,
      betToPot,
      street,
      ignoreStreetAction: true,
    });
    let cur = expandRange(arrival, [...spot.hero, ...spot.board]);
    const floorW = cur.totalWeight * (Number(PROTO().carryFloor) || 0.05);
    for (const b of spot.heroPriorBets) {
      if (b.boardLen >= spot.board.length) continue;
      const then = spot.board.slice(0, b.boardLen);
      const bar = continueBar(b.betToPot);
      const combos: typeof cur.combos = [];
      const weights: number[] = [];
      let total = 0;
      for (let i = 0; i < cur.combos.length; i++) {
        const [x, y] = cur.combos[i];
        if (continueValue(x, y, then, 5 - then.length) < bar - 1e-9) continue;
        combos.push(cur.combos[i]);
        weights.push(cur.weights[i]);
        total += cur.weights[i];
      }
      // Same fallback idea as `narrow` in the range model: a cut that leaves
      // almost nothing is a model failure, not a read.
      if (combos.length < 6 || total < floorW) continue;
      const cumulative = new Float64Array(weights.length);
      let run = 0;
      for (let i = 0; i < weights.length; i++) { run += weights[i]; cumulative[i] = run; }
      cur = { combos, weights, cumulative, totalWeight: run };
    }
    carried = cur.combos.length ? cur : null;
  }
  const bettingExpansion = bettingInput
    ? bettingRange(carried ? { ...bettingInput, expanded: carried } : bettingInput)
    : null;

  /**
   * The narrowed betting range belongs to the player who BET — and to nobody else.
   *
   * It used to be filled across every villain: `new Array(villains).fill(...)`.
   * One player bets, and hero was then required to beat that same top-of-range
   * holding from all of them at once. Heads-up it made no difference, which is
   * why it survived; multiway it compounded, and the more players in the pot the
   * more certain the model became that hero was drawing dead.
   *
   * Measured on a real hand from a session recording — JJ on Q-6-3-2 against two
   * villains, facing 5.3bb into 31.7bb. Raw equity against two random hands is
   * 53.1%. The model returned 14.1% against a required 14.3%, so it folded a
   * hand it was almost certainly ahead of, by two tenths of a percentage point.
   *
   * Everyone else keeps their ordinary range. That is not merely wider, it is
   * the honest read: a player who has not acted has told you nothing, and one
   * who called is not representing what the bettor is representing.
   */
  const expansions = bettingExpansion
    ? Array.from({ length: villains }, (_, i) => (i === 0 ? bettingExpansion : null))
    : carried
      ? [carried]
      : undefined;

  let mainRanges = readRanges(villainRange, villains, spot, {
    position: spot.villainPosition ?? null,
    seats: spot.seats,
    wasPreflopAggressor: spot.villainWasAggressor,
    calledPreflop: spot.villainCalledPreflop,
    calledThreeBet: spot.villainCalledThreeBet ?? false,
    streetAggression: spot.villainAggression,
    betToPot,
    street,
  });
  // PROTOTYPE — multiway, the players who did NOT bet. `villainRange` is
  // narrowed by this street's bet, and `readRanges` fills it across every
  // opponent: one player bets pot and the two others are priced as holding
  // TT+/AQs+ as well. The bettor's slot is overridden by `bettingExpansion`;
  // this gives everybody else the range they arrived with.
  if (PROTO().mwOthers && villains >= 2 && bettingInput) {
    mainRanges = mainRanges.map((r, i) => (i === 0 ? r : bettingInput.villain));
  }
  const eqResult = handEquity(spot.hero, spot.board, villains, {
    iterations: spot.simIterations ?? 15000,
    seed: spot.seed,
    // The read belongs to the player it is about, exactly as the betting
    // expansion above belongs to the player who bet. See `readRanges`.
    villainRanges: mainRanges,
    villainExpansions: expansions,
    timeBudgetMs: 350,
  });
  const eq = eqResult.equity;
  const spr = sprOf(eff, pot);
  const gate = valueGate(spot, villains);

  const strongDraw = strength.flushDraw === 'draw' || strength.flushDraw === 'nut-draw' || strength.straightDraw === 'open-ended';
  const anyDraw = strongDraw || strength.straightDraw === 'gutshot' || strength.flushDraw === 'backdoor';
  const streetsToCome = 5 - spot.board.length;
  const texture = analyseTexture(spot.board);

  const inPosition = spot.villainPosition ? isInPosition(spot.position, spot.villainPosition, spot.seats) : null;
  const realisation = realisationFactor(inPosition, streetsToCome);
  const calledRealisation = calledRealisationFactor(inPosition, streetsToCome);

  /** Equity against the part of their range that does not fold to this bet. */
  const equityWhenCalled = (model: ContinueModel): number => {
    if (!model.continuing) return eq;
    // PROTOTYPE — tier2-roadmap R7. The shipping line below prices "called" as
    // called by EVERY opponent at once, each holding the continuing slice. A
    // bet into two players is usually called by one of them. Mix over the
    // number of callers, binomial in the per-player continue fraction and
    // conditioned on at least one.
    if (PROTO().mwCalled && villains >= 2) {
      const c = Math.max(0.02, Math.min(0.98, model.continueFraction));
      let num = 0;
      let den = 0;
      let comb = 1;
      for (let k = 1; k <= villains; k++) {
        comb = (comb * (villains - k + 1)) / k;
        const p = comb * Math.pow(c, k) * Math.pow(1 - c, villains - k);
        if (p < 0.02 && k > 1) continue;
        const r = handEquity(spot.hero, spot.board, k, {
          iterations: Math.max(1500, Math.round((spot.simIterations ?? 15000) / 5)),
          seed: spot.seed,
          villainExpansions: new Array(k).fill(model.continuing),
          timeBudgetMs: 80,
        });
        if (r.samples <= 0) continue;
        num += p * r.equity;
        den += p;
      }
      if (den > 0) return num / den;
    }
    const r = handEquity(spot.hero, spot.board, villains, {
      iterations: Math.max(2000, Math.round((spot.simIterations ?? 15000) / 4)),
      seed: spot.seed,
      villainExpansions: new Array(villains).fill(model.continuing),
      timeBudgetMs: 120,
    });
    return r.samples > 0 ? r.equity : eq;
  };

  /**
   * Price a line that puts `total` in, wins `potIfFolded` outright when
   * everybody folds, and offers the last player a call at `ratio` of the pot.
   */
  const plan = (total: number, potIfFolded: number, ratio: number, fraction: number): BetPlan => {
    const model = modelResponse({
      villain: villainRange,
      // `carry: "eq"` keeps the shipping fold-equity split and only prices
      // hero's own equity (and what is faced) against the carried range.
      ...(carried && toCall <= 0 && PROTO().carry !== 'eq' ? { expanded: carried } : {}),
      hero: spot.hero,
      board: spot.board,
      betToPot: ratio,
      villains,
      observedFold:
        exploitReadHere && exploitReadHere.foldToCbet != null
          ? { foldToCbet: exploitReadHere.foldToCbet, hands: spot.villainObserved?.hands ?? 0, weight: exploitReadHere.weight }
          : null,
    });
    const raw = equityWhenCalled(model);
    const eqCalled = realiseEquity(raw, aheadOfCallersFactor(raw, calledRealisation));
    // PROTOTYPE — the full form of R7. The mixture above fixes the equity; the
    // payoff is also wrong multiway, because `evBet` wins "pot + one bet" however
    // many players called. With k callers hero wins the pot plus k bets and still
    // risks one. Bets only (a raise's callers owe different amounts).
    let evMulti: number | null = null;
    if (PROTO().mwCalled === 'ev' && villains >= 2 && toCall <= 0 && model.continuing) {
      const c = Math.max(0.02, Math.min(0.98, model.continueFraction));
      let acc = 0;
      let den = 0;
      let comb = 1;
      for (let k = 1; k <= villains; k++) {
        comb = (comb * (villains - k + 1)) / k;
        const p = comb * Math.pow(c, k) * Math.pow(1 - c, villains - k);
        if (p < 0.02 && k > 1) continue;
        const r = handEquity(spot.hero, spot.board, k, {
          iterations: Math.max(1500, Math.round((spot.simIterations ?? 15000) / 5)),
          seed: spot.seed,
          villainExpansions: new Array(k).fill(model.continuing),
          timeBudgetMs: 80,
        });
        if (r.samples <= 0) continue;
        const e = realiseEquity(r.equity, aheadOfCallersFactor(r.equity, calledRealisation));
        const rk = rakeFractionOf(spot, potIfFolded + total * (k + 1));
        acc += p * (e * (potIfFolded + k * total) * (1 - rk) - (1 - e) * total);
        den += p;
      }
      if (den > 0) {
        evMulti =
          model.foldEquity * potIfFolded * (1 - rakeIfUncontestedOf(spot, potIfFolded, street)) +
          (1 - model.foldEquity) * (acc / den);
      }
    }
    return {
      total,
      ev: evMulti ?? evBet(
        total,
        potIfFolded,
        model.foldEquity,
        eqCalled,
        rakeFractionOf(spot, potIfFolded + total * 2),
        rakeIfUncontestedOf(spot, potIfFolded, street),
      ),
      foldEquity: model.foldEquity,
      eqCalled: raw,
      fraction,
    };
  };

  let action: ActionKind;
  let sizeBB = 0;
  let ev = 0;
  // The response-model numbers behind whichever aggressive plan won, kept for
  // the recorder. Calls carry null: their model number is `eq` itself.
  let chosenModel: Decision['model'] = null;

  if (toCall > 0) {
    // ── Facing a bet ──────────────────────────────────────────────────────
    //
    // Calling is priced on realised equity rather than raw: a marginal hand out
    // of position with two cards to come does not get to show down every time
    // it was ahead when it called.
    const evC = evCall(realiseEquity(eq, realisation), pot, toCall, rakeFractionOf(spot, pot + toCall));

    const raiseTarget = clampBet(toCall + 0.65 * (pot + 2 * toCall), toCall * 2, eff);
    const raiseTo = tidyBet(commitSize(raiseTarget, eff, pot + raiseTarget * 2));
    // Villain is being asked for the raise *increment* into a pot that now
    // holds hero's whole raise. Hero risks the whole raise, and wins the pot as
    // it stood — which already includes the bet being raised.
    const raisePlan = plan(raiseTo, pot, betToPotRatio(raiseTo - toCall, pot + raiseTo), raiseTo / pot);
    const evR = raisePlan.ev;

    const bandOk = commitBandOk(strength, startEff, villains, texture.wetness);
    // Whether the CALL under consideration is a gated stack-off. `eq` is
    // already priced against the jam-narrowed value range when it is — the
    // `jam` flag above made sure of that — so the floor and the band are the
    // only questions left. A hand outside its band may still continue when it
    // beats even the value range with real room to spare: that is a cooler's
    // price, not a leak's.
    const commitFloorEq = commitCall ? commitFloor(toCall, pot, eff, streetsToCome >= 2 && toCall < eff) : 0;
    const commitBlocked = commitCall && (eq < commitFloorEq || (!bandOk && eq < commitFloorEq + 0.05));

    // ── Facing a raise, at any size ───────────────────────────────────────
    //
    // A raise from this pool is value: PFR 13.7, c-bet 35%, and about half of
    // its big-pot showdowns are two-pair-plus. The commitment gate only wakes
    // at 40% of the stack, and the 54s hand that stacked off at 56% via a
    // "small" raise showed the same mistake exists below it — so a raise over
    // a bet asks for a real hand at every size, not only at stack size.
    const facingRaiseHere = spot.villainAggression >= 2 && toCall >= 5;
    const raiseBandOk =
      strength.madeWithHoleCards &&
      (startEff <= 25
        ? strength.category >= 2 || /^(Overpair|Top pair)/.test(strength.label)
        : villains === 1
          ? strength.category >= 2
          : strength.category >= 3);
    // With the raise-narrowed range above, `eq` is already the honest number,
    // so most one-pair continues die on price and this overlay is the
    // backstop. The escape hatch is deliberate: a hand that clears the honest
    // price by ten points against the VALUE range is not bluff-catching, it
    // is beating value — folding it by class rule would be folding the best
    // hand on principle.
    const honestBlocked = facingRaiseHere && !raiseBandOk && !strongDraw && eq < required + 0.1;

    // ── The bluff-catcher barrel gate ─────────────────────────────────────
    //
    // The 60%-of-losses leak, addressed where it actually lives. A one-pair
    // hand calling a second or third barrel is calling almost entirely on the
    // bluff share of the model — and the bluff share is the least trustworthy
    // number in it, because it is theory-derived while this pool's barrels are
    // measured to be value-heavy. So the call has to survive the question the
    // model cannot fudge: if this is never a bluff, what do I beat? Equity
    // against the VALUE-ONLY slice must reach 60% of the price. A hand that
    // fails is winning only when villain is bluffing, priced by a bluff
    // frequency nobody measured. Draws are exempt (their equity is real
    // cards, not range guesses); so is anything two-pair-plus.
    let barrelBlocked = false;
    // Separate from `barrelBlocked` on purpose: that flag only ever stopped a
    // call, which is right for a bluff-catcher — folding rather than calling is
    // the whole question. A hand that is trapped must not be allowed to escape
    // by raising instead, so this one gates the value raise as well.
    let trapBlocked = false;
    const barrelsIn = spot.villainBarrels ?? 0;
    // ── Trap awareness ────────────────────────────────────────────────────
    //
    // The gate below asks the one question a bluff-frequency model cannot
    // fudge: if this is never a bluff, what do I beat? It is the right
    // question and it was asked of the wrong hands — only one-pair-or-worse,
    // only from a second barrel. The hands that cost real money are the ones
    // that look far too good to fold: the third-best flush on a monotone
    // board, top two after the straight got there, a set under a set. Those
    // are `category >= 2` and routinely arrive on the first bet, so nothing
    // ever asked them anything.
    //
    // `trapAwareness` widens the same test to every made hand facing real
    // money. The bar is deliberately lower for the strong classes than the
    // 0.6 the one-pair gate uses — a set folding whenever it is behind the
    // value range would fold most sets — and hands that are genuinely the nuts
    // are exempt outright, because "what do I beat" has the answer
    // "everything" and the arithmetic should not get a vote.
    const trapSense = Math.max(0, Math.min(1, tuningOf(spot).trapAwareness));
    const nutted = strength.category >= 6 || (strength.category >= 4 && texture.wetness < 0.45);
    const trapEligible =
      trapSense > 0 &&
      !nutted &&
      !strongDraw &&
      strength.category >= 2 &&
      toCall >= Math.max(3, pot * 0.25) &&
      (spot.villainAggression >= 2 || barrelsIn >= 1);
    // Scales with the class: two pair has to beat 45% of the value slice at
    // full sense, a set or straight 30%. Multiplied by the dial so a half
    // setting is a half-sized ask rather than an on/off switch.
    const trapFloor = trapSense * (strength.category >= 4 ? 0.3 : strength.category >= 3 ? 0.38 : 0.45);
    if (trapEligible && bettingInput) {
      const valueSlice = bettingRange({ ...bettingInput, valueOnly: true });
      if (valueSlice) {
        const vsValue = handEquity(spot.hero, spot.board, villains, {
          iterations: Math.max(2000, Math.round((spot.simIterations ?? 15000) / 4)),
          seed: spot.seed,
          villainRanges: readRanges(villainRange, villains, spot, {
            position: spot.villainPosition ?? null,
            seats: spot.seats,
            wasPreflopAggressor: spot.villainWasAggressor,
            calledPreflop: spot.villainCalledPreflop,
            calledThreeBet: spot.villainCalledThreeBet ?? false,
            streetAggression: spot.villainAggression,
            betToPot,
            street,
          }),
          villainExpansions: Array.from({ length: villains }, (_, i) => (i === 0 ? valueSlice : null)),
          timeBudgetMs: 120,
        });
        if (vsValue.samples > 0 && vsValue.equity < trapFloor) {
          trapBlocked = true;
          reasons.push(
            `${strength.label} looks strong, but against the value half of this line it wins only ` +
              `${(vsValue.equity * 100).toFixed(1)}% — ${villains === 1 ? 'this player' : 'somebody here'} is representing a hand that has it beaten, ` +
              `and the board supports the story. Getting out while it is cheap.`,
          );
          alternatives.push({ action: 'CALL', sizeBB: toCall, ev: 0, note: 'the price-only line' });
        }
      }
    }
    if (!trapBlocked && !commitBlocked && !honestBlocked && barrelsIn >= 2 && toCall >= 4 && strength.category <= 1 && !strongDraw && bettingInput) {
      const valueSlice = bettingRange({ ...bettingInput, valueOnly: true });
      if (valueSlice) {
        const vsValue = handEquity(spot.hero, spot.board, villains, {
          iterations: Math.max(2000, Math.round((spot.simIterations ?? 15000) / 4)),
          seed: spot.seed,
          villainRanges: readRanges(villainRange, villains, spot, {
            position: spot.villainPosition ?? null,
            seats: spot.seats,
            wasPreflopAggressor: spot.villainWasAggressor,
            calledPreflop: spot.villainCalledPreflop,
            calledThreeBet: spot.villainCalledThreeBet ?? false,
            streetAggression: spot.villainAggression,
            betToPot,
            street,
          }),
          villainExpansions: Array.from({ length: villains }, (_, i) => (i === 0 ? valueSlice : null)),
          timeBudgetMs: 120,
        });
        if (vsValue.samples > 0 && vsValue.equity < required * 0.6) {
          barrelBlocked = true;
          reasons.push(
            `Barrel ${barrelsIn}: against the value half of this line ${strength.label} wins only ` +
              `${(vsValue.equity * 100).toFixed(1)}% — the call is funded entirely by modelled bluffs this pool does not make. Folding.`,
          );
        }
      }
    }

    const commitRaise = committed + raiseTo >= Math.max(COMMIT_MIN_BB, COMMIT_TRIGGER_FRAC * Math.max(1, startEff));
    const canRaiseForValue =
      eq >= gate + 0.04 &&
      strength.category >= 2 &&
      // Raising a hand the value slice has beaten is the same mistake as
      // calling it, only more expensive.
      !trapBlocked &&
      // A value raise that commits the stack has to actually want the call.
      !(commitRaise && !bandOk && raisePlan.eqCalled < 0.45);
    // A raise that never gets a fold is not a semi-bluff, it is a value bet
    // made with a draw — the gate this replaced let 88 jam 70bb at 22% equity
    // while its own model said villain folds 2% of the time. All-in raises ask
    // for more, because there is no later street to get un-stuck on.
    const canSemiBluff =
      strongDraw &&
      streetsToCome >= 1 &&
      spot.style !== 'conservative' &&
      evR > evC &&
      raisePlan.foldEquity >= (raiseTo >= eff ? 0.35 : 0.25) &&
      // Deep stacks do not get semi-bluff-jammed into this pool, and no
      // semi-bluff risks multiples of the pot on fold equity against players
      // who call inelastically — Qh8h once jammed 115bb into a 42bb pot at
      // 47%, the single biggest recorded loss.
      !(startEff > 100 && raiseTo >= eff * 0.9) &&
      !(commitRaise && raiseTo > pot * 1.5 && raisePlan.eqCalled < 0.5);

    if (eff <= 0.01) {
      action = 'CALL';
      sizeBB = toCall;
      ev = evC;
      reasons.push('You are already all-in for less — this is a call by default.');
    } else if (canRaiseForValue && evR > evC) {
      action = raiseTo >= eff ? 'ALL-IN' : 'RAISE';
      sizeBB = Math.min(raiseTo, eff);
      ev = evR;
      chosenModel = { foldEquity: raisePlan.foldEquity, eqCalled: raisePlan.eqCalled };
      reasons.push(`${strength.label} is ahead of their betting range ${(eq * 100).toFixed(1)}% of the time — raise for value.`);
      reasons.push(
        `Raising still gets called by ${((1 - raisePlan.foldEquity) * 100).toFixed(0)}% of it, and you beat that ${(raisePlan.eqCalled * 100).toFixed(0)}% of the time.`,
      );
      alternatives.push({ action: 'CALL', sizeBB: toCall, ev: evC, note: 'flatting keeps their bluffs in' });
    } else if (canSemiBluff) {
      action = raiseTo >= eff ? 'ALL-IN' : 'RAISE';
      sizeBB = Math.min(raiseTo, eff);
      ev = evR;
      chosenModel = { foldEquity: raisePlan.foldEquity, eqCalled: raisePlan.eqCalled };
      reasons.push(
        `Semi-bluff: ${strength.label} has ${strength.outs} outs, and the raise folds out ${(raisePlan.foldEquity * 100).toFixed(0)}% of their betting range.`,
      );
      alternatives.push({ action: 'CALL', sizeBB: toCall, ev: evC, note: 'the lower-variance line' });
    } else if (evC > 0 && !commitBlocked && !honestBlocked && !barrelBlocked && !trapBlocked) {
      action = 'CALL';
      sizeBB = toCall;
      ev = evC;
      reasons.push(
        `${(eq * 100).toFixed(1)}% equity against ${(rangePercent(villainRange) * 100).toFixed(0)}% of hands, ` +
          `and you need ${(required * 100).toFixed(0)}% to call a ${(betToPot * 100).toFixed(0)}%-pot bet.`,
      );
      if (strength.outs > 0 && streetsToCome > 0) {
        reasons.push(`${strength.outs} outs with ${streetsToCome} card${streetsToCome > 1 ? 's' : ''} to come.`);
      }
      alternatives.push({ action: 'FOLD', sizeBB: 0, ev: 0 });
    } else {
      // Implied odds rescue: a big draw with money behind is worth a call the
      // direct price does not justify, because the times it hits it gets paid.
      //
      // The allowance is a flat couple of blinds, not a fraction of the bet —
      // scaling with `toCall` meant a bigger villain bet licensed a bigger
      // losing call, and 76s once called a 348%-pot overbet at 41% against 44%
      // for -109bb on exactly that arithmetic. And no implied odds survive an
      // overbet: the money "behind" has mostly already gone in.
      // PROTOTYPE — implied odds that scale with what is behind. The shipping
      // allowance is a flat two blinds. Here: chance of hitting on the next
      // card x a further bet of `implied` x the pot that can still be won.
      const ioFrac = Number(PROTO().implied) || 0;
      const ioAllowance =
        ioFrac > 0
          ? Math.max(
              Math.min(toCall * 0.35, 2),
              Math.min(1, (strength.outs * 2) / 100) * ioFrac * Math.max(0, Math.min(eff - toCall, pot + toCall)),
            )
          : Math.min(toCall * 0.35, 2);
      const impliedRescue = strongDraw && streetsToCome >= 1 && spr >= 2.5 && betToPot <= 1.2 && evC > -ioAllowance;
      if (impliedRescue && spot.style !== 'conservative' && !commitBlocked && !honestBlocked && !barrelBlocked) {
        action = 'CALL';
        sizeBB = toCall;
        ev = evC;
        reasons.push(`Direct odds are ${(required * 100).toFixed(0)}% against ${(eq * 100).toFixed(1)}% equity, but with ${spr.toFixed(1)} SPR behind the implied odds on a ${strength.outs}-out draw close the gap.`);
      } else {
        action = 'FOLD';
        sizeBB = 0;
        ev = 0;
        if (commitBlocked) {
          reasons.push(
            `Calling puts ${(committed + toCall).toFixed(0)}bb of a ${startEff.toFixed(0)}bb stack in, so this prices as a stack-off against the hands that actually bet this big: ` +
              `${(eq * 100).toFixed(1)}% equity against a ${(commitFloorEq * 100).toFixed(0)}% price${bandOk ? '' : `, and ${strength.label} is not a hand that stacks off at this depth`}. Folding.`,
          );
          if (evC > 0) alternatives.push({ action: 'CALL', sizeBB: toCall, ev: evC, note: 'the incremental price said call; the commitment said no' });
        } else if (honestBlocked && evC > 0) {
          reasons.push(
            `They raised over a bet, and a raise from this pool is a value hand — ${strength.label} is a bluff-catcher against it, not a continue. Folding and keeping the ${eff.toFixed(0)}bb behind.`,
          );
          alternatives.push({ action: 'CALL', sizeBB: toCall, ev: evC, note: 'the model priced their raise like a bet; the pool does not bluff-raise' });
        } else {
          reasons.push(`You need ${(required * 100).toFixed(0)}% to continue and have ${(eq * 100).toFixed(1)}% — calling loses ${Math.abs(evC).toFixed(2)}bb on average.`);
          alternatives.push({ action: 'CALL', sizeBB: toCall, ev: evC });
        }
      }
    }
  } else {
    // ── Checked to hero ───────────────────────────────────────────────────
    //
    // This branch used to ask one question — "is my hand good enough to bet?" —
    // and so it never bet anything that was not already winning. That threw
    // away the whole of the continuation bet: a raise before the flop and an
    // ace-high board is a pot you take away most of the time you ask for it,
    // with any two cards, and the engine was checking it back every time.
    //
    // The question now is the one that actually decides it: is betting worth
    // more than checking? Checking is not worth nothing — it keeps the hand's
    // equity in a pot that already exists — so that is what a bet has to beat.
    const evCheck = realiseEquity(eq, realisation) * pot;

    const fractions = candidateFractions(texture, streetsToCome, eq, gate);
    const plans: BetPlan[] = [];
    for (const fraction of fractions) {
      const size = tidyBet(clampBet(pot * fraction, Math.min(1, eff), eff));
      if (size <= 0) continue;
      // Getting the whole stack in as a bluff is not a bet size, it is a
      // different hand. Value can jam; air may not.
      if (size >= eff && eq < 0.5) continue;
      plans.push(plan(size, pot, size / pot, fraction));
    }
    plans.sort((x, y) => y.ev - x.ev);
    const best = plans[0] ?? null;

    // How much better than checking a bet has to look before it is taken.
    // Betting without the initiative is a donk bet into the range that raised,
    // and it needs a better reason than a rounding difference; every extra
    // opponent is another hand that has to fold for the bet to work.
    //
    // Initiative cuts the other way too. The old margin only ever penalised —
    // no initiative cost 6% of the pot, having it earned nothing — and with the
    // response model already conservative about folds, the recorded result was
    // a 19.6% c-bet rate and 255 checks reasoned "fold equity is not enough",
    // 56 of them while ahead. A raiser's range owns the board's big cards, so
    // having the initiative (or a prior street already barrelled and called)
    // is worth a real discount.
    const styleMargin = tuningOf(spot).betMargin;
    const hasInitiative = spot.heroWasAggressor === true || spot.heroBetPriorStreet === true;
    const initiativeMargin = hasInitiative ? -0.02 : spot.heroWasAggressor === false ? 0.06 : 0;

    // ...but none of that reasoning applies to a hand that beats the callers.
    //
    // Every term in the margin prices the risk in a bet that needs folds: a
    // donk into the raiser's range needs them, and each extra opponent is
    // another player who has to find one. When hero is ahead of the range that
    // calls, both costs invert — a caller who is behind is the entire point of
    // the bet, and a second one is better than the first. Charging a value hand
    // 9% of the pot to bet is asking it to prove something that is not in
    // question.
    //
    // Left in, it checked a made straight on the river, heads-up, into a
    // 132.5bb pot: the model scored betting 137.56bb against 126.73bb for
    // checking — a 10.8bb edge — and the margin demanded 11.9bb. The reason
    // string it printed said betting was worth more, and it checked anyway. 80
    // of 581 recorded free-bet spots were checked holding better than 55%
    // equity, including flopped sets and made straights.
    //
    // `eqCalled` is the honest test and it is already computed: it is hero's
    // equity against the part of their range that does not fold. Above 50%,
    // this is a value bet by definition.
    //
    // Only the *penalties* are waived — the donk penalty and the per-opponent
    // one. The initiative discount is kept, and keeping it is not a detail: a
    // first attempt substituted the style margin outright, which for a value
    // hand holding the initiative meant 3% of pot where the old rule charged
    // 1%, and it turned two recorded value bets into checks. Written this way
    // the margin can only ever fall, so this can add value bets and never
    // remove one. The style margin survives in every branch, so a bet still has
    // to beat checking by more than rounding.
    const valueBet = best !== null && best.eqCalled >= 0.5;
    const donkPenalty = valueBet ? 0 : Math.max(0, initiativeMargin);
    const crowdPenalty = valueBet ? 0 : Math.max(0, villains - 1) * 0.03;
    // The user's dial, and the only place it touches a price. Value bets are
    // excluded deliberately: a hand ahead of the calling range is already being
    // bet, and discounting it further would only make it bet *bigger*, which is
    // not what a bluff dial is for.
    const relief = bluffRelief(spot.bluff);
    const bluffRelieved = valueBet ? 0 : relief.marginRelief;
    const margin = pot * (styleMargin + Math.min(0, initiativeMargin) + donkPenalty + crowdPenalty - bluffRelieved);

    // A value hand on the turn or river, heads-up, bets unless checking is
    // *clearly* better — the model's coin flip goes to the bet.
    //
    // The response model scores these as a wash. Recorded: 8dTc on 6c9d7c7d8h,
    // 88% equity, "betting 33% is worth 33.82bb against 33.78bb for checking";
    // AK on AsJsKc8d3h at 84%, 70.07 against 69.80; a pair of sevens at 72%,
    // 8.38 against 8.97. The margin then decides, and it decides check. What
    // makes the two lines look equal is the call branch: the continuing range
    // is modelled as the strong part of what checked, so being called scores
    // below checking and only the fold branch pays for the bet.
    //
    // The pool does not call like that. Across 9,577 hands on 1.6.0 and 1.7.0,
    // heads-up on the river with nobody having bet and 65-80% equity, the bets
    // made +10.0bb a hand (23) and the checks +1.2 (17); at 80%+, +13.5 (74)
    // against three checks. Turn, same cut: +7.3 (42) against +0.7 (18). The
    // checks also did what the check EV never prices: seven of twenty strong
    // river checks then faced a bet and folded, at -8.3bb each. Selection
    // biased — the engine bet where the model liked it — but a gap of nine big
    // blinds a hand across 150 spots is not the selection.
    //
    // So the bar is not "beat checking by the margin" but "not lose to it by
    // more than a twentieth of the pot". `valueBet` (ahead of the callers) and
    // `eq >= gate` (ahead of the range) both have to hold, so this cannot add a
    // bluff or a thin stab; it can only turn a checked value hand into a bet.
    // Heads-up only: multiway the check EV is honest, one caller is not the
    // whole field. Flop untouched — there the gap was a bb and inside its
    // error bar, and two streets of play still separate a bet from its result.
    const valueTolerance =
      valueBet && villains === 1 && (street === 'turn' || street === 'river') && eq >= gate ? pot * 0.05 : 0;

    // The continuation bet the response model cannot find on its own: heads-up
    // as the raiser on a dry, static board, betting small with the entire range
    // is the simplification solvers themselves converge on, and the pool this
    // plays against overfolds to it. The model's fold estimates are built to be
    // conservative, so this node takes the chart answer instead of the margin
    // test — a small model-EV deficit is accepted on purpose.
    const rangeBet =
      spot.heroWasAggressor === true &&
      street === 'flop' &&
      villains === 1 &&
      texture.wetness <= 0.4 &&
      texture.aggressorAdvantage >= 0.05;
    const smallest = plans.length ? plans.reduce((m, p) => (p.fraction < m.fraction ? p : m)) : null;

    // The mirror image of the range bet: bluff-donking into the preflop raiser
    // on the board that favours *their* range. The fold-equity model prices the
    // stab against their arrival range and likes it, but this is the one bet no
    // pool under-defends — they c-bet, raise, and float it with the range
    // advantage the board just handed them. Value bets and real draws still go
    // in; pure air checks and keeps the pot small.
    const donkAir =
      !hasInitiative &&
      spot.villainWasAggressor &&
      texture.aggressorAdvantage >= 0.1 &&
      eq < relief.donkAirFloor &&
      !strongDraw;

    // Bluffing naked air into two or more players is a spew the fold-equity model
    // talks itself into: it prices each villain folding and multiplies, but they
    // do not fold in lockstep, one caller leaves hero betting the worst hand, and
    // a flop stab with nothing to follow up gives up by the turn anyway. King-high
    // into three players on 8-6-2 for 45% of the pot — then folding — was a 16bb
    // hand. Value bets clear this by equity; real draws are exempt; only genuine
    // air into a crowd is stopped.
    const multiwayAir = villains >= 2 && eq < relief.multiwayAirFloor && !strongDraw;

    // ── Slowplaying a monster ─────────────────────────────────────────────
    //
    // A bot that opens wider gets to more flops with more hands, and it also
    // gets there holding the occasional monster against opponents who have seen
    // it bet every single time it liked its hand. This checks some of them back.
    //
    // Narrow on purpose, because a slowplay is only ever a small gain and a
    // large risk. It needs all of: the initiative, one opponent, a board that
    // cannot realistically improve against hero (no flush, no open-ended
    // straight), a hand at trips or better — or an overpair on a board with no
    // broadway — and enough stack behind for the check to buy a street it could
    // not otherwise win. On the river it never fires: there is no later street
    // to collect on, so a check there is simply a bet not made.
    //
    // The coin is a hash of the seed and the cards rather than a live random,
    // so a replay, a duplicate-deal simulation and a test all see the same
    // choice for the same hand.
    const slowplayRate = Math.max(0, Math.min(0.6, tuningOf(spot).slowplay));
    const safeBoard = texture.wetness < 0.4 && strength.flushDraw === 'none' && strength.straightDraw !== 'open-ended';
    const monster =
      strength.madeWithHoleCards && (strength.category >= 3 || (strength.category === 2 && /^Overpair/.test(strength.label)));
    const slowplay =
      slowplayRate > 0 &&
      spot.heroWasAggressor === true &&
      villains === 1 &&
      street !== 'river' &&
      streetsToCome >= 1 &&
      monster &&
      safeBoard &&
      spr >= 3 &&
      spotCoin(spot, 0x5104) < slowplayRate;

    if (slowplay) {
      action = 'CHECK';
      sizeBB = 0;
      ev = evCheck;
      reasons.push(
        `${strength.label} on a board that cannot run them down — checking it back. They have seen this bet every ` +
          `time it was good, so the check is worth more than the ${(Math.max(0, (best?.ev ?? 0) - evCheck)).toFixed(2)}bb the bet is modelled to make.`,
      );
      if (best) alternatives.push({ action: 'BET', sizeBB: best.total, ev: best.ev, note: `the straightforward value bet (checked back ${(slowplayRate * 100).toFixed(0)}% of the time)` });
    } else if (!donkAir && !multiwayAir && best && best.ev > evCheck + margin - valueTolerance) {
      action = best.total >= eff ? 'ALL-IN' : 'BET';
      sizeBB = Math.min(best.total, eff);
      ev = best.ev;
      chosenModel = { foldEquity: best.foldEquity, eqCalled: best.eqCalled };

      const board = describeTexture(texture);
      // The sentence is chosen by what the bet is priced on. `eq` is hero
      // against the whole range; `best.eqCalled` is hero against the part of
      // it the model says continues, and that is the number the bet's EV
      // actually runs on. Choosing "value" by `eq` alone described a bet with
      // 20% when called as thin value: the EV was fold equity, and the words
      // said the opposite.
      if (best.eqCalled >= 0.5 && eq >= gate) {
        reasons.push(`${strength.label} is good ${(eq * 100).toFixed(1)}% of the time here — bet for value.`);
      } else if (best.eqCalled >= 0.4 && eq >= gate - 0.12 && villains === 1) {
        reasons.push(
          `${strength.label} is ahead often enough for a thin value bet: ${(best.fraction * 100).toFixed(0)}% of the pot, ` +
            `and it is ${(best.eqCalled * 100).toFixed(0)}% against the hands that call.`,
        );
      } else if (strongDraw) {
        reasons.push(`Semi-bluff with ${strength.outs} outs: you either take it down now or improve to the best hand.`);
      } else {
        reasons.push(
          `${board ? `A ${board} board` : 'This board'} folds out ${(best.foldEquity * 100).toFixed(0)}% of ` +
            `${villains > 1 ? 'their ranges' : 'their range'} to ${(best.fraction * 100).toFixed(0)}% of the pot` +
            `${spot.heroWasAggressor ? ', and you are the one who raised before the flop' : ''}.`,
        );
      }
      if (best.foldEquity < 0.9) {
        reasons.push(`When it is called you have ${(best.eqCalled * 100).toFixed(0)}% against what continues.`);
      }
      alternatives.push({
        action: 'CHECK',
        sizeBB: 0,
        ev: evCheck,
        note: eq >= gate ? 'pot control if they are never folding worse' : 'give up on this street',
      });
    } else if (rangeBet && smallest && smallest.total < eff && smallest.ev > evCheck - pot * 0.05) {
      action = 'BET';
      sizeBB = smallest.total;
      ev = smallest.ev;
      chosenModel = { foldEquity: smallest.foldEquity, eqCalled: smallest.eqCalled };
      const board = describeTexture(texture);
      reasons.push(
        `You raised preflop and this ${board || 'dry'} board belongs to your range — ` +
          `${(smallest.fraction * 100).toFixed(0)}% of the pot with everything takes it down now or sets up the turn.`,
      );
      alternatives.push({ action: 'CHECK', sizeBB: 0, ev: evCheck, note: 'checking the range back instead' });
    } else {
      action = 'CHECK';
      sizeBB = 0;
      ev = evCheck;
      // The bet that lost to checking, on the record with its number, so a
      // replay can re-score every bet-or-check decision without re-solving.
      if (best) {
        alternatives.push({
          action: best.total >= eff ? 'ALL-IN' : 'BET',
          sizeBB: Math.min(best.total, eff),
          ev: best.ev,
          note: 'the best bet the model found',
        });
      }
      if (multiwayAir) {
        reasons.push(
          `${strength.label} at ${(eq * 100).toFixed(0)}% against ${villains} players is a check — bluffing air into a multiway pot needs everyone to fold at once, and one caller leaves you betting the worst hand.`,
        );
      } else if (best) {
        reasons.push(
          `Betting ${(best.fraction * 100).toFixed(0)}% is worth ${best.ev.toFixed(2)}bb against ${evCheck.toFixed(2)}bb for checking — ` +
            `${(best.foldEquity * 100).toFixed(0)}% fold equity is not enough to bet into this range.`,
        );
      } else {
        reasons.push(
          anyDraw
            ? `${strength.label} — check and take the free card rather than bet into a range that continues too often.`
            : `${strength.label} is not strong enough to bet and has little to protect. Check.`,
        );
      }
      if (best && best.ev > 0) {
        alternatives.push({ action: 'BET', sizeBB: best.total, ev: best.ev, note: 'if they fold more than this assumes' });
      }
    }
  }

  if (spr < 1 && (action === 'BET' || action === 'RAISE')) {
    reasons.push(`SPR is ${spr.toFixed(1)} — this pot is already committed, so the bet is effectively for stacks.`);
  }

  return finish(spot, street, action, sizeBB, eqResult, required, ev, strength, villainRange, reasons, alternatives, started, villainRange.label, 1, {
    model: chosenModel,
    betToPot,
    barrels: spot.villainBarrels ?? 0,
  });
}

/**
 * The bet sizes worth pricing on this board, as fractions of the pot.
 *
 * Two, not the whole slider. Every extra candidate is another range split and
 * another equity solve, and the difference between 55% and 60% of the pot is
 * not a difference anybody can defend — whereas the difference between a third
 * and three quarters is the whole of the strategy.
 */
function candidateFractions(
  texture: ReturnType<typeof analyseTexture>,
  streetsToCome: number,
  equity: number,
  gate: number,
): number[] {
  const shaped = textureBetFraction(texture, streetsToCome);
  const out = [0.33];
  if (Math.abs(shaped - 0.33) > 0.08) out.push(shaped);
  // A hand that wants to be all-in by the river has to start building now, and
  // a third of the pot on the flop does not get there.
  if (equity >= gate + 0.15 && streetsToCome >= 1 && !out.some((f) => f >= 0.7)) out.push(0.75);
  return out;
}

// ── Shared tail ───────────────────────────────────────────────────────────

function finish(
  spot: Spot,
  street: Street,
  action: ActionKind,
  sizeBB: number,
  eq: { equity: number; exact: boolean; samples: number },
  required: number,
  ev: number,
  strength: HandStrength,
  villainRange: Range,
  reasons: string[],
  alternatives: DecisionOption[],
  started: number,
  chartName: string,
  chartWeight: number,
  extras?: { model: Decision['model']; betToPot: number; barrels: number },
): Decision {
  // Folding for nothing is never the answer.
  //
  // When there is no bet to call, checking is free and can only gain: you keep
  // every hand's equity, you see the next card, you might win at showdown.
  // Folding instead gives all of that away to save nothing at all. There is no
  // hand and no position where it is right, so it is ruled out here rather than
  // guarded for at each of the places a fold can be reached — the preflop path
  // only caught it in the big blind, which left every other seat able to muck a
  // free flop, and the client itself had to step in and ask whether we were
  // sure.
  if (action === 'FOLD' && spot.toCallBB <= 0) {
    action = 'CHECK';
    sizeBB = 0;
    reasons.push('There is no bet to you, so checking is free — folding here would give up the hand for nothing.');
  }

  // Confidence is how far this decision sits from being a coin flip, scaled
  // down by anything shaky about the inputs.
  //
  // It used to be a weighted blend of four terms: read quality, decisiveness,
  // simulation sample size and chart coverage. That was right when the table
  // was read by OCR off a screenshot and `readConfidence` genuinely varied.
  // Since the read became exact DOM text it is always 1, and so are the sample
  // and chart terms in most spots — three of the four weights, 75% of the
  // number, pinned to a constant. The arithmetic then confined confidence to
  // 0.86–0.99, and 881 recorded decisions bear that out exactly: the lowest
  // ever produced was 0.838. A `minConfidence` floor of 0.75 could not reject a
  // single one of them, and neither could 0.5. The safety valve was welded open
  // and nothing said so.
  //
  // So the varying quantity leads now. `margin` is the distance between the
  // equity held and the equity the price demands — the honest measure of "is
  // this close?" — and it has real spread in the same data: a hundredth of a
  // percent at the first percentile, 0.135 at the median, 0.24 at the
  // seventy-fifth. Twenty points of equity is treated as fully decisive; that
  // is far past any spot worth hesitating over.
  //
  // The quality terms are kept, but as a ceiling rather than as ballast: the
  // weakest of them caps the result, so a poor read or a thin simulation still
  // drags confidence down the way it always should have, while a clean read of
  // a genuinely marginal spot is no longer flattered by three constants.
  const margin = Math.abs(eq.equity - required);
  let decisiveness = Math.min(1, margin / 0.2);
  // The margin describes a *priced* decision — call or fold against a bet. An
  // aggressive action was chosen by a different comparison entirely: the chart
  // preflop, the bet-versus-check EV race postflop. For those the equity-to-
  // price distance is coincidence — a 3-bet's multiway equity routinely sits
  // near pot odds it is not even being offered, and a river bluff is equity 0
  // against required 0, margin 0 — and reading that as "too close to call" had
  // the execution layer's edge floor folding solved raises (pocket tens among
  // them) and checking down every river bluff the engine finally found. A
  // chart raise is as decisive as its weight; a chosen bet already beat the
  // check by the margin the tuning demanded, which is no coin flip.
  if (action === 'BET' || action === 'RAISE' || action === 'ALL-IN') {
    decisiveness =
      street === 'preflop'
        ? Math.max(decisiveness, Math.min(1, Math.abs(chartWeight - 0.5) * 2))
        : Math.max(decisiveness, 0.5);
  }
  const sampleQuality = eq.exact ? 1 : Math.min(1, eq.samples / 12000);
  const chartQuality = street === 'preflop' ? Math.min(1, 0.55 + Math.abs(chartWeight - 0.5)) : 1;
  const quality = Math.min(spot.readConfidence, sampleQuality, chartQuality);
  const confidence = Math.max(0.01, Math.min(0.99, decisiveness * quality));

  if (spot.readConfidence < 0.7) {
    reasons.push(`Read confidence is ${(spot.readConfidence * 100).toFixed(0)}% — double-check the cards before acting on this.`);
  }

  return {
    action,
    sizeBB: Number(sizeBB.toFixed(2)),
    street,
    equity: eq.equity,
    requiredEquity: required,
    ev: Number(ev.toFixed(3)),
    spr: sprOf(spot.effectiveStackBB, Math.max(0.01, spot.potBB)),
    outs: strength.outs,
    handLabel: strength.label,
    villainRangeLabel: chartName || villainRange.label,
    villainRangePercent: rangePercent(villainRange),
    confidence,
    chartWeight: street === 'preflop' ? Math.max(0, Math.min(1, chartWeight)) : 1,
    reasons,
    alternatives,
    strength,
    exact: eq.exact,
    ms: Date.now() - started,
    model: extras?.model ?? null,
    betToPot: extras?.betToPot ?? 0,
    barrels: extras?.barrels ?? 0,
  };
}

/** One-line summary for the tray tooltip and Discord presence. */
export function summarise(d: Decision): string {
  const size = d.sizeBB > 0 && d.action !== 'CALL' ? ` ${d.sizeBB}bb` : '';
  return `${d.action}${size} · ${(d.equity * 100).toFixed(0)}% eq`;
}

/** Human-readable spot header, e.g. "Flop · A♠ K♦ 7♣ · pot 12bb". */
export function describeSpot(spot: Spot): string {
  const street = streetOf(spot.board);
  const board = spot.board.length ? ` · ${prettyCards(spot.board)}` : '';
  return `${street[0].toUpperCase()}${street.slice(1)}${board} · pot ${spot.potBB.toFixed(1)}bb`;
}
