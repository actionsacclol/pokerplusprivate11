/// <reference lib="dom" />
import type { ActionHumanize } from '../poker/humanize';
import {
  ACTION_RE,
  ALL_IN_RE,
  CALL_RE,
  CALL_ZERO_RE,
  CHECK_RE,
  CONFIRM_FOLD_RE,
  DEAL_ACCEPT_RE,
  DEAL_DECLINE_RE,
  FOLD_RE,
  OPEN_RE,
  PRESET_RE,
  RAISE_RE,
  SIT_BACK_RE,
} from './labels';
import { injectedSource } from './injected';

/**
 * Taking an action at the table.
 *
 * Same constraints as the extractor — stringified and evaluated inside the
 * poker frame, so entirely self-contained, no closure references, nothing that
 * survives from TypeScript.
 *
 * Two things distinguish this from the extractor, both because it *writes*:
 *
 *  - Every call can run as a dry run. It resolves the same buttons, reports
 *    exactly what it would click, and clicks nothing. The client's markup for
 *    the sizing presets is the one part of this that was never in a DOM dump,
 *    so being able to check the plan against a live table before arming it
 *    turns an unknown into a thirty-second look.
 *
 *  - It never improvises. If the button it wants is missing or disabled it
 *    reports that and stops. A raise whose size button cannot be found is not
 *    "raise something close" — silently sizing a bet wrong is how an
 *    unattended loop loses a stack, so the loop halts and says why.
 *
 * `plan.human`, when present, decides what the click *looks like* rather than
 * what it is: where in the button it lands, how long the cursor rests there,
 * how long a gap falls between picking a size and confirming it, and whether
 * the amount goes in a character at a time. It never changes which buttons get
 * pressed or in what order. See shared/poker/humanize.ts for where the numbers
 * come from.
 */

export interface ActionPlan {
  /**
   * What the engine decided, or `OPEN` for the client's own reveal prompt.
   *
   * `OPEN` is not a game action — no chips move, no opponent learns anything,
   * the hand is unaffected — but it is a real click on a real button, and it
   * lives here rather than in its own script for the reason `labels.ts` exists:
   * a second hand-maintained copy of "which elements are buttons" went stale,
   * missed this client's `.r-button`, and the prompt was never clicked at all.
   * One `clickable()`, one set of patterns, no second copy to drift.
   */
  action:
    | 'FOLD'
    | 'CHECK'
    | 'CALL'
    | 'BET'
    | 'RAISE'
    | 'ALL-IN'
    | 'OPEN'
    /**
     * End a sit-out and rejoin with the chips already on the table.
     *
     * Not a game action and not a rebuy: no money crosses into the seat, it only
     * un-benches a player the client has stopped dealing to. The distinction
     * matters, because putting money on a table unattended is deliberately not
     * something this app does.
     */
    | 'SIT-BACK'
    | 'DEAL-ACCEPT'
    | 'DEAL-DECLINE'
    /** Answer the client's "are you sure you want to fold?" dialog. */
    | 'CONFIRM-CHECK'
    | 'CONFIRM-FOLD';
  /** Preset label to click first, from the sizing mapper. Null for no sizing. */
  preset: string | null;
  /** Exact size in table currency, typed into the box when no preset fits. */
  amount: number | null;
  dryRun: boolean;
  /**
   * Set when calling would take the whole stack.
   *
   * Only then may a CALL fall back to the all-in button, because only then are
   * the two the same action. It is the caller's job to decide that — this file
   * cannot see a stack — and it stays off by default, so a Call that cannot be
   * found still fails rather than shoving.
   */
  callIsAllIn?: boolean;
  /**
   * Set when the bar is offering All-In as an action button of its own.
   *
   * A raise is normally size then confirm, but there is nothing to size when
   * the client has decided the only raise left is the whole stack: it drops the
   * preset row and the amount box and shows a single All-In. Then the shove is
   * one click, and looking for a size first is looking for a control the page
   * deliberately did not draw.
   *
   * Gated the same way `callIsAllIn` is, and for the same reason. This file
   * cannot tell the bar's All-In *action* from a slider preset that only sets
   * the amount to maximum — pressing the latter and calling it done would leave
   * a size dialled in and no confirm behind it. The caller can tell them apart
   * (the bar's carries a price, the preset does not), so the caller decides.
   */
  allInIsOneClick?: boolean;
  /**
   * Screen-read sites only: Raise opens a sizing panel (a slider and a confirm
   * button) instead of raising, and nothing on the bar can size it. Press
   * Raise, then the confirm the panel draws, at the client's own default size
   * (its minimum). The caller decides that the minimum is close enough to the
   * size it wanted; the click path only finds and presses the second button.
   */
  confirmStep?: boolean;
  /**
   * Refuse rather than move a typed amount onto the box's minimum or maximum.
   * Off by default: rounding a raise up to the legal minimum is usually what
   * a player would do, but a caller that asked for an exact size can say no.
   */
  failOnClamp?: boolean;
  /** Input realism. Absent or null clicks the way this file always did. */
  human?: ActionHumanize | null;
}

