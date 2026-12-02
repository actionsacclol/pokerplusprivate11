/**
 * A site profile: where everything is on one poker client's table, drawn by
 * the user once.
 *
 * Every rectangle is a fraction of the table window's client area (0-1), not
 * pixels, so the same profile survives the window being resized or moved to
 * another monitor. Fractions assume the client scales its layout with the
 * window; a client that letterboxes keeps its aspect, which `refSize` lets
 * the reader warn about rather than silently misplace every box.
 *
 * Buttons are not typed by what they do. The box is where to click, and what
 * the button *is* comes from reading its label on every pass — so one box can
 * be "Check" on one street and "Call 2.50" on the next, exactly as the client
 * draws it, and the existing action-bar logic (labels.ts, price.ts) decides
 * the price from that text the same way it does from the DOM.
 */
import type { Polarity } from './ocr';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VisionSeat {
  /** Stack amount. Its centre also places the seat on the ring, so draw it for every seat. */
  stack?: Rect;
  /** Chips in front of the seat this street. */
  bet?: Rect;
  /** Where the dealer chip sits when this seat has the button. */
  dealer?: Rect;
  /** Where this seat's (face-down) cards show while it is in the hand. */
  cards?: Rect;
  /** Player name. Optional: without it the seat is "Seat N" and per-player stats stay off. */
  name?: Rect;
}

export interface VisionButton {
  id: string;
  rect: Rect;
  /**
   * For a button whose face is an icon rather than text: the label to use
   * whenever the box shows anything at all ("Pot", "1/2", "Max", "Fold"...).
   */
  fixedLabel?: string;
}

export interface SiteProfile {
  id: string;
  name: string;
  /** Text the table window's title must contain. */
  windowTitle: string;
  /** Client size when the profile was drawn, for the aspect-ratio check. */
  refSize: { w: number; h: number };
  /** Index into `seats` of the seat you sit in. Most clients rotate the view so it never moves. */
  heroSeat: number;
  seats: VisionSeat[];
  pot?: Rect;
  /** A region printing the stakes ("0.01/0.02"). Either this or `stake`. */
  blinds?: Rect;
  /** The stakes, typed in, when nothing on the table prints them. */
  stake?: { smallBlind: number; bigBlind: number; ante?: number } | null;
  /** The client shows every amount in big blinds already. */
  amountsInBB?: boolean;
  /** Up to five, in deal order. */
  board: Rect[];
  /** Your two hole cards. */
  heroCards: Rect[];
  /** Something that looks one way when it is your turn (a timer bar, a highlight). Taught as on/off. */
  turn?: Rect;
  buttons: VisionButton[];
  /** The amount box, clicked and typed into for sizes no preset covers. */
  betInput?: Rect;
  /** Text polarity, when "auto" picks wrong on this client. */
  polarity?: Polarity;
  /**
   * Whether the pot readout already includes this street's bets (default
   * true — most clients' "Pot" is the running total). Off adds the bets read
   * in front of the seats.
   */
  potIncludesBets?: boolean;
  /**
   * Region ids that auto-detection placed by inference rather than seeing
   * them (a dealer spot the button has not visited yet, board slots spaced
   * out from a flop). Shown as guesses; cleared as later detections see them.
   */
  guessed?: string[];
}

export type RegionKind = 'text' | 'card' | 'flag' | 'button' | 'input';

export interface RegionRef {
  /** Stable path: "pot", "seat3.stack", "board2", "hero1", "button:raise", "turn". */
  id: string;
  kind: RegionKind;
  rect: Rect;
  /** Which pattern book group a card/flag region learns into and reads from. */
  group: string;
  label: string;
}

export function regionsOf(p: SiteProfile): RegionRef[] {
  const out: RegionRef[] = [];
  const add = (id: string, kind: RegionKind, rect: Rect | undefined, group: string, label: string): void => {
    if (rect && rect.w > 0 && rect.h > 0) out.push({ id, kind, rect, group, label });
  };
  add('pot', 'text', p.pot, 'text', 'Pot');
  add('blinds', 'text', p.blinds, 'text', 'Blinds');
  add('turn', 'flag', p.turn, 'turn', 'Your turn');
  p.board.forEach((r, i) => add(`board${i + 1}`, 'card', r, 'cards', `Board ${i + 1}`));
  p.heroCards.forEach((r, i) => add(`hero${i + 1}`, 'card', r, 'cards', `Your card ${i + 1}`));
  p.seats.forEach((s, i) => {
    const n = i + 1;
    add(`seat${n}.stack`, 'text', s.stack, 'text', `Seat ${n} stack`);
    add(`seat${n}.bet`, 'text', s.bet, 'text', `Seat ${n} bet`);
    add(`seat${n}.name`, 'text', s.name, 'text', `Seat ${n} name`);
    add(`seat${n}.dealer`, 'flag', s.dealer, 'dealer', `Seat ${n} dealer chip`);
    add(`seat${n}.cards`, 'flag', s.cards, 'seatCards', `Seat ${n} cards`);
  });
  for (const b of p.buttons) add(`button:${b.id}`, 'button', b.rect, 'text', `Button ${b.id}`);
  add('betInput', 'input', p.betInput, 'text', 'Amount box');
  return out;
}

export function blankProfile(id: string, name: string, seats = 6): SiteProfile {
  return {
    id,
    name,
    windowTitle: '',
    refSize: { w: 0, h: 0 },
    heroSeat: 0,
    seats: Array.from({ length: seats }, () => ({})),
    board: [],
    heroCards: [],
    buttons: [],
    stake: null,
    potIncludesBets: true,
  };
}

