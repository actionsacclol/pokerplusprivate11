import assert from 'node:assert/strict';
import test from 'node:test';

// The click path, exercised against a fake table.
//
// Everything else about this project can be wrong and cost you an explanation.
// This file can be wrong and cost you a stack: it is the code that puts chips
// in the middle, it runs inside somebody else's page where nothing can be
// inspected afterwards, and humanisation added a promise chain and a pile of
// synthetic events to it. So the sequencing gets driven for real rather than
// eyeballed — a fake DOM is cheap next to finding out live that a raise now
// fires twice.

const { actionSource, idleSource } = await import('./.build/stake-actions.mjs');

// ── A table, roughly ──────────────────────────────────────────────────────

/**
 * Enough of a selector engine to make the button list mean something.
 *
 * Returning every element regardless of selector would have made the
 * `.r-button` regression below pass against the very code that had the bug, so
 * the parts of the selector that decide which elements are buttons are matched
 * for real: tag, class, `[class*=]` and `[role=]`.
 */
function matchesSelector(el, selector) {
  return selector.split(',').some((raw) => {
    const part = raw.trim();
    const classes = String(el.className || '').split(/\s+/).filter(Boolean);

    if (part === 'button') return el.tagName === 'BUTTON';
    if (part.startsWith('.')) return classes.includes(part.slice(1));
    if (part === '[role="button"]') return el.role === 'button';

    const contains = /^\[class\*="(.+)"\]$/.exec(part);
    if (contains) return String(el.className || '').includes(contains[1]);

    const typed = /^input\[type="(.+)"\]$/.exec(part);
    if (typed) return el.tagName === 'INPUT' && el.type === typed[1];

    return false;
  });
}

function fakeElement(kind, text, extra = {}) {
  const el = {
    kind,
    // A real client does not render every control as a <button>; the ones this
    // one styles itself are divs and spans, which is the entire point of the
    // class-based halves of the selector. Taken from `kind` verbatim rather
    // than defaulted to BUTTON — defaulting made a <span> match the `button`
    // half of every selector and quietly turned two fallback tests into tests
    // of the path they were written to bypass.
    tagName: String(kind).toUpperCase(),
    type: extra.type ?? (kind === 'input' ? 'text' : undefined),
    role: extra.role,
    textContent: text,
    className: extra.className ?? '',
    disabled: extra.disabled ?? false,
    value: extra.value ?? '',
    clicks: 0,
    focused: 0,
    events: [],
    attrs: extra.attrs ?? {},
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    parentElement: extra.parentElement ?? null,
    cursor: extra.cursor ?? 'default',
    matches(selector) {
      return matchesSelector(this, selector);
    },
    contains(other) {
      for (let n = other; n; n = n.parentElement) if (n === this) return true;
      return false;
    },
    // A real subtree, so descendant queries mean something. The nesting guard
    // in `clickable` and the dialog scoping in `findInConfirm` both walk this;
    // stubbing it to null made the dialog tests pass against code that could
    // not have worked.
    children: [],
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (matchesSelector(child, selector)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    },
    getBoundingClientRect: () => ({ left: 100, top: 200, width: 120, height: 40, right: 220, bottom: 240 }),
    dispatchEvent(ev) {
      this.events.push(ev);
      return true;
    },
    click() {
      this.clicks++;
    },
    focus() {
      this.focused++;
    },
  };
  if (extra.parentElement?.children) extra.parentElement.children.push(el);
  return el;
}

/**
 * Install just enough of a browser for the injected source to run.
 *
 * `value` on the input needs a real accessor on the prototype, because the
 * script deliberately goes through the native setter — that detail is the
 * whole reason typed amounts register with a framework, so faking it away
 * would test the wrong thing.
 */
function installDom({ buttons = [], inputs = [] } = {}) {
  const InputProto = {};
  Object.defineProperty(InputProto, 'value', {
    configurable: true,
    get() {
      return this._value;
    },
    set(v) {
      this._value = String(v);
      this.setterCalls = (this.setterCalls ?? 0) + 1;
    },
  });
  for (const el of inputs) {
    const initial = el.value ?? '';
    // The own data property has to go, or it shadows the prototype accessor and
    // the native-setter path silently writes somewhere nobody reads — which is
    // exactly the bug the native-setter path exists to avoid in the first place.
    delete el.value;
    Object.setPrototypeOf(el, InputProto);
    el._value = initial;
    el.setterCalls = 0;
  }

  const saved = {};
  const set = (name, value) => {
    saved[name] = globalThis[name];
    globalThis[name] = value;
  };

  class FakeEvent {
    constructor(type, init = {}) {
      this.type = type;
      Object.assign(this, init);
    }
  }

  // A text node per element, so the reveal prompt's tree-walker fallback has
  // something to walk. `parentElement` is the whole point of it: the element it
  // lands on is by construction the innermost one holding the label.
  const textNodes = buttons.filter((el) => el.textContent).map((el) => ({ nodeValue: el.textContent, parentElement: el }));

  set('document', {
    body: {},
    createTreeWalker: () => {
      let i = 0;
      return { nextNode: () => (i < textNodes.length ? textNodes[i++] : null) };
    },
    querySelectorAll: (selector) =>
      (selector.includes('input') ? inputs : buttons).filter((el) => matchesSelector(el, selector)),
  });
  set('window', {
    getComputedStyle: (el) => ({ visibility: 'visible', display: 'block', opacity: '1', cursor: el?.cursor ?? 'default' }),
  });
  set('Event', FakeEvent);
  set('MouseEvent', FakeEvent);
  set('PointerEvent', FakeEvent);
  set('KeyboardEvent', FakeEvent);

  return () => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  };
}

/** Run the injected source the way `session.evaluate` does. */
function run(plan) {
  return Promise.resolve(new Function(`return ${actionSource(plan)}`)());
}

/** Fast profile: the sequencing is what matters, not the wall clock. */
const FAST = {
  mouseEvents: true,
  pressMinMs: 0,
  pressMaxMs: 1,
  stepGapMinMs: 0,
  stepGapMaxMs: 1,
  typeKeyMinMs: 0,
  typeKeyMaxMs: 1,
  feintChance: 0,
  seed: 987654,
};

