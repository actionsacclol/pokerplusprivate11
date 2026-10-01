/**
 * Hand reading: what hero actually has, and what they are drawing to.
 *
 * The equity number decides the action; this decides what the HUD *says*.
 * "Second pair, weak kicker" and "nut flush draw + overcard" are the lines a
 * player can sanity-check against their own read in the second and a half they
 * have to act — an equity percentage on its own is not reviewable.
 */

import { RANKS, rankOf, suitOf, type Card } from './cards';
import { categoryOf, evaluate, FLUSH, FULL_HOUSE, HIGH_CARD, PAIR, QUADS, STRAIGHT, TRIPS, TWO_PAIR } from './evaluator';

export interface HandStrength {
  /** Packed evaluator score for hero's best five. */
  score: number;
  category: number;
  /** Human label, e.g. "Top pair, top kicker". */
  label: string;
  /** Rough 0..1 absolute strength, for colour-coding only. */
  madeStrength: number;
  /** Hero uses at least one hole card in their best five. */
  usesHoleCards: boolean;
  /**
   * The made hand is hero's, not the board's.
   *
   * True when hero's hole cards lift the hand above what the board makes on
   * its own, or hold a rank the made hand is built from: the paired rank, the
   * trips, either pair of a two-pair, a boat's trips or pair, the quads. False
   * for KhTh on AhAdQd — the aces are the board's, hero has king high — which
   * used to be labelled "Top pair, top kicker" and, worse, matched the
   * `/^Top pair/` test two stack-off gates run on the label. Three hands in
   * one week's audit passed those gates holding nothing but a kicker.
   *
   * `usesHoleCards` is the weaker river-only test (a kicker satisfies it);
   * this one answers "is there a hand here", on every street.
   */
  madeWithHoleCards: boolean;
  flushDraw: 'none' | 'backdoor' | 'draw' | 'nut-draw';
  straightDraw: 'none' | 'gutshot' | 'open-ended';
  /** Hole cards that beat every board card. */
  overcards: number;
  /** Cards in the remaining deck that improve hero's hand category. */
  outs: number;
  /** Every distinct improving card, for the HUD's "outs" tooltip. */
  outCards: Card[];
}

const PAIR_LABELS = ['Top pair', 'Second pair', 'Third pair', 'Weak pair'];

function kickerLabel(kicker: number, paired: number, board: Card[]): string {
  if (kicker < 0) return '';
  const boardRanks = board.map(rankOf);
  const higher = boardRanks.filter((r) => r > kicker && r !== paired).length;
  if (kicker >= 11) return ', top kicker';
  if (higher === 0 && kicker >= 9) return ', good kicker';
  if (kicker <= 6) return ', weak kicker';
  return '';
}

/** Rank indices present in `cards`, high to low, deduplicated. */
function distinctRanks(cards: Card[]): number[] {
  const seen = new Set<number>();
  for (const c of cards) seen.add(rankOf(c));
  return [...seen].sort((a, b) => b - a);
}

function hasStraight(mask: number): boolean {
  const m = ((mask << 1) | ((mask >> 12) & 1)) & 0x3fff;
  for (let hi = 13; hi >= 4; hi--) if (((m >> (hi - 4)) & 0x1f) === 0x1f) return true;
  return false;
}

