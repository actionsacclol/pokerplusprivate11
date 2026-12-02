/**
 * How the action bar's button labels are read.
 *
 * This is one small pile of regexes, and it lives in its own file because it
 * is the highest-consequence guesswork in the whole browser read path. The
 * client writes its buttons as `Fold`, `Call0.38`, `Raise0.76` — verb and
 * amount concatenated with no separator — and an earlier version matched on
 * the first *word*, so `Call0.38` normalised to `call038`, matched nothing,
 * and vanished from the read. With no Call button there was no price; with no
 * price the solver saw a free card and returned CHECK on a hand that was
 * facing a bet.
 *
 * Nothing about that failure was visible in the output. It looked like a
 * confident, well-reasoned answer to a hand nobody was playing. So the
 * patterns are pinned by tests rather than left inline.
 *
 * The two things that must both hold:
 *
 *  - the amount is optional and need not be separated, so a bare prefix test
 *    is required to find `Call0.38` at all; and
 *  - the amount is anchored to the *end*, so the client's standing-instruction
 *    checkboxes — "Fold to any bet", "Check/Fold" — are excluded. Those start
 *    with the same verbs and clicking one sets a policy rather than taking an
 *    action.
 */

/**
 * Trailing currency-and-digits, optional. Shared by every action pattern.
 *
 * The digits may carry a magnitude letter. From 1,000 chips up the Stake client
 * abbreviates what it prints on a button — `Call2K`, `Call2.40K`, `Raise4.20K`
 * (captured live 2026-12-01) — and a digits-only pattern does not see those as
 * buttons at all. At a 100/200 table that is every call above five big blinds:
 * the one such call in a 50-hand run was "not found" three times, the clock ran
 * out and the seat was sat out of a hand it had decided to continue. The letter
 * is only accepted straight after a digit, so `Bet`, `Check` and the standing
 * instructions ("Fold to any bet") read exactly as before.
 */
const AMOUNT = '\\s*[$€£]?\\s*(?:[0-9.,]*|[0-9.,]*[0-9]\\s?[kmb])$';

export const FOLD_RE = new RegExp('^fold' + AMOUNT, 'i');
export const CHECK_RE = new RegExp('^check' + AMOUNT, 'i');
export const CALL_RE = new RegExp('^call' + AMOUNT, 'i');
export const RAISE_RE = new RegExp('^(raise|bet|all[\\s-]?in)' + AMOUNT, 'i');
/**
 * The all-in button on its own.
 *
 * `RAISE_RE` already covers it, because a shove is a raise. This is the narrow
 * version, for the one case where the distinction matters: a call that costs
 * more than is left in front of you is labelled "All in" rather than "Call", so
 * a hand whose only way to continue is to put the stack in has no Call button
 * on screen at all, and a click looking for one finds nothing.
 */
export const ALL_IN_RE = new RegExp('^all[\\s-]?in' + AMOUNT, 'i');
export const ACTION_RE = new RegExp('^(fold|check|call|bet|raise|all[\\s-]?in)' + AMOUNT, 'i');

/**
 * A call priced at nothing is a check wearing another label.
 *
 * The zero has to be *written*. An earlier version made the digits optional,
 * which meant a bare `Call` — a button whose amount did not survive the read —
 * matched as free, and matching as free is what suppresses the invariant that
 * exists to catch exactly that. A call with no price on it is an unread button,
 * not a free one, and it must fall through to be complained about.
 */
export const CALL_ZERO_RE = /^call\s*[$€£]?\s*0+([.,]0+)?$/i;

/**
 * Sizing presets: an amount rather than an action. A raise is size then confirm.
 *
 * `1/2` and `3/4` are here because plenty of clients write pot fractions the way
 * a player says them rather than as a percentage. A preset that does not match
 * lands in the *action* bucket instead, where it is neither clickable as a size
 * nor meaningful as a move.
 */
export const PRESET_RE =
  /^(max|pot|all[\s-]?in|shove|jam|[0-9]+\s*\/\s*[0-9]+(\s*pot)?|[0-9]+(\.[0-9]+)?\s*(bb|%)(\s*pot)?|[0-9]+(\.[0-9]+)?x)$/i;

export const OPEN_RE = /^(open|show\s*cards?|reveal)$/i;

/**
 * The client's *inactivity* prompt — "you were inactive", with an "I’m Back"
 * button that has to be pressed before it will deal to the seat again.
 *
 * This is one specific thing, and it is emphatically NOT the player's own "Sit
 * out" checkbox. The client raises this prompt for reasons nobody chose: a
 * missed blind, a moment's disconnection, a hand that finished while the tab was
 * backgrounded. Nothing about the state is self-healing — the clock runs and at
 * the end of it the seat is gone, which is how a run lost its seat after eleven
 * minutes on 2026-08-16.
 *
 * A deliberate sit-out is the opposite case and must be left alone. So this
 * pattern covers only the wording that belongs to the prompt. An earlier version
 * also matched `sit in`, `rejoin` and `return to table`, which are the manual
 * toggle's controls: with those in, ticking "Sit out" yourself would have had the
 * loop tick it straight back off. If you sat out, you meant to.
 *
 * Not matching a bare "Back" either. Every dialog on the page has one, and a
 * pattern loose enough to catch it navigates the client out of the table. The
 * curly apostrophe is what this client renders ("I’m Back"); the straight one is
 * here because no read path should turn on which quote character a designer
 * picked.
 */