function isRect(r: unknown): r is Rect {
  if (!r || typeof r !== 'object') return false;
  const o = r as Record<string, unknown>;
  return ['x', 'y', 'w', 'h'].every((k) => typeof o[k] === 'number' && Number.isFinite(o[k] as number)) &&
    (o.x as number) >= -0.01 && (o.y as number) >= -0.01 && (o.w as number) > 0 && (o.h as number) > 0 &&
    (o.x as number) + (o.w as number) <= 1.01 && (o.y as number) + (o.h as number) <= 1.01;
}

/** Problems that stop a profile being used to play; empty when it is complete enough. */
export function profileProblems(p: SiteProfile): string[] {
  const out: string[] = [];
  if (!p.windowTitle.trim()) out.push('No window title to find the table by.');
  if (p.seats.length < 2 || p.seats.length > 10) out.push('A table needs 2-10 seats.');
  if (p.heroSeat < 0 || p.heroSeat >= p.seats.length) out.push('Your seat is not one of the seats.');
  if (p.seats.some((s) => !s.stack)) out.push('Every seat needs a stack box — it is also how the seat is placed on the ring.');
  if (p.heroCards.length !== 2) out.push('Draw both of your hole cards.');
  if (p.board.length !== 5) out.push('Draw all five board card slots.');
  if (!p.pot) out.push('No pot box.');
  if (!p.blinds && !(p.stake && p.stake.bigBlind > 0) && !p.amountsInBB) out.push('Give the stakes: a blinds box, typed-in stakes, or "amounts are in BB".');
  if (!p.seats.some((s) => s.dealer)) out.push('No dealer-chip boxes — positions cannot be worked out without the button.');
  if (p.buttons.length === 0) out.push('No action buttons.');
  const rects = regionsOf(p);
  for (const r of rects) if (!isRect(r.rect)) out.push(`${r.label}: box is outside the window.`);
  const ids = new Set<string>();
  for (const b of p.buttons) {
    if (ids.has(b.id)) out.push(`Two buttons are both called "${b.id}".`);
    ids.add(b.id);
  }
  return out;
}

/** Hints that do not stop play but make it worse. */
export function profileHints(p: SiteProfile): string[] {
  const out: string[] = [];
  if (!p.seats.some((s) => s.cards)) {
    out.push('No seat-cards boxes: folded players cannot be told from live ones, so every seated player counts as a villain.');
  }
  if (!p.turn) out.push('No "your turn" box: a turn is inferred from readable action buttons alone.');
  if (!p.seats.some((s) => s.bet)) out.push('No bet boxes: the price comes from the Call button only.');
  if (!p.betInput) out.push('No amount box: only preset sizes can be used.');
  return out;
}

export function validateProfile(raw: unknown): SiteProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<SiteProfile>;
  if (typeof o.id !== 'string' || !o.id || typeof o.name !== 'string') return null;
  const rect = (r: unknown): Rect | undefined => (isRect(r) ? { x: r.x, y: r.y, w: r.w, h: r.h } : undefined);
  const seats = Array.isArray(o.seats) ? o.seats.slice(0, 10) : [];
  return {
    id: o.id,
    name: o.name,
    windowTitle: typeof o.windowTitle === 'string' ? o.windowTitle : '',
    refSize: o.refSize && typeof o.refSize.w === 'number' && typeof o.refSize.h === 'number' ? { w: o.refSize.w, h: o.refSize.h } : { w: 0, h: 0 },
    heroSeat: typeof o.heroSeat === 'number' ? Math.floor(o.heroSeat) : 0,
    seats: seats.map((s) => ({
      stack: rect(s?.stack),
      bet: rect(s?.bet),
      dealer: rect(s?.dealer),
      cards: rect(s?.cards),
      name: rect(s?.name),
    })),
    pot: rect(o.pot),
    blinds: rect(o.blinds),
    stake:
      o.stake && typeof o.stake.bigBlind === 'number' && o.stake.bigBlind > 0 && typeof o.stake.smallBlind === 'number'
        ? { smallBlind: o.stake.smallBlind, bigBlind: o.stake.bigBlind, ante: typeof o.stake.ante === 'number' ? o.stake.ante : 0 }
        : null,
    amountsInBB: !!o.amountsInBB,
    board: (Array.isArray(o.board) ? o.board : []).map(rect).filter((r): r is Rect => !!r).slice(0, 5),
    heroCards: (Array.isArray(o.heroCards) ? o.heroCards : []).map(rect).filter((r): r is Rect => !!r).slice(0, 2),
    turn: rect(o.turn),
    buttons: (Array.isArray(o.buttons) ? o.buttons : [])
      .filter((b) => b && typeof b.id === 'string' && b.id.trim() && isRect(b.rect))
      .map((b) => ({ id: b.id.trim(), rect: rect(b.rect)!, ...(typeof b.fixedLabel === 'string' && b.fixedLabel.trim() ? { fixedLabel: b.fixedLabel.trim() } : {}) })),
    betInput: rect(o.betInput),
    polarity: o.polarity === 'dark' || o.polarity === 'light' ? o.polarity : 'auto',
    potIncludesBets: o.potIncludesBets !== false,
    guessed: Array.isArray(o.guessed) ? o.guessed.filter((g): g is string => typeof g === 'string').slice(0, 200) : [],
  };
}

/** A profile rectangle in screen pixels, for a window whose client area is at `win`. */
export function toScreen(r: Rect, win: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
  return {
    x: Math.round(win.x + r.x * win.w),
    y: Math.round(win.y + r.y * win.h),
    w: Math.max(1, Math.round(r.w * win.w)),
    h: Math.max(1, Math.round(r.h * win.h)),
  };
}
