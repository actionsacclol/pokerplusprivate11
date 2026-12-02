// shared/stake/labels.ts
var AMOUNT = "\\s*[$\u20AC\xA3]?\\s*[0-9.,]*$";
var FOLD_RE = new RegExp("^fold" + AMOUNT, "i");
var CHECK_RE = new RegExp("^check" + AMOUNT, "i");
var CALL_RE = new RegExp("^call" + AMOUNT, "i");
var RAISE_RE = new RegExp("^(raise|bet|all[\\s-]?in)" + AMOUNT, "i");
var ALL_IN_RE = new RegExp("^all[\\s-]?in" + AMOUNT, "i");
var ACTION_RE = new RegExp("^(fold|check|call|bet|raise|all[\\s-]?in)" + AMOUNT, "i");
var CALL_ZERO_RE = /^call\s*[$€£]?\s*0+([.,]0+)?$/i;
var PRESET_RE = /^(max|pot|all[\s-]?in|shove|jam|[0-9]+\s*\/\s*[0-9]+(\s*pot)?|[0-9]+(\.[0-9]+)?\s*(bb|%)(\s*pot)?|[0-9]+(\.[0-9]+)?x)$/i;
var OPEN_RE = /^(open|show\s*cards?|reveal)$/i;
var SIT_BACK_RE = /^(i\s*[’']?\s*m\s*back|i\s*am\s*back)$/i;
var CONFIRM_FOLD_RE = /are\s+you\s+sure.*\bfold\b/i;
var DEAL_ACCEPT_RE = /^(run\s*it\s*(twice|thrice|[2-9]\s*times?)|run\s*(twice|thrice|[2-9]\s*times?)|accept(\s*deal)?|agree)$/i;
var DEAL_DECLINE_RE = /^(decline(\s*deal)?|reject|run\s*(it\s*)?once|no\s*deal)$/i;

// shared/stake/injected.generated.ts
var BAKED_SOURCES = {
  extractor: `function extractorFn(heroName, pat, geo) {
  const ACTION_RE2 = new RegExp(pat.action, "i");
  const PRESET = new RegExp(pat.preset, "i");
  const OPEN_RE2 = new RegExp(pat.open, "i");
  const SIT_BACK = new RegExp(pat.sitBack, "i");
  const SIT_OUT_TOGGLE = new RegExp(pat.sitOutToggle, "i");
  const DEAL_ACCEPT = new RegExp(pat.dealAccept, "i");
  const DEAL_DECLINE = new RegExp(pat.dealDecline, "i");
  const CONFIRM_FOLD = new RegExp(pat.confirmFold, "i");
  const txt = (el) => el && el.textContent ? el.textContent.trim() : "";
  const num = (s) => {
    if (!s) return null;
    const cleaned = s.replace(/[^0-9.,]/g, "");
    if (!cleaned) return null;
    let t = cleaned;
    if (t.indexOf(",") >= 0 && t.indexOf(".") >= 0) t = t.replace(/,/g, "");
    else if (t.indexOf(",") >= 0) {
      const parts = t.split(",");
      t = parts.length === 2 && parts[1].length <= 2 ? parts.join(".") : parts.join("");
    }
    const v = parseFloat(t);
    return isFinite(v) ? v : null;
  };
  const faceSvg = (card) => {
    const face = card.querySelector(".face");
    if (!face) return null;
    const bg = face.style && face.style.backgroundImage ? face.style.backgroundImage : "";
    const m = /base64,([^"')]+)/.exec(bg);
    if (!m) return null;
    try {
      return atob(m[1]);
    } catch (e) {
      return null;
    }
  };
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = window.getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && parseFloat(cs.opacity || "1") > 0.05;
  };
  try {
    const seatEls = Array.prototype.slice.call(document.querySelectorAll(".r-seat"));
    const seats = [];
    for (let i = 0; i < seatEls.length; i++) {
      const seat = seatEls[i];
      const nameEl = seat.querySelector(".player-name");
      const name = txt(nameEl) || null;
      const seatText = txt(seat);
      const empty = !name && /seat\\s*open/i.test(seatText);
      const stack = num(txt(seat.querySelector(".player-cash")) || txt(seat.querySelector(".r-player-stack-content")));
      let bet = num(txt(seat.querySelector(".r-player-bet-content")));
      let betSource = bet === null ? null : "seat-content";
      if (bet === null) {
        const inner = Array.prototype.slice.call(
          seat.querySelectorAll('[class*="bet"], [class*="Bet"], [class*="wager"], [class*="chip"]')
        );
        for (let b = 0; b < inner.length; b++) {
          const icls = String(inner[b].className || "");
          if (/cash|stack|input|button/i.test(icls)) continue;
          if (!visible(inner[b])) continue;
          const v = num(txt(inner[b]));
          if (v !== null && v > 0) {
            bet = v;
            betSource = "seat-class";
            break;
          }
        }
      }
      let lastAction = null;
      const badges = Array.prototype.slice.call(
        seat.querySelectorAll('[class*="action"], [class*="Action"], [class*="status"], [class*="label"], [class*="badge"]')
      );
      for (let b = 0; b < badges.length; b++) {
        const bt = txt(badges[b]);
        if (!bt || bt.length > 16) continue;
        if (!visible(badges[b])) continue;
        if (ACTION_RE2.test(bt)) {
          lastAction = bt;
          break;
        }
      }
      const cardEls = Array.prototype.slice.call(seat.querySelectorAll(".r-card"));
      const cards = [];
      let faceDown = 0;
      for (let c = 0; c < cardEls.length; c++) {
        const svg = faceSvg(cardEls[c]);
        const cls2 = cardEls[c].className ? String(cardEls[c].className) : "";
        if (svg && cls2.indexOf("close-card") < 0) cards.push(svg);
        else faceDown++;
      }
      const cls = String(seat.className || "");
      const centre = box(seat);
      seats.push({
        index: i,
        name,
        stack,
        bet,
        betSource,
        lastAction,
        empty,
        folded: !!seat.querySelector(".folded-cards"),
        // The client marks whoever is on the clock. Class names vary by skin,
        // so a visible countdown timer counts as the same signal \u2014 this is the
        // turn detection the screen reader had to infer from the action bar.
        active: /(^|[\\s-])(active|current|turn|thinking)([\\s-]|$)/i.test(cls) || !!seat.querySelector(".r-timer, .timer-line, .r-progress-timer"),
        dealer: !!seat.querySelector(".dealer-target.active, .dealer-target.show, .dealer-button, .r-dealer"),
        cards,
        faceDown,
        x: centre.x,
        y: centre.y,
        classes: cls
      });
    }
    const insideSeat = (el) => {
      for (let s = 0; s < seatEls.length; s++) if (seatEls[s].contains(el)) return true;
      return false;
    };
    const betCandidates = [];
    const seatPts = seats.map((s) => ({ x: s.x, y: s.y }));
    const cal = geo.assignRadius(seatPts);
    const betEls = Array.prototype.slice.call(
      document.querySelectorAll('[class*="bet"], [class*="Bet"], [class*="wager"], [class*="chip"], [class*="Chip"]')
    );
    for (let i = 0; i < betEls.length; i++) {
      const el = betEls[i];
      const cls = String(el.className || "");
      if (/input|button|preset|side-pot|total-pot/i.test(cls)) continue;
      if (insideSeat(el)) continue;
      if (!visible(el)) continue;
      const v = num(txt(el));
      if (v === null || v <= 0) continue;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const nearest = geo.nearestSeat({ x: cx, y: cy }, seatPts, cal);
      if (betCandidates.length < 24) {
        let toSeat = Infinity;
        for (let s = 0; s < seatPts.length; s++) {
          const d = Math.sqrt(Math.pow(cx - seatPts[s].x, 2) + Math.pow(cy - seatPts[s].y, 2));
          if (d < toSeat) toSeat = d;
        }
        betCandidates.push({
          classes: cls,
          x: Math.round(cx),
          y: Math.round(cy),
          w: Math.round(r.width),
          h: Math.round(r.height),
          text: txt(el).slice(0, 12),
          seat: nearest,
          toSeat: Math.round(isFinite(toSeat) ? toSeat : -1),
          toMiddle: Math.round(Math.sqrt(Math.pow(cx - cal.x, 2) + Math.pow(cy - cal.y, 2))),
          radius: Math.round(cal.radius),
          potZone: Math.round(cal.potZone)
        });
      }
      if (nearest === null) continue;
      const owner = seats[nearest];
      if (owner.bet === null || owner.bet === 0) {
        owner.bet = v;
        owner.betSource = "nearest";
      }
    }
    const boardHolder = document.querySelector(".r-table-cards");
    const board = [];
    if (boardHolder) {
      const bc = Array.prototype.slice.call(boardHolder.querySelectorAll(".r-card")).map(function(el) {
        return { el, left: el.getBoundingClientRect().left, svg: faceSvg(el) };
      }).filter(function(c) {
        return !!c.svg;
      }).sort(function(a, b) {
        return a.left - b.left;
      });
      for (let i = 0; i < bc.length; i++) board.push(bc[i].svg);
    }
    const boardRows = [];
    if (boardHolder) {
      const rc = Array.prototype.slice.call(boardHolder.querySelectorAll(".r-card")).map(function(el) {
        const r = el.getBoundingClientRect();
        return { top: r.top, h: r.height, left: r.left, svg: faceSvg(el) };
      }).filter(function(c) {
        return !!c.svg;
      }).sort(function(a, b) {
        return a.top - b.top || a.left - b.left;
      });
      let row = [];
      for (let i = 0; i < rc.length; i++) {
        if (row.length && Math.abs(rc[i].top - row[0].top) > Math.max(6, row[0].h * 0.5)) {
          boardRows.push(
            row.sort(function(a, b) {
              return a.left - b.left;
            }).map(function(c) {
              return c.svg;
            })
          );
          row = [];
        }
        row.push(rc[i]);
      }
      if (row.length)
        boardRows.push(
          row.sort(function(a, b) {
            return a.left - b.left;
          }).map(function(c) {
            return c.svg;
          })
        );
    }
    let pot = null;
    const pots = [];
    let small = null;
    let big = null;
    let ante = null;
    const titles = Array.prototype.slice.call(document.querySelectorAll(".title"));
    for (let i = 0; i < titles.length; i++) {
      if (!/^pot/i.test(txt(titles[i]))) continue;
      const holder = titles[i].parentElement;
      const v = holder ? holder.querySelector(".value") : null;
      const parsed = num(txt(v));
      if (parsed !== null) {
        pot = parsed;
        break;
      }
    }
    const BLINDS_RE = /^([0-9]+(?:\\.[0-9]+)?)\\s*\\/\\s*([0-9]+(?:\\.[0-9]+)?)(?:\\s*\\/\\s*([0-9]+(?:\\.[0-9]+)?))?$/;
    const readBlinds = (el) => {
      const m = el ? BLINDS_RE.exec(txt(el)) : null;
      if (!m) return false;
      const sb = parseFloat(m[1]);
      const bb = parseFloat(m[2]);
      if (!isFinite(sb) || !isFinite(bb)) return false;
      if (!(sb > 0) || !(bb > sb)) return false;
      if (bb / sb < 1.5 || bb / sb > 3) return false;
      small = sb;
      big = bb;
      const an = m[3] === void 0 ? null : parseFloat(m[3]);
      ante = an !== null && isFinite(an) && an > 0 && an <= bb ? an : null;
      return true;
    };
    for (let i = 0; i < titles.length && big === null; i++) {
      if (!/blind/i.test(txt(titles[i]))) continue;
      const holder = titles[i].parentElement;
      readBlinds(holder ? holder.querySelector(".value") : null);
    }
    const values = Array.prototype.slice.call(document.querySelectorAll(".value"));
    for (let i = 0; i < values.length && big === null; i++) readBlinds(values[i]);
    const sidePots = Array.prototype.slice.call(document.querySelectorAll(".r-side-pot-component"));
    for (let i = 0; i < sidePots.length; i++) {
      const v = num(txt(sidePots[i]));
      if (v !== null && v > 0) pots.push(v);
    }
    const buttons = [];
    const presets = [];
    let openButton = null;
    let sitBackButton = null;
    let dealAccept = null;
    let dealDecline = null;
    const btnEls = Array.prototype.slice.call(
      document.querySelectorAll('button, .button, .r-button, [class*="action-button"], [role="button"]')
    );
    for (let i = 0; i < btnEls.length; i++) {
      const el = btnEls[i];
      if (el.querySelector('button, .button, [role="button"]')) continue;
      const t = txt(el);
      if (!t || t.length > 24) continue;
      if (!visible(el)) continue;
      const cls = String(el.className || "");
      if (/checkbox|toggle|switch/i.test(cls)) continue;
      if (insideSeat(el) && !OPEN_RE2.test(t) && !SIT_BACK.test(t)) continue;
      const b = box(el);
      const rec = {
        label: t,
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        disabled: !!el.disabled || /disabled/i.test(cls)
      };
      if (OPEN_RE2.test(t)) {
        if (!openButton) openButton = rec;
        continue;
      }
      if (SIT_BACK.test(t)) {
        if (!sitBackButton) sitBackButton = rec;
        continue;
      }
      if (DEAL_ACCEPT.test(t)) {
        if (!dealAccept) dealAccept = rec;
        continue;
      }
      if (DEAL_DECLINE.test(t)) {
        if (!dealDecline) dealDecline = rec;
        continue;
      }
      if (PRESET.test(t)) {
        presets.push(rec);
        continue;
      }
      if (ACTION_RE2.test(t)) buttons.push(rec);
    }
    let sitOutRequested = false;
    const readsChecked = (el) => {
      if (el.checked === true) return true;
      if (el.getAttribute && el.getAttribute("aria-checked") === "true") return true;
      return /(^|[\\s_-])(checked|selected|active|on)([\\s_-]|$)/i.test(String(el.className || ""));
    };
    const toggleEls = Array.prototype.slice.call(
      document.querySelectorAll(
        'input[type="checkbox"], [class*="checkbox"], [class*="toggle"], [class*="switch"], [role="checkbox"]'
      )
    );
    for (let i = 0; i < toggleEls.length && !sitOutRequested; i++) {
      const el = toggleEls[i];
      if (!visible(el)) continue;
      let label = txt(el);
      for (let n = el.parentElement, up = 0; !SIT_OUT_TOGGLE.test(label) && n && up < 3; n = n.parentElement, up++) {
        const s = txt(n);
        if (s && s.length <= 24) label = s;
      }
      if (!SIT_OUT_TOGGLE.test(label)) continue;
      if (readsChecked(el)) sitOutRequested = true;
    }
    let confirmFold = null;
    if (document.body && document.createTreeWalker) {
      const walker = document.createTreeWalker(document.body, 4);
      for (let node = walker.nextNode(); node && !confirmFold; node = walker.nextNode()) {
        const s = (node.nodeValue || "").trim();
        if (!s || s.length > 200 || !CONFIRM_FOLD.test(s)) continue;
        const el = node.parentElement;
        if (!el || !visible(el)) continue;
        let scope = el;
        for (let up = 0; up < 4 && scope.parentElement; up++) scope = scope.parentElement;
        confirmFold = { canCheck: /you\\s+may\\s+check|can\\s+check/i.test(txt(scope)) };
      }
    }
    if (!openButton && document.body && document.createTreeWalker) {
      const walker = document.createTreeWalker(document.body, 4);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const s = (node.nodeValue || "").trim();
        if (!s || s.length > 24 || !OPEN_RE2.test(s)) continue;
        const el = node.parentElement;
        if (!el || !visible(el)) continue;
        const b = box(el);
        openButton = { label: s, x: b.x, y: b.y, w: b.w, h: b.h, disabled: false };
        break;
      }
    }
    let betInput = null;
    let betScore = -1;
    const inputs = Array.prototype.slice.call(
      document.querySelectorAll('input[type="text"], input[type="number"], .bet-amount input, .r-bet-input input')
    );
    for (let i = 0; i < inputs.length; i++) {
      if (!visible(inputs[i])) continue;
      const v = inputs[i].value ?? "";
      if (!/^[0-9.,]*$/.test(v)) continue;
      let score = 0;
      try {
        if (inputs[i].matches && inputs[i].matches(".bet-amount input, .r-bet-input input")) score += 4;
      } catch {
      }
      if (inputs[i].type === "number") score += 2;
      if (/[0-9]/.test(v)) score += 1;
      if (score <= betScore) continue;
      betScore = score;
      const b = box(inputs[i]);
      const lim = (name) => {
        const raw = inputs[i].getAttribute(name);
        if (raw === null || raw === "") return null;
        const n = parseFloat(String(raw).replace(/,/g, ""));
        return isFinite(n) ? n : null;
      };
      betInput = {
        label: v,
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        disabled: !!inputs[i].disabled,
        min: lim("min"),
        max: lim("max")
      };
    }
    let dealerPoint = null;
    const dealerCandidates = [];
    const dealerEls = Array.prototype.slice.call(
      document.querySelectorAll('[class*="dealer"], [class*="Dealer"], [class*="button-dealer"], .r-dealer, .dealer')
    );
    for (let i = 0; i < dealerEls.length; i++) {
      const el = dealerEls[i];
      const cls = String(el.className || "");
      const r = el.getBoundingClientRect();
      if (dealerCandidates.length < 16) {
        dealerCandidates.push({
          classes: cls,
          x: Math.round(r.left + r.width / 2),
          y: Math.round(r.top + r.height / 2),
          w: Math.round(r.width),
          h: Math.round(r.height),
          text: txt(el).slice(0, 12)
        });
      }
      if (!visible(el)) continue;
      if (r.width > 80 || r.height > 80) continue;
      if (/target/i.test(cls) && !/active|show|visible|current/i.test(cls)) continue;
      if (!dealerPoint) dealerPoint = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    const timerCandidates = [];
    const timerEls = Array.prototype.slice.call(
      document.querySelectorAll('[class*="timer"], [class*="Timer"], [class*="countdown"], [class*="progress"], [class*="clock"], [class*="time-bank"], [class*="timebank"]')
    );
    for (let i = 0; i < timerEls.length && timerCandidates.length < 12; i++) {
      const el = timerEls[i];
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      let fill = null;
      const parent = el.parentElement;
      if (parent) {
        const pr = parent.getBoundingClientRect();
        if (pr.width > 4 && r.width <= pr.width + 0.5) fill = Math.round(r.width / pr.width * 1e3) / 1e3;
      }
      let seatOf = null;
      for (let k = 0; k < seatEls.length; k++) if (seatEls[k].contains(el)) seatOf = k;
      if (seatOf === null) seatOf = geo.nearestSeat({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, seatPts, cal);
      timerCandidates.push({
        classes: String(el.className || "").slice(0, 80),
        seat: seatOf,
        w: Math.round(r.width),
        h: Math.round(r.height),
        text: txt(el).slice(0, 12),
        fill
      });
    }
    let heroIndex = -1;
    const target = norm(heroName || "");
    if (target) {
      for (let i = 0; i < seats.length; i++) {
        const s = seats[i];
        if (s.name && norm(s.name) === target) {
          heroIndex = i;
          break;
        }
      }
    }
    if (heroIndex < 0 && !target) {
      for (let i = 0; i < seats.length; i++) {
        const s = seats[i];
        if (s.cards.length === 2) {
          heroIndex = i;
          break;
        }
      }
    }
    const boards = Array.prototype.slice.call(document.querySelectorAll(".r-table-cards"));
    let boardsVisible = 0;
    for (let i = 0; i < boards.length; i++) if (visible(boards[i])) boardsVisible++;
    const idm = /tableId=(\\d+)/.exec(location.href);
    return {
      ok: true,
      url: location.href,
      tableId: idm ? idm[1] : null,
      seatCount: seats.length,
      seats,
      board,
      boardRows,
      timerCandidates,
      pot,
      pots,
      smallBlind: small,
      bigBlind: big,
      ante,
      buttons,
      presets,
      betInput,
      openButton,
      sitBackButton,
      sitOutRequested,
      dealAccept,
      dealDecline,
      confirmFold,
      dealerPoint,
      dealerCandidates,
      betCandidates,
      heroIndex,
      tables: { total: boards.length, visible: boardsVisible },
      at: Date.now()
    };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err), url: location.href, at: Date.now() };
  }
}`,
  assignRadius: "function assignRadius(seats) {\n  if (seats.length < 2) return { x: 0, y: 0, radius: 0, potZone: 0 };\n  let x = 0;\n  let y = 0;\n  for (let s = 0; s < seats.length; s++) {\n    x += seats[s].x;\n    y += seats[s].y;\n  }\n  x /= seats.length;\n  y /= seats.length;\n  const out = seats.map((s) => Math.sqrt(Math.pow(s.x - x, 2) + Math.pow(s.y - y, 2)));\n  out.sort((a, b) => a - b);\n  const radius = out[Math.floor(out.length / 2)];\n  return { x, y, radius, potZone: radius * 0.35 };\n}",
  nearestSeat: "function nearestSeat(point, seats, cal) {\n  if (seats.length < 2 || cal.radius <= 0) return null;\n  const toCentre = Math.sqrt(Math.pow(point.x - cal.x, 2) + Math.pow(point.y - cal.y, 2));\n  if (toCentre < cal.potZone) return null;\n  let nearest = null;\n  let bestD = Infinity;\n  for (let s = 0; s < seats.length; s++) {\n    const d = Math.sqrt(Math.pow(point.x - seats[s].x, 2) + Math.pow(point.y - seats[s].y, 2));\n    if (d < bestD) {\n      bestD = d;\n      nearest = s;\n    }\n  }\n  return nearest !== null && bestD <= cal.radius ? nearest : null;\n}",
  act: 'function actFn(plan, pat) {\n  const txt = (el) => el && el.textContent ? el.textContent.trim() : "";\n  const visible = (el) => {\n    const r = el.getBoundingClientRect();\n    if (r.width < 2 || r.height < 2) return false;\n    const cs = window.getComputedStyle(el);\n    return cs.visibility !== "hidden" && cs.display !== "none" && parseFloat(cs.opacity || "1") > 0.05;\n  };\n  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");\n  const isDisabled = (el) => !!el.disabled || // The correct signal for anything that is not a native <button>, and this\n  // client renders most of its controls as divs. Missing it meant a greyed\n  // out button counted as live.\n  el.getAttribute("aria-disabled") === "true" || /disabled/i.test(String(el.className || ""));\n  const seatEls = Array.prototype.slice.call(document.querySelectorAll(".r-seat"));\n  const insideSeat = (el) => {\n    for (let s = 0; s < seatEls.length; s++) if (seatEls[s].contains(el)) return true;\n    return false;\n  };\n  const probe = [];\n  let scanned = 0;\n  const clickable = () => {\n    const all = Array.prototype.slice.call(\n      document.querySelectorAll(\'button, .button, .r-button, [class*="action-button"], [role="button"]\')\n    );\n    scanned = all.length;\n    const out = [];\n    for (let i = 0; i < all.length; i++) {\n      const el = all[i];\n      const t = txt(el);\n      const cls = String(el.className || "");\n      const note = (why) => {\n        if (!t || probe.length >= 40) return;\n        const shown = cls.split(/\\s+/).filter(Boolean).slice(0, 3).join(".");\n        probe.push(`${(el.tagName || "?").toLowerCase()}${shown ? "." + shown : ""} "${t.slice(0, 24)}" \\u2014 ${why}`);\n      };\n      if (el.querySelector(\'button, .button, [role="button"]\')) {\n        note("dropped: wraps another button");\n        continue;\n      }\n      if (!visible(el)) {\n        const r = el.getBoundingClientRect();\n        note(`dropped: not visible (${Math.round(r.width)}x${Math.round(r.height)})`);\n        continue;\n      }\n      if (/checkbox|toggle|switch/i.test(cls)) {\n        note("dropped: class reads as a checkbox or toggle");\n        continue;\n      }\n      if (insideSeat(el) && !OPEN.test(t) && !SIT_BACK.test(t) && !DEAL_ACCEPT.test(t) && !DEAL_DECLINE.test(t)) {\n        note("dropped: sits on a player\'s seat, so it is a last-action badge rather than a button");\n        continue;\n      }\n      note(isDisabled(el) ? "kept, but reads as disabled" : "kept");\n      out.push(el);\n    }\n    return out;\n  };\n  const h = plan.human || null;\n  let rngState = (h ? h.seed >>> 0 : 0) || 2654435769;\n  const rnd = () => {\n    rngState = rngState + 1831565813 | 0;\n    let t = Math.imul(rngState ^ rngState >>> 15, 1 | rngState);\n    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;\n    return ((t ^ t >>> 14) >>> 0) / 4294967296;\n  };\n  const between = (lo, hi) => hi <= lo ? lo : lo + rnd() * (hi - lo);\n  const wait = (ms) => new Promise((resolve) => {\n    setTimeout(resolve, ms > 0 ? ms : 0);\n  });\n  const hover = (el) => {\n    if (!h || !h.mouseEvents) return Promise.resolve();\n    const r = el.getBoundingClientRect();\n    const tx = r.left + r.width * between(0.25, 0.75);\n    const ty = r.top + r.height * between(0.3, 0.7);\n    const fx = tx + between(-90, 90);\n    const fy = ty + between(-70, 70);\n    const fire = (type, x, y) => {\n      const init = {\n        bubbles: true,\n        cancelable: true,\n        composed: true,\n        clientX: x,\n        clientY: y,\n        button: 0,\n        buttons: 0,\n        view: window\n      };\n      try {\n        if (type.indexOf("pointer") === 0) {\n          if (typeof PointerEvent === "function") {\n            el.dispatchEvent(new PointerEvent(type, { ...init, pointerType: "mouse", isPrimary: true }));\n          }\n        } else {\n          el.dispatchEvent(new MouseEvent(type, init));\n        }\n      } catch {\n      }\n    };\n    fire("pointerover", fx, fy);\n    fire("mouseover", fx, fy);\n    const steps = 2 + Math.floor(rnd() * 3);\n    for (let i = 1; i <= steps; i++) {\n      const t = 1 - Math.pow(1 - i / steps, 2);\n      fire("pointermove", fx + (tx - fx) * t, fy + (ty - fy) * t);\n      fire("mousemove", fx + (tx - fx) * t, fy + (ty - fy) * t);\n    }\n    return wait(between(h.pressMinMs, h.pressMaxMs));\n  };\n  const pressButton = (el) => hover(el).then(() => {\n    el.click();\n  });\n  const setValue = (el, v) => {\n    const proto = Object.getPrototypeOf(el);\n    const desc = Object.getOwnPropertyDescriptor(proto, "value");\n    if (desc && desc.set) desc.set.call(el, v);\n    else el.value = v;\n    el.dispatchEvent(new Event("input", { bubbles: true }));\n  };\n  const typeInto = (el, text) => {\n    try {\n      el.focus();\n    } catch {\n    }\n    if (!h || h.typeKeyMaxMs <= 0) {\n      setValue(el, text);\n      el.dispatchEvent(new Event("change", { bubbles: true }));\n      return Promise.resolve();\n    }\n    setValue(el, "");\n    return new Promise((resolve) => {\n      let i = 0;\n      const step = () => {\n        if (i >= text.length) {\n          el.dispatchEvent(new Event("change", { bubbles: true }));\n          resolve();\n          return;\n        }\n        const ch = text.charAt(i);\n        i++;\n        try {\n          el.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true, cancelable: true }));\n        } catch {\n        }\n        setValue(el, text.slice(0, i));\n        try {\n          el.dispatchEvent(new KeyboardEvent("keyup", { key: ch, bubbles: true, cancelable: true }));\n        } catch {\n        }\n        setTimeout(step, between(h.typeKeyMinMs, h.typeKeyMaxMs));\n      };\n      setTimeout(step, between(h.typeKeyMinMs, h.typeKeyMaxMs));\n    });\n  };\n  const PRESET_RE2 = new RegExp(pat.preset, "i");\n  const FOLD = new RegExp(pat.fold, "i");\n  const CHECK = new RegExp(pat.check, "i");\n  const CALL = new RegExp(pat.call, "i");\n  const RAISE = new RegExp(pat.raise, "i");\n  const CALL_ZERO = new RegExp(pat.callZero, "i");\n  const ANY_ACTION = new RegExp(pat.action, "i");\n  const OPEN = new RegExp(pat.open, "i");\n  const SIT_BACK = new RegExp(pat.sitBack, "i");\n  const DEAL_ACCEPT = new RegExp(pat.dealAccept, "i");\n  const DEAL_DECLINE = new RegExp(pat.dealDecline, "i");\n  const CONFIRM_FOLD = new RegExp(pat.confirmFold, "i");\n  const ALL_IN = new RegExp(pat.allIn, "i");\n  try {\n    const els = clickable();\n    const available = [];\n    const presets = [];\n    for (let i = 0; i < els.length; i++) {\n      const t = txt(els[i]);\n      if (!t || t.length > 24) continue;\n      if (PRESET_RE2.test(t)) presets.push(t);\n      else if (ANY_ACTION.test(t) || OPEN.test(t) || SIT_BACK.test(t)) available.push(t);\n    }\n    const fail = (message) => ({\n      ok: false,\n      message,\n      clicked: [],\n      plan: [],\n      available,\n      presets,\n      scanned,\n      probe\n    });\n    const find = (re) => {\n      for (let i = 0; i < els.length; i++) {\n        const t = txt(els[i]);\n        if (t && t.length <= 24 && re.test(t) && !isDisabled(els[i])) return els[i];\n      }\n      return null;\n    };\n    const findPriced = (re) => {\n      for (let i = 0; i < els.length; i++) {\n        const t = txt(els[i]);\n        if (t && t.length <= 24 && /[0-9]/.test(t) && re.test(t) && !isDisabled(els[i])) return els[i];\n      }\n      return null;\n    };\n    const findByText = (re) => {\n      if (!document.body || !document.createTreeWalker) return null;\n      const walker = document.createTreeWalker(document.body, 4);\n      let best = null;\n      for (let node2 = walker.nextNode(); node2; node2 = walker.nextNode()) {\n        const s = (node2.nodeValue || "").trim();\n        if (!s || s.length > 24 || !re.test(s)) continue;\n        const el = node2.parentElement;\n        if (!el || !visible(el) || isDisabled(el)) continue;\n        if (!best || best.contains(el)) best = el;\n      }\n      if (!best) return null;\n      let node = best;\n      for (let up = 0; up < 4 && node; up++) {\n        try {\n          if (node.matches && node.matches(\'button, .button, .r-button, [class*="action-button"], [role="button"]\')) return node;\n          if (window.getComputedStyle(node).cursor === "pointer") return node;\n        } catch {\n        }\n        node = node.parentElement;\n      }\n      return best;\n    };\n    const findInConfirm = (re) => {\n      if (!document.body || !document.createTreeWalker) return null;\n      const walker = document.createTreeWalker(document.body, 4);\n      let question = null;\n      for (let node = walker.nextNode(); node && !question; node = walker.nextNode()) {\n        const s = (node.nodeValue || "").trim();\n        if (s && s.length <= 200 && CONFIRM_FOLD.test(s)) {\n          const el = node.parentElement;\n          if (el && visible(el)) question = el;\n        }\n      }\n      if (!question) return null;\n      for (let node = question, up = 0; node && up < 8; node = node.parentElement, up++) {\n        const inside = Array.prototype.slice.call(\n          node.querySelectorAll(\'button, .button, .r-button, [class*="action-button"], [role="button"]\')\n        );\n        for (let i = 0; i < inside.length; i++) {\n          const t = txt(inside[i]);\n          if (t && t.length <= 24 && re.test(t) && visible(inside[i]) && !isDisabled(inside[i])) return inside[i];\n        }\n      }\n      return null;\n    };\n    const findPreset = (label) => {\n      const want = norm(label);\n      for (let i = 0; i < els.length; i++) {\n        const t = txt(els[i]);\n        if (t && PRESET_RE2.test(t) && norm(t) === want && !isDisabled(els[i])) return els[i];\n      }\n      return null;\n    };\n    const steps = [];\n    if (plan.action === "OPEN") {\n      steps.push({ el: find(OPEN) || findByText(OPEN), label: "Open", type: "action" });\n    } else if (plan.action === "SIT-BACK") {\n      steps.push({ el: find(SIT_BACK) || findByText(SIT_BACK), label: "I\'m Back", type: "action" });\n    } else if (plan.action === "CONFIRM-CHECK" || plan.action === "CONFIRM-FOLD") {\n      const wantCheck = plan.action === "CONFIRM-CHECK";\n      steps.push({\n        el: findInConfirm(wantCheck ? CHECK : FOLD),\n        label: wantCheck ? "Check" : "Fold",\n        type: "action"\n      });\n    } else if (plan.action === "DEAL-ACCEPT" || plan.action === "DEAL-DECLINE") {\n      const re = plan.action === "DEAL-ACCEPT" ? DEAL_ACCEPT : DEAL_DECLINE;\n      const label = plan.action === "DEAL-ACCEPT" ? "Run it twice" : "Decline";\n      steps.push({ el: find(re) || findByText(re), label, type: "action" });\n    } else if (plan.action === "FOLD") {\n      steps.push({ el: find(FOLD), label: "Fold", type: "action" });\n    } else if (plan.action === "CHECK") {\n      steps.push({ el: find(CHECK) || find(CALL_ZERO), label: "Check", type: "action" });\n    } else if (plan.action === "CALL") {\n      const el = find(CALL) ?? (plan.callIsAllIn ? find(ALL_IN) : null);\n      steps.push({ el, label: "Call", type: "action" });\n    } else if (plan.action === "ALL-IN" && plan.allInIsOneClick) {\n      steps.push({ el: findPriced(ALL_IN) ?? find(ALL_IN), label: "All-In", type: "action" });\n    } else {\n      if (plan.preset) {\n        steps.push({ el: findPreset(plan.preset), label: plan.preset, type: "preset" });\n      } else if (plan.amount !== null) {\n        steps.push({ el: null, label: String(plan.amount), type: "amount" });\n      }\n      steps.push({ el: find(RAISE), label: plan.action === "BET" ? "Bet" : "Raise", type: "action" });\n    }\n    let amountInput = null;\n    let amountMin = null;\n    let amountMax = null;\n    if (plan.amount !== null && plan.action !== "FOLD" && plan.action !== "CHECK" && plan.action !== "CALL") {\n      const inputs = Array.prototype.slice.call(\n        document.querySelectorAll(\'input[type="text"], input[type="number"], .bet-amount input, .r-bet-input input\')\n      );\n      let best = -1;\n      for (let i = 0; i < inputs.length; i++) {\n        if (!visible(inputs[i]) || inputs[i].disabled) continue;\n        const v = inputs[i].value ?? "";\n        if (!/^[0-9.,]*$/.test(v)) continue;\n        let score = 0;\n        try {\n          if (inputs[i].matches && inputs[i].matches(".bet-amount input, .r-bet-input input")) score += 4;\n        } catch {\n        }\n        if (inputs[i].type === "number") score += 2;\n        if (/[0-9]/.test(v)) score += 1;\n        if (score <= best) continue;\n        best = score;\n        amountInput = inputs[i];\n      }\n      if (!amountInput && plan.preset === null) {\n        return fail(\n          `No amount box found, and no preset was given for ${plan.action} ${plan.amount}. Nothing was clicked.`\n        );\n      }\n      const attrNum = (name) => {\n        const raw = amountInput && amountInput.getAttribute ? amountInput.getAttribute(name) : null;\n        if (raw === null || raw === "") return null;\n        const n = parseFloat(String(raw).replace(/,/g, ""));\n        return isFinite(n) ? n : null;\n      };\n      amountMin = attrNum("min");\n      amountMax = attrNum("max");\n      if (amountMin === null && amountInput) {\n        const pre = parseFloat(String(amountInput.value || "").replace(/,/g, ""));\n        if (isFinite(pre) && pre > 0) amountMin = pre;\n      }\n    }\n    for (let i = 0; i < steps.length; i++) {\n      if (steps[i].type !== "preset" || steps[i].el) continue;\n      if (!amountInput || plan.amount === null) continue;\n      steps[i] = { el: null, label: String(plan.amount), type: "amount" };\n    }\n    let adjustment;\n    for (let i = 0; i < steps.length; i++) {\n      if (steps[i].type !== "amount") continue;\n      const wanted = parseFloat(steps[i].label);\n      if (!isFinite(wanted) || wanted <= 0) continue;\n      let v = wanted;\n      let reason = null;\n      if (amountMin !== null && v < amountMin) {\n        if (amountMin > wanted * 2.5) {\n          return fail(\n            `The table\'s minimum ${plan.action === "BET" ? "bet" : "raise"} is ${amountMin}, but ${wanted} was chosen \\u2014 too far apart to be a rounding difference, so nothing was typed.`\n          );\n        }\n        v = amountMin;\n        reason = "min";\n      }\n      if (amountMax !== null && v > amountMax) {\n        v = amountMax;\n        reason = "max";\n      }\n      if (reason) {\n        if (plan.failOnClamp) {\n          return fail(\n            `${wanted} is outside the box\'s limits (${amountMin ?? "?"} to ${amountMax ?? "?"}); the closest legal amount is ${v}. Nothing was clicked.`\n          );\n        }\n        adjustment = { reason, requested: wanted, applied: v };\n      }\n    }\n    const planLabels = [];\n    for (let i = 0; i < steps.length; i++) planLabels.push(steps[i].label);\n    for (let i = 0; i < steps.length; i++) {\n      if (steps[i].type === "amount") continue;\n      if (!steps[i].el) {\n        const why = scanned === 0 ? "Nothing on the page matched the button selector at all \\u2014 the action bar may be in a different frame or inside a shadow root." : els.length === 0 ? `${scanned} element(s) matched the selector and every one was filtered out.` : `${scanned} element(s) matched, ${els.length} survived filtering, none of them read as an enabled "${steps[i].label}".`;\n        return {\n          ok: false,\n          message: `Could not find an enabled "${steps[i].label}" button. Nothing was clicked. ${why}`,\n          clicked: [],\n          plan: planLabels,\n          available,\n          presets,\n          scanned,\n          probe\n        };\n      }\n    }\n    if (plan.dryRun) {\n      return {\n        ok: true,\n        message: `Would click: ${planLabels.join(" \\u2192 ") || "(nothing)"}`,\n        clicked: [],\n        plan: planLabels,\n        available,\n        presets,\n        scanned,\n        probe,\n        adjustment\n      };\n    }\n    const clicked = [];\n    let typedValue;\n    let chain = Promise.resolve();\n    if (h && h.feintChance > 0 && rnd() < h.feintChance) {\n      const target = steps.length ? steps[steps.length - 1].el : null;\n      const decoys = [];\n      for (let i = 0; i < els.length; i++) {\n        const t = txt(els[i]);\n        if (!t || t.length > 24 || els[i] === target) continue;\n        if (ANY_ACTION.test(t) && !isDisabled(els[i])) decoys.push(els[i]);\n      }\n      if (decoys.length) {\n        const decoy = decoys[Math.floor(rnd() * decoys.length)];\n        chain = chain.then(() => hover(decoy)).then(() => wait(between(h.stepGapMinMs, h.stepGapMaxMs)));\n      }\n    }\n    for (let i = 0; i < steps.length; i++) {\n      const s = steps[i];\n      const first = i === 0;\n      chain = chain.then(() => {\n        if (first || !h) return void 0;\n        return wait(between(h.stepGapMinMs, h.stepGapMaxMs));\n      }).then(() => {\n        if (s.type === "amount") {\n          if (!amountInput) return void 0;\n          let text = s.label;\n          let note = "";\n          const wanted = parseFloat(s.label);\n          if (isFinite(wanted) && wanted > 0) {\n            let v = wanted;\n            if (amountMin !== null && v < amountMin) {\n              if (amountMin > wanted * 2.5) {\n                throw new Error(\n                  `The table\'s minimum ${plan.action === "BET" ? "bet" : "raise"} is ${amountMin}, but ${wanted} was chosen \\u2014 too far apart to be a rounding difference, so nothing was typed.`\n                );\n              }\n              v = amountMin;\n              note = ` (the table\'s minimum; ${wanted} would be rejected)`;\n            }\n            if (amountMax !== null && v > amountMax) {\n              v = amountMax;\n              note = ` (the table\'s maximum; ${wanted} would be rejected)`;\n            }\n            if (v !== wanted) text = v.toFixed(4).replace(/0+$/, "").replace(/\\.$/, "");\n          }\n          const typed = text;\n          return typeInto(amountInput, typed).then(() => {\n            clicked.push(`type ${typed}${note}`);\n            typedValue = amountInput ? String(amountInput.value) : null;\n          });\n        }\n        return pressButton(s.el).then(() => {\n          clicked.push(s.label);\n        });\n      });\n    }\n    return chain.then(() => ({\n      ok: true,\n      message: `Clicked: ${clicked.join(" \\u2192 ")}`,\n      clicked,\n      plan: planLabels,\n      available,\n      presets,\n      scanned,\n      probe,\n      adjustment,\n      typedValue\n    })).catch((err) => ({\n      // A throw partway through leaves whatever was already clicked reported,\n      // so the halt message says how far it got rather than just that it\n      // failed. Half a raise is a thing the operator has to know about.\n      ok: false,\n      message: `${String(err && err.message || err)} (clicked so far: ${clicked.join(" \\u2192 ") || "nothing"})`,\n      clicked,\n      plan: planLabels,\n      available,\n      presets,\n      scanned,\n      probe\n    }));\n  } catch (err) {\n    return {\n      ok: false,\n      message: String(err && err.message || err),\n      clicked: [],\n      plan: [],\n      available: [],\n      presets: [],\n      scanned: 0,\n      probe: []\n    };\n  }\n}',
  idle: 'function idleFn(p) {\n  let rngState = p.seed >>> 0 || 2654435769;\n  const rnd = () => {\n    rngState = rngState + 1831565813 | 0;\n    let t = Math.imul(rngState ^ rngState >>> 15, 1 | rngState);\n    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;\n    return ((t ^ t >>> 14) >>> 0) / 4294967296;\n  };\n  const between = (lo, hi) => hi <= lo ? lo : lo + rnd() * (hi - lo);\n  try {\n    const w = Math.max(200, window.innerWidth || 1280);\n    const hgt = Math.max(200, window.innerHeight || 720);\n    let x = between(w * 0.15, w * 0.85);\n    let y = between(hgt * 0.15, hgt * 0.85);\n    const tx = between(w * 0.15, w * 0.85);\n    const ty = between(hgt * 0.15, hgt * 0.85);\n    const bow = between(-0.18, 0.18);\n    const moves = Math.max(1, Math.min(40, p.moves));\n    let done = 0;\n    return new Promise((resolve) => {\n      const step = () => {\n        if (done >= moves) {\n          resolve({ ok: true, moves: done });\n          return;\n        }\n        done++;\n        const t = done / moves;\n        const ease = t * t * (3 - 2 * t);\n        const px = x + (tx - x) * ease + Math.sin(t * Math.PI) * (ty - y) * bow;\n        const py = y + (ty - y) * ease - Math.sin(t * Math.PI) * (tx - x) * bow;\n        try {\n          document.dispatchEvent(\n            new MouseEvent("mousemove", {\n              bubbles: true,\n              cancelable: false,\n              composed: true,\n              clientX: px,\n              clientY: py,\n              button: 0,\n              buttons: 0,\n              view: window\n            })\n          );\n        } catch {\n        }\n        setTimeout(step, between(p.minMs, p.maxMs));\n      };\n      setTimeout(step, between(p.minMs, p.maxMs));\n    });\n  } catch (err) {\n    return { ok: false, moves: 0, message: String(err && err.message || err) };\n  }\n}'
};

// shared/stake/injected.ts
function injectedSource(fn, key) {
  const live = fn.toString();
  if (/function|=>/.test(live)) return live;
  return BAKED_SOURCES[key];
}

// shared/stake/actions.ts
function actFn(plan, pat) {
  const txt = (el) => el && el.textContent ? el.textContent.trim() : "";
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = window.getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && parseFloat(cs.opacity || "1") > 0.05;
  };
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const isDisabled = (el) => !!el.disabled || // The correct signal for anything that is not a native <button>, and this
  // client renders most of its controls as divs. Missing it meant a greyed
  // out button counted as live.
  el.getAttribute("aria-disabled") === "true" || /disabled/i.test(String(el.className || ""));
  const seatEls = Array.prototype.slice.call(document.querySelectorAll(".r-seat"));
  const insideSeat = (el) => {
    for (let s = 0; s < seatEls.length; s++) if (seatEls[s].contains(el)) return true;
    return false;
  };
  const probe = [];
  let scanned = 0;
  const clickable = () => {
    const all = Array.prototype.slice.call(
      document.querySelectorAll('button, .button, .r-button, [class*="action-button"], [role="button"]')
    );
    scanned = all.length;
    const out = [];
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      const t = txt(el);
      const cls = String(el.className || "");
      const note = (why) => {
        if (!t || probe.length >= 40) return;
        const shown = cls.split(/\s+/).filter(Boolean).slice(0, 3).join(".");
        probe.push(`${(el.tagName || "?").toLowerCase()}${shown ? "." + shown : ""} "${t.slice(0, 24)}" \u2014 ${why}`);
      };
      if (el.querySelector('button, .button, [role="button"]')) {
        note("dropped: wraps another button");
        continue;
      }
      if (!visible(el)) {
        const r = el.getBoundingClientRect();
        note(`dropped: not visible (${Math.round(r.width)}x${Math.round(r.height)})`);
        continue;
      }
      if (/checkbox|toggle|switch/i.test(cls)) {
        note("dropped: class reads as a checkbox or toggle");
        continue;
      }
      if (insideSeat(el) && !OPEN.test(t) && !SIT_BACK.test(t) && !DEAL_ACCEPT.test(t) && !DEAL_DECLINE.test(t)) {
        note("dropped: sits on a player's seat, so it is a last-action badge rather than a button");
        continue;
      }
      note(isDisabled(el) ? "kept, but reads as disabled" : "kept");
      out.push(el);
    }
    return out;
  };
  const h = plan.human || null;
  let rngState = (h ? h.seed >>> 0 : 0) || 2654435769;
  const rnd = () => {
    rngState = rngState + 1831565813 | 0;
    let t = Math.imul(rngState ^ rngState >>> 15, 1 | rngState);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const between = (lo, hi) => hi <= lo ? lo : lo + rnd() * (hi - lo);
  const wait = (ms) => new Promise((resolve) => {
    setTimeout(resolve, ms > 0 ? ms : 0);
  });
  const hover = (el) => {
    if (!h || !h.mouseEvents) return Promise.resolve();
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width * between(0.25, 0.75);
    const ty = r.top + r.height * between(0.3, 0.7);
    const fx = tx + between(-90, 90);
    const fy = ty + between(-70, 70);
    const fire = (type, x, y) => {
      const init = {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: x,
        clientY: y,
        button: 0,
        buttons: 0,
        view: window
      };
      try {
        if (type.indexOf("pointer") === 0) {
          if (typeof PointerEvent === "function") {
            el.dispatchEvent(new PointerEvent(type, { ...init, pointerType: "mouse", isPrimary: true }));
          }
        } else {
          el.dispatchEvent(new MouseEvent(type, init));
        }
      } catch {
      }
    };
    fire("pointerover", fx, fy);
    fire("mouseover", fx, fy);
    const steps = 2 + Math.floor(rnd() * 3);
    for (let i = 1; i <= steps; i++) {
      const t = 1 - Math.pow(1 - i / steps, 2);
      fire("pointermove", fx + (tx - fx) * t, fy + (ty - fy) * t);
      fire("mousemove", fx + (tx - fx) * t, fy + (ty - fy) * t);
    }
    return wait(between(h.pressMinMs, h.pressMaxMs));
  };
  const pressButton = (el) => hover(el).then(() => {
    el.click();
  });
  const setValue = (el, v) => {
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, v);
    else el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const typeInto = (el, text) => {
    try {
      el.focus();
    } catch {
    }
    if (!h || h.typeKeyMaxMs <= 0) {
      setValue(el, text);
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return Promise.resolve();
    }
    setValue(el, "");
    return new Promise((resolve) => {
      let i = 0;
      const step = () => {
        if (i >= text.length) {
          el.dispatchEvent(new Event("change", { bubbles: true }));
          resolve();
          return;
        }
        const ch = text.charAt(i);
        i++;
        try {
          el.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true, cancelable: true }));
        } catch {
        }
        setValue(el, text.slice(0, i));
        try {
          el.dispatchEvent(new KeyboardEvent("keyup", { key: ch, bubbles: true, cancelable: true }));
        } catch {
        }
        setTimeout(step, between(h.typeKeyMinMs, h.typeKeyMaxMs));
      };
      setTimeout(step, between(h.typeKeyMinMs, h.typeKeyMaxMs));
    });
  };
  const PRESET_RE2 = new RegExp(pat.preset, "i");
  const FOLD = new RegExp(pat.fold, "i");
  const CHECK = new RegExp(pat.check, "i");
  const CALL = new RegExp(pat.call, "i");
  const RAISE = new RegExp(pat.raise, "i");
  const CALL_ZERO = new RegExp(pat.callZero, "i");
  const ANY_ACTION = new RegExp(pat.action, "i");
  const OPEN = new RegExp(pat.open, "i");
  const SIT_BACK = new RegExp(pat.sitBack, "i");
  const DEAL_ACCEPT = new RegExp(pat.dealAccept, "i");
  const DEAL_DECLINE = new RegExp(pat.dealDecline, "i");
  const CONFIRM_FOLD = new RegExp(pat.confirmFold, "i");
  const ALL_IN = new RegExp(pat.allIn, "i");
  try {
    const els = clickable();
    const available = [];
    const presets = [];
    for (let i = 0; i < els.length; i++) {
      const t = txt(els[i]);
      if (!t || t.length > 24) continue;
      if (PRESET_RE2.test(t)) presets.push(t);
      else if (ANY_ACTION.test(t) || OPEN.test(t) || SIT_BACK.test(t)) available.push(t);
    }
    const fail = (message) => ({
      ok: false,
      message,
      clicked: [],
      plan: [],
      available,
      presets,
      scanned,
      probe
    });
    const find = (re) => {
      for (let i = 0; i < els.length; i++) {
        const t = txt(els[i]);
        if (t && t.length <= 24 && re.test(t) && !isDisabled(els[i])) return els[i];
      }
      return null;
    };
    const findPriced = (re) => {
      for (let i = 0; i < els.length; i++) {
        const t = txt(els[i]);
        if (t && t.length <= 24 && /[0-9]/.test(t) && re.test(t) && !isDisabled(els[i])) return els[i];
      }
      return null;
    };
    const findByText = (re) => {
      if (!document.body || !document.createTreeWalker) return null;
      const walker = document.createTreeWalker(document.body, 4);
      let best = null;
      for (let node2 = walker.nextNode(); node2; node2 = walker.nextNode()) {
        const s = (node2.nodeValue || "").trim();
        if (!s || s.length > 24 || !re.test(s)) continue;
        const el = node2.parentElement;
        if (!el || !visible(el) || isDisabled(el)) continue;
        if (!best || best.contains(el)) best = el;
      }
      if (!best) return null;
      let node = best;
      for (let up = 0; up < 4 && node; up++) {
        try {
          if (node.matches && node.matches('button, .button, .r-button, [class*="action-button"], [role="button"]')) return node;
          if (window.getComputedStyle(node).cursor === "pointer") return node;
        } catch {
        }
        node = node.parentElement;
      }
      return best;
    };
    const findInConfirm = (re) => {
      if (!document.body || !document.createTreeWalker) return null;
      const walker = document.createTreeWalker(document.body, 4);
      let question = null;
      for (let node = walker.nextNode(); node && !question; node = walker.nextNode()) {
        const s = (node.nodeValue || "").trim();
        if (s && s.length <= 200 && CONFIRM_FOLD.test(s)) {
          const el = node.parentElement;
          if (el && visible(el)) question = el;
        }
      }
      if (!question) return null;
      for (let node = question, up = 0; node && up < 8; node = node.parentElement, up++) {
        const inside = Array.prototype.slice.call(
          node.querySelectorAll('button, .button, .r-button, [class*="action-button"], [role="button"]')
        );
        for (let i = 0; i < inside.length; i++) {
          const t = txt(inside[i]);
          if (t && t.length <= 24 && re.test(t) && visible(inside[i]) && !isDisabled(inside[i])) return inside[i];
        }
      }
      return null;
    };
    const findPreset = (label) => {
      const want = norm(label);
      for (let i = 0; i < els.length; i++) {
        const t = txt(els[i]);
        if (t && PRESET_RE2.test(t) && norm(t) === want && !isDisabled(els[i])) return els[i];
      }
      return null;
    };
    const steps = [];
    if (plan.action === "OPEN") {
      steps.push({ el: find(OPEN) || findByText(OPEN), label: "Open", type: "action" });
    } else if (plan.action === "SIT-BACK") {
      steps.push({ el: find(SIT_BACK) || findByText(SIT_BACK), label: "I'm Back", type: "action" });
    } else if (plan.action === "CONFIRM-CHECK" || plan.action === "CONFIRM-FOLD") {
      const wantCheck = plan.action === "CONFIRM-CHECK";
      steps.push({
        el: findInConfirm(wantCheck ? CHECK : FOLD),
        label: wantCheck ? "Check" : "Fold",
        type: "action"
      });
    } else if (plan.action === "DEAL-ACCEPT" || plan.action === "DEAL-DECLINE") {
      const re = plan.action === "DEAL-ACCEPT" ? DEAL_ACCEPT : DEAL_DECLINE;
      const label = plan.action === "DEAL-ACCEPT" ? "Run it twice" : "Decline";
      steps.push({ el: find(re) || findByText(re), label, type: "action" });
    } else if (plan.action === "FOLD") {
      steps.push({ el: find(FOLD), label: "Fold", type: "action" });
    } else if (plan.action === "CHECK") {
      steps.push({ el: find(CHECK) || find(CALL_ZERO), label: "Check", type: "action" });
    } else if (plan.action === "CALL") {
      const el = find(CALL) ?? (plan.callIsAllIn ? find(ALL_IN) : null);
      steps.push({ el, label: "Call", type: "action" });
    } else if (plan.action === "ALL-IN" && plan.allInIsOneClick) {
      steps.push({ el: findPriced(ALL_IN) ?? find(ALL_IN), label: "All-In", type: "action" });
    } else {
      if (plan.preset) {
        steps.push({ el: findPreset(plan.preset), label: plan.preset, type: "preset" });
      } else if (plan.amount !== null) {
        steps.push({ el: null, label: String(plan.amount), type: "amount" });
      }
      steps.push({ el: find(RAISE), label: plan.action === "BET" ? "Bet" : "Raise", type: "action" });
    }
    let amountInput = null;
    let amountMin = null;
    let amountMax = null;
    if (plan.amount !== null && plan.action !== "FOLD" && plan.action !== "CHECK" && plan.action !== "CALL") {
      const inputs = Array.prototype.slice.call(
        document.querySelectorAll('input[type="text"], input[type="number"], .bet-amount input, .r-bet-input input')
      );
      let best = -1;
      for (let i = 0; i < inputs.length; i++) {
        if (!visible(inputs[i]) || inputs[i].disabled) continue;
        const v = inputs[i].value ?? "";
        if (!/^[0-9.,]*$/.test(v)) continue;
        let score = 0;
        try {
          if (inputs[i].matches && inputs[i].matches(".bet-amount input, .r-bet-input input")) score += 4;
        } catch {
        }
        if (inputs[i].type === "number") score += 2;
        if (/[0-9]/.test(v)) score += 1;
        if (score <= best) continue;
        best = score;
        amountInput = inputs[i];
      }
      if (!amountInput && plan.preset === null) {
        return fail(
          `No amount box found, and no preset was given for ${plan.action} ${plan.amount}. Nothing was clicked.`
        );
      }
      const attrNum = (name) => {
        const raw = amountInput && amountInput.getAttribute ? amountInput.getAttribute(name) : null;
        if (raw === null || raw === "") return null;
        const n = parseFloat(String(raw).replace(/,/g, ""));
        return isFinite(n) ? n : null;
      };
      amountMin = attrNum("min");
      amountMax = attrNum("max");
      if (amountMin === null && amountInput) {
        const pre = parseFloat(String(amountInput.value || "").replace(/,/g, ""));
        if (isFinite(pre) && pre > 0) amountMin = pre;
      }
    }
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].type !== "preset" || steps[i].el) continue;
      if (!amountInput || plan.amount === null) continue;
      steps[i] = { el: null, label: String(plan.amount), type: "amount" };
    }
    let adjustment;
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].type !== "amount") continue;
      const wanted = parseFloat(steps[i].label);
      if (!isFinite(wanted) || wanted <= 0) continue;
      let v = wanted;
      let reason = null;
      if (amountMin !== null && v < amountMin) {
        if (amountMin > wanted * 2.5) {
          return fail(
            `The table's minimum ${plan.action === "BET" ? "bet" : "raise"} is ${amountMin}, but ${wanted} was chosen \u2014 too far apart to be a rounding difference, so nothing was typed.`
          );
        }
        v = amountMin;
        reason = "min";
      }
      if (amountMax !== null && v > amountMax) {
        v = amountMax;
        reason = "max";
      }
      if (reason) {
        if (plan.failOnClamp) {
          return fail(
            `${wanted} is outside the box's limits (${amountMin ?? "?"} to ${amountMax ?? "?"}); the closest legal amount is ${v}. Nothing was clicked.`
          );
        }
        adjustment = { reason, requested: wanted, applied: v };
      }
    }
    const planLabels = [];
    for (let i = 0; i < steps.length; i++) planLabels.push(steps[i].label);
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].type === "amount") continue;
      if (!steps[i].el) {
        const why = scanned === 0 ? "Nothing on the page matched the button selector at all \u2014 the action bar may be in a different frame or inside a shadow root." : els.length === 0 ? `${scanned} element(s) matched the selector and every one was filtered out.` : `${scanned} element(s) matched, ${els.length} survived filtering, none of them read as an enabled "${steps[i].label}".`;
        return {
          ok: false,
          message: `Could not find an enabled "${steps[i].label}" button. Nothing was clicked. ${why}`,
          clicked: [],
          plan: planLabels,
          available,
          presets,
          scanned,
          probe
        };
      }
    }
    if (plan.dryRun) {
      return {
        ok: true,
        message: `Would click: ${planLabels.join(" \u2192 ") || "(nothing)"}`,
        clicked: [],
        plan: planLabels,
        available,
        presets,
        scanned,
        probe,
        adjustment
      };
    }
    const clicked = [];
    let typedValue;
    let chain = Promise.resolve();
    if (h && h.feintChance > 0 && rnd() < h.feintChance) {
      const target = steps.length ? steps[steps.length - 1].el : null;
      const decoys = [];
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
      chain = chain.then(() => {
        if (first || !h) return void 0;
        return wait(between(h.stepGapMinMs, h.stepGapMaxMs));
      }).then(() => {
        if (s.type === "amount") {
          if (!amountInput) return void 0;
          let text = s.label;
          let note = "";
          const wanted = parseFloat(s.label);
          if (isFinite(wanted) && wanted > 0) {
            let v = wanted;
            if (amountMin !== null && v < amountMin) {
              if (amountMin > wanted * 2.5) {
                throw new Error(
                  `The table's minimum ${plan.action === "BET" ? "bet" : "raise"} is ${amountMin}, but ${wanted} was chosen \u2014 too far apart to be a rounding difference, so nothing was typed.`
                );
              }
              v = amountMin;
              note = ` (the table's minimum; ${wanted} would be rejected)`;
            }
            if (amountMax !== null && v > amountMax) {
              v = amountMax;
              note = ` (the table's maximum; ${wanted} would be rejected)`;
            }
            if (v !== wanted) text = v.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
          }
          const typed = text;
          return typeInto(amountInput, typed).then(() => {
            clicked.push(`type ${typed}${note}`);
            typedValue = amountInput ? String(amountInput.value) : null;
          });
        }
        return pressButton(s.el).then(() => {
          clicked.push(s.label);
        });
      });
    }
    return chain.then(() => ({
      ok: true,
      message: `Clicked: ${clicked.join(" \u2192 ")}`,
      clicked,
      plan: planLabels,
      available,
      presets,
      scanned,
      probe,
      adjustment,
      typedValue
    })).catch((err) => ({
      // A throw partway through leaves whatever was already clicked reported,
      // so the halt message says how far it got rather than just that it
      // failed. Half a raise is a thing the operator has to know about.
      ok: false,
      message: `${String(err && err.message || err)} (clicked so far: ${clicked.join(" \u2192 ") || "nothing"})`,
      clicked,
      plan: planLabels,
      available,
      presets,
      scanned,
      probe
    }));
  } catch (err) {
    return {
      ok: false,
      message: String(err && err.message || err),
      clicked: [],
      plan: [],
      available: [],
      presets: [],
      scanned: 0,
      probe: []
    };
  }
}
function idleFn(p) {
  let rngState = p.seed >>> 0 || 2654435769;
  const rnd = () => {
    rngState = rngState + 1831565813 | 0;
    let t = Math.imul(rngState ^ rngState >>> 15, 1 | rngState);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const between = (lo, hi) => hi <= lo ? lo : lo + rnd() * (hi - lo);
  try {
    const w = Math.max(200, window.innerWidth || 1280);
    const hgt = Math.max(200, window.innerHeight || 720);
    let x = between(w * 0.15, w * 0.85);
    let y = between(hgt * 0.15, hgt * 0.85);
    const tx = between(w * 0.15, w * 0.85);
    const ty = between(hgt * 0.15, hgt * 0.85);
    const bow = between(-0.18, 0.18);
    const moves = Math.max(1, Math.min(40, p.moves));
    let done = 0;
    return new Promise((resolve) => {
      const step = () => {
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
            new MouseEvent("mousemove", {
              bubbles: true,
              cancelable: false,
              composed: true,
              clientX: px,
              clientY: py,
              button: 0,
              buttons: 0,
              view: window
            })
          );
        } catch {
        }
        setTimeout(step, between(p.minMs, p.maxMs));
      };
      setTimeout(step, between(p.minMs, p.maxMs));
    });
  } catch (err) {
    return { ok: false, moves: 0, message: String(err && err.message || err) };
  }
}
function idleSource(profile) {
  return `(${injectedSource(idleFn, "idle")})(${JSON.stringify(profile)})`;
}
function actionSource(plan) {
  const patterns = {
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
    allIn: ALL_IN_RE.source
  };
  return `(${injectedSource(actFn, "act")})(${JSON.stringify(plan)}, ${JSON.stringify(patterns)})`;
}
var injectedFns = { act: actFn, idle: idleFn };
export {
  actionSource,
  idleSource,
  injectedFns
};
