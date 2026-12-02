// shared/recording.ts
function mayTakeSession(open, by) {
  if (open === null) return true;
  return !(by === "assistant" && open === "autopilot");
}
export {
  mayTakeSession
};
