/**
 * The contract between the Electron main process and the renderer.
 *
 * Every IPC handler returns `IpcResult` and never throws across the boundary
 * (kryptguidelines §4.3): a thrown error gets swallowed by Electron and the UI
 * cheerfully reports success for a no-op. Catch inside, return the result,
 * toast it.
 */

export interface IpcResult<T = void> {
  ok: boolean;
  message: string;
  data?: T;
}

export function ok<T>(data?: T, message = ''): IpcResult<T> {
  return { ok: true, message, data };
}

/**
 * `T = never` rather than `void`: a failure carries no data, and defaulting to
 * `never` makes `fail(...)` assignable to `IpcResult<anything>`. With `void`,
 * every handler that can both succeed with data and fail infers a useless
 * `IpcResult<Data> | IpcResult<void>` union and stops type-checking.
 */
export function fail<T = never>(message: string): IpcResult<T> {
  return { ok: false, message };
}

// ── Screen geometry ───────────────────────────────────────────────────────

/** Absolute virtual-screen rectangle in physical pixels. */
export interface ScreenRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Absolute virtual-screen point in physical pixels. */
export interface ScreenPoint {
  x: number;
  y: number;
}

// ── Table read ────────────────────────────────────────────────────────────

export interface CardRead {
  /** Card index 0..51, or -1 when unrecognised. */
  card: number;
  /** Match confidence 0..1. */
  confidence: number;
  /** Debug PNG of the crop, only populated when diagnostics are on. */
  cropPng?: string;
}

export interface NumberRead {
  value: number;
  raw: string;
  confidence: number;
}

/**
 * Whose turn it is, read off the action bar.
 *
 * `ours` means the client is showing Fold/Call/Raise — a real decision. Most
 * clients show a different, pre-action bar when it is someone else's turn, and
 * telling the two apart is what stops the app advising on a spot you cannot
 * act on.
 */
export type TurnState = 'ours' | 'theirs' | 'no-hand' | 'unknown';

/** The flattened table state the decision engine consumes. */
export interface TableRead {
  at: number;
  heroCards: CardRead[];
  boardCards: CardRead[];
  pot: NumberRead | null;
  heroStack: NumberRead | null;
  toCall: NumberRead | null;
  villainStacks: NumberRead[];
  /** Lowest confidence across everything the decision actually depends on. */
  confidence: number;
  warnings: string[];
  ms: number;

  /**
   * Set when the read is self-contradictory and must not be solved, with the
   * reason. Distinct from `warnings`, which are things worth saying about a
   * read that is still usable.
   */
  blocking: string | null;

  turn: TurnState;
  /** Hero's seat name, once the anchor has resolved one. */
  heroPosition: string | null;
  /** Opponents still holding cards, when the seats could be read. */
  liveVillains: number | null;
  /** True when hero's cards are dealt but still face down. */
  cardsFaceDown: boolean;
}

// ── Browser read path ─────────────────────────────────────────────────────
//
// The poker client turned out to be a hybrid: a canvas for the felt, with every
// value we need — names, stacks, bets, pot, blinds, buttons — layered on top as
// real DOM text. So the app reads the DOM over the DevTools Protocol instead of
// looking at pixels. Exact numbers, no calibration, no OCR.

export interface BrowserStatus {
  /** A browser is listening on the debugging port. */
  running: boolean;
  /** We hold an open CDP session to the Stake tab. */
  connected: boolean;
  /** The poker table's iframe context was found inside that tab. */
  frameFound: boolean;
  port: number;
  pageUrl: string | null;
  frameUrl: string | null;
  message: string;
  /** Path to the browser executable that will be launched. */
  browserPath: string | null;
}

export interface DomSeat {
  index: number;
  name: string;
  stackBB: number;
  betBB: number;
  /**
   * Which extraction strategy produced `betBB`, or null when nothing was
   * found. Zero-with-a-source is a check; zero-with-no-source is a miss, and
   * the two are otherwise indistinguishable in the logs.
   */
  betSource: string | null;
  /** The action badge printed on the seat — "Fold", "Call", "Raise". */
  lastAction: string | null;
  empty: boolean;
  folded: boolean;
  /** In this hand, as opposed to merely sitting at the table. */
  dealtIn: boolean;
  /** On the clock right now. */
  active: boolean;
  /**
   * On the clock according to the client's own turn timer.
   *
   * `active` above has never been true on the Stake client (its selectors do
   * not match), and the turn logic is built around that. This is the working
   * signal, added beside it rather than in place of it: it feeds the clock
   * the AI-access server reports and the think times the recorder writes,
   * and does not decide whose turn the autopilot thinks it is.
   */
  onClock?: boolean;
  /** Fraction of that seat's turn timer left (1 → 0); null when unread. */
  clockFill?: number | null;
  dealer: boolean;
  hero: boolean;
  position: string | null;
  cards: string[];
  /** Card elements that could not be read — face down, or mid-flip. */
  faceDown: number;
}

/**
 * A number on the table that looked like a bet and was not claimed by a seat.
 *
 * Kept because "no bet was read" has two completely different causes and the
 * logs could not tell them apart: either nothing on the page matched, or
 * something matched and the geometry turned it down. The first is a selector
 * that has gone stale, the second is a threshold that is too tight, and they
 * are fixed in opposite directions. This says which, from the recording, rather
 * than from another session spent guessing.
 */
export interface BetCandidate {
  classes: string;
  text: string;
  x: number;
  y: number;
  /** Distance to the closest seat, and to the middle of the table. */
  toSeat: number;
  toMiddle: number;
  /** The limits it was measured against, so a near miss is recognisable. */
  radius: number;
  potZone: number;
}

