/**
 * Reading the Stake / EvenBet poker table over CDP.
 *
 * This is the replacement for the vision layer. The client turned out to be a
 * hybrid: a canvas for the felt and the animations, but every value that
 * matters — names, stacks, bets, pot, blinds, the buttons — is real DOM text
 * sitting on top of it. So there is nothing to OCR. The numbers are already
 * numbers.
 *
 * What that buys, beyond the ~600ms → ~5ms:
 *
 *  - `toCall` is exact rather than a digit classifier's best guess, and the
 *    difference between calling 0.10 and calling 010 is the whole bankroll.
 *  - The dealer button is a class, so hero's position is derived instead of
 *    inferred from where the blinds happened to land.
 *  - Whose turn it is comes from the client's own state, not from guessing at
 *    an action bar that also contains pre-action checkboxes.
 *
 * Cards are the one thing still recognised rather than read: they are inline
 * SVG with no text in them. See cardBook.ts.
 */

import { parseCards } from '@shared/poker/cards';
import { assignPositions, type Position } from '@shared/poker/charts';
import { actionSource, idleSource, type ActionOutcome, type ActionPlan, type IdleOutcome } from '@shared/stake/actions';
import type { ActionHumanize } from '@shared/poker/humanize';
import { FOLD_RE, TABLE_URL_SIGNATURE } from '@shared/stake/labels';
import { markFoldedByMissingCards } from '@shared/stake/liveness';
import { DealtRingLock, HandEpoch } from '@shared/stake/dealtRing';
import { HandMemory, duplicateCards, isReservedName, nameReadable, seatStatus, splitBoards, stableHash } from '@shared/stake/handState';
import { ClockTracker, timeBankSeconds } from '@shared/stake/clock';
import { readBlinds, readPot, readPrice, resolveStake, type RememberedStake } from '@shared/stake/price';
import { extractorSource, type RawSeat, type RawTable } from '@shared/stake/extractor';
import type { BrowserStatus, DomHandState, DomSeat, DomTable, TableRead, TurnState } from '@shared/types';
import * as book from './cardBook';
import { CdpSession, attachToPage, listTargets, type EvalTarget } from './cdp';
import { logger } from './logger';
import * as vision from './vision';
import * as journal from './siteJournal';

/**
 * Which page to attach to, and which frame inside it holds the table.
 *
 * Neither is a property of Stake. The table is not Stake's software at all — it
 * is a white-label poker client served from `poker-server.com` and dropped into
 * the site's page as a cross-origin iframe, which is why every selector in the
 * extractor is written against the client rather than the casino wrapped around
 * it. A second site running the same client needs no new code, only permission
 * to be looked at.
 *
 * So the host page is derived from whatever lobby URL is configured rather than
 * being a list of casinos to keep up to date, and the frame origin is a setting
 * with the usual value as its default. Adding a site is a URL in Settings; if
 * its client turns out to be served from somewhere else, that is one field, not
 * a release.
 */
const DEFAULT_POKER_ORIGIN = 'poker-server\\.com';

let pokerOrigin = new RegExp(DEFAULT_POKER_ORIGIN, 'i');
let hostPage = new RegExp(DEFAULT_POKER_ORIGIN, 'i');

/**
 * A frame/target URL that is the poker client: the configured origin, or the
 * domain-agnostic path signature that survives the provider rotating its host.
 * See `TABLE_URL_SIGNATURE` in labels.ts.
 */
function isPokerFrameUrl(url: string): boolean {
  return pokerOrigin.test(url) || TABLE_URL_SIGNATURE.test(url);
}

/**
 * Point the reader at a site. Safe to call on every connect.
 *
 * A bad pattern from settings must not take the app down with it, so an
 * unparseable one falls back and says so rather than throwing somewhere far
 * away from the field that caused it.
 */
export function useSite(tableUrl: string, originPattern: string): void {
  let origin = DEFAULT_POKER_ORIGIN;
  try {
    new RegExp(originPattern || DEFAULT_POKER_ORIGIN);
    origin = originPattern || DEFAULT_POKER_ORIGIN;
  } catch {
    logger.warn(`[table] the poker-frame pattern "${originPattern}" is not a valid expression — using the default`);
  }
  pokerOrigin = new RegExp(origin, 'i');

  // The lobby's own hostname, plus the frame origin. Escaped, because a
  // hostname's dots are not wildcards and a site called "bcxgame" should not
  // answer for "bc.game".
  let host = '';
  try {
    host = new URL(tableUrl).hostname;
  } catch {
    /* an unset or malformed URL just means we match the frame origin alone */
  }
  const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  hostPage = new RegExp(escaped ? `${escaped}|${origin}` : origin, 'i');
}

// ── Connection ────────────────────────────────────────────────────────────

let session: CdpSession | null = null;
let frame: EvalTarget | null = null;

/**
 * Reads taken since the last time any seat showed a bet, and whether the
 * complaint has already been made.
 *
 * A bet that never reads is the quietest failure this app has had: every
 * villain stat is derived from it, so a broken selector does not throw or warn,
 * it just makes the whole table look passive. Four sessions and 739 hands went
 * by with every opponent labelled a rock before anyone looked. Nothing about a
 * single read can distinguish that from a genuinely quiet table, but a few
 * hundred consecutive reads with no bet anywhere is not a quiet table — it is a
 * miss, and it should say so once, loudly, rather than wait to be noticed.
 */
let readsWithoutBet = 0;
let betMissReported = false;
const BET_MISS_AFTER = 400;

/**
 * The last stake that actually read, and at which table. A pass that cannot
 * read the blinds converts at this rather than at `chipsPerBB = 1` — see
 * `resolveStake` for the session that made the case.
 */
let lastStake: RememberedStake | null = null;

/**
 * Who is in the current hand, held for the hand. See `shared/stake/dealtRing`:
 * a folded seat's cards are gone and the client's folded marker never matches,
 * so re-deriving the ring every pass dropped folders and renamed everyone.
 */
const ringLock = new DealtRingLock();
const handEpoch = new HandEpoch();
/** The hand's identity, button, frozen positions, folds and hero seat. See handState.ts. */
const handMemory = new HandMemory();
/** Watches the acting seat's timer bar from read to read, to turn a fraction into seconds. */
const clockTracker = new ClockTracker();
let readSeq = 0;
/** When the current hero turn was first seen, keyed by its turnId. */
let heroTurn: { id: string; since: number } | null = null;
/**
 * The previous pass's board length and Call price, for catching an action bar
 * that has not caught up with a new street: the turn card is down, every
 * seat's chips are zero, and the bar still says "Call 3.3" from the flop.
 */
let lastPricePass: { boardLen: number; toCall: number } | null = null;

export type ConnectionState = Pick<BrowserStatus, 'connected' | 'frameFound' | 'pageUrl' | 'frameUrl' | 'message'>;

let lastState: ConnectionState = {
  connected: false,
  frameFound: false,
  pageUrl: null,
  frameUrl: null,
  message: 'Not connected.',
};

