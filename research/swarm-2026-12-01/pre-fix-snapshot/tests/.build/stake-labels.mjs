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
var SIT_OUT_TOGGLE_RE = /^sit\s*out(\s*next\s*hand)?$/i;
var CONFIRM_FOLD_RE = /are\s+you\s+sure.*\bfold\b/i;
var DEAL_ACCEPT_RE = /^(run\s*it\s*(twice|thrice|[2-9]\s*times?)|run\s*(twice|thrice|[2-9]\s*times?)|accept(\s*deal)?|agree)$/i;
var DEAL_DECLINE_RE = /^(decline(\s*deal)?|reject|run\s*(it\s*)?once|no\s*deal)$/i;
var TABLE_URL_SIGNATURE = /\/d\/\?[^#]*[?&]?tableId=\d/i;
function amountOf(label) {
  const m = /([0-9][0-9.,]*)/.exec(label.replace(/,/g, ""));
  if (!m) return null;
  const v = parseFloat(m[1]);
  return Number.isFinite(v) ? v : null;
}
export {
  ACTION_RE,
  ALL_IN_RE,
  CALL_RE,
  CALL_ZERO_RE,
  CHECK_RE,
  CONFIRM_FOLD_RE,
  DEAL_ACCEPT_RE,
  DEAL_DECLINE_RE,
  FOLD_RE,
  OPEN_RE,
  PRESET_RE,
  RAISE_RE,
  SIT_BACK_RE,
  SIT_OUT_TOGGLE_RE,
  TABLE_URL_SIGNATURE,
  amountOf
};
