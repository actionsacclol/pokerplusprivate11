// electron/system/runHistory.ts
import fs2 from "fs";
import path2 from "path";

// tests/stubs/electron.mjs
var app = {
  getPath: (name) => {
    if (name !== "userData") throw new Error(`the stub only knows userData, not ${name}`);
    const dir = process.env.KRYPT_TEST_USERDATA;
    if (!dir) throw new Error("KRYPT_TEST_USERDATA is not set");
    return dir;
  },
  getName: () => "Krypt Poker+ (test)",
  getVersion: () => "0.0.0-test"
};

// electron/system/logger.ts
import fs from "fs";
import path from "path";
var listeners = /* @__PURE__ */ new Set();
var recent = [];
var CAP = 600;
var FILE_NAME = "krypt-poker.log";
var PREVIOUS_NAME = "krypt-poker.previous.log";
var filePath;
function resolveFile() {
  if (filePath !== void 0) return filePath;
  filePath = null;
  try {
    const dir = app.getPath("userData");
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, FILE_NAME);
    try {
      if (fs.existsSync(target)) fs.renameSync(target, path.join(dir, PREVIOUS_NAME));
    } catch {
    }
    fs.writeFileSync(
      target,
      `=== ${(/* @__PURE__ */ new Date()).toISOString()} | ${app.getName()} ${app.getVersion()} | ${process.platform} ${process.arch} | electron ${process.versions.electron} ===
`,
      "utf8"
    );
    filePath = target;
  } catch {
    filePath = null;
  }
  return filePath;
}
function toDisk(entry) {
  const target = resolveFile();
  if (!target) return;
  try {
    const stamp = new Date(entry.at).toISOString().slice(11, 23);
    fs.appendFileSync(target, `${stamp} ${entry.level.padEnd(5)} ${entry.line}
`, "utf8");
  } catch {
    filePath = null;
  }
}
function push(level, line) {
  const entry = { at: Date.now(), level, line };
  recent.push(entry);
  if (recent.length > CAP) recent.splice(0, recent.length - CAP);
  for (const l of listeners) {
    try {
      l(entry);
    } catch {
    }
  }
  toDisk(entry);
  const fn = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  fn(`[poker] ${line}`);
}
var logger = {
  info: (line) => push("info", line),
  warn: (line) => push("warn", line),
  error: (line) => push("error", line),
  subscribe: (cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  recent: () => [...recent],
  /**
   * Clear the in-memory feed only.
   *
   * The file is deliberately left alone. "Clear" is a button for tidying a
   * console you are reading; silently destroying the record a support request
   * depends on is not what anybody pressing it is asking for.
   */
  clear: () => {
    recent.length = 0;
  },
  /** Where the log is, for revealing it. Null when the file could not be opened. */
  file: () => resolveFile()
};

// electron/system/runHistory.ts
var CAP2 = 500;
var runs = null;
function file() {
  return path2.join(app.getPath("userData"), "runs.json");
}
function ensure() {
  if (runs) return;
  try {
    const raw = JSON.parse(fs2.readFileSync(file(), "utf8").replace(/^﻿/, ""));
    runs = Array.isArray(raw.runs) ? raw.runs : [];
  } catch {
    runs = [];
  }
  for (const r of runs) {
    if (r.endedAt === null && r.stopKind === null) {
      r.stopKind = "interrupted";
      r.stopMessage = "The app closed before this run was stopped.";
    }
  }
}
function persist() {
  try {
    const f = file();
    fs2.mkdirSync(path2.dirname(f), { recursive: true });
    const tmp = `${f}.tmp`;
    fs2.writeFileSync(tmp, JSON.stringify({ runs }), "utf8");
    fs2.renameSync(tmp, f);
  } catch (err) {
    logger.warn(`[runs] could not persist: ${err.message}`);
  }
}
function begin(run) {
  ensure();
  runs.unshift({
    id: run.id,
    startedAt: run.startedAt,
    endedAt: null,
    hands: 0,
    actions: 0,
    startStackBB: run.startStackBB,
    endStackBB: run.startStackBB,
    netBB: 0,
    chipsPerBB: run.chipsPerBB,
    breaksTaken: 0,
    mixedActions: 0,
    seats: run.seats,
    blinds: run.blinds,
    stopKind: null,
    stopMessage: null
  });
  if (runs.length > CAP2) runs.length = CAP2;
  persist();
  logger.info(`[runs] run ${run.id} started`);
}
function finish(id, final) {
  ensure();
  const r = runs.find((x) => x.id === id);
  if (!r) return;
  r.endedAt = final.endedAt;
  r.hands = final.hands;
  r.actions = final.actions;
  r.endStackBB = final.endStackBB;
  r.netBB = final.netBB;
  if (final.chipsPerBB > 0) r.chipsPerBB = final.chipsPerBB;
  r.breaksTaken = final.breaksTaken;
  r.mixedActions = final.mixedActions;
  r.stopKind = final.stopKind;
  r.stopMessage = final.stopMessage;
  persist();
  logger.info(
    `[runs] run ${id} ended \u2014 ${final.hands} hands, ${final.actions} actions, ${final.netBB >= 0 ? "+" : ""}${final.netBB.toFixed(1)}bb, ${final.stopKind}`
  );
}
function progress(id, tallies) {
  ensure();
  const r = runs.find((x) => x.id === id);
  if (!r || r.endedAt !== null) return;
  r.hands = tallies.hands;
  r.actions = tallies.actions;
  r.endStackBB = tallies.endStackBB;
  r.netBB = tallies.netBB;
  if (tallies.chipsPerBB > 0) r.chipsPerBB = tallies.chipsPerBB;
  persist();
}
function list(limit = 100) {
  ensure();
  return runs.slice(0, limit);
}
function clear() {
  ensure();
  runs = [];
  persist();
}
export {
  begin,
  clear,
  finish,
  list,
  progress
};
