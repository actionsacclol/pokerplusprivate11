// A hand history for everybody at the table, rebuilt from what the screen shows.
//
// The recorder has always written what the hero decided and what the hero's
// stack did. It never wrote what anybody else did — and every question left
// open by the 2026-09-01 fleet round needs exactly that: what villains call a
// river bet with, whether a bigger value bet is paid as often, how often a
// barrel gets through, who at the table the money actually comes from, and
// how much of each pot the house keeps.
//
// The extractor already reads, on every pass, each seat's chips in front,
// fold marker, action badge, on-the-clock flag, stack and face-up cards. This
// module turns that stream of snapshots into hands: a roster at the deal,
// one action per seat per decision with its size and the time it took, the
// cards that were shown, and every seat's result when the pot is awarded.
// Inference, not observation — two seats acting inside one read interval
// are ordered by seating, and a check is a seat that was on the clock and
// left it without a chip moving — so every action says how it was inferred.
//
// Pure: no Electron, no DOM. Fed by the autopilot loop live, and replayable
// from a session's frames.jsonl offline, which is how it is validated.

export interface HHSeatIn {
  index: number;
  name: string;
  stackBB: number;
  betBB: number;
  betSource: string | null;
  lastAction: string | null;
  empty: boolean;
  folded: boolean;
  dealtIn: boolean;
  active: boolean;
  dealer: boolean;
  hero: boolean;
  position: string | null;
  cards: string[];
}

export interface HHTableIn {
  at: number;
  seats: HHSeatIn[];
  board: string[];
  potBB: number;
  turn: 'no-hand' | 'ours' | 'theirs' | 'unknown';
  heroIndex: number;
  smallBlind?: number;
  bigBlind?: number;
}

export type HHStreet = 'preflop' | 'flop' | 'turn' | 'river';
export type HHActionKind = 'POST' | 'FOLD' | 'CHECK' | 'CALL' | 'BET' | 'RAISE' | 'ALL-IN';

export interface HHRosterSeat {
  seat: number;
  name: string;
  position: string | null;
  /** Stack at the deal, blinds included (chips behind plus chips posted). */
  stackBB: number;
  hero: boolean;
  dealer: boolean;
}

export type HHEvent =
  | { kind: 'hand-start'; hand: number; at: number; button: number | null; seats: HHRosterSeat[]; smallBlind: number | null; bigBlind: number | null }
  | {
      kind: 'act';
      hand: number;
      at: number;
      street: HHStreet;
      seat: number;
      name: string;
      action: HHActionKind;
      /** Chips added by this action. */
      amountBB: number;
      /** The seat's street total after it. */
      toBB: number;
      /** The pot as read before the action, current street's chips included. */
      potBB: number;
      /** Time on the clock before acting, when the clock was seen; else null. */
      thinkMs: number | null;
      /**
       * Time since the previous action in this hand was observed (the deal, for
       * the first one). Null on inferred `order` acts, whose moment is unknown
       * by construction.
       *
       * Exists because `thinkMs` was null on all 102,205 acts across the
       * 2026-09-18 corpus: the seat's on-the-clock marker never matched the
       * client, so the clock was never seen. This needs no marker — the
       * recorder already knows when it saw each action — and it is the signal
       * that separated humans (decision-time CV 0.68–1.02) from nobody at all
       * in that round. Bounded by the read cadence, so accurate to about a
       * second; comparable across seats because it is the same clock for all.
       */
      sinceLastMs: number | null;
      /**
       * How the action was inferred: chips moved, the fold marker, the badge,
       * the clock leaving without a chip, or the action order passing the
       * seat by (a later seat acted, or the street closed, so this one must
       * have checked).
       */
      via: 'chips' | 'fold' | 'badge' | 'clock' | 'order';
    }
  | { kind: 'cards'; hand: number; at: number; seat: number; name: string; cards: string[] }
  | {
      kind: 'hand-end';
      hand: number;
      at: number;
      board: string[];
      /** The largest pot read during the hand. */
      potBB: number;
      /** Per seat: stack after the award minus stack at the deal. Null when the seat could not be read at both ends. */
      results: Array<{ seat: number; name: string; deltaBB: number | null }>;
      /** What the table lost between the deal and the award — the rake — when every seat was readable; else null. */
      rakeBB: number | null;
      /** Seats whose stack grew. */
      winners: number[];
      /** Why the hand closed: the pot was cleared, a new hand was dealt over it, or the session stopped. */
      closedBy: 'award' | 'next-hand' | 'flush';
    };

