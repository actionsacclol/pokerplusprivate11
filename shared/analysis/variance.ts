// How much a win rate means at a given number of hands.
//
// The per-hand standard deviation on this engine measures about 8.5 big blinds
// (fleet rounds 1.6.0 onward). That makes a win rate over a short run mostly
// card luck: at the median autopilot run of 27 hands the 95% interval is about
// ±320 bb/100, and it takes roughly 4,400 hands to bring it to ±25. The app
// used to print a green or red bb/100 from hand ten with nothing beside it,
// and users tuned their settings on it.

/** Measured per-hand standard deviation of hero's result, in big blinds. */
export const PER_HAND_SD_BB = 8.5;

/** Half-width of the 95% interval on a win rate over `hands` hands, in bb/100. Null when there are no hands. */
export function winrateInterval(hands: number, sdBB: number = PER_HAND_SD_BB): number | null {
  if (!Number.isFinite(hands) || hands <= 0) return null;
  return (1.96 * sdBB * 100) / Math.sqrt(hands);
}

/** Whether a result is far enough from zero, at this many hands, to say which side of it the win rate is on. */
export function winrateResolved(netBB: number, hands: number, sdBB: number = PER_HAND_SD_BB): boolean {
  const half = winrateInterval(hands, sdBB);
  if (half === null) return false;
  return Math.abs((netBB / hands) * 100) > half;
}

/** Hands needed for the 95% interval to come down to ±`targetBB100`. */
export function handsForInterval(targetBB100: number, sdBB: number = PER_HAND_SD_BB): number {
  return Math.ceil(((1.96 * sdBB * 100) / targetBB100) ** 2);
}
