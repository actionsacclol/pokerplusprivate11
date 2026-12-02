/// <reference lib="dom" />
import {
  ACTION_RE,
  CONFIRM_FOLD_RE,
  DEAL_ACCEPT_RE,
  DEAL_DECLINE_RE,
  OPEN_RE,
  PRESET_RE,
  SIT_BACK_RE,
  SIT_OUT_TOGGLE_RE,
} from './labels';
import { injectedSource } from './injected';

/**
 * The page-side extractor for the EvenBet poker client.
 *
 * `EXTRACTOR_SOURCE` is stringified and evaluated inside the
 * `poker-server.com` iframe, so the function below **must be entirely
 * self-contained** — no imports, no closure references, no TypeScript that
 * survives to runtime. Anything it needs is defined inside it. The bundler
 * mangles local names freely, which is fine; a reference to an outer binding
 * would not be.
 *
 * It returns the whole table in one round trip. Doing it in one evaluation
 * rather than a query per field matters for the same reason the screen reader
 * took a single frame: fields sampled milliseconds apart can describe a table
 * state that never existed.
 */

export interface RawSeat {
  index: number;
  name: string | null;
  stack: number | null;
  bet: number | null;
  /**
   * How `bet` was obtained — `seat-content`, `seat-class`, `nearest`, or null
   * when nothing was found.
   *
   * A bet of zero is ambiguous on its own: it means both "checked" and "the
   * selector missed". Every villain stat downstream is derived from this
   * number, and for four sessions all of them read zero because the read was
   * silently failing rather than the table being silently passive. Saying
   * which strategy produced the figure makes the difference visible in the log
   * instead of leaving it to be inferred from suspiciously round aggregates.
   */
  betSource: string | null;
  /**
   * The action badge the client prints on the seat — "Fold", "Call", "Raise".
   *
   * The one villain signal that does not depend on parsing an amount, so it
   * still works on any client skin that renders bets somewhere unexpected.
   */
  lastAction: string | null;
  empty: boolean;
  folded: boolean;
  active: boolean;
  /**
   * On the clock, from the client's own turn timer.
   *
   * Separate from `active`, which is the older guess at the same thing and is
   * what the turn logic reads. `active` tests the seat element's own class
   * list and three timer selectors, none of which this client uses: across
   * 8.47 million seat rows in one user's recordings it was never true. The
   * client marks the acting seat one level down — `.r-player.active` — and
   * draws its countdown as `.r-seat-timer > .bar > .fill`, a bar scaled along
   * x from 1 to 0 (seen live 2026-12-01). Kept apart so reading the clock
   * cannot change when the autopilot believes it is its turn.
   */
  clock?: boolean;
  /** Fraction of the turn timer left, 1 → 0, or null when there is no bar to read. */
  clockFill?: number | null;
  dealer: boolean;
  /** Face-up card SVGs; face-down cards are counted, not read. */
  cards: string[];
  faceDown: number;
  /** Seat centre in client pixels — used to derive clockwise acting order. */
  x: number;
  y: number;
  /** Raw class list, kept so an unfamiliar client state can be diagnosed. */
  classes: string;
}

export interface RawButton {
  label: string;
  /** Client-relative centre, for the optional auto-click path. */
  x: number;
  y: number;
  w: number;
  h: number;
  disabled: boolean;
}

