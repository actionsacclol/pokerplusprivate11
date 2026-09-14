/**
 * The house's cut, in the simulator.
 *
 * Until 2026-09-13 the simulated table awarded the whole pot. That had two
 * consequences, and the second is the serious one:
 *
 *  1. Every absolute winrate it produced was flattered by the full rake — of
 *     the order of 20 bb/100 on the fleet's measured tables.
 *  2. It made the simulator **unable to evaluate any rake-aware change**. A
 *     hero that correctly declines a marginal call because the pot will be
 *     taxed simply loses EV inside a model where the pot is not taxed, so the
 *     correct change would have measured as a regression.
 *
 * The structure is the one measured on two independent 1.8.0 exports: a
 * percentage of the pot, capped, and **nothing taken when no flop is dealt**
 * (no-flop-no-drop held on 587 of 622 no-flop hands; the handful of exceptions
 * are hands whose board read failed rather than a rake that was taken).
 *
 * The cap is expressed in big blinds because that is the unit the whole
 * simulator works in. Real cap tables are in currency and vary by site, stake
 * and player count — so the default here is deliberately generous rather than
 * precise, since a cap that binds too early would understate the rake on
 * exactly the big pots where hero's edge lives.
 */

export interface RakeRule {
  /** Fraction of the pot taken, once a flop is dealt. */
  percent: number;
  /** Ceiling in big blinds, whatever the pot. */
  capBB: number;
  /** No flop, no drop. */
  noFlopNoDrop: boolean;
}

/**
 * The fleet's measured structure: 7% flat with no flop no drop.
 *
 * Both 1.8.0 exports agree on the rate; see the `rake-is-the-entire-deficit`
 * note for the estimator (rake is the negative sum of every seat's recorded
 * result, which needs no action inference and matched the client's own figure
 * on 3,029 of 3,029 hands).
 */
export const MEASURED_RAKE: RakeRule = { percent: 0.07, capBB: 30, noFlopNoDrop: true };

/** No rake at all — what the simulator did before, kept so it can be compared against. */
export const NO_RAKE: RakeRule = { percent: 0, capBB: 0, noFlopNoDrop: true };

/**
 * What the house takes from a pot.
 *
 * `sawFlop` rather than "street reached", because the rule is about a flop
 * being dealt at all, not about how far the hand went afterwards.
 */
export function rakeOf(potBB: number, sawFlop: boolean, rule: RakeRule = MEASURED_RAKE): number {
  if (!(potBB > 0) || rule.percent <= 0) return 0;
  if (rule.noFlopNoDrop && !sawFlop) return 0;
  return Math.min(potBB * rule.percent, rule.capBB);
}

/**
 * The price correction a rake-aware caller needs.
 *
 * Calling to win a pot the house will take a slice of is worse than the raw
 * pot odds say, because the money risked is paid in full while the money won
 * arrives net. A call needs equity of
 *
 *     toCall / (toCall + (pot + toCall) * (1 - r))
 *
 * against the usual `toCall / (pot + 2*toCall)`. Returned as a multiplier on
 * the required equity so callers can apply it without restating their own
 * arithmetic, and clamped so a pathological rule cannot invert a price.
 *
 * Preflop, where no flop may ever come, this must not be applied — that is the
 * caller's job, and `noFlopNoDrop` is why.
 */
export function requiredEquityScale(potBB: number, toCallBB: number, rule: RakeRule = MEASURED_RAKE): number {
  if (rule.percent <= 0 || !(potBB > 0) || !(toCallBB > 0)) return 1;
  const finalPot = potBB + toCallBB;
  const taken = Math.min(finalPot * rule.percent, rule.capBB);
  const kept = Math.max(0, finalPot - taken);
  const plain = toCallBB / (potBB + 2 * toCallBB);
  const raked = toCallBB / (toCallBB + kept);
  if (!(plain > 0)) return 1;
  return Math.max(1, Math.min(1.5, raked / plain));
}
