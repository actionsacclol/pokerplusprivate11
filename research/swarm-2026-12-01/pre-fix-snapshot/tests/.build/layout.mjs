// electron/system/tableLayout.ts
var CHROME = /* @__PURE__ */ new Set([
  "pot",
  "fold",
  "call",
  "raise",
  "check",
  "bet",
  "any",
  "all",
  "in",
  "allin",
  "auto",
  "straddle",
  "sit",
  "out",
  "to",
  "time",
  "bank",
  "max",
  "min",
  "bb",
  "sb",
  "d",
  "ante",
  "nlhe",
  "plo",
  "stake",
  "jackpot",
  "bad",
  "beat",
  "high",
  "card",
  "one",
  "two",
  "pair",
  "three",
  "four",
  "five",
  "flush",
  "straight",
  "full",
  "house",
  "kind",
  "casino",
  "poker",
  "wallet",
  "play",
  "sc",
  "usd",
  "saved",
  "games",
  "following",
  "continue",
  "playing",
  "for",
  "you",
  "my",
  "game",
  "only",
  "on",
  "new",
  "releases",
  "slot",
  "originals",
  "live",
  "dealers",
  "burst",
  "feature",
  "spins",
  "table",
  "promotions",
  "challenges",
  "blog",
  "sponsorships",
  "fairness",
  "open",
  "waiting",
  "seat",
  "winner",
  "wins",
  "won",
  "showdown",
  "muck",
  "rebuy",
  "sitting",
  "away",
  "disconnected",
  "dallas",
  "search",
  "menu"
]);
var NUMERIC = /^[^0-9]{0,3}[0-9][0-9., ]*\s*[kKmMbB]?$/;
var HAND_ID = /^[^0-9]?\s*[0-9]{5,}$/;
var STAKES = /([0-9]+(?:\.[0-9]+)?)\s*\/\s*([0-9]+(?:\.[0-9]+)?)/;
function wordsFromTesseract(data, scale, originX = 0, originY = 0) {
  const out = [];
  const push = (w) => {
    const text = String(w?.text ?? "").trim();
    const b = w?.bbox;
    if (!text || !b) return;
    out.push({
      text,
      confidence: Math.max(0, Math.min(1, Number(w?.confidence ?? 0) / 100)),
      region: {
        x: originX + Math.round(b.x0 / scale),
        y: originY + Math.round(b.y0 / scale),
        w: Math.max(1, Math.round((b.x1 - b.x0) / scale)),
        h: Math.max(1, Math.round((b.y1 - b.y0) / scale))
      }
    });
  };
  if (Array.isArray(data?.words) && data.words.length) {
    for (const w of data.words) push(w);
    return out;
  }
  for (const block of data?.blocks ?? []) {
    for (const para of block?.paragraphs ?? []) {
      for (const line of para?.lines ?? []) {
        for (const w of line?.words ?? []) push(w);
      }
    }
  }
  return out;
}
function upscaleFor(windowHeight) {
  if (windowHeight >= 900) return 2;
  if (windowHeight >= 700) return 3;
  return 4;
}
function isBadge(text, kind) {
  const s = text.toUpperCase().replace(/[^A-Z0-9$]/g, "");
  if (s.length !== 2) return false;
  const first = kind === "sb" ? ["S", "5", "$"] : ["B", "8"];
  return first.includes(s[0]) && ["B", "8"].includes(s[1]);
}
function centreX(r) {
  return r.x + r.w / 2;
}
function centreY(r) {
  return r.y + r.h / 2;
}
function normaliseName(s) {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}
function letters(s) {
  return s.toLowerCase().replace(/[^a-z]/g, "");
}
function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  let cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    const t = prev;
    prev = cur;
    cur = t;
  }
  return prev[b.length];
}
function nameScore(read, target) {
  const a = normaliseName(read);
  const b = normaliseName(target);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (b.startsWith(a) && a.length >= 4) return 0.9;
  if (a.startsWith(b) && b.length >= 4) return 0.9;
  const dist = editDistance(a, b);
  return Math.max(0, 1 - dist / Math.max(a.length, b.length));
}
function isNumeric(text) {
  const t = text.trim();
  if (HAND_ID.test(t.replace(/\s+/g, ""))) return false;
  return NUMERIC.test(t);
}
function numericValue(text) {
  const digits = text.replace(/[^0-9.,]/g, "");
  if (!digits) return null;
  let normalised = digits;
  if (normalised.includes(",") && normalised.includes(".")) normalised = normalised.replace(/,/g, "");
  else if (normalised.includes(",")) {
    const parts = normalised.split(",");
    normalised = parts.length === 2 && parts[1].length <= 2 ? parts.join(".") : parts.join("");
  }
  normalised = normalised.replace(/^\.+|\.+$/g, "");
  const v = Number(normalised);
  return Number.isFinite(v) ? v : null;
}
function looksLikeName(text) {
  const t = text.trim();
  if (t.length < 3 || t.length > 20) return false;
  if (isNumeric(t)) return false;
  if (HAND_ID.test(t.replace(/\s+/g, ""))) return false;
  if (CHROME.has(letters(t))) return false;
  return /[a-z]/i.test(t);
}
function lines(words) {
  const sorted = [...words].sort((a, b) => centreY(a.region) - centreY(b.region));
  const out = [];
  for (const w of sorted) {
    const row = out[out.length - 1];
    if (row && Math.abs(centreY(row[0].region) - centreY(w.region)) <= Math.max(6, w.region.h * 0.6)) row.push(w);
    else out.push([w]);
  }
  for (const row of out) row.sort((a, b) => a.region.x - b.region.x);
  return out;
}
function union(a, b) {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
function clampTo(r, bounds) {
  const x = Math.max(bounds.x, Math.min(bounds.x + bounds.w - 1, Math.round(r.x)));
  const y = Math.max(bounds.y, Math.min(bounds.y + bounds.h - 1, Math.round(r.y)));
  return {
    x,
    y,
    w: Math.max(1, Math.min(bounds.x + bounds.w - x, Math.round(r.w))),
    h: Math.max(1, Math.min(bounds.y + bounds.h - y, Math.round(r.h)))
  };
}
function findSeats(words, window) {
  const names = words.filter((w) => looksLikeName(w.text) && w.confidence > 0.3);
  const numbers = words.filter((w) => isNumeric(w.text));
  const pairs = [];
  for (const n of names) {
    const nr = n.region;
    let best = null;
    let bestDy = Infinity;
    for (const num of numbers) {
      const dy = num.region.y - (nr.y + nr.h);
      if (dy < -nr.h * 0.35 || dy > nr.h * 1.3) continue;
      if (Math.abs(centreX(num.region) - centreX(nr)) > nr.w * 0.7 + nr.h * 2) continue;
      if (dy < bestDy) {
        bestDy = dy;
        best = num;
      }
    }
    if (best) pairs.push({ name: n.text, nameRegion: nr, stackRegion: best.region });
  }
  if (pairs.length < 3) return pairs;
  const cx = pairs.reduce((s, p) => s + centreX(p.nameRegion), 0) / pairs.length;
  const cy = pairs.reduce((s, p) => s + centreY(p.nameRegion), 0) / pairs.length;
  const radii = pairs.map((p) => Math.hypot(centreX(p.nameRegion) - cx, centreY(p.nameRegion) - cy)).sort((a, b) => a - b);
  const median = radii[Math.floor(radii.length / 2)] || 1;
  const kept = pairs.filter((p) => {
    const r = Math.hypot(centreX(p.nameRegion) - cx, centreY(p.nameRegion) - cy);
    if (r > median * 2.2 || r < median * 0.28) return false;
    return centreX(p.nameRegion) >= window.x && centreX(p.nameRegion) <= window.x + window.w && centreY(p.nameRegion) >= window.y && centreY(p.nameRegion) <= window.y + window.h;
  });
  const unique = [];
  for (const p of kept) {
    const dupe = unique.find(
      (u) => Math.hypot(centreX(u.nameRegion) - centreX(p.nameRegion), centreY(u.nameRegion) - centreY(p.nameRegion)) < p.nameRegion.h * 1.5
    );
    if (!dupe) unique.push(p);
  }
  return unique;
}
function ringOrder(seats) {
  if (seats.length < 3) return seats;
  const cx = seats.reduce((s, p) => s + centreX(p.nameRegion), 0) / seats.length;
  const cy = seats.reduce((s, p) => s + centreY(p.nameRegion), 0) / seats.length;
  return [...seats].sort(
    (a, b) => Math.atan2(centreY(a.nameRegion) - cy, centreX(a.nameRegion) - cx) - Math.atan2(centreY(b.nameRegion) - cy, centreX(b.nameRegion) - cx)
  );
}
function positionsFor(n) {
  switch (Math.max(2, Math.min(9, n))) {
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
function resolveLayout(words, window, heroUsername, expectedSeats = 0) {
  if (words.length < 5) {
    return { ok: false, message: "Almost no text was readable in that box. Is the table actually inside it?" };
  }
  const notes = [];
  const rows = lines(words);
  const findWord = (t) => words.find((w) => letters(w.text) === t);
  const potLabelWord = findWord("pot");
  if (!potLabelWord) {
    return {
      ok: false,
      message: 'Could not find the "Pot:" label. Run this with a hand actually in progress, and check the whole table is inside the box.'
    };
  }
  const potLabel = potLabelWord.region;
  const h = potLabel.h;
  const potRow = rows.find((r) => r.includes(potLabelWord)) ?? [];
  const potNumber = potRow.find((w) => w.region.x > potLabel.x && isNumeric(w.text));
  const potValue = potNumber ? potNumber.region : { x: Math.round(potLabel.x + potLabel.w), y: Math.round(potLabel.y - h * 0.2), w: Math.round(h * 5), h: Math.round(h * 1.4) };
  if (!potNumber) notes.push("Pot amount was not read directly; using a box to the right of the label.");
  let smallBlind = 0;
  let bigBlind = 0;
  for (const row of rows) {
    const m = STAKES.exec(row.map((w) => w.text).join(" ").replace(/\s+/g, " "));
    if (!m) continue;
    const sb = Number(m[1]);
    const bb = Number(m[2]);
    if (Number.isFinite(sb) && Number.isFinite(bb) && bb > sb && bb > 0 && bb < 1e4) {
      smallBlind = sb;
      bigBlind = bb;
      break;
    }
  }
  if (!bigBlind) notes.push("Stake line not found \u2014 set chips per big blind by hand on the Calibrate page.");
  const raw = ringOrder(findSeats(words, window));
  if (raw.length < 4) {
    return {
      ok: false,
      message: `Only found ${raw.length} seat${raw.length === 1 ? "" : "s"}. Run auto-detect at the start of a hand, before anyone folds \u2014 the client dims folded players and their names stop being readable. Check the box covers every seat too.`
    };
  }
  const seats = raw.map((s, i) => {
    const plate = union(s.nameRegion, s.stackRegion);
    return {
      name: s.name,
      plate,
      stack: s.stackRegion,
      // Cards sit above the plate at every seat in this layout, top row and
      // bottom row alike. The box is widened outward because the cards fan
      // toward the middle of the table rather than centring on the plate.
      cards: clampTo({ x: plate.x - plate.w * 0.25, y: plate.y - plate.h * 2.1, w: plate.w * 1.5, h: plate.h * 2 }, window),
      ringIndex: i,
      position: null
    };
  });
  let heroSeatIndex = -1;
  let bestScore = 0;
  if (heroUsername.trim()) {
    seats.forEach((s, i) => {
      const score = nameScore(s.name, heroUsername);
      if (score > bestScore) {
        bestScore = score;
        heroSeatIndex = i;
      }
    });
    if (bestScore < 0.7) {
      notes.push(
        `No seat matched "${heroUsername}" well (closest was "${heroSeatIndex >= 0 ? seats[heroSeatIndex].name : "\u2014"}"). Check the spelling, and that you are seated.`
      );
      heroSeatIndex = -1;
    }
  } else {
    notes.push("No username set, so your seat could not be identified.");
  }
  const sbBadge = words.find((w) => isBadge(w.text, "sb"));
  const bbBadges = words.filter((w) => isBadge(w.text, "bb"));
  const anchorBadge = sbBadge ?? (bbBadges.length === 1 ? bbBadges[0] : void 0);
  const anchorIsSb = !!sbBadge;
  if (anchorBadge) {
    let badgeSeat = -1;
    let bestDist = Infinity;
    seats.forEach((s, i) => {
      const d = Math.hypot(centreX(s.plate) - centreX(anchorBadge.region), centreY(s.plate) - centreY(anchorBadge.region));
      if (d < bestDist) {
        bestDist = d;
        badgeSeat = i;
      }
    });
    if (badgeSeat >= 0 && bestDist < h * 14) {
      const tableSize = Math.max(expectedSeats, seats.length);
      const names = positionsFor(tableSize);
      const startIndex = names.indexOf(anchorIsSb ? "SB" : "BB");
      for (let k = 0; k < seats.length; k++) {
        seats[(badgeSeat + k) % seats.length].position = names[(startIndex + k) % names.length];
      }
      if (!anchorIsSb) notes.push("Positions were derived from the big-blind badge; double-check them if they look off by one.");
      const missing = tableSize - seats.length;
      if (missing > 0) {
        notes.push(
          `${missing} seat${missing === 1 ? "" : "s"} could not be read (dimmed or empty). Positions are counted forward from the blind, so the seats before the gap are right and the ones after it may be off. Check yours.`
        );
      }
      if (expectedSeats > 0 && seats.length > expectedSeats) {
        notes.push(
          `Found ${seats.length} seats but the profile says ${expectedSeats}. Update the seat count on the Calibrate page.`
        );
      }
    } else {
      notes.push("Found a blind badge but could not tie it to a seat; positions are unset.");
    }
  } else {
    notes.push(
      bbBadges.length > 1 ? `Found ${bbBadges.length} big-blind badges (players posting dead blinds) and no small blind, so positions could not be derived.` : "No blind badge found, so positions could not be derived. Set your seat by hand on the Strategy page."
    );
  }
  const board = clampTo(
    { x: centreX(potLabel) - h * 9.5, y: potLabel.y + potLabel.h, w: h * 19, h: h * 5.4 },
    window
  );
  let holeWidget = null;
  const handId = words.find((w) => HAND_ID.test(w.text.replace(/\s+/g, "")));
  if (handId) {
    const p = handId.region;
    holeWidget = clampTo({ x: centreX(p) - p.h * 1.8, y: p.y - p.h * 2.6, w: p.h * 3.6, h: p.h * 2.3 }, window);
  } else {
    notes.push("Hand-id pill not found, so the small hole-card widget could not be located. Your seat cards will be used instead.");
  }
  const inLower = (w) => centreY(w.region) > window.y + window.h * 0.6;
  const lastMatching = (...names) => words.filter((w) => names.includes(letters(w.text)) && inLower(w)).pop();
  const buttonBox = (w) => w ? clampTo({ x: w.region.x - w.region.h, y: w.region.y - w.region.h * 0.7, w: w.region.w + w.region.h * 6, h: w.region.h * 2.4 }, window) : null;
  const anchor = {
    at: Date.now(),
    window,
    potLabel,
    potValue,
    board,
    holeWidget,
    seats,
    heroSeatIndex,
    foldButton: buttonBox(lastMatching("fold")),
    callButton: buttonBox(lastMatching("call", "check")),
    raiseButton: buttonBox(lastMatching("raise", "bet", "allin")),
    openButton: buttonBox(words.find((w) => letters(w.text) === "open")),
    smallBlind,
    bigBlind,
    confidence: Math.min(1, (heroSeatIndex >= 0 ? 0.5 : 0) + (bigBlind > 0 ? 0.2 : 0) + Math.min(0.3, seats.length * 0.04)),
    notes
  };
  return {
    ok: true,
    message: heroSeatIndex >= 0 ? `Found ${seats.length} seats. You are "${seats[heroSeatIndex].name}"${seats[heroSeatIndex].position ? ` in the ${seats[heroSeatIndex].position}` : ""}.` : `Found ${seats.length} seats, but not yours.`,
    anchor
  };
}
var CONTROL_PHRASES = [
  ["fold", "to", "any", "bet"],
  ["fold", "any", "bet"],
  ["auto", "straddle"],
  ["sit", "out"],
  ["time", "bank"]
];
function stripControls(words) {
  const drop = /* @__PURE__ */ new Set();
  for (const row of lines(words)) {
    const tokens = row.map((w) => letters(w.text));
    for (const phrase of CONTROL_PHRASES) {
      for (let i = 0; i + phrase.length <= tokens.length; i++) {
        let match = true;
        for (let j = 0; j < phrase.length; j++) {
          if (tokens[i + j] !== phrase[j]) {
            match = false;
            break;
          }
        }
        if (match) for (let j = 0; j < phrase.length; j++) drop.add(row[i + j]);
      }
    }
  }
  return words.filter((w) => !drop.has(w));
}
function classifyActionBar(all) {
  const words = stripControls(all);
  const byBottom = [...words].sort((a, b) => centreY(b.region) - centreY(a.region));
  const has = (...names) => byBottom.find((w) => names.includes(letters(w.text)));
  const endOfHand = has("winning", "showdown") ?? (has("show") && has("cards") ? has("show") : void 0);
  const openWord = has("open");
  const fold = has("fold");
  const act = has("raise", "bet", "allin");
  const callWord = has("call");
  const checkWord = has("check");
  const anyWord = has("any");
  let turn;
  if (endOfHand) turn = "no-hand";
  else if (fold && act) turn = "ours";
  else if (fold || checkWord) turn = anyWord || !act ? "theirs" : "ours";
  else turn = "no-hand";
  let toCall = null;
  let callAmountRegion = null;
  const tightAround = (r) => {
    const pad = Math.max(2, Math.round(r.h * 0.35));
    return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
  };
  const digitWordsBetween = (row, xMin, xMax) => words.filter(
    (w) => Math.abs(centreY(w.region) - centreY(row.region)) < row.region.h * 1.2 && w.region.x >= xMin && w.region.x + w.region.w <= xMax && /\d/.test(w.text)
  ).sort((a, b) => a.region.x - b.region.x);
  if (turn === "ours") {
    if (callWord) {
      const anchorWord = callWord;
      const rightEdge = act ? act.region.x : anchorWord.region.x + anchorWord.region.w + anchorWord.region.h * 8;
      const candidates = digitWordsBetween(anchorWord, anchorWord.region.x, rightEdge);
      const clean = candidates.find((w) => isNumeric(w.text));
      if (clean) {
        callAmountRegion = tightAround(clean.region);
        const parsed = numericValue(clean.text);
        if (parsed !== null) toCall = parsed;
      } else if (candidates.length) {
        callAmountRegion = tightAround(candidates[candidates.length - 1].region);
      } else {
        const r = anchorWord.region;
        callAmountRegion = { x: r.x + r.w, y: r.y - Math.round(r.h * 0.4), w: r.h * 5, h: Math.round(r.h * 1.8) };
      }
    } else if (checkWord) {
      toCall = 0;
    } else if (act && fold) {
      const foldW = fold;
      const x0 = foldW.region.x + foldW.region.w;
      const x1 = act.region.x;
      const candidates = digitWordsBetween(foldW, x0, x1);
      if (candidates.length) {
        callAmountRegion = tightAround(candidates[candidates.length - 1].region);
      } else if (x1 > x0) {
        callAmountRegion = {
          x: x0,
          y: Math.min(foldW.region.y, act.region.y) - Math.round(foldW.region.h * 0.4),
          w: x1 - x0,
          h: Math.round(foldW.region.h * 1.8)
        };
      }
    }
  }
  return {
    turn,
    toCall,
    callAmountRegion,
    openVisible: !!openWord,
    openPoint: openWord ? { x: Math.round(centreX(openWord.region)), y: Math.round(centreY(openWord.region)) } : null
  };
}
export {
  centreX,
  centreY,
  classifyActionBar,
  findSeats,
  isNumeric,
  lines,
  nameScore,
  numericValue,
  positionsFor,
  resolveLayout,
  ringOrder,
  stripControls,
  upscaleFor,
  wordsFromTesseract
};
