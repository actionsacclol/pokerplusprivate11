// A no-limit hold'em hand, played out in full.
//
// Blinds, a betting round per street with the min-raise rule, short all-ins
// that do not reopen the action, side pots by contribution level, showdown
// with split pots. Everything is in big blinds. Actors are plain functions
// that look at the hand and return an action; the engine validates every
// action, so an actor cannot check a bet away or raise below the minimum —
// it gets the nearest legal thing instead, and the log records what was
// actually done.
//
// Nothing here knows who is the hero. That is what lets the same hand be
// dealt to two different strategies in turn (see session.ts) and lets the
// villain model sit in any seat.

import type { Card } from '../poker/cards';
import type { Position } from '../poker/charts';
import { seatOrder } from '../poker/charts';
import { evaluate } from '../poker/evaluator';
import { MEASURED_RAKE, rakeOf, type RakeRule } from '../poker/rake';
import type { Street } from '../poker/decision';

export type SimActionKind = 'FOLD' | 'CHECK' | 'CALL' | 'BET' | 'RAISE' | 'ALL-IN';

/** What an actor asks for. `to` is the seat's total for the street after the action. */
export interface SimAction {
  kind: SimActionKind;
  to?: number;
}

export interface Seat {
  idx: number;
  name: string;
  hero: boolean;
  /** Chips behind. */
  stack: number;
  hole: Card[];
  folded: boolean;
  allIn: boolean;
  /** Committed on the current street. */
  street: number;
  /** Committed this hand. */
  total: number;
  /** Posted as a blind (or ante) — not a voluntary action. */
  blind: number;
  position: Position;
  /** The raise counter at which this seat last acted on this street; -1 = not yet. */
  actedAtRaise: number;
}

export interface ActionLog {
  street: Street;
  seat: number;
  /** What was done, after validation. An all-in is logged as BET/RAISE or CALL with `allIn` set. */
  kind: SimActionKind;
  allIn: boolean;
  /** Chips added by this action. */
  amount: number;
  /** The seat's street total after the action. */
  to: number;
  /** Pot before the action (every chip committed so far). */
  pot: number;
  /** What the seat had to call before acting. */
  toCall: number;
  /** The street's highest commitment before the action. */
  currentBetBefore: number;
}

export interface Hand {
  seats: Seat[];
  button: number;
  dealtIn: number;
  board: Card[];
  street: Street;
  /** Every chip committed so far, all seats, all streets. */
  pot: number;
  currentBet: number;
  lastRaiseSize: number;
  raiseNo: number;
  preflopAggressor: number | null;
  streetAggressor: number | null;
  log: ActionLog[];
}

export type Actor = (hand: Hand, seat: number) => SimAction;

export interface HandOutcome {
  /** Per seat: chips won minus chips put in. */
  results: number[];
  showdown: boolean;
  winners: number[];
  streetReached: Street;
  log: ActionLog[];
  /** What the house took. Zero when no flop was dealt. */
  rakeBB: number;
  /** The final pot — the most any hand could have cost. */
  potMax: number;
  /** Per seat: everything committed, blinds included. */
  committed: number[];
  /** Per seat: folded before the end. */
  folded: boolean[];
  board: Card[];
  hole: Card[][];
}

const EPS = 1e-9;

/** Position labels for `n` dealt seats, indexed by seat, given the button. */
export function positionsFor(button: number, n: number): Position[] {
  const out: Position[] = new Array(n);
  if (n === 2) {
    out[button] = 'BTN';
    out[(button + 1) % 2] = 'BB';
    return out;
  }
  const order = seatOrder(n); // [..., 'BTN', 'SB', 'BB'] in action order
  for (let r = 0; r < n; r++) {
    const seat = (button + 1 + r) % n; // r = 0 is the SB
    out[seat] = r === 0 ? 'SB' : r === 1 ? 'BB' : order[r - 2];
  }
  return out;
}

export function toCallOf(hand: Hand, seat: number): number {
  return Math.max(0, hand.currentBet - hand.seats[seat].street);
}

export function liveSeats(hand: Hand): Seat[] {
  return hand.seats.filter((s) => !s.folded);
}

/** Seats still able to act: in the hand and not all-in. */
export function actingSeats(hand: Hand): Seat[] {
  return hand.seats.filter((s) => !s.folded && !s.allIn);
}

function commit(hand: Hand, seat: Seat, amount: number): number {
  const put = Math.min(Math.max(0, amount), seat.stack);
  seat.stack -= put;
  seat.street += put;
  seat.total += put;
  hand.pot += put;
  if (seat.stack <= EPS) {
    seat.stack = 0;
    seat.allIn = true;
  }
  return put;
}

