// shared/poker/rake.ts
var MEASURED_RAKE = { percent: 0.07, capBB: 30, noFlopNoDrop: true };
var NO_RAKE = { percent: 0, capBB: 0, noFlopNoDrop: true };
function rakeOf(potBB, sawFlop, rule = MEASURED_RAKE) {
  if (!(potBB > 0) || rule.percent <= 0) return 0;
  if (rule.noFlopNoDrop && !sawFlop) return 0;
  return Math.min(potBB * rule.percent, rule.capBB);
}
function requiredEquityScale(potBB, toCallBB, rule = MEASURED_RAKE) {
  if (rule.percent <= 0 || !(potBB > 0) || !(toCallBB > 0)) return 1;
  const finalPot = potBB + toCallBB;
  const taken = Math.min(finalPot * rule.percent, rule.capBB);
  const kept = Math.max(0, finalPot - taken);
  const plain = toCallBB / (potBB + 2 * toCallBB);
  const raked = toCallBB / (toCallBB + kept);
  if (!(plain > 0)) return 1;
  return Math.max(1, Math.min(1.5, raked / plain));
}
export {
  MEASURED_RAKE,
  NO_RAKE,
  rakeOf,
  requiredEquityScale
};
