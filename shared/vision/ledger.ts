/**
 * Street bets worked out from stacks, for clients that never print them.
 *
 * Many casual clients draw a bet as a pile of chip images with no number on
 * it, and their Call button says "Call" and nothing else. Read off the screen,
 * that table has no price at all: every Call offered reads as costing zero, and
 * the price guard (price.ts) rightly refuses to act on it. That was the first
 * live Any Site check (247freepoker, 2026-12-01): every press refused.
 *
 * The stacks are printed, though, and chips only leave a stack by going into
 * the pot. So a seat's bet this street is where its stack started the street
 * minus where it is now. The hard part is knowing where it started:
 *
 *  - Between hands the pot is empty. The stacks read then are everyone's
 *    stack before the blinds, so a hand that begins after one of those
 *    "quiet" reads has an exact starting point, blinds included.
 *  - If the table was joined mid-hand, or the blinds went in before the reader
 *    saw an empty pot, the first stacks seen are already short the blinds.
 *    The pot says how much went in unseen; with the dealer known, the small and
 *    big blind seats are the next two occupied seats after it, and the missing
 *    chips are credited back to them when they add up to exactly the blinds.
 *  - A client whose pot never goes blank between hands, read a moment late,
 *    may show a new hand with more than the blinds already in. The stacks of
 *    the last read of the previous hand are then the starting point, but only
 *    when the drops from them add up to the pot exactly (preflop the pot is
 *    nothing but this hand's bets) and no stack grew (a pot still being pushed
 *    to its winner would make one look like it had).
 *  - A new street starts from the stacks of the last read of the previous one:
 *    nothing moves between the last action of a street and the next card.
 *
 * Anything that does not add up — the bets coming to more than the pot, a hand
 * joined after the flop, money in the pot that is not the blinds — gives no
 * number (null) rather than a guess, and the price guard keeps refusing.
 *
 * Pure and stateful, one instance per table.
 */

export interface LedgerInput {
  /** Each seat's stack as read, in table currency; null where unread. */
  stacks: Array<number | null>;
  /** Seats somebody is sitting in. */
  occupied: boolean[];
  /** Board cards on screen, counting a flop still being dealt as three. */
  boardCount: number;
  /** The pot readout (which on these clients includes the current street). */
  pot: number | null;
  /** Nothing drawn where the pot goes: between hands. */
  potBlank: boolean;
  /** Hero's two cards as identified ("Ah9c"); '' when not both identified. */
  heroKey: string;
  /** The seat with the dealer button, or null when not seen. */
  dealer: number | null;
  /** The stake, when known. */
  blinds: { sb: number; bb: number } | null;
}

export type LedgerSource = 'quiet' | 'blinds' | 'carried' | 'street';

export interface LedgerOutput {
  /** Each seat's chips in front of it this street; null where unknown. */
  bets: Array<number | null>;
  /** How this street's starting stacks were found; null when they were not. */
  source: LedgerSource | null;
  /** Counts hands seen; changes when a new hand is detected. */
  hand: number;
  /** Why there are no numbers, when there are none. */
  why: string | null;
  /** What started the current hand, for the journal. */
  startedBy?: string;
}

/** Small enough to be a rounding difference in a printed amount, never a chip. */
function eps(blinds: LedgerInput['blinds']): number {
  return blinds ? blinds.sb * 0.05 : 0.001;
}

/** The small- and big-blind seats for this dealer: the next occupied seats clockwise. */
export function blindSeats(dealer: number, occupied: boolean[]): { sb: number; bb: number } | null {
  const n = occupied.length;
  const ring: number[] = [];
  for (let k = 1; k <= n; k++) {
    const i = (dealer + k) % n;
    if (occupied[i]) ring.push(i);
  }
  // `ring` runs clockwise from the seat after the button and ends on the button
  // itself when it is occupied.
  const players = ring.length;
  if (players < 2) return null;
  // Heads-up the button posts the small blind.
  if (players === 2 && occupied[dealer]) return { sb: dealer, bb: ring[0] };
  return { sb: ring[0], bb: ring[1] };
}

