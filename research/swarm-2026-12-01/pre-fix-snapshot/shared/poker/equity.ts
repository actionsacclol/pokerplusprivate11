/**
 * Hand equity: how often hero's holding wins, ties or loses by showdown
 * against one or more villain ranges, given the current board.
 *
 * Exact enumeration is used whenever the remaining tree is small enough
 * (heads-up on the turn or river), Monte Carlo otherwise. Ties are counted
 * separately and scored as a fractional win rather than a loss — chops are
 * common enough on paired and coordinated boards that folding them into
 * "lose" understates equity by several points.
 */

import type { Card } from './cards';
import { evaluate } from './evaluator';
import { expandRange, type ExpandedRange, type Range } from './ranges';

export interface EquityResult {
  /** Win share including a proportional share of ties, in [0,1]. */
  equity: number;
  win: number;
  tie: number;
  lose: number;
  samples: number;
  exact: boolean;
  ms: number;
}

export interface EquityOptions {
  /** Monte Carlo trials. Ignored when the spot is enumerated exactly. */
  iterations?: number;
  /** Fixed seed makes a decision reproducible — used by the tests. */
  seed?: number;
  /**
   * One entry per villain; `null` means "any two cards". Shorter than
   * `villains` is padded with nulls, so passing `[range]` against 2 villains
   * models one reader and one unknown.
   */
  villainRanges?: Array<Range | null>;
  /**
   * Already-expanded villain ranges, taking precedence over `villainRanges`
   * entry for entry.
   *
   * This exists for the ranges that are built combo by combo rather than
   * written in chart notation — the subset of a range that continues against a
   * bet, which is a set of concrete holdings and cannot be expressed as "77+,
   * ATs+". Expansions passed here must already have hero's cards and the board
   * removed, because nothing downstream will do it for them.
   */
  villainExpansions?: Array<ExpandedRange | null>;
  /** Hard wall-clock ceiling; the loop stops early rather than stalling the HUD. */
  timeBudgetMs?: number;
}

/** xorshift32 — small, fast, and seedable so results are reproducible. */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  if (s === 0) s = 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
}

function emptyResult(exact: boolean): EquityResult {
  return { equity: 0, win: 0, tie: 0, lose: 0, samples: 0, exact, ms: 0 };
}

