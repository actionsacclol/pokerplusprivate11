// shared/stake/venue.ts
function siteOf(pageUrl) {
  if (!pageUrl) return "unknown";
  const host = /^[a-z]+:\/\/([^/?#]+)/i.exec(pageUrl)?.[1]?.toLowerCase() ?? "";
  if (/(^|\.)stake\.us$/.test(host)) return "stake.us";
  if (/(^|\.)stake\.com$/.test(host)) return "stake.com";
  return "unknown";
}
function currencyOf(pageUrl, frameUrl) {
  const path = frameUrl ?? "";
  if (/\/stakepoker(sc|gc)\b/i.test(path)) {
    const which = /\/stakepoker(sc|gc)\b/i.exec(path)[1].toLowerCase();
    return { currency: which === "sc" ? "sc" : "gc", currencyVia: "frame-path" };
  }
  if (siteOf(pageUrl) === "stake.com") return { currency: "real", currencyVia: "site" };
  return { currency: null, currencyVia: null };
}
function venueOf(pageUrl, frameUrl) {
  const site = siteOf(pageUrl);
  const { currency, currencyVia } = currencyOf(pageUrl, frameUrl);
  return {
    site,
    currency,
    currencyVia,
    playMoney: currency === null ? null : currency === "gc",
    pageUrl,
    frameUrl
  };
}
function looksLikePlayMoney(bigBlind, stacks) {
  if (!(bigBlind > 0)) return false;
  if (bigBlind <= 2) return false;
  const real = stacks.filter((s) => s > 0);
  if (real.length < 3) return false;
  const identical = real.every((s) => Math.abs(s - real[0]) < 1e-9);
  return identical && real[0] >= 1e3;
}
export {
  currencyOf,
  looksLikePlayMoney,
  siteOf,
  venueOf
};
