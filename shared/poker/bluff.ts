/**
 * How willing the engine is to put money in without a hand.
 *
 * A user-facing dial, and deliberately a blunt one. Everything else in the
 * engine is priced — a bet happens because the model says it beats checking by
 * more than a margin — and this does not add a new reason to bet. It lowers the
 * bar the existing reasons have to clear, and lifts the two hard refusals that
 * sit in front of them.
 *
 * Off by default, and off is not "level 0": with `enabled: false` every number
 * here is exactly the constant that was compiled in before this existed, so the
 * engine is byte-for-byte the strategy it was. That is checked by replaying all
 * 2,537 recorded postflop spots and asserting nothing moves.
 *
 * ── What the measured data says about turning it up ──────────────────────────
 *
 * The pool folds to a c-bet 48.5% of the time (2,066 of 4,256 opportunities
 * across 79,763 villain-hands). A pure bluff needs 25% at a third of the pot
 * and 33.3% at half, so heads-up this dial is buying something real.
 *
 * Multiway it is not. Two players both have to fold, which needs 50% each at a
 * third pot and 57.7% at half, and 48.5% clears neither. The `multiwayAir`
 * refusal exists because of a specific hand — king-high into three players on
 * 8-6-2 for 45% of the pot, then folding, for 16bb — and the arithmetic says it
 * is right. Raising this dial past the middle starts dismantling that guard.
 * That is the user's call to make, and the UI says so plainly, but nothing here
 * pretends it is free.
 *
 * The engine's own fold estimates are also mildly *optimistic* on flop and turn
 * — 487 recorded bets predicted 47% folds and got 48% overall, but 54%/44% on
 * the flop and 46%/34% on the turn. Relief granted here is on top of a model
 * that is already, if anything, a little too hopeful about being folded to.
 */

export interface BluffSettings {
  /** Off by default. Off means the engine of before this dial existed. */
  enabled: boolean;
  /** 1 is barely, 10 is degenerate. Ignored entirely while `enabled` is false. */
  level: number;
}

export const DEFAULT_BLUFF: BluffSettings = { enabled: false, level: 3 };

export const BLUFF_MIN_LEVEL = 1;
export const BLUFF_MAX_LEVEL = 10;

/**
 * The engine's compiled-in refusals, as they stand with the dial off. Named so
 * the decision code reads from one place and "off" cannot drift away from
 * "unchanged" by somebody editing a literal.
 */
const OFF: BluffRelief = {
  marginRelief: 0,
  multiwayAirFloor: 0.35,
  donkAirFloor: 0.45,
};

export interface BluffRelief {
  /**
   * A fraction of the pot knocked off the margin a bet has to beat checking by.
   * Only ever applied to bets that are not already value — a hand ahead of the
   * calling range does not need help being bet.
   */
  marginRelief: number;
  /** Equity below which a bet into two or more players is still refused. */
  multiwayAirFloor: number;
  /**
   * Equity below which a donk bet into the preflop raiser, on a board that
   * favours their range, is still refused.
   */
  donkAirFloor: number;
}

/** Level 1-10 onto 0-1, so every curve below is written once. */
function ramp(level: number): number {
  const l = Math.max(BLUFF_MIN_LEVEL, Math.min(BLUFF_MAX_LEVEL, Math.round(level)));
  return (l - BLUFF_MIN_LEVEL) / (BLUFF_MAX_LEVEL - BLUFF_MIN_LEVEL);
}

/**
 * What the dial is worth, in the units the decision code already speaks.
 *
 * The two floors move slower than the margin on purpose. Margin relief makes
 * marginal bets happen — spots the model already thought were close — and that
 * is the cheap half of aggression. The floors are the hands the engine refuses
 * outright, and dropping them is the half that loses stacks, so it takes until
 * the top of the dial to give most of it away.
 */
export function bluffRelief(s: BluffSettings | undefined | null): BluffRelief {
  if (!s || !s.enabled) return { ...OFF };
  const t = ramp(s.level);
  return {
    // Up to 30% of the pot at level 10, against a style margin that is normally
    // 3-8%. At that point a bet only has to be close to as good as checking.
    marginRelief: 0.02 + t * 0.28,
    // 0.35 down to 0.10. Half the dial barely touches it; the top of the dial
    // is where multiway air genuinely goes in.
    multiwayAirFloor: OFF.multiwayAirFloor - t * t * 0.25,
    donkAirFloor: OFF.donkAirFloor - t * t * 0.35,
  };
}

/** The dial in words, for the panel. */
export function describeBluff(s: BluffSettings): string {
  if (!s.enabled) return 'Off — the engine bets when the maths says to and not otherwise.';
  const l = Math.max(BLUFF_MIN_LEVEL, Math.min(BLUFF_MAX_LEVEL, Math.round(s.level)));
  if (l <= 2) return 'Barely — close spots that were checked will now be bet. The refusals are untouched.';
  if (l <= 4) return 'Loose — noticeably more stabs heads-up, where the pool folds 48.5% and a half-pot bet needs 33%.';
  if (l <= 6) return 'Aggressive — the multiway refusal starts to give. Two players both have to fold, and they do not.';
  if (l <= 8) return 'Reckless — betting air into crowds and into boards that belong to the raiser.';
  return 'Degenerate — almost every close spot is a bet and almost nothing is refused. This is not a winning setting.';
}