export function connectionState(): ConnectionState {
  // The screen reader, when it is the active source, is the table.
  if (vision.isActive()) return vision.connectionState();
  return { ...lastState, connected: session?.connected ?? false };
}

export async function connect(port: number): Promise<ConnectionState> {
  // A transport retry from the loop while the screen reader is the source:
  // there is no browser to reconnect, only a window to find again.
  if (vision.isActive()) {
    const st = vision.status();
    if (st.profileId) await vision.target(st.profileId).catch(() => null);
    return vision.connectionState();
  }
  disconnect();

  const targets = await listTargets(port);
  const pages = targets.filter((t) => t.type === 'page' && hostPage.test(t.url ?? ''));
  if (pages.length === 0) {
    lastState = {
      connected: false,
      frameFound: false,
      pageUrl: null,
      frameUrl: null,
      message: `No tab matching ${hostPage.source} is open. Found ${targets.filter((t) => t.type === 'page').length} page(s).`,
    };
    return lastState;
  }

  // A poker URL first, then the rest. Having the lobby and a table open at once
  // is normal, and attaching to the lobby would report "no table" while the
  // table sits in the next tab.
  pages.sort((a, b) => Number(/poker/i.test(b.url ?? '')) - Number(/poker/i.test(a.url ?? '')));

  let lastFailure: ConnectionState | null = null;
  for (const page of pages) {
    const candidate = await attachToPage(port, (url) => url === page.url).catch(() => null);
    if (!candidate) {
      lastFailure = { connected: false, frameFound: false, pageUrl: page.url, frameUrl: null, message: 'Could not attach to the tab.' };
      continue;
    }

    session = candidate;
    // Bound to *this* instance. connect() replaces the session while an older
    // socket may still be closing, and the old handler firing afterwards used to
    // null the connection that had just been established — leaving the app
    // convinced it was disconnected from a session that was working.
    const mine = candidate;
    mine.onClose(() => {
      if (session !== mine) return;
      session = null;
      frame = null;
      lastState = { ...lastState, connected: false, message: 'The browser closed the connection.' };
    });

    const found = await findFrame();
    if (found.ok) {
      lastState = {
        connected: true,
        frameFound: true,
        pageUrl: page.url,
        frameUrl: found.url,
        message: 'Connected to the poker table.',
      };
      logger.info(`[stake] ${lastState.message} — ${found.url ?? page.url}`);
      return lastState;
    }

    lastFailure = { connected: true, frameFound: false, pageUrl: page.url, frameUrl: null, message: found.message };
    // Only give up the socket if there is another tab worth trying; otherwise
    // keep it so a later read can retry the frame search without reconnecting.
    if (page !== pages[pages.length - 1]) {
      session.close();
      session = null;
    }
  }

  lastState = lastFailure ?? {
    connected: false,
    frameFound: false,
    pageUrl: null,
    frameUrl: null,
    message: 'Could not attach to any Stake tab.',
  };
  logger.warn(`[stake] ${lastState.message}`);
  return lastState;
}

/**
 * Locate the poker table's JavaScript world.
 *
 * Two things have to line up. The table is a cross-origin iframe, so its DOM is
 * not reachable from the top page's context at all — `document.querySelector`
 * there sees only Stake's shell. And because it is cross-origin, Chrome runs it
 * in a separate process, which makes it a separate CDP *target* rather than
 * just another context on the page target. `CdpSession` auto-attaches to those;
 * this picks the right one out.
 *
 * Both the context list and the target list are checked, in that order: the
 * context tells us the exact world, the target is the fallback for the window
 * where the frame has attached but not yet announced its context. Everything
 * arrives asynchronously as the client boots, so this retries.
 */
async function findFrame(): Promise<{ ok: boolean; url: string | null; message: string }> {
  if (!session) return { ok: false, url: null, message: 'Not connected.' };

  for (let attempt = 0; attempt < 16; attempt++) {
    // The context is matched by origin (it has no path), so it only catches the
    // configured origin — enough for the legacy host. A rotated domain is caught
    // by its child target's URL, which carries the path signature; a cross-origin
    // poker frame is always its own out-of-process target, so this is exactly the
    // case `targetFor` was built for.
    const byContext = session.contextFor((origin) => pokerOrigin.test(origin));
    const target = byContext ?? session.targetFor((url) => isPokerFrameUrl(url));
    if (target) {
      frame = target;
      const frames = await session.frames().catch(() => []);
      const match = frames.find((f) => isPokerFrameUrl(f.url));
      const url = match?.url ?? session.targetList().find((t) => isPokerFrameUrl(t.url))?.url ?? null;
      return { ok: true, url, message: 'Poker frame found.' };
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  frame = null;

  // On failure, say what *was* found. "No table frame" with nothing else is
  // indistinguishable from a bug in the matching, and the frame URLs make the
  // difference obvious at a glance.
  const frames = await session.frames().catch(() => []);
  const targets = session.targetList();
  const seen = [...new Set([...frames.map((f) => f.url), ...targets.map((t) => t.url)])]
    .filter((u) => u && u !== 'about:blank')
    .slice(0, 6);

  logger.warn(
    `[stake] no poker frame. frames=${frames.length} childTargets=${targets.length} contexts=${session.contextList().length}`,
  );
  for (const c of session.contextList()) logger.warn(`[stake]   context ${c.origin || '(no origin)'} — ${c.name || 'default'}`);
  for (const u of seen) logger.warn(`[stake]   url ${u}`);

  return {
    ok: false,
    url: null,
    message: seen.length
      ? `Connected, but none of the ${seen.length} loaded frame(s) is the poker table. Sit at a table, then reconnect. See the Console page for what was found.`
      : 'Connected, but the page has no frames yet.',
  };
}

/**
 * Look for the poker frame again on a session we already hold.
 *
 * The state this exists for: attached to the Stake tab while the user is still
 * in the lobby. `connect()` keeps the socket in that case and leaves
 * `frameFound` false, and nothing ever looked again — so sitting down at a table
 * changed nothing. Cheaper than reconnecting, which would drop and rebuild the
 * socket every few seconds for as long as somebody browsed the lobby.
 */
export async function refindFrame(): Promise<boolean> {
  if (vision.isActive()) return true;
  if (!session?.connected) return false;
  const found = await findFrame();
  lastState = {
    ...lastState,
    connected: true,
    frameFound: found.ok,
    frameUrl: found.url,
    message: found.ok ? 'Connected to the poker table.' : found.message,
  };
  if (found.ok) logger.info(`[stake] found the poker table frame — ${found.url ?? 'no url'}`);
  return found.ok;
}

/**
 * What the host page's currency switch says — its test id and its label.
 *
 * Read from Stake's own shell, not the poker frame: the Gold Coin room is
 * served from a path that names no currency, so the frame cannot tell the two
 * rooms apart and the page around it can. Null when there is no browser, the
 * switch is not on the page, or the read fails; never a guess.
 */
export async function walletMarker(): Promise<string | null> {
  if (vision.isActive() || !session?.connected) return null;
  try {
    const marker = await session.evaluate<string | null>(
      `(() => {
        const pick = (el) => (el ? ((el.getAttribute('data-testid') || '') + ' ' + (el.textContent || '').trim()).trim().slice(0, 80) : '');
        const inGame = pick(document.querySelector('[data-testid^="in-game-currency"]'));
        if (inGame) return inGame;
        const wallet = pick(document.querySelector('[data-testid="neo-wallet-amount"]'));
        return wallet || null;
      })()`,
    );
    return typeof marker === 'string' && marker ? marker : null;
  } catch {
    return null;
  }
}

export function disconnect(): void {
  session?.close();
  session = null;
  frame = null;
  lastState = { connected: false, frameFound: false, pageUrl: null, frameUrl: null, message: 'Disconnected.' };
}

export function isConnected(): boolean {
  if (vision.isActive()) return true;
  return (session?.connected ?? false) && frame !== null;
}

/**
 * A picture of the page, straight off the protocol.
 *
 * Replaces what used to need a native screen grab: no window handles, no
 * BitBlt, no dependency on the browser being the front-most window or even
 * visible. It also captures exactly the thing that matters — the client — with
 * none of the rest of the desktop, which is the difference between a snapshot
 * you can attach to a bug and one you have to crop first.
 *
 * Returns null rather than throwing. A screenshot is always the least
 * important thing happening at the moment it is taken.
 */
export async function screenshot(): Promise<Buffer | null> {
  if (vision.isActive()) return vision.screenshotPng();
  if (!session?.connected) return null;
  try {
    const result = (await session.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    })) as { data?: string };
    return result?.data ? Buffer.from(result.data, 'base64') : null;
  } catch (err) {
    logger.warn(`[stake] screenshot failed: ${(err as Error).message}`);
    return null;
  }
}

