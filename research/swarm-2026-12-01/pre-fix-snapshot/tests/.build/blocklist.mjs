// electron/system/blocklist.ts
function normaliseName(name) {
  return name.trim().toLowerCase();
}
var HIDDEN_BLOCKS = new Set(["flippedpro"].map(normaliseName));
function matchBlockedOpponent(seats, userBlocked) {
  const user = new Set(userBlocked.map(normaliseName).filter((n) => n.length > 0));
  for (const seat of seats) {
    if (seat.hero || seat.empty || !seat.dealtIn) continue;
    const name = normaliseName(seat.name);
    if (!name) continue;
    if (user.has(name)) {
      return { message: `${seat.name.trim()} is on your block list \u2014 stopping rather than playing against them.`, hidden: false };
    }
    if (HIDDEN_BLOCKS.has(name)) {
      return { message: "A player at this table is one the autopilot will not play against \u2014 stopping.", hidden: true };
    }
  }
  return null;
}
export {
  matchBlockedOpponent,
  normaliseName
};