const types = (el) => el.events.map((e) => e.type);

// ── The thing that must never regress ─────────────────────────────────────

test('a humanised click activates the button exactly once', async () => {
  const fold = fakeElement('button', 'Fold');
  const restore = installDom({ buttons: [fold, fakeElement('button', 'Call0.38')] });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(fold.clicks, 1, 'the fold went in more than once');
    assert.deepEqual(out.clicked, ['Fold']);
  } finally {
    restore();
  }
});

test('no press events are dispatched — only the approach and the click', async () => {
  // A client that acts on pointerdown would take the action on the press and
  // again on the click. Nothing in the approach may be an activation.
  const fold = fakeElement('button', 'Fold');
  const restore = installDom({ buttons: [fold] });
  try {
    await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    const fired = types(fold);
    for (const forbidden of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click']) {
      assert.ok(!fired.includes(forbidden), `dispatched ${forbidden}, which can double-fire the action`);
    }
    assert.ok(fired.includes('mouseover') && fired.includes('mousemove'), `expected an approach, got ${fired}`);
    assert.equal(fold.clicks, 1);
  } finally {
    restore();
  }
});

test('the approach lands inside the button but off its centre', async () => {
  const fold = fakeElement('button', 'Fold');
  const restore = installDom({ buttons: [fold] });
  try {
    await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    const moves = fold.events.filter((e) => e.type === 'mousemove');
    const last = moves[moves.length - 1];
    // The rect is 100,200 → 220,240. The final position must be a real point on
    // the button, and not the exact centre pixel a script would pick.
    assert.ok(last.clientX > 100 && last.clientX < 220, `x ${last.clientX} is off the button`);
    assert.ok(last.clientY > 200 && last.clientY < 240, `y ${last.clientY} is off the button`);
    assert.ok(Math.abs(last.clientX - 160) > 0.5 || Math.abs(last.clientY - 220) > 0.5, 'landed dead centre');
  } finally {
    restore();
  }
});

