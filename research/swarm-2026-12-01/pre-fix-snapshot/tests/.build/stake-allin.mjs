// shared/stake/labels.ts
var AMOUNT = "\\s*[$\u20AC\xA3]?\\s*[0-9.,]*$";
var FOLD_RE = new RegExp("^fold" + AMOUNT, "i");
var CHECK_RE = new RegExp("^check" + AMOUNT, "i");
var CALL_RE = new RegExp("^call" + AMOUNT, "i");
var RAISE_RE = new RegExp("^(raise|bet|all[\\s-]?in)" + AMOUNT, "i");
var ALL_IN_RE = new RegExp("^all[\\s-]?in" + AMOUNT, "i");
var ACTION_RE = new RegExp("^(fold|check|call|bet|raise|all[\\s-]?in)" + AMOUNT, "i");
var CALL_ZERO_RE = /^call\s*[$€£]?\s*0+([.,]0+)?$/i;

// shared/stake/allin.ts
function passiveInstead(want, why, decision, table, plan) {
  const has = (re) => table.buttons.some((b) => re.test(b));
  const canCall = has(CALL_RE) && !has(CALL_ZERO_RE);
  const canCheck = has(CHECK_RE) || has(CALL_ZERO_RE);
  const priced = `${(decision.equity * 100).toFixed(1)}% equity against a ${(decision.requiredEquity * 100).toFixed(0)}% price`;
  const wanted = `wanted to ${want.toLowerCase()} but ${why}`;
  if (canCall && plan && want !== "BET" && plan.stackBehindBB > 0 && plan.plannedSizeBB >= plan.stackBehindBB * 0.9) {
    return {
      action: "CALL",
      sizeBB: table.toCallBB,
      note: `${wanted}. The ${plan.plannedSizeBB.toFixed(1)}bb it wanted in is the stack (${plan.stackBehindBB.toFixed(1)}bb behind), and calling ${table.toCallBB.toFixed(1)}bb puts the same chips in \u2014 calling as chosen rather than re-pricing it.`
    };
  }
  if (canCall) {
    const call = decision.equity >= decision.requiredEquity;
    return {
      action: call ? "CALL" : "FOLD",
      sizeBB: call ? table.toCallBB : 0,
      note: `${wanted}. ${priced}, so ${call ? "calling" : "folding"} instead.`
    };
  }
  if (canCheck) {
    return {
      action: "CHECK",
      sizeBB: 0,
      note: `${wanted} \u2014 checking rather than passing up a free card.`
    };
  }
  return {
    action: "FOLD",
    sizeBB: 0,
    note: `${wanted}, and there is no call on the bar either. Folding.`
  };
}
function shoveStandsIn(plannedSizeBB, shoveToBB, stackBehindBB) {
  if (!(shoveToBB > 0)) return false;
  if (plannedSizeBB >= shoveToBB * 0.9) return true;
  if (shoveToBB - plannedSizeBB <= 1) return true;
  return stackBehindBB > 0 && plannedSizeBB >= stackBehindBB * 0.9;
}
function commitsStack(i) {
  if (i.action === "ALL-IN") return "all-in";
  if (i.action === "CALL") return i.stackBehindBB > 0 && i.toCallBB >= i.stackBehindBB * 0.98 ? "call" : null;
  if (i.action !== "BET" && i.action !== "RAISE") return null;
  if (i.preset !== null) {
    const p = (i.presetsOnScreen ?? []).find((x) => x.label === i.preset);
    if (p?.allIn || ALL_IN_RE.test(i.preset) || /^max$/i.test(i.preset.trim())) return "preset";
  }
  if (i.stackBehindBB > 0 && i.sizeBB >= i.stackBehindBB * 0.98) return "size";
  return null;
}
export {
  commitsStack,
  passiveInstead,
  shoveStandsIn
};
