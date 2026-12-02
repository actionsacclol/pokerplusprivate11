/**
 * Pot odds, stack-to-pot ratio, minimum defence frequency and the expected
 * value arithmetic behind every recommendation.
 *
 * Everything is denominated in big blinds. The vision layer converts whatever
 * the table shows — chips, dollars, "1.2K" — into big blinds once, so nothing
 * downstream has to care what the stake is.
 */

/** Equity hero needs to break even calling `toCall` into a pot of `pot`. */
export function potOdds(toCall: number, pot: number): number {
  if (toCall <= 0) return 0;
  const denom = pot + toCall;
  return denom > 0 ? toCall / denom : 1;
}

/**
 * A bet as a fraction of the pot it was bet *into*, given a pot figure that
 * already contains it.
 *
 * The table reader adds the current street's bets to the pot before handing it
 * over — it has to, or every pot-odds number would be computed against a pot
 * missing the bet being called. But "villain bet two thirds" means two thirds
 * of what was there *before* they bet, and dividing by the inclusive figure
 * answers a different question: a pot-sized bet comes back as 0.5, and no bet
 * anyone ever makes reaches 1.
 */
export function betToPotRatio(toCall: number, potIncludingBet: number): number {
  if (toCall <= 0) return 0;
  const before = potIncludingBet - toCall;
  if (before <= 0) return 10; // an all-in over an empty pot; nothing sane divides here
  return toCall / before;
}

/** Effective stack divided by the current pot — how much room is left to play. */
export function spr(effectiveStack: number, pot: number): number {
  if (pot <= 0) return Infinity;
  return effectiveStack / pot;
}

/**
 * Minimum defence frequency: how often the pot must continue against a bet of
 * `betToPot` for the bettor's bluffs to be indifferent.
 */
export function minDefenceFrequency(betToPot: number): number {
  if (betToPot <= 0) return 1;
  return 1 / (1 + betToPot);
}

/** Fold equity a pure bluff of `betToPot` needs to break even. */
export function bluffBreakEven(betToPot: number): number {
  if (betToPot <= 0) return 0;
  return betToPot / (1 + betToPot);
}

/**
 * EV of calling, relative to folding (which is always 0).
 *
 * `pot` arrives bet-inclusive — the table reader folds the current street's
 * bets in before handing it over (see `betToPotRatio` above, which exists
 * because of exactly that convention). So the win branch nets `pot`, full
 * stop: hero's call comes back with it, but chips you get back are not chips
 * you won.
 *
 * The old formula credited `pot + toCall` on a win — hero's own call counted
 * as profit — which put this function at war with `potOdds` four lines up:
 * the breakeven equity worked out to toCall/(pot + 2·toCall) instead of
 * toCall/(pot + toCall). Every marginal call the engine ever made was
 * subsidized by that gap, and the subsidy grew with the bet — at a pot-sized
 * bet the model thought 25% equity broke even on a 33% price. The engine's
 * own `requiredEquity` and its own `ev` disagreed inside the same decision,
 * and the ev was the one that acted. Found by the 2026-08-17 research sweep,
 * confirmed independently by two reviewers against this file's own
 * conventions.
 */
export function evCall(equity: number, pot: number, toCall: number, rake = 0): number {
  // The money risked is paid in full; the money won arrives net of the drop.
  // `rake` is the *effective* fraction for this pot — already capped by the
  // caller — and defaults to zero so every existing caller prices exactly as
  // it did before.
  return equity * pot * (1 - clampRake(rake)) - (1 - equity) * toCall;
}

/** A fraction of a pot, and nothing stranger. */
function clampRake(rake: number): number {
  return Number.isFinite(rake) ? Math.max(0, Math.min(0.5, rake)) : 0;
}

/**
 * EV of betting `size` into `pot`, given the chance villain folds and hero's
 * equity when called. Approximate — it assumes the hand goes to showdown after
 * the call, which understates the value of position and future streets.
 */
