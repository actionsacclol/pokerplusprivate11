var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// shared/poker/cards.ts
var RANKS = "23456789TJQKA";
var SUITS = "cdhs";
var SUIT_GLYPHS = ["\u2663", "\u2666", "\u2665", "\u2660"];
function makeCard(rank, suit) {
  return rank * 4 + suit;
}
function parseCard(text) {
  if (!text) return -1;
  const cleaned = text.trim().replace(/10/g, "T");
  if (cleaned.length < 2) return -1;
  const rank = RANKS.indexOf(cleaned[0].toUpperCase());
  if (rank < 0) return -1;
  const suitChar = cleaned[1];
  let suit = SUITS.indexOf(suitChar.toLowerCase());
  if (suit < 0) suit = SUIT_GLYPHS.indexOf(suitChar);
  if (suit < 0) return -1;
  return makeCard(rank, suit);
}
function parseCards(text) {
  if (!text) return [];
  const out = [];
  const re = /(10|[AKQJTakqjt2-9])\s*([cdhsCDHS♣♦♥♠])/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const c = parseCard(`${m[1]}${m[2]}`);
    if (c >= 0) out.push(c);
  }
  return out;
}

// shared/poker/ranges.ts
function rankIndex(ch) {
  return RANKS.indexOf(ch.toUpperCase() === "1" ? "T" : ch.toUpperCase());
}
function cls(hi, lo, suited) {
  if (hi === lo) return `${RANKS[hi]}${RANKS[hi]}`;
  const a = Math.max(hi, lo);
  const b = Math.min(hi, lo);
  return `${RANKS[a]}${RANKS[b]}${suited ? "s" : "o"}`;
}
function addToken(weights, token) {
  const trimmed = token.trim();
  if (!trimmed) return;
  let body = trimmed;
  let weight = 1;
  const colon = trimmed.indexOf(":");
  if (colon > 0) {
    body = trimmed.slice(0, colon).trim();
    const w = Number(trimmed.slice(colon + 1));
    if (Number.isFinite(w)) weight = Math.max(0, Math.min(1, w));
  }
  const lower = body.toLowerCase();
  if (lower === "random" || lower === "any2" || lower === "100%") {
    for (let hi2 = 12; hi2 >= 0; hi2--) {
      for (let lo2 = hi2; lo2 >= 0; lo2--) {
        if (hi2 === lo2) weights.set(cls(hi2, lo2, false), weight);
        else {
          weights.set(cls(hi2, lo2, true), weight);
          weights.set(cls(hi2, lo2, false), weight);
        }
      }
    }
    return;
  }
  const set = (c) => {
    const prev = weights.get(c) ?? 0;
    if (weight > prev) weights.set(c, weight);
  };
  const dash = body.indexOf("-");
  if (dash > 0) {
    const left = body.slice(0, dash).trim();
    const right = body.slice(dash + 1).trim();
    const lHi = rankIndex(left[0]);
    const lLo = rankIndex(left[1]);
    const rHi = rankIndex(right[0]);
    const rLo = rankIndex(right[1]);
    if (lHi < 0 || lLo < 0 || rHi < 0 || rLo < 0) return;
    const suited = left[2]?.toLowerCase() === "s";
    if (lHi === lLo && rHi === rLo) {
      const from = Math.min(lHi, rHi);
      const to = Math.max(lHi, rHi);
      for (let r = from; r <= to; r++) set(cls(r, r, false));
      return;
    }
    if (lHi === rHi) {
      const from = Math.min(lLo, rLo);
      const to = Math.max(lLo, rLo);
      for (let r = from; r <= to; r++) {
        if (r !== lHi) set(cls(lHi, r, suited));
      }
    }
    return;
  }
  const plus = body.endsWith("+");
  const core = plus ? body.slice(0, -1) : body;
  const hi = rankIndex(core[0]);
  const lo = rankIndex(core[1]);
  if (hi < 0 || lo < 0) return;
  if (hi === lo) {
    if (plus) for (let r = hi; r <= 12; r++) set(cls(r, r, false));
    else set(cls(hi, hi, false));
    return;
  }
  const suitFlag = core[2]?.toLowerCase();
  const high = Math.max(hi, lo);
  const low = Math.min(hi, lo);
  const variants = suitFlag === "s" ? [true] : suitFlag === "o" ? [false] : [true, false];
  if (plus) {
    for (let r = low; r < high; r++) for (const s of variants) set(cls(high, r, s));
  } else {
    for (const s of variants) set(cls(high, low, s));
  }
}
function parseRange(notation, label = "") {
  const weights = /* @__PURE__ */ new Map();
  for (const token of notation.split(",")) addToken(weights, token);
  return { weights, label: label || notation };
}

// shared/poker/evaluator.ts
var rankCount = new Uint8Array(13);
var suitCount = new Uint8Array(4);
var suitRanks = new Int32Array(4);

