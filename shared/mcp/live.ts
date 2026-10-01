/**
 * Live play over MCP: the spot packet and the deadline's bookkeeping.
 *
 * An AI playing through get_table → solve → act spends three model turns per
 * decision, plus however many it burns polling for its turn. At a table with
 * an action clock that is the difference between playing and timing out. So
 * live play has its own shape: wait_for_turn blocks until it is hero's turn
 * and returns one compact packet (the spot in bb, the legal actions, and the
 * engine's answer already solved), and act with next: true clicks and then
 * blocks for the following spot. One model turn per decision.
 *
 * And a deadline. When a packet goes out, the engine's own recommendation is
 * armed to play itself unless the AI acts first. A slow model then costs no
 * worse than the autopilot would have played, never a clock fold. The
 * client's own timer is not read (the DOM shows that one is running, not how
 * long is left), so the deadline is ours and has to sit inside the client's.
 *
 * Pure: the clock and the timer are injected, so the races are testable.
 */

import type { DomTable, SerialisedDecision } from '../types';
import { parseCards } from '../poker/cards';
import { streetOf } from '../poker/decision';
import { presetsFromLabels } from '../poker/sizing';
import { actionView } from './units';

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Identifies one decision: the same cards, board, price and stacks is the same spot. */
export function spotKey(t: DomTable): string {
  const hero = t.seats[t.heroIndex];
  return [t.tableId ?? '', (hero?.cards ?? []).join(''), t.board.join(''), r2(t.toCallBB), r2(t.potBB), r2(t.heroStackBB)].join('|');
}

export function heroCardsKnown(t: DomTable): boolean {
  const hero = t.seats[t.heroIndex];
  return !!hero && (hero.cards?.length ?? 0) === 2 && !t.cardsFaceDown;
}

/**
 * Hero's cards are dealt but shut behind the client's Open prompt.
 *
 * The same test the autopilot makes, for the same reason: this client draws
 * hero's cards in a widget outside the seat, so `cardsFaceDown` (card backs
 * *inside* the seat) never fires for them, and the turn does not read as ours
 * until they are open. Waiting for "our turn" before clicking Open meant the
 * first live MCP session never saw its turn until the clock had nearly run,
 * and the client sat it out. Either signal is enough: the prompt is on
 * screen, or a hand is live and hero's two cards cannot be read.
 */
export function needsOpen(t: DomTable): boolean {
  if (t.openButton !== null) return true;
  if (t.turn === 'no-hand') return false;
  if (t.cardsFaceDown) return true;
  const hero = t.seats.find((s) => s.hero);
  if (!hero || hero.empty || hero.folded) return false;
  return (hero.cards?.length ?? 0) < 2;
}

/** The client benched hero (a timeout, a missed blind) with chips still in the seat. */
export function shouldSitBack(t: DomTable): boolean {
  return t.sittingOut && !t.sitOutRequested && t.heroStackReadable && t.heroStackBB > 0;
}

export interface RoutineRules {
  /** Spots in a pot smaller than this are played by the engine without asking. 0 = none. */
  askMinPotBB: number;
}

/**
 * A spot not worth a model turn: the engine plays it on the spot.
 *
 * Most decisions are not decisions. A preflop chart fold is about three hands
 * in four, and a model that spends fifteen seconds agreeing with each of them
 * is a model that times out on the hands that matter. So the server plays
 * these itself, at once, and wakes the AI only for the rest:
 *
 *  - a preflop fold the chart already made (nothing of hero's beyond a blind
 *    is in the pot);
 *  - anything in a pot under `askMinPotBB`.
 *
 * Never a stack-off: the click path's all-in gate still applies, and a spot
 * where the engine wants to put the stack in is always the AI's.
 */
export function isRoutine(t: DomTable, advice: SerialisedDecision | null, rules: RoutineRules): boolean {
  if (!advice) return false;
  if (advice.action === 'ALL-IN') return false;
  const hero = t.seats[t.heroIndex];
  const stack = hero?.stackBB ?? t.heroStackBB;
  if (stack > 0 && (advice.action === 'CALL' ? t.toCallBB : advice.sizeBB) >= stack * 0.9) return false;
  const preflop = t.board.length === 0;
  if (preflop && advice.action === 'FOLD' && (hero?.betBB ?? 0) <= 1) return true;
  return rules.askMinPotBB > 0 && t.potBB < rules.askMinPotBB;
}

/** Hero's stack against the deepest opponent still in. */
export function effectiveStack(t: DomTable): number {
  const hero = t.seats[t.heroIndex];
  if (!hero) return t.heroStackBB;
  const villains = t.seats.filter((x) => x.dealtIn && !x.hero && !x.folded).map((x) => x.stackBB).filter((x) => x > 0);
  return villains.length ? Math.min(hero.stackBB, Math.max(...villains)) : hero.stackBB;
}

export type EngineAction = SerialisedDecision['action'];

/** One spot handed to the AI. */
export interface Spot {
  id: number;
  key: string;
  issuedAt: number;
  deadlineAt: number | null;
  engine: { action: EngineAction; sizeBB: number } | null;
  /** The solve the packet was built from, so asking again repeats it exactly. */
  advice: SerialisedDecision | null;
  state: 'open' | 'acted' | 'fallback';
  /** What the deadline did, once it fired. */
  outcome: string | null;
  /** Told to the AI once, not on every later packet. */
  reported: boolean;
}