test('a raise clicks the size then the confirm, in that order, once each', async () => {
  const preset = fakeElement('button', '75%');
  const raise = fakeElement('button', 'Raise0.76');
  const restore = installDom({ buttons: [fakeElement('button', 'Fold'), preset, raise] });
  try {
    const out = await run({ action: 'RAISE', preset: '75%', amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.deepEqual(out.clicked, ['75%', 'Raise']);
    assert.equal(preset.clicks, 1);
    assert.equal(raise.clicks, 1);
  } finally {
    restore();
  }
});

test('an amount is typed a character at a time and still lands whole', async () => {
  const box = fakeElement('input', '', { value: '1.00' });
  const bet = fakeElement('button', 'Bet');
  const restore = installDom({ buttons: [bet], inputs: [box] });
  try {
    const out = await run({ action: 'BET', preset: null, amount: 12.75, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(box.value, '12.75', 'the box did not end up with the whole number');
    assert.equal(box.focused, 1);
    // Cleared first, then one keystroke per character.
    const keydowns = box.events.filter((e) => e.type === 'keydown');
    assert.equal(keydowns.length, 5);
    assert.deepEqual(keydowns.map((e) => e.key).join(''), '12.75');
    // The native setter is what a framework listens to, and every edit needs an
    // input event behind it or the value is decorative.
    assert.equal(box.events.filter((e) => e.type === 'input').length, 6, 'one clear plus five characters');
    assert.equal(box.events.filter((e) => e.type === 'change').length, 1);
    assert.equal(bet.clicks, 1);
    assert.deepEqual(out.clicked, ['type 12.75', 'Bet']);
  } finally {
    restore();
  }
});

test('the amount goes in whole when per-key typing is switched off', async () => {
  const box = fakeElement('input', '', { value: '' });
  const bet = fakeElement('button', 'Bet');
  const restore = installDom({ buttons: [bet], inputs: [box] });
  try {
    const out = await run({
      action: 'BET',
      preset: null,
      amount: 9.5,
      dryRun: false,
      human: { ...FAST, typeKeyMinMs: 0, typeKeyMaxMs: 0 },
    });
    assert.equal(out.ok, true, out.message);
    assert.equal(box.value, '9.5');
    assert.equal(box.events.filter((e) => e.type === 'keydown').length, 0);
    assert.equal(box.events.filter((e) => e.type === 'input').length, 1);
  } finally {
    restore();
  }
});

test('the amount goes in the bet box, not the first text input on the page', async () => {
  // A table page has other inputs on it — chat, search — and an empty one
  // satisfies "the value looks like a number" exactly as well as the bet box
  // does. Taking it types the raise into chat and then presses Raise on
  // whatever the client had already dialled in, which no log would show.
  const chat = fakeElement('input', '', { value: '' });
  const box = fakeElement('input', '', { value: '1.00' });
  const bet = fakeElement('button', 'Bet');
  const restore = installDom({ buttons: [bet], inputs: [chat, box] });
  try {
    const out = await run({ action: 'BET', preset: null, amount: 3.5, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(box.value, '3.5');
    assert.equal(chat.value, '', 'the raise was typed into the wrong box');
    assert.equal(bet.clicks, 1);
  } finally {
    restore();
  }
});

test('a number input beats a plain text one when neither is pre-filled', async () => {
  const chat = fakeElement('input', '', { value: '' });
  const box = fakeElement('input', '', { value: '', type: 'number' });
  const bet = fakeElement('button', 'Bet');
  const restore = installDom({ buttons: [bet], inputs: [chat, box] });
  try {
    const out = await run({ action: 'BET', preset: null, amount: 2.25, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(box.value, '2.25');
    assert.equal(chat.value, '');
  } finally {
    restore();
  }
});

// ── The old path, unchanged ───────────────────────────────────────────────

test('a plan with no profile clicks the way it always did', async () => {
  const box = fakeElement('input', '', { value: '' });
  const bet = fakeElement('button', 'Bet');
  const restore = installDom({ buttons: [bet], inputs: [box] });
  try {
    const out = await run({ action: 'BET', preset: null, amount: 4.25, dryRun: false });
    assert.equal(out.ok, true, out.message);
    assert.equal(bet.clicks, 1);
    assert.equal(box.value, '4.25');
    assert.equal(types(bet).length, 0, 'no synthetic events without a profile');
    assert.equal(box.events.filter((e) => e.type === 'keydown').length, 0);
  } finally {
    restore();
  }
});

// ── Refusing rather than improvising, still ───────────────────────────────

test('a dry run with a profile still clicks nothing at all', async () => {
  const preset = fakeElement('button', '75%');
  const raise = fakeElement('button', 'Raise');
  const restore = installDom({ buttons: [preset, raise] });
  try {
    const out = await run({ action: 'RAISE', preset: '75%', amount: null, dryRun: true, human: FAST });
    assert.equal(out.ok, true);
    assert.deepEqual(out.plan, ['75%', 'Raise']);
    assert.deepEqual(out.clicked, []);
    assert.equal(preset.clicks, 0);
    assert.equal(raise.clicks, 0);
    assert.equal(types(preset).length, 0);
  } finally {
    restore();
  }
});

test('a missing confirm button clicks nothing, not just the size', async () => {
  // Half a raise — size dialled in, confirm never found — leaves the table in a
  // state nobody chose. Humanisation must not have turned the up-front check
  // into a partially executed chain.
  const preset = fakeElement('button', '75%');
  const restore = installDom({ buttons: [preset, fakeElement('button', 'Raise', { disabled: true })] });
  try {
    const out = await run({ action: 'RAISE', preset: '75%', amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false);
    assert.match(out.message, /Raise/);
    assert.equal(preset.clicks, 0, 'the size went in without a confirm to follow it');
  } finally {
    restore();
  }
});

test('a disabled button is never the one that gets pressed', async () => {
  const stale = fakeElement('button', 'Fold', { disabled: true });
  const live = fakeElement('button', 'Fold');
  const restore = installDom({ buttons: [stale, live] });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(stale.clicks, 0);
    assert.equal(live.clicks, 1);
  } finally {
    restore();
  }
});

// ── When the only way to continue is the whole stack ─────────────────────

test('a call that costs the stack uses the all-in button the client offers', async () => {
  // Facing a bet bigger than what is left: this client drops the Call button
  // and offers "All in" instead, so a hand whose only continuation is to commit
  // had nothing for the click to find.
  const shove = fakeElement('button', 'All in0.65');
  const restore = installDom({ buttons: [fakeElement('button', 'Fold'), shove] });
  try {
    const out = await run({
      action: 'CALL',
      preset: null,
      amount: null,
      dryRun: false,
      callIsAllIn: true,
      human: FAST,
    });
    assert.equal(out.ok, true, out.message);
    assert.equal(shove.clicks, 1);
  } finally {
    restore();
  }
});

test('without that flag a missing Call still fails rather than shoving', async () => {
  // The fallback is only ever correct when the caller has established that the
  // two are the same action. Unset, an absent Call button must not quietly
  // become a stack-off.
  const shove = fakeElement('button', 'All in0.65');
  const restore = installDom({ buttons: [fakeElement('button', 'Fold'), shove] });
  try {
    const out = await run({ action: 'CALL', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false, 'it shoved on a plan that only asked to call');
    assert.equal(shove.clicks, 0);
  } finally {
    restore();
  }
});

test('a real Call button is always preferred to the all-in one', async () => {
  const call = fakeElement('button', 'Call0.38');
  const shove = fakeElement('button', 'All in0.65');
  const restore = installDom({ buttons: [call, shove] });
  try {
    const out = await run({
      action: 'CALL',
      preset: null,
      amount: null,
      dryRun: false,
      callIsAllIn: true,
      human: FAST,
    });
    assert.equal(out.ok, true, out.message);
    assert.equal(call.clicks, 1);
    assert.equal(shove.clicks, 0, 'it shoved when an ordinary call was on screen');
  } finally {
    restore();
  }
});

test('a shove the client offers as its own button is one click, not a size and a confirm', async () => {
  // Short-stacked, this client draws no preset row and no amount box: the bar
  // becomes Fold, Call and a single priced All-In. The old plan was "click
  // 2.5BB, then Raise" — a preset out of the built-in fallback list that the
  // page had never rendered — so every shove-or-fold spot died on a button that
  // did not exist.
  const shove = fakeElement('button', 'All in0.21');
  const restore = installDom({ buttons: [fakeElement('button', 'Fold'), fakeElement('button', 'Call0.04'), shove] });
  try {
    const out = await run({
      action: 'ALL-IN',
      preset: null,
      amount: null,
      dryRun: false,
      allInIsOneClick: true,
      human: FAST,
    });
    assert.equal(out.ok, true, out.message);
    assert.equal(shove.clicks, 1);
    assert.deepEqual(out.clicked, ['All-In']);
  } finally {
    restore();
  }
});

test('the one-click shove needs no amount box to be on screen', async () => {
  // The other half of the same failure: with no preset to click the old path
  // typed the raise-to figure instead, and there is nowhere to type it.
  const shove = fakeElement('button', 'All-In 1.55');
  const restore = installDom({ buttons: [shove], inputs: [] });
  try {
    const out = await run({
      action: 'ALL-IN',
      preset: null,
      amount: null,
      dryRun: false,
      allInIsOneClick: true,
      human: FAST,
    });
    assert.equal(out.ok, true, out.message);
    assert.equal(shove.clicks, 1);
  } finally {
    restore();
  }
});

test('the priced All-In is preferred to a bare one that only sets the size', async () => {
  // A slider preset labelled "All-In" carries no cost, because pressing it
  // dials a number rather than betting it. Taking that one and reporting the
  // hand played leaves a size in the box and nothing behind it.
  const preset = fakeElement('button', 'All-In');
  const shove = fakeElement('button', 'All in0.65');
  const restore = installDom({ buttons: [preset, shove] });
  try {
    const out = await run({
      action: 'ALL-IN',
      preset: null,
      amount: null,
      dryRun: false,
      allInIsOneClick: true,
      human: FAST,
    });
    assert.equal(out.ok, true, out.message);
    assert.equal(shove.clicks, 1);
    assert.equal(preset.clicks, 0, 'it pressed the slider preset and called the hand played');
  } finally {
    restore();
  }
});

test('without the flag an all-in is still sized and confirmed the usual way', async () => {
  // The shortcut is the caller's decision, exactly as `callIsAllIn` is. Unset,
  // a shove goes through the preset-then-confirm path it always did.
  const max = fakeElement('button', 'Max');
  const raise = fakeElement('button', 'Raise1.55');
  const restore = installDom({ buttons: [max, raise] });
  try {
    const out = await run({ action: 'ALL-IN', preset: 'Max', amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.deepEqual(out.clicked, ['Max', 'Raise']);
    assert.equal(max.clicks, 1);
    assert.equal(raise.clicks, 1);
  } finally {
    restore();
  }
});

test('a one-click shove with no all-in button clicks nothing at all', async () => {
  const restore = installDom({ buttons: [fakeElement('button', 'Fold'), fakeElement('button', 'Call0.04')] });
  try {
    const out = await run({
      action: 'ALL-IN',
      preset: null,
      amount: null,
      dryRun: false,
      allInIsOneClick: true,
      human: FAST,
    });
    assert.equal(out.ok, false, 'it improvised a shove out of the buttons that were there');
    assert.match(out.message, /All-In/);
  } finally {
    restore();
  }
});

// ── "Are you sure you want to fold?" ─────────────────────────────────────

/** The dialog, as this client draws it: a question and three buttons. */
function fakeConfirmDialog({ canCheck = true } = {}) {
  const dialog = fakeElement('div', '', { className: 'confirm-dialog' });
  const text = fakeElement(
    'p',
    canCheck ? 'You may check. Are you sure you want to fold?' : 'Are you sure you want to fold?',
    { className: 'confirm-text', parentElement: dialog },
  );
  const cancel = fakeElement('button', 'Cancel', { parentElement: dialog });
  const fold = fakeElement('button', 'Fold', { parentElement: dialog });
  const check = fakeElement('button', 'Check', { parentElement: dialog });
  return { dialog, text, cancel, fold, check };
}

test('the confirmation is answered with the free check, not the fold', async () => {
  const d = fakeConfirmDialog({ canCheck: true });
  const restore = installDom({ buttons: [d.dialog, d.text, d.cancel, d.fold, d.check] });
  try {
    const out = await run({ action: 'CONFIRM-CHECK', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(d.check.clicks, 1);
    assert.equal(d.fold.clicks, 0, 'it confirmed the fold instead of taking the free check');
    assert.equal(d.cancel.clicks, 0);
  } finally {
    restore();
  }
});

test('confirming a fold clicks the dialog button and nothing else', async () => {
  const d = fakeConfirmDialog({ canCheck: false });
  const restore = installDom({ buttons: [d.dialog, d.text, d.cancel, d.fold, d.check] });
  try {
    const out = await run({ action: 'CONFIRM-FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(d.fold.clicks, 1);
    assert.equal(d.check.clicks, 0);
    assert.equal(d.cancel.clicks, 0);
  } finally {
    restore();
  }
});

test('with no dialog up, a confirmation resolves nothing rather than clicking the action bar', async () => {
  // The bar's Fold *starts* a fold; the dialog's *confirms* one already begun.
  // Resolving one as the other turns a single decision into two.
  const barFold = fakeElement('button', 'Fold');
  const barCheck = fakeElement('button', 'Check');
  const restore = installDom({ buttons: [barFold, barCheck] });
  try {
    const out = await run({ action: 'CONFIRM-FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false, 'it reached outside the dialog for a confirmation');
    assert.equal(barFold.clicks, 0);
    assert.equal(barCheck.clicks, 0);
  } finally {
    restore();
  }
});

// ── The run-it-twice prompt ───────────────────────────────────────────────

test('the deal prompt is answered, whichever way it is asked', async () => {
  for (const label of ['Run it twice', 'RUN IT TWICE', 'Run it 3 times', 'Run twice', 'Accept', 'Agree']) {
    const btn = fakeElement('div', label, { className: 'deal-option-button' });
    const restore = installDom({ buttons: [btn] });
    try {
      const out = await run({ action: 'DEAL-ACCEPT', preset: null, amount: null, dryRun: false, human: FAST });
      assert.equal(out.ok, true, `"${label}": ${out.message}`);
      assert.equal(btn.clicks, 1, `"${label}" was not clicked`);
    } finally {
      restore();
    }
  }
});

test('declining is a separate answer and never clicks the other one', async () => {
  const accept = fakeElement('div', 'Run it twice', { className: 'deal-option-button' });
  const decline = fakeElement('div', 'Decline', { className: 'deal-option-button' });
  const restore = installDom({ buttons: [accept, decline] });
  try {
    const out = await run({ action: 'DEAL-DECLINE', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(decline.clicks, 1);
    assert.equal(accept.clicks, 0, 'declining clicked the accept button');
  } finally {
    restore();
  }
});

test('the deal answers are never mistaken for a game action', async () => {
  // A modal answer counted as an action button would make `turn` read as ours
  // while a dialog is covering the table.
  const accept = fakeElement('button', 'Run it twice');
  const decline = fakeElement('button', 'Decline');
  const restore = installDom({ buttons: [accept, decline] });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false, 'a fold resolved onto a deal-prompt button');
    assert.equal(accept.clicks, 0);
    assert.equal(decline.clicks, 0);
  } finally {
    restore();
  }
});

test('the deal prompt is found even when it is not button-shaped', async () => {
  const accept = fakeElement('div', 'Run it twice', { className: 'modal-cta' });
  const restore = installDom({ buttons: [accept] });
  try {
    const out = await run({ action: 'DEAL-ACCEPT', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(accept.clicks, 1);
  } finally {
    restore();
  }
});

// ── Other players' seats are not your action bar ──────────────────────────

/** A seat element containing whatever badges the client printed on it. */
function fakeSeat(children) {
  const seat = fakeElement('div', '', { className: 'r-seat' });
  for (const c of children) c.parentElement = seat;
  return seat;
}

test('a last-action badge on another player is never clicked as a button', async () => {
  // The client prints each player's last move on their seat. Those badges read
  // exactly like action buttons, because the filter is on the text and the text
  // is the same word. Clicking one does nothing at all — which is worse than
  // failing, since the loop would report a fold it never made.
  const badge = fakeElement('div', 'Fold', { className: 'r-button last-action' });
  const seat = fakeSeat([badge]);
  const restore = installDom({ buttons: [seat, badge] });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false, 'it resolved a seat badge as the Fold button');
    assert.equal(badge.clicks, 0);
    assert.deepEqual(out.available, [], 'a badge must not be reported as a button on screen');
    assert.ok(out.probe.some((p) => p.includes('last-action badge')));
  } finally {
    restore();
  }
});

test('the real action bar is still found while badges are on the table', async () => {
  const badge = fakeElement('div', 'Raise', { className: 'r-button last-action' });
  const seat = fakeSeat([badge]);
  const real = fakeElement('button', 'Call0.38');
  const restore = installDom({ buttons: [seat, badge, real] });
  try {
    const out = await run({ action: 'CALL', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(real.clicks, 1);
    assert.equal(badge.clicks, 0);
    assert.deepEqual(out.available, ['Call0.38']);
  } finally {
    restore();
  }
});

test('the reveal prompt is exempt, since it lives in hero\'s own card widget', async () => {
  // Hero's cards and the Open prompt may legitimately sit inside the seat
  // element, so the seat rule must not lock the hand shut.
  const open = fakeElement('div', 'Open', { className: 'r-button reveal' });
  const seat = fakeSeat([open]);
  const restore = installDom({ buttons: [seat, open] });
  try {
    const out = await run({ action: 'OPEN', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(open.clicks, 1);
  } finally {
    restore();
  }
});

// ── Saying why, when a button cannot be found ─────────────────────────────
//
// "Could not find an enabled Fold button" is not a diagnosis when the Fold
// button is plainly on screen. Every one of these pins a distinct reason the
// click could fail to land, and the report has to name which one it was.

test('an empty page is reported as the selector reaching nothing', async () => {
  const restore = installDom({ buttons: [] });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false);
    assert.equal(out.scanned, 0);
    assert.match(out.message, /different frame or inside a shadow root/);
  } finally {
    restore();
  }
});

test('a page full of buttons that were all filtered says so', async () => {
  // Present, matched the selector, and thrown away — the opposite failure from
  // the one above, and it needs the opposite investigation.
  const hidden = fakeElement('div', 'Fold', { className: 'r-button' });
  hidden.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 });
  const restore = installDom({ buttons: [hidden] });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false);
    assert.equal(out.scanned, 1);
    assert.match(out.message, /every one was filtered out/);
    assert.ok(
      out.probe.some((p) => p.includes('Fold') && p.includes('not visible')),
      `the probe did not explain the miss: ${JSON.stringify(out.probe)}`,
    );
  } finally {
    restore();
  }
});

test('a button dropped for looking like a checkbox is named as such', async () => {
  const toggle = fakeElement('div', 'Fold', { className: 'r-button fold-toggle' });
  const restore = installDom({ buttons: [toggle] });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false);
    assert.ok(
      out.probe.some((p) => p.includes('checkbox or toggle')),
      `the probe did not explain the miss: ${JSON.stringify(out.probe)}`,
    );
  } finally {
    restore();
  }
});

test('a button read as disabled is reported as present but disabled', async () => {
  const off = fakeElement('div', 'Fold', { className: 'r-button is-disabled' });
  const restore = installDom({ buttons: [off] });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false);
    assert.equal(off.clicks, 0);
    // It survived filtering, so the report must say the button is there and the
    // problem is its state — not that nothing was found.
    assert.match(out.message, /none of them read as an enabled/);
    assert.deepEqual(out.available, ['Fold']);
    assert.ok(out.probe.some((p) => p.includes('reads as disabled')));
  } finally {
    restore();
  }
});

test('aria-disabled counts as disabled on a control that is not a real button', async () => {
  // A div cannot carry the native `disabled` property, so this is the only
  // signal a greyed-out control has. Missing it meant clicking a dead button
  // and reporting success.
  const off = fakeElement('div', 'Fold', { className: 'r-button', attrs: { 'aria-disabled': 'true' } });
  const restore = installDom({ buttons: [off] });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false);
    assert.equal(off.clicks, 0, 'it clicked a control the page marked as disabled');
  } finally {
    restore();
  }
});

test('aria-disabled="false" is not mistaken for disabled', async () => {
  const live = fakeElement('div', 'Fold', { className: 'r-button', attrs: { 'aria-disabled': 'false' } });
  const restore = installDom({ buttons: [live] });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(live.clicks, 1);
  } finally {
    restore();
  }
});

test('the probe stays readable rather than dumping the whole page', async () => {
  const buttons = [];
  for (let i = 0; i < 120; i++) buttons.push(fakeElement('div', `Filler ${i}`, { className: 'r-button' }));
  // Anonymous markup that matches the selector but carries no text is noise.
  for (let i = 0; i < 50; i++) buttons.push(fakeElement('div', '', { className: 'r-button' }));
  const restore = installDom({ buttons });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false);
    assert.equal(out.scanned, 170, 'the scan count should be the honest total');
    assert.ok(out.probe.length <= 40, `the probe ran to ${out.probe.length} lines`);
    for (const p of out.probe) assert.ok(!/"" —/.test(p), 'textless elements should not fill the probe');
  } finally {
    restore();
  }
});

// ── The reveal prompt ─────────────────────────────────────────────────────

test('the Open prompt is clicked even though it is not an action button', async () => {
  const open = fakeElement('button', 'Open');
  const restore = installDom({ buttons: [open] });
  try {
    const out = await run({ action: 'OPEN', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(open.clicks, 1);
    assert.deepEqual(out.clicked, ['Open']);
  } finally {
    restore();
  }
});

// ── The sit-out prompt ────────────────────────────────────────────────────
//
// The 2026-08-16 run busted, the client benched it, and nothing in the app
// could either see the prompt or press it. Eleven minutes later the sit-out
// clock took the seat. These pin the click — and, just as hard, pin what it
// must never press instead, because the buy-in panel is rendered right beside
// it and every button on that panel spends money.

test('the sit-out prompt is clicked, apostrophe and all', async () => {
  // "I’m Back" with the curly apostrophe, exactly as the live probe logged it
  // among `div.panel.button.SimpleButton` controls.
  const back = fakeElement('div', 'I’m Back', { className: 'panel button SimpleButton' });
  const restore = installDom({ buttons: [back] });
  try {
    const out = await run({ action: 'SIT-BACK', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(back.clicks, 1);
  } finally {
    restore();
  }
});

test('sitting back in never touches the buy-in panel beside it', async () => {
  // Rejoining spends nothing; every one of these does. The whole reason the
  // click is safe to make unattended is that it cannot become a deposit.
  const back = fakeElement('div', 'I’m Back', { className: 'panel button SimpleButton' });
  const money = ['Min', '60BB', '80BB', 'Max', 'Ok', 'Auto Buy-In'].map((label) =>
    fakeElement('div', label, { className: 'panel button SimpleButton' }),
  );
  const restore = installDom({ buttons: [...money, back] });
  try {
    const out = await run({ action: 'SIT-BACK', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(back.clicks, 1);
    for (const el of money) assert.equal(el.clicks, 0, `${el.textContent} must never be clicked`);
  } finally {
    restore();
  }
});

test('with no sit-out prompt up, rejoining clicks nothing at all', async () => {
  // A "Back" that is navigation, not a rejoin. Pressing it leaves the table.
  const nav = fakeElement('div', 'Back', { className: 'r-button' });
  const restore = installDom({ buttons: [nav] });
  try {
    const out = await run({ action: 'SIT-BACK', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false);
    assert.equal(nav.clicks, 0, 'a navigation Back must never be mistaken for the rejoin prompt');
  } finally {
    restore();
  }
});

test('the sit-out prompt is exempt from the seat filter, like the reveal prompt', async () => {
  // Drawn over hero's own seat. Without the exemption it is dropped as a
  // last-action badge — the same filter that once hid the reveal prompt.
  const back = fakeElement('div', 'I’m Back', { className: 'r-button' });
  const seat = fakeSeat([back]);
  const restore = installDom({ buttons: [seat, back] });
  try {
    const out = await run({ action: 'SIT-BACK', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(back.clicks, 1);
  } finally {
    restore();
  }
});

test('the prompt is found on this client\'s own button classes', async () => {
  // The regression that made the whole loop look broken. `clickOpen` carried an
  // inlined copy of the button selector that only knew `button, .button,
  // [role="button"]`, while this client renders `.r-button` — so the extractor
  // saw the prompt, reported the cards as face down, and the click that would
  // have turned them over never landed on anything. The loop then sat waiting
  // for cards that were never going to turn over on their own.
  // Divs, not <button> tags — a tag-name match would pass these for free and
  // prove nothing about the half of the selector that broke.
  for (const className of ['r-button', 'action-button-primary', 'button']) {
    const open = fakeElement('div', 'Open', { className });
    const restore = installDom({ buttons: [open] });
    try {
      const out = await run({ action: 'OPEN', preset: null, amount: null, dryRun: false, human: FAST });
      assert.equal(out.ok, true, `${className}: ${out.message}`);
      assert.equal(open.clicks, 1, `the prompt was not clicked on a div.${className}`);
    } finally {
      restore();
    }
  }

  // And the ARIA form, which is the only thing some controls expose.
  const aria = fakeElement('div', 'Open', { role: 'button' });
  const restore = installDom({ buttons: [aria] });
  try {
    const out = await run({ action: 'OPEN', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(aria.clicks, 1);
  } finally {
    restore();
  }
});

test('the prompt is clicked even when it is not button-shaped at all', async () => {
  // The failure from the screenshot. Stake draws hero's cards and this prompt
  // in a widget of its own at the bottom of the table, and the prompt matches
  // none of the button selectors — so it sat there unclicked and every hand
  // stayed shut. Searching by text is safe for this one action and only this
  // one: revealing your own cards moves no chips.
  const open = fakeElement('div', 'Open', { className: 'card-reveal-prompt' });
  const restore = installDom({ buttons: [open] });
  try {
    const out = await run({ action: 'OPEN', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(open.clicks, 1, 'the prompt was not clicked');
  } finally {
    restore();
  }
});

test('the text fallback is never offered to a real game action', async () => {
  // "Fold to Any Bet" is a standing instruction sitting right there on this
  // client's table, and a text search that reached it would set a policy
  // instead of taking a turn. Only OPEN gets the loose search.
  const loose = fakeElement('div', 'Fold', { className: 'not-a-button' });
  const restore = installDom({ buttons: [loose] });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false, 'a fold was resolved by text search');
    assert.equal(loose.clicks, 0);
  } finally {
    restore();
  }
});

test('the text fallback climbs to something pressable', async () => {
  // The label is usually a span inside whatever carries the handler. Clicking
  // the span works on a delegating framework and silently does nothing on a
  // direct listener, so the walk up matters.
  // Neither element matches a button selector, so the button-shaped search must
  // miss and the text fallback is the only thing that can resolve this.
  const holder = fakeElement('div', 'Open', { className: 'reveal-holder', cursor: 'pointer' });
  const label = fakeElement('span', 'Open', { className: 'reveal-label', parentElement: holder });
  const restore = installDom({ buttons: [holder, label] });
  try {
    const out = await run({ action: 'OPEN', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(holder.clicks, 1, 'it clicked the label instead of the control holding the handler');
    assert.equal(label.clicks, 0);
  } finally {
    restore();
  }
});

test('the text fallback settles on the innermost label when nothing looks pressable', async () => {
  // No cursor, no button classes anywhere up the chain: clicking the element
  // that actually holds the text is the best available answer, and a delegating
  // framework handles it fine.
  const outer = fakeElement('div', 'Open', { className: 'wrap' });
  const inner = fakeElement('span', 'Open', { className: 'text', parentElement: outer });
  const restore = installDom({ buttons: [outer, inner] });
  try {
    const out = await run({ action: 'OPEN', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(inner.clicks, 1, 'it should fall back to the innermost element holding the label');
    assert.equal(outer.clicks, 0);
  } finally {
    restore();
  }
});

test('a disabled prompt is not clicked by the text fallback either', async () => {
  const off = fakeElement('div', 'Open', { className: 'card-reveal-prompt', attrs: { 'aria-disabled': 'true' } });
  const restore = installDom({ buttons: [off] });
  try {
    const out = await run({ action: 'OPEN', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false);
    assert.equal(off.clicks, 0);
  } finally {
    restore();
  }
});

test('the prompt is matched however the client words it', async () => {
  for (const label of ['Open', 'open', 'Show Cards', 'Show cards', 'Showcards', 'Reveal']) {
    const open = fakeElement('button', label);
    const restore = installDom({ buttons: [open] });
    try {
      const out = await run({ action: 'OPEN', preset: null, amount: null, dryRun: false, human: FAST });
      assert.equal(out.ok, true, `"${label}": ${out.message}`);
      assert.equal(open.clicks, 1, `"${label}" was not recognised as the reveal prompt`);
    } finally {
      restore();
    }
  }
});

test('a missing prompt reports what was on screen instead of clicking blind', async () => {
  const fold = fakeElement('button', 'Fold');
  const restore = installDom({ buttons: [fold] });
  try {
    const out = await run({ action: 'OPEN', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false);
    assert.equal(fold.clicks, 0, 'it clicked something that was not the prompt');
    assert.deepEqual(out.available, ['Fold']);
  } finally {
    restore();
  }
});

test('the prompt counts as a button on screen when it is the only one', async () => {
  // "Buttons on screen: none" with the prompt sitting right there is the single
  // most misleading thing a halt could say.
  const restore = installDom({ buttons: [fakeElement('button', 'Open')] });
  try {
    const out = await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, false);
    assert.deepEqual(out.available, ['Open']);
  } finally {
    restore();
  }
});

test('the prompt is never mistaken for an action, or an action for it', async () => {
  const open = fakeElement('button', 'Open');
  const fold = fakeElement('button', 'Fold');
  const restore = installDom({ buttons: [open, fold] });
  try {
    await run({ action: 'FOLD', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(open.clicks, 0, 'a fold clicked the reveal prompt');
    assert.equal(fold.clicks, 1);
  } finally {
    restore();
  }
});

// ── Considering the other button ──────────────────────────────────────────

test('a feint hovers the button it is not pressing and never presses it', async () => {
  const fold = fakeElement('button', 'Fold');
  const call = fakeElement('button', 'Call0.38');
  const restore = installDom({ buttons: [fold, call] });
  try {
    const out = await run({
      action: 'CALL',
      preset: null,
      amount: null,
      dryRun: false,
      human: { ...FAST, feintChance: 1 },
    });
    assert.equal(out.ok, true, out.message);
    assert.equal(call.clicks, 1, 'the real action still went in exactly once');
    assert.equal(fold.clicks, 0, 'the feint activated the button it was only considering');
    assert.ok(types(fold).includes('mousemove'), 'the cursor never visited the other button');
    // And the outcome must describe the action, not the hesitation.
    assert.deepEqual(out.clicked, ['Call']);
  } finally {
    restore();
  }
});

test('a feint with nowhere to go is simply skipped', async () => {
  const fold = fakeElement('button', 'Fold');
  const restore = installDom({ buttons: [fold] });
  try {
    const out = await run({
      action: 'FOLD',
      preset: null,
      amount: null,
      dryRun: false,
      human: { ...FAST, feintChance: 1 },
    });
    assert.equal(out.ok, true, out.message);
    assert.equal(fold.clicks, 1, 'the only button on screen is the target, not a decoy');
  } finally {
    restore();
  }
});

// ── Cursor drift ──────────────────────────────────────────────────────────

test('idle drift moves the cursor and touches nothing else', async () => {
  const fold = fakeElement('button', 'Fold');
  const restore = installDom({ buttons: [fold] });
  const moves = [];
  globalThis.document.dispatchEvent = (ev) => {
    moves.push(ev);
    return true;
  };
  try {
    const out = await Promise.resolve(
      new Function(`return ${idleSource({ moves: 8, minMs: 0, maxMs: 1, seed: 4321 })}`)(),
    );
    assert.equal(out.ok, true);
    assert.equal(out.moves, 8);
    assert.equal(moves.length, 8);
    for (const ev of moves) {
      assert.equal(ev.type, 'mousemove', 'the drift dispatched something that is not a move');
      assert.equal(ev.buttons, 0);
      assert.ok(Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY));
    }
    // It resolves no buttons, so nothing on the table can have been activated.
    assert.equal(fold.clicks, 0);
    assert.equal(types(fold).length, 0);
  } finally {
    restore();
  }
});

test('the drift is a path rather than a jump between two points', async () => {
  const restore = installDom({});
  const moves = [];
  globalThis.document.dispatchEvent = (ev) => {
    moves.push(ev);
    return true;
  };
  try {
    await Promise.resolve(new Function(`return ${idleSource({ moves: 12, minMs: 0, maxMs: 1, seed: 555 })}`)());
    const xs = moves.map((e) => e.clientX);
    assert.equal(new Set(xs).size, xs.length, 'the cursor teleported rather than travelled');
    // Eased, so the steps are not all the same length — a constant-speed line
    // is the one path a hand cannot draw.
    const gaps = xs.slice(1).map((x, i) => Math.abs(x - xs[i]));
    const spread = Math.max(...gaps) - Math.min(...gaps);
    assert.ok(spread > 1e-6, 'the drift moves at a constant speed');
  } finally {
    restore();
  }
});

test('a client offering "Call 0" instead of Check is still checked', async () => {
  const callZero = fakeElement('button', 'Call0');
  const restore = installDom({ buttons: [fakeElement('button', 'Fold'), callZero] });
  try {
    const out = await run({ action: 'CHECK', preset: null, amount: null, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(callZero.clicks, 1);
  } finally {
    restore();
  }
});

// ── The table's own minimum ───────────────────────────────────────────────
//
// A raise has a legal minimum and the engine does not always know it. On a
// straddled table the straddle becomes the bet to beat, so the smallest legal
// raise doubles, and a perfectly reasonable 3.5bb raise is refused. The client
// answers with a modal — "Typed value (0.07) must be from 0.08 to 1.53" — which
// covers the action bar and blocks it, so the hand stalls with the buttons on
// screen and nothing able to press them.

test('a raise below the table minimum is rounded up instead of being refused', async () => {
  // The screenshot, exactly: 0.01/0.02 with a 0.04 straddle, so the smallest
  // legal raise is 0.08 and hero's stack caps it at 1.53. The engine chose 0.07.
  const box = fakeElement('input', '', { value: '0.08', attrs: { min: '0.08', max: '1.53' } });
  const raise = fakeElement('button', 'Raise 0.08');
  const restore = installDom({ buttons: [raise], inputs: [box] });
  try {
    const out = await run({ action: 'RAISE', preset: null, amount: 0.07, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(box.value, '0.08', `typed ${box.value}, which the client would reject`);
    assert.equal(raise.clicks, 1, 'the raise still goes in');
    assert.ok(
      out.clicked.some((c) => /minimum/.test(c)),
      `the adjustment should be on the record: ${JSON.stringify(out.clicked)}`,
    );
  } finally {
    restore();
  }
});

test('a raise above the table maximum is capped rather than rejected', async () => {
  const box = fakeElement('input', '', { value: '0.08', attrs: { min: '0.08', max: '1.53' } });
  const raise = fakeElement('button', 'Raise');
  const restore = installDom({ buttons: [raise], inputs: [box] });
  try {
    const out = await run({ action: 'RAISE', preset: null, amount: 9.99, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(box.value, '1.53');
  } finally {
    restore();
  }
});

test('a minimum far above the chosen size stops rather than committing the difference', async () => {
  // Rounding 0.07 up to 0.08 is a rounding difference. Rounding it up to 5.00
  // is not a disagreement about legality, it is a broken read — and silently
  // putting in seventy times what the engine chose is worse than stopping.
  const box = fakeElement('input', '', { value: '5.00', attrs: { min: '5.00', max: '90' } });
  const raise = fakeElement('button', 'Raise');
  const restore = installDom({ buttons: [raise], inputs: [box] });
  try {
    const out = await run({ action: 'RAISE', preset: null, amount: 0.07, dryRun: false, human: FAST });
    assert.equal(out.ok, false, 'this must not be typed');
    assert.match(out.message, /minimum/i);
    assert.equal(raise.clicks, 0, 'nothing may be confirmed');
  } finally {
    restore();
  }
});

test('with no min on the box the pre-filled amount is the minimum', async () => {
  // This client pre-fills the box with the smallest legal raise, so even a
  // client that ships no `min` attribute still states its minimum.
  const box = fakeElement('input', '', { value: '0.08' });
  const raise = fakeElement('button', 'Raise');
  const restore = installDom({ buttons: [raise], inputs: [box] });
  try {
    const out = await run({ action: 'RAISE', preset: null, amount: 0.07, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(box.value, '0.08');
  } finally {
    restore();
  }
});

test('a legal amount is left exactly alone', async () => {
  const box = fakeElement('input', '', { value: '0.08', attrs: { min: '0.08', max: '1.53' } });
  const raise = fakeElement('button', 'Raise');
  const restore = installDom({ buttons: [raise], inputs: [box] });
  try {
    const out = await run({ action: 'RAISE', preset: null, amount: 0.5, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.equal(box.value, '0.5');
    assert.deepEqual(out.clicked, ['type 0.5', 'Raise']);
  } finally {
    restore();
  }
});

// ── The preset fallback ───────────────────────────────────────────────────
//
// "Could not find an enabled Max button" ended three of the 2026-08-15 fleet's
// sessions with Max sitting in the preset row the whole time: the client greys
// that row in states the read layer has no name for, and a preset that would
// not press used to be fatal. It falls back to the amount box now.

test('a preset that reads as disabled falls back to typing the amount', async () => {
  const preset = fakeElement('button', 'Max', { disabled: true });
  const raise = fakeElement('button', 'Raise0.76');
  const box = fakeElement('input', '', { value: '1.00' });
  const restore = installDom({ buttons: [fakeElement('button', 'Fold'), preset, raise], inputs: [box] });
  try {
    const out = await run({ action: 'ALL-IN', preset: 'Max', amount: 98.5, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.deepEqual(out.clicked, ['type 98.5', 'Raise']);
    assert.equal(preset.clicks, 0, 'the disabled preset must never be pressed');
    assert.equal(box.value, '98.5', 'the fallback has to reach the same size');
    assert.equal(raise.clicks, 1);
  } finally {
    restore();
  }
});

test('a preset that presses is still preferred to the amount box', async () => {
  const preset = fakeElement('button', 'Max');
  const raise = fakeElement('button', 'Raise0.76');
  const box = fakeElement('input', '', { value: '1.00' });
  const restore = installDom({ buttons: [fakeElement('button', 'Fold'), preset, raise], inputs: [box] });
  try {
    const out = await run({ action: 'ALL-IN', preset: 'Max', amount: 98.5, dryRun: false, human: FAST });
    assert.equal(out.ok, true, out.message);
    assert.deepEqual(out.clicked, ['Max', 'Raise'], 'the preset is the first choice, not the fallback');
    assert.equal(preset.clicks, 1);
    assert.equal(box.value, '1.00', 'the box must be left alone when the preset works');
  } finally {
    restore();
  }
});

test('a disabled preset with no amount box still fails rather than guessing', async () => {
  const preset = fakeElement('button', 'Max', { disabled: true });
  const raise = fakeElement('button', 'Raise0.76');
  const restore = installDom({ buttons: [fakeElement('button', 'Fold'), preset, raise] });
  try {
    const out = await run({ action: 'ALL-IN', preset: 'Max', amount: 98.5, dryRun: false, human: FAST });
    assert.equal(out.ok, false, 'nothing to type into and nothing to press is still a failure');
    assert.equal(preset.clicks, 0);
    assert.equal(raise.clicks, 0, 'half a raise is worse than none');
  } finally {
    restore();
  }
});