export interface DomTable {
  at: number;
  ms: number;
  tableId: string | null;
  seats: DomSeat[];
  seatCount: number;
  /** Players dealt into this hand. */
  dealtIn: number;
  heroIndex: number;
  heroPosition: string | null;
  board: string[];
  potBB: number;
  toCallBB: number;
  heroStackBB: number;
  /**
   * Whether `heroStackBB` came from a stack the client actually printed.
   *
   * An unread stack used to arrive here as `0`, which is also what a busted
   * stack looks like — so a read that simply failed booked the hand as a bust,
   * and the read that recovered booked a phantom win of the same size. The pair
   * cancels in the session net, which is why it survived so long; one 2026-08-15
   * export had 43.8% of its preflop-folded hands booked as real money that way.
   * Nothing may treat a stack of zero as real unless this is true.
   */
  heroStackReadable: boolean;
  /**
   * Hero has folded and is out of this hand.
   *
   * The loss ceiling depends on it. While hero is in the hand the pot bounds
   * what hero can lose, because every chip hero has risked is in it — but the
   * moment hero folds, the pot goes on growing on *other* players' money and
   * bounds nothing. A CrapsCruz713 export on 2026-08-16 still booked -96.5bb
   * and -128bb on hands whose only action was a preflop fold, because the pot
   * those hands reached was large enough to let the phantom bust through.
   */
  heroFolded: boolean;
  smallBlind: number;
  bigBlind: number;
  /**
   * Per-player ante in big blinds, 0 when the table spreads none.
   *
   * Carried because the engine infers preflop limpers from how far the pot
   * exceeds the dead money. Every caller assumed that was a small blind plus a
   * big blind, so an ante read as a limper who was not there.
   */
  anteBB: number;
  /** Table currency per big blind; every *BB field above is already divided. */
  chipsPerBB: number;
  /**
   * The blinds did not read on this pass and `chipsPerBB` is the last stake
   * that read at this table. Money on such a pass is in a believable unit but
   * an unverified one, so a run that sees it for long should say so.
   */
  blindsCarried?: boolean;
  turn: TurnState;
  buttons: string[];
  /**
   * The sizing preset buttons the client is actually showing, verbatim.
   *
   * Carried through rather than assumed. The sizing mapper used to match
   * against a hard-coded list of labels this client was *expected* to render,
   * and a preset resolved by guesswork is a preset that cannot be clicked.
   */
  presets: string[];
  /**
   * Whether the client is showing an enabled amount box right now.
   *
   * The other half of "can this raise actually be sized". Short-stacked, this
   * client drops the preset row *and* the box and offers a single All-In
   * instead — so a plan that types a number has nowhere to type it, exactly as
   * a plan that clicks a preset has nothing to click. Both have to be known
   * before a raise is planned, not discovered when the click fails.
   */
  hasBetInput: boolean;
  openButton: ScreenPoint | null;
  /**
   * True when the client is offering a way back in from a sit-out.
   *
   * This is the only marker there is for "seated, but not being dealt to": the
   * seat itself looks exactly as it does between hands, so a loop without this
   * flag cannot distinguish being benched from waiting, and simply waits until
   * the client takes the seat away.
   */
  sittingOut: boolean;
  /**
   * True when the player has ticked the client's own "Sit out" box.
   *
   * Distinct from `sittingOut`, and the loop treats them oppositely: a bench the
   * client imposed is undone, a sit-out the player asked for is obeyed.
   */
  sitOutRequested: boolean;
  /**
   * The "Deal Option" prompt's answers, when the client is showing it.
   *
   * It appears once the money is in with cards to come, over the top of the
   * table, on a five-second clock. Empty when there is no prompt.
   */
  dealOptions: { accept: string | null; decline: string | null } | null;
  /**
   * The client's "are you sure you want to fold?" dialog, when it is up.
   *
   * `canCheck` is the client telling us a free check is available — which is
   * also the client telling us the solver got the spot wrong, because folding
   * for nothing is never right.
   */
  confirmFold: { canCheck: boolean } | null;
  cardsFaceDown: boolean;
  warnings: string[];
  blocking: string | null;
  unknownCards: number;
  /** Bet-shaped numbers on the table that no seat claimed. Usually empty. */
  betCandidates: BetCandidate[];
  /** Tables mounted in the page, and how many are on screen. Normally 1 and 1. */
  tables: { total: number; visible: number };
  /**
   * Hand-scoped identity and state, held by the reader for the length of a
   * hand (shared/stake/handState.ts). Optional so other table sources need
   * not fill them in; the DOM reader always does.
   */
  hand?: DomHandState;
  /**
   * The turn clock as the client draws it: who it is on, the fraction left,
   * and — once the reader has watched the bar shrink for a moment — the time
   * left and the length of the whole clock (shared/stake/clock.ts). Seconds
   * are null until measured, never guessed. Only the DOM reader fills this.
   */
  clock?: {
    seat: number | null;
    fractionRemaining: number | null;
    remainingMs: number | null;
    deadlineAt: number | null;
    totalMs: number | null;
    observedSince: number | null;
  };
  /** Seconds on hero's time bank as the action bar prints it; null when it is not showing. */
  timeBankSec?: number | null;
}

export interface DomHandState {
  /** Krypt's own id for the hand: table, deal epoch and hand counter. Not the site's game id. */
  handId: string | null;
  handNumber: number;
  /** Every read gets the next number, whoever asked for it. */
  seq: number;
  /** Changes whenever anything a decision depends on changes. */
  stateHash: string;
  /** Identifies one decision point: hand, street, price, pot and stacks. */
  turnId: string | null;
  /** When the reader first saw this turn as hero's (ms since epoch), or null. */
  heroTurnSince: number | null;
  view: 'table' | 'no_table';
  phase: 'between_hands' | 'dealing' | 'betting' | 'showdown';
  dealerSeat: number;
  sbSeat: number;
  bbSeat: number;
  positionSource: 'markup' | 'chip' | 'blinds' | 'held' | null;
  positionsFrozen: boolean;
  heroIdentifiedBy: 'username' | 'held' | null;
  /** Run one first; two entries at a run-it-twice showdown. */
  boards: string[][];
  runItTwice: boolean;
  boardComplete: boolean;
  holeCardsComplete: boolean;
  /** The amount box's own limits, in bb, when it shows them. */
  betLimits: { minBB: number | null; maxBB: number | null } | null;
  /** Per seat index: what the seat is doing, and whether its name is a real one. */
  seatStatus: Record<number, { status: string; nameReadable: boolean }>;
}

/**
 * A card face the app has seen but cannot name yet.
 *
 * The client's cards are pure vector art — no text in the SVG at all — so they
 * are recognised by fingerprint rather than read. Rank and suit are separate
 * paths, which is what keeps this to 17 answers instead of 52: teach the app
 * every rank once and every suit once and the whole deck resolves.
 */
export interface UnknownCardView {
  key: string;
  rankKnown: boolean;
  suitKnown: boolean;
  /** The actual face, so the UI can show what it is asking about. */
  svgDataUri: string;
  source: string;
  seenAt: number;
  count: number;
}

