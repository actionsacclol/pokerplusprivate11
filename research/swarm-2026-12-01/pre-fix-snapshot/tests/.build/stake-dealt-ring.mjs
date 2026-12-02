var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// shared/stake/dealtRing.ts
var DealtRingLock = class {
  constructor() {
    __publicField(this, "epoch", "");
    __publicField(this, "seats", /* @__PURE__ */ new Map());
  }
  /**
   * The seats in the hand identified by `epoch`, in the order `ring` gives
   * them. A new epoch starts the set afresh; within an epoch a seat seen dealt
   * in stays in until it empties or its occupant changes.
   */
  resolve(epoch, ring, seats) {
    if (epoch !== this.epoch) {
      this.epoch = epoch;
      this.seats.clear();
    }
    for (const s of seats) {
      if (s.empty) {
        this.seats.delete(s.index);
        continue;
      }
      const held = this.seats.get(s.index);
      if (held !== void 0 && held !== s.name) this.seats.delete(s.index);
      if (s.dealtNow) this.seats.set(s.index, s.name);
    }
    return ring.filter((i) => this.seats.has(i));
  }
  /** Forget the hand — a table change, or a session starting. */
  reset() {
    this.epoch = "";
    this.seats.clear();
  }
};
var HandEpoch = class {
  constructor() {
    __publicField(this, "tableId", null);
    __publicField(this, "anyCards", false);
    __publicField(this, "boardLen", 0);
    __publicField(this, "n", 0);
  }
  /** Advance if this pass begins a new hand; returns the epoch key. */
  observe(tableId, anyCards, boardLen) {
    const newTable = tableId !== this.tableId;
    const dealt = anyCards && (!this.anyCards || boardLen < this.boardLen);
    if (newTable || dealt) this.n++;
    this.tableId = tableId;
    this.anyCards = anyCards;
    this.boardLen = boardLen;
    return `${tableId ?? ""}#${this.n}`;
  }
  reset() {
    this.tableId = null;
    this.anyCards = false;
    this.boardLen = 0;
    this.n = 0;
  }
};
export {
  DealtRingLock,
  HandEpoch
};
