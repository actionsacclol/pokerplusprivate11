/**
 * What villain does when you bet.
 *
 * Two numbers come out of this, and the engine was previously guessing both.
 *
 *  - **Fold equity** was `0.22 + betSize * 0.18`: a straight line that knew the
 *    size of the bet and nothing whatever about the board it was being made on.
 *    A third-pot stab at A-7-2 rainbow and the same stab at 9-8-7 two-tone got
 *    the same answer, when the first folds out most of a defending range and
 *    the second folds out almost none of it.
 *
 *  - **Equity when called** was equity against villain's *whole* range. But the
 *    part of their range that folds is exactly the part you beat, so measuring
 *    against all of it counts your winners twice: once as fold equity and again
 *    as showdown equity. Every value bet and every semi-bluff came out looking
 *    better than it is.
 *
 * Both are answered here by the same act — splitting villain's range on this
 * board into the hands that continue and the hands that do not. The fraction
 * that folds *is* the fold equity, and the hands left over *are* the range you
 * are called by.
 */

import type { Card } from './cards';
import { rankOf, suitOf } from './cards';
import { categoryOf, evaluate, PAIR, TWO_PAIR } from './evaluator';
import { expandRange, parseRange, type Combo, type ExpandedRange, type Range } from './ranges';

let anyTwo: Range | null = null;
/** Every starting hand at full weight, built once and reused. */
function anyTwoCards(): Range {
  if (!anyTwo) anyTwo = parseRange('random', 'Any two');
  return anyTwo;
}

export interface ContinueModel {
  /** Chance a single villain folds to this bet. */
  foldEquityOne: number;
  /** Chance *every* villain folds, which is what wins the pot outright. */
  foldEquity: number;
  /** Weighted share of one villain's range that continues. */
  continueFraction: number;
  /**
   * The part of the range that continues, pre-expanded and ready to hand
   * straight to `handEquity`. Null when the split leaves nothing — a range
   * fully blocked by the board, or a bet so large nothing calls it — in which
   * case the caller must fall back to the full range rather than treat "no
   * combos" as "no opposition".
   */
  continuing: ExpandedRange | null;
  /** Combos the split looked at, for diagnostics. */
  samples: number;
}

export interface ResponseInput {
  villain: Range;
  hero: Card[];
  board: Card[];
  /** Bet size as a fraction of the pot *before* the bet went in. */
  betToPot: number;
  villains: number;
}

/**
 * The part of a range that would *bet* this size on this board.
 *
 * The other half of the same idea, and the one that was missing. When hero
 * bets, `modelResponse` splits villain's range by what the board makes. When
 * villain bets, the engine did no such thing: it looked up a chart — "a
 * pot-sized bet means TT+, AQs+, AKo" — and priced hero's hand against that
 * regardless of what the five cards on the table had made possible.
 *
 * That is how a session lost a buy-in on one hand. Holding trip nines on
 * J-8-9-9-K against a pot-sized river jam, the engine assigned villain
 * TT+/AQs+/AKo, found trips ahead of it 82% of the time, and called off a
 * hundred blinds. Nobody jams a hundred blinds there with ace-king. The range
 * that actually bets is full houses, the queen-ten straight, and better nines —
 * and not one of those is in the chart, because the chart cannot see the board.
 *
 * So the range is ranked by what each holding is actually worth *on this
 * board*, using the same evaluator that settles the hand, and split into the
 * two things people bet: the top of the range for value, and a proportionate
 * slice of the bottom as bluffs. The middle checks, which is what makes a
 * betting range polarised in the first place.
 */