export interface CardBookState {
  ranksKnown: number;
  suitsKnown: number;
  complete: boolean;
  missingRanks: string[];
  missingSuits: string[];
  unknown: UnknownCardView[];
}

// ── Autopilot ─────────────────────────────────────────────────────────────
//
// Read, solve, act, with nobody in between. Every setting below exists because
// the loop refuses rather than improvises: the interesting question is not what
// it does but what makes it stop.

// Re-exported so the renderer gets the humanisation contract from the same
// place as the rest of the settings, without reaching into the engine barrel.
export type { HumanizeSettings, HumanizePresetName, MixSettings } from './poker/humanize';
export { DEFAULT_HUMANIZE, DEFAULT_MIX, HUMANIZE_PRESETS } from './poker/humanize';
export type { BluffSettings } from './poker/bluff';
export { DEFAULT_BLUFF, BLUFF_MIN_LEVEL, BLUFF_MAX_LEVEL, bluffRelief, describeBluff } from './poker/bluff';

import type { HumanizeSettings, MixSettings } from './poker/humanize';
import { DEFAULT_HUMANIZE, DEFAULT_MIX } from './poker/humanize';
import type { BluffSettings } from './poker/bluff';
import { DEFAULT_BLUFF } from './poker/bluff';

export interface AutopilotSettings {
  /** How often to look at the table. */
  intervalMs: number;
  /** Pause between deciding and clicking, so the client has settled. */
  actionDelayMs: number;
  /** Below this, the loop stops instead of acting. */
  minConfidence: number;
  /** Stop once down this many big blinds from where the session started. */
  stopLossBB: number;
  /** Stop once up this many. 0 disables. */
  stopWinBB: number;
  /** Stop after this many hands. 0 disables. */
  maxHands: number;
  /** Stop after this long. 0 disables. */
  maxMinutes: number;
  /**
   * Let it stack off unattended. On by default since 2.8.0 — see the note on
   * `DEFAULT_AUTOPILOT` for why off strands a stack mid-hand.
   */
  allowAllIn: boolean;
  /**
   * What to answer when the client offers to run the board more than once.
   *
   * The choice is EV-neutral — the extra runs are dealt from the same remaining
   * deck, so equity does not move — and only lowers variance. `leave` lets the
   * prompt's own clock decide, which is what happened before this existed.
   *
   * `mixed` is the default, and the reason is not EV. Answering every prompt,
   * the same way, inside the same one-second window is the most mechanical
   * thing this loop does: it is the one decision in the game a real player is
   * openly inconsistent about, and it was the only one here nailed to a
   * constant. Every other timing choice in the app is drawn from a
   * distribution; so is this one now.
   */
  dealOption: DealOptionChoice;
  /**
   * Timing and sizing realism. Defined next to the model that consumes it
   * (shared/poker/humanize.ts) rather than here, because every number in it
   * only means something in terms of that model.
   *
   * With this off, `actionDelayMs` above is the whole delay story and the loop
   * behaves exactly as it did before humanisation existed.
   */
  humanize: HumanizeSettings;
  /**
   * Frequency play. Kept separate from `humanize` on purpose: everything in
   * there changes how an action arrives, and this is the only thing that
   * changes which action it is. It deserves its own switch and its own blame.
   */
  mix: MixSettings;
  /**
   * How willing the engine is to put money in without a hand.
   *
   * Off by default, and off is the engine exactly as it was before the dial
   * existed — replaying every recorded spot with it disabled moves none of
   * them. It is here rather than under the strategy profiles because it is a
   * preference about risk rather than a read on the game, and because a user
   * who wants to gamble should not have to build a profile to do it.
   *
   * The numbers behind the levels, and what the measured pool does about them,
   * live in shared/poker/bluff.ts. The short version: heads-up it is buying
   * something real, multiway it is not, and the top of the dial is not a
   * winning setting.
   */
  bluff: BluffSettings;
  /**
   * Usernames the loop refuses to play against. If any of them is dealt into
   * the hand, the run stops rather than acting — for avoiding a specific
   * regular, a friend, or a known bot. Matched case-insensitively against the
   * other seats only; hero's own seat is never a block, so blocking your own
   * table name does nothing to you.
   *
   * This is the visible, user-managed half. There is a second, built-in half
   * that lives in the main process and is deliberately not carried here — see
   * electron/system/blocklist.ts.
   */
  blockedPlayers: string[];
}

export type DealOptionChoice = 'accept' | 'decline' | 'leave' | 'mixed';

export type AutopilotStopKind =
  | 'manual'
  | 'stop-loss'
  | 'stop-win'
  | 'hand-limit'
  | 'time-limit'
  | 'low-confidence'
  | 'unknown-card'
  | 'bad-read'
  | 'all-in'
  | 'action-failed'
  | 'blocked-player'
  | 'table-change'
  /** Hero's stack reached zero. The app does not buy back in by itself. */
  | 'busted'
  /** Hero is no longer in the seat list — left, kicked, or moved. */
  | 'seat-lost'
  /** Nobody else has been seated for a full stretch; there is no game to wait for. */
  | 'table-empty'
  | 'error';

export interface AutopilotStop {
  kind: AutopilotStopKind;
  message: string;
  at: number;
}

export interface AutopilotState {
  running: boolean;
  startedAt: number | null;
  handsPlayed: number;
  actionsTaken: number;
  startStackBB: number;
  currentStackBB: number;
  netBB: number;
  /**
   * Table currency per big blind, carried purely so the UI can show money.
   *
   * The engine works in big blinds and must — a chart threshold in dollars is a
   * threshold that means something different at every stake. But nobody thinks
   * about their own session in blinds, so the display converts back at the last
   * possible moment. 0 when the blinds have not been read yet, which is the
   * signal not to print a figure rather than to print a wrong one.
   */
  chipsPerBB: number;
  lastAction: string;
  stopReason: AutopilotStop | null;
  /**
   * Epoch ms until which the loop is deliberately sitting out, or null. A break
   * is not a stop — nothing has gone wrong, and it resumes on its own.
   */
  pausedUntil: number | null;
  breaksTaken: number;
  /** How long it sat on the last decision, and why that long. */
  lastThinkMs: number;
  lastThinkKind: 'snap' | 'normal' | 'tank' | '';
  /** Spots played as the alternative rather than the best line. */
  mixedActions: number;
  /** Folds handed to the clock instead of clicked. */
  foldTimeouts: number;
  /** Hands left of the wobble after a big pot went the wrong way. */
  tiltHandsLeft: number;
  /**
   * The limits this session is actually running to, after shaping. Reported
   * separately from the settings because they are deliberately not the same
   * number, and a UI that showed the setting would be describing a session
   * that is not the one running.
   */
  shapedMaxHands: number;
  shapedMaxMinutes: number;
  /**
   * What the loop is currently waiting for, or '' when it is acting.
   *
   * Most passes end in an early return, and a running loop that shows nothing
   * is indistinguishable from a broken one.
   */
  waitingOn: string;
  /** Run-it-twice prompts answered this session. */
  dealPromptsAnswered: number;
  /**
   * How the session is going, beyond the running total.
   *
   * `preflopFolds / preflopSpots` is the tightness number — how often it gives
   * up before the flop — and it is the one figure that says at a glance whether
   * the charts are being applied to the position the reader thinks they are.
   * A bot folding 90% of its buttons is a bot whose seat is being misread.
   */
  preflopSpots: number;
  preflopFolds: number;
  /** Preflop spots where money went in voluntarily — calls and raises. */
  preflopVpip: number;
  /** Every action taken this session, counted by name. */
  byAction: Record<string, number>;
}

