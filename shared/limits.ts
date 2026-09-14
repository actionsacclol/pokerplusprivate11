/**
 * Session limits that can be edited while the run they govern is in progress.
 *
 * The autopilot re-reads its settings every pass, and the Autopilot page
 * writes every keystroke straight into them. So a stop-loss being retyped
 * from 100 to 400 passes through whatever the field holds on the way — and on
 * 2026-09-13 one of those values ended a session three hands in with "Down
 * 1.0bb, at the 1bb stop-loss" while the session's own start record said 100.
 *
 * Snapshotting at start would fix that and break the opposite, ordinary case:
 * raising a limit on purpose mid-run and expecting the page's "Stops at …"
 * line to mean what it says. So: a change is enforced once it has sat still
 * for a few seconds. A half-typed number never ends anything, a number that
 * was left there does.
 */

export interface RunLimits {
  stopLossBB: number;
  stopWinBB: number;
  maxHands: number;
  maxMinutes: number;
}

export const LIMIT_SETTLE_MS = 3000;

export interface LimitSettle {
  /** What the guards compare against. */
  enforced: RunLimits;
  /** The most recent value seen, enforced or not. */
  seen: RunLimits;
  /** When `seen` last changed. */
  seenAt: number;
}

const same = (a: RunLimits, b: RunLimits): boolean =>
  a.stopLossBB === b.stopLossBB && a.stopWinBB === b.stopWinBB && a.maxHands === b.maxHands && a.maxMinutes === b.maxMinutes;

const copy = (l: RunLimits): RunLimits => ({
  stopLossBB: l.stopLossBB,
  stopWinBB: l.stopWinBB,
  maxHands: l.maxHands,
  maxMinutes: l.maxMinutes,
});

/** The limits as they stand when a run starts are enforced at once. */
export function startLimits(live: RunLimits, now: number): LimitSettle {
  return { enforced: copy(live), seen: copy(live), seenAt: now };
}

/**
 * Feed the live settings in every pass. Returns the limits to enforce this
 * pass, whether they just changed, and whether an edit is still settling.
 */
export function settleLimits(
  state: LimitSettle,
  live: RunLimits,
  now: number,
  settleMs = LIMIT_SETTLE_MS,
): { limits: RunLimits; changed: boolean; pending: boolean } {
  if (!same(state.seen, live)) {
    state.seen = copy(live);
    state.seenAt = now;
  }
  const differs = !same(state.enforced, state.seen);
  if (differs && now - state.seenAt >= settleMs) {
    state.enforced = copy(state.seen);
    return { limits: state.enforced, changed: true, pending: false };
  }
  return { limits: state.enforced, changed: false, pending: differs };
}
