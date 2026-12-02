/**
 * What it costs hero to continue, and how big the pot is.
 *
 * Both answer the same question — when the client states a number and the chips
 * on the felt imply a different one, which is believed — and both used to
 * answer it the wrong way round.
 *
 * There are two ways to know, and they are not equal. The action bar carries
 * the number the client itself computed — short all-ins, side pots and the
 * blinds already accounted for — and the chips on the felt are an inference
 * from what is drawn where. The bar is evidence; the felt is a guess.
 *
 * The guess is worth keeping, because the bar is only on screen during hero's
 * turn and the price is still wanted for the record on everyone else's. But it
 * has two failure modes that the bar does not:
 *
 *  - a bet chip belongs to whichever seat it is nearest to (see the geometry
 *    in extractor.ts), so a chip the client has not finished sweeping into the
 *    pot is still somebody's live wager as far as this read is concerned; and
 *  - hero's own chip is read by the same fallible means, and a missed one
 *    makes hero look like they have nothing in front of them, which turns
 *    every matched bet at the table into a price.
 *
 * Either one produces a phantom price out of a street where nothing is owed —
 * `maxBet - heroBet` comes out at a big blind on a board where everybody
 * checked. That is what this module exists to stop: when the bar offers Check,
 * the price is zero and the felt does not get a vote.
 *
 * The invariant in the other direction stays exactly as strict. A Call button
 * on screen while the price reads as nothing is the read that once let the
 * solver treat a bet as a free card and play the whole hand off that, so it
 * still refuses to produce a number at all.
 */

import { CALL_RE, CALL_ZERO_RE, CHECK_RE, FOLD_RE, amountInfo } from './labels';

export interface PriceButton {
  label: string;
  disabled?: boolean;
}

/**
 * The size of the pot, from the client's readout rather than by adding the
 * chips to it.
 *
 * This used to be `readout + street bets`, on the stated belief that the
 * client's number excluded the money still sitting in front of people. It does
 * not, and the recordings say so without much room for argument: across 6,418
 * frames where the blinds were posted and nobody had acted yet, the readout
 * came to exactly the two blinds on 6,342 of them. Sampled the other way —
 * 1,578 unambiguous street changes, where the chips sweep in and the readout
 * must move if it had been missing them — it did not move on 1,459.
 *
 * So the addition was counting the current street twice. Preflop that is
 * reliably a doubled pot; postflop it is whatever is out there on top of the
 * real figure. Both push the same way: a pot that reads too big makes a call
 * look cheaper than it is and makes every pot-fraction bet size too large.
 *
 * Taking the readout also disposes of two separate misreads for free, which is
 * the reason to prefer it over patching the felt. A chip the client has not
 * finished sweeping is no longer added to a pot that already contains it, and
 * hero's own chip failing to read no longer subtracts anything, because the
 * readout never depended on it.
 *
 * The floor is the one thing the felt is still good for. A pot cannot be
 * smaller than the money visibly in front of the players, so when the readout
 * is missing entirely — unread, or not yet drawn on the first frame of a hand —
 * the chips are a better answer than zero. That is 440 frames in the same
 * recordings, and a pot of zero is what the "pot reads as zero" warning is for
 * rather than something to hand to a solver.
 */
export function readPot(readout: number, streetBets: number): number {
  return Math.max(readout, streetBets);
}

export interface PriceInput {
  /** The action bar as read. Empty on anybody else's turn. */
  buttons: PriceButton[];
  /** Whether this read believes hero is on the clock; the guards only apply then. */
  ours: boolean;
  /** The largest wager read in front of any seat, in table currency. */
  maxBet: number;
  /** Hero's own wager, same units. */
  heroBet: number;
}

/**
 * Where the number came from. Recorded rather than discarded because "0 from
 * the button" and "0 because nothing was found" have been indistinguishable
 * once already, and that is the whole history of this file.
 */
export type PriceSource = 'call-button' | 'check-button' | 'bets';

export interface Price {
  toCall: number;
  source: PriceSource;
  /** Set when the bar and the felt disagree in a way that cannot be resolved. */
  blocking: string | null;
}