// shared/poker/texture.ts
var STRAIGHT_WINDOWS = (() => {
  const windows = [[12, 0, 1, 2, 3]];
  for (let lo = 0; lo <= 8; lo++) windows.push([lo, lo + 1, lo + 2, lo + 3, lo + 4]);
  return windows;
})();

// shared/poker/decision.ts
function streetOf(board) {
  if (board.length >= 5) return "river";
  if (board.length === 4) return "turn";
  if (board.length >= 3) return "flop";
  return "preflop";
}
var PREFLOP_COMMIT_RANGE = parseRange("AA,KK,QQ,JJ,AKs,AKo", "preflop stack-off value");
var JAM_PREMIUM = parseRange("AA,KK,QQ,AKs,AKo", "4-bet-jam value");

// shared/poker/sizing.ts
function parsePresetLabel(label) {
  const s = label.trim();
  if (!s) return null;
  if (/^(max|all[\s-]?in|shove|jam)$/i.test(s)) return { label, allIn: true };
  if (/^pot$/i.test(s)) return { label, potFraction: 1 };
  const fraction = /^([0-9]+)\s*\/\s*([0-9]+)(\s*pot)?$/i.exec(s);
  if (fraction) {
    const denominator = Number(fraction[2]);
    if (denominator > 0) {
      const value = Number(fraction[1]) / denominator;
      if (value > 0 && value <= 10) return { label, potFraction: value };
    }
  }
  const percent = /^([0-9]+(?:\.[0-9]+)?)\s*%(\s*pot)?$/i.exec(s);
  if (percent) {
    const value = Number(percent[1]) / 100;
    if (value > 0) return { label, potFraction: value };
  }
  const blinds = /^([0-9]+(?:\.[0-9]+)?)\s*(bb|x)$/i.exec(s);
  if (blinds) {
    const value = Number(blinds[1]);
    if (value > 0) return { label, bb: value };
  }
  return null;
}
function presetsFromLabels(labels) {
  const out = [];
  for (const label of labels) {
    const parsed = parsePresetLabel(label);
    if (parsed) out.push(parsed);
  }
  return out.length ? out : null;
}

// shared/mcp/units.ts
function r2(n) {
  return Math.round(n * 100) / 100;
}
var ACTION_LABEL = /^\s*(fold|check|call|raise|bet|all[\s-]?in)\s*[$€£]?\s*([0-9](?:[0-9.,]*[0-9])?)?\s*$/i;
function actionView(label, chipsPerBB, heroBetBB) {
  const m = ACTION_LABEL.exec(label);
  if (!m) return null;
  const verb = m[1].toLowerCase().replace(/[\s-]/g, "");
  const action = verb === "allin" ? "ALL-IN" : verb.toUpperCase();
  const chips = m[2] ? parseFloat(m[2].replace(/,/g, "")) : NaN;
  const amountBB = Number.isFinite(chips) && chips > 0 && chipsPerBB > 0 ? r2(chips / chipsPerBB) : null;
  const out = { action, amountBB };
  if (typeof heroBetBB === "number" && amountBB !== null && (action === "CALL" || action === "ALL-IN")) {
    out.additionalBB = amountBB;
    out.toBB = r2(heroBetBB + amountBB);
  }
  return out;
}

