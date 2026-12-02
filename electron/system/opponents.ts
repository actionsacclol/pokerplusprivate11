/**
 * Watching the other players.
 *
 * The engine's opponent model is a chart: the range a seat in that position
 * *should* have. Against a solver that is correct and against a real table it
 * is a starting guess, because the two mistakes that decide a low-stakes game —
 * playing far too many hands, and never folding once money is in — are exactly
 * the ones a positional chart assumes nobody makes. A player who sees 60% of
 * flops is not holding the button's range no matter where they are sitting.
 *
 * So the table is watched. Names are stable for as long as somebody is sitting
 * there, and most people stay for tens of hands, which is enough for the two
 * statistics that move a range the furthest:
 *
 *   VPIP — how often they put money in before the flop by choice. The single
 *          best one-number description of an opponent.
 *   PFR  — how often that money was a raise. VPIP minus PFR is how much of
 *          their range is passive, which is what decides whether their call
 *          means anything.
 *
 * ── What this can and cannot see ──────────────────────────────────────────
 *
 * Everything here is inferred from snapshots of the table taken a few times a
 * second, not from a hand history the client hands over. That has hard limits
 * and they are stated rather than papered over:
 *
 *  - An action completed between two polls is missed. Bet *amounts* survive on
 *    screen until the street ends, so what somebody did is recoverable even if
 *    the moment they did it was not — which is why this reads committed chips
 *    rather than trying to catch transitions.
 *  - Folds are visible; what was folded is not, except at showdown.
 *  - Nothing is learned from hands where hero was not dealt in, because the
 *    loop is not reading the table then.
 *
 * The numbers are therefore approximate, and small samples are worse than
 * approximate — 12 hands of VPIP is noise wearing a percentage sign. Anything
 * consuming these has to look at `hands` before it believes `vpip`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { DomSeat, DomTable } from '@shared/types';
import { logger } from './logger';

export interface OpponentStats {
  name: string;
  /** Hands seen dealt in, hero excluded. */
  hands: number;
  /** Hands where they put money in preflop other than a forced blind. */
  vpipHands: number;
  /** Hands where they raised preflop. */
  pfrHands: number;
  /** Hands they folded at some point. */
  foldedHands: number;
  /** Hands where they bet or raised on any street after the flop. */
  postflopAggHands: number;
  /** Hands that reached a flop with them still in. */
  sawFlopHands: number;
  /** Biggest bet seen from them, in big blinds — a crude sizing tell. */
  maxBetBB: number;

  // ── Preflop shape ───────────────────────────────────────────────────────
  /** Hands where they put in the first raise. */
  openRaiseHands: number;
  /** Hands where they raised over somebody else's raise. */
  threeBetHands: number;
  /** Hands where their own raise was raised behind them. */
  facedThreeBetHands: number;
  /** ...and they gave it up. Fold-to-3bet is the most exploitable number here. */
  foldedToThreeBetHands: number;

  // ── Postflop shape ──────────────────────────────────────────────────────
  /** Hands where they took the betting lead on the flop having raised preflop. */
  cbetHands: number;
  /** Hands where they had the chance to — preflop raiser, saw a flop. */
  cbetChanceHands: number;
  /** Hands where somebody else's continuation bet was in front of them. */
  facedCbetHands: number;
  foldedToCbetHands: number;
  /** Bet or raised on each street, counted separately. */
  flopAggHands: number;
  turnAggHands: number;
  riverAggHands: number;
  /** Hands still live when the river landed — the denominator for showdown reads. */
  reachedRiverHands: number;

  /**
   * Hands played from each position, and how many they opened from it.
   *
   * A raw open-raise count says nothing on its own: somebody who has been on
   * the button four times and raised three of them is not loose. The position
   * denominators are what make the numerator readable, and they are the only
   * honest way to get a steal frequency out of snapshots.
   */
  posHands: Record<string, number>;
  posOpenRaise: Record<string, number>;

  /** Hands where they turned their cards over. */
  showdowns: number;
  /**
   * What they actually had, most recent last.
   *
   * The only ground truth in here. Everything else is inference from chips
   * moving: VPIP says how often somebody plays, and no amount of it says what
   * they play *with*. A showdown does — it is the one moment the client tells
   * you a range instead of making you guess at one. Capped, because this is a
   * read rather than a database, and the last twenty hands somebody showed
   * describe them better than the first two hundred.
   */
  shown: Array<{ at: number; cards: string[]; board: string[] }>;
  firstSeen: number;
  lastSeen: number;
}

