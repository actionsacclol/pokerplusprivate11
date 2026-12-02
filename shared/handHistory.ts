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
      /**
       * The largest pot read during the hand — the client's readout, which
       * carries the current street's chips and any uncalled excess until the
       * client returns it. A display figure, not a matched pot.
       */
      potBB: number;
      /**
       * What was actually contested: every seat's deepest contribution, less
       * the part of the largest one nobody matched. Null when a seat's stack
       * could not be read during the hand.
       */
      matchedPotBB: number | null;
      /**
       * Per seat: stack after the award minus stack at the deal, with money
       * that arrived from outside the hand (`fundedBB`) taken back out. Null
       * when the seat could not be read at both ends.
       */
      results: Array<{ seat: number; name: string; deltaBB: number | null; fundedBB?: number }>;
      /** What the table lost between the deal and the award — the rake — when every seat was readable; else null. */
      rakeBB: number | null;
      /** Seats whose stack grew. */
      winners: number[];
      /** Why the hand closed: the pot was cleared, a new hand was dealt over it, or the session stopped. */
      closedBy: 'award' | 'next-hand' | 'flush';
    };

const EPS = 0.01;
/**
 * A stack rise inside a hand smaller than this is read noise. Two big blinds,
 * the same bar the hero-side rebuy detector uses.
 */