export class StackLedger {
  private hand = 0;
  private active = false;
  private street = 0;
  private baseline: Array<number | null> | null = null;
  private source: LedgerSource | null = null;
  private why: string | null = null;
  private prevStacks: Array<number | null> | null = null;
  /** Each seat's last stack actually read, whatever pass it came from. */
  private lastKnown: Array<number | null> | null = null;
  private quiet: Array<number | null> | null = null;
  private lastPot: number | null = null;
  private lastDealer: number | null = null;
  /** The dealer read the same on this pass and the last one. */
  private dealerSteady = false;
  private lastHeroKey = '';
  /** A soft new-hand sign seen on the last pass, waiting for a second. */
  private pendingFresh: string | null = null;
  private startedBy = '';

  reset(): void {
    this.hand = 0;
    this.active = false;
    this.street = 0;
    this.baseline = null;
    this.source = null;
    this.why = null;
    this.prevStacks = null;
    this.lastKnown = null;
    this.quiet = null;
    this.lastPot = null;
    this.lastDealer = null;
    this.lastHeroKey = '';
    this.pendingFresh = null;
    this.startedBy = '';
  }

  observe(input: LedgerInput): LedgerOutput {
    const { stacks, boardCount, pot } = input;
    const n = stacks.length;
    const e = eps(input.blinds);
    // Read before this pass updates it: the previous hand's last known stacks.
    const known = this.lastKnown && this.lastKnown.length === n ? [...this.lastKnown] : null;
    const kn = known ? [...known] : new Array<number | null>(n).fill(null);
    stacks.forEach((v, i) => {
      if (v !== null) kn[i] = v;
    });
    this.lastKnown = kn;

    // ── Between hands ──────────────────────────────────────────────────
    if (input.potBlank || (pot !== null && pot <= e && boardCount === 0)) {
      // Kept seat by seat: a seat unread on this pass keeps what it read last.
      const q = this.quiet && this.quiet.length === n ? [...this.quiet] : new Array<number | null>(n).fill(null);
      stacks.forEach((s, i) => {
        if (s !== null) q[i] = s;
      });
      this.quiet = q;
      this.active = false;
      this.prevStacks = [...stacks];
      this.lastPot = 0;
      // Dealer reads between hands count towards it settling.
      this.dealerSteady = input.dealer !== null && input.dealer === this.lastDealer;
      if (input.dealer !== null) this.lastDealer = input.dealer;
      this.pendingFresh = null;
      return {
        bets: stacks.map((s) => (s === null ? null : 0)),
        source: 'quiet',
        hand: this.hand,
        why: null,
        startedBy: this.startedBy,
      };
    }

    // ── A new hand? ──────────────────────────────────────────────────
    // Hard signs: nothing seen of this hand yet, or the board went back.
    let fresh: string | null = !this.active ? (this.hand === 0 ? 'first pass' : 'pot emptied') : boardCount < this.street ? 'board went back' : null;
    // Soft signs: a pot that shrank, a dealer chip that moved, different hole
    // cards. Each is one read of something a single pass can misread (247's pot
    // OCR, a mirrored dealer box), and one flicker on the flop started a phantom
    // hand that threw the street's prices away and folded a pair with a draw
    // (live, 2026-12-02). They have to hold for two passes. With a board out
    // the dealer and the cards are not asked at all: a new hand clears the
    // board, which is the hard sign.
    let soft: string | null = null;
    if (!fresh) {
      if (pot !== null && this.lastPot !== null && pot < this.lastPot - e) soft = 'pot shrank';
      else if (boardCount === 0 && input.dealer !== null && this.lastDealer !== null && input.dealer !== this.lastDealer) soft = 'dealer moved';
      else if (boardCount === 0 && input.heroKey && this.lastHeroKey && input.heroKey !== this.lastHeroKey) soft = 'hole cards changed';
    }
    if (soft) {
      if (this.pendingFresh === soft) fresh = soft;
      else {
        this.pendingFresh = soft;
        // Not trusted either way until the next pass says which it was.
        return {
          bets: new Array<number | null>(n).fill(null),
          source: null,
          hand: this.hand,
          why: `${soft}; checking it on the next read`,
          startedBy: this.startedBy,
        };
      }
    }
    this.pendingFresh = null;

    if (fresh) {
      this.hand++;
      this.startedBy = fresh;
      // A seat's last read, not only the last pass: at showdown some clients
      // grey out the folded players' plates and their stacks stop reading.
      const lastHand = this.active ? known : null;
      this.active = true;
      this.street = boardCount;
      this.start(input, lastHand);
      this.quiet = null;
      // The previous hand's cards are not this hand's. Kept, the first time
      // this hand's cards are identified (often a pass or two in, or after
      // somebody names one) read as a card change and started a phantom new
      // hand mid-hand, throwing away its starting stacks (live, 2026-12-02).
      this.lastHeroKey = '';
    } else if (boardCount > this.street) {
      // ── A new street: it starts where the last one finished ──────────
      this.street = boardCount;
      const from = this.prevStacks ?? stacks;
      this.baseline = from.map((s, i) => s ?? stacks[i]);
      // Only meaningful if the hand itself had a starting point.
      if (this.source !== null) this.source = 'street';
    }

    this.prevStacks = [...stacks];
    if (pot !== null) this.lastPot = pot;
    this.dealerSteady = input.dealer !== null && input.dealer === this.lastDealer;
    if (input.dealer !== null) this.lastDealer = input.dealer;
    if (input.heroKey) this.lastHeroKey = input.heroKey;

    return this.bets(input, n, e);
  }