/** How many revealed hands to keep per player. */
const SHOWN_CAP = 20;

export interface OpponentView extends OpponentStats {
  /** 0..1, or null when there is not enough to say. */
  vpip: number | null;
  pfr: number | null;
  /**
   * The rates that need their own denominator rather than `hands`.
   *
   * Each is null until its denominator is worth dividing by, and the
   * denominators are small: a player has to actually face a three-bet before
   * their fold-to-three-bet means anything, and that is a handful of hands in a
   * session, not a hundred. Reporting 0% off one observation is how a HUD ends
   * up lying with a straight face.
   */
  threeBetPct: number | null;
  foldToThreeBetPct: number | null;
  cbetPct: number | null;
  foldToCbetPct: number | null;
  /**
   * How often they reach showdown having seen a flop — "went to showdown".
   *
   * Denominated on flops seen rather than hands dealt, which is the only
   * denominator that means anything: a player who folds 80% preflop and calls
   * down every flop they see is a station, and dividing by hands dealt would
   * report them as a rock.
   */
  wtsdPct: number | null;
  /** How much to trust the above: 'none' | 'thin' | 'usable' | 'solid'. */
  confidence: 'none' | 'thin' | 'usable' | 'solid';
  /** A one-word read, or null when the sample cannot support one. */
  label: string | null;
}

/** Below this, a percentage is decoration rather than information. */
const MIN_HANDS_FOR_A_READ = 15;
/** Where a read stops being a guess. */
const SOLID_HANDS = 50;

type Book = Record<string, OpponentStats>;

let book: Book | null = null;
let dirty = false;

// ── Per-hand observation state ────────────────────────────────────────────
//
// Rebuilt every hand. The hand boundary comes from the table itself — see
// `newHandStarted` — not from who happens to be sitting at it.

interface Watch {
  /** Increments once per hand. Not derived from who is sitting there. */
  id: number;
  bigBlind: number;
  /** Seat index → the most we have seen them commit preflop. */
  preflopBet: Map<number, number>;
  /** Seat index → the most we have seen them commit on the current street. */
  streetBet: Map<number, number>;
  /** Names that raised preflop — more than a call of the largest blind. */
  raisedPreflop: Set<string>;
  /** Names that put money in preflop beyond a forced blind. */
  voluntary: Set<string>;
  /** Names that bet or raised after the flop. */
  postflopAggressive: Set<string>;
  /** Names that folded at any point. */
  folded: Set<string>;
  /** Names dealt into the hand. */
  dealt: Set<string>;
  /** Names still in when the flop landed. */
  sawFlop: Set<string>;
  /** Board length last seen, to notice a new street. */
  boardLength: number;
  /** Largest bet seen per name, in big blinds. */
  maxBet: Map<string, number>;
  /** Cards a seat has turned over this hand, by name. */
  shown: Map<string, string[]>;

