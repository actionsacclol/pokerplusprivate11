/**
 * Region readings → the RawTable the DOM extractor produces.
 *
 * This is the whole trick of the vision reader: it does not build its own
 * idea of a table. It fills in exactly the structure the EvenBet extractor
 * fills in, and hands it to the same normalisation in stakeTable.read() —
 * stake resolution, the dealt-ring lock, dealer → positions, price off the
 * action bar, pot flooring, fold inference, the merged-table guard. Every one
 * of those was paid for with a real session going wrong, and a second copy
 * would start the bill again.
 *
 * Cards travel through `RawSeat.cards` / `RawTable.board` with a prefix the
 * normaliser understands: "=Ah" is an identified card, "?board3" one nothing
 * taught matches (it counts as unknown and blocks, like an SVG the card book
 * has never seen).
 */
import type { RawButton, RawSeat, RawTable } from '../stake/extractor';
import {
  ACTION_RE,
  DEAL_ACCEPT_RE,
  DEAL_DECLINE_RE,
  OPEN_RE,
  PRESET_RE,
  RAISE_RE,
  SIT_BACK_RE,
} from '../stake/labels';
import { normalizeLabel, parseAmount, parseBlinds, type ReadText } from './ocr';
import { CARD_BACK, CARD_NONE, FLAG_ON, normalizeCardLabel, type PatternMatch } from './patterns';
import type { Rect, SiteProfile } from './profile';

export interface RegionReading {
  /** Text regions and buttons. */
  text?: ReadText;
  /** Card and flag regions. */
  match?: PatternMatch;
  /** Below the contrast floor: nothing drawn there. */
  blank: boolean;
}

export interface AssembleInput {
  profile: SiteProfile;
  readings: Map<string, RegionReading>;
  /** The table window's client area, in screen pixels. */
  win: { x: number; y: number; w: number; h: number };
  heroName: string;
  at: number;
}

export interface AssembleNotes {
  /** Buttons whose label could not be read, with what was read. */
  unreadButtons: string[];
  /** Every button label read, recognised or not. */
  buttonLabels: Record<string, string | null>;
  turn: boolean | null;
}

function px(r: Rect, win: AssembleInput['win']): { x: number; y: number; w: number; h: number } {
  return { x: Math.round(r.x * win.w), y: Math.round(r.y * win.h), w: Math.round(r.w * win.w), h: Math.round(r.h * win.h) };
}

/** A card region's reading as the token stakeTable understands, or null for "no card here". */
function cardToken(rd: RegionReading | undefined, id: string): { token: string | null; back: boolean } {
  if (!rd) return { token: null, back: false };
  const label = rd.match?.label ?? null;
  if (label === CARD_BACK) return { token: null, back: true };
  if (label === CARD_NONE) return { token: null, back: false };
  if (label !== null) {
    const card = normalizeCardLabel(label);
    return { token: card ? `=${card}` : `?${id}`, back: false };
  }
  // Nothing taught matches. A flat region is simply an empty slot; anything
  // with something drawn in it is a card nobody has named yet.
  return { token: rd.blank ? null : `?${id}`, back: false };
}