export function evBet(
  size: number,
  pot: number,
  foldEquity: number,
  equityWhenCalled: number,
  rake = 0,
  rakeIfUncontested = rake,
): number {
  // Two different rakes, and the difference is the whole point of modelling it.
  //
  // When the bet goes through uncontested the pot is collected at
  // `rakeIfUncontested`; when it is called and hero wins at showdown it is
  // collected at `rake`. Preflop those are not the same number — no flop, no
  // drop, so a raise that takes it down before the flop is collected whole
  // while the same pot won after a call has been taxed. That asymmetry is a
  // real edge for aggression that the engine could not see at all, because it
  // did not know the house existed.
  const folded = foldEquity * pot * (1 - clampRake(rakeIfUncontested));
  const called =
    (1 - foldEquity) * (equityWhenCalled * (pot + size) * (1 - clampRake(rake)) - (1 - equityWhenCalled) * size);
  return folded + called;
}

/**
 * Rule of 2 and 4: rough equity from a clean out count. Only used for the
 * human-readable line on the HUD — the actual decision runs a real simulation.
 */
export function outsToEquity(outs: number, streetsToCome: number): number {
  if (outs <= 0) return 0;
  const pct = streetsToCome >= 2 ? outs * 4 - Math.max(0, outs - 8) : outs * 2;
  return Math.max(0, Math.min(1, pct / 100));
}

/**
 * Extra chips hero must expect to win on later streets for a call that is
 * short on direct odds to break even. Returns 0 when direct odds suffice.
 */
export function impliedOddsNeeded(equity: number, pot: number, toCall: number): number {
  const ev = evCall(equity, pot, toCall);
  if (ev >= 0) return 0;
  if (equity <= 0) return Infinity;
  return -ev / equity;
}

/** Clamp a bet to something the stacks can actually pay. */
export function clampBet(size: number, minBet: number, effectiveStack: number): number {
  if (effectiveStack <= 0) return 0;
  const bounded = Math.max(minBet, Math.min(size, effectiveStack));
  // Anything within a blind of all-in should just be all-in — leaving 0.8bb
  // behind is strictly worse than jamming.
  return effectiveStack - bounded < 1 ? effectiveStack : bounded;
}

/**
 * Turn a raise that leaves a token stack behind into the all-in it already is.
 *
 * `clampBet` only catches the last big blind, which is not where this goes
 * wrong. Ten big blinds facing a two-and-a-half-blind open used to raise to
 * seven and a half and sit there with two and a half behind: a raise nobody can
 * fold to, a stack too short to fold with, and the worst price available on
 * both counts. If what is left behind is small next to the pot the raise
 * creates, there was never a second decision to keep chips back for.
 *
 * `potAfter` is the pot once this raise is called — the thing the remaining
 * stack has to be worth something against.
 */
export function commitSize(size: number, effectiveStack: number, potAfter: number): number {
  if (effectiveStack <= 0) return 0;
  const bounded = Math.min(size, effectiveStack);
  const behind = effectiveStack - bounded;
  return behind < Math.max(1, potAfter * 0.6) ? effectiveStack : bounded;
}

/**
 * Equity actually collected, as opposed to equity held.
 *
 * A hand is only worth its raw share of the pot if it gets to show it down.
 * Out of position with two streets to come it will not: it gets bet at, folds
 * some of the time it was ahead, and pays some of the time it was behind. The
 * shortfall lands on the marginal hands rather than being spread evenly —
 * nothing stops the nuts from realising, and a hand with no equity has none to
 * lose — so it peaks in the middle and vanishes at both ends.
 */
export function realiseEquity(equity: number, factor: number): number {
  if (factor >= 1) return equity;
  const shortfall = (1 - factor) * 2 * equity * (1 - equity);
  return Math.max(0, Math.min(1, equity - shortfall));
}

/** Round a bet to a size a human would actually type. */
export function tidyBet(sizeBB: number): number {
  if (sizeBB >= 100) return Math.round(sizeBB);
  if (sizeBB >= 20) return Math.round(sizeBB * 2) / 2;
  if (sizeBB >= 5) return Math.round(sizeBB * 4) / 4;
  return Math.round(sizeBB * 10) / 10;
}