export function analyseStrength(hero: Card[], board: Card[]): HandStrength {
  const all = [...hero, ...board];
  const score = evaluate(all, all.length);
  const category = categoryOf(score);

  // ── Draws ───────────────────────────────────────────────────────────────
  const suitCounts = [0, 0, 0, 0];
  const heroSuits = [0, 0, 0, 0];
  for (const c of all) suitCounts[suitOf(c)]++;
  for (const c of hero) heroSuits[suitOf(c)]++;

  // A draw needs a card still to come. Four to a flush on a finished board is
  // not a flush draw, it is a busted one, and the missing card is never coming.
  //
  // This was not academic. The draw fields fed `strongDraw` in decision.ts,
  // which is the exemption on both anti-spew guards — "value bets clear this by
  // equity; real draws are exempt". On the river every four-flush and every
  // one-off straight read as a live draw, so the exemption was permanently on
  // and the guards were disabled on the street with the biggest pots in it.
  // What came out the other side was bets reasoned "Semi-bluff with 0 outs" —
  // 35 of them across the recordings — including 56.5bb pushed into a finished
  // board holding ace-high with 1% equity, called a nut flush draw.
  //
  // Outs were already gated this way a few lines below; only the draw flags
  // were missed. The backdoor branch is stricter for the same reason: running
  // two cards needs two cards left, so the turn cannot hold one either.
  const cardsToCome = Math.max(0, 5 - board.length);

  let flushDraw: HandStrength['flushDraw'] = 'none';
  let flushSuit = -1;
  if (cardsToCome > 0) {
    for (let s = 0; s < 4; s++) {
      if (heroSuits[s] === 0) continue;
      if (suitCounts[s] === 4) {
        flushDraw = 'draw';
        flushSuit = s;
      } else if (suitCounts[s] === 3 && cardsToCome >= 2 && flushDraw === 'none') {
        flushDraw = 'backdoor';
        flushSuit = s;
      }
    }
  }
  if (flushDraw === 'draw' && flushSuit >= 0) {
    // Nut draw only if hero holds the ace of that suit and it is not on board.
    const heroHasAce = hero.some((c) => suitOf(c) === flushSuit && rankOf(c) === 12);
    if (heroHasAce) flushDraw = 'nut-draw';
  }
  if (category >= FLUSH) flushDraw = 'none';

  const rankMask = all.reduce((m, c) => m | (1 << rankOf(c)), 0);
  let straightCompleters = 0;
  if (category < STRAIGHT && cardsToCome > 0) {
    for (let r = 0; r < 13; r++) {
      if (rankMask & (1 << r)) continue;
      if (hasStraight(rankMask | (1 << r))) straightCompleters++;
    }
  }
  const straightDraw: HandStrength['straightDraw'] =
    straightCompleters >= 2 ? 'open-ended' : straightCompleters === 1 ? 'gutshot' : 'none';

  // ── Outs: every remaining card that lifts hero's hand category ──────────
  const used = new Set(all);
  const outCards: Card[] = [];
  if (board.length >= 3 && board.length < 5) {
    for (let c = 0; c < 52; c++) {
      if (used.has(c)) continue;
      const next = [...all, c];
      if (categoryOf(evaluate(next, next.length)) > category) outCards.push(c);
    }
  }

  // ── Overcards ───────────────────────────────────────────────────────────
  const boardHigh = board.length ? Math.max(...board.map(rankOf)) : -1;
  const overcards = hero.filter((c) => rankOf(c) > boardHigh).length;

  // ── Does hero's best five actually use a hole card? ─────────────────────
  let usesHoleCards = true;
  if (board.length === 5) {
    usesHoleCards = evaluate(board, 5) < score;
  }

  const madeWithHoleCards = madeByHero(hero, board, score, category);

  const label = describe(hero, board, score, category, {
    flushDraw,
    straightDraw,
    usesHoleCards,
    madeWithHoleCards,
    overcards,
  });

  return {
    score,
    category,
    label,
    madeStrength: strengthOf(category, score, board),
    usesHoleCards,
    madeWithHoleCards,
    flushDraw,
    straightDraw,
    overcards,
    outs: outCards.length,
    outCards,
  };
}

/**
 * What the board makes by itself: rank multiplicities before the river, the
 * evaluator once five cards are down and a straight or flush is possible.
 */
function boardCategory(board: Card[]): number {
  if (board.length < 3) return -1;
  if (board.length === 5) return categoryOf(evaluate(board, 5));
  const counts = new Map<number, number>();
  for (const c of board) counts.set(rankOf(c), (counts.get(rankOf(c)) ?? 0) + 1);
  let pairs = 0;
  let trips = false;
  let quads = false;
  for (const n of counts.values()) {
    if (n === 4) quads = true;
    else if (n === 3) trips = true;
    else if (n === 2) pairs++;
  }
  if (quads) return QUADS;
  if (trips) return TRIPS;
  if (pairs >= 2) return TWO_PAIR;
  if (pairs === 1) return PAIR;
  return HIGH_CARD;
}

/** See `HandStrength.madeWithHoleCards`. */
function madeByHero(hero: Card[], board: Card[], score: number, category: number): boolean {
  if (board.length < 3) return true;
  const onBoard = boardCategory(board);
  if (category > onBoard) return true;
  if (category === HIGH_CARD) return false;
  const heroRanks = hero.map(rankOf);
  const a = (score >> 16) & 0xf;
  const b = (score >> 12) & 0xf;
  switch (category) {
    case PAIR:
    case TRIPS:
    case QUADS:
      return heroRanks.includes(a);
    case TWO_PAIR:
    case FULL_HOUSE:
      return heroRanks.includes(a) || heroRanks.includes(b);
    default:
      // A straight or flush the board also makes: hero's is a hand of their
      // own only when it beats the board's.
      return board.length === 5 ? evaluate(board, 5) < score : true;
  }
}

