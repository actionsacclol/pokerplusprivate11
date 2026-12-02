/**
 * Players the autopilot will not sit against.
 *
 * Two lists, joined here and nowhere else:
 *
 *   1. The user's own, from `settings.autopilot.blockedPlayers` — a regular they
 *      keep running into, a friend, a bot they have clocked. Fully visible and
 *      editable in the app.
 *
 *   2. A built-in list that ships in the binary and is never sent to the
 *      renderer. It is here, in the main process, precisely so it does not
 *      appear in settings, in the IPC payload, or anywhere a user of a packaged
 *      build can read it — and in a packaged build this file is inside the
 *      bytecode blob, so the names are not sitting in `strings` either.
 *
 * ## The one rule that makes this safe for the owner
 *
 * A block is only ever tested against the OTHER seats. Hero's own seat is never
 * a block, so a name on either list that happens to be the owner's own table
 * username stops other people's bots from playing against them without ever
 * stopping the owner's own run. That is the whole point of `flippedpro` being
 * built in: nobody else's autopilot will sit at a table with them, and their own
 * autopilot does not care, because their seat is hero, not an opponent.
 */

/** Normalise a username for comparison: trimmed, lower-cased. */
export function normaliseName(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * The built-in blocks. Normalised at module load, kept in a Set, and never
 * exported as a list — only `matchBlockedOpponent` reads it, so there is no
 * accessor that would hand the names back out.
 */
const HIDDEN_BLOCKS: ReadonlySet<string> = new Set(['flippedpro'].map(normaliseName));

/** One opponent that the loop refuses to play against. */
export interface BlockedMatch {
  /**
   * What to say. For a user-added name it is the name itself, because they typed
   * it and naming it is the useful thing. For a built-in block it is deliberately
   * generic, so the message never reveals a hidden name to somebody who is not
   * meant to know it is there.
   */
  message: string;
  /** True when the match came from the built-in list rather than the user's. */
  hidden: boolean;
}

interface SeatLike {
  name: string;
  hero: boolean;
  empty: boolean;
  dealtIn: boolean;
}

/**
 * The first opponent at the table that is on either block list, or null.
 *
 * Hero is skipped unconditionally — this only ever looks at the other players,
 * which is what lets the owner block their own name harmlessly. Empty and
 * not-dealt seats are skipped too: somebody merely sitting at the table who
 * folded before hero was dealt in is not being played against.
 */
export function matchBlockedOpponent(seats: readonly SeatLike[], userBlocked: readonly string[]): BlockedMatch | null {
  const user = new Set(userBlocked.map(normaliseName).filter((n) => n.length > 0));

  for (const seat of seats) {
    if (seat.hero || seat.empty || !seat.dealtIn) continue;
    const name = normaliseName(seat.name);
    if (!name) continue;

    if (user.has(name)) {
      return { message: `${seat.name.trim()} is on your block list — stopping rather than playing against them.`, hidden: false };
    }
    if (HIDDEN_BLOCKS.has(name)) {
      // Generic on purpose: do not print the name.
      return { message: 'A player at this table is one the autopilot will not play against — stopping.', hidden: true };
    }
  }
  return null;
}