/** The compact spot an AI decides from. Everything in bb. */
export function packetView(t: DomTable, p: Spot, now: number, previous: string | null): Record<string, unknown> {
  const hero = t.seats[t.heroIndex];
  const live = t.seats.filter((x) => !x.empty && x.dealtIn && !x.hero && !x.folded);
  const advice = p.advice;
  const atDeadline =
    p.deadlineAt === null
      ? "nothing is armed: the client's own clock decides"
      : p.engine
        ? `the engine plays ${p.engine.action}${p.engine.sizeBB ? ` ${r2(p.engine.sizeBB)}` : ''}`
        : 'nothing';
  return {
    status: 'your-turn',
    decisionId: p.id,
    secondsLeft: p.deadlineAt === null ? null : Math.max(0, Math.round((p.deadlineAt - now) / 100) / 10),
    atDeadline,
    street: streetOf(parseCards(t.board.join(' '))),
    heroCards: hero?.cards ?? [],
    board: t.board,
    position: t.heroPosition,
    potBB: r2(t.potBB),
    toCallBB: r2(t.toCallBB),
    heroStackBB: r2(t.heroStackBB),
    effectiveStackBB: r2(effectiveStack(t)),
    opponents: live.map((x) => ({
      name: x.name,
      position: x.position,
      stackBB: r2(x.stackBB),
      betBB: r2(x.betBB),
      ...(x.lastAction ? { last: x.lastAction } : {}),
    })),
    foldedCount: t.seats.filter((x) => !x.empty && x.dealtIn && !x.hero && x.folded).length,
    actions: t.buttons.map((b) => actionView(b, t.chipsPerBB)).filter((x) => x !== null),
    presets: (presetsFromLabels(t.presets) ?? []).map((x) => x.label),
    canTypeSize: t.hasBetInput,
    ...(t.bigBlind > 0 && !t.blindsCarried ? {} : { stakeVerified: false }),
    engine: advice
      ? {
          action: advice.action,
          sizeBB: r2(advice.sizeBB),
          equity: r2(advice.equity),
          requiredEquity: r2(advice.requiredEquity),
          ev: r2(advice.ev),
          hand: advice.handLabel,
          why: advice.reasons.slice(0, 3),
        }
      : null,
    ...(previous ? { previous } : {}),
  };
}

export interface Timers {
  now(): number;
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/**
 * The one open spot and its deadline.
 *
 * The rules the races depend on:
 *  - the AI claims a spot synchronously, before anything awaits, so the
 *    deadline cannot fire between its decision and its click;
 *  - a claim that pressed nothing is released, and the deadline re-arms for
 *    whatever time it had left, so a bad size is not a clock fold;
 *  - once the deadline has taken a spot, the AI cannot claim it.
 */
export class Deadline {
  current: Spot | null = null;
  private seq = 0;
  private handle: unknown = null;

  constructor(
    private readonly timers: Timers,
    private readonly onFire: (spot: Spot) => void,
  ) {}

  /** Hand out a new spot. `deadlineMs` null leaves it to the client's clock. */
  issue(key: string, advice: SerialisedDecision | null, deadlineMs: number | null): Spot {
    this.disarm();
    const armed = deadlineMs !== null && advice !== null;
    const spot: Spot = {
      id: ++this.seq,
      key,
      issuedAt: this.timers.now(),
      deadlineAt: armed ? this.timers.now() + deadlineMs : null,
      engine: advice ? { action: advice.action, sizeBB: advice.sizeBB } : null,
      advice,
      state: 'open',
      outcome: null,
      reported: false,
    };
    this.current = spot;
    if (armed) this.arm(spot, deadlineMs);
    return spot;
  }

  /** The spot for this key if it is still waiting on the AI. */
  openFor(key: string): Spot | null {
    const s = this.current;
    return s && s.key === key && s.state === 'open' ? s : null;
  }

  /** This key has been handed out already and is no longer open: keep waiting for the next. */
  settled(key: string): boolean {
    const s = this.current;
    return !!s && s.key === key && s.state !== 'open';
  }

  /** The AI is about to press. Returns the spot it took, or null if there was none to take. */
  claim(): Spot | null {
    const s = this.current;
    if (!s || s.state !== 'open') return null;
    s.state = 'acted';
    this.disarm();
    return s;
  }

  /** The AI's press did not happen: give the spot back, deadline and all. */
  release(s: Spot): void {
    if (this.current !== s || s.state !== 'acted') return;
    s.state = 'open';
    if (s.deadlineAt !== null && s.engine) this.arm(s, Math.max(300, s.deadlineAt - this.timers.now()));
  }

  /** What the deadline did to the last spot, once: the AI needs to hear it was too slow. */
  takePrevious(): string | null {
    const s = this.current;
    if (!s || s.state !== 'fallback' || !s.outcome || s.reported) return null;
    s.reported = true;
    return `decision ${s.id}: ${s.outcome}`;
  }

  /** Forget everything: the connection is going away. */
  reset(): void {
    this.disarm();
    this.current = null;
  }

  private arm(s: Spot, ms: number): void {
    this.disarm();
    this.handle = this.timers.set(() => {
      this.handle = null;
      if (this.current !== s || s.state !== 'open') return;
      s.state = 'fallback';
      this.onFire(s);
    }, ms);
  }

  private disarm(): void {
    if (this.handle !== null) this.timers.clear(this.handle);
    this.handle = null;
  }
}