export interface RawTable {
  ok: boolean;
  error?: string;
  url: string;
  tableId: string | null;
  seatCount: number;
  seats: RawSeat[];
  board: string[];
  /**
   * The community cards grouped by row (vertical position), each row left to
   * right. One row normally; two at a run-it-twice showdown, where the flat
   * `board` read both runs into one 6-10 card list. See handState.splitBoards.
   */
  boardRows?: string[][];
  /**
   * Elements that look like a turn clock (timer / countdown / progress), with
   * the seat they sit nearest and how full they are. Diagnostic first: the
   * seat-class test for "on the clock" has never matched on this client, and
   * this is what the next live read needs to show to fix it.
   */
  timerCandidates?: Array<{ classes: string; seat: number | null; w: number; h: number; text: string; fill: number | null }>;
  /** The action bar's time-bank control as printed ("Time Bank30s"), or null when it is not showing. */
  timeBank?: string | null;
  pot: number | null;
  pots: number[];
  smallBlind: number | null;
  bigBlind: number | null;
  /** Per-player ante, in table currency, when the stake prints a third number. */
  ante: number | null;
  /** The action buttons, present only when it is hero's turn. */
  buttons: RawButton[];
  /** Sizing presets — "3BB", "75%", "Pot", "Max". A raise is size then confirm. */
  presets: RawButton[];
  /** The amount box, for sizes no preset offers. `label` holds its value. */
  betInput: (RawButton & { min: number | null; max: number | null }) | null;
  /** The client's own reveal prompt, when it is showing one. */
  openButton: RawButton | null;
  /**
   * The client's way back in from a sit-out, when it is offering one.
   *
   * Its presence is the sit-out state: this client shows no other marker for
   * "you are seated but not being dealt to", and the seat itself reads exactly
   * as it does between hands. Without this the loop cannot tell a quiet table
   * from a table it has been benched at, and the sit-out clock runs out.
   */
  sitBackButton: RawButton | null;
  /**
   * True when the player's own "Sit out" toggle reads as ticked.
   *
   * The opposite case to `sitBackButton`, and the reason both exist: one is the
   * client benching you, the other is you deciding to sit out. Only the first is
   * the loop's to undo.
   */
  sitOutRequested: boolean;
  /**
   * The "Deal Option" prompt's answers, when it is up.
   *
   * A modal over the table with a five-second clock on it. Nothing else in the
   * read describes it, so without this the loop sees a table that has gone
   * quiet for no reason and the prompt times out on its own.
   */
  dealAccept: RawButton | null;
  dealDecline: RawButton | null;
  /**
   * The client's "are you sure you want to fold?" dialog, when it is up, and
   * whether it is offering a free check alongside.
   *
   * It appears over the action bar and blocks it, so a loop that does not know
   * about it sits there with buttons it can see and cannot press.
   */
  confirmFold: { canCheck: boolean } | null;
  /**
   * Centre of the dealer chip, found anywhere in the document.
   *
   * The chip is not a child of the seat it belongs to — it is one element that
   * moves around the table — so it is located by position and matched to the
   * nearest seat rather than by nesting.
   */
  dealerPoint: { x: number; y: number } | null;
  /**
   * The `seat-template-N` of the spot the chip is drawn on, when the client's
   * markup names one — the seat carrying the same template is the button,
   * whether or not anybody in it is in the hand. Null while the chip is moving
   * or on a client without the spots.
   */
  dealerTemplate?: string | null;
  /** Every dealer-ish element considered, so a miss can be diagnosed. */
  dealerCandidates: Array<{ classes: string; x: number; y: number; w: number; h: number; text: string }>;
  /**
   * Every bet-ish element considered, on the same principle as the dealer
   * candidates: when no seat shows a bet, this is the difference between
   * "nobody bet" and "the markup moved", and it answers it from one snapshot
   * rather than from another session spent guessing.
   */
  betCandidates: Array<{
    classes: string;
    x: number;
    y: number;
    w: number;
    h: number;
    text: string;
    seat: number | null;
    /** What the geometry measured, so a near miss can be told from a wild one. */
    toSeat: number;
    toMiddle: number;
    radius: number;
    potZone: number;
  }>;
  heroIndex: number;
  /**
   * How many tables are mounted in the page, and how many are on screen.
   *
   * The client can hold several tables at once behind a tab strip, and every
   * query in here is document-wide — the seats, the board, the pot, and the
   * action bar. If a second table stays in the DOM while hidden, all of them
   * silently return both tables at once: eighteen seats in one ring, a dealer
   * button matched across two layouts, and an action bar belonging to a table
   * this read never looked at.
   *
   * That last one is why this is counted rather than assumed. Acting on a
   * merged read is not a bad read, it is a click on the wrong table.
   */
  tables: { total: number; visible: number };
  at: number;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * How far from a seat a loose chip may sit and still belong to it.
 *
 * The radius of the seat ring: the median distance from the middle of the table
 * out to a seat. A bet is drawn somewhere on the journey between its owner and
 * the pot, so the length of that journey is the natural bound — a chip further
 * from every seat than the seats are from the middle is not on anybody's
 * journey.
 *
 * This was first calibrated from the gap between neighbouring seats, which was
 * the wrong quantity and cost a session's raises: that gap is much shorter than
 * the run to the pot, so anything drawn past roughly the halfway mark fell
 * outside it. Blinds sat close to their seats and were read; raises travelled
 * further and were not, which made every opponent look like they never raised.
 *
 * Measured from the table on screen rather than assumed, because seat spacing
 * changes with the window size, the seat count and the skin — every fixed pixel
 * radius ever written here would have been wrong at one of them. The median is
 * taken so one oddly-placed seat cannot drag the threshold.
 *
 * Exported, and injected into the page rather than copied into it, because the
 * one time a page-side helper was maintained as a second copy the copy went
 * stale — see the note on the label patterns above.
 */
export function assignRadius(seats: Point[]): Calibration {
  // Nothing to calibrate against. A radius of zero rather than one of Infinity:
  // with one seat on screen the read is already degenerate, and an unbounded
  // radius would hand that seat the main pot as its bet on every pass. A
  // missing bet announces itself — `betSource` is null and the miss counter
  // fires — where a wrong one silently poisons every statistic derived from it.
  if (seats.length < 2) return { x: 0, y: 0, radius: 0, potZone: 0 };

  // The centre is a mean and the radius is a median, and the asymmetry is the
  // point. Seats sit on a ring, and the mean of points on a ring is its centre;
  // the median of their coordinates is not — taken coordinate-wise it lands on
  // a seat when there are two of them and drifts off-centre when there are
  // nine. The radius is a different problem: one collapsed `.r-seat` with no
  // layout reports itself at the origin, which is a wild distance from
  // everything, and a median absorbs that where a mean would not.
  let x = 0;
  let y = 0;
  for (let s = 0; s < seats.length; s++) {
    x += seats[s].x;
    y += seats[s].y;
  }
  x /= seats.length;
  y /= seats.length;

  const out = seats.map((s) => Math.sqrt(Math.pow(s.x - x, 2) + Math.pow(s.y - y, 2)));
  out.sort((a, b) => a - b);
  const radius = out[Math.floor(out.length / 2)];

  // A third of the way out from the middle: wide enough to swallow the main pot
  // and the side pots stacked beside it, narrow enough to leave the rest of the
  // table to the players.
  return { x, y, radius, potZone: radius * 0.35 };
}

/**
 * The seat a loose chip belongs to, or null when it belongs to the table.
 *
 * The null case is the one that matters: the main pot is drawn in the middle,
 * which is nearest to *somebody*, and booking it as that player's bet would
 * corrupt their profile on every single read.
 *
 * Two tests, because neither is sufficient alone:
 *
 *   - Within the radius, which rejects chips sitting in dead space.
 *   - Outside the pot zone in the middle of the table, which is what actually
 *     separates a wager from a pot. The radius cannot do this job by itself:
 *     it is calibrated from the gap between neighbouring seats, and heads-up
 *     that gap is the whole width of the table — wide enough that the pot fell
 *     inside it and was booked as a bet. That is not a hypothetical; it is what
 *     the tests caught when this was radius-only.
 *
 * The second test was first written as "closer to its seat than to the middle",
 * which was too strict and cost a session's worth of raises. The client draws a
 * bet part of the way toward the pot, and how far depends on the size of the
 * chip stack: blinds and limps stay by the seat and were read, while raises sat
 * past the halfway mark and were rejected — so every villain looked like they
 * only ever posted and limped. A zone around the middle rejects the pot without
 * also rejecting the far half of the journey to it.
 *
 * The middle is taken as the centroid of the seats rather than the centre of
 * the window, so it stays right when the client is letterboxed or the table is
 * drawn off-centre, and the zone is scaled from the seat ring rather than being
 * a pixel constant.
 */
export function nearestSeat(point: Point, seats: Point[], cal: Calibration): number | null {
  if (seats.length < 2 || cal.radius <= 0) return null;

  // In the pot zone, so it is the pot — whoever it happens to be nearest to.
  const toCentre = Math.sqrt(Math.pow(point.x - cal.x, 2) + Math.pow(point.y - cal.y, 2));
  if (toCentre < cal.potZone) return null;

  let nearest: number | null = null;
  let bestD = Infinity;
  for (let s = 0; s < seats.length; s++) {
    const d = Math.sqrt(Math.pow(point.x - seats[s].x, 2) + Math.pow(point.y - seats[s].y, 2));
    if (d < bestD) {
      bestD = d;
      nearest = s;
    }
  }
  return nearest !== null && bestD <= cal.radius ? nearest : null;
}

/** Where the table is and how far a chip may stray, worked out once per read. */
export interface Calibration {
  /** The middle of the table, by median rather than mean. */
  x: number;
  y: number;
  /** How far from a seat a chip may sit and still be that seat's. */
  radius: number;
  /** Anything nearer the middle than this is a pot, not a wager. */
  potZone: number;
}

/** The geometry helpers, injected as source — see `extractorSource`. */
export interface Geometry {
  assignRadius: (seats: Point[]) => Calibration;
  nearestSeat: (point: Point, seats: Point[], cal: Calibration) => number | null;
}

/** Label patterns, injected as strings — see `labels.ts` for why they are shared. */
export interface LabelPatterns {
  action: string;
  preset: string;
  open: string;
  sitBack: string;
  sitOutToggle: string;
  dealAccept: string;
  dealDecline: string;
  confirmFold: string;
}

/* eslint-disable */
function extractorFn(heroName: string, pat: LabelPatterns, geo: Geometry): unknown {
  // Rebuilt from strings rather than written inline. This function is
  // stringified and evaluated inside the page, so it cannot import — and the
  // one time these patterns were maintained as a second copy, the copy went
  // stale and a priced call read as free. Injecting them keeps `labels.ts`,
  // which has tests, as the only definition.
  const ACTION_RE = new RegExp(pat.action, 'i');
  const PRESET = new RegExp(pat.preset, 'i');
  const OPEN_RE = new RegExp(pat.open, 'i');
  const SIT_BACK = new RegExp(pat.sitBack, 'i');
  const SIT_OUT_TOGGLE = new RegExp(pat.sitOutToggle, 'i');
  const DEAL_ACCEPT = new RegExp(pat.dealAccept, 'i');
  const DEAL_DECLINE = new RegExp(pat.dealDecline, 'i');
  const CONFIRM_FOLD = new RegExp(pat.confirmFold, 'i');
  // ── self-contained helpers ──────────────────────────────────────────────
  const txt = (el: Element | null | undefined): string => (el && el.textContent ? el.textContent.trim() : '');

  const num = (s: string): number | null => {
    if (!s) return null;
    const cleaned = s.replace(/[^0-9.,]/g, '');
    if (!cleaned) return null;
    let t = cleaned;
    if (t.indexOf(',') >= 0 && t.indexOf('.') >= 0) t = t.replace(/,/g, '');
    else if (t.indexOf(',') >= 0) {
      const parts = t.split(',');
      t = parts.length === 2 && parts[1].length <= 2 ? parts.join('.') : parts.join('');
    }
    const v = parseFloat(t);
    return isFinite(v) ? v : null;
  };

  /** Decode a card's inline SVG face; null when the card is face down. */
  const faceSvg = (card: Element): string | null => {
    const face = card.querySelector('.face') as HTMLElement | null;
    if (!face) return null;
    const bg = face.style && face.style.backgroundImage ? face.style.backgroundImage : '';
    const m = /base64,([^"')]+)/.exec(bg);
    if (!m) return null;
    try {
      return atob(m[1]);
    } catch (e) {
      return null;
    }
  };

  const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

  const box = (el: Element): { x: number; y: number; w: number; h: number } => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  };

  const visible = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = window.getComputedStyle(el as HTMLElement);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity || '1') > 0.05;
  };

