/**
 * Card identification for the EvenBet client, from SVG geometry.
 *
 * The client draws each card face as an inline SVG data URI. There is no text
 * in it — the rank and the suit are both vector paths — so the card cannot be
 * "read". But every card is a fixed asset, so its path data is byte-identical
 * every time it appears, which makes an exact fingerprint possible. That is
 * strictly better than the template matcher this replaces: hash equality
 * cannot misread a card, and there is no confidence score to tune.
 *
 * Two details make it work:
 *
 *  - The clip-path ids differ between assets (`clip0_174_54`, `clip0_48_1189`
 *    …), a Figma export artifact. Hashing the raw SVG would produce unstable
 *    keys, so ids are stripped first.
 *
 *  - Rank and suit are fingerprinted *separately*, split by coordinate range
 *    within the 32x44 viewBox. That turns 52 things to learn into 17: the jack
 *    of clubs and the jack of hearts share a rank glyph.
 */

/** Paths entirely inside this coordinate are the corner rank index. */
const RANK_MAX_COORD = 13;
/** Paths beyond this are the card body outline, identical-ish across cards. */
const BODY_MIN_COORD = 41;

export interface CardFingerprint {
  /** Hash of the rank glyph paths. */
  rank: string;
  /** Hash of the suit pip paths. */
  suit: string;
  /** Dominant ink colour, as a coarse cross-check on the suit. */
  colour: string;
}

/** FNV-1a. Short, stable, and good enough to separate 52 fixed assets. */
export function hashString(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** Largest absolute coordinate in a path, used to place it on the card. */
export function maxCoord(d: string): number {
  let max = 0;
  const re = /-?\d+(?:\.\d+)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d)) !== null) {
    const v = Math.abs(parseFloat(m[0]));
    if (v > max) max = v;
  }
  return max;
}

/**
 * Fingerprint a decoded card SVG.
 *
 * The card body outline is excluded deliberately: it differs in the last
 * decimal place between assets (`M2.57066 43.75…` vs `M2.57067 43.75…`), so
 * including it would make every card its own suit.
 */
export function fingerprintSvg(svg: string): CardFingerprint | null {
  if (!svg) return null;
  const clean = svg.replace(/\sid="[^"]*"/g, '').replace(/url\(#[^)]*\)/g, 'url(#)');

  const rank: string[] = [];
  const suit: string[] = [];
  const re = /<path[^>]*\sd="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    const d = m[1].replace(/\s+/g, ' ').trim();
    const max = maxCoord(d);
    if (max >= BODY_MIN_COORD) continue; // card outline
    if (max < RANK_MAX_COORD) rank.push(d);
    else suit.push(d);
  }
  if (rank.length === 0 && suit.length === 0) return null;

  const colours = clean.match(/fill="(#[0-9A-Fa-f]{6})"/g) ?? [];
  const ink = colours.map((c) => c.slice(7, 14).toUpperCase()).find((c) => c !== '#FFFFFF') ?? '';

  return { rank: hashString(rank.join('|')), suit: hashString(suit.join('|')), colour: ink };
}

// ── The learned book ──────────────────────────────────────────────────────

export const RANKS = '23456789TJQKA';
export const SUITS = 'cdhs';

export interface CardBook {
  /** rank hash → 'A' | 'K' | … | '2' */
  ranks: Record<string, string>;
  /** suit hash → 'c' | 'd' | 'h' | 's' */
  suits: Record<string, string>;
}

export function emptyBook(): CardBook {
  return { ranks: {}, suits: {} };
}

export interface ResolvedCard {
  /** "As", or null when either half is still unknown. */
  card: string | null;
  rankKnown: boolean;
  suitKnown: boolean;
  fingerprint: CardFingerprint;
}

export function resolveCard(fp: CardFingerprint, book: CardBook): ResolvedCard {
  const r = book.ranks[fp.rank];
  const s = book.suits[fp.suit];
  return {
    card: r && s ? `${r}${s}` : null,
    rankKnown: !!r,
    suitKnown: !!s,
    fingerprint: fp,
  };
}

/** How much of the deck is identifiable — 13 ranks and 4 suits, not 52 cards. */
export function bookProgress(book: CardBook): { ranks: number; suits: number; complete: boolean; missingRanks: string[]; missingSuits: string[] } {
  const known = new Set(Object.values(book.ranks));
  const knownSuits = new Set(Object.values(book.suits));
  const missingRanks = [...RANKS].filter((r) => !known.has(r));
  const missingSuits = [...SUITS].filter((s) => !knownSuits.has(s));
  return {
    ranks: known.size,
    suits: knownSuits.size,
    complete: missingRanks.length === 0 && missingSuits.length === 0,
    missingRanks,
    missingSuits,
  };
}