/** Index of the first cumulative entry >= target. */
function pickWeighted(cum: Float64Array, target: number): number {
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function handEquity(
  hero: Card[],
  board: Card[],
  villains: number,
  opts: EquityOptions = {},
): EquityResult {
  const started = Date.now();
  if (hero.length !== 2 || villains < 1) return emptyResult(false);
  if (board.length > 5) return emptyResult(false);

  const iterations = Math.max(200, opts.iterations ?? 12000);
  const timeBudget = opts.timeBudgetMs ?? 400;
  const rng = makeRng(opts.seed ?? ((Date.now() ^ (hero[0] << 8) ^ hero[1]) >>> 0));

  const known: Card[] = [...hero, ...board];
  const baseUsed = new Uint8Array(52);
  for (const c of known) {
    if (c < 0 || c > 51 || baseUsed[c]) return emptyResult(false); // duplicate/invalid input
    baseUsed[c] = 1;
  }

  // Pre-expand each villain range once, blocking hero's cards and the board.
  const ranges: Array<ExpandedRange | null> = [];
  for (let v = 0; v < villains; v++) {
    const supplied = opts.villainExpansions?.[v] ?? null;
    if (supplied) {
      ranges.push(supplied.combos.length > 0 ? supplied : null);
      continue;
    }
    const r = opts.villainRanges?.[v] ?? null;
    if (!r) {
      ranges.push(null);
      continue;
    }
    const ex = expandRange(r, known);
    // A range fully blocked by the board tells us nothing; fall back to random
    // rather than silently reporting 0% equity.
    ranges.push(ex.combos.length > 0 ? ex : null);
  }

  const boardToCome = 5 - board.length;
  const exactBudget = 400_000;

  // ── Exact enumeration, heads-up, turn or river ──────────────────────────
  if (villains === 1 && boardToCome <= 1) {
    const ex = ranges[0];
    const villainCombos = ex ? ex.combos.length : 0;
    const riverOuts = boardToCome === 1 ? 52 - known.length : 1;
    const work = (villainCombos || 990) * riverOuts;
    if (work <= exactBudget) {
      return enumerateHeadsUp(hero, board, ex, baseUsed, started);
    }
  }

  // ── Monte Carlo ─────────────────────────────────────────────────────────
  const used = new Uint8Array(52);
  const avail = new Int32Array(52);
  const heroHand = new Int32Array(7);
  const villHand = new Int32Array(7);
  const villCards = new Int32Array(villains * 2);

  let win = 0;
  let tie = 0;
  let lose = 0;
  let done = 0;

  for (let iter = 0; iter < iterations; iter++) {
    if ((iter & 1023) === 0 && iter > 0 && Date.now() - started > timeBudget) break;

    used.set(baseUsed);

    // Deal each ranged villain first: their hands constrain the deck.
    let randomVillains = 0;
    for (let v = 0; v < villains; v++) {
      const ex = ranges[v];
      if (!ex) {
        villCards[v * 2] = -1;
        villCards[v * 2 + 1] = -1;
        randomVillains++;
        continue;
      }
      let a = -1;
      let b = -1;
      for (let attempt = 0; attempt < 48; attempt++) {
        const idx = pickWeighted(ex.cumulative, (rng() / 4294967296) * ex.totalWeight);
        const combo = ex.combos[idx];
        if (!used[combo[0]] && !used[combo[1]]) {
          a = combo[0];
          b = combo[1];
          break;
        }
      }
      if (a < 0) {
        // Every sampled combo collided with an already-dealt card. Treat this
        // villain as unknown for this trial instead of biasing toward whatever
        // happens to be left.
        villCards[v * 2] = -1;
        villCards[v * 2 + 1] = -1;
        randomVillains++;
        continue;
      }
      used[a] = 1;
      used[b] = 1;
      villCards[v * 2] = a;
      villCards[v * 2 + 1] = b;
    }

    // Remaining deck, then a partial Fisher-Yates over just the cards needed.
    let n = 0;
    for (let c = 0; c < 52; c++) if (!used[c]) avail[n++] = c;
    const need = boardToCome + randomVillains * 2;
    if (need > n) break;
    for (let i = 0; i < need; i++) {
      const j = i + (rng() % (n - i));
      const t = avail[i];
      avail[i] = avail[j];
      avail[j] = t;
    }

    // Fill the runout, then hand the rest to the unknown villains.
    let cursor = 0;
    heroHand[0] = hero[0];
    heroHand[1] = hero[1];
    for (let i = 0; i < board.length; i++) heroHand[2 + i] = board[i];
    for (let i = 0; i < boardToCome; i++) heroHand[2 + board.length + i] = avail[cursor++];

    const heroScore = evaluate(heroHand, 7);

    let bestVillain = -1;
    for (let v = 0; v < villains; v++) {
      let a = villCards[v * 2];
      let b = villCards[v * 2 + 1];
      if (a < 0) {
        a = avail[cursor++];
        b = avail[cursor++];
      }
      villHand[0] = a;
      villHand[1] = b;
      for (let i = 0; i < 5; i++) villHand[2 + i] = heroHand[2 + i];
      const s = evaluate(villHand, 7);
      if (s > bestVillain) bestVillain = s;
    }

    if (heroScore > bestVillain) win++;
    else if (heroScore === bestVillain) tie++;
    else lose++;
    done++;
  }

  if (done === 0) return emptyResult(false);
  return {
    equity: (win + tie / 2) / done,
    win: win / done,
    tie: tie / done,
    lose: lose / done,
    samples: done,
    exact: false,
    ms: Date.now() - started,
  };
}

/** Full enumeration of a heads-up spot with at most one card to come. */
function enumerateHeadsUp(
  hero: Card[],
  board: Card[],
  ex: ExpandedRange | null,
  baseUsed: Uint8Array,
  started: number,
): EquityResult {
  const heroHand = new Int32Array(7);
  const villHand = new Int32Array(7);
  const boardToCome = 5 - board.length;

  // Villain holdings: the range if we have one, otherwise every legal combo.
  const combos: Array<[Card, Card]> = [];
  const weights: number[] = [];
  if (ex) {
    for (let i = 0; i < ex.combos.length; i++) {
      combos.push([ex.combos[i][0], ex.combos[i][1]]);
      weights.push(ex.weights[i]);
    }
  } else {
    for (let a = 0; a < 52; a++) {
      if (baseUsed[a]) continue;
      for (let b = a + 1; b < 52; b++) {
        if (baseUsed[b]) continue;
        combos.push([a, b]);
        weights.push(1);
      }
    }
  }

  const runouts: Card[] = [];
  if (boardToCome === 1) {
    for (let c = 0; c < 52; c++) if (!baseUsed[c]) runouts.push(c);
  } else {
    runouts.push(-1);
  }

  let win = 0;
  let tie = 0;
  let lose = 0;
  let total = 0;

  for (let ci = 0; ci < combos.length; ci++) {
    const [va, vb] = combos[ci];
    const w = weights[ci];
    for (const river of runouts) {
      if (river >= 0 && (river === va || river === vb)) continue;

      heroHand[0] = hero[0];
      heroHand[1] = hero[1];
      for (let i = 0; i < board.length; i++) heroHand[2 + i] = board[i];
      if (river >= 0) heroHand[2 + board.length] = river;

      villHand[0] = va;
      villHand[1] = vb;
      for (let i = 0; i < 5; i++) villHand[2 + i] = heroHand[2 + i];

      const hs = evaluate(heroHand, 7);
      const vs = evaluate(villHand, 7);
      if (hs > vs) win += w;
      else if (hs === vs) tie += w;
      else lose += w;
      total += w;
    }
  }

  if (total === 0) return emptyResult(true);
  return {
    equity: (win + tie / 2) / total,
    win: win / total,
    tie: tie / total,
    lose: lose / total,
    samples: Math.round(total),
    exact: true,
    ms: Date.now() - started,
  };
}