  /** Where this hand's first street starts from. */
  private start(input: LedgerInput, lastHand: Array<number | null> | null = null): void {
    const { stacks, boardCount, pot, blinds } = input;
    const n = stacks.length;
    const e = eps(blinds);
    this.why = null;

    // An empty pot was seen since the last hand: those are the stacks before
    // anyone put anything in, blinds included.
    if (this.quiet && this.quiet.length === n && boardCount === 0) {
      this.baseline = this.quiet.map((q, i) => q ?? stacks[i]);
      this.source = 'quiet';
      return;
    }

    if (boardCount > 0) {
      // Joined after the flop: earlier streets' money is in the pot with no way
      // to say whose. Nothing until the next hand.
      this.baseline = null;
      this.source = null;
      this.why = 'joined this hand after the flop';
      return;
    }

    // The previous hand's last stacks, when the arithmetic proves them: every
    // stack read and none grown, and the drops coming to the pot exactly.
    if (lastHand && lastHand.length === n && pot !== null && pot > e) {
      let sum = 0;
      let ok = true;
      for (let i = 0; i < n; i++) {
        const a = lastHand[i];
        const b = stacks[i];
        if (!input.occupied[i]) continue;
        if (a === null || b === null || b > a + e) {
          ok = false;
          break;
        }
        sum += a - b;
      }
      if (ok && Math.abs(sum - pot) <= Math.max(e, 0.005)) {
        this.baseline = lastHand.map((a, i) => a ?? stacks[i]);
        this.source = 'carried';
        return;
      }
    }

    // Preflop, first seen with money already in. Only the blinds can be
    // accounted for, and only when they are exactly what is missing.
    const base = [...stacks];
    const unseen = pot ?? 0;
    if (unseen <= e) {
      this.baseline = base;
      this.source = 'blinds';
      return;
    }
    if (!blinds || input.dealer === null) {
      this.baseline = null;
      this.source = null;
      this.why = blinds ? 'the dealer button has not been seen, so the blinds cannot be placed' : 'the stake is not known';
      return;
    }
    const seats = blindSeats(input.dealer, input.occupied);
    if (!seats) {
      this.baseline = null;
      this.source = null;
      this.why = 'fewer than two players';
      return;
    }
    const credit = (i: number, v: number): void => {
      if (base[i] !== null) base[i] = (base[i] as number) + v;
    };
    if (Math.abs(unseen - (blinds.sb + blinds.bb)) <= e) {
      credit(seats.sb, blinds.sb);
      credit(seats.bb, blinds.bb);
    } else if (Math.abs(unseen - blinds.sb) <= e) {
      credit(seats.sb, blinds.sb);
    } else {
      this.baseline = null;
      this.source = null;
      this.why = `the pot already held ${unseen} when the hand was first seen, which is not the blinds`;
      return;
    }
    if (base[seats.sb] === null || base[seats.bb] === null) {
      this.baseline = null;
      this.source = null;
      this.why = 'a blind seat’s stack could not be read';
      return;
    }
    this.baseline = base;
    this.source = 'blinds';
  }