export interface ActionOutcome {
  ok: boolean;
  /** Human-readable account of what happened, success or not. */
  message: string;
  /** Labels actually clicked, in order. Empty on a dry run. */
  clicked: string[];
  /** What it would have clicked — populated on both real and dry runs. */
  plan: string[];
  /** Every action button on screen, for diagnosing a miss. */
  available: string[];
  /** Every sizing preset on screen. */
  presets: string[];
  /**
   * How many elements matched the button selector at all, before any filtering.
   *
   * The number that separates the two very different failures behind "no Fold
   * button": zero means the selector reached nothing — a shadow root, the wrong
   * frame, a portal — and a large number means the elements were there and
   * something below threw them away.
   */
  scanned: number;
  /**
   * Every candidate with text on it, and what was decided about it.
   *
   * "Could not find an enabled Fold button" is not a useful thing to be told
   * when the Fold button is plainly on screen. This says which filter took it:
   * hidden, wrapping another button, mistaken for a checkbox, or read as
   * disabled — and if it says none of those, the problem is upstream of here.
   */
  probe: string[];
  /**
   * A typed amount the box's limits moved, in table currency: planned on a
   * dry run, applied on a real one. Absent when nothing was adjusted.
   */
  adjustment?: { reason: 'min' | 'max'; requested: number; applied: number };
  /** What the amount box held after typing, read back off the box. */
  typedValue?: string | null;
}

/** The label patterns, injected so `labels.ts` stays the only definition. */
export interface ActionPatterns {
  fold: string;
  check: string;
  call: string;
  raise: string;
  callZero: string;
  action: string;
  preset: string;
  open: string;
  sitBack: string;
  dealAccept: string;
  dealDecline: string;
  confirmFold: string;
  allIn: string;
}

