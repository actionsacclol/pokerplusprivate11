// shared/mcp/units.ts
function r2(n) {
  return Math.round(n * 100) / 100;
}
var CHIP_KEYS = /* @__PURE__ */ new Set(["chipsPerBB", "blinds", "stake", "smallBlind", "bigBlind", "bb", "amount"]);
function stripChips(v) {
  if (Array.isArray(v)) return v.map(stripChips);
  if (v && typeof v === "object") {
    const out = {};
    for (const [k, x] of Object.entries(v)) if (!CHIP_KEYS.has(k)) out[k] = stripChips(x);
    return out;
  }
  return v;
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
function bbText(text, chipsPerBB) {
  if (!(chipsPerBB > 0)) return text;
  const bb = (chips) => String(r2(parseFloat(chips.replace(/,/g, "")) / chipsPerBB));
  return text.replace(/\b(fold|check|call|raise|bet|all[\s-]?in)\s*[$€£]?\s*([0-9](?:[0-9.,]*[0-9])?)/gi, (_, v, n) => `${v} ${bb(n)}bb`).replace(/(minimum (?:bet|raise) is |minimum; |maximum; )([0-9](?:[0-9.,]*[0-9])?)/gi, (_, p, n) => `${p}${bb(n)}bb`).replace(/([0-9](?:[0-9.,]*[0-9])?)( was chosen| would be rejected)/gi, (_, n, s) => `${bb(n)}bb${s}`).replace(/"([0-9](?:[0-9.,]*[0-9])?)"/g, (_, n) => `"${bb(n)}bb"`).replace(/(^|→ |: )([0-9](?:[0-9.,]*[0-9])?)(?= →|$)/g, (_, p, n) => `${p}${bb(n)}bb`);
}
export {
  actionView,
  bbText,
  stripChips
};