export const DEFAULT_AUTOPILOT: AutopilotSettings = {
  intervalMs: 900,
  actionDelayMs: 700,
  // Rejects decisions inside ~2 points of equity of being a coin flip, which is
  // about one in twelve. Small because confidence now measures the margin
  // rather than blending three constants — see the note in `decision.ts`.
  minConfidence: 0.1,
  stopLossBB: 100,
  stopWinBB: 200,
  maxHands: 200,
  maxMinutes: 120,
  // On by default since 2.8.0. Off, the switch is checked one action at a time
  // while getting stacked takes several: the engine commits most of a stack on
  // one street and the limits layer then refuses the last step, leaving chips
  // in the middle with no bot. Measured on the fleet's hands, 24 of 77 runs
  // with it off ended on that halt with about 37bb of pot equity stranded
  // each. The stop-loss is what bounds a session; this only decides whether a
  // hand already entered gets finished. Existing installs keep what they chose.
  allowAllIn: true,
  dealOption: 'mixed',
  humanize: { ...DEFAULT_HUMANIZE },
  mix: { ...DEFAULT_MIX },
  bluff: { ...DEFAULT_BLUFF },
  blockedPlayers: [],
};

// ── Engine ────────────────────────────────────────────────────────────────

export type RiskStyle = 'conservative' | 'balanced' | 'aggressive';

export interface AdvicePayload {
  id: string;
  at: number;
  read: TableRead;
  /** Structured decision from shared/poker/decision.ts, serialised. */
  decision: SerialisedDecision;
  /** Optional plain-English explanation, filled in on demand by the AI layer. */
  explanation?: string;
}

/**
 * The decision as it crosses IPC. Mirrors `Decision` from
 * shared/poker/decision.ts minus the non-serialisable bits.
 */
export interface SerialisedDecision {
  action: 'FOLD' | 'CHECK' | 'CALL' | 'BET' | 'RAISE' | 'ALL-IN';
  sizeBB: number;
  street: 'preflop' | 'flop' | 'turn' | 'river';
  equity: number;
  requiredEquity: number;
  ev: number;
  spr: number;
  outs: number;
  handLabel: string;
  villainRangeLabel: string;
  villainRangePercent: number;
  confidence: number;
  reasons: string[];
  alternatives: Array<{ action: string; sizeBB: number; ev: number; note?: string }>;
  exact: boolean;
  ms: number;
  heroCards: string[];
  boardCards: string[];
  potBB: number;
  toCallBB: number;
  stackBB: number;
  /** The action expressed as the buttons the client actually offers. */
  sizing: { instruction: string; preset: string | null; exactBB: number; drift: number };
}

/**
 * One pass of the auto-run loop, kept whether or not it produced advice.
 *
 * A validation run is only worth anything if the failures are counted too — a
 * loop that silently drops the reads it could not make looks flawless right up
 * until you rely on it.
 */
export interface RunEntry {
  at: number;
  outcome: 'advice' | 'not-your-turn' | 'no-hand' | 'blocked' | 'error' | 'unchanged';
  reason: string;
  action?: string;
  sizeBB?: number;
  street?: string;
  heroCards?: string[];
  confidence?: number;
  ms: number;
}

export interface RunStats {
  total: number;
  byOutcome: Record<string, number>;
  advice: number;
  /** Reads that produced advice, as a share of passes where it was hero's turn. */
  successRate: number | null;
  avgConfidence: number | null;
  since: number | null;
}

export interface EngineStatus {
  listening: boolean;
  analysing: boolean;
  /** A live CDP session to the table. The whole precondition for reading. */
  connected: boolean;
  handsThisSession: number;
  lastAdviceAt: number | null;
  overlayVisible: boolean;
}

/**
 * A HUD window's own placement and appearance.
 *
 * The advice HUD predates this and keeps its flat `overlay*` fields; anything
 * added since uses this shape, because two windows with identical needs should
 * not have two spellings of the same six settings.
 */
export interface HudSettings {
  enabled: boolean;
  /** -1/-1 is "never placed" — not `< 0`, since monitors can sit at negatives. */
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  /** Content zoom, independent of the box. */
  scale: number;
  /** Locked = click-through. Unlock to drag and resize. */
  locked: boolean;
  contentProtection: boolean;
}

export const DEFAULT_THOUGHT_HUD: HudSettings = {
  enabled: false,
  x: -1,
  y: -1,
  // Portrait, near enough 9:16, because this is meant to stand beside the
  // table rather than sit on top of it — a wide box either covers the felt or
  // shows two lines of a stream you are trying to watch scroll.
  width: 380,
  height: 676,
  opacity: 0.92,
  scale: 1,
  locked: true,
  contentProtection: false,
};

/**
 * One line of the autopilot's reasoning, as it happens.
 *
 * The loop already knew all of this — it was going to the log file, one
 * `logger.warn` at a time, where it is neither live nor readable while a hand
 * is being played. Structured instead, so the second HUD can show what the bot
 * is doing *while* it does it rather than after the fact.
 */