// shared/mcp/live.ts
function r22(n) {
  return Math.round(n * 100) / 100;
}
function spotKey(t) {
  const hero = t.seats[t.heroIndex];
  return [t.tableId ?? "", (hero?.cards ?? []).join(""), t.board.join(""), r22(t.toCallBB), r22(t.potBB), r22(t.heroStackBB)].join("|");
}
function heroCardsKnown(t) {
  const hero = t.seats[t.heroIndex];
  return !!hero && (hero.cards?.length ?? 0) === 2 && !t.cardsFaceDown;
}
function needsOpen(t) {
  if (t.openButton !== null) return true;
  if (t.turn === "no-hand") return false;
  if (t.cardsFaceDown) return true;
  const hero = t.seats.find((s) => s.hero);
  if (!hero || hero.empty || hero.folded) return false;
  return (hero.cards?.length ?? 0) < 2;
}
function shouldSitBack(t) {
  return t.sittingOut && !t.sitOutRequested && t.heroStackReadable && t.heroStackBB > 0;
}
function isRoutine(t, advice, rules) {
  if (!advice) return false;
  if (advice.action === "ALL-IN") return false;
  const hero = t.seats[t.heroIndex];
  const stack = hero?.stackBB ?? t.heroStackBB;
  if (stack > 0 && (advice.action === "CALL" ? t.toCallBB : advice.sizeBB) >= stack * 0.9) return false;
  const preflop = t.board.length === 0;
  if (preflop && advice.action === "FOLD" && (hero?.betBB ?? 0) <= 1) return true;
  return rules.askMinPotBB > 0 && t.potBB < rules.askMinPotBB;
}
function effectiveStack(t) {
  const hero = t.seats[t.heroIndex];
  if (!hero) return t.heroStackBB;
  const villains = t.seats.filter((x) => x.dealtIn && !x.hero && !x.folded).map((x) => x.stackBB).filter((x) => x > 0);
  return villains.length ? Math.min(hero.stackBB, Math.max(...villains)) : hero.stackBB;
}
function packetView(t, p, now, previous) {
  const hero = t.seats[t.heroIndex];
  const live = t.seats.filter((x) => !x.empty && x.dealtIn && !x.hero && !x.folded);
  const advice = p.advice;
  const atDeadline = p.deadlineAt === null ? "nothing is armed: the client's own clock decides" : p.engine ? `the engine plays ${p.engine.action}${p.engine.sizeBB ? ` ${r22(p.engine.sizeBB)}` : ""}` : "nothing";
  return {
    status: "your-turn",
    decisionId: p.id,
    secondsLeft: p.deadlineAt === null ? null : Math.max(0, Math.round((p.deadlineAt - now) / 100) / 10),
    atDeadline,
    street: streetOf(parseCards(t.board.join(" "))),
    heroCards: hero?.cards ?? [],
    board: t.board,
    position: t.heroPosition,
    potBB: r22(t.potBB),
    toCallBB: r22(t.toCallBB),
    heroStackBB: r22(t.heroStackBB),
    effectiveStackBB: r22(effectiveStack(t)),
    opponents: live.map((x) => ({
      name: x.name,
      position: x.position,
      stackBB: r22(x.stackBB),
      betBB: r22(x.betBB),
      ...x.lastAction ? { last: x.lastAction } : {}
    })),
    foldedCount: t.seats.filter((x) => !x.empty && x.dealtIn && !x.hero && x.folded).length,
    actions: t.buttons.map((b) => actionView(b, t.chipsPerBB)).filter((x) => x !== null),
    presets: (presetsFromLabels(t.presets) ?? []).map((x) => x.label),
    canTypeSize: t.hasBetInput,
    ...t.bigBlind > 0 && !t.blindsCarried ? {} : { stakeVerified: false },
    engine: advice ? {
      action: advice.action,
      sizeBB: r22(advice.sizeBB),
      equity: r22(advice.equity),
      requiredEquity: r22(advice.requiredEquity),
      ev: r22(advice.ev),
      hand: advice.handLabel,
      why: advice.reasons.slice(0, 3)
    } : null,
    ...previous ? { previous } : {}
  };
}
var Deadline = class {
  constructor(timers, onFire) {
    this.timers = timers;
    this.onFire = onFire;
    __publicField(this, "current", null);
    __publicField(this, "seq", 0);
    __publicField(this, "handle", null);
  }
  /** Hand out a new spot. `deadlineMs` null leaves it to the client's clock. */
  issue(key, advice, deadlineMs) {
    this.disarm();
    const armed = deadlineMs !== null && advice !== null;
    const spot = {
      id: ++this.seq,
      key,
      issuedAt: this.timers.now(),
      deadlineAt: armed ? this.timers.now() + deadlineMs : null,
      engine: advice ? { action: advice.action, sizeBB: advice.sizeBB } : null,
      advice,
      state: "open",
      outcome: null,
      reported: false
    };
    this.current = spot;
    if (armed) this.arm(spot, deadlineMs);
    return spot;
  }
  /** The spot for this key if it is still waiting on the AI. */
  openFor(key) {
    const s = this.current;
    return s && s.key === key && s.state === "open" ? s : null;
  }
  /** This key has been handed out already and is no longer open: keep waiting for the next. */
  settled(key) {
    const s = this.current;
    return !!s && s.key === key && s.state !== "open";
  }
  /** The AI is about to press. Returns the spot it took, or null if there was none to take. */
  claim() {
    const s = this.current;
    if (!s || s.state !== "open") return null;
    s.state = "acted";
    this.disarm();
    return s;
  }
  /** The AI's press did not happen: give the spot back, deadline and all. */
  release(s) {
    if (this.current !== s || s.state !== "acted") return;
    s.state = "open";
    if (s.deadlineAt !== null && s.engine) this.arm(s, Math.max(300, s.deadlineAt - this.timers.now()));
  }
  /** What the deadline did to the last spot, once: the AI needs to hear it was too slow. */
  takePrevious() {
    const s = this.current;
    if (!s || s.state !== "fallback" || !s.outcome || s.reported) return null;
    s.reported = true;
    return `decision ${s.id}: ${s.outcome}`;
  }
  /** Forget everything: the connection is going away. */
  reset() {
    this.disarm();
    this.current = null;
  }
  arm(s, ms) {
    this.disarm();
    this.handle = this.timers.set(() => {
      this.handle = null;
      if (this.current !== s || s.state !== "open") return;
      s.state = "fallback";
      this.onFire(s);
    }, ms);
  }
  disarm() {
    if (this.handle !== null) this.timers.clear(this.handle);
    this.handle = null;
  }
};
export {
  Deadline,
  effectiveStack,
  heroCardsKnown,
  isRoutine,
  needsOpen,
  packetView,
  shouldSitBack,
  spotKey
};
