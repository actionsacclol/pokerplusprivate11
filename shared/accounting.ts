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
 * Physics bounds the change between two reads: a stack gains at most the pot on
 * the table — a showdown award. A leap far past that is a misread. This keeps
 * the last trusted value on such a read, but a genuinely large change (a real
 * multiway all-in) still lands, because it persists across reads and a second
 * sighting confirms it where a transient glitch does not.
 *
 * Losses used to be exempt from all of this, on the reasoning that a decrease is
 * bounded below by zero and therefore always believable. That was wrong twice
 * over, and both failures cost real money:
 *
 *  - A stack the client did not print reads as 0, which is exactly what busting
 *    looks like, so a failed read booked a bust and the read that recovered
 *    booked a phantom win of the same size. The two cancel in the session net,
 *    which is why it went unnoticed until 43.8% of one export's preflop-folded
 *    hands turned out to be carrying real money. `readable` now lets the caller
 *    reject a zero that was never read at all.
 *
 *  - A loss is bounded above just as tightly as a gain, and by the same thing:
 *    the pot. Every chip hero has put into this hand is sitting in it, so hero
 *    can no more lose more than the pot holds than win more than it holds. One
 *    hand on 2026-08-13 checked every street with the pot reading 3bb and then
 *    read the stack 240bb lower in a single pass; it booked -241bb, which was
 *    the single largest loss in the fleet and 19% of all variance in 2,552
 *    hands. `maxLossBB` is that ceiling — the high-water pot of the hand, not
 *    the current read, so a pot already swept at the boundary still permits the
 *    hand's genuine loss through without delay.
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
export function reconcileStack(
  state: StackGuardState,
  next: number,
  potBB: number,
  readable = true,
  maxLossBB = Number.POSITIVE_INFINITY,
  foldedCommittedBB: number | null = null,
): StackGuardState {
  if (!Number.isFinite(next) || next < 0) return state;

  // A stack the client never printed is not a stack of zero. Nothing about it is
  // evidence, so it does not even earn a pending slot.
  if (!readable) return state;

  // The ceiling on a gain is the pot it could win, or — if the pot has already
  // been swept off the felt when the higher stack is read — up to roughly
  // doubling through an all-in, whichever is larger, plus slack.
  const maxGain = Math.max(potBB, 0) + 2 * state.stack + 2;
  // The ceiling on a loss is the pot that could have taken it. This is the whole
  // of the loss rule: a bust is believed at once when the pot accounts for it,
  // and disbelieved when it does not, so nothing here needs to special-case zero.
  //
  // Except once hero folds, where the pot stops being evidence about hero at
  // all: it goes on growing on other players' money while hero's exposure is
  // frozen at whatever they had already put in. The pot rule alone let a
  // CrapsCruz713 export book -96.5bb and -128bb on hands whose only action was
  // a preflop fold, simply because those pots got big enough to cover the
  // phantom. A folded hero cannot lose more than they committed, full stop.
  const maxLoss =
    foldedCommittedBB === null
      ? Math.max(maxLossBB, potBB, 0) + 2
      : Math.max(foldedCommittedBB, 0) + 2;
  const impossibleLoss = state.stack - next > maxLoss;
  if (!impossibleLoss && next - state.stack <= maxGain) {
    return { stack: next, pending: null };
  }

  // Too large for one sighting. Trust it only when a second read agrees — a real
  // change persists, a glitch does not.
  if (state.pending !== null && Math.abs(next - state.pending) <= Math.max(1, next * 0.02)) {
    return { stack: next, pending: null };
  }
  return { stack: state.stack, pending: next };
}

/**
 * The most of the next hand's blind that may be carried back into the hand that
 * is settling. A small blind, a big blind, or a missed-blind post of both.
 */
export const MAX_BLIND_CARRY_BB = 1.5;

/**
 * How much of hero's stack belongs to the *next* hand at the moment the last
 * one settles.
 *
 * The settle is deliberately held open until the pot award has landed, and the
 * trigger is "a new hand appeared, or four seconds passed" — whichever comes
 * first. When it is the new hand that fires it, the client has already taken
 * hero's blind for that hand, so the settling stack is short by it: hand N's
 * result is charged hand N+1's blind, and hand N+1's baseline starts after its
 * own blind and never sees it.
 *
 * Measured on 5,585 hands from 1.6.0 (2026-08-21): hands whose only decision
 * was a single preflop fold averaged -0.487bb in the big blind where they must
 * cost exactly -1.00, and -0.494bb under the gun where they must cost nothing.
 * Across 4,141 such hands where the two blinds differ, the recorded result
 * matched the *next* hand's blind 654 times against hero's own 204 — the rest
 * being the four-second timeout winning the race and settling correctly. The
 * session net was never wrong, because the blind telescopes into the
 * neighbouring hand, but every per-hand and per-position figure was a mixture
 * of two accountings.
 *
 * So the blind is handed back to the hand it belongs to. `heroPostedBB` is what
 * hero has in front of them; on the pass that settles, the loop has not acted
 * yet, so it can only be a blind or an ante. It is capped anyway: a pass that
 * arrives late enough to see a voluntary bet must not credit the old hand with
 * it.
 *
 * The first cut of this (2026-08-21) only carried on the "new hand appeared"
 * trigger, on the theory that the grace path settles against an empty table.
 * It does not. Raw frames from 1.7.0 (2026-09-01, `research/fleet-2026-09-01.md`)
 * show the client posting the blinds *during* the gap — the pot reads 0, then
 * 0.5, then 1.5 with hero's chip in front and the stack already short — and the
 * cards arriving five to ten seconds after that. The four-second grace expires
 * in the middle of it, with `turn` still `no-hand`, and the gated carry returned
 * zero. Measured: the fix left the mixture exactly where it was (BB fold-only
 * -0.52, UTG -0.50). So the carry keys on hero's seat, not on the turn: after
 * the sweep, chips in front of hero can only be a post. `heroDealtIn` is the
 * seat's own signal — cards, a fold marker, or a bet in front — and is true on
 * both paths once the blind is out.
 *
 * `betRead` is the honest-zero flag — this client renders no chips for a seat
 * that has not posted, which reads identically to a seat whose chips were
 * missed, and guessing on the difference is what the rest of this file exists
 * to stop.
 */
export function blindCarryBB(heroDealtIn: boolean, heroPostedBB: number, betRead: boolean): number {
  if (!heroDealtIn || !betRead) return 0;
  if (!Number.isFinite(heroPostedBB) || heroPostedBB <= 0) return 0;
  return Math.min(heroPostedBB, MAX_BLIND_CARRY_BB);
}
