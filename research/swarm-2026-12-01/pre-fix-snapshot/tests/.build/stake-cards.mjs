// shared/stake/cards.ts
var RANK_MAX_COORD = 13;
var BODY_MIN_COORD = 41;
function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
function maxCoord(d) {
  let max = 0;
  const re = /-?\d+(?:\.\d+)?/g;
  let m;
  while ((m = re.exec(d)) !== null) {
    const v = Math.abs(parseFloat(m[0]));
    if (v > max) max = v;
  }
  return max;
}
function fingerprintSvg(svg) {
  if (!svg) return null;
  const clean = svg.replace(/\sid="[^"]*"/g, "").replace(/url\(#[^)]*\)/g, "url(#)");
  const rank = [];
  const suit = [];
  const re = /<path[^>]*\sd="([^"]+)"/g;
  let m;
  while ((m = re.exec(clean)) !== null) {
    const d = m[1].replace(/\s+/g, " ").trim();
    const max = maxCoord(d);
    if (max >= BODY_MIN_COORD) continue;
    if (max < RANK_MAX_COORD) rank.push(d);
    else suit.push(d);
  }
  if (rank.length === 0 && suit.length === 0) return null;
  const colours = clean.match(/fill="(#[0-9A-Fa-f]{6})"/g) ?? [];
  const ink = colours.map((c) => c.slice(7, 14).toUpperCase()).find((c) => c !== "#FFFFFF") ?? "";
  return { rank: hashString(rank.join("|")), suit: hashString(suit.join("|")), colour: ink };
}
var RANKS = "23456789TJQKA";
var SUITS = "cdhs";
function emptyBook() {
  return { ranks: {}, suits: {} };
}
function resolveCard(fp, book) {
  const r = book.ranks[fp.rank];
  const s = book.suits[fp.suit];
  return {
    card: r && s ? `${r}${s}` : null,
    rankKnown: !!r,
    suitKnown: !!s,
    fingerprint: fp
  };
}
function bookProgress(book) {
  const known = new Set(Object.values(book.ranks));
  const knownSuits = new Set(Object.values(book.suits));
  const missingRanks = [...RANKS].filter((r) => !known.has(r));
  const missingSuits = [...SUITS].filter((s) => !knownSuits.has(s));
  return {
    ranks: known.size,
    suits: knownSuits.size,
    complete: missingRanks.length === 0 && missingSuits.length === 0,
    missingRanks,
    missingSuits
  };
}
export {
  RANKS,
  SUITS,
  bookProgress,
  emptyBook,
  fingerprintSvg,
  hashString,
  maxCoord,
  resolveCard
};