export interface AutopilotThought {
  id: string;
  at: number;
  /**
   * What kind of moment this was. Drives the colour and the icon, and lets the
   * console be filtered down to just the decisions when it gets busy.
   */
  kind: 'read' | 'think' | 'decide' | 'act' | 'wait' | 'skip' | 'stop';
  /** One line, always present, readable on its own. */
  headline: string;
  /** Supporting lines — the solver's reasons, the buttons it pressed. */
  detail?: string[];
  tone?: 'neutral' | 'good' | 'warn' | 'bad';

  // The spot, when there is one to describe.
  street?: string;
  heroCards?: string[];
  board?: string[];
  action?: string;
  sizeBB?: number;
  potBB?: number;
  toCallBB?: number;
  equity?: number;
  requiredEquity?: number;
  confidence?: number;
  /** How long it sat on this decision, and why that long. */
  thinkMs?: number;
  thinkKind?: string;
  /** True when the alternative was played instead of the best line. */
  mixed?: boolean;
}

export type PokerEvent =
  | { type: 'status'; status: EngineStatus }
  | { type: 'advice'; advice: AdvicePayload }
  | { type: 'analysing' }
  | { type: 'error'; message: string }
  | { type: 'log'; at: number; level: 'info' | 'warn' | 'error'; line: string }
  /** The autopilot acted, or stopped. Pushed rather than polled so a halt is immediate. */
  | { type: 'autopilot'; state: AutopilotState }
  /** A line of the autopilot's reasoning, for the thought console. */
  | { type: 'thought'; thought: AutopilotThought }
  /**
   * The settings changed somewhere other than this window — an AI client
   * activating a profile, say. Pushed so no page keeps a stale copy that a
   * later save would write back over the change.
   */
  | { type: 'settings'; settings: AppSettings };

// ── Hand history ──────────────────────────────────────────────────────────

export interface HandRecord {
  id: string;
  at: number;
  street: string;
  heroCards: string[];
  boardCards: string[];
  potBB: number;
  action: string;
  sizeBB: number;
  equity: number;
  ev: number;
  confidence: number;
  handLabel: string;
  /** Set when the user tells the app what they actually did. */
  followed?: boolean | null;
}

/**
 * One autopilot run, from the moment it was started to the moment it stopped.
 *
 * The per-hand history answers "what did it do"; this answers "when did it run,
 * and how did that go" — which is the question you actually have after leaving
 * it unattended for six hours. Kept separate from the recorder's JSONL because
 * that is a forensic log measured in megabytes, and a list of runs has to be
 * cheap enough to render on a tab.
 *
 * `id` is the recorder's session id, so a row here points straight at the
 * session folder holding the full trace of the same run.
 */
export interface RunRecord {
  id: string;
  startedAt: number;
  /**
   * Null while the run is still going — and also the marker for a run the app
   * never got to close, which `runHistory` repairs on the next launch rather
   * than leaving as a row that claims to be running forever.
   */
  endedAt: number | null;
  hands: number;
  actions: number;
  startStackBB: number;
  endStackBB: number;
  netBB: number;
  /** Table currency per big blind, so the UI can show money. 0 when unread. */
  chipsPerBB: number;
  breaksTaken: number;
  mixedActions: number;
  seats: number;
  blinds: string;
  /** How it ended: the stop kind and the message shown at the time. */
  stopKind: string | null;
  stopMessage: string | null;
}

// ── Strategy profiles ─────────────────────────────────────────────────────

/**
 * A named set of the numbers that decide how the engine plays.
 *
 * These were constants in `decision.ts`, reachable only by editing the source:
 * three ternaries on the risk style, one of which ("aggressive") moved the
 * value gate but did nothing at all to whether hero continues against a bet —
 * which is the half most people mean by aggressive. A profile is those numbers
 * pulled out where they can be seen, changed, saved and compared.
 *
 * Ranges are deliberately narrower than the maths allows. A `preflopGate` of 0
 * plays every hand dealt and a `villainTightness` of 0 believes nothing anybody
 * does; both are legal arithmetic and neither is poker, so the sliders stop
 * short of them.
 */
export interface StrategyProfile {
  id: string;
  name: string;
  /** Built-ins cannot be edited or deleted — copy one to start your own. */
  builtIn?: boolean;
  /** Opening range shift: negative opens wider, positive tighter. See openRange. */
  openShift: number;
  /** Equity a made hand needs before betting or raising for value. */
  valueGate: number;
  /** How much better than checking a bet must look, as a fraction of the pot. */
  betMargin: number;
  /** How hard a villain's range narrows when they bet. Lower = trust bets less. */
  villainTightness: number;
  /**
   * What an isolation raise over limpers is raised to, in big blinds, before
   * adding one per limper. Optional so every profile saved before 2026-09-13
   * keeps playing exactly as it did; absent means the historical 2.5.
   */
  isoBase?: number;
  /**
   * How much wider the blinds defend: 0 is the historical fixed range, 1 and 2
   * step out along curated tiers, and a table of four seats or fewer gets one
   * step free. Absent means 0, so every profile saved before this existed is
   * unchanged.
   */
  blindDefence?: number;
  /** How hard the preflop flatting range tightens as the open grows, 0..1. */
  raiseSizeSense?: number;
  /** How often a monster checks back with the initiative heads-up, 0..0.6. */
  slowplay?: number;
  /** How far the open range tightens into a field measured loose, 0..1. Absent means 0 — never. */
  fieldSense?: number;
  /** How hard hero folds strong hands the value half of a line has beaten, 0..1. */
  trapAwareness?: number;
  /**
   * How hard to play the opponent rather than the average opponent, 0..1.
   * Requires `useOpponentReads` as well. Absent means 0.
   */
  exploit?: number;
  /**
   * Preflop ranges of the user's own, laid over the charts in force while this
   * profile is live. Keyed by chart slot (see `CHART_KEYS` in
   * shared/poker/charts.ts), valued by range notation ("22+, A2s+, KTs+,
   * AJo:0.5"). A slot not listed keeps the served or shipped chart. Absent on
   * every profile saved before 2026-09-28. Written mostly by an AI through the
   * MCP tools; validated on the way in, and part of the strategy hash.
   */
  charts?: Record<string, string>;
}

// ── AI access (MCP) ───────────────────────────────────────────────────────

/**
 * The Model Context Protocol server the app can run for an outside AI: Cursor,
 * Claude Code, Claude Desktop, Codex or anything else that speaks MCP.
 *
 * Off by default. Local only — it binds 127.0.0.1 and refuses any request
 * without the bearer token, which the AI Access page shows and can rotate.
 * Reading the table, solving spots and authoring strategies need nothing else;
 * pressing buttons and starting the autopilot additionally need `allowActions`
 * and a licence, because those move money.
 */