export function readPrice({ buttons, ours, maxBet, heroBet }: PriceInput): Price {
  const live = buttons.filter((b) => !b.disabled).map((b) => b.label);

  // "Callable" means a call that costs something. A button reading `Call 0` is
  // a check wearing another label, and counting it as a call would make the
  // free-call invariant below fire on the one shape that is actually fine.
  const callBtn = live.find((l) => CALL_RE.test(l));
  const callable = live.some((l) => CALL_RE.test(l) && !CALL_ZERO_RE.test(l));
  const checkable = live.some((l) => CHECK_RE.test(l) || CALL_ZERO_RE.test(l));
  const foldable = live.some((l) => FOLD_RE.test(l));

  const info = callBtn ? amountInfo(callBtn) : null;
  const labelled = info ? info.value : null;
  const derived = Math.max(0, maxBet - heroBet);

  let toCall: number;
  let source: PriceSource;
  if (info !== null && labelled !== null) {
    // An abbreviated label ("Call2.40K") is the client rounding: the button
    // still decides that there is a call and roughly what it costs, but when
    // the chips on the felt give the same number to within that rounding they
    // are the exact one. When they do not agree — a call for less than the bet
    // because hero is short — the button stands, rounded as it is.
    toCall = info.approx && derived > 0 && Math.abs(derived - labelled) <= info.resolution ? derived : labelled;
    source = 'call-button';
  } else if (checkable && !callable) {
    // The client is offering a free card, which it does not do while hero owes
    // anything. Whatever the chips look like — a stale one from the last
    // street, hero's own blind that failed to read — they cannot be describing
    // this street, and deriving a price from them here is how a checkable spot
    // became a stop.
    toCall = 0;
    source = 'check-button';
  } else {
    toCall = derived;
    source = 'bets';
  }

  let blocking: string | null = null;
  if (ours) {
    const seen = buttons.map((b) => b.label).join(', ') || 'none';

    // A free-looking call is the most dangerous read this app can produce: the
    // solver treats it as a check, plays on, and every pot-odds number in the
    // hand is wrong. That is exactly what a missed Call button caused once
    // already, so it is an invariant rather than a hope — if the client is
    // offering to sell us a card and we think it costs nothing, the read is
    // wrong and nothing downstream may use it.
    if (toCall <= 0 && callable && !checkable) {
      blocking =
        'The client is offering a Call but the price read as zero — the action bar was not parsed correctly. ' +
        `Buttons seen: ${seen}.`;
    }

    // The mirror image, now narrowed to the case that is genuinely unreadable.
    //
    // A price with no Call button is normal in two shapes and neither is a
    // fault: a check-or-bet street reaches this with no price at all now, and a
    // call that costs more than hero has left is labelled "All in" rather than
    // "Call" (see ALL_IN_RE) while Fold stays on screen. What is left — a
    // derived price with no call, no check and no fold anywhere — is an action
    // bar that was not read, and acting on it would be acting blind.
    if (toCall > 0 && !callable && !checkable && !foldable) {
      blocking =
        `A price of ${toCall} was read but no action button on screen accounts for it. ` +
        `Buttons seen: ${seen}.`;
    }
  }

  return { toCall, source, blocking };
}

/**
 * The stake, when the pair read off the page could actually be a stake.
 *
 * The page-side pick can be wrong even when it succeeds. It scans the client's
 * `.value` nodes for text shaped like "0.01/0.02", and before 2026-08-16 it kept
 * the LAST such match guarded only by `bb > sb` — a test `sb = 0` passes — so a
 * stray "0/1" counter anywhere below the blinds silently produced `bigBlind = 1`.
 * The mid-session stake guard then read that as a change from 0.02 to 1 and
 * ended the run: ten sessions and roughly 280 hands on one user's 2026-08-16
 * export, two of them while ahead.
 *
 * The page-side pick is now anchored and ordered, and this is the second line:
 * a big blind is a positive multiple of a positive small blind, and no room
 * spreads a ratio outside 1.5–3. Anything else is a misparse wearing a number,
 * and is reported as "could not read" rather than repricing the table.
 *
 * Returns null when the pair is not believable, which the caller must treat
 * exactly as it treats a blind that was never printed at all.
 */
export function readBlinds(smallBlind: number | null, bigBlind: number | null): { smallBlind: number; bigBlind: number } | null {
  if (smallBlind === null || bigBlind === null) return null;
  if (!Number.isFinite(smallBlind) || !Number.isFinite(bigBlind)) return null;
  if (!(smallBlind > 0) || !(bigBlind > smallBlind)) return null;
  const ratio = bigBlind / smallBlind;
  if (ratio < 1.5 || ratio > 3) return null;
  return { smallBlind, bigBlind };
}

export interface Stake {
  smallBlind: number;
  bigBlind: number;
}

/** A stake that was read, and where. */
export interface RememberedStake extends Stake {
  tableId: string | null;
}

/**
 * The stake to convert this pass at, when the blinds could not be read.
 *
 * A pass that cannot read the blinds used to fall back to `chipsPerBB = 1`, so
 * every stack and bet on it came through in raw chips — and the autopilot's
 * stake guard, sensibly gated on a *successful* read, never saw it. On a
 * 25/50 table with antes (the blind text stops matching once a third number
 * is printed) that booked a 106-chip session as −101bb and halted it on the
 * stop-loss after five hands.
 *
 * The chips are still on screen; only the unit went missing. So a failed read
 * at the same table keeps converting at the last stake that did read there,
 * flagged as carried so the caller can say so. A different table, or one
 * whose stake has never read, gets nothing — improvising a unit for money is
 * how the chip figures got booked in the first place.
 */
export function resolveStake(
  now: Stake | null,
  last: RememberedStake | null,
  tableId: string | null,
): { stake: Stake | null; carried: boolean } {
  if (now) return { stake: now, carried: false };
  if (last && last.tableId === tableId) {
    return { stake: { smallBlind: last.smallBlind, bigBlind: last.bigBlind }, carried: true };
  }
  return { stake: null, carried: false };
}
