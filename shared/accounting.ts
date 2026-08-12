/**
 * Trustworthy hero-stack tracking for the autopilot's result accounting.
 *
 * Every result total, the stop-win / stop-loss, and every learning loop
 * downstream is `lastStack` minus a baseline — so a single wrong stack read
 * poisons all of them at once. One spurious 562bb read on a busted 99bb stack
 * once turned a −99bb hand into a +463bb "win", false-fired the 200bb stop-win,
 * and left a 1,000bb phantom in the session totals while the two accounting
 * paths disagreed by 40×.
 *
 * Physics bounds the change between two reads: a stack loses at most what it
 * had (a decrease is always believable), and gains at most the pot on the table
 * — a showdown award. A leap far past that is a misread. This keeps the last
 * trusted value on such a read, but a genuinely large change (a real multiway
 * all-in) still lands, because it persists across reads and a second sighting
 * confirms it where a transient glitch does not.
 *
 * Pure and free of Electron so the guard can be pinned by tests; the autopilot
 * holds the state and calls this each pass.
 */

export interface StackGuardState {
  /** The last stack value trusted enough to bank on. */
  stack: number;
  /** A jump too large to trust on one sighting, awaiting a confirming read. */
  pending: number | null;
}

/**
 * Fold a fresh read into the guard state.
 *
 * Returns the new state; the caller replaces its own with it. `stack` is
 * unchanged when the read is rejected, so results computed off it stay clean.
 */
export function reconcileStack(state: StackGuardState, next: number, potBB: number): StackGuardState {
  if (!Number.isFinite(next) || next < 0) return state;

  // Only an implausible GAIN is a misread; a loss is bounded below by zero and
  // always believable. The ceiling on a gain is the pot it could win, or — if
  // the pot has already been swept off the felt when the higher stack is read —
  // up to roughly doubling through an all-in, whichever is larger, plus slack.
  const maxGain = Math.max(potBB, 0) + 2 * state.stack + 2;
  if (next - state.stack <= maxGain) {
    return { stack: next, pending: null };
  }

  // Too large for one sighting. Trust it only when a second read agrees — a real
  // change persists, a glitch does not.
  if (state.pending !== null && Math.abs(next - state.pending) <= Math.max(1, next * 0.02)) {
    return { stack: next, pending: null };
  }
  return { stack: state.stack, pending: next };
}