/** What the session can currently see — the first thing to look at when it cannot find the table. */
export async function inspect(): Promise<{
  contexts: Array<{ origin: string; name: string; sessionId: string | null }>;
  childTargets: Array<{ type: string; url: string }>;
  frames: Array<{ url: string }>;
}> {
  if (!session?.connected) return { contexts: [], childTargets: [], frames: [] };
  const frames = await session.frames().catch(() => []);
  return {
    contexts: session.contextList().map((c) => ({ origin: c.origin, name: c.name, sessionId: c.sessionId ?? null })),
    childTargets: session.targetList().map((t) => ({ type: t.type, url: t.url })),
    frames: frames.map((f) => ({ url: f.url })),
  };
}

// ── Reading ───────────────────────────────────────────────────────────────

/** The raw extractor output, for the diagnostics view. */
export async function readRaw(heroUsername: string): Promise<RawTable> {
  // Everything below this line is the EvenBet DOM. The screen reader fills in
  // the same RawTable from pixels, and read() normalises both identically.
  if (vision.isActive()) return vision.readRaw(heroUsername);
  if (!session?.connected) throw new Error('Not connected to the browser.');
  if (!frame) {
    const found = await findFrame();
    if (!found.ok) throw new Error(found.message);
  }
  // The frame handle is cached, and a table frame that reloads leaves it
  // pointing at an execution context Chrome has already destroyed. Every read
  // after that failed with CDP prose, forever, while the UI went on saying
  // "Connected to the poker table" — so a failure drops the handle and the next
  // read re-enters findFrame() above and picks up the new context. On an
  // unattended run this is the difference between a hiccup and a dead session.
  let raw: RawTable | null;
  try {
    raw = await session.evaluate<RawTable>(extractorSource(heroUsername), frame ?? {});
  } catch (err) {
    frame = null;
    lastState = { ...lastState, frameFound: false, frameUrl: null, message: 'Lost the poker table frame — looking again.' };
    throw err;
  }
  if (!raw) {
    frame = null;
    lastState = { ...lastState, frameFound: false, frameUrl: null, message: 'Lost the poker table frame — looking again.' };
    throw new Error('The extractor returned nothing — the table frame may have reloaded.');
  }
  if (!raw.ok) throw new Error(raw.error ?? 'The extractor failed inside the page.');
  return raw;
}

/**
 * Click the client's reveal prompt.
 *
 * This takes no game action — no chips move, no opponent learns anything, the
 * hand is unaffected — it only turns your own two cards face up so they can be
 * read. It is still a real click into the page, so it stays behind its own
 * setting rather than happening as a side effect of reading.
 *
 * Deliberately the only thing in this file that writes to the page.
 */
export async function clickOpen(human: ActionHumanize | null = null): Promise<boolean> {
  if (!isConnected()) return false;

  // Through `act`, deliberately. This used to carry its own inlined copy of
  // "which elements count as buttons", and that copy went stale: it looked at
  // `button, .button, [role="button"]` while the extractor — and every other
  // click in the app — had long since added `.r-button` and
  // `[class*="action-button"]`, which is what this client actually renders.
  // The prompt was found by the read path and then never clicked, so a hand
  // stayed face down forever and the autopilot sat there waiting for cards
  // that were never going to turn over. One click path, no second copy.
  const result = await act({ action: 'OPEN', preset: null, amount: null, dryRun: false, human });

  if (result.ok) {
    logger.warn("[stake] clicked the client's Open prompt to reveal your hole cards");
    // The flip is animated; reading mid-animation gets a card back.
    await new Promise((r) => setTimeout(r, 550));
  } else {
    // Info, not a warning. The caller now asks whenever it cannot read hero's
    // cards, which is most of the time a hand is being dealt, and "there is no
    // prompt right now" is the ordinary answer rather than a fault.
    logger.info(`[stake] no Open prompt to click — ${result.message}`);
    for (const line of result.probe) logger.info(`[stake]   candidate ${line}`);
  }
  return result.ok;
}

/**
 * End a sit-out, with the chips already in front of you.
 *
 * Not a rebuy. No money crosses into the seat — this only tells the client to
 * start dealing to a player it had benched, which it does for reasons the player
 * never chose: a missed blind, a moment's disconnection, a hand that ended while
 * the tab was in the background. Left alone the state does not resolve; the
 * sit-out clock runs and the seat is taken away, which is what happened on
 * 2026-08-16 after a bust went unnoticed for eleven minutes.
 *
 * Buying back in is deliberately still a human decision.
 */
export async function clickSitBack(human: ActionHumanize | null = null): Promise<boolean> {
  if (!isConnected()) return false;

  const result = await act({ action: 'SIT-BACK', preset: null, amount: null, dryRun: false, human });

  if (result.ok) {
    logger.warn("[stake] clicked the client's sit-out prompt to rejoin the table");
    // The client redraws the seat and deals on its own clock; reading straight
    // back gets the bench state again and invites a second click.
    await new Promise((r) => setTimeout(r, 800));
  } else {
    logger.info(`[stake] could not click the sit-out prompt — ${result.message}`);
    for (const line of result.probe) logger.info(`[stake]   candidate ${line}`);
  }
  return result.ok;
}

/**
 * Take an action at the table.
 *
 * `plan.dryRun` resolves the buttons and reports the sequence without clicking
 * anything, which is how the sizing presets get verified against a live table
 * before the loop is ever armed.
 */
