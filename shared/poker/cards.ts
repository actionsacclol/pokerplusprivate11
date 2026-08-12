/**
 * Card representation.
 *
 * A card is a single integer 0..51 packed as `rank * 4 + suit`:
 *   rank 0..12 = deuce..ace   (index, NOT the printed rank)
 *   suit 0..3  = clubs, diamonds, hearts, spades
 *
 * Integers rather than objects because the equity simulator evaluates on the
 * order of a million hands per decision — every allocation in that loop shows
 * up as jank on the HUD.
 */

export type Card = number;

export const RANKS = '23456789TJQKA';
export const SUITS = 'cdhs';

/** Unicode pips, in SUITS order. Used by the UI and by the AI prompts. */
export const SUIT_GLYPHS = ['♣', '♦', '♥', '♠'] as const;

export const CLUBS = 0;
export const DIAMONDS = 1;
export const HEARTS = 2;
export const SPADES = 3;

export function makeCard(rank: number, suit: number): Card {
  return rank * 4 + suit;
}

export function rankOf(card: Card): number {
  return card >> 2;
}

export function suitOf(card: Card): number {
  return card & 3;
}

/** "As", "Td", "7h" → card index. Returns -1 when unparseable. */
export function parseCard(text: string): Card {
  if (!text) return -1;
  const cleaned = text.trim().replace(/10/g, 'T');
  if (cleaned.length < 2) return -1;

  const rank = RANKS.indexOf(cleaned[0].toUpperCase());
  if (rank < 0) return -1;

  const suitChar = cleaned[1];
  let suit = SUITS.indexOf(suitChar.toLowerCase());
  if (suit < 0) suit = SUIT_GLYPHS.indexOf(suitChar as (typeof SUIT_GLYPHS)[number]);
  if (suit < 0) return -1;

  return makeCard(rank, suit);
}

/** "AsKd" / "As Kd" / "A♠ K♦" → cards. Unparseable tokens are dropped. */
export function parseCards(text: string): Card[] {
  if (!text) return [];
  const out: Card[] = [];
  // Match a rank followed by a letter suit or a pip, with optional whitespace.
  const re = /(10|[AKQJTakqjt2-9])\s*([cdhsCDHS♣♦♥♠])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const c = parseCard(`${m[1]}${m[2]}`);
    if (c >= 0) out.push(c);
  }
  return out;
}

/** Card index → "As". */
export function formatCard(card: Card): string {
  if (card < 0 || card > 51) return '??';
  return `${RANKS[rankOf(card)]}${SUITS[suitOf(card)]}`;
}

/** Card index → "A♠", for display. */
export function prettyCard(card: Card): string {
  if (card < 0 || card > 51) return '??';
  return `${RANKS[rankOf(card)]}${SUIT_GLYPHS[suitOf(card)]}`;
}

export function formatCards(cards: Card[]): string {
  return cards.map(formatCard).join(' ');
}

export function prettyCards(cards: Card[]): string {
  return cards.map(prettyCard).join(' ');
}

/** True when every card is a distinct, in-range index. */
export function isValidCardSet(cards: Card[]): boolean {
  const seen = new Set<number>();
  for (const c of cards) {
    if (!Number.isInteger(c) || c < 0 || c > 51) return false;
    if (seen.has(c)) return false;
    seen.add(c);
  }
  return true;
}

/**
 * Canonical two-card class: "AKs", "AKo", "TT".
 * Used to look up preflop charts, which are indexed by class rather than by
 * the 1326 individual combos.
 */
export function handClass(a: Card, b: Card): string {
  const ra = rankOf(a);
  const rb = rankOf(b);
  const hi = Math.max(ra, rb);
  const lo = Math.min(ra, rb);
  if (hi === lo) return `${RANKS[hi]}${RANKS[lo]}`;
  const suited = suitOf(a) === suitOf(b);
  return `${RANKS[hi]}${RANKS[lo]}${suited ? 's' : 'o'}`;
}

/** A full 52-card deck, in index order. */
export function fullDeck(): Card[] {
  const d: Card[] = new Array(52);
  for (let i = 0; i < 52; i++) d[i] = i;
  return d;
}

/** Deck minus `dead`, as a fresh array. */
export function deckWithout(dead: Iterable<Card>): Card[] {
  const blocked = new Uint8Array(52);
  for (const c of dead) if (c >= 0 && c < 52) blocked[c] = 1;
  const out: Card[] = [];
  for (let i = 0; i < 52; i++) if (!blocked[i]) out.push(i);
  return out;
}
