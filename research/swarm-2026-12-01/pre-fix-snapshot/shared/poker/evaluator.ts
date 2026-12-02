/**
 * 5-to-7 card hand evaluator.
 *
 * Returns a single comparable integer — higher is better — packed as
 *
 *     category << 20 | k1 << 16 | k2 << 12 | k3 << 8 | k4 << 4 | k5
 *
 * where each kicker is a rank index 0..12. Two scores can be compared with a
 * plain `>`; equal scores are a genuine tie (chop), which matters because
 * split pots are common enough postflop that treating them as losses visibly
 * skews equity.
 *
 * No lookup tables. A 130 MB two-plus-two table would evaluate faster, but it
 * cannot be shipped in an installer people download for a poker HUD, and this
 * runs ~3M hands/sec on a modern desktop — far more than the ~50k a decision
 * needs.
 */

export const HIGH_CARD = 0;
export const PAIR = 1;
export const TWO_PAIR = 2;
export const TRIPS = 3;
export const STRAIGHT = 4;
export const FLUSH = 5;
export const FULL_HOUSE = 6;
export const QUADS = 7;
export const STRAIGHT_FLUSH = 8;

export const CATEGORY_NAMES = [
  'High card',
  'Pair',
  'Two pair',
  'Three of a kind',
  'Straight',
  'Flush',
  'Full house',
  'Four of a kind',
  'Straight flush',
] as const;

// Scratch space, reused across calls. The evaluator is synchronous and each
// worker thread gets its own module instance, so there is no sharing hazard.
const rankCount = new Uint8Array(13);
const suitCount = new Uint8Array(4);
const suitRanks = new Int32Array(4);

function pack(cat: number, k1: number, k2: number, k3: number, k4: number, k5: number): number {
  return (cat << 20) | (k1 << 16) | (k2 << 12) | (k3 << 8) | (k4 << 4) | k5;
}

/**
 * Highest straight in a 13-bit rank mask, as a rank index; -1 for none.
 * The wheel (A-2-3-4-5) is handled by shifting the mask up one bit and folding
 * the ace back in below the deuce.
 */
function straightHigh(rankMask: number): number {
  const m = ((rankMask << 1) | ((rankMask >> 12) & 1)) & 0x3fff;
  for (let hi = 13; hi >= 4; hi--) {
    if (((m >> (hi - 4)) & 0x1f) === 0x1f) return hi - 1;
  }
  return -1;
}

/** Category of a packed score. */
export function categoryOf(score: number): number {
  return score >> 20;
}

export function categoryName(score: number): string {
  return CATEGORY_NAMES[categoryOf(score)] ?? 'Unknown';
}

/**
 * Evaluate the best 5-card hand out of `n` cards (5, 6 or 7).
 * `cards` may be a plain array or a typed array; only the first `n` entries
 * are read, so callers can keep one buffer and vary the length.
 */
export function evaluate(cards: ArrayLike<number>, n: number = cards.length): number {
  rankCount.fill(0);
  suitCount.fill(0);
  suitRanks.fill(0);

  let rankMask = 0;
  for (let i = 0; i < n; i++) {
    const c = cards[i];
    const r = c >> 2;
    const s = c & 3;
    rankCount[r]++;
    suitCount[s]++;
    suitRanks[s] |= 1 << r;
    rankMask |= 1 << r;
  }

  let best = 0;

  // ── Flush family ────────────────────────────────────────────────────────
  // Checked first but not returned early: with 7 cards a flush and a full
  // house cannot coexist, yet taking the max keeps this correct if a caller
  // ever passes more.
  for (let s = 0; s < 4; s++) {
    if (suitCount[s] < 5) continue;
    const fm = suitRanks[s];
    const sf = straightHigh(fm);
    if (sf >= 0) {
      best = pack(STRAIGHT_FLUSH, sf, 0, 0, 0, 0);
    } else {
      let a = -1, b = -1, c = -1, d = -1, e = -1;
      for (let r = 12; r >= 0; r--) {
        if (!(fm & (1 << r))) continue;
        if (a < 0) a = r;
        else if (b < 0) b = r;
        else if (c < 0) c = r;
        else if (d < 0) d = r;
        else if (e < 0) { e = r; break; }
      }
      best = pack(FLUSH, a, b, c, d, e);
    }
    break;
  }

  // ── Rank-multiplicity family ────────────────────────────────────────────
  // Walk ranks high to low once, recording the top two of each multiplicity.
  let quad = -1;
  let trip1 = -1, trip2 = -1;
  let pair1 = -1, pair2 = -1;
  for (let r = 12; r >= 0; r--) {
    const cnt = rankCount[r];
    if (cnt === 4) {
      if (quad < 0) quad = r;
    } else if (cnt === 3) {
      if (trip1 < 0) trip1 = r;
      else if (trip2 < 0) trip2 = r;
    } else if (cnt === 2) {
      if (pair1 < 0) pair1 = r;
      else if (pair2 < 0) pair2 = r;
    }
  }

  let ranked = 0;
  if (quad >= 0) {
    let kicker = -1;
    for (let r = 12; r >= 0; r--) {
      if (r !== quad && rankCount[r] > 0) { kicker = r; break; }
    }
    ranked = pack(QUADS, quad, kicker, 0, 0, 0);
  } else if (trip1 >= 0 && (trip2 >= 0 || pair1 >= 0)) {
    // A second set of trips plays as the pair; whichever of the two is higher
    // wins the boat, so trip2 competes with pair1 for the pair slot.
    const paired = trip2 > pair1 ? trip2 : pair1;
    ranked = pack(FULL_HOUSE, trip1, paired, 0, 0, 0);
  } else {
    const st = straightHigh(rankMask);
    if (st >= 0) {
      ranked = pack(STRAIGHT, st, 0, 0, 0, 0);
    } else if (trip1 >= 0) {
      let k1 = -1, k2 = -1;
      for (let r = 12; r >= 0; r--) {
        if (r === trip1 || rankCount[r] === 0) continue;
        if (k1 < 0) k1 = r;
        else { k2 = r; break; }
      }
      ranked = pack(TRIPS, trip1, k1, k2, 0, 0);
    } else if (pair1 >= 0 && pair2 >= 0) {
      let k = -1;
      for (let r = 12; r >= 0; r--) {
        if (r === pair1 || r === pair2 || rankCount[r] === 0) continue;
        k = r;
        break;
      }
      ranked = pack(TWO_PAIR, pair1, pair2, k, 0, 0);
    } else if (pair1 >= 0) {
      let k1 = -1, k2 = -1, k3 = -1;
      for (let r = 12; r >= 0; r--) {
        if (r === pair1 || rankCount[r] === 0) continue;
        if (k1 < 0) k1 = r;
        else if (k2 < 0) k2 = r;
        else { k3 = r; break; }
      }
      ranked = pack(PAIR, pair1, k1, k2, k3, 0);
    } else {
      let a = -1, b = -1, c = -1, d = -1, e = -1;
      for (let r = 12; r >= 0; r--) {
        if (rankCount[r] === 0) continue;
        if (a < 0) a = r;
        else if (b < 0) b = r;
        else if (c < 0) c = r;
        else if (d < 0) d = r;
        else { e = r; break; }
      }
      ranked = pack(HIGH_CARD, a, b, c, d, e);
    }
  }

  return ranked > best ? ranked : best;
}

/** Convenience wrapper for readable call sites; allocates, so not for hot loops. */
export function evaluateCards(cards: number[]): number {
  return evaluate(cards, cards.length);
}