export interface McpSettings {
  enabled: boolean;
  port: number;
  /** Bearer token. Generated on first use; blank means "make one". */
  token: string;
  /** May a connected AI fold, call, bet, raise and start or stop the autopilot. */
  allowActions: boolean;
  /** May a connected AI create, edit, delete and activate strategy profiles. */
  allowStrategyEdits: boolean;
  /**
   * May a connected AI list open windows, point the screen reader at one and
   * take pictures of it (the `vision_*` set-up tools). Off by default: with it
   * on, the AI can look at ANY window on this computer, not only a poker
   * table, because "which window is the table" is exactly what it is choosing.
   */
  allowScreenCapture: boolean;
}

export const DEFAULT_MCP: McpSettings = {
  enabled: false,
  port: 47331,
  token: '',
  allowActions: false,
  allowStrategyEdits: true,
  allowScreenCapture: false,
};

/** What the AI Access page shows about the server. */
export interface McpStatus {
  enabled: boolean;
  listening: boolean;
  port: number;
  /** The endpoint an HTTP-capable client connects to. */
  url: string;
  /** The stdio bridge script, for clients that only spawn a command. */
  bridgePath: string;
  token: string;
  /** Requests handled since the app started. */
  calls: number;
  lastCallAt: number | null;
  /** The client's self-reported name from its initialize handshake. */
  lastClient: string | null;
  /** Why the server is not listening, when it should be. */
  error: string | null;
  allowActions: boolean;
  allowStrategyEdits: boolean;
  allowScreenCapture: boolean;
}

/**
 * The three built-ins, matching what the risk styles have always meant, so an
 * install that never opens this panel plays exactly as it did.
 *
 * Aggressive is the one that changes: it now also loosens `villainTightness`,
 * because playing back at aggression is what the word is supposed to mean and
 * the old setting did not touch it.
 */
export const BUILT_IN_PROFILES: StrategyProfile[] = [
  { id: 'tight', name: 'Tight', builtIn: true, openShift: 1, valueGate: 0.68, betMargin: 0.08, villainTightness: 1 },
  { id: 'balanced', name: 'Balanced', builtIn: true, openShift: 0, valueGate: 0.61, betMargin: 0.03, villainTightness: 1 },
  { id: 'aggressive', name: 'Aggressive', builtIn: true, openShift: -1, valueGate: 0.55, betMargin: 0, villainTightness: 0.8 },
  // ── Wander ──────────────────────────────────────────────────────────────
  //
  // The grind profile: see more flops, then get away from the ones that turn
  // into traps. It is the first profile to use the four behavioural knobs, and
  // every one of them is there for a measured reason rather than a feel.
  //
  //   openShift -1       ~21% VPIP to ~24%, taken entirely from late-position
  //                      opens and isolation. NOT from cold-calling: flatting
  //                      with four players behind measured -1012 bb/100 over 21
  //                      hands in this dataset while raising the same seats
  //                      measured +131 over 87, so the extra volume comes from
  //                      the side of the ledger that pays.
  //   blindDefence 1     the blinds stop defending a three-handed table on
  //                      nine-max ranges. Fixes the recorded A9s fold in the
  //                      small blind at 39.9% equity against a 33.3% price.
  //   raiseSizeSense 1   a 5bb open no longer buys the same flatting range as a
  //                      2.5bb one.
  //   slowplay 0.35      about a third of the monsters that qualify check back,
  //                      which a bot opening wider needs because it arrives with
  //                      them more often against players who have watched it bet
  //                      every good hand it has ever had.
  //   trapAwareness 0    OFF, and this is the one that did not survive its own
  //                      measurement. The knob exists and the slider works, but
  //                      the default is 0 because at 1 it measured -3.3 +-2.0
  //                      bb/100 over 40,000 paired deals — resolved, not
  //                      borderline — and there is no usable middle: at 0.5 it
  //                      touches 13 deals in 40,000 against 162 at 1, so the
  //                      setting is effectively binary.
  //
  //                      The likely fault is the bar, not the idea. The gate
  //                      asks hero to beat 30-45% of the VALUE-ONLY slice,
  //                      which excludes every bluff from the denominator. That
  //                      is the right question for a bluff-catcher facing a
  //                      second barrel — the case the original gate was built
  //                      for, and which still runs — and much too strict for
  //                      two pair facing one bet, where beating 44% of pure
  //                      value is an ordinary call. Rebuilding it against the
  //                      continuing range, bluffs included and weighted by the
  //                      pool's measured value-heaviness, is the open task.
  //
  //                      Caveat worth keeping: the simulator's villains bet by
  //                      measured frequency, so "money this big means value" is
  //                      false there by construction, while this pool's barrels
  //                      measure value-heavy. The sim may well under-rate this
  //                      knob. That is a reason to test it in the field with the
  //                      slider, not a reason to make it a default.
  //
  // Everything else is Balanced, deliberately: five changed numbers is already
  // more than one round of data can attribute, and holding the rest still is
  // what makes the comparison mean anything.
  {
    id: 'wander',
    name: 'Wander',
    builtIn: true,
    openShift: -1,
    valueGate: 0.61,
    betMargin: 0.03,
    villainTightness: 1,
    isoBase: 2.5,
    blindDefence: 1,
    raiseSizeSense: 1,
    slowplay: 0.35,
    trapAwareness: 0,
  },
  // ── Anchor ──────────────────────────────────────────────────────────────
  //
  // The low-variance grinder, for bigger stakes and bankrolls that cannot ride
  // out a loose bot's swings. Same trap-avoidance and raise-size sense as
  // Wander — those are corrections, not a style — but tight rather than wide,
  // never slowplaying, and demanding a real edge before it puts money in.
  //
  // Not called "GTO", and the name is the honest part. This engine is curated
  // charts plus a Monte-Carlo equity solve; it has no equilibrium, no balanced
  // frequencies and no node-locking, so no profile it can express is a game
  // -theory-optimal strategy. What this one is: tight, patient, hard to trap,
  // and the lowest-variance thing the engine can play.
  {
    id: 'anchor',
    name: 'Anchor',
    builtIn: true,
    openShift: 1,
    valueGate: 0.66,
    betMargin: 0.06,
    villainTightness: 1,
    isoBase: 2.5,
    blindDefence: 0,
    raiseSizeSense: 1,
    slowplay: 0,
    // Off for the same measured reason as Wander's, above.
    trapAwareness: 0,
    exploit: 0,
  },
  // ── Predator ────────────────────────────────────────────────────────────
  //
  // The exploit profile, and the first one that plays the player instead of
  // the average player.
  //
  // Every profile above resizes villain's range from their VPIP, which is why
  // opponent reads have never changed anything: measured across the 2026-09-13
  // exports they moved 7 decisions of 331 and 0 of 252 preflop. The reason is
  // not the plumbing, it is the quantity. This pool's VPIP runs 16.7% at the
  // first quartile and 35.7% at the third with the chart sitting in the middle,
  // so knowing a player is 27% instead of 24% changes a range width by three
  // points and a decision by nothing.
  //
  // What DOES vary is how they respond, and the recorder has been collecting it
  // all along and throwing it away:
  //
  //   fold-to-c-bet   p25 37.5%  median 50.0%  p75 62.5%
  //
  // A 25-point spread there is the difference between a bluff that prints and a
  // bluff that donates, and nothing in the engine could see it. `exploit` wires
  // it to hero's fold equity, heads-up, clamped to 20 points either side of the
  // model.
  //
  // Went-to-showdown was wired to the value gate as well and measured at zero
  // spots moved out of eighteen, so it was cut — see the note by `valueGate`.
  // One read that works beats two that are advertised.
  //
  // Balanced's preflop, exactly. The first cut of this profile tightened it —
  // "the narrower the range, the more of the postflop sample is spots where the
  // read has something to say" — and that reasoning was simply wrong. A read
  // only pays when hero is in a pot, and measured over 30,000 paired deals the
  // tighter base ran 1.3 bb/100 BEHIND Balanced while the exploit knob was
  // worth 1.4 ahead: the preflop tightening gave back everything the exploit
  // gained and a little more.
  //
  // `raiseSizeSense` is off here for the same reason. It is what made the first
  // cut tighter (VPIP 20.5 against Balanced's 21.6) and it measured −0.4 bb/100
  // six-handed and −2.1 three-handed. Wander keeps it because Wander is a
  // volume profile that can afford to fold a flat; this one cannot.
  //
  // Requires "Use opponent reads" to be on; with it off this is Tight with
  // raise-size sense. Both facts are in `strategyHash`, so an exploiting
  // session can never pool with a non-exploiting one.
  {
    id: 'predator',
    name: 'Predator',
    builtIn: true,
    openShift: 0,
    valueGate: 0.61,
    betMargin: 0.03,
    villainTightness: 1,
    isoBase: 2.5,
    // Kept: neutral in the sim (+0.8 six-handed, +0.3 three-handed) and it is
    // what fixes the recorded A9s fold, which the engine's own equity solve
    // refuted at the time.
    blindDefence: 1,
    raiseSizeSense: 0,
    slowplay: 0,
    trapAwareness: 0,
    exploit: 1,
  },
];