/* eslint-disable */
function actFn(plan: ActionPlan, pat: ActionPatterns): unknown {
  const txt = (el: Element | null | undefined): string => (el && el.textContent ? el.textContent.trim() : '');

  const visible = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = window.getComputedStyle(el as HTMLElement);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity || '1') > 0.05;
  };

  const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

  const isDisabled = (el: Element): boolean =>
    !!(el as HTMLButtonElement).disabled ||
    // The correct signal for anything that is not a native <button>, and this
    // client renders most of its controls as divs. Missing it meant a greyed
    // out button counted as live.
    el.getAttribute('aria-disabled') === 'true' ||
    /disabled/i.test(String(el.className || ''));

  /**
   * Whether this element belongs to a player's seat rather than the action bar.
   *
   * The client prints each player's last action on their seat, so a "Fold"
   * badge on the player who folded reads exactly like a Fold button. Clicking
   * one does nothing at all, which is worse than failing: the loop would report
   * a fold it never made and move on as though the hand were over.
   *
   * The reveal prompt is exempt — it lives in hero's own card widget, which may
   * legitimately sit inside the seat element.
   */
  const seatEls = Array.prototype.slice.call(document.querySelectorAll('.r-seat')) as Element[];
  const insideSeat = (el: Element): boolean => {
    for (let s = 0; s < seatEls.length; s++) if (seatEls[s].contains(el)) return true;
    return false;
  };

  /** Everything considered, and what was decided about it. */
  const probe: string[] = [];
  let scanned = 0;

  const clickable = (): Element[] => {
    const all = Array.prototype.slice.call(
      document.querySelectorAll('button, .button, .r-button, [class*="action-button"], [role="button"]'),
    ) as Element[];
    scanned = all.length;

    const out: Element[] = [];
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      const t = txt(el);
      const cls = String(el.className || '');

      // Only elements with text are worth reporting. A page is full of
      // anonymous divs that match a button selector and mean nothing, and
      // burying the one line that matters under forty of those is how a
      // diagnostic becomes as useless as no diagnostic.
      const note = (why: string): void => {
        if (!t || probe.length >= 40) return;
        const shown = cls.split(/\s+/).filter(Boolean).slice(0, 3).join('.');
        probe.push(`${(el.tagName || '?').toLowerCase()}${shown ? '.' + shown : ''} "${t.slice(0, 24)}" — ${why}`);
      };

      if (el.querySelector('button, .button, [role="button"]')) {
        note('dropped: wraps another button');
        continue;
      }
      if (!visible(el)) {
        const r = el.getBoundingClientRect();
        note(`dropped: not visible (${Math.round(r.width)}x${Math.round(r.height)})`);
        continue;
      }
      if (/checkbox|toggle|switch/i.test(cls)) {
        note('dropped: class reads as a checkbox or toggle');
        continue;
      }
      if (insideSeat(el) && !OPEN.test(t) && !SIT_BACK.test(t) && !DEAL_ACCEPT.test(t) && !DEAL_DECLINE.test(t)) {
        note("dropped: sits on a player's seat, so it is a last-action badge rather than a button");
        continue;
      }
      note(isDisabled(el) ? 'kept, but reads as disabled' : 'kept');
      out.push(el);
    }
    return out;
  };

  // ── Input realism ───────────────────────────────────────────────────────
  //
  // Deliberately written with explicit promises rather than async/await. This
  // function is stringified and evaluated inside someone else's page, so it
  // cannot reference anything a downlevel transform would hoist out of it —
  // `async` is the one modern construct a bundler is most likely to rewrite
  // into helpers that do not survive `Function.prototype.toString`.

  const h: ActionHumanize | null = plan.human || null;

  let rngState = (h ? h.seed >>> 0 : 0) || 0x9e3779b9;
  const rnd = (): number => {
    rngState = (rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (lo: number, hi: number): number => (hi <= lo ? lo : lo + rnd() * (hi - lo));
  const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, ms > 0 ? ms : 0);
    });

  /**
   * Press a button.
   *
   * The activation is always `el.click()` and only `el.click()`. It is
   * tempting to dispatch a full mousedown/mouseup pair for realism, but web
   * clients routinely act on pointerdown for responsiveness — on one of those
   * the press would fire the action and the click would fire it *again*. A
   * doubled fold is harmless; a doubled raise is not, and this file's whole
   * premise is that it never leaves the table in a state nobody chose.
   *
   * So what humanisation adds here is the part with no such hazard: the
   * approach. A cursor arrives somewhere inside the button — not its exact
   * centre pixel, which is the one place a real one almost never lands —
   * rests there briefly, and then clicks.
   */
  /** The approach and the rest, with no activation at the end of it. */
  const hover = (el: Element): Promise<void> => {
    if (!h || !h.mouseEvents) return Promise.resolve();

    const r = el.getBoundingClientRect();
    const tx = r.left + r.width * between(0.25, 0.75);
    const ty = r.top + r.height * between(0.3, 0.7);
    // Come in from somewhere outside the button, so the move events describe an
    // approach rather than a teleport onto the target.
    const fx = tx + between(-90, 90);
    const fy = ty + between(-70, 70);

    const fire = (type: string, x: number, y: number): void => {
      const init: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: x,
        clientY: y,
        button: 0,
        buttons: 0,
        view: window,
      };
      try {
        if (type.indexOf('pointer') === 0) {
          if (typeof PointerEvent === 'function') {
            el.dispatchEvent(new PointerEvent(type, { ...init, pointerType: 'mouse', isPrimary: true }));
          }
        } else {
          el.dispatchEvent(new MouseEvent(type, init));
        }
      } catch {
        /* a client that rejects a synthetic hover still takes the click */
      }
    };

    fire('pointerover', fx, fy);
    fire('mouseover', fx, fy);
    const steps = 2 + Math.floor(rnd() * 3);
    for (let i = 1; i <= steps; i++) {
      // Ease out: the cursor covers most of the distance early and settles.
      const t = 1 - Math.pow(1 - i / steps, 2);
      fire('pointermove', fx + (tx - fx) * t, fy + (ty - fy) * t);
      fire('mousemove', fx + (tx - fx) * t, fy + (ty - fy) * t);
    }

    return wait(between(h.pressMinMs, h.pressMaxMs));
  };

  const pressButton = (el: Element): Promise<void> =>
    hover(el).then(() => {
      (el as HTMLElement).click();
    });

  /**
   * Put a value in the amount box.
   *
   * Frameworks track their own state, so a bare value assignment is ignored on
   * submit. The native setter plus an input event is what React and Vue both
   * listen for — which is as true of each keystroke as it is of the whole
   * string, so typing character by character is the same trick repeated.
   */
  const setValue = (el: HTMLInputElement, v: string): void => {
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, v);
    else el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };

  const typeInto = (el: HTMLInputElement, text: string): Promise<void> => {
    try {
      el.focus();
    } catch {
      /* not focusable is not fatal — the value still goes in */
    }

    if (!h || h.typeKeyMaxMs <= 0) {
      setValue(el, text);
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return Promise.resolve();
    }

    // Clear whatever the client pre-filled first, the way selecting the field
    // and typing over it would.
    setValue(el, '');

    return new Promise<void>((resolve) => {
      let i = 0;
      const step = (): void => {
        if (i >= text.length) {
          el.dispatchEvent(new Event('change', { bubbles: true }));
          resolve();
          return;
        }
        const ch = text.charAt(i);
        i++;
        try {
          el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
        } catch {
          /* the value edit below is what actually matters */
        }
        setValue(el, text.slice(0, i));
        try {
          el.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true, cancelable: true }));
        } catch {
          /* as above */
        }
        setTimeout(step, between(h.typeKeyMinMs, h.typeKeyMaxMs));
      };
      setTimeout(step, between(h.typeKeyMinMs, h.typeKeyMaxMs));
    });
  };

  // Rebuilt from injected strings: this runs inside the page and cannot
  // import, and a hand-maintained second copy of these patterns is precisely
  // what went stale and made a priced call look free.
  const PRESET_RE = new RegExp(pat.preset, 'i');
  const FOLD = new RegExp(pat.fold, 'i');
  const CHECK = new RegExp(pat.check, 'i');
  const CALL = new RegExp(pat.call, 'i');
  const RAISE = new RegExp(pat.raise, 'i');
  const CALL_ZERO = new RegExp(pat.callZero, 'i');
  const ANY_ACTION = new RegExp(pat.action, 'i');
  const OPEN = new RegExp(pat.open, 'i');
  const SIT_BACK = new RegExp(pat.sitBack, 'i');
  const DEAL_ACCEPT = new RegExp(pat.dealAccept, 'i');
  const DEAL_DECLINE = new RegExp(pat.dealDecline, 'i');
  const CONFIRM_FOLD = new RegExp(pat.confirmFold, 'i');
  const ALL_IN = new RegExp(pat.allIn, 'i');

  try {
    const els = clickable();
    const available: string[] = [];
    const presets: string[] = [];
    for (let i = 0; i < els.length; i++) {
      const t = txt(els[i]);
      if (!t || t.length > 24) continue;
      if (PRESET_RE.test(t)) presets.push(t);
      // The reveal and sit-out prompts count as buttons on screen even though
      // neither is an action. When one of them is the only thing showing,
      // "buttons on screen: none" is the single most misleading thing a halt
      // could say — and for the sit-out prompt it is the whole diagnosis.
      else if (ANY_ACTION.test(t) || OPEN.test(t) || SIT_BACK.test(t)) available.push(t);
    }

    const fail = (message: string): unknown => ({
      ok: false,
      message: message,
      clicked: [],
      plan: [],
      available: available,
      presets: presets,
      scanned: scanned,
      probe: probe,
    });

    /** First enabled button whose text matches. */
    const find = (re: RegExp): Element | null => {
      for (let i = 0; i < els.length; i++) {
        const t = txt(els[i]);
        if (t && t.length <= 24 && re.test(t) && !isDisabled(els[i])) return els[i];
      }
      return null;
    };

    /** As `find`, but only a button with a number on it. */
    const findPriced = (re: RegExp): Element | null => {
      for (let i = 0; i < els.length; i++) {
        const t = txt(els[i]);
        if (t && t.length <= 24 && /[0-9]/.test(t) && re.test(t) && !isDisabled(els[i])) return els[i];
      }
      return null;
    };

    /**
     * The reveal prompt, hunted by its text rather than by its shape.
     *
     * `find` only ever looks at things that matched the button selector, and
     * this client's Open prompt is a plain container that matches none of it —
     * so the prompt sat there, unclicked, and the hand never opened.
     *
     * Searching the whole document by text would be reckless for a game action:
     * "Fold" also appears on the standing-instruction checkbox, and clicking
     * that sets a policy instead of taking a turn. It is safe *here* and only
     * here, because revealing your own cards moves no chips, tells no opponent
     * anything and cannot be undone into a worse spot. The worst case is a
     * click that does nothing and the cards stay face down.
     *
     * A tree walker rather than a selector sweep: it goes straight to the text
     * nodes, so it is fast on a large page and the element it lands on is by
     * construction the innermost one holding the label.
     */
    const findByText = (re: RegExp): Element | null => {
      if (!document.body || !document.createTreeWalker) return null;

      // 4 is NodeFilter.SHOW_TEXT, spelled out because this runs in a page
      // whose globals are not ours to assume.
      const walker = document.createTreeWalker(document.body, 4);
      let best: Element | null = null;

      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const s = (node.nodeValue || '').trim();
        if (!s || s.length > 24 || !re.test(s)) continue;
        const el = node.parentElement;
        if (!el || !visible(el) || isDisabled(el)) continue;
        // Deepest wins. A match that contains another match is a wrapper.
        if (!best || best.contains(el)) best = el;
      }
      if (!best) return null;

      // The text usually sits in a span inside whatever carries the handler.
      // Clicking the span would work on a delegating framework and silently do
      // nothing on a direct listener, so walk up a little for something that
      // actually presents itself as pressable.
      let node: Element | null = best;
      for (let up = 0; up < 4 && node; up++) {
        try {
          if (node.matches && node.matches('button, .button, .r-button, [class*="action-button"], [role="button"]')) return node;
          if (window.getComputedStyle(node as HTMLElement).cursor === 'pointer') return node;
        } catch {
          /* a node that cannot be inspected is not one to climb past */
        }
        node = node.parentElement;
      }
      return best;
    };

    /**
     * A button belonging to the "are you sure you want to fold?" dialog.
     *
     * Scoped to the dialog rather than the document, and that scoping is the
     * whole point. Its Fold and Check read exactly like the action bar's, so a
     * plain `find` could resolve either — and the two mean opposite things. The
     * bar's Fold *starts* a fold; the dialog's Fold *confirms* one already
     * begun. Clicking the wrong one turns a single decision into two.
     *
     * So: locate the question, then climb until an ancestor holds a button that
     * matches. The first ancestor containing one is the dialog itself.
     */
    const findInConfirm = (re: RegExp): Element | null => {
      if (!document.body || !document.createTreeWalker) return null;

      // 4 is NodeFilter.SHOW_TEXT.
      const walker = document.createTreeWalker(document.body, 4);
      let question: Element | null = null;
      for (let node = walker.nextNode(); node && !question; node = walker.nextNode()) {
        const s = (node.nodeValue || '').trim();
        if (s && s.length <= 200 && CONFIRM_FOLD.test(s)) {
          const el = node.parentElement;
          if (el && visible(el)) question = el;
        }
      }
      if (!question) return null;

      for (let node: Element | null = question, up = 0; node && up < 8; node = node.parentElement, up++) {
        const inside = Array.prototype.slice.call(
          node.querySelectorAll('button, .button, .r-button, [class*="action-button"], [role="button"]'),
        ) as Element[];
        for (let i = 0; i < inside.length; i++) {
          const t = txt(inside[i]);
          if (t && t.length <= 24 && re.test(t) && visible(inside[i]) && !isDisabled(inside[i])) return inside[i];
        }
      }
      return null;
    };

    const findPreset = (label: string): Element | null => {
      const want = norm(label);
      for (let i = 0; i < els.length; i++) {
        const t = txt(els[i]);
        if (t && PRESET_RE.test(t) && norm(t) === want && !isDisabled(els[i])) return els[i];
      }
      return null;
    };

    // ── Resolve the sequence before touching anything ─────────────────────
    const steps: Array<{ el: Element | null; label: string; type: string }> = [];

    if (plan.action === 'OPEN') {
      // Button-shaped first, then by text. Only this action gets the fallback.
      steps.push({ el: find(OPEN) || findByText(OPEN), label: 'Open', type: 'action' });
    } else if (plan.action === 'SIT-BACK') {
      steps.push({ el: find(SIT_BACK) || findByText(SIT_BACK), label: "I'm Back", type: 'action' });
    } else if (plan.action === 'CONFIRM-CHECK' || plan.action === 'CONFIRM-FOLD') {
      const wantCheck = plan.action === 'CONFIRM-CHECK';
      steps.push({
        el: findInConfirm(wantCheck ? CHECK : FOLD),
        label: wantCheck ? 'Check' : 'Fold',
        type: 'action',
      });
    } else if (plan.action === 'DEAL-ACCEPT' || plan.action === 'DEAL-DECLINE') {
      // The deal prompt is a modal, so its answers are not on the action bar
      // and get the same text fallback the reveal prompt does. Answering it
      // moves no chips either way — the sub-pots come off the same deck.
      const re = plan.action === 'DEAL-ACCEPT' ? DEAL_ACCEPT : DEAL_DECLINE;
      const label = plan.action === 'DEAL-ACCEPT' ? 'Run it twice' : 'Decline';
      steps.push({ el: find(re) || findByText(re), label: label, type: 'action' });
    } else if (plan.action === 'FOLD') {
      steps.push({ el: find(FOLD), label: 'Fold', type: 'action' });
    } else if (plan.action === 'CHECK') {
      // Not every client shows a Check button; some offer "Call 0" instead.
      steps.push({ el: find(CHECK) || find(CALL_ZERO), label: 'Check', type: 'action' });
    } else if (plan.action === 'CALL') {
      // A call that costs more than is left in front of you is the same action
      // as an all-in, and some clients only offer it under that name — so a
      // hand whose only way to continue is to commit the stack has no Call
      // button at all. Strictly gated on the caller having established that the
      // two are equivalent here; otherwise a missing Call still fails.
      const el = find(CALL) ?? (plan.callIsAllIn ? find(ALL_IN) : null);
      steps.push({ el, label: 'Call', type: 'action' });
    } else if (plan.action === 'ALL-IN' && plan.allInIsOneClick) {
      // The stack, in one press. No size step: the caller has established that
      // the bar is showing its own All-In, which is the client saying there is
      // no other raise to dial in. `find(RAISE)` would resolve it too — a shove
      // is a raise — but naming it here keeps the plan honest about what is
      // being pressed, and refuses rather than falling through to a Raise
      // button that would want an amount nobody set.
      //
      // Priced first. The bar's All-In carries its cost; a slider preset that
      // only sets the amount to maximum does not, and pressing that one and
      // calling the hand played would leave a size dialled in with no confirm
      // behind it. The caller already declines to set this flag when it cannot
      // tell them apart, so this is a second lock on the same door.
      steps.push({ el: findPriced(ALL_IN) ?? find(ALL_IN), label: 'All-In', type: 'action' });
    } else {
      // A raise is size then confirm. The size must resolve first — clicking
      // Raise with the wrong amount already dialled in is worse than not
      // acting, because it commits chips the engine never chose.
      if (plan.preset) {
        steps.push({ el: findPreset(plan.preset), label: plan.preset, type: 'preset' });
      } else if (plan.amount !== null) {
        steps.push({ el: null, label: String(plan.amount), type: 'amount' });
      }
      steps.push({ el: find(RAISE), label: plan.action === 'BET' ? 'Bet' : 'Raise', type: 'action' });
    }

    // The amount box is resolved separately — it is an input, not a button.
    let amountInput: HTMLInputElement | null = null;
    // The band the client will accept, read off the box itself. See the clamp
    // at the typing step for why this is taken here rather than there.
    let amountMin: number | null = null;
    let amountMax: number | null = null;
    // Resolved whenever there is an amount to type, preset or not: when a preset
    // is planned this is the fallback the step loop reaches for if the preset
    // cannot be pressed. Costs one querySelectorAll on a path that is already
    // walking the DOM, and buys back a session that would otherwise have ended.
    if (plan.amount !== null && plan.action !== 'FOLD' && plan.action !== 'CHECK' && plan.action !== 'CALL') {
      const inputs = Array.prototype.slice.call(
        document.querySelectorAll('input[type="text"], input[type="number"], .bet-amount input, .r-bet-input input'),
      ) as Element[];
      // Ranked, not first-past-the-post, and for a reason worse than a failed
      // click: an empty chat box passes "the value looks like a number" exactly
      // as well as the bet box does, and taking it types the raise into chat and
      // then presses Raise on whatever amount the client had dialled in. The
      // ranking mirrors the extractor's so both halves agree on which box it is.
      let best = -1;
      for (let i = 0; i < inputs.length; i++) {
        if (!visible(inputs[i]) || (inputs[i] as HTMLInputElement).disabled) continue;
        const v = (inputs[i] as HTMLInputElement).value ?? '';
        if (!/^[0-9.,]*$/.test(v)) continue;

        let score = 0;
        try {
          if (inputs[i].matches && inputs[i].matches('.bet-amount input, .r-bet-input input')) score += 4;
        } catch {
          /* a selector this engine will not parse simply scores nothing */
        }
        if ((inputs[i] as HTMLInputElement).type === 'number') score += 2;
        if (/[0-9]/.test(v)) score += 1;
        if (score <= best) continue;

        best = score;
        amountInput = inputs[i] as HTMLInputElement;
      }
      // Only fatal when the box was the whole plan. With a preset in hand the
      // box is just the fallback, and not finding it leaves the preset to do the
      // job it was always going to do.
      if (!amountInput && plan.preset === null) {
        return fail(
          `No amount box found, and no preset was given for ${plan.action} ${plan.amount}. Nothing was clicked.`,
        );
      }

      // What the client will accept, taken now rather than at the typing step:
      // the box is pre-filled with the minimum raise, and the first thing
      // `typeInto` does is clear it. Read afterwards, the best evidence of the
      // minimum has already been erased by the act of typing.
      const attrNum = (name: string): number | null => {
        const raw = amountInput && amountInput.getAttribute ? amountInput.getAttribute(name) : null;
        if (raw === null || raw === '') return null;
        const n = parseFloat(String(raw).replace(/,/g, ''));
        return isFinite(n) ? n : null;
      };
      amountMin = attrNum('min');
      amountMax = attrNum('max');
      // Guarded, not cast: the box is optional now that it is only the fallback
      // behind a preset, so this can genuinely be null. The `as` that used to
      // stand here satisfied the compiler and would have thrown inside the page.
      if (amountMin === null && amountInput) {
        const pre = parseFloat(String(amountInput.value || '').replace(/,/g, ''));
        if (isFinite(pre) && pre > 0) amountMin = pre;
      }
    }

    // A preset that will not press is not a dead end while the amount box can
    // reach the same number. The client greys its preset row in states the read
    // layer has no name for — mid-animation, or with the sizing UI not yet
    // engaged — and treating that as fatal ended three of the fleet's sessions
    // with the wanted preset visible on screen the whole time. Type it instead.
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].type !== 'preset' || steps[i].el) continue;
      if (!amountInput || plan.amount === null) continue;
      steps[i] = { el: null, label: String(plan.amount), type: 'amount' };
    }

    // The limits applied now, so a dry run reports the same adjustment a real
    // run would make, and a caller that asked for no clamping is refused
    // before anything is pressed.
    let adjustment: { reason: 'min' | 'max'; requested: number; applied: number } | undefined;
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].type !== 'amount') continue;
      const wanted = parseFloat(steps[i].label);
      if (!isFinite(wanted) || wanted <= 0) continue;
      let v = wanted;
      let reason: 'min' | 'max' | null = null;
      if (amountMin !== null && v < amountMin) {
        if (amountMin > wanted * 2.5) {
          return fail(
            `The table's minimum ${plan.action === 'BET' ? 'bet' : 'raise'} is ${amountMin}, but ${wanted} was chosen — ` +
              'too far apart to be a rounding difference, so nothing was typed.',
          );
        }
        v = amountMin;
        reason = 'min';
      }
      if (amountMax !== null && v > amountMax) {
        v = amountMax;
        reason = 'max';
      }
      if (reason) {
        if (plan.failOnClamp) {
          return fail(
            `${wanted} is outside the box's limits (${amountMin ?? '?'} to ${amountMax ?? '?'}); the closest legal amount is ${v}. Nothing was clicked.`,
          );
        }
        adjustment = { reason: reason, requested: wanted, applied: v };
      }
    }

    const planLabels: string[] = [];
    for (let i = 0; i < steps.length; i++) planLabels.push(steps[i].label);

    // Every step must resolve before any of them runs. Half a raise — size
    // clicked, confirm missing — leaves the table in a state nobody chose.
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].type === 'amount') continue;
      if (!steps[i].el) {
        // The most common thing to be wrong about, so it says which of the two
        // it is: nothing to look at, or plenty to look at and none of it
        // matched. Being told "could not find Fold" while Fold is on screen is
        // not a diagnosis, it is a riddle.
        const why =
          scanned === 0
            ? 'Nothing on the page matched the button selector at all — the action bar may be in a different frame or inside a shadow root.'
            : els.length === 0
              ? `${scanned} element(s) matched the selector and every one was filtered out.`
              : `${scanned} element(s) matched, ${els.length} survived filtering, none of them read as an enabled "${steps[i].label}".`;
        return {
          ok: false,
          message: `Could not find an enabled "${steps[i].label}" button. Nothing was clicked. ${why}`,
          clicked: [],
          plan: planLabels,
          available: available,
          presets: presets,
          scanned: scanned,
          probe: probe,
        };
      }
    }

    if (plan.dryRun) {
      return {
        ok: true,
        message: `Would click: ${planLabels.join(' → ') || '(nothing)'}`,
        clicked: [],
        plan: planLabels,
        available: available,
        presets: presets,
        scanned: scanned,
        probe: probe,
        adjustment: adjustment,
      };
    }

    // ── Execute ───────────────────────────────────────────────────────────
    //
    // Every step is resolved by this point, so the sequence is only a matter of
    // running it. The chain is built up front rather than looped over with
    // await, for the stringification reason above.
    const clicked: string[] = [];
    let typedValue: string | null | undefined;
    let chain: Promise<void> = Promise.resolve();

    // Rest on a button it is not going to press, before pressing the one it is.
    // A hover is not an activation, so this costs nothing and cannot commit
    // anything — and a player whose cursor only ever visits the button they
    // chose is not considering the alternatives at all.
    if (h && h.feintChance > 0 && rnd() < h.feintChance) {
      const target = steps.length ? steps[steps.length - 1].el : null;
      const decoys: Element[] = [];
      for (let i = 0; i < els.length; i++) {
        const t = txt(els[i]);
        if (!t || t.length > 24 || els[i] === target) continue;
        if (ANY_ACTION.test(t) && !isDisabled(els[i])) decoys.push(els[i]);
      }
      if (decoys.length) {
        const decoy = decoys[Math.floor(rnd() * decoys.length)];
        chain = chain.then(() => hover(decoy)).then(() => wait(between(h.stepGapMinMs, h.stepGapMaxMs)));
      }
    }

    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const first = i === 0;
      chain = chain
        .then(() => {
          // The pause between dialling a size and confirming it. Clicking both
          // in the same millisecond is the single most obvious tell in the
          // whole sequence, because no hand can do it.
          if (first || !h) return undefined;
          return wait(between(h.stepGapMinMs, h.stepGapMaxMs));
        })
        .then(() => {
          if (s.type === 'amount') {
            if (!amountInput) return undefined;

            // Type only what the client will take.
            //
            // A raise has a legal minimum — the current bet plus the last
            // raise — and the engine sizes from its own model of the table, so
            // the two can disagree. A straddled table is where it showed up: a
            // 3.5bb raise is perfectly sensible arithmetic and completely
            // illegal when the straddle has made 4bb the smallest raise there
            // is. The client answers with a modal — "Typed value (0.07) must be
            // from 0.08 to 1.53" — which sits over the action bar and blocks
            // it, so the hand stalls with buttons visible and unclickable.
            //
            // Rounding up to the minimum is the right answer to that: a raise
            // one big blind short of legal is still a raise, and the client's
            // own number is definitionally correct where ours is inferred.
            //
            // The ceiling on that generosity is not a style choice. If the
            // minimum is far above what the engine chose, the two are not
            // disagreeing about rounding — something is wrong with the read,
            // and quietly committing several times the intended amount is a
            // worse outcome than stopping. Anything past 2.5x refuses and says
            // both numbers.
            let text = s.label;
            let note = '';
            const wanted = parseFloat(s.label);
            if (isFinite(wanted) && wanted > 0) {
              let v = wanted;
              if (amountMin !== null && v < amountMin) {
                if (amountMin > wanted * 2.5) {
                  throw new Error(
                    `The table's minimum ${plan.action === 'BET' ? 'bet' : 'raise'} is ${amountMin}, but ${wanted} was chosen — ` +
                      'too far apart to be a rounding difference, so nothing was typed.',
                  );
                }
                v = amountMin;
                note = ` (the table's minimum; ${wanted} would be rejected)`;
              }
              if (amountMax !== null && v > amountMax) {
                v = amountMax;
                note = ` (the table's maximum; ${wanted} would be rejected)`;
              }
              // toFixed always leaves a decimal point, so stripping trailing
              // zeros and then the point cannot eat a digit off a round number.
              if (v !== wanted) text = v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
            }

            const typed = text;
            return typeInto(amountInput, typed).then(() => {
              clicked.push(`type ${typed}${note}`);
              typedValue = amountInput ? String(amountInput.value) : null;
            });
          }
          return pressButton(s.el as Element).then(() => {
            clicked.push(s.label);
          });
        });
    }

    return chain
      .then(() => ({
        ok: true,
        message: `Clicked: ${clicked.join(' → ')}`,
        clicked: clicked,
        plan: planLabels,
        available: available,
        presets: presets,
        scanned: scanned,
        probe: probe,
        adjustment: adjustment,
        typedValue: typedValue,
      }))
      .catch((err: unknown) => ({
        // A throw partway through leaves whatever was already clicked reported,
        // so the halt message says how far it got rather than just that it
        // failed. Half a raise is a thing the operator has to know about.
        ok: false,
        message: `${String((err && (err as Error).message) || err)} (clicked so far: ${clicked.join(' → ') || 'nothing'})`,
        clicked: clicked,
        plan: planLabels,
        available: available,
        presets: presets,
        scanned: scanned,
        probe: probe,
      }));
  } catch (err) {
    return {
      ok: false,
      message: String((err && (err as Error).message) || err),
      clicked: [],
      plan: [],
      available: [],
      presets: [],
      scanned: 0,
      probe: [],
    };
  }
}
/* eslint-enable */