export interface BettingRangeInput {
  villain: Range;
  hero: Card[];
  board: Card[];
  /** Bet size as a fraction of the pot before it went in. */
  betToPot: number;
  /** Cards still to come; ranges are wider when there is more to draw to. */
  streetsToCome: number;
  /**
   * The bet puts a stack in. Pot fraction stops describing a jam — 56% of a
   * bloated pot is still every chip — and the pool bluff-jams turns and
   * rivers close to never, so the bluff share collapses regardless of what
   * the size-based discount would have said.
   */
  jam?: boolean;
  /**
   * The bet is a RAISE over someone's bet, not a first bet. A raise of `s`
   * pot is not a bet of `s` pot: the raiser saw aggression and put in more
   * anyway, which is a tighter statement at every size — and this pool
   * bluff-raises about as often as it bluff-jams, which is close to never.
   * Without this flag a check-raise was priced like a bet, hero's equity read
   * 77% against a range a third full of bluffs, and the engine then had to
   * fold by rule against numbers that said call — the fold was right and the
   * numbers were nonsense, which is worse than being wrong quietly.
   */
  raise?: boolean;
  /**
   * How hard to narrow, 0..1. 1 is the full model; lower widens the range the
   * bettor is assumed to hold, which is what stops hero folding every marginal
   * spot against a pool that bets more than the model expects. Defaults to 1,
   * so callers that do not care are unaffected.
   */
  tightness?: number;
}

/**
 * How much of a range bets for value at this size.
 *
 * Bigger bets are made by narrower ranges — that is the whole reason bet
 * sizing carries information. With cards to come the value range widens, since
 * hands that are not yet the best hand still bet to protect and to build.
 */
function valueFraction(betToPot: number, streetsToCome: number): number {
  const base = 0.34 - 0.16 * Math.min(betToPot, 2);
  const widened = base * (1 + 0.55 * Math.min(streetsToCome, 2));
  return Math.max(0.06, Math.min(0.7, widened));
}

export function bettingRange(input: BettingRangeInput): ExpandedRange | null {
  const { villain, hero, board, betToPot, streetsToCome } = input;
  // Widening the value fraction is what "less tight" means: a bettor who shows
  // up with more of their range is a bettor whose bet says less.
  const tightness = Math.max(0.2, Math.min(1, input.tightness ?? 1));
  if (board.length < 3) return null;

  const dead: Card[] = [...hero, ...board];
  let expanded = expandRange(villain, dead);
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) {
    expanded = expandRange(anyTwoCards(), dead);
  }
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) return null;

  // Rank by the hand each combo actually makes, not by how the hand looked
  // before the flop. This is the step the chart lookup cannot do.
  const scored = expanded.combos.map((combo, i) => {
    const all: Card[] = [combo[0], combo[1], ...board];
    return { combo, weight: expanded.weights[i], score: evaluate(all, all.length) };
  });
  scored.sort((a, b) => b.score - a.score);

  const total = expanded.totalWeight;
  // A raise concentrates the value range: raising `s` reads like betting
  // roughly 1.7·s. Applied as a factor rather than remapping the size so the
  // bluff ratio below still keys on the actual price hero is being asked.
  const raiseSqueeze = input.raise ? 0.6 : 1;
  const valueTarget = total * Math.min(0.95, (valueFraction(betToPot, streetsToCome) * raiseSqueeze) / tightness);
  // The classic indifference ratio: against a bet of `s` times the pot, a
  // balanced bettor shows up with s/(1+2s) bluffs, which is half as many
  // bluffs as value hands at pot size.
  //
  // Balanced is the wrong assumption exactly where it costs the most. Low-
  // stakes pools bluff small bets plenty and big bets almost never — the big
  // river bet is value nearly every time it happens — and pricing hero's
  // bluff-catchers against a full complement of theoretical bluffs is how the
  // engine called off stacks holding "81.8% equity" against ranges that held
  // no bluffs at all. River calls facing big bets ran 4-13 for -239bb on
  // phantom bluffs; the discount takes most of them out of the model.
  const s = Math.max(0.05, betToPot);
  const sizeDiscount = betToPot >= 1.5 ? 0.25 : betToPot >= 0.75 ? 0.45 : 1;
  const bluffDiscount = input.jam || input.raise ? Math.min(sizeDiscount, 0.3) : sizeDiscount;
  const bluffTarget = valueTarget * (s / (1 + s)) * bluffDiscount;

  const combos: Combo[] = [];
  const weights: number[] = [];

  let taken = 0;
  let vi = 0;
  for (; vi < scored.length && taken < valueTarget; vi++) {
    combos.push(scored[vi].combo);
    weights.push(scored[vi].weight);
    taken += scored[vi].weight;
  }

  // Bluffs come off the bottom — the hands with no showdown value, which are
  // the only ones with a reason to bluff. Anything already taken for value is
  // off limits, so a range too small to hold both simply bets its value.
  let bluffed = 0;
  for (let bi = scored.length - 1; bi >= vi && bluffed < bluffTarget; bi--) {
    combos.push(scored[bi].combo);
    weights.push(scored[bi].weight);
    bluffed += scored[bi].weight;
  }

  if (combos.length === 0) return null;

  const cumulative = new Float64Array(weights.length);
  let running = 0;
  for (let i = 0; i < weights.length; i++) {
    running += weights[i];
    cumulative[i] = running;
  }
  return { combos, weights, cumulative, totalWeight: running };
}