/** Bounds every profile is clamped to, and what the sliders offer. */
export const PROFILE_LIMITS = {
  openShift: { min: -2, max: 2, step: 1 },
  valueGate: { min: 0.45, max: 0.85, step: 0.01 },
  betMargin: { min: 0, max: 0.15, step: 0.005 },
  villainTightness: { min: 0.5, max: 1, step: 0.05 },
  isoBase: { min: 2.5, max: 7, step: 0.5 },
  blindDefence: { min: 0, max: 2, step: 1 },
  raiseSizeSense: { min: 0, max: 1, step: 0.1 },
  slowplay: { min: 0, max: 0.6, step: 0.05 },
  trapAwareness: { min: 0, max: 1, step: 0.1 },
  exploit: { min: 0, max: 1, step: 0.1 },
  fieldSense: { min: 0, max: 1, step: 0.1 },
} as const;

// ── Licensing ─────────────────────────────────────────────────────────────

/**
 * What the UI is told about the licence. Never carries the key or the token —
 * only the machine's short hwid for display, and enough to explain the state.
 */
export interface LicenseStatus {
  licensed: boolean;
  product: string;
  reason: 'ok' | 'no_license' | 'expired_or_invalid';
  /** First 16 chars of the machine hash, for display and support only. */
  hwid: string;
  plan: string | null;
  expiresAt: string | null;
  maxSeats: number | null;
  activations: number | null;
  /** Whether the server confirmed recently enough that a run may start. */
  fresh: boolean;
}

export interface SessionStats {
  hands: number;
  byAction: Record<string, number>;
  avgEquity: number;
  avgEv: number;
  avgConfidence: number;
  followedRate: number | null;
}

// ── Settings ──────────────────────────────────────────────────────────────

export type AiProvider = 'anthropic' | 'openai' | 'none';

export interface AppSettings {
  /** Global accelerator that triggers a read+solve. */
  analyseHotkey: string;
  /** Toggles the HUD without leaving the game. */
  overlayHotkey: string;
  /** Re-reads continuously instead of waiting for the hotkey. */
  autoWatch: boolean;
  autoWatchIntervalMs: number;
  style: RiskStyle;
  seats: number;
  /** Hero seat, used for preflop chart lookup. */
  heroPosition: string;
  simIterations: number;

  overlayEnabled: boolean;
  overlayOpacity: number;
  overlayScale: number;
  overlayX: number;
  overlayY: number;
  /** Hides the HUD from OBS and other capture software. */
  overlayContentProtection: boolean;
  /**
   * The HUD's box, in screen pixels. Separate from `overlayScale`, which zooms
   * the contents: one is "give me more room", the other is "make it bigger",
   * and they used to be the same setting — where turning it up only added
   * empty space around the same-sized text.
   */
  overlayWidth: number;
  overlayHeight: number;
  /**
   * Locked means click-through, which is the normal state and also the reason
   * the HUD could never be moved: the drags went to the poker client
   * underneath. Unlock to drag and resize it, then lock it again.
   */
  overlayLocked: boolean;

  /** The second HUD: what the autopilot is thinking, as it thinks it. */
  thoughtHud: HudSettings;

