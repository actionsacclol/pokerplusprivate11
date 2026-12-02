/**
 * The turn clock, from the bar the client draws on the acting seat.
 *
 * The client shows the clock as a bar that shrinks from full to empty; the
 * reader gets the fraction left (`clockFill`, 1 → 0) and nothing else — no
 * seconds, no deadline. How long a full bar lasts is not a constant either:
 * measured live on 2026-12-01 a betting turn drained in about 14 s, a prompt
 * after showdown in about 2 s, and another in about 10 s. So the time left is
 * never looked up; it is measured, from how fast this bar is shrinking in
 * this turn. Two readings far enough apart give the rate, and the rate gives
 * both the time left and the length of the whole clock.
 *
 * Until there are two such readings the fraction is reported and the seconds
 * are null. A guess here would be worse than nothing: a client that budgets
 * its thinking against a number has to be able to trust it.
 */

export interface ClockReading {
  /** The seat the timer is on, or null when no seat shows one. */
  seat: number | null;
  /** Fraction of the bar left, or null when the bar could not be read. */
  fill: number | null;
  at: number;
}

export interface ClockEstimate {
  seat: number | null;
  fractionRemaining: number | null;
  /** Milliseconds left on this clock, or null until the drain rate has been measured. */
  remainingMs: number | null;
  /** When it runs out (wall clock), or null. */
  deadlineAt: number | null;
  /** How long this clock lasts from full, as measured in this turn. */
  totalMs: number | null;
  /** When this reader first saw this clock running. */
  observedSince: number | null;
}

/** Readings closer together than this cannot give a rate worth trusting. */
const MIN_SPAN_MS = 600;
/** The bar has to have moved this much, or the "rate" is rounding. */
const MIN_DROP = 0.004;
/** A bar that grew by more than this is a new clock (a new turn, or the time bank cutting in). */
const REFILL = 0.02;
/** No reading for this long and the old ones say nothing about the bar on screen now. */
const STALE_MS = 6000;

const NOTHING: ClockEstimate = { seat: null, fractionRemaining: null, remainingMs: null, deadlineAt: null, totalMs: null, observedSince: null };

export class ClockTracker {
  private seg: { seat: number; firstAt: number; firstFill: number; lastAt: number; lastFill: number } | null = null;

  reset(): void {
    this.seg = null;
  }

  observe(r: ClockReading): ClockEstimate {
    if (r.seat === null) {
      this.seg = null;
      return NOTHING;
    }
    if (r.fill === null || !Number.isFinite(r.fill)) {
      // Somebody is on the clock but the bar is unreadable: say who, and
      // nothing about time. The run of readings is broken either way.
      this.seg = null;
      return { ...NOTHING, seat: r.seat };
    }
    const fill = Math.max(0, Math.min(1, r.fill));
    const s = this.seg;
    if (!s || s.seat !== r.seat || fill > s.lastFill + REFILL || r.at - s.lastAt > STALE_MS || r.at < s.lastAt) {
      this.seg = { seat: r.seat, firstAt: r.at, firstFill: fill, lastAt: r.at, lastFill: fill };
    } else {
      s.lastAt = r.at;
      s.lastFill = fill;
    }
    const g = this.seg!;
    const span = g.lastAt - g.firstAt;
    const drop = g.firstFill - g.lastFill;
    if (span < MIN_SPAN_MS || drop < MIN_DROP) {
      return { seat: r.seat, fractionRemaining: fill, remainingMs: null, deadlineAt: null, totalMs: null, observedSince: g.firstAt };
    }
    const perMs = drop / span;
    const remainingMs = Math.round(fill / perMs);
    return {
      seat: r.seat,
      fractionRemaining: fill,
      remainingMs,
      deadlineAt: r.at + remainingMs,
      totalMs: Math.round(1 / perMs),
      observedSince: g.firstAt,
    };
  }
}

/** Seconds named by the action bar's time-bank control ("Time Bank30s", "Time Bank 1m 5s"), or null. */
export function timeBankSeconds(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = /(?:(\d+)\s*m(?:in)?\s*)?(\d+)\s*s\b/i.exec(text);
  if (m) return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
  const mins = /(\d+)\s*m(?:in)?\b/i.exec(text);
  return mins ? Number(mins[1]) * 60 : null;
}
