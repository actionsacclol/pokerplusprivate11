/**
 * The engine: read the table, solve the spot, publish the answer.
 *
 * Everything expensive lives behind one `analysing` guard. The hotkey can be
 * mashed and auto-watch can tick while a solve is in flight; both are dropped
 * rather than queued, because by the time a queued read finished the table
 * would have moved on and the advice would be for a spot that no longer exists.
 *
 * This reads the client's own DOM over the debugging protocol and nothing else.
 * There was a second path that read pixels — screen capture, OCR, per-client
 * region calibration and card templates — kept for clients whose values are not
 * in the DOM. It is gone: it was a second implementation of every read in the
 * app, it needed a two-minute setup per user before the first hand, and it
 * carried two native dependencies for the sake of a fallback nobody selected.
 *
 * The engine also used to be able to click. That is what the autopilot is for,
 * and having a second, half-finished actor living in the advisor — one that
 * could fold and call but not raise, and only against calibrated coordinates —
 * blurred the only line in this app worth keeping sharp. Advice goes on the
 * HUD; nothing here touches the mouse.
 */

import type {
  AdvicePayload,
  AppSettings,
  DomTable,
  EngineStatus,
  PokerEvent,
  RunEntry,
  RunStats,
  SerialisedDecision,
  TableRead,
} from '@shared/types';
import { formatCard, isValidCardSet } from '@shared/poker/cards';
import type { ObservedVillain, Position } from '@shared/poker/charts';
import { tuningFor } from '@shared/poker/profiles';
import { decide, streetOf, type Spot } from '@shared/poker/decision';
import { describeSizing } from '@shared/poker/sizing';
import * as history from './handHistory';
import { logger } from './logger';
import * as opponents from './opponents';
import * as overlay from './overlay';
import * as recorder from './recorder';
import * as stakeTable from './stakeTable';

/** Runtime context the user adjusts from the Table page. Not persisted. */
export interface HandContext {
  /** Opponents still in the hand. Overrides seat detection when > 0. */
  villains: number;
  facingThreeBet: boolean;
  villainPosition: Position | null;
  /** Villain has raised (not just bet) on this street. */
  villainRaised: boolean;
}

const DEFAULT_CONTEXT: HandContext = {
  villains: 1,
  facingThreeBet: false,
  villainPosition: null,
  villainRaised: false,
};

type Emit = (event: PokerEvent) => void;

let emit: Emit = () => {};
let settingsRef: () => AppSettings = () => ({}) as AppSettings;

let listening = false;
let analysing = false;
let handsThisSession = 0;
let lastAdviceAt: number | null = null;
let lastSignature = '';
let watchTimer: NodeJS.Timeout | null = null;
let context: HandContext = { ...DEFAULT_CONTEXT };
let lastAdvice: AdvicePayload | null = null;
let lastReadMs: number | null = null;
let lastSolveMs: number | null = null;
/** Last DOM read, kept so the Table page can show the raw state it solved. */
let lastDomTable: DomTable | null = null;

export function latestTable(): DomTable | null {
  return lastDomTable;
}

export function init(emitter: Emit, getSettings: () => AppSettings): void {
  emit = emitter;
  settingsRef = getSettings;
}

export function getContext(): HandContext {
  return { ...context };
}

export function setContext(patch: Partial<HandContext>): HandContext {
  context = {
    ...context,
    ...patch,
    villains: Math.max(1, Math.min(8, Math.round(patch.villains ?? context.villains))),
  };
  return getContext();
}

export function resetContext(): HandContext {
  context = { ...DEFAULT_CONTEXT };
  return getContext();
}

export function status(): EngineStatus {
  return {
    listening,
    analysing,
    // The whole precondition. There is nothing to calibrate and no templates to
    // teach — either there is a live connection to the table or there is not.
    connected: stakeTable.isConnected(),
    handsThisSession,
    lastAdviceAt,
    overlayVisible: overlay.isVisible(),
  };
}

function pushStatus(): void {
  emit({ type: 'status', status: status() });
}

export function timings(): { read: number | null; solve: number | null } {
  return { read: lastReadMs, solve: lastSolveMs };
}

// ── Auto-run log ──────────────────────────────────────────────────────────

const RUN_LOG_CAP = 500;
const runLog: RunEntry[] = [];

