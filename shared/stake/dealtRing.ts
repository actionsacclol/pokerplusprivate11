/**
 * Who is in the hand, remembered for the length of the hand.
 *
 * The table reader decides "dealt in" from what is on screen this pass: cards
 * or card backs, a chip in front, or the client's folded-cards marker. The
 * marker has never matched once on this client, and a folded seat's cards are
 * gone, so a seat that folds with nothing in front simply vanished from the
 * ring — and every other seat was renamed from the smaller ring that was left.
 * In one audited hand the small blind became the button, the big blind the
 * small blind and the opener the big blind, all because the button had folded.
 *
 * Pure and Electron-free so it can be pinned by a test. The reader feeds it
 * every pass; it returns the seats that have been in the hand at any point
 * since the deal, which is the set positions must be counted over.
 */

export interface RingSeatNow {
  index: number;
  /** The occupant, so a seat that changes hands mid-hand is not carried over. */
  name: string | null;
  empty: boolean;
  /** Whether this pass's evidence says the seat is in the hand right now. */
  dealtNow: boolean;
}

export class DealtRingLock {
  private epoch = '';
  private seats = new Map<number, string | null>();

  /**
   * The seats in the hand identified by `epoch`, in the order `ring` gives
   * them. A new epoch starts the set afresh; within an epoch a seat seen dealt
   * in stays in until it empties or its occupant changes.
   */
  resolve(epoch: string, ring: number[], seats: RingSeatNow[]): number[] {
    if (epoch !== this.epoch) {
      this.epoch = epoch;
      this.seats.clear();
    }
    for (const s of seats) {
      if (s.empty) {
        this.seats.delete(s.index);
        continue;
      }
      const held = this.seats.get(s.index);
      if (held !== undefined && held !== s.name) this.seats.delete(s.index);
      if (s.dealtNow) this.seats.set(s.index, s.name);
    }
    return ring.filter((i) => this.seats.has(i));
  }

  /** Forget the hand — a table change, or a session starting. */
  reset(): void {
    this.epoch = '';
    this.seats.clear();
  }
}

/**
 * A hand's identity from one pass to the next: the same table, and no deal
 * since. A deal is cards appearing where there were none, or the board getting
 * shorter (a new hand dealt straight over the last one, with no empty pass
 * between).
 */
export class HandEpoch {
  private tableId: string | null = null;
  private anyCards = false;
  private boardLen = 0;
  private n = 0;

  /** Advance if this pass begins a new hand; returns the epoch key. */
  observe(tableId: string | null, anyCards: boolean, boardLen: number): string {
    const newTable = tableId !== this.tableId;
    const dealt = anyCards && (!this.anyCards || boardLen < this.boardLen);
    if (newTable || dealt) this.n++;
    this.tableId = tableId;
    this.anyCards = anyCards;
    this.boardLen = boardLen;
    return `${tableId ?? ''}#${this.n}`;
  }

  reset(): void {
    this.tableId = null;
    this.anyCards = false;
    this.boardLen = 0;
    this.n = 0;
  }
}
