// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/cards.ts
var RANKS = "23456789TJQKA";
var SUITS = "cdhs";
var SUIT_GLYPHS = ["\u2663", "\u2666", "\u2665", "\u2660"];
var CLUBS = 0;
var DIAMONDS = 1;
var HEARTS = 2;
var SPADES = 3;
function makeCard(rank, suit) {
  return rank * 4 + suit;
}
function rankOf(card) {
  return card >> 2;
}
function suitOf(card) {
  return card & 3;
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
function formatCard(card) {
  if (card < 0 || card > 51) return "??";
  return `${RANKS[rankOf(card)]}${SUITS[suitOf(card)]}`;
}
function prettyCard(card) {
  if (card < 0 || card > 51) return "??";
  return `${RANKS[rankOf(card)]}${SUIT_GLYPHS[suitOf(card)]}`;
}
function formatCards(cards) {
  return cards.map(formatCard).join(" ");
}
function prettyCards(cards) {
  return cards.map(prettyCard).join(" ");
}
function isValidCardSet(cards) {
  const seen = /* @__PURE__ */ new Set();
  for (const c of cards) {
    if (!Number.isInteger(c) || c < 0 || c > 51) return false;
    if (seen.has(c)) return false;
    seen.add(c);
  }
  return true;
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
function deckWithout(dead) {
  const blocked = new Uint8Array(52);
  for (const c of dead) if (c >= 0 && c < 52) blocked[c] = 1;
  const out = [];
  for (let i = 0; i < 52; i++) if (!blocked[i]) out.push(i);
  return out;
}

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/evaluator.ts
var HIGH_CARD = 0;
var PAIR = 1;
var TWO_PAIR = 2;
var TRIPS = 3;
var STRAIGHT = 4;
var FLUSH = 5;
var FULL_HOUSE = 6;
var QUADS = 7;
var STRAIGHT_FLUSH = 8;
var CATEGORY_NAMES = [
  "High card",
  "Pair",
  "Two pair",
  "Three of a kind",
  "Straight",
  "Flush",
  "Full house",
  "Four of a kind",
  "Straight flush"
];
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
function categoryName(score) {
  return CATEGORY_NAMES[categoryOf(score)] ?? "Unknown";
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
function evaluateCards(cards) {
  return evaluate(cards, cards.length);
}

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/ranges.ts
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
function rangeGrid(range) {
  const grid = [];
  for (let r = 0; r < 13; r++) {
    const row = [];
    for (let c = 0; c < 13; c++) {
      const hi = 12 - Math.min(r, c);
      const lo = 12 - Math.max(r, c);
      const suited = c > r;
      const name = cls(hi, lo, suited);
      row.push({ cls: name, weight: range.weights.get(name) ?? 0 });
    }
    grid.push(row);
  }
  return grid;
}

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/handOrder.ts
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

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/equity.ts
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

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/charts.ts
var POSITION_LABELS = {
  UTG: "Under the gun",
  UTG1: "UTG+1",
  UTG2: "UTG+2",
  LJ: "Lojack",
  HJ: "Hijack",
  CO: "Cutoff",
  BTN: "Button",
  SB: "Small blind",
  BB: "Big blind"
};
function assignPositions(ring, dealtRing, dealerRingIdx) {
  const positions = /* @__PURE__ */ new Map();
  const n = dealtRing.length;
  if (dealerRingIdx < 0 || dealerRingIdx >= ring.length || n < 2) return { positions, deadButton: false };
  let start = dealtRing.indexOf(ring[dealerRingIdx]);
  let deadButton = false;
  if (start < 0) {
    deadButton = true;
    for (let back = 1; back <= ring.length && start < 0; back++) {
      start = dealtRing.indexOf(ring[(dealerRingIdx - back + ring.length) % ring.length]);
    }
  }
  if (start < 0) return { positions, deadButton };
  const order = seatOrder(n);
  for (let k = 0; k < n; k++) {
    const seatIdx = dealtRing[(start + k) % n];
    positions.set(seatIdx, n === 2 ? k === 0 ? "BTN" : "BB" : order[((n - 3 + k) % n + n) % n]);
  }
  return { positions, deadButton };
}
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
var packVersion = "";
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
function applyStrategyPack(pack2) {
  const incoming = pack2?.charts;
  if (!incoming || typeof incoming !== "object") {
    packCharts = null;
    packVersion = "";
    rfiCache.clear();
    return 0;
  }
  const accepted = {};
  for (const [key, value] of Object.entries(incoming)) {
    if (typeof key !== "string" || typeof value !== "string" || value.length > 2e3) continue;
    try {
      if (parseRange(value).weights.size > 0) accepted[key] = value;
    } catch {
    }
  }
  packCharts = Object.keys(accepted).length > 0 ? accepted : null;
  packVersion = packCharts ? String(pack2?.version ?? "unversioned") : "";
  rfiCache.clear();
  return Object.keys(accepted).length;
}
function strategyPackVersion() {
  return packVersion;
}
function shippedCharts() {
  const out = {
    "rfi:SB": SB_RFI,
    "vsr:IP:3b-value": THREE_BET_VALUE_IP,
    "vsr:IP:3b-bluff": THREE_BET_BLUFF_IP,
    "vsr:IP:call": CALL_IP,
    "vsr:IP+1:call": CALL_IP_ONE_BEHIND,
    "vsr:IP+2:call": CALL_IP_MANY_BEHIND,
    "vsr:OOP:3b-value": THREE_BET_VALUE_OOP,
    "vsr:OOP:3b-bluff": THREE_BET_BLUFF_OOP,
    "vsr:OOP:call": CALL_OOP,
    "vsr:OOP+1:call": CALL_IP_ONE_BEHIND,
    "vsr:OOP+2:call": CALL_IP_MANY_BEHIND,
    "vsr:BB:3b-value": THREE_BET_VALUE_BB,
    "vsr:BB:3b-bluff": THREE_BET_BLUFF_BB,
    "vsr:BB:call": CALL_BB,
    "vsr:SB:3b-value": THREE_BET_VALUE_SB,
    "vsr:SB:3b-bluff": THREE_BET_BLUFF_SB,
    "vsr:SB:call": CALL_SB,
    "vs3b:4b": VS3B_FOUR_BET,
    "vs3b:call": VS3B_CALL
  };
  RFI_NOTATION.forEach((r, i) => {
    out[`rfi:${i}`] = r;
  });
  return out;
}
function chartFingerprint() {
  const shipped = {
    "rfi:SB": SB_RFI,
    "vsr:IP:3b-value": THREE_BET_VALUE_IP,
    "vsr:IP:3b-bluff": THREE_BET_BLUFF_IP,
    "vsr:IP:call": CALL_IP,
    "vsr:IP+1:call": CALL_IP_ONE_BEHIND,
    "vsr:IP+2:call": CALL_IP_MANY_BEHIND,
    "vsr:OOP:3b-value": THREE_BET_VALUE_OOP,
    "vsr:OOP:3b-bluff": THREE_BET_BLUFF_OOP,
    "vsr:OOP:call": CALL_OOP,
    // Served by the pack and consulted below, so they belong in the
    // fingerprint: without them a pack could change the out-of-position
    // flatting ranges — the cold-call spots that cost this project more than
    // any other — and every session would go on reporting the same hash.
    "vsr:OOP+1:call": CALL_IP_ONE_BEHIND,
    "vsr:OOP+2:call": CALL_IP_MANY_BEHIND,
    "vsr:BB:3b-value": THREE_BET_VALUE_BB,
    "vsr:BB:3b-bluff": THREE_BET_BLUFF_BB,
    "vsr:BB:call": CALL_BB,
    "vsr:SB:3b-value": THREE_BET_VALUE_SB,
    "vsr:SB:3b-bluff": THREE_BET_BLUFF_SB,
    "vsr:SB:call": CALL_SB,
    "vs3b:4b": VS3B_FOUR_BET,
    "vs3b:call": VS3B_CALL
  };
  RFI_NOTATION.forEach((r, i) => {
    shipped[`rfi:${i}`] = r;
  });
  const parts = [];
  for (const key of Object.keys(shipped).sort()) parts.push(`${key}=${deWatermark(notation(key, shipped[key]))}`);
  return parts.join("\n");
}
function deWatermark(notation2) {
  return notation2.replace(/:(\d*\.\d+)/g, (_, frac) => `:${Number.parseFloat(frac).toFixed(2)}`);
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

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/odds.ts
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
function minDefenceFrequency(betToPot) {
  if (betToPot <= 0) return 1;
  return 1 / (1 + betToPot);
}
function bluffBreakEven(betToPot) {
  if (betToPot <= 0) return 0;
  return betToPot / (1 + betToPot);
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
function outsToEquity(outs, streetsToCome) {
  if (outs <= 0) return 0;
  const pct = streetsToCome >= 2 ? outs * 4 - Math.max(0, outs - 8) : outs * 2;
  return Math.max(0, Math.min(1, pct / 100));
}
function impliedOddsNeeded(equity, pot, toCall) {
  const ev = evCall(equity, pot, toCall);
  if (ev >= 0) return 0;
  if (equity <= 0) return Infinity;
  return -ev / equity;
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

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/rake.ts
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

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/strength.ts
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
function hasStraight(mask) {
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
      if (hasStraight(rankMask | 1 << r)) straightCompleters++;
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

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/texture.ts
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

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/response.ts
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
  let expanded = expandRange(villain, dead);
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
function hasStraight2(mask) {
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
    if (hasStraight2(mask | 1 << r)) completers++;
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
  let expanded = expandRange(villain, dead);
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

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/bluff.ts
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
function describeBluff(s) {
  if (!s.enabled) return "Off \u2014 the engine bets when the maths says to and not otherwise.";
  const l = Math.max(BLUFF_MIN_LEVEL, Math.min(BLUFF_MAX_LEVEL, Math.round(s.level)));
  if (l <= 2) return "Barely \u2014 close spots that were checked will now be bet. The refusals are untouched.";
  if (l <= 4) return "Loose \u2014 noticeably more stabs heads-up, where the pool folds 48.5% and a half-pot bet needs 33%.";
  if (l <= 6) return "Aggressive \u2014 the multiway refusal starts to give. Two players both have to fold, and they do not.";
  if (l <= 8) return "Reckless \u2014 betting air into crowds and into boards that belong to the raiser.";
  return "Degenerate \u2014 almost every close spot is a bet and almost nothing is refused. This is not a winning setting.";
}

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/decision.ts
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
      const base = limpers > 0 ? tuningOf(spot).isoBase : 2.5;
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
  if (action === "CALL" && spot.position === "BB" && facingRaise && !spot.facingThreeBet && !reJamDepth && toCall > 2.5 && toCall <= 4.5 && eq.equity * 0.8 < required - 0.02) {
    action = "FOLD";
    sizeBB = 0;
    reasons.push(
      `A raise to ${(toCall + inFront).toFixed(1)}bb is big enough that ${strength.label} does not hold its price out of the big blind \u2014 ${(eq.equity * 100).toFixed(1)}% equity realises to about ${(eq.equity * 80).toFixed(0)}% from out of position, against a ${(required * 100).toFixed(0)}% price. Folding.`
    );
    alternatives.push({ action: "CALL", sizeBB: toCall, ev: 0, note: "the chart line, which cannot see the raise size" });
  }
  if (action === "FOLD" && spot.position === "BB" && facingRaise && !spot.facingThreeBet && !reJamDepth && required <= 0.3 && eq.equity * 0.8 >= required + 0.02) {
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
  const bettingExpansion = bettingInput ? bettingRange(bettingInput) : null;
  const expansions = bettingExpansion ? Array.from({ length: villains }, (_, i) => i === 0 ? bettingExpansion : null) : void 0;
  const eqResult = handEquity(spot.hero, spot.board, villains, {
    iterations: spot.simIterations ?? 15e3,
    seed: spot.seed,
    // The read belongs to the player it is about, exactly as the betting
    // expansion above belongs to the player who bet. See `readRanges`.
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
      hero: spot.hero,
      board: spot.board,
      betToPot: ratio,
      villains,
      observedFold: exploitReadHere && exploitReadHere.foldToCbet != null ? { foldToCbet: exploitReadHere.foldToCbet, hands: spot.villainObserved?.hands ?? 0, weight: exploitReadHere.weight } : null
    });
    const raw = equityWhenCalled(model);
    const eqCalled = realiseEquity(raw, aheadOfCallersFactor(raw, calledRealisation));
    return {
      total,
      ev: evBet(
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
      const impliedRescue = strongDraw && streetsToCome >= 1 && spr2 >= 2.5 && betToPot <= 1.2 && evC > -Math.min(toCall * 0.35, 2);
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
function summarise(d) {
  const size = d.sizeBB > 0 && d.action !== "CALL" ? ` ${d.sizeBB}bb` : "";
  return `${d.action}${size} \xB7 ${(d.equity * 100).toFixed(0)}% eq`;
}
function describeSpot(spot) {
  const street = streetOf(spot.board);
  const board = spot.board.length ? ` \xB7 ${prettyCards(spot.board)}` : "";
  return `${street[0].toUpperCase()}${street.slice(1)}${board} \xB7 pot ${spot.potBB.toFixed(1)}bb`;
}

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/sizing.ts
var STAKE_PREFLOP_PRESETS = [
  { label: "2BB", bb: 2 },
  { label: "2.5BB", bb: 2.5 },
  { label: "3BB", bb: 3 },
  { label: "Max", allIn: true }
];
var STAKE_POSTFLOP_PRESETS = [
  { label: "33%", potFraction: 0.33 },
  { label: "50%", potFraction: 0.5 },
  { label: "75%", potFraction: 0.75 },
  { label: "Pot", potFraction: 1 }
];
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
function presetTargetBB(p, potBB, toCallBB = 0) {
  if (typeof p.bb === "number") return p.bb;
  if (typeof p.potFraction === "number" && potBB > 0) {
    return toCallBB > 0 ? toCallBB + p.potFraction * (potBB + toCallBB) : potBB * p.potFraction;
  }
  return null;
}
var DEFAULT_PRESET_DRIFT = 0.2;
function describeSizing(action, sizeBB, potBB, street, effectiveStackBB, presets, toCallBB = 0, maxDrift = DEFAULT_PRESET_DRIFT) {
  const list = presets ?? (street === "preflop" ? STAKE_PREFLOP_PRESETS : STAKE_POSTFLOP_PRESETS);
  const exactBB = Number(sizeBB.toFixed(2));
  if (action === "FOLD") return { instruction: "Click Fold.", preset: null, drift: 0, exactBB: 0 };
  if (action === "CHECK") return { instruction: "Click Check.", preset: null, drift: 0, exactBB: 0 };
  if (action === "CALL") return { instruction: `Click Call (${exactBB}bb).`, preset: null, drift: 0, exactBB };
  if (action === "ALL-IN" || effectiveStackBB > 0 && sizeBB >= effectiveStackBB * 0.98) {
    const maxPreset = list.find((p) => p.allIn);
    return {
      instruction: maxPreset ? `Click ${maxPreset.label}, then Raise \u2014 this is for stacks.` : `Drag the amount slider to maximum (${exactBB}bb), then Raise \u2014 this is for stacks.`,
      preset: maxPreset?.label ?? null,
      drift: 0,
      exactBB
    };
  }
  let best = null;
  let bestDrift = Infinity;
  for (const p of list) {
    const target = presetTargetBB(p, potBB, toCallBB);
    if (target === null || target <= 0) continue;
    const drift = Math.abs(target - sizeBB) / sizeBB;
    if (drift < bestDrift) {
      bestDrift = drift;
      best = p;
    }
  }
  const verb = action === "BET" ? "Bet" : "Raise";
  if (best && bestDrift <= Math.max(maxDrift, 5e-3)) {
    return {
      instruction: `Click ${best.label}, then ${verb}.`,
      preset: best.label,
      drift: Number(bestDrift.toFixed(3)),
      exactBB
    };
  }
  return {
    instruction: `Type ${exactBB} in the amount box, then ${verb}. No preset is close enough.`,
    preset: null,
    drift: best ? Number(bestDrift.toFixed(3)) : 1,
    exactBB
  };
}

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/humanize.ts
function makeRng2(seed) {
  let a = seed >>> 0 || 2654435769;
  return function next() {
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function gauss(rng) {
  let u = 0;
  while (u === 0) u = rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function uniform(rng, lo, hi) {
  return hi <= lo ? lo : lo + rng() * (hi - lo);
}
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
function clamp012(v) {
  return Number.isFinite(v) ? clamp(v, 0, 1) : 0;
}
function jitterAround(value, pct, rng, lo, hi) {
  if (!(pct > 0)) return clamp(value, lo, hi);
  const factor = 1 + (rng() * 2 - 1) * pct;
  return clamp(value * factor, lo, hi);
}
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
var ACTION_THINK_FACTOR = {
  FOLD: 0.55,
  CHECK: 0.7,
  CALL: 1,
  BET: 1.25,
  RAISE: 1.45,
  "ALL-IN": 1.75
};
var STREET_THINK_FACTOR = {
  preflop: 0.75,
  flop: 1,
  turn: 1.15,
  river: 1.35
};
function snapBias(action) {
  if (action === "FOLD" || action === "CHECK") return 1.7;
  if (action === "CALL") return 0.9;
  return 0.35;
}
function marginalityOf(input) {
  const conf = clamp012(input.confidence);
  const gap = Math.abs(clamp012(input.equity) - clamp012(input.requiredEquity));
  const closeness = clamp012(1 - gap / 0.15);
  return clamp012(0.6 * closeness + 0.4 * (1 - conf));
}
function potPressureOf(potBB, effectiveStackBB) {
  if (!(potBB > 0)) return 0;
  if (!(effectiveStackBB > 0)) return 1;
  return clamp012(potBB / effectiveStackBB);
}
function thinkTime(input, h, rng) {
  const marginality = marginalityOf(input);
  if (!h.enabled) {
    return { ms: Math.max(0, h.baseThinkMs), kind: "normal", marginality };
  }
  const lo = Math.max(0, h.minThinkMs);
  const hi = Math.max(lo, h.maxThinkMs);
  if (rng() < clamp012(h.snapChance) * snapBias(input.action)) {
    return { ms: Math.round(clamp(uniform(rng, lo, lo + 260), lo, hi)), kind: "snap", marginality };
  }
  const action = ACTION_THINK_FACTOR[input.action] ?? 1;
  const street = STREET_THINK_FACTOR[input.street] ?? 1;
  const difficulty = 1 + Math.max(0, h.marginalityWeight) * marginality;
  const pressure = 1 + Math.max(0, h.potWeight) * potPressureOf(input.potBB, input.effectiveStackBB);
  const horizon = Math.max(1, h.fatigueHorizonMin);
  const fatigue = 1 + Math.max(0, h.fatiguePct) * clamp012(Math.max(0, input.elapsedMin) / horizon);
  const warmup = h.warmupHands > 0 && input.handsPlayed < h.warmupHands ? 1 + Math.max(0, h.warmupPct) * (1 - Math.max(0, input.handsPlayed) / h.warmupHands) : 1;
  const tilt = input.tiltHandsLeft > 0 ? Math.max(0.1, 1 + h.tiltPct) : 1;
  let ms = Math.max(0, h.baseThinkMs) * action * street * difficulty * pressure * fatigue * warmup * tilt;
  if (h.thinkSpread > 0) ms *= Math.exp(h.thinkSpread * gauss(rng) - h.thinkSpread * h.thinkSpread / 2);
  if (rng() < clamp012(h.tankChance)) {
    const extra = uniform(rng, Math.max(0, h.tankMinMs), Math.max(h.tankMinMs, h.tankMaxMs));
    return { ms: Math.round(clamp(ms + extra, lo, hi)), kind: "tank", marginality };
  }
  return { ms: Math.round(clamp(ms, lo, hi)), kind: "normal", marginality };
}
function pollDelay(baseMs, h, rng) {
  const base = Math.max(400, baseMs);
  if (!h.enabled) return base;
  return Math.round(jitterAround(base, clamp012(h.pollJitterPct), rng, 400, 3e4));
}
function jitterSizeBB(sizeBB, h, rng, bounds) {
  if (!h.enabled || !(h.sizeJitterPct > 0) || !(sizeBB > 0)) return sizeBB;
  const pct = clamp012(h.sizeJitterPct);
  let lo = sizeBB * (1 - pct);
  let hi = sizeBB * (1 + pct);
  if (bounds.minBB > 0) lo = Math.max(lo, Math.min(bounds.minBB, sizeBB));
  if (bounds.maxBB > 0) hi = Math.min(hi, Math.max(bounds.maxBB, sizeBB));
  return Number(clamp(sizeBB * (1 + (rng() * 2 - 1) * pct), Math.max(0.01, lo), hi).toFixed(2));
}
function shouldDodgePreset(action, h, rng) {
  if (!h.enabled || !(h.presetDodgeChance > 0)) return false;
  if (action === "ALL-IN" || action === "FOLD" || action === "CHECK" || action === "CALL") return false;
  return rng() < clamp012(h.presetDodgeChance);
}
function nextBreakAfter(h, rng) {
  if (!h.enabled || !(h.breakEveryHands > 0)) return Infinity;
  const jitter = Math.max(0, h.breakHandsJitter);
  return Math.max(1, Math.round(h.breakEveryHands + uniform(rng, -jitter, jitter)));
}
function breakDurationMs(h, rng) {
  const lo = Math.max(0, h.breakMinMs);
  const hi = Math.max(lo, h.breakMaxMs);
  return Math.round(uniform(rng, lo, hi));
}
function shapeLimit(value, h, rng) {
  if (!h.enabled || !(value > 0) || !(h.sessionShapePct > 0)) return value;
  return Math.max(1, Math.round(value * (1 - rng() * clamp012(h.sessionShapePct))));
}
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
var AGGRESSION_RANK = {
  FOLD: 0,
  CHECK: 1,
  CALL: 2,
  BET: 3,
  RAISE: 4,
  "ALL-IN": 5
};
function mixFrequency(input, alt, m) {
  if (input.street === "preflop") return clamp012(1 - clamp012(input.chartWeight));
  if (!(m.maxCostBB > 0)) return 0;
  const cost = Math.max(0, input.ev - alt.ev);
  return clamp012(1 - cost / m.maxCostBB);
}
function pickMixed(input, m, rng) {
  const keep = (note) => ({ action: input.action, sizeBB: input.sizeBB, mixed: false, note });
  if (!m.enabled) return keep("mixing off");
  if (m.maxPotBB > 0 && input.potBB > m.maxPotBB) return keep(`pot ${input.potBB.toFixed(1)}bb is past the mixing limit`);
  if (!input.alternatives.length) return keep("no alternative offered");
  const rank = AGGRESSION_RANK[input.action] ?? 0;
  const eligible = input.alternatives.filter((a) => {
    if (a.action === input.action) return false;
    if (!m.allowFold && a.action === "FOLD" && input.action !== "FOLD") return false;
    if (!m.allowAggression && (AGGRESSION_RANK[a.action] ?? 0) > rank) return false;
    if (input.street !== "preflop" && input.ev - a.ev > m.maxCostBB) return false;
    return true;
  });
  if (!eligible.length) return keep("no alternative passed the guards");
  const alt = eligible[Math.floor(rng() * eligible.length)];
  const freq = Math.min(clamp012(m.maxFrequency), mixFrequency(input, alt, m));
  if (freq <= 0) return keep("this spot is not close enough to mix");
  if (rng() >= freq) return keep(`stayed with the best line (${(freq * 100).toFixed(0)}% mix spot)`);
  return {
    action: alt.action,
    sizeBB: alt.sizeBB,
    mixed: true,
    note: `${(freq * 100).toFixed(0)}% mix into ${alt.action}${alt.note ? ` \u2014 ${alt.note}` : ""}`
  };
}
function actionHumanize(h, rng) {
  if (!h.enabled) return null;
  return {
    mouseEvents: h.mouseEvents,
    pressMinMs: Math.max(0, h.pressMinMs),
    pressMaxMs: Math.max(h.pressMinMs, h.pressMaxMs),
    stepGapMinMs: Math.max(0, h.stepGapMinMs),
    stepGapMaxMs: Math.max(h.stepGapMinMs, h.stepGapMaxMs),
    typeKeyMinMs: Math.max(0, h.typeKeyMinMs),
    typeKeyMaxMs: Math.max(h.typeKeyMinMs, h.typeKeyMaxMs),
    feintChance: clamp012(h.feintChance),
    // Drawn from the session stream rather than fixed, so two clicks in the
    // same session do not replay the same offsets and press durations.
    seed: Math.floor(rng() * 4294967295) >>> 0
  };
}
function idleProfile(h, rng) {
  if (!h.enabled || !(h.idleChance > 0) || !(h.idleMoves > 0)) return null;
  if (rng() >= clamp012(h.idleChance)) return null;
  return {
    moves: Math.max(1, Math.round(h.idleMoves)),
    minMs: 25,
    maxMs: 140,
    seed: Math.floor(rng() * 4294967295) >>> 0
  };
}
function shouldTimeOutFold(action, toCallBB, h, rng) {
  if (!h.enabled || !(h.foldTimeoutChance > 0)) return false;
  if (action !== "FOLD" || !(toCallBB > 0)) return false;
  return rng() < clamp012(h.foldTimeoutChance);
}

// research/swarm-2026-12-01/pre-fix-snapshot/shared/types.ts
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

// research/swarm-2026-12-01/pre-fix-snapshot/shared/poker/profiles.ts
function allProfiles(settings) {
  return [...BUILT_IN_PROFILES, ...settings.strategyProfiles ?? []];
}
function activeProfile(settings) {
  const id = settings.activeProfileId;
  return allProfiles(settings).find((p) => p.id === id) ?? null;
}
function tuningFor(settings) {
  const p = activeProfile(settings);
  if (!p) return tuningForStyle(settings.style);
  return tuningOfProfile(p);
}
function tuningOfProfile(p) {
  return {
    openShift: p.openShift,
    valueGate: p.valueGate,
    betMargin: p.betMargin,
    villainTightness: p.villainTightness,
    // Absent on every profile saved before the knob existed, and absent means
    // the historical size — so an old profile plays exactly as it always did.
    isoBase: p.isoBase ?? DEFAULT_ISO_BASE,
    // The behavioural knobs, same rule: absent is off, and off is exactly the
    // behaviour every profile had before they existed.
    blindDefence: p.blindDefence ?? 0,
    raiseSizeSense: p.raiseSizeSense ?? 0,
    slowplay: p.slowplay ?? 0,
    trapAwareness: p.trapAwareness ?? 0,
    exploit: p.exploit ?? 0,
    fieldSense: p.fieldSense ?? 0
  };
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
export {
  ACTION_THINK_FACTOR,
  AGGRESSION_RANK,
  BLUFF_MAX_LEVEL,
  BLUFF_MIN_LEVEL,
  CATEGORY_NAMES,
  CHART_KEYS,
  CLUBS,
  DEFAULT_BLUFF,
  DEFAULT_HUMANIZE,
  DEFAULT_ISO_BASE,
  DEFAULT_MIX,
  DEFAULT_PRESET_DRIFT,
  DIAMONDS,
  FLUSH,
  FULL_HOUSE,
  HEARTS,
  HIGH_CARD,
  HUMANIZE_PRESETS,
  MEASURED_RAKE,
  NO_RAKE,
  PAIR,
  POSITION_LABELS,
  QUADS,
  RANKS,
  READ_FULL_HANDS,
  READ_MIN_HANDS,
  RECOMMENDED_PROFILE_ID,
  SKLANSKY_KARLSON,
  SPADES,
  STAKE_POSTFLOP_PRESETS,
  STAKE_PREFLOP_PRESETS,
  STRAIGHT,
  STRAIGHT_FLUSH,
  STREET_THINK_FACTOR,
  SUITS,
  SUIT_GLYPHS,
  TOTAL_COMBOS,
  TRIPS,
  TWO_PAIR,
  VS_THREE_RANDOM,
  actionHumanize,
  activeProfile,
  allProfiles,
  analyseStrength,
  analyseTexture,
  applyProfileCharts,
  applyStrategyPack,
  assignPositions,
  behindTighten,
  betToPotRatio,
  bettingRange,
  bluffBreakEven,
  bluffRelief,
  breakDurationMs,
  categoryName,
  categoryOf,
  chartFingerprint,
  clamp,
  clampBet,
  classCombos,
  commitBandOk,
  commitSize,
  continueBar,
  continueValue,
  decide,
  deckWithout,
  describeBluff,
  describeSizing,
  describeSpot,
  describeTexture,
  emptyRange,
  estimateVillainRange,
  evBet,
  evCall,
  evaluate,
  evaluateCards,
  expandRange,
  formatCard,
  formatCards,
  fullDeck,
  gauss,
  handClass,
  handEquity,
  hashableTuning,
  idleProfile,
  impliedOddsNeeded,
  intersectRange,
  isChartKey,
  isInPosition,
  isValidCardSet,
  jitterAround,
  jitterSizeBB,
  makeCard,
  makeRng2 as makeRng,
  marginalityOf,
  minDefenceFrequency,
  mixFrequency,
  modelResponse,
  needsOpponentReads,
  nextBreakAfter,
  openRange,
  orderingFor,
  outsToEquity,
  parseCard,
  parseCards,
  parsePresetLabel,
  parseRange,
  pickMixed,
  playersBehind,
  pollDelay,
  potOdds,
  potPressureOf,
  presetTargetBB,
  presetsFromLabels,
  prettyCard,
  prettyCards,
  profileChartCount,
  profileNeedingReads,
  profileNotes,
  rakeOf,
  rangeGrid,
  rangePercent,
  rankOf,
  readWeight,
  realiseEquity,
  requiredEquityScale,
  seatOrder,
  shapeLimit,
  shippedCharts,
  shouldDodgePreset,
  shouldTimeOutFold,
  shoveRange,
  spr,
  strategyPackVersion,
  streetOf,
  subtractRange,
  suitOf,
  summarise,
  textureBetFraction,
  thinkTime,
  tidyBet,
  topFraction,
  tuningFor,
  tuningForStyle,
  tuningOfProfile,
  uniform,
  unionRange,
  validateChartOverrides,
  vsRaiseCharts,
  vsThreeBetCharts,
  weightOf
};