  // ── Betting shape, this hand ────────────────────────────────────────────
  /**
   * How many times the preflop bet has been raised: 0 unopened, 1 an open, 2 a
   * three-bet, and so on. Counting levels rather than tracking individual
   * raises is what makes "did anybody three-bet" answerable from snapshots that
   * may have missed the raise itself but cannot miss the price going up.
   */
  preflopRaiseLevel: number;
  /** Who made the first raise, and who made the last one. */
  firstPreflopRaiser: string | null;
  lastPreflopRaiser: string | null;
  threeBet: Set<string>;
  /** Board length when each player's fold was first seen — which street they quit on. */
  foldedAt: Map<string, number>;
  /** Names that bet or raised on each street after the flop. */
  aggFlop: Set<string>;
  aggTurn: Set<string>;
  aggRiver: Set<string>;
  /** Whoever put the first bet into the flop. */
  flopBettor: string | null;
  /** Still unfolded when the river landed. */
  reachedRiver: Set<string>;
  /** Position each name was sitting in, this hand. */
  position: Map<string, string>;
  /** The board as it stood when those cards were seen. */
  showdownBoard: string[];
  /**
   * The largest preflop bet seen so far this hand.
   *
   * What separates a raise from a call. Matching the biggest bet on the table
   * is a call; putting in more than anyone had before you is a raise — and
   * without the running maximum the two are indistinguishable in a snapshot,
   * which had every caller in a raised pot recorded as a raiser and PFR
   * pinned to VPIP for the whole table.
   */
  preflopMax: number;
}

let watch: Watch | null = null;

function file(): string {
  return path.join(app.getPath('userData'), 'opponents.json');
}

function load(): Book {
  if (book) return book;
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8')) as Book;
    book = raw && typeof raw === 'object' ? raw : {};
    // Records written before a field existed are missing it, and `undefined++`
    // is `NaN` — which then persists, spreads through every average, and is
    // not obviously wrong until a percentage renders as "NaN%". Normalise on
    // the way in rather than defending at each use.
    for (const e of Object.values(book)) {
      e.hands ||= 0;
      e.vpipHands ||= 0;
      e.pfrHands ||= 0;
      e.foldedHands ||= 0;
      e.postflopAggHands ||= 0;
      e.sawFlopHands ||= 0;
      e.maxBetBB ||= 0;
      e.showdowns ||= 0;
      e.openRaiseHands ||= 0;
      e.threeBetHands ||= 0;
      e.facedThreeBetHands ||= 0;
      e.foldedToThreeBetHands ||= 0;
      e.cbetHands ||= 0;
      e.cbetChanceHands ||= 0;
      e.facedCbetHands ||= 0;
      e.foldedToCbetHands ||= 0;
      e.flopAggHands ||= 0;
      e.turnAggHands ||= 0;
      e.riverAggHands ||= 0;
      e.reachedRiverHands ||= 0;
      if (!e.posHands || typeof e.posHands !== 'object') e.posHands = {};
      if (!e.posOpenRaise || typeof e.posOpenRaise !== 'object') e.posOpenRaise = {};
      if (!Array.isArray(e.shown)) e.shown = [];
    }
  } catch {
    book = {};
  }
  return book;
}

