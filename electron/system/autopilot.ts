/**
 * The unattended loop: read, solve, act, wait.
 *
 * The engine already does read-and-solve; the only new thing here is that
 * nobody presses a key between the answer and the action. That one change
 * moves every failure from "the advice looked odd, I ignored it" to "chips
 * moved and nobody saw it", so this file is mostly about the conditions under
 * which it refuses to act.
 *
 * The rule throughout is **stop, never improvise**. A read it cannot trust, a
 * button it cannot find, a card it cannot name, a size no preset matches — all
 * of them halt the loop with a reason rather than picking something close.
 * Anything else quietly plays a strategy the solver never chose.
 *
 * The other thing nobody does between the answer and the action is *hesitate*,
 * and a loop that never hesitates has a rhythm no person has. Humanisation
 * (shared/poker/humanize.ts) supplies the pauses: how long to sit on this
 * particular decision, how much to jitter the next read, when to get up and
 * make a coffee. It changes timing and, within a clamped margin, the roundness
 * of a typed bet — never which action gets taken. `decide()` still owns that.
 */

import { createHash } from 'node:crypto';
import { app } from 'electron';
import type { AppSettings, AutopilotState, AutopilotStop, AutopilotThought, DomTable } from '@shared/types';
import { isValidCardSet, parseCards } from '@shared/poker/cards';
import { hashableTuning, tuningFor } from '@shared/poker/profiles';
import { blindCarryBB, reconcileStack } from '@shared/accounting';
import { HandHistoryBuilder } from '@shared/handHistory';
import { decide, streetOf, type Spot, type Street } from '@shared/poker/decision';
import { chartFingerprint, isInPosition, strategyPackVersion, type ObservedVillain, type Position } from '@shared/poker/charts';
import { describeSizing, presetsFromLabels } from '@shared/poker/sizing';
import { commitsStack, passiveInstead, shoveStandsIn } from '@shared/stake/allin';
import { looksLikePlayMoney, venueOf } from '@shared/stake/venue';
import { settleLimits, startLimits, type LimitSettle } from '@shared/limits';
import { ALONE_HALT_MS, ALONE_NOTICE_MS, AloneWatch, othersSeated } from '@shared/stake/alone';
import {
  actionHumanize,
  breakDurationMs,
  idleProfile,
  jitterSizeBB,
  makeRng,
  nextBreakAfter,
  pickMixed,
  pollDelay,
  shapeLimit,
  shouldDodgePreset,
  shouldTimeOutFold,
  thinkTime,
  type Rng,
} from '@shared/poker/humanize';
import { ALL_IN_RE, CALL_RE, CALL_ZERO_RE, CHECK_RE, RAISE_RE } from '@shared/stake/labels';
import { matchBlockedOpponent } from './blocklist';
import * as history from './handHistory';
import * as license from './license';
import { logger } from './logger';
import * as opponents from './opponents';
import * as runHistory from './runHistory';
import * as overlay from './overlay';
import * as recorder from './recorder';
import * as stakeTable from './stakeTable';
import * as thoughtHud from './thoughtHud';

type Emit = (state: AutopilotState) => void;
type EmitThought = (thought: AutopilotThought) => void;

let emit: Emit = () => {};
let emitThought: EmitThought = () => {};
let settingsRef: () => AppSettings = () => ({}) as AppSettings;

let running = false;
let timer: NodeJS.Timeout | null = null;
let busy = false;

let startedAt = 0;
let startStackBB = 0;
let lastStackBB = 0;
/**
 * A stack read that jumped too far to trust on one sighting, held until a second
 * read confirms it. See `trustStack`.
 */
let stackPending: number | null = null;
let handsPlayed = 0;
let actionsTaken = 0;
let lastAction = '';
let stopReason: AutopilotStop | null = null;
/**
 * The current run's row in the run history, or null when there is none.
 *
 * Held so `halt()` closes the run it actually opened. Matching on "the newest
 * run" instead would be wrong the moment a stop lands after the next run has
 * begun — which is exactly what a restart does.
 */
let runId: string | null = null;

/**
 * Mid-run licence re-check, throttled.
 *
 * Five minutes: often enough that a revoked key stops a run promptly, rare
 * enough that a loop running several times a second is not verifying an Ed25519
 * signature off disk on every pass.
 */
const LICENCE_RECHECK_MS = 5 * 60 * 1000;
let lastLicenceCheck = 0;
/** Signature of the spot last acted on, so one turn is never acted on twice. */
let actedSignature = '';
/**
 * Consecutive passes that ended in a recoverable transport failure.
 *
 * The browser connection is not a stable thing. The provider rotates the poker
 * iframe's host, the client tears down and rebuilds execution contexts, and CDP
 * targets come and go underneath all of it. Every one of those arrived here as a
 * thrown error and ended the run: 13 of the 20 action failures in the 2026-08-15
 * fleet were transport, not poker — "Not connected to the browser", "Session
 * with given id not found", "Execution context was destroyed", "CDP connection
 * closed". None of them is a reason to stop playing; all of them are a reason to
 * reconnect and look again. The count is what separates a hiccup from a genuine
 * loss of the table, and it resets on the first clean pass.
 */
let transportFailures = 0;
/**
 * Consecutive clicks that found no button while it was still hero's turn.
 *
 * The action bar is not always ready the instant a read says it is: the client
 * greys its preset row mid-animation and before the sizing UI is engaged, and
 * `act` reports that as "could not find an enabled Max". Halting on the first
 * one ended nine sessions across the fleet with the wanted preset visible on
 * screen the whole time — three of them in a single export, one of which had
 * been up 350bb. A transient state deserves the same treatment as a transport
 * blip: look again, and only give up once it has stopped being transient.
 */
let clickFailures = 0;
const CLICK_GIVE_UP = 5;
/**
 * The spot whose click is in flight right now, empty when none is.
 *
 * A click that was sent but whose confirming read never came back is the one
 * case where the loop cannot tell whether it acted. Banked as acted on transport
 * failure — see the catch at the bottom of `pass`.
 */
let pendingSignature = '';
/** Consecutive transport failures tolerated before the run really does stop. */
const TRANSPORT_GIVE_UP = 8;

/**
 * Is this error the transport dropping, rather than the table saying something?
 *
 * Matched on the message because that is all CDP gives us. Deliberately narrow:
 * anything not on this list still halts, because a failure nobody has classified
 * is exactly the kind this app has been bitten by before.
 */
function isTransportFailure(message: string): boolean {
  // "Cannot find context with specified id" is the same event as "execution
  // context was destroyed", reported by the call that was already in flight
  // when the frame went away. It was missing here and ended runs on a blip.
  return /not connected to the browser|session with given id not found|execution context was destroyed|cannot find context|cdp connection closed|target closed|websocket|inspected target navigated|none of the \d+ loaded frame/i.test(
    message,
  );
}
/** What the table showed after a press made through the screen reader. */
interface ScreenActCheck {
  /** landed: the spot moved on. not-landed: same spot, still hero's turn. mismatch: the chips that left are not the chips intended. */
  status: 'landed' | 'not-landed' | 'mismatch' | 'unknown';
  intendedBB: number;
  /** Chips that left hero's stack, when both stacks were readable and the hand was still the same one. */
  addedBB: number | null;
  detail: string;
}

/**
 * Look at the table after a click made by coordinate.
 *
 * The page reader presses real DOM buttons and knows what it pressed. The
 * screen reader moves a mouse to a box and types into another, and until
 * 2.8.0 reported success the moment the input was sent: a keystroke that went
 * nowhere, an amount box that dropped the decimal point, a click that landed
 * on a bar that had already changed — all of it came back `ok` and the loop
 * marked the spot acted. This is the read that was missing. It cannot undo a
 * wrong press; it can stop the loop from making a second one, and it can tell
 * "nothing happened" from "something happened".
 */
async function confirmScreenAct(
  before: DomTable,
  heroCards: string[],
  action: string,
  intendedBB: number,
  username: string,
): Promise<ScreenActCheck> {
  const hero0 = before.seats[before.heroIndex];
  const until = Date.now() + 2500;
  let last: DomTable | null = null;
  for (;;) {
    await new Promise((r) => setTimeout(r, 180));
    try {
      last = await stakeTable.read(username);
    } catch {
      last = null;
    }
    if (last) {
      const hero = last.seats[last.heroIndex];
      const sameHand = !!hero && hero.cards.join('') === heroCards.join('') && last.board.join('').startsWith(before.board.join(''));
      const sameSpot =
        sameHand &&
        last.turn === 'ours' &&
        last.board.length === before.board.length &&
        last.potBB.toFixed(2) === before.potBB.toFixed(2) &&
        last.toCallBB.toFixed(2) === before.toCallBB.toFixed(2);
      if (!sameSpot) {
        // Only while the pot is still on the table: once it has been pushed
        // to somebody the stack no longer says what this action cost.
        const comparable = sameHand && !!hero0 && before.heroStackReadable && last.heroStackReadable && last.potBB >= before.potBB - 0.01;
        if (!comparable) return { status: 'landed', intendedBB, addedBB: null, detail: 'the spot moved on (stack not comparable)' };
        const added = round2(Math.max(0, hero0!.stackBB - hero!.stackBB));
        const over = added > intendedBB * 1.6 + 1.5;
        const under = intendedBB > 3 && added < intendedBB * 0.4;
        if (over || under) {
          return {
            status: 'mismatch',
            intendedBB,
            addedBB: added,
            detail: `${action} was meant to put in ${intendedBB.toFixed(2)}bb and ${added.toFixed(2)}bb left the stack`,
          };
        }
        return { status: 'landed', intendedBB, addedBB: added, detail: 'the spot moved on' };
      }
    }
    if (Date.now() >= until) break;
  }
  return last
    ? { status: 'not-landed', intendedBB, addedBB: null, detail: 'still our turn on the same spot 2.5s after the press' }
    : { status: 'unknown', intendedBB, addedBB: null, detail: 'the table could not be read after the press' };
}

/**
 * Whether hero put in the last raise before the flop, for the hand in progress.
 *
 * Not readable from a snapshot of the table — by the flop the client has swept
 * the preflop bets into the pot and there is nothing on screen that says who
 * raised. But the loop *made* that decision, so it is the one thing here that
 * can simply be remembered. Postflop it is most of the difference between a bet
 * that should be made most of the time and one that barely should at all.
 */
let heroRaisedPreflop = false;
/**
 * Who put in the last raise before the flop, remembered for the same reason as
 * `heroRaisedPreflop`: nothing on screen says so once the flop is out. It used
 * to be inferred postflop from "is there a bet to call right now", which
 * modelled a preflop caller who check-raised hero as holding an opening range
 * they never represented.
 */
let preflopAggressor: 'hero' | 'villain' | 'none' = 'none';
/**
 * The last postflop street hero bet or raised on, for barrel memory: a story
 * that started on the flop is cheaper to keep telling on the turn.
 */
let heroBetStreet: '' | 'flop' | 'turn' | 'river' = '';
/**
 * The postflop streets on which hero has faced a bet this hand.
 *
 * A villain who bets the flop, the turn AND the river is telling a far stronger
 * story than three separate one-street bets, and the range model had no way to
 * know: `villainAggression` describes the street in front of it and nothing
 * else. Measured across the two clean exports, hands where hero check-called
 * one or more streets were 2.8% of hands and 60% of all losses.
 */
const villainBetStreets = new Set<string>();
/**
 * Hero's preflop raise was itself a re-raise, so anyone still in called a
 * 3-bet — a range a fraction the width of an ordinary caller's, and the
 * difference between 70% equity and 35% on the same board.
 */
let heroThreeBetPreflop = false;
/**
 * Hero's position, locked for the duration of the hand.
 *
 * Positions cannot change mid-hand, but the dealer-button read can and does —
 * one recorded hand read BB, then SB, then BB across its three decisions, and
 * every wrong read is a wrong chart. The first decision of a hand fixes the
 * position (after the invariant corrections below) and the rest of the hand
 * reuses it. Keyed by the hole cards so a stale lock cannot leak into the
 * next hand even if the boundary reset is missed.
 */
let positionLock: { cards: string; position: Position } | null = null;
/**
 * A deal prompt this run has decided to let expire.
 *
 * The loop passes several times a second and the prompt sits there for five,
 * so a decision not to answer has to be remembered. Re-rolling it every pass
 * would draw again and again until one of the draws said "answer it" — which
 * is not a 5% chance of leaving it, it is a near-certainty of answering it a
 * couple of seconds late.
 */
let dealPromptLeft = false;
/**
 * The last table read, kept so a halt can photograph the spot that caused it.
 *
 * By the time `halt()` runs, the read that went wrong is three stack frames
 * away — and it is the only thing that explains the halt. Holding the most
 * recent one costs a reference and turns "the click did not land" into a
 * snapshot with the client's actual markup in it.
 */
let lastTable: DomTable | null = null;

/**
 * The session's random stream. Seeded once at `start()` so a run can be
 * replayed exactly — a timing model you cannot reproduce is one you cannot
 * debug when it does something strange.
 */
let rng: Rng = makeRng(0);
/** Epoch ms until which the loop is deliberately sitting out. 0 means not. */
let pausedUntil = 0;
let breaksTaken = 0;
/** Hands remaining before the next break. `Infinity` when breaks are off. */
let handsUntilBreak = Infinity;
let lastThinkMs = 0;
let lastThinkKind: AutopilotState['lastThinkKind'] = '';
let mixedActions = 0;
let foldTimeouts = 0;
/** Hands left of the wobble after a pot that hurt. */
let tiltHandsLeft = 0;
/** Hero's stack when the current hand began, so a big loss can be spotted. */
let handStartStackBB = 0;
/**
 * How much of `handStartStackBB` is a blind hero had already posted when the
 * previous hand settled — the carry described on `blindCarryBB`. The baseline
 * deliberately sits *before* that blind so this hand pays for it, which means
 * anything measuring money arriving from outside has to add it back first, or
 * a top-up reads a blind short.
 */
let handBlindPostedBB = 0;
/**
 * The limits this session actually runs to. Shaped down from the settings once
 * at `start()`, so two sessions with the same configuration do not both stop on
 * the same round number.
 */
let shapedMaxHands = 0;
let shapedMaxMinutes = 0;
/** Table currency per big blind, so the UI can show money as well as blinds. */
let chipsPerBB = 0;
/**
 * The table and stake the session started on. A session is a measurement of
 * one table at one stake; when either changes, the run ends rather than
 * letting two tables' numbers share a file.
 */
let sessionTableId = '';
let sessionChipsPerBB = 0;
/**
 * How many passes in a row have read the *same* new stake. A real stake change
 * is a property of the table and reads the same every pass until the session
 * ends; a misparse is a property of one DOM snapshot. Ending a run on a single
 * disagreeing read is what made a stray "0/1" element cost ten sessions, so the
 * halt now waits for the new figure to be confirmed.
 */
let stakeChangeSeen = 0;
let stakeChangeValue = 0;
const STAKE_CHANGE_CONFIRMATIONS = 3;

/**
 * The session limits as enforced this run. The page writes every keystroke
 * into the settings and this loop reads them every pass, so an edit is
 * enforced only once it has sat still — see `shared/limits.ts`.
 */
let limitSettle: LimitSettle | null = null;

/**
 * Passes in a row on which the blinds could not be read and no stake could be
 * carried. Every figure on such a pass is in raw chips, so nothing on it is
 * booked; after enough of them the run stops rather than wait on a table it
 * cannot price.
 */
let blindsUnreadPasses = 0;
const BLINDS_UNREAD_HALT = 20;
let blindsCarryNoted = false;
/**
 * The most this hand has cost so far — the high-water mark of the trusted
 * stack's fall from the hand's starting stack. Recorded on the boundary as
 * `heroCommittedBB`: per-hand results say what a hand *ended* costing, and a
 * hand that committed 84% of the stack before getting there looks identical to
 * one that never put in more than the blind. The stack-off audit lives on this
 * field.
 */
let handCommittedBB = 0;
/**
 * The largest pot seen so far this hand — the ceiling on how much hero's stack
 * can legitimately fall.
 *
 * Every chip hero has committed is in the pot, so a stack that drops by more
 * than the pot ever held did not lose that money at this table. The high-water
 * mark rather than the current read, because the pot is swept before the losing
 * stack is read at the boundary: using the live pot would hold every genuine
 * losing hand for a confirming read and book it at the wrong number.
 */
let handMaxPotBB = 0;
/**
 * The same figure for the hand that settled most recently, kept because
 * `handMaxPotBB` is cleared on every boundary and the bench check runs after
 * one.
 *
 * Hero shoves, loses, and the client drops its buy-in panel over the seat so
 * the stack stops reading at all; the guard holds the pre-shove figure, the
 * settle grace expires and books the hand at it, `handMaxPotBB` resets — and
 * only then does the client bench the seat. Without this the pot that took the
 * money is already forgotten by the time anything asks where it went, and a
 * genuine bust would be refused for want of evidence that existed four seconds
 * ago.
 */
let lastHandMaxPotBB = 0;
/**
 * The two accounting paths, kept honest against each other. `sumResultBB`
 * telescopes per-hand results; `lastStackBB - startStackBB` is the stack's own
 * story. They are the same number by construction, so any daylight between
 * them is a broken accounting path — the failure that has produced 40x
 * disagreements before — and it gets said out loud the moment it appears.
 */
let sumResultBB = 0;
let lastDriftWarnBB = 0;
/** Between-hands stack moves smaller than this are read noise, not a rebuy. */
const REBUY_MIN_BB = 2;
/**
 * Money arriving *during* a hand, which neither detector below could see.
 *
 * Inside a hand hero's chips behind only ever fall — they go to the pot, and
 * the pot is not paid until the boundary — with two exceptions the pot itself
 * explains: the award merging into the stack, and an uncalled bet coming back.
 * Both show as the displayed pot falling. So a rise the pot does not cover is
 * outside money, whatever the baseline says. The in-hand check further down
 * only fires on a stack *above* the hand's starting figure, and the client's
 * automatic top-up lands well under it: 26.9 back to 100 on a hand that
 * started at 174.8 and lost 147.9, booked as a 74.8 loss. And a top-up landing
 * inside the settle grace was, by design, the hand's.
 *
 * `potCredit` is the pot's recent fall, available to explain a rise on this
 * pass or the next few — the client clears the pot display and increments the
 * stack a beat apart. Other seats' rises consume it first, which is how a
 * top-up that lands on the same pass as the opponent's award is still seen:
 * the pot went to them, so it cannot also explain hero's rise.
 */
let prevPass: { stackBB: number; potBB: number } | null = null;
let potCredit = 0;
let potCreditAt = 0;
/** The settle grace plus a poll: how long a pot's fall may explain a rise. */
const POT_CREDIT_MS = 5000;
/** Each other seat's last readable stack, by index, with its occupant. */
const seatLastStack = new Map<number, { name: string; stackBB: number }>();
/**
 * When the last hand ended, while its settle is still being held open. 0 when
 * nothing is pending.
 *
 * The hold exists because the client pays the pot *after* the hand boundary:
 * the table reads `no-hand` first, and the chips reach hero's stack a read or
 * two later. Settling on the boundary booked the hand at its pre-award stack,
 * and the award then landed between hands — where the rebuy detector filed a
 * won pot as a deposit and subtracted it from the session net. One evening of
 * that turned +385bb of wins into "rebuys" and a winning session into −179.
 * So the hand stays open until the award has had time to land: the next hand
 * starting, or the grace expiring, whichever comes first.
 */
let settlePendingAt = 0;
/**
 * Awards observed landing 0.8–2.0s after the boundary; twice that plus a poll
 * interval. A real top-up takes the user longer than four seconds of UI, so
 * the window rarely misfiles one — and a top-up inside it merely counts as a
 * win, which is the old pre-guard behaviour, not a new failure.
 */
const SETTLE_GRACE_MS = 4000;
/**
 * What the loop is currently waiting for.
 *
 * Most passes end in an early return — not our turn, cards not readable, this
 * spot already acted on — and every one of them used to be silent. "Running"
 * with nothing else on screen is indistinguishable from broken, which is what
 * it looked like when the Open prompt went unclicked.
 */