/* eslint-disable */
/**
 * Cursor drift, between hands.
 *
 * Nothing else in this file runs unless the loop is about to commit chips,
 * which means the table sees no pointer at all until the exact instant a button
 * is clicked and then nothing again for thirty seconds. No human session looks
 * like that — a person's cursor wanders, rests somewhere, comes back.
 *
 * Strictly move events, dispatched on the document. It resolves no buttons and
 * touches no element it could activate, so unlike everything else here there is
 * no state it can leave behind.
 */
function idleFn(p: { moves: number; minMs: number; maxMs: number; seed: number }): unknown {
  let rngState = (p.seed >>> 0) || 0x9e3779b9;
  const rnd = (): number => {
    rngState = (rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (lo: number, hi: number): number => (hi <= lo ? lo : lo + rnd() * (hi - lo));

  try {
    const w = Math.max(200, window.innerWidth || 1280);
    const hgt = Math.max(200, window.innerHeight || 720);

    // A start, an end, and a slight bow between them — a straight line at
    // constant speed is the one path a hand cannot draw.
    let x = between(w * 0.15, w * 0.85);
    let y = between(hgt * 0.15, hgt * 0.85);
    const tx = between(w * 0.15, w * 0.85);
    const ty = between(hgt * 0.15, hgt * 0.85);
    const bow = between(-0.18, 0.18);

    const moves = Math.max(1, Math.min(40, p.moves));
    let done = 0;

    return new Promise((resolve) => {
      const step = (): void => {
        if (done >= moves) {
          resolve({ ok: true, moves: done });
          return;
        }
        done++;
        const t = done / moves;
        const ease = t * t * (3 - 2 * t);
        const px = x + (tx - x) * ease + Math.sin(t * Math.PI) * (ty - y) * bow;
        const py = y + (ty - y) * ease - Math.sin(t * Math.PI) * (tx - x) * bow;
        try {
          document.dispatchEvent(
            new MouseEvent('mousemove', {
              bubbles: true,
              cancelable: false,
              composed: true,
              clientX: px,
              clientY: py,
              button: 0,
              buttons: 0,
              view: window,
            }),
          );
        } catch {
          /* a page that rejects a synthetic move simply gets no drift */
        }
        setTimeout(step, between(p.minMs, p.maxMs));
      };
      setTimeout(step, between(p.minMs, p.maxMs));
    });
  } catch (err) {
    return { ok: false, moves: 0, message: String((err && (err as Error).message) || err) };
  }
}
/* eslint-enable */

export interface IdleOutcome {
  ok: boolean;
  moves: number;
  message?: string;
}

export function idleSource(profile: { moves: number; minMs: number; maxMs: number; seed: number }): string {
  // injectedSource, not a bare .toString(): survives the bytecode build. See
  // ./injected.ts and shared/stake/extractor.ts.
  return `(${injectedSource(idleFn, 'idle')})(${JSON.stringify(profile)})`;
}

export function actionSource(plan: ActionPlan): string {
  const patterns: ActionPatterns = {
    fold: FOLD_RE.source,
    check: CHECK_RE.source,
    call: CALL_RE.source,
    raise: RAISE_RE.source,
    callZero: CALL_ZERO_RE.source,
    action: ACTION_RE.source,
    preset: PRESET_RE.source,
    open: OPEN_RE.source,
    sitBack: SIT_BACK_RE.source,
    dealAccept: DEAL_ACCEPT_RE.source,
    dealDecline: DEAL_DECLINE_RE.source,
    confirmFold: CONFIRM_FOLD_RE.source,
    allIn: ALL_IN_RE.source,
  };
  return `(${injectedSource(actFn, 'act')})(${JSON.stringify(plan)}, ${JSON.stringify(patterns)})`;
}

/**
 * The raw functions this module sends into the page, for `scripts/bake-injected.mjs`.
 * Not used at runtime — the `*Source` builders go through `injectedSource`.
 */
export const injectedFns = { act: actFn, idle: idleFn };
