/**
 * Learning that a site's action bar only appears on hero's turn.
 *
 * The screen reader will not press anything that costs chips until it can tell
 * whose turn it is: either a "your turn" marker has been drawn, or somebody has
 * confirmed that the action buttons are only drawn on hero's turn. The second
 * is true of most casual clients and was a checkbox nobody found — the first
 * live Any Site check had every press refused for want of it.
 *
 * It can be watched for instead. The evidence is one sequence: hero holds
 * cards, the button boxes are completely empty while the table moves (the pot
 * or somebody's stack changes — other players acting), and then the buttons
 * appear with action verbs on them. That is the bar arriving for hero's turn.
 *
 * A client that fills the same spot with pre-action checkboxes ("Check/Fold",
 * "Call any") while others act never shows an empty bar during their action,
 * so it never qualifies; and anything other than an action verb read in those
 * boxes stops the learning for good, since that is exactly the client the rule
 * exists to protect against. One clean sequence is enough on purpose: on a site
 * where nobody else's clock runs (single-player tables) a turn that cannot be
 * pressed never ends, so waiting for a second one would never finish.
 */

export interface TurnObservation {
  /** Hero holds cards (face up or down) this pass. */
  heroHasCards: boolean;
  /** At least one button box read an action verb (Fold, Check, Call, Bet, Raise, All-in). */
  barShown: boolean;
  /** Every button box was empty. */
  barEmpty: boolean;
  /** The pot and every stack, as read — anything that changes when somebody acts. */
  tableSig: string;
}

/** Consecutive empty-bar passes needed before an appearance counts. */
export const TURN_LEARN_EMPTY_PASSES = 2;

export class TurnLearner {
  private emptyRun = 0;
  private emptySig: string | null = null;
  private moved = false;
  private spoiled = 0;
  private done = false;

  reset(): void {
    this.emptyRun = 0;
    this.emptySig = null;
    this.moved = false;
    this.spoiled = 0;
    this.done = false;
  }

  /** True on the one pass where it becomes certain; false otherwise. */
  observe(o: TurnObservation): boolean {
    if (this.done || this.spoiled >= 3) return false;
    if (!o.heroHasCards) {
      this.emptyRun = 0;
      this.emptySig = null;
      this.moved = false;
      return false;
    }
    if (o.barShown) {
      const learned = this.emptyRun >= TURN_LEARN_EMPTY_PASSES && this.moved;
      this.emptyRun = 0;
      this.emptySig = null;
      this.moved = false;
      if (learned) this.done = true;
      return learned;
    }
    if (o.barEmpty) {
      if (this.emptySig !== null && this.emptySig !== o.tableSig) this.moved = true;
      this.emptySig = o.tableSig;
      this.emptyRun++;
      return false;
    }
    // Something other than an action verb where the buttons go.
    this.spoiled++;
    this.emptyRun = 0;
    this.emptySig = null;
    this.moved = false;
    return false;
  }

  state(): { emptyRun: number; moved: boolean; spoiled: number; done: boolean } {
    return { emptyRun: this.emptyRun, moved: this.moved, spoiled: this.spoiled, done: this.done };
  }
}
