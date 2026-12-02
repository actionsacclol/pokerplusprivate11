/**
 * What the table reader remembers for the length of one hand.
 *
 * Every pass is one DOM read, and the client redraws freely: the fold badge
 * fades after a second and a half, the dealer chip is animated rather than
 * placed, a reserved seat carries a name and a stack like a player, and for a
 * few seconds after a pot is pushed every name on the table can read "Player
 * 3". Re-deriving the hand from each pass alone turned each of those into a
 * different hand: an opponent who had folded came back to life, the button
 * walked, hero went from UTG to BB with the same two cards, and hero vanished
 * from a table they were sitting at.
 *
 * Reported by an MCP client from 8.47M seat rows (2026-11-18, report B6/B7/
 * B10/B11/B12/B13). The rules here are the hand's, not the pass's:
 *
 *  - a hand has an identity (`handNumber`) that changes only on a real deal;
 *  - the button is found once per hand and held;
 *  - positions are frozen once hero first acts or the flop is down;
 *  - a seat that folded stays folded until it holds cards again;
 *  - hero, once found by name, is held through a short name blackout on the
 *    same seat at the same table — never onto a seat with a different real
 *    name (a wrong hero is worse than no hero; see the 2026-08-16 session).
 *
 * Pure and Electron-free so the rules can be pinned by a test.
 */

/** A seat as the hand memory needs to see it. */
export interface HandSeatNow {
  index: number;
  name: string | null;
  empty: boolean;
  /** Cards or card backs in front of the seat right now. */
  holding: boolean;
  /** This pass's own fold evidence (badge or marker). */
  foldedNow: boolean;
}

/** Placeholder names: the seat is occupied but its name is not readable. */
export const PLACEHOLDER_NAME_RE = /^\s*(player|seat|игрок)\s*#?\s*\d{1,2}\s*$/i;
/** A seat held for somebody who is not at the table. Never a player. */
export const RESERVED_NAME_RE = /\breserved\b/i;

export function nameReadable(name: string | null | undefined): boolean {
  return !!name && !!name.trim() && !PLACEHOLDER_NAME_RE.test(name) && !RESERVED_NAME_RE.test(name);
}

export function isReservedName(name: string | null | undefined): boolean {
  return !!name && RESERVED_NAME_RE.test(name);
}

export type PositionSource = 'markup' | 'chip' | 'blinds' | 'held' | null;

export interface HeroResolution {
  index: number;
  identifiedBy: 'username' | 'held' | null;
}

/** How long hero is held through a name blackout on the same seat. */
export const HERO_HOLD_MS = 15_000;

export class HandMemory {
  private epoch = '';
  private n = 0;
  private lastHeroCards = '';
  private dealer: { seat: number; source: PositionSource } | null = null;
  private frozen: Map<number, string> | null = null;
  private folded = new Map<number, string | null>();
  private hero: { index: number; tableId: string | null; at: number; name: string } | null = null;

  /** The current hand's number (counts up from 1 for the life of the process). */
  get handNumber(): number {
    return this.n;
  }

  /**
   * Advance to a new hand when the reader's epoch moved, or when this pass
   * carries evidence the epoch missed: hero's two known cards changed, or a
   * seat that folded in this hand is holding cards again (no seat gets cards
   * back mid-hand). The epoch alone misses a hand dealt straight over a
   * preflop fold-around, where there is no empty pass and no board to shrink.
   */
  observe(epoch: string, heroCards: string[], seats: HandSeatNow[]): string {
    const hc = heroCards.length === 2 ? [...heroCards].sort().join('') : '';
    const cardsChanged = hc !== '' && this.lastHeroCards !== '' && hc !== this.lastHeroCards;
    // One seat's cards lingering through a fold animation must not start a
    // hand (that would reset the dealt ring mid-hand); a fresh deal gives
    // cards back to every folder at once.
    const back = seats.filter((s) => this.folded.has(s.index) && s.holding && !s.foldedNow && this.folded.get(s.index) === s.name).length;
    const foldedBack = back >= 2;
    if (epoch !== this.epoch || cardsChanged || foldedBack || this.n === 0) {
      this.n++;
      this.dealer = null;
      this.frozen = null;
      this.folded.clear();
    }
    if (hc) this.lastHeroCards = hc;
    this.epoch = epoch;
    return `${epoch}/${this.n}`;
  }

  /** The button for this hand: the first one found is kept. */
  dealerSeat(found: number, source: PositionSource): { seat: number; source: PositionSource } {
    if (this.dealer) return { seat: this.dealer.seat, source: this.dealer.source === 'markup' ? 'markup' : 'held' };
    if (found >= 0) this.dealer = { seat: found, source };
    return { seat: found, source: found >= 0 ? source : null };
  }

