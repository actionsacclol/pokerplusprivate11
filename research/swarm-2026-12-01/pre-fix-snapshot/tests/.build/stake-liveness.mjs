// shared/stake/liveness.ts
function markFoldedByMissingCards(seats) {
  const hero = seats.find((s) => s.hero);
  if (!hero || hero.cards.length !== 2) return 0;
  let marked = 0;
  for (const s of seats) {
    if (s.hero || s.empty || s.folded || !s.dealtIn) continue;
    if (s.cards.length + s.faceDown > 0) continue;
    s.folded = true;
    marked++;
  }
  return marked;
}
function liveVillains(seats) {
  return seats.filter((s) => s.dealtIn && !s.hero && !s.folded);
}
export {
  liveVillains,
  markFoldedByMissingCards
};