function apply(hand: Hand, seat: Seat, want: SimAction): void {
  const toCall = toCallOf(hand, seat.idx);
  const before: Omit<ActionLog, 'kind' | 'allIn' | 'amount' | 'to'> = {
    street: hand.street,
    seat: seat.idx,
    pot: hand.pot,
    toCall,
    currentBetBefore: hand.currentBet,
  };
  const push = (kind: SimActionKind, amount: number): void => {
    hand.log.push({ ...before, kind, allIn: seat.allIn, amount, to: seat.street });
    seat.actedAtRaise = hand.raiseNo;
  };

  let kind = want.kind;
  // A raise from a seat that already acted at this raise level, when the last
  // raise was a short all-in, is not allowed — it can only call or fold.
  if ((kind === 'RAISE' || kind === 'BET') && seat.actedAtRaise === hand.raiseNo && seat.actedAtRaise >= 0 && toCall > 0) kind = 'CALL';

  if (kind === 'FOLD') {
    if (toCall <= EPS) {
      push('CHECK', 0);
      return;
    }
    seat.folded = true;
    push('FOLD', 0);
    return;
  }
  if (kind === 'CHECK') {
    if (toCall > EPS) {
      // Checking a bet is not a thing. The engine never asks for it; a villain
      // model that does is folding.
      seat.folded = true;
      push('FOLD', 0);
      return;
    }
    push('CHECK', 0);
    return;
  }
  if (kind === 'CALL') {
    if (toCall <= EPS) {
      push('CHECK', 0);
      return;
    }
    const put = commit(hand, seat, toCall);
    push('CALL', put);
    return;
  }
  // BET / RAISE / ALL-IN — a raise-to target on the street.
  const maxTo = seat.street + seat.stack;
  let to: number;
  if (kind === 'ALL-IN') to = maxTo;
  else {
    const minRaiseTo = hand.currentBet + Math.max(hand.lastRaiseSize, 1);
    const minTo = hand.currentBet <= EPS ? 1 : minRaiseTo;
    to = Math.max(minTo, want.to ?? minTo);
  }
  if (to >= maxTo - EPS) to = maxTo;
  if (to <= hand.currentBet + EPS) {
    // Not enough to raise — an all-in for less, or a malformed size: it is a call.
    const put = commit(hand, seat, Math.min(toCall, seat.stack));
    push(put > 0 ? 'CALL' : 'CHECK', put);
    return;
  }
  const raiseSize = to - hand.currentBet;
  const fullRaise = raiseSize >= hand.lastRaiseSize - EPS;
  const put = commit(hand, seat, to - seat.street);
  const isBet = hand.currentBet <= EPS;
  hand.currentBet = seat.street;
  if (fullRaise) {
    hand.raiseNo++;
    hand.lastRaiseSize = raiseSize;
  }
  hand.streetAggressor = seat.idx;
  if (hand.street === 'preflop') hand.preflopAggressor = seat.idx;
  push(isBet ? 'BET' : 'RAISE', put);
}

/** One street of betting. Returns false when the hand is over (one player left). */
function bettingRound(hand: Hand, actors: Actor[], first: number): boolean {
  for (const s of hand.seats) s.actedAtRaise = -1;
  let cursor = first;
  for (let guard = 0; guard < 400; guard++) {
    if (liveSeats(hand).length <= 1) return false;
    const acting = actingSeats(hand);
    if (acting.length === 0) return true;
    const pending = acting.filter((s) => s.actedAtRaise < hand.raiseNo || s.street < hand.currentBet - EPS);
    if (pending.length === 0) return true;
    // Everyone else is all-in and this seat has matched: nothing left to decide.
    if (acting.length === 1 && pending.length === 1 && pending[0].street >= hand.currentBet - EPS) return true;
    let seat: Seat | null = null;
    for (let k = 0; k < hand.seats.length; k++) {
      const s = hand.seats[(cursor + k) % hand.seats.length];
      if (pending.includes(s)) {
        seat = s;
        break;
      }
    }
    if (!seat) return true;
    apply(hand, seat, actors[seat.idx](hand, seat.idx));
    cursor = seat.idx + 1;
  }
  return true;
}

function newStreet(hand: Hand, street: Street): void {
  hand.street = street;
  hand.currentBet = 0;
  hand.lastRaiseSize = 1;
  hand.raiseNo = 0;
  hand.streetAggressor = null;
  for (const s of hand.seats) s.street = 0;
}