const EPS = 0.01;

interface SeatState {
  name: string;
  startStackBB: number;
  streetBet: number;
  folded: boolean;
  allIn: boolean;
  /** Has acted on the current street (a post does not count). */
  acted: boolean;
  badge: string | null;
  activeSince: number | null;
  cardsShown: boolean;
  lastStack: number | null;
  present: boolean;
}

function streetOf(board: string[]): HHStreet {
  if (board.length >= 5) return 'river';
  if (board.length === 4) return 'turn';
  if (board.length >= 3) return 'flop';
  return 'preflop';
}

function badgeKind(text: string | null): HHActionKind | null {
  if (!text) return null;
  const t = text.toLowerCase();
  if (/all.?in/.test(t)) return 'ALL-IN';
  if (/fold/.test(t)) return 'FOLD';
  if (/check/.test(t)) return 'CHECK';
  if (/call/.test(t)) return 'CALL';
  if (/raise/.test(t)) return 'RAISE';
  if (/bet/.test(t)) return 'BET';
  return null;
}

export class HandHistoryBuilder {
  private handNo = 0;
  private inHand = false;
  private street: HHStreet = 'preflop';
  private board: string[] = [];
  private maxBet = 0;
  private potMax = 0;
  private lastPot = 0;
  private seats = new Map<number, SeatState>();
  private lastActor: number | null = null;
  /** When the previous action in the hand (or the deal) was observed. See `sinceLastMs`. */
  private lastActAt: number | null = null;
  private button: number | null = null;
  /** The big blind's seat, so preflop action order can start after it. */
  private bbSeat: number | null = null;
  private endPending = false;

  /** Forget everything — call when a session starts or the table changes. */
  reset(): void {
    this.handNo = 0;
    this.inHand = false;
    this.seats.clear();
    this.endPending = false;
  }

  get hand(): number {
    return this.handNo;
  }

  /** Close any open hand at the session's end, using the last stacks seen. */
  flush(at: number): HHEvent[] {
    if (!this.inHand) return [];
    return [this.close(at, 'flush')];
  }