/**
 * Record every pass, including the ones that produced nothing.
 *
 * The point of an auto-run is to find out whether the pipeline actually works.
 * That question is answered by the failures — which reads were blocked, how
 * often the cards could not be read, how many passes never got a turn — far
 * more than by the successes. Logging only the hands it managed would make a
 * 20%-success run look identical to a perfect one.
 *
 * The two quiet outcomes are counted rather than stored, though. At a 1.2s poll
 * a table nobody is acting on produces `unchanged` about fifty times a minute,
 * so within ten minutes they had filled all 500 slots and evicted every real
 * result — leaving the log that exists to explain a long run showing nothing but
 * the passes where nothing happened. The tallies still reach `runStats`, so
 * nothing is lost from the numbers; only the rows are dropped.
 */
const QUIET: ReadonlySet<RunEntry['outcome']> = new Set(['unchanged', 'no-hand']);
const quietCounts: Record<string, number> = {};

function record(entry: RunEntry): void {
  if (QUIET.has(entry.outcome)) {
    quietCounts[entry.outcome] = (quietCounts[entry.outcome] ?? 0) + 1;
    return;
  }
  runLog.push(entry);
  if (runLog.length > RUN_LOG_CAP) runLog.splice(0, runLog.length - RUN_LOG_CAP);
}

export function log(): RunEntry[] {
  return [...runLog].reverse();
}

export function clearLog(): void {
  runLog.length = 0;
  for (const k of Object.keys(quietCounts)) delete quietCounts[k];
}

export function runStats(): RunStats {
  const quietTotal = Object.values(quietCounts).reduce((a, b) => a + b, 0);
  if (runLog.length === 0 && quietTotal === 0) {
    return { total: 0, byOutcome: {}, advice: 0, successRate: null, avgConfidence: null, since: null };
  }
  const byOutcome: Record<string, number> = { ...quietCounts };
  let advice = 0;
  let confSum = 0;
  for (const e of runLog) {
    byOutcome[e.outcome] = (byOutcome[e.outcome] ?? 0) + 1;
    if (e.outcome === 'advice') {
      advice++;
      confSum += e.confidence ?? 0;
    }
  }
  // Passes where it was hero's turn: everything except the ones that were
  // correctly quiet because nobody was asking hero to act.
  const actionable = runLog.filter((e) => e.outcome !== 'not-your-turn').length;
  return {
    total: runLog.length + quietTotal,
    byOutcome,
    advice,
    successRate: actionable > 0 ? advice / actionable : null,
    avgConfidence: advice > 0 ? confSum / advice : null,
    since: runLog.length > 0 ? runLog[0].at : null,
  };
}

export function latest(): AdvicePayload | null {
  return lastAdvice;
}

// ── Listening ─────────────────────────────────────────────────────────────

/**
 * Make sure this advice has somewhere to be written, without ever taking a
 * session off the autopilot. A no-op while the autopilot is recording — the
 * engine's decisions go into that session, which knows the table.
 */
function armRecording(): void {
  if (recorder.isRecording()) return;
  const settings = settingsRef();
  recorder.start(
    {
      mode: 'assistant',
      // An advisor session used to say nothing about where it was reading
      // from, which made one from an unfamiliar site unidentifiable.
      reader: stakeTable.viaScreen() ? 'screen' : 'page',
      screenSite: stakeTable.screenSite(),
      site: stakeTable.connectionState().pageUrl,
      hero: settings.tableUsername,
      style: settings.style,
      tuning: tuningFor(settings),
      autoWatch: settings.autoWatch,
      intervalMs: settings.autoWatchIntervalMs,
    },
    'assistant',
  );
}

export function start(): { ok: boolean; message: string } {
  const settings = settingsRef();

  if (!stakeTable.isConnected()) {
    return { ok: false, message: 'Connect to the table on the Browser page first.' };
  }
  if (!settings.tableUsername.trim()) {
    return { ok: false, message: 'Set your table username in Settings so your seat can be found.' };
  }

  listening = true;
  restartWatch();

  // The advisor records too, and used not to.
  //
  // Every session file on disk came from the autopilot, so a night spent
  // playing the hands yourself with this thing advising left no trace at all —
  // no decisions, no reads, no opponents. That is the mode where the numbers
  // matter most, because a human is in the loop and the question is whether
  // the advice was any good.
  //
  // As the advisor, though: if the autopilot is already recording, this joins
  // that session rather than replacing it with one that knows nothing about
  // the table. See `RecorderOwner`.
  armRecording();

  logger.info(`[engine] listening — hotkey ${settings.analyseHotkey}`);
  pushStatus();
  return { ok: true, message: `Listening. Press ${settings.analyseHotkey} at the table.` };
}