/**
 * Whether the table is being read off the screen (the Any Site reader) rather
 * than from the page. The screen reader presses by coordinate and cannot see
 * what the client did with the press, so its callers check the table afterwards.
 */
export function viaScreen(): boolean {
  return vision.isActive();
}

/**
 * Where the screen reader's bets came from (stack changes since the street
 * began) and what started the hand; null on a page read. Goes on every screen
 * decision, so a mispriced call can be traced from the record alone.
 */
export function screenLedger(): ReturnType<typeof vision.ledgerState> {
  return vision.isActive() ? vision.ledgerState() : null;
}

/** Screen sites only: click a "Press anywhere to continue" between hands. What was clicked, or null. */
export function screenContinue(): Promise<string | null> {
  return vision.isActive() ? vision.pressContinue() : Promise.resolve(null);
}

/**
 * The autopilot's side of the site journal: what it did with what the reader
 * gave it (a turn passed safely, a stop). Only through the screen — a page
 * read has its own record — and with a picture when asked.
 */
export function screenJournal(kind: string, data: Record<string, unknown>, picture = false): void {
  if (!vision.isActive()) return;
  journal.note(kind, { ...data, ledger: vision.ledgerState() });
  if (picture) journal.shot(kind, vision.diagnosticPng);
}

/** Screen reader only: whether the site profile can tell whose turn it is, so a press is allowed. */
export function screenCanPress(): boolean {
  return vision.isActive() && vision.canPress();
}

/**
 * What the screen reader is pointed at, for a session's first record — null on
 * the page reader, whose site is its URL. Without it a screen-read session
 * names its site as "vision://New site" and nothing else.
 */
export function screenSite(): Record<string, unknown> | null {
  return vision.isActive() ? vision.siteRecord() : null;
}

/** Write the screen reader's read tallies into the journal and the open session. */
export function flushReaderStats(why: string): void {
  if (vision.isActive()) vision.flushStats(why);
}

export async function act(plan: ActionPlan): Promise<ActionOutcome> {
  if (vision.isActive()) return vision.act(plan);
  if (!session?.connected || !frame) {
    return { ok: false, message: 'Not connected to the table.', clicked: [], plan: [], available: [], presets: [], scanned: 0, probe: [] };
  }
  const result = await session.evaluate<ActionOutcome>(actionSource(plan), frame);
  if (!result) {
    return { ok: false, message: 'The action script returned nothing.', clicked: [], plan: [], available: [], presets: [], scanned: 0, probe: [] };
  }
  if (!plan.dryRun && result.ok) {
    logger.warn(`[stake] ${plan.action} — ${result.message}`);
  } else if (!result.ok) {
    logger.warn(`[stake] action failed: ${result.message}`);
  }
  return result;
}

/**
 * Drift the cursor across the page while nothing is happening.
 *
 * The one write path here that cannot change anything: move events only, on the
 * document, resolving no buttons. Failure is not worth reporting upwards — a
 * missed idle drift is cosmetic, and turning it into a halt would stop a live
 * session over decoration.
 */
export async function idle(profile: { moves: number; minMs: number; maxMs: number; seed: number }): Promise<number> {
  // The OS cursor is the user's too; drifting it while they may be using the
  // machine is not decoration. The screen reader does not idle.
  if (vision.isActive()) return 0;
  if (!session?.connected || !frame) return 0;
  const result = await session
    .evaluate<IdleOutcome>(idleSource(profile), frame)
    .catch(() => ({ ok: false, moves: 0 }) as IdleOutcome);
  return result?.moves ?? 0;
}

/** Clockwise ring order, by angle around the centroid of the occupied seats. */
function ringOrder(seats: RawSeat[]): number[] {
  const live = seats.filter((s) => !s.empty);
  if (live.length === 0) return seats.map((_, i) => i);
  const cx = live.reduce((a, s) => a + s.x, 0) / live.length;
  const cy = live.reduce((a, s) => a + s.y, 0) / live.length;
  // Screen y grows downward, so increasing atan2 runs clockwise on screen —
  // which is also the acting order.
  return seats
    .map((s, i) => ({ i, a: Math.atan2(s.y - cy, s.x - cx) }))
    .sort((p, q) => p.a - q.a)
    .map((p) => p.i);
}

function num(v: number | null | undefined): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}