export const SIT_BACK_RE = /^(i\s*[’']?\s*m\s*back|i\s*am\s*back)$/i;

/**
 * The player's own sit-out toggle, so the loop can tell it apart from the above.
 *
 * Read purely to be obeyed: when this is ticked the sit-out is a decision, and
 * the loop leaves it alone rather than clicking anything.
 */
export const SIT_OUT_TOGGLE_RE = /^sit\s*out(\s*next\s*hand)?$/i;

/**
 * The "Deal Option" prompt, offered when the money is in and cards are still to
 * come: run the board once, or split the pot into equal parts and run it
 * several times.
 *
 * Deliberately *not* matching a bare "Yes" or "No". Those words appear on
 * confirmation dialogs all over a page, and a pattern loose enough to catch
 * them is a pattern that answers questions nobody asked. Every wording here is
 * one only this prompt uses.
 *
 * The choice itself is EV-neutral — the sub-pots are dealt from the same
 * remaining deck, so equity does not move — and only lowers variance. That is
 * what makes it safe to answer unattended at all.
 */
/**
 * The client's "are you sure?" on a fold.
 *
 * Unanchored, because the dialog's text runs on — "You may check. Are you sure
 * you want to fold?" — and matching the whole of it would mean tracking the
 * client's copywriting. The question is the part that identifies it.
 *
 * A dialog is not an action bar, so its Fold and Check must never be resolved
 * as ordinary buttons: the modal's Fold *confirms* a fold already begun, and
 * clicking it as though starting one is how a single decision becomes two.
 */
export const CONFIRM_FOLD_RE = /are\s+you\s+sure.*\bfold\b/i;

export const DEAL_ACCEPT_RE =
  /^(run\s*it\s*(twice|thrice|[2-9]\s*times?)|run\s*(twice|thrice|[2-9]\s*times?)|accept(\s*deal)?|agree)$/i;
export const DEAL_DECLINE_RE = /^(decline(\s*deal)?|reject|run\s*(it\s*)?once|no\s*deal)$/i;

/**
 * The poker client's own URL, recognised by shape rather than by host.
 *
 * The white-label provider rotates the domain it serves the table from —
 * `sk-play.poker-server.com/stakepokersc/d/?…&tableId=806001` one week,
 * `skp223817.org/d/?…&tableId=1294054` the next. The host is not stable; the path
 * is: every one of these clients lives at `/d/?…tableId=<digits>`. Frame
 * detection matches this in addition to the configured origin, so a rotated
 * domain is found without a settings change. Specific on purpose — the lobby page
 * (`/casino/games/poker`) carries no `tableId`, so this cannot latch onto it.
 */
export const TABLE_URL_SIGNATURE = /\/d\/\?[^#]*[?&]?tableId=\d/i;

/**
 * The number on a button, in table currency.
 *
 * Returns null rather than 0 when there is no amount: the difference between
 * "this button has no price on it" and "this button is free" is the whole bug
 * described above, and a caller that cannot tell them apart will reintroduce
 * it.
 */
export function amountOf(label: string): number | null {
  return amountInfo(label)?.value ?? null;
}

/**
 * The number on a button, and how exactly the button states it.
 *
 * `2.40K` is 2,400 give or take: the client rounds to two decimals of the
 * magnitude, so an abbreviated amount is good to `resolution` (10 chips for K)
 * and no better. `approx` says so, and a caller with an exact source for the
 * same number — the chips on the felt — should prefer that one.
 */
export function amountInfo(label: string): { value: number; approx: boolean; resolution: number } | null {
  const m = /[0-9][0-9.,]*/.exec(label);
  if (!m) return null;
  const suffix = /^\s?([kmb])\s*$/i.exec(label.slice(m.index + m[0].length));
  const mult = suffix ? { k: 1e3, m: 1e6, b: 1e9 }[suffix[1].toLowerCase() as 'k' | 'm' | 'b'] : 1;
  const plain = plainNumber(m[0]);
  if (plain === null) return null;
  // Rounded to a whole number of chips: 2.4 × 1000 is 2400.0000000000005.
  return mult === 1
    ? { value: plain, approx: false, resolution: 0 }
    : { value: Math.round(plain * mult), approx: true, resolution: mult / 100 };
}

function plainNumber(digits: string): number | null {
  let s = digits.replace(/[.,]+$/, '');
  // Every comma used to be deleted before parsing, which is right for
  // "1,234.50" and a hundredfold wrong for a client that writes decimals with
  // a comma: "Call 2,50" was priced as 250. The Stake client never does that,
  // but the screen reader feeds this function labels from any site.
  const hasDot = s.includes('.');
  const commas = (s.match(/,/g) ?? []).length;
  if (hasDot && commas > 0) {
    // Whichever mark comes last is the decimal one.
    s = s.lastIndexOf('.') > s.lastIndexOf(',') ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  } else if (commas === 1 && (s.startsWith('0,') || !/^\d{1,3},\d{3}$/.test(s))) {
    // One comma that is not a thousands separator — "2,50", "0,500", "12,5".
    s = s.replace(',', '.');
  } else if (commas > 0) {
    s = s.replace(/,/g, '');
  }
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : null;
}