  /**
   * Positions for this hand. Recomputed while the deal settles; frozen the
   * first time `freeze` is true (hero's first turn, or the flop), and then
   * returned unchanged for every seat that was in the frozen map.
   */
  positions(live: Map<number, string>, freeze: boolean): Map<number, string> {
    if (this.frozen) return this.frozen;
    if (freeze && live.size >= 2) this.frozen = new Map(live);
    return live;
  }

  get positionsFrozen(): boolean {
    return this.frozen !== null;
  }

  /**
   * Folded for the hand: this pass's evidence, or a fold seen earlier in the
   * same hand by the same occupant who holds no cards now.
   */
  foldedFor(s: HandSeatNow): boolean {
    if (s.empty) {
      this.folded.delete(s.index);
      return false;
    }
    if (s.foldedNow) {
      this.folded.set(s.index, s.name);
      return true;
    }
    const held = this.folded.get(s.index);
    if (held === undefined) return false;
    if (held !== s.name || s.holding) {
      this.folded.delete(s.index);
      return false;
    }
    return true;
  }

  /**
   * Hero's seat. By name when the name reads; otherwise the seat hero was
   * last found on, at the same table, for up to HERO_HOLD_MS, and only while
   * that seat's name is unreadable (blank or a "Player N" placeholder) and no
   * other seat carries hero's name.
   */
  resolveHero(byName: number, tableId: string | null, seats: Array<{ index: number; name: string | null; empty: boolean }>, now: number): HeroResolution {
    if (byName >= 0) {
      this.hero = { index: byName, tableId, at: now, name: seats[byName]?.name ?? '' };
      return { index: byName, identifiedBy: 'username' };
    }
    const h = this.hero;
    if (!h || h.tableId !== tableId || now - h.at > HERO_HOLD_MS) return { index: -1, identifiedBy: null };
    const seat = seats[h.index];
    if (!seat || seat.empty || nameReadable(seat.name)) return { index: -1, identifiedBy: null };
    return { index: h.index, identifiedBy: 'held' };
  }

  reset(): void {
    this.epoch = '';
    this.lastHeroCards = '';
    this.dealer = null;
    this.frozen = null;
    this.folded.clear();
    this.hero = null;
  }
}

/**
 * The community cards, split into runs.
 *
 * At a run-it-twice showdown the client draws a second board, and reading
 * every card left to right poured both into one 6-10 card "board" with the
 * shared cards repeated (3c 3c 6d 6d Ts Ts …). The extractor now reports the
 * cards in rows (by vertical position); this turns rows into boards. Run one
 * is the top row. Rows that are not a plausible board are dropped rather than
 * guessed at, and a single row longer than five with repeated cards is
 * de-duplicated in order, which recovers run one from the old flat read.
 */
export function splitBoards(rows: string[][]): { board: string[]; boards: string[][]; runItTwice: boolean } {
  const usable = rows.filter((r) => r.length > 0 && r.length <= 5);
  if (usable.length >= 2) {
    // Shared cards are drawn once per run, or once for both: complete each
    // later run from run one's prefix when it is short.
    const first = usable[0];
    const boards = usable.map((r) => (r.length < first.length ? [...first.slice(0, first.length - r.length), ...r] : r));
    return { board: boards[0], boards, runItTwice: true };
  }
  if (usable.length === 1) return { board: usable[0], boards: [usable[0]], runItTwice: false };
  const flat = rows.flat();
  if (flat.length <= 5) return { board: flat, boards: flat.length ? [flat] : [], runItTwice: false };
  const seen = new Set<string>();
  const run1: string[] = [];
  for (const c of flat) {
    if (seen.has(c)) continue;
    seen.add(c);
    if (run1.length < 5) run1.push(c);
  }
  return { board: run1, boards: [run1], runItTwice: true };
}

/** Cards that appear twice across hero's hand and the board, or none. */
export function duplicateCards(...groups: string[][]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const g of groups) for (const c of g) (seen.has(c) ? dup : seen).add(c);
  return [...dup];
}

export type SeatStatus = 'active' | 'folded' | 'all_in' | 'waiting' | 'sitting_out' | 'reserved' | 'empty';

/**
 * One word for what a seat is doing, from what the reader can see. `waiting`
 * is seated but not dealt into the hand in progress (a new arrival, or a
 * player the client is not dealing to); `sitting_out` is only reported for
 * hero, the one seat whose bench prompt is readable.
 */
export function seatStatus(s: {
  empty: boolean;
  name: string | null;
  dealtIn: boolean;
  folded: boolean;
  stackBB: number;
  stackReadable: boolean;
  handLive: boolean;
}): SeatStatus {
  if (s.empty) return 'empty';
  if (isReservedName(s.name)) return 'reserved';
  if (s.handLive && !s.dealtIn) return 'waiting';
  if (s.folded) return 'folded';
  if (s.dealtIn && s.stackReadable && s.stackBB <= 0.001) return 'all_in';
  return 'active';
}

/** A short, stable hash of a value, for "has anything changed" checks. */
export function stableHash(v: unknown): string {
  const text = JSON.stringify(v);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
