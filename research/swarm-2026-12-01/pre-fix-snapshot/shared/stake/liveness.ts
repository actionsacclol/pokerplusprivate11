/**
 * Who is still in the hand.
 *
 * `folded` on a seat comes from two page signals: a `.folded-cards` element
 * this client has never rendered, and the seat's action badge reading "Fold".
 * The badge is transient — it clears a few seconds after the action — and
 * `dealtIn` counts a seat with chips in front. Put together: a player who
 * folded with money already posted (both blinds preflop, or anyone who called
 * and then gave up to a re-raise) reads as dealt in and, once the badge has
 * gone, not folded. They come back as live opponents.
 *
 * Postflop that self-corrects, because the client sweeps the bets into the pot
 * and the seat stops being dealt in. Preflop it does not, and preflop is where
 * the biggest pots are decided: on AnteUp7899's 2026-09-13 export every
 * re-raise pot priced hero against live + 2, the two being the blinds who had
 * folded twenty seconds earlier. Pocket kings facing a 4-bet read 28% equity
 * against four opponents instead of the ~55% it had against one; pocket aces
 * read 50%. 21% of preflop decisions carried the wrong count; 94% of the ones
 * taken after both blinds had folded.
 *
 * The cards are the durable signal. This client draws card backs inside every
 * villain seat that is still in the hand and removes them on a fold, which is
 * why folders with nothing in front were never miscounted — they simply
 * stopped being dealt in. A dealt-in villain with neither a face-up card nor a
 * card back, while hero is holding two known cards, has folded.
 *
 * Gated on hero's own two cards being readable rather than on the board or a
 * count of other seats: hero's cards are turned over after the deal is
 * complete, so by then every live villain has backs — and the blinds posted
 * for the *next* hand, which sit in front of a cardless seat between hands,
 * never qualify. Hero's own seat is left alone: hero's cards are read from
 * the client's hand widget, not the seat, and `heroFolded` has its own rule.
 */

import type { DomSeat } from '../types';

/**
 * Mark as folded every dealt-in villain seat that shows no cards at all while
 * hero holds two known cards. Mutates in place; returns how many it marked.
 */
export function markFoldedByMissingCards(seats: DomSeat[]): number {
  const hero = seats.find((s) => s.hero);
  if (!hero || hero.cards.length !== 2) return 0;
  let marked = 0;
  for (const s of seats) {
    if (s.hero || s.empty || s.folded || !s.dealtIn) continue;
    if (s.cards.length + s.faceDown > 0) continue;
    s.folded = true;
    marked++;
  }
  return marked;
}

/** The opponents hero is actually up against: dealt in and not folded. */
export function liveVillains<T extends Pick<DomSeat, 'dealtIn' | 'hero' | 'folded'>>(seats: T[]): T[] {
  return seats.filter((s) => s.dealtIn && !s.hero && !s.folded);
}
