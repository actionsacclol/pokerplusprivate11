/**
 * Who owns the session on disk, and who is allowed to take it away.
 *
 * The recorder's `start()` supersedes whatever is open and its `stop()` closes
 * it, which is right when one thing is recording and wrong the moment two are.
 * Both halves of this app write to the same session: the autopilot opens one
 * with the full table on it — table id, blinds, seats, starting stack,
 * `chipsPerBB`, the limits in force and the `strategyHash` that decides which
 * sessions may share a winrate — and the advisor opens one with none of that,
 * because it has no table of its own, only advice.
 *
 * Arming the advisor mid-run therefore threw the run's identity away. On the
 * 2026-08-21 fleet round 11 of 85 sessions came back that way: unmistakably
 * autopilot play, with `action` events carrying clicks and think times, filed
 * under `mode: "assistant"` with every table field null. 564 hands, 10% of the
 * round, that no stake or strategy cut can reach. Switching the advisor off
 * had the mirror of it — the autopilot's recording ended under "stopped
 * listening" with the rest of its hands nowhere.
 *
 * So the two are ranked rather than equal. The advisor never takes a session
 * from the autopilot; it writes its decisions into the autopilot's session
 * instead, which is the better file for them anyway. Every other combination
 * behaves as it always did, the autopilot superseding an advisor session
 * included: its metadata is a superset, so nothing is lost by the swap.
 */

export type RecorderOwner = 'autopilot' | 'assistant';

/**
 * Whether `by` may close, or replace, a session opened by `open`.
 *
 * `open` is null when nothing is recording, where anyone may start.
 */
export function mayTakeSession(open: RecorderOwner | null, by: RecorderOwner): boolean {
  if (open === null) return true;
  return !(by === 'assistant' && open === 'autopilot');
}
