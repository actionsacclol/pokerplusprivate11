// shared/stake/labels.ts
var AMOUNT = "\\s*[$\u20AC\xA3]?\\s*[0-9.,]*$";
var FOLD_RE = new RegExp("^fold" + AMOUNT, "i");
var CHECK_RE = new RegExp("^check" + AMOUNT, "i");
var CALL_RE = new RegExp("^call" + AMOUNT, "i");
var RAISE_RE = new RegExp("^(raise|bet|all[\\s-]?in)" + AMOUNT, "i");
var ALL_IN_RE = new RegExp("^all[\\s-]?in" + AMOUNT, "i");
var ACTION_RE = new RegExp("^(fold|check|call|bet|raise|all[\\s-]?in)" + AMOUNT, "i");
var CALL_ZERO_RE = /^call\s*[$€£]?\s*0+([.,]0+)?$/i;
function amountOf(label) {
  const m = /([0-9][0-9.,]*)/.exec(label.replace(/,/g, ""));
  if (!m) return null;
  const v = parseFloat(m[1]);
  return Number.isFinite(v) ? v : null;
}

// shared/stake/price.ts
function readPot(readout, streetBets) {
  return Math.max(readout, streetBets);
}
function readPrice({ buttons, ours, maxBet, heroBet }) {
  const live = buttons.filter((b) => !b.disabled).map((b) => b.label);
  const callBtn = live.find((l) => CALL_RE.test(l));
  const callable = live.some((l) => CALL_RE.test(l) && !CALL_ZERO_RE.test(l));
  const checkable = live.some((l) => CHECK_RE.test(l) || CALL_ZERO_RE.test(l));
  const foldable = live.some((l) => FOLD_RE.test(l));
  const labelled = callBtn ? amountOf(callBtn) : null;
  const derived = Math.max(0, maxBet - heroBet);
  let toCall;
  let source;
  if (labelled !== null) {
    toCall = labelled;
    source = "call-button";
  } else if (checkable && !callable) {
    toCall = 0;
    source = "check-button";
  } else {
    toCall = derived;
    source = "bets";
  }
  let blocking = null;
  if (ours) {
    const seen = buttons.map((b) => b.label).join(", ") || "none";
    if (toCall <= 0 && callable && !checkable) {
      blocking = `The client is offering a Call but the price read as zero \u2014 the action bar was not parsed correctly. Buttons seen: ${seen}.`;
    }
    if (toCall > 0 && !callable && !checkable && !foldable) {
      blocking = `A price of ${toCall} was read but no action button on screen accounts for it. Buttons seen: ${seen}.`;
    }
  }
  return { toCall, source, blocking };
}
function readBlinds(smallBlind, bigBlind) {
  if (smallBlind === null || bigBlind === null) return null;
  if (!Number.isFinite(smallBlind) || !Number.isFinite(bigBlind)) return null;
  if (!(smallBlind > 0) || !(bigBlind > smallBlind)) return null;
  const ratio = bigBlind / smallBlind;
  if (ratio < 1.5 || ratio > 3) return null;
  return { smallBlind, bigBlind };
}
function resolveStake(now, last, tableId) {
  if (now) return { stake: now, carried: false };
  if (last && last.tableId === tableId) {
    return { stake: { smallBlind: last.smallBlind, bigBlind: last.bigBlind }, carried: true };
  }
  return { stake: null, carried: false };
}
export {
  readBlinds,
  readPot,
  readPrice,
  resolveStake
};
