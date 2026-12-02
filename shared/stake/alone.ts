/**
 * Sitting at a table with nobody else at it.
 *
 * The loop waits for its turn, and at an empty table the turn never comes: on
 * 2026-12-01 a run reached hand 50, the last opponent left, and the autopilot
 * sat there "running" with nothing to say for itself until it was stopped by
 * hand. Unattended, that is a session that looks alive for hours and plays
 * nothing — and a seat held at a table the client may eventually close.
 *
 * A table that empties often refills, so this waits rather than leaving at the
 * first quiet moment: only a full stretch with no other occupied seat ends the
 * run. Any other player sitting down — dealt in or not — resets it.
 */

export const ALONE_HALT_MS = 10 * 60_000;
/** Shorter than this is the gap between one player leaving and the next read. */
export const ALONE_NOTICE_MS = 20_000;

export interface SeatLike {
  empty: boolean;
  hero: boolean;
  name: string;
}

/** Occupied seats that are not hero's. A seat with no name is one the client has not filled. */
export function othersSeated(seats: SeatLike[]): number {
  return seats.filter((s) => !s.empty && !s.hero && s.name.trim() !== '').length;
}

export class AloneWatch {
  private since: number | null = null;

  observe(others: number, at: number, haltAfterMs: number = ALONE_HALT_MS): { aloneMs: number; halt: boolean } {
    if (others > 0) {
      this.since = null;
      return { aloneMs: 0, halt: false };
    }
    if (this.since === null) this.since = at;
    const aloneMs = at - this.since;
    return { aloneMs, halt: aloneMs >= haltAfterMs };
  }

  reset(): void {
    this.since = null;
  }
}