function describe(
  hero: Card[],
  board: Card[],
  score: number,
  category: number,
  extra: {
    flushDraw: HandStrength['flushDraw'];
    straightDraw: HandStrength['straightDraw'];
    usesHoleCards: boolean;
    madeWithHoleCards: boolean;
    overcards: number;
  },
): string {
  if (board.length === 0) {
    const [a, b] = hero;
    const ra = rankOf(a);
    const rb = rankOf(b);
    if (ra === rb) return `Pocket ${RANKS[ra]}${RANKS[ra]}`;
    const suited = suitOf(a) === suitOf(b) ? 'suited' : 'offsuit';
    const hi = Math.max(ra, rb);
    const lo = Math.min(ra, rb);
    return `${RANKS[hi]}${RANKS[lo]} ${suited}`;
  }

  const draws: string[] = [];
  if (extra.flushDraw === 'nut-draw') draws.push('nut flush draw');
  else if (extra.flushDraw === 'draw') draws.push('flush draw');
  else if (extra.flushDraw === 'backdoor') draws.push('backdoor flush');
  if (extra.straightDraw === 'open-ended') draws.push('open-ended straight draw');
  else if (extra.straightDraw === 'gutshot') draws.push('gutshot');

  let made: string;
  const boardRanks = distinctRanks(board);
  const heroHigh = RANKS[Math.max(...hero.map(rankOf))];

  if (category > TWO_PAIR) {
    made = MADE_LABELS[category];
    if (!extra.usesHoleCards) made = `${made} (playing the board)`;
    else if (!extra.madeWithHoleCards) made = `${made} on the board, ${heroHigh} high`;
  } else if (category === TWO_PAIR) {
    const hi = (score >> 16) & 0xf;
    const lo = (score >> 12) & 0xf;
    // Both pairs on the board and neither in hero's hand: hero has a kicker,
    // not two pair, and the label must not say otherwise.
    made = extra.madeWithHoleCards ? `Two pair, ${RANKS[hi]}s and ${RANKS[lo]}s` : `${heroHigh} high on a double-paired board`;
  } else if (category === PAIR && !extra.madeWithHoleCards) {
    // The pair is the board's. KhTh on AhAdQd is king high, whatever the
    // evaluator's pair slot says, and calling it "Top pair, top kicker" put a
    // kicker through the stack-off gates as a made hand.
    made = `${heroHigh} high on a paired board`;
  } else if (category === PAIR) {
    const paired = (score >> 16) & 0xf;
    const kicker = (score >> 12) & 0xf;
    const heroRanks = hero.map(rankOf);
    const isPocket = heroRanks[0] === heroRanks[1] && heroRanks[0] === paired;
    const onBoard = boardRanks.includes(paired);

    if (isPocket) {
      made = paired > boardRanks[0] ? `Overpair, ${RANKS[paired]}s` : `Pocket ${RANKS[paired]}s`;
    } else if (!onBoard) {
      made = `Pair of ${RANKS[paired]}s`;
    } else {
      const idx = boardRanks.indexOf(paired);
      const base = PAIR_LABELS[Math.min(idx, PAIR_LABELS.length - 1)];
      made = base + kickerLabel(kicker, paired, board);
    }
  } else {
    const top = (score >> 16) & 0xf;
    made = extra.overcards >= 2 ? `${RANKS[top]} high, two overcards` : `${RANKS[top]} high`;
  }

  if (draws.length === 0) return made;
  if (category <= HIGH_CARD) return draws[0].charAt(0).toUpperCase() + draws[0].slice(1) + (draws[1] ? ` + ${draws[1]}` : '');
  return `${made} + ${draws.join(' + ')}`;
}

const MADE_LABELS: Record<number, string> = {
  3: 'Three of a kind',
  4: 'Straight',
  5: 'Flush',
  6: 'Full house',
  7: 'Four of a kind',
  8: 'Straight flush',
};

/**
 * Absolute strength on a 0..1 scale, used only to tint the HUD. Relative
 * strength against villain's range is what the decision actually uses, and the
 * two can disagree sharply — top pair is a monster heads-up and a bluff-catcher
 * against a river jam.
 */
function strengthOf(category: number, score: number, board: Card[]): number {
  if (board.length === 0) return 0;
  const base = [0.08, 0.3, 0.5, 0.68, 0.8, 0.86, 0.93, 0.98, 1][category] ?? 0;
  // Nudge within the category by the primary kicker so top pair reads stronger
  // than bottom pair without crossing into the two-pair band.
  const k1 = (score >> 16) & 0xf;
  return Math.min(1, base + (k1 / 12) * 0.06);
}