/**
 * How strong a hand has to be to continue against a bet of this size.
 *
 * A third of the pot is cheap enough that any pair and any draw pays it. A
 * pot-sized bet is not: marginal made hands start folding, and by the time the
 * bet is bigger than the pot only a real hand or a real draw is left. The bar
 * is on the same 0..1 scale `continueValue` returns.
 */
export function continueBar(betToPot: number): number {
  if (betToPot <= 0) return 0;
  return Math.max(0.25, Math.min(0.78, 0.28 + 0.32 * Math.min(betToPot, 1.6)));
}

/** True when the 13-bit rank mask contains a five-card run, wheel included. */
function hasStraight(mask: number): boolean {
  const m = ((mask << 1) | ((mask >> 12) & 1)) & 0x3fff;
  for (let hi = 13; hi >= 4; hi--) if (((m >> (hi - 4)) & 0x1f) === 0x1f) return true;
  return false;
}

/**
 * How much this exact holding wants to continue, 0..1.
 *
 * Deliberately absolute rather than relative to the rest of the range: it is
 * the board that decides whether a hand is worth a call, and reading it off
 * the board is what makes the answer move when the board does.
 */
export function continueValue(a: Card, b: Card, board: Card[], streetsToCome: number): number {
  const all: Card[] = [a, b, ...board];
  const score = evaluate(all, all.length);
  const category = categoryOf(score);

  if (category >= TWO_PAIR) return 1;

  const boardRanks = board.map(rankOf);
  const boardHigh = boardRanks.length ? Math.max(...boardRanks) : -1;

  if (category === PAIR) {
    const paired = (score >> 16) & 0xf;
    const heroRanks = [rankOf(a), rankOf(b)];
    const heroHasIt = heroRanks.includes(paired);
    if (heroHasIt) {
      const isPocket = heroRanks[0] === heroRanks[1];
      // The kicker matters, and giving every top pair one flat number meant it
      // did not: the whole band between a pot bet and an overbet folds out
      // exactly the weak-kicker top pairs, and with no resolution to separate
      // them the model reported the two bets as identical.
      const kicker = ((score >> 12) & 0xf) / 12;
      if (isPocket && paired > boardHigh) return 0.88 + (paired / 12) * 0.1; // overpair
      if (paired === boardHigh) return 0.72 + kicker * 0.12; // top pair
      const distinct = [...new Set(boardRanks)].sort((x, y) => y - x);
      if (paired === distinct[1]) return 0.52 + kicker * 0.1; // second pair
      return 0.38 + kicker * 0.08; // bottom pair, or an underpair to the board
    }
    // The pair is on the board and hero does not share it — this is a no-pair
    // hand wearing the board's clothes, and it must not be priced as a pair.
  }

  // ── No made hand worth the name: what is it drawing to? ─────────────────
  if (streetsToCome <= 0) {
    // On the river a draw is just a missing card. Only the two overcards are
    // worth anything, and only as a bluff-catcher's excuse.
    return 0.05;
  }

  const suitCounts = [0, 0, 0, 0];
  for (const c of all) suitCounts[suitOf(c)]++;
  const heroSuits = [suitOf(a), suitOf(b)];
  let flush = 0;
  for (const s of heroSuits) {
    if (suitCounts[s] === 4) {
      // The nut draw is a different hand from the eight-high one: it can raise,
      // and it is the last flush draw to fold to anything.
      const nut = (rankOf(a) === 12 && suitOf(a) === s) || (rankOf(b) === 12 && suitOf(b) === s);
      flush = Math.max(flush, nut ? 0.76 : 0.7);
    } else if (suitCounts[s] === 3 && streetsToCome >= 2) {
      flush = Math.max(flush, 0.2);
    }
  }

  const mask = all.reduce((m, c) => m | (1 << rankOf(c)), 0);
  let completers = 0;
  for (let r = 0; r < 13; r++) {
    if (mask & (1 << r)) continue;
    if (hasStraight(mask | (1 << r))) completers++;
  }
  const straight = completers >= 2 ? 0.6 : completers === 1 ? 0.36 : 0;

  const overcards = [rankOf(a), rankOf(b)].filter((r) => r > boardHigh).length;
  const high = overcards >= 2 ? 0.26 : overcards === 1 ? 0.13 : 0.04;

  const best = Math.max(flush, straight, high);
  // A hand with two ways to get there is a different hand from one with one.
  const combo = flush > 0 && straight > 0 ? 0.18 : 0;
  return Math.min(1, best + combo);
}