export function stop(): void {
  listening = false;
  if (watchTimer) {
    clearInterval(watchTimer);
    watchTimer = null;
  }
  opponents.commit();
  opponents.save();
  if (recorder.isRecording()) stakeTable.flushReaderStats('stopped listening');
  recorder.stop({ reason: 'stopped listening', handsThisSession }, 'assistant');
  logger.info('[engine] stopped listening');
  pushStatus();
}

export function restartWatch(): void {
  if (watchTimer) {
    clearInterval(watchTimer);
    watchTimer = null;
  }
  const settings = settingsRef();
  if (!listening || !settings.autoWatch) return;
  watchTimer = setInterval(() => {
    void analyse({ silent: true });
  }, settings.autoWatchIntervalMs);
}

// ── The main pass ─────────────────────────────────────────────────────────

export interface AnalyseOptions {
  /** Auto-watch ticks: skip when nothing changed and stay quiet about errors. */
  silent?: boolean;
}

export async function analyse(opts: AnalyseOptions = {}): Promise<{ ok: boolean; message: string; advice?: AdvicePayload }> {
  if (analysing) return { ok: false, message: 'Already analysing.' };
  const passStarted = Date.now();

  const settings = settingsRef();
  if (!stakeTable.isConnected()) {
    const message = 'Not connected to the table. Open the Browser page and connect.';
    record({ at: Date.now(), outcome: 'error', reason: message, ms: Date.now() - passStarted });
    if (!opts.silent) emit({ type: 'error', message });
    return { ok: false, message };
  }

  analysing = true;
  if (!opts.silent) emit({ type: 'analysing' });
  pushStatus();

  try {
    let dom = await stakeTable.read(settings.tableUsername);

    // Dealt, but the client is still holding the cards behind an Open prompt.
    // There is nothing to solve until they are face up.
    if (dom.cardsFaceDown && settings.autoOpenCards) {
      if (await stakeTable.clickOpen()) dom = await stakeTable.read(settings.tableUsername);
    }

    // The two hole cards turn over a beat apart, so a read can genuinely catch
    // one face up and one still a card back. That is a timing artefact, not a
    // failure — waiting out the animation costs a few hundred milliseconds and
    // saves the whole pass. Bounded, because a card that never turns is a
    // different problem and must not loop.
    for (let attempt = 0; attempt < 2 && dom.cardsFaceDown; attempt++) {
      await new Promise((r) => setTimeout(r, 350));
      dom = await stakeTable.read(settings.tableUsername);
    }

    lastDomTable = dom;
    lastReadMs = dom.ms;
    // Watch the table on every pass, exactly as the autopilot does. Most of
    // what there is to learn about the other players happens while hero waits.
    opponents.observe(dom);

    // Cards the app has never been shown are a question, not a failure — but
    // they stop this pass, because a hand with an unnamed card in it is not a
    // hand that can be solved.
    if (dom.unknownCards > 0 && (dom.turn === 'ours' || dom.board.length > 0)) {
      const message = `${dom.unknownCards} card face${dom.unknownCards === 1 ? '' : 's'} not in the card book yet — teach ${dom.unknownCards === 1 ? 'it' : 'them'} on the Cards page.`;
      record({ at: Date.now(), outcome: 'blocked', reason: message, ms: Date.now() - passStarted });
      if (!opts.silent) emit({ type: 'error', message });
      return { ok: false, message };
    }

    // Seat count for position maths is who is in the hand, not how many chairs
    // the table has: at a nine-handed table with four sitting out, the button
    // is still the button but "UTG" is three seats closer.
    const seats = Math.max(2, Math.min(9, dom.dealtIn || dom.seats.filter((s) => !s.empty).length));
    // The DOM read carries per-seat bets and positions that `TableRead` has no
    // room for, and they are exactly what the villain model needs, so it goes
    // through alongside the flattened read rather than being thrown away.
    return await solve(stakeTable.toTableRead(dom), seats, settings, opts, passStarted, dom);
  } catch (err) {
    const message = `Table read failed: ${(err as Error).message}`;
    logger.error(`[engine] ${message}`);
    record({ at: Date.now(), outcome: 'error', reason: message, ms: Date.now() - passStarted });
    if (!opts.silent) emit({ type: 'error', message });
    return { ok: false, message };
  } finally {
    analysing = false;
    pushStatus();
  }
}