export function assemble(input: AssembleInput): { raw: RawTable; notes: AssembleNotes } {
  const { profile: p, readings, win } = input;
  const get = (id: string): RegionReading | undefined => readings.get(id);
  const flagOn = (id: string): boolean | null => {
    const r = get(id);
    if (!r) return null;
    return r.match?.label === FLAG_ON;
  };

  const turnOn = p.turn ? flagOn('turn') : null;

  // ── Hero's cards ────────────────────────────────────────────────────────
  const heroCards: string[] = [];
  let heroBacks = 0;
  p.heroCards.forEach((_, i) => {
    const c = cardToken(get(`hero${i + 1}`), `hero${i + 1}`);
    if (c.token) heroCards.push(c.token);
    if (c.back) heroBacks++;
  });
  const heroHasCards = heroCards.length + heroBacks > 0;

  // ── Board, in deal order, stopping at the first empty slot ──────────────
  const board: string[] = [];
  for (let i = 0; i < p.board.length; i++) {
    const c = cardToken(get(`board${i + 1}`), `board${i + 1}`);
    if (!c.token) break;
    board.push(c.token);
  }
  // One or two board cards is a flop caught mid-deal, not a street. Holding
  // it as unknown blocks the pass; the next read has all three.
  if (board.length === 1 || board.length === 2) board.push('?dealing');

  // ── Seats ───────────────────────────────────────────────────────────────
  const seats: RawSeat[] = [];
  const dealerCandidates: Array<{ seat: number; d: number }> = [];
  p.seats.forEach((s, k) => {
    const n = k + 1;
    const hero = k === p.heroSeat;
    const stackR = get(`seat${n}.stack`);
    const betR = get(`seat${n}.bet`);
    const nameR = get(`seat${n}.name`);
    const cardsR = get(`seat${n}.cards`);
    const dealerR = get(`seat${n}.dealer`);

    const stackText = stackR?.text;
    const stackBlank = !stackText || stackText.empty;
    const stack = stackText && !stackText.empty ? parseAmount(stackText) : null;

    let bet: number | null = null;
    let betSource: string | null = null;
    if (betR?.text) {
      if (betR.text.empty) {
        bet = 0;
        betSource = 'vision';
      } else {
        bet = parseAmount(betR.text);
        betSource = bet === null ? null : 'vision';
      }
    }

    let faceDown = 0;
    let cards: string[] = [];
    if (hero) {
      cards = heroCards;
      faceDown = heroBacks;
    } else if (p.seats[k].cards) {
      faceDown = cardsR?.match?.label === FLAG_ON ? 2 : 0;
    } else {
      // No cards box drawn for this seat: the best available guess is that an
      // occupied seat is in any hand hero is in. Stated as a hint on the page.
      faceDown = heroHasCards && !stackBlank ? 2 : 0;
    }

    const name =
      hero
        ? input.heroName || 'Hero'
        : nameR?.text && !nameR.text.empty && nameR.text.unknown === 0 && nameR.text.text
          ? nameR.text.text
          : `Seat ${n}`;

    const empty = hero ? stackBlank && !heroHasCards : stackBlank && faceDown === 0 && !((bet ?? 0) > 0);

    if (dealerR?.match?.label === FLAG_ON) dealerCandidates.push({ seat: k, d: dealerR.match.dOn });

    const anchor = s.stack ?? s.bet ?? s.cards ?? s.dealer ?? { x: 0.5, y: 0.5, w: 0, h: 0 };
    const a = px(anchor, win);
    seats.push({
      index: k,
      name,
      stack,
      bet,
      betSource,
      lastAction: null,
      empty,
      folded: false,
      active: hero ? turnOn === true : false,
      dealer: false,
      cards,
      faceDown,
      x: a.x + a.w / 2,
      y: a.y + a.h / 2,
      classes: '',
    });
  });
  // One chip on the table: if two seats both look like they have it, the
  // closer match wins rather than both.
  if (dealerCandidates.length > 0) {
    dealerCandidates.sort((a, b) => a.d - b.d);
    seats[dealerCandidates[0].seat].dealer = true;
  }

  // ── Buttons ─────────────────────────────────────────────────────────────
  const buttons: RawButton[] = [];
  const presets: RawButton[] = [];
  let openButton: RawButton | null = null;
  let sitBackButton: RawButton | null = null;
  let dealAccept: RawButton | null = null;
  let dealDecline: RawButton | null = null;
  const unreadButtons: string[] = [];
  const buttonLabels: Record<string, string | null> = {};
  // A client that draws pre-action checkboxes ("Check", "Call any") where the
  // action bar goes would read as hero's turn on someone else's turn. When the
  // turn marker is drawn and says no, nothing on the bar is offered.
  const barLive = turnOn !== false;

  for (const b of p.buttons) {
    const r = get(`button:${b.id}`)?.text;
    let label: string | null = null;
    if (r && !r.empty) {
      if (b.fixedLabel) label = b.fixedLabel;
      else if (r.unknown === 0) label = normalizeLabel(r.text);
      else unreadButtons.push(`${b.id}: "${r.text}"`);
    }
    buttonLabels[b.id] = label;
    if (!label) continue;
    const box = px(b.rect, win);
    const btn: RawButton = { label, x: box.x, y: box.y, w: box.w, h: box.h, disabled: false };
    if (OPEN_RE.test(label)) openButton = btn;
    else if (SIT_BACK_RE.test(label)) sitBackButton = btn;
    else if (DEAL_ACCEPT_RE.test(label)) dealAccept = btn;
    else if (DEAL_DECLINE_RE.test(label)) dealDecline = btn;
    else if (PRESET_RE.test(label) && !ACTION_RE.test(label)) {
      if (barLive) presets.push(btn);
    } else if (ACTION_RE.test(label)) {
      if (barLive) buttons.push(btn);
    }
  }

  const canSize = buttons.some((b) => RAISE_RE.test(b.label));
  const betInput =
    p.betInput && barLive && canSize
      ? { label: '', ...px(p.betInput, win), disabled: false, min: null, max: null }
      : null;

  // ── Stakes and pot ──────────────────────────────────────────────────────
  let smallBlind: number | null = null;
  let bigBlind: number | null = null;
  if (p.amountsInBB) {
    smallBlind = 0.5;
    bigBlind = 1;
  } else if (p.stake && p.stake.bigBlind > 0) {
    smallBlind = p.stake.smallBlind;
    bigBlind = p.stake.bigBlind;
  } else {
    const br = get('blinds')?.text;
    const blinds = br ? parseBlinds(br) : null;
    if (blinds) {
      smallBlind = blinds.smallBlind;
      bigBlind = blinds.bigBlind;
    }
  }

  const potR = get('pot')?.text;
  let pot = potR && !potR.empty ? parseAmount(potR) : null;
  if (pot !== null && p.potIncludesBets === false) {
    pot += seats.reduce((a, s) => a + (s.bet ?? 0), 0);
  }

  const raw: RawTable = {
    ok: true,
    url: `vision://${p.name}`,
    tableId: `vision:${p.id}`,
    seatCount: seats.length,
    seats,
    board,
    pot,
    pots: [],
    smallBlind,
    bigBlind,
    ante: p.stake?.ante ? p.stake.ante : null,
    buttons,
    presets,
    betInput,
    openButton,
    sitBackButton,
    sitOutRequested: false,
    dealAccept,
    dealDecline,
    confirmFold: null,
    dealerPoint: null,
    dealerCandidates: [],
    betCandidates: [],
    heroIndex: p.heroSeat,
    tables: { total: 1, visible: 1 },
    at: input.at,
  };
  return { raw, notes: { unreadButtons, buttonLabels, turn: turnOn } };
}

/** The button a plan wants, by the label read on this pass. */
export function findButton(labels: Record<string, string | null>, re: RegExp): string | null {
  for (const [id, label] of Object.entries(labels)) if (label && re.test(label)) return id;
  return null;
}