/**
 * Split villain's range on this board against a bet of this size.
 *
 * `hero` and `board` are removed as dead cards, so the split already accounts
 * for the combos hero's own hand blocks — which is the whole point of holding
 * the ace of the suit when you bet a flush board.
 */
export function modelResponse(input: ResponseInput): ContinueModel {
  const { villain, hero, board, betToPot, villains } = input;
  const dead: Card[] = [...hero, ...board];
  const streetsToCome = Math.max(0, 5 - board.length);

  // A range with nothing left in it is the absence of a read, not the presence
  // of a villain who never folds — and the equity solver already treats that
  // case as any two cards, so the split has to agree with it or the two halves
  // of the same decision are answering about different opponents.
  let expanded = expandRange(villain, dead);
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) {
    expanded = expandRange(anyTwoCards(), dead);
  }
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) {
    return { foldEquityOne: 0, foldEquity: 0, continueFraction: 1, continuing: null, samples: 0 };
  }

  const bar = continueBar(betToPot);
  const combos: Combo[] = [];
  const weights: number[] = [];
  let continuingWeight = 0;

  for (let i = 0; i < expanded.combos.length; i++) {
    const [a, b] = expanded.combos[i];
    const w = expanded.weights[i];
    // The epsilon is not decoration. Continue values land on round numbers and
    // so does the bar, and `0.28 + 0.32` is not 0.6 in binary — without it a
    // hand sitting exactly on the threshold is sorted by floating-point noise.
    if (continueValue(a, b, board, streetsToCome) < bar - 1e-9) continue;
    combos.push(expanded.combos[i]);
    weights.push(w);
    continuingWeight += w;
  }

  const continueFraction = continuingWeight / expanded.totalWeight;
  const foldEquityOne = Math.max(0, Math.min(0.95, 1 - continueFraction));
  // Every villain has to fold for the bet to win the pot outright. They do not
  // fold independently, though — the same board that misses one range tends to
  // miss the others, and a bet that folds the field's marginal hands folds them
  // everywhere at once — so the raw power `foldEquityOne^villains` is a floor,
  // not an estimate, and it priced multiway bets so pessimistically the engine
  // stopped making them. The damped exponent keeps heads-up untouched and
  // pulls three-way spots up from that floor.
  const foldEquity = Math.pow(foldEquityOne, 1 + 0.7 * (Math.max(1, villains) - 1));

  let continuing: ExpandedRange | null = null;
  if (combos.length > 0) {
    const cumulative = new Float64Array(weights.length);
    let total = 0;
    for (let i = 0; i < weights.length; i++) {
      total += weights[i];
      cumulative[i] = total;
    }
    continuing = { combos, weights, cumulative, totalWeight: total };
  }

  return {
    foldEquityOne,
    foldEquity,
    continueFraction,
    continuing,
    samples: expanded.combos.length,
  };
}