/** Everything from a finished read to published advice. */
async function solve(
  read: TableRead,
  seats: number,
  settings: AppSettings,
  opts: AnalyseOptions,
  passStarted: number,
  dom: DomTable,
): Promise<{ ok: boolean; message: string; advice?: AdvicePayload }> {
  // Advising on someone else's decision is worse than saying nothing: it
  // looks authoritative, and by the time it is your turn the pot, the board
  // and the price have all moved.
  if (settings.adviseOnlyOnTurn && (read.turn === 'theirs' || read.turn === 'no-hand')) {
    const message =
      read.turn === 'no-hand'
        ? 'No hand in progress.'
        : 'Not your turn yet — the client is showing the pre-action buttons.';
    record({
      at: Date.now(),
      outcome: read.turn === 'no-hand' ? 'no-hand' : 'not-your-turn',
      reason: message,
      ms: Date.now() - passStarted,
    });
    if (!opts.silent) emit({ type: 'error', message });
    return { ok: false, message };
  }

  const problem = validate(read);
  if (problem) {
    record({
      at: Date.now(),
      outcome: read.blocking ? 'blocked' : 'error',
      reason: problem,
      ms: Date.now() - passStarted,
    });
    if (!opts.silent) emit({ type: 'error', message: problem });
    return { ok: false, message: problem };
  }

  // Auto-watch fires several times a second; only publish when the table
  // actually changed, or the HUD flickers and history fills with duplicates.
  const signature = signatureOf(read);
  if (opts.silent && signature === lastSignature) {
    record({ at: Date.now(), outcome: 'unchanged', reason: 'Table unchanged since the last pass.', ms: Date.now() - passStarted });
    return { ok: false, message: 'No change.' };
  }
  lastSignature = signature;

  const solveStarted = Date.now();
  const spot = buildSpot(read, settings, seats, dom);
  const decision = decide(spot);
  lastSolveMs = Date.now() - solveStarted;

  const serialised: SerialisedDecision = {
    action: decision.action,
    sizeBB: decision.sizeBB,
    street: decision.street,
    equity: decision.equity,
    requiredEquity: decision.requiredEquity,
    ev: decision.ev,
    spr: Number.isFinite(decision.spr) ? decision.spr : 999,
    outs: decision.outs,
    handLabel: decision.handLabel,
    villainRangeLabel: decision.villainRangeLabel,
    villainRangePercent: decision.villainRangePercent,
    confidence: decision.confidence,
    reasons: decision.reasons,
    alternatives: decision.alternatives,
    exact: decision.exact,
    ms: decision.ms,
    heroCards: spot.hero.map(formatCard),
    boardCards: spot.board.map(formatCard),
    potBB: spot.potBB,
    toCallBB: spot.toCallBB,
    stackBB: spot.heroStackBB,
    // Restate the size as the button to press. The engine's 2.4bb is not
    // something anyone converts under a 30-second clock.
    sizing: describeSizing(
      decision.action,
      decision.sizeBB,
      spot.potBB,
      decision.street,
      spot.effectiveStackBB,
    ),
  };

  const advice: AdvicePayload = {
    id: `${read.at.toString(36)}-${Math.round(Math.random() * 1e6).toString(36)}`,
    at: Date.now(),
    read,
    decision: serialised,
  };

  lastAdvice = advice;
  handsThisSession++;
  lastAdviceAt = advice.at;

  history.add({
    id: advice.id,
    at: advice.at,
    street: serialised.street,
    heroCards: serialised.heroCards,
    boardCards: serialised.boardCards,
    potBB: serialised.potBB,
    action: serialised.action,
    sizeBB: serialised.sizeBB,
    equity: serialised.equity,
    ev: serialised.ev,
    confidence: serialised.confidence,
    handLabel: serialised.handLabel,
    followed: null,
  });

  record({
    at: advice.at,
    outcome: 'advice',
    reason: serialised.sizing.instruction,
    action: serialised.action,
    sizeBB: serialised.sizeBB,
    street: serialised.street,
    heroCards: serialised.heroCards,
    confidence: serialised.confidence,
    ms: Date.now() - passStarted,
  });

  // The autopilot's session may have closed since this one was armed — it
  // stops on its own limits, and the advisor goes on advising. Re-armed here
  // rather than on a timer because this is the only place it matters: a
  // decision with nowhere to be written is the whole failure.
  armRecording();

  // The advice, as given. The assistant cannot record what was *played* —
  // a person clicks the buttons, and this app is deliberately not watching
  // their mouse — so the honest field here is what was recommended, and the
  // stack curve afterwards says whether it was followed.
  recorder.write('decision', {
    mode: 'assistant',
    street: serialised.street,
    hero: serialised.heroCards,
    board: serialised.boardCards,
    position: read.heroPosition,
    seats,
    villains: spot.villains,
    potBB: Number(spot.potBB.toFixed(2)),
    toCallBB: Number(spot.toCallBB.toFixed(2)),
    stackBB: Number(spot.heroStackBB.toFixed(2)),
    effectiveBB: Number(spot.effectiveStackBB.toFixed(2)),
    action: serialised.action,
    sizeBB: serialised.sizeBB,
    instruction: serialised.sizing.instruction,
    equity: Number(serialised.equity.toFixed(3)),
    requiredEquity: Number(serialised.requiredEquity.toFixed(3)),
    ev: serialised.ev,
    confidence: Number(serialised.confidence.toFixed(3)),
    handLabel: serialised.handLabel,
    villainRange: serialised.villainRangeLabel,
    reasons: serialised.reasons,
    solveMs: serialised.ms,
    opponents: opponents.atTable(dom).map((o) => ({
      name: o.name,
      hands: o.hands,
      vpip: o.vpip === null ? null : Number(o.vpip.toFixed(3)),
      pfr: o.pfr === null ? null : Number(o.pfr.toFixed(3)),
      showdowns: o.showdowns,
      label: o.label,
    })),
  });
  for (const sd of opponents.pendingShowdowns()) {
    recorder.write('observation', { what: 'showdown', name: sd.name, cards: sd.cards, board: sd.board });
  }

  overlay.publish(advice, settings);
  emit({ type: 'advice', advice });
  logger.info(
    `[engine] ${serialised.street} ${serialised.heroCards.join('')} → ${serialised.action}` +
      `${serialised.sizeBB ? ` ${serialised.sizeBB}bb` : ''} (${(serialised.equity * 100).toFixed(1)}% eq, ${lastSolveMs}ms)`,
  );

  return { ok: true, message: '', advice };
}