  /** Feed one table read; returns the events it implies, in order. */
  feed(t: HHTableIn): HHEvent[] {
    const out: HHEvent[] = [];
    const live = t.turn !== 'no-hand';
    const dealt = t.seats.filter((s) => !s.empty && s.dealtIn);

    if (!this.inHand) {
      // Between hands. The pot being swept and stacks updating is the moment
      // the previous hand's results are readable.
      if (this.endPending && t.potBB <= EPS) {
        this.noteStacks(t);
        out.push(this.close(t.at, 'award'));
      } else if (this.endPending) {
        this.noteStacks(t);
      }
      if (live && dealt.length >= 2) out.push(...this.open(t, dealt));
      return out;
    }

    // In a hand.
    if (!live) {
      // Cards gone: the hand is over, results are read when the pot clears.
      this.inHand = false;
      this.endPending = true;
      this.noteStacks(t);
      if (t.potBB <= EPS) out.push(this.close(t.at, 'award'));
      return out;
    }

    // A new deal over an unfinished hand — every seat's chips reset to zero
    // with a fresh board. Close the old one on what was last seen.
    const boardReset = t.board.length < this.board.length;
    const streetNow = streetOf(t.board);
    if (boardReset) {
      out.push(this.close(t.at, 'next-hand'));
      out.push(...this.open(t, dealt));
      return out;
    }
    if (streetNow !== this.street) {
      // The street closed, so every seat still in and not all-in acted on it.
      // Any that was never seen acting, with its chips matching the bet, can
      // only have checked (or called a bet that was read late — same chips).
      const closedByOrder = new Set<number>();
      for (const [seat, st] of this.seatsInOrder()) {
        if (st.folded || st.allIn || st.acted) continue;
        if (st.streetBet >= this.maxBet - EPS) {
          out.push(this.check(seat, st, t.at, this.lastPot, 'order'));
          closedByOrder.add(seat);
        }
      }
      this.street = streetNow;
      this.board = [...t.board];
      this.maxBet = 0;
      this.lastActor = null;
      for (const s of this.seats.values()) {
        s.streetBet = 0;
        s.acted = false;
        s.activeSince = null;
      }
      // A "Check" badge that appeared with the new board belongs to the seat
      // that closed the old street, when that seat is one the closing just
      // accounted for; accept it as read so it is not counted twice. Any
      // other badge change is news on the new street and is left for the
      // loop below to see.
      for (const s of t.seats) {
        const st = this.seats.get(s.index);
        if (st && closedByOrder.has(s.index)) st.badge = s.lastAction;
      }
    }
    if (t.potBB > this.potMax) this.potMax = t.potBB;

    // Actions, in seating order from the seat after whoever acted last.
    const order = [...t.seats].sort((a, b) => a.index - b.index);
    const start = this.lastActor === null ? 0 : order.findIndex((s) => s.index > this.lastActor!);
    const rotated = start <= 0 ? order : [...order.slice(start), ...order.slice(0, start)];
    // Folds that arrived in this read count as folded for everything else in
    // it: a villain folding and the pot landing in front of the winner are
    // routinely one read apart or none.
    const foldedNow = new Set<number>();
    for (const s of t.seats) {
      const st = this.seats.get(s.index);
      if (st && !st.folded && s.folded && !s.empty) foldedNow.add(s.index);
    }
    for (const s of rotated) {
      const st = this.seats.get(s.index);
      if (!st || s.empty) continue;
      st.present = true;
      if (s.stackBB > 0 || s.betBB > 0) st.lastStack = s.stackBB;

      // Face-up cards for a seat other than the hero: shown at showdown.
      if (!s.hero && !st.cardsShown && s.cards.length === 2) {
        st.cardsShown = true;
        out.push({ kind: 'cards', hand: this.handNo, at: t.at, seat: s.index, name: s.name, cards: [...s.cards] });
      }
      if (st.folded) continue;

      const wasActive = st.activeSince !== null;
      const think = (): number | null => (st.activeSince !== null ? Math.max(0, t.at - st.activeSince) : null);
      const potBefore = this.lastPot;

      // Chips moved in front of the seat.
      const readable = s.betSource !== null || s.betBB > 0;
      const bet = readable ? s.betBB : st.streetBet;
      if (bet > st.streetBet + EPS) {
        const amount = bet - st.streetBet;
        // The pot being pushed to the winner is drawn as chips in front of
        // the seat, and reads exactly like a raise. It is not one when nobody
        // is left to raise against, or when a seat that had already matched
        // the bet grows by about the pot with no clock on it.
        const matched = st.streetBet >= this.maxBet - EPS;
        const live = [...this.seats.entries()].filter(([seat, x]) => !x.folded && !foldedNow.has(seat)).map(([, x]) => x);
        const bettingClosed = live.every((x) => x.allIn || (x.acted && x.streetBet >= this.maxBet - EPS));
        const award = live.length <= 1 || (matched && bettingClosed) || (matched && !s.active && potBefore >= 2 && amount >= potBefore * 0.85);
        if (award) {
          st.streetBet = bet;
          continue;
        }
        const allIn = s.stackBB <= EPS;
        let action: HHActionKind;
        if (this.street === 'preflop' && this.maxBet <= EPS && bet <= (t.bigBlind ?? 1) + EPS && amount <= (t.bigBlind ?? 1) + EPS && !wasActive) {
          action = 'POST';
        } else if (bet > this.maxBet + EPS) action = this.maxBet <= EPS && this.street !== 'preflop' ? 'BET' : 'RAISE';
        else action = 'CALL';
        if (allIn && action !== 'POST') action = 'ALL-IN';
        const sinceChips = this.sinceLast(t.at);
        if (action !== 'POST') out.push(...this.passedOver(s.index, t.at, potBefore));
        out.push({
          kind: 'act',
          hand: this.handNo,
          at: t.at,
          street: this.street,
          seat: s.index,
          name: s.name,
          action,
          amountBB: round2(amount),
          toBB: round2(bet),
          potBB: round2(potBefore),
          thinkMs: action === 'POST' ? null : think(),
          sinceLastMs: action === 'POST' ? null : sinceChips,
          via: 'chips',
        });
        this.lastActAt = t.at;
        st.streetBet = bet;
        if (bet > this.maxBet) this.maxBet = bet;
        st.activeSince = null;
        st.badge = s.lastAction;
        if (allIn) st.allIn = true;
        if (action !== 'POST') {
          st.acted = true;
          this.lastActor = s.index;
        }
        continue;
      }

      // Folded.
      if (s.folded && !st.folded) {
        st.folded = true;
        const sinceFold = this.sinceLast(t.at);
        out.push(...this.passedOver(s.index, t.at, potBefore));
        out.push({
          kind: 'act',
          hand: this.handNo,
          at: t.at,
          street: this.street,
          seat: s.index,
          name: s.name,
          action: 'FOLD',
          amountBB: 0,
          toBB: round2(st.streetBet),
          potBB: round2(potBefore),
          thinkMs: think(),
          sinceLastMs: sinceFold,
          via: 'fold',
        });
        this.lastActAt = t.at;
        st.acted = true;
        st.activeSince = null;
        st.badge = s.lastAction;
        this.lastActor = s.index;
        continue;
      }

      // The badge changed to something that moves no chips.
      const badgeNow = s.lastAction;
      if (badgeNow && badgeNow !== st.badge) {
        const k = badgeKind(badgeNow);
        st.badge = badgeNow;
        if (k === 'CHECK' && bet <= this.maxBet + EPS && !st.acted) {
          out.push(...this.passedOver(s.index, t.at, potBefore));
          out.push(this.check(s.index, st, t.at, potBefore, 'badge', think(), badgeNow, this.sinceLast(t.at)));
          this.lastActAt = t.at;
          continue;
        }
      }

      // The clock left without a chip moving or a marker appearing: a check.
      if (wasActive && !s.active && st.streetBet >= this.maxBet - EPS && !st.acted) {
        const sinceCheck = this.sinceLast(t.at);
        out.push(...this.passedOver(s.index, t.at, potBefore));
        out.push(this.check(s.index, st, t.at, potBefore, 'clock', think(), s.lastAction, sinceCheck));
        this.lastActAt = t.at;
        continue;
      }

      if (s.active && st.activeSince === null) st.activeSince = t.at;
    }
    this.lastPot = t.potBB;
    return out;
  }

