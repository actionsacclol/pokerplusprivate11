var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// research/swarm-2026-12-01/strat-proto/shared/poker/cards.ts
var RANKS = "23456789TJQKA";
function makeCard(rank, suit) {
  return rank * 4 + suit;
}
function rankOf(card) {
  return card >> 2;
}
function suitOf(card) {
  return card & 3;
}
function handClass(a, b) {
  const ra = rankOf(a);
  const rb = rankOf(b);
  const hi = Math.max(ra, rb);
  const lo = Math.min(ra, rb);
  if (hi === lo) return `${RANKS[hi]}${RANKS[lo]}`;
  const suited = suitOf(a) === suitOf(b);
  return `${RANKS[hi]}${RANKS[lo]}${suited ? "s" : "o"}`;
}
function fullDeck() {
  const d = new Array(52);
  for (let i = 0; i < 52; i++) d[i] = i;
  return d;
}

// research/swarm-2026-12-01/strat-proto/shared/poker/ranges.ts
var TOTAL_COMBOS = 1326;
function emptyRange(label = "") {
  return { weights: /* @__PURE__ */ new Map(), label };
}
function rankIndex(ch) {
  return RANKS.indexOf(ch.toUpperCase() === "1" ? "T" : ch.toUpperCase());
}
function classCombos(cls2) {
  const out = [];
  if (cls2.length < 2) return out;
  const hi = rankIndex(cls2[0]);
  const lo = rankIndex(cls2[1]);
  if (hi < 0 || lo < 0) return out;
  if (hi === lo) {
    for (let a = 0; a < 4; a++) {
      for (let b = a + 1; b < 4; b++) out.push([makeCard(hi, a), makeCard(hi, b)]);
    }
    return out;
  }
  const suited = cls2[2]?.toLowerCase() === "s";
  if (suited) {
    for (let s = 0; s < 4; s++) out.push([makeCard(hi, s), makeCard(lo, s)]);
  } else {
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) {
        if (a !== b) out.push([makeCard(hi, a), makeCard(lo, b)]);
      }
    }
  }
  return out;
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
function parseRange(notation2, label = "") {
  const weights = /* @__PURE__ */ new Map();
  for (const token of notation2.split(",")) addToken(weights, token);
  return { weights, label: label || notation2 };
}
function unionRange(a, b, label = "") {
  const weights = new Map(a.weights);
  for (const [k, v] of b.weights) {
    if ((weights.get(k) ?? 0) < v) weights.set(k, v);
  }
  return { weights, label: label || `${a.label} + ${b.label}` };
}
function intersectRange(a, b, label = "") {
  const weights = /* @__PURE__ */ new Map();
  for (const [k, v] of a.weights) {
    const w = Math.min(v, b.weights.get(k) ?? 0);
    if (w > 1e-3) weights.set(k, w);
  }
  return { weights, label: label || a.label };
}
function subtractRange(base, remove, label = "") {
  const weights = /* @__PURE__ */ new Map();
  for (const [k, v] of base.weights) {
    const r = remove.weights.get(k) ?? 0;
    const left = v - r;
    if (left > 1e-3) weights.set(k, left);
  }
  return { weights, label: label || base.label };
}
function expandRange(range, dead) {
  const blocked = new Uint8Array(52);
  for (const c of dead) if (c >= 0 && c < 52) blocked[c] = 1;
  const combos = [];
  const weights = [];
  for (const [c, w] of range.weights) {
    if (w <= 0) continue;
    for (const combo of classCombos(c)) {
      if (blocked[combo[0]] || blocked[combo[1]]) continue;
      combos.push(combo);
      weights.push(w);
    }
  }
  const cumulative = new Float64Array(weights.length);
  let total = 0;
  for (let i = 0; i < weights.length; i++) {
    total += weights[i];
    cumulative[i] = total;
  }
  return { combos, weights, cumulative, totalWeight: total };
}
function topFraction(fraction, ordering, label = "") {
  const range = emptyRange(label || `top ${(fraction * 100).toFixed(0)}%`);
  if (fraction <= 0) return range;
  if (fraction >= 1) {
    for (const c of ordering) range.weights.set(c, 1);
    return range;
  }
  const target = fraction * TOTAL_COMBOS;
  let taken = 0;
  for (const c of ordering) {
    const size = classCombos(c).length;
    if (taken + size <= target) {
      range.weights.set(c, 1);
      taken += size;
      continue;
    }
    const remaining = target - taken;
    if (remaining / size > 0.05) range.weights.set(c, remaining / size);
    break;
  }
  return range;
}
function rangePercent(range) {
  let total = 0;
  for (const [c, w] of range.weights) total += classCombos(c).length * w;
  return total / TOTAL_COMBOS;
}
function weightOf(range, a, b) {
  const hi = Math.max(rankOf(a), rankOf(b));
  const lo = Math.min(rankOf(a), rankOf(b));
  const c = hi === lo ? cls(hi, lo, false) : cls(hi, lo, suitOf(a) === suitOf(b));
  return range.weights.get(c) ?? 0;
}

// research/swarm-2026-12-01/strat-proto/shared/poker/handOrder.ts
var SKLANSKY_KARLSON = [
  "AA",
  "KK",
  "AKs",
  "QQ",
  "AKo",
  "JJ",
  "AQs",
  "TT",
  "AQo",
  "99",
  "AJs",
  "88",
  "ATs",
  "AJo",
  "77",
  "66",
  "ATo",
  "A9s",
  "55",
  "A8s",
  "KQs",
  "44",
  "A9o",
  "A7s",
  "KJs",
  "A5s",
  "A8o",
  "A6s",
  "A4s",
  "33",
  "KTs",
  "A7o",
  "A3s",
  "KQo",
  "A2s",
  "A5o",
  "A6o",
  "A4o",
  "KJo",
  "QJs",
  "A3o",
  "22",
  "K9s",
  "A2o",
  "KTo",
  "QTs",
  "K8s",
  "K7s",
  "JTs",
  "K9o",
  "K6s",
  "QJo",
  "Q9s",
  "K5s",
  "K8o",
  "K4s",
  "QTo",
  "K7o",
  "K3s",
  "K2s",
  "Q8s",
  "K6o",
  "J9s",
  "K5o",
  "Q9o",
  "JTo",
  "K4o",
  "Q7s",
  "T9s",
  "Q6s",
  "K3o",
  "J8s",
  "Q5s",
  "K2o",
  "Q8o",
  "Q4s",
  "J9o",
  "Q3s",
  "T8s",
  "J7s",
  "Q7o",
  "Q2s",
  "Q6o",
  "98s",
  "Q5o",
  "J8o",
  "T9o",
  "J6s",
  "T7s",
  "J5s",
  "Q4o",
  "J4s",
  "J7o",
  "Q3o",
  "97s",
  "T8o",
  "J3s",
  "T6s",
  "Q2o",
  "J2s",
  "87s",
  "J6o",
  "98o",
  "T7o",
  "96s",
  "J5o",
  "T5s",
  "T4s",
  "86s",
  "J4o",
  "T6o",
  "97o",
  "T3s",
  "76s",
  "95s",
  "J3o",
  "T2s",
  "87o",
  "85s",
  "96o",
  "T5o",
  "J2o",
  "75s",
  "94s",
  "T4o",
  "65s",
  "86o",
  "93s",
  "84s",
  "95o",
  "T3o",
  "76o",
  "92s",
  "74s",
  "54s",
  "T2o",
  "85o",
  "64s",
  "83s",
  "94o",
  "75o",
  "82s",
  "73s",
  "93o",
  "65o",
  "53s",
  "63s",
  "84o",
  "92o",
  "43s",
  "74o",
  "72s",
  "54o",
  "64o",
  "52s",
  "62s",
  "83o",
  "42s",
  "82o",
  "73o",
  "53o",
  "63o",
  "32s",
  "43o",
  "72o",
  "52o",
  "62o",
  "42o",
  "32o"
];
var VS_THREE_RANDOM = [
  "AA",
  "KK",
  "QQ",
  "JJ",
  "TT",
  "99",
  "AKs",
  "AQs",
  "AKo",
  "AJs",
  "88",
  "ATs",
  "AQo",
  "KQs",
  "KJs",
  "KTs",
  "QJs",
  "AJo",
  "KQo",
  "QTs",
  "A9s",
  "77",
  "ATo",
  "JTs",
  "KJo",
  "A8s",
  "K9s",
  "QJo",
  "A7s",
  "KTo",
  "Q9s",
  "A5s",
  "66",
  "A6s",
  "QTo",
  "J9s",
  "A9o",
  "T9s",
  "A4s",
  "K8s",
  "JTo",
  "K7s",
  "A8o",
  "A3s",
  "Q8s",
  "K9o",
  "A2s",
  "K6s",
  "J8s",
  "T8s",
  "A7o",
  "55",
  "Q9o",
  "98s",
  "K5s",
  "Q7s",
  "J9o",
  "A5o",
  "T9o",
  "A6o",
  "K4s",
  "K8o",
  "Q6s",
  "J7s",
  "T7s",
  "A4o",
  "97s",
  "K3s",
  "87s",
  "Q5s",
  "K7o",
  "44",
  "Q8o",
  "A3o",
  "K2s",
  "J8o",
  "Q4s",
  "T8o",
  "J6s",
  "K6o",
  "A2o",
  "T6s",
  "98o",
  "76s",
  "86s",
  "96s",
  "Q3s",
  "J5s",
  "K5o",
  "Q7o",
  "Q2s",
  "33",
  "J4s",
  "65s",
  "J7o",
  "T7o",
  "K4o",
  "75s",
  "T5s",
  "Q6o",
  "J3s",
  "95s",
  "87o",
  "85s",
  "97o",
  "T4s",
  "K3o",
  "54s",
  "J2s",
  "Q5o",
  "64s",
  "22",
  "T3s",
  "K2o",
  "74s",
  "76o",
  "T2s",
  "Q4o",
  "J6o",
  "84s",
  "94s",
  "86o",
  "T6o",
  "53s",
  "96o",
  "93s",
  "Q3o",
  "J5o",
  "63s",
  "43s",
  "92s",
  "73s",
  "65o",
  "Q2o",
  "J4o",
  "83s",
  "75o",
  "52s",
  "85o",
  "82s",
  "T5o",
  "95o",
  "J3o",
  "62s",
  "54o",
  "42s",
  "T4o",
  "J2o",
  "72s",
  "64o",
  "T3o",
  "32s",
  "74o",
  "84o",
  "T2o",
  "94o",
  "53o",
  "93o",
  "63o",
  "43o",
  "92o",
  "73o",
  "83o",
  "52o",
  "82o",
  "42o",
  "62o",
  "72o",
  "32o"
];
function orderingFor(villains) {
  return villains <= 1 ? SKLANSKY_KARLSON : VS_THREE_RANDOM;
}

// research/swarm-2026-12-01/strat-proto/shared/poker/charts.ts
function seatOrder(seats) {
  switch (Math.max(2, Math.min(9, Math.round(seats)))) {
    case 2:
      return ["BTN", "BB"];
    case 3:
      return ["BTN", "SB", "BB"];
    case 4:
      return ["CO", "BTN", "SB", "BB"];
    case 5:
      return ["HJ", "CO", "BTN", "SB", "BB"];
    case 6:
      return ["UTG", "HJ", "CO", "BTN", "SB", "BB"];
    case 7:
      return ["UTG", "LJ", "HJ", "CO", "BTN", "SB", "BB"];
    case 8:
      return ["UTG", "UTG1", "LJ", "HJ", "CO", "BTN", "SB", "BB"];
    default:
      return ["UTG", "UTG1", "UTG2", "LJ", "HJ", "CO", "BTN", "SB", "BB"];
  }
}
function playersBehind(position, seats) {
  const order = seatOrder(seats);
  const idx = order.indexOf(position);
  if (idx < 0) return Math.max(0, order.length - 1);
  return order.length - 1 - idx;
}
function isInPosition(hero, other, seats) {
  const order = seatOrder(seats);
  const rotate = (p) => {
    const i = order.indexOf(p);
    if (i < 0) return 99;
    const blinds = order.length - 2;
    return i >= blinds ? i - blinds : i + 2;
  };
  return rotate(hero) > rotate(other);
}
var RFI_NOTATION = [
  // 0 behind — button, ~45%
  "22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 95s+, 84s+, 74s+, 63s+, 53s+, 43s, A2o+, K7o+, Q8o+, J8o+, T8o+, 98o, 87o",
  // 1 behind — cutoff, ~27%
  "22+, A2s+, K5s+, Q7s+, J8s+, T8s+, 97s+, 86s+, 75s+, 65s, 54s, A8o+, KTo+, QTo+, JTo",
  // 2 behind — hijack, ~21%
  "22+, A2s+, K8s+, Q9s+, J9s+, T8s+, 97s+, 87s, 76s, 65s, ATo+, KJo+, QJo",
  // 3 behind — lojack, ~18%
  "22+, A2s+, K9s+, QTs+, J9s+, T9s, 98s, 87s, 76s, ATo+, KJo+, QJo",
  // 4 behind, ~16%
  "33+, A7s+, A5s-A2s, K9s+, QTs+, JTs, T9s, 98s, AJo+, KQo",
  // 5 behind, ~14%
  "44+, A8s+, A5s-A3s, KTs+, QTs+, JTs, T9s, AJo+, KQo",
  // 6 behind, ~13%
  "55+, A9s+, A5s-A4s, KTs+, QJs, JTs, AJo+, KQo",
  // 7 behind, ~12%
  "66+, A9s+, A5s, KTs+, QJs, JTs, AJo+, KQo",
  // 8 behind — full-ring UTG, ~11%
  "66+, ATs+, KTs+, QJs, JTs, AJo+, KQo"
];
var SB_RFI = "22+, A2s+, K2s+, Q5s+, J7s+, T7s+, 96s+, 85s+, 75s+, 64s+, 54s, A2o+, K8o+, Q9o+, J9o+, T9o, 98o";
var rfiCache = /* @__PURE__ */ new Map();
function cached(key, build) {
  const hit = rfiCache.get(key);
  if (hit) return hit;
  const r = build();
  rfiCache.set(key, r);
  return r;
}
var packCharts = null;
var profileCharts = null;
var profileChartsSource = null;
function notation(key, shipped) {
  return profileCharts?.[key] ?? packCharts?.[key] ?? shipped;
}
var CHART_KEYS = [
  { key: "rfi:0", what: "Open-raise with 0 players behind (the button). About 45% of hands." },
  { key: "rfi:1", what: "Open-raise with 1 behind (cutoff). About 27%." },
  { key: "rfi:2", what: "Open-raise with 2 behind (hijack). About 21%." },
  { key: "rfi:3", what: "Open-raise with 3 behind (lojack). About 17%." },
  { key: "rfi:4", what: "Open-raise with 4 behind. About 15%." },
  { key: "rfi:5", what: "Open-raise with 5 behind. About 14%." },
  { key: "rfi:6", what: "Open-raise with 6 behind. About 13%." },
  { key: "rfi:7", what: "Open-raise with 7 behind. About 12%." },
  { key: "rfi:8", what: "Open-raise with 8 behind (full-ring UTG). About 11%." },
  { key: "rfi:SB", what: "Small blind open-raise when folded to it (raise or fold)." },
  { key: "vsr:IP:3b-value", what: "3-bet for value in position against one raise." },
  { key: "vsr:IP:3b-bluff", what: "3-bet bluffs in position. This pool folds to 3-bets only 22-27%, so keep it near empty." },
  { key: "vsr:IP:call", what: "Flat a raise in position with only the blinds behind (the button)." },
  { key: "vsr:IP+1:call", what: "Flat a raise in position with one live seat behind." },
  { key: "vsr:IP+2:call", what: "Flat a raise in position with two or more behind. Shipped empty: raise or fold." },
  { key: "vsr:OOP:3b-value", what: "3-bet for value out of position (not the blinds)." },
  { key: "vsr:OOP:3b-bluff", what: "3-bet bluffs out of position." },
  { key: "vsr:OOP:call", what: "Flat a raise out of position, no live seats behind." },
  { key: "vsr:OOP+1:call", what: "Flat a raise out of position with one live seat behind." },
  { key: "vsr:OOP+2:call", what: "Flat a raise out of position with two or more behind. Shipped empty." },
  { key: "vsr:BB:3b-value", what: "Big blind 3-bet for value." },
  { key: "vsr:BB:3b-bluff", what: "Big blind 3-bet bluffs." },
  { key: "vsr:BB:call", what: "Big blind defend by calling (blindDefence 0; the wider tiers are built in)." },
  { key: "vsr:SB:3b-value", what: "Small blind 3-bet for value." },
  { key: "vsr:SB:3b-bluff", what: "Small blind 3-bet bluffs." },
  { key: "vsr:SB:call", what: "Small blind flat (blindDefence 0)." },
  { key: "vs3b:4b", what: "4-bet after opening and being 3-bet. Value only in the shipped chart." },
  { key: "vs3b:call", what: "Call a 3-bet after opening." }
];
function isChartKey(key) {
  return CHART_KEYS.some((c) => c.key === key);
}
function validateChartOverrides(charts) {
  const accepted = {};
  const rejected = [];
  if (!charts || typeof charts !== "object") return { accepted, rejected };
  for (const [key, value] of Object.entries(charts)) {
    if (!isChartKey(key)) {
      rejected.push({ key, reason: "not a chart slot \u2014 see CHART_KEYS" });
      continue;
    }
    if (typeof value !== "string") {
      rejected.push({ key, reason: "the notation must be a string" });
      continue;
    }
    if (value.length > 2e3) {
      rejected.push({ key, reason: "longer than 2000 characters" });
      continue;
    }
    const bad = value.split(",").map((t) => t.trim()).filter(Boolean).find((tok) => {
      try {
        return parseRange(tok).weights.size === 0;
      } catch {
        return true;
      }
    });
    if (bad !== void 0) {
      rejected.push({ key, reason: `unrecognised hand "${bad}" \u2014 write hands like 22+, A2s+, KTs+, AJo:0.5` });
      continue;
    }
    accepted[key] = value.trim();
  }
  return { accepted, rejected };
}
function applyProfileCharts(charts) {
  const source = charts ?? null;
  if (source === profileChartsSource) return profileChartCount();
  profileChartsSource = source;
  if (!charts || typeof charts !== "object") {
    if (profileCharts !== null) rfiCache.clear();
    profileCharts = null;
    return 0;
  }
  const { accepted } = validateChartOverrides(charts);
  profileCharts = Object.keys(accepted).length > 0 ? accepted : null;
  rfiCache.clear();
  return Object.keys(accepted).length;
}
function profileChartCount() {
  return profileCharts ? Object.keys(profileCharts).length : 0;
}
function openRange(position, seats, shift = 0) {
  if (position === "BB") return cached("rfi:BB", () => parseRange("", "BB (no RFI)"));
  if (position === "SB") return cached("rfi:SB", () => parseRange(notation("rfi:SB", SB_RFI), "SB open"));
  const step = Math.round(Number.isFinite(shift) ? shift : 0);
  const behind = Math.max(
    0,
    Math.min(RFI_NOTATION.length - 1, playersBehind(position, seats) - 2 + step)
  );
  return cached(`rfi:${behind}`, () => parseRange(notation(`rfi:${behind}`, RFI_NOTATION[behind]), `${position} open`));
}
var THREE_BET_VALUE_IP = "TT+, AQs+, AKo";
var THREE_BET_BLUFF_IP = "A5s:0.05";
var CALL_IP = "22-99, ATs-AJs, KTs+, QTs+, J9s+, T9s, 98s, 87s, 76s, 65s, AQo, AJo:0.6, KQo";
var CALL_IP_ONE_BEHIND = "22-99, ATs-AJs, KTs+, QTs+, JTs, AQo";
var CALL_IP_MANY_BEHIND = "";
var THREE_BET_VALUE_OOP = "JJ+, AQs+, AKo";
var THREE_BET_BLUFF_OOP = "A5s:0.05";
var CALL_OOP = "55-TT, AJs, ATs:0.5, KQs, KJs, QJs, JTs, T9s, AQo:0.7";
var THREE_BET_VALUE_BB = "TT+, AJs+, AQo+";
var THREE_BET_BLUFF_BB = "A5s:0.05";
var CALL_BB = "22-99, A2s-ATs, K2s+, Q6s+, J7s+, T7s+, 96s+, 85s+, 75s+, 64s+, 54s, A8o-AJo, KTo+, QTo+, JTo, T9o";
var THREE_BET_VALUE_SB = "TT+, AJs+, AQo+";
var THREE_BET_BLUFF_SB = "A5s:0.05";
var CALL_SB = "22-99, ATs-AJs, KQs, KJs, QJs, JTs, AQo:0.5";
var SB_DEFEND = [
  CALL_SB,
  // +1
  "22-TT, A2s-AJs, K9s+, Q9s+, J9s+, T9s, 98s, 87s, AQo:0.8, AJo:0.5, KQo:0.6",
  // +2 — three-handed and heads-up territory, where the opener is half the deck
  "22-JJ, A2s+, K6s+, Q8s+, J8s+, T8s+, 97s+, 86s+, 76s, 65s, 54s, ATo+, KJo+, QJo, JTo:0.5"
];
var BB_DEFEND = [
  CALL_BB,
  // +1
  "22-TT, A2s-ATs, K2s+, Q4s+, J6s+, T6s+, 95s+, 84s+, 74s+, 63s+, 53s+, A7o-AJo, KTo+, Q9o+, J9o+, T9o, 98o:0.5",
  // +2
  "22-JJ, A2s+, K2s+, Q2s+, J4s+, T5s+, 94s+, 83s+, 73s+, 62s+, 52s+, 43s, A2o+, K8o+, Q9o+, J9o+, T8o+, 98o, 87o:0.5"
];
function defendTier(blindDefence, seats, tiers) {
  const step = Math.round(Number.isFinite(blindDefence) ? blindDefence : 0);
  if (step <= 0) return 0;
  return Math.max(0, Math.min(tiers.length - 1, step + (seats <= 4 ? 1 : 0)));
}
function vsRaiseCharts(hero, raiser, seats, blindDefence = 0) {
  const behind = playersBehind(hero, seats);
  const seat = hero === "BB" ? "BB" : hero === "SB" ? "SB" : isInPosition(hero, raiser, seats) ? "IP" : "OOP";
  const flatTier = seat === "BB" || seat === "SB" ? "" : behind >= 4 ? "+2" : behind === 3 ? "+1" : "";
  const key = `vsr:${seat}`;
  const threeBet = cached(`${key}:3b`, () => {
    switch (key) {
      case "vsr:BB":
        return unionRange(
          parseRange(notation("vsr:BB:3b-value", THREE_BET_VALUE_BB)),
          parseRange(notation("vsr:BB:3b-bluff", THREE_BET_BLUFF_BB)),
          "BB 3-bet"
        );
      case "vsr:SB":
        return unionRange(
          parseRange(notation("vsr:SB:3b-value", THREE_BET_VALUE_SB)),
          parseRange(notation("vsr:SB:3b-bluff", THREE_BET_BLUFF_SB)),
          "SB 3-bet"
        );
      case "vsr:IP":
        return unionRange(
          parseRange(notation("vsr:IP:3b-value", THREE_BET_VALUE_IP)),
          parseRange(notation("vsr:IP:3b-bluff", THREE_BET_BLUFF_IP)),
          "3-bet in position"
        );
      default:
        return unionRange(
          parseRange(notation("vsr:OOP:3b-value", THREE_BET_VALUE_OOP)),
          parseRange(notation("vsr:OOP:3b-bluff", THREE_BET_BLUFF_OOP)),
          "3-bet out of position"
        );
    }
  });
  const bbTier = key === "vsr:BB" ? defendTier(blindDefence, seats, BB_DEFEND) : 0;
  const sbTier = key === "vsr:SB" ? defendTier(blindDefence, seats, SB_DEFEND) : 0;
  const blindKey = key === "vsr:BB" ? `/d${bbTier}` : key === "vsr:SB" ? `/d${sbTier}` : "";
  const call = cached(`${key}${flatTier}${blindKey}:call`, () => {
    switch (key) {
      case "vsr:BB":
        return bbTier === 0 ? parseRange(notation("vsr:BB:call", CALL_BB), "BB defend") : parseRange(BB_DEFEND[bbTier], `BB defend +${bbTier}`);
      case "vsr:SB":
        return sbTier === 0 ? parseRange(notation("vsr:SB:call", CALL_SB), "SB flat") : parseRange(SB_DEFEND[sbTier], `SB defend +${sbTier}`);
      case "vsr:IP":
        if (flatTier === "+2") return parseRange(notation("vsr:IP+2:call", CALL_IP_MANY_BEHIND), "No flat \u2014 raise or fold");
        if (flatTier === "+1") return parseRange(notation("vsr:IP+1:call", CALL_IP_ONE_BEHIND), "Call in position, one seat behind");
        return parseRange(notation("vsr:IP:call", CALL_IP), "Call in position");
      default:
        if (flatTier === "+2") return parseRange(notation("vsr:OOP+2:call", CALL_IP_MANY_BEHIND), "No flat \u2014 raise or fold");
        if (flatTier === "+1") return parseRange(notation("vsr:OOP+1:call", CALL_IP_ONE_BEHIND), "Call out of position, one seat behind");
        return parseRange(notation("vsr:OOP:call", CALL_OOP), "Call out of position");
    }
  });
  return { threeBet, call };
}
var VS3B_FOUR_BET = "QQ+, AKs, AKo:0.7";
var VS3B_CALL = "JJ, TT:0.6, 99:0.3, AQs, AJs:0.5, KQs:0.5, AQo:0.3";
function vsThreeBetCharts() {
  return {
    threeBet: cached("vs3b:4b", () => parseRange(notation("vs3b:4b", VS3B_FOUR_BET), "4-bet")),
    call: cached("vs3b:call", () => parseRange(notation("vs3b:call", VS3B_CALL), "Call 3-bet"))
  };
}
var SHOVE_BY_STACK = [
  {
    maxBB: 8,
    byBehind: [
      "22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 86s+, 75s+, 64s+, 54s, A2o+, K5o+, Q8o+, J8o+, T8o+, 98o",
      "22+, A2s+, K5s+, Q7s+, J8s+, T8s+, 97s+, 87s, 76s, A2o+, K8o+, Q9o+, J9o+, T9o",
      "22+, A2s+, K7s+, Q9s+, J9s+, T9s, 98s, A5o+, K9o+, QTo+, JTo",
      "22+, A2s+, K9s+, QTs+, JTs, A7o+, KTo+, QJo",
      "22+, A4s+, KTs+, QJs, A9o+, KJo+"
    ]
  },
  {
    maxBB: 12,
    byBehind: [
      "22+, A2s+, K2s+, Q6s+, J7s+, T7s+, 97s+, 86s+, 76s, 65s, A2o+, K7o+, Q9o+, J9o+, T9o",
      "22+, A2s+, K6s+, Q8s+, J8s+, T8s+, 97s+, 87s, A2o+, K9o+, QTo+, JTo",
      "22+, A2s+, K8s+, Q9s+, J9s+, T9s, A7o+, KTo+, QJo",
      "22+, A4s+, KTs+, QJs, A9o+, KJo+",
      "33+, A7s+, A5s, KJs+, ATo+, KQo"
    ]
  },
  {
    maxBB: 15,
    byBehind: [
      "22+, A2s+, K5s+, Q8s+, J8s+, T8s+, 97s+, 87s, A2o+, K9o+, QTo+, JTo",
      "22+, A2s+, K8s+, Q9s+, J9s+, T9s, A5o+, KTo+, QJo",
      "22+, A4s+, K9s+, QTs+, JTs, A8o+, KJo+",
      "33+, A7s+, A5s, KTs+, QJs, ATo+, KQo",
      "55+, A9s+, KJs+, AJo+"
    ]
  }
];
function shoveRange(position, seats, effectiveBB) {
  const tier = SHOVE_BY_STACK.find((t) => effectiveBB <= t.maxBB);
  if (!tier) return null;
  const behind = position === "SB" ? 0 : Math.max(0, Math.min(tier.byBehind.length - 1, playersBehind(position, seats) - 2));
  return cached(`shove:${tier.maxBB}:${behind}`, () => parseRange(tier.byBehind[behind], `Jam ${effectiveBB.toFixed(0)}bb`));
}
var READ_MIN_HANDS = 20;
var READ_FULL_HANDS = 60;
function readWeight(hands) {
  if (hands < READ_MIN_HANDS) return 0;
  if (hands >= READ_FULL_HANDS) return 1;
  return (hands - READ_MIN_HANDS) / (READ_FULL_HANDS - READ_MIN_HANDS);
}
var CONTINUE_TIGHT = "TT+, AQs+, AKo";
var CONTINUE_MEDIUM = "77+, ATs+, KTs+, QTs+, JTs, T9s, AJo+, KQo";
var CONTINUE_WIDE = "22+, A2s+, K7s+, Q8s+, J8s+, T8s+, 97s+, 86s+, 76s, 65s, A8o+, KTo+, QTo+, JTo";
var THREE_BET_CALLER = "AA:0.15, KK:0.2, QQ:0.4, JJ, TT, 99:0.6, 88:0.4, AQs, AJs, ATs:0.4, KQs:0.6, QJs:0.3, JTs:0.3, AQo:0.5, AKo:0.2";
function raiserRange(position, seats) {
  if (position === "BB") {
    return cached(
      "villain:bb-raise",
      () => unionRange(parseRange(THREE_BET_VALUE_BB), parseRange(THREE_BET_BLUFF_BB), "BB raise")
    );
  }
  return openRange(position, seats);
}
function callerRange(position, seats) {
  if (position === "BB") return cached("villain:bb-call", () => parseRange(CALL_BB, "BB defend"));
  if (position === "SB") return cached("villain:sb-call", () => parseRange(CALL_SB, "SB flat"));
  const opener = position ? openRange(position, seats) : parseRange(CONTINUE_WIDE);
  return subtractRange(opener, parseRange(THREE_BET_VALUE_IP), "Caller");
}
function estimateVillainRange(input) {
  const { position, seats, wasPreflopAggressor, calledPreflop, streetAggression, betToPot, street } = input;
  let base;
  if (position && wasPreflopAggressor) {
    base = raiserRange(position, seats);
  } else if (calledPreflop && input.calledThreeBet) {
    base = cached("villain:3b-call", () => parseRange(THREE_BET_CALLER, "Called a 3-bet"));
  } else if (calledPreflop) {
    base = callerRange(position, seats);
  } else {
    base = parseRange(CONTINUE_WIDE, "Unknown");
  }
  const observed = input.observed;
  let measuredThreeBetWidth = null;
  if (observed && observed.hands >= READ_MIN_HANDS && !input.calledThreeBet) {
    const weight = readWeight(observed.hands);
    const vpip = observed.vpip;
    const pfr = observed.pfr;
    let measured = null;
    let what = "";
    if (wasPreflopAggressor && (input.raiseNumber ?? 1) >= 2 && observed.threeBet != null && observed.threeBet > 0) {
      measured = observed.threeBet;
      what = "3-bets";
    } else if (wasPreflopAggressor && pfr !== null && pfr > 0) {
      measured = pfr;
      what = "raises";
    } else if (calledPreflop && vpip !== null && pfr !== null) {
      const calling = Math.max(0.01, vpip - pfr);
      measured = calling;
      what = "limps and calls";
    } else if (vpip !== null && vpip > 0) {
      measured = vpip;
      what = "plays";
    }
    if (measured !== null) {
      const chartWidth = rangePercent(base);
      const width = chartWidth + (measured - chartWidth) * weight;
      const ordering = orderingFor(Math.max(1, seats - 1));
      base = topFraction(
        Math.min(0.95, Math.max(0.02, width)),
        ordering,
        `${(measured * 100).toFixed(0)}% ${what} (${observed.hands} hands)`
      );
      if (what === "3-bets") measuredThreeBetWidth = rangePercent(base);
    }
  }
  if (base.weights.size === 0) base = parseRange(CONTINUE_WIDE, "Unknown");
  if (street === "preflop" && wasPreflopAggressor && (input.raiseToPot ?? 0) > 0) {
    const rtp = input.raiseToPot;
    const m = rtp <= 1.3 ? 1 : rtp <= 2 ? 1 - (rtp - 1.3) / 0.7 * 0.45 : rtp <= 3 ? 0.55 - (rtp - 2) * 0.3 : Math.max(0.12, 0.25 - (rtp - 3) * 0.05);
    let width = rangePercent(base) * m;
    if ((input.raiseNumber ?? 1) >= 2) width = Math.min(width, measuredThreeBetWidth ?? 0.04);
    if (width < rangePercent(base) - 1e-9) {
      const ordering = orderingFor(Math.max(1, seats - 1));
      const label = `${base.label}, sized \xD7${rtp.toFixed(1)} pot`;
      const cut = intersectRange(base, topFraction(Math.max(5e-3, width), ordering), label);
      base = rangePercent(cut) >= 4e-3 ? cut : topFraction(Math.max(0.02, width), ordering, label);
    }
  }
  if (street === "preflop" || input.ignoreStreetAction) return base;
  const narrow = (target, label) => {
    const both = intersectRange(base, target, label);
    if (rangePercent(both) >= 0.015) return both;
    const ordering = orderingFor(Math.max(1, seats - 1));
    for (const frac of [0.05, 0.1, 0.2, 0.35, 0.5, 0.75]) {
      const cut = intersectRange(base, topFraction(frac, ordering), label);
      if (rangePercent(cut) >= 0.015) return cut;
    }
    return base;
  };
  if (streetAggression >= 2) {
    return narrow(unionRange(parseRange(CONTINUE_TIGHT), parseRange("A5s-A2s:0.3")), "Raised");
  }
  if (streetAggression === 1) {
    if (betToPot >= 0.85) return narrow(parseRange(CONTINUE_TIGHT), "Large bet");
    if (betToPot >= 0.5) return narrow(parseRange(CONTINUE_MEDIUM), "Half-pot+ bet");
    return narrow(parseRange(CONTINUE_WIDE), "Small bet");
  }
  if (street === "river" && input.villainChecked !== false) return subtractRange(base, parseRange("AA, KK"), "Checked river");
  return base;
}

// research/swarm-2026-12-01/strat-proto/shared/poker/evaluator.ts
var HIGH_CARD = 0;
var PAIR = 1;
var TWO_PAIR = 2;
var TRIPS = 3;
var STRAIGHT = 4;
var FLUSH = 5;
var FULL_HOUSE = 6;
var QUADS = 7;
var STRAIGHT_FLUSH = 8;
var rankCount = new Uint8Array(13);
var suitCount = new Uint8Array(4);
var suitRanks = new Int32Array(4);
function pack(cat, k1, k2, k3, k4, k5) {
  return cat << 20 | k1 << 16 | k2 << 12 | k3 << 8 | k4 << 4 | k5;
}
function straightHigh(rankMask) {
  const m = (rankMask << 1 | rankMask >> 12 & 1) & 16383;
  for (let hi = 13; hi >= 4; hi--) {
    if ((m >> hi - 4 & 31) === 31) return hi - 1;
  }
  return -1;
}
function categoryOf(score) {
  return score >> 20;
}
function evaluate(cards, n = cards.length) {
  rankCount.fill(0);
  suitCount.fill(0);
  suitRanks.fill(0);
  let rankMask = 0;
  for (let i = 0; i < n; i++) {
    const c = cards[i];
    const r = c >> 2;
    const s = c & 3;
    rankCount[r]++;
    suitCount[s]++;
    suitRanks[s] |= 1 << r;
    rankMask |= 1 << r;
  }
  let best = 0;
  for (let s = 0; s < 4; s++) {
    if (suitCount[s] < 5) continue;
    const fm = suitRanks[s];
    const sf = straightHigh(fm);
    if (sf >= 0) {
      best = pack(STRAIGHT_FLUSH, sf, 0, 0, 0, 0);
    } else {
      let a = -1, b = -1, c = -1, d = -1, e = -1;
      for (let r = 12; r >= 0; r--) {
        if (!(fm & 1 << r)) continue;
        if (a < 0) a = r;
        else if (b < 0) b = r;
        else if (c < 0) c = r;
        else if (d < 0) d = r;
        else if (e < 0) {
          e = r;
          break;
        }
      }
      best = pack(FLUSH, a, b, c, d, e);
    }
    break;
  }
  let quad = -1;
  let trip1 = -1, trip2 = -1;
  let pair1 = -1, pair2 = -1;
  for (let r = 12; r >= 0; r--) {
    const cnt = rankCount[r];
    if (cnt === 4) {
      if (quad < 0) quad = r;
    } else if (cnt === 3) {
      if (trip1 < 0) trip1 = r;
      else if (trip2 < 0) trip2 = r;
    } else if (cnt === 2) {
      if (pair1 < 0) pair1 = r;
      else if (pair2 < 0) pair2 = r;
    }
  }
  let ranked = 0;
  if (quad >= 0) {
    let kicker = -1;
    for (let r = 12; r >= 0; r--) {
      if (r !== quad && rankCount[r] > 0) {
        kicker = r;
        break;
      }
    }
    ranked = pack(QUADS, quad, kicker, 0, 0, 0);
  } else if (trip1 >= 0 && (trip2 >= 0 || pair1 >= 0)) {
    const paired = trip2 > pair1 ? trip2 : pair1;
    ranked = pack(FULL_HOUSE, trip1, paired, 0, 0, 0);
  } else {
    const st = straightHigh(rankMask);
    if (st >= 0) {
      ranked = pack(STRAIGHT, st, 0, 0, 0, 0);
    } else if (trip1 >= 0) {
      let k1 = -1, k2 = -1;
      for (let r = 12; r >= 0; r--) {
        if (r === trip1 || rankCount[r] === 0) continue;
        if (k1 < 0) k1 = r;
        else {
          k2 = r;
          break;
        }
      }
      ranked = pack(TRIPS, trip1, k1, k2, 0, 0);
    } else if (pair1 >= 0 && pair2 >= 0) {
      let k = -1;
      for (let r = 12; r >= 0; r--) {
        if (r === pair1 || r === pair2 || rankCount[r] === 0) continue;
        k = r;
        break;
      }
      ranked = pack(TWO_PAIR, pair1, pair2, k, 0, 0);
    } else if (pair1 >= 0) {
      let k1 = -1, k2 = -1, k3 = -1;
      for (let r = 12; r >= 0; r--) {
        if (r === pair1 || rankCount[r] === 0) continue;
        if (k1 < 0) k1 = r;
        else if (k2 < 0) k2 = r;
        else {
          k3 = r;
          break;
        }
      }
      ranked = pack(PAIR, pair1, k1, k2, k3, 0);
    } else {
      let a = -1, b = -1, c = -1, d = -1, e = -1;
      for (let r = 12; r >= 0; r--) {
        if (rankCount[r] === 0) continue;
        if (a < 0) a = r;
        else if (b < 0) b = r;
        else if (c < 0) c = r;
        else if (d < 0) d = r;
        else {
          e = r;
          break;
        }
      }
      ranked = pack(HIGH_CARD, a, b, c, d, e);
    }
  }
  return ranked > best ? ranked : best;
}

// research/swarm-2026-12-01/strat-proto/shared/poker/equity.ts
function makeRng(seed) {
  let s = seed >>> 0;
  if (s === 0) s = 2654435769;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
}
function emptyResult(exact) {
  return { equity: 0, win: 0, tie: 0, lose: 0, samples: 0, exact, ms: 0 };
}
function pickWeighted(cum, target) {
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    if (cum[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
function handEquity(hero, board, villains, opts = {}) {
  const started = Date.now();
  if (hero.length !== 2 || villains < 1) return emptyResult(false);
  if (board.length > 5) return emptyResult(false);
  const iterations = Math.max(200, opts.iterations ?? 12e3);
  const timeBudget = opts.timeBudgetMs ?? 400;
  const rng = makeRng(opts.seed ?? (Date.now() ^ hero[0] << 8 ^ hero[1]) >>> 0);
  const known = [...hero, ...board];
  const baseUsed = new Uint8Array(52);
  for (const c of known) {
    if (c < 0 || c > 51 || baseUsed[c]) return emptyResult(false);
    baseUsed[c] = 1;
  }
  const ranges = [];
  for (let v = 0; v < villains; v++) {
    const supplied = opts.villainExpansions?.[v] ?? null;
    if (supplied) {
      ranges.push(supplied.combos.length > 0 ? supplied : null);
      continue;
    }
    const r = opts.villainRanges?.[v] ?? null;
    if (!r) {
      ranges.push(null);
      continue;
    }
    const ex = expandRange(r, known);
    ranges.push(ex.combos.length > 0 ? ex : null);
  }
  const boardToCome = 5 - board.length;
  const exactBudget = 4e5;
  if (villains === 1 && boardToCome <= 1) {
    const ex = ranges[0];
    const villainCombos = ex ? ex.combos.length : 0;
    const riverOuts = boardToCome === 1 ? 52 - known.length : 1;
    const work = (villainCombos || 990) * riverOuts;
    if (work <= exactBudget) {
      return enumerateHeadsUp(hero, board, ex, baseUsed, started);
    }
  }
  const used = new Uint8Array(52);
  const avail = new Int32Array(52);
  const heroHand = new Int32Array(7);
  const villHand = new Int32Array(7);
  const villCards = new Int32Array(villains * 2);
  let win = 0;
  let tie = 0;
  let lose = 0;
  let done = 0;
  for (let iter = 0; iter < iterations; iter++) {
    if ((iter & 1023) === 0 && iter > 0 && Date.now() - started > timeBudget) break;
    used.set(baseUsed);
    let randomVillains = 0;
    for (let v = 0; v < villains; v++) {
      const ex = ranges[v];
      if (!ex) {
        villCards[v * 2] = -1;
        villCards[v * 2 + 1] = -1;
        randomVillains++;
        continue;
      }
      let a = -1;
      let b = -1;
      for (let attempt = 0; attempt < 48; attempt++) {
        const idx = pickWeighted(ex.cumulative, rng() / 4294967296 * ex.totalWeight);
        const combo = ex.combos[idx];
        if (!used[combo[0]] && !used[combo[1]]) {
          a = combo[0];
          b = combo[1];
          break;
        }
      }
      if (a < 0) {
        villCards[v * 2] = -1;
        villCards[v * 2 + 1] = -1;
        randomVillains++;
        continue;
      }
      used[a] = 1;
      used[b] = 1;
      villCards[v * 2] = a;
      villCards[v * 2 + 1] = b;
    }
    let n = 0;
    for (let c = 0; c < 52; c++) if (!used[c]) avail[n++] = c;
    const need = boardToCome + randomVillains * 2;
    if (need > n) break;
    for (let i = 0; i < need; i++) {
      const j = i + rng() % (n - i);
      const t = avail[i];
      avail[i] = avail[j];
      avail[j] = t;
    }
    let cursor = 0;
    heroHand[0] = hero[0];
    heroHand[1] = hero[1];
    for (let i = 0; i < board.length; i++) heroHand[2 + i] = board[i];
    for (let i = 0; i < boardToCome; i++) heroHand[2 + board.length + i] = avail[cursor++];
    const heroScore = evaluate(heroHand, 7);
    let bestVillain = -1;
    for (let v = 0; v < villains; v++) {
      let a = villCards[v * 2];
      let b = villCards[v * 2 + 1];
      if (a < 0) {
        a = avail[cursor++];
        b = avail[cursor++];
      }
      villHand[0] = a;
      villHand[1] = b;
      for (let i = 0; i < 5; i++) villHand[2 + i] = heroHand[2 + i];
      const s = evaluate(villHand, 7);
      if (s > bestVillain) bestVillain = s;
    }
    if (heroScore > bestVillain) win++;
    else if (heroScore === bestVillain) tie++;
    else lose++;
    done++;
  }
  if (done === 0) return emptyResult(false);
  return {
    equity: (win + tie / 2) / done,
    win: win / done,
    tie: tie / done,
    lose: lose / done,
    samples: done,
    exact: false,
    ms: Date.now() - started
  };
}
function enumerateHeadsUp(hero, board, ex, baseUsed, started) {
  const heroHand = new Int32Array(7);
  const villHand = new Int32Array(7);
  const boardToCome = 5 - board.length;
  const combos = [];
  const weights = [];
  if (ex) {
    for (let i = 0; i < ex.combos.length; i++) {
      combos.push([ex.combos[i][0], ex.combos[i][1]]);
      weights.push(ex.weights[i]);
    }
  } else {
    for (let a = 0; a < 52; a++) {
      if (baseUsed[a]) continue;
      for (let b = a + 1; b < 52; b++) {
        if (baseUsed[b]) continue;
        combos.push([a, b]);
        weights.push(1);
      }
    }
  }
  const runouts = [];
  if (boardToCome === 1) {
    for (let c = 0; c < 52; c++) if (!baseUsed[c]) runouts.push(c);
  } else {
    runouts.push(-1);
  }
  let win = 0;
  let tie = 0;
  let lose = 0;
  let total = 0;
  for (let ci = 0; ci < combos.length; ci++) {
    const [va, vb] = combos[ci];
    const w = weights[ci];
    for (const river of runouts) {
      if (river >= 0 && (river === va || river === vb)) continue;
      heroHand[0] = hero[0];
      heroHand[1] = hero[1];
      for (let i = 0; i < board.length; i++) heroHand[2 + i] = board[i];
      if (river >= 0) heroHand[2 + board.length] = river;
      villHand[0] = va;
      villHand[1] = vb;
      for (let i = 0; i < 5; i++) villHand[2 + i] = heroHand[2 + i];
      const hs = evaluate(heroHand, 7);
      const vs = evaluate(villHand, 7);
      if (hs > vs) win += w;
      else if (hs === vs) tie += w;
      else lose += w;
      total += w;
    }
  }
  if (total === 0) return emptyResult(true);
  return {
    equity: (win + tie / 2) / total,
    win: win / total,
    tie: tie / total,
    lose: lose / total,
    samples: Math.round(total),
    exact: true,
    ms: Date.now() - started
  };
}

// research/swarm-2026-12-01/strat-proto/shared/poker/odds.ts
function potOdds(toCall, pot) {
  if (toCall <= 0) return 0;
  const denom = pot + toCall;
  return denom > 0 ? toCall / denom : 1;
}
function betToPotRatio(toCall, potIncludingBet) {
  if (toCall <= 0) return 0;
  const before = potIncludingBet - toCall;
  if (before <= 0) return 10;
  return toCall / before;
}
function spr(effectiveStack, pot) {
  if (pot <= 0) return Infinity;
  return effectiveStack / pot;
}
function evCall(equity, pot, toCall, rake = 0) {
  return equity * pot * (1 - clampRake(rake)) - (1 - equity) * toCall;
}
function clampRake(rake) {
  return Number.isFinite(rake) ? Math.max(0, Math.min(0.5, rake)) : 0;
}
function evBet(size, pot, foldEquity, equityWhenCalled, rake = 0, rakeIfUncontested = rake) {
  const folded = foldEquity * pot * (1 - clampRake(rakeIfUncontested));
  const called = (1 - foldEquity) * (equityWhenCalled * (pot + size) * (1 - clampRake(rake)) - (1 - equityWhenCalled) * size);
  return folded + called;
}
function clampBet(size, minBet, effectiveStack) {
  if (effectiveStack <= 0) return 0;
  const bounded = Math.max(minBet, Math.min(size, effectiveStack));
  return effectiveStack - bounded < 1 ? effectiveStack : bounded;
}
function commitSize(size, effectiveStack, potAfter) {
  if (effectiveStack <= 0) return 0;
  const bounded = Math.min(size, effectiveStack);
  const behind = effectiveStack - bounded;
  return behind < Math.max(1, potAfter * 0.6) ? effectiveStack : bounded;
}
function realiseEquity(equity, factor) {
  if (factor >= 1) return equity;
  const shortfall = (1 - factor) * 2 * equity * (1 - equity);
  return Math.max(0, Math.min(1, equity - shortfall));
}
function tidyBet(sizeBB) {
  if (sizeBB >= 100) return Math.round(sizeBB);
  if (sizeBB >= 20) return Math.round(sizeBB * 2) / 2;
  if (sizeBB >= 5) return Math.round(sizeBB * 4) / 4;
  return Math.round(sizeBB * 10) / 10;
}

// research/swarm-2026-12-01/strat-proto/shared/poker/bluff.ts
var DEFAULT_BLUFF = { enabled: false, level: 3 };
var BLUFF_MIN_LEVEL = 1;
var BLUFF_MAX_LEVEL = 10;
var OFF = {
  marginRelief: 0,
  multiwayAirFloor: 0.35,
  donkAirFloor: 0.45
};
function ramp(level) {
  const l = Math.max(BLUFF_MIN_LEVEL, Math.min(BLUFF_MAX_LEVEL, Math.round(level)));
  return (l - BLUFF_MIN_LEVEL) / (BLUFF_MAX_LEVEL - BLUFF_MIN_LEVEL);
}
function bluffRelief(s) {
  if (!s || !s.enabled) return { ...OFF };
  const t = ramp(s.level);
  return {
    // Up to 30% of the pot at level 10, against a style margin that is normally
    // 3-8%. At that point a bet only has to be close to as good as checking.
    marginRelief: 0.02 + t * 0.28,
    // 0.35 down to 0.10. Half the dial barely touches it; the top of the dial
    // is where multiway air genuinely goes in.
    multiwayAirFloor: OFF.multiwayAirFloor - t * t * 0.25,
    donkAirFloor: OFF.donkAirFloor - t * t * 0.35
  };
}

// research/swarm-2026-12-01/strat-proto/shared/poker/rake.ts
var MEASURED_RAKE = { percent: 0.07, capBB: 30, noFlopNoDrop: true };
var NO_RAKE = { percent: 0, capBB: 0, noFlopNoDrop: true };
function rakeOf(potBB, sawFlop, rule = MEASURED_RAKE) {
  if (!(potBB > 0) || rule.percent <= 0) return 0;
  if (rule.noFlopNoDrop && !sawFlop) return 0;
  return Math.min(potBB * rule.percent, rule.capBB);
}
function requiredEquityScale(potBB, toCallBB, rule = MEASURED_RAKE) {
  if (rule.percent <= 0 || !(potBB > 0) || !(toCallBB > 0)) return 1;
  const finalPot = potBB + toCallBB;
  const taken = Math.min(finalPot * rule.percent, rule.capBB);
  const kept = Math.max(0, finalPot - taken);
  const plain = toCallBB / (potBB + 2 * toCallBB);
  const raked = toCallBB / (toCallBB + kept);
  if (!(plain > 0)) return 1;
  return Math.max(1, Math.min(1.5, raked / plain));
}

// research/swarm-2026-12-01/strat-proto/shared/poker/response.ts
var anyTwo = null;
function anyTwoCards() {
  if (!anyTwo) anyTwo = parseRange("random", "Any two");
  return anyTwo;
}
function valueFraction(betToPot, streetsToCome) {
  const base = 0.34 - 0.16 * Math.min(betToPot, 2);
  const widened = base * Math.min(1.55, 1 + 0.55 * Math.min(streetsToCome, 2));
  return Math.max(0.06, Math.min(0.7, widened));
}
function bettingRange(input) {
  const { villain, hero, board, betToPot, streetsToCome } = input;
  const tightness = Math.max(0.2, Math.min(1, input.tightness ?? 1));
  if (board.length < 3) return null;
  const dead = [...hero, ...board];
  let expanded = input.expanded && input.expanded.combos.length ? input.expanded : expandRange(villain, dead);
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) {
    expanded = expandRange(anyTwoCards(), dead);
  }
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) return null;
  const scored = expanded.combos.map((combo, i) => {
    const all = [combo[0], combo[1], ...board];
    return { combo, weight: expanded.weights[i], score: evaluate(all, all.length) };
  });
  scored.sort((a, b) => b.score - a.score);
  const total = expanded.totalWeight;
  const sizeSqueeze = betToPot >= 1 ? 0.3 : betToPot >= 0.5 ? 0.45 : 0.6;
  const stackSqueeze = (input.stackFraction ?? 0) >= 0.5 ? 0.6 : 1;
  const raiseSqueeze = input.raise ? sizeSqueeze * stackSqueeze : 1;
  const barrelSqueeze = (input.barrels ?? 0) >= 3 ? 0.5 : (input.barrels ?? 0) === 2 ? 0.7 : 1;
  const crowdShare = Math.max(0, (input.villains ?? 1) - 1);
  const crowdRamp = Math.max(0, Math.min(1, (betToPot - 0.5) / 0.5));
  const crowdSqueeze = Math.pow(1 - crowdRamp * 0.2, crowdShare);
  const valueTarget = total * Math.min(0.95, valueFraction(betToPot, streetsToCome) * raiseSqueeze * barrelSqueeze * crowdSqueeze / tightness);
  const s = Math.max(0.05, betToPot);
  let sizeDiscount = Math.max(0.25, Math.min(1, 1.25 - 1.1 * betToPot));
  if ((input.barrels ?? 0) >= 2) sizeDiscount *= 0.6;
  const bluffDiscount = input.jam || input.raise ? Math.min(sizeDiscount, 0.3) : sizeDiscount;
  const crowdBluff = Math.pow(1 - crowdRamp * 0.5, crowdShare);
  let bluffTarget = valueTarget * (s / (1 + s)) * bluffDiscount * crowdBluff;
  if ((input.barrels ?? 0) >= 3) bluffTarget = Math.min(bluffTarget, valueTarget / 9);
  if (input.valueOnly) bluffTarget = 0;
  const combos = [];
  const weights = [];
  let taken = 0;
  let vi = 0;
  for (; vi < scored.length && taken < valueTarget; vi++) {
    combos.push(scored[vi].combo);
    weights.push(scored[vi].weight);
    taken += scored[vi].weight;
  }
  let bluffed = 0;
  for (let bi = scored.length - 1; bi >= vi && bluffed < bluffTarget; bi--) {
    combos.push(scored[bi].combo);
    weights.push(scored[bi].weight);
    bluffed += scored[bi].weight;
  }
  if (combos.length === 0) return null;
  const cumulative = new Float64Array(weights.length);
  let running = 0;
  for (let i = 0; i < weights.length; i++) {
    running += weights[i];
    cumulative[i] = running;
  }
  return { combos, weights, cumulative, totalWeight: running };
}
function continueBar(betToPot) {
  if (betToPot <= 0) return 0;
  return Math.max(0.25, Math.min(0.78, 0.28 + 0.32 * Math.min(betToPot, 1.6)));
}
function hasStraight(mask) {
  const m = (mask << 1 | mask >> 12 & 1) & 16383;
  for (let hi = 13; hi >= 4; hi--) if ((m >> hi - 4 & 31) === 31) return true;
  return false;
}
function continueValue(a, b, board, streetsToCome) {
  const all = [a, b, ...board];
  const score = evaluate(all, all.length);
  const category = categoryOf(score);
  if (category >= TWO_PAIR) return 1;
  const boardRanks = board.map(rankOf);
  const boardHigh = boardRanks.length ? Math.max(...boardRanks) : -1;
  if (category === PAIR) {
    const paired = score >> 16 & 15;
    const heroRanks = [rankOf(a), rankOf(b)];
    const heroHasIt = heroRanks.includes(paired);
    if (heroHasIt) {
      const isPocket = heroRanks[0] === heroRanks[1];
      const kicker = (score >> 12 & 15) / 12;
      if (isPocket && paired > boardHigh) return 0.88 + paired / 12 * 0.1;
      if (paired === boardHigh) return 0.72 + kicker * 0.12;
      const distinct = [...new Set(boardRanks)].sort((x, y) => y - x);
      if (paired === distinct[1]) return 0.52 + kicker * 0.1;
      return 0.38 + kicker * 0.08;
    }
  }
  if (streetsToCome <= 0) {
    return 0.05;
  }
  const suitCounts = [0, 0, 0, 0];
  for (const c of all) suitCounts[suitOf(c)]++;
  const heroSuits = [suitOf(a), suitOf(b)];
  let flush = 0;
  for (const s of heroSuits) {
    if (suitCounts[s] === 4) {
      const nut = rankOf(a) === 12 && suitOf(a) === s || rankOf(b) === 12 && suitOf(b) === s;
      flush = Math.max(flush, nut ? 0.76 : 0.7);
    } else if (suitCounts[s] === 3 && streetsToCome >= 2) {
      flush = Math.max(flush, 0.2);
    }
  }
  const mask = all.reduce((m, c) => m | 1 << rankOf(c), 0);
  let completers = 0;
  for (let r = 0; r < 13; r++) {
    if (mask & 1 << r) continue;
    if (hasStraight(mask | 1 << r)) completers++;
  }
  const straight = completers >= 2 ? 0.6 : completers === 1 ? 0.36 : 0;
  const overcards = [rankOf(a), rankOf(b)].filter((r) => r > boardHigh).length;
  const high = overcards >= 2 ? 0.26 : overcards === 1 ? 0.13 : 0.04;
  const best = Math.max(flush, straight, high);
  const combo = flush > 0 && straight > 0 ? 0.18 : 0;
  return Math.min(1, best + combo);
}
function modelResponse(input) {
  const { villain, hero, board, betToPot, villains } = input;
  const dead = [...hero, ...board];
  const streetsToCome = Math.max(0, 5 - board.length);
  let expanded = input.expanded && input.expanded.combos.length ? input.expanded : expandRange(villain, dead);
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) {
    expanded = expandRange(anyTwoCards(), dead);
  }
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) {
    return { foldEquityOne: 0, foldEquity: 0, continueFraction: 1, continuing: null, samples: 0 };
  }
  const bar = continueBar(betToPot);
  const combos = [];
  const weights = [];
  let continuingWeight = 0;
  for (let i = 0; i < expanded.combos.length; i++) {
    const [a, b] = expanded.combos[i];
    const w = expanded.weights[i];
    if (continueValue(a, b, board, streetsToCome) < bar - 1e-9) continue;
    combos.push(expanded.combos[i]);
    weights.push(w);
    continuingWeight += w;
  }
  const continueFraction = continuingWeight / expanded.totalWeight;
  let foldEquityOne = Math.max(0, Math.min(0.95, 1 - continueFraction));
  const of = input.observedFold;
  if (of && Math.max(1, input.villains) === 1 && of.weight > 0 && Number.isFinite(of.foldToCbet)) {
    const measured = Math.max(0, Math.min(0.95, of.foldToCbet));
    const blended = foldEquityOne + (measured - foldEquityOne) * Math.max(0, Math.min(1, of.weight));
    foldEquityOne = Math.max(foldEquityOne - 0.2, Math.min(foldEquityOne + 0.2, blended));
    foldEquityOne = Math.max(0, Math.min(0.95, foldEquityOne));
  }
  const foldEquity = Math.pow(foldEquityOne, 1 + 0.7 * (Math.max(1, villains) - 1));
  let continuing = null;
  if (combos.length > 0) {
    const cumulative = new Float64Array(weights.length);
    let total = 0;
    for (let i = 0; i < weights.length; i++) {
      total += weights[i];
      cumulative[i] = total;
    }
    continuing = { combos, weights, cumulative, totalWeight: total };
  }
  return {
    foldEquityOne,
    foldEquity,
    continueFraction,
    continuing,
    samples: expanded.combos.length
  };
}

// research/swarm-2026-12-01/strat-proto/shared/poker/strength.ts
var PAIR_LABELS = ["Top pair", "Second pair", "Third pair", "Weak pair"];
function kickerLabel(kicker, paired, board) {
  if (kicker < 0) return "";
  const boardRanks = board.map(rankOf);
  const higher = boardRanks.filter((r) => r > kicker && r !== paired).length;
  if (kicker >= 11) return ", top kicker";
  if (higher === 0 && kicker >= 9) return ", good kicker";
  if (kicker <= 6) return ", weak kicker";
  return "";
}
function distinctRanks(cards) {
  const seen = /* @__PURE__ */ new Set();
  for (const c of cards) seen.add(rankOf(c));
  return [...seen].sort((a, b) => b - a);
}
function hasStraight2(mask) {
  const m = (mask << 1 | mask >> 12 & 1) & 16383;
  for (let hi = 13; hi >= 4; hi--) if ((m >> hi - 4 & 31) === 31) return true;
  return false;
}
function analyseStrength(hero, board) {
  const all = [...hero, ...board];
  const score = evaluate(all, all.length);
  const category = categoryOf(score);
  const suitCounts = [0, 0, 0, 0];
  const heroSuits = [0, 0, 0, 0];
  for (const c of all) suitCounts[suitOf(c)]++;
  for (const c of hero) heroSuits[suitOf(c)]++;
  const cardsToCome = Math.max(0, 5 - board.length);
  let flushDraw = "none";
  let flushSuit = -1;
  if (cardsToCome > 0) {
    for (let s = 0; s < 4; s++) {
      if (heroSuits[s] === 0) continue;
      if (suitCounts[s] === 4) {
        flushDraw = "draw";
        flushSuit = s;
      } else if (suitCounts[s] === 3 && cardsToCome >= 2 && flushDraw === "none") {
        flushDraw = "backdoor";
        flushSuit = s;
      }
    }
  }
  if (flushDraw === "draw" && flushSuit >= 0) {
    const heroHasAce = hero.some((c) => suitOf(c) === flushSuit && rankOf(c) === 12);
    if (heroHasAce) flushDraw = "nut-draw";
  }
  if (category >= FLUSH) flushDraw = "none";
  const rankMask = all.reduce((m, c) => m | 1 << rankOf(c), 0);
  let straightCompleters = 0;
  if (category < STRAIGHT && cardsToCome > 0) {
    for (let r = 0; r < 13; r++) {
      if (rankMask & 1 << r) continue;
      if (hasStraight2(rankMask | 1 << r)) straightCompleters++;
    }
  }
  const straightDraw = straightCompleters >= 2 ? "open-ended" : straightCompleters === 1 ? "gutshot" : "none";
  const used = new Set(all);
  const outCards = [];
  if (board.length >= 3 && board.length < 5) {
    for (let c = 0; c < 52; c++) {
      if (used.has(c)) continue;
      const next = [...all, c];
      if (categoryOf(evaluate(next, next.length)) > category) outCards.push(c);
    }
  }
  const boardHigh = board.length ? Math.max(...board.map(rankOf)) : -1;
  const overcards = hero.filter((c) => rankOf(c) > boardHigh).length;
  let usesHoleCards = true;
  if (board.length === 5) {
    usesHoleCards = evaluate(board, 5) < score;
  }
  const madeWithHoleCards = madeByHero(hero, board, score, category);
  const label = describe(hero, board, score, category, {
    flushDraw,
    straightDraw,
    usesHoleCards,
    madeWithHoleCards,
    overcards
  });
  return {
    score,
    category,
    label,
    madeStrength: strengthOf(category, score, board),
    usesHoleCards,
    madeWithHoleCards,
    flushDraw,
    straightDraw,
    overcards,
    outs: outCards.length,
    outCards
  };
}
function boardCategory(board) {
  if (board.length < 3) return -1;
  if (board.length === 5) return categoryOf(evaluate(board, 5));
  const counts = /* @__PURE__ */ new Map();
  for (const c of board) counts.set(rankOf(c), (counts.get(rankOf(c)) ?? 0) + 1);
  let pairs = 0;
  let trips = false;
  let quads = false;
  for (const n of counts.values()) {
    if (n === 4) quads = true;
    else if (n === 3) trips = true;
    else if (n === 2) pairs++;
  }
  if (quads) return QUADS;
  if (trips) return TRIPS;
  if (pairs >= 2) return TWO_PAIR;
  if (pairs === 1) return PAIR;
  return HIGH_CARD;
}
function madeByHero(hero, board, score, category) {
  if (board.length < 3) return true;
  const onBoard = boardCategory(board);
  if (category > onBoard) return true;
  if (category === HIGH_CARD) return false;
  const heroRanks = hero.map(rankOf);
  const a = score >> 16 & 15;
  const b = score >> 12 & 15;
  switch (category) {
    case PAIR:
    case TRIPS:
    case QUADS:
      return heroRanks.includes(a);
    case TWO_PAIR:
    case FULL_HOUSE:
      return heroRanks.includes(a) || heroRanks.includes(b);
    default:
      return board.length === 5 ? evaluate(board, 5) < score : true;
  }
}
function describe(hero, board, score, category, extra) {
  if (board.length === 0) {
    const [a, b] = hero;
    const ra = rankOf(a);
    const rb = rankOf(b);
    if (ra === rb) return `Pocket ${RANKS[ra]}${RANKS[ra]}`;
    const suited = suitOf(a) === suitOf(b) ? "suited" : "offsuit";
    const hi = Math.max(ra, rb);
    const lo = Math.min(ra, rb);
    return `${RANKS[hi]}${RANKS[lo]} ${suited}`;
  }
  const draws = [];
  if (extra.flushDraw === "nut-draw") draws.push("nut flush draw");
  else if (extra.flushDraw === "draw") draws.push("flush draw");
  else if (extra.flushDraw === "backdoor") draws.push("backdoor flush");
  if (extra.straightDraw === "open-ended") draws.push("open-ended straight draw");
  else if (extra.straightDraw === "gutshot") draws.push("gutshot");
  let made;
  const boardRanks = distinctRanks(board);
  const heroHigh = RANKS[Math.max(...hero.map(rankOf))];
  if (category > TWO_PAIR) {
    made = MADE_LABELS[category];
    if (!extra.usesHoleCards) made = `${made} (playing the board)`;
    else if (!extra.madeWithHoleCards) made = `${made} on the board, ${heroHigh} high`;
  } else if (category === TWO_PAIR) {
    const hi = score >> 16 & 15;
    const lo = score >> 12 & 15;
    made = extra.madeWithHoleCards ? `Two pair, ${RANKS[hi]}s and ${RANKS[lo]}s` : `${heroHigh} high on a double-paired board`;
  } else if (category === PAIR && !extra.madeWithHoleCards) {
    made = `${heroHigh} high on a paired board`;
  } else if (category === PAIR) {
    const paired = score >> 16 & 15;
    const kicker = score >> 12 & 15;
    const heroRanks = hero.map(rankOf);
    const isPocket = heroRanks[0] === heroRanks[1] && heroRanks[0] === paired;
    const onBoard = boardRanks.includes(paired);
    if (isPocket) {
      made = paired > boardRanks[0] ? `Overpair, ${RANKS[paired]}s` : `Pocket ${RANKS[paired]}s`;
    } else if (!onBoard) {
      made = `Pair of ${RANKS[paired]}s`;
    } else {
      const idx = boardRanks.indexOf(paired);
      const base = PAIR_LABELS[Math.min(idx, PAIR_LABELS.length - 1)];
      made = base + kickerLabel(kicker, paired, board);
    }
  } else {
    const top = score >> 16 & 15;
    made = extra.overcards >= 2 ? `${RANKS[top]} high, two overcards` : `${RANKS[top]} high`;
  }
  if (draws.length === 0) return made;
  if (category <= HIGH_CARD) return draws[0].charAt(0).toUpperCase() + draws[0].slice(1) + (draws[1] ? ` + ${draws[1]}` : "");
  return `${made} + ${draws.join(" + ")}`;
}
var MADE_LABELS = {
  3: "Three of a kind",
  4: "Straight",
  5: "Flush",
  6: "Full house",
  7: "Four of a kind",
  8: "Straight flush"
};
function strengthOf(category, score, board) {
  if (board.length === 0) return 0;
  const base = [0.08, 0.3, 0.5, 0.68, 0.8, 0.86, 0.93, 0.98, 1][category] ?? 0;
  const k1 = score >> 16 & 15;
  return Math.min(1, base + k1 / 12 * 0.06);
}

// research/swarm-2026-12-01/strat-proto/shared/poker/texture.ts
var STRAIGHT_WINDOWS = (() => {
  const windows = [[12, 0, 1, 2, 3]];
  for (let lo = 0; lo <= 8; lo++) windows.push([lo, lo + 1, lo + 2, lo + 3, lo + 4]);
  return windows;
})();
function analyseTexture(board) {
  if (board.length === 0) {
    return {
      paired: false,
      tripsOnBoard: false,
      monotone: false,
      twoTone: false,
      rainbow: true,
      highRank: -1,
      broadwayHigh: false,
      connectedness: 0,
      wetness: 0,
      aggressorAdvantage: 0
    };
  }
  const rankCounts = /* @__PURE__ */ new Map();
  const suitCounts = [0, 0, 0, 0];
  for (const c of board) {
    rankCounts.set(rankOf(c), (rankCounts.get(rankOf(c)) ?? 0) + 1);
    suitCounts[suitOf(c)]++;
  }
  const maxRankCount = Math.max(...rankCounts.values());
  const maxSuitCount = Math.max(...suitCounts);
  const paired = maxRankCount >= 2;
  const tripsOnBoard = maxRankCount >= 3;
  const monotone = maxSuitCount >= 3;
  const twoTone = !monotone && maxSuitCount === 2;
  const rainbow = maxSuitCount <= 1;
  const ranks = [...rankCounts.keys()];
  const highRank = Math.max(...ranks);
  const broadwayHigh = highRank >= 11;
  let bestWindow = 0;
  for (const window of STRAIGHT_WINDOWS) {
    let n = 0;
    for (const r of window) if (rankCounts.has(r)) n++;
    if (n > bestWindow) bestWindow = n;
  }
  const connectedness = bestWindow >= 4 ? 1 : bestWindow === 3 ? 0.8 : bestWindow === 2 ? 0.35 : 0.05;
  const flushHeat = monotone ? 0.45 : twoTone ? 0.22 : 0;
  const wetness = clamp01(connectedness * 0.55 + flushHeat + (paired ? -0.12 : 0) + (highRank <= 8 ? 0.08 : 0));
  let advantage = 0;
  if (highRank === 12) advantage += 0.38;
  else if (highRank === 11) advantage += 0.3;
  else if (highRank === 10) advantage += 0.18;
  else if (highRank === 9) advantage += 0.08;
  else advantage -= 0.18;
  const middlingCards = ranks.filter((r) => r >= 3 && r <= 8).length;
  advantage -= middlingCards * 0.07;
  advantage -= connectedness * 0.2;
  if (monotone) advantage -= 0.1;
  if (paired && highRank >= 9) advantage += 0.12;
  return {
    paired,
    tripsOnBoard,
    monotone,
    twoTone,
    rainbow,
    highRank,
    broadwayHigh,
    connectedness,
    wetness,
    aggressorAdvantage: Math.max(-1, Math.min(1, advantage))
  };
}
function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
function textureBetFraction(texture, streetsToCome) {
  const base = 0.3 + texture.wetness * 0.55;
  const streetAdjust = streetsToCome === 0 ? -0.05 : 0;
  return Math.max(0.25, Math.min(1, base + streetAdjust));
}
function describeTexture(texture) {
  if (texture.highRank < 0) return "";
  const parts = [];
  if (texture.tripsOnBoard) parts.push("trips on board");
  else if (texture.paired) parts.push("paired");
  if (texture.monotone) parts.push("monotone");
  else if (texture.twoTone) parts.push("two-tone");
  else if (texture.rainbow) parts.push("rainbow");
  parts.push(texture.wetness >= 0.55 ? "wet" : texture.wetness <= 0.3 ? "dry" : "moderate");
  return parts.join(", ");
}

// research/swarm-2026-12-01/strat-proto/shared/poker/decision.ts
function PROTO() {
  return globalThis.__PROTO ?? {};
}
function streetOf(board) {
  if (board.length >= 5) return "river";
  if (board.length === 4) return "turn";
  if (board.length >= 3) return "flop";
  return "preflop";
}
function tuningForStyle(style) {
  return {
    openShift: style === "conservative" ? 1 : style === "aggressive" ? -1 : 0,
    valueGate: style === "conservative" ? 0.68 : style === "aggressive" ? 0.55 : 0.61,
    betMargin: style === "conservative" ? 0.08 : style === "aggressive" ? 0 : 0.03,
    villainTightness: 1,
    isoBase: DEFAULT_ISO_BASE,
    blindDefence: 0,
    raiseSizeSense: 0,
    slowplay: 0,
    trapAwareness: 0,
    exploit: 0,
    fieldSense: 0
  };
}
function dial01(v) {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}
function spotCoin(spot, salt) {
  let h = ((spot.seed ?? 0) ^ salt) >>> 0;
  for (const c of [...spot.hero, ...spot.board]) h = Math.imul(h ^ c + 40503, 34283) + 49842 >>> 0;
  h ^= h >>> 15;
  return (h >>> 8) / 16777216;
}
var DEFAULT_ISO_BASE = 2.5;
function tuningOf(spot) {
  return spot.tuning ?? tuningForStyle(spot.style);
}
function rakeFractionOf(spot, potBB) {
  const rule = spot.rake;
  if (!rule || !(potBB > 0)) return 0;
  return rakeOf(potBB, true, rule) / potBB;
}
function rakeIfUncontestedOf(spot, potBB, street) {
  if (street === "preflop" && spot.rake?.noFlopNoDrop !== false) return 0;
  return rakeFractionOf(spot, potBB);
}
function weightGate(_spot) {
  return 0.5;
}
function valueGate(spot, villains) {
  return Math.min(0.9, tuningOf(spot).valueGate + Math.max(0, villains - 1) * 0.07);
}
function exploitRead(spot) {
  const o = spot.villainObserved;
  if (!o) return null;
  const dial = dial01(tuningOf(spot).exploit);
  if (dial <= 0) return null;
  const weight = readWeight(o.hands) * dial;
  if (!(weight > 0)) return null;
  return { foldToCbet: o.foldToCbet ?? null, weight };
}
function pricedToStack(spot) {
  const behind = spot.heroStackBB;
  const excess = spot.toCallBB - behind;
  if (!Number.isFinite(behind) || behind < 0 || !(excess > 0.01)) return spot;
  return { ...spot, toCallBB: behind, potBB: Math.max(0, spot.potBB - excess) };
}
function decide(rawSpot) {
  const started = Date.now();
  const spot = pricedToStack(rawSpot);
  const street = streetOf(spot.board);
  const strength = analyseStrength(spot.hero, spot.board);
  return street === "preflop" ? decidePreflop(spot, strength, started) : decidePostflop(spot, street, strength, started);
}
var SET_MINE_RATIO = 18;
var SET_MINE_MIN_BEHIND_BB = 25;
function startEffectiveOf(spot, eff, committed) {
  const rebuilt = eff + committed;
  const recorded = spot.startEffectiveBB;
  return typeof recorded === "number" && Number.isFinite(recorded) && recorded > rebuilt ? recorded : rebuilt;
}
var COMMIT_TRIGGER_FRAC = 0.4;
var COMMIT_MIN_BB = 25;
var PREFLOP_COMMIT_RANGE = parseRange("AA,KK,QQ,JJ,AKs,AKo", "preflop stack-off value");
var JAM_PREMIUM = parseRange("AA,KK,QQ,AKs,AKo", "4-bet-jam value");
function commitFloor(toCall, pot, eff, foldsRemain = false) {
  const rest = Math.max(0, eff);
  const breakeven = rest > 0 ? rest / Math.max(0.01, pot + 2 * rest - Math.min(toCall, rest)) : 0;
  const incremental = potOdds(toCall, pot) + 0.03;
  if (!foldsRemain) return Math.max(incremental, breakeven);
  return Math.max(incremental, (incremental + breakeven) / 2);
}
function commitBandOk(strength, startEff, villains, wetness) {
  if (!strength.madeWithHoleCards) return false;
  if (strength.category >= 3) return true;
  const topPairPlus = strength.category >= 2 || /^(Overpair|Top pair)/.test(strength.label);
  if (startEff <= 40) return topPairPlus;
  if (startEff <= 100) {
    if (strength.category >= 2) return true;
    return villains === 1 && wetness < 0.55 && /^(Overpair|Top pair)/.test(strength.label);
  }
  return villains === 1 ? strength.category >= 2 : strength.category >= 3;
}
function behindTighten(read, dial) {
  const d = dial01(dial);
  if (d <= 0 || !read || read.players < 2) return 0;
  const seats = read.vpip >= 0.5 ? 2 : read.vpip >= 0.38 ? 1 : 0;
  return Math.round(seats * d);
}
function readRanges(blended, villains, spot, chartInput) {
  if (villains <= 1 || !spot.villainObserved) return new Array(villains).fill(blended);
  const chartOnly = estimateVillainRange({ ...chartInput, observed: null });
  return Array.from({ length: villains }, (_, i) => i === 0 ? blended : chartOnly);
}
function decidePreflop(spot, strength, started) {
  const [a, b] = spot.hero;
  const gate = weightGate(spot);
  const reasons = [];
  const alternatives = [];
  const eff = spot.effectiveStackBB;
  const pot = spot.potBB;
  const toCall = spot.toCallBB;
  const dead = spot.deadBB ?? 1.5;
  const required = potOdds(toCall, pot);
  const committed = Math.max(0, spot.committedBB ?? 0);
  const startEff = startEffectiveOf(spot, eff, committed);
  const commitCall = toCall > 0 && committed + toCall >= COMMIT_MIN_BB && committed + toCall >= COMMIT_TRIGGER_FRAC * Math.max(1, startEff);
  const raiseNumber = Math.max(spot.preflopRaises ?? 0, spot.facingThreeBet ? 2 : 1);
  const inFront = Math.max(committed, spot.position === "BB" ? 1 : spot.position === "SB" ? 0.5 : 0);
  let action = "FOLD";
  let sizeBB = 0;
  let chartName = "";
  let chartWeight = 0;
  const facingRaise = spot.facingPreflopRaise || spot.position === "BB" && toCall > 0;
  const jam = !facingRaise ? shoveRange(spot.position, spot.seats, eff) : null;
  const reJamDepth = facingRaise && !spot.facingThreeBet && eff <= 15;
  if (jam) {
    chartWeight = weightOf(jam, a, b);
    chartName = jam.label;
    if (chartWeight >= gate) {
      action = "ALL-IN";
      sizeBB = eff;
      reasons.push(`${eff.toFixed(0)}bb effective \u2014 this is a jam-or-fold stack, and ${strength.label} is in the ${chartName} range.`);
    } else {
      reasons.push(`${eff.toFixed(0)}bb effective is jam-or-fold territory, and ${strength.label} is outside the jamming range.`);
    }
  } else if (reJamDepth) {
    const charts = vsRaiseCharts(spot.position, spot.villainPosition ?? "CO", spot.seats, tuningOf(spot).blindDefence);
    const reJam = unionRange(charts.threeBet, charts.call, "Re-jam");
    chartName = reJam.label;
    chartWeight = weightOf(reJam, a, b);
    if (chartWeight >= gate) {
      action = "ALL-IN";
      sizeBB = eff;
      reasons.push(
        `${eff.toFixed(0)}bb effective facing a raise \u2014 raising to anything short of all-in leaves a stack too small to fold with, so ${strength.label} goes in.`
      );
      alternatives.push({ action: "FOLD", sizeBB: 0, ev: 0 });
    } else {
      reasons.push(`${eff.toFixed(0)}bb effective is re-jam-or-fold, and ${strength.label} is outside that range.`);
    }
  } else if (spot.facingThreeBet) {
    const charts = vsThreeBetCharts();
    const fourBetW = weightOf(charts.threeBet, a, b);
    const callW = weightOf(charts.call, a, b);
    chartName = "4-bet chart";
    chartWeight = Math.max(fourBetW, callW);
    if (fourBetW >= gate) {
      action = "RAISE";
      const threeBetTo = toCall + inFront;
      const target = clampBet(threeBetTo * 2.3, toCall * 2, eff);
      let size = commitSize(target, eff, pot + toCall * 4.6);
      if (size >= eff && startEff > 40 && (spot.villains > 1 || weightOf(JAM_PREMIUM, a, b) < gate)) size = target;
      sizeBB = tidyBet(size);
      reasons.push(`${strength.label} is a ${raiseNumber + 1}-bet against a ${raiseNumber}-bet at this depth.`);
      alternatives.push({ action: "CALL", sizeBB: toCall, ev: 0, note: "flatting keeps their bluffs in" });
    } else if (callW >= gate) {
      action = "CALL";
      sizeBB = toCall;
      reasons.push(
        `${strength.label} plays well enough postflop to call the ${raiseNumber}-bet, but is not strong enough to ${raiseNumber + 1}-bet.`
      );
    } else {
      reasons.push(`${strength.label} is not in the continuing range against a ${raiseNumber}-bet.`);
    }
  } else if (facingRaise) {
    const raiser = spot.villainPosition ?? "CO";
    const charts = vsRaiseCharts(spot.position, raiser, spot.seats, tuningOf(spot).blindDefence);
    const threeBetW = weightOf(charts.threeBet, a, b);
    const sizeSense = Math.max(0, Math.min(1, tuningOf(spot).raiseSizeSense));
    const openTo = toCall + inFront;
    const oversize = Math.max(0, openTo - 2.5) / 2.5;
    const flatDiscount = sizeSense > 0 ? Math.max(0, 1 - sizeSense * oversize) : 1;
    const callW = weightOf(charts.call, a, b) * flatDiscount;
    chartName = charts.threeBet.label;
    chartWeight = Math.max(threeBetW, callW);
    const ip = isInPosition(spot.position, raiser, spot.seats);
    if (threeBetW >= gate) {
      action = "RAISE";
      const openTo2 = toCall + inFront;
      const callers = Math.max(0, Math.min(3, Math.round((pot - dead - openTo2) / Math.max(1, openTo2))));
      const target = clampBet(openTo2 * (ip ? 4 : 5) + callers * openTo2, toCall * 2, eff);
      let size = commitSize(target, eff, pot + target * 2);
      if (size >= eff && startEff > 40 && (spot.villains > 1 || weightOf(JAM_PREMIUM, a, b) < gate)) size = target;
      sizeBB = tidyBet(size);
      reasons.push(
        `${strength.label} 3-bets here${threeBetW < 0.9 ? ` (a ${(threeBetW * 100).toFixed(0)}% frequency hand \u2014 mix in a call sometimes)` : ""}.`
      );
      if (callW >= gate) alternatives.push({ action: "CALL", sizeBB: toCall, ev: 0, note: "the mixed alternative" });
    } else if (callW >= gate) {
      action = "CALL";
      sizeBB = toCall;
      reasons.push(
        ip ? `${strength.label} flats in position \u2014 you realise your equity and keep their range wide.` : `${strength.label} defends here, but out of position it is a call rather than a 3-bet.`
      );
      if (flatDiscount < 1) {
        reasons.push(
          `A ${openTo.toFixed(1)}bb open is ${(oversize * 100).toFixed(0)}% bigger than a standard one, so the flatting range is ${(flatDiscount * 100).toFixed(0)}% of its usual width \u2014 this hand still clears it.`
        );
      }
    } else if (flatDiscount < 1 && weightOf(charts.call, a, b) >= gate) {
      reasons.push(
        `${strength.label} is in the flatting range against a standard open, but this one is ${openTo.toFixed(1)}bb \u2014 too big to call out of a range that has to make its money postflop. Folding rather than paying a premium to see a flop.`
      );
      alternatives.push({ action: "CALL", sizeBB: toCall, ev: 0, note: "the chart line, which cannot see the raise size" });
    } else {
      reasons.push(`${strength.label} is outside the defending range against a ${raiser} open.`);
    }
  } else {
    const looseBehind = behindTighten(spot.behindRead, tuningOf(spot).fieldSense ?? 0);
    const rfi = openRange(spot.position, spot.seats, tuningOf(spot).openShift + looseBehind);
    chartWeight = weightOf(rfi, a, b);
    chartName = rfi.label;
    const limpers = toCall > 0 ? Math.max(0, Math.min(3, Math.round(pot - dead))) : 0;
    if (chartWeight >= gate) {
      action = "RAISE";
      const positionBump = spot.position === "SB" ? 0.5 : 0;
      const base = limpers > 0 ? tuningOf(spot).isoBase : Number(PROTO().openSize) || 2.5;
      const openSize = base + positionBump;
      sizeBB = tidyBet(clampBet(openSize + limpers, 2, eff));
      reasons.push(
        limpers > 0 ? `${strength.label} raises over the limp${limpers > 1 ? "s" : ""} \u2014 ${sizeBB}bb charges every caller instead of inviting the field along.` : `${strength.label} is a standard open from ${spot.position} (${(rangePercent(rfi) * 100).toFixed(0)}% range).`
      );
      if (looseBehind > 0) {
        reasons.push(
          `The ${spot.behindRead.players} readable players behind average ${(spot.behindRead.vpip * 100).toFixed(0)}% VPIP, so this opens ${looseBehind} seat${looseBehind > 1 ? "s" : ""} tighter \u2014 a raise here rarely wins the blinds and usually plays multiway.`
        );
      }
      if (chartWeight < 0.95) {
        alternatives.push({
          action: toCall > 0 ? "FOLD" : "CHECK",
          sizeBB: 0,
          ev: 0,
          note: `opened ${(chartWeight * 100).toFixed(0)}% of the time`
        });
      }
    } else if (spot.position === "BB" && toCall <= 0) {
      const bbLimpers = Math.max(0, Math.min(4, Math.round(pot - dead)));
      const iso = vsRaiseCharts("BB", "CO", spot.seats, tuningOf(spot).blindDefence).threeBet;
      const isoW = weightOf(iso, a, b);
      if (bbLimpers > 0 && isoW >= gate) {
        action = "RAISE";
        chartName = iso.label;
        chartWeight = isoW;
        sizeBB = tidyBet(clampBet(4 + bbLimpers, 2, eff));
        reasons.push(`${strength.label} raises the limp${bbLimpers > 1 ? "s" : ""} from the big blind \u2014 limpers pay to see their flop.`);
        alternatives.push({ action: "CHECK", sizeBB: 0, ev: 0, note: "take the free flop instead" });
      } else {
        action = "CHECK";
        reasons.push("No raise to you in the big blind \u2014 take the free flop.");
      }
    } else {
      reasons.push(
        `${strength.label} is not in the ${(rangePercent(rfi) * 100).toFixed(0)}% opening range from ${spot.position}` + (looseBehind > 0 ? ` \u2014 tightened ${looseBehind} seat${looseBehind > 1 ? "s" : ""} for the ${(spot.behindRead.vpip * 100).toFixed(0)}%-VPIP field behind` : "") + "."
      );
    }
  }
  const villainRange = estimateVillainRange({
    position: spot.villainPosition ?? null,
    seats: spot.seats,
    wasPreflopAggressor: facingRaise,
    calledPreflop: spot.villainCalledPreflop,
    observed: spot.villainObserved ?? null,
    streetAggression: 0,
    betToPot: 0,
    // The raise's size, which the preflop range model never saw before: a
    // 2.5bb open and a 37bb limp-raise were the same “opening range”, and
    // 54s once called 37bb off the back of that. betToPotRatio handles the
    // bet-inclusive pot convention.
    raiseToPot: facingRaise && toCall > 0 ? betToPotRatio(toCall, pot) : 0,
    raiseNumber,
    street: "preflop"
  });
  const eq = handEquity(spot.hero, [], Math.max(1, spot.villains), {
    iterations: spot.simIterations ?? 6e3,
    seed: spot.seed,
    // The read belongs to the player it is about. See `readRanges`.
    villainRanges: readRanges(villainRange, Math.max(1, spot.villains), spot, {
      position: spot.villainPosition ?? null,
      seats: spot.seats,
      wasPreflopAggressor: facingRaise,
      calledPreflop: spot.villainCalledPreflop,
      streetAggression: 0,
      betToPot: 0,
      raiseToPot: facingRaise && toCall > 0 ? betToPotRatio(toCall, pot) : 0,
      raiseNumber,
      street: "preflop"
    }),
    timeBudgetMs: 120
  });
  if (action === "CALL" && facingRaise && toCall > 4.5 && !reJamDepth && eq.equity < required - 0.02) {
    action = "FOLD";
    sizeBB = 0;
    reasons.push(
      `The chart calls here, but a raise this size represents ${(rangePercent(villainRange) * 100).toFixed(1)}% of hands and ${strength.label} wins ${(eq.equity * 100).toFixed(1)}% against that \u2014 short of the ${(required * 100).toFixed(0)}% price. Folding.`
    );
    alternatives.push({ action: "CALL", sizeBB: toCall, ev: 0, note: "the chart line, priced against an ordinary raise" });
  }
  if (action === "CALL" && spot.position === "BB" && facingRaise && !spot.facingThreeBet && !reJamDepth && toCall > (Number(PROTO().bbVetoFloor) || 2.5) && toCall <= 4.5 && !PROTO().noBBVeto && eq.equity * 0.8 < required - 0.02) {
    action = "FOLD";
    sizeBB = 0;
    reasons.push(
      `A raise to ${(toCall + inFront).toFixed(1)}bb is big enough that ${strength.label} does not hold its price out of the big blind \u2014 ${(eq.equity * 100).toFixed(1)}% equity realises to about ${(eq.equity * 80).toFixed(0)}% from out of position, against a ${(required * 100).toFixed(0)}% price. Folding.`
    );
    alternatives.push({ action: "CALL", sizeBB: toCall, ev: 0, note: "the chart line, which cannot see the raise size" });
  }
  if (action === "FOLD" && spot.position === "BB" && facingRaise && !spot.facingThreeBet && !reJamDepth && required <= 0.3 && !PROTO().noBBPriceDefend && eq.equity * 0.8 >= required + 0.02) {
    action = "CALL";
    sizeBB = toCall;
    reasons.push(
      `Getting ${(required * 100).toFixed(0)}% on the call with ${(eq.equity * 100).toFixed(1)}% equity \u2014 the price makes this a defend even though the chart lets it go.`
    );
  } else if (action === "FOLD" && spot.position === "BB" && facingRaise && required <= 0.25) {
    reasons.push(`You are getting ${(required * 100).toFixed(0)}% \u2014 closing the action this cheaply is close, but this hand plays too badly out of position to defend profitably.`);
  }
  const setMineBehind = Math.max(0, eff - toCall);
  if (action === "FOLD" && spot.facingThreeBet && rankOf(a) === rankOf(b) && toCall > 0 && setMineBehind >= SET_MINE_MIN_BEHIND_BB && setMineBehind >= toCall * SET_MINE_RATIO) {
    action = "CALL";
    sizeBB = toCall;
    reasons.push(
      `${strength.label} is not in the chart's continuing range, but ${toCall.toFixed(1)}bb to call with ${setMineBehind.toFixed(0)}bb behind is ${(setMineBehind / toCall).toFixed(0)}:1 \u2014 set-mining odds. Calling to flop a set, and folding when it misses.`
    );
    alternatives.push({ action: "FOLD", sizeBB: 0, ev: 0, note: "the chart line" });
  }
  let reportedEq = null;
  let reportedRequired = null;
  if (action === "CALL" && commitCall) {
    const floor = commitFloor(toCall, pot, eff);
    const vsValue = handEquity(spot.hero, [], 1, {
      iterations: Math.max(2e3, Math.round((spot.simIterations ?? 6e3) / 2)),
      seed: spot.seed,
      villainRanges: [PREFLOP_COMMIT_RANGE],
      timeBudgetMs: 120
    });
    if (vsValue.equity < floor) {
      action = "FOLD";
      sizeBB = 0;
      reportedEq = vsValue;
      reportedRequired = floor;
      reasons.push(
        `This call puts ${(committed + toCall).toFixed(0)}bb of a ${startEff.toFixed(0)}bb stack in. Money this big from this pool is ${PREFLOP_COMMIT_RANGE.label} \u2014 ${strength.label} wins ${(vsValue.equity * 100).toFixed(0)}% against that and needs ${(floor * 100).toFixed(0)}%. Folding, whatever the chart said about a smaller pot.`
      );
    }
  }
  let ev;
  if (action === "CALL") {
    ev = evCall(eq.equity, pot, toCall, rakeFractionOf(spot, pot + toCall));
    reasons.push(`${(eq.equity * 100).toFixed(1)}% equity against their range, needing ${(required * 100).toFixed(0)}% to call.`);
    alternatives.push({ action: "FOLD", sizeBB: 0, ev: 0 });
  } else if (action === "FOLD") {
    ev = 0;
  } else {
    ev = eq.equity * (pot + sizeBB) - (1 - eq.equity) * sizeBB;
    alternatives.push({ action: "FOLD", sizeBB: 0, ev: 0 });
  }
  return finish(
    spot,
    "preflop",
    action,
    sizeBB,
    reportedEq ?? eq,
    reportedRequired ?? required,
    ev,
    strength,
    villainRange,
    reasons,
    alternatives,
    started,
    chartName,
    chartWeight
  );
}
function realisationFactor(inPosition, streetsToCome) {
  if (streetsToCome <= 0) return 1;
  const base = inPosition === true ? 0.97 : inPosition === null ? 0.9 : 0.84;
  return streetsToCome === 1 ? base + (1 - base) * 0.45 : base;
}
function calledRealisationFactor(inPosition, streetsToCome) {
  if (streetsToCome <= 0) return 1;
  const base = inPosition === true ? 0.82 : inPosition === null ? 0.75 : 0.68;
  return streetsToCome === 1 ? base + (1 - base) * 0.45 : base;
}
function aheadOfCallersFactor(rawEqCalled, factor) {
  if (rawEqCalled <= 0.5) return factor;
  const t = Math.min(1, (rawEqCalled - 0.5) / 0.1);
  return factor + (1 - factor) * t;
}
function decidePostflop(spot, street, strength, started) {
  const pot = Math.max(0.01, spot.potBB);
  const toCall = Math.max(0, spot.toCallBB);
  const eff = Math.max(0, spot.effectiveStackBB);
  const required = potOdds(toCall, pot);
  const committed = Math.max(0, spot.committedBB ?? 0);
  const startEff = startEffectiveOf(spot, eff, committed);
  const commitCall = toCall > 0 && committed + toCall >= COMMIT_MIN_BB && committed + toCall >= COMMIT_TRIGGER_FRAC * Math.max(1, startEff);
  const betToPot = betToPotRatio(toCall, pot);
  const reasons = [];
  const alternatives = [];
  const villainRange = estimateVillainRange({
    position: spot.villainPosition ?? null,
    seats: spot.seats,
    wasPreflopAggressor: spot.villainWasAggressor,
    calledPreflop: spot.villainCalledPreflop,
    calledThreeBet: spot.villainCalledThreeBet ?? false,
    streetAggression: spot.villainAggression,
    observed: spot.villainObserved ?? null,
    betToPot,
    street,
    villainChecked: spot.villainActedThisStreet
  });
  const villains = Math.max(1, spot.villains);
  const exploitReadHere = exploitRead(spot);
  const bettingInput = toCall > 0 && spot.board.length >= 3 ? {
    villain: estimateVillainRange({
      position: spot.villainPosition ?? null,
      seats: spot.seats,
      wasPreflopAggressor: spot.villainWasAggressor,
      calledPreflop: spot.villainCalledPreflop,
      calledThreeBet: spot.villainCalledThreeBet ?? false,
      streetAggression: spot.villainAggression,
      observed: spot.villainObserved ?? null,
      betToPot,
      street,
      ignoreStreetAction: true
    }),
    hero: spot.hero,
    board: spot.board,
    betToPot,
    streetsToCome: 5 - spot.board.length,
    // A bet that puts a stack in is value nearly every time this pool
    // makes it, whatever fraction of the pot the arithmetic says it was
    // — and a bet that *commits* hero's stack is priced the same way.
    // The flop used to be exempt outright, which priced deep flop jams
    // against the wide arrival range; the exemption survives only for
    // short stacks, where a flop jam genuinely is wide — overcards,
    // draws, any pair — and honest-ranging it would fold the hands a
    // short stack lives on.
    jam: toCall >= eff * 0.9 && (street !== "flop" || startEff > 40) || commitCall,
    // How much of hero's stack this costs, which is the other half of what
    // makes a raise frightening. The two biggest losses in 1,805 recorded
    // hands were raises taking 84% and 56% of the stack that both slipped
    // under the `jam` threshold above and were priced as ordinary raises.
    stackFraction: eff > 0 ? toCall / eff : 0,
    // How many streets they have now bet into hero. The single largest
    // replicating leak in the corpus is hero calling these down one
    // street at a time, each call priced as though it were the first.
    barrels: spot.villainBarrels ?? 0,
    // A raise over a bet gets the raise treatment — tighter value,
    // near-zero bluffs — so the equity on the HUD is the equity the
    // decision actually uses. Short stacks are exempt for the same
    // reason as flop jams: a 25bb check-raise is genuinely wide.
    raise: spot.villainAggression >= 2 && startEff > 40,
    // 1 is the full narrowing. Lower keeps the bettor's range wider, which
    // is the dial between "a bet means a hand" and "this pool bets a lot".
    tightness: tuningOf(spot).villainTightness,
    // How many players the bet was made into — the crowd squeezes both
    // the value width and (much harder) the bluff share.
    villains
  } : null;
  let carried = null;
  if (PROTO().carry && villains === 1 && spot.board.length >= 4 && spot.heroPriorBets && spot.heroPriorBets.length) {
    const arrival = estimateVillainRange({
      position: spot.villainPosition ?? null,
      seats: spot.seats,
      wasPreflopAggressor: spot.villainWasAggressor,
      calledPreflop: spot.villainCalledPreflop,
      calledThreeBet: spot.villainCalledThreeBet ?? false,
      streetAggression: spot.villainAggression,
      observed: spot.villainObserved ?? null,
      betToPot,
      street,
      ignoreStreetAction: true
    });
    let cur = expandRange(arrival, [...spot.hero, ...spot.board]);
    const floorW = cur.totalWeight * (Number(PROTO().carryFloor) || 0.05);
    for (const b of spot.heroPriorBets) {
      if (b.boardLen >= spot.board.length) continue;
      const then = spot.board.slice(0, b.boardLen);
      const bar = continueBar(b.betToPot);
      const combos = [];
      const weights = [];
      let total = 0;
      for (let i = 0; i < cur.combos.length; i++) {
        const [x, y] = cur.combos[i];
        if (continueValue(x, y, then, 5 - then.length) < bar - 1e-9) continue;
        combos.push(cur.combos[i]);
        weights.push(cur.weights[i]);
        total += cur.weights[i];
      }
      if (combos.length < 6 || total < floorW) continue;
      const cumulative = new Float64Array(weights.length);
      let run = 0;
      for (let i = 0; i < weights.length; i++) {
        run += weights[i];
        cumulative[i] = run;
      }
      cur = { combos, weights, cumulative, totalWeight: run };
    }
    carried = cur.combos.length ? cur : null;
  }
  const bettingExpansion = bettingInput ? bettingRange(carried ? { ...bettingInput, expanded: carried } : bettingInput) : null;
  const expansions = bettingExpansion ? Array.from({ length: villains }, (_, i) => i === 0 ? bettingExpansion : null) : carried ? [carried] : void 0;
  let mainRanges = readRanges(villainRange, villains, spot, {
    position: spot.villainPosition ?? null,
    seats: spot.seats,
    wasPreflopAggressor: spot.villainWasAggressor,
    calledPreflop: spot.villainCalledPreflop,
    calledThreeBet: spot.villainCalledThreeBet ?? false,
    streetAggression: spot.villainAggression,
    betToPot,
    street
  });
  if (PROTO().mwOthers && villains >= 2 && bettingInput) {
    mainRanges = mainRanges.map((r, i) => i === 0 ? r : bettingInput.villain);
  }
  const eqResult = handEquity(spot.hero, spot.board, villains, {
    iterations: spot.simIterations ?? 15e3,
    seed: spot.seed,
    // The read belongs to the player it is about, exactly as the betting
    // expansion above belongs to the player who bet. See `readRanges`.
    villainRanges: mainRanges,
    villainExpansions: expansions,
    timeBudgetMs: 350
  });
  const eq = eqResult.equity;
  const spr2 = spr(eff, pot);
  const gate = valueGate(spot, villains);
  const strongDraw = strength.flushDraw === "draw" || strength.flushDraw === "nut-draw" || strength.straightDraw === "open-ended";
  const anyDraw = strongDraw || strength.straightDraw === "gutshot" || strength.flushDraw === "backdoor";
  const streetsToCome = 5 - spot.board.length;
  const texture = analyseTexture(spot.board);
  const inPosition = spot.villainPosition ? isInPosition(spot.position, spot.villainPosition, spot.seats) : null;
  const realisation = realisationFactor(inPosition, streetsToCome);
  const calledRealisation = calledRealisationFactor(inPosition, streetsToCome);
  const equityWhenCalled = (model) => {
    if (!model.continuing) return eq;
    if (PROTO().mwCalled && villains >= 2) {
      const c = Math.max(0.02, Math.min(0.98, model.continueFraction));
      let num = 0;
      let den = 0;
      let comb = 1;
      for (let k = 1; k <= villains; k++) {
        comb = comb * (villains - k + 1) / k;
        const p = comb * Math.pow(c, k) * Math.pow(1 - c, villains - k);
        if (p < 0.02 && k > 1) continue;
        const r2 = handEquity(spot.hero, spot.board, k, {
          iterations: Math.max(1500, Math.round((spot.simIterations ?? 15e3) / 5)),
          seed: spot.seed,
          villainExpansions: new Array(k).fill(model.continuing),
          timeBudgetMs: 80
        });
        if (r2.samples <= 0) continue;
        num += p * r2.equity;
        den += p;
      }
      if (den > 0) return num / den;
    }
    const r = handEquity(spot.hero, spot.board, villains, {
      iterations: Math.max(2e3, Math.round((spot.simIterations ?? 15e3) / 4)),
      seed: spot.seed,
      villainExpansions: new Array(villains).fill(model.continuing),
      timeBudgetMs: 120
    });
    return r.samples > 0 ? r.equity : eq;
  };
  const plan = (total, potIfFolded, ratio, fraction) => {
    const model = modelResponse({
      villain: villainRange,
      // `carry: "eq"` keeps the shipping fold-equity split and only prices
      // hero's own equity (and what is faced) against the carried range.
      ...carried && toCall <= 0 && PROTO().carry !== "eq" ? { expanded: carried } : {},
      hero: spot.hero,
      board: spot.board,
      betToPot: ratio,
      villains,
      observedFold: exploitReadHere && exploitReadHere.foldToCbet != null ? { foldToCbet: exploitReadHere.foldToCbet, hands: spot.villainObserved?.hands ?? 0, weight: exploitReadHere.weight } : null
    });
    const raw = equityWhenCalled(model);
    const eqCalled = realiseEquity(raw, aheadOfCallersFactor(raw, calledRealisation));
    let evMulti = null;
    if (PROTO().mwCalled === "ev" && villains >= 2 && toCall <= 0 && model.continuing) {
      const c = Math.max(0.02, Math.min(0.98, model.continueFraction));
      let acc = 0;
      let den = 0;
      let comb = 1;
      for (let k = 1; k <= villains; k++) {
        comb = comb * (villains - k + 1) / k;
        const p = comb * Math.pow(c, k) * Math.pow(1 - c, villains - k);
        if (p < 0.02 && k > 1) continue;
        const r = handEquity(spot.hero, spot.board, k, {
          iterations: Math.max(1500, Math.round((spot.simIterations ?? 15e3) / 5)),
          seed: spot.seed,
          villainExpansions: new Array(k).fill(model.continuing),
          timeBudgetMs: 80
        });
        if (r.samples <= 0) continue;
        const e = realiseEquity(r.equity, aheadOfCallersFactor(r.equity, calledRealisation));
        const rk = rakeFractionOf(spot, potIfFolded + total * (k + 1));
        acc += p * (e * (potIfFolded + k * total) * (1 - rk) - (1 - e) * total);
        den += p;
      }
      if (den > 0) {
        evMulti = model.foldEquity * potIfFolded * (1 - rakeIfUncontestedOf(spot, potIfFolded, street)) + (1 - model.foldEquity) * (acc / den);
      }
    }
    return {
      total,
      ev: evMulti ?? evBet(
        total,
        potIfFolded,
        model.foldEquity,
        eqCalled,
        rakeFractionOf(spot, potIfFolded + total * 2),
        rakeIfUncontestedOf(spot, potIfFolded, street)
      ),
      foldEquity: model.foldEquity,
      eqCalled: raw,
      fraction
    };
  };
  let action;
  let sizeBB = 0;
  let ev = 0;
  let chosenModel = null;
  if (toCall > 0) {
    const evC = evCall(realiseEquity(eq, realisation), pot, toCall, rakeFractionOf(spot, pot + toCall));
    const raiseTarget = clampBet(toCall + 0.65 * (pot + 2 * toCall), toCall * 2, eff);
    const raiseTo = tidyBet(commitSize(raiseTarget, eff, pot + raiseTarget * 2));
    const raisePlan = plan(raiseTo, pot, betToPotRatio(raiseTo - toCall, pot + raiseTo), raiseTo / pot);
    const evR = raisePlan.ev;
    const bandOk = commitBandOk(strength, startEff, villains, texture.wetness);
    const commitFloorEq = commitCall ? commitFloor(toCall, pot, eff, streetsToCome >= 2 && toCall < eff) : 0;
    const commitBlocked = commitCall && (eq < commitFloorEq || !bandOk && eq < commitFloorEq + 0.05);
    const facingRaiseHere = spot.villainAggression >= 2 && toCall >= 5;
    const raiseBandOk = strength.madeWithHoleCards && (startEff <= 25 ? strength.category >= 2 || /^(Overpair|Top pair)/.test(strength.label) : villains === 1 ? strength.category >= 2 : strength.category >= 3);
    const honestBlocked = facingRaiseHere && !raiseBandOk && !strongDraw && eq < required + 0.1;
    let barrelBlocked = false;
    let trapBlocked = false;
    const barrelsIn = spot.villainBarrels ?? 0;
    const trapSense = Math.max(0, Math.min(1, tuningOf(spot).trapAwareness));
    const nutted = strength.category >= 6 || strength.category >= 4 && texture.wetness < 0.45;
    const trapEligible = trapSense > 0 && !nutted && !strongDraw && strength.category >= 2 && toCall >= Math.max(3, pot * 0.25) && (spot.villainAggression >= 2 || barrelsIn >= 1);
    const trapFloor = trapSense * (strength.category >= 4 ? 0.3 : strength.category >= 3 ? 0.38 : 0.45);
    if (trapEligible && bettingInput) {
      const valueSlice = bettingRange({ ...bettingInput, valueOnly: true });
      if (valueSlice) {
        const vsValue = handEquity(spot.hero, spot.board, villains, {
          iterations: Math.max(2e3, Math.round((spot.simIterations ?? 15e3) / 4)),
          seed: spot.seed,
          villainRanges: readRanges(villainRange, villains, spot, {
            position: spot.villainPosition ?? null,
            seats: spot.seats,
            wasPreflopAggressor: spot.villainWasAggressor,
            calledPreflop: spot.villainCalledPreflop,
            calledThreeBet: spot.villainCalledThreeBet ?? false,
            streetAggression: spot.villainAggression,
            betToPot,
            street
          }),
          villainExpansions: Array.from({ length: villains }, (_, i) => i === 0 ? valueSlice : null),
          timeBudgetMs: 120
        });
        if (vsValue.samples > 0 && vsValue.equity < trapFloor) {
          trapBlocked = true;
          reasons.push(
            `${strength.label} looks strong, but against the value half of this line it wins only ${(vsValue.equity * 100).toFixed(1)}% \u2014 ${villains === 1 ? "this player" : "somebody here"} is representing a hand that has it beaten, and the board supports the story. Getting out while it is cheap.`
          );
          alternatives.push({ action: "CALL", sizeBB: toCall, ev: 0, note: "the price-only line" });
        }
      }
    }
    if (!trapBlocked && !commitBlocked && !honestBlocked && barrelsIn >= 2 && toCall >= 4 && strength.category <= 1 && !strongDraw && bettingInput) {
      const valueSlice = bettingRange({ ...bettingInput, valueOnly: true });
      if (valueSlice) {
        const vsValue = handEquity(spot.hero, spot.board, villains, {
          iterations: Math.max(2e3, Math.round((spot.simIterations ?? 15e3) / 4)),
          seed: spot.seed,
          villainRanges: readRanges(villainRange, villains, spot, {
            position: spot.villainPosition ?? null,
            seats: spot.seats,
            wasPreflopAggressor: spot.villainWasAggressor,
            calledPreflop: spot.villainCalledPreflop,
            calledThreeBet: spot.villainCalledThreeBet ?? false,
            streetAggression: spot.villainAggression,
            betToPot,
            street
          }),
          villainExpansions: Array.from({ length: villains }, (_, i) => i === 0 ? valueSlice : null),
          timeBudgetMs: 120
        });
        if (vsValue.samples > 0 && vsValue.equity < required * 0.6) {
          barrelBlocked = true;
          reasons.push(
            `Barrel ${barrelsIn}: against the value half of this line ${strength.label} wins only ${(vsValue.equity * 100).toFixed(1)}% \u2014 the call is funded entirely by modelled bluffs this pool does not make. Folding.`
          );
        }
      }
    }
    const commitRaise = committed + raiseTo >= Math.max(COMMIT_MIN_BB, COMMIT_TRIGGER_FRAC * Math.max(1, startEff));
    const canRaiseForValue = eq >= gate + 0.04 && strength.category >= 2 && // Raising a hand the value slice has beaten is the same mistake as
    // calling it, only more expensive.
    !trapBlocked && // A value raise that commits the stack has to actually want the call.
    !(commitRaise && !bandOk && raisePlan.eqCalled < 0.45);
    const canSemiBluff = strongDraw && streetsToCome >= 1 && spot.style !== "conservative" && evR > evC && raisePlan.foldEquity >= (raiseTo >= eff ? 0.35 : 0.25) && // Deep stacks do not get semi-bluff-jammed into this pool, and no
    // semi-bluff risks multiples of the pot on fold equity against players
    // who call inelastically — Qh8h once jammed 115bb into a 42bb pot at
    // 47%, the single biggest recorded loss.
    !(startEff > 100 && raiseTo >= eff * 0.9) && !(commitRaise && raiseTo > pot * 1.5 && raisePlan.eqCalled < 0.5);
    if (eff <= 0.01) {
      action = "CALL";
      sizeBB = toCall;
      ev = evC;
      reasons.push("You are already all-in for less \u2014 this is a call by default.");
    } else if (canRaiseForValue && evR > evC) {
      action = raiseTo >= eff ? "ALL-IN" : "RAISE";
      sizeBB = Math.min(raiseTo, eff);
      ev = evR;
      chosenModel = { foldEquity: raisePlan.foldEquity, eqCalled: raisePlan.eqCalled };
      reasons.push(`${strength.label} is ahead of their betting range ${(eq * 100).toFixed(1)}% of the time \u2014 raise for value.`);
      reasons.push(
        `Raising still gets called by ${((1 - raisePlan.foldEquity) * 100).toFixed(0)}% of it, and you beat that ${(raisePlan.eqCalled * 100).toFixed(0)}% of the time.`
      );
      alternatives.push({ action: "CALL", sizeBB: toCall, ev: evC, note: "flatting keeps their bluffs in" });
    } else if (canSemiBluff) {
      action = raiseTo >= eff ? "ALL-IN" : "RAISE";
      sizeBB = Math.min(raiseTo, eff);
      ev = evR;
      chosenModel = { foldEquity: raisePlan.foldEquity, eqCalled: raisePlan.eqCalled };
      reasons.push(
        `Semi-bluff: ${strength.label} has ${strength.outs} outs, and the raise folds out ${(raisePlan.foldEquity * 100).toFixed(0)}% of their betting range.`
      );
      alternatives.push({ action: "CALL", sizeBB: toCall, ev: evC, note: "the lower-variance line" });
    } else if (evC > 0 && !commitBlocked && !honestBlocked && !barrelBlocked && !trapBlocked) {
      action = "CALL";
      sizeBB = toCall;
      ev = evC;
      reasons.push(
        `${(eq * 100).toFixed(1)}% equity against ${(rangePercent(villainRange) * 100).toFixed(0)}% of hands, and you need ${(required * 100).toFixed(0)}% to call a ${(betToPot * 100).toFixed(0)}%-pot bet.`
      );
      if (strength.outs > 0 && streetsToCome > 0) {
        reasons.push(`${strength.outs} outs with ${streetsToCome} card${streetsToCome > 1 ? "s" : ""} to come.`);
      }
      alternatives.push({ action: "FOLD", sizeBB: 0, ev: 0 });
    } else {
      const ioFrac = Number(PROTO().implied) || 0;
      const ioAllowance = ioFrac > 0 ? Math.max(
        Math.min(toCall * 0.35, 2),
        Math.min(1, strength.outs * 2 / 100) * ioFrac * Math.max(0, Math.min(eff - toCall, pot + toCall))
      ) : Math.min(toCall * 0.35, 2);
      const impliedRescue = strongDraw && streetsToCome >= 1 && spr2 >= 2.5 && betToPot <= 1.2 && evC > -ioAllowance;
      if (impliedRescue && spot.style !== "conservative" && !commitBlocked && !honestBlocked && !barrelBlocked) {
        action = "CALL";
        sizeBB = toCall;
        ev = evC;
        reasons.push(`Direct odds are ${(required * 100).toFixed(0)}% against ${(eq * 100).toFixed(1)}% equity, but with ${spr2.toFixed(1)} SPR behind the implied odds on a ${strength.outs}-out draw close the gap.`);
      } else {
        action = "FOLD";
        sizeBB = 0;
        ev = 0;
        if (commitBlocked) {
          reasons.push(
            `Calling puts ${(committed + toCall).toFixed(0)}bb of a ${startEff.toFixed(0)}bb stack in, so this prices as a stack-off against the hands that actually bet this big: ${(eq * 100).toFixed(1)}% equity against a ${(commitFloorEq * 100).toFixed(0)}% price${bandOk ? "" : `, and ${strength.label} is not a hand that stacks off at this depth`}. Folding.`
          );
          if (evC > 0) alternatives.push({ action: "CALL", sizeBB: toCall, ev: evC, note: "the incremental price said call; the commitment said no" });
        } else if (honestBlocked && evC > 0) {
          reasons.push(
            `They raised over a bet, and a raise from this pool is a value hand \u2014 ${strength.label} is a bluff-catcher against it, not a continue. Folding and keeping the ${eff.toFixed(0)}bb behind.`
          );
          alternatives.push({ action: "CALL", sizeBB: toCall, ev: evC, note: "the model priced their raise like a bet; the pool does not bluff-raise" });
        } else {
          reasons.push(`You need ${(required * 100).toFixed(0)}% to continue and have ${(eq * 100).toFixed(1)}% \u2014 calling loses ${Math.abs(evC).toFixed(2)}bb on average.`);
          alternatives.push({ action: "CALL", sizeBB: toCall, ev: evC });
        }
      }
    }
  } else {
    const evCheck = realiseEquity(eq, realisation) * pot;
    const fractions = candidateFractions(texture, streetsToCome, eq, gate);
    const plans = [];
    for (const fraction of fractions) {
      const size = tidyBet(clampBet(pot * fraction, Math.min(1, eff), eff));
      if (size <= 0) continue;
      if (size >= eff && eq < 0.5) continue;
      plans.push(plan(size, pot, size / pot, fraction));
    }
    plans.sort((x, y) => y.ev - x.ev);
    const best = plans[0] ?? null;
    const styleMargin = tuningOf(spot).betMargin;
    const hasInitiative = spot.heroWasAggressor === true || spot.heroBetPriorStreet === true;
    const initiativeMargin = hasInitiative ? -0.02 : spot.heroWasAggressor === false ? 0.06 : 0;
    const valueBet = best !== null && best.eqCalled >= 0.5;
    const donkPenalty = valueBet ? 0 : Math.max(0, initiativeMargin);
    const crowdPenalty = valueBet ? 0 : Math.max(0, villains - 1) * 0.03;
    const relief = bluffRelief(spot.bluff);
    const bluffRelieved = valueBet ? 0 : relief.marginRelief;
    const margin = pot * (styleMargin + Math.min(0, initiativeMargin) + donkPenalty + crowdPenalty - bluffRelieved);
    const valueTolerance = valueBet && villains === 1 && (street === "turn" || street === "river") && eq >= gate ? pot * 0.05 : 0;
    const rangeBet = spot.heroWasAggressor === true && street === "flop" && villains === 1 && texture.wetness <= 0.4 && texture.aggressorAdvantage >= 0.05;
    const smallest = plans.length ? plans.reduce((m, p) => p.fraction < m.fraction ? p : m) : null;
    const donkAir = !hasInitiative && spot.villainWasAggressor && texture.aggressorAdvantage >= 0.1 && eq < relief.donkAirFloor && !strongDraw;
    const multiwayAir = villains >= 2 && eq < relief.multiwayAirFloor && !strongDraw;
    const slowplayRate = Math.max(0, Math.min(0.6, tuningOf(spot).slowplay));
    const safeBoard = texture.wetness < 0.4 && strength.flushDraw === "none" && strength.straightDraw !== "open-ended";
    const monster = strength.madeWithHoleCards && (strength.category >= 3 || strength.category === 2 && /^Overpair/.test(strength.label));
    const slowplay = slowplayRate > 0 && spot.heroWasAggressor === true && villains === 1 && street !== "river" && streetsToCome >= 1 && monster && safeBoard && spr2 >= 3 && spotCoin(spot, 20740) < slowplayRate;
    if (slowplay) {
      action = "CHECK";
      sizeBB = 0;
      ev = evCheck;
      reasons.push(
        `${strength.label} on a board that cannot run them down \u2014 checking it back. They have seen this bet every time it was good, so the check is worth more than the ${Math.max(0, (best?.ev ?? 0) - evCheck).toFixed(2)}bb the bet is modelled to make.`
      );
      if (best) alternatives.push({ action: "BET", sizeBB: best.total, ev: best.ev, note: `the straightforward value bet (checked back ${(slowplayRate * 100).toFixed(0)}% of the time)` });
    } else if (!donkAir && !multiwayAir && best && best.ev > evCheck + margin - valueTolerance) {
      action = best.total >= eff ? "ALL-IN" : "BET";
      sizeBB = Math.min(best.total, eff);
      ev = best.ev;
      chosenModel = { foldEquity: best.foldEquity, eqCalled: best.eqCalled };
      const board = describeTexture(texture);
      if (best.eqCalled >= 0.5 && eq >= gate) {
        reasons.push(`${strength.label} is good ${(eq * 100).toFixed(1)}% of the time here \u2014 bet for value.`);
      } else if (best.eqCalled >= 0.4 && eq >= gate - 0.12 && villains === 1) {
        reasons.push(
          `${strength.label} is ahead often enough for a thin value bet: ${(best.fraction * 100).toFixed(0)}% of the pot, and it is ${(best.eqCalled * 100).toFixed(0)}% against the hands that call.`
        );
      } else if (strongDraw) {
        reasons.push(`Semi-bluff with ${strength.outs} outs: you either take it down now or improve to the best hand.`);
      } else {
        reasons.push(
          `${board ? `A ${board} board` : "This board"} folds out ${(best.foldEquity * 100).toFixed(0)}% of ${villains > 1 ? "their ranges" : "their range"} to ${(best.fraction * 100).toFixed(0)}% of the pot${spot.heroWasAggressor ? ", and you are the one who raised before the flop" : ""}.`
        );
      }
      if (best.foldEquity < 0.9) {
        reasons.push(`When it is called you have ${(best.eqCalled * 100).toFixed(0)}% against what continues.`);
      }
      alternatives.push({
        action: "CHECK",
        sizeBB: 0,
        ev: evCheck,
        note: eq >= gate ? "pot control if they are never folding worse" : "give up on this street"
      });
    } else if (rangeBet && smallest && smallest.total < eff && smallest.ev > evCheck - pot * 0.05) {
      action = "BET";
      sizeBB = smallest.total;
      ev = smallest.ev;
      chosenModel = { foldEquity: smallest.foldEquity, eqCalled: smallest.eqCalled };
      const board = describeTexture(texture);
      reasons.push(
        `You raised preflop and this ${board || "dry"} board belongs to your range \u2014 ${(smallest.fraction * 100).toFixed(0)}% of the pot with everything takes it down now or sets up the turn.`
      );
      alternatives.push({ action: "CHECK", sizeBB: 0, ev: evCheck, note: "checking the range back instead" });
    } else {
      action = "CHECK";
      sizeBB = 0;
      ev = evCheck;
      if (best) {
        alternatives.push({
          action: best.total >= eff ? "ALL-IN" : "BET",
          sizeBB: Math.min(best.total, eff),
          ev: best.ev,
          note: "the best bet the model found"
        });
      }
      if (multiwayAir) {
        reasons.push(
          `${strength.label} at ${(eq * 100).toFixed(0)}% against ${villains} players is a check \u2014 bluffing air into a multiway pot needs everyone to fold at once, and one caller leaves you betting the worst hand.`
        );
      } else if (best) {
        reasons.push(
          `Betting ${(best.fraction * 100).toFixed(0)}% is worth ${best.ev.toFixed(2)}bb against ${evCheck.toFixed(2)}bb for checking \u2014 ${(best.foldEquity * 100).toFixed(0)}% fold equity is not enough to bet into this range.`
        );
      } else {
        reasons.push(
          anyDraw ? `${strength.label} \u2014 check and take the free card rather than bet into a range that continues too often.` : `${strength.label} is not strong enough to bet and has little to protect. Check.`
        );
      }
      if (best && best.ev > 0) {
        alternatives.push({ action: "BET", sizeBB: best.total, ev: best.ev, note: "if they fold more than this assumes" });
      }
    }
  }
  if (spr2 < 1 && (action === "BET" || action === "RAISE")) {
    reasons.push(`SPR is ${spr2.toFixed(1)} \u2014 this pot is already committed, so the bet is effectively for stacks.`);
  }
  return finish(spot, street, action, sizeBB, eqResult, required, ev, strength, villainRange, reasons, alternatives, started, villainRange.label, 1, {
    model: chosenModel,
    betToPot,
    barrels: spot.villainBarrels ?? 0
  });
}
function candidateFractions(texture, streetsToCome, equity, gate) {
  const shaped = textureBetFraction(texture, streetsToCome);
  const out = [0.33];
  if (Math.abs(shaped - 0.33) > 0.08) out.push(shaped);
  if (equity >= gate + 0.15 && streetsToCome >= 1 && !out.some((f) => f >= 0.7)) out.push(0.75);
  return out;
}
function finish(spot, street, action, sizeBB, eq, required, ev, strength, villainRange, reasons, alternatives, started, chartName, chartWeight, extras) {
  if (action === "FOLD" && spot.toCallBB <= 0) {
    action = "CHECK";
    sizeBB = 0;
    reasons.push("There is no bet to you, so checking is free \u2014 folding here would give up the hand for nothing.");
  }
  const margin = Math.abs(eq.equity - required);
  let decisiveness = Math.min(1, margin / 0.2);
  if (action === "BET" || action === "RAISE" || action === "ALL-IN") {
    decisiveness = street === "preflop" ? Math.max(decisiveness, Math.min(1, Math.abs(chartWeight - 0.5) * 2)) : Math.max(decisiveness, 0.5);
  }
  const sampleQuality = eq.exact ? 1 : Math.min(1, eq.samples / 12e3);
  const chartQuality = street === "preflop" ? Math.min(1, 0.55 + Math.abs(chartWeight - 0.5)) : 1;
  const quality = Math.min(spot.readConfidence, sampleQuality, chartQuality);
  const confidence = Math.max(0.01, Math.min(0.99, decisiveness * quality));
  if (spot.readConfidence < 0.7) {
    reasons.push(`Read confidence is ${(spot.readConfidence * 100).toFixed(0)}% \u2014 double-check the cards before acting on this.`);
  }
  return {
    action,
    sizeBB: Number(sizeBB.toFixed(2)),
    street,
    equity: eq.equity,
    requiredEquity: required,
    ev: Number(ev.toFixed(3)),
    spr: spr(spot.effectiveStackBB, Math.max(0.01, spot.potBB)),
    outs: strength.outs,
    handLabel: strength.label,
    villainRangeLabel: chartName || villainRange.label,
    villainRangePercent: rangePercent(villainRange),
    confidence,
    chartWeight: street === "preflop" ? Math.max(0, Math.min(1, chartWeight)) : 1,
    reasons,
    alternatives,
    strength,
    exact: eq.exact,
    ms: Date.now() - started,
    model: extras?.model ?? null,
    betToPot: extras?.betToPot ?? 0,
    barrels: extras?.barrels ?? 0
  };
}

// research/swarm-2026-12-01/strat-proto/shared/poker/humanize.ts
var DEFAULT_HUMANIZE = {
  enabled: true,
  seed: 0,
  baseThinkMs: 1400,
  minThinkMs: 350,
  maxThinkMs: 12e3,
  thinkSpread: 0.4,
  marginalityWeight: 1.1,
  potWeight: 0.5,
  snapChance: 0.12,
  tankChance: 0.04,
  tankMinMs: 2500,
  tankMaxMs: 9e3,
  fatiguePct: 0.3,
  fatigueHorizonMin: 90,
  pollJitterPct: 0.35,
  sizeJitterPct: 0.06,
  presetDodgeChance: 0,
  breakEveryHands: 0,
  breakHandsJitter: 10,
  breakMinMs: 2e4,
  breakMaxMs: 9e4,
  mouseEvents: true,
  pressMinMs: 45,
  pressMaxMs: 130,
  stepGapMinMs: 180,
  stepGapMaxMs: 650,
  typeKeyMinMs: 55,
  typeKeyMaxMs: 190,
  feintChance: 0.18,
  idleChance: 0.12,
  idleMoves: 6,
  foldTimeoutChance: 0,
  sessionShapePct: 0.12,
  warmupHands: 8,
  warmupPct: 0.35,
  tiltThresholdBB: 25,
  tiltHands: 6,
  tiltPct: 0.25
};
var HUMANIZE_PRESETS = {
  off: { ...DEFAULT_HUMANIZE, enabled: false },
  subtle: {
    ...DEFAULT_HUMANIZE,
    baseThinkMs: 900,
    thinkSpread: 0.25,
    marginalityWeight: 0.6,
    potWeight: 0.3,
    snapChance: 0.08,
    tankChance: 0.02,
    tankMaxMs: 5e3,
    fatiguePct: 0.12,
    pollJitterPct: 0.2,
    sizeJitterPct: 0.03,
    breakEveryHands: 0,
    stepGapMaxMs: 400,
    feintChance: 0.08,
    idleChance: 0.05,
    idleMoves: 4,
    sessionShapePct: 0.05,
    warmupHands: 4,
    warmupPct: 0.15,
    tiltPct: 0.1
  },
  human: { ...DEFAULT_HUMANIZE },
  distracted: {
    ...DEFAULT_HUMANIZE,
    baseThinkMs: 2200,
    thinkSpread: 0.55,
    marginalityWeight: 1.4,
    potWeight: 0.7,
    snapChance: 0.16,
    tankChance: 0.09,
    tankMinMs: 4e3,
    tankMaxMs: 15e3,
    maxThinkMs: 2e4,
    fatiguePct: 0.5,
    fatigueHorizonMin: 60,
    pollJitterPct: 0.45,
    sizeJitterPct: 0.09,
    breakEveryHands: 40,
    breakHandsJitter: 15,
    breakMinMs: 3e4,
    breakMaxMs: 15e4,
    stepGapMaxMs: 1100,
    feintChance: 0.3,
    idleChance: 0.25,
    idleMoves: 9,
    foldTimeoutChance: 0.05,
    sessionShapePct: 0.2,
    warmupHands: 12,
    warmupPct: 0.5,
    tiltThresholdBB: 18,
    tiltHands: 10,
    tiltPct: 0.45
  }
};
var DEFAULT_MIX = {
  enabled: true,
  maxFrequency: 0.3,
  maxCostBB: 0.4,
  maxPotBB: 40,
  // Both off: folding a hand the solver wanted to play, and raising when it did
  // not, are the two mixes that can actually cost a stack rather than a sliver
  // of EV. What is left — flatting instead of 3-betting, checking instead of
  // betting — is exactly the set the engine annotates as mixes itself.
  allowFold: false,
  allowAggression: false
};

// research/swarm-2026-12-01/strat-proto/shared/types.ts
var DEFAULT_AUTOPILOT = {
  intervalMs: 900,
  actionDelayMs: 700,
  // Rejects decisions inside ~2 points of equity of being a coin flip, which is
  // about one in twelve. Small because confidence now measures the margin
  // rather than blending three constants — see the note in `decision.ts`.
  minConfidence: 0.1,
  stopLossBB: 100,
  stopWinBB: 200,
  maxHands: 200,
  maxMinutes: 120,
  allowAllIn: false,
  dealOption: "mixed",
  humanize: { ...DEFAULT_HUMANIZE },
  mix: { ...DEFAULT_MIX },
  bluff: { ...DEFAULT_BLUFF },
  blockedPlayers: []
};
var DEFAULT_THOUGHT_HUD = {
  enabled: false,
  x: -1,
  y: -1,
  // Portrait, near enough 9:16, because this is meant to stand beside the
  // table rather than sit on top of it — a wide box either covers the felt or
  // shows two lines of a stream you are trying to watch scroll.
  width: 380,
  height: 676,
  opacity: 0.92,
  scale: 1,
  locked: true,
  contentProtection: false
};
var DEFAULT_MCP = {
  enabled: false,
  port: 47331,
  token: "",
  allowActions: false,
  allowStrategyEdits: true
};
var BUILT_IN_PROFILES = [
  { id: "tight", name: "Tight", builtIn: true, openShift: 1, valueGate: 0.68, betMargin: 0.08, villainTightness: 1 },
  { id: "balanced", name: "Balanced", builtIn: true, openShift: 0, valueGate: 0.61, betMargin: 0.03, villainTightness: 1 },
  { id: "aggressive", name: "Aggressive", builtIn: true, openShift: -1, valueGate: 0.55, betMargin: 0, villainTightness: 0.8 },
  // ── Wander ──────────────────────────────────────────────────────────────
  //
  // The grind profile: see more flops, then get away from the ones that turn
  // into traps. It is the first profile to use the four behavioural knobs, and
  // every one of them is there for a measured reason rather than a feel.
  //
  //   openShift -1       ~21% VPIP to ~24%, taken entirely from late-position
  //                      opens and isolation. NOT from cold-calling: flatting
  //                      with four players behind measured -1012 bb/100 over 21
  //                      hands in this dataset while raising the same seats
  //                      measured +131 over 87, so the extra volume comes from
  //                      the side of the ledger that pays.
  //   blindDefence 1     the blinds stop defending a three-handed table on
  //                      nine-max ranges. Fixes the recorded A9s fold in the
  //                      small blind at 39.9% equity against a 33.3% price.
  //   raiseSizeSense 1   a 5bb open no longer buys the same flatting range as a
  //                      2.5bb one.
  //   slowplay 0.35      about a third of the monsters that qualify check back,
  //                      which a bot opening wider needs because it arrives with
  //                      them more often against players who have watched it bet
  //                      every good hand it has ever had.
  //   trapAwareness 0    OFF, and this is the one that did not survive its own
  //                      measurement. The knob exists and the slider works, but
  //                      the default is 0 because at 1 it measured -3.3 +-2.0
  //                      bb/100 over 40,000 paired deals — resolved, not
  //                      borderline — and there is no usable middle: at 0.5 it
  //                      touches 13 deals in 40,000 against 162 at 1, so the
  //                      setting is effectively binary.
  //
  //                      The likely fault is the bar, not the idea. The gate
  //                      asks hero to beat 30-45% of the VALUE-ONLY slice,
  //                      which excludes every bluff from the denominator. That
  //                      is the right question for a bluff-catcher facing a
  //                      second barrel — the case the original gate was built
  //                      for, and which still runs — and much too strict for
  //                      two pair facing one bet, where beating 44% of pure
  //                      value is an ordinary call. Rebuilding it against the
  //                      continuing range, bluffs included and weighted by the
  //                      pool's measured value-heaviness, is the open task.
  //
  //                      Caveat worth keeping: the simulator's villains bet by
  //                      measured frequency, so "money this big means value" is
  //                      false there by construction, while this pool's barrels
  //                      measure value-heavy. The sim may well under-rate this
  //                      knob. That is a reason to test it in the field with the
  //                      slider, not a reason to make it a default.
  //
  // Everything else is Balanced, deliberately: five changed numbers is already
  // more than one round of data can attribute, and holding the rest still is
  // what makes the comparison mean anything.
  {
    id: "wander",
    name: "Wander",
    builtIn: true,
    openShift: -1,
    valueGate: 0.61,
    betMargin: 0.03,
    villainTightness: 1,
    isoBase: 2.5,
    blindDefence: 1,
    raiseSizeSense: 1,
    slowplay: 0.35,
    trapAwareness: 0
  },
  // ── Anchor ──────────────────────────────────────────────────────────────
  //
  // The low-variance grinder, for bigger stakes and bankrolls that cannot ride
  // out a loose bot's swings. Same trap-avoidance and raise-size sense as
  // Wander — those are corrections, not a style — but tight rather than wide,
  // never slowplaying, and demanding a real edge before it puts money in.
  //
  // Not called "GTO", and the name is the honest part. This engine is curated
  // charts plus a Monte-Carlo equity solve; it has no equilibrium, no balanced
  // frequencies and no node-locking, so no profile it can express is a game
  // -theory-optimal strategy. What this one is: tight, patient, hard to trap,
  // and the lowest-variance thing the engine can play.
  {
    id: "anchor",
    name: "Anchor",
    builtIn: true,
    openShift: 1,
    valueGate: 0.66,
    betMargin: 0.06,
    villainTightness: 1,
    isoBase: 2.5,
    blindDefence: 0,
    raiseSizeSense: 1,
    slowplay: 0,
    // Off for the same measured reason as Wander's, above.
    trapAwareness: 0,
    exploit: 0
  },
  // ── Predator ────────────────────────────────────────────────────────────
  //
  // The exploit profile, and the first one that plays the player instead of
  // the average player.
  //
  // Every profile above resizes villain's range from their VPIP, which is why
  // opponent reads have never changed anything: measured across the 2026-09-13
  // exports they moved 7 decisions of 331 and 0 of 252 preflop. The reason is
  // not the plumbing, it is the quantity. This pool's VPIP runs 16.7% at the
  // first quartile and 35.7% at the third with the chart sitting in the middle,
  // so knowing a player is 27% instead of 24% changes a range width by three
  // points and a decision by nothing.
  //
  // What DOES vary is how they respond, and the recorder has been collecting it
  // all along and throwing it away:
  //
  //   fold-to-c-bet   p25 37.5%  median 50.0%  p75 62.5%
  //
  // A 25-point spread there is the difference between a bluff that prints and a
  // bluff that donates, and nothing in the engine could see it. `exploit` wires
  // it to hero's fold equity, heads-up, clamped to 20 points either side of the
  // model.
  //
  // Went-to-showdown was wired to the value gate as well and measured at zero
  // spots moved out of eighteen, so it was cut — see the note by `valueGate`.
  // One read that works beats two that are advertised.
  //
  // Balanced's preflop, exactly. The first cut of this profile tightened it —
  // "the narrower the range, the more of the postflop sample is spots where the
  // read has something to say" — and that reasoning was simply wrong. A read
  // only pays when hero is in a pot, and measured over 30,000 paired deals the
  // tighter base ran 1.3 bb/100 BEHIND Balanced while the exploit knob was
  // worth 1.4 ahead: the preflop tightening gave back everything the exploit
  // gained and a little more.
  //
  // `raiseSizeSense` is off here for the same reason. It is what made the first
  // cut tighter (VPIP 20.5 against Balanced's 21.6) and it measured −0.4 bb/100
  // six-handed and −2.1 three-handed. Wander keeps it because Wander is a
  // volume profile that can afford to fold a flat; this one cannot.
  //
  // Requires "Use opponent reads" to be on; with it off this is Tight with
  // raise-size sense. Both facts are in `strategyHash`, so an exploiting
  // session can never pool with a non-exploiting one.
  {
    id: "predator",
    name: "Predator",
    builtIn: true,
    openShift: 0,
    valueGate: 0.61,
    betMargin: 0.03,
    villainTightness: 1,
    isoBase: 2.5,
    // Kept: neutral in the sim (+0.8 six-handed, +0.3 three-handed) and it is
    // what fixes the recorded A9s fold, which the engine's own equity solve
    // refuted at the time.
    blindDefence: 1,
    raiseSizeSense: 0,
    slowplay: 0,
    trapAwareness: 0,
    exploit: 1
  }
];
var DEFAULT_SETTINGS = {
  analyseHotkey: "Alt+Space",
  overlayHotkey: "Alt+H",
  // On by default. The hotkey stays as the manual re-check, but an assistant
  // that needs a keypress per decision is one you stop reaching for — and a
  // DOM read costs milliseconds, so there is nothing to save by waiting.
  autoWatch: true,
  autoWatchIntervalMs: 1200,
  style: "aggressive",
  seats: 6,
  heroPosition: "BTN",
  simIterations: 15e3,
  overlayEnabled: true,
  overlayOpacity: 0.95,
  overlayScale: 1,
  overlayX: -1,
  overlayY: -1,
  overlayContentProtection: false,
  overlayWidth: 400,
  overlayHeight: 210,
  overlayLocked: true,
  thoughtHud: { ...DEFAULT_THOUGHT_HUD },
  autoOpenCards: true,
  adviseOnlyOnTurn: true,
  tableUsername: "",
  browserPort: 9333,
  browserPath: "",
  tableUrl: "https://stake.us/casino/games/poker",
  pokerOrigin: "poker-server\\.com",
  useOpponentReads: false,
  autopilot: { ...DEFAULT_AUTOPILOT },
  panicHotkey: "Alt+X",
  aiProvider: "anthropic",
  anthropicApiKey: "",
  openaiApiKey: "",
  // Empty: the built-ins are not copied in, so a later change to them reaches
  // existing installs. Only profiles the user made are stored here.
  strategyProfiles: [],
  // Aggressive: +7.5 +-4.1 bb/100 over Balanced on 40,000 paired deals, and
  // better at both a loose and a tight pool. Changed 2.6.0; every earlier
  // install keeps whatever it had, and the Strategy page offers the switch.
  activeProfileId: "aggressive",
  mcp: { ...DEFAULT_MCP },
  launchAtStartup: false,
  responsibleUseAccepted: false,
  onboardingComplete: false
};

// research/swarm-2026-12-01/strat-proto/shared/poker/profiles.ts
function allProfiles(settings) {
  return [...BUILT_IN_PROFILES, ...settings.strategyProfiles ?? []];
}
function activeProfile(settings) {
  const id = settings.activeProfileId;
  return allProfiles(settings).find((p) => p.id === id) ?? null;
}
function hashableTuning(t) {
  const out = {
    openShift: t.openShift,
    valueGate: t.valueGate,
    betMargin: t.betMargin,
    villainTightness: t.villainTightness,
    isoBase: t.isoBase
  };
  if (t.blindDefence) out.blindDefence = t.blindDefence;
  if (t.raiseSizeSense) out.raiseSizeSense = t.raiseSizeSense;
  if (t.slowplay) out.slowplay = t.slowplay;
  if (t.trapAwareness) out.trapAwareness = t.trapAwareness;
  if (t.exploit) out.exploit = t.exploit;
  if (t.fieldSense) out.fieldSense = t.fieldSense;
  return out;
}
function needsOpponentReads(p) {
  return (p.exploit ?? 0) > 0;
}
function profileNeedingReads(settings) {
  if (settings.useOpponentReads) return null;
  const p = activeProfile(settings);
  return p && needsOpponentReads(p) ? p : null;
}
var RECOMMENDED_PROFILE_ID = "aggressive";
function profileNotes(p, settings) {
  const notes = [];
  if ((p.trapAwareness ?? 0) > 0) {
    notes.push({
      kind: "trap-awareness",
      level: "warn",
      text: `Trap awareness is at ${p.trapAwareness}. It measured \u22123.3 \xB12.0 bb/100 over 40,000 paired deals \u2014 a resolved loss, not a close call \u2014 and there is no usable middle setting. Every built-in ships it off.`,
      fix: { trapAwareness: 0 },
      fixLabel: "Turn it off"
    });
  }
  if (needsOpponentReads(p) && !settings.useOpponentReads) {
    notes.push({
      kind: "reads-off",
      level: "warn",
      text: "The \u201CPlay the player\u201D dial is on but opponent reads are off, so the dial is inert \u2014 you are getting the rest of the profile only."
    });
  }
  if ((p.exploit ?? 0) === 0 && settings.useOpponentReads) {
    notes.push({
      kind: "exploit-idle",
      level: "info",
      text: "Reads are on but \u201CPlay the player\u201D is off. It is the one read that measured positive (+1.3 and +1.4 bb/100 across two runs), and it is doing nothing at 0."
    });
  }
  return notes;
}

// research/swarm-2026-12-01/strat-proto/shared/sim/rng.ts
function makeRng2(seed) {
  let a = seed >>> 0 || 2654435769;
  return function next() {
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hashSeed(...parts) {
  let h = 2166136261;
  for (const p of parts) {
    const v = Math.floor(p) | 0;
    h ^= v & 255;
    h = Math.imul(h, 16777619);
    h ^= v >>> 8 & 255;
    h = Math.imul(h, 16777619);
    h ^= v >>> 16 & 255;
    h = Math.imul(h, 16777619);
    h ^= v >>> 24 & 255;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function shuffle(items, rng) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = items[i];
    items[i] = items[j];
    items[j] = t;
  }
  return items;
}
function pick(items, rng) {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

// research/swarm-2026-12-01/strat-proto/shared/sim/population.data.ts
var POOL_PROFILES = [{ "stake": "0.01/0.02", "hands": 1740, "vpip": 0.263, "pfr": 0.121, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 1735, "vpip": 0.29, "pfr": 0.099, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 1707, "vpip": 0.257, "pfr": 0.084, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 1701, "vpip": 0.2, "pfr": 0.077, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 1676, "vpip": 0.283, "pfr": 0.101, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 1635, "vpip": 0.276, "pfr": 0.106, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 1630, "vpip": 0.281, "pfr": 0.118, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 1615, "vpip": 0.299, "pfr": 0.1, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 1550, "vpip": 0.325, "pfr": 0.119, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 1035, "vpip": 0.186, "pfr": 0.126, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 991, "vpip": 0.178, "pfr": 0.114, "threeBet": 0.035, "foldTo3Bet": 0.261, "cbet": 0.333, "foldToCbet": 0.5, "agg": 0.8519736842105263, "wtsd": 0.19473684210526315, "river": 0.4842105263157895 }, { "stake": "0.01/0.02", "hands": 795, "vpip": 0.117, "pfr": 0.06, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 591, "vpip": 0.12, "pfr": 0.063, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 586, "vpip": 0.333, "pfr": 0.118, "threeBet": 0.034, "foldTo3Bet": 0.286, "cbet": 0.366, "foldToCbet": 0.706, "agg": 0.9916666666666667, "wtsd": 0.24888888888888888, "river": 0.6177777777777778 }, { "stake": "0.01/0.02", "hands": 921, "vpip": 0.195, "pfr": 0.178, "threeBet": 0.014, "foldTo3Bet": 0.421, "cbet": 0.423, "foldToCbet": 0.563, "agg": null, "wtsd": 0.23255813953488372, "river": 0.4941860465116279 }, { "stake": "0.01/0.02", "hands": 579, "vpip": 0.128, "pfr": 0.095, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 521, "vpip": 0.2, "pfr": 0.098, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 509, "vpip": 0.173, "pfr": 0.084, "threeBet": 0.014, "foldTo3Bet": null, "cbet": 0.219, "foldToCbet": 0.783, "agg": 0.2992957746478873, "wtsd": 0.19718309859154928, "river": 0.4295774647887324 }, { "stake": "0.01/0.02", "hands": 480, "vpip": 0.196, "pfr": 0.148, "threeBet": 0.031, "foldTo3Bet": 0.286, "cbet": 0.471, "foldToCbet": 0.111, "agg": 0.5625, "wtsd": 0.23, "river": 0.54 }, { "stake": "0.01/0.02", "hands": 466, "vpip": 0.204, "pfr": 0.172, "threeBet": 0.026, "foldTo3Bet": 0.308, "cbet": 0.438, "foldToCbet": 0.75, "agg": 0.4054054054054054, "wtsd": 0.2702702702702703, "river": 0.4189189189189189 }, { "stake": "0.01/0.02", "hands": 432, "vpip": 0.241, "pfr": 0.164, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 1020, "vpip": 0.117, "pfr": 0.091, "threeBet": 6e-3, "foldTo3Bet": 0.588, "cbet": 0.269, "foldToCbet": 0.471, "agg": null, "wtsd": 0.24545454545454545, "river": 0.5454545454545454 }, { "stake": "0.01/0.02", "hands": 401, "vpip": 0.16, "pfr": 0.077, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 380, "vpip": 0.284, "pfr": 0.145, "threeBet": 0.026, "foldTo3Bet": 0.375, "cbet": 0.294, "foldToCbet": 0.429, "agg": 0.5840163934426229, "wtsd": 0.13934426229508196, "river": 0.5245901639344263 }, { "stake": "0.01/0.02", "hands": 378, "vpip": 0.175, "pfr": 0.151, "threeBet": 0.026, "foldTo3Bet": 0.25, "cbet": 0.244, "foldToCbet": null, "agg": 0.40384615384615385, "wtsd": 1, "river": 0.5846153846153846 }, { "stake": "0.01/0.02", "hands": 371, "vpip": 0.148, "pfr": 0.111, "threeBet": 0.013, "foldTo3Bet": 0.333, "cbet": 0.28, "foldToCbet": null, "agg": 0.5, "wtsd": 0.2, "river": 0.43333333333333335 }, { "stake": "0.01/0.02", "hands": 355, "vpip": 0.265, "pfr": 0.234, "threeBet": 0.048, "foldTo3Bet": 0.294, "cbet": 0.547, "foldToCbet": null, "agg": 0.8410493827160495, "wtsd": 0.2345679012345679, "river": 0.5432098765432098 }, { "stake": "0.01/0.02", "hands": 354, "vpip": 0.119, "pfr": 0.059, "threeBet": 0.023, "foldTo3Bet": null, "cbet": 0.182, "foldToCbet": null, "agg": 0.4, "wtsd": 0.26, "river": 0.46 }, { "stake": "0.01/0.02", "hands": 349, "vpip": 0.089, "pfr": 0.029, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 339, "vpip": 0.159, "pfr": 0.047, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 334, "vpip": 0.347, "pfr": 0.039, "threeBet": 0.012, "foldTo3Bet": null, "cbet": 0.1, "foldToCbet": 0.61, "agg": 0.26785714285714285, "wtsd": 0.19704433497536947, "river": 0.5369458128078818 }, { "stake": "0.01/0.02", "hands": 316, "vpip": 0.297, "pfr": 0.158, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 309, "vpip": 0.126, "pfr": 0.091, "threeBet": 0.013, "foldTo3Bet": 0.667, "cbet": 0.158, "foldToCbet": null, "agg": 0.29545454545454547, "wtsd": 0.2, "river": 0.4727272727272727 }, { "stake": "0.01/0.02", "hands": 300, "vpip": 0.233, "pfr": 0.117, "threeBet": 0.023, "foldTo3Bet": 0.125, "cbet": 0.19, "foldToCbet": 0.455, "agg": 0.5133928571428571, "wtsd": 0.2976190476190476, "river": 0.5238095238095238 }, { "stake": "0.01/0.02", "hands": 294, "vpip": 0.486, "pfr": 0.173, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 285, "vpip": 0.151, "pfr": 0.053, "threeBet": 0.014, "foldTo3Bet": null, "cbet": 0.182, "foldToCbet": 0.667, "agg": 0.43478260869565216, "wtsd": 0.2608695652173913, "river": 0.4782608695652174 }, { "stake": "0.01/0.02", "hands": 273, "vpip": 0.125, "pfr": 0.092, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 261, "vpip": 0.169, "pfr": 0.096, "threeBet": 0.034, "foldTo3Bet": 0, "cbet": 0.467, "foldToCbet": null, "agg": 0.5102040816326531, "wtsd": 0.24489795918367346, "river": 0.3469387755102041 }, { "stake": "0.01/0.02", "hands": 255, "vpip": 0.106, "pfr": 0.059, "threeBet": 4e-3, "foldTo3Bet": null, "cbet": 0.4, "foldToCbet": null, "agg": 0.6676136363636364, "wtsd": 0.20454545454545456, "river": 0.5909090909090909 }, { "stake": "0.01/0.02", "hands": 245, "vpip": 0.249, "pfr": 0.057, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 245, "vpip": 0.2, "pfr": 0.155, "threeBet": 0.024, "foldTo3Bet": 0.333, "cbet": 0.625, "foldToCbet": null, "agg": 0.5138888888888888, "wtsd": 0.26666666666666666, "river": 0.4444444444444444 }, { "stake": "0.01/0.02", "hands": 234, "vpip": 0.192, "pfr": 0.06, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 226, "vpip": 0.199, "pfr": 0.124, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 224, "vpip": 0.165, "pfr": 0.134, "threeBet": 0.031, "foldTo3Bet": 0.333, "cbet": 0.696, "foldToCbet": null, "agg": 0.6801470588235293, "wtsd": 0.17647058823529413, "river": 0.47058823529411764 }, { "stake": "0.01/0.02", "hands": 219, "vpip": 0.091, "pfr": 0.064, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 204, "vpip": 0.225, "pfr": 0.167, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 200, "vpip": 0.295, "pfr": 0.205, "threeBet": 0.025, "foldTo3Bet": 0.143, "cbet": 0.714, "foldToCbet": 0.333, "agg": 0.7309322033898304, "wtsd": 0.23728813559322035, "river": 0.4576271186440678 }, { "stake": "0.01/0.02", "hands": 199, "vpip": 0.206, "pfr": 0.111, "threeBet": 5e-3, "foldTo3Bet": null, "cbet": 0.471, "foldToCbet": null, "agg": 0.8059210526315789, "wtsd": 0.21052631578947367, "river": 0.5526315789473685 }, { "stake": "0.01/0.02", "hands": 197, "vpip": 0.188, "pfr": 0.061, "threeBet": 5e-3, "foldTo3Bet": 0.125, "cbet": null, "foldToCbet": 0.5, "agg": 0.5034722222222222, "wtsd": 0.2222222222222222, "river": 0.3472222222222222 }, { "stake": "0.01/0.02", "hands": 195, "vpip": 0.195, "pfr": 0.077, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 195, "vpip": 0.328, "pfr": 0.108, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 190, "vpip": 0.221, "pfr": 0.179, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 188, "vpip": 0.207, "pfr": 0.037, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 180, "vpip": 0.206, "pfr": 0.15, "threeBet": 0.028, "foldTo3Bet": null, "cbet": 0.294, "foldToCbet": null, "agg": 0.575657894736842, "wtsd": 0.2631578947368421, "river": 0.34210526315789475 }, { "stake": "0.01/0.02", "hands": 177, "vpip": 0.52, "pfr": 0.249, "threeBet": 0.045, "foldTo3Bet": 0, "cbet": 0.286, "foldToCbet": 0.667, "agg": 0.4825367647058823, "wtsd": 0.21323529411764705, "river": 0.5220588235294118 }, { "stake": "0.01/0.02", "hands": 172, "vpip": 0.349, "pfr": 0.052, "threeBet": 0.035, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.45, "agg": 0.3125, "wtsd": 0.22, "river": 0.37 }, { "stake": "0.01/0.02", "hands": 165, "vpip": 0.339, "pfr": 0.158, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 155, "vpip": 0.206, "pfr": 0.135, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 150, "vpip": 0.28, "pfr": 0.187, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 145, "vpip": 0.241, "pfr": 0.159, "threeBet": 0.034, "foldTo3Bet": null, "cbet": 0.474, "foldToCbet": null, "agg": 0.6249999999999999, "wtsd": 0.3137254901960784, "river": 0.5098039215686274 }, { "stake": "0.01/0.02", "hands": 145, "vpip": 0.097, "pfr": 0.041, "threeBet": 0.014, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 144, "vpip": 0.361, "pfr": 0.146, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 137, "vpip": 0.204, "pfr": 0.036, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3645833333333333, "wtsd": 0.2222222222222222, "river": 0.4722222222222222 }, { "stake": "0.01/0.02", "hands": 137, "vpip": 0.175, "pfr": 0.153, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 135, "vpip": 0.148, "pfr": 0.096, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 135, "vpip": 0.763, "pfr": 0.296, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 133, "vpip": 0.06, "pfr": 8e-3, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 133, "vpip": 0.135, "pfr": 0.083, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 131, "vpip": 0.26, "pfr": 0.153, "threeBet": 0.031, "foldTo3Bet": 0.5, "cbet": 0.357, "foldToCbet": null, "agg": 0.5, "wtsd": 0.25, "river": 0.45 }, { "stake": "0.01/0.02", "hands": 131, "vpip": 0.084, "pfr": 0.046, "threeBet": 0.015, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 128, "vpip": 0.18, "pfr": 0.164, "threeBet": 0.023, "foldTo3Bet": 0.5, "cbet": 0.5, "foldToCbet": null, "agg": 0.6770833333333333, "wtsd": 0.375, "river": 0.6666666666666666 }, { "stake": "0.01/0.02", "hands": 127, "vpip": 0.181, "pfr": 0.071, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 124, "vpip": 0.089, "pfr": 0.032, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 124, "vpip": 0.556, "pfr": 0.331, "threeBet": 0.145, "foldTo3Bet": 0.333, "cbet": 0.304, "foldToCbet": null, "agg": 1, "wtsd": 0.2878787878787879, "river": 0.5757575757575758 }, { "stake": "0.01/0.02", "hands": 123, "vpip": 0.374, "pfr": 0.13, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 122, "vpip": 0.123, "pfr": 0.107, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 121, "vpip": 0.339, "pfr": 0.157, "threeBet": 0.025, "foldTo3Bet": 0, "cbet": 0.111, "foldToCbet": 0.619, "agg": 0.2663934426229508, "wtsd": 0.14754098360655737, "river": 0.3442622950819672 }, { "stake": "0.01/0.02", "hands": 115, "vpip": 0.226, "pfr": 0.017, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 113, "vpip": 0.08, "pfr": 0.018, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.4583333333333333, "wtsd": 0.26666666666666666, "river": 0.4666666666666667 }, { "stake": "0.01/0.02", "hands": 112, "vpip": 0.152, "pfr": 0.027, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3492647058823529, "wtsd": 0.3235294117647059, "river": 0.6470588235294118 }, { "stake": "0.01/0.02", "hands": 112, "vpip": 0.152, "pfr": 0.116, "threeBet": 0.027, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": 0.4829545454545454, "wtsd": 0.3181818181818182, "river": 0.5909090909090909 }, { "stake": "0.01/0.02", "hands": 112, "vpip": 0.348, "pfr": 0.17, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 110, "vpip": 0.227, "pfr": 0.118, "threeBet": 0.018, "foldTo3Bet": null, "cbet": 0.167, "foldToCbet": null, "agg": 0.3541666666666667, "wtsd": 0.13333333333333333, "river": 0.3333333333333333 }, { "stake": "0.01/0.02", "hands": 108, "vpip": 0.62, "pfr": 0.333, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 106, "vpip": 0.264, "pfr": 0.132, "threeBet": 0.038, "foldTo3Bet": null, "cbet": 0.385, "foldToCbet": null, "agg": 0.6114130434782608, "wtsd": 0.32608695652173914, "river": 0.5 }, { "stake": "0.01/0.02", "hands": 104, "vpip": 0.183, "pfr": 0.087, "threeBet": 0.029, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5818965517241379, "wtsd": 0.20689655172413793, "river": 0.3448275862068966 }, { "stake": "0.01/0.02", "hands": 104, "vpip": 0.135, "pfr": 0.038, "threeBet": 0.01, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.25735294117647056, "wtsd": 0.17647058823529413, "river": 0.29411764705882354 }, { "stake": "0.01/0.02", "hands": 103, "vpip": 0.165, "pfr": 0.058, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 103, "vpip": 0.272, "pfr": 0.184, "threeBet": 0.019, "foldTo3Bet": null, "cbet": 0.364, "foldToCbet": null, "agg": 0.49679487179487175, "wtsd": 0.1794871794871795, "river": 0.3076923076923077 }, { "stake": "0.01/0.02", "hands": 103, "vpip": 0.466, "pfr": 0.35, "threeBet": 0.078, "foldTo3Bet": 0.2, "cbet": 0.174, "foldToCbet": null, "agg": 0.35060975609756095, "wtsd": 0.1951219512195122, "river": 0.4146341463414634 }, { "stake": "0.01/0.02", "hands": 99, "vpip": 0.061, "pfr": 0.061, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 99, "vpip": 0.051, "pfr": 0.04, "threeBet": 0.01, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 97, "vpip": 0.278, "pfr": 0.134, "threeBet": 0.082, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.4755434782608695, "wtsd": 0.2608695652173913, "river": 0.5869565217391305 }, { "stake": "0.01/0.02", "hands": 95, "vpip": 0.432, "pfr": 0.263, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 95, "vpip": 0.2, "pfr": 0.105, "threeBet": 0.021, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.25, "agg": 0.4642857142857143, "wtsd": 0.37142857142857144, "river": 0.6285714285714286 }, { "stake": "0.01/0.02", "hands": 94, "vpip": 0.245, "pfr": 0.011, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 94, "vpip": 0.298, "pfr": 0.138, "threeBet": 0.043, "foldTo3Bet": 0, "cbet": 0.25, "foldToCbet": null, "agg": 0.5303030303030303, "wtsd": 0.30303030303030304, "river": 0.42424242424242425 }, { "stake": "0.01/0.02", "hands": 94, "vpip": 0.074, "pfr": 0.011, "threeBet": 0.011, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.31249999999999994, "wtsd": 0.2857142857142857, "river": 0.5714285714285714 }, { "stake": "0.01/0.02", "hands": 91, "vpip": 0.33, "pfr": 0.055, "threeBet": 0.011, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.3, "agg": 0.7415254237288135, "wtsd": 0.3559322033898305, "river": 0.6271186440677966 }, { "stake": "0.01/0.02", "hands": 91, "vpip": 0.516, "pfr": 0.055, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 89, "vpip": 0.157, "pfr": 0.079, "threeBet": 0.022, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.625, "wtsd": 0.45, "river": 0.65 }, { "stake": "0.01/0.02", "hands": 89, "vpip": 0.236, "pfr": 0.067, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 88, "vpip": 0.057, "pfr": 0.045, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 88, "vpip": 0.205, "pfr": 0.114, "threeBet": 0.011, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 87, "vpip": 0.241, "pfr": 0.207, "threeBet": 0.057, "foldTo3Bet": 0.333, "cbet": 0.5, "foldToCbet": null, "agg": 0.6944444444444444, "wtsd": 0, "river": 0.3333333333333333 }, { "stake": "0.01/0.02", "hands": 87, "vpip": 0.287, "pfr": 0.046, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 86, "vpip": 0.302, "pfr": 0.209, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 86, "vpip": 0.221, "pfr": 0.14, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 86, "vpip": 0.07, "pfr": 0.047, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 86, "vpip": 0.163, "pfr": 0.105, "threeBet": 0.012, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 85, "vpip": 0.106, "pfr": 0.059, "threeBet": 0.035, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 84, "vpip": 0.512, "pfr": 0.274, "threeBet": 0.095, "foldTo3Bet": 0.143, "cbet": 0.125, "foldToCbet": null, "agg": 0.5, "wtsd": 0.2833333333333333, "river": 0.6 }, { "stake": "0.01/0.02", "hands": 83, "vpip": 0.349, "pfr": 0.169, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 81, "vpip": 0.37, "pfr": 0.123, "threeBet": 0.025, "foldTo3Bet": null, "cbet": 0.625, "foldToCbet": null, "agg": 0.6527777777777778, "wtsd": 0.24444444444444444, "river": 0.5333333333333333 }, { "stake": "0.01/0.02", "hands": 81, "vpip": 0.358, "pfr": 0.123, "threeBet": 0, "foldTo3Bet": null, "cbet": 0.667, "foldToCbet": null, "agg": 0.7203389830508474, "wtsd": 0.2542372881355932, "river": 0.4915254237288136 }, { "stake": "0.01/0.02", "hands": 80, "vpip": 0.275, "pfr": 0.1, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 80, "vpip": 0.263, "pfr": 0.063, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 80, "vpip": 0.588, "pfr": 0.362, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 80, "vpip": 0.338, "pfr": 0.263, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 79, "vpip": 0.241, "pfr": 0.101, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 79, "vpip": 0.519, "pfr": 0.241, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 78, "vpip": 0.128, "pfr": 0.026, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.2734375, "wtsd": 0.125, "river": 0.25 }, { "stake": "0.01/0.02", "hands": 78, "vpip": 0.205, "pfr": 0.103, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 78, "vpip": 0.577, "pfr": 0.295, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 77, "vpip": 0.584, "pfr": 0.286, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 77, "vpip": 0.208, "pfr": 0.104, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 77, "vpip": 0.26, "pfr": 0.169, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 76, "vpip": 0.342, "pfr": 0.039, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5681818181818182, "wtsd": 0.23636363636363636, "river": 0.5636363636363636 }, { "stake": "0.01/0.02", "hands": 76, "vpip": 0.184, "pfr": 0.092, "threeBet": 0.013, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.8333333333333333, "wtsd": 0.24242424242424243, "river": 0.45454545454545453 }, { "stake": "0.01/0.02", "hands": 75, "vpip": 0.56, "pfr": 0.08, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 75, "vpip": 0.587, "pfr": 0.387, "threeBet": 0.067, "foldTo3Bet": 0, "cbet": 0.294, "foldToCbet": 0.308, "agg": 0.6525735294117646, "wtsd": 0.3235294117647059, "river": 0.5 }, { "stake": "0.01/0.02", "hands": 74, "vpip": 0.324, "pfr": 0.041, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.625, "agg": 0.41158536585365846, "wtsd": 0.14634146341463414, "river": 0.4634146341463415 }, { "stake": "0.01/0.02", "hands": 74, "vpip": 0.378, "pfr": 0.176, "threeBet": 0.041, "foldTo3Bet": 0, "cbet": null, "foldToCbet": null, "agg": 0.36337209302325585, "wtsd": 0.20930232558139536, "river": 0.4418604651162791 }, { "stake": "0.01/0.02", "hands": 74, "vpip": 0.189, "pfr": 0.054, "threeBet": 0.014, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.33854166666666663, "wtsd": 0.16666666666666666, "river": 0.4166666666666667 }, { "stake": "0.01/0.02", "hands": 73, "vpip": 0.205, "pfr": 0.164, "threeBet": 0.027, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.546875, "wtsd": 0.3125, "river": 0.625 }, { "stake": "0.01/0.02", "hands": 72, "vpip": 0.264, "pfr": 0.097, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 71, "vpip": 0.169, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 70, "vpip": 0.2, "pfr": 0.157, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 70, "vpip": 0.529, "pfr": 0.443, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 69, "vpip": 0.159, "pfr": 0.029, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.6770833333333333, "wtsd": 0.2916666666666667, "river": 0.5833333333333334 }, { "stake": "0.01/0.02", "hands": 69, "vpip": 0.275, "pfr": 0.058, "threeBet": 0.014, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3392857142857143, "wtsd": 0.34285714285714286, "river": 0.5142857142857142 }, { "stake": "0.01/0.02", "hands": 69, "vpip": 0.565, "pfr": 0.261, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 68, "vpip": 0.265, "pfr": 0.044, "threeBet": 0.029, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.625, "agg": 0.36858974358974356, "wtsd": 0.1794871794871795, "river": 0.46153846153846156 }, { "stake": "0.01/0.02", "hands": 68, "vpip": 0.588, "pfr": 0.471, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 68, "vpip": 0.294, "pfr": 0.206, "threeBet": 0.015, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.703125, "wtsd": 0.125, "river": 0.25 }, { "stake": "0.01/0.02", "hands": 67, "vpip": 0.209, "pfr": 0.045, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 67, "vpip": 0.672, "pfr": 0.328, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 67, "vpip": 0.821, "pfr": 0.299, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 67, "vpip": 0.552, "pfr": 0.224, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 66, "vpip": 0.03, "pfr": 0.03, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 66, "vpip": 0.394, "pfr": 0.136, "threeBet": 0.015, "foldTo3Bet": 0.6, "cbet": null, "foldToCbet": 0.625, "agg": 0.6490384615384616, "wtsd": 0.2692307692307692, "river": 0.5384615384615384 }, { "stake": "0.01/0.02", "hands": 66, "vpip": 0.409, "pfr": 0.061, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 65, "vpip": 0.508, "pfr": 0.154, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 65, "vpip": 0.185, "pfr": 0.062, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3598484848484848, "wtsd": 0.18181818181818182, "river": 0.5151515151515151 }, { "stake": "0.01/0.02", "hands": 65, "vpip": 0.323, "pfr": 0.2, "threeBet": 0.015, "foldTo3Bet": null, "cbet": 0.3, "foldToCbet": null, "agg": 0.5178571428571429, "wtsd": 0.3142857142857143, "river": 0.6285714285714286 }, { "stake": "0.01/0.02", "hands": 64, "vpip": 0.281, "pfr": 0.047, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 63, "vpip": 0.111, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 63, "vpip": 0.222, "pfr": 0.016, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 63, "vpip": 0.206, "pfr": 0.016, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.4347826086956521, "wtsd": 0.21739130434782608, "river": 0.4782608695652174 }, { "stake": "0.01/0.02", "hands": 63, "vpip": 0.111, "pfr": 0.079, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 62, "vpip": 0.258, "pfr": 0.048, "threeBet": 0.032, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.6439393939393939, "wtsd": 0.21212121212121213, "river": 0.696969696969697 }, { "stake": "0.01/0.02", "hands": 61, "vpip": 0.262, "pfr": 0.213, "threeBet": 0.082, "foldTo3Bet": null, "cbet": 0, "foldToCbet": null, "agg": 0.2205882352941176, "wtsd": 0.5882352941176471, "river": 0.6470588235294118 }, { "stake": "0.01/0.02", "hands": 61, "vpip": 0.443, "pfr": 0.18, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 61, "vpip": 0.295, "pfr": 0.197, "threeBet": 0.082, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": 0.551470588235294, "wtsd": 0.29411764705882354, "river": 0.5294117647058824 }, { "stake": "0.01/0.02", "hands": 61, "vpip": 0.41, "pfr": 0.148, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 60, "vpip": 0.317, "pfr": 0.15, "threeBet": 0.033, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.833, "agg": 0.2951388888888889, "wtsd": 0.1111111111111111, "river": 0.4444444444444444 }, { "stake": "0.01/0.02", "hands": 60, "vpip": 0.283, "pfr": 0.1, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 59, "vpip": 0.271, "pfr": 0.119, "threeBet": 0.051, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.38690476190476186, "wtsd": 0.38095238095238093, "river": 0.6666666666666666 }, { "stake": "0.01/0.02", "hands": 58, "vpip": 0.259, "pfr": 0, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.26785714285714285, "wtsd": 0.14285714285714285, "river": 0.32142857142857145 }, { "stake": "0.01/0.02", "hands": 58, "vpip": 0.448, "pfr": 0.259, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 58, "vpip": 0.397, "pfr": 0.172, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 57, "vpip": 0.474, "pfr": 0.263, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 57, "vpip": 0.404, "pfr": 0.088, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.65625, "wtsd": 0.3, "river": 0.55 }, { "stake": "0.01/0.02", "hands": 57, "vpip": 0.211, "pfr": 0.158, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 57, "vpip": 0.246, "pfr": 0.175, "threeBet": 0.035, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 57, "vpip": 0.333, "pfr": 0.158, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 57, "vpip": 0.246, "pfr": 0.123, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 57, "vpip": 0.632, "pfr": 0.158, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 56, "vpip": 0.482, "pfr": 0.357, "threeBet": 0.054, "foldTo3Bet": null, "cbet": 0.471, "foldToCbet": null, "agg": 0.5769230769230769, "wtsd": 0.15384615384615385, "river": 0.38461538461538464 }, { "stake": "0.01/0.02", "hands": 56, "vpip": 0.732, "pfr": 0.214, "threeBet": 0.018, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.25, "agg": 0.7812499999999999, "wtsd": 0.2916666666666667, "river": 0.5 }, { "stake": "0.01/0.02", "hands": 56, "vpip": 0.357, "pfr": 0.143, "threeBet": 0.036, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.38602941176470584, "wtsd": 0.23529411764705882, "river": 0.6176470588235294 }, { "stake": "0.01/0.02", "hands": 56, "vpip": 0.393, "pfr": 0.196, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 56, "vpip": 0.179, "pfr": 0.107, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 56, "vpip": 0.893, "pfr": 0.464, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 56, "vpip": 0.5, "pfr": 0.143, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 55, "vpip": 0.182, "pfr": 0.109, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 55, "vpip": 0.255, "pfr": 0.073, "threeBet": 0.018, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3409090909090909, "wtsd": 0.2727272727272727, "river": 0.45454545454545453 }, { "stake": "0.01/0.02", "hands": 55, "vpip": 0.309, "pfr": 0.073, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3958333333333333, "wtsd": 0.26666666666666666, "river": 0.43333333333333335 }, { "stake": "0.01/0.02", "hands": 55, "vpip": 0.545, "pfr": 0.2, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 55, "vpip": 0.527, "pfr": 0.255, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 54, "vpip": 0.148, "pfr": 0.111, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 54, "vpip": 0.333, "pfr": 0.13, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.45454545454545453, "wtsd": 0.3333333333333333, "river": 0.5151515151515151 }, { "stake": "0.01/0.02", "hands": 54, "vpip": 0.241, "pfr": 0.037, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 54, "vpip": 0.352, "pfr": 0.111, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 53, "vpip": 0.226, "pfr": 0.132, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 53, "vpip": 0.151, "pfr": 0.038, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 53, "vpip": 0.226, "pfr": 0.075, "threeBet": 0.019, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.625, "wtsd": 0.14285714285714285, "river": 0.6190476190476191 }, { "stake": "0.01/0.02", "hands": 53, "vpip": 0.434, "pfr": 0.34, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 53, "vpip": 0.264, "pfr": 0.132, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 52, "vpip": 0.327, "pfr": 0.154, "threeBet": 0.038, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.60546875, "wtsd": 0.21875, "river": 0.4375 }, { "stake": "0.01/0.02", "hands": 52, "vpip": 0.462, "pfr": 0.077, "threeBet": 0.019, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.4, "wtsd": 0.36, "river": 0.52 }, { "stake": "0.01/0.02", "hands": 52, "vpip": 0.346, "pfr": 0.135, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 51, "vpip": 0.118, "pfr": 0.039, "threeBet": 0.02, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 51, "vpip": 0.412, "pfr": 0.275, "threeBet": 0.02, "foldTo3Bet": null, "cbet": 0.4, "foldToCbet": null, "agg": 0.60546875, "wtsd": 0.1875, "river": 0.59375 }, { "stake": "0.01/0.02", "hands": 51, "vpip": 0.588, "pfr": 0.216, "threeBet": 0, "foldTo3Bet": null, "cbet": 0.25, "foldToCbet": null, "agg": 0.4340277777777778, "wtsd": 0.19444444444444445, "river": 0.3055555555555556 }, { "stake": "0.01/0.02", "hands": 51, "vpip": 0.451, "pfr": 0.216, "threeBet": 0.02, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.275, "wtsd": 0.24, "river": 0.4 }, { "stake": "0.01/0.02", "hands": 51, "vpip": 0.275, "pfr": 0.118, "threeBet": 0.02, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.59375, "wtsd": 0.3, "river": 0.55 }, { "stake": "0.01/0.02", "hands": 51, "vpip": 0.627, "pfr": 0.392, "threeBet": 0.059, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": 0.5147058823529411, "wtsd": 0.20588235294117646, "river": 0.5588235294117647 }, { "stake": "0.01/0.02", "hands": 51, "vpip": 0.588, "pfr": 0.275, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 51, "vpip": 0.294, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 51, "vpip": 0.608, "pfr": 0.137, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 50, "vpip": 0.34, "pfr": 0.06, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3794642857142857, "wtsd": 0.14285714285714285, "river": 0.2857142857142857 }, { "stake": "0.01/0.02", "hands": 50, "vpip": 0.52, "pfr": 0.04, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 50, "vpip": 0.2, "pfr": 0.1, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 62, "vpip": 0.419, "pfr": 0.355, "threeBet": 0.032, "foldTo3Bet": null, "cbet": 0.667, "foldToCbet": null, "agg": null, "wtsd": 0.34782608695652173, "river": 0.43478260869565216 }, { "stake": "0.01/0.02", "hands": 49, "vpip": 0.429, "pfr": 0.143, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 49, "vpip": 0.327, "pfr": 0.286, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 49, "vpip": 0.265, "pfr": 0.143, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 49, "vpip": 0.469, "pfr": 0.02, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.8712121212121211, "wtsd": 0.30303030303030304, "river": 0.7272727272727273 }, { "stake": "0.01/0.02", "hands": 49, "vpip": 0.184, "pfr": 0.041, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 49, "vpip": 0.204, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 49, "vpip": 0.653, "pfr": 0.265, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 49, "vpip": 0.612, "pfr": 0.122, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 49, "vpip": 0.551, "pfr": 0.163, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 49, "vpip": 0.286, "pfr": 0.041, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 48, "vpip": 0.146, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 48, "vpip": 0.521, "pfr": 0.396, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 48, "vpip": 0.292, "pfr": 0.021, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 47, "vpip": 0.319, "pfr": 0.213, "threeBet": 0.043, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5859375, "wtsd": 0.3125, "river": 0.5 }, { "stake": "0.01/0.02", "hands": 47, "vpip": 0.553, "pfr": 0.085, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 47, "vpip": 0.362, "pfr": 0.234, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 47, "vpip": 0.362, "pfr": 0.213, "threeBet": 0.021, "foldTo3Bet": null, "cbet": 0, "foldToCbet": null, "agg": 0.175, "wtsd": 0.24, "river": 0.36 }, { "stake": "0.01/0.02", "hands": 47, "vpip": 0.511, "pfr": 0.128, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.6249999999999999, "wtsd": 0.3103448275862069, "river": 0.5862068965517241 }, { "stake": "0.01/0.02", "hands": 47, "vpip": 0.213, "pfr": 0.106, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 46, "vpip": 0.435, "pfr": 0.304, "threeBet": 0.13, "foldTo3Bet": 0, "cbet": 0.3, "foldToCbet": null, "agg": 0.6521739130434782, "wtsd": 0.43478260869565216, "river": 0.6086956521739131 }, { "stake": "0.01/0.02", "hands": 46, "vpip": 0.63, "pfr": 0.261, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 45, "vpip": 0.378, "pfr": 0.089, "threeBet": 0.044, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5288461538461539, "wtsd": 0.3076923076923077, "river": 0.5769230769230769 }, { "stake": "0.01/0.02", "hands": 45, "vpip": 0.378, "pfr": 0.2, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 45, "vpip": 0.533, "pfr": 0.022, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 45, "vpip": 0.333, "pfr": 0.178, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 45, "vpip": 0.4, "pfr": 0.2, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 45, "vpip": 0.556, "pfr": 0.378, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 45, "vpip": 0.467, "pfr": 0.022, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 45, "vpip": 0.556, "pfr": 0.156, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 45, "vpip": 0.4, "pfr": 0.311, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 45, "vpip": 0.267, "pfr": 0.044, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 44, "vpip": 0.045, "pfr": 0.023, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 44, "vpip": 0.273, "pfr": 0.182, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 44, "vpip": 0.068, "pfr": 0.023, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 44, "vpip": 0.364, "pfr": 0.227, "threeBet": 0.068, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": 0.8152173913043478, "wtsd": 0.21739130434782608, "river": 0.6521739130434783 }, { "stake": "0.01/0.02", "hands": 44, "vpip": 0.568, "pfr": 0.091, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 44, "vpip": 0.25, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 44, "vpip": 0.568, "pfr": 0.341, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 43, "vpip": 0.419, "pfr": 0.302, "threeBet": 0.116, "foldTo3Bet": null, "cbet": 0, "foldToCbet": null, "agg": 0.6, "wtsd": 0.44, "river": 0.48 }, { "stake": "0.01/0.02", "hands": 43, "vpip": 0.512, "pfr": 0.093, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 43, "vpip": 0.372, "pfr": 0.209, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 43, "vpip": 0.233, "pfr": 0.047, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 42, "vpip": 0.452, "pfr": 0.19, "threeBet": 0.048, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5592105263157894, "wtsd": 0.3157894736842105, "river": 0.6842105263157895 }, { "stake": "0.01/0.02", "hands": 42, "vpip": 0.286, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 42, "vpip": 0.738, "pfr": 0.167, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 42, "vpip": 0.167, "pfr": 0.024, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 42, "vpip": 0.262, "pfr": 0.095, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 42, "vpip": 0.262, "pfr": 0.071, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.341, "pfr": 0.024, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.146, "pfr": 0.122, "threeBet": 0.024, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.488, "pfr": 0.146, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.512, "pfr": 0.049, "threeBet": 0.024, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.625, "agg": 0.5208333333333334, "wtsd": 0.13333333333333333, "river": 0.6 }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.268, "pfr": 0.024, "threeBet": 0.024, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5592105263157894, "wtsd": 0.3684210526315789, "river": 0.5789473684210527 }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.39, "pfr": 0.146, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.268, "pfr": 0.024, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.488, "pfr": 0.122, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.268, "pfr": 0.073, "threeBet": 0.024, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.625, "wtsd": 0.3333333333333333, "river": 0.5714285714285714 }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.463, "pfr": 0.244, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.3, "pfr": 0.025, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.2, "pfr": 0.15, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.175, "pfr": 0.1, "threeBet": 0.05, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.1, "pfr": 0.1, "threeBet": 0.025, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.25, "pfr": 0.075, "threeBet": 0.05, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5059523809523809, "wtsd": 0.23809523809523808, "river": 0.42857142857142855 }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.375, "pfr": 0.175, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.1, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.6, "pfr": 0.425, "threeBet": 0.1, "foldTo3Bet": 0.6, "cbet": 0.333, "foldToCbet": null, "agg": 0.525, "wtsd": 0.4, "river": 0.4 }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.55, "pfr": 0.225, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.375, "pfr": 0.1, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.475, "pfr": 0.325, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.275, "pfr": 0.025, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.3, "pfr": 0.025, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.525, "pfr": 0.225, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.175, "pfr": 0.15, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.9, "pfr": 0.625, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.275, "pfr": 0.05, "threeBet": 0.025, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.40625, "wtsd": 0.15, "river": 0.35 }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.35, "pfr": 0.225, "threeBet": 0.05, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5902777777777778, "wtsd": 0.2777777777777778, "river": 0.5 }, { "stake": "0.05/0.1", "hands": 1124, "vpip": 0.145, "pfr": 0.094, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 1119, "vpip": 0.149, "pfr": 0.097, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 1118, "vpip": 0.198, "pfr": 0.126, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 1108, "vpip": 0.247, "pfr": 0.101, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 1102, "vpip": 0.163, "pfr": 0.117, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 1102, "vpip": 0.165, "pfr": 0.113, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 1096, "vpip": 0.203, "pfr": 0.101, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 1081, "vpip": 0.2, "pfr": 0.108, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 1035, "vpip": 0.182, "pfr": 0.118, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 849, "vpip": 0.135, "pfr": 0.034, "threeBet": 0.011, "foldTo3Bet": null, "cbet": 0.273, "foldToCbet": 0.538, "agg": 0.6392045454545454, "wtsd": 0.30113636363636365, "river": 0.5056818181818182 }, { "stake": "0.05/0.1", "hands": 754, "vpip": 0.241, "pfr": 0.166, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 656, "vpip": 0.165, "pfr": 0.137, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 535, "vpip": 0.207, "pfr": 0.172, "threeBet": 0.028, "foldTo3Bet": 0.5, "cbet": 0.482, "foldToCbet": 0.615, "agg": 0.46728971962616817, "wtsd": 0.308411214953271, "river": 0.4392523364485981 }, { "stake": "0.05/0.1", "hands": 507, "vpip": 0.107, "pfr": 0.039, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 502, "vpip": 0.124, "pfr": 0.07, "threeBet": 0.01, "foldTo3Bet": 0.2, "cbet": 0.364, "foldToCbet": 0.333, "agg": 0.5833333333333334, "wtsd": 0.18666666666666668, "river": 0.4533333333333333 }, { "stake": "0.05/0.1", "hands": 474, "vpip": 0.175, "pfr": 0.152, "threeBet": 0.023, "foldTo3Bet": 0.462, "cbet": 0.5, "foldToCbet": null, "agg": 0.5606617647058822, "wtsd": 0.3235294117647059, "river": 0.45588235294117646 }, { "stake": "0.05/0.1", "hands": 441, "vpip": 0.095, "pfr": 0.041, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 398, "vpip": 0.412, "pfr": 0.281, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 390, "vpip": 0.218, "pfr": 0.09, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 386, "vpip": 0.132, "pfr": 0.114, "threeBet": 0.018, "foldTo3Bet": 0.2, "cbet": 0.542, "foldToCbet": null, "agg": 0.529891304347826, "wtsd": 0.2608695652173913, "river": 0.5 }, { "stake": "0.05/0.1", "hands": 381, "vpip": 0.126, "pfr": 0.058, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 381, "vpip": 0.184, "pfr": 0.102, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 351, "vpip": 0.165, "pfr": 0.134, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 347, "vpip": 0.153, "pfr": 0.138, "threeBet": 0.02, "foldTo3Bet": 0.4, "cbet": 0.333, "foldToCbet": null, "agg": 0.6365740740740741, "wtsd": 0.12962962962962962, "river": 0.4444444444444444 }, { "stake": "0.05/0.1", "hands": 329, "vpip": 0.119, "pfr": 0.061, "threeBet": 6e-3, "foldTo3Bet": null, "cbet": 0.077, "foldToCbet": 0.556, "agg": 0.4971590909090909, "wtsd": 0.18181818181818182, "river": 0.4090909090909091 }, { "stake": "0.05/0.1", "hands": 327, "vpip": 0.122, "pfr": 0.064, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 325, "vpip": 0.154, "pfr": 0.092, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 304, "vpip": 0.174, "pfr": 0.128, "threeBet": 0.023, "foldTo3Bet": 0, "cbet": 0.393, "foldToCbet": 0.545, "agg": 0.6142241379310344, "wtsd": 0.13793103448275862, "river": 0.4827586206896552 }, { "stake": "0.05/0.1", "hands": 301, "vpip": 0.123, "pfr": 0.06, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 298, "vpip": 0.178, "pfr": 0.111, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 295, "vpip": 0.115, "pfr": 0.092, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 274, "vpip": 0.12, "pfr": 0.029, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 260, "vpip": 0.362, "pfr": 0.254, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 256, "vpip": 0.07, "pfr": 0.055, "threeBet": 0.023, "foldTo3Bet": null, "cbet": 0.222, "foldToCbet": null, "agg": 0.4629629629629629, "wtsd": 0.25925925925925924, "river": 0.4074074074074074 }, { "stake": "0.05/0.1", "hands": 248, "vpip": 0.31, "pfr": 0.117, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 248, "vpip": 0.141, "pfr": 0.093, "threeBet": 0.012, "foldTo3Bet": null, "cbet": 0.706, "foldToCbet": null, "agg": 0.7083333333333334, "wtsd": 0.23333333333333334, "river": 0.4 }, { "stake": "0.05/0.1", "hands": 247, "vpip": 0.105, "pfr": 0.057, "threeBet": 4e-3, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": 0.41666666666666663, "wtsd": 0.09523809523809523, "river": 0.38095238095238093 }, { "stake": "0.05/0.1", "hands": 231, "vpip": 0.117, "pfr": 0.108, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 223, "vpip": 0.646, "pfr": 0.332, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 216, "vpip": 0.282, "pfr": 0.213, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 215, "vpip": 0.265, "pfr": 0.167, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 215, "vpip": 0.191, "pfr": 0.149, "threeBet": 9e-3, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": 0.49679487179487175, "wtsd": 0.2564102564102564, "river": 0.38461538461538464 }, { "stake": "0.05/0.1", "hands": 211, "vpip": 0.1, "pfr": 0.081, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 202, "vpip": 0.163, "pfr": 0.04, "threeBet": 0.01, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.5, "agg": 0.28409090909090906, "wtsd": 0.22727272727272727, "river": 0.5454545454545454 }, { "stake": "0.05/0.1", "hands": 199, "vpip": 0.307, "pfr": 0.075, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 197, "vpip": 0.289, "pfr": 0.157, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 195, "vpip": 0.174, "pfr": 0.067, "threeBet": 0.01, "foldTo3Bet": null, "cbet": 0.3, "foldToCbet": 0.222, "agg": 0.6465517241379309, "wtsd": 0.5172413793103449, "river": 0.5689655172413793 }, { "stake": "0.05/0.1", "hands": 188, "vpip": 0.176, "pfr": 0.064, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 185, "vpip": 0.135, "pfr": 0.092, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 177, "vpip": 0.48, "pfr": 0.186, "threeBet": 0.062, "foldTo3Bet": 0.111, "cbet": 0.389, "foldToCbet": 0.529, "agg": 0.6196120689655171, "wtsd": 0.3275862068965517, "river": 0.5431034482758621 }, { "stake": "0.05/0.1", "hands": 177, "vpip": 0.158, "pfr": 0.13, "threeBet": 0.011, "foldTo3Bet": 0.6, "cbet": 0.75, "foldToCbet": null, "agg": 0.625, "wtsd": 0.35, "river": 0.45 }, { "stake": "0.05/0.1", "hands": 176, "vpip": 0.114, "pfr": 0.051, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 172, "vpip": 0.128, "pfr": 0.047, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 171, "vpip": 0.222, "pfr": 0.041, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 168, "vpip": 0.155, "pfr": 0.125, "threeBet": 0.036, "foldTo3Bet": null, "cbet": 0.3, "foldToCbet": null, "agg": 0.5654761904761905, "wtsd": 0.2857142857142857, "river": 0.6190476190476191 }, { "stake": "0.05/0.1", "hands": 167, "vpip": 0.323, "pfr": 0.24, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 163, "vpip": 0.221, "pfr": 0.037, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 161, "vpip": 0.416, "pfr": 0.273, "threeBet": 0.068, "foldTo3Bet": 0.2, "cbet": 0.294, "foldToCbet": 0.889, "agg": 0.7854729729729729, "wtsd": 0.36486486486486486, "river": 0.5675675675675675 }, { "stake": "0.05/0.1", "hands": 160, "vpip": 0.094, "pfr": 0.031, "threeBet": 6e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5092592592592592, "wtsd": 0.25925925925925924, "river": 0.5555555555555556 }, { "stake": "0.05/0.1", "hands": 157, "vpip": 0.567, "pfr": 0.242, "threeBet": 0.051, "foldTo3Bet": 0, "cbet": 0.12, "foldToCbet": 0.3, "agg": 0.6432481751824817, "wtsd": 0.30656934306569344, "river": 0.5693430656934306 }, { "stake": "0.05/0.1", "hands": 155, "vpip": 0.129, "pfr": 0.039, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 149, "vpip": 0.201, "pfr": 0.114, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 148, "vpip": 0, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 146, "vpip": 0.185, "pfr": 0.13, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 144, "vpip": 0.167, "pfr": 0.118, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 141, "vpip": 0.156, "pfr": 0.092, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 141, "vpip": 0.199, "pfr": 0.17, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 140, "vpip": 0.2, "pfr": 0.093, "threeBet": 7e-3, "foldTo3Bet": 0.2, "cbet": null, "foldToCbet": 0.375, "agg": 0.6653225806451613, "wtsd": 0.2903225806451613, "river": 0.5483870967741935 }, { "stake": "0.05/0.1", "hands": 138, "vpip": 0.203, "pfr": 0.13, "threeBet": 0.022, "foldTo3Bet": null, "cbet": 0.471, "foldToCbet": null, "agg": 0.5087209302325582, "wtsd": 0.18604651162790697, "river": 0.4418604651162791 }, { "stake": "0.05/0.1", "hands": 136, "vpip": 0.382, "pfr": 0.154, "threeBet": 0.044, "foldTo3Bet": 0.222, "cbet": 0.111, "foldToCbet": 0.381, "agg": 0.5492424242424242, "wtsd": 0.30303030303030304, "river": 0.48484848484848486 }, { "stake": "0.05/0.1", "hands": 134, "vpip": 0.172, "pfr": 0.082, "threeBet": 0.022, "foldTo3Bet": null, "cbet": 0.25, "foldToCbet": null, "agg": 0.6066176470588235, "wtsd": 0.20588235294117646, "river": 0.38235294117647056 }, { "stake": "0.05/0.1", "hands": 132, "vpip": 0.136, "pfr": 0.098, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 132, "vpip": 0.167, "pfr": 0.091, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 128, "vpip": 0.109, "pfr": 0.102, "threeBet": 0.031, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5, "wtsd": 0.3333333333333333, "river": 0.4 }, { "stake": "0.05/0.1", "hands": 128, "vpip": 0.195, "pfr": 0.125, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 128, "vpip": 0.227, "pfr": 0.055, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 124, "vpip": 0.113, "pfr": 0.065, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 122, "vpip": 0.254, "pfr": 0.082, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 122, "vpip": 0.172, "pfr": 0.131, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 120, "vpip": 0.383, "pfr": 0.308, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 120, "vpip": 0.292, "pfr": 0.108, "threeBet": 0.042, "foldTo3Bet": null, "cbet": 0.545, "foldToCbet": 0.7, "agg": 0.3885135135135135, "wtsd": 0.10810810810810811, "river": 0.35135135135135137 }, { "stake": "0.05/0.1", "hands": 119, "vpip": 0.193, "pfr": 0.092, "threeBet": 0.017, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.8035714285714285, "wtsd": 0.3333333333333333, "river": 0.42857142857142855 }, { "stake": "0.05/0.1", "hands": 118, "vpip": 0.254, "pfr": 0.178, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 112, "vpip": 0.259, "pfr": 0.071, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 111, "vpip": 0.234, "pfr": 0.063, "threeBet": 0.018, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.5, "agg": 0.3875, "wtsd": 0.36, "river": 0.54 }, { "stake": "0.05/0.1", "hands": 111, "vpip": 0.198, "pfr": 0.072, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.375, "agg": 0.48828125, "wtsd": 0.1875, "river": 0.4375 }, { "stake": "0.05/0.1", "hands": 111, "vpip": 0.432, "pfr": 0.261, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 110, "vpip": 0.173, "pfr": 0.109, "threeBet": 0.055, "foldTo3Bet": null, "cbet": 0.625, "foldToCbet": null, "agg": 0.6249999999999999, "wtsd": 0.34782608695652173, "river": 0.6086956521739131 }, { "stake": "0.05/0.1", "hands": 110, "vpip": 0.273, "pfr": 0.218, "threeBet": 0.045, "foldTo3Bet": 0.333, "cbet": 0.611, "foldToCbet": 0.625, "agg": 0.6907894736842105, "wtsd": 0.18421052631578946, "river": 0.4473684210526316 }, { "stake": "0.05/0.1", "hands": 107, "vpip": 0.168, "pfr": 0.065, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 107, "vpip": 0.439, "pfr": 0.262, "threeBet": 0.056, "foldTo3Bet": 0, "cbet": 0.421, "foldToCbet": 0.375, "agg": 0.581140350877193, "wtsd": 0.3508771929824561, "river": 0.5087719298245614 }, { "stake": "0.05/0.1", "hands": 107, "vpip": 0.187, "pfr": 0.084, "threeBet": 0.019, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5387931034482758, "wtsd": 0.27586206896551724, "river": 0.3793103448275862 }, { "stake": "0.05/0.1", "hands": 107, "vpip": 0.318, "pfr": 0.252, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 107, "vpip": 0.15, "pfr": 0.131, "threeBet": 0.037, "foldTo3Bet": null, "cbet": 0.444, "foldToCbet": null, "agg": 0.5147058823529411, "wtsd": 0.23529411764705882, "river": 0.5882352941176471 }, { "stake": "0.05/0.1", "hands": 105, "vpip": 0.362, "pfr": 0.067, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.375, "agg": 0.5989583333333334, "wtsd": 0.20833333333333334, "river": 0.3888888888888889 }, { "stake": "0.05/0.1", "hands": 105, "vpip": 0.229, "pfr": 0.038, "threeBet": 0.01, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.5, "agg": 0.5902777777777778, "wtsd": 0.3333333333333333, "river": 0.5277777777777778 }, { "stake": "0.05/0.1", "hands": 104, "vpip": 0.538, "pfr": 0.077, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 102, "vpip": 0.647, "pfr": 0.353, "threeBet": 0.059, "foldTo3Bet": 0.091, "cbet": 0.393, "foldToCbet": 0.125, "agg": 0.9773936170212766, "wtsd": 0.2765957446808511, "river": 0.7021276595744681 }, { "stake": "0.05/0.1", "hands": 100, "vpip": 0.25, "pfr": 0.16, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 99, "vpip": 0.384, "pfr": 0.131, "threeBet": 0.051, "foldTo3Bet": 0, "cbet": null, "foldToCbet": 0.273, "agg": 0.474537037037037, "wtsd": 0.3148148148148148, "river": 0.5370370370370371 }, { "stake": "0.05/0.1", "hands": 98, "vpip": 0.163, "pfr": 0.133, "threeBet": 0.01, "foldTo3Bet": null, "cbet": 0.25, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 97, "vpip": 0.361, "pfr": 0.186, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 97, "vpip": 0.546, "pfr": 0.216, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 96, "vpip": 0.094, "pfr": 0.042, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 96, "vpip": 0.031, "pfr": 0.021, "threeBet": 0.01, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 95, "vpip": 0.095, "pfr": 0.021, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 94, "vpip": 0.266, "pfr": 0.16, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 94, "vpip": 0.511, "pfr": 0.085, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 93, "vpip": 0.097, "pfr": 0.032, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.19736842105263155, "wtsd": 0.10526315789473684, "river": 0.3157894736842105 }, { "stake": "0.05/0.1", "hands": 93, "vpip": 0.237, "pfr": 0.043, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 92, "vpip": 0.228, "pfr": 0.13, "threeBet": 0.011, "foldTo3Bet": null, "cbet": 0.333, "foldToCbet": null, "agg": 0.36458333333333326, "wtsd": 0.125, "river": 0.3333333333333333 }, { "stake": "0.05/0.1", "hands": 92, "vpip": 0.141, "pfr": 0.087, "threeBet": 0.011, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3676470588235294, "wtsd": 0.17647058823529413, "river": 0.23529411764705882 }, { "stake": "0.05/0.1", "hands": 89, "vpip": 0.202, "pfr": 0.112, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 88, "vpip": 0.273, "pfr": 0.091, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 87, "vpip": 0.184, "pfr": 0.161, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 86, "vpip": 0.256, "pfr": 0.035, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 84, "vpip": 0.238, "pfr": 0.083, "threeBet": 0.012, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.31249999999999994, "wtsd": 0.2857142857142857, "river": 0.39285714285714285 }, { "stake": "0.05/0.1", "hands": 83, "vpip": 0.193, "pfr": 0.193, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 83, "vpip": 0.072, "pfr": 0.048, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 83, "vpip": 0.325, "pfr": 0.181, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 83, "vpip": 0.301, "pfr": 0.048, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 82, "vpip": 0.134, "pfr": 0.098, "threeBet": 0.037, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5078125, "wtsd": 0.125, "river": 0.375 }, { "stake": "0.05/0.1", "hands": 82, "vpip": 0.341, "pfr": 0.11, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 80, "vpip": 0.188, "pfr": 0.15, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 80, "vpip": 0.413, "pfr": 0.013, "threeBet": 0.013, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.231, "agg": 0.40509259259259256, "wtsd": 0.2222222222222222, "river": 0.5 }, { "stake": "0.05/0.1", "hands": 80, "vpip": 0.275, "pfr": 0.125, "threeBet": 0.013, "foldTo3Bet": 0.2, "cbet": null, "foldToCbet": null, "agg": 0.49418604651162795, "wtsd": 0.18604651162790697, "river": 0.46511627906976744 }, { "stake": "0.05/0.1", "hands": 80, "vpip": 0.125, "pfr": 0.113, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 78, "vpip": 0.256, "pfr": 0.231, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 78, "vpip": 0.141, "pfr": 0.038, "threeBet": 0.013, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.7102272727272727, "wtsd": 0.09090909090909091, "river": 0.4090909090909091 }, { "stake": "0.05/0.1", "hands": 78, "vpip": 0.231, "pfr": 0.231, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 78, "vpip": 0.231, "pfr": 0.077, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 75, "vpip": 0.187, "pfr": 0.093, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 75, "vpip": 0.16, "pfr": 0.133, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 74, "vpip": 0.162, "pfr": 0.095, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 74, "vpip": 0.365, "pfr": 0.068, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 74, "vpip": 0.351, "pfr": 0.068, "threeBet": 0.027, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.6696428571428571, "wtsd": 0.35714285714285715, "river": 0.5476190476190477 }, { "stake": "0.05/0.1", "hands": 74, "vpip": 0.216, "pfr": 0.189, "threeBet": 0.014, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": 0.625, "wtsd": 0.3333333333333333, "river": 0.6 }, { "stake": "0.05/0.1", "hands": 73, "vpip": 0.384, "pfr": 0.137, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 72, "vpip": 0.167, "pfr": 0.069, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 72, "vpip": 0.25, "pfr": 0.111, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 72, "vpip": 0.264, "pfr": 0.056, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.7291666666666666, "wtsd": 0.23333333333333334, "river": 0.7 }, { "stake": "0.05/0.1", "hands": 71, "vpip": 0.423, "pfr": 0.338, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 71, "vpip": 0.085, "pfr": 0.014, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 71, "vpip": 0.521, "pfr": 0.169, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 71, "vpip": 0.352, "pfr": 0.197, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 71, "vpip": 0.254, "pfr": 0.056, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 69, "vpip": 0.478, "pfr": 0.13, "threeBet": 0.014, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.583, "agg": 0.65625, "wtsd": 0.25, "river": 0.45 }, { "stake": "0.05/0.1", "hands": 69, "vpip": 0.42, "pfr": 0.043, "threeBet": 0.014, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.333, "agg": 0.5654761904761905, "wtsd": 0.35714285714285715, "river": 0.5476190476190477 }, { "stake": "0.05/0.1", "hands": 69, "vpip": 0.13, "pfr": 0.043, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 68, "vpip": 0.618, "pfr": 0.397, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 68, "vpip": 0.162, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 68, "vpip": 0.221, "pfr": 0.191, "threeBet": 0, "foldTo3Bet": null, "cbet": 1, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 67, "vpip": 0.119, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 67, "vpip": 0.567, "pfr": 0.284, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 67, "vpip": 0.06, "pfr": 0.06, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 67, "vpip": 0.328, "pfr": 0.134, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 66, "vpip": 0.439, "pfr": 0.288, "threeBet": 0.091, "foldTo3Bet": 0.2, "cbet": null, "foldToCbet": null, "agg": 0.43269230769230765, "wtsd": 0.23076923076923078, "river": 0.34615384615384615 }, { "stake": "0.05/0.1", "hands": 66, "vpip": 0.152, "pfr": 0.106, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 65, "vpip": 0.308, "pfr": 0.185, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 64, "vpip": 0.188, "pfr": 0.078, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 64, "vpip": 0.344, "pfr": 0.203, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 64, "vpip": 0.25, "pfr": 0.078, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 64, "vpip": 0.234, "pfr": 0.203, "threeBet": 0, "foldTo3Bet": null, "cbet": 0.778, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 63, "vpip": 0.333, "pfr": 0.143, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 63, "vpip": 0.27, "pfr": 0.063, "threeBet": 0.048, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.4464285714285714, "wtsd": 0.25, "river": 0.42857142857142855 }, { "stake": "0.05/0.1", "hands": 63, "vpip": 0.175, "pfr": 0.095, "threeBet": 0.016, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.9027777777777777, "wtsd": 0.2222222222222222, "river": 0.48148148148148145 }, { "stake": "0.05/0.1", "hands": 63, "vpip": 0.286, "pfr": 0.063, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.364, "agg": 0.475, "wtsd": 0.2, "river": 0.44 }, { "stake": "0.05/0.1", "hands": 62, "vpip": 0.145, "pfr": 0.113, "threeBet": 0.048, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 62, "vpip": 0.177, "pfr": 0.129, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 62, "vpip": 0.21, "pfr": 0.129, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 61, "vpip": 0.344, "pfr": 0.082, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 60, "vpip": 0.15, "pfr": 0.1, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 60, "vpip": 0.183, "pfr": 0.067, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 60, "vpip": 0.467, "pfr": 0.15, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 60, "vpip": 0.067, "pfr": 0.033, "threeBet": 0.017, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5555555555555556, "wtsd": 0.2222222222222222, "river": 0.6666666666666666 }, { "stake": "0.05/0.1", "hands": 60, "vpip": 0.267, "pfr": 0.017, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 60, "vpip": 0.2, "pfr": 0.067, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 59, "vpip": 0.407, "pfr": 0.102, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 59, "vpip": 0.458, "pfr": 0.288, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 58, "vpip": 0.5, "pfr": 0.241, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 58, "vpip": 0.138, "pfr": 0.017, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5434782608695652, "wtsd": 0.21739130434782608, "river": 0.391304347826087 }, { "stake": "0.05/0.1", "hands": 57, "vpip": 0.14, "pfr": 0.123, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 57, "vpip": 0.579, "pfr": 0.404, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 57, "vpip": 0.807, "pfr": 0.439, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 57, "vpip": 0.298, "pfr": 0.123, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 56, "vpip": 0.054, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 56, "vpip": 0.321, "pfr": 0.125, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 56, "vpip": 0.429, "pfr": 0.179, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 56, "vpip": 0.214, "pfr": 0.071, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 55, "vpip": 0.636, "pfr": 0.273, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 55, "vpip": 0.255, "pfr": 0.2, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 55, "vpip": 0.382, "pfr": 0.055, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 55, "vpip": 0.309, "pfr": 0.2, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 55, "vpip": 0.273, "pfr": 0.091, "threeBet": 0.055, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.6985294117647058, "wtsd": 0.29411764705882354, "river": 0.7058823529411765 }, { "stake": "0.05/0.1", "hands": 54, "vpip": 0.63, "pfr": 0.111, "threeBet": 0.056, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.385, "agg": 0.5729166666666666, "wtsd": 0.25, "river": 0.6875 }, { "stake": "0.05/0.1", "hands": 54, "vpip": 0.352, "pfr": 0.111, "threeBet": 0.037, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.5, "agg": 0.7932692307692307, "wtsd": 0.3076923076923077, "river": 0.5384615384615384 }, { "stake": "0.05/0.1", "hands": 54, "vpip": 0.148, "pfr": 0.111, "threeBet": 0.056, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 54, "vpip": 0.389, "pfr": 0.259, "threeBet": 0.037, "foldTo3Bet": 0.286, "cbet": 0.222, "foldToCbet": null, "agg": 0.5113636363636364, "wtsd": 0.48484848484848486, "river": 0.6060606060606061 }, { "stake": "0.05/0.1", "hands": 54, "vpip": 0.444, "pfr": 0.241, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 54, "vpip": 0.241, "pfr": 0.056, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 53, "vpip": 0.377, "pfr": 0.283, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 53, "vpip": 0.528, "pfr": 0.34, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 53, "vpip": 0.396, "pfr": 0.17, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 53, "vpip": 0.321, "pfr": 0.189, "threeBet": 0.075, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5555555555555555, "wtsd": 0.2962962962962963, "river": 0.4444444444444444 }, { "stake": "0.05/0.1", "hands": 53, "vpip": 0.321, "pfr": 0.189, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 53, "vpip": 0.264, "pfr": 0.019, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 53, "vpip": 0.189, "pfr": 0.038, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 53, "vpip": 0.189, "pfr": 0.038, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 52, "vpip": 0.481, "pfr": 0.327, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 52, "vpip": 0.25, "pfr": 0.096, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 52, "vpip": 0.135, "pfr": 0.038, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 51, "vpip": 0.235, "pfr": 0.196, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 51, "vpip": 0.745, "pfr": 0.176, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 51, "vpip": 0.137, "pfr": 0.039, "threeBet": 0.02, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 51, "vpip": 0.216, "pfr": 0.059, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 51, "vpip": 0.137, "pfr": 0.137, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 50, "vpip": 0.5, "pfr": 0.28, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 50, "vpip": 0.34, "pfr": 0.14, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 50, "vpip": 0.2, "pfr": 0.02, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 50, "vpip": 0.14, "pfr": 0.12, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 50, "vpip": 0.14, "pfr": 0.02, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 50, "vpip": 0.26, "pfr": 0.08, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 49, "vpip": 0.102, "pfr": 0.041, "threeBet": 0.02, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 49, "vpip": 0.49, "pfr": 0.041, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 49, "vpip": 0.367, "pfr": 0.184, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 49, "vpip": 0.204, "pfr": 0.082, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 49, "vpip": 0.102, "pfr": 0.02, "threeBet": 0.02, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 49, "vpip": 0.163, "pfr": 0.02, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 48, "vpip": 0.167, "pfr": 0.083, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 48, "vpip": 0.313, "pfr": 0.125, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 48, "vpip": 0.583, "pfr": 0.208, "threeBet": 0.042, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0, "agg": 0.9821428571428571, "wtsd": 0.37142857142857144, "river": 0.7428571428571429 }, { "stake": "0.05/0.1", "hands": 48, "vpip": 0.271, "pfr": 0, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.35714285714285715, "wtsd": 0.19047619047619047, "river": 0.47619047619047616 }, { "stake": "0.05/0.1", "hands": 48, "vpip": 0.188, "pfr": 0.083, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 47, "vpip": 0.702, "pfr": 0.383, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 47, "vpip": 0.362, "pfr": 0.298, "threeBet": 0.021, "foldTo3Bet": null, "cbet": 0.273, "foldToCbet": null, "agg": 0.4779411764705882, "wtsd": 0.11764705882352941, "river": 0.47058823529411764 }, { "stake": "0.05/0.1", "hands": 46, "vpip": 0.174, "pfr": 0.109, "threeBet": 0.043, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5921052631578947, "wtsd": 0.21052631578947367, "river": 0.42105263157894735 }, { "stake": "0.05/0.1", "hands": 46, "vpip": 0.261, "pfr": 0.109, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 46, "vpip": 0.543, "pfr": 0.174, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 46, "vpip": 0.543, "pfr": 0.261, "threeBet": 0.087, "foldTo3Bet": null, "cbet": 0.4, "foldToCbet": null, "agg": 0.41118421052631576, "wtsd": 0.21052631578947367, "river": 0.5263157894736842 }, { "stake": "0.05/0.1", "hands": 45, "vpip": 0.378, "pfr": 0.067, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 45, "vpip": 0.156, "pfr": 0.022, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 45, "vpip": 0.4, "pfr": 0.2, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 45, "vpip": 0.533, "pfr": 0.267, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 45, "vpip": 0.244, "pfr": 0.089, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 45, "vpip": 0.089, "pfr": 0.067, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 44, "vpip": 0.091, "pfr": 0.091, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 44, "vpip": 0.182, "pfr": 0.182, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 44, "vpip": 0.341, "pfr": 0.159, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 44, "vpip": 0.227, "pfr": 0.114, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 44, "vpip": 0.318, "pfr": 0.136, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 44, "vpip": 0.386, "pfr": 0.136, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 44, "vpip": 0.341, "pfr": 0.136, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 44, "vpip": 0.25, "pfr": 0.045, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 44, "vpip": 0.227, "pfr": 0.068, "threeBet": 0.023, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5397727272727272, "wtsd": 0.22727272727272727, "river": 0.5454545454545454 }, { "stake": "0.05/0.1", "hands": 44, "vpip": 0.409, "pfr": 0.136, "threeBet": 0.091, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.6971153846153846, "wtsd": 0.15384615384615385, "river": 0.4230769230769231 }, { "stake": "0.05/0.1", "hands": 44, "vpip": 0.068, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 44, "vpip": 0.227, "pfr": 0.114, "threeBet": 0.045, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.21875, "wtsd": 0.3, "river": 0.5 }, { "stake": "0.05/0.1", "hands": 43, "vpip": 0.395, "pfr": 0.302, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 42, "vpip": 0.429, "pfr": 0.095, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.625, "wtsd": 0.16666666666666666, "river": 0.6 }, { "stake": "0.05/0.1", "hands": 42, "vpip": 0.429, "pfr": 0.167, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 42, "vpip": 0.262, "pfr": 0.095, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 42, "vpip": 0.286, "pfr": 0.095, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 42, "vpip": 0.5, "pfr": 0.19, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.091, "agg": 0.642361111111111, "wtsd": 0.4166666666666667, "river": 0.6944444444444444 }, { "stake": "0.05/0.1", "hands": 42, "vpip": 0.167, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 42, "vpip": 0.286, "pfr": 0.143, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 42, "vpip": 0.071, "pfr": 0.071, "threeBet": 0.024, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 41, "vpip": 0.268, "pfr": 0.244, "threeBet": 0.073, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 41, "vpip": 0.171, "pfr": 0.049, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 41, "vpip": 0.537, "pfr": 0.146, "threeBet": 0.073, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.6048387096774194, "wtsd": 0.3548387096774194, "river": 0.5161290322580645 }, { "stake": "0.05/0.1", "hands": 41, "vpip": 0.317, "pfr": 0.195, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 41, "vpip": 0.146, "pfr": 0.122, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 41, "vpip": 0.707, "pfr": 0.293, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 41, "vpip": 0.171, "pfr": 0, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 41, "vpip": 0.415, "pfr": 0.244, "threeBet": 0.098, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.2556818181818182, "wtsd": 0.18181818181818182, "river": 0.45454545454545453 }, { "stake": "0.05/0.1", "hands": 40, "vpip": 0.425, "pfr": 0.325, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 40, "vpip": 0.4, "pfr": 0.125, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 40, "vpip": 0.45, "pfr": 0.15, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.05/0.1", "hands": 40, "vpip": 0.175, "pfr": 0.075, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 1352, "vpip": 0.242, "pfr": 0.104, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 1344, "vpip": 0.19, "pfr": 0.092, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 1337, "vpip": 0.214, "pfr": 0.134, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 1335, "vpip": 0.15, "pfr": 0.1, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 1312, "vpip": 0.151, "pfr": 0.095, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 1298, "vpip": 0.185, "pfr": 0.125, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 1295, "vpip": 0.175, "pfr": 0.119, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 1287, "vpip": 0.166, "pfr": 0.112, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 1273, "vpip": 0.236, "pfr": 0.129, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 828, "vpip": 0.136, "pfr": 0.035, "threeBet": 0.011, "foldTo3Bet": null, "cbet": 0.273, "foldToCbet": 0.538, "agg": 0.6393678160919539, "wtsd": 0.2988505747126437, "river": 0.5057471264367817 }, { "stake": "0.1/0.2", "hands": 678, "vpip": 0.224, "pfr": 0.152, "threeBet": 0.043, "foldTo3Bet": 0.222, "cbet": 0.542, "foldToCbet": 0.615, "agg": 0.5964285714285714, "wtsd": 0.2057142857142857, "river": 0.38857142857142857 }, { "stake": "0.1/0.2", "hands": 501, "vpip": 0.058, "pfr": 0.018, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 466, "vpip": 0.165, "pfr": 0.077, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 416, "vpip": 0.161, "pfr": 0.125, "threeBet": 0.029, "foldTo3Bet": 0, "cbet": 0.333, "foldToCbet": 0.571, "agg": 0.5674342105263157, "wtsd": 0.14473684210526316, "river": 0.47368421052631576 }, { "stake": "0.1/0.2", "hands": 401, "vpip": 0.172, "pfr": 0.112, "threeBet": 0.017, "foldTo3Bet": 0.313, "cbet": 0.241, "foldToCbet": 0.125, "agg": 0.5587121212121212, "wtsd": 0.24242424242424243, "river": 0.5454545454545454 }, { "stake": "0.1/0.2", "hands": 353, "vpip": 0.144, "pfr": 0.102, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 287, "vpip": 0.279, "pfr": 0.15, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 285, "vpip": 0.284, "pfr": 0.102, "threeBet": 0.021, "foldTo3Bet": null, "cbet": 0.438, "foldToCbet": 0.708, "agg": 0.47860360360360354, "wtsd": 0.24324324324324326, "river": 0.42342342342342343 }, { "stake": "0.1/0.2", "hands": 255, "vpip": 0.114, "pfr": 0.055, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 236, "vpip": 0.297, "pfr": 0.068, "threeBet": 0.03, "foldTo3Bet": null, "cbet": 0.214, "foldToCbet": 0.588, "agg": 0.4464285714285714, "wtsd": 0.2653061224489796, "river": 0.37755102040816324 }, { "stake": "0.1/0.2", "hands": 214, "vpip": 0.117, "pfr": 0.093, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 213, "vpip": 0.296, "pfr": 0.249, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 207, "vpip": 0.164, "pfr": 0.116, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 191, "vpip": 0.398, "pfr": 0.267, "threeBet": 0.068, "foldTo3Bet": 0.167, "cbet": 0.316, "foldToCbet": 0.9, "agg": 0.753012048192771, "wtsd": 0.37349397590361444, "river": 0.5662650602409639 }, { "stake": "0.1/0.2", "hands": 183, "vpip": 0.262, "pfr": 0.153, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 174, "vpip": 0.132, "pfr": 0.086, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 173, "vpip": 0.11, "pfr": 0.098, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 171, "vpip": 0.363, "pfr": 0.251, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 170, "vpip": 0.159, "pfr": 0.094, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 164, "vpip": 0.14, "pfr": 0.073, "threeBet": 0.024, "foldTo3Bet": null, "cbet": 0.4, "foldToCbet": null, "agg": 0.28846153846153844, "wtsd": 0.20512820512820512, "river": 0.41025641025641024 }, { "stake": "0.1/0.2", "hands": 163, "vpip": 0.485, "pfr": 0.196, "threeBet": 0.067, "foldTo3Bet": 0.125, "cbet": 0.389, "foldToCbet": 0.563, "agg": 0.6132075471698112, "wtsd": 0.330188679245283, "river": 0.5188679245283019 }, { "stake": "0.1/0.2", "hands": 159, "vpip": 0.314, "pfr": 0.239, "threeBet": 0.038, "foldTo3Bet": 0.2, "cbet": 0.448, "foldToCbet": null, "agg": 0.4591836734693877, "wtsd": 0.30612244897959184, "river": 0.5408163265306123 }, { "stake": "0.1/0.2", "hands": 157, "vpip": 0.178, "pfr": 0.153, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 154, "vpip": 0.162, "pfr": 0.13, "threeBet": 0.039, "foldTo3Bet": 0.167, "cbet": 0.154, "foldToCbet": null, "agg": 0.5729166666666666, "wtsd": 0.5, "river": 0.5833333333333334 }, { "stake": "0.1/0.2", "hands": 149, "vpip": 0.195, "pfr": 0.168, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 148, "vpip": 0, "pfr": 0, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 138, "vpip": 0.159, "pfr": 0.109, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 138, "vpip": 0.261, "pfr": 0.159, "threeBet": 0.072, "foldTo3Bet": null, "cbet": 0.071, "foldToCbet": null, "agg": 0.7708333333333334, "wtsd": 0.23333333333333334, "river": 0.6 }, { "stake": "0.1/0.2", "hands": 135, "vpip": 0.119, "pfr": 0.111, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 131, "vpip": 0.176, "pfr": 0.107, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 124, "vpip": 0.395, "pfr": 0.04, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 114, "vpip": 0.719, "pfr": 0.57, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 110, "vpip": 0.173, "pfr": 0.173, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 108, "vpip": 0.204, "pfr": 0.12, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 107, "vpip": 0.234, "pfr": 0.131, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 107, "vpip": 0.29, "pfr": 0.28, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 104, "vpip": 0.24, "pfr": 0.038, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 103, "vpip": 0.214, "pfr": 0.136, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 102, "vpip": 0.402, "pfr": 0.245, "threeBet": 0.049, "foldTo3Bet": null, "cbet": 0.222, "foldToCbet": null, "agg": 0.3298611111111111, "wtsd": 0.19444444444444445, "river": 0.3055555555555556 }, { "stake": "0.1/0.2", "hands": 101, "vpip": 0.158, "pfr": 0.119, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 99, "vpip": 0.232, "pfr": 0.192, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 98, "vpip": 0.153, "pfr": 0.122, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 98, "vpip": 0.194, "pfr": 0.184, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 96, "vpip": 0.104, "pfr": 0.021, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 92, "vpip": 0.457, "pfr": 0.304, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 91, "vpip": 0.143, "pfr": 0.132, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 81, "vpip": 0.383, "pfr": 0.037, "threeBet": 0.012, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.455, "agg": 0.3611111111111111, "wtsd": 0.2222222222222222, "river": 0.4 }, { "stake": "0.1/0.2", "hands": 79, "vpip": 0.291, "pfr": 0.266, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 79, "vpip": 0.532, "pfr": 0.291, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 76, "vpip": 0.263, "pfr": 0.224, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 76, "vpip": 0.211, "pfr": 0.066, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 76, "vpip": 0.487, "pfr": 0.197, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 75, "vpip": 0.173, "pfr": 0.133, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 75, "vpip": 0.147, "pfr": 0.08, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 75, "vpip": 0.04, "pfr": 0.013, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 74, "vpip": 0.23, "pfr": 0.027, "threeBet": 0.014, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.7169117647058822, "wtsd": 0.2647058823529412, "river": 0.38235294117647056 }, { "stake": "0.1/0.2", "hands": 73, "vpip": 0.137, "pfr": 0.082, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 72, "vpip": 0.236, "pfr": 0.069, "threeBet": 0.014, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3804347826086956, "wtsd": 0.30434782608695654, "river": 0.34782608695652173 }, { "stake": "0.1/0.2", "hands": 71, "vpip": 0.324, "pfr": 0.127, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 71, "vpip": 0.521, "pfr": 0.352, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 70, "vpip": 0.186, "pfr": 0.014, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 69, "vpip": 0.058, "pfr": 0.014, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 69, "vpip": 0.145, "pfr": 0.116, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 69, "vpip": 0.435, "pfr": 0.13, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 67, "vpip": 0.134, "pfr": 0.119, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 66, "vpip": 0.379, "pfr": 0.076, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.4, "agg": 0.6473214285714285, "wtsd": 0.32142857142857145, "river": 0.32142857142857145 }, { "stake": "0.1/0.2", "hands": 65, "vpip": 0.277, "pfr": 0.185, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 64, "vpip": 0.203, "pfr": 0.031, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 63, "vpip": 0.508, "pfr": 0.302, "threeBet": 0.079, "foldTo3Bet": 0.333, "cbet": 0.462, "foldToCbet": null, "agg": 0.6743421052631579, "wtsd": 0.21052631578947367, "river": 0.5263157894736842 }, { "stake": "0.1/0.2", "hands": 63, "vpip": 0.127, "pfr": 0.095, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 63, "vpip": 0.381, "pfr": 0.349, "threeBet": 0.079, "foldTo3Bet": 0, "cbet": 0.2, "foldToCbet": null, "agg": 0.5078125, "wtsd": 0.25, "river": 0.6875 }, { "stake": "0.1/0.2", "hands": 62, "vpip": 0.226, "pfr": 0.113, "threeBet": 0.016, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5147058823529411, "wtsd": 0.35294117647058826, "river": 0.4117647058823529 }, { "stake": "0.1/0.2", "hands": 62, "vpip": 0.21, "pfr": 0.032, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5, "wtsd": 0.25, "river": 0.5 }, { "stake": "0.1/0.2", "hands": 62, "vpip": 0.387, "pfr": 0.161, "threeBet": 0.048, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.8405172413793103, "wtsd": 0.20689655172413793, "river": 0.6896551724137931 }, { "stake": "0.1/0.2", "hands": 61, "vpip": 0.393, "pfr": 0.295, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 59, "vpip": 0.186, "pfr": 0.068, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 56, "vpip": 0.25, "pfr": 0.071, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 1, "wtsd": 0.3, "river": 0.5 }, { "stake": "0.1/0.2", "hands": 56, "vpip": 0.107, "pfr": 0.107, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 56, "vpip": 0.464, "pfr": 0.321, "threeBet": 0.054, "foldTo3Bet": 0, "cbet": 0.067, "foldToCbet": null, "agg": 0.4336734693877551, "wtsd": 0.22448979591836735, "river": 0.7346938775510204 }, { "stake": "0.1/0.2", "hands": 56, "vpip": 0.304, "pfr": 0.214, "threeBet": 0.018, "foldTo3Bet": null, "cbet": 0.111, "foldToCbet": null, "agg": 0.41666666666666663, "wtsd": 0.18518518518518517, "river": 0.5185185185185185 }, { "stake": "0.1/0.2", "hands": 55, "vpip": 0.255, "pfr": 0.2, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 55, "vpip": 0.364, "pfr": 0.182, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 54, "vpip": 0.278, "pfr": 0.074, "threeBet": 0.019, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.7236842105263157, "wtsd": 0.2631578947368421, "river": 0.42105263157894735 }, { "stake": "0.1/0.2", "hands": 54, "vpip": 0.481, "pfr": 0.185, "threeBet": 0, "foldTo3Bet": 0, "cbet": null, "foldToCbet": null, "agg": 0.75, "wtsd": 0.22857142857142856, "river": 0.42857142857142855 }, { "stake": "0.1/0.2", "hands": 54, "vpip": 0.296, "pfr": 0.167, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 52, "vpip": 0.288, "pfr": 0.173, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 52, "vpip": 0.423, "pfr": 0.308, "threeBet": 0.038, "foldTo3Bet": null, "cbet": 0.455, "foldToCbet": null, "agg": 0.7112068965517241, "wtsd": 0.034482758620689655, "river": 0.5862068965517241 }, { "stake": "0.1/0.2", "hands": 51, "vpip": 0.235, "pfr": 0.157, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 49, "vpip": 0.204, "pfr": 0.204, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 49, "vpip": 0.367, "pfr": 0.102, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 49, "vpip": 0.633, "pfr": 0.327, "threeBet": 0.082, "foldTo3Bet": 0.143, "cbet": 0.222, "foldToCbet": 0.556, "agg": 0.3846153846153846, "wtsd": 0.3333333333333333, "river": 0.6153846153846154 }, { "stake": "0.1/0.2", "hands": 48, "vpip": 0.521, "pfr": 0.188, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.083, "agg": 0.6097560975609755, "wtsd": 0.3902439024390244, "river": 0.6585365853658537 }, { "stake": "0.1/0.2", "hands": 45, "vpip": 0.2, "pfr": 0.044, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.4044117647058823, "wtsd": 0.17647058823529413, "river": 0.4117647058823529 }, { "stake": "0.1/0.2", "hands": 45, "vpip": 0.489, "pfr": 0.289, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 44, "vpip": 0.023, "pfr": 0.023, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 44, "vpip": 0.159, "pfr": 0.045, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 44, "vpip": 0.318, "pfr": 0.091, "threeBet": 0.023, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.35326086956521735, "wtsd": 0.21739130434782608, "river": 0.5652173913043478 }, { "stake": "0.1/0.2", "hands": 43, "vpip": 0.186, "pfr": 0.07, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 43, "vpip": 0.116, "pfr": 0.07, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 43, "vpip": 0.302, "pfr": 0.116, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 43, "vpip": 0.651, "pfr": 0.326, "threeBet": 0.116, "foldTo3Bet": null, "cbet": 0.167, "foldToCbet": null, "agg": 0.38306451612903225, "wtsd": 0.25806451612903225, "river": 0.41935483870967744 }, { "stake": "0.1/0.2", "hands": 42, "vpip": 0.119, "pfr": 0.071, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 42, "vpip": 0.286, "pfr": 0.071, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 41, "vpip": 0.585, "pfr": 0.268, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 41, "vpip": 0.439, "pfr": 0.146, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 41, "vpip": 0.415, "pfr": 0.171, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 41, "vpip": 0.22, "pfr": 0.073, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.47619047619047616, "wtsd": 0.2857142857142857, "river": 0.5238095238095238 }, { "stake": "0.1/0.2", "hands": 40, "vpip": 0.225, "pfr": 0.225, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 40, "vpip": 0.325, "pfr": 0.15, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 40, "vpip": 0.3, "pfr": 0.3, "threeBet": 0.15, "foldTo3Bet": 0.286, "cbet": 0.5, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.1/0.2", "hands": 40, "vpip": 0.45, "pfr": 0.05, "threeBet": 0.025, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.75, "wtsd": 0.37142857142857144, "river": 0.8571428571428571 }, { "stake": "0.1/0.2", "hands": 40, "vpip": 0.275, "pfr": 0.175, "threeBet": 0.025, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.8203125, "wtsd": 0.3125, "river": 0.5625 }, { "stake": "0.25/0.5", "hands": 772, "vpip": 0.166, "pfr": 0.122, "threeBet": 0.027, "foldTo3Bet": 0.154, "cbet": 0.39, "foldToCbet": 0.667, "agg": 0.39062499999999994, "wtsd": 0.13970588235294118, "river": 0.4117647058823529 }, { "stake": "0.25/0.5", "hands": 678, "vpip": 0.139, "pfr": 0.038, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 614, "vpip": 0.207, "pfr": 0.135, "threeBet": 0.042, "foldTo3Bet": 0.235, "cbet": 0.576, "foldToCbet": 0.615, "agg": 0.588474025974026, "wtsd": 0.19480519480519481, "river": 0.38311688311688313 }, { "stake": "0.25/0.5", "hands": 545, "vpip": 0.134, "pfr": 0.084, "threeBet": 0.017, "foldTo3Bet": 0.1, "cbet": 0.423, "foldToCbet": 0.556, "agg": 0.45731707317073167, "wtsd": 0.23170731707317074, "river": 0.4634146341463415 }, { "stake": "0.25/0.5", "hands": 379, "vpip": 0.193, "pfr": 0.156, "threeBet": 0.034, "foldTo3Bet": 0.231, "cbet": 0.611, "foldToCbet": 0.5, "agg": 0.48415492957746475, "wtsd": 0.18309859154929578, "river": 0.5211267605633803 }, { "stake": "0.25/0.5", "hands": 365, "vpip": 0.162, "pfr": 0.121, "threeBet": 0.022, "foldTo3Bet": 0, "cbet": 0.367, "foldToCbet": 0.545, "agg": 0.5952380952380951, "wtsd": 0.15873015873015872, "river": 0.47619047619047616 }, { "stake": "0.25/0.5", "hands": 292, "vpip": 0.137, "pfr": 0.123, "threeBet": 0.01, "foldTo3Bet": 0.5, "cbet": 0.3, "foldToCbet": null, "agg": 0.2951388888888889, "wtsd": 0.2222222222222222, "river": 0.4166666666666667 }, { "stake": "0.25/0.5", "hands": 290, "vpip": 0.19, "pfr": 0.093, "threeBet": 0.014, "foldTo3Bet": null, "cbet": 0.2, "foldToCbet": 0.438, "agg": 0.30809859154929575, "wtsd": 0.18309859154929578, "river": 0.4647887323943662 }, { "stake": "0.25/0.5", "hands": 286, "vpip": 0.22, "pfr": 0.14, "threeBet": 0.042, "foldTo3Bet": 0.25, "cbet": 0.259, "foldToCbet": 0.75, "agg": 0.46296296296296297, "wtsd": 0.2345679012345679, "river": 0.41975308641975306 }, { "stake": "0.25/0.5", "hands": 272, "vpip": 0.294, "pfr": 0.107, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 265, "vpip": 0.147, "pfr": 0.136, "threeBet": 0.038, "foldTo3Bet": 0.5, "cbet": 0.4, "foldToCbet": null, "agg": 0.7, "wtsd": 0.2, "river": 0.6 }, { "stake": "0.25/0.5", "hands": 262, "vpip": 0.176, "pfr": 0.149, "threeBet": 0.011, "foldTo3Bet": 0.333, "cbet": 0.429, "foldToCbet": null, "agg": 0.41666666666666663, "wtsd": 0.19444444444444445, "river": 0.4722222222222222 }, { "stake": "0.25/0.5", "hands": 259, "vpip": 0.166, "pfr": 0.147, "threeBet": 0.035, "foldTo3Bet": 0.2, "cbet": 0.087, "foldToCbet": null, "agg": 0.4444444444444444, "wtsd": 0.37777777777777777, "river": 0.5111111111111111 }, { "stake": "0.25/0.5", "hands": 257, "vpip": 0.078, "pfr": 0.012, "threeBet": 4e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.375, "agg": 0.41294642857142855, "wtsd": 0.16071428571428573, "river": 0.4642857142857143 }, { "stake": "0.25/0.5", "hands": 255, "vpip": 0.153, "pfr": 0.106, "threeBet": 0.02, "foldTo3Bet": 0.182, "cbet": 0.313, "foldToCbet": null, "agg": 0.4971590909090909, "wtsd": 0.20454545454545456, "river": 0.38636363636363635 }, { "stake": "0.25/0.5", "hands": 242, "vpip": 0.343, "pfr": 0.248, "threeBet": 0.029, "foldTo3Bet": 0.3, "cbet": 0.48, "foldToCbet": 0.3, "agg": 0.6451612903225806, "wtsd": 0.24193548387096775, "river": 0.5806451612903226 }, { "stake": "0.25/0.5", "hands": 230, "vpip": 0.178, "pfr": 0.135, "threeBet": 0.022, "foldTo3Bet": 0.6, "cbet": 0.235, "foldToCbet": null, "agg": 0.6712962962962963, "wtsd": 0.3333333333333333, "river": 0.5185185185185185 }, { "stake": "0.25/0.5", "hands": 222, "vpip": 0.18, "pfr": 0.144, "threeBet": 0.059, "foldTo3Bet": null, "cbet": 0.643, "foldToCbet": null, "agg": 0.606060606060606, "wtsd": 0.21212121212121213, "river": 0.6060606060606061 }, { "stake": "0.25/0.5", "hands": 216, "vpip": 0.227, "pfr": 0.194, "threeBet": 0.065, "foldTo3Bet": 0.167, "cbet": 0.583, "foldToCbet": null, "agg": 0.6845238095238095, "wtsd": 0.11904761904761904, "river": 0.23809523809523808 }, { "stake": "0.25/0.5", "hands": 215, "vpip": 0.135, "pfr": 0.07, "threeBet": 0.019, "foldTo3Bet": null, "cbet": 0.364, "foldToCbet": null, "agg": 0.5902777777777778, "wtsd": 0.19444444444444445, "river": 0.4722222222222222 }, { "stake": "0.25/0.5", "hands": 208, "vpip": 0.115, "pfr": 0.111, "threeBet": 0.019, "foldTo3Bet": 0.583, "cbet": 0.333, "foldToCbet": null, "agg": 0.5592105263157894, "wtsd": 0.2631578947368421, "river": 0.5263157894736842 }, { "stake": "0.25/0.5", "hands": 200, "vpip": 0.275, "pfr": 0.13, "threeBet": 0.03, "foldTo3Bet": null, "cbet": 0.4, "foldToCbet": 0.417, "agg": 0.5372807017543859, "wtsd": 0.3157894736842105, "river": 0.5263157894736842 }, { "stake": "0.25/0.5", "hands": 186, "vpip": 0.097, "pfr": 0.059, "threeBet": 5e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.65625, "wtsd": 0.25, "river": 0.5 }, { "stake": "0.25/0.5", "hands": 186, "vpip": 0.081, "pfr": 0.059, "threeBet": 0.011, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.43981481481481477, "wtsd": 0.3333333333333333, "river": 0.5555555555555556 }, { "stake": "0.25/0.5", "hands": 179, "vpip": 0.235, "pfr": 0.145, "threeBet": 0.022, "foldTo3Bet": null, "cbet": 0.474, "foldToCbet": null, "agg": 0.5416666666666666, "wtsd": 0.24444444444444444, "river": 0.5111111111111111 }, { "stake": "0.25/0.5", "hands": 177, "vpip": 0.294, "pfr": 0.147, "threeBet": 0.017, "foldTo3Bet": 0.429, "cbet": 0.25, "foldToCbet": 0.643, "agg": 0.3769841269841269, "wtsd": 0.12698412698412698, "river": 0.6507936507936508 }, { "stake": "0.25/0.5", "hands": 176, "vpip": 0.136, "pfr": 0.119, "threeBet": 0.028, "foldTo3Bet": null, "cbet": 0.273, "foldToCbet": null, "agg": 0.2864583333333333, "wtsd": 0.125, "river": 0.4166666666666667 }, { "stake": "0.25/0.5", "hands": 172, "vpip": 0.174, "pfr": 0.163, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 170, "vpip": 0.176, "pfr": 0.106, "threeBet": 0.041, "foldTo3Bet": null, "cbet": 0.688, "foldToCbet": null, "agg": 0.7692307692307692, "wtsd": 0.07692307692307693, "river": 0.41025641025641024 }, { "stake": "0.25/0.5", "hands": 167, "vpip": 0.18, "pfr": 0.156, "threeBet": 0.024, "foldTo3Bet": null, "cbet": 0.583, "foldToCbet": null, "agg": 0.5580357142857142, "wtsd": 0.07142857142857142, "river": 0.39285714285714285 }, { "stake": "0.25/0.5", "hands": 151, "vpip": 0.172, "pfr": 0.132, "threeBet": 0.026, "foldTo3Bet": null, "cbet": 0.455, "foldToCbet": null, "agg": 0.5729166666666666, "wtsd": 0.08333333333333333, "river": 0.5 }, { "stake": "0.25/0.5", "hands": 151, "vpip": 0.152, "pfr": 0.026, "threeBet": 7e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.41118421052631576, "wtsd": 0.15789473684210525, "river": 0.5 }, { "stake": "0.25/0.5", "hands": 146, "vpip": 0.295, "pfr": 0.062, "threeBet": 0.021, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.316, "agg": 0.5658783783783784, "wtsd": 0.17567567567567569, "river": 0.40540540540540543 }, { "stake": "0.25/0.5", "hands": 145, "vpip": 0.276, "pfr": 0.103, "threeBet": 0.034, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": 0.7, "agg": 0.3888888888888889, "wtsd": 0.15555555555555556, "river": 0.37777777777777777 }, { "stake": "0.25/0.5", "hands": 144, "vpip": 0.132, "pfr": 0.097, "threeBet": 0.021, "foldTo3Bet": null, "cbet": 0.3, "foldToCbet": null, "agg": 0.4934210526315789, "wtsd": 0.21052631578947367, "river": 0.47368421052631576 }, { "stake": "0.25/0.5", "hands": 143, "vpip": 0.21, "pfr": 0.098, "threeBet": 0.035, "foldTo3Bet": 0, "cbet": 0, "foldToCbet": 0.455, "agg": 0.41223404255319146, "wtsd": 0.2765957446808511, "river": 0.46808510638297873 }, { "stake": "0.25/0.5", "hands": 142, "vpip": 0.099, "pfr": 0.063, "threeBet": 0, "foldTo3Bet": null, "cbet": 0.625, "foldToCbet": null, "agg": 0.5859375, "wtsd": 0.0625, "river": 0.4375 }, { "stake": "0.25/0.5", "hands": 138, "vpip": 0, "pfr": 0, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 136, "vpip": 0.184, "pfr": 0.118, "threeBet": 0.037, "foldTo3Bet": null, "cbet": 0, "foldToCbet": null, "agg": 0.24305555555555555, "wtsd": 0.2777777777777778, "river": 0.3888888888888889 }, { "stake": "0.25/0.5", "hands": 136, "vpip": 0.096, "pfr": 0.044, "threeBet": 7e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 132, "vpip": 0.167, "pfr": 0.136, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 122, "vpip": 0.41, "pfr": 0.254, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 112, "vpip": 0.241, "pfr": 0.116, "threeBet": 0.036, "foldTo3Bet": null, "cbet": 0.4, "foldToCbet": null, "agg": 0.6249999999999999, "wtsd": 0.14705882352941177, "river": 0.4117647058823529 }, { "stake": "0.25/0.5", "hands": 111, "vpip": 0.387, "pfr": 0.243, "threeBet": 0.045, "foldTo3Bet": null, "cbet": 0.222, "foldToCbet": null, "agg": 0.3205128205128205, "wtsd": 0.20512820512820512, "river": 0.3333333333333333 }, { "stake": "0.25/0.5", "hands": 107, "vpip": 0.234, "pfr": 0.084, "threeBet": 0.028, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.4, "wtsd": 0.12, "river": 0.48 }, { "stake": "0.25/0.5", "hands": 107, "vpip": 0.252, "pfr": 0.215, "threeBet": 0.056, "foldTo3Bet": 0.4, "cbet": 0.231, "foldToCbet": null, "agg": 0.5208333333333334, "wtsd": 0.2222222222222222, "river": 0.5555555555555556 }, { "stake": "0.25/0.5", "hands": 106, "vpip": 0.368, "pfr": 0.104, "threeBet": 0.038, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.6, "agg": 0.546875, "wtsd": 0.234375, "river": 0.53125 }, { "stake": "0.25/0.5", "hands": 105, "vpip": 0.257, "pfr": 0.238, "threeBet": 0.048, "foldTo3Bet": 0, "cbet": 0.308, "foldToCbet": null, "agg": 0.5263157894736842, "wtsd": 0.21052631578947367, "river": 0.5789473684210527 }, { "stake": "0.25/0.5", "hands": 104, "vpip": 0.115, "pfr": 0.087, "threeBet": 0.029, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3125, "wtsd": 0.125, "river": 0.4375 }, { "stake": "0.25/0.5", "hands": 103, "vpip": 0.184, "pfr": 0.146, "threeBet": 0.029, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": 0.5592105263157894, "wtsd": 0.21052631578947367, "river": 0.6842105263157895 }, { "stake": "0.25/0.5", "hands": 97, "vpip": 0.392, "pfr": 0.278, "threeBet": 0.041, "foldTo3Bet": 0.222, "cbet": 0.467, "foldToCbet": null, "agg": 0.44642857142857145, "wtsd": 0.2857142857142857, "river": 0.45714285714285713 }, { "stake": "0.25/0.5", "hands": 90, "vpip": 0.522, "pfr": 0.333, "threeBet": 0.089, "foldTo3Bet": 0, "cbet": 0.063, "foldToCbet": 0.7, "agg": 0.35060975609756095, "wtsd": 0.21951219512195122, "river": 0.4146341463414634 }, { "stake": "0.25/0.5", "hands": 86, "vpip": 0.105, "pfr": 0.081, "threeBet": 0.012, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 86, "vpip": 0.151, "pfr": 0.116, "threeBet": 0.023, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 85, "vpip": 0.082, "pfr": 0.024, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.4605263157894737, "wtsd": 0.15789473684210525, "river": 0.3684210526315789 }, { "stake": "0.25/0.5", "hands": 85, "vpip": 0.282, "pfr": 0.118, "threeBet": 0.012, "foldTo3Bet": null, "cbet": 0.556, "foldToCbet": null, "agg": 0.5303030303030303, "wtsd": 0.24242424242424243, "river": 0.45454545454545453 }, { "stake": "0.25/0.5", "hands": 80, "vpip": 0.163, "pfr": 0.025, "threeBet": 0.025, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.47619047619047616, "wtsd": 0.2857142857142857, "river": 0.5238095238095238 }, { "stake": "0.25/0.5", "hands": 80, "vpip": 0.15, "pfr": 0.025, "threeBet": 0.025, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5528846153846154, "wtsd": 0.2692307692307692, "river": 0.5769230769230769 }, { "stake": "0.25/0.5", "hands": 80, "vpip": 0.313, "pfr": 0.2, "threeBet": 0.025, "foldTo3Bet": null, "cbet": 0.273, "foldToCbet": null, "agg": 0.3205128205128205, "wtsd": 0.15384615384615385, "river": 0.4358974358974359 }, { "stake": "0.25/0.5", "hands": 79, "vpip": 0.354, "pfr": 0.139, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 79, "vpip": 0.241, "pfr": 0.19, "threeBet": 0.051, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.375, "wtsd": 0, "river": 0.25 }, { "stake": "0.25/0.5", "hands": 76, "vpip": 0.25, "pfr": 0.224, "threeBet": 0.013, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": 0.7236842105263157, "wtsd": 0.21052631578947367, "river": 0.47368421052631576 }, { "stake": "0.25/0.5", "hands": 75, "vpip": 0.093, "pfr": 0.08, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 75, "vpip": 0.493, "pfr": 0.307, "threeBet": 0.107, "foldTo3Bet": 0.2, "cbet": 0.333, "foldToCbet": null, "agg": 0.48986486486486486, "wtsd": 0.35135135135135137, "river": 0.4864864864864865 }, { "stake": "0.25/0.5", "hands": 74, "vpip": 0.23, "pfr": 0.054, "threeBet": 0.014, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.7083333333333334, "wtsd": 0.3333333333333333, "river": 0.6666666666666666 }, { "stake": "0.25/0.5", "hands": 74, "vpip": 0.243, "pfr": 0.176, "threeBet": 0.027, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 73, "vpip": 0.11, "pfr": 0.027, "threeBet": 0.014, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.18518518518518517, "wtsd": 0.18518518518518517, "river": 0.5555555555555556 }, { "stake": "0.25/0.5", "hands": 73, "vpip": 0.205, "pfr": 0.164, "threeBet": 0.041, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 73, "vpip": 0.329, "pfr": 0.082, "threeBet": 0.041, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5743243243243243, "wtsd": 0.16216216216216217, "river": 0.5945945945945946 }, { "stake": "0.25/0.5", "hands": 73, "vpip": 0.329, "pfr": 0.26, "threeBet": 0.096, "foldTo3Bet": 0.2, "cbet": 0.6, "foldToCbet": null, "agg": 0.5929487179487178, "wtsd": 0.1282051282051282, "river": 0.38461538461538464 }, { "stake": "0.25/0.5", "hands": 72, "vpip": 0.236, "pfr": 0.042, "threeBet": 0.014, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5654761904761905, "wtsd": 0.23809523809523808, "river": 0.47619047619047616 }, { "stake": "0.25/0.5", "hands": 71, "vpip": 0.282, "pfr": 0.07, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 71, "vpip": 0.282, "pfr": 0.211, "threeBet": 0.042, "foldTo3Bet": null, "cbet": 0.727, "foldToCbet": null, "agg": 0.6578947368421052, "wtsd": 0.15789473684210525, "river": 0.2631578947368421 }, { "stake": "0.25/0.5", "hands": 71, "vpip": 0.099, "pfr": 0.099, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 70, "vpip": 0.443, "pfr": 0.214, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 68, "vpip": 0.191, "pfr": 0.074, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.390625, "wtsd": 0.25, "river": 0.4375 }, { "stake": "0.25/0.5", "hands": 67, "vpip": 0.179, "pfr": 0.164, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 67, "vpip": 0.478, "pfr": 0.313, "threeBet": 0.075, "foldTo3Bet": 0, "cbet": 0.133, "foldToCbet": null, "agg": 0.31249999999999994, "wtsd": 0.21739130434782608, "river": 0.5217391304347826 }, { "stake": "0.25/0.5", "hands": 66, "vpip": 0.258, "pfr": 0.106, "threeBet": 0.03, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.875, "agg": 0.1358695652173913, "wtsd": 0.21739130434782608, "river": 0.30434782608695654 }, { "stake": "0.25/0.5", "hands": 65, "vpip": 0.154, "pfr": 0.077, "threeBet": 0.015, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.6907894736842105, "wtsd": 0.3684210526315789, "river": 0.6842105263157895 }, { "stake": "0.25/0.5", "hands": 65, "vpip": 0.369, "pfr": 0.185, "threeBet": 0.077, "foldTo3Bet": null, "cbet": 0.4, "foldToCbet": null, "agg": 0.5714285714285714, "wtsd": 0.17142857142857143, "river": 0.5714285714285714 }, { "stake": "0.25/0.5", "hands": 64, "vpip": 0.125, "pfr": 0.109, "threeBet": 0.016, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 62, "vpip": 0.161, "pfr": 0.048, "threeBet": 0.016, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 61, "vpip": 0.164, "pfr": 0.148, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 61, "vpip": 0.377, "pfr": 0.148, "threeBet": 0.033, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5113636363636364, "wtsd": 0.2727272727272727, "river": 0.4090909090909091 }, { "stake": "0.25/0.5", "hands": 60, "vpip": 0.217, "pfr": 0.1, "threeBet": 0.083, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.6521739130434782, "wtsd": 0.13043478260869565, "river": 0.2608695652173913 }, { "stake": "0.25/0.5", "hands": 59, "vpip": 0.339, "pfr": 0.322, "threeBet": 0.068, "foldTo3Bet": 0.5, "cbet": 0.2, "foldToCbet": null, "agg": 0.33088235294117646, "wtsd": 0.058823529411764705, "river": 0.47058823529411764 }, { "stake": "0.25/0.5", "hands": 59, "vpip": 0.136, "pfr": 0.068, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3472222222222222, "wtsd": 0.05555555555555555, "river": 0.5 }, { "stake": "0.25/0.5", "hands": 58, "vpip": 0.224, "pfr": 0.052, "threeBet": 0.052, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.703125, "wtsd": 0.0625, "river": 0.375 }, { "stake": "0.25/0.5", "hands": 58, "vpip": 0.379, "pfr": 0.19, "threeBet": 0.017, "foldTo3Bet": null, "cbet": 0.625, "foldToCbet": 0.375, "agg": 0.588235294117647, "wtsd": 0.4411764705882353, "river": 0.5882352941176471 }, { "stake": "0.25/0.5", "hands": 57, "vpip": 0.263, "pfr": 0.263, "threeBet": 0.035, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 56, "vpip": 0.143, "pfr": 0.054, "threeBet": 0.036, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 55, "vpip": 0.327, "pfr": 0.109, "threeBet": 0.018, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.7451923076923077, "wtsd": 0.23076923076923078, "river": 0.46153846153846156 }, { "stake": "0.25/0.5", "hands": 54, "vpip": 0.204, "pfr": 0.167, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 54, "vpip": 0.296, "pfr": 0.074, "threeBet": 0.019, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.32407407407407407, "wtsd": 0.25925925925925924, "river": 0.5555555555555556 }, { "stake": "0.25/0.5", "hands": 54, "vpip": 0.389, "pfr": 0.241, "threeBet": 0.111, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": 0.625, "wtsd": 0.04, "river": 0.28 }, { "stake": "0.25/0.5", "hands": 54, "vpip": 0.259, "pfr": 0.259, "threeBet": 0.074, "foldTo3Bet": 0.4, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 53, "vpip": 0.679, "pfr": 0.453, "threeBet": 0.075, "foldTo3Bet": 0.143, "cbet": 0.154, "foldToCbet": 0.556, "agg": 0.4069767441860465, "wtsd": 0.20930232558139536, "river": 0.3953488372093023 }, { "stake": "0.25/0.5", "hands": 53, "vpip": 0.453, "pfr": 0.226, "threeBet": 0.057, "foldTo3Bet": 0, "cbet": 0.25, "foldToCbet": null, "agg": 0.3333333333333333, "wtsd": 0.13333333333333333, "river": 0.4666666666666667 }, { "stake": "0.25/0.5", "hands": 52, "vpip": 0.192, "pfr": 0.135, "threeBet": 0.019, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 52, "vpip": 0.192, "pfr": 0.115, "threeBet": 0.019, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 51, "vpip": 0.627, "pfr": 0.333, "threeBet": 0.078, "foldTo3Bet": 0.125, "cbet": 0.222, "foldToCbet": 0.5, "agg": 0.375, "wtsd": 0.325, "river": 0.625 }, { "stake": "0.25/0.5", "hands": 51, "vpip": 0.098, "pfr": 0.098, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 50, "vpip": 0.52, "pfr": 0.24, "threeBet": 0.08, "foldTo3Bet": 0.167, "cbet": 0.25, "foldToCbet": null, "agg": 0.5555555555555555, "wtsd": 0.2962962962962963, "river": 0.5185185185185185 }, { "stake": "0.25/0.5", "hands": 50, "vpip": 0.26, "pfr": 0.1, "threeBet": 0.02, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.46875, "wtsd": 0.25, "river": 0.3125 }, { "stake": "0.25/0.5", "hands": 50, "vpip": 0.16, "pfr": 0.14, "threeBet": 0.02, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 49, "vpip": 0.224, "pfr": 0.061, "threeBet": 0.02, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.25735294117647056, "wtsd": 0.17647058823529413, "river": 0.5294117647058824 }, { "stake": "0.25/0.5", "hands": 49, "vpip": 0.184, "pfr": 0.122, "threeBet": 0.041, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 48, "vpip": 0.167, "pfr": 0.042, "threeBet": 0.042, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 48, "vpip": 0.292, "pfr": 0.146, "threeBet": 0.104, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.6249999999999999, "wtsd": 0.16666666666666666, "river": 0.4166666666666667 }, { "stake": "0.25/0.5", "hands": 48, "vpip": 0.333, "pfr": 0.125, "threeBet": 0.021, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.38306451612903225, "wtsd": 0.16129032258064516, "river": 0.3870967741935484 }, { "stake": "0.25/0.5", "hands": 48, "vpip": 0.292, "pfr": 0.063, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.7552083333333333, "wtsd": 0.2916666666666667, "river": 0.75 }, { "stake": "0.25/0.5", "hands": 48, "vpip": 0.417, "pfr": 0.208, "threeBet": 0.063, "foldTo3Bet": null, "cbet": 0.444, "foldToCbet": null, "agg": 0.3125, "wtsd": 0.15384615384615385, "river": 0.2692307692307692 }, { "stake": "0.25/0.5", "hands": 47, "vpip": 0.404, "pfr": 0.255, "threeBet": 0.064, "foldTo3Bet": null, "cbet": 0.125, "foldToCbet": null, "agg": 0.46875, "wtsd": 0.25, "river": 0.4375 }, { "stake": "0.25/0.5", "hands": 47, "vpip": 0.362, "pfr": 0.17, "threeBet": 0.021, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.2546296296296296, "wtsd": 0.1111111111111111, "river": 0.4444444444444444 }, { "stake": "0.25/0.5", "hands": 46, "vpip": 0.196, "pfr": 0.109, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 46, "vpip": 0.196, "pfr": 0.109, "threeBet": 0.065, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 45, "vpip": 0.756, "pfr": 0.378, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 45, "vpip": 0.2, "pfr": 0.044, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.4861111111111111, "wtsd": 0.2777777777777778, "river": 0.4444444444444444 }, { "stake": "0.25/0.5", "hands": 44, "vpip": 0.25, "pfr": 0.136, "threeBet": null, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 44, "vpip": 0.5, "pfr": 0.295, "threeBet": 0.136, "foldTo3Bet": 0.2, "cbet": null, "foldToCbet": null, "agg": 0.4791666666666667, "wtsd": 0.26666666666666666, "river": 0.5 }, { "stake": "0.25/0.5", "hands": 44, "vpip": 0.25, "pfr": 0.182, "threeBet": 0.023, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 44, "vpip": 0.045, "pfr": 0.023, "threeBet": 0.023, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 44, "vpip": 0.182, "pfr": 0.045, "threeBet": 0.023, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5, "wtsd": 0.2, "river": 0.4 }, { "stake": "0.25/0.5", "hands": 44, "vpip": 0.273, "pfr": 0.136, "threeBet": 0.045, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 44, "vpip": 0.409, "pfr": 0.159, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.675, "wtsd": 0.12, "river": 0.24 }, { "stake": "0.25/0.5", "hands": 44, "vpip": 0.341, "pfr": 0.182, "threeBet": 0.091, "foldTo3Bet": null, "cbet": 0.25, "foldToCbet": null, "agg": 0.5729166666666666, "wtsd": 0.375, "river": 0.7083333333333334 }, { "stake": "0.25/0.5", "hands": 43, "vpip": 0.163, "pfr": 0.163, "threeBet": 0.023, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 43, "vpip": 0.093, "pfr": 0.07, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 43, "vpip": 0.256, "pfr": 0.209, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 43, "vpip": 0.256, "pfr": 0.14, "threeBet": 0.047, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 42, "vpip": 0.095, "pfr": 0.048, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 42, "vpip": 0.286, "pfr": 0.071, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.4076086956521739, "wtsd": 0.08695652173913043, "river": 0.21739130434782608 }, { "stake": "0.25/0.5", "hands": 42, "vpip": 0.238, "pfr": 0.119, "threeBet": 0.071, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 42, "vpip": 0.143, "pfr": 0.024, "threeBet": 0.024, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.1171875, "wtsd": 0.125, "river": 0.5 }, { "stake": "0.25/0.5", "hands": 41, "vpip": 0.146, "pfr": 0.073, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 41, "vpip": 0.244, "pfr": 0.122, "threeBet": 0.024, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 41, "vpip": 0.268, "pfr": 0.073, "threeBet": 0.049, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3273809523809524, "wtsd": 0.19047619047619047, "river": 0.38095238095238093 }, { "stake": "0.25/0.5", "hands": 41, "vpip": 0.268, "pfr": 0.024, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.36184210526315785, "wtsd": 0.21052631578947367, "river": 0.47368421052631576 }, { "stake": "0.25/0.5", "hands": 41, "vpip": 0.195, "pfr": 0.122, "threeBet": 0.049, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.25/0.5", "hands": 40, "vpip": 0.375, "pfr": 0.175, "threeBet": 0.025, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.4947916666666666, "wtsd": 0.08333333333333333, "river": 0.4583333333333333 }, { "stake": "0.5/1", "hands": 353, "vpip": 0.184, "pfr": 0.15, "threeBet": 0.034, "foldTo3Bet": 0.25, "cbet": 0.563, "foldToCbet": 0.5, "agg": 0.4662698412698412, "wtsd": 0.1746031746031746, "river": 0.5079365079365079 }, { "stake": "0.5/1", "hands": 307, "vpip": 0.218, "pfr": 0.134, "threeBet": 0.039, "foldTo3Bet": 0.25, "cbet": 0.259, "foldToCbet": 0.7, "agg": 0.4613095238095238, "wtsd": 0.23809523809523808, "river": 0.42857142857142855 }, { "stake": "0.5/1", "hands": 211, "vpip": 0.218, "pfr": 0.109, "threeBet": 0.019, "foldTo3Bet": null, "cbet": 0.25, "foldToCbet": 0.5, "agg": 0.2966101694915254, "wtsd": 0.1694915254237288, "river": 0.3898305084745763 }, { "stake": "0.5/1", "hands": 184, "vpip": 0.163, "pfr": 0.152, "threeBet": 0.011, "foldTo3Bet": 0.556, "cbet": 0.313, "foldToCbet": null, "agg": 0.30092592592592593, "wtsd": 0.2222222222222222, "river": 0.4074074074074074 }, { "stake": "0.5/1", "hands": 143, "vpip": 0.189, "pfr": 0.147, "threeBet": 0.021, "foldTo3Bet": null, "cbet": 0.25, "foldToCbet": null, "agg": 0.4605263157894737, "wtsd": 0.10526315789473684, "river": 0.3684210526315789 }, { "stake": "0.5/1", "hands": 125, "vpip": 0.232, "pfr": 0.128, "threeBet": 0.016, "foldTo3Bet": null, "cbet": 0.273, "foldToCbet": null, "agg": 0.45454545454545453, "wtsd": 0.24242424242424243, "river": 0.45454545454545453 }, { "stake": "0.5/1", "hands": 115, "vpip": 0.243, "pfr": 0.209, "threeBet": 0.052, "foldTo3Bet": 0.4, "cbet": 0.286, "foldToCbet": null, "agg": 0.5921052631578947, "wtsd": 0.21052631578947367, "river": 0.631578947368421 }, { "stake": "0.5/1", "hands": 114, "vpip": 0.123, "pfr": 0.105, "threeBet": 0.035, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.5/1", "hands": 106, "vpip": 0.208, "pfr": 0.17, "threeBet": 0.038, "foldTo3Bet": null, "cbet": 0.538, "foldToCbet": null, "agg": 0.625, "wtsd": 0.3157894736842105, "river": 0.631578947368421 }, { "stake": "0.5/1", "hands": 88, "vpip": 0.25, "pfr": 0.239, "threeBet": 0.068, "foldTo3Bet": 0.143, "cbet": 0.7, "foldToCbet": null, "agg": 0.6617647058823529, "wtsd": 0.058823529411764705, "river": 0.17647058823529413 }, { "stake": "0.5/1", "hands": 76, "vpip": 0.184, "pfr": 0.026, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.3125, "wtsd": 0.1, "river": 0.4 }, { "stake": "0.5/1", "hands": 73, "vpip": 0.027, "pfr": 0, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.5/1", "hands": 69, "vpip": 0.101, "pfr": 0.058, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.5/1", "hands": 65, "vpip": 0.062, "pfr": 0.062, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.5/1", "hands": 65, "vpip": 0.262, "pfr": 0.185, "threeBet": 0.031, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.5/1", "hands": 60, "vpip": 0.183, "pfr": 0.05, "threeBet": 0.033, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.5263157894736842, "wtsd": 0.21052631578947367, "river": 0.47368421052631576 }, { "stake": "0.5/1", "hands": 58, "vpip": 0.207, "pfr": 0.138, "threeBet": 0.017, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.5/1", "hands": 58, "vpip": 0.121, "pfr": 0.052, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.5/1", "hands": 54, "vpip": 0.296, "pfr": 0.111, "threeBet": 0.037, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": 0.125, "wtsd": 0.25, "river": 0.3 }, { "stake": "0.5/1", "hands": 44, "vpip": 0.409, "pfr": 0.341, "threeBet": 0.023, "foldTo3Bet": 0.286, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.5/1", "hands": 44, "vpip": 0.25, "pfr": 0.159, "threeBet": 0.045, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.5/1", "hands": 43, "vpip": 0.14, "pfr": 0.14, "threeBet": 0.023, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "1/2", "hands": 74, "vpip": 0.027, "pfr": 0, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 387, "vpip": 0.132, "pfr": 0.085, "threeBet": 0.016, "foldTo3Bet": 0.222, "cbet": 0.55, "foldToCbet": 0.571, "agg": null, "wtsd": 0.25, "river": 0.4411764705882353 }, { "stake": "0.01/0.02", "hands": 47, "vpip": 0.17, "pfr": 0, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.2413793103448276, "river": 0.5517241379310345 }, { "stake": "0.01/0.02", "hands": 431, "vpip": 0.237, "pfr": 0.158, "threeBet": 0.039, "foldTo3Bet": 0.278, "cbet": 0.342, "foldToCbet": 0.423, "agg": null, "wtsd": 0.3225806451612903, "river": 0.46774193548387094 }, { "stake": "0.01/0.02", "hands": 1502, "vpip": 0.212, "pfr": 0.136, "threeBet": 0.013, "foldTo3Bet": 0.28, "cbet": 0.303, "foldToCbet": 0.483, "agg": null, "wtsd": 0.2328767123287671, "river": 0.5251141552511416 }, { "stake": "0.01/0.02", "hands": 2206, "vpip": 0.086, "pfr": 0.048, "threeBet": 6e-3, "foldTo3Bet": 0.231, "cbet": 0.254, "foldToCbet": 0.356, "agg": null, "wtsd": 0.1981981981981982, "river": 0.3963963963963964 }, { "stake": "0.01/0.02", "hands": 350, "vpip": 0.571, "pfr": 0.477, "threeBet": 0.126, "foldTo3Bet": 0.341, "cbet": 0.176, "foldToCbet": 0.423, "agg": null, "wtsd": 0.22857142857142856, "river": 0.49142857142857144 }, { "stake": "0.01/0.02", "hands": 42, "vpip": 0.738, "pfr": 0.429, "threeBet": 0.048, "foldTo3Bet": 0, "cbet": 0.333, "foldToCbet": null, "agg": null, "wtsd": 0.3888888888888889, "river": 0.4722222222222222 }, { "stake": "0.01/0.02", "hands": 57, "vpip": 0.386, "pfr": 0.14, "threeBet": 0.053, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.2413793103448276, "river": 0.41379310344827586 }, { "stake": "0.01/0.02", "hands": 56, "vpip": 0.357, "pfr": 0.321, "threeBet": 0.107, "foldTo3Bet": 0.333, "cbet": 0.333, "foldToCbet": null, "agg": null, "wtsd": 0.25, "river": 0.42857142857142855 }, { "stake": "0.01/0.02", "hands": 108, "vpip": 0.352, "pfr": 0.176, "threeBet": 0.019, "foldTo3Bet": null, "cbet": 0.533, "foldToCbet": null, "agg": null, "wtsd": 0.2033898305084746, "river": 0.4915254237288136 }, { "stake": "0.01/0.02", "hands": 115, "vpip": 0.191, "pfr": 0.13, "threeBet": 0.026, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.2727272727272727, "river": 0.6818181818181818 }, { "stake": "0.01/0.02", "hands": 432, "vpip": 0.167, "pfr": 0.118, "threeBet": 9e-3, "foldTo3Bet": 0.2, "cbet": 0.342, "foldToCbet": null, "agg": null, "wtsd": 0.1559633027522936, "river": 0.5229357798165137 }, { "stake": "0.01/0.02", "hands": 55, "vpip": 0.255, "pfr": 0.255, "threeBet": 0.055, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.3157894736842105, "river": 0.47368421052631576 }, { "stake": "0.01/0.02", "hands": 136, "vpip": 0.132, "pfr": 0.022, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.5, "agg": null, "wtsd": 0.20689655172413793, "river": 0.4827586206896552 }, { "stake": "0.01/0.02", "hands": 51, "vpip": 0.451, "pfr": 0.118, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.25, "river": 0.475 }, { "stake": "0.01/0.02", "hands": 70, "vpip": 0.429, "pfr": 0.171, "threeBet": 0.086, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.667, "agg": null, "wtsd": 0.24489795918367346, "river": 0.4897959183673469 }, { "stake": "0.01/0.02", "hands": 93, "vpip": 0.441, "pfr": 0.129, "threeBet": 0.011, "foldTo3Bet": null, "cbet": 0.375, "foldToCbet": 0.583, "agg": null, "wtsd": 0.203125, "river": 0.5 }, { "stake": "0.01/0.02", "hands": 59, "vpip": 0.186, "pfr": 0.186, "threeBet": 0, "foldTo3Bet": null, "cbet": 0.7, "foldToCbet": null, "agg": null, "wtsd": 0.16279069767441862, "river": 0.6744186046511628 }, { "stake": "0.01/0.02", "hands": 47, "vpip": 0.213, "pfr": 0.043, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.3225806451612903, "river": 0.5806451612903226 }, { "stake": "0.01/0.02", "hands": 151, "vpip": 0.464, "pfr": 0.331, "threeBet": 0.033, "foldTo3Bet": 0.214, "cbet": 0.438, "foldToCbet": 0.364, "agg": null, "wtsd": 0.25925925925925924, "river": 0.4444444444444444 }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.3, "pfr": 0.075, "threeBet": 0.05, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.22727272727272727, "river": 0.36363636363636365 }, { "stake": "0.01/0.02", "hands": 99, "vpip": 0.293, "pfr": 0.111, "threeBet": 0.02, "foldTo3Bet": null, "cbet": 0.1, "foldToCbet": null, "agg": null, "wtsd": 0.16666666666666666, "river": 0.4305555555555556 }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.293, "pfr": 0.073, "threeBet": 0.024, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.36363636363636365, "river": 0.4090909090909091 }, { "stake": "0.01/0.02", "hands": 583, "vpip": 0.326, "pfr": 0.106, "threeBet": 0.014, "foldTo3Bet": 0.5, "cbet": 0.163, "foldToCbet": 0.276, "agg": null, "wtsd": 0.22131147540983606, "river": 0.6338797814207651 }, { "stake": "0.01/0.02", "hands": 68, "vpip": 0.412, "pfr": 0.353, "threeBet": 0.118, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": null, "wtsd": 0.3902439024390244, "river": 0.7317073170731707 }, { "stake": "0.01/0.02", "hands": 770, "vpip": 0.13, "pfr": 0.079, "threeBet": 0.01, "foldTo3Bet": 0.3, "cbet": 0.367, "foldToCbet": 0.543, "agg": null, "wtsd": 0.17777777777777778, "river": 0.39444444444444443 }, { "stake": "0.01/0.02", "hands": 97, "vpip": 0.32, "pfr": 0.144, "threeBet": 0.021, "foldTo3Bet": 0.333, "cbet": 0.625, "foldToCbet": null, "agg": null, "wtsd": 0.2857142857142857, "river": 0.5102040816326531 }, { "stake": "0.01/0.02", "hands": 208, "vpip": 0.106, "pfr": 0.072, "threeBet": 0.019, "foldTo3Bet": 0, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.42857142857142855, "river": 0.4642857142857143 }, { "stake": "0.01/0.02", "hands": 163, "vpip": 0.276, "pfr": 0.08, "threeBet": 6e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.389, "agg": null, "wtsd": 0.1919191919191919, "river": 0.45454545454545453 }, { "stake": "0.01/0.02", "hands": 92, "vpip": 0.304, "pfr": 0.076, "threeBet": 0.011, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.2391304347826087, "river": 0.5 }, { "stake": "0.01/0.02", "hands": 81, "vpip": 0.42, "pfr": 0.284, "threeBet": 0.049, "foldTo3Bet": null, "cbet": 0.333, "foldToCbet": null, "agg": null, "wtsd": 0.40476190476190477, "river": 0.6190476190476191 }, { "stake": "0.01/0.02", "hands": 239, "vpip": 0.184, "pfr": 0.163, "threeBet": 0.017, "foldTo3Bet": 0.333, "cbet": 0.6, "foldToCbet": null, "agg": null, "wtsd": 0.28, "river": 0.56 }, { "stake": "0.01/0.02", "hands": 284, "vpip": 0.095, "pfr": 0.088, "threeBet": 0.011, "foldTo3Bet": null, "cbet": 0.438, "foldToCbet": null, "agg": null, "wtsd": 0.1891891891891892, "river": 0.5135135135135135 }, { "stake": "0.01/0.02", "hands": 80, "vpip": 0.213, "pfr": 0.188, "threeBet": 0.038, "foldTo3Bet": null, "cbet": 0.545, "foldToCbet": null, "agg": null, "wtsd": 0.07142857142857142, "river": 0.35714285714285715 }, { "stake": "0.01/0.02", "hands": 205, "vpip": 0.146, "pfr": 0.137, "threeBet": 0.049, "foldTo3Bet": null, "cbet": 0.333, "foldToCbet": null, "agg": null, "wtsd": 0.2857142857142857, "river": 0.37142857142857144 }, { "stake": "0.01/0.02", "hands": 313, "vpip": 0.099, "pfr": 0.073, "threeBet": 6e-3, "foldTo3Bet": 0.6, "cbet": 0.286, "foldToCbet": null, "agg": null, "wtsd": 0.10810810810810811, "river": 0.40540540540540543 }, { "stake": "0.01/0.02", "hands": 170, "vpip": 0.176, "pfr": 0.112, "threeBet": 0.024, "foldTo3Bet": null, "cbet": 0.462, "foldToCbet": null, "agg": null, "wtsd": 0.3111111111111111, "river": 0.4888888888888889 }, { "stake": "0.01/0.02", "hands": 957, "vpip": 0.108, "pfr": 0.093, "threeBet": 0.027, "foldTo3Bet": 0.167, "cbet": 0.552, "foldToCbet": 0.5, "agg": null, "wtsd": 0.2018348623853211, "river": 0.47706422018348627 }, { "stake": "0.01/0.02", "hands": 94, "vpip": 0.436, "pfr": 0.245, "threeBet": 0.043, "foldTo3Bet": 0.167, "cbet": 0.313, "foldToCbet": 0.417, "agg": null, "wtsd": 0.3103448275862069, "river": 0.5862068965517241 }, { "stake": "0.01/0.02", "hands": 118, "vpip": 0.347, "pfr": 0.314, "threeBet": 0.068, "foldTo3Bet": 0.4, "cbet": 0.276, "foldToCbet": null, "agg": null, "wtsd": 0.26666666666666666, "river": 0.5333333333333333 }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.2, "pfr": 0.05, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.22727272727272727, "river": 0.5454545454545454 }, { "stake": "0.01/0.02", "hands": 42, "vpip": 0.31, "pfr": 0.238, "threeBet": 0.048, "foldTo3Bet": null, "cbet": 0.556, "foldToCbet": null, "agg": null, "wtsd": 0.375, "river": 0.5 }, { "stake": "0.01/0.02", "hands": 154, "vpip": 0.253, "pfr": 0.097, "threeBet": 0, "foldTo3Bet": null, "cbet": 0.2, "foldToCbet": null, "agg": null, "wtsd": 0.25862068965517243, "river": 0.5172413793103449 }, { "stake": "0.01/0.02", "hands": 54, "vpip": 0.352, "pfr": 0.056, "threeBet": 0.019, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.19444444444444445, "river": 0.5 }, { "stake": "0.01/0.02", "hands": 190, "vpip": 0.147, "pfr": 0.105, "threeBet": 0.037, "foldTo3Bet": null, "cbet": 0.9, "foldToCbet": null, "agg": null, "wtsd": 0.32142857142857145, "river": 0.42857142857142855 }, { "stake": "0.01/0.02", "hands": 434, "vpip": 0.129, "pfr": 0.115, "threeBet": 0.028, "foldTo3Bet": 0.5, "cbet": 0.706, "foldToCbet": null, "agg": null, "wtsd": 0.19696969696969696, "river": 0.36363636363636365 }, { "stake": "0.01/0.02", "hands": 51, "vpip": 0.137, "pfr": 0.098, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.2, "river": 0.4666666666666667 }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.375, "pfr": 0.15, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.2413793103448276, "river": 0.3103448275862069 }, { "stake": "0.01/0.02", "hands": 171, "vpip": 0.035, "pfr": 6e-3, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.2, "river": 0.55 }, { "stake": "0.01/0.02", "hands": 54, "vpip": 0.13, "pfr": 0.056, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.25, "river": 0.625 }, { "stake": "0.01/0.02", "hands": 57, "vpip": 0.298, "pfr": 0.193, "threeBet": 0.053, "foldTo3Bet": null, "cbet": 0.4, "foldToCbet": null, "agg": null, "wtsd": 0.19444444444444445, "river": 0.6388888888888888 }, { "stake": "0.01/0.02", "hands": 245, "vpip": 0.11, "pfr": 0.09, "threeBet": 4e-3, "foldTo3Bet": null, "cbet": 0.563, "foldToCbet": null, "agg": null, "wtsd": 0.2571428571428571, "river": 0.4857142857142857 }, { "stake": "0.01/0.02", "hands": 327, "vpip": 0.196, "pfr": 0.055, "threeBet": 0.012, "foldTo3Bet": null, "cbet": 0.214, "foldToCbet": 0.611, "agg": null, "wtsd": 0.16101694915254236, "river": 0.3559322033898305 }, { "stake": "0.01/0.02", "hands": 1067, "vpip": 0.171, "pfr": 0.149, "threeBet": 0.029, "foldTo3Bet": 0.526, "cbet": 0.434, "foldToCbet": 0.529, "agg": null, "wtsd": 0.1388888888888889, "river": 0.4 }, { "stake": "0.01/0.02", "hands": 86, "vpip": 0.547, "pfr": 0.326, "threeBet": 0.023, "foldTo3Bet": null, "cbet": 0.381, "foldToCbet": 0.375, "agg": null, "wtsd": 0.25, "river": 0.45454545454545453 }, { "stake": "0.01/0.02", "hands": 280, "vpip": 0.236, "pfr": 0.079, "threeBet": 0.036, "foldTo3Bet": null, "cbet": 0.357, "foldToCbet": 0.412, "agg": null, "wtsd": 0.1518987341772152, "river": 0.4177215189873418 }, { "stake": "0.01/0.02", "hands": 459, "vpip": 0.196, "pfr": 0.142, "threeBet": 0.011, "foldTo3Bet": 0.222, "cbet": 0.196, "foldToCbet": 0.684, "agg": null, "wtsd": 0.24731182795698925, "river": 0.44086021505376344 }, { "stake": "0.01/0.02", "hands": 44, "vpip": 0.523, "pfr": 0.364, "threeBet": 0.114, "foldTo3Bet": null, "cbet": 0.625, "foldToCbet": null, "agg": null, "wtsd": 0.22727272727272727, "river": 0.45454545454545453 }, { "stake": "0.01/0.02", "hands": 63, "vpip": 0.175, "pfr": 0.127, "threeBet": 0.032, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.5789473684210527, "river": 0.7368421052631579 }, { "stake": "0.01/0.02", "hands": 43, "vpip": 0.419, "pfr": 0.163, "threeBet": 0.023, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.13636363636363635, "river": 0.36363636363636365 }, { "stake": "0.01/0.02", "hands": 153, "vpip": 0.203, "pfr": 0.144, "threeBet": 0.033, "foldTo3Bet": null, "cbet": 0.4, "foldToCbet": null, "agg": null, "wtsd": 0.29545454545454547, "river": 0.5227272727272727 }, { "stake": "0.1/0.2", "hands": 113, "vpip": 0.31, "pfr": 0.301, "threeBet": 0, "foldTo3Bet": null, "cbet": 0.429, "foldToCbet": null, "agg": null, "wtsd": 0.2, "river": 0.5666666666666667 }, { "stake": "0.1/0.2", "hands": 80, "vpip": 0.3, "pfr": 0.275, "threeBet": 0.013, "foldTo3Bet": null, "cbet": 0.182, "foldToCbet": null, "agg": null, "wtsd": 0.1875, "river": 0.375 }, { "stake": "0.01/0.02", "hands": 117, "vpip": 0.222, "pfr": 0.128, "threeBet": 0.034, "foldTo3Bet": null, "cbet": 0.333, "foldToCbet": 0.667, "agg": null, "wtsd": 0.21153846153846154, "river": 0.5769230769230769 }, { "stake": "0.01/0.02", "hands": 43, "vpip": 0.512, "pfr": 0.116, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.40625, "river": 0.75 }, { "stake": "0.01/0.02", "hands": 61, "vpip": 0.426, "pfr": 0.164, "threeBet": 0.033, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.24489795918367346, "river": 0.7346938775510204 }, { "stake": "0.01/0.02", "hands": 109, "vpip": 0.183, "pfr": 0.028, "threeBet": 9e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.25, "agg": null, "wtsd": 0.18604651162790697, "river": 0.5116279069767442 }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.275, "pfr": 0.025, "threeBet": 0.025, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.5, "river": 0.6428571428571429 }, { "stake": "0.01/0.02", "hands": 48, "vpip": 0.229, "pfr": 0.083, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.36, "river": 0.64 }, { "stake": "0.01/0.02", "hands": 77, "vpip": 0.13, "pfr": 0, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.5, "river": 0.6666666666666666 }, { "stake": "0.01/0.02", "hands": 155, "vpip": 0.148, "pfr": 0.039, "threeBet": 6e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.222, "agg": null, "wtsd": 0.17857142857142858, "river": 0.5535714285714286 }, { "stake": "0.01/0.02", "hands": 124, "vpip": 0.266, "pfr": 0.048, "threeBet": 0.016, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.615, "agg": null, "wtsd": 0.20967741935483872, "river": 0.45161290322580644 }, { "stake": "0.01/0.02", "hands": 70, "vpip": 0.229, "pfr": 0.114, "threeBet": 0.014, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.25925925925925924, "river": 0.4444444444444444 }, { "stake": "0.01/0.02", "hands": 56, "vpip": 0.321, "pfr": 0.196, "threeBet": 0.036, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.4375, "river": 0.625 }, { "stake": "0.01/0.02", "hands": 61, "vpip": 0.328, "pfr": 0.18, "threeBet": 0.016, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.1875, "river": 0.40625 }, { "stake": "0.01/0.02", "hands": 149, "vpip": 0.094, "pfr": 0.074, "threeBet": 7e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.4, "river": 0.65 }, { "stake": "0.01/0.02", "hands": 56, "vpip": 0.321, "pfr": 0.179, "threeBet": 0.089, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.25, "river": 0.575 }, { "stake": "0.01/0.02", "hands": 47, "vpip": 0.298, "pfr": 0.298, "threeBet": 0.021, "foldTo3Bet": null, "cbet": 0.091, "foldToCbet": null, "agg": null, "wtsd": 0.4166666666666667, "river": 0.5833333333333334 }, { "stake": "0.01/0.02", "hands": 45, "vpip": 0.244, "pfr": 0.111, "threeBet": 0.022, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.3103448275862069, "river": 0.5172413793103449 }, { "stake": "0.01/0.02", "hands": 94, "vpip": 0.287, "pfr": 0.096, "threeBet": 0.011, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.375, "agg": null, "wtsd": 0.1864406779661017, "river": 0.3898305084745763 }, { "stake": "0.01/0.02", "hands": 65, "vpip": 0.215, "pfr": 0.154, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.23529411764705882, "river": 0.47058823529411764 }, { "stake": "0.01/0.02", "hands": 47, "vpip": 0.17, "pfr": 0.043, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.21052631578947367, "river": 0.47368421052631576 }, { "stake": "0.01/0.02", "hands": 81, "vpip": 0.235, "pfr": 0.173, "threeBet": 0, "foldTo3Bet": null, "cbet": 0.455, "foldToCbet": null, "agg": null, "wtsd": 0.22727272727272727, "river": 0.5681818181818182 }, { "stake": "0.01/0.02", "hands": 50, "vpip": 0.58, "pfr": 0.16, "threeBet": 0.08, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.333, "agg": null, "wtsd": 0.19047619047619047, "river": 0.5714285714285714 }, { "stake": "0.01/0.02", "hands": 43, "vpip": 0.186, "pfr": 0, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.2777777777777778, "river": 0.4444444444444444 }, { "stake": "0.01/0.02", "hands": 359, "vpip": 0.128, "pfr": 0.036, "threeBet": 3e-3, "foldTo3Bet": null, "cbet": 0.1, "foldToCbet": 0.632, "agg": null, "wtsd": 0.19047619047619047, "river": 0.4642857142857143 }, { "stake": "0.01/0.02", "hands": 145, "vpip": 0.2, "pfr": 0.097, "threeBet": 0.028, "foldTo3Bet": null, "cbet": 0.222, "foldToCbet": 0.455, "agg": null, "wtsd": 0.2222222222222222, "river": 0.4444444444444444 }, { "stake": "0.01/0.02", "hands": 304, "vpip": 0.105, "pfr": 0.069, "threeBet": 7e-3, "foldTo3Bet": null, "cbet": 0.692, "foldToCbet": null, "agg": null, "wtsd": 0.3090909090909091, "river": 0.5636363636363636 }, { "stake": "0.01/0.02", "hands": 106, "vpip": 0.472, "pfr": 0.274, "threeBet": 0.057, "foldTo3Bet": 0.143, "cbet": 0.4, "foldToCbet": 0.353, "agg": null, "wtsd": 0.10666666666666667, "river": 0.48 }, { "stake": "0.01/0.02", "hands": 564, "vpip": 0.344, "pfr": 0.261, "threeBet": 0.016, "foldTo3Bet": 0.5, "cbet": 0.667, "foldToCbet": 0.478, "agg": null, "wtsd": 0.12371134020618557, "river": 0.3556701030927835 }, { "stake": "0.01/0.02", "hands": 286, "vpip": 0.224, "pfr": 0.189, "threeBet": 0.035, "foldTo3Bet": null, "cbet": 0.359, "foldToCbet": 0.111, "agg": null, "wtsd": 0.3114754098360656, "river": 0.47540983606557374 }, { "stake": "0.01/0.02", "hands": 48, "vpip": 0.292, "pfr": 0.167, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.22727272727272727, "river": 0.3181818181818182 }, { "stake": "0.01/0.02", "hands": 107, "vpip": 0.729, "pfr": 0.533, "threeBet": 0.103, "foldTo3Bet": 0.353, "cbet": 0.59, "foldToCbet": 0.125, "agg": null, "wtsd": 0.3409090909090909, "river": 0.6136363636363636 }, { "stake": "0.01/0.02", "hands": 58, "vpip": 0.276, "pfr": 0, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.3, "agg": null, "wtsd": 0.325, "river": 0.725 }, { "stake": "0.01/0.02", "hands": 70, "vpip": 0.543, "pfr": 0.386, "threeBet": 0.071, "foldTo3Bet": 0.143, "cbet": 0.714, "foldToCbet": null, "agg": null, "wtsd": 0.29545454545454547, "river": 0.5681818181818182 }, { "stake": "0.01/0.02", "hands": 42, "vpip": 0.167, "pfr": 0.095, "threeBet": 0.048, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.3333333333333333, "river": 0.6 }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.463, "pfr": 0.195, "threeBet": 0.122, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.3684210526315789, "river": 0.631578947368421 }, { "stake": "0.01/0.02", "hands": 51, "vpip": 0.314, "pfr": 0.098, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.375, "agg": null, "wtsd": 0.3333333333333333, "river": 0.6153846153846154 }, { "stake": "0.01/0.02", "hands": 189, "vpip": 0.18, "pfr": 0.053, "threeBet": 5e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.583, "agg": null, "wtsd": 0.1746031746031746, "river": 0.4603174603174603 }, { "stake": "0.01/0.02", "hands": 49, "vpip": 0.327, "pfr": 0.082, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.37037037037037035, "river": 0.5555555555555556 }, { "stake": "0.01/0.02", "hands": 91, "vpip": 0.747, "pfr": 0.505, "threeBet": 0.132, "foldTo3Bet": 0, "cbet": 0.684, "foldToCbet": 0.182, "agg": null, "wtsd": 0.375, "river": 0.6805555555555556 }, { "stake": "0.01/0.02", "hands": 91, "vpip": 0.154, "pfr": 0.088, "threeBet": 0.033, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.36666666666666664, "river": 0.6 }, { "stake": "0.01/0.02", "hands": 234, "vpip": 0.278, "pfr": 0.175, "threeBet": 4e-3, "foldTo3Bet": 0.231, "cbet": 0.455, "foldToCbet": 0.385, "agg": null, "wtsd": 0.13253012048192772, "river": 0.39759036144578314 }, { "stake": "0.01/0.02", "hands": 48, "vpip": 0.396, "pfr": 0.208, "threeBet": 0.042, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.375, "river": 0.4583333333333333 }, { "stake": "0.01/0.02", "hands": 73, "vpip": 0.11, "pfr": 0.096, "threeBet": 0.027, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 4.384615384615385, "river": 0.3076923076923077 }, { "stake": "0.01/0.02", "hands": 67, "vpip": 0.239, "pfr": 0.119, "threeBet": 0.015, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.4444444444444444, "river": 0.5925925925925926 }, { "stake": "0.01/0.02", "hands": 165, "vpip": 0.333, "pfr": 0.2, "threeBet": 0.012, "foldTo3Bet": 0.455, "cbet": 0.5, "foldToCbet": 0.375, "agg": null, "wtsd": 0.14492753623188406, "river": 0.34782608695652173 }, { "stake": "0.01/0.02", "hands": 70, "vpip": 0.2, "pfr": 0.029, "threeBet": 0.014, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.4, "river": 0.6 }, { "stake": "0.01/0.02", "hands": 59, "vpip": 0.475, "pfr": 0.39, "threeBet": 0.017, "foldTo3Bet": null, "cbet": 0.7, "foldToCbet": null, "agg": null, "wtsd": 0.04878048780487805, "river": 0.36585365853658536 }, { "stake": "0.01/0.02", "hands": 52, "vpip": 0.192, "pfr": 0.115, "threeBet": 0.019, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.375, "river": 0.5625 }, { "stake": "0.01/0.02", "hands": 443, "vpip": 0.106, "pfr": 0.032, "threeBet": 0.014, "foldTo3Bet": null, "cbet": 0, "foldToCbet": 0.417, "agg": null, "wtsd": 0.2, "river": 0.562962962962963 }, { "stake": "0.01/0.02", "hands": 95, "vpip": 0.421, "pfr": 0.221, "threeBet": 0.053, "foldTo3Bet": null, "cbet": 0.444, "foldToCbet": 0.4, "agg": null, "wtsd": 0.1509433962264151, "river": 0.33962264150943394 }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.65, "pfr": 0.175, "threeBet": 0.05, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.333, "agg": null, "wtsd": 0.26666666666666666, "river": 0.4666666666666667 }, { "stake": "0.01/0.02", "hands": 142, "vpip": 0.134, "pfr": 0.106, "threeBet": 7e-3, "foldTo3Bet": null, "cbet": 0.643, "foldToCbet": null, "agg": null, "wtsd": 0.09523809523809523, "river": 0.2857142857142857 }, { "stake": "0.01/0.02", "hands": 62, "vpip": 0.161, "pfr": 0.129, "threeBet": 0.032, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.1111111111111111, "river": 0.4444444444444444 }, { "stake": "0.01/0.02", "hands": 49, "vpip": 0.327, "pfr": 0.163, "threeBet": 0.041, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.24, "river": 0.4 }, { "stake": "0.01/0.02", "hands": 61, "vpip": 0.295, "pfr": 0.131, "threeBet": 0.033, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.1724137931034483, "river": 0.4482758620689655 }, { "stake": "0.01/0.02", "hands": 58, "vpip": 0.517, "pfr": 0.034, "threeBet": 0.017, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.5, "agg": null, "wtsd": 0.19047619047619047, "river": 0.38095238095238093 }, { "stake": "0.01/0.02", "hands": 60, "vpip": 0.417, "pfr": 0.283, "threeBet": 0.083, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": null, "wtsd": 0.3157894736842105, "river": 0.47368421052631576 }, { "stake": "0.01/0.02", "hands": 59, "vpip": 0.322, "pfr": 0.034, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.14285714285714285, "river": 0.5238095238095238 }, { "stake": "0.01/0.02", "hands": 48, "vpip": 0.292, "pfr": 0.146, "threeBet": 0.021, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.2413793103448276, "river": 0.4827586206896552 }, { "stake": "0.01/0.02", "hands": 72, "vpip": 0.292, "pfr": 0.153, "threeBet": 0.028, "foldTo3Bet": null, "cbet": 0.375, "foldToCbet": null, "agg": null, "wtsd": 0.3225806451612903, "river": 0.5161290322580645 }, { "stake": "0.01/0.02", "hands": 55, "vpip": 0.236, "pfr": 0.2, "threeBet": 0.018, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.42424242424242425, "river": 0.5757575757575758 }, { "stake": "0.01/0.02", "hands": 194, "vpip": 0.108, "pfr": 0.041, "threeBet": 5e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.667, "agg": null, "wtsd": 0.3108108108108108, "river": 0.7567567567567568 }, { "stake": "0.01/0.02", "hands": 101, "vpip": 0.069, "pfr": 0.04, "threeBet": 0.01, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.5, "river": 0.7222222222222222 }, { "stake": "0.01/0.02", "hands": 74, "vpip": 0.203, "pfr": 0.081, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.32558139534883723, "river": 0.813953488372093 }, { "stake": "0.01/0.02", "hands": 79, "vpip": 0.177, "pfr": 0.063, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.20512820512820512, "river": 0.5384615384615384 }, { "stake": "0.01/0.02", "hands": 77, "vpip": 0.532, "pfr": 0.364, "threeBet": 0.065, "foldTo3Bet": 0.167, "cbet": 0.2, "foldToCbet": null, "agg": null, "wtsd": 0.328125, "river": 0.65625 }, { "stake": "0.01/0.02", "hands": 43, "vpip": 0.163, "pfr": 0.14, "threeBet": 0.07, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0, "river": 0.5 }, { "stake": "0.01/0.02", "hands": 48, "vpip": 0.167, "pfr": 0.021, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.4, "river": 0.8 }, { "stake": "0.01/0.02", "hands": 59, "vpip": 0.203, "pfr": 0.102, "threeBet": 0.017, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.29411764705882354, "river": 0.47058823529411764 }, { "stake": "0.01/0.02", "hands": 62, "vpip": 0.226, "pfr": 0.194, "threeBet": 0.032, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": null, "wtsd": 0.0625, "river": 0.4375 }, { "stake": "0.01/0.02", "hands": 44, "vpip": 0.318, "pfr": 0.205, "threeBet": 0.023, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.3333333333333333, "river": 0.6666666666666666 }, { "stake": "0.01/0.02", "hands": 43, "vpip": 0.419, "pfr": 0.14, "threeBet": 0.047, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.24, "river": 0.56 }, { "stake": "0.01/0.02", "hands": 47, "vpip": 0.128, "pfr": 0.064, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.3333333333333333, "river": 0.5555555555555556 }, { "stake": "0.01/0.02", "hands": 149, "vpip": 0.074, "pfr": 0.047, "threeBet": 0.013, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.16666666666666666, "river": 0.25 }, { "stake": "0.01/0.02", "hands": 95, "vpip": 0.211, "pfr": 0.147, "threeBet": 0.011, "foldTo3Bet": null, "cbet": 0.545, "foldToCbet": null, "agg": null, "wtsd": 0.20689655172413793, "river": 0.4827586206896552 }, { "stake": "0.01/0.02", "hands": 105, "vpip": 0.333, "pfr": 0.143, "threeBet": 0.038, "foldTo3Bet": null, "cbet": 0.2, "foldToCbet": 0.091, "agg": null, "wtsd": 0.18181818181818182, "river": 0.4772727272727273 }, { "stake": "0.01/0.02", "hands": 145, "vpip": 0.303, "pfr": 0.214, "threeBet": 0.055, "foldTo3Bet": null, "cbet": 0.391, "foldToCbet": 0.267, "agg": null, "wtsd": 0.18840579710144928, "river": 0.5217391304347826 }, { "stake": "0.01/0.02", "hands": 73, "vpip": 0.164, "pfr": 0.11, "threeBet": 0.027, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.46153846153846156, "river": 0.46153846153846156 }, { "stake": "0.01/0.02", "hands": 84, "vpip": 0.19, "pfr": 0.095, "threeBet": 0.036, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.12195121951219512, "river": 0.4634146341463415 }, { "stake": "0.01/0.02", "hands": 112, "vpip": 0.205, "pfr": 0.054, "threeBet": 9e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.275, "river": 0.525 }, { "stake": "0.01/0.02", "hands": 57, "vpip": 0.105, "pfr": 0.053, "threeBet": 0.018, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.1875, "river": 0.375 }, { "stake": "0.01/0.02", "hands": 48, "vpip": 0.146, "pfr": 0.125, "threeBet": 0.042, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.525, "pfr": 0.175, "threeBet": 0.075, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.18181818181818182, "river": 0.45454545454545453 }, { "stake": "0.01/0.02", "hands": 129, "vpip": 0.295, "pfr": 0.178, "threeBet": 0, "foldTo3Bet": null, "cbet": 0.071, "foldToCbet": 0.75, "agg": null, "wtsd": 0.25, "river": 0.48333333333333334 }, { "stake": "0.01/0.02", "hands": 47, "vpip": 0.255, "pfr": 0.064, "threeBet": 0.043, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.2857142857142857, "river": 0.4857142857142857 }, { "stake": "0.01/0.02", "hands": 57, "vpip": 0.368, "pfr": 0.158, "threeBet": 0.053, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.3055555555555556, "river": 0.5277777777777778 }, { "stake": "0.01/0.02", "hands": 133, "vpip": 0.338, "pfr": 0.09, "threeBet": 0.03, "foldTo3Bet": null, "cbet": 0.125, "foldToCbet": null, "agg": null, "wtsd": 0.23809523809523808, "river": 0.5833333333333334 }, { "stake": "0.01/0.02", "hands": 77, "vpip": 0.649, "pfr": 0.558, "threeBet": 0.182, "foldTo3Bet": 0, "cbet": 0.417, "foldToCbet": null, "agg": null, "wtsd": 0.25806451612903225, "river": 0.5 }, { "stake": "0.01/0.02", "hands": 40, "vpip": 0.4, "pfr": 0.3, "threeBet": 0, "foldTo3Bet": null, "cbet": 0.625, "foldToCbet": null, "agg": null, "wtsd": 0.2777777777777778, "river": 0.5 }, { "stake": "0.01/0.02", "hands": 41, "vpip": 0.293, "pfr": 0.098, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.12903225806451613, "river": 0.41935483870967744 }, { "stake": "0.01/0.02", "hands": 64, "vpip": 0.313, "pfr": 0.078, "threeBet": 0.016, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.14285714285714285, "river": 0.35714285714285715 }, { "stake": "0.01/0.02", "hands": 42, "vpip": 0.548, "pfr": 0.095, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.182, "agg": null, "wtsd": 0.2702702702702703, "river": 0.5945945945945946 }, { "stake": "0.01/0.02", "hands": 45, "vpip": 0.422, "pfr": 0.244, "threeBet": 0.044, "foldTo3Bet": null, "cbet": 0.375, "foldToCbet": null, "agg": null, "wtsd": 0.1935483870967742, "river": 0.3870967741935484 }, { "stake": "0.01/0.02", "hands": 112, "vpip": 0.17, "pfr": 0.08, "threeBet": 9e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.636, "agg": null, "wtsd": 0.16981132075471697, "river": 0.4716981132075472 }, { "stake": "0.01/0.02", "hands": 48, "vpip": 0.167, "pfr": 0.146, "threeBet": 0.021, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": null, "river": null }, { "stake": "0.01/0.02", "hands": 62, "vpip": 0.258, "pfr": 0.145, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.21875, "river": 0.5625 }, { "stake": "0.01/0.02", "hands": 109, "vpip": 0.092, "pfr": 0.073, "threeBet": 9e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.35714285714285715, "river": 0.6428571428571429 }, { "stake": "0.01/0.02", "hands": 75, "vpip": 0.373, "pfr": 0.12, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": 0.4, "agg": null, "wtsd": 0.1568627450980392, "river": 0.49019607843137253 }, { "stake": "0.01/0.02", "hands": 130, "vpip": 0.092, "pfr": 0.085, "threeBet": 8e-3, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.4666666666666667, "river": 0.6 }, { "stake": "0.01/0.02", "hands": 58, "vpip": 0.397, "pfr": 0.207, "threeBet": 0.017, "foldTo3Bet": null, "cbet": 0.3, "foldToCbet": 0.667, "agg": null, "wtsd": 0.19607843137254902, "river": 0.6274509803921569 }, { "stake": "0.01/0.02", "hands": 136, "vpip": 0.11, "pfr": 0.081, "threeBet": 0.015, "foldTo3Bet": null, "cbet": 0.5, "foldToCbet": null, "agg": null, "wtsd": 0.375, "river": 0.5625 }, { "stake": "0.01/0.02", "hands": 72, "vpip": 0.236, "pfr": 0.125, "threeBet": 0.042, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.3333333333333333, "river": 0.6923076923076923 }, { "stake": "0.01/0.02", "hands": 57, "vpip": 0.351, "pfr": 0.053, "threeBet": 0, "foldTo3Bet": null, "cbet": null, "foldToCbet": null, "agg": null, "wtsd": 0.21052631578947367, "river": 0.5 }];

// research/swarm-2026-12-01/strat-proto/shared/sim/population.ts
var STAKES = ["0.01/0.02", "0.05/0.1", "0.1/0.2", "0.25/0.5", "0.5/1"];
var FIELDS = ["vpip", "pfr", "threeBet", "foldTo3Bet", "cbet", "foldToCbet", "agg", "wtsd"];
var clamp012 = (x) => Math.max(0, Math.min(1, x));
function profilesFor(stake) {
  const exact = POOL_PROFILES.filter((p) => p.stake === stake && p.vpip !== null && p.pfr !== null);
  if (exact.length >= 30) return exact;
  const all = POOL_PROFILES.filter((p) => p.vpip !== null && p.pfr !== null);
  return all.length ? all : exact;
}
function stakeMeans(stake) {
  const ps = profilesFor(stake);
  const out = {};
  for (const f of FIELDS) {
    const xs = ps.map((p) => p[f]).filter((x) => typeof x === "number" && Number.isFinite(x));
    const fallback = { vpip: 0.27, pfr: 0.13, threeBet: 0.03, foldTo3Bet: 0.25, cbet: 0.38, foldToCbet: 0.48, agg: 0.5, wtsd: 0.25 };
    out[f] = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : fallback[f];
  }
  return out;
}
function poolSize(stake) {
  return POOL_PROFILES.filter((p) => p.stake === stake && p.vpip !== null && p.pfr !== null).length;
}
function fill(p, means, name) {
  const get = (f) => clamp012(typeof p[f] === "number" && Number.isFinite(p[f]) ? p[f] : means[f]);
  const vpip = get("vpip");
  const pfr = Math.min(vpip, get("pfr"));
  return {
    name,
    stake: p.stake,
    hands: p.hands,
    vpip,
    pfr,
    threeBet: get("threeBet"),
    foldTo3Bet: get("foldTo3Bet"),
    cbet: get("cbet"),
    foldToCbet: get("foldToCbet"),
    agg: get("agg"),
    wtsd: get("wtsd")
  };
}
function filteredProfiles(stake, filter) {
  const ps = profilesFor(stake);
  if (!filter) return ps;
  const lo = filter.vpipMin ?? -Infinity;
  const hi = filter.vpipMax ?? Infinity;
  const kept = ps.filter((p) => p.vpip >= lo && p.vpip < hi);
  return kept.length >= 10 ? kept : ps;
}
function samplePopulation(stake, n, rng, filter) {
  const ps = filteredProfiles(stake, filter);
  const means = stakeMeans(stake);
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = ps[Math.min(ps.length - 1, Math.floor(rng() * ps.length))];
    out.push(fill(p, means, `v${i + 1}`));
  }
  return out;
}
function customVillain(name, stake, f) {
  const means = stakeMeans(stake);
  const p = { stake, hands: 0, vpip: null, pfr: null, threeBet: null, foldTo3Bet: null, cbet: null, foldToCbet: null, agg: null, wtsd: null, river: null };
  for (const k of FIELDS) if (typeof f[k] === "number") p[k] = f[k];
  return fill(p, means, name);
}
function sampleSeats(rng) {
  const u = rng();
  if (u < 0.04) return 2;
  if (u < 0.11) return 3;
  if (u < 0.23) return 4;
  if (u < 0.4) return 5;
  if (u < 0.59) return 6;
  if (u < 0.79) return 7;
  if (u < 0.93) return 8;
  return 9;
}
function sampleStackBB(stake, rng) {
  const u = rng();
  if (stake === "0.01/0.02") {
    if (u < 0.3) return 15 + rng() * 15;
    if (u < 0.75) return 30 + rng() * 40;
    return 70 + rng() * 130;
  }
  if (u < 0.15) return 20 + rng() * 20;
  if (u < 0.6) return 40 + rng() * 60;
  return 100 + rng() * 100;
}

// research/swarm-2026-12-01/strat-proto/shared/sim/table.ts
var EPS = 1e-9;
function positionsFor(button, n) {
  const out = new Array(n);
  if (n === 2) {
    out[button] = "BTN";
    out[(button + 1) % 2] = "BB";
    return out;
  }
  const order = seatOrder(n);
  for (let r = 0; r < n; r++) {
    const seat = (button + 1 + r) % n;
    out[seat] = r === 0 ? "SB" : r === 1 ? "BB" : order[r - 2];
  }
  return out;
}
function toCallOf(hand, seat) {
  return Math.max(0, hand.currentBet - hand.seats[seat].street);
}
function liveSeats(hand) {
  return hand.seats.filter((s) => !s.folded);
}
function actingSeats(hand) {
  return hand.seats.filter((s) => !s.folded && !s.allIn);
}
function commit(hand, seat, amount) {
  const put = Math.min(Math.max(0, amount), seat.stack);
  seat.stack -= put;
  seat.street += put;
  seat.total += put;
  hand.pot += put;
  if (seat.stack <= EPS) {
    seat.stack = 0;
    seat.allIn = true;
  }
  return put;
}
function apply(hand, seat, want) {
  const toCall = toCallOf(hand, seat.idx);
  const before = {
    street: hand.street,
    seat: seat.idx,
    pot: hand.pot,
    toCall,
    currentBetBefore: hand.currentBet
  };
  const push = (kind2, amount) => {
    hand.log.push({ ...before, kind: kind2, allIn: seat.allIn, amount, to: seat.street });
    seat.actedAtRaise = hand.raiseNo;
  };
  let kind = want.kind;
  if ((kind === "RAISE" || kind === "BET") && seat.actedAtRaise === hand.raiseNo && seat.actedAtRaise >= 0 && toCall > 0) kind = "CALL";
  if (kind === "FOLD") {
    if (toCall <= EPS) {
      push("CHECK", 0);
      return;
    }
    seat.folded = true;
    push("FOLD", 0);
    return;
  }
  if (kind === "CHECK") {
    if (toCall > EPS) {
      seat.folded = true;
      push("FOLD", 0);
      return;
    }
    push("CHECK", 0);
    return;
  }
  if (kind === "CALL") {
    if (toCall <= EPS) {
      push("CHECK", 0);
      return;
    }
    const put2 = commit(hand, seat, toCall);
    push("CALL", put2);
    return;
  }
  const maxTo = seat.street + seat.stack;
  let to;
  if (kind === "ALL-IN") to = maxTo;
  else {
    const minRaiseTo = hand.currentBet + Math.max(hand.lastRaiseSize, 1);
    const minTo = hand.currentBet <= EPS ? 1 : minRaiseTo;
    to = Math.max(minTo, want.to ?? minTo);
  }
  if (to >= maxTo - EPS) to = maxTo;
  if (to <= hand.currentBet + EPS) {
    const put2 = commit(hand, seat, Math.min(toCall, seat.stack));
    push(put2 > 0 ? "CALL" : "CHECK", put2);
    return;
  }
  const raiseSize = to - hand.currentBet;
  const fullRaise = raiseSize >= hand.lastRaiseSize - EPS;
  const put = commit(hand, seat, to - seat.street);
  const isBet = hand.currentBet <= EPS;
  hand.currentBet = seat.street;
  if (fullRaise) {
    hand.raiseNo++;
    hand.lastRaiseSize = raiseSize;
  }
  hand.streetAggressor = seat.idx;
  if (hand.street === "preflop") hand.preflopAggressor = seat.idx;
  push(isBet ? "BET" : "RAISE", put);
}
function bettingRound(hand, actors, first) {
  for (const s of hand.seats) s.actedAtRaise = -1;
  let cursor = first;
  for (let guard = 0; guard < 400; guard++) {
    if (liveSeats(hand).length <= 1) return false;
    const acting = actingSeats(hand);
    if (acting.length === 0) return true;
    const pending = acting.filter((s) => s.actedAtRaise < hand.raiseNo || s.street < hand.currentBet - EPS);
    if (pending.length === 0) return true;
    if (acting.length === 1 && pending.length === 1 && pending[0].street >= hand.currentBet - EPS) return true;
    let seat = null;
    for (let k = 0; k < hand.seats.length; k++) {
      const s = hand.seats[(cursor + k) % hand.seats.length];
      if (pending.includes(s)) {
        seat = s;
        break;
      }
    }
    if (!seat) return true;
    apply(hand, seat, actors[seat.idx](hand, seat.idx));
    cursor = seat.idx + 1;
  }
  return true;
}
function newStreet(hand, street) {
  hand.street = street;
  hand.currentBet = 0;
  hand.lastRaiseSize = 1;
  hand.raiseNo = 0;
  hand.streetAggressor = null;
  for (const s of hand.seats) s.street = 0;
}
function settle(hand, rake) {
  const n = hand.seats.length;
  const won = new Array(n).fill(0);
  const live = liveSeats(hand);
  const showdown = live.length > 1;
  const scores = new Array(n).fill(-1);
  if (showdown) {
    for (const s of live) scores[s.idx] = evaluate([...s.hole, ...hand.board], s.hole.length + hand.board.length);
  }
  const levels = [...new Set(hand.seats.map((s) => s.total).filter((t) => t > EPS))].sort((a, b) => a - b);
  let prev = 0;
  const winnersAll = /* @__PURE__ */ new Set();
  let contestedPot = 0;
  for (const level of levels) {
    let portion = 0;
    for (const s of hand.seats) portion += Math.max(0, Math.min(s.total, level) - prev);
    const eligible = live.filter((s) => s.total >= level - EPS);
    const contested = hand.seats.filter((s) => s.total > prev + EPS).length >= 2;
    if (portion > EPS && eligible.length) {
      if (contested) contestedPot += portion;
      let best = -Infinity;
      for (const s of eligible) best = Math.max(best, showdown ? scores[s.idx] : 0);
      const winners = showdown ? eligible.filter((s) => scores[s.idx] === best) : eligible;
      for (const w of winners) {
        won[w.idx] += portion / winners.length;
        if (contested) winnersAll.add(w.idx);
      }
    }
    prev = level;
  }
  const sawFlop = hand.board.length >= 3;
  const grossWon = won.reduce((a, b) => a + b, 0);
  const rakeBB = rakeOf(Math.min(contestedPot, grossWon), sawFlop, rake);
  if (rakeBB > EPS && grossWon > EPS) {
    for (let i = 0; i < n; i++) if (won[i] > 0) won[i] -= rakeBB * (won[i] / grossWon);
  }
  const results = hand.seats.map((s) => won[s.idx] - s.total);
  return { results, winners: [...winnersAll].sort((a, b) => a - b), showdown, rakeBB };
}
function playHand(opts) {
  const n = opts.stacks.length;
  if (n < 2) throw new Error("a hand needs two players");
  const positions = positionsFor(opts.button, n);
  const seats = opts.stacks.map((stack, idx) => ({
    idx,
    name: opts.names[idx] ?? `seat${idx + 1}`,
    hero: opts.heroSeat === idx,
    stack,
    hole: [],
    folded: false,
    allIn: false,
    street: 0,
    total: 0,
    blind: 0,
    position: positions[idx],
    actedAtRaise: -1
  }));
  const hand = {
    seats,
    button: opts.button,
    dealtIn: n,
    board: [],
    street: "preflop",
    pot: 0,
    currentBet: 0,
    lastRaiseSize: 1,
    raiseNo: 0,
    preflopAggressor: null,
    streetAggressor: null,
    log: []
  };
  let next = 0;
  for (let r = 0; r < 2; r++) {
    for (let k = 1; k <= n; k++) {
      const s = seats[(opts.button + k) % n];
      s.hole.push(opts.deck[next++]);
    }
  }
  const board = opts.deck.slice(next, next + 5);
  const sb = n === 2 ? opts.button : (opts.button + 1) % n;
  const bb = n === 2 ? (opts.button + 1) % n : (opts.button + 2) % n;
  seats[sb].blind = commit(hand, seats[sb], 0.5);
  seats[bb].blind = commit(hand, seats[bb], 1);
  hand.currentBet = Math.max(seats[sb].street, seats[bb].street);
  hand.lastRaiseSize = 1;
  let streetReached = "preflop";
  const firstPreflop = n === 2 ? opts.button : (bb + 1) % n;
  let alive = bettingRound(hand, opts.actors, firstPreflop);
  const streets = [
    ["flop", 3],
    ["turn", 4],
    ["river", 5]
  ];
  for (const [street, cards] of streets) {
    if (!alive) break;
    hand.board = board.slice(0, cards);
    streetReached = street;
    newStreet(hand, street);
    if (actingSeats(hand).length >= 2) alive = bettingRound(hand, opts.actors, (opts.button + 1) % n);
  }
  const { results, winners, showdown, rakeBB } = settle(hand, opts.rake ?? MEASURED_RAKE);
  return {
    results,
    showdown,
    winners,
    rakeBB,
    streetReached,
    log: hand.log,
    potMax: hand.pot,
    committed: seats.map((s) => s.total),
    folded: seats.map((s) => s.folded),
    board: hand.board,
    hole: seats.map((s) => s.hole)
  };
}

// research/swarm-2026-12-01/strat-proto/shared/sim/hero.ts
var EPS2 = 1e-9;
function toSimAction(d, toCall) {
  switch (d.action) {
    case "FOLD":
      return { kind: toCall > EPS2 ? "FOLD" : "CHECK" };
    case "CHECK":
      return { kind: toCall > EPS2 ? "FOLD" : "CHECK" };
    case "CALL":
      return { kind: "CALL" };
    case "BET":
      return { kind: "BET", to: d.sizeBB };
    case "RAISE":
      return { kind: "RAISE", to: d.sizeBB };
    case "ALL-IN":
      return { kind: "ALL-IN" };
    default:
      return { kind: toCall > EPS2 ? "FOLD" : "CHECK" };
  }
}
function spotFor(hand, seatIdx, cfg, seed) {
  const me = hand.seats[seatIdx];
  const street = streetOf(hand.board);
  const toCall = toCallOf(hand, seatIdx);
  const villains = hand.seats.filter((s) => s.idx !== seatIdx && !s.folded);
  const villainStacks = villains.map((v) => v.stack).filter((v) => v > 0);
  const effectiveStackBB = villainStacks.length ? Math.min(me.stack, Math.max(...villainStacks)) : me.stack;
  const heroLog = hand.log.filter((l) => l.seat === seatIdx);
  const heroPreflopRaises = heroLog.filter((l) => l.street === "preflop" && (l.kind === "RAISE" || l.kind === "BET"));
  const heroRaisedPreflop = heroPreflopRaises.length > 0;
  const heroThreeBetPreflop = heroPreflopRaises.some((l) => l.currentBetBefore > 1 + EPS2);
  let heroBetStreet = null;
  for (const l of heroLog) if (l.street !== "preflop" && (l.kind === "BET" || l.kind === "RAISE")) heroBetStreet = l.street;
  const villainBetStreets = /* @__PURE__ */ new Set();
  for (const l of heroLog) if (l.street !== "preflop" && l.toCall > EPS2) villainBetStreets.add(l.street);
  if (street !== "preflop" && toCall > EPS2) villainBetStreets.add(street);
  const byBet = [...villains].sort((a, b) => b.street - a.street);
  const aggressor = toCall > EPS2 && byBet[0] && byBet[0].street > EPS2 ? byBet[0] : null;
  const focus = aggressor ?? (villains.length === 1 ? villains[0] : null);
  const villainPosition = focus?.position ?? null;
  const heroBet = me.street;
  const heroCommitted = street === "preflop" ? heroBet > 1.05 : heroBet > EPS2;
  const raisedOnHero = heroCommitted && toCall > EPS2;
  const preflopAggressorIsVillain = hand.preflopAggressor !== null && hand.preflopAggressor !== seatIdx;
  return {
    hero: me.hole,
    board: hand.board,
    potBB: hand.pot,
    toCallBB: toCall,
    heroStackBB: me.stack,
    effectiveStackBB,
    position: me.position,
    seats: hand.dealtIn,
    villains: Math.max(1, villains.length),
    villainPosition,
    villainWasAggressor: street === "preflop" ? toCall > EPS2 : preflopAggressorIsVillain,
    villainCalledPreflop: street !== "preflop" && (toCall <= EPS2 || heroRaisedPreflop),
    villainAggression: toCall > EPS2 ? raisedOnHero ? 2 : 1 : 0,
    villainBarrels: villainBetStreets.size,
    villainObserved: (() => {
      const r = focus ? cfg.reads?.get(focus.name) : null;
      if (!r) return null;
      return { hands: r.hands, vpip: r.vpip, pfr: r.pfr, threeBet: null, foldToCbet: r.foldToCbet, wtsd: null };
    })(),
    // The field still to act, as the sim's own book has measured it — the
    // same map `villainObserved` reads from, so the hero learns the table at
    // the same rate the app would. `behindRead: false` on the config is the
    // A/B switch: the old engine, for measuring this against.
    behindRead: (() => {
      if (cfg.behindRead === false || street !== "preflop" || toCall > 1.05) return null;
      const xs = hand.seats.filter((s, k) => k !== seatIdx && !s.folded && s.actedAtRaise < 0).map((s) => cfg.reads?.get(s.name)).filter((r) => !!r && r.hands >= 40 && r.vpip !== null);
      if (xs.length < 2) return null;
      return { players: xs.length, vpip: xs.reduce((a, r) => a + r.vpip, 0) / xs.length };
    })(),
    villainCalledThreeBet: street !== "preflop" && heroThreeBetPreflop && heroRaisedPreflop,
    facingPreflopRaise: street === "preflop" && (me.position === "BB" ? toCall > 0.01 : toCall > 1.05),
    facingThreeBet: street === "preflop" && raisedOnHero,
    heroWasAggressor: heroRaisedPreflop,
    heroBetPriorStreet: street === "turn" ? heroBetStreet === "flop" : street === "river" ? heroBetStreet === "turn" : false,
    committedBB: Math.max(0, me.total - me.blind),
    style: cfg.style,
    tuning: cfg.tuning,
    bluff: cfg.bluff,
    // The hero prices against the same house the simulated table actually
    // charges. Mismatching these is worse than having neither: a rake-free
    // hero at a raked table overvalues every pot it calls to win, and a raked
    // hero at a free table measures its own correctness as a loss.
    rake: cfg.rake,
    heroPriorBets: (() => {
      if (street === "preflop" || street === "flop") return void 0;
      const out = [];
      for (const st of ["flop", "turn"]) {
        if (st === street) break;
        let last = null;
        for (const l of heroLog) if (l.street === st && (l.kind === "BET" || l.kind === "RAISE")) last = l;
        if (!last) continue;
        const inc = Math.max(0, last.amount - last.toCall);
        const base = Math.max(0.01, last.pot + last.toCall);
        out.push({ boardLen: st === "flop" ? 3 : 4, betToPot: inc / base });
      }
      return out.length ? out : void 0;
    })(),
    readConfidence: 1,
    simIterations: cfg.simIterations ?? 3e3,
    seed
  };
}
function makeHeroActor(cfg, runSeed) {
  let handNo = 0;
  let decisionNo = 0;
  const trail = [];
  const actor = (hand, seatIdx) => {
    const seed = hashSeed(runSeed, handNo, decisionNo++, 1504);
    applyProfileCharts(cfg.charts ?? null);
    const spot = spotFor(hand, seatIdx, cfg, seed);
    const d = decide(spot);
    trail.push({
      hand: handNo,
      street: spot.board.length ? streetOf(spot.board) : "preflop",
      action: d.action,
      sizeBB: d.sizeBB,
      potBB: spot.potBB,
      toCallBB: spot.toCallBB,
      stackBB: spot.heroStackBB,
      equity: d.equity,
      villains: spot.villains,
      position: spot.position,
      heroWasAggressor: spot.heroWasAggressor === true,
      facingPreflopRaise: spot.facingPreflopRaise,
      facingThreeBet: spot.facingThreeBet,
      committedBB: spot.committedBB ?? 0,
      model: d.model,
      reason: d.reasons[0] ?? ""
    });
    return toSimAction(d, spot.toCallBB);
  };
  return {
    actor,
    trail,
    begin(n) {
      handNo = n;
      decisionNo = 0;
      trail.length = 0;
    }
  };
}

// research/swarm-2026-12-01/strat-proto/shared/sim/villain.ts
var EPS3 = 1e-9;
var ISO_A = 3.4206;
var ISO_B = 0.5633;
function limperCallProbability(raiseToBB) {
  if (!(raiseToBB > 0)) return 0.95;
  return 1 / (1 + Math.exp(-(ISO_A - ISO_B * raiseToBB)));
}
var RANK_FRACTION = /* @__PURE__ */ new Map();
SKLANSKY_KARLSON.forEach((cls2, i) => RANK_FRACTION.set(cls2, i / (SKLANSKY_KARLSON.length - 1)));
function preflopRank(hole) {
  return RANK_FRACTION.get(handClass(hole[0], hole[1])) ?? 1;
}
var DEFAULT_CALIBRATION = { foldScale: 0.92, callScale: 1, openSize: 3.2 };
function postflopStrength(hole, board) {
  const st = analyseStrength(hole, board);
  const cat = categoryOf(st.score);
  const strongDraw = st.flushDraw === "draw" || st.flushDraw === "nut-draw" || st.straightDraw === "open-ended";
  const weakDraw = !strongDraw && (st.straightDraw === "gutshot" || st.flushDraw === "backdoor" || st.overcards >= 2);
  const boardRanks = board.map(rankOf).sort((a, b) => b - a);
  let s;
  if (cat >= TRIPS) s = 1;
  else if (cat === TWO_PAIR) s = 0.85;
  else if (cat === PAIR) {
    const r0 = rankOf(hole[0]);
    const r1 = rankOf(hole[1]);
    if (r0 === r1) {
      s = r0 > boardRanks[0] ? 0.75 : r0 > (boardRanks[1] ?? -1) ? 0.5 : 0.35;
    } else {
      const paired = boardRanks.includes(r0) ? r0 : boardRanks.includes(r1) ? r1 : -1;
      if (paired < 0) s = 0.3;
      else if (paired === boardRanks[0]) s = Math.max(r0, r1) >= 10 ? 0.72 : 0.65;
      else if (paired === boardRanks[1]) s = 0.5;
      else s = 0.35;
    }
  } else s = strongDraw ? 0.45 : weakDraw ? 0.25 : 0.1;
  return { s, strongDraw, weakDraw };
}
function tableLooseness(dealtIn) {
  switch (Math.max(2, Math.min(9, dealtIn))) {
    case 2:
      return 2.6;
    case 3:
      return 2;
    case 4:
      return 1.55;
    case 5:
      return 1.25;
    case 6:
      return 1;
    case 7:
      return 0.95;
    case 8:
      return 0.9;
    default:
      return 0.88;
  }
}
function preflop(hand, me, base, cal, rng) {
  const loose = tableLooseness(hand.dealtIn);
  const vpip = Math.min(1, base.vpip * loose);
  const p = { ...base, vpip, pfr: Math.min(vpip, base.pfr * loose), threeBet: Math.min(0.2, base.threeBet * loose) };
  const r = preflopRank(me.hole);
  const toCall = toCallOf(hand, me.idx);
  const raises = hand.log.filter((l) => l.street === "preflop" && (l.kind === "RAISE" || l.kind === "BET")).length;
  const limpers = hand.log.filter((l) => l.street === "preflop" && l.kind === "CALL" && l.currentBetBefore <= 1 + EPS3).length;
  const callers = hand.log.filter((l) => l.street === "preflop" && l.kind === "CALL" && l.currentBetBefore > 1 + EPS3).length;
  const allInFacing = toCall >= me.stack - EPS3;
  if (allInFacing && toCall > EPS3) {
    const odds = toCall / (hand.pot + toCall);
    if (r < 0.05) return { kind: "CALL" };
    if (toCall <= 15 && r < 0.22) return { kind: "CALL" };
    if (toCall <= 40 && r < 0.12) return { kind: "CALL" };
    if (odds < 0.3 && r < 0.3) return { kind: "CALL" };
    return { kind: "FOLD" };
  }
  const behind = me.stack;
  if (behind <= 15 && raises === 0 && !(me.position === "BB" && toCall <= EPS3) && r < 0.15) return { kind: "ALL-IN" };
  if (behind <= 18 && raises === 1 && r < 0.1) return { kind: "ALL-IN" };
  if (raises === 0) {
    const inBB = me.position === "BB" && toCall <= EPS3;
    const raiseP = Math.min(p.vpip, inBB ? p.pfr * 1 : limpers > 0 ? p.pfr * 2 : p.pfr * 1.2);
    if (r < raiseP) {
      const to = cal.openSize + limpers * 1 + rng() * 1.5;
      return { kind: "RAISE", to: Math.round(to * 2) / 2 };
    }
    if (inBB) return { kind: "CHECK" };
    const limpShare = Math.min(0.6, limpers >= 2 ? p.vpip * 1.8 : limpers === 1 ? p.vpip * 1.6 : p.vpip * 1.4);
    if (r < limpShare * cal.callScale) return { kind: "CALL" };
    return { kind: "FOLD" };
  }
  if (raises === 1) {
    const openTo = hand.currentBet;
    const sizeFactor = Math.pow(3 / Math.max(3, openTo), 0.3);
    if (r < p.threeBet) {
      const to = openTo * 3 + callers * openTo;
      return { kind: "RAISE", to: Math.round(to * 2) / 2 };
    }
    const limped = me.street > EPS3 && me.street > me.blind + EPS3;
    if (limped) {
      const callP = Math.max(0.02, Math.min(0.95, limperCallProbability(openTo) * cal.callScale));
      return rng() < callP ? { kind: "CALL" } : { kind: "FOLD" };
    }
    const crowd = 1 + 0.15 * callers;
    const callShare = Math.min(0.6, p.vpip * 1.3 * sizeFactor * crowd * cal.callScale);
    if (r < callShare) return { kind: "CALL" };
    if (me.position === "BB" && toCall <= 3 && r < Math.min(0.7, p.vpip * 1.5 * crowd * cal.callScale)) return { kind: "CALL" };
    return { kind: "FOLD" };
  }
  if (raises === 2) {
    if (r < 0.03) {
      const to = hand.currentBet * 2.3;
      return to >= me.stack * 0.5 ? { kind: "ALL-IN" } : { kind: "RAISE", to: Math.round(to) };
    }
    if (r < 0.06) return { kind: "CALL" };
    if (rng() < p.foldTo3Bet) return { kind: "FOLD" };
    if (toCall <= me.stack * 0.6 && r < 0.4) return { kind: "CALL" };
    return { kind: "FOLD" };
  }
  if (r < 0.015) return { kind: "ALL-IN" };
  if (r < 0.04 && toCall <= me.stack * 0.5) return { kind: "CALL" };
  return { kind: "FOLD" };
}
function postflop(hand, me, p, cal, rng) {
  const toCall = toCallOf(hand, me.idx);
  const { s, strongDraw, weakDraw } = postflopStrength(me.hole, hand.board);
  const street = hand.street;
  const river = street === "river";
  const pot = hand.pot;
  if (toCall <= EPS3) {
    const priorAggressor = street === "flop" ? hand.preflopAggressor === me.idx : lastBettorBefore(hand, street) === me.idx;
    let bet;
    if (street === "flop" && priorAggressor) {
      bet = s >= 0.7 ? Math.max(p.cbet, 0.85) : s >= 0.45 ? Math.min(1, p.cbet + 0.15) : strongDraw ? Math.min(1, p.cbet + 0.1) : p.cbet * 0.85;
    } else if (s >= 0.85) bet = 0.8;
    else if (s >= 0.7) bet = 0.3 + p.agg * 0.5;
    else if (s >= 0.45 || strongDraw) bet = river ? p.agg * 0.2 : p.agg * 0.35;
    else bet = river ? p.agg * 0.08 : p.agg * 0.12;
    if (rng() < bet) {
      const minBet = rng() < 0.15 && pot > 3;
      const size = minBet ? 1 : Math.max(1, pot * (0.45 + rng() * 0.3));
      return { kind: "BET", to: Math.round(size * 2) / 2 };
    }
    return { kind: "CHECK" };
  }
  const odds = toCall / (pot + toCall);
  const allInFacing = toCall >= me.stack - EPS3;
  const overbet = toCall > pot - toCall;
  const streetFold = street === "flop" ? 0 : street === "turn" ? 0.2 : 0.3;
  const raiseTo = (mult) => {
    const to = hand.currentBet * mult;
    return to >= me.stack * 0.6 + me.street ? { kind: "ALL-IN" } : { kind: "RAISE", to: Math.round(to * 2) / 2 };
  };
  const bigBet = allInFacing || toCall >= me.stack * 0.5 || toCall >= (pot - toCall) * 0.9;
  if (s >= 0.85) {
    if (bigBet && river && rng() < 0.2) return { kind: "FOLD" };
    return rng() < p.agg * 0.6 ? raiseTo(3) : { kind: "CALL" };
  }
  if (s >= 0.7) {
    if (bigBet && rng() < (river ? 0.6 : 0.45)) return { kind: "FOLD" };
    return rng() < p.agg * 0.2 ? raiseTo(2.8) : { kind: "CALL" };
  }
  if (strongDraw && !river) {
    if (odds <= 0.36 || rng() < 0.4) return { kind: "CALL" };
    return { kind: "FOLD" };
  }
  let fold;
  if (s >= 0.45) fold = p.foldToCbet * 0.7 + streetFold * 0.6 + (allInFacing ? 0.25 : 0);
  else if (s >= 0.3 || weakDraw) fold = p.foldToCbet + streetFold + (allInFacing ? 0.35 : 0);
  else fold = p.foldToCbet + 0.3 + streetFold + (allInFacing ? 0.4 : 0) - (street === "flop" && odds < 0.25 ? 0.1 : 0);
  if (overbet && s < 0.7) fold += 0.15;
  fold = Math.max(0, Math.min(1, fold * cal.foldScale));
  return rng() < fold ? { kind: "FOLD" } : { kind: "CALL" };
}
function lastBettorBefore(hand, street) {
  if (street === "preflop") return null;
  const prev = street === "turn" ? "flop" : street === "river" ? "turn" : "preflop";
  let who = null;
  for (const l of hand.log) if (l.street === prev && (l.kind === "BET" || l.kind === "RAISE")) who = l.seat;
  return who;
}
function makeVillainActor(profile, rng, calibration = DEFAULT_CALIBRATION) {
  return (hand, seatIdx) => {
    const me = hand.seats[seatIdx];
    return hand.street === "preflop" ? preflop(hand, me, profile, calibration, rng) : postflop(hand, me, profile, calibration, rng);
  };
}

// research/swarm-2026-12-01/strat-proto/shared/sim/session.ts
function classify(trail) {
  if (!trail.length) return "no acted decision";
  const pf = trail.filter((d) => d.street === "preflop");
  const post = trail.filter((d) => d.street !== "preflop");
  const pfVpip = pf.some((d) => !["FOLD", "CHECK"].includes(d.action));
  const pfAggr = pf.some((d) => ["RAISE", "ALL-IN"].includes(d.action));
  const last = trail[trail.length - 1];
  if (!post.length) {
    if (!pfVpip) return "pf: fold only / BB check";
    if (last.action === "FOLD") return pfAggr ? "pf: raised then folded" : "pf: called then folded";
    return pfAggr ? "pf: raised, took it down" : "pf: called, no postflop decision";
  }
  const postAggr = post.some((d) => ["RAISE", "BET", "ALL-IN"].includes(d.action));
  const who = pfAggr ? "PFR" : "caller";
  if (!postAggr) return last.action === "FOLD" ? `${who}: postflop passive, folded` : `${who}: postflop passive, not folded`;
  return last.action === "FOLD" ? `${who}: postflop aggressed then folded` : `${who}: postflop aggressed, not folded`;
}
function stat(xs) {
  const n = xs.length;
  const net = xs.reduce((a, b) => a + b, 0);
  if (n < 2) return { n, net, bb100: n ? net * 100 : 0, ci95: Infinity };
  const mean = net / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  return { n, net, bb100: mean * 100, ci95: 1.96 * sd * 100 / Math.sqrt(n) };
}
function summarise(hands, decisions, ms) {
  const results = hands.map((h) => h.result);
  const all = stat(results);
  const mean = all.n ? all.net / all.n : 0;
  const sd = all.n > 1 ? Math.sqrt(results.reduce((a, b) => a + (b - mean) ** 2, 0) / (all.n - 1)) : 0;
  const vpip = hands.filter((h) => h.trail.some((d) => d.street === "preflop" && !["FOLD", "CHECK"].includes(d.action))).length;
  const pfr = hands.filter((h) => h.trail.some((d) => d.street === "preflop" && ["RAISE", "ALL-IN"].includes(d.action))).length;
  const mix = {};
  let postN = 0;
  for (const h of hands) for (const d of h.trail) if (d.street !== "preflop") {
    postN++;
    mix[d.action] = (mix[d.action] ?? 0) + 1;
  }
  const stackoff = (h) => h.startStack > 1 && h.committed / h.startStack >= 0.4 && h.committed >= 10;
  const so = hands.filter(stackoff);
  const classes = {};
  const byClass = /* @__PURE__ */ new Map();
  for (const h of hands) {
    if (stackoff(h)) continue;
    const k = classify(h.trail);
    const a = byClass.get(k) ?? [];
    a.push(h.result);
    byClass.set(k, a);
  }
  for (const [k, xs] of byClass) classes[k] = stat(xs);
  const giveUp = hands.filter((h) => h.trail.some((d) => d.street !== "preflop") && !h.trail.some((d) => d.street !== "preflop" && ["BET", "RAISE", "CALL", "ALL-IN"].includes(d.action)));
  const villainsDealt = hands.reduce((a, h) => a + h.villainsDealt, 0);
  const foldToHeroBet = {};
  for (const h of hands) for (const b of h.heroBets) {
    const g = foldToHeroBet[b.street] ??= { n: 0, folded: 0 };
    g.n++;
    if (b.folded) g.folded++;
  }
  const flops = hands.map((h) => h.trail.find((d) => d.street === "flop")).filter((d) => !!d);
  const meanVillainsOnFlop = flops.length ? flops.reduce((a, d) => a + d.villains, 0) / flops.length : 0;
  const huFlopShare = flops.length ? flops.filter((d) => d.villains === 1).length / flops.length : 0;
  return {
    meanVillainsOnFlop,
    huFlopShare,
    hands: all.n,
    netBB: all.net,
    bb100: all.bb100,
    sd,
    ci95: all.ci95,
    vpip: all.n ? vpip / all.n : 0,
    pfr: all.n ? pfr / all.n : 0,
    showdownRate: all.n ? hands.filter((h) => h.showdown).length / all.n : 0,
    postflopMix: mix,
    postflopDecisions: postN,
    classes,
    stackoffs: { ...stat(so.map((h) => h.result)), won: so.filter((h) => h.result > 0).length },
    nonStackoff: stat(hands.filter((h) => !stackoff(h)).map((h) => h.result)),
    giveUp: stat(giveUp.map((h) => h.result)),
    villainVpip: villainsDealt ? hands.reduce((a, h) => a + h.villainVpip, 0) / villainsDealt : 0,
    villainPfr: villainsDealt ? hands.reduce((a, h) => a + h.villainPfr, 0) / villainsDealt : 0,
    foldToHeroBet,
    decisions,
    ms
  };
}
function heroBetsFrom(log, heroSeat, trail) {
  const out = [];
  for (let i = 0; i < log.length; i++) {
    const l = log[i];
    if (l.seat !== heroSeat || l.street === "preflop" || l.street === "river" || l.kind !== "BET" && l.kind !== "RAISE") continue;
    const d = trail.find((t) => t.street === l.street && (t.action === "BET" || t.action === "RAISE"));
    if (!d || d.villains !== 1) continue;
    let folded = false;
    for (let j = i + 1; j < log.length; j++) {
      if (log[j].street !== l.street) break;
      if (log[j].seat !== heroSeat) {
        folded = log[j].kind === "FOLD";
        break;
      }
    }
    out.push({ street: l.street, folded });
  }
  return out;
}
function setupDeal(cfg, i, table, n) {
  const deck = shuffle(fullDeck(), makeRng2(hashSeed(cfg.seed, i, 1)));
  const stackRng = makeRng2(hashSeed(cfg.seed, i, 3));
  const stacks = [cfg.buyInBB];
  for (let k = 1; k < n; k++) stacks.push(cfg.villainStacks === "match" ? cfg.buyInBB : Math.round(sampleStackBB(cfg.stake, stackRng) * 2) / 2);
  return { deck, profiles: table.slice(0, n - 1), stacks, villainSeed: hashSeed(cfg.seed, i, 4) };
}
function playOne(cfg, i, deal, hero) {
  const n = deal.stacks.length;
  const cal = cfg.calibration ?? DEFAULT_CALIBRATION;
  const vrng = makeRng2(deal.villainSeed);
  const actors = [hero.actor];
  for (let k = 1; k < n; k++) actors.push(makeVillainActor(deal.profiles[k - 1], vrng, cal));
  hero.begin(i);
  const out = playHand({
    stacks: [...deal.stacks],
    names: ["hero", ...deal.profiles.map((p) => p.name)],
    button: i % n,
    deck: [...deal.deck],
    actors,
    heroSeat: 0,
    rake: cfg.rake
  });
  let villainVpip = 0;
  let villainPfr = 0;
  const seen = /* @__PURE__ */ new Set();
  const raised = /* @__PURE__ */ new Set();
  for (const l of out.log) {
    if (l.street !== "preflop" || l.seat === 0) continue;
    if (l.kind === "CALL" && l.amount > 0 || l.kind === "RAISE" || l.kind === "BET") seen.add(l.seat);
    if (l.kind === "RAISE" || l.kind === "BET") raised.add(l.seat);
  }
  villainVpip = seen.size;
  villainPfr = raised.size;
  const trail = [...hero.trail];
  return {
    hand: i,
    result: out.results[0],
    startStack: deal.stacks[0],
    committed: out.committed[0],
    // Hero's showdown, not the table's: a hand hero folded out of does not count.
    showdown: out.showdown && !out.folded[0],
    streetReached: out.streetReached,
    potMax: out.potMax,
    villainsDealt: n - 1,
    trail,
    villainVpip,
    villainPfr,
    heroBets: heroBetsFrom(out.log, 0, trail)
  };
}
var Simulation = class {
  constructor(cfg) {
    __publicField(this, "cfg");
    __publicField(this, "fixedSeats");
    __publicField(this, "churn");
    /**
     * What hero has seen of each seat so far, keyed by name and accumulated as
     * the session runs — so a read only exists once enough hands have gone by,
     * and a churned-in replacement starts from nothing exactly as it would at a
     * real table. The frequencies are villain's true ones; see `HeroConfig.reads`
     * for why that is optimistic and by how much.
     */
    __publicField(this, "reads", /* @__PURE__ */ new Map());
    __publicField(this, "tableRng");
    __publicField(this, "seatRng");
    __publicField(this, "table");
    __publicField(this, "heroA");
    __publicField(this, "heroB");
    __publicField(this, "hands", []);
    __publicField(this, "handsB", []);
    __publicField(this, "decisions", 0);
    __publicField(this, "i", 0);
    __publicField(this, "started", Date.now());
    __publicField(this, "ms", 0);
    this.cfg = cfg;
    this.fixedSeats = typeof cfg.seats === "number" ? Math.max(2, Math.min(9, cfg.seats)) : null;
    this.churn = Math.max(1, cfg.tableChurn ?? 40);
    this.tableRng = makeRng2(hashSeed(cfg.seed, 0, 2));
    this.seatRng = makeRng2(hashSeed(cfg.seed, 0, 5));
    this.table = samplePopulation(cfg.stake, 8, this.tableRng, cfg.poolFilter);
    const rake = cfg.rake ?? MEASURED_RAKE;
    this.heroA = makeHeroActor({ rake, reads: this.reads, ...cfg.hero }, hashSeed(cfg.seed, 11));
    this.heroB = cfg.heroB ? makeHeroActor({ rake, reads: this.reads, ...cfg.heroB }, hashSeed(cfg.seed, 11)) : null;
  }
  get done() {
    return this.i;
  }
  get total() {
    return this.cfg.hands;
  }
  /** Play up to `count` more hands. Returns true when the run is complete. */
  step(count) {
    const cfg = this.cfg;
    const end = Math.min(cfg.hands, this.i + Math.max(1, count));
    for (; this.i < end; this.i++) {
      const i = this.i;
      if (i > 0 && i % this.churn === 0) {
        const seat = Math.floor(this.tableRng() * this.table.length);
        this.reads.delete(this.table[seat].name);
        this.table = this.table.map((p, k) => k === seat ? samplePopulation(cfg.stake, 1, this.tableRng, cfg.poolFilter)[0] : p);
      }
      const n = this.fixedSeats ?? sampleSeats(this.seatRng);
      const deal = setupDeal(cfg, i, this.table, n);
      for (const p of deal.profiles) {
        const prev = this.reads.get(p.name);
        this.reads.set(p.name, {
          hands: (prev?.hands ?? 0) + 1,
          vpip: p.vpip,
          pfr: p.pfr,
          foldToCbet: p.foldToCbet
        });
      }
      const a = playOne(cfg, i, deal, this.heroA);
      this.decisions += a.trail.length;
      this.hands.push(a);
      if (this.heroB) {
        const b = playOne(cfg, i, deal, this.heroB);
        this.decisions += b.trail.length;
        this.handsB.push(b);
      }
    }
    this.ms = Date.now() - this.started;
    return this.i >= cfg.hands;
  }
  /** Statistics over the hands played so far. */
  result() {
    const cfg = this.cfg;
    const hands = this.hands;
    const result = { config: cfg, hands, stats: summarise(hands, this.decisions, this.ms), poolSize: poolSize(cfg.stake) };
    if (this.heroB) {
      const handsB = this.handsB;
      result.handsB = handsB;
      result.statsB = summarise(handsB, this.decisions, this.ms);
      const diffs = hands.map((h, i) => handsB[i].result - h.result);
      const s = stat(diffs);
      result.duplicate = {
        n: diffs.length,
        diffBB100: s.bb100,
        diffCI95: s.ci95,
        aWins: diffs.filter((d) => d < -1e-9).length,
        bWins: diffs.filter((d) => d > 1e-9).length,
        ties: diffs.filter((d) => Math.abs(d) <= 1e-9).length
      };
    }
    return result;
  }
};
function simulate(cfg) {
  const run = new Simulation(cfg);
  const every = Math.max(1, cfg.progressEvery ?? 50);
  while (!run.step(every)) cfg.onProgress?.(run.done, run.total);
  cfg.onProgress?.(run.done, run.total);
  return run.result();
}
function bankroll(cfg) {
  const rng = makeRng2(hashSeed(cfg.seed, 180));
  const R = cfg.results;
  if (!R.length) throw new Error("no results to bootstrap from");
  const finals = [];
  const drawdowns = [];
  let ruined = 0;
  let totalHands = 0;
  let totalNet = 0;
  let totalSessions = 0;
  for (let p = 0; p < cfg.paths; p++) {
    let bank = cfg.bankrollBB;
    let peak = bank;
    let maxDd = 0;
    let dead = false;
    for (let s = 0; s < cfg.sessions; s++) {
      if (bank < cfg.buyInBB) {
        dead = true;
        break;
      }
      let net = 0;
      let played = 0;
      for (let h = 0; h < cfg.handsPerSession; h++) {
        net += R[Math.floor(rng() * R.length)];
        played++;
        if (cfg.stopLossBB > 0 && net <= -cfg.stopLossBB) break;
        if (cfg.stopWinBB > 0 && net >= cfg.stopWinBB) break;
        if (net <= -cfg.buyInBB) break;
      }
      net = Math.max(net, -cfg.buyInBB);
      bank += net;
      totalHands += played;
      totalNet += net;
      totalSessions++;
      peak = Math.max(peak, bank);
      maxDd = Math.max(maxDd, peak - bank);
    }
    if (dead) ruined++;
    finals.push(bank);
    drawdowns.push(maxDd);
  }
  finals.sort((a, b) => a - b);
  drawdowns.sort((a, b) => a - b);
  const q = (xs, p) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  return {
    paths: cfg.paths,
    meanFinal: finals.reduce((a, b) => a + b, 0) / finals.length,
    p5: q(finals, 0.05),
    p50: q(finals, 0.5),
    p95: q(finals, 0.95),
    ruin: ruined / cfg.paths,
    meanMaxDrawdown: drawdowns.reduce((a, b) => a + b, 0) / drawdowns.length,
    p95MaxDrawdown: q(drawdowns, 0.95),
    bb100: totalHands ? totalNet / totalHands * 100 : 0,
    meanSessionHands: totalSessions ? totalHands / totalSessions : 0,
    meanSessionNet: totalSessions ? totalNet / totalSessions : 0
  };
}
export {
  BUILT_IN_PROFILES,
  DEFAULT_CALIBRATION,
  DEFAULT_ISO_BASE,
  DEFAULT_SETTINGS,
  ISO_A,
  ISO_B,
  MEASURED_RAKE,
  NO_RAKE,
  RECOMMENDED_PROFILE_ID,
  STAKES,
  Simulation,
  actingSeats,
  bankroll,
  classify,
  customVillain,
  filteredProfiles,
  hashSeed,
  hashableTuning,
  limperCallProbability,
  liveSeats,
  makeHeroActor,
  makeRng2 as makeRng,
  makeVillainActor,
  needsOpponentReads,
  pick,
  playHand,
  poolSize,
  positionsFor,
  postflopStrength,
  preflopRank,
  profileNeedingReads,
  profileNotes,
  rakeOf,
  requiredEquityScale,
  samplePopulation,
  sampleSeats,
  sampleStackBB,
  shuffle,
  simulate,
  spotFor,
  stakeMeans,
  summarise,
  tableLooseness,
  toCallOf,
  tuningForStyle
};