/** Side pots by contribution level, paid to the best eligible hand at each level. */
function settle(hand: Hand, rake: RakeRule): { results: number[]; winners: number[]; showdown: boolean; rakeBB: number } {
  const n = hand.seats.length;
  const won = new Array<number>(n).fill(0);
  const live = liveSeats(hand);
  const showdown = live.length > 1;
  const scores = new Array<number>(n).fill(-1);
  if (showdown) {
    for (const s of live) scores[s.idx] = evaluate([...s.hole, ...hand.board], s.hole.length + hand.board.length);
  }
  const levels = [...new Set(hand.seats.map((s) => s.total).filter((t) => t > EPS))].sort((a, b) => a - b);
  let prev = 0;
  const winnersAll = new Set<number>();
  // The part of the pot that two or more players actually put in. An uncalled
  // bet handed back to its owner is not raked in any cardroom, and counting it
  // would tax hero for betting at a table that folded.
  let contestedPot = 0;
  for (const level of levels) {
    let portion = 0;
    for (const s of hand.seats) portion += Math.max(0, Math.min(s.total, level) - prev);
    const eligible = live.filter((s) => s.total >= level - EPS);
    // A level only one player reached is their own uncalled money coming
    // back; it is paid, but nobody "won" it.
    const contested = hand.seats.filter((s) => s.total > prev + EPS).length >= 2;
    if (portion > EPS && eligible.length) {
      if (contested) contestedPot += portion;
      let best = -Infinity;
      for (const s of eligible) best = Math.max(best, showdown ? scores[s.idx] : 0);
      const winners = showdown ? eligible.filter((s) => scores[s.idx] === best) : eligible;
      for (const w of winners) {
        won[w.idx] += portion / winners.length;
        if (contested) winnersAll.add(w.idx);
      }
    }
    prev = level;
  }
  // The house takes its cut before anyone is paid.
  //
  // Taken proportionally from what each winner collected, which is what
  // actually happens: the drop comes out of the pot, so a player who folded
  // loses their blind either way and a player who wins collects less. It also
  // makes the simulator's arithmetic match the estimator used on real exports
  // — the sum of every seat's result is exactly minus the rake, which is the
  // property `rake-is-the-entire-deficit` relies on.
  const sawFlop = hand.board.length >= 3;
  const grossWon = won.reduce((a, b) => a + b, 0);
  const rakeBB = rakeOf(Math.min(contestedPot, grossWon), sawFlop, rake);
  if (rakeBB > EPS && grossWon > EPS) {
    for (let i = 0; i < n; i++) if (won[i] > 0) won[i] -= rakeBB * (won[i] / grossWon);
  }
  const results = hand.seats.map((s) => won[s.idx] - s.total);
  return { results, winners: [...winnersAll].sort((a, b) => a - b), showdown, rakeBB };
}

export interface PlayHandOptions {
  stacks: number[];
  names: string[];
  button: number;
  /** A shuffled deck; hole cards are dealt from the front, then the board. */
  deck: Card[];
  actors: Actor[];
  heroSeat?: number;
  /**
   * The house's cut. Defaults to the structure measured on the fleet's own
   * hands; pass `NO_RAKE` to reproduce the pre-2026-09-13 simulator, which
   * awarded the whole pot and therefore could not evaluate any rake-aware
   * change.
   */
  rake?: RakeRule;
}

/** Deal and play one hand to completion. */
export function playHand(opts: PlayHandOptions): HandOutcome {
  const n = opts.stacks.length;
  if (n < 2) throw new Error('a hand needs two players');
  const positions = positionsFor(opts.button, n);
  const seats: Seat[] = opts.stacks.map((stack, idx) => ({
    idx,
    name: opts.names[idx] ?? `seat${idx + 1}`,
    hero: opts.heroSeat === idx,
    stack,
    hole: [],
    folded: false,
    allIn: false,
    street: 0,
    total: 0,
    blind: 0,
    position: positions[idx],
    actedAtRaise: -1,
  }));
  const hand: Hand = {
    seats,
    button: opts.button,
    dealtIn: n,
    board: [],
    street: 'preflop',
    pot: 0,
    currentBet: 0,
    lastRaiseSize: 1,
    raiseNo: 0,
    preflopAggressor: null,
    streetAggressor: null,
    log: [],
  };

  // Deal: two cards each, starting left of the button.
  let next = 0;
  for (let r = 0; r < 2; r++) {
    for (let k = 1; k <= n; k++) {
      const s = seats[(opts.button + k) % n];
      s.hole.push(opts.deck[next++]);
    }
  }
  const board = opts.deck.slice(next, next + 5);

  // Blinds. Heads-up the button is the small blind.
  const sb = n === 2 ? opts.button : (opts.button + 1) % n;
  const bb = n === 2 ? (opts.button + 1) % n : (opts.button + 2) % n;
  seats[sb].blind = commit(hand, seats[sb], 0.5);
  seats[bb].blind = commit(hand, seats[bb], 1);
  hand.currentBet = Math.max(seats[sb].street, seats[bb].street);
  hand.lastRaiseSize = 1;

  let streetReached: Street = 'preflop';
  const firstPreflop = n === 2 ? opts.button : (bb + 1) % n;
  let alive = bettingRound(hand, opts.actors, firstPreflop);
  const streets: Array<[Street, number]> = [
    ['flop', 3],
    ['turn', 4],
    ['river', 5],
  ];
  for (const [street, cards] of streets) {
    if (!alive) break;
    hand.board = board.slice(0, cards);
    streetReached = street;
    newStreet(hand, street);
    // Betting only when two or more can still act; otherwise run it out.
    if (actingSeats(hand).length >= 2) alive = bettingRound(hand, opts.actors, (opts.button + 1) % n);
  }
  // If the hand ended by folds before all cards were dealt, the board stays as dealt.
  const { results, winners, showdown, rakeBB } = settle(hand, opts.rake ?? MEASURED_RAKE);
  return {
    results,
    showdown,
    winners,
    rakeBB,
    streetReached,
    log: hand.log,
    potMax: hand.pot,
    committed: seats.map((s) => s.total),
    folded: seats.map((s) => s.folded),
    board: hand.board,
    hole: seats.map((s) => s.hole),
  };
}