export async function read(heroUsername: string): Promise<DomTable> {
  const started = Date.now();
  const raw = await readRaw(heroUsername);
  const warnings: string[] = [];
  let blocking: string | null = null;

  // Believed only as a pair, and only when the pair looks like a stake — the
  // page-side scan can return a confident number off the wrong element, and
  // `bigBlind = 1` against a real 0.02 table is how ten sessions ended.
  const stakeNow = readBlinds(raw.smallBlind ?? null, raw.bigBlind ?? null);
  // A pass that cannot read the blinds is not a pass at a different stake. The
  // chips are still printed; only the unit is missing — so at the same table
  // the last stake that did read stays in force, and the pass says so.
  const resolved = resolveStake(stakeNow, lastStake, raw.tableId ?? null);
  if (stakeNow) lastStake = { ...stakeNow, tableId: raw.tableId ?? null };
  const stake = resolved.stake;
  const bigBlind = stake ? stake.bigBlind : 0;
  const smallBlind = stake ? stake.smallBlind : 0;
  // Everything the client prints is in table currency. The engine works in big
  // blinds and nothing else, because that is the only unit in which "raise to
  // 2.4" means the same thing at every stake.
  const chipsPerBB = bigBlind > 0 ? bigBlind : 1;
  if (bigBlind <= 0) {
    warnings.push('Could not read the blinds — amounts are being treated as big blinds.');
  } else if (resolved.carried) {
    warnings.push(`Could not read the blinds this pass — converting at the last stake read here (${smallBlind}/${bigBlind}).`);
  }

  const ring = ringOrder(raw.seats);

  // ── Where is the button? ────────────────────────────────────────────────
  //
  // Three ways, tried in order, because the first one is markup-dependent and
  // the last one needs no markup at all. Position drives every preflop chart
  // lookup, so failing to find it is not a cosmetic problem.
  let dealerSeat = raw.seats.findIndex((s) => s.dealer);
  let dealerVia = 'class';

  /**
   * In this hand, as opposed to merely sitting at the table.
   *
   * A posted bet counts alongside cards. Hero's own cards are drawn in a widget
   * of the client's choosing rather than reliably inside the seat, so a
   * cards-only test can drop a player who is plainly in the hand — and dropping
   * one seat renumbers everybody else's position by one, silently, which is a
   * worse outcome than any error message.
   */
  const isDealtInEarly = (s: RawSeat): boolean =>
    !s.empty && !isReservedName(s.name) && (s.cards.length + s.faceDown > 0 || s.folded || (s.bet ?? 0) > 0);

  // ── Hero, held through a name blackout ──────────────────────────────────
  // The extractor finds hero by name; for a few seconds after a pot is pushed
  // the client can print "Player N" on every seat. The seat hero was on is
  // kept, at the same table, only while its name is unreadable.
  const heroRes = handMemory.resolveHero(
    raw.heroIndex,
    raw.tableId ?? null,
    raw.seats.map((s, i) => ({ index: i, name: s.name, empty: s.empty })),
    Date.now(),
  );
  const heroIdx = heroRes.index;

  // ── Who is in the hand, for the whole hand ──────────────────────────────
  //
  // `isDealtInEarly` answers for this pass only, and a folded seat with no
  // chip in front fails it: the cards are gone and `.folded-cards` has never
  // matched (see the `folded:` field below). Every seat that has been in the
  // hand at any point since the deal stays in the ring until the next deal,
  // so a fold never renumbers anyone. Between hands, when nothing is dealt,
  // the live test is the right one — the blinds go out before the cards.
  const anyCardsNow = raw.seats.some((s) => s.cards.length + s.faceDown > 0);
  const epoch = handEpoch.observe(raw.tableId ?? null, anyCardsNow, raw.board.length);
  const rawHeroForEpoch = heroIdx >= 0 ? raw.seats[heroIdx] : null;
  const seatFoldNow = (s: RawSeat): boolean => s.folded || (s.lastAction !== null && FOLD_RE.test(s.lastAction));
  const handKey = handMemory.observe(
    epoch,
    rawHeroForEpoch && rawHeroForEpoch.cards.length === 2 ? rawHeroForEpoch.cards.map((c) => stableHash(c)) : [],
    raw.seats.map((s, i) => ({ index: i, name: s.name, empty: s.empty, holding: s.cards.length + s.faceDown > 0, foldedNow: seatFoldNow(s) })),
  );
  let dealtRing = anyCardsNow
    ? ringLock.resolve(
        handKey,
        ring,
        raw.seats.map((s, i) => ({ index: i, name: s.name, empty: s.empty || isReservedName(s.name), dealtNow: isDealtInEarly(s) })),
      )
    : ring.filter((i) => isDealtInEarly(raw.seats[i]));
  const dealtSet = new Set(dealtRing);

  // The chip is a single element that moves around the table rather than a
  // child of the seat it marks, so match it to the nearest seat by distance.
  //
  // Dealt-in seats first, and only then anything occupied. "Not empty" is not
  // the same as "in the hand" — a player sitting out still has a seat, still
  // has a name on it, and is still the nearest thing to a chip that belongs to
  // the player beside them. Snapping to one loses the whole hand's positions.
  // "Dealt in" is the locked ring, so a button that has folded keeps the chip
  // rather than handing it to the small blind beside it.
  if (dealerSeat < 0 && raw.dealerPoint) {
    const nearest = (eligible: (i: number) => boolean): number => {
      let best = -1;
      let bestDist = Infinity;
      for (let i = 0; i < raw.seats.length; i++) {
        if (!eligible(i)) continue;
        const dx = raw.seats[i].x - raw.dealerPoint!.x;
        const dy = raw.seats[i].y - raw.dealerPoint!.y;
        const d = Math.hypot(dx, dy);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      return best;
    };

    const best = nearest((i) => dealtSet.has(i));
    const fallback = best >= 0 ? best : nearest((i) => !raw.seats[i].empty);
    if (fallback >= 0) {
      dealerSeat = fallback;
      dealerVia = best >= 0 ? 'chip position' : 'chip position, nearest occupied seat';
    }
  }

  // Last resort, and the only one that needs no dealer markup whatsoever: the
  // blinds say where the button is. Preflop the small blind is the seat that
  // posted exactly the small blind, and the button is the dealt-in seat before
  // it. Only usable before the flop, because the client clears the bets after.
  if (dealerSeat < 0 && bigBlind > 0 && raw.board.length === 0) {
    const near = (a: number, b: number): boolean => Math.abs(a - b) < b * 0.01 + 1e-9;
    const ringDealt = dealtRing;
    const sbRing = ringDealt.findIndex((i) => near(num(raw.seats[i].bet), smallBlind));
    if (sbRing >= 0 && ringDealt.length >= 2) {
      // Heads-up inverts this — the button posts the small blind — but in both
      // cases the button is the seat at or before the small blind.
      dealerSeat = ringDealt.length === 2 ? ringDealt[sbRing] : ringDealt[(sbRing - 1 + ringDealt.length) % ringDealt.length];
      dealerVia = 'blind positions';
    }
  }

  // Found once per hand and held: the chip is animated, and re-finding it on
  // every pass moved the button mid-hand. Between hands it is free to move.
  const viaSource = dealerVia === 'class' ? 'markup' : dealerVia === 'blind positions' ? 'blinds' : 'chip';
  let positionSource: DomHandState['positionSource'] = dealerSeat >= 0 ? viaSource : null;
  if (anyCardsNow) {
    const held = handMemory.dealerSeat(dealerSeat, viaSource);
    dealerSeat = held.seat;
    positionSource = held.source;
  }
  // The chip is how this client is always read, so saying so on every frame
  // was noise (it was on 1,038,231 of 1,038,235 frames). `positionSource`
  // carries it; only the weaker fallbacks still warn.
  if (dealerSeat >= 0 && (dealerVia === 'blind positions' || dealerVia === 'chip position, nearest occupied seat')) {
    warnings.push(`Dealer button located by ${dealerVia} rather than markup.`);
  }

  const dealerRingIdx = dealerSeat >= 0 ? ring.indexOf(dealerSeat) : -1;

  // Dealt in, not merely seated: a folded player still holds their position,
  // but someone sitting out was never in the hand and must not shift everyone
  // else's position by one. The ring itself was resolved above, for the hand.
  if (dealtRing.length < 2) {
    dealtRing = ring.filter((i) => !raw.seats[i].empty);
  }

  // Positions, counted clockwise from the button. `seatOrder` ends with
  // BTN, SB, BB, so the dealer maps to index n-3 and the rest follows round.
  const n = dealtRing.length;
  let positions = new Map<number, Position>();
  if (dealerRingIdx >= 0 && n >= 2) {
    const assigned = assignPositions(ring, dealtRing, dealerRingIdx);
    positions = assigned.positions;
    if (assigned.deadButton && positions.size > 0) {
      warnings.push('The button is on a seat that is not in the hand; positions are counted from the nearest seat that is.');
    }
    if (positions.size === 0) {
      // Nothing in the ring is dealt in, which is not a button problem at all.
      warnings.push(
        `The button is on seat ${dealerSeat + 1}, but none of the ${ring.length} seat(s) read as being in the hand.`,
      );
    }
  } else if (n >= 2) {
    // Say what was actually on screen. "Not found" on its own is
    // indistinguishable from a bug in the matching, and the candidate class
    // names make the difference obvious.
    const seen = raw.dealerCandidates.map((c) => `${c.classes || '(no class)'} ${c.w}x${c.h}`).slice(0, 6);
    warnings.push(
      `Could not find the dealer button — positions are unknown. Dealer-ish elements seen: ${seen.join(' | ') || 'none'}.`,
    );
  }

  // ── Cards ───────────────────────────────────────────────────────────────
  let unknownCards = 0;
  const nameCard = (svg: string, source: string): string | null => {
    // The screen reader identifies its own cards: "=Ah" is a named card,
    // "?board3" one nothing taught matches. Neither is an SVG.
    if (svg.startsWith('=')) return svg.slice(1);
    if (svg.startsWith('?')) {
      unknownCards++;
      return null;
    }
    const c = book.identify(svg, source);
    if (!c) unknownCards++;
    return c;
  };

  // By row, so a run-it-twice showdown is two boards rather than one 10-card
  // list with the shared cards repeated. Run one is the board.
  // Rows only when there are more cards than one board can hold: a turn card
  // still in flight sits on its own row for a pass, and splitting on that
  // would solve the flop on the turn.
  const rawRows = raw.boardRows && raw.boardRows.flat().length > 5 ? raw.boardRows : [raw.board];
  let boardSeen = 0;
  let boardNamed = 0;
  const namedRows = rawRows.map((row) =>
    row
      .map((svg) => {
        boardSeen++;
        const c = nameCard(svg, `board ${boardSeen}`);
        if (c) boardNamed++;
        return c;
      })
      .filter((c): c is string => !!c),
  );
  const split = splitBoards(namedRows);
  const board = split.board;
  if (boardNamed !== boardSeen) {
    // A board read with a card missing is not a shorter board — it is the
    // wrong board, and solving it would answer a hand nobody is playing.
    blocking = `${boardSeen - boardNamed} of ${boardSeen} community cards are not in the card book yet.`;
  }
  if (board.length === 1 || board.length === 2) {
    // Mid-deal: the flop lands one card at a time.
    blocking = blocking ?? 'The flop is still being dealt.';
  }

  const seats: DomSeat[] = [];
  for (let k = 0; k < raw.seats.length; k++) {
    const s = raw.seats[k];
    const hero = k === heroIdx;
    const cards = s.cards
      .map((svg, i) => nameCard(svg, hero ? `your card ${i + 1}` : `${s.name ?? `seat ${k + 1}`} card ${i + 1}`))
      .filter((c): c is string => !!c);
    seats.push({
      index: k,
      name: s.name ?? '',
      stackBB: num(s.stack) / chipsPerBB,
      betBB: num(s.bet) / chipsPerBB,
      betSource: s.betSource ?? null,
      lastAction: s.lastAction ?? null,
      empty: s.empty,
      // Two signals, because the first one does not work on this client.
      //
      // `.folded-cards` has never matched: across 8,783 player-hands on record
      // not one seat ever read as folded, which quietly meant folded players
      // were counted as live villains all the way to showdown, `sawFlop`
      // included people who had already given up, and every fold-to-a-bet
      // statistic was pinned at zero because nothing could ever satisfy it.
      //
      // The seat's own action badge says so plainly, and it holds up: over 300
      // folds in a session, a badge reading "Fold" reverted to a live action
      // twice. The original selector is kept in front of it — when it does
      // match it is the more direct evidence — and this stands behind it.
      // Held for the hand: the badge fades after about a second and a half,
      // and the seat used to come back as live on the same street.
      // Not hero's: hero's cards are drawn outside the seat, so "holding no
      // cards" cannot clear a stale badge from the last hand, and a hero
      // stuck folded never gets its cards opened.
      folded: anyCardsNow && k !== heroIdx
        ? handMemory.foldedFor({ index: k, name: s.name, empty: s.empty, holding: s.cards.length + s.faceDown > 0, foldedNow: seatFoldNow(s) })
        : seatFoldNow(s),
      dealtIn: dealtRing.includes(k) && !isReservedName(s.name),
      active: s.active,
      onClock: !!s.clock && !s.empty,
      clockFill: s.clockFill ?? null,
      dealer: k === dealerSeat,
      hero,
      position: positions.get(k) ?? null,
      cards,
      faceDown: s.faceDown,
    });
  }
  // A dealt-in villain with no cards at all while hero holds two has folded,
  // whatever the badge says now. The badge clears a few seconds after the
  // action and a posted blind keeps the seat dealt in, so without this both
  // blinds came back as live opponents in every preflop re-raise pot.
  markFoldedByMissingCards(seats);

  const heroSeat = heroIdx >= 0 ? seats[heroIdx] : null;
  const rawHero = heroIdx >= 0 ? raw.seats[heroIdx] : null;

  if (heroSeat && heroRes.identifiedBy === 'held') {
    warnings.push("Your seat's name is not readable this pass; holding the seat you were last found on.");
  }
  if (!heroSeat) {
    warnings.push(
      heroUsername
        ? `No seat named "${heroUsername}". Check the username in Settings — it must match the table exactly.`
        : 'Set your table username in Settings so your seat can be found.',
    );
  }
  if (heroSeat && heroSeat.cards.length > 2) {
    blocking = `Your hand read as ${heroSeat.cards.length} cards (${heroSeat.cards.join(' ')}) — a read caught mid-animation.`;
  }
  const dup = duplicateCards(heroSeat?.cards ?? [], board);
  if (dup.length) {
    blocking = `${dup.join(', ')} read twice between your hand and the board — a read caught mid-animation.`;
  }
  if (heroSeat && heroSeat.cards.length === 1) {
    // Almost always a read that landed mid-flip: the client turns the two hole
    // cards a beat apart, so for a moment one is readable and the other is
    // still a card back. Blocking is right either way — half a hand must never
    // reach the solver — but the caller can retry this one, unlike a card the
    // book genuinely does not know.
    blocking =
      heroSeat.faceDown > 0
        ? 'Your second hole card has not finished turning over.'
        : 'Only one of your hole cards could be identified.';
  }

  // The seat the client's own timer is on. Reported, and deliberately not fed
  // into the turn decision below — see RawSeat.clock.
  const clockSeat = raw.seats.findIndex((s) => !!s.clock && !s.empty);

  // ── Turn ────────────────────────────────────────────────────────────────
  const buttons = raw.buttons.filter((b) => !b.disabled).map((b) => b.label);
  const presets = raw.presets.filter((b) => !b.disabled).map((b) => b.label);
  const heroActive = !!rawHero?.active;
  const anyoneActive = raw.seats.some((s) => s.active);
  const anyCards = raw.seats.some((s) => s.cards.length + s.faceDown > 0);

  let turn: TurnState;
  if (!anyCards) turn = 'no-hand';
  else if (buttons.length > 0 || (heroActive && !heroSeat?.folded)) turn = 'ours';
  else if (anyoneActive) turn = 'theirs';
  else turn = 'unknown';

  // ── Positions, frozen for the hand ──────────────────────────────────────
  // Recomputed while the deal settles, then held from hero's first turn or
  // the flop, whichever comes first, so a late redraw cannot relabel anyone.
  if (anyCardsNow) {
    const live = new Map<number, string>();
    for (const st of seats) if (st.position) live.set(st.index, st.position);
    const fixed = handMemory.positions(live, turn === 'ours' || raw.board.length >= 3);
    for (const st of seats) st.position = fixed.get(st.index) ?? null;
  }

  // ── Price ───────────────────────────────────────────────────────────────
  // Decided by the action bar, falling back to the chips only when the bar is
  // silent — and never against it. See price.ts for why the felt loses.
  const price = readPrice({
    buttons: raw.buttons,
    ours: turn === 'ours',
    maxBet: raw.seats.reduce((a, s) => Math.max(a, num(s.bet)), 0),
    heroBet: num(rawHero?.bet),
  });
  const toCall = price.toCall;
  if (price.blocking) {
    blocking = price.blocking;
    // On a site with no printed bets the price came from stack changes; say why
    // there was none, so the report shows the cause and not only the symptom.
    const ls = vision.isActive() ? vision.ledgerState() : null;
    if (ls && ls.why) blocking += ` Bets from stack changes are not known yet: ${ls.why}.`;
  }

  // ── A price the last street left behind ─────────────────────────────────
  //
  // One pass is one DOM read, but the client updates the board, the chips and
  // the action bar at different instants. The turn card down, every seat's
  // chips swept to zero, and the bar still reading the flop's "Call 3.3" is a
  // real snapshot the loop once solved and logged as a second call — never
  // pressed, because the re-read before the click had moved on, but on the
  // record as a decision. Not a fault to stop on: the next pass has the new
  // bar. So it is simply not our turn yet, and the frame says so.
  const chipsAllZero = raw.seats.every((s) => num(s.bet) <= 0);
  if (
    turn === 'ours' &&
    price.source === 'call-button' &&
    toCall > 0 &&
    chipsAllZero &&
    lastPricePass !== null &&
    raw.board.length > lastPricePass.boardLen &&
    Math.abs(toCall - lastPricePass.toCall) <= toCall * 0.001
  ) {
    warnings.push(
      `The action bar still reads Call ${toCall} from the previous street while every seat's chips are zero — ` +
        'waiting for it to catch up with the new board.',
    );
    turn = 'unknown';
  }
  lastPricePass = { boardLen: raw.board.length, toCall };

  // The client's readout already contains the current street's bets, so adding
  // them counted the street twice — a doubled pot preflop. See readPot.
  const streetBets = raw.seats.reduce((a, s) => a + num(s.bet), 0);
  const potTotal = readPot(num(raw.pot), streetBets);

  if (potTotal <= 0 && turn === 'ours') warnings.push('The pot reads as zero.');

  if (turn === 'ours' && raw.buttons.length === 0) {
    warnings.push('It is your turn but no action buttons could be read.');
  }

  // "Not yet readable", rather than "none readable": a hand caught halfway
  // through the reveal has one of each, and treating that as fully dealt would
  // skip the retry that fixes it.
  const cardsFaceDown = !!rawHero && rawHero.cards.length < 2 && rawHero.faceDown > 0;

  // ── Is this one table, or two of them stacked on top of each other? ─────
  //
  // The client can sit at several tables behind a tab strip. Every query in the
  // extractor is document-wide, so a second table left mounted while hidden is
  // not a second read — it is the same read with both tables poured into it.
  // The seats merge into one impossible ring, the bet geometry centres itself
  // between two layouts, and the action bar can belong to the table this pass
  // never evaluated.
  //
  // Blocking rather than warning, and blocking rather than guessing which half
  // is which. Every other silent failure in this app produced numbers that were
  // merely wrong; this one produces a click on a table nobody looked at, for
  // real money. Ten is chosen because no single table in this client seats more
  // than nine plus a little slack — it cannot fire on a legitimate read.
  const tables = raw.tables ?? { total: 1, visible: 1 };
  if (raw.seats.length > 10 || tables.total > 1) {
    blocking =
      `${tables.total} tables are mounted in the page (${tables.visible} on screen) and ${raw.seats.length} ` +
      'seats were read as one ring. Every read is document-wide, so this pass is two tables merged into ' +
      'one — and the action bar may belong to the other one. Close the extra table before playing; ' +
      'multi-tabling needs each read scoped to its own table first.';
  }

  // ── Is anybody's money being read at all? ───────────────────────────────
  if (seats.some((s) => s.betSource !== null)) {
    readsWithoutBet = 0;
    betMissReported = false;
  } else if (++readsWithoutBet >= BET_MISS_AFTER && !betMissReported) {
    betMissReported = true;
    const seen = raw.betCandidates
      .slice(0, 8)
      .map((c) => `${c.classes || '(no class)'} "${c.text}" ${c.w}x${c.h} → seat ${c.seat === null ? 'none' : c.seat + 1}`);
    warnings.push(
      `No player's bet has been readable for ${readsWithoutBet} reads — every opponent statistic derived from ` +
        'bet sizes will be empty. Bet-ish elements on the page: ' +
        `${seen.join(' | ') || 'none found at all'}.`,
    );
    logger.error(
      `[table] no bet has been read in ${readsWithoutBet} passes — opponent stats are not being collected. ` +
        `Candidates: ${seen.join(' | ') || 'none'}`,
    );
  }

  // ── The hand, as one object ─────────────────────────────────────────────
  const viewTable = raw.seats.length > 0;
  const seatOf = (pos: string): number => seats.find((st) => st.position === pos)?.index ?? -1;
  const heroCardsNow = heroSeat?.cards ?? [];
  const showdown = seats.some((st) => !st.hero && st.cards.length > 0);
  const phase: DomHandState['phase'] = !anyCards
    ? 'between_hands'
    : board.length === 1 || board.length === 2 || (heroSeat && !heroSeat.folded && heroCardsNow.length < 2)
      ? 'dealing'
      : showdown
        ? 'showdown'
        : 'betting';
  const turnId =
    turn === 'ours' && anyCards
      ? stableHash([handKey, board.join(''), heroCardsNow.join(''), Math.round((toCall / chipsPerBB) * 100), Math.round((potTotal / chipsPerBB) * 100), Math.round((heroSeat?.stackBB ?? 0) * 100)])
      : null;
  if (turnId) {
    if (!heroTurn || heroTurn.id !== turnId) heroTurn = { id: turnId, since: Date.now() };
  } else {
    heroTurn = null;
  }
  const handLive = anyCards;
  const seatStatusMap: DomHandState['seatStatus'] = {};
  for (const st of seats) {
    const rs = raw.seats[st.index];
    seatStatusMap[st.index] = {
      status: seatStatus({
        empty: st.empty,
        name: rs.name,
        dealtIn: st.dealtIn,
        folded: st.folded,
        stackBB: st.stackBB,
        stackReadable: typeof rs.stack === 'number' && Number.isFinite(rs.stack),
        handLive,
      }),
      nameReadable: nameReadable(rs.name),
    };
    if (st.hero && raw.sitBackButton) seatStatusMap[st.index].status = 'sitting_out';
  }
  const lim = raw.betInput && !raw.betInput.disabled ? raw.betInput : null;
  const hand: DomHandState = {
    handId: anyCards ? handKey : null,
    handNumber: handMemory.handNumber,
    seq: ++readSeq,
    stateHash: '',
    turnId,
    heroTurnSince: turnId && heroTurn ? heroTurn.since : null,
    view: viewTable ? 'table' : 'no_table',
    phase,
    dealerSeat,
    sbSeat: seatOf('SB'),
    bbSeat: seatOf('BB'),
    positionSource,
    positionsFrozen: handMemory.positionsFrozen,
    heroIdentifiedBy: heroRes.identifiedBy,
    boards: split.boards,
    runItTwice: split.runItTwice,
    boardComplete: board.length === 0 || board.length >= 3,
    holeCardsComplete: heroCardsNow.length === 2,
    betLimits:
      lim && bigBlind > 0 && (lim.min !== null || lim.max !== null)
        ? { minBB: lim.min !== null ? lim.min / chipsPerBB : null, maxBB: lim.max !== null ? lim.max / chipsPerBB : null }
        : null,
    seatStatus: seatStatusMap,
  };
  hand.stateHash = stableHash([
    hand.handId,
    turn,
    board,
    heroCardsNow,
    Math.round(potTotal * 100),
    Math.round(toCall * 100),
    seats.map((st) => [st.name, Math.round(st.stackBB * 100), Math.round(st.betBB * 100), st.folded, st.position, st.lastAction]),
    buttons,
  ]);

  // Outside a table (the lobby, say) the stake labels in the lobby read as
  // presets. Nothing there is an action.
  const outButtons = viewTable ? buttons : [];
  const outPresets = viewTable ? presets : [];

  // A read the app refuses to act on, when it came off the screen reader, is
  // the commonest way a new site fails — and the refusal is made up here, above
  // the reader, so the site journal never heard of it. Seen on the first live
  // check (2026-12-01): a site whose Call button prints no amount reads a price
  // of zero, every press is refused, and the journal said the read was clean.
  // Only on hero's turn (the mid-animation ones clear by themselves) and once
  // per distinct reason, with a picture.
  if (blocking && turn === 'ours' && vision.isActive()) {
    const wrote = journal.noteOnChange(
      'blocked',
      blocking.replace(/[0-9]+(?:\.[0-9]+)?/g, '#').slice(0, 80),
      'read-blocked',
      {
        reason: blocking,
        buttons,
        presets: presets.length,
        potChips: potTotal,
        toCallChips: toCall,
        chipsPerBB,
        seatsWithBet: seats.filter((s) => s.betBB > 0).length,
        seats: seats.length,
        ledger: vision.ledgerState(),
      },
      10_000,
    );
    if (wrote) journal.shot('read-blocked', vision.diagnosticPng);
  }

  return {
    at: raw.at,
    ms: Date.now() - started,
    tableId: raw.tableId,
    seats,
    seatCount: raw.seats.length,
    dealtIn: n,
    heroIndex: heroIdx,
    heroPosition: heroSeat?.position ?? null,
    board,
    potBB: potTotal / chipsPerBB,
    toCallBB: toCall / chipsPerBB,
    heroStackBB: heroSeat?.stackBB ?? 0,
    // `num()` turns an absent stack into 0, which is indistinguishable from a
    // bust downstream. Say plainly whether the client printed a number, so the
    // stack guard can refuse to bank a zero it never actually read.
    heroStackReadable: typeof rawHero?.stack === 'number' && Number.isFinite(rawHero.stack),
    // Hero is out of this hand. Load-bearing for the loss ceiling: once hero has
    // folded, the pot keeps growing on other players' money and stops bounding
    // hero's loss at all.
    heroFolded: !!heroSeat?.folded,
    smallBlind,
    bigBlind,
    // In big blinds, like everything else the engine is handed.
    anteBB: bigBlind > 0 && raw.ante !== null && raw.ante > 0 ? raw.ante / bigBlind : 0,
    chipsPerBB,
    blindsCarried: resolved.carried,
    turn,
    buttons: outButtons,
    presets: outPresets,
    hasBetInput: viewTable && !!raw.betInput && !raw.betInput.disabled,
    dealOptions:
      raw.dealAccept || raw.dealDecline
        ? { accept: raw.dealAccept?.label ?? null, decline: raw.dealDecline?.label ?? null }
        : null,
    confirmFold: raw.confirmFold ? { canCheck: !!raw.confirmFold.canCheck } : null,
    openButton: raw.openButton ? { x: Math.round(raw.openButton.x), y: Math.round(raw.openButton.y) } : null,
    sittingOut: !!raw.sitBackButton,
    sitOutRequested: !!raw.sitOutRequested,
    // Only the ones nothing claimed. An assigned candidate is just a bet that
    // worked, and recording those on every frame would double the file for no
    // diagnostic value.
    betCandidates: raw.betCandidates
      .filter((c) => c.seat === null)
      .slice(0, 8)
      .map((c) => ({
        classes: c.classes,
        text: c.text,
        x: c.x,
        y: c.y,
        toSeat: c.toSeat,
        toMiddle: c.toMiddle,
        radius: c.radius,
        potZone: c.potZone,
      })),
    tables,
    cardsFaceDown,
    warnings,
    blocking,
    unknownCards,
    hand,
    clock: clockTracker.observe({
      seat: clockSeat >= 0 ? clockSeat : null,
      fill: clockSeat >= 0 ? (raw.seats[clockSeat].clockFill ?? null) : null,
      at: Date.now(),
    }),
    timeBankSec: timeBankSeconds(raw.timeBank),
  };
}

/**
 * The DOM read in the shape the rest of the app already speaks.
 *
 * Confidence is 1 throughout and that is not a shortcut: these are the
 * client's own values, not a classifier's opinion of some pixels. The one
 * place doubt survives is card identification, and that reports "unknown"
 * rather than a low score.
 */
export function toTableRead(t: DomTable): TableRead {
  const hero = t.seats.find((s) => s.hero);
  const heroCards = parseCards((hero?.cards ?? []).join(' '));
  const boardCards = parseCards(t.board.join(' '));

  const villains = t.seats.filter((s) => s.dealtIn && !s.hero && !s.folded);

  return {
    at: t.at,
    heroCards: heroCards.map((card) => ({ card, confidence: 1 })),
    boardCards: boardCards.map((card) => ({ card, confidence: 1 })),
    pot: t.potBB > 0 ? { value: t.potBB, raw: t.potBB.toFixed(2), confidence: 1 } : null,
    heroStack: t.heroStackBB > 0 ? { value: t.heroStackBB, raw: t.heroStackBB.toFixed(2), confidence: 1 } : null,
    toCall: { value: t.toCallBB, raw: t.toCallBB.toFixed(2), confidence: 1 },
    villainStacks: villains.map((v) => ({ value: v.stackBB, raw: v.stackBB.toFixed(2), confidence: 1 })),
    confidence: 1,
    warnings: t.warnings,
    ms: t.ms,
    blocking: t.blocking,
    turn: t.turn,
    heroPosition: t.heroPosition,
    liveVillains: villains.length,
    cardsFaceDown: t.cardsFaceDown,
  };
}