function validate(read: TableRead): string | null {
  // A self-contradictory read is refused outright. Solving it anyway would
  // produce an answer that looks exactly as confident as a good one.
  if (read.blocking) return read.blocking;
  if (read.heroCards.length < 2) {
    return read.warnings[0] ?? 'Could not read your hole cards.';
  }
  // The same card twice is a misread, and it is the quietest one there is: the
  // equity simulator refuses a deck it cannot deal from and returns zero, which
  // is not an error anywhere downstream — it is a hand that never wins, so
  // every price fails and the answer is fold. It looks like a decision.
  const dealt = [...read.heroCards, ...read.boardCards].map((c) => c.card);
  if (!isValidCardSet(dealt)) {
    return `The read has the same card twice (${dealt.map(formatCard).join(' ')}) — nothing can be solved from it.`;
  }
  if (!read.pot || read.pot.value <= 0) {
    return 'The pot read as zero. Check that you are still seated and the table is on screen.';
  }
  if (!read.heroStack || read.heroStack.value <= 0) {
    return 'Your stack read as zero. Check that the username in Settings matches your seat exactly.';
  }
  return null;
}

function signatureOf(read: TableRead): string {
  return [
    read.heroCards.map((c) => c.card).join(','),
    read.boardCards.map((c) => c.card).join(','),
    read.pot?.value.toFixed(2) ?? '',
    read.toCall?.value.toFixed(2) ?? '',
  ].join('|');
}

/** The book's read on one player, in the shape the engine wants. See autopilot.ts. */
function observedOf(name: string): ObservedVillain | null {
  const view = opponents.get(name);
  if (!view) return null;
  // Kept in step with the autopilot's copy — see the note there. `threeBet` was
  // never populated in either, so the 3-bet branch in `estimateVillainRange`
  // was unreachable code on every build that has ever shipped.
  return { hands: view.hands, vpip: view.vpip, pfr: view.pfr, threeBet: view.threeBetPct };
}

