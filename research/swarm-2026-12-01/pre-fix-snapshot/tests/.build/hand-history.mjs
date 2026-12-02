var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// shared/handHistory.ts
var EPS = 0.01;
var FUND_MIN_BB = 2;
function streetOf(board) {
  if (board.length >= 5) return "river";
  if (board.length === 4) return "turn";
  if (board.length >= 3) return "flop";
  return "preflop";
}
function badgeKind(text) {
  if (!text) return null;
  const t = text.toLowerCase();
  if (/all.?in/.test(t)) return "ALL-IN";
  if (/fold/.test(t)) return "FOLD";
  if (/check/.test(t)) return "CHECK";
  if (/call/.test(t)) return "CALL";
  if (/raise/.test(t)) return "RAISE";
  if (/bet/.test(t)) return "BET";
  return null;
}
var HandHistoryBuilder = class {
  constructor() {
    __publicField(this, "handNo", 0);
    __publicField(this, "inHand", false);
    __publicField(this, "street", "preflop");
    __publicField(this, "board", []);
    __publicField(this, "maxBet", 0);
    __publicField(this, "potMax", 0);
    __publicField(this, "lastPot", 0);
    __publicField(this, "seats", /* @__PURE__ */ new Map());
    __publicField(this, "lastActor", null);
    /** When the previous action in the hand (or the deal) was observed. See `sinceLastMs`. */
    __publicField(this, "lastActAt", null);
    __publicField(this, "button", null);
    /** The big blind's seat, so preflop action order can start after it. */
    __publicField(this, "bbSeat", null);
    __publicField(this, "endPending", false);
    /** Seats that bet or raised on the current street, in order. */
    __publicField(this, "streetAggr", []);
    /** Raises before the flop this hand, hero's included: 1 an open, 2 a 3-bet. */
    __publicField(this, "preflopRaiseCount", 0);
  }
  /** Forget everything — call when a session starts or the table changes. */
  reset() {
    this.handNo = 0;
    this.inHand = false;
    this.seats.clear();
    this.endPending = false;
    this.streetAggr = [];
    this.preflopRaiseCount = 0;
  }
  get hand() {
    return this.handNo;
  }
  // ── What the table knows that the hero's own read does not ────────────
  //
  // The decision loop reads hero's vantage: a price to call, chips in front.
  // The builder has been watching every seat, so it can answer the questions
  // that vantage cannot — how many raises this pot has seen, whether the
  // opponent has acted yet, what everybody started with.
  /** Raises before the flop so far this hand, hero's included. 0 between hands. */
  preflopRaises() {
    return this.inHand ? this.preflopRaiseCount : 0;
  }
  /** Bets and raises on the current street by seats other than `excludeSeat`. */
  streetAggressiveActs(excludeSeat = null) {
    if (!this.inHand) return 0;
    return this.streetAggr.filter((s) => s !== excludeSeat).length;
  }
  /** Whether the seat has been seen acting on the current street. */
  seatActed(seat) {
    return this.inHand ? this.seats.get(seat)?.acted ?? false : false;
  }
  /** Every seat's stack at the deal, blinds included, for the hand in progress. */
  startStacks() {
    const out = /* @__PURE__ */ new Map();
    if (!this.inHand && !this.endPending) return out;
    for (const [seat, st] of this.seats) out.set(seat, st.startStackBB);
    return out;
  }
  /** Close any open hand at the session's end, using the last stacks seen. */
  flush(at) {
    if (!this.inHand) return [];
    return [this.close(at, "flush")];
  }
  /** Feed one table read; returns the events it implies, in order. */
  feed(t) {
    const out = [];
    const live = t.turn !== "no-hand";
    const dealt = t.seats.filter((s) => !s.empty && s.dealtIn);
    if (!this.inHand) {
      if (this.endPending && t.potBB <= EPS) {
        this.noteStacks(t);
        out.push(this.close(t.at, "award"));
      } else if (this.endPending) {
        this.noteStacks(t);
      }
      if (live && dealt.length >= 2) out.push(...this.open(t, dealt));
      return out;
    }
    if (!live) {
      this.inHand = false;
      this.endPending = true;
      this.noteStacks(t);
      if (t.potBB <= EPS) out.push(this.close(t.at, "award"));
      return out;
    }
    const boardReset = t.board.length < this.board.length;
    const streetNow = streetOf(t.board);
    if (boardReset) {
      out.push(this.close(t.at, "next-hand"));
      out.push(...this.open(t, dealt));
      return out;
    }
    if (streetNow !== this.street) {
      const closedByOrder = /* @__PURE__ */ new Set();
      for (const [seat, st] of this.seatsInOrder()) {
        if (st.folded || st.allIn || st.acted) continue;
        if (st.streetBet >= this.maxBet - EPS) {
          out.push(this.check(seat, st, t.at, this.lastPot, "order"));
          closedByOrder.add(seat);
        }
      }
      this.street = streetNow;
      this.board = [...t.board];
      this.maxBet = 0;
      this.lastActor = null;
      this.streetAggr = [];
      for (const s of this.seats.values()) {
        s.streetBet = 0;
        s.acted = false;
        s.activeSince = null;
      }
      for (const s of t.seats) {
        const st = this.seats.get(s.index);
        if (st && closedByOrder.has(s.index)) st.badge = s.lastAction;
      }
    }
    if (t.potBB > this.potMax) this.potMax = t.potBB;
    const order = [...t.seats].sort((a, b) => a.index - b.index);
    const start = this.lastActor === null ? 0 : order.findIndex((s) => s.index > this.lastActor);
    const rotated = start <= 0 ? order : [...order.slice(start), ...order.slice(0, start)];
    const foldedNow = /* @__PURE__ */ new Set();
    for (const s of t.seats) {
      const st = this.seats.get(s.index);
      if (st && !st.folded && s.folded && !s.empty) foldedNow.add(s.index);
    }
    for (const s of rotated) {
      const st = this.seats.get(s.index);
      if (!st || s.empty) continue;
      st.present = true;
      if (s.stackBB > 0 || s.betBB > 0) {
        st.lastStack = s.stackBB;
        if (st.minStack === null || s.stackBB < st.minStack) st.minStack = s.stackBB;
        if (st.prevBehind !== null) {
          const rise = s.stackBB - st.prevBehind;
          if (rise > FUND_MIN_BB && Math.max(0, this.lastPot - t.potBB) < rise - FUND_MIN_BB) {
            st.fundedBB = round2(st.fundedBB + rise);
          }
        }
        st.prevBehind = s.stackBB;
      }
      if (!s.hero && !st.cardsShown && s.cards.length === 2) {
        st.cardsShown = true;
        out.push({ kind: "cards", hand: this.handNo, at: t.at, seat: s.index, name: s.name, cards: [...s.cards] });
      }
      if (st.folded) continue;
      const wasActive = st.activeSince !== null;
      const think = () => st.activeSince !== null ? Math.max(0, t.at - st.activeSince) : null;
      const potBefore = this.lastPot;
      const readable = s.betSource !== null || s.betBB > 0;
      const bet = readable ? s.betBB : st.streetBet;
      if (bet > st.streetBet + EPS) {
        const amount = bet - st.streetBet;
        if (st.allIn) {
          st.streetBet = bet;
          continue;
        }
        const matched = st.streetBet >= this.maxBet - EPS;
        const live2 = [...this.seats.entries()].filter(([seat, x]) => !x.folded && !foldedNow.has(seat)).map(([, x]) => x);
        const bettingClosed = live2.every((x) => x.allIn || x.acted && x.streetBet >= this.maxBet - EPS);
        const potGrew = t.potBB >= potBefore + amount * 0.5;
        const award = live2.length <= 1 || matched && bettingClosed || matched && !s.active && !potGrew && potBefore >= 2 && amount >= potBefore * 0.85;
        if (award) {
          st.streetBet = bet;
          continue;
        }
        const allIn = s.stackBB <= EPS;
        let action;
        if (this.street === "preflop" && this.maxBet <= EPS && bet <= (t.bigBlind ?? 1) + EPS && amount <= (t.bigBlind ?? 1) + EPS && !wasActive) {
          action = "POST";
        } else if (bet > this.maxBet + EPS) action = this.maxBet <= EPS && this.street !== "preflop" ? "BET" : "RAISE";
        else action = "CALL";
        const aggressive = action !== "POST" && bet > this.maxBet + EPS;
        if (allIn && action !== "POST") action = "ALL-IN";
        if (aggressive) {
          this.streetAggr.push(s.index);
          if (this.street === "preflop") this.preflopRaiseCount++;
        }
        const sinceChips = this.sinceLast(t.at);
        if (action !== "POST") out.push(...this.passedOver(s.index, t.at, potBefore));
        out.push({
          kind: "act",
          hand: this.handNo,
          at: t.at,
          street: this.street,
          seat: s.index,
          name: s.name,
          action,
          amountBB: round2(amount),
          toBB: round2(bet),
          potBB: round2(potBefore),
          thinkMs: action === "POST" ? null : think(),
          sinceLastMs: action === "POST" ? null : sinceChips,
          via: "chips"
        });
        this.lastActAt = t.at;
        st.streetBet = bet;
        if (bet > this.maxBet) this.maxBet = bet;
        st.activeSince = null;
        st.badge = s.lastAction;
        if (allIn) st.allIn = true;
        if (action !== "POST") {
          st.acted = true;
          this.lastActor = s.index;
        }
        continue;
      }
      if (s.folded && !st.folded) {
        st.folded = true;
        const others = [...this.seats.entries()].filter(([seat, x]) => seat !== s.index && !x.folded && !foldedNow.has(seat)).map(([, x]) => x);
        const bettingClosed = this.street === "river" && st.acted && st.streetBet >= this.maxBet - EPS && others.every((x) => x.allIn || x.acted && x.streetBet >= this.maxBet - EPS);
        if (st.allIn || st.cardsShown || bettingClosed) {
          st.badge = s.lastAction;
          st.activeSince = null;
          continue;
        }
        const sinceFold = this.sinceLast(t.at);
        out.push(...this.passedOver(s.index, t.at, potBefore));
        out.push({
          kind: "act",
          hand: this.handNo,
          at: t.at,
          street: this.street,
          seat: s.index,
          name: s.name,
          action: "FOLD",
          amountBB: 0,
          toBB: round2(st.streetBet),
          potBB: round2(potBefore),
          thinkMs: think(),
          sinceLastMs: sinceFold,
          via: "fold"
        });
        this.lastActAt = t.at;
        st.acted = true;
        st.activeSince = null;
        st.badge = s.lastAction;
        this.lastActor = s.index;
        continue;
      }
      const badgeNow = s.lastAction;
      if (badgeNow && badgeNow !== st.badge) {
        const k = badgeKind(badgeNow);
        st.badge = badgeNow;
        if (k === "CHECK" && bet <= this.maxBet + EPS && !st.acted) {
          out.push(...this.passedOver(s.index, t.at, potBefore));
          out.push(this.check(s.index, st, t.at, potBefore, "badge", think(), badgeNow, this.sinceLast(t.at)));
          this.lastActAt = t.at;
          continue;
        }
      }
      if (wasActive && !s.active && st.streetBet >= this.maxBet - EPS && !st.acted) {
        const sinceCheck = this.sinceLast(t.at);
        out.push(...this.passedOver(s.index, t.at, potBefore));
        out.push(this.check(s.index, st, t.at, potBefore, "clock", think(), s.lastAction, sinceCheck));
        this.lastActAt = t.at;
        continue;
      }
      if (s.active && st.activeSince === null) st.activeSince = t.at;
    }
    this.lastPot = t.potBB;
    return out;
  }
  /**
   * Seats in action order. Preflop: after the big blind, blinds last.
   * Postflop: left of the button first, the button last.
   */
  seatsInOrder() {
    const entries = [...this.seats.entries()].sort((a, b) => a[0] - b[0]);
    const anchor = this.street === "preflop" ? this.bbSeat : this.button;
    if (anchor === null) return entries;
    const start = entries.findIndex(([seat]) => seat > anchor);
    return start <= 0 ? entries : [...entries.slice(start), ...entries.slice(0, start)];
  }
  /**
   * Seats the action skipped between whoever acted last and `seat`: still in,
   * not all-in, nothing seen from them this street, chips level with the bet.
   * Each of those checked, and the read simply arrived after the fact.
   */
  passedOver(seat, at, potBefore) {
    const out = [];
    const order = this.seatsInOrder();
    const from = this.lastActor === null ? -1 : order.findIndex(([s]) => s === this.lastActor);
    const to = order.findIndex(([s]) => s === seat);
    if (to < 0) return out;
    for (let k = from + 1; k < to; k++) {
      const [s, st] = order[k];
      if (st.folded || st.allIn || st.acted) continue;
      if (st.streetBet >= this.maxBet - EPS) out.push(this.check(s, st, at, potBefore, "order"));
    }
    return out;
  }
  check(seat, st, at, potBefore, via, thinkMs = null, badge, sinceLastMs = null) {
    st.acted = true;
    st.activeSince = null;
    if (badge !== void 0) st.badge = badge;
    this.lastActor = seat;
    return {
      kind: "act",
      hand: this.handNo,
      at,
      street: this.street,
      seat,
      name: st.name,
      action: "CHECK",
      amountBB: 0,
      toBB: round2(st.streetBet),
      potBB: round2(potBefore),
      thinkMs,
      sinceLastMs,
      via
    };
  }
  /** Time since the last observed action in this hand, or since the deal. */
  sinceLast(at) {
    return this.lastActAt === null ? null : Math.max(0, at - this.lastActAt);
  }
  open(t, dealt) {
    const out = [];
    if (this.endPending) out.push(this.close(t.at, "next-hand"));
    this.handNo++;
    this.inHand = true;
    this.street = streetOf(t.board);
    const posted = dealt.filter((s) => s.betBB > EPS).sort((a, b) => b.betBB - a.betBB);
    this.bbSeat = posted.length ? posted[0].index : null;
    this.board = [...t.board];
    this.maxBet = 0;
    this.potMax = t.potBB;
    this.lastPot = 0;
    this.lastActor = null;
    this.streetAggr = [];
    this.preflopRaiseCount = 0;
    this.seats.clear();
    const dealer = dealt.find((s) => s.dealer);
    this.button = dealer ? dealer.index : null;
    const roster = [];
    for (const s of dealt) {
      const readable = s.stackBB > 0 || s.betBB > 0;
      this.seats.set(s.index, {
        name: s.name,
        startStackBB: s.stackBB + s.betBB,
        streetBet: 0,
        folded: false,
        // A blind that took the whole stack is an all-in from the deal.
        allIn: readable && s.stackBB <= EPS && s.betBB > EPS,
        acted: false,
        badge: null,
        activeSince: null,
        cardsShown: false,
        lastStack: s.stackBB,
        present: true,
        minStack: readable ? s.stackBB : null,
        prevBehind: readable ? s.stackBB : null,
        fundedBB: 0
      });
      roster.push({ seat: s.index, name: s.name, position: s.position, stackBB: round2(s.stackBB + s.betBB), hero: s.hero, dealer: s.dealer });
    }
    out.push({
      kind: "hand-start",
      hand: this.handNo,
      at: t.at,
      button: this.button,
      seats: roster,
      smallBlind: t.smallBlind ?? null,
      bigBlind: t.bigBlind ?? null
    });
    const seen = [...dealt].sort((a, b) => a.index - b.index);
    for (const s of seen) {
      const st = this.seats.get(s.index);
      if (s.betBB > EPS) {
        out.push({
          kind: "act",
          hand: this.handNo,
          at: t.at,
          street: this.street,
          seat: s.index,
          name: s.name,
          action: "POST",
          amountBB: round2(s.betBB),
          toBB: round2(s.betBB),
          potBB: 0,
          thinkMs: null,
          sinceLastMs: null,
          via: "chips"
        });
        st.streetBet = s.betBB;
        if (s.betBB > this.maxBet) this.maxBet = s.betBB;
      }
      if (s.folded) st.folded = true;
      if (s.active) st.activeSince = t.at;
      st.badge = s.lastAction;
    }
    this.lastActAt = t.at;
    this.lastPot = t.potBB;
    return out;
  }
  noteStacks(t) {
    for (const s of t.seats) {
      const st = this.seats.get(s.index);
      if (!st || s.empty) continue;
      if (s.stackBB > 0 || s.betBB > 0) st.lastStack = s.stackBB + s.betBB;
    }
  }
  close(at, closedBy) {
    this.inHand = false;
    this.endPending = false;
    const results = [];
    let all = true;
    let sum = 0;
    const winners = [];
    const contributions = [];
    let contributionsKnown = true;
    for (const [seat, st] of this.seats) {
      const delta = st.lastStack === null || !st.present ? null : round2(st.lastStack - st.startStackBB - st.fundedBB);
      if (delta === null) all = false;
      else {
        sum += delta;
        if (delta > EPS) winners.push(seat);
      }
      results.push({ seat, name: st.name, deltaBB: delta, ...st.fundedBB > 0 ? { fundedBB: st.fundedBB } : {} });
      if (st.minStack === null) contributionsKnown = false;
      else contributions.push(Math.max(0, st.startStackBB - st.minStack));
    }
    const rakeBB = all && closedBy === "award" && sum <= EPS ? round2(-sum) + 0 : null;
    let matchedPotBB = null;
    if (contributionsKnown && contributions.length >= 2) {
      const sorted = [...contributions].sort((a, b) => b - a);
      const total = contributions.reduce((a, b) => a + b, 0);
      matchedPotBB = round2(total - Math.max(0, sorted[0] - sorted[1]));
    }
    return {
      kind: "hand-end",
      hand: this.handNo,
      at,
      board: [...this.board],
      potBB: round2(this.potMax),
      matchedPotBB,
      results,
      rakeBB,
      winners: winners.sort((a, b) => a - b),
      closedBy
    };
  }
};
function round2(n) {
  return Math.round(n * 100) / 100;
}
export {
  HandHistoryBuilder
};