  /**
   * Seats in action order. Preflop: after the big blind, blinds last.
   * Postflop: left of the button first, the button last.
   */
  private seatsInOrder(): Array<[number, SeatState]> {
    const entries = [...this.seats.entries()].sort((a, b) => a[0] - b[0]);
    const anchor = this.street === 'preflop' ? this.bbSeat : this.button;
    if (anchor === null) return entries;
    const start = entries.findIndex(([seat]) => seat > anchor);
    return start <= 0 ? entries : [...entries.slice(start), ...entries.slice(0, start)];
  }

  /**
   * Seats the action skipped between whoever acted last and `seat`: still in,
   * not all-in, nothing seen from them this street, chips level with the bet.
   * Each of those checked, and the read simply arrived after the fact.
   */
  private passedOver(seat: number, at: number, potBefore: number): HHEvent[] {
    const out: HHEvent[] = [];
    const order = this.seatsInOrder();
    const from = this.lastActor === null ? -1 : order.findIndex(([s]) => s === this.lastActor);
    const to = order.findIndex(([s]) => s === seat);
    if (to < 0) return out;
    for (let k = from + 1; k < to; k++) {
      const [s, st] = order[k];
      if (st.folded || st.allIn || st.acted) continue;
      if (st.streetBet >= this.maxBet - EPS) out.push(this.check(s, st, at, potBefore, 'order'));
    }
    return out;
  }

  private check(
    seat: number,
    st: SeatState,
    at: number,
    potBefore: number,
    via: 'badge' | 'clock' | 'order',
    thinkMs: number | null = null,
    badge?: string | null,
    sinceLastMs: number | null = null,
  ): HHEvent {
    st.acted = true;
    st.activeSince = null;
    if (badge !== undefined) st.badge = badge;
    this.lastActor = seat;
    return {
      kind: 'act',
      hand: this.handNo,
      at,
      street: this.street,
      seat,
      name: st.name,
      action: 'CHECK',
      amountBB: 0,
      toBB: round2(st.streetBet),
      potBB: round2(potBefore),
      thinkMs,
      sinceLastMs,
      via,
    };
  }