let waitingOn = '';
/** Screen sites: since when the action bar has been gone, and the last look for a "continue" prompt. */
let screenBarGoneSince = 0;
let lastContinueLook = 0;
const CONTINUE_AFTER_MS = 4000;
const CONTINUE_EVERY_MS = 5000;
const aloneWatch = new AloneWatch();
/** Consecutive passes where it was our turn and the cards would not read. */
let faceDownPasses = 0;
/** Consecutive passes where it was our turn and no action bar was found. */
let noButtonPasses = 0;
/**
 * Screen reader only: consecutive passes on our turn with a read the app will
 * not act on (an unnamed card, a price it cannot work out).
 *
 * The page reader halts on the first of these, because on Stake they mean the
 * reader is broken. Read off the screen they mostly mean a card nobody has
 * named yet, or a hand joined halfway — normal on the first hands at a new
 * site — and a halt there ended every first session before it started. So the
 * screen reader looks again for a moment, then passes the turn as cheaply as
 * the bar allows (check, else fold) and plays on, and only stops when it has
 * had to do that hand after hand.
 */
let screenDoubtPasses = 0;
/** When the current run of doubtful passes began. */
let screenDoubtSince = 0;
/** Turns passed that way since the last turn actually played. */
let screenSafePasses = 0;
const SCREEN_DOUBT_PASSES = 4;
/**
 * How long to look again before passing the turn. Longer for an unnamed card:
 * that is the user naming it on the Any Site page mid-hand, and the hand is
 * then played properly. Both stay inside a normal turn clock (14 s on Stake,
 * 15-30 s on most clients).
 */
const SCREEN_DOUBT_MS_CARD = 8_000;
const SCREEN_DOUBT_MS_OTHER = 2_500;
const SCREEN_SAFE_PASS_LIMIT = 12;
/**
 * Consecutive passes with no seat carrying the configured table name.
 *
 * Not an instant halt: a table redraw, a seat reshuffle or a single dropped read
 * can blank the name list for a pass or two. Twelve passes is about eleven
 * seconds at the default interval — long enough to ride out a redraw, short
 * enough to be nowhere near any client's sit-out clock.
 */
let heroMissingPasses = 0;
const HERO_MISSING_HALT = 12;
/**
 * Consecutive between-hands passes reading hero's stack at zero.
 *
 * Confirmed rather than believed on sight, for the reason the stack guard exists
 * at all: a failed read is indistinguishable from a bust, and treating one as
 * the other invents a phantom bust on a healthy stack.
 */
let bustPasses = 0;
const BUST_CONFIRMATIONS = 3;
/** Sit-out prompts clicked away this session. Loud if it climbs. */
let sitOutsCleared = 0;
/**
 * Consecutive benchings, reset the moment hero is back in the deal.
 *
 * Three, because the rejoin either works on the first click or is not going to:
 * the client redraws the seat and deals, or it puts the prompt straight back
 * because there is nothing in the seat to deal to.
 */
let sitBackAttempts = 0;
const SIT_BACK_ATTEMPTS = 3;
/**
 * Consecutive passes benched with no positive stack readable in hero's seat.
 *
 * The stack-shaped half of a bust. A busted seat does not print a zero — the
 * client puts its buy-in panel over it and the read comes back with no number
 * at all, which is why this counts "cannot see chips" rather than "sees zero".
 */
let benchedNoChipsPasses = 0;
const BENCHED_NO_CHIPS_HALT = 5;
/** Whether the "you sat out yourself" notice has already been said this time. */
let sitOutRespected = false;
/** Run-it-twice prompts answered this session. */
let dealPromptsAnswered = 0;
/** Session tallies, for the stats strip on the HUD. */
let preflopSpots = 0;
let preflopFolds = 0;
let preflopVpip = 0;
let byAction: Record<string, number> = {};

export function init(emitter: Emit, getSettings: () => AppSettings, onThought: EmitThought = () => {}): void {
  emit = emitter;
  settingsRef = getSettings;
  emitThought = onThought;
}

/**
 * Say what it is doing, as it does it.
 *
 * Every one of these was already a `logger.warn`. The difference is that a log
 * line is read afterwards and a thought is read *during* — which is the only
 * time it is any use to know that an unattended loop has been folding every
 * turn for twenty hands.
 *
 * Deliberately not called on every pass. Most passes are "still not our turn",
 * and a console that says so once a second is one nobody reads.
 */
function note(thought: Omit<AutopilotThought, 'id' | 'at'>): void {
  thoughtHud.publish(thought, emitThought);
}

export function state(): AutopilotState {
  return {
    running,
    startedAt: startedAt || null,
    handsPlayed,
    actionsTaken,
    startStackBB,
    currentStackBB: lastStackBB,
    netBB: lastStackBB - startStackBB,
    chipsPerBB,
    lastAction,
    stopReason,
    pausedUntil: pausedUntil > Date.now() ? pausedUntil : null,
    breaksTaken,
    lastThinkMs,
    lastThinkKind,
    mixedActions,
    foldTimeouts,
    tiltHandsLeft,
    shapedMaxHands,
    shapedMaxMinutes,
    waitingOn,
    dealPromptsAnswered,
    preflopSpots,
    preflopFolds,
    preflopVpip,
    byAction: { ...byAction },
  };
}

function push(): void {
  const snapshot = state();
  emit(snapshot);
  // The HUDs are separate windows and get no renderer events of their own, so
  // the stats strip would sit frozen at zero without this.
  overlay.publishState(snapshot);
  thoughtHud.publishState(snapshot);
}

function halt(kind: AutopilotStop['kind'], message: string): void {
  // A hand still held open for its pot award gets booked before the stop is
  // written, or the session's last hand vanishes from the record entirely.
  if (settlePendingAt > 0) {
    settleHand(settingsRef().autopilot, blindCarryFrom(lastTable));
    settlePendingAt = 0;
  }
  stopReason = { kind, message, at: Date.now() };
  // A screen run's stop goes in the site journal too: a report is read from
  // the journal first, and without this the run just went quiet there.
  stakeTable.screenJournal('autopilot-stop', { stop: kind, message, handsPlayed, actionsTaken }, kind !== 'manual');
  running = false;
  pausedUntil = 0;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  logger.warn(`[autopilot] stopped — ${message}`);
  note({ kind: 'stop', headline: `Stopped — ${kind}`, detail: [message], tone: kind === 'manual' ? 'neutral' : 'bad' });

  for (const ev of handHistory.flush(Date.now())) {
    const { kind: k, ...data } = ev;
    recorder.write(k, data);
  }
  recorder.write('stop', { kind, message, handsPlayed, actionsTaken, netBB: lastStackBB - startStackBB });
  // Everything except a manual stop is something that needs explaining later,
  // and the explanation is on screen right now. Deliberately not awaited: a
  // halt has to be immediate, and the snapshot lands a moment afterwards.
  if (kind !== 'manual' && kind !== 'stop-win' && kind !== 'hand-limit' && kind !== 'time-limit') {
    void recorder.snapshot(kind, { message }, lastTable, stakeTable.screenshot);
  }
  // The screen reader's tallies for the run — reads, failures, which boxes
  // would not read — while the session is still open to take them.
  stakeTable.flushReaderStats('session end');
  recorder.stop({ reason: message, kind });

  // Close the run's row with the tallies as they stand. Before recorder.stop()
  // would be equally correct; after it keeps the two in the same order they were
  // opened, and neither can throw into the other.
  if (runId) {
    runHistory.finish(runId, {
      endedAt: Date.now(),
      hands: handsPlayed,
      actions: actionsTaken,
      endStackBB: lastStackBB,
      netBB: lastStackBB - startStackBB,
      chipsPerBB,
      breaksTaken,
      mixedActions,
      stopKind: kind,
      stopMessage: message,
    });
    runId = null;
  }

  opponents.commit();
  opponents.save();
  push();
}

/**
 * Arm the next pass.
 *
 * A fixed `setInterval` is the loop's most mechanical property — a read
 * landing on the same millisecond offset forever — so the gap is drawn fresh
 * each time and the next pass is only scheduled once the previous one is done.
 * That also removes the overlapping-tick case the `busy` flag was covering.
 */
function schedule(): void {
  if (!running) return;
  const cfg = settingsRef().autopilot;
  timer = setTimeout(() => void tick(), pollDelay(cfg.intervalMs, cfg.humanize, rng));
}

export function stop(reason = 'Stopped by you.'): void {
  if (!running) return;
  halt('manual', reason);
}

export interface StartResult {
  ok: boolean;
  message: string;
}