  /**
   * Clicks the client's "Open" prompt so the hole cards are face up before a
   * read. It takes no game action — no chips move and no opponent learns
   * anything — so it defaults on, but it is still a real interaction with the
   * table and gets its own switch.
   */
  autoOpenCards: boolean;
  /**
   * Keep a few pictures of the table window when the Any Site reader is set up
   * or stops being able to read it. They stay in the data folder — nothing is
   * uploaded — and go into a problem report only when the user makes one. On by
   * default because a report without a picture of the table usually cannot be
   * acted on; a switch because a picture shows the user's cards and stack.
   */
  diagnosticScreenshots: boolean;
  /** Only publish advice when the action bar says it is actually hero's turn. */
  adviseOnlyOnTurn: boolean;

  /** Your screen name at the table — how your seat is found in the DOM. */
  tableUsername: string;
  /** DevTools port for the app's own browser instance. */
  browserPort: number;
  /** Browser executable; blank means "find Chrome, Edge or Brave". */
  browserPath: string;
  /**
   * Opened when the app launches the browser, and the site the reader attaches
   * to — its hostname is what identifies the right tab.
   */
  tableUrl: string;
  /**
   * Pattern matching the origin that serves the poker client itself.
   *
   * The table is a cross-origin iframe from a white-label provider rather than
   * the casino's own page, so this is what actually has to be found. Kept as a
   * defaulted setting instead of a constant, but deliberately not exposed in
   * the UI: the default is right for every EvenBet site, and a mistyped
   * expression here breaks connection in a way that looks like the table is
   * missing. Edit settings.json directly if a site ever needs it.
   */
  pokerOrigin: string;

  /**
   * Size villain ranges from what each player has actually been doing, rather
   * than from the chart for their seat.
   *
   * The charts assume opponents who play correctly. At these stakes many do
   * not, and the recorded book has had players entering 78 per cent of pots
   * next to others entering 7 — modelling both with a button-opening range gets
   * both wrong. Off restores the pure-chart behaviour, which is also the
   * behaviour every recorded session before this setting existed was played
   * under, so it is the setting to turn off when comparing against them.
   *
   * Off by default, and deliberately so: the Tier-2 dataset rule is that
   * opponent stats are record-only, so every measured session plays the same
   * strategy regardless of who sat down. Widening a loose player's *arrival*
   * range by VPIP also inflates hero equity in exactly the spots that stack
   * hero — a 78%-VPIP player who jams is not jamming 78% of hands. Turning
   * this on mid-validation makes the sessions incomparable; the session log
   * records which setting each run played under.
   */
  useOpponentReads: boolean;

  /** Unattended play. Never starts on its own. */
  autopilot: AutopilotSettings;
  /** Global accelerator that halts the loop instantly, from anywhere. */
  panicHotkey: string;

  aiProvider: AiProvider;
  anthropicApiKey: string;
  openaiApiKey: string;

  /**
   * Saved strategy profiles, and which one is live.
   *
   * `activeProfileId` falling back to the risk style is deliberate: an install
   * that predates profiles, or one whose active profile was deleted, keeps
   * playing to its style rather than reverting to something it never chose.
   */
  strategyProfiles: StrategyProfile[];
  activeProfileId: string;

  /** The MCP server for outside AI clients. See `McpSettings`. */
  mcp: McpSettings;

  launchAtStartup: boolean;
  responsibleUseAccepted: boolean;
  onboardingComplete: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  analyseHotkey: 'Alt+Space',
  overlayHotkey: 'Alt+H',
  // On by default. The hotkey stays as the manual re-check, but an assistant
  // that needs a keypress per decision is one you stop reaching for — and a
  // DOM read costs milliseconds, so there is nothing to save by waiting.
  autoWatch: true,
  autoWatchIntervalMs: 1200,
  style: 'aggressive',
  seats: 6,
  heroPosition: 'BTN',
  simIterations: 15000,

  overlayEnabled: true,
  overlayOpacity: 0.95,
  overlayScale: 1,
  overlayX: -1,
  overlayY: -1,
  overlayContentProtection: false,
  overlayWidth: 400,
  overlayHeight: 210,
  overlayLocked: true,

  thoughtHud: { ...DEFAULT_THOUGHT_HUD },

  autoOpenCards: true,
  diagnosticScreenshots: true,
  adviseOnlyOnTurn: true,

  tableUsername: '',
  browserPort: 9333,
  browserPath: '',
  tableUrl: 'https://stake.us/casino/games/poker',
  pokerOrigin: 'poker-server\\.com',
  useOpponentReads: false,
  autopilot: { ...DEFAULT_AUTOPILOT },
  panicHotkey: 'Alt+X',

  aiProvider: 'anthropic',
  anthropicApiKey: '',
  openaiApiKey: '',

  // Empty: the built-ins are not copied in, so a later change to them reaches
  // existing installs. Only profiles the user made are stored here.
  strategyProfiles: [],
  // Aggressive: +7.5 +-4.1 bb/100 over Balanced on 40,000 paired deals, and
  // better at both a loose and a tight pool. Changed 2.6.0; every earlier
  // install keeps whatever it had, and the Strategy page offers the switch.
  activeProfileId: 'aggressive',

  mcp: { ...DEFAULT_MCP },

  launchAtStartup: false,
  responsibleUseAccepted: false,
  onboardingComplete: false,
};

// ── Diagnostics ───────────────────────────────────────────────────────────

// ── Session recording and opponent reads ──────────────────────────────────

export interface SessionSummary {
  id: string;
  startedAt: number;
  bytes: number;
  events: number;
  snapshots: number;
}

export interface OpponentView {
  name: string;
  hands: number;
  vpipHands: number;
  pfrHands: number;
  foldedHands: number;
  postflopAggHands: number;
  sawFlopHands: number;
  maxBetBB: number;
  /** Hands where they turned their cards over. */
  showdowns: number;
  /** What they actually held, most recent last. The only ground truth here. */
  shown: Array<{ at: number; cards: string[]; board: string[] }>;
  firstSeen: number;
  lastSeen: number;
  /** 0..1, or null when the sample is too small to mean anything. */
  vpip: number | null;
  pfr: number | null;
  confidence: 'none' | 'thin' | 'usable' | 'solid';
  label: string | null;
}

/** The handful of things worth checking when a read is not happening. */
export interface DiagnosticsReport {
  /** A live CDP session to the table. */
  browser: boolean;
  /** Every rank and suit is in the card book. */
  cardBook: boolean;
  lastReadMs: number | null;
  lastSolveMs: number | null;
}

export interface LogLine {
  at: number;
  level: 'info' | 'warn' | 'error';
  line: string;
}
