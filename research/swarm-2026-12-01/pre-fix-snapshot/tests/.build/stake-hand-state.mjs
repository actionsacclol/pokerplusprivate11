var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// shared/stake/handState.ts
var PLACEHOLDER_NAME_RE = /^\s*(player|seat|игрок)\s*#?\s*\d{1,2}\s*$/i;
var RESERVED_NAME_RE = /\breserved\b/i;
function nameReadable(name) {
  return !!name && !!name.trim() && !PLACEHOLDER_NAME_RE.test(name) && !RESERVED_NAME_RE.test(name);
}
function isReservedName(name) {
  return !!name && RESERVED_NAME_RE.test(name);
}
var HERO_HOLD_MS = 15e3;
var HandMemory = class {
  constructor() {
    __publicField(this, "epoch", "");
    __publicField(this, "n", 0);
    __publicField(this, "lastHeroCards", "");
    __publicField(this, "dealer", null);
    __publicField(this, "frozen", null);
    __publicField(this, "folded", /* @__PURE__ */ new Map());
    __publicField(this, "hero", null);
  }
  /** The current hand's number (counts up from 1 for the life of the process). */
  get handNumber() {
    return this.n;
  }
  /**
   * Advance to a new hand when the reader's epoch moved, or when this pass
   * carries evidence the epoch missed: hero's two known cards changed, or a
   * seat that folded in this hand is holding cards again (no seat gets cards
   * back mid-hand). The epoch alone misses a hand dealt straight over a
   * preflop fold-around, where there is no empty pass and no board to shrink.
   */
  observe(epoch, heroCards, seats) {
    const hc = heroCards.length === 2 ? [...heroCards].sort().join("") : "";
    const cardsChanged = hc !== "" && this.lastHeroCards !== "" && hc !== this.lastHeroCards;
    const back = seats.filter((s) => this.folded.has(s.index) && s.holding && !s.foldedNow && this.folded.get(s.index) === s.name).length;
    const foldedBack = back >= 2;
    if (epoch !== this.epoch || cardsChanged || foldedBack || this.n === 0) {
      this.n++;
      this.dealer = null;
      this.frozen = null;
      this.folded.clear();
    }
    if (hc) this.lastHeroCards = hc;
    this.epoch = epoch;
    return `${epoch}/${this.n}`;
  }
  /** The button for this hand: the first one found is kept. */
  dealerSeat(found, source) {
    if (this.dealer) return { seat: this.dealer.seat, source: this.dealer.source === "markup" ? "markup" : "held" };
    if (found >= 0) this.dealer = { seat: found, source };
    return { seat: found, source: found >= 0 ? source : null };
  }
  /**
   * Positions for this hand. Recomputed while the deal settles; frozen the
   * first time `freeze` is true (hero's first turn, or the flop), and then
   * returned unchanged for every seat that was in the frozen map.
   */
  positions(live, freeze) {
    if (this.frozen) return this.frozen;
    if (freeze && live.size >= 2) this.frozen = new Map(live);
    return live;
  }
  get positionsFrozen() {
    return this.frozen !== null;
  }
  /**
   * Folded for the hand: this pass's evidence, or a fold seen earlier in the
   * same hand by the same occupant who holds no cards now.
   */
  foldedFor(s) {
    if (s.empty) {
      this.folded.delete(s.index);
      return false;
    }
    if (s.foldedNow) {
      this.folded.set(s.index, s.name);
      return true;
    }
    const held = this.folded.get(s.index);
    if (held === void 0) return false;
    if (held !== s.name || s.holding) {
      this.folded.delete(s.index);
      return false;
    }
    return true;
  }
  /**
   * Hero's seat. By name when the name reads; otherwise the seat hero was
   * last found on, at the same table, for up to HERO_HOLD_MS, and only while
   * that seat's name is unreadable (blank or a "Player N" placeholder) and no
   * other seat carries hero's name.
   */
  resolveHero(byName, tableId, seats, now) {
    if (byName >= 0) {
      this.hero = { index: byName, tableId, at: now, name: seats[byName]?.name ?? "" };
      return { index: byName, identifiedBy: "username" };
    }
    const h = this.hero;
    if (!h || h.tableId !== tableId || now - h.at > HERO_HOLD_MS) return { index: -1, identifiedBy: null };
    const seat = seats[h.index];
    if (!seat || seat.empty || nameReadable(seat.name)) return { index: -1, identifiedBy: null };
    return { index: h.index, identifiedBy: "held" };
  }
  reset() {
    this.epoch = "";
    this.lastHeroCards = "";
    this.dealer = null;
    this.frozen = null;
    this.folded.clear();
    this.hero = null;
  }
};
function splitBoards(rows) {
  const usable = rows.filter((r) => r.length > 0 && r.length <= 5);
  if (usable.length >= 2) {
    const first = usable[0];
    const boards = usable.map((r) => r.length < first.length ? [...first.slice(0, first.length - r.length), ...r] : r);
    return { board: boards[0], boards, runItTwice: true };
  }
  if (usable.length === 1) return { board: usable[0], boards: [usable[0]], runItTwice: false };
  const flat = rows.flat();
  if (flat.length <= 5) return { board: flat, boards: flat.length ? [flat] : [], runItTwice: false };
  const seen = /* @__PURE__ */ new Set();
  const run1 = [];
  for (const c of flat) {
    if (seen.has(c)) continue;
    seen.add(c);
    if (run1.length < 5) run1.push(c);
  }
  return { board: run1, boards: [run1], runItTwice: true };
}
function duplicateCards(...groups) {
  const seen = /* @__PURE__ */ new Set();
  const dup = /* @__PURE__ */ new Set();
  for (const g of groups) for (const c of g) (seen.has(c) ? dup : seen).add(c);
  return [...dup];
}
function seatStatus(s) {
  if (s.empty) return "empty";
  if (isReservedName(s.name)) return "reserved";
  if (s.handLive && !s.dealtIn) return "waiting";
  if (s.folded) return "folded";
  if (s.dealtIn && s.stackReadable && s.stackBB <= 1e-3) return "all_in";
  return "active";
}
function stableHash(v) {
  const text = JSON.stringify(v);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
export {
  HERO_HOLD_MS,
  HandMemory,
  PLACEHOLDER_NAME_RE,
  RESERVED_NAME_RE,
  duplicateCards,
  isReservedName,
  nameReadable,
  seatStatus,
  splitBoards,
  stableHash
};