  try {
    const seatEls = Array.prototype.slice.call(document.querySelectorAll('.r-seat')) as Element[];
    const seats: unknown[] = [];

    for (let i = 0; i < seatEls.length; i++) {
      const seat = seatEls[i];
      const nameEl = seat.querySelector('.player-name');
      const name = txt(nameEl) || null;

      // "Seat open" is the client's own empty marker — far more reliable than
      // inferring emptiness from a missing name, which also happens when a
      // seated player's label has not rendered yet.
      const seatText = txt(seat);
      const empty = !name && /seat\s*open/i.test(seatText);

      const stack = num(txt(seat.querySelector('.player-cash')) || txt(seat.querySelector('.r-player-stack-content')));

      // The bet, tried three ways, cheapest first. The client is free to render
      // the chips inside the seat, under a class nobody here anticipated, or —
      // as the dealer button already does — in a table-level layer positioned
      // near the seat but nested nowhere near it. Only the third strategy
      // survives that last case, and it is the one that has to run against the
      // whole document, so it happens after this loop.
      let bet = num(txt(seat.querySelector('.r-player-bet-content')));
      let betSource: string | null = bet === null ? null : 'seat-content';

      if (bet === null) {
        // Anything bet-shaped still inside the seat. Deliberately excludes the
        // stack: "player-cash" also carries a number, and reading it as a bet
        // would put every seated player in for their whole stack.
        const inner = Array.prototype.slice.call(
          seat.querySelectorAll('[class*="bet"], [class*="Bet"], [class*="wager"], [class*="chip"]'),
        ) as Element[];
        for (let b = 0; b < inner.length; b++) {
          const icls = String(inner[b].className || '');
          if (/cash|stack|input|button/i.test(icls)) continue;
          if (!visible(inner[b])) continue;
          const v = num(txt(inner[b]));
          if (v !== null && v > 0) {
            bet = v;
            betSource = 'seat-class';
            break;
          }
        }
      }

      // The action badge. Matched on text rather than class, because the class
      // names vary by skin but the words do not — and the words are the same
      // ones the action bar uses, which is precisely why the button scan below
      // has to exclude anything inside a seat.
      let lastAction: string | null = null;
      const badges = Array.prototype.slice.call(
        seat.querySelectorAll('[class*="action"], [class*="Action"], [class*="status"], [class*="label"], [class*="badge"]'),
      ) as Element[];
      for (let b = 0; b < badges.length; b++) {
        const bt = txt(badges[b]);
        if (!bt || bt.length > 16) continue;
        if (!visible(badges[b])) continue;
        if (ACTION_RE.test(bt)) {
          lastAction = bt;
          break;
        }
      }

      const cardEls = Array.prototype.slice.call(seat.querySelectorAll('.r-card')) as Element[];
      const cards: string[] = [];
      let faceDown = 0;
      for (let c = 0; c < cardEls.length; c++) {
        const svg = faceSvg(cardEls[c]);
        const cls = cardEls[c].className ? String(cardEls[c].className) : '';
        if (svg && cls.indexOf('close-card') < 0) cards.push(svg);
        else faceDown++;
      }

      const cls = String(seat.className || '');
      const centre = box(seat);

      // The turn timer. The bar's fill is scaled along x by an inline
      // transform the client rewrites every frame — matrix3d(a, …), matrix(a, …)
      // or scaleX(a) — and `a` is the fraction of the clock that is left.
      const seatTimer = seat.querySelector('.r-seat-timer, .SeatTimerContainer');
      const playerEl = seat.querySelector('.r-player');
      const playerActive = !!playerEl && /(^|\s)active(\s|$)/.test(String(playerEl.className || ''));
      let clockFill: number | null = null;
      if (seatTimer) {
        const fillEl = seatTimer.querySelector('.fill');
        const tf = fillEl ? String(fillEl.getAttribute('style') || '') : '';
        const at = tf.search(/matrix3d\(|matrix\(|scaleX\(/);
        if (at >= 0) {
          const v = parseFloat(tf.slice(tf.indexOf('(', at) + 1));
          if (isFinite(v)) clockFill = Math.max(0, Math.min(1, v));
        }
      }

      seats.push({
        index: i,
        name: name,
        stack: stack,
        bet: bet,
        betSource: betSource,
        lastAction: lastAction,
        empty: empty,
        folded: !!seat.querySelector('.folded-cards'),
        // The client marks whoever is on the clock. Class names vary by skin,
        // so a visible countdown timer counts as the same signal — this is the
        // turn detection the screen reader had to infer from the action bar.
        active:
          /(^|[\s-])(active|current|turn|thinking)([\s-]|$)/i.test(cls) ||
          !!seat.querySelector('.r-timer, .timer-line, .r-progress-timer'),
        clock: !!seatTimer || playerActive,
        clockFill: clockFill,
        dealer: !!seat.querySelector('.dealer-target.active, .dealer-target.show, .dealer-button, .r-dealer'),
        cards: cards,
        faceDown: faceDown,
        x: centre.x,
        y: centre.y,
        classes: cls,
      });
    }

    /**
     * Whether this element belongs to somebody's seat rather than to the action
     * bar.
     *
     * The client prints each player's last action on their seat — a "Fold"
     * badge on the player who folded, "Raise" on the player who raised — and
     * those read exactly like action buttons, because the filter here is on the
     * text and the text is the same word.
     *
     * Counting them meant hero's "action bar" was populated by other people's
     * moves: `turn` came out as ours on somebody else's turn, and `toCall` could
     * be priced off a badge. Then the badges faded a second later and the click
     * found nothing, which is the failure that surfaced as "could not find an
     * enabled Call button" with no buttons on screen.
     *
     * The reveal prompt is exempt: it sits in hero's own card widget, which may
     * legitimately be inside the seat element.
     *
     * The bet scan below uses it for the mirror-image reason: a chip drawn
     * inside a seat has already been read by that seat, and picking it up again
     * from the document would hand it to whichever seat is nearest on screen.
     */
    const insideSeat = (el: Element): boolean => {
      for (let s = 0; s < seatEls.length; s++) if (seatEls[s].contains(el)) return true;
      return false;
    };

    // ── Bets rendered outside the seats ───────────────────────────────────
    //
    // The third strategy, and the one that matters. A bet chip is often not a
    // child of the seat it belongs to: the client animates it from the seat to
    // the pot, so it lives in a table-level layer and is positioned near its
    // owner rather than nested under them. The dealer button has exactly this
    // shape and is already found this way.
    //
    // Assignment is to the nearest seat centre, with a distance guard so the
    // main pot — which sits in the middle, far from everyone — cannot be
    // adopted by whichever seat happens to be closest to the centre. The guard
    // calibrates itself off the table's own geometry rather than a pixel
    // constant, so it holds at any window size or seat count.
    const betCandidates: unknown[] = [];
    const seatPts = seats.map((s) => ({ x: (s as { x: number }).x, y: (s as { y: number }).y }));
    const cal = geo.assignRadius(seatPts);

    const betEls = Array.prototype.slice.call(
      document.querySelectorAll('[class*="bet"], [class*="Bet"], [class*="wager"], [class*="chip"], [class*="Chip"]'),
    ) as Element[];

    for (let i = 0; i < betEls.length; i++) {
      const el = betEls[i];
      const cls = String(el.className || '');
      // The bet input, the preset buttons and the pot displays all match the
      // class filter and none of them are somebody's wager.
      if (/input|button|preset|side-pot|total-pot/i.test(cls)) continue;
      if (insideSeat(el)) continue;
      if (!visible(el)) continue;
      // A box holding several amounts is not an amount. While chips are being
      // swept together the client parks two or three stacks under one wrapper,
      // and the wrapper's text is their digits run together: "750" beside
      // "200" reads as 750,200. At a 100/200 table that put a 3,751bb raise on
      // a seat with 249bb behind — 11 such "bets" in one 54-hand session, ten
      // hands recorded with pots in the thousands of big blinds, and a price
      // of 3,746bb on the frames in between. The stacks inside are candidates
      // in their own right, so nothing is lost by passing over the wrapper.
      let amountLeaves = 0;
      const inner = el.querySelectorAll('*');
      for (let q = 0; q < inner.length && amountLeaves < 2; q++) {
        if (inner[q].childElementCount === 0 && /[0-9]/.test(inner[q].textContent || '')) amountLeaves++;
      }
      if (amountLeaves > 1) continue;
      const v = num(txt(el));
      if (v === null || v <= 0) continue;

      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;

      const nearest = geo.nearestSeat({ x: cx, y: cy }, seatPts, cal);

      if (betCandidates.length < 24) {
        let toSeat = Infinity;
        for (let s = 0; s < seatPts.length; s++) {
          const d = Math.sqrt(Math.pow(cx - seatPts[s].x, 2) + Math.pow(cy - seatPts[s].y, 2));
          if (d < toSeat) toSeat = d;
        }
        betCandidates.push({
          classes: cls,
          x: Math.round(cx),
          y: Math.round(cy),
          w: Math.round(r.width),
          h: Math.round(r.height),
          text: txt(el).slice(0, 12),
          seat: nearest,
          toSeat: Math.round(isFinite(toSeat) ? toSeat : -1),
          toMiddle: Math.round(Math.sqrt(Math.pow(cx - cal.x, 2) + Math.pow(cy - cal.y, 2))),
          radius: Math.round(cal.radius),
          potZone: Math.round(cal.potZone),
        });
      }

      if (nearest === null) continue;
      const owner = seats[nearest] as { bet: number | null; betSource: string | null };
      // Never overrides a bet already read from inside the seat: that one is
      // unambiguously the right player's, and this one is an inference from
      // where it happens to be drawn.
      if (owner.bet === null || owner.bet === 0) {
        owner.bet = v;
        owner.betSource = 'nearest';
      }
    }

    // ── Board ─────────────────────────────────────────────────────────────
    // Sorted left to right. DOM order is not guaranteed to be board order —
    // the turn and river are appended as separate nodes and the client
    // positions them with `left: N%` — and a board read out of order turns
    // a made straight into nothing.
    const boardHolder = document.querySelector('.r-table-cards');
    const board: string[] = [];
    if (boardHolder) {
      const bc = (Array.prototype.slice.call(boardHolder.querySelectorAll('.r-card')) as Element[])
        .map(function (el) {
          return { el: el, left: el.getBoundingClientRect().left, svg: faceSvg(el) };
        })
        .filter(function (c) {
          return !!c.svg;
        })
        .sort(function (a, b) {
          return a.left - b.left;
        });
      for (let i = 0; i < bc.length; i++) board.push(bc[i].svg as string);
    }
    // The same cards by row: a second run is drawn on its own line.
    const boardRows: string[][] = [];
    if (boardHolder) {
      const rc = (Array.prototype.slice.call(boardHolder.querySelectorAll('.r-card')) as Element[])
        .map(function (el) {
          const r = el.getBoundingClientRect();
          return { top: r.top, h: r.height, left: r.left, svg: faceSvg(el) };
        })
        .filter(function (c) {
          return !!c.svg;
        })
        .sort(function (a, b) {
          return a.top - b.top || a.left - b.left;
        });
      let row: Array<{ top: number; h: number; left: number; svg: string | null }> = [];
      for (let i = 0; i < rc.length; i++) {
        if (row.length && Math.abs(rc[i].top - row[0].top) > Math.max(6, row[0].h * 0.5)) {
          boardRows.push(
            row
              .sort(function (a, b) {
                return a.left - b.left;
              })
              .map(function (c) {
                return c.svg as string;
              }),
          );
          row = [];
        }
        row.push(rc[i]);
      }
      if (row.length)
        boardRows.push(
          row
            .sort(function (a, b) {
              return a.left - b.left;
            })
            .map(function (c) {
              return c.svg as string;
            }),
        );
    }

    // ── Pot and blinds ────────────────────────────────────────────────────
    // The pot is a `.title` reading "Pot:" with the amount in the next
    // `.value`; blinds are the only `.value` shaped like "0.01/0.02".
    let pot: number | null = null;
    const pots: number[] = [];
    let small: number | null = null;
    let big: number | null = null;
    let ante: number | null = null;

    const titles = Array.prototype.slice.call(document.querySelectorAll('.title')) as Element[];
    for (let i = 0; i < titles.length; i++) {
      if (!/^pot/i.test(txt(titles[i]))) continue;
      const holder = titles[i].parentElement;
      const v = holder ? holder.querySelector('.value') : null;
      const parsed = num(txt(v));
      if (parsed !== null) {
        pot = parsed;
        break;
      }
    }

    // A stake is only believed when it is shaped like a stake, and only from
    // the first element that says so. The old rule scanned every `.value` for
    // "n/n", kept the LAST match, and guarded it with `bb > sb` alone — which
    // `sb = 0` satisfies. Any unrelated counter further down the DOM ("0/1")
    // therefore overwrote the real blinds with `bigBlind = 1`, the mid-session
    // stake guard read that as 0.02 → 1, and the run halted. Ten of one user's
    // sessions died that way on 2026-08-16, two of them while ahead.
    //
    // So: anchor on the blinds' own `.title` exactly as the pot above does, and
    // fall back to the FIRST value that could be a real stake — small blind
    // above zero, big blind above it, and the ratio between them one a poker
    // room actually spreads.
    // A third number is the ante — "25/50/5" — and still a stake; the first
    // two are the blinds. Without this the text stops matching the moment an
    // ante table prints it, and every pass after the first reads no blinds.
    //
    // The ante is CAPTURED, not merely tolerated. Downstream, preflop limpers
    // are inferred from how far the pot exceeds the dead money, and every
    // caller assumed the dead money was a small blind plus a big blind. On an
    // ante table that arithmetic invents a limper who does not exist, on every
    // hand — so the third number has to travel with the other two.
    const BLINDS_RE = /^([0-9]+(?:\.[0-9]+)?)\s*\/\s*([0-9]+(?:\.[0-9]+)?)(?:\s*\/\s*([0-9]+(?:\.[0-9]+)?))?$/;
    const readBlinds = (el: Element | null): boolean => {
      const m = el ? BLINDS_RE.exec(txt(el)) : null;
      if (!m) return false;
      const sb = parseFloat(m[1]);
      const bb = parseFloat(m[2]);
      if (!isFinite(sb) || !isFinite(bb)) return false;
      if (!(sb > 0) || !(bb > sb)) return false;
      if (bb / sb < 1.5 || bb / sb > 3) return false;
      small = sb;
      big = bb;
      // An ante larger than the big blind is not an ante; a big-blind ante is
      // exactly one big blind and is the largest shape anybody spreads.
      const an = m[3] === undefined ? null : parseFloat(m[3]);
      ante = an !== null && isFinite(an) && an > 0 && an <= bb ? an : null;
      return true;
    };

    for (let i = 0; i < titles.length && big === null; i++) {
      if (!/blind/i.test(txt(titles[i]))) continue;
      const holder = titles[i].parentElement;
      readBlinds(holder ? holder.querySelector('.value') : null);
    }

    const values = Array.prototype.slice.call(document.querySelectorAll('.value')) as Element[];
    for (let i = 0; i < values.length && big === null; i++) readBlinds(values[i]);

    const sidePots = Array.prototype.slice.call(document.querySelectorAll('.r-side-pot-component')) as Element[];
    for (let i = 0; i < sidePots.length; i++) {
      const v = num(txt(sidePots[i]));
      if (v !== null && v > 0) pots.push(v);
    }

    // ── Action buttons ────────────────────────────────────────────────────
    //
    // Present only on hero's turn, which makes them the turn test. The filter
    // is on the *text*, not the class, because the client also renders a row
    // of pre-action checkboxes ("Fold to any bet", "Check/Fold") that look
    // like buttons and contain the same words. Those are checkboxes, not the
    // action bar, and mistaking them for it is exactly the bug that made the
    // screen reader advise on other people's decisions.
    const buttons: unknown[] = [];
    const presets: unknown[] = [];
    let openButton: unknown = null;
    let sitBackButton: unknown = null;
    let dealAccept: unknown = null;
    let dealDecline: unknown = null;

    const btnEls = Array.prototype.slice.call(
      document.querySelectorAll('button, .button, .r-button, [class*="action-button"], [role="button"]'),
    ) as Element[];

    for (let i = 0; i < btnEls.length; i++) {
      const el = btnEls[i];
      // Nested button-in-button would double-count; keep the innermost.
      if (el.querySelector('button, .button, [role="button"]')) continue;
      const t = txt(el);
      if (!t || t.length > 24) continue;
      if (!visible(el)) continue;

      const cls = String(el.className || '');
      if (/checkbox|toggle|switch/i.test(cls)) continue;
      // The sit-out prompt is exempt for the same reason the reveal prompt is:
      // it is drawn over hero's own seat, and dropping everything inside a seat
      // as a last-action badge would drop the one control that ends the sit-out.
      if (insideSeat(el) && !OPEN_RE.test(t) && !SIT_BACK.test(t)) continue;

      const b = box(el);
      const rec = {
        label: t,
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        disabled: !!(el as HTMLButtonElement).disabled || /disabled/i.test(cls),
      };

      if (OPEN_RE.test(t)) {
        if (!openButton) openButton = rec;
        continue;
      }
      // Kept whether or not it reads as enabled. The caller has to be able to
      // tell "sitting out, and here is the way back" from "sitting out, and the
      // client is not offering one yet" — collapsing those into one absence is
      // how a benched run looks identical to a quiet one.
      if (SIT_BACK.test(t)) {
        if (!sitBackButton) sitBackButton = rec;
        continue;
      }
      // The deal prompt's answers. Kept out of the action bar: they are not
      // moves, and a "Decline" counted as a button would make `turn` read as
      // ours while a modal is covering the table.
      if (DEAL_ACCEPT.test(t)) {
        if (!dealAccept) dealAccept = rec;
        continue;
      }
      if (DEAL_DECLINE.test(t)) {
        if (!dealDecline) dealDecline = rec;
        continue;
      }
      if (PRESET.test(t)) {
        presets.push(rec);
        continue;
      }
      if (ACTION_RE.test(t)) buttons.push(rec);
    }

    // ── The player's own sit-out toggle ───────────────────────────────────
    //
    // Read, never clicked. A ticked "Sit out" is a person deciding to sit out,
    // which is the one sit-out the loop has no business ending: the inactivity
    // prompt is something the client did to you, this is something you did on
    // purpose, and they are only superficially the same state.
    //
    // Every uncertainty here resolves toward "leave it alone". A false positive
    // costs one manual click of the client's own prompt; a false negative would
    // have the loop un-tick a decision the player made, which is the failure
    // worth avoiding. That is why `active` counts as ticked, and why an
    // unreadable toggle beside the right wording is still treated as ticked.
    let sitOutRequested = false;
    const readsChecked = (el: Element): boolean => {
      if ((el as HTMLInputElement).checked === true) return true;
      if (el.getAttribute && el.getAttribute('aria-checked') === 'true') return true;
      return /(^|[\s_-])(checked|selected|active|on)([\s_-]|$)/i.test(String(el.className || ''));
    };
    const toggleEls = Array.prototype.slice.call(
      document.querySelectorAll(
        'input[type="checkbox"], [class*="checkbox"], [class*="toggle"], [class*="switch"], [role="checkbox"]',
      ),
    ) as Element[];
    for (let i = 0; i < toggleEls.length && !sitOutRequested; i++) {
      const el = toggleEls[i];
      if (!visible(el)) continue;
      // A bare <input> carries no text of its own — the wording is in whatever
      // wraps it, so walk out a few levels looking for a label short enough to
      // be one.
      let label = txt(el);
      for (let n: Element | null = el.parentElement, up = 0; !SIT_OUT_TOGGLE.test(label) && n && up < 3; n = n.parentElement, up++) {
        const s = txt(n);
        if (s && s.length <= 24) label = s;
      }
      if (!SIT_OUT_TOGGLE.test(label)) continue;
      if (readsChecked(el)) sitOutRequested = true;
    }

    // The fold confirmation, found by its question rather than its buttons.
    //
    // Its Fold and Check are indistinguishable from the action bar's by text,
    // so the dialog has to be identified by the thing only it says. `canCheck`
    // decides the answer: the client only offers the option when checking is
    // free, and a free check beats a fold every time.
    let confirmFold: unknown = null;
    if (document.body && document.createTreeWalker) {
      // 4 is NodeFilter.SHOW_TEXT.
      const walker = document.createTreeWalker(document.body, 4);
      for (let node = walker.nextNode(); node && !confirmFold; node = walker.nextNode()) {
        const s = (node.nodeValue || '').trim();
        if (!s || s.length > 200 || !CONFIRM_FOLD.test(s)) continue;
        const el = node.parentElement;
        if (!el || !visible(el)) continue;

        // The offer of a check may sit in a sibling line of the same dialog, so
        // read the enclosing block rather than this one text node.
        let scope: Element = el;
        for (let up = 0; up < 4 && scope.parentElement; up++) scope = scope.parentElement;
        confirmFold = { canCheck: /you\s+may\s+check|can\s+check/i.test(txt(scope)) };
      }
    }

    // The reveal prompt again, by text, when it did not look like a button.
    //
    // This client draws it as a plain container that matches none of the button
    // selectors, so the sweep above misses it entirely and the caller is told
    // there is no prompt while one is plainly on screen. Searching the document
    // by text is safe for this one label and no other: it is not an action, and
    // the worst a false positive costs is a click that reveals nothing.
    if (!openButton && document.body && document.createTreeWalker) {
      // 4 is NodeFilter.SHOW_TEXT, spelled out rather than assumed.
      const walker = document.createTreeWalker(document.body, 4);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const s = (node.nodeValue || '').trim();
        if (!s || s.length > 24 || !OPEN_RE.test(s)) continue;
        const el = node.parentElement;
        if (!el || !visible(el)) continue;
        const b = box(el);
        openButton = { label: s, x: b.x, y: b.y, w: b.w, h: b.h, disabled: false };
        break;
      }
    }

    // The amount box, when the client exposes one. Typing into it is the only
    // way to hit a size no preset offers.
    //
    // Ranked rather than first-past-the-post. An empty text input satisfies
    // "the value looks like a number" exactly as well as the bet box does, and
    // a table page has others on it — chat, search, the cashier. Picking the
    // wrong one is not a miss that shows up in a log: it types the raise into
    // the chat box and then presses Raise on whatever the box was already
    // holding. Worse now than it was, because whether this exists at all is
    // what tells the loop a raise can be sized — get it wrong and a short stack
    // goes back to planning a preset the client never drew.
    let betInput: unknown = null;
    let betScore = -1;
    const inputs = Array.prototype.slice.call(
      document.querySelectorAll('input[type="text"], input[type="number"], .bet-amount input, .r-bet-input input'),
    ) as Element[];
    for (let i = 0; i < inputs.length; i++) {
      if (!visible(inputs[i])) continue;
      const v = (inputs[i] as HTMLInputElement).value ?? '';
      if (!/^[0-9.,]*$/.test(v)) continue;

      // Named by the client beats typed as a number beats holding one. The
      // last of those matters most in practice: this client pre-fills the box
      // with the minimum raise, so an amount already sitting in it is the
      // strongest evidence available that it is the amount box.
      let score = 0;
      try {
        if (inputs[i].matches && inputs[i].matches('.bet-amount input, .r-bet-input input')) score += 4;
      } catch {
        /* a selector this engine will not parse simply scores nothing */
      }
      if ((inputs[i] as HTMLInputElement).type === 'number') score += 2;
      if (/[0-9]/.test(v)) score += 1;
      if (score <= betScore) continue;

      betScore = score;
      const b = box(inputs[i]);
      // The legal band, carried through to the read so a raise the client would
      // have refused is visible in the recording rather than only in the modal
      // it produced. The click path clamps against the same numbers.
      const lim = (name: string): number | null => {
        const raw = inputs[i].getAttribute(name);
        if (raw === null || raw === '') return null;
        const n = parseFloat(String(raw).replace(/,/g, ''));
        return isFinite(n) ? n : null;
      };
      betInput = {
        label: v,
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        disabled: !!(inputs[i] as HTMLInputElement).disabled,
        min: lim('min'),
        max: lim('max'),
      };
    }

    // ── Dealer chip ───────────────────────────────────────────────────────
    //
    // Located by geometry, not by nesting. The client keeps a single chip and
    // animates it around the table, so it lives wherever the layout puts it —
    // often a sibling of the seats rather than a child of one. Its position is
    // then matched to the nearest seat, which works whatever the markup does.
    //
    // `.dealer-target` is excluded from being the chip itself: the name gives
    // it away as the per-seat spot the chip moves *to*, and every seat has one,
    // so treating those as the chip would put the button on all nine seats.
    let dealerPoint: { x: number; y: number } | null = null;
    let dealerChipSize = 0;
    const dealerCandidates: unknown[] = [];

    const dealerEls = Array.prototype.slice.call(
      document.querySelectorAll('[class*="dealer"], [class*="Dealer"], [class*="button-dealer"], .r-dealer, .dealer'),
    ) as Element[];

    for (let i = 0; i < dealerEls.length; i++) {
      const el = dealerEls[i];
      const cls = String(el.className || '');
      const r = el.getBoundingClientRect();
      if (dealerCandidates.length < 16) {
        dealerCandidates.push({
          classes: cls,
          x: Math.round(r.left + r.width / 2),
          y: Math.round(r.top + r.height / 2),
          w: Math.round(r.width),
          h: Math.round(r.height),
          text: txt(el).slice(0, 12),
        });
      }
      if (!visible(el)) continue;
      // The chip is a small badge. A container with "dealer" in its class name
      // would otherwise win and put the button in the middle of the table.
      if (r.width > 80 || r.height > 80) continue;
      if (/target/i.test(cls) && !/active|show|visible|current/i.test(cls)) continue;
      if (!dealerPoint) {
        dealerPoint = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        dealerChipSize = Math.max(r.width, r.height);
      }
    }

    // ── Whose chip it is, from the client's own markup ────────────────────
    //
    // Nearest-seat is a guess, and it guesses wrong in exactly the case that
    // matters: a button on a player who is sitting out. The reader had to
    // choose between snapping the chip to the nearest seat (a sitter-out beside
    // the real button steals it) and to the nearest seat IN THE HAND (a dead
    // button moves one seat on, and every position at the table moves with
    // it). Seen live on 2026-12-01: the chip on a sitting-out seat, hero read
    // as small blind while posting the big blind, and a straddle read as a
    // raise from the big blind — pocket nines folded to it.
    //
    // The client says which seat it is. Every seat has a `.dealer-target
    // seat-template-N` spot in the table layer, each seat carries the same
    // `seat-template-N`, and the chip is drawn exactly on one spot. So: the
    // spot under the chip names the seat, empty and sitting-out seats included,
    // and the dead-button rule (count back to the last seat in the hand) takes
    // it from there. While the chip is sliding between hands it is on no spot,
    // nothing is claimed, and the geometry below is the fallback it always was.
    let dealerTemplate: string | null = null;
    if (dealerPoint) {
      const spots = document.querySelectorAll('.dealer-target');
      let bestDist = Math.max(6, dealerChipSize * 0.5);
      for (let i = 0; i < spots.length; i++) {
        const m = /(?:^|\s)seat-template-(\d+)(?:\s|$)/.exec(String(spots[i].className || ''));
        if (!m) continue;
        const r = spots[i].getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const d = Math.hypot(r.left + r.width / 2 - dealerPoint.x, r.top + r.height / 2 - dealerPoint.y);
        if (d < bestDist) {
          bestDist = d;
          dealerTemplate = m[1];
        }
      }
    }
    if (dealerTemplate !== null) {
      const wanted = 'seat-template-' + dealerTemplate;
      const owns = (s: unknown): boolean => String((s as { classes?: string }).classes || '').split(/\s+/).indexOf(wanted) >= 0;
      let owner = -1;
      let owners = 0;
      for (let i = 0; i < seats.length; i++) {
        if (owns(seats[i])) {
          owner = i;
          owners++;
        }
      }
      // Exactly one seat may own a spot; anything else is markup this does not understand.
      if (owners === 1) (seats[owner] as { dealer: boolean }).dealer = true;
      else dealerTemplate = null;
    }

    // ── Time bank ─────────────────────────────────────────────────────────
    // On hero's turn the action bar carries a "Time Bank 30s" control. Its
    // text is kept as printed; the seconds are parsed outside the page.
    const bankEl = document.querySelector('.pa-time');
    const timeBank = bankEl && visible(bankEl) ? txt(bankEl).slice(0, 40) : null;

    // ── Turn clock (diagnostic) ───────────────────────────────────────────
    const timerCandidates: unknown[] = [];
    const timerEls = Array.prototype.slice.call(
      document.querySelectorAll('[class*="timer"], [class*="Timer"], [class*="countdown"], [class*="progress"], [class*="clock"], [class*="time-bank"], [class*="timebank"]'),
    ) as Element[];
    for (let i = 0; i < timerEls.length && timerCandidates.length < 12; i++) {
      const el = timerEls[i];
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      let fill: number | null = null;
      const parent = el.parentElement;
      if (parent) {
        const pr = parent.getBoundingClientRect();
        if (pr.width > 4 && r.width <= pr.width + 0.5) fill = Math.round((r.width / pr.width) * 1000) / 1000;
      }
      let seatOf: number | null = null;
      for (let k = 0; k < seatEls.length; k++) if (seatEls[k].contains(el)) seatOf = k;
      if (seatOf === null) seatOf = geo.nearestSeat({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, seatPts, cal);
      timerCandidates.push({
        classes: String(el.className || '').slice(0, 80),
        seat: seatOf,
        w: Math.round(r.width),
        h: Math.round(r.height),
        text: txt(el).slice(0, 12),
        fill: fill,
      });
    }

    // ── Hero ──────────────────────────────────────────────────────────────
    let heroIndex = -1;
    const target = norm(heroName || '');
    if (target) {
      for (let i = 0; i < seats.length; i++) {
        const s = seats[i] as { name: string | null };
        if (s.name && norm(s.name) === target) {
          heroIndex = i;
          break;
        }
      }
    }
    // Fall back to the only seat holding readable hole cards — hero is the
    // one player whose cards the client actually renders face up.
    //
    // Only when no name was configured. With a name, "not found" does not mean
    // "look harder", it means hero is not at this table any more — and the
    // fallback then hands the hero flag to whichever opponent's cards happen to
    // be face up, which at showdown is somebody. On 2026-08-16 a run was removed
    // from its table for sitting out, and the flag walked onto three different
    // opponents over the next five minutes: 231.5bb of their chips was booked as
    // hero top-ups, and the session's stack reads swung 220 → 84 → 297 with
    // nothing but the guards to say so. A wrong hero is worse than no hero,
    // because every number downstream is still computed and none of them is
    // about hero.
    if (heroIndex < 0 && !target) {
      for (let i = 0; i < seats.length; i++) {
        const s = seats[i] as { cards: string[] };
        if (s.cards.length === 2) {
          heroIndex = i;
          break;
        }
      }
    }

    // One board holder per table, so counting them counts the tables. Taken
    // from the whole document deliberately: the point is to notice the tables
    // this read is *not* looking at.
    const boards = Array.prototype.slice.call(document.querySelectorAll('.r-table-cards')) as Element[];
    let boardsVisible = 0;
    for (let i = 0; i < boards.length; i++) if (visible(boards[i])) boardsVisible++;

    const idm = /tableId=(\d+)/.exec(location.href);

    return {
      ok: true,
      url: location.href,
      tableId: idm ? idm[1] : null,
      seatCount: seats.length,
      seats: seats,
      board: board,
      boardRows: boardRows,
      timerCandidates: timerCandidates,
      timeBank: timeBank,
      pot: pot,
      pots: pots,
      smallBlind: small,
      bigBlind: big,
      ante: ante,
      buttons: buttons,
      presets: presets,
      betInput: betInput,
      openButton: openButton,
      sitBackButton: sitBackButton,
      sitOutRequested: sitOutRequested,
      dealAccept: dealAccept,
      dealDecline: dealDecline,
      confirmFold: confirmFold,
      dealerPoint: dealerPoint,
      dealerTemplate: dealerTemplate,
      dealerCandidates: dealerCandidates,
      betCandidates: betCandidates,
      heroIndex: heroIndex,
      tables: { total: boards.length, visible: boardsVisible },
      at: Date.now(),
    };
  } catch (err) {
    return { ok: false, error: String((err && (err as Error).message) || err), url: location.href, at: Date.now() };
  }
}
/* eslint-enable */

/**
 * The extractor as a self-invoking expression, ready for Runtime.evaluate.
 * The hero name is injected as a JSON literal rather than concatenated, so a
 * screen name containing a quote cannot break the expression.
 */
export function extractorSource(heroName: string): string {
  const patterns: LabelPatterns = {
    action: ACTION_RE.source,
    preset: PRESET_RE.source,
    open: OPEN_RE.source,
    sitBack: SIT_BACK_RE.source,
    sitOutToggle: SIT_OUT_TOGGLE_RE.source,
    dealAccept: DEAL_ACCEPT_RE.source,
    dealDecline: DEAL_DECLINE_RE.source,
    confirmFold: CONFIRM_FOLD_RE.source,
  };
  // The geometry helpers go in as source for the same reason the patterns go in
  // as strings: one definition, in a file that has tests, rather than a copy in
  // here that nothing checks.
  //
  // `injectedSource` rather than a bare `.toString()`: a bytecode build strips
  // the function bodies, so the source comes from the build-time bake in that
  // case and from the live function everywhere else. See ./injected.ts.
  const geo = `{assignRadius:${injectedSource(assignRadius, 'assignRadius')},nearestSeat:${injectedSource(nearestSeat, 'nearestSeat')}}`;
  return `(${injectedSource(extractorFn, 'extractor')})(${JSON.stringify(heroName ?? '')}, ${JSON.stringify(patterns)}, ${geo})`;
}

/**
 * The raw functions this module sends into the page, for `scripts/bake-injected.mjs`
 * to read the source off at build time. Not used at runtime — the `*Source`
 * builders above go through `injectedSource`, which prefers the live body.
 */
export const injectedFns = { extractor: extractorFn, assignRadius, nearestSeat };