export function save(): void {
  if (!dirty || !book) return;
  try {
    const f = file();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = `${f}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(book), 'utf8');
    fs.renameSync(tmp, f);
    dirty = false;
  } catch (err) {
    logger.warn(`[opponents] could not save: ${(err as Error).message}`);
  }
}

function entry(name: string): OpponentStats {
  const b = load();
  const existing = b[name];
  if (existing) return existing;
  const fresh: OpponentStats = {
    name,
    hands: 0,
    vpipHands: 0,
    pfrHands: 0,
    foldedHands: 0,
    postflopAggHands: 0,
    sawFlopHands: 0,
    maxBetBB: 0,
    openRaiseHands: 0,
    threeBetHands: 0,
    facedThreeBetHands: 0,
    foldedToThreeBetHands: 0,
    cbetHands: 0,
    cbetChanceHands: 0,
    facedCbetHands: 0,
    foldedToCbetHands: 0,
    flopAggHands: 0,
    turnAggHands: 0,
    riverAggHands: 0,
    reachedRiverHands: 0,
    posHands: {},
    posOpenRaise: {},
    showdowns: 0,
    shown: [],
    firstSeen: Date.now(),
    lastSeen: Date.now(),
  };
  b[name] = fresh;
  return fresh;
}

function nameOf(seat: DomSeat): string {
  return seat.name.trim();
}

let handCounter = 0;
/** Board length on the previous read, to notice a deal without a `no-hand`. */
let lastBoardLength = 0;

/**
 * Has a new hand started since the last read?
 *
 * This used to be answered by hashing the set of players dealt in, which was
 * wrong in a way that destroyed every statistic on this page. `dealtIn` is
 * derived from whether a seat still shows cards, so it goes false the moment
 * somebody folds — the "hand key" therefore changed several times per hand,
 * the watch reset each time, and each fragment committed its own set of
 * observations built from a single snapshot. Across 180 real hands it recorded
 * 7,191, and because a fragment rarely contains the moment money went in,
 * every VPIP came out at zero.
 *
 * A hand boundary is a property of the table, not of who is sitting at it:
 * either the client says no hand is in progress, or the board has shrunk,
 * which only happens when a new one is dealt.
 */
function newHandStarted(table: DomTable): boolean {
  const shrank = table.board.length < lastBoardLength;
  lastBoardLength = table.board.length;
  return shrank;
}

/**
 * Feed one table read in.
 *
 * Called on every pass of the loop, including the passes where it is not
 * hero's turn — which is the point. Most of what there is to learn about the
 * other players happens while hero is waiting.
 */
export function observe(table: DomTable): void {
  // Screen-read sites stay out of the book. It is keyed by name, an unnamed
  // seat there is "Seat 3" — a different stranger every orbit — and the book
  // is also the pool the simulator and the fleet rounds are fitted on, which
  // are Stake measurements and must stay that way.
  if (table.tableId?.startsWith('vision:')) return;
  if (!table.seats.length || table.turn === 'no-hand') {
    // The hand is over. Commit whatever was seen and wait for the next one.
    lastBoardLength = 0;
    commit();
    return;
  }

  if (!watch || newHandStarted(table)) {
    commit();
    watch = {
      id: ++handCounter,
      bigBlind: table.bigBlind > 0 ? table.bigBlind : 1,
      preflopBet: new Map(),
      streetBet: new Map(),
      raisedPreflop: new Set(),
      voluntary: new Set(),
      postflopAggressive: new Set(),
      folded: new Set(),
      dealt: new Set(),
      sawFlop: new Set(),
      boardLength: table.board.length,
      maxBet: new Map(),
      shown: new Map(),
      showdownBoard: [],
      // The big blind is the bet everyone starts out facing.
      preflopMax: 1,
      preflopRaiseLevel: 0,
      firstPreflopRaiser: null,
      lastPreflopRaiser: null,
      threeBet: new Set(),
      foldedAt: new Map(),
      aggFlop: new Set(),
      aggTurn: new Set(),
      aggRiver: new Set(),
      flopBettor: null,
      reachedRiver: new Set(),
      position: new Map(),
    };
  }
  const w = watch;

  // A new street: the client sweeps the bets into the pot, so per-street
  // tracking has to reset with it or the flop's bets look like the turn's.
  if (table.board.length !== w.boardLength) {
    w.boardLength = table.board.length;
    w.streetBet.clear();
    if (table.board.length === 3) {
      for (const s of table.seats) {
        if (s.dealtIn && !s.folded && nameOf(s)) w.sawFlop.add(nameOf(s));
      }
    }
    // Who is still standing when the last card lands. The denominator for
    // every showdown read — "went to showdown" only means anything against
    // the hands where getting there was possible.
    if (table.board.length === 5) {
      for (const s of table.seats) {
        if (s.dealtIn && !s.folded && nameOf(s)) w.reachedRiver.add(nameOf(s));
      }
    }
  }

  const preflop = table.board.length === 0;

  for (const seat of table.seats) {
    const name = nameOf(seat);
    if (!name || seat.hero || seat.empty) continue;

    // `dealtIn` is read off whether the seat still shows cards, so it goes
    // false the moment somebody folds. Gating on it alone meant a folder
    // stopped being watched at the exact moment there was something to record
    // about them — including the fold itself. Once a seat has been seen in a
    // hand it stays in it until the hand ends.
    const inHand = seat.dealtIn || seat.folded || seat.betBB > 0;
    if (!inHand && !w.dealt.has(name)) continue;
    w.dealt.add(name);

    if (seat.position) w.position.set(name, seat.position);

    if (seat.folded) {
      w.folded.add(name);
      // The street they gave up on, recorded the first time the fold is seen.
      // Without it, "folded at some point in the hand" is all there is, and
      // fold-to-3bet and fold-to-cbet are both unanswerable.
      if (!w.foldedAt.has(name)) w.foldedAt.set(name, table.board.length);
    }

    // The one moment the client stops making us guess. Villains' cards are
    // face down all hand and readable only when they are turned over, so two
    // readable cards in somebody else's seat means a showdown — and what is in
    // them is the only fact about anybody's range that is not an inference.
    if (seat.cards.length === 2 && !seat.folded) {
      w.shown.set(name, [...seat.cards]);
      if (table.board.length > w.showdownBoard.length) w.showdownBoard = [...table.board];
    }

    const bet = seat.betBB;
    if (bet > (w.maxBet.get(name) ?? 0)) w.maxBet.set(name, bet);

    if (preflop) {
      const seen = w.preflopBet.get(seat.index) ?? 0;
      if (bet > seen) w.preflopBet.set(seat.index, bet);

      // Anything past one big blind is a choice. The blinds themselves are
      // posted, not bet, and counting them as voluntary would put every player
      // at 100% VPIP — which is the classic way to build a HUD that says
      // nothing.
      if (bet > 1.05) {
        w.voluntary.add(name);
        // Strictly more than anyone had put in before them. Matching the
        // largest bet is a call, however large that bet is.
        if (bet > w.preflopMax + 0.01) {
          w.raisedPreflop.add(name);
          w.preflopMax = bet;
          // Each time the price goes up, the pot is one level deeper: an open,
          // then a three-bet, then a four-bet. Counting the levels rather than
          // the raisers is what survives a poll that missed the raise itself —
          // the price cannot un-rise, even if nobody was watching when it did.
          w.preflopRaiseLevel++;
          if (w.preflopRaiseLevel === 1) w.firstPreflopRaiser = name;
          else if (w.preflopRaiseLevel === 2) w.threeBet.add(name);
          w.lastPreflopRaiser = name;
        }
      } else if (bet > 0 && !isBlind(seat, table)) {
        // A limp: money in, not a raise, not a blind.
        w.voluntary.add(name);
      }
    } else {
      const seen = w.streetBet.get(seat.index) ?? 0;
      if (bet > seen) {
        w.streetBet.set(seat.index, bet);
        if (bet > 0) {
          w.postflopAggressive.add(name);
          // Which street, not just "after the flop". A player who fires the
          // flop and gives up on the turn plays nothing like one who only
          // starts betting on the river, and the combined figure hides both.
          if (table.board.length === 3) {
            w.aggFlop.add(name);
            // The first money into the flop. Whether that counts as a
            // continuation bet depends on who raised preflop, which is settled
            // at commit rather than here.
            if (!w.flopBettor) w.flopBettor = name;
          } else if (table.board.length === 4) w.aggTurn.add(name);
          else if (table.board.length >= 5) w.aggRiver.add(name);
        }
      }
    }
  }
}

/** Whether this seat's chips are a posted blind rather than a decision. */
function isBlind(seat: DomSeat, table: DomTable): boolean {
  if (table.bigBlind <= 0) return false;
  const sb = table.smallBlind / table.bigBlind;
  // In big blinds the two posts are 1 and roughly 0.5.
  return Math.abs(seat.betBB - 1) < 0.05 || Math.abs(seat.betBB - sb) < 0.05;
}

/**
 * Showdowns from the hand most recently committed, held for the recorder.
 *
 * A stash, not a view of `watch`, because the two consumers run on different
 * clocks. `observe()` calls `commit()` on the FIRST pass that reads `no-hand`,
 * which nulls `watch` — but the recorder's read happens in `settleHand`, up to
 * four seconds later under the settle grace that keeps the hand's books open
 * for the pot award. Reading through `watch` meant reading a buffer that had
 * already been destroyed: every export since the settle grace shipped has
 * carried zero showdown observations while the per-player reads (which commit
 * writes directly) went on working, so nothing looked broken. 330 observation
 * records in the old exports, 0 in the new ones, and the corpus lost the one
 * field that lets showdown equity be scored against reality.
 */
let stashedShowdowns: Array<{ name: string; cards: string[]; board: string[] }> = [];

/**
 * Whatever was turned over in the hand now finishing. Reads the live hand if
 * one is still open, else the stash from the last commit. Consumed on read —
 * a second settle must not book the same showdown twice.
 */
export function pendingShowdowns(): Array<{ name: string; cards: string[]; board: string[] }> {
  if (watch && watch.shown.size) {
    return [...watch.shown].map(([name, cards]) => ({ name, cards, board: [...watch!.showdownBoard] }));
  }
  const out = stashedShowdowns;
  stashedShowdowns = [];
  return out;
}

/** Fold the hand in progress into the book. */
export function commit(): void {
  const w = watch;
  watch = null;
  if (!w || w.dealt.size === 0) return;
  if (w.shown.size) {
    stashedShowdowns = [...w.shown].map(([name, cards]) => ({ name, cards, board: [...w.showdownBoard] }));
  }

  const now = Date.now();

  // A continuation bet is the preflop raiser betting the flop, so it can only
  // be settled once the hand is over and it is known who the last raiser was.
  // `flopBettor` on its own is just whoever bet first.
  const cbetter =
    w.flopBettor && w.lastPreflopRaiser && w.flopBettor === w.lastPreflopRaiser ? w.flopBettor : null;

  for (const name of w.dealt) {
    const e = entry(name);
    e.hands++;
    e.lastSeen = now;
    if (w.voluntary.has(name)) e.vpipHands++;
    if (w.raisedPreflop.has(name)) e.pfrHands++;
    if (w.folded.has(name)) e.foldedHands++;
    if (w.postflopAggressive.has(name)) e.postflopAggHands++;
    if (w.sawFlop.has(name)) e.sawFlopHands++;
    const max = w.maxBet.get(name) ?? 0;
    if (max > e.maxBetBB) e.maxBetBB = max;

    // ── Preflop shape ─────────────────────────────────────────────────────
    const pos = w.position.get(name);
    if (pos) e.posHands[pos] = (e.posHands[pos] ?? 0) + 1;

    if (w.firstPreflopRaiser === name) {
      e.openRaiseHands++;
      if (pos) e.posOpenRaise[pos] = (e.posOpenRaise[pos] ?? 0) + 1;
      // Their open was raised behind them. Whether they then gave it up is the
      // number worth having: a player who opens wide and folds to every
      // three-bet is not playing a wide range, they are donating one.
      if (w.preflopRaiseLevel >= 2) {
        e.facedThreeBetHands++;
        if (w.foldedAt.get(name) === 0) e.foldedToThreeBetHands++;
      }
    }
    if (w.threeBet.has(name)) e.threeBetHands++;

    // ── Postflop shape ────────────────────────────────────────────────────
    if (w.aggFlop.has(name)) e.flopAggHands++;
    if (w.aggTurn.has(name)) e.turnAggHands++;
    if (w.aggRiver.has(name)) e.riverAggHands++;
    if (w.reachedRiver.has(name)) e.reachedRiverHands++;

    if (w.lastPreflopRaiser === name && w.sawFlop.has(name)) {
      e.cbetChanceHands++;
      if (cbetter === name) e.cbetHands++;
    }
    if (cbetter && cbetter !== name && w.sawFlop.has(name)) {
      e.facedCbetHands++;
      // Folded on the flop, with the flop bet in front of them. The board
      // length at the fold is what separates this from folding the turn.
      if (w.foldedAt.get(name) === 3) e.foldedToCbetHands++;
    }

    const cards = w.shown.get(name);
    if (cards && cards.length === 2) {
      e.showdowns++;
      if (!Array.isArray(e.shown)) e.shown = [];
      e.shown.push({ at: now, cards, board: [...w.showdownBoard] });
      if (e.shown.length > SHOWN_CAP) e.shown.splice(0, e.shown.length - SHOWN_CAP);
    }
  }
  dirty = true;

  // Written here, on the hand boundary, rather than only when something thinks
  // to stop cleanly.
  //
  // The book used to reach disk in three places: a deliberate halt, the engine
  // stopping, and application quit. None of those run when the process dies —
  // and dying is what these sessions do. Three sessions in a row ended on a
  // browser that had gone away, and the last of them lost an entire run of
  // opponent reads that had been sitting in memory the whole time.
  //
  // The cost is one atomic write per hand, on a boundary that comes round once
  // a minute or so, against a file measured in tens of kilobytes. `save()` is a
  // no-op unless something changed, and it writes to a temporary file and
  // renames, so a crash mid-write leaves the previous book intact rather than a
  // truncated one. The most that can now be lost is the hand in progress.
  save();
}

function viewOf(s: OpponentStats): OpponentView {
  const enough = s.hands >= MIN_HANDS_FOR_A_READ;
  const vpip = enough ? s.vpipHands / s.hands : null;
  const pfr = enough ? s.pfrHands / s.hands : null;
  const confidence: OpponentView['confidence'] =
    s.hands >= SOLID_HANDS ? 'solid' : s.hands >= MIN_HANDS_FOR_A_READ ? 'usable' : s.hands >= 5 ? 'thin' : 'none';

  let label: string | null = null;
  if (vpip !== null && pfr !== null) {
    const passive = vpip - pfr;
    if (vpip > 0.45) label = passive > 0.3 ? 'calling station' : 'maniac';
    else if (vpip > 0.28) label = passive > 0.18 ? 'loose passive' : 'loose aggressive';
    else if (vpip > 0.16) label = passive > 0.1 ? 'solid' : 'tight aggressive';
    else label = 'rock';
  }

  // Five observations is not a sample, but these denominators accrue slowly
  // enough that waiting for fifteen would mean never showing the number at all.
  // The floor is deliberately lower than MIN_HANDS_FOR_A_READ and the figure is
  // still to be read alongside its denominator, which is why both are exposed.
  const rate = (num: number, den: number, floor = 5): number | null => (den >= floor ? num / den : null);

  return {
    ...s,
    vpip,
    pfr,
    threeBetPct: rate(s.threeBetHands, s.hands, MIN_HANDS_FOR_A_READ),
    foldToThreeBetPct: rate(s.foldedToThreeBetHands, s.facedThreeBetHands),
    cbetPct: rate(s.cbetHands, s.cbetChanceHands),
    foldToCbetPct: rate(s.foldedToCbetHands, s.facedCbetHands),
    wtsdPct: rate(s.showdowns, s.sawFlopHands, 8),
    confidence,
    label,
  };
}

export function get(name: string): OpponentView | null {
  const s = load()[name.trim()];
  return s ? viewOf(s) : null;
}

/** Everyone on record, most recently seen first. */
export function list(): OpponentView[] {
  return Object.values(load())
    .map(viewOf)
    .sort((a, b) => b.lastSeen - a.lastSeen);
}

/** Just the players at this table right now, for the UI and the recorder. */
export function atTable(table: DomTable): OpponentView[] {
  const out: OpponentView[] = [];
  for (const seat of table.seats) {
    const name = nameOf(seat);
    if (!name || seat.hero || seat.empty) continue;
    const v = get(name);
    if (v) out.push(v);
  }
  return out.sort((a, b) => b.hands - a.hands);
}

export function forget(): void {
  book = {};
  watch = null;
  dirty = true;
  save();
  logger.warn('[opponents] every player read cleared');
}