export async function start(): Promise<StartResult> {
  if (running) return { ok: false, message: 'Already running.' };

  const settings = settingsRef();
  const cfg = settings.autopilot;

  if (!stakeTable.isConnected()) {
    return { ok: false, message: 'Not connected to a table. Connect on the Browser page first.' };
  }
  if (!settings.tableUsername.trim()) {
    return { ok: false, message: 'Set your table username in Settings — the loop has to know which seat is yours.' };
  }

  // The licence, checked here as well as in the IPC handler that called us.
  //
  // Not redundancy for its own sake: `start()` is also reachable from anything
  // else in the main process, and a gate that exists at exactly one call site
  // is a gate with exactly one line to delete. This one reads the stored token
  // directly rather than accepting the caller's word that it already checked.
  if (!(await license.isLicensed())) {
    return { ok: false, message: 'No active licence on this machine. Enter your key in Settings.' };
  }

  // Read once before arming, so the session baseline is a real number and a
  // broken read is caught while nothing is at stake.
  let table: DomTable;
  try {
    table = await stakeTable.read(settings.tableUsername);
  } catch (err) {
    return { ok: false, message: `Could not read the table: ${(err as Error).message}` };
  }
  if (table.heroIndex < 0) {
    return { ok: false, message: `No seat named "${settings.tableUsername}" at this table.` };
  }
  if (table.bigBlind <= 0) {
    return { ok: false, message: 'Could not read the blinds, so every size would be guesswork.' };
  }
  if (!table.heroStackReadable) {
    // Every baseline below is this number. Starting on a stack that was never
    // read sets them all to zero, and the whole session's results are measured
    // from a figure nobody saw.
    return { ok: false, message: 'Could not read your stack, so there would be nothing to measure results against.' };
  }

  startedAt = Date.now();
  // start() has just verified the licence, so the first mid-run re-check is due
  // an interval from now rather than on the very first pass.
  lastLicenceCheck = Date.now();
  startStackBB = table.heroStackBB;
  lastStackBB = table.heroStackBB;
  stackPending = null;
  handsPlayed = 0;
  actionsTaken = 0;
  lastAction = '';
  stopReason = null;
  actedSignature = '';
  heroRaisedPreflop = false;
  preflopAggressor = 'none';
  heroBetStreet = '';
  villainBetStreets.clear();
  heroThreeBetPreflop = false;
  positionLock = null;
  dealPromptLeft = false;
  pausedUntil = 0;
  breaksTaken = 0;
  lastThinkMs = 0;
  lastThinkKind = '';
  mixedActions = 0;
  foldTimeouts = 0;
  tiltHandsLeft = 0;
  heroMissingPasses = 0;
  bustPasses = 0;
  sitOutsCleared = 0;
  sitBackAttempts = 0;
  benchedNoChipsPasses = 0;
  sitOutRespected = false;
  handStartStackBB = table.heroStackBB;
  handBlindPostedBB = 0;
  handHistory.reset();
  // Zero, not one, when the blinds have not been read.
  //
  // `stakeTable` falls back to `chipsPerBB = 1` so the arithmetic has something
  // usable — amounts then mean big blinds, which is the documented behaviour.
  // But 1 is also a perfectly plausible *stake*, and publishing it as one turns
  // every money figure into the blind count wearing a dollar sign: a run that
  // lost 161.2bb at 0.05/0.1 displayed as "-$161.20" instead of "-$16.12". A
  // user reported being shown 37 when he was down 4 dollars, and 12 of 44 of
  // his runs carry a chipsPerBB of 1 that no session ever started with.
  //
  // `money()` already prints nothing at all for a non-positive stake, and every
  // caller falls back to an explicit "bb" label, so zero is the honest value
  // and the UI is already built for it.
  chipsPerBB = table.bigBlind > 0 ? table.chipsPerBB : 0;
  sessionTableId = table.tableId ?? '';
  sessionChipsPerBB = table.bigBlind > 0 ? table.chipsPerBB : 0;
  stakeChangeSeen = 0;
  stakeChangeValue = 0;
  blindsUnreadPasses = 0;
  blindsCarryNoted = false;
  handCommittedBB = 0;
  handMaxPotBB = 0;
  lastHandMaxPotBB = 0;
  transportFailures = 0;
  clickFailures = 0;
  pendingSignature = '';
  sumResultBB = 0;
  lastDriftWarnBB = 0;
  settlePendingAt = 0;
  screenBarGoneSince = 0;
  lastContinueLook = 0;
  prevPass = null;
  potCredit = 0;
  potCreditAt = 0;
  seatLastStack.clear();
  aloneWatch.reset();
  waitingOn = '';
  faceDownPasses = 0;
  noButtonPasses = 0;
  screenDoubtPasses = 0;
  screenSafePasses = 0;
  dealPromptsAnswered = 0;
  preflopSpots = 0;
  preflopFolds = 0;
  preflopVpip = 0;
  byAction = {};
  running = true;

  // Seed 0 means "different every session"; anything else replays one exactly.
  // The seed is logged either way, so a run that did something odd can be
  // reproduced from the log rather than guessed at.
  const seed = cfg.humanize.seed || (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  rng = makeRng(seed);
  handsUntilBreak = nextBreakAfter(cfg.humanize, rng);
  shapedMaxHands = shapeLimit(cfg.maxHands, cfg.humanize, rng);
  shapedMaxMinutes = shapeLimit(cfg.maxMinutes, cfg.humanize, rng);
  limitSettle = startLimits(
    { stopLossBB: cfg.stopLossBB, stopWinBB: cfg.stopWinBB, maxHands: cfg.maxHands, maxMinutes: cfg.maxMinutes },
    Date.now(),
  );

  schedule();
  logger.warn(
    `[autopilot] started — ${table.dealtIn}-handed, stack ${table.heroStackBB.toFixed(1)}bb, ` +
      `stop-loss ${cfg.stopLossBB}bb, stop-win ${cfg.stopWinBB}bb, ` +
      `max ${shapedMaxHands} hands / ${shapedMaxMinutes} min (shaped from ${cfg.maxHands} / ${cfg.maxMinutes})`,
  );
  logger.warn(
    cfg.humanize.enabled
      ? `[autopilot] humanised — seed ${seed}, think ~${cfg.humanize.baseThinkMs}ms base, ` +
          `poll ±${Math.round(cfg.humanize.pollJitterPct * 100)}%, size ±${Math.round(cfg.humanize.sizeJitterPct * 100)}%, ` +
          `breaks ${cfg.humanize.breakEveryHands > 0 ? `every ~${cfg.humanize.breakEveryHands} hands` : 'off'}, ` +
          `fold-timeouts ${Math.round(cfg.humanize.foldTimeoutChance * 100)}%`
      : `[autopilot] humanisation off — fixed ${cfg.actionDelayMs}ms delay`,
  );
  logger.warn(
    cfg.mix.enabled
      ? `[autopilot] mixing on — up to ${Math.round(cfg.mix.maxFrequency * 100)}% of eligible spots, ` +
          `costing at most ${cfg.mix.maxCostBB}bb, pots under ${cfg.mix.maxPotBB}bb, ` +
          `folds ${cfg.mix.allowFold ? 'allowed' : 'blocked'}, raises ${cfg.mix.allowAggression ? 'allowed' : 'blocked'}`
      : '[autopilot] mixing off — the best line, every time',
  );
  // Open the console alongside, if it is wanted. A thought stream nobody can
  // see is the same as no thought stream, and remembering to open it by hand
  // every session is the kind of step that gets skipped exactly when something
  // is going wrong.
  if (settings.thoughtHud.enabled) thoughtHud.show(settings);

  // Which site, which currency, and whether the money is real — from the page
  // the debugger is attached to, never from `settings.tableUrl`, which is a
  // box the user typed in and has already been seen disagreeing with the
  // tables a session was actually played at. Without this stake.us and
  // stake.com pool together despite different rake caps and different pools,
  // and Gold Coin play money enters the dataset as though it were real.
  const conn = stakeTable.connectionState();
  const venue = venueOf(conn.pageUrl, conn.frameUrl, await stakeTable.walletMarker());
  const shapeSaysPlayMoney = looksLikePlayMoney(
    table.bigBlind,
    table.seats.filter((s) => s.dealtIn).map((s) => s.stackBB),
  );
  if (venue.playMoney === true || shapeSaysPlayMoney) {
    logger.warn(
      `[autopilot] this looks like play money (${venue.currency ?? 'currency unknown'}` +
        `${shapeSaysPlayMoney ? ', and every seat is sitting at the same round number' : ''}) — recording it as such`,
    );
    note({
      kind: 'read',
      headline: 'This table looks like play money',
      detail: [
        venue.currency === 'gc' ? 'the client is serving the Gold Coin room' : 'every seat is sitting at the same round stack',
        'the session is recorded as play money so it never pools with real hands',
      ],
      tone: 'warn',
    });
  }

  // Measured across the fleet's 1,020 opponent profiles the pool gets tougher
  // with every step up — fish are 6.2% of hands at 0.01/0.02, 4.4% at
  // 0.05/0.1, 2.3% at 0.1/0.2 and none at 0.5/1 — while the rake in big blinds
  // is nearly flat until 0.5/1. The fleet's own RESULTS lean the other way
  // (better at 0.05/0.1 and above, ±59 on +68), which is what the Autopilot
  // page's Stakes card says. The two used to be stated as opposite verdicts in
  // two places; this note now gives the pool fact and says the question is
  // open, which is all the evidence supports. A note, not a block.
  const realBB = venue.playMoney === true || shapeSaysPlayMoney ? null : table.bigBlind;
  if (realBB !== null && Number.isFinite(realBB) && realBB > 0.02) {
    note({
      kind: 'read',
      headline: `This is a ${table.smallBlind ?? realBB / 2}/${realBB} table — the pool is tougher above 0.01/0.02`,
      detail: [
        'loose-passive players are 6.2% of hands dealt at 0.01/0.02, 4.4% at 0.05/0.1 and 2.3% at 0.1/0.2, and the rake per big blind barely falls',
        'recorded results lean the other way but not firmly — which stake is best is an open question (see Stakes on the Autopilot page)',
      ],
      tone: 'warn',
    });
  }

  const sessionId = recorder.start({
    table: table.tableId,
    seats: table.dealtIn,
    stackBB: table.heroStackBB,
    blinds: `${table.smallBlind}/${table.bigBlind}`,
    chipsPerBB: table.chipsPerBB,
    site: venue.site,
    // How the table is being read: 'page' is the Stake DOM reader, 'screen' is
    // the Any Site reader. A screen session has no URL to name its site, so it
    // used to be recorded as site 'unknown' with the same strategyHash as a
    // Stake session and nothing to tell the two apart in a fleet round.
    reader: stakeTable.viaScreen() ? 'screen' : 'page',
    // The screen reader's own account of the site: window title, how complete
    // the profile is, whether it can tell whose turn it is. Null on the page reader.
    screenSite: stakeTable.screenSite(),
    currency: venue.currency,
    currencyVia: venue.currencyVia,
    // The page's currency switch, verbatim, so a wrong call can be traced.
    walletMarker: venue.walletMarker ?? null,
    // Either signal is enough to keep the hands out of a real-money cohort.
    playMoney: venue.playMoney === true || shapeSaysPlayMoney ? true : venue.playMoney,
    playMoneyByShape: shapeSaysPlayMoney,
    pageUrl: venue.pageUrl,
    frameUrl: venue.frameUrl,
    hero: settings.tableUsername,
    style: settings.style,
    tuning: tuningFor(settings),
    // On the record for every session: reads-on and reads-off runs are
    // different strategies, and nothing downstream can tell them apart later
    // unless it is written down here.
    useOpponentReads: settings.useOpponentReads,
    // Which served strategy pack the session played under — null means the
    // shipped charts. Same reason: two sessions on different packs are two
    // different bots, and the dataset has to know.
    strategyPack: strategyPackVersion() || null,
    // Written out as well as hashed: the hash says two sessions differ, this
    // says how, without needing the build that produced it to ask.
    bluff: settings.autopilot.bluff.enabled ? settings.autopilot.bluff.level : null,
    // The strategy, as one comparable token. App version + every chart in
    // force + the bluff dial, hashed — sessions with different hashes are
    // different bots and must never share a winrate. The verdict machinery
    // keys on this.
    //
    // The dial is in the hash and not merely alongside it, and that is the
    // whole reason it is safe to ship. A user at level 9 is playing a
    // measurably different strategy — replayed over the recorded corpus it bets
    // 82% more often and puts air into a crowd 255 times where the default does
    // it never — and pooling those hands with everyone else's would poison the
    // fleet baseline exactly the way opponent-reads sessions once did. Off is
    // hashed as "off" rather than as a level, so every default install shares
    // one hash whatever number is sitting behind the disabled switch.
    //
    // The style tuning is in it for the same reason. It was not, and on the
    // 2026-09-01 round a user's custom "conservative" style (openShift 1,
    // valueGate 0.68) shared the default hash for 604 hands — a tighter bot
    // that would have pooled straight into the baseline. The four tuning
    // numbers are the strategy; the style's name is not, so only they are
    // hashed and a renamed preset with the same numbers still pools.
    strategyHash: createHash('sha256')
      .update(`${app.getVersion()}
${chartFingerprint()}
bluff:${settings.autopilot.bluff.enabled ? settings.autopilot.bluff.level : 'off'}
tuning:${JSON.stringify(hashableTuning(tuningFor(settings)))}
reads:${settings.useOpponentReads ? 'on' : 'off'}`)
      .digest('hex')
      .slice(0, 16),
    limits: {
      maxHands: shapedMaxHands,
      maxMinutes: shapedMaxMinutes,
      stopLossBB: cfg.stopLossBB,
      stopWinBB: cfg.stopWinBB,
      allowAllIn: cfg.allowAllIn,
    },
    humanize: cfg.humanize.enabled ? { seed, preset: 'custom' } : null,
    mix: cfg.mix.enabled ? { maxFrequency: cfg.mix.maxFrequency, maxCostBB: cfg.mix.maxCostBB } : null,
  });

  // The run as a row, so the History tab has something to show for the next six
  // hours. Shares the recorder's id, so the row points at the session folder
  // holding the full trace. Null only when the recorder could not open its file,
  // in which case there is nothing to join to and the run goes unlisted rather
  // than listed under an id that leads nowhere.
  runId = sessionId;
  if (runId) {
    runHistory.begin({
      id: runId,
      startedAt,
      startStackBB: table.heroStackBB,
      chipsPerBB: table.chipsPerBB,
      seats: table.dealtIn,
      blinds: `${table.smallBlind}/${table.bigBlind}`,
    });
  }

  note({
    kind: 'read',
    headline: `Started — ${table.dealtIn}-handed, ${table.heroStackBB.toFixed(1)}bb`,
    detail: [
      `stopping at ${shapedMaxHands} hands or ${shapedMaxMinutes} min, ${cfg.stopLossBB}bb down or ${cfg.stopWinBB}bb up`,
      cfg.humanize.enabled ? `humanised, seed ${seed}` : 'humanisation off',
      cfg.mix.enabled ? `mixing up to ${Math.round(cfg.mix.maxFrequency * 100)}%` : 'mixing off',
    ],
    tone: 'good',
  });
  push();
  return { ok: true, message: 'Autopilot running. Press the panic hotkey or Stop at any time.' };
}

/** Keep the log readable: raw floats put fourteen decimals on every pot. */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** One pass. Never throws: an unhandled error in a loop is an unattended crash. */
async function tick(): Promise<void> {
  if (!running || busy) return;
  busy = true;
  const settings = settingsRef();
  const cfg = settings.autopilot;

  try {
    let table = await stakeTable.read(settings.tableUsername);
    // A read that came back is the transport working. Anything before this line
    // is the only thing the failure counter was ever counting.
    transportFailures = 0;
    lastTable = table;

    // A pass with no unit is not a pass to book. `stakeTable` carries the last
    // stake that read at this table across a pass that cannot read one, so
    // this only fires when nothing has ever read here — a table whose blind
    // text does not parse at all. Every figure on such a pass is in raw
    // chips, and the stake guard below, rightly gated on a read that
    // *succeeded*, cannot see it: that is how a 106-chip play-money session
    // was booked as −101bb and halted on the stop-loss after five hands.
    if (sessionChipsPerBB > 0 && !(table.bigBlind > 0)) {
      blindsUnreadPasses++;
      if (blindsUnreadPasses >= BLINDS_UNREAD_HALT) {
        halt(
          'table-change',
          `Could not read the blinds for ${blindsUnreadPasses} passes — stopping rather than book money in an unknown unit. ` +
            'The table may have changed; start again once you are seated where the stake shows.',
        );
        return;
      }
      waitingOn = 'The blinds are unreadable — waiting for a pass that can be priced.';
      return;
    }
    blindsUnreadPasses = 0;
    if (table.blindsCarried && !blindsCarryNoted) {
      blindsCarryNoted = true;
      logger.warn(
        `[autopilot] the blinds did not read this pass — converting at the ${table.smallBlind}/${table.bigBlind} last read at this table`,
      );
    }
    // Every pass, not just the ones where it is hero's turn. Most of what
    // there is to learn about the other players happens while hero waits.
    opponents.observe(table);
    // And the raw table alongside the running read, for the same reason but
    // without the interpretation: `observe` keeps what this app currently knows
    // how to use, `frame` keeps what was on screen.
    recorder.frame(table);
    for (const ev of handHistory.feed({ ...table, smallBlind: 0.5, bigBlind: 1 })) {
      const { kind, ...data } = ev;
      recorder.write(kind, data);
    }

    // Before the stack, so this pass's pot can vouch for this pass's stack: a
    // genuine all-in shows the money in the pot on the same read that shows it
    // gone from the stack.
    if (table.turn !== 'no-hand' && table.potBB > handMaxPotBB) handMaxPotBB = table.potBB;
    if (table.heroIndex >= 0) {
      // Once hero is out of the hand their exposure is frozen at what they have
      // already put in, so that — not the pot, which other players keep feeding
      // — is the ceiling on any further fall.
      trustStack(
        table.heroStackBB,
        table.potBB,
        table.heroStackReadable,
        handMaxPotBB,
        table.heroFolded ? Math.max(0, handStartStackBB - lastStackBB) : null,
      );
    }

    // ── Are we still in the seat? ─────────────────────────────────────────
    //
    // Nothing below this line means anything when hero is not at the table. The
    // pot, the stack, the buttons and the opponents all still read — they just
    // belong to other people — and on 2026-08-16 the loop went on reading them
    // for five minutes after hero had been removed for sitting out. Three
    // opponents' stacks were booked as hero top-ups, 231.5bb of them, and the
    // run never ended: it was still polling a table it was not sitting at when
    // the browser connection finally dropped.
    //
    // Checked at `start()` and, until now, never again. A precondition that only
    // holds at arming time is not a precondition.
    if (table.heroIndex < 0) {
      heroMissingPasses++;
      if (heroMissingPasses >= HERO_MISSING_HALT) {
        halt(
          'seat-lost',
          `No seat named "${settings.tableUsername}" at this table for ${heroMissingPasses} passes — ` +
            'stopping. You have left, been moved, or been removed for sitting out.',
        );
        return;
      }
      waitingOn = 'Looking for your seat.';
      return;
    }
    heroMissingPasses = 0;

    // ── Busted ────────────────────────────────────────────────────────────
    //
    // Between hands only, and confirmed over several passes. Hero all-in in a
    // live hand reads zero perfectly legitimately, and so does a stack the
    // client happened to be redrawing — which is why this waits for the hand to
    // be settled and the same answer to come back three times.
    //
    // The app does not buy back in. That is a decision to put money on a table,
    // and it stays a human one; what the loop owes the user is to stop, loudly,
    // instead of sitting at a dead seat until the client takes it away.
    if (table.turn === 'no-hand' && settlePendingAt === 0 && table.heroStackReadable && table.heroStackBB <= 0) {
      bustPasses++;
      if (bustPasses >= BUST_CONFIRMATIONS) {
        halt('busted', 'Your stack is empty — stopping. Buy back in and start again when you want to keep playing.');
        return;
      }
    } else if (table.heroStackBB > 0) {
      bustPasses = 0;
    }

    // ── Sat out on purpose ────────────────────────────────────────────────
    //
    // Checked before the bench handling below and kept separate from it,
    // because the two states look identical from the outside and mean opposite
    // things. If you ticked "Sit out", you meant to. The loop's job is then to
    // wait, not to reach past you and un-tick it — an autopilot that overrides
    // the human's own controls is worse than one that stops.
    //
    // Waiting rather than halting: sitting out for a couple of hands and coming
    // back is an ordinary thing to do, and ending the run would make the session
    // record a stop that nobody asked for.
    if (table.sitOutRequested) {
      if (!sitOutRespected) {
        sitOutRespected = true;
        logger.warn('[autopilot] you have the client\'s "Sit out" box ticked — waiting, not clicking you back in');
        note({
          kind: 'read',
          headline: 'You are sitting out',
          detail: ['your own Sit out box is ticked, so the loop is leaving it alone'],
          tone: 'neutral',
        });
      }
      waitingOn = 'You have sat out — waiting for you to sit back in.';
      benchedNoChipsPasses = 0;
      sitBackAttempts = 0;
      return;
    }
    sitOutRespected = false;

    // ── Benched ───────────────────────────────────────────────────────────
    //
    // A different thing entirely from the block above: this is the client's
    // inactivity prompt, raised for something the player did not choose — a
    // missed blind, a moment's disconnection, a hand that ended while the tab
    // was in the background. It says you were inactive and waits for "I'm Back"
    // before it will deal to the seat again.
    //
    // The state does not resolve on its own, and the seat itself reads exactly
    // as it does between hands — so a loop that cannot see the prompt simply
    // waits, politely, until the sit-out clock takes the seat.
    //
    // Clicking back in moves no money: the chips are already in the seat. It is
    // therefore safe unattended in a way that buying back in is not, and the
    // two are kept firmly apart.
    //
    // Which is why the gate below is written as proof-of-chips rather than
    // proof-of-bust. The first version had it the other way round — click
    // unless the bust check upstairs has fired — and that is precisely
    // backwards, because a bust is the one case where the stack stops being
    // readable at all: the client drops its buy-in panel over hero's seat, the
    // read comes back "no number printed" instead of zero, the bust check
    // (which refuses to bank a zero it never saw) correctly declines to fire,
    // and the rejoin clicks away at a seat with nothing in it. Shoving and
    // losing is the ordinary way to reach that state, so it is the common case,
    // not the corner one.
    //
    // So: a positive stack the client actually printed, or the run stops. An
    // unreadable stack is not evidence of chips, and this app does not put
    // money on a table by itself.
    //
    // Never during a deliberate break. Our own sit-out is the one the loop
    // asked for.
    if (table.sittingOut && !pausedUntil && !(table.heroStackReadable && table.heroStackBB > 0)) {
      // Confirmed over a few passes rather than on sight: the client blanks the
      // seat while it redraws, and one unreadable pass during an animation is
      // not a bust. Five passes is about four seconds — far short of any
      // sit-out clock, and long past any redraw.
      benchedNoChipsPasses++;
      if (benchedNoChipsPasses >= BENCHED_NO_CHIPS_HALT) {
        // Book the hand that emptied the seat, at zero, before stopping —
        // but only where the hand can account for the money.
        //
        // The stack guard is right to refuse an unreadable zero in general — a
        // dropped read is not a bust — and the bench is real evidence against
        // it: a client does not bench a player who has chips. Without booking
        // something here the hand that busted is banked at its pre-shove stack,
        // because `settleHand` measures against `lastStackBB` and the guard has
        // been holding the old figure the whole time. That is how a 75.5bb
        // stack-off was recorded as −5bb on 2026-08-16, the loss appearing
        // nowhere in the session at all.
        //
        // But a bench proves the client will not deal to this seat. It does not
        // prove where the money went, and booking a bust on that alone was
        // wrong often enough to matter: on the 2026-08-21 fleet round this path
        // wrote 12 hands worth −605.8bb, a third of the whole cohort's net,
        // and several of them had hero raising 2.5bb preflop with nothing else
        // on the record before the seat emptied. A player who is moved between
        // tables, kicked, or dropped by the client still has their chips.
        //
        // So the same rule that governs every other pass decides it: hero
        // cannot lose more than this hand's pot ever held. Where the pot
        // accounts for the fall it is a bust and it is banked; where it does
        // not, the money left with hero, and inventing the loss is worse than
        // admitting the seat is gone.
        //
        // The ceiling is the live hand's pot or the one just settled: the bench
        // routinely arrives a beat after the boundary, and the pot that took
        // the money is the same pot either way.
        const ceilingBB = Math.max(handMaxPotBB, lastHandMaxPotBB);
        const banked = reconcileStack(
          { stack: lastStackBB, pending: stackPending },
          0,
          ceilingBB,
          true,
          ceilingBB,
        );
        const bustExplained = banked.stack === 0;
        if (bustExplained) {
          lastStackBB = 0;
          stackPending = null;
        } else {
          // On the record as its own event: this is the one place the app
          // knowingly declines to book a stack it can see is gone, and a
          // dataset that cannot find these hands cannot audit the decision.
          recorder.write('observation', {
            what: 'seat-emptied-unexplained',
            heldStackBB: round2(lastStackBB),
            handMaxPotBB: round2(ceilingBB),
            handCommittedBB: round2(handCommittedBB),
          });
          logger.warn(
            `[autopilot] the seat is empty but this hand's pot never held more than ` +
              `${ceilingBB.toFixed(1)}bb, so a ${lastStackBB.toFixed(1)}bb stack did not lose it here — ` +
              'stopping without booking a bust',
          );
        }
        if (actedSignature) {
          handsPlayed++;
          actedSignature = '';
          // `halt` settles a pending hand before it writes the stop, so the
          // last hand lands on the record with the rest rather than being lost
          // to the shutdown.
          settlePendingAt = Date.now();
        }
        halt(
          bustExplained ? 'busted' : 'seat-lost',
          bustExplained
            ? 'The client is sitting you out and there are no chips readable in your seat — stopping. ' +
                'Buy back in and start again when you want to keep playing.'
            : 'Your seat is empty but the pot never held enough to explain it — stopping without ' +
                'booking a loss. Check whether you were moved, removed, or dropped by the client; ' +
                `${lastStackBB.toFixed(1)}bb is still on the record as yours.`,
        );
        return;
      }
      waitingOn = 'Sat out — checking whether you still have chips.';
      return;
    }
    benchedNoChipsPasses = 0;

    if (table.sittingOut && !pausedUntil) {
      // Bounded, and this bound is the other important half.
      //
      // Clicking a prompt that comes straight back is the same failure as never
      // clicking it — a loop that sits at the table looking busy while the
      // clock runs. Chips are proven by the time execution reaches here, so
      // this is the client refusing the rejoin rather than a bust, but the
      // answer is the same and it is not to keep clicking.
      sitBackAttempts++;
      if (sitBackAttempts > SIT_BACK_ATTEMPTS) {
        halt(
          'action-failed',
          `The client has put you back in the sit-out ${sitBackAttempts} times, with ` +
            `${table.heroStackBB.toFixed(1)}bb still showing in the seat — stopping rather than clicking at it.`,
        );
        return;
      }
      sitOutsCleared++;
      logger.warn(
        `[autopilot] the client has you sitting out (attempt ${sitBackAttempts} of ${SIT_BACK_ATTEMPTS}) — ` +
          `clicking back in with ${table.heroStackBB.toFixed(1)}bb printed in the seat`,
      );
      note({
        kind: 'read',
        headline: 'Sitting back in',
        detail: ['the client had benched you; the chips in the seat are untouched'],
        tone: 'warn',
      });
      if (await stakeTable.clickSitBack(actionHumanize(cfg.humanize, rng))) {
        table = await stakeTable.read(settings.tableUsername);
        lastTable = table;
      }
      // Either way this pass is over: the client is mid-redraw, and every number
      // below it was read while hero was still off the deal.
      waitingOn = 'Sitting back in.';
      return;
    }
    // Back in the deal — the count is of *consecutive* benchings, so a table
    // that sits you out once an hour never accumulates its way to a halt.
    sitBackAttempts = 0;

    // ── Still the same table? ─────────────────────────────────────────────
    //
    // A table or stake change mid-session used to be absorbed silently — the
    // conversion above just started using the new blinds — and one such switch
    // made 33 of 150 hands unusable: every stack and pot "in BB" changed
    // meaning partway through the file, and nothing marked the seam. A session
    // is a measurement of one table at one stake, so the run ends the moment
    // that stops being true. Starting again on the new table costs one click
    // and buys a clean recording.
    if (sessionTableId && table.tableId && table.tableId !== sessionTableId) {
      halt('table-change', `The table changed mid-session — stopping so the recording stays one table's story. Start again to keep playing.`);
      return;
    }
    // Same gate, and for a sharper reason: a failed blind read presents as
    // chipsPerBB === 1, so this test read it as a stake change from 0.02 to 1
    // and killed the session. Eighteen of the fleet's sessions on 2026-08-15
    // died that way, none of them having changed stake — no session in the whole
    // export ever *started* at 1. A stake nobody could read is not a new stake.
    //
    // The `bigBlind > 0` gate above is necessary but not sufficient: the read
    // can succeed and still be wrong, which is how ten sessions died on
    // "0.02 → 1" long after that gate shipped. A stake change is persistent, so
    // it has to survive several passes before it ends anything.
    const stakeMoved =
      sessionChipsPerBB > 0 &&
      table.bigBlind > 0 &&
      table.chipsPerBB > 0 &&
      Math.abs(table.chipsPerBB - sessionChipsPerBB) > sessionChipsPerBB * 0.005;
    if (!stakeMoved) {
      stakeChangeSeen = 0;
      stakeChangeValue = 0;
    } else {
      const sameAsLast = stakeChangeValue > 0 && Math.abs(table.chipsPerBB - stakeChangeValue) <= stakeChangeValue * 0.005;
      stakeChangeSeen = sameAsLast ? stakeChangeSeen + 1 : 1;
      stakeChangeValue = table.chipsPerBB;
      if (stakeChangeSeen >= STAKE_CHANGE_CONFIRMATIONS) {
        halt(
          'table-change',
          `The stake changed mid-session (${sessionChipsPerBB} → ${table.chipsPerBB} chips per BB) — stopping so every BB in the recording means the same thing.`,
        );
        return;
      }
      // Not confirmed yet, so this pass is not trusted to price anything.
      return;
    }

    // Re-read every pass, but only once the figure has been through the guard
    // above: moving to a different stake mid-session would otherwise keep
    // converting the money at the old table's blinds, while a misparse that
    // reprices before it is confirmed is worth up to 50x on every number the
    // session goes on to record.
    //
    // Gated on the blinds having actually been read, not on chipsPerBB being
    // positive: stakeTable falls back to 1 when it cannot read the big blind,
    // and 1 is a perfectly positive number.
    if (table.bigBlind > 0 && table.chipsPerBB > 0) {
      chipsPerBB = table.chipsPerBB;
      // A session that began before the blinds could be read has no baseline to
      // compare against, which leaves the stake guard above switched off. The
      // first believable read becomes that baseline — the alternative is a run
      // that can never notice a genuine table change.
      if (sessionChipsPerBB <= 0) sessionChipsPerBB = table.chipsPerBB;
    }

    // ── Money that arrived mid-hand ───────────────────────────────────────
    //
    // Ahead of the settle on purpose: a top-up that lands on the settle pass
    // has to move the baseline before the hand is banked against it, or the
    // hand is booked with the deposit inside it and the next hand starts a
    // deposit too high. See `prevPass` for the rule.
    if (prevPass !== null) {
      const now = Date.now();
      if (potCredit > 0 && now - potCreditAt > POT_CREDIT_MS) potCredit = 0;
      const potDrop = Math.max(0, prevPass.potBB - table.potBB);
      if (potDrop > 0) {
        potCredit += potDrop;
        potCreditAt = now;
      }
      // What the other seats gained this pass, off readable stacks only: a seat
      // that could not be read reads zero, and zero-to-real is not a win.
      let othersRise = 0;
      for (const s of table.seats) {
        if (s.hero || s.empty) continue;
        const readable = s.stackBB > 0 || s.betBB > 0;
        const prev = seatLastStack.get(s.index);
        if (readable && prev && prev.name === s.name && s.stackBB - prev.stackBB > 0.5) othersRise += s.stackBB - prev.stackBB;
        if (readable) seatLastStack.set(s.index, { name: s.name, stackBB: s.stackBB });
        else if (prev && prev.name !== s.name) seatLastStack.delete(s.index);
      }
      if (othersRise > 0) potCredit = othersRise >= potCredit * 0.85 ? 0 : potCredit - othersRise;

      const heroRise = lastStackBB - prevPass.stackBB;
      const inHandOrSettling = table.turn !== 'no-hand' || settlePendingAt > 0;
      if (inHandOrSettling && heroRise > REBUY_MIN_BB) {
        // A folded hero cannot be receiving the pot, whatever the credit says.
        const explained = table.heroFolded ? 0 : Math.min(heroRise, potCredit);
        potCredit -= explained;
        const outside = heroRise - explained;
        if (outside > REBUY_MIN_BB) {
          recorder.write('rebuy', {
            addedBB: round2(outside),
            fromBB: round2(lastStackBB - outside),
            toBB: round2(lastStackBB),
            note: settlePendingAt > 0 ? 'top-up while the last hand was settling' : 'top-up during the hand',
          });
          logger.warn(
            `[autopilot] stack rose ${outside.toFixed(1)}bb with no pot to explain it — booked as a top-up, not a result`,
          );
          startStackBB += outside;
          handStartStackBB += outside;
          push();
        }
      }
    } else {
      for (const s of table.seats) {
        if (!s.hero && !s.empty && (s.stackBB > 0 || s.betBB > 0)) seatLastStack.set(s.index, { name: s.name, stackBB: s.stackBB });
      }
    }
    prevPass = { stackBB: lastStackBB, potBB: table.potBB };

    // ── Settle the last hand, once its money has stopped moving ───────────
    //
    // Deliberately ahead of the commitment tracking below: when the next hand
    // is already live, the old hand's books have to close before this pass
    // reads anything against the new hand's baselines. The trigger is either
    // a new hand appearing (the award, if any, has been paid by then) or the
    // grace expiring with the table still empty.
    if (settlePendingAt > 0 && (table.turn !== 'no-hand' || Date.now() - settlePendingAt >= SETTLE_GRACE_MS)) {
      // Hero's blind for the next hand is usually already out of the stack by
      // now — the client posts it during the gap, before the cards — and has
      // to be handed back before the old hand is banked. That is true on the
      // grace path as much as on the deal: the 1.7.0 frames put the post two
      // to four seconds after the sweep and the deal five to ten, so the grace
      // fires with the blind gone and the table still reading `no-hand`.
      settleHand(cfg, blindCarryFrom(table));
      settlePendingAt = 0;
      // Settle first, clear after. The initiative flag used to be cleared
      // before the settle, so every hand event ever recorded said hero was
      // never the aggressor — which zeroed the c-bet and WWSF stats this log
      // exists to measure.
      heroRaisedPreflop = false;
      preflopAggressor = 'none';
      heroBetStreet = '';
      villainBetStreets.clear();
      heroThreeBetPreflop = false;
      positionLock = null;
      // A break only ever starts from an empty table. Resolving on the next
      // hand's first pass still counts the hand toward the cadence, but a
      // pause with cards already dealt would sit on a live decision until the
      // clock folded it.
      if (table.turn === 'no-hand') maybeTakeBreak(cfg);
      else handsUntilBreak -= 1;
      push();
    }

    // The hand's cost so far, off the trusted stack. Taken every pass rather
    // than on hero's actions: an all-in shows up here as the stack hitting
    // zero whether or not the acting click was ours to see.
    if (settlePendingAt === 0 && table.turn !== 'no-hand' && table.heroIndex >= 0) {
      // A top-up made once the next hand is already dealt. The check below this
      // one only looks between hands, so a player who busts and rebuys quickly
      // — before the client deals again — was invisible to it, and their deposit
      // landed inside the new hand's result as a won pot. One 2026-08-15 export
      // carried 100 such hands.
      //
      // Inside a hand the invariant is exact: hero's stack only falls, because
      // chips go to the pot and the pot is not paid until the boundary. The
      // settle above has already closed the previous hand's books and moved
      // handStartStackBB, so a stack now *above* it is money from outside.
      //
      // This leans on the same assumption settleHand already rests on — that a
      // new hand appearing means the previous pot has been paid. If that ever
      // stops being true, a late award books here as a top-up. That is the
      // safer of the two failures and, unlike today's, a visible one: the money
      // lands on the record as a rebuy event instead of disappearing into a
      // hand result as winnings nobody won.
      // Against the baseline *after* the blind, or the blind sitting inside it
      // reads as a top-up that is one blind short of the real one.
      const arrived = lastStackBB - (handStartStackBB - handBlindPostedBB);
      if (arrived > REBUY_MIN_BB) {
        recorder.write('rebuy', {
          addedBB: round2(arrived),
          fromBB: round2(handStartStackBB - handBlindPostedBB),
          toBB: round2(lastStackBB),
          note: 'top-up after the next hand was dealt',
        });
        logger.warn(
          `[autopilot] stack rose ${arrived.toFixed(1)}bb during a live hand — ` +
            'booked as a top-up, not a result',
        );
        startStackBB += arrived;
        // The blind stays out of the new baseline, so this hand still pays it.
        handStartStackBB = lastStackBB + handBlindPostedBB;
        push();
      }
      handCommittedBB = Math.max(handCommittedBB, handStartStackBB - lastStackBB);
    }

    // ── Blocked players ────────────────────────────────────────────────────
    //
    // Checked every pass rather than only on hero's turn, so the loop leaves the
    // moment a blocked opponent is dealt in — before it acts, not after. Only
    // the other seats are examined, so blocking your own table name never stops
    // your own run.
    const blocked = matchBlockedOpponent(table.seats, cfg.blockedPlayers);
    if (blocked) {
      halt('blocked-player', blocked.message);
      return;
    }

    // ── Licence, mid-run ──────────────────────────────────────────────────
    //
    // Deliberately the OFFLINE check, not the server one. A run that has
    // started should not be yanked off a table because the network hiccuped —
    // that would cost the user a seat and possibly a hand. This only notices
    // the two things that genuinely mean "stop": the token expiring, and the
    // heartbeat having cleared it after a 403 (revoked key, or the seat
    // released from another machine).
    //
    // Throttled because it reads a file and verifies a signature, and the loop
    // runs several times a second. A revocation landing up to five minutes late
    // is fine — the heartbeat interval is already thirty.
    if (Date.now() - lastLicenceCheck > LICENCE_RECHECK_MS) {
      lastLicenceCheck = Date.now();
      if (!(await license.isLicensed())) {
        halt('error', 'Licence is no longer valid — stopping. Re-activate it in Settings.');
        return;
      }
    }

    // ── Session limits ────────────────────────────────────────────────────
    //
    // The live settings, once an edit has sat still. The page writes every
    // keystroke and this loop reads them every pass, so a stop-loss retyped
    // from 100 to 400 passes through 4 and 40 on the way — and on 2026-09-13
    // one such value ended a session three hands in with "at the 1bb
    // stop-loss" while its own start record said 100. A change that is left
    // in place for a few seconds is the setting; one that is not never was.
    const live = { stopLossBB: cfg.stopLossBB, stopWinBB: cfg.stopWinBB, maxHands: cfg.maxHands, maxMinutes: cfg.maxMinutes };
    if (!limitSettle) limitSettle = startLimits(live, Date.now());
    const settled = settleLimits(limitSettle, live, Date.now());
    const limits = settled.limits;
    if (settled.changed) {
      shapedMaxHands = shapeLimit(limits.maxHands, cfg.humanize, rng);
      shapedMaxMinutes = shapeLimit(limits.maxMinutes, cfg.humanize, rng);
      logger.warn(
        `[autopilot] limits changed mid-run — stop-loss ${limits.stopLossBB}bb, stop-win ${limits.stopWinBB}bb, ` +
          `max ${shapedMaxHands} hands / ${shapedMaxMinutes} min (shaped from ${limits.maxHands} / ${limits.maxMinutes})`,
      );
      recorder.write('limits', { ...limits, shapedMaxHands, shapedMaxMinutes });
    }
    const net = lastStackBB - startStackBB;
    if (limits.stopLossBB > 0 && net <= -limits.stopLossBB) {
      halt('stop-loss', `Down ${Math.abs(net).toFixed(1)}bb, at the ${limits.stopLossBB}bb stop-loss.`);
      return;
    }
    if (limits.stopWinBB > 0 && net >= limits.stopWinBB) {
      halt('stop-win', `Up ${net.toFixed(1)}bb, at the ${limits.stopWinBB}bb stop-win.`);
      return;
    }
    // Against the shaped limits, not the configured ones — a session that stops
    // at exactly the round number every time is a signature in its own right.
    // Shaping only ever trims, so this can never overrun what was asked for.
    if (shapedMaxHands > 0 && handsPlayed >= shapedMaxHands) {
      halt('hand-limit', `Played ${handsPlayed} hands, at this session's ${shapedMaxHands}-hand limit.`);
      return;
    }
    if (shapedMaxMinutes > 0 && Date.now() - startedAt >= shapedMaxMinutes * 60_000) {
      halt('time-limit', `Ran for ${shapedMaxMinutes} minutes, at this session's limit.`);
      return;
    }

    // A break that has run its course. Cleared here rather than where it is
    // consulted, so the state the UI polls stops saying "on a break" the moment
    // it is over instead of at the next turn.
    if (pausedUntil && pausedUntil <= Date.now()) {
      pausedUntil = 0;
      logger.warn('[autopilot] back from the break');
      push();
    }

    // ── Clear the fold confirmation ───────────────────────────────────────
    //
    // The client asks before a fold it thinks you will regret, and while it is
    // asking it covers the action bar — so this has to be answered before
    // anything else, or the loop sits looking at buttons it cannot press.
    //
    // When it says a check is available, take it. That is not a preference: a
    // free check keeps every hand's equity and costs nothing, so folding
    // instead can only lose. The solver no longer produces those folds, which
    // makes this the second line of defence rather than the first — but it is
    // also the client telling us plainly that a spot was got wrong, so it says
    // so in the log.
    if (table.confirmFold) {
      const check = table.confirmFold.canCheck;
      if (check) {
        logger.warn('[autopilot] the client offered a free check on a fold — taking the check');
      }
      await new Promise((r) => setTimeout(r, Math.round(250 + rng() * 700)));
      if (!running) return;
      const answer = await stakeTable.act({
        action: check ? 'CONFIRM-CHECK' : 'CONFIRM-FOLD',
        preset: null,
        amount: null,
        dryRun: false,
        human: actionHumanize(cfg.humanize, rng),
      });
      // The signature is already recorded from the click that opened this
      // dialog, so the spot will not be acted on twice either way.
      if (answer.ok) {
        lastAction = `${check ? 'CHECK' : 'FOLD'} — confirmed`;
        note({
          kind: 'act',
          headline: check ? 'Took the free check the client offered' : 'Confirmed the fold',
          tone: check ? 'warn' : 'neutral',
          detail: check ? ['the client asked, which means a fold here would have been for nothing'] : undefined,
        });
      } else {
        logger.warn(`[autopilot] could not answer the fold confirmation — ${answer.message}`);
      }
      waitingOn = 'Answering the fold confirmation.';
      push();
      return;
    }

    // ── Answer the deal prompt ────────────────────────────────────────────
    //
    // First, because it is a modal sitting over the table: nothing else can be
    // acted on until it is gone, and it closes itself after about five seconds.
    //
    // The think model does not apply here and must not. A tank draws up to
    // twelve seconds, which would miss the window every time — and unlike a
    // fold left to the clock, letting this one lapse is not the same as
    // answering it. So the pause is its own small bounded one: long enough not
    // to be instant, far short of the timer.
    // The prompt is gone, so whatever was decided about the last one is spent.
    if (!table.dealOptions) dealPromptLeft = false;

    if (table.dealOptions && cfg.dealOption !== 'leave' && !dealPromptLeft) {
      // `mixed` draws the answer rather than repeating one. Mostly take the
      // extra run — the variance really is worth having if the rest of this is
      // working — sometimes decline, and once in a while do what most of the
      // table does with a five-second prompt, which is miss it.
      const roll = cfg.dealOption === 'mixed' ? rng() : -1;
      if (roll >= 0.95) {
        dealPromptLeft = true;
        recorder.write('deal-option', { answered: 'left-to-the-clock', mode: cfg.dealOption });
        logger.warn('[autopilot] deal option: leaving this one to the clock');
        note({
          kind: 'wait',
          headline: 'Left the deal prompt alone',
          detail: ['answering every one of these the same way is a tell, and the choice is EV-neutral'],
          tone: 'neutral',
        });
        waitingOn = 'Letting the deal prompt expire.';
        push();
        return;
      }
      const accept = cfg.dealOption === 'mixed' ? roll < 0.8 : cfg.dealOption === 'accept';
      const label = accept ? table.dealOptions.accept : table.dealOptions.decline;
      if (label) {
        // A wider spread than the old flat 300–1400ms, still comfortably inside
        // the prompt's own five-second clock.
        await new Promise((r) => setTimeout(r, Math.round(400 + rng() * 2600)));
        if (!running) return;
        const answer = await stakeTable.act({
          action: accept ? 'DEAL-ACCEPT' : 'DEAL-DECLINE',
          preset: null,
          amount: null,
          dryRun: false,
          human: actionHumanize(cfg.humanize, rng),
        });
        if (answer.ok) {
          dealPromptsAnswered++;
          recorder.write('deal-option', { answered: accept ? 'accept' : 'decline', label, mode: cfg.dealOption });
          note({
            kind: 'act',
            headline: accept ? 'Running it twice' : 'Declined the extra run',
            detail: ['equity is unchanged either way — this only moves variance'],
            tone: 'neutral',
          });
          lastAction = `Deal option — ${answer.clicked.join(' → ')}`;
          logger.warn(`[autopilot] deal option: ${accept ? 'running it again' : 'declined'} (${label})`);
        } else {
          // Not a halt. The prompt answers itself when the clock runs out, the
          // hand plays on either way, and stopping a session over a variance
          // preference would be the wrong trade.
          logger.warn(`[autopilot] could not answer the deal prompt — ${answer.message}`);
        }
        waitingOn = 'Answering the deal option.';
        push();
        return;
      }
    }

    // ── Turn the cards over ───────────────────────────────────────────────
    //
    // Before the turn check, and deliberately so. This client deals face down
    // behind its own Open prompt, and a person clicks that the moment the hand
    // arrives rather than waiting for the action to reach them. Gating it on
    // "is it our turn" meant the prompt was never reached until the action
    // arrived, and by then the loop bailed out on the face-down cards — so it
    // sat there, running, doing nothing, waiting for cards that were never
    // going to turn over on their own.
    // `cardsFaceDown` counts card-back elements *inside hero's seat*, and this
    // client does not put them there — hero's own cards live in a separate
    // widget at the bottom of the table with the Open prompt beside it. So the
    // seat can look perfectly fine while the hand is still shut, and gating the
    // click on that flag meant it was never even attempted.
    //
    // The honest test is simply "a hand is live and I cannot read my two
    // cards". That holds wherever the client chooses to draw them.
    // Either signal is enough: the prompt is on screen, or the cards cannot be
    // read. Neither one alone has proved reliable on this client.
    // A screen-read site has no Open prompt unless one was read on it: an
    // unnamed card there is a card to name, and asking for the prompt anyway
    // journalled a refused "OPEN" press every few seconds (247freepoker, live
    // 2026-12-02).
    const mayOpen = table.openButton !== null || (!heroCardsReadable(table) && !stakeTable.viaScreen());
    if (mayOpen && settings.autoOpenCards) {
      if (await stakeTable.clickOpen(actionHumanize(cfg.humanize, rng))) {
        table = await stakeTable.read(settings.tableUsername);
      }
    }

    // The two hole cards turn over a beat apart, so a read can genuinely catch
    // one face up and one still a card back. That is a timing artefact, not a
    // failure — waiting out the animation costs a few hundred milliseconds.
    // Bounded, because a card that never turns is a different problem.
    for (let attempt = 0; attempt < 2 && !heroCardsReadable(table); attempt++) {
      await new Promise((r) => setTimeout(r, 350));
      table = await stakeTable.read(settings.tableUsername);
    }

    // ── Is there anybody to play? ─────────────────────────────────────────
    //
    // The page reader only: a screen-read site that cannot read its opponents'
    // names would look empty while a full ring played on.
    let aloneNotice: string | null = null;
    if (!stakeTable.viaScreen()) {
      const alone = aloneWatch.observe(othersSeated(table.seats), Date.now());
      if (alone.halt) {
        halt(
          'table-empty',
          `Nobody else has sat at this table for ${Math.round(ALONE_HALT_MS / 60000)} minutes, so there is no game to wait for — stopping. Nothing was lost; start again at a table with players.`,
        );
        return;
      }
      // Said, not acted on: the rest of this pass — the hand that just ended
      // being counted and settled, money moving between hands — still runs.
      if (alone.aloneMs >= ALONE_NOTICE_MS) {
        const left = Math.max(1, Math.ceil((ALONE_HALT_MS - alone.aloneMs) / 60000));
        aloneNotice = `Alone at the table — waiting for players (stops in about ${left} min).`;
      }
    }

    // ── Is there anything to do? ──────────────────────────────────────────
    if (table.turn !== 'ours') {
      waitingOn = aloneNotice ?? (heroCardsReadable(table) ? 'Waiting for your turn.' : 'Turning your cards over.');
      // A hand ending is the only reliable place to count one. Counted here,
      // but NOT settled here: the client pays the pot a read or two after the
      // table first shows `no-hand`, so the books stay open under a grace
      // window (resolved at the top of the pass) until the award has landed.
      // Settling on this line booked winning hands at their pre-award stacks
      // and handed the wins to the rebuy detector as "deposits".
      if (table.turn === 'no-hand' && actedSignature) {
        handsPlayed++;
        actedSignature = '';
        settlePendingAt = Date.now();
        push();
      }

      // ── Money that moved outside a hand ────────────────────────────────
      //
      // A top-up between hands lands on the stack with no pot to explain it,
      // and unbooked it poisons two numbers at once: the next hand's result
      // (its baseline is stale by the top-up) and the session net (a rebuy
      // counted as winnings) — 383 old hands were unusable for exactly this.
      // So it is booked as its own event, and both baselines move with it:
      // hand results and netBB keep meaning "poker", and the rebuy is on the
      // record instead of inside a result. A drop is booked the same way —
      // rare, and worth a loud line when it happens, because a decrease is the
      // one direction the stack guard believes without a second look.
      // Never while a settle is held open — the whole point of the hold is
      // that money arriving right after a hand is the hand's, not a deposit.
      if (table.turn === 'no-hand' && !actedSignature && settlePendingAt === 0 && table.heroIndex >= 0) {
        const moved = lastStackBB - (handStartStackBB - handBlindPostedBB);
        if (Math.abs(moved) > REBUY_MIN_BB) {
          recorder.write('rebuy', {
            addedBB: round2(moved),
            fromBB: round2(handStartStackBB - handBlindPostedBB),
            toBB: round2(lastStackBB),
            note:
              moved > 0
                ? 'top-up between hands'
                : 'stack fell between hands with no pot to lose — a rejoin at a smaller stack, or a misread that persisted',
          });
          logger.warn(
            `[autopilot] stack moved ${moved > 0 ? '+' : ''}${moved.toFixed(1)}bb between hands — ` +
              'booked as a rebuy/adjustment, not a result',
          );
          startStackBB += moved;
          handStartStackBB = lastStackBB + handBlindPostedBB;
          push();
        }
      }

      // Some casual clients stop after every hand until somebody clicks
      // ("Press anywhere to continue" on 247freepoker): nothing else would ever
      // deal the next hand. Looked for only once the bar has been gone a while,
      // and not often — it is a window read by Windows OCR.
      if (stakeTable.viaScreen() && !pausedUntil) {
        const now = Date.now();
        if (table.buttons.length) screenBarGoneSince = 0;
        else if (!screenBarGoneSince) screenBarGoneSince = now;
        else if (now - screenBarGoneSince >= CONTINUE_AFTER_MS && now - lastContinueLook >= CONTINUE_EVERY_MS) {
          lastContinueLook = now;
          try {
            const clicked = await stakeTable.screenContinue();
            if (clicked) {
              logger.info(`[autopilot] screen: clicked "${clicked}" to deal the next hand`);
              recorder.write('observation', { what: 'continue-click', text: clicked });
              screenBarGoneSince = 0;
            }
          } catch (err) {
            logger.warn(`[autopilot] screen: could not click the continue prompt — ${(err as Error).message}`);
          }
        }
      }

      // Nothing to decide, so this is where a cursor exists. Not during a
      // break — somebody who has got up from the desk is not moving the mouse.
      if (!pausedUntil) {
        const drift = idleProfile(cfg.humanize, rng);
        if (drift) await stakeTable.idle(drift);
      }
      return;
    }

    // Sitting out. The session limits above still run every pass, so a break
    // never outlives a stop-loss — it only skips the acting.
    if (pausedUntil) {
      waitingOn = 'On a break.';
      return;
    }

    // It is our turn and the cards are still not readable. A few passes of this
    // is the reveal animation; a lot of it is a prompt nobody is going to click,
    // and spinning silently on that is exactly how this looked like it had
    // simply stopped working.
    // A card the screen reader has not been taught reads as unknown, not as a
    // card back; that goes to the pass-the-turn path below, not to this one.
    if (!heroCardsReadable(table) && !(stakeTable.viaScreen() && table.unknownCards > 0)) {
      faceDownPasses++;
      waitingOn = 'Your cards are still face down.';
      if (faceDownPasses >= 5) {
        halt(
          'bad-read',
          settings.autoOpenCards
            ? 'Your cards are still face down after several attempts at the client\'s Open prompt. ' +
                `Buttons seen: ${table.buttons.join(', ') || 'none'}.`
            : 'Your cards are face down and "Open cards automatically" is off in Settings — ' +
                'the loop cannot read a hand it is not allowed to reveal.',
        );
      }
      return;
    }
    faceDownPasses = 0;

    // It is our turn, but the read found no action bar.
    //
    // `turn` is 'ours' when the client marks hero's seat active *or* when
    // buttons were read — so this state is reachable, and it used to walk
    // straight into solving a spot and then failing at the click with "could
    // not find an enabled Fold button", which describes the symptom and hides
    // the cause. There is nothing to click. Say that instead.
    if (table.buttons.length === 0) {
      noButtonPasses++;
      waitingOn = 'Your seat is active but no action buttons could be read.';
      if (noButtonPasses >= 4) {
        halt(
          'bad-read',
          'Your seat reads as active but no action buttons could be found on the page. ' +
            'The action bar may be inside a shadow root, a portal, or a different frame from the one connected. ' +
            `${table.warnings.join(' ')}`,
        );
      }
      return;
    }
    noButtonPasses = 0;

    // A new screen-read site whose turn cannot be told yet: watching, not
    // pressing. The reader learns the rule by itself the first time it sees the
    // buttons arrive after the others have acted (turnLearn.ts); until then a
    // press would be refused, and refused presses end the run.
    if (stakeTable.viaScreen() && !stakeTable.screenCanPress()) {
      waitingOn =
        "Learning this site: play this turn yourself. Once the app has seen the buttons appear for your turn after the others act, it starts pressing them.";
      return;
    }

    // ── Refuse anything doubtful ──────────────────────────────────────────
    // On a screen-read site a doubtful read looks again for a moment, then
    // passes the turn as cheaply as the bar allows (see screenDoubtPasses).
    // Returns true when it has dealt with this pass.
    const screenDoubt = async (why: string, isCard: boolean): Promise<boolean> => {
      if (!stakeTable.viaScreen()) return false;
      if (screenDoubtPasses++ === 0) screenDoubtSince = Date.now();
      const waitMs = isCard ? SCREEN_DOUBT_MS_CARD : SCREEN_DOUBT_MS_OTHER;
      if (screenDoubtPasses < SCREEN_DOUBT_PASSES || Date.now() - screenDoubtSince < waitMs) {
        waitingOn = `Looking again: ${why}`;
        return true;
      }
      screenDoubtPasses = 0;
      if (++screenSafePasses > SCREEN_SAFE_PASS_LIMIT) {
        halt('bad-read', `Passed ${SCREEN_SAFE_PASS_LIMIT} turns in a row without being able to play them. Last reason: ${why}`);
        return true;
      }
      const canCheck = table.buttons.some((b) => CHECK_RE.test(b) || CALL_ZERO_RE.test(b));
      const answer = await stakeTable.act({
        action: canCheck ? 'CHECK' : 'FOLD',
        preset: null,
        amount: null,
        dryRun: false,
        human: actionHumanize(cfg.humanize, rng),
      });
      logger.warn(`[autopilot] screen: ${canCheck ? 'checked' : 'folded'} a turn it could not play (${why}) — ${answer.ok ? 'done' : answer.message}`);
      lastAction = `${canCheck ? 'CHECK' : 'FOLD'} — could not play this turn`;
      note({
        kind: 'skip',
        headline: canCheck ? 'Checked a turn it could not read' : 'Folded a turn it could not read',
        detail: [why, `${screenSafePasses} of ${SCREEN_SAFE_PASS_LIMIT} in a row before stopping`],
        tone: 'warn',
      });
      recorder.write('observation', { what: 'screen-safe-pass', action: canCheck ? 'CHECK' : 'FOLD', why, ok: answer.ok, message: answer.message });
      stakeTable.screenJournal(
        'safe-pass',
        { action: canCheck ? 'CHECK' : 'FOLD', why, ok: answer.ok, message: answer.message, inARow: screenSafePasses, limit: SCREEN_SAFE_PASS_LIMIT },
        true,
      );
      push();
      return true;
    };

    if (table.unknownCards > 0 || table.blocking) {
      const why =
        table.unknownCards > 0
          ? `${table.unknownCards} card(s) on screen have not been named yet — name them on the Any Site page`
          : (table.blocking as string);
      if (await screenDoubt(why, table.unknownCards > 0)) return;
    }
    if (table.unknownCards > 0) {
      halt('unknown-card', `${table.unknownCards} card face(s) not in the card book. Teach them on the Cards page.`);
      return;
    }
    if (table.blocking) {
      halt('bad-read', table.blocking);
      return;
    }

    const hero = table.seats.find((s) => s.hero);
    if (!hero || hero.cards.length !== 2) {
      if (await screenDoubt('could not read both of your hole cards', true)) return;
      halt('bad-read', 'Could not read both of your hole cards.');
      return;
    }
    if (table.potBB <= 0) {
      if (await screenDoubt('the pot reads as zero', false)) return;
      halt('bad-read', 'The pot reads as zero, so pot odds would be meaningless.');
      return;
    }
    if (!table.heroPosition) {
      // Not "the button was not found" — it usually was. The button being on a
      // seat the read did not count as in the hand produced that message while
      // the warnings said the opposite in the same breath, which is a worse
      // place to start than no message at all.
      const seated = table.seats.filter((s) => !s.empty).length;
      // Through the screen the button may simply not have been found yet: the
      // reader keeps searching for it (vision maybeFindDealer).
      if (await screenDoubt('the dealer button has not been found yet, so your position is unknown', false)) return;
      halt(
        'bad-read',
        `Could not work out your position. ${table.dealtIn} of ${seated} seat(s) read as being in the hand. ` +
          `${table.warnings.join(' ')}`,
      );
      return;
    }

    screenDoubtPasses = 0;
    screenSafePasses = 0;

    // The same card in two places is a misread, and it is the quietest failure
    // this pipeline has: the equity simulator will not deal from a deck missing
    // a card, so it returns zero — which is not an error to anything
    // downstream. It is a hand that never wins, so every price fails and the
    // answer is always fold. Unattended, that folds every hand for as long as
    // the misread lasts, and the log would show nothing but ordinary folds.
    const dealt = parseCards([...hero.cards, ...table.board].join(' '));
    if (!isValidCardSet(dealt)) {
      halt(
        'bad-read',
        `The read has the same card twice — ${hero.cards.join(' ')} with ${table.board.join(' ') || 'no board'}. ` +
          'Nothing can be solved from that, and guessing would fold every hand. Check the card book on the Cards page.',
      );
      return;
    }

    // One turn, one action. Without this a slow client would be acted on twice
    // while the first click was still animating.
    const signature = [hero.cards.join(''), table.board.join(''), table.potBB.toFixed(2), table.toCallBB.toFixed(2)].join('|');
    if (signature === actedSignature) {
      waitingOn = 'Already acted on this spot — waiting for the table to move on.';
      return;
    }
    waitingOn = '';

    // `handStartStackBB` is NOT captured here any more. It is the previous hand's
    // settled stack (set in `settleHand`), so consecutive results telescope: a
    // hand's result is the change from where the last one ended, and the sum of
    // per-hand results equals the session net exactly. Capturing a fresh read at
    // the first decision instead measured from *after* hero had posted a blind,
    // so a fold-in-the-blinds scored as break-even and the two accounting paths
    // drifted apart by the blinds every orbit.

    // ── Solve ─────────────────────────────────────────────────────────────
    const spot = buildSpot(table, settings, hero.cards);
    // Seeing a raise is the only moment the raiser is knowable, so it is
    // remembered here rather than inferred later from "is there a bet now".
    // Hero re-taking the initiative overwrites it below, after acting.
    if (spot.facingPreflopRaise) preflopAggressor = 'villain';
    const decision = decide(spot);

    // The spot and the answer, before anything downstream gets to change it.
    // Recorded whether or not the action is ultimately taken — a decision that
    // was mixed away, priced out or refused is exactly the one worth reading
    // back later, and it is the one that leaves no trace anywhere else.
    recorder.write('decision', {
      street: decision.street,
      hero: hero.cards,
      board: table.board,
      // `spot.position`, not `table.heroPosition`: the raw read is what
      // `resolvePosition` exists to correct, and recording the uncorrected one
      // meant every export disagreed with the engine that produced it. Measured
      // on AnteUp7899's 2026-09-14 export, 49 of 180 preflop decisions (27%)
      // were logged under the wrong seat — the big blind written down as the
      // small blind, the small blind as the button — because the ring shrinks
      // as players fold and the seat map is recomputed from what is left.
      // The engine played them right; only the record was wrong, which is
      // worse than it sounds: `scripts/replay-sessions.mjs` feeds this field
      // straight back into `decide()`, so every replay-based verdict was
      // re-solving a quarter of its corpus from a seat the bot never sat in,
      // and per-position winrates were a mixture on top of the blind-carry one.
      position: spot.position,
      seats: spot.seats,
      villains: spot.villains,
      potBB: round2(spot.potBB),
      toCallBB: round2(spot.toCallBB),
      stackBB: round2(spot.heroStackBB),
      effectiveBB: round2(spot.effectiveStackBB),
      spr: Number.isFinite(decision.spr) ? round2(decision.spr) : null,
      // The four the replay harness had to infer or default.
      //
      // scripts/replay-sessions.mjs puts recorded decisions back through the
      // engine to see what a strategy change would have done differently. It
      // could not do that exactly, because these were never written down — so
      // preflop replays guessed at whether hero was facing a raise, and every
      // replay assumed a perfect read. Cheap to record, and the difference
      // between "roughly what would have happened" and "exactly".
      villainWasAggressor: spot.villainWasAggressor,
      villainCalledPreflop: spot.villainCalledPreflop,
      facingPreflopRaise: spot.facingPreflopRaise,
      readConfidence: round3(spot.readConfidence),
      // Screen reads only: how the bets were found (stack changes since the
      // street began: quiet / carried / blinds / street) and what started the
      // hand. A wrong price is otherwise invisible in the record — hero's
      // small blind missing from 247's ledger was traced by hand (2026-12-02).
      screenLedger: stakeTable.screenLedger(),
      // What the hand had already cost when this decision was made. The
      // commitment gate keys on it, so a replay without it replays a
      // different gate.
      committedBB: round2(spot.committedBB ?? 0),
      // The table-history inputs above, so the explanation and the number can
      // be checked against the same state they came from: the depth the
      // stack-off band was tiered on, how many raises the pot had seen, how
      // many opponents had bet or raised this street, whether the opponent
      // being faced had acted. Null when the history did not know.
      startEffBB: spot.startEffectiveBB ?? null,
      preflopRaises: spot.preflopRaises ?? null,
      streetRaises: spot.streetRaises ?? null,
      villainActed: spot.villainActedThisStreet ?? null,
      action: decision.action,
      sizeBB: decision.sizeBB,
      equity: round3(decision.equity),
      requiredEquity: round3(decision.requiredEquity),
      ev: decision.ev,
      // Which hand this decision belongs to. The `hand` event for the same
      // hand carries `n: handsPlayed + 1` relative to now — the counter
      // increments on the boundary this decision precedes — so decisions,
      // actions and results finally join on a key instead of on seq-window
      // guesswork, which is how the swarm's own bucket analysis went wrong.
      handId: handsPlayed + 1,
      // The engine's road not taken, with the EV it priced each option at.
      // Computed since the first release and discarded at this line ever
      // since: every leak hunt has replayed whole sessions through a rebuilt
      // engine to recover numbers that were in this variable at the time.
      alternatives: decision.alternatives.map((a) => ({
        action: a.action,
        sizeBB: round2(a.sizeBB),
        ev: round2(a.ev),
        ...(a.note ? { note: a.note } : {}),
      })),
      // The response-model internals behind an aggressive line: modelled fold
      // equity and hero's equity against the continuing slice. Null on calls
      // and checks (equity above is the model there) and preflop (the chart
      // is). betToPot/barrels are the keys the calldown forensics need.
      model: decision.model
        ? { foldEquity: round3(decision.model.foldEquity), eqCalled: round3(decision.model.eqCalled) }
        : null,
      betToPot: round3(decision.betToPot),
      barrels: decision.barrels,
      confidence: round3(decision.confidence),
      handLabel: decision.handLabel,
      villainRange: decision.villainRangeLabel,
      villainRangePct: round3(decision.villainRangePercent),
      chartWeight: round3(decision.chartWeight),
      heroWasAggressor: spot.heroWasAggressor ?? null,
      facingThreeBet: spot.facingThreeBet,
      villainPosition: spot.villainPosition,
      villainAggression: spot.villainAggression,
      reasons: decision.reasons,
      solveMs: decision.ms,
      // Who else was in it, and what is known about them. This is the join
      // between "what did it do" and "who was it doing it against", and
      // without it on the same line the two can only be correlated by
      // timestamp afterwards.
      // Rates and their denominators together, never a rate alone. A "0%
      // fold-to-three-bet" off one observation and one off forty are the same
      // number on the line and completely different facts, and the version of
      // this that logged only the percentage could not tell them apart after
      // the fact.
      opponents: opponents.atTable(table).map((o) => ({
        name: o.name,
        hands: o.hands,
        vpip: o.vpip === null ? null : round3(o.vpip),
        pfr: o.pfr === null ? null : round3(o.pfr),
        threeBet: o.threeBetPct === null ? null : round3(o.threeBetPct),
        foldTo3Bet: o.foldToThreeBetPct === null ? null : round3(o.foldToThreeBetPct),
        faced3Bet: o.facedThreeBetHands,
        cbet: o.cbetPct === null ? null : round3(o.cbetPct),
        cbetChances: o.cbetChanceHands,
        foldToCbet: o.foldToCbetPct === null ? null : round3(o.foldToCbetPct),
        facedCbet: o.facedCbetHands,
        aggFlop: o.flopAggHands,
        aggTurn: o.turnAggHands,
        aggRiver: o.riverAggHands,
        sawFlop: o.sawFlopHands,
        reachedRiver: o.reachedRiverHands,
        showdowns: o.showdowns,
        maxBetBB: round2(o.maxBetBB),
        label: o.label,
      })),
    });

    // Mixing sits between the solve and every gate below it, deliberately. The
    // confidence floor, the all-in guard and the sizing mapper all have to see
    // the line that is actually going to be played, not the one that was
    // replaced — otherwise a mix into a shove would walk straight past the
    // guard that exists to stop exactly that.
    // The spot, once, as it arrives. Not on every pass — most passes are the
    // same spot seen again, and a console that repeats itself once a second is
    // one nobody reads.
    note({
      kind: 'read',
      headline: `${decision.street} — ${hero.cards.join(' ')}${table.board.length ? ` on ${table.board.join(' ')}` : ''}`,
      detail: [
        `${table.heroPosition}, pot ${table.potBB.toFixed(1)}bb, ${table.toCallBB > 0 ? `${table.toCallBB.toFixed(2)}bb to call` : 'no bet to you'}`,
        `${table.dealtIn}-handed, ${spot.effectiveStackBB.toFixed(0)}bb effective`,
      ],
      street: decision.street,
      heroCards: hero.cards,
      board: table.board,
      potBB: table.potBB,
      toCallBB: table.toCallBB,
      tone: 'neutral',
    });

    const mix = pickMixed(
      {
        action: decision.action,
        sizeBB: decision.sizeBB,
        ev: decision.ev,
        street: decision.street,
        potBB: spot.potBB,
        chartWeight: decision.chartWeight,
        alternatives: decision.alternatives,
      },
      cfg.mix,
      rng,
    );
    // ── What is actually on offer ─────────────────────────────────────────
    const offered = availableAction(mix.action, decision, table);
    if (offered.note) {
      logger.warn(`[autopilot] ${offered.note}`);
      note({ kind: 'skip', headline: 'That line is not available here', detail: [offered.note], tone: 'warn' });
    }
    let action = offered.action;
    // -1 is the helper's "nothing changed" marker, so an untouched decision
    // keeps the solver's own size rather than being re-derived from the price.
    const plannedSizeBB = offered.sizeBB < 0 ? mix.sizeBB : offered.sizeBB;
    // Priced against the buttons the client is actually showing. The built-in
    // list is only a fallback for a read that came back with none — matching a
    // label the page does not render resolves a preset that cannot be clicked,
    // which is why folds and calls worked while every raise failed.
    const onScreen = presetsFromLabels(table.presets);
    let sizing = describeSizing(
      action,
      plannedSizeBB,
      spot.potBB,
      decision.street,
      spot.effectiveStackBB,
      onScreen ?? undefined,
      table.toCallBB,
    );

    // ── Can the size actually be dialled in? ──────────────────────────────
    //
    // Having a Raise button is not the same as being able to size a raise. Once
    // the stack is short enough that the only legal raise is the whole of it,
    // this client draws no preset row and no amount box at all: the bar becomes
    // Fold, Call and a single All-In carrying its price.
    //
    // Nothing above notices. `availableAction` sees the All-In and reports a
    // raise as on offer, which it is; the read then comes back with an empty
    // preset list, so the sizing mapper falls back to the labels this client is
    // *expected* to render and cheerfully answers "click 2.5BB, then Raise" for
    // a button that was never drawn. Every shove-or-fold spot died there —
    // "the click did not land" — while folds and calls carried on working.
    //
    // So the question gets asked directly, before anything is planned: is there
    // a preset on screen to press, or a box to type in? If neither, the raise
    // the solver asked for cannot be made at that size, and there are exactly
    // two honest answers — press the All-In if the size it wanted *was* the
    // stack, or drop to the passive line. Never a shove nobody asked for.
    let oneClickShove = false;
    let confirmStep = false;
    if (action === 'BET' || action === 'RAISE' || action === 'ALL-IN') {
      // A preset picked out of the fallback list is a label the page never
      // rendered, so `onScreen` being null disqualifies it however good the fit.
      const sizeable = (sizing.preset !== null && onScreen !== null) || table.hasBetInput;
      // A screen-read client whose Raise opens a panel (slider and confirm):
      // nothing on the bar sizes the raise, but pressing Raise and then the
      // panel's confirm makes one at the client's minimum. Taken only when that
      // minimum is close to what the solver chose (an open to 2.5bb against a
      // 2bb minimum); a 3-bet or a pot-sized bet made at the minimum is another
      // bet altogether, and goes to the passive line below instead.
      const minTo = screenMinRaiseToBB(action, table);
      if (
        !sizeable &&
        stakeTable.viaScreen() &&
        action !== 'ALL-IN' &&
        minTo !== null &&
        table.buttons.some((b) => RAISE_RE.test(b)) &&
        plannedSizeBB >= minTo * 0.75 &&
        plannedSizeBB <= minTo * SCREEN_MIN_RAISE_STRETCH &&
        minTo < hero.stackBB * 0.5
      ) {
        confirmStep = true;
        sizing = {
          instruction: `Press ${action === 'BET' ? 'Bet' : 'Raise'}, then the confirm on its panel — the client's minimum, ${minTo.toFixed(1)}bb.`,
          preset: null,
          drift: Number(((minTo - plannedSizeBB) / plannedSizeBB).toFixed(3)),
          exactBB: Number(minTo.toFixed(2)),
        };
        logger.info(
          `[autopilot] screen: no way to size on the bar — making the ${action.toLowerCase()} at the client's minimum (${minTo.toFixed(1)}bb, wanted ${plannedSizeBB.toFixed(1)}bb)`,
        );
      } else if (!sizeable) {
        // The bar's own All-In is the one with a price on it. A bare "All-In"
        // among the presets is a slider control that sets the amount to maximum
        // and still wants a confirm behind it, so it is not this — and with one
        // on screen the two cannot be told apart by label alone, which is
        // exactly the confusion that would leave a size dialled in and nothing
        // pressed behind it. This client shows either the whole preset row or
        // none of it, so requiring none is free here and safe everywhere.
        const shoveOnBar =
          table.buttons.some((b) => ALL_IN_RE.test(b)) && !(onScreen ?? []).some((p) => p.allIn);
        // What a shove would actually cost, as a raise-to: everything that can
        // still be won or lost against the shortest opponent, plus whatever is
        // already in front of hero this street.
        const shoveToBB = spot.effectiveStackBB + hero.betBB;
        // Two ways a shove can honestly stand in for the raise that was chosen:
        // the size already reaches the stack, or the stack is shallow enough
        // that the extra is under a blind. Anything deeper and this is a read
        // that missed the sizing controls rather than a table without any — and
        // an All-In pressed there commits a stack nobody chose, which is the one
        // mistake this file exists to never make. Folding a spot that wanted a
        // raise costs a pot; shoving one that did not costs the session.
        // Against the chips behind as well as the shove-to figure: the engine's
        // size is chips-behind once it is capped at the stack, so a shove chosen
        // after a 3-bet (19bb in front, 99 behind) arrived here as 99 against a
        // shove-to of 118 and failed the raise-to test alone.
        const standsIn = shoveStandsIn(plannedSizeBB, shoveToBB, hero.stackBB);

        if (shoveOnBar && shoveToBB > 0 && standsIn) {
          // The client is right: at this depth the raise the solver chose *is*
          // the stack. One press and the action is complete.
          oneClickShove = true;
          action = 'ALL-IN';
          sizing = {
            instruction: 'Click All-In — the client is offering no other raise size.',
            preset: null,
            drift: 0,
            exactBB: Number(shoveToBB.toFixed(2)),
          };
          logger.warn(
            `[autopilot] no preset row and no amount box — the only raise on offer is the ` +
              `${shoveToBB.toFixed(1)}bb shove the solver asked for (${plannedSizeBB.toFixed(1)}bb). Clicking All-In.`,
          );
          note({
            kind: 'skip',
            headline: 'The only raise on offer is the whole stack',
            detail: [
              `wanted ${plannedSizeBB.toFixed(1)}bb and there is no preset or amount box on screen`,
              `${shoveToBB.toFixed(1)}bb effective, so All-In is the same bet — clicking it`,
            ],
            tone: 'warn',
          });
        } else {
          // Either there is no All-In to press, or the solver's size is nowhere
          // near the stack and pressing one would commit chips it never chose —
          // the read may simply have missed the sizing controls. Take the
          // passive line instead, priced by the engine's own numbers.
          const why = shoveOnBar
            ? `the only raise on offer is a ${shoveToBB.toFixed(1)}bb shove and the solver wanted ${plannedSizeBB.toFixed(1)}bb`
            : 'the client is showing no way to size it — no preset row, no amount box';
          // With what the solver actually asked for: a raise that *was* the
          // stack, against a bar offering only Fold and Call, is the call — the
          // same chips under a different label — and is taken as chosen. Left
          // to be re-priced, it was folded: pocket kings, 19bb already in,
          // against a jam, on an equity figure of 28% that counted two folded
          // blinds as live opponents (AnteUp7899, 2026-09-13).
          const fallback = passiveInstead(action, why, decision, table, { plannedSizeBB, stackBehindBB: hero.stackBB });
          logger.warn(`[autopilot] ${fallback.note}`);
          note({ kind: 'skip', headline: 'That size cannot be dialled in', detail: [fallback.note], tone: 'warn' });
          // In the record too — the fold above was invisible in the export
          // until the action row was read against the decision beside it.
          recorder.write('skip', {
            why: 'size not dialable',
            street: decision.street,
            solved: decision.action,
            played: fallback.action,
            wantedBB: round3(plannedSizeBB),
            equity: round3(decision.equity),
            requiredEquity: round3(decision.requiredEquity),
            note: fallback.note,
          });
          action = fallback.action;
          sizing = describeSizing(
            action,
            fallback.sizeBB,
            spot.potBB,
            decision.street,
            spot.effectiveStackBB,
            onScreen ?? undefined,
            table.toCallBB,
          );
        }
      }
    }

    // ── Too close to call ─────────────────────────────────────────────────
    //
    // This used to halt the session, and that was right when confidence meant
    // "the table might have been misread" — a suspect read is a reason to stop
    // and look. It now means "this decision is nearly a coin flip", and close
    // decisions are ordinary poker: halting on them would end an unattended run
    // within minutes of starting it.
    //
    // Declining them is close to free, which is the whole point. A spot inside
    // the floor is by definition one where equity and price nearly agree, so
    // the EV between taking it and passing is nearly nothing — that is what
    // being marginal means. Giving up a sliver of edge on one hand in twelve
    // buys immunity from the spots where a small read error would flip the
    // answer, and those are exactly the spots this close to the line.
    //
    // A genuinely bad read still stops the loop; it just does it through the
    // paths that actually detect one — unknown cards, a blocking read, no
    // action bar — rather than through this number.
    if (decision.confidence < cfg.minConfidence) {
      const floor = `${(decision.confidence * 100).toFixed(0)}% edge, under your ${(cfg.minConfidence * 100).toFixed(0)}% floor`;
      const passive = passiveInstead(
        action === 'BET' || action === 'RAISE' || action === 'ALL-IN' ? action : 'BET',
        floor,
        decision,
        table,
      );
      // `passiveInstead` calls the price when there is one to call; inside the
      // floor that call is a coin flip, so decline it instead of taking it.
      const chosen = passive.action === 'CALL' ? 'FOLD' : passive.action;
      recorder.write('skip', {
        why: 'inside the edge floor',
        street: decision.street,
        solved: decision.action,
        played: chosen,
        confidence: round3(decision.confidence),
        floor: cfg.minConfidence,
        equity: round3(decision.equity),
        requiredEquity: round3(decision.requiredEquity),
      });
      logger.warn(`[autopilot] ${decision.action} was a ${floor} — taking ${chosen} instead`);
      note({
        kind: 'skip',
        headline: `Too close to call — ${chosen.toLowerCase()}ing`,
        detail: [`${decision.action} at ${floor}`],
        tone: 'neutral',
      });
      action = chosen;
      sizing = describeSizing(action, 0, spot.potBB, decision.street, spot.effectiveStackBB, onScreen ?? undefined, table.toCallBB);
    }

    // Calling for everything behind is an all-in, whatever the button says.
    //
    // The gate below used to read `action === 'ALL-IN'` alone, so it only ever
    // caught the shove hero initiates. A call whose price is the whole stack
    // walked straight through it — and that is where the money actually went:
    // across the recorded sessions, preflop commitments of 20bb or more split
    // 287bb through CALL against 158bb through RAISE, including 104bb called
    // off with pocket sevens on an 87bb stack with this switch turned off. Six
    // such hands accounted for 89% of the net loss over a thousand hands.
    //
    // "Allow all-ins" is documented as "Left off, the loop stops and hands the
    // spot to you", and a call for the stack is exactly the spot that promise
    // is about — it has no more undo than a shove does.
    //
    // The test is the same 98%-of-stack one the click path already uses to
    // decide that a call must be pressed as All-In, so the two halves cannot
    // drift apart: if it is a shove to the clicker, it is a shove to the gate.
    const callIsAllIn = action === 'CALL' && table.toCallBB >= hero.stackBB * 0.98;
    // And a raise whose size is the stack, however it will be pressed. The gate
    // used to test the action's *name*, so a RAISE routed through the Max
    // preset walked past it: on 2026-09-13 a 91bb "raise" went in via Max with
    // the switch off, three hands before the same switch halted a run over a
    // flopped set because only pot-fraction presets were on screen. One rule,
    // matched to what will actually be clicked or typed.
    const stackVia = commitsStack({
      action,
      preset: sizing.preset,
      presetsOnScreen: onScreen,
      sizeBB: sizing.exactBB,
      stackBehindBB: hero.stackBB,
      toCallBB: table.toCallBB,
    });
    const raiseIsAllIn = stackVia === 'preset' || stackVia === 'size';

    // An all-in has no undo and, postflop, no button on this client — the
    // engine's own sizing mapper says to use the slider. Not something to
    // resolve by guessing, so it stops unless explicitly allowed.
    if ((action === 'ALL-IN' || callIsAllIn || raiseIsAllIn) && !cfg.allowAllIn) {
      // Say where the switch is. "Allow all-ins" is only useful advice if you
      // already know which of several pages it lives on.
      const canClick = oneClickShove
        ? 'The client is offering All-In as its own button — no other raise size — so it is one click.'
        : sizing.preset
          ? `The client is showing "${sizing.preset}", so it can be clicked.`
          : table.presets.length
            ? `No all-in preset is on screen (${table.presets.join(', ')}), so it would have to be typed into the amount box.`
            : 'No sizing presets are on screen, so it would have to be typed into the amount box.';
      halt(
        'all-in',
        callIsAllIn
          ? `The solver wants to call ${table.toCallBB.toFixed(1)}bb, which is everything behind (${hero.stackBB.toFixed(1)}bb). ` +
              'That is a stack-off however the button is labelled, so it stops here. ' +
              'Turn on "Allow all-ins" under When it stops on this page, or take this one yourself.'
          : raiseIsAllIn && action !== 'ALL-IN'
            ? `The solver wants to ${action.toLowerCase()} ${sizing.exactBB.toFixed(1)}bb, which is everything behind (${hero.stackBB.toFixed(1)}bb)` +
              `${stackVia === 'preset' && sizing.preset ? ` — the "${sizing.preset}" preset` : ''}. ` +
              'That is a stack-off however the button is labelled, so it stops here. ' +
              'Turn on "Allow all-ins" under When it stops on this page, or take this one yourself.'
            : `The solver wants to get it all in (${(oneClickShove ? sizing.exactBB : mix.sizeBB).toFixed(1)}bb). ${canClick} ` +
              'Turn on "Allow all-ins" under When it stops on this page, or take this one yourself.',
      );
      return;
    }

    // A fold nobody bothers to click. Free — the hand was going in the muck
    // either way — and it only fires facing a bet, where a timeout folds rather
    // than checking away a free card.
    if (shouldTimeOutFold(action, table.toCallBB, cfg.humanize, rng)) {
      actedSignature = signature;
      foldTimeouts++;
      recorder.write('action', {
        handId: handsPlayed + 1,
        street: decision.street,
        hero: hero.cards,
        board: table.board,
        solved: { action: decision.action, sizeBB: decision.sizeBB },
        played: { action: 'FOLD', sizeBB: 0, exactBB: 0 },
        clicked: [],
        timedOut: true,
        potBB: round2(table.potBB),
      });
      lastAction = 'FOLD — left to the clock';
      note({ kind: 'act', headline: 'Folding by timeout', detail: ['nothing clicked — the clock takes it'], tone: 'neutral' });
      logger.warn(`[autopilot] ${decision.street} ${hero.cards.join('')} → folding by timeout, nothing clicked`);
      push();
      return;
    }

    // ── Size it ───────────────────────────────────────────────────────────
    //
    // Always clicking the preset means every bet the account has ever made is
    // one of four exact numbers. Dodging the preset trades that for the amount
    // box, which not every street offers — so it is off unless asked for, and
    // if the box is not there the action simply fails and the loop halts with
    // the usual reason rather than pressing something close.
    // Nothing to dodge on a one-click shove: there is no preset row to avoid
    // and no box to type the alternative into, which is how it got here.
    const dodge = !oneClickShove && shouldDodgePreset(action, cfg.humanize, rng);
    const preset = dodge ? null : sizing.preset;

    let exactBB = sizing.exactBB;
    // Never an all-in. Jitter is bounded at 95% of the stack, so applying it
    // here would shave the shove into an ordinary large bet — a different
    // action than the one the solver chose, and one the all-in guard above has
    // already been asked about.
    // A typed shove is a *raise-to* number, so it has to include whatever is
    // already in front of you this street. The engine's figure is what is left
    // behind, and typing that would leave a stack's worth of chips behind on
    // the very hand the solver wanted them all in the middle.
    //
    // Computed even when a preset will be clicked, because `amount` now rides
    // along as the fallback for a preset that will not press. An all-in preset
    // is exactly the one that fails — "Could not find an enabled Max" is what
    // sent three sessions to a halt — so leaving the engine's figure in the
    // amount field would have the fallback under-shove on the very hand the
    // solver wanted everything in the middle. The preset is still preferred;
    // this only decides what gets typed if it cannot be pressed.
    if (action === 'ALL-IN' && !oneClickShove) {
      const raiseTo = hero.stackBB + hero.betBB;
      if (raiseTo > 0) exactBB = Number(raiseTo.toFixed(2));
    }

    if (!preset && exactBB > 0 && action !== 'ALL-IN') {
      exactBB = jitterSizeBB(exactBB, cfg.humanize, rng, {
        // Never under the minimum raise (the client would reject it), and never
        // up into the stack — that would be the all-in that `allowAllIn` exists
        // to stop, arrived at by rounding.
        minBB: table.toCallBB > 0 ? table.toCallBB * 2 : 0,
        maxBB: spot.effectiveStackBB > 0 ? spot.effectiveStackBB * 0.95 : 0,
      });
    }

    // ── Act ───────────────────────────────────────────────────────────────
    const plan = {
      action,
      preset,
      // Only offer a typed amount when there is no preset; in table currency,
      // since that is what the client's box expects. A one-click shove offers
      // neither: the button carries its own price and there is nowhere to put a
      // number, so handing one over would only send the click looking for a box
      // that is not there.
      // Sent alongside a preset too, as the fallback. A preset that reads as
      // disabled used to end the run outright — "Could not find an enabled Max
      // button" killed three sessions in the 2026-08-15 fleet, every one of them
      // with Max sitting right there in the preset row. The click path prefers
      // the preset and types this only when the preset cannot be pressed, which
      // reaches the same size by the other road.
      //
      // Still null for a one-click shove: that button carries its own price and
      // there is nowhere to put a number, so handing one over would only send
      // the click looking for a box that is not there.
      amount: oneClickShove || confirmStep ? null : Number((exactBB * table.chipsPerBB).toFixed(2)),
      allInIsOneClick: oneClickShove,
      confirmStep,
      dryRun: false,
      // The price is at or past everything behind, so calling *is* the shove
      // and the client may only be offering it under that name. Decided above,
      // as one value, because the same fact also decides whether `allowAllIn`
      // lets this hand be played at all — two copies of the threshold would be
      // two things to keep in step.
      callIsAllIn,
      human: actionHumanize(cfg.humanize, rng),
    };

    // Counted here rather than at the click: this is the line the loop chose,
    // and a spot the client then refused to accept is still a spot it played
    // that way. Counting successes only would flatter the fold percentage
    // exactly when something is going wrong.
    byAction[action] = (byAction[action] ?? 0) + 1;
    if (decision.street === 'preflop') {
      preflopSpots++;
      if (action === 'FOLD') preflopFolds++;
      // Voluntarily: a big blind checking its option put nothing in by choice.
      else if (action !== 'CHECK') preflopVpip++;
    }

    // ── Think ─────────────────────────────────────────────────────────────
    const think = cfg.humanize.enabled
      ? thinkTime(
          {
            action,
            street: decision.street,
            confidence: decision.confidence,
            equity: decision.equity,
            requiredEquity: decision.requiredEquity,
            potBB: spot.potBB,
            effectiveStackBB: spot.effectiveStackBB,
            elapsedMin: (Date.now() - startedAt) / 60_000,
            handsPlayed,
            tiltHandsLeft,
          },
          cfg.humanize,
          rng,
        )
      : { ms: Math.max(0, cfg.actionDelayMs), kind: 'normal' as const, marginality: 0 };

    lastThinkMs = think.ms;
    lastThinkKind = think.kind;

    // Emitted *before* the pause, so the console shows the hesitation while it
    // is happening rather than reporting it afterwards. The solver's own
    // reasoning comes along here because this is the line worth reading.
    note({
      kind: 'decide',
      headline: `${action}${mix.sizeBB ? ` ${mix.sizeBB}bb` : ''}${mix.mixed ? ' (mixed)' : ''}`,
      detail: [
        `${(decision.equity * 100).toFixed(1)}% equity${decision.requiredEquity > 0 ? `, needs ${(decision.requiredEquity * 100).toFixed(0)}%` : ''} · ${(decision.confidence * 100).toFixed(0)}% confidence`,
        sizing.instruction,
        ...decision.reasons.slice(0, 3),
        ...(mix.mixed ? [mix.note] : []),
        think.kind === 'snap'
          ? 'snap — decided before the action arrived'
          : think.kind === 'tank'
            ? `tanking for ${(think.ms / 1000).toFixed(1)}s`
            : `thinking for ${(think.ms / 1000).toFixed(1)}s`,
      ],
      street: decision.street,
      heroCards: hero.cards,
      board: table.board,
      action,
      sizeBB: mix.sizeBB,
      potBB: spot.potBB,
      toCallBB: table.toCallBB,
      equity: decision.equity,
      requiredEquity: decision.requiredEquity,
      confidence: decision.confidence,
      thinkMs: think.ms,
      thinkKind: think.kind,
      mixed: mix.mixed,
      tone: action === 'FOLD' ? 'neutral' : action === 'ALL-IN' ? 'bad' : 'good',
    });

    push(); // so the UI can say it is thinking rather than looking stalled
    if (think.ms > 0) await new Promise((r) => setTimeout(r, think.ms));
    if (!running) return; // stopped while waiting

    // A think can outlast the client's clock, and a spot that moved on while
    // we sat on it is not one to act on — the buttons on screen now belong to
    // somebody else's turn, or to the next hand.
    //
    // This used to run only above two seconds, on the reasoning that a short
    // pause could not be outlived. Two sessions died proving otherwise: both
    // halts came after thinks of 868ms and 598ms, on a nine-handed table where
    // the action moves fast enough that half a second is plenty. The median
    // think is a second, so the old threshold skipped the check on 78% of
    // actions — which is to say, on nearly all of them.
    //
    // It now runs before every action. The cost is one extra DOM read, which
    // is a few milliseconds; the thing it prevents is the loop stopping dead
    // and the session ending until somebody notices.
    {
      const now = await stakeTable.read(settings.tableUsername);
      const stillOurs =
        now.turn === 'ours' &&
        [
          now.seats.find((s) => s.hero)?.cards.join('') ?? '',
          now.board.join(''),
          now.potBB.toFixed(2),
          now.toCallBB.toFixed(2),
        ].join('|') === signature;
      if (!stillOurs) {
        recorder.write('skip', { why: 'spot moved on while thinking', thinkMs: think.ms, street: decision.street });
        logger.warn(`[autopilot] the spot moved on during a ${think.ms}ms think — not acting on it`);
        note({
          kind: 'skip',
          headline: 'The spot moved on while thinking',
          detail: [`sat for ${(think.ms / 1000).toFixed(1)}s and the turn had passed — not acting on it`],
          tone: 'warn',
        });
        return;
      }
    }

    // From here the click is in flight. If the transport dies before the result
    // comes back, the catch banks this so the spot is never pressed twice.
    pendingSignature = signature;
    const outcome = await stakeTable.act(plan);
    pendingSignature = '';
    if (!outcome.ok) {
      // Ask why before deciding it is fatal.
      //
      // A click that finds no button has two completely different causes, and
      // treating them the same is what ended two sessions. Either the action
      // bar is not what this app expects — a real defect, and the loop should
      // stop before it does something worse — or the turn simply ended in the
      // moments between the read and the press, which is ordinary table life
      // and warrants nothing more than waiting for the next one.
      //
      // The second is distinguishable: it is no longer hero's turn. Both of
      // the halts in the logs looked exactly like this, right down to the
      // client already showing its Open prompt for the following hand.
      const after = await stakeTable.read(settings.tableUsername).catch(() => null);
      if (after && after.turn !== 'ours') {
        recorder.write('skip', {
          why: 'the turn ended before the click landed',
          street: decision.street,
          action,
          turnNow: after.turn,
          message: outcome.message,
        });
        logger.warn(`[autopilot] the turn ended before the click landed (${after.turn}) — waiting for the next spot`);
        note({
          kind: 'skip',
          headline: 'The turn ended before the click landed',
          detail: ['not an error — the spot simply moved on'],
          tone: 'neutral',
        });
        // A new spot starts the retry budget over: this one is gone, and its
        // failures say nothing about the next.
        clickFailures = 0;
        waitingOn = 'The spot moved on. Waiting for the next turn.';
        push();
        return;
      }

      // Still hero's turn, so the spot has not moved on — but that does not make
      // it fatal either. The states `act` cannot press through are mostly
      // transient (a greyed preset row mid-animation, a sizing UI not yet
      // engaged), and the amount-box fallback only rescues them when the client
      // is showing an amount box at all. So look again on the next pass, and
      // halt only once the condition has proved it is not going away.
      if (++clickFailures < CLICK_GIVE_UP) {
        recorder.write('skip', {
          why: 'the click found no enabled button — retrying',
          street: decision.street,
          action,
          attempt: clickFailures,
          of: CLICK_GIVE_UP,
          message: outcome.message,
        });
        logger.warn(
          `[autopilot] the click did not land (attempt ${clickFailures} of ${CLICK_GIVE_UP}) — ${outcome.message} ` +
            `Presets: ${outcome.presets.join(', ') || 'none'}. Looking again next pass.`,
        );
        waitingOn = 'The action bar was not ready. Looking again.';
        push();
        return;
      }

      // The probe goes to the log rather than the halt message: it is up to
      // forty lines of markup and belongs where it can be read, not in a toast.
      for (const line of outcome.probe) logger.warn(`[autopilot]   candidate ${line}`);
      note({ kind: 'act', headline: 'The click did not land', detail: [outcome.message], tone: 'bad' });
      halt(
        'action-failed',
        `${outcome.message} Tried ${CLICK_GIVE_UP} times over ${CLICK_GIVE_UP} passes. ` +
          `Buttons on screen: ${outcome.available.join(', ') || 'none'}. ` +
          `Presets: ${outcome.presets.join(', ') || 'none'}. ` +
          `${outcome.probe.length ? 'Every candidate element is listed in the log (Console page).' : ''}`,
      );
      return;
    }

    // Through the screen reader a press that "worked" has only been sent. See
    // what the table did with it before calling the spot played.
    let screenCheck: ScreenActCheck | null = null;
    if (stakeTable.viaScreen()) {
      const heroBetBB = hero.betBB ?? 0;
      const intendedBB =
        action === 'FOLD' || action === 'CHECK'
          ? 0
          : action === 'CALL'
            ? Math.min(table.toCallBB, table.heroStackBB)
            : Math.max(0, (oneClickShove || action === 'ALL-IN' ? table.heroStackBB + heroBetBB : exactBB) - heroBetBB);
      screenCheck = await confirmScreenAct(table, hero.cards, action, round2(intendedBB), settings.tableUsername);
      recorder.write('observation', { what: 'act-check', street: decision.street, action, clicked: outcome.clicked, ...screenCheck });
      if (screenCheck.status === 'not-landed') {
        if (++clickFailures < CLICK_GIVE_UP) {
          logger.warn(`[autopilot] pressed ${outcome.clicked.join(' → ')} but the table did not move (attempt ${clickFailures} of ${CLICK_GIVE_UP}) — looking again`);
          waitingOn = 'Pressed, but the table did not move. Looking again.';
          push();
          return;
        }
        note({ kind: 'act', headline: 'The press did not register', detail: [screenCheck.detail], tone: 'bad' });
        halt(
          'action-failed',
          `Pressed ${outcome.clicked.join(' → ')} ${CLICK_GIVE_UP} times and the table never moved. ` +
            'The boxes on the Any Site page may no longer sit on the buttons — run Detect again.',
        );
        return;
      }
    }

    clickFailures = 0;
    actedSignature = signature;
    actionsTaken++;
    // Remember the initiative while there is still something on screen that
    // says who took it. By the flop there will not be.
    if (decision.street === 'preflop' && (action === 'RAISE' || action === 'ALL-IN')) {
      heroRaisedPreflop = true;
      preflopAggressor = 'hero';
      // A raise made while facing a raise is a 3-bet, and everyone who
      // continues behind it called one.
      if (spot.facingPreflopRaise) heroThreeBetPreflop = true;
    }
    if (decision.street !== 'preflop' && (action === 'BET' || action === 'RAISE' || action === 'ALL-IN')) {
      heroBetStreet = decision.street;
    }
    if (mix.mixed) mixedActions++;

    // What was actually pressed, as opposed to what was decided. The gap
    // between the two is where every execution bug in this app has lived:
    // a preset that did not match, a size the client rounded, a mix that
    // replaced the line. All four are on this one line.
    recorder.write('action', {
      handId: handsPlayed + 1,
      street: decision.street,
      hero: hero.cards,
      board: table.board,
      solved: { action: decision.action, sizeBB: decision.sizeBB },
      played: { action, sizeBB: mix.sizeBB, exactBB },
      mixed: mix.mixed,
      mixNote: mix.note,
      preset,
      clicked: outcome.clicked,
      thinkMs: think.ms,
      thinkKind: think.kind,
      potBB: round2(table.potBB),
      stackBB: round2(table.heroStackBB),
      tilted: tiltHandsLeft > 0,
    });

    // The same action, in the History tab's shape.
    //
    // This was the whole reason a 500-hand run showed nothing there: the tab is
    // fed by `handHistory`, `handHistory` is written by `engine.analyse()`, and
    // the autopilot solves with `decide()` directly and never went near it. So
    // the advisor recorded every hand it advised on and the autopilot recorded
    // none of the hands it actually played.
    //
    // What is stored is what was *played*, not what was solved — `mix.sizeBB`
    // and `action` rather than `decision.*` — because on a mixed spot those
    // differ, and the one worth keeping is the one that cost the chips. Marked
    // followed:true for the same reason: unlike the advisor, there is no
    // question of whether the recommendation was taken.
    history.add({
      id: `${Date.now().toString(36)}-${actionsTaken.toString(36)}`,
      at: Date.now(),
      street: decision.street,
      heroCards: hero.cards,
      boardCards: table.board,
      potBB: round2(table.potBB),
      action,
      sizeBB: mix.sizeBB,
      equity: decision.equity,
      ev: decision.ev,
      confidence: decision.confidence,
      handLabel: decision.handLabel,
      followed: true,
    });

    // Keep the open run's row roughly current, so a run in progress shows real
    // numbers and a crash leaves behind where it got to.
    if (runId) {
      runHistory.progress(runId, {
        hands: handsPlayed,
        actions: actionsTaken,
        endStackBB: lastStackBB,
        netBB: lastStackBB - startStackBB,
        chipsPerBB,
      });
    }
    const sizeNote = mix.sizeBB
      ? ` ${mix.sizeBB}bb${!preset && Math.abs(exactBB - sizing.exactBB) > 0.005 ? ` → ${exactBB}bb` : ''}`
      : '';
    lastAction = `${action}${sizeNote}${mix.mixed ? ' (mixed)' : ''} — ${outcome.clicked.join(' → ')}`;
    note({
      kind: 'act',
      headline: `Clicked ${outcome.clicked.join(' → ')}`,
      detail: [`${action}${sizeNote} after ${(think.ms / 1000).toFixed(1)}s`],
      action,
      sizeBB: mix.sizeBB,
      tone: 'good',
    });
    logger.warn(
      `[autopilot] ${decision.street} ${hero.cards.join('')} → ${lastAction} ` +
        `(${think.kind} ${think.ms}ms${think.kind === 'normal' ? `, marginality ${think.marginality.toFixed(2)}` : ''}` +
        `${tiltHandsLeft > 0 ? `, rattled ${tiltHandsLeft} more` : ''}) — ${mix.note}`,
    );
    // The action is on the record above either way. If the chips that left are
    // not the chips that were meant to, the reader and the table disagree about
    // what a press does, and the next press is not one to make unattended.
    if (screenCheck?.status === 'mismatch') {
      note({ kind: 'act', headline: 'The table did not do what was pressed', detail: [screenCheck.detail], tone: 'bad' });
      halt(
        'action-failed',
        `${screenCheck.detail}. Stopping so the rest of this hand is yours to play — check the amount box and the ` +
          'stakes on the Any Site page before starting again.',
      );
      return;
    }
    push();
  } catch (err) {
    const message = (err as Error).message ?? String(err);
    if (!isTransportFailure(message)) {
      halt('error', `Read or action failed: ${message}`);
    } else if (++transportFailures >= TRANSPORT_GIVE_UP) {
      halt(
        'error',
        `The browser connection failed ${transportFailures} passes in a row and could not be recovered. ` +
          `Last error: ${message}`,
      );
    } else {
      // A spot may have been half-acted when the socket went: the click can have
      // landed with the confirming read lost. Bank the signature anyway so the
      // next pass cannot press the same button twice — sitting one spot out
      // costs a blind, acting twice costs the stack.
      if (pendingSignature) {
        actedSignature = pendingSignature;
        pendingSignature = '';
      }
      logger.warn(
        `[autopilot] the browser connection dropped (${message}) — recovering, ` +
          `attempt ${transportFailures} of ${TRANSPORT_GIVE_UP}`,
      );
      waitingOn = 'Lost the browser connection. Reconnecting.';
      push();
      try {
        // Cheapest thing that can work first. The provider rotates the poker
        // iframe's host, which leaves the socket up and only the frame stale.
        if (!(await stakeTable.refindFrame())) {
          await stakeTable.connect(settingsRef().browserPort);
          await stakeTable.refindFrame();
        }
      } catch (again) {
        logger.warn(`[autopilot] reconnect attempt failed: ${(again as Error).message}`);
      }
    }
  } finally {
    busy = false;
    schedule();
  }
}

/**
 * Reduce the solver's choice to something the client is actually offering.
 *
 * The engine reasons about a spot; it does not know which buttons exist. When
 * somebody moves all in ahead of you, raising stops being a legal action — the
 * bar drops to Fold and Call and nothing else — and a solver that liked its
 * hand enough to get it in goes looking for a Raise button that cannot be
 * there. That is not a click that failed, it is a line that was never on offer.
 *
 * The reduction is decided by the engine's own numbers rather than invented:
 * with raising gone the choice is call or fold, and the price against the
 * equity already says which. It is a genuine change to what gets played, so it
 * is reported both ways — the log and the console — rather than done quietly.
 *
 * Deliberately *not* a halt. Someone shoving into you is an ordinary hand, and
 * a loop that stops every time it happens is a loop that cannot be left alone.
 */
function availableAction(
  want: 'FOLD' | 'CHECK' | 'CALL' | 'BET' | 'RAISE' | 'ALL-IN',
  decision: { equity: number; requiredEquity: number },
  table: DomTable,
): { action: typeof want; sizeBB: number; note: string } {
  const has = (re: RegExp): boolean => table.buttons.some((b) => re.test(b));

  const aggressive = want === 'BET' || want === 'RAISE' || want === 'ALL-IN';
  if (!aggressive || has(RAISE_RE)) return { action: want, sizeBB: -1, note: '' };

  return passiveInstead(want, 'there is no raise on offer — someone is already all in', decision, table);
}

/**
 * The best passive line, for an aggressive one that cannot be played.
 *
 * Two different things reach this: a bar with no Raise button at all, and a bar
 * with one that offers no way to size it. Both leave the same question — of what
 * is left, which is best — and it is answered by the engine's own numbers rather
 * than invented. With raising gone the choice is call or fold, and the price
 * against the equity already says which; a free check beats both.
 *
 * `why` completes the sentence "wanted to raise but …", so the console says what
 * the client was actually doing rather than only that the line changed.
 */
/** How far over the client's minimum a wanted size may be and still be made at the minimum. */
const SCREEN_MIN_RAISE_STRETCH = 1.5;

/**
 * The smallest legal raise-to (or bet) on a screen-read table, in big blinds:
 * the biggest bet in front plus the last raise's size, never less than a big
 * blind. The last raise's size is the gap between the two biggest bets, which
 * is right for an unopened pot (1bb over 0.5 → 2bb), limps (1 over 1 → 2bb)
 * and an open (2.5 over 1 → 4bb). Null when the bets are not known.
 */
function screenMinRaiseToBB(action: string, table: DomTable): number | null {
  const bets = table.seats.filter((s) => !s.empty).map((s) => s.betBB ?? 0);
  if (bets.some((b) => !Number.isFinite(b))) return null;
  const sorted = [...bets].sort((a, b) => b - a);
  const top = sorted[0] ?? 0;
  if (action === 'BET') return 1;
  // A raise with nothing in front to raise: the bets were not read.
  if (top <= 0) return null;
  const inc = Math.max(top - (sorted[1] ?? 0), 1);
  return top + inc;
}

// `passiveInstead` — the passive line to take when an aggressive action cannot
// be made at the size the solver chose — lives in `@shared/stake/allin` now,
// beside the two other stack-commitment rules and under test.

/**
 * Whether hero's two hole cards can actually be read right now.
 *
 * Not the same question as `cardsFaceDown`, which counts card-back elements
 * *inside hero's seat*. This client draws hero's own cards in a separate widget
 * at the bottom of the table, with the Open prompt next to them — so the seat
 * reads clean while the hand is still shut, and anything gated on that flag
 * never fires. "A hand is live and I cannot see my two cards" is the test that
 * holds wherever the client decides to draw them.
 *
 * True between hands, where having no cards is the correct state rather than a
 * problem to solve.
 */
function heroCardsReadable(table: DomTable): boolean {
  if (table.turn === 'no-hand') return true;
  if (table.cardsFaceDown) return false;
  const hero = table.seats.find((s) => s.hero);
  if (!hero || hero.empty || hero.folded) return true;
  // Deliberately not `dealtIn`. That flag is derived from card elements found
  // inside the seat, which is the very thing this client does not do for hero —
  // so asking it here says "not in the hand" for every hand you are actually
  // in, and the reveal never gets clicked. `empty` and `folded` come from the
  // client's own markup and are safe to trust.
  return hero.cards.length >= 2;
}

/**
 * Book the hand that just finished, and notice if it hurt.
 *
 * Losing a big pot changes how the next few hands feel, and it is one of the
 * few timing effects with a cause an observer can see for themselves — which is
 * what makes it worth having. The wobble is a tempo shift and nothing more: no
 * setting here touches which hands get played after a cooler.
 */
/**
 * Update `lastStackBB` from a fresh read, rejecting a jump that could not have
 * happened.
 *
 * Every result total, the stop-win/stop-loss, and every learning loop downstream
 * are `lastStackBB` minus a baseline, so a single wrong read poisons all of them.
 * One spurious 562bb read on a busted 99bb stack once turned a −99bb hand into a
 * +463bb "win", false-fired the 200bb stop-win, and left a 1,000bb phantom in the
 * session totals. Physics bounds the change: a stack loses at most what it had,
 * and gains at most the pot on the table (a showdown award) — so a leap far past
 * that is a misread. Reject it on first sighting and keep the last trusted value;
 * a genuinely large change (a real multiway all-in) still lands, because it
 * persists and the next read confirms it, where a transient glitch does not.
 */
function trustStack(
  next: number,
  potBB: number,
  readable = true,
  maxLossBB = Infinity,
  foldedCommittedBB: number | null = null,
): void {
  const before = lastStackBB;
  const res = reconcileStack(
    { stack: lastStackBB, pending: stackPending },
    next,
    potBB,
    readable,
    maxLossBB,
    foldedCommittedBB,
  );
  lastStackBB = res.stack;
  const rejected = res.stack === before && res.pending !== stackPending && res.pending !== null;
  stackPending = res.pending;
  if (!readable) {
    logger.warn(
      `[autopilot] your stack could not be read this pass — holding ${before.toFixed(1)}bb rather than ` +
        'treating an unread stack as a bust.',
    );
    return;
  }
  if (rejected) {
    const falling = next < before;
    logger.warn(
      `[autopilot] ignoring an implausible stack read: ${next.toFixed(1)}bb from ${before.toFixed(1)}bb ` +
        (falling
          ? `— a fall of ${(before - next).toFixed(1)}bb into a pot that has never held more than ` +
            `${maxLossBB.toFixed(1)}bb. Waiting for a second read to confirm.`
          : `(pot ${potBB.toFixed(1)}bb) — waiting for a second read to confirm.`),
    );
  }
}

/**
 * What hero has already posted into the next hand at the moment the last one
 * settles — on either trigger. The blinds go out during the `no-hand` gap,
 * seconds before the cards, so the grace path sees them just as often as the
 * deal path does; gating this on `table.turn` is what left the 08-21 fix inert
 * in the field. See `blindCarryBB` for the measurement.
 */
// Everybody's hand history, rebuilt from the reads. Fed every pass, written as
// 'hand-start' / 'act' / 'cards' / 'hand-end' events beside the hero's own.
const handHistory = new HandHistoryBuilder();

function blindCarryFrom(table: DomTable | null): number {
  if (!table || table.heroIndex < 0) return 0;
  const hero = table.seats[table.heroIndex];
  if (!hero) return 0;
  return blindCarryBB(hero.dealtIn, hero.betBB, hero.betSource !== null);
}

/**
 * `carryBB` is the next hand's blind, already out of `lastStackBB` because the
 * client took it before this settle fired. It is added back for the length of
 * this function — the hand is banked at the stack it truly ended on, and the
 * next hand's baseline is that same figure, so the blind lands inside the
 * result of the hand that actually paid it. `lastStackBB` itself is left alone:
 * it is the live stack, and the blind really has gone.
 */
function settleHand(cfg: AppSettings['autopilot'], carryBB = 0): void {
  if (tiltHandsLeft > 0) tiltHandsLeft--;

  const settleStackBB = lastStackBB + carryBB;
  const lost = handStartStackBB - settleStackBB;

  // The result of the hand, on a hand boundary — the one place the outcome is
  // knowable. Without this the log has every decision and no way to score any
  // of them.
  // Anything turned over goes on the session log as well as into the running
  // read — a showdown is worth as much reviewing a session afterwards as it is
  // at the table, and the read keeps only the last twenty per player.
  for (const sd of opponents.pendingShowdowns()) {
    recorder.write('observation', { what: 'showdown', name: sd.name, cards: sd.cards, board: sd.board });
  }

  const resultBB = round2(settleStackBB - handStartStackBB);
  recorder.write('hand', {
    n: handsPlayed,
    resultBB,
    stackBB: round2(settleStackBB),
    netBB: round2(settleStackBB - startStackBB),
    heroWasAggressor: heroRaisedPreflop,
    // What the hand cost at its deepest, not what it ended costing. A hand
    // that committed 84% of the stack and got there is indistinguishable from
    // a limp-fold in `resultBB` when it wins; the stack-off audit needs the
    // commitment itself.
    heroCommittedBB: round2(Math.max(0, handCommittedBB)),
  });
  handCommittedBB = 0;
  // Cleared only once the hand's books are closed: the losing stack is read at
  // the boundary, after the pot has been swept, so this hand's pot has to still
  // vouch for this hand's loss when settleHand banks it above. Handed on rather
  // than simply dropped — see `lastHandMaxPotBB`.
  lastHandMaxPotBB = handMaxPotBB;
  handMaxPotBB = 0;

  // The tripwire between the two accounting paths. They are equal by
  // construction — per-hand results telescope to the stack's own net, with
  // rebuys moving both baselines together — so anything past float noise
  // means an accounting path broke, and the disagreement is worth exactly one
  // loud line per new bb of drift rather than one per hand.
  sumResultBB += resultBB;
  const driftBB = round2(sumResultBB - (settleStackBB - startStackBB));
  if (Math.abs(driftBB - lastDriftWarnBB) > 1) {
    recorder.write('observation', {
      what: 'accounting-drift',
      driftBB,
      sumResultBB: round2(sumResultBB),
      netBB: round2(settleStackBB - startStackBB),
    });
    logger.warn(
      `[autopilot] accounting drift: per-hand results sum to ${sumResultBB.toFixed(1)}bb but the stack says ` +
        `${(settleStackBB - startStackBB).toFixed(1)}bb — one of the two paths is wrong, do not trust this session's totals`,
    );
    lastDriftWarnBB = driftBB;
  }
  if (cfg.humanize.enabled && cfg.humanize.tiltHands > 0 && cfg.humanize.tiltThresholdBB > 0 && lost >= cfg.humanize.tiltThresholdBB) {
    tiltHandsLeft = Math.round(cfg.humanize.tiltHands);
    logger.warn(
      `[autopilot] lost ${lost.toFixed(1)}bb on that one — ` +
        `${cfg.humanize.tiltPct >= 0 ? 'slowing down' : 'speeding up'} for ${tiltHandsLeft} hands`,
    );
    note({
      kind: 'wait',
      headline: `Lost ${lost.toFixed(1)}bb on that one`,
      detail: [`${cfg.humanize.tiltPct >= 0 ? 'slowing down' : 'speeding up'} for ${tiltHandsLeft} hands`],
      tone: 'warn',
    });
  }
  // The next hand starts from where this one ended, blind included — which is
  // the point of the carry: the blind hero has just posted is now *inside* the
  // next hand's baseline, so the next hand's result pays for it.
  handStartStackBB = settleStackBB;
  handBlindPostedBB = carryBB;
}

/**
 * Decide whether to get up from the table, at the only safe moment to do it.
 *
 * Called on a hand boundary and nowhere else. A break that began mid-hand
 * would sit on a live decision until the client's clock ran out and folded it,
 * which is a losing play dressed up as realism; between hands the only cost is
 * the blinds it misses, which is exactly what it costs a person.
 */
function maybeTakeBreak(cfg: AppSettings['autopilot']): void {
  if (!cfg.humanize.enabled || !Number.isFinite(handsUntilBreak)) return;
  handsUntilBreak -= 1;
  if (handsUntilBreak > 0) return;

  const ms = breakDurationMs(cfg.humanize, rng);
  pausedUntil = Date.now() + ms;
  breaksTaken++;
  handsUntilBreak = nextBreakAfter(cfg.humanize, rng);
  logger.warn(
    `[autopilot] taking a ${(ms / 1000).toFixed(0)}s break after ${handsPlayed} hands — ` +
      `next one in about ${handsUntilBreak} hands`,
  );
  note({
    kind: 'wait',
    headline: `Taking a ${(ms / 1000).toFixed(0)}s break`,
    detail: [`after ${handsPlayed} hands — next one in about ${handsUntilBreak}`],
    tone: 'neutral',
  });
}

/**
 * Turn a table read into a spot the engine can solve.
 *
 * Three of these fields used to be hardcoded — villain's seat was always
 * `null`, a 3-bet was never a 3-bet, and a raise was never anything more than a
 * bet. None of them had to be. The client publishes what every seat has in
 * front of it, whether it folded, and where the button is, which between them
 * answer all three; the read was already carrying the evidence and nothing was
 * reading it.
 *
 * The consequences of not doing so were not cosmetic. With no villain seat the
 * equity solve fell back to a generic range for every opponent in every spot.
 * With `facingThreeBet` nailed to false the 4-bet chart was unreachable, so a
 * 3-bet got answered as though it were an opening raise — re-raised or called
 * with a range far too wide for the price.
 */
/**
 * The book's read on one player, in the shape the engine wants.
 *
 * Returns null rather than zeroes when nothing is known. A read of "0% VPIP"
 * and "no read" are opposite claims — the first says they fold everything —
 * and `opponents.ts` already withholds the percentages until the sample can
 * support them, so an unknown player arrives here with nulls intact.
 */
function observedOf(name: string): ObservedVillain | null {
  const view = opponents.get(name);
  if (!view) return null;
  // `threeBet` was declared on the interface, consumed by `estimateVillainRange`,
  // and never once populated here — so the branch written specifically to stop a
  // 3-bettor being priced at their opening width could not fire, on any build,
  // ever. Measured on the 2026-09-13 exports, a read changed the villain range on
  // 7 of 331 decisions and 0 of 252 preflop ones: the whole feature was inert and
  // every reads-on/off cohort was comparing the bot to itself.
  //
  // `threeBetPct` is null until its own denominator is worth dividing by —
  // facing a 3-bet is rare — and null is passed through unchanged, so a thin
  // sample still falls back to the chart rather than to a fabricated zero.
  //
  // `foldToCbet` and `wtsd` are the two that finally reach a decision rather
  // than a range. Everything above them resizes villain's range from their
  // VPIP, which is measurably inert against a pool whose VPIP quartiles are
  // 16.7% and 35.7% with the chart in the middle. Response frequencies are
  // where the variance is, they have been recorded since the stats expanded,
  // and until now nothing downstream could see them. Each stays null until its
  // own denominator is worth dividing by, and null falls through to the model.
  return {
    hands: view.hands,
    vpip: view.vpip,
    pfr: view.pfr,
    threeBet: view.threeBetPct,
    foldToCbet: view.foldToCbetPct,
    wtsd: view.wtsdPct,
  };
}

/**
 * Hero's position for this decision: the table's read, corrected by two
 * invariants the read cannot fake, then locked for the hand.
 *
 * Preflop, a seat with nothing to call is the big blind — no other seat is
 * ever offered a free flop — and a seat asked for a fraction of a blind is the
 * small blind completing. Both corrections fire on real recorded hands where
 * the button read drifted ("UTG" checking its option, "BTN" facing 0.5bb).
 */
function resolvePosition(table: DomTable, street: Street, cardsKey: string): Position {
  let position = table.heroPosition as Position;
  if (street === 'preflop') {
    if (table.toCallBB <= 0.01 && position !== 'BB') {
      logger.warn(`[autopilot] read says ${position} but there is nothing to call preflop — only the BB gets that. Correcting.`);
      position = 'BB';
    } else if (table.toCallBB > 0.01 && table.toCallBB < 0.95 && position !== 'SB' && table.dealtIn > 2) {
      // Heads-up is exempt: the button posts the small blind there, and the
      // charts key heads-up play on BTN.
      logger.warn(`[autopilot] read says ${position} but the price is ${table.toCallBB}bb — a fraction of a blind is the SB completing. Correcting.`);
      position = 'SB';
    }
  }
  if (positionLock && positionLock.cards === cardsKey) {
    if (positionLock.position !== position) {
      logger.warn(`[autopilot] position read drifted ${positionLock.position} → ${position} mid-hand — keeping ${positionLock.position}.`);
    }
    return positionLock.position;
  }
  positionLock = { cards: cardsKey, position };
  return position;
}

/**
 * Blinds plus antes, in big blinds — what is in the pot before anybody chooses
 * to put money in.
 *
 * The blinds are the pair the stake was read from rather than a constant 1.5,
 * because a room that spreads 0.02/0.05 posts 0.4 of a big blind in the small,
 * not half of one. The ante is per player and every dealt-in seat posts it.
 * Falls back to the engine's historical assumption when the stake could not be
 * read, so a pass with no blinds prices exactly as it always did.
 */
function deadMoneyBB(table: DomTable): number {
  if (!(table.bigBlind > 0)) return 1.5;
  const blinds = table.smallBlind / table.bigBlind + 1;
  const ante = table.anteBB > 0 ? table.anteBB * Math.max(2, table.dealtIn) : 0;
  return Number((blinds + ante).toFixed(4));
}

function buildSpot(table: DomTable, settings: AppSettings, heroCards: string[]): Spot {
  const hero = parseCards(heroCards.join(' '));
  const board = parseCards(table.board.join(' '));

  const heroSeat = table.seats.find((s) => s.hero) ?? null;
  const villains = table.seats.filter((s) => s.dealtIn && !s.hero && !s.folded);
  const villainStacks = villains.map((v) => v.stackBB).filter((v) => v > 0);
  // Effective against the *deepest* live opponent, not the shallowest. Min
  // across the field let one misread seat poison the whole decision — the
  // -464bb QQ hand acted on `effectiveBB: 1` at a deep-stacked table — and it
  // was also the wrong model: multiway, the deep stacks are the ones this
  // hand can win from or lose to, and the jam charts must not trigger because
  // a 3bb short stack is also sitting there. Heads-up nothing changes.
  const effectiveStackBB = villainStacks.length
    ? Math.min(table.heroStackBB, Math.max(...villainStacks))
    : table.heroStackBB;

  const street = streetOf(board);
  const seats = Math.max(2, Math.min(9, table.dealtIn));
  const heroBet = heroSeat?.betBB ?? 0;
  const heroPosition = resolvePosition(table, street, heroCards.join(''));

  // Whoever has the most in front of them is the one being answered. Heads-up
  // it is simply the other player, bet or no bet — which is the common case and
  // the one where knowing the seat is worth the most.
  const byBet = [...villains].sort((a, b) => b.betBB - a.betBB);
  const aggressor = table.toCallBB > 0 && byBet[0] && byBet[0].betBB > 0 ? byBet[0] : null;
  const focus = aggressor ?? (villains.length === 1 ? villains[0] : null);
  const villainPosition = (focus?.position as Position | null | undefined) ?? null;

  // Hero has money in front already and is being asked for more, so somebody
  // raised over the top. Preflop the blinds are posted rather than bet, so the
  // bar is a full big blind rather than zero — otherwise the big blind is
  // "raised on" every single hand it plays.
  const heroCommitted = street === 'preflop' ? heroBet > 1.05 : heroBet > 0;
  const raisedOnHero = heroCommitted && table.toCallBB > 0;

  // A 3-bet is a raise over hero's raise before the flop. Hero having more than
  // a blind in is what separates it from an open hero has yet to answer.
  const facingThreeBet = street === 'preflop' && raisedOnHero;

  // A live price on a postflop street means somebody has bet into hero on it.
  // Recorded before the spot is built so this street counts toward the barrel
  // total that prices it.
  if (street !== 'preflop' && table.toCallBB > 0) villainBetStreets.add(street);

  // What the table's own hand history knows that hero's vantage does not.
  //
  // The effective stack at the deal, from the roster rather than rebuilt from
  // chips behind plus what the hand has cost — the rebuild reads the wrong
  // seat once the opponent is all-in. The raise count before the flop, so a
  // 5-bet is not described and priced as a 3-bet. Opponents' bets and raises
  // on this street, so a villain raising another villain's bet is a raise and
  // not "a small bet". And whether the opponent being faced has acted yet, so
  // the river model does not call hero's first-to-act spot "checked to us".
  const roster = handHistory.startStacks();
  const heroStart = roster.get(table.heroIndex) ?? handStartStackBB;
  const villainStarts = villains.map((v) => roster.get(v.index) ?? 0).filter((v) => v > 0);
  const startEffectiveBB = heroStart > 0 && villainStarts.length ? round2(Math.min(heroStart, Math.max(...villainStarts))) : undefined;
  const streetRaises = street === 'preflop' ? undefined : handHistory.streetAggressiveActs(table.heroIndex);
  const villainActedThisStreet = focus
    ? handHistory.seatActed(focus.index) ||
      (table.toCallBB <= 0 && villainPosition !== null && isInPosition(heroPosition, villainPosition, seats))
    : undefined;

  return {
    hero,
    board,
    potBB: table.potBB,
    toCallBB: table.toCallBB,
    heroStackBB: table.heroStackBB,
    effectiveStackBB,
    position: heroPosition,
    seats,
    villains: Math.max(1, villains.length),
    // The dead money actually on the felt before anybody acts. The engine
    // infers preflop limpers from how far the pot exceeds it and assumed a
    // half-blind plus a blind; an ante table puts more than that in on every
    // hand, which read as a limper who was never there.
    deadBB: deadMoneyBB(table),
    // NOT rake-aware, deliberately, and this is the interesting negative
    // result of 2026-09-13.
    //
    // The engine can now price for the house (`Spot.rake`, and the two rates in
    // `evBet` that make a pot won before the flop untaxed). Switching it on
    // here looked obviously right: hero pays 21-26 bb/100 in rake and was
    // pricing every call against a pot it would only partly collect.
    //
    // Measured at a raked table on paired duplicate deals, a rake-aware hero
    // beat a rake-blind one by -6.0 +-5.0 bb/100 on one set of six seeds and
    // -1.0 +-1.7 on eight fresh ones, negative in 6 of those 8. At 0.05/0.1 it
    // was exactly 0.0 +-4.2. So it is somewhere between slightly harmful and
    // neutral, and nowhere a gain.
    //
    // The likely mechanism is two conservative biases compounding. `evBet`'s
    // own comment admits the model "assumes the hand goes to showdown after the
    // call, which understates the value of position and future streets" — so
    // marginal continues are already undervalued, and a rake haircut on top
    // folds hands that were mispriced in the same direction twice. Fix the
    // implied-odds side first; then this is worth switching on and measuring
    // again.
    //
    // Left wired end to end and under test so that day is cheap: pass
    // `MEASURED_RAKE` here and it is live.
    villainPosition,
    // Preflop the live bet is the aggression; postflop it is *remembered*.
    // "There is a bet to call right now" used to stand in for "they raised
    // before the flop", which handed a preflop caller who check-raised hero a
    // full opening range they never represented.
    villainWasAggressor: street === 'preflop' ? table.toCallBB > 0 : preflopAggressor === 'villain',
    // Somebody who put money in before the flop and is not driving the action
    // now is a caller — which is what hero raising and being called looks like.
    villainCalledPreflop: street !== 'preflop' && (table.toCallBB === 0 || heroRaisedPreflop),
    // Two ways to have been raised: over hero's own bet, or over another
    // villain's — the second used to read as one bet, bucketed by size.
    villainAggression: table.toCallBB > 0 ? (raisedOnHero || (streetRaises ?? 0) >= 2 ? 2 : 1) : 0,
    startEffectiveBB,
    preflopRaises: handHistory.preflopRaises(),
    streetRaises,
    villainActedThisStreet,
    // Counted here, where the price is live and the street is known. A Set, so
    // the several passes hero spends looking at one bet still count it once.
    villainBarrels: villainBetStreets.size,
    // What this particular opponent has actually been doing, when the setting
    // allows it and there is a name to look up. `estimateVillainRange` decides
    // whether the sample is worth anything; passing a thin read is harmless and
    // passing none at all is what the positional chart is for.
    villainObserved: settings.useOpponentReads && focus?.name ? observedOf(focus.name) : null,
    // Anyone still in after hero's re-raise called a 3-bet, and holds the
    // narrow range that implies — not an ordinary caller's.
    villainCalledThreeBet: street !== 'preflop' && heroThreeBetPreflop && heroRaisedPreflop,
    // The 1.05bb bar keeps other seats from reading a limp as a raise; the big
    // blind already has the blind in, so any live amount to call is one.
    facingPreflopRaise:
      street === 'preflop' && (heroPosition === 'BB' ? table.toCallBB > 0.01 : table.toCallBB > 1.05),
    facingThreeBet,
    heroWasAggressor: heroRaisedPreflop,
    heroBetPriorStreet:
      street === 'turn' ? heroBetStreet === 'flop' : street === 'river' ? heroBetStreet === 'turn' : false,
    // What this hand has already cost, off the same tracker the session log
    // records as heroCommittedBB. The commitment gate prices the hand's total,
    // not the action's increment — the catastrophes were sequences.
    committedBB: Math.max(0, handCommittedBB),
    style: settings.style,
    tuning: tuningFor(settings),
    bluff: settings.autopilot.bluff,
    readConfidence: 1,
    simIterations: settings.simIterations,
  };
}

/** Resolve the current spot and report what it would click, clicking nothing. */
export async function dryRun(): Promise<{ ok: boolean; message: string; detail: string[] }> {
  const settings = settingsRef();
  if (!stakeTable.isConnected()) return { ok: false, message: 'Not connected to a table.', detail: [] };

  const table = await stakeTable.read(settings.tableUsername);
  const hero = table.seats.find((s) => s.hero);

  if (table.turn !== 'ours') {
    // Report the candidates anyway. If the turn detection is itself the thing
    // that is wrong, "not your turn" is the least useful sentence available —
    // and resolving a plan as a dry run clicks nothing, so it costs a read.
    const probe = await stakeTable
      .act({ action: 'FOLD', preset: null, amount: null, dryRun: true })
      .catch(() => null);
    return {
      ok: false,
      message: `Not your turn (${table.turn}). Try again when the action is on you.`,
      detail: [
        `buttons: ${table.buttons.join(', ') || 'none'}`,
        ...(probe ? [`${probe.scanned} element(s) matched the button selector`, ...probe.probe.map((p) => `  ${p}`)] : []),
      ],
    };
  }
  if (!hero || hero.cards.length !== 2) {
    return { ok: false, message: 'Could not read both hole cards.', detail: [] };
  }
  if (!table.heroPosition) {
    // Report it rather than throwing: the warnings carry the dealer-element
    // class names, which is the thing that actually fixes it.
    return {
      ok: false,
      message: 'Could not work out your position — the dealer button was not found.',
      detail: [
        ...table.warnings,
        `seats: ${table.seats.filter((s) => !s.empty).map((s) => `${s.name}${s.dealer ? '(D)' : ''} bet ${s.betBB.toFixed(2)}bb`).join(', ')}`,
        `blinds ${table.smallBlind}/${table.bigBlind}, board ${table.board.join(' ') || '(preflop)'}`,
      ],
    };
  }

  const spot = buildSpot(table, settings, hero.cards);
  const decision = decide(spot);
  // Against the same preset list the live loop would use. A dry run that priced
  // the spot differently would be reporting a plan nobody is going to execute,
  // which is worse than not having one.
  const sizing = describeSizing(
    decision.action,
    decision.sizeBB,
    spot.potBB,
    decision.street,
    spot.effectiveStackBB,
    presetsFromLabels(table.presets) ?? undefined,
    table.toCallBB,
  );

  const outcome = await stakeTable.act({
    action: decision.action,
    preset: sizing.preset,
    amount: sizing.preset ? null : Number((sizing.exactBB * table.chipsPerBB).toFixed(2)),
    dryRun: true,
  });

  // What the humaniser would do to this exact spot. Sampled a handful of times
  // rather than once, because a single draw says nothing about a distribution
  // and the spread is the part worth checking before arming it.
  const h = settings.autopilot.humanize;
  const detail = [
    `hand: ${hero.cards.join(' ')}${table.board.length ? ` on ${table.board.join(' ')}` : ''}`,
    `pot ${table.potBB.toFixed(2)}bb, to call ${table.toCallBB.toFixed(2)}bb, ${(decision.confidence * 100).toFixed(0)}% confidence`,
    `sizing: ${sizing.instruction}`,
    `action buttons: ${outcome.available.join(', ') || 'none'}`,
    // Both lists, because the difference between them is the whole raise
    // problem: a preset on screen that could not be priced is one the mapper
    // will never offer, and it shows up here as the gap between the two lines.
    `sizing presets on screen: ${outcome.presets.join(', ') || 'none'}`,
    `presets understood: ${(presetsFromLabels(table.presets) ?? []).map((p) => p.label).join(', ') || 'none — falling back to the built-in list'}`,
    // With neither of these, a raise cannot be sized at all and the live loop
    // will take the All-In or drop to the passive line instead of planning a
    // preset the page never drew. That is the difference between a dry run that
    // predicts the click and one that describes a table nobody is looking at.
    `amount box on screen: ${table.hasBetInput ? 'yes' : 'no'}`,
    `${outcome.scanned} element(s) matched the button selector`,
    // The whole point of a dry run is to find out why a click will not land
    // before it matters, so the candidate list belongs here rather than only in
    // the log after a live session has already halted.
    ...outcome.probe.map((p) => `  ${p}`),
  ];

  if (h.enabled) {
    const preview = makeRng(h.seed || 0x5eed1234);
    const samples: number[] = [];
    let marginality = 0;
    for (let i = 0; i < 12; i++) {
      const t = thinkTime(
        {
          action: decision.action,
          street: decision.street,
          confidence: decision.confidence,
          equity: decision.equity,
          requiredEquity: decision.requiredEquity,
          potBB: spot.potBB,
          effectiveStackBB: spot.effectiveStackBB,
          // A settled, unrattled session: the spot's own difficulty, without
          // the warm-up or the wobble muddying what is being previewed.
          elapsedMin: 0,
          handsPlayed: h.warmupHands,
          tiltHandsLeft: 0,
        },
        h,
        preview,
      );
      samples.push(t.ms);
      marginality = t.marginality;
    }
    samples.sort((a, b) => a - b);
    const mid = samples[Math.floor(samples.length / 2)];
    detail.push(
      `think: ~${(mid / 1000).toFixed(1)}s typical, ${(samples[0] / 1000).toFixed(1)}–${(samples[samples.length - 1] / 1000).toFixed(1)}s over 12 draws ` +
        `(marginality ${marginality.toFixed(2)})`,
    );
    detail.push(
      `poll: ${pollDelay(settings.autopilot.intervalMs, h, preview)}ms this pass; ` +
        `size jitter ±${Math.round(h.sizeJitterPct * 100)}%; breaks ${h.breakEveryHands > 0 ? `every ~${h.breakEveryHands} hands` : 'off'}`,
    );
  } else {
    detail.push(`think: fixed ${settings.autopilot.actionDelayMs}ms — humanisation is off`);
  }

  // How often this spot would be played the other way. Sampled rather than
  // rolled once, since a single draw only says what happened this time.
  const m = settings.autopilot.mix;
  if (m.enabled) {
    const preview = makeRng(778899);
    const input = {
      action: decision.action,
      sizeBB: decision.sizeBB,
      ev: decision.ev,
      street: decision.street,
      potBB: spot.potBB,
      chartWeight: decision.chartWeight,
      alternatives: decision.alternatives,
    };
    let mixes = 0;
    let note = '';
    for (let i = 0; i < 200; i++) {
      const r = pickMixed(input, m, preview);
      if (r.mixed) mixes++;
      else if (!note) note = r.note;
    }
    detail.push(
      mixes > 0
        ? `mixing: this spot plays the alternative about ${Math.round((mixes / 200) * 100)}% of the time`
        : `mixing: always the best line here — ${note}`,
    );
  } else {
    detail.push('mixing: off — the best line, every time');
  }

  return {
    ok: outcome.ok,
    message: `${decision.action}${decision.sizeBB ? ` ${decision.sizeBB}bb` : ''} — ${outcome.message}`,
    detail,
  };
}

export function isRunning(): boolean {
  return running;
}
