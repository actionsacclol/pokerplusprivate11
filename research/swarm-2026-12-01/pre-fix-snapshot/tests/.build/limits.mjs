// shared/limits.ts
var LIMIT_SETTLE_MS = 3e3;
var same = (a, b) => a.stopLossBB === b.stopLossBB && a.stopWinBB === b.stopWinBB && a.maxHands === b.maxHands && a.maxMinutes === b.maxMinutes;
var copy = (l) => ({
  stopLossBB: l.stopLossBB,
  stopWinBB: l.stopWinBB,
  maxHands: l.maxHands,
  maxMinutes: l.maxMinutes
});
function startLimits(live, now) {
  return { enforced: copy(live), seen: copy(live), seenAt: now };
}
function settleLimits(state, live, now, settleMs = LIMIT_SETTLE_MS) {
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
export {
  LIMIT_SETTLE_MS,
  settleLimits,
  startLimits
};
