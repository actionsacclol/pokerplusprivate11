// shared/accounting.ts
function reconcileStack(state, next, potBB, readable = true, maxLossBB = Number.POSITIVE_INFINITY, foldedCommittedBB = null) {
  if (!Number.isFinite(next) || next < 0) return state;
  if (!readable) return state;
  const maxGain = Math.max(potBB, 0) + 2 * state.stack + 2;
  const maxLoss = foldedCommittedBB === null ? Math.max(maxLossBB, potBB, 0) + 2 : Math.max(foldedCommittedBB, 0) + 2;
  const impossibleLoss = state.stack - next > maxLoss;
  if (!impossibleLoss && next - state.stack <= maxGain) {
    return { stack: next, pending: null };
  }
  if (state.pending !== null && Math.abs(next - state.pending) <= Math.max(1, next * 0.02)) {
    return { stack: next, pending: null };
  }
  return { stack: state.stack, pending: next };
}
var MAX_BLIND_CARRY_BB = 1.5;
function blindCarryBB(heroDealtIn, heroPostedBB, betRead) {
  if (!heroDealtIn || !betRead) return 0;
  if (!Number.isFinite(heroPostedBB) || heroPostedBB <= 0) return 0;
  return Math.min(heroPostedBB, MAX_BLIND_CARRY_BB);
}
export {
  MAX_BLIND_CARRY_BB,
  blindCarryBB,
  reconcileStack
};