const FUND_MIN_BB = 2;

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
  /** The fewest chips behind read during the hand — the seat's contribution is the start minus this. */
  minStack: number | null;
  /** Chips behind at the previous readable read, for spotting money arriving from outside. */
  prevBehind: number | null;
  /** Money that arrived during the hand with no pot to explain it. */
  fundedBB: number;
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
  /** Seats that bet or raised on the current street, in order. */
  private streetAggr: number[] = [];
  /** Raises before the flop this hand, hero's included: 1 an open, 2 a 3-bet. */
  private preflopRaiseCount = 0;

  /** Forget everything — call when a session starts or the table changes. */
  reset(): void {
    this.handNo = 0;
    this.inHand = false;
    this.seats.clear();
    this.endPending = false;
    this.streetAggr = [];
    this.preflopRaiseCount = 0;
  }

  get hand(): number {
    return this.handNo;
  }

  // ── What the table knows that the hero's own read does not ────────────
  //
  // The decision loop reads hero's vantage: a price to call, chips in front.
  // The builder has been watching every seat, so it can answer the questions
  // that vantage cannot — how many raises this pot has seen, whether the
  // opponent has acted yet, what everybody started with.

  /** Raises before the flop so far this hand, hero's included. 0 between hands. */
  preflopRaises(): number {
    return this.inHand ? this.preflopRaiseCount : 0;
  }

  /** Bets and raises on the current street by seats other than `excludeSeat`. */
  streetAggressiveActs(excludeSeat: number | null = null): number {
    if (!this.inHand) return 0;
    return this.streetAggr.filter((s) => s !== excludeSeat).length;
  }

  /** Whether the seat has been seen acting on the current street. */
  seatActed(seat: number): boolean {
    return this.inHand ? (this.seats.get(seat)?.acted ?? false) : false;
  }

  /** Every seat's stack at the deal, blinds included, for the hand in progress. */
  startStacks(): Map<number, number> {
    const out = new Map<number, number>();
    if (!this.inHand && !this.endPending) return out;
    for (const [seat, st] of this.seats) out.set(seat, st.startStackBB);
    return out;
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
      this.streetAggr = [];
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
      if (s.stackBB > 0 || s.betBB > 0) {
        st.lastStack = s.stackBB;
        if (st.minStack === null || s.stackBB < st.minStack) st.minStack = s.stackBB;
        // Money from outside the hand. Chips behind only ever fall while a
        // hand is live — they go to the pot, and the pot is not paid until
        // the boundary — with two exceptions the pot itself explains: the
        // award merging into the stack, and an uncalled bet coming back.
        // Both show as the displayed pot falling by at least the rise. A
        // rise the pot does not cover is a top-up, and the client's automatic
        // top-up lands exactly here: 26.9 back to 100 while the hand that
        // lost 147.9 was still on the table, booked as a 74.8 loss.
        if (st.prevBehind !== null) {
          const rise = s.stackBB - st.prevBehind;
          if (rise > FUND_MIN_BB && Math.max(0, this.lastPot - t.potBB) < rise - FUND_MIN_BB) {
            st.fundedBB = round2(st.fundedBB + rise);
          }
        }
        st.prevBehind = s.stackBB;
      }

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
        // An all-in seat has nothing left to act with. Chips appearing in
        // front of it are the pot, or a side pot, coming back — a side pot
        // paid while a bigger pot was still on display slipped every test
        // below and was written up as a river ALL-IN by the winner.
        if (st.allIn) {
          st.streetBet = bet;
          continue;
        }
        // The pot being pushed to the winner is drawn as chips in front of
        // the seat, and reads exactly like a raise. It is not one when nobody
        // is left to raise against, or when a seat that had already matched
        // the bet grows by about the pot with no clock on it.
        const matched = st.streetBet >= this.maxBet - EPS;
        const live = [...this.seats.entries()].filter(([seat, x]) => !x.folded && !foldedNow.has(seat)).map(([, x]) => x);
        const bettingClosed = live.every((x) => x.allIn || (x.acted && x.streetBet >= this.maxBet - EPS));
        // The last test is for a close the reads missed, and it used to rest
        // on the seat's clock marker — which this client never sets, so it
        // held for every seat, and any opening bet of most of the pot by a
        // level seat was swallowed as the pot being paid. A bet grows the
        // displayed pot by about its size; an award does not, because the
        // readout has already emptied and only the chips in front remain.
        const potGrew = t.potBB >= potBefore + amount * 0.5;
        const award =
          live.length <= 1 ||
          (matched && bettingClosed) ||
          (matched && !s.active && !potGrew && potBefore >= 2 && amount >= potBefore * 0.85);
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
        // Aggression is counted from the chips, not the label: an ALL-IN that
        // merely matched the bet is a call, one that went past it is a raise.
        const aggressive = action !== 'POST' && bet > this.maxBet + EPS;
        if (allIn && action !== 'POST') action = 'ALL-IN';
        if (aggressive) {
          this.streetAggr.push(s.index);
          if (this.street === 'preflop') this.preflopRaiseCount++;
        }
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
        // A fold marker on a seat that could not have folded is a muck: the
        // cards being taken away at showdown, or an all-in player's cards
        // clearing. The reader marks a villain folded the moment its cards
        // vanish while hero still holds two, which is also what losing a
        // showdown looks like — and this used to write "hero FOLD" after hero
        // had paid a river call, and "FOLD" for a KK that was all-in and still
        // being run out. Nothing to act on, so nothing is written.
        const others = [...this.seats.entries()].filter(([seat, x]) => seat !== s.index && !x.folded && !foldedNow.has(seat)).map(([, x]) => x);
        const bettingClosed =
          this.street === 'river' &&
          st.acted &&
          st.streetBet >= this.maxBet - EPS &&
          others.every((x) => x.allIn || (x.acted && x.streetBet >= this.maxBet - EPS));
        if (st.allIn || st.cardsShown || bettingClosed) {
          st.badge = s.lastAction;
          st.activeSince = null;
          continue;
        }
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
    this.streetAggr = [];
    this.preflopRaiseCount = 0;
    this.seats.clear();
    const dealer = dealt.find((s) => s.dealer);
    this.button = dealer ? dealer.index : null;
    const roster: HHRosterSeat[] = [];
    for (const s of dealt) {
      const readable = s.stackBB > 0 || s.betBB > 0;
      this.seats.set(s.index, {
        name: s.name,
        startStackBB: s.stackBB + s.betBB,
        streetBet: 0,
        folded: false,
        // A blind that took the whole stack is an all-in from the deal.
        allIn: readable && s.stackBB <= EPS && s.betBB > EPS,
        acted: false,
        badge: null,
        activeSince: null,
        cardsShown: false,
        lastStack: s.stackBB,
        present: true,
        minStack: readable ? s.stackBB : null,
        prevBehind: readable ? s.stackBB : null,
        fundedBB: 0,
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
    //
    // Only up to a big blind, though. Since 2.7.0 the hand does not open until
    // cards are seen, and a hero who is first to act can have clicked before
    // that read arrives — so the first read of the hand carried a 2.5bb open,
    // and it was written down as "POST 2.5" followed by a CHECK. Three of
    // hero's five opens in the one 2.7.0 session on record went that way,
    // which is hero's own PFR gone from the history. Chips beyond a blind at
    // the deal are an action: the blind part (if the seat is a blind) is the
    // post, the rest is a raise or a call.
    const seen = [...dealt].sort((a, b) => a.index - b.index);
    const early: typeof seen = [];
    for (const s of seen) {
      const st = this.seats.get(s.index)!;
      const blindPart = s.betBB > 1 + EPS ? (s.position === 'BB' ? 1 : s.position === 'SB' ? 0.5 : 0) : s.betBB;
      if (blindPart > EPS) {
        out.push({
          kind: 'act',
          hand: this.handNo,
          at: t.at,
          street: this.street,
          seat: s.index,
          name: s.name,
          action: 'POST',
          amountBB: round2(blindPart),
          toBB: round2(blindPart),
          potBB: 0,
          thinkMs: null,
          sinceLastMs: null,
          via: 'chips',
        });
        st.streetBet = blindPart;
        if (blindPart > this.maxBet) this.maxBet = blindPart;
      }
      if (s.betBB > 1 + EPS) early.push(s);
      if (s.folded) st.folded = true;
      if (s.active) st.activeSince = t.at;
      st.badge = s.lastAction;
    }
    // Smallest first: with two such seats the order they acted in is not on
    // screen, and the smaller bet cannot have been a call of the larger.
    for (const s of early.sort((a, b) => a.betBB - b.betBB)) {
      const st = this.seats.get(s.index)!;
      const aggressive = s.betBB > this.maxBet + EPS;
      const allIn = s.stackBB <= EPS;
      if (aggressive) {
        this.streetAggr.push(s.index);
        this.preflopRaiseCount++;
      }
      out.push({
        kind: 'act',
        hand: this.handNo,
        at: t.at,
        street: this.street,
        seat: s.index,
        name: s.name,
        action: allIn ? 'ALL-IN' : aggressive ? 'RAISE' : 'CALL',
        amountBB: round2(s.betBB - st.streetBet),
        toBB: round2(s.betBB),
        potBB: 0,
        // Made before the hand was seen to start, so there is no clock for it.
        thinkMs: null,
        sinceLastMs: null,
        via: 'chips',
      });
      st.streetBet = s.betBB;
      if (s.betBB > this.maxBet) this.maxBet = s.betBB;
      st.activeSince = null;
      st.acted = true;
      if (allIn) st.allIn = true;
      this.lastActor = s.index;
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
    const results: Array<{ seat: number; name: string; deltaBB: number | null; fundedBB?: number }> = [];
    let all = true;
    let sum = 0;
    const winners: number[] = [];
    // Every seat's deepest contribution, for the matched pot below.
    const contributions: number[] = [];
    let contributionsKnown = true;
    for (const [seat, st] of this.seats) {
      const delta = st.lastStack === null || !st.present ? null : round2(st.lastStack - st.startStackBB - st.fundedBB);
      if (delta === null) all = false;
      else {
        sum += delta;
        if (delta > EPS) winners.push(seat);
      }
      results.push({ seat, name: st.name, deltaBB: delta, ...(st.fundedBB > 0 ? { fundedBB: st.fundedBB } : {}) });
      if (st.minStack === null) contributionsKnown = false;
      else contributions.push(Math.max(0, st.startStackBB - st.minStack));
    }
    // Only an award can vouch for the rake; a hand closed by the next deal or
    // a stop was read before the pot was paid.
    const rakeBB = all && closedBy === 'award' && sum <= EPS ? round2(-sum) + 0 : null;
    // The pot that was actually played for: everything put in, less whatever
    // part of the biggest contribution nobody else covered. The displayed
    // `potBB` keeps that excess until the client hands it back, and a 100bb
    // shove called for 34.9 was written up as a 149.8 pot on that basis.
    let matchedPotBB: number | null = null;
    if (contributionsKnown && contributions.length >= 2) {
      const sorted = [...contributions].sort((a, b) => b - a);
      const total = contributions.reduce((a, b) => a + b, 0);
      matchedPotBB = round2(total - Math.max(0, sorted[0] - sorted[1]));
    }
    return {
      kind: 'hand-end',
      hand: this.handNo,
      at,
      board: [...this.board],
      potBB: round2(this.potMax),
      matchedPotBB,
      results,
      rakeBB,
      winners: winners.sort((a, b) => a - b),
      closedBy,
    };
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
