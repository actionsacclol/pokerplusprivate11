/**
 * Hand ranges in standard poker notation.
 *
 * A range is a weight per hand *class* ("AKs", "TT", "A5o") rather than per
 * combo, which is how every published chart is written and keeps a 40% opening
 * range to ~60 map entries instead of 530 combos. Combos are expanded on
 * demand, with dead cards removed — card removal matters: holding the ace of
 * spades cuts villain's AA combos from 6 to 3, and ignoring that
 * systematically overestimates how often you are beaten.
 */

import { RANKS, makeCard, rankOf, suitOf, type Card } from './cards';

export type Combo = readonly [Card, Card];

export interface Range {
  /** hand class → weight in [0,1]. Absent class means weight 0. */
  weights: Map<string, number>;
  label: string;
}

export const TOTAL_COMBOS = 1326;

export function emptyRange(label = ''): Range {
  return { weights: new Map(), label };
}

function rankIndex(ch: string): number {
  return RANKS.indexOf(ch.toUpperCase() === '1' ? 'T' : ch.toUpperCase());
}

/** All concrete combos for one hand class, ignoring dead cards. */
export function classCombos(cls: string): Combo[] {
  const out: Combo[] = [];
  if (cls.length < 2) return out;
  const hi = rankIndex(cls[0]);
  const lo = rankIndex(cls[1]);
  if (hi < 0 || lo < 0) return out;

  if (hi === lo) {
    for (let a = 0; a < 4; a++) {
      for (let b = a + 1; b < 4; b++) out.push([makeCard(hi, a), makeCard(hi, b)]);
    }
    return out;
  }

  const suited = cls[2]?.toLowerCase() === 's';
  if (suited) {
    for (let s = 0; s < 4; s++) out.push([makeCard(hi, s), makeCard(lo, s)]);
  } else {
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) {
        if (a !== b) out.push([makeCard(hi, a), makeCard(lo, b)]);
      }
    }
  }
  return out;
}

/** Canonical class string for two rank indices. */
function cls(hi: number, lo: number, suited: boolean): string {
  if (hi === lo) return `${RANKS[hi]}${RANKS[hi]}`;
  const a = Math.max(hi, lo);
  const b = Math.min(hi, lo);
  return `${RANKS[a]}${RANKS[b]}${suited ? 's' : 'o'}`;
}

function addToken(weights: Map<string, number>, token: string): void {
  const trimmed = token.trim();
  if (!trimmed) return;

  // Optional ":0.5" weight suffix — used for the mixed strategies in the
  // charts, where a class is opened only part of the time.
  let body = trimmed;
  let weight = 1;
  const colon = trimmed.indexOf(':');
  if (colon > 0) {
    body = trimmed.slice(0, colon).trim();
    const w = Number(trimmed.slice(colon + 1));
    if (Number.isFinite(w)) weight = Math.max(0, Math.min(1, w));
  }

  const lower = body.toLowerCase();
  if (lower === 'random' || lower === 'any2' || lower === '100%') {
    for (let hi = 12; hi >= 0; hi--) {
      for (let lo = hi; lo >= 0; lo--) {
        if (hi === lo) weights.set(cls(hi, lo, false), weight);
        else {
          weights.set(cls(hi, lo, true), weight);
          weights.set(cls(hi, lo, false), weight);
        }
      }
    }
    return;
  }

  const set = (c: string): void => {
    const prev = weights.get(c) ?? 0;
    if (weight > prev) weights.set(c, weight);
  };

  // Dash form: "JJ-77", "A5s-A2s"
  const dash = body.indexOf('-');
  if (dash > 0) {
    const left = body.slice(0, dash).trim();
    const right = body.slice(dash + 1).trim();
    const lHi = rankIndex(left[0]);
    const lLo = rankIndex(left[1]);
    const rHi = rankIndex(right[0]);
    const rLo = rankIndex(right[1]);
    if (lHi < 0 || lLo < 0 || rHi < 0 || rLo < 0) return;
    const suited = left[2]?.toLowerCase() === 's';

    if (lHi === lLo && rHi === rLo) {
      const from = Math.min(lHi, rHi);
      const to = Math.max(lHi, rHi);
      for (let r = from; r <= to; r++) set(cls(r, r, false));
      return;
    }
    if (lHi === rHi) {
      const from = Math.min(lLo, rLo);
      const to = Math.max(lLo, rLo);
      for (let r = from; r <= to; r++) {
        if (r !== lHi) set(cls(lHi, r, suited));
      }
    }
    return;
  }

  // Plus form: "22+", "A2s+", "KTo+"
  const plus = body.endsWith('+');
  const core = plus ? body.slice(0, -1) : body;
  const hi = rankIndex(core[0]);
  const lo = rankIndex(core[1]);
  if (hi < 0 || lo < 0) return;

  if (hi === lo) {
    if (plus) for (let r = hi; r <= 12; r++) set(cls(r, r, false));
    else set(cls(hi, hi, false));
    return;
  }

  const suitFlag = core[2]?.toLowerCase();
  const high = Math.max(hi, lo);
  const low = Math.min(hi, lo);
  const variants: boolean[] = suitFlag === 's' ? [true] : suitFlag === 'o' ? [false] : [true, false];

  if (plus) {
    for (let r = low; r < high; r++) for (const s of variants) set(cls(high, r, s));
  } else {
    for (const s of variants) set(cls(high, low, s));
  }
}