function buildSpot(read: TableRead, settings: AppSettings, seats: number, dom: DomTable): Spot {
  const hero = read.heroCards.map((c) => c.card);
  const board = read.boardCards.map((c) => c.card);
  const potBB = read.pot?.value ?? 0;
  const toCallBB = Math.max(0, read.toCall?.value ?? 0);
  const heroStackBB = read.heroStack?.value ?? 0;

  // Effective against the *deepest* live opponent — hero cannot win or lose
  // more than that from the stacks that matter, and taking the minimum let a
  // single misread short seat turn a deep-stacked decision into a jam chart
  // lookup. Heads-up the two are the same number.
  const villainStacks = read.villainStacks.map((v) => v.value).filter((v) => v > 0);
  const effectiveStackBB = villainStacks.length ? Math.min(heroStackBB, Math.max(...villainStacks)) : heroStackBB;

  // Seat detection beats the manual stepper when it is available, and the
  // stepper stays as the answer for a read that could not count the seats.
  const detected = read.liveVillains ?? villainStacks.length;
  const villains = Math.max(1, Math.min(seats - 1, detected > 0 ? detected : context.villains));

  const street = streetOf(board);

  // The read knows where the blinds are, so it knows hero's position better
  // than a dropdown the user has to remember to change every orbit.
  const position = ((read.heroPosition as Position | null) ?? (settings.heroPosition as Position) ?? 'BTN') as Position;

  // The 1.05bb bar keeps other seats from reading a limp as a raise; the big
  // blind already has the blind in, so any live amount to call is one.
  const facingPreflopRaise = street === 'preflop' && (position === 'BB' ? toCallBB > 0.01 : toCallBB > 1.05);

  // Whatever the read can answer for itself beats the manual context, which is
  // a set of controls somebody has to remember to change and mostly does not.
  // The context survives only as an override, for anywhere it says yes.
  const heroBet = dom.seats.find((s) => s.hero)?.betBB ?? 0;
  const live = dom.seats.filter((s) => s.dealtIn && !s.hero && !s.folded);
  const byBet = [...live].sort((a, b) => b.betBB - a.betBB);
  const focus = toCallBB > 0 && byBet[0]?.betBB > 0 ? byBet[0] : live.length === 1 ? live[0] : null;
  const raisedOnHero = (street === 'preflop' ? heroBet > 1.05 : heroBet > 0) && toCallBB > 0;

  return {
    hero,
    board,
    potBB,
    toCallBB,
    heroStackBB,
    effectiveStackBB,
    position,
    seats,
    villainPosition: (focus?.position as Position | null | undefined) ?? context.villainPosition,
    villains,
    villainWasAggressor: toCallBB > 0,
    villainCalledPreflop: street !== 'preflop' && toCallBB === 0,
    villainAggression: toCallBB > 0 ? (context.villainRaised || raisedOnHero ? 2 : 1) : 0,
    // The same read the autopilot uses. Assistant mode advises rather than
    // acts, but it should advise on the opponent actually sitting there.
    villainObserved: settings.useOpponentReads && focus?.name ? observedOf(focus.name) : null,
    // The field still to act when hero is first in: every dealt-in seat that
    // has not folded, less hero. Only meaningful before anybody has raised,
    // which is the only place the engine reads it.
    behindRead: (() => {
      if (!settings.useOpponentReads || board.length > 0 || toCallBB > 1.05) return null;
      const xs = dom.seats
        .filter((s) => s.dealtIn && !s.folded && !s.hero && s.name)
        .map((s) => observedOf(s.name as string))
        .filter((r): r is ObservedVillain => !!r && r.hands >= 40 && r.vpip !== null);
      if (xs.length < 2) return null;
      return { players: xs.length, vpip: xs.reduce((a, r) => a + (r.vpip as number), 0) / xs.length };
    })(),
    facingPreflopRaise,
    facingThreeBet: context.facingThreeBet || (street === 'preflop' && raisedOnHero),
    style: settings.style,
    tuning: tuningFor(settings),
    // The advisor honours the bluff dial too, even though it lives under the
    // autopilot's settings. A HUD that recommends the tight line while the loop
    // plays the loose one is the exact failure `tuningFor` was written to stop:
    // one strategy on screen, a different one at the table.
    bluff: settings.autopilot.bluff,
    readConfidence: read.confidence,
    simIterations: settings.simIterations,
  };
}

export function shutdown(): void {
  stop();
  overlay.destroy();
}