  /** Time since the last observed action in this hand, or since the deal. */
  private sinceLast(at: number): number | null {
    return this.lastActAt === null ? null : Math.max(0, at - this.lastActAt);
  }

  private open(t: HHTableIn, dealt: HHSeatIn[]): HHEvent[] {
    const out: HHEvent[] = [];
    if (this.endPending) out.push(this.close(t.at, 'next-hand'));
    this.handNo++;
    this.inHand = true;
    this.street = streetOf(t.board);
    // The big blind is the largest chip in front at the deal; preflop action
    // starts after it. Heads-up the button posts the small blind.
    const posted = dealt.filter((s) => s.betBB > EPS).sort((a, b) => b.betBB - a.betBB);
    this.bbSeat = posted.length ? posted[0].index : null;
    this.board = [...t.board];
    this.maxBet = 0;
    this.potMax = t.potBB;
    this.lastPot = 0;
    this.lastActor = null;
    this.seats.clear();
    const dealer = dealt.find((s) => s.dealer);
    this.button = dealer ? dealer.index : null;
    const roster: HHRosterSeat[] = [];
    for (const s of dealt) {
      this.seats.set(s.index, {
        name: s.name,
        startStackBB: s.stackBB + s.betBB,
        streetBet: 0,
        folded: false,
        allIn: false,
        acted: false,
        badge: null,
        activeSince: null,
        cardsShown: false,
        lastStack: s.stackBB,
        present: true,
      });
      roster.push({ seat: s.index, name: s.name, position: s.position, stackBB: round2(s.stackBB + s.betBB), hero: s.hero, dealer: s.dealer });
    }
    out.push({
      kind: 'hand-start',
      hand: this.handNo,
      at: t.at,
      button: this.button,
      seats: roster,
      smallBlind: t.smallBlind ?? null,
      bigBlind: t.bigBlind ?? null,
    });
    // Blinds already in front at the deal are posts, and the first read of
    // the hand carries them.
    const seen = [...dealt].sort((a, b) => a.index - b.index);
    for (const s of seen) {
      const st = this.seats.get(s.index)!;
      if (s.betBB > EPS) {
        out.push({
          kind: 'act',
          hand: this.handNo,
          at: t.at,
          street: this.street,
          seat: s.index,
          name: s.name,
          action: 'POST',
          amountBB: round2(s.betBB),
          toBB: round2(s.betBB),
          potBB: 0,
          thinkMs: null,
          sinceLastMs: null,
          via: 'chips',
        });
        st.streetBet = s.betBB;
        if (s.betBB > this.maxBet) this.maxBet = s.betBB;
      }
      if (s.folded) st.folded = true;
      if (s.active) st.activeSince = t.at;
      st.badge = s.lastAction;
    }
    // The deal starts the clock for the first action of the hand.
    this.lastActAt = t.at;
    this.lastPot = t.potBB;
    return out;
  }

  private noteStacks(t: HHTableIn): void {
    for (const s of t.seats) {
      const st = this.seats.get(s.index);
      if (!st || s.empty) continue;
      if (s.stackBB > 0 || s.betBB > 0) st.lastStack = s.stackBB + s.betBB;
    }
  }

  private close(at: number, closedBy: 'award' | 'next-hand' | 'flush'): HHEvent {
    this.inHand = false;
    this.endPending = false;
    const results: Array<{ seat: number; name: string; deltaBB: number | null }> = [];
    let all = true;
    let sum = 0;
    const winners: number[] = [];
    for (const [seat, st] of this.seats) {
      const delta = st.lastStack === null || !st.present ? null : round2(st.lastStack - st.startStackBB);
      if (delta === null) all = false;
      else {
        sum += delta;
        if (delta > EPS) winners.push(seat);
      }
      results.push({ seat, name: st.name, deltaBB: delta });
    }
    // Only an award can vouch for the rake; a hand closed by the next deal or
    // a stop was read before the pot was paid.
    const rakeBB = all && closedBy === 'award' && sum <= EPS ? round2(-sum) : null;
    return { kind: 'hand-end', hand: this.handNo, at, board: [...this.board], potBB: round2(this.potMax), results, rakeBB, winners: winners.sort((a, b) => a - b), closedBy };
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