/** Parse "22+, A2s+, KTo+, QJs" into a weighted range. */
export function parseRange(notation: string, label = ''): Range {
  const weights = new Map<string, number>();
  for (const token of notation.split(',')) addToken(weights, token);
  return { weights, label: label || notation };
}

/** Union of two ranges, taking the higher weight per class. */
export function unionRange(a: Range, b: Range, label = ''): Range {
  const weights = new Map(a.weights);
  for (const [k, v] of b.weights) {
    if ((weights.get(k) ?? 0) < v) weights.set(k, v);
  }
  return { weights, label: label || `${a.label} + ${b.label}` };
}

/**
 * Overlap of two ranges, taking the lower weight per class.
 *
 * The narrowing counterpart of `unionRange`: "hands they arrived with that also
 * fit what they are now representing". A player can only continue with hands
 * they actually have, so narrowing by replacement — swapping their range for a
 * fixed chart — could hand a capped caller premium holdings their line already
 * denied. Intersection cannot invent a combo.
 */
export function intersectRange(a: Range, b: Range, label = ''): Range {
  const weights = new Map<string, number>();
  for (const [k, v] of a.weights) {
    const w = Math.min(v, b.weights.get(k) ?? 0);
    if (w > 0.001) weights.set(k, w);
  }
  return { weights, label: label || a.label };
}

/** Drop every class in `remove` from `base` (used for "opened but did not 3-bet"). */
export function subtractRange(base: Range, remove: Range, label = ''): Range {
  const weights = new Map<string, number>();
  for (const [k, v] of base.weights) {
    const r = remove.weights.get(k) ?? 0;
    const left = v - r;
    if (left > 0.001) weights.set(k, left);
  }
  return { weights, label: label || base.label };
}

export interface ExpandedRange {
  combos: Combo[];
  weights: number[];
  /** Running sum of `weights`, for O(log n) weighted sampling. */
  cumulative: Float64Array;
  totalWeight: number;
}

/**
 * Expand a range to concrete combos, dropping any that use a dead card.
 * Returns an empty expansion when every combo is blocked — callers must treat
 * that as "no read available" rather than dividing by zero.
 */