  private bets(input: LedgerInput, n: number, e: number): LedgerOutput {
    const none = (why: string): LedgerOutput => ({
      bets: new Array<number | null>(n).fill(null),
      source: null,
      hand: this.hand,
      why,
      startedBy: this.startedBy,
    });
    if (!this.baseline || this.source === null) return none(this.why ?? 'no starting stacks for this hand');
    const base = this.baseline;
    const out: Array<number | null> = input.stacks.map((s, i) => {
      const b = base[i];
      if (s === null || b === null) return null;
      // A stack that grew has been paid (an uncalled bet back, a misread
      // corrected): it starts again from where it is now.
      if (s > b + e) {
        base[i] = s;
        return 0;
      }
      return Math.max(0, Math.round((b - s) * 100) / 100);
    });
    // Bets cannot come to more than the pot that contains them. When they do,
    // a stack was misread, and no number beats a wrong one.
    const total = out.reduce<number>((a, v) => a + (v ?? 0), 0);
    if (input.pot !== null && total > input.pot + Math.max(e, input.pot * 0.01)) {
      return none(`stack changes add up to ${total}, more than the ${input.pot} pot`);
    }
    // Preflop the pot is nothing but this hand's bets, so they must add up to
    // it. Short by exactly the blinds means the starting stacks were read after
    // the blinds had gone in: on 247freepoker the stacks drop a moment before
    // the pot is drawn, so the "empty pot" snapshot already had them out, and
    // hero's posted small blind read as nothing (a 1bb price for a 0.5bb call,
    // live 2026-12-02). Those are credited to the blind seats. Short by
    // anything else, there is no number.
    const known = out.every((v, i) => v !== null || !input.occupied[i]);
    // Preflop the pot is the check on the bets; without it a blind that went
    // in before the snapshot reads as nothing, and a call as free.
    if (this.street === 0 && input.pot === null && total > 0) return none('the pot could not be read, so the bets cannot be checked against it');
    if (this.street === 0 && input.pot !== null && known) {
      const tol = Math.max(e, 0.005);
      const short = Math.round((input.pot - total) * 100) / 100;
      if (Math.abs(short) > tol) {
        const bl = input.blinds;
        const seats = bl && input.dealer !== null ? blindSeats(input.dealer, input.occupied) : null;
        const options: Array<Array<[number, number]>> =
          bl && seats
            ? [
                [
                  [seats.sb, bl.sb],
                  [seats.bb, bl.bb],
                ],
                [[seats.sb, bl.sb]],
                [[seats.bb, bl.bb]],
              ]
            : [];
        const fit = options.find((o) => Math.abs(o.reduce((a, [, v]) => a + v, 0) - short) <= tol);
        // The credit is kept for the street, so it goes to the right seats or
        // nowhere. Between hands the dealer chip slides to its new seat, and a
        // read mid-slide put the big blind on hero: the price came out at zero
        // and A-J was folded (live, 2026-12-02). Two passes that agree first.
        if (fit && !this.dealerSteady) return none('the dealer button has not settled yet');
        if (!fit) {
          return none(`stack changes add up to ${total} but the pot says ${input.pot}`);
        }
        for (const [i, v] of fit) {
          if (base[i] === null || out[i] === null) return none('a blind seat’s stack could not be read');
          base[i] = (base[i] as number) + v;
          out[i] = Math.round(((out[i] as number) + v) * 100) / 100;
        }
      }
    }
    return {
      bets: out,
      source: this.source,
      hand: this.hand,
      why: null,
      startedBy: this.startedBy,
    };
  }
}
