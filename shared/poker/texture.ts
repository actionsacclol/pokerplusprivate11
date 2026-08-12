/**
 * Board texture, and what it means for whoever took the initiative.
 *
 * The engine used to price every postflop bet the same way — 60% of the pot,
 * 72% on the river, whatever the board was. That is the one input a real player
 * never ignores: A-7-2 rainbow and 9-8-7 with two hearts are not the same spot
 * with different cards in it, they are different strategies. A dry ace-high
 * flop belongs to whoever raised before it, and it can be attacked cheaply and
 * often; a middling connected board belongs to whoever called, and betting into
 * it is throwing money at a range that never folds.
 *
 * Nothing here decides anything on its own. It produces the two numbers the
 * decision engine could not previously compute — how *dynamic* the board is,
 * and who it *favours* — and those feed sizing and bet frequency.
 */

import { rankOf, suitOf, type Card } from './cards';

export interface BoardTexture {
  paired: boolean;
  /** Trips or better on the board itself. */
  tripsOnBoard: boolean;
  monotone: boolean;
  twoTone: boolean;
  rainbow: boolean;
  /** Highest board rank as an index 0..12; -1 preflop. */
  highRank: number;
  /** True when the board's high card is an ace or a king. */
  broadwayHigh: boolean;
  /** 0..1 — how much straight is already available on this board. */
  connectedness: number;
  /**
   * 0..1 — how often the next card changes who is winning. High on
   * flush-and-straight-heavy boards, low on paired and disconnected ones.
   */
  wetness: number;
  /**
   * How much this board favours the preflop aggressor's range over the
   * caller's, in [-1, 1].
   *
   * Positive means the raiser holds more of the strong hands the board makes:
   * ace- and king-high boards, because AA/AK/AQ live in a raising range and
   * not in a calling one. Negative means the caller does: middling connected
   * boards, which are made of exactly the suited connectors and small pairs a
   * raise-first-in range folds and a defending range keeps.
   */
  aggressorAdvantage: number;
}

/** The ten five-card rank windows a straight can occupy, ace high and low. */
const STRAIGHT_WINDOWS: number[][] = (() => {
  const windows: number[][] = [[12, 0, 1, 2, 3]]; // A-2-3-4-5
  for (let lo = 0; lo <= 8; lo++) windows.push([lo, lo + 1, lo + 2, lo + 3, lo + 4]);
  return windows;
})();

export function analyseTexture(board: Card[]): BoardTexture {
  if (board.length === 0) {
    return {
      paired: false,
      tripsOnBoard: false,
      monotone: false,
      twoTone: false,
      rainbow: true,
      highRank: -1,
      broadwayHigh: false,
      connectedness: 0,
      wetness: 0,
      aggressorAdvantage: 0,
    };
  }

  const rankCounts = new Map<number, number>();
  const suitCounts = [0, 0, 0, 0];
  for (const c of board) {
    rankCounts.set(rankOf(c), (rankCounts.get(rankOf(c)) ?? 0) + 1);
    suitCounts[suitOf(c)]++;
  }

  const maxRankCount = Math.max(...rankCounts.values());
  const maxSuitCount = Math.max(...suitCounts);
  const paired = maxRankCount >= 2;
  const tripsOnBoard = maxRankCount >= 3;
  const monotone = maxSuitCount >= 3;
  const twoTone = !monotone && maxSuitCount === 2;
  const rainbow = maxSuitCount <= 1;

  const ranks = [...rankCounts.keys()];
  const highRank = Math.max(...ranks);
  const broadwayHigh = highRank >= 11; // king or ace

  // How much of a straight is already on the table: the fullest five-rank
  // window. Three distinct ranks inside one window is a board somebody has a
  // straight or an open-ender on; two is ordinary; one is disconnected.
  let bestWindow = 0;
  for (const window of STRAIGHT_WINDOWS) {
    let n = 0;
    for (const r of window) if (rankCounts.has(r)) n++;
    if (n > bestWindow) bestWindow = n;
  }
  const connectedness = bestWindow >= 4 ? 1 : bestWindow === 3 ? 0.8 : bestWindow === 2 ? 0.35 : 0.05;

  // Wetness is "how much is still to be decided". A paired board takes some of
  // that back — the hands it makes are already made, and the cards that change
  // it are fewer.
  const flushHeat = monotone ? 0.45 : twoTone ? 0.22 : 0;
  const wetness = clamp01(connectedness * 0.55 + flushHeat + (paired ? -0.12 : 0) + (highRank <= 8 ? 0.08 : 0));

  // ── Who does this board belong to? ──────────────────────────────────────
  //
  // A raising range is top-heavy: aces, kings, broadway. A calling range is
  // middle-heavy: suited connectors, small pairs, the hands a raise folds.
  // So the board's high card is most of the answer, and its connectedness
  // takes some of it back — the more the board is made of cards a caller keeps
  // and a raiser folds, the less the raiser's nominal advantage is worth.
  let advantage = 0;
  if (highRank === 12) advantage += 0.38;
  else if (highRank === 11) advantage += 0.3;
  else if (highRank === 10) advantage += 0.18;
  else if (highRank === 9) advantage += 0.08;
  else advantage -= 0.18; // nine-high and below is the caller's board

  // A middling board with a second broadway card is less of a giveaway than a
  // board made entirely of the caller's cards.
  const middlingCards = ranks.filter((r) => r >= 3 && r <= 8).length;
  advantage -= middlingCards * 0.07;

  // Connected and monotone boards move the *nut* advantage toward whoever has
  // the wider range, which is the caller. Paired boards do the opposite: they
  // make fewer hands, and the ones they make favour the bigger cards.
  advantage -= connectedness * 0.2;
  if (monotone) advantage -= 0.1;
  if (paired && highRank >= 9) advantage += 0.12;

  return {
    paired,
    tripsOnBoard,
    monotone,
    twoTone,
    rainbow,
    highRank,
    broadwayHigh,
    connectedness,
    wetness,
    aggressorAdvantage: Math.max(-1, Math.min(1, advantage)),
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * The fraction of the pot to bet on this board, before any hand-specific
 * adjustment.
 *
 * Dry boards take a small bet: nothing is drawing, so there is nothing to
 * charge, and a third of the pot folds out just as much air as two thirds
 * would. Wet boards take a large one, because the hands that call are drawing
 * and every card they see for free is equity they did not pay for.
 */
export function textureBetFraction(texture: BoardTexture, streetsToCome: number): number {
  const base = 0.3 + texture.wetness * 0.55;
  // With cards still to come there is something to charge for. On the river
  // there is not, so sizing goes back to being about what gets called.
  const streetAdjust = streetsToCome === 0 ? -0.05 : 0;
  return Math.max(0.25, Math.min(1, base + streetAdjust));
}

/** Human-readable summary, for the reasoning line on the HUD. */
export function describeTexture(texture: BoardTexture): string {
  if (texture.highRank < 0) return '';
  const parts: string[] = [];
  if (texture.tripsOnBoard) parts.push('trips on board');
  else if (texture.paired) parts.push('paired');
  if (texture.monotone) parts.push('monotone');
  else if (texture.twoTone) parts.push('two-tone');
  else if (texture.rainbow) parts.push('rainbow');
  parts.push(texture.wetness >= 0.55 ? 'wet' : texture.wetness <= 0.3 ? 'dry' : 'moderate');
  return parts.join(', ');
}