export function expandRange(range: Range, dead: Iterable<Card>): ExpandedRange {
  const blocked = new Uint8Array(52);
  for (const c of dead) if (c >= 0 && c < 52) blocked[c] = 1;

  const combos: Combo[] = [];
  const weights: number[] = [];
  for (const [c, w] of range.weights) {
    if (w <= 0) continue;
    for (const combo of classCombos(c)) {
      if (blocked[combo[0]] || blocked[combo[1]]) continue;
      combos.push(combo);
      weights.push(w);
    }
  }

  const cumulative = new Float64Array(weights.length);
  let total = 0;
  for (let i = 0; i < weights.length; i++) {
    total += weights[i];
    cumulative[i] = total;
  }
  return { combos, weights, cumulative, totalWeight: total };
}

/**
 * The strongest `fraction` of all starting hands, by a given ordering.
 *
 * The inverse of `rangePercent`, and the piece that was missing: a range could
 * be written down and measured, but not built from a measurement. "This player
 * enters 55 per cent of pots" is the most reliable thing an opponent model
 * produces, and without this it could not be turned into cards.
 *
 * Counted in combos rather than in hand classes, because the 169 classes are
 * not the same size — there are six ways to hold a pair, four to hold a suited
 * hand and twelve to hold an offsuit one. Taking "the top 55 of 169 classes"
 * would quietly build a range a third too tight in pairs and too loose
 * everywhere else. Fractions are of the 1326 combos, which is what a VPIP
 * measures.
 *
 * The class straddling the boundary gets a partial weight instead of being
 * rounded in or out. That matters more than it looks: rounding out at 55 per
 * cent moves the boundary by up to twelve combos, nearly a full per cent of the
 * range, and the hands at the edge are exactly the marginal ones the boundary
 * is supposed to place.
 */
export function topFraction(fraction: number, ordering: readonly string[], label = ''): Range {
  const range = emptyRange(label || `top ${(fraction * 100).toFixed(0)}%`);
  if (fraction <= 0) return range;
  if (fraction >= 1) {
    for (const c of ordering) range.weights.set(c, 1);
    return range;
  }

  const target = fraction * TOTAL_COMBOS;
  let taken = 0;
  for (const c of ordering) {
    const size = classCombos(c).length;
    if (taken + size <= target) {
      range.weights.set(c, 1);
      taken += size;
      continue;
    }
    const remaining = target - taken;
    // Below a twentieth of a class, the partial weight is noise on a boundary
    // that is itself an estimate — stop rather than record it.
    if (remaining / size > 0.05) range.weights.set(c, remaining / size);
    break;
  }
  return range;
}

/** Fraction of all 1326 starting combos this range covers, weighted. */
export function rangePercent(range: Range): number {
  let total = 0;
  for (const [c, w] of range.weights) total += classCombos(c).length * w;
  return total / TOTAL_COMBOS;
}

/** Weight this range assigns to a specific two-card holding. */
export function weightOf(range: Range, a: Card, b: Card): number {
  const hi = Math.max(rankOf(a), rankOf(b));
  const lo = Math.min(rankOf(a), rankOf(b));
  const c = hi === lo ? cls(hi, lo, false) : cls(hi, lo, suitOf(a) === suitOf(b));
  return range.weights.get(c) ?? 0;
}

/**
 * The 13x13 grid used by the Strategy page — row 0 / col 0 is AA, suited
 * combos sit above the diagonal, offsuit below, exactly like every published
 * chart image.
 */
export function rangeGrid(range: Range): Array<Array<{ cls: string; weight: number }>> {
  const grid: Array<Array<{ cls: string; weight: number }>> = [];
  for (let r = 0; r < 13; r++) {
    const row: Array<{ cls: string; weight: number }> = [];
    for (let c = 0; c < 13; c++) {
      const hi = 12 - Math.min(r, c);
      const lo = 12 - Math.max(r, c);
      const suited = c > r;
      const name = cls(hi, lo, suited);
      row.push({ cls: name, weight: range.weights.get(name) ?? 0 });
    }
    grid.push(row);
  }
  return grid;
}
