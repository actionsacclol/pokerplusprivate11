/**
 * The session recorder: everything the loop did, written down as it happens.
 *
 * The run log already in `engine.ts` is a ring buffer for the UI — five hundred
 * entries, in memory, gone on restart. That is the right shape for "what just
 * happened" and the wrong shape for "why did we lose four buy-ins on Tuesday".
 * This is the other one: append-only JSONL on disk, one file per session, one
 * line per event, never truncated.
 *
 * JSONL rather than JSON because a session that ends in a crash still has to
 * be readable. A half-written array is not parseable at all; a half-written
 * JSONL file is every line but the last.
 *
 * And written synchronously, through a held descriptor, rather than through a
 * write stream. A stream buffers in the process, so the lines still in the
 * buffer when something goes badly wrong are precisely the ones describing
 * what went wrong — the file would be reliable about everything except the
 * only part anybody opens it for. `writeSync` hands each line to the operating
 * system as it happens: a crashed process loses nothing, and only the machine
 * losing power can take the tail. At a few events a second the cost does not
 * register.
 *
 * The rule for what goes in: enough to reconstruct the decision without the
 * table in front of you. That means the spot, the numbers behind it, the line
 * chosen, what was actually clicked, and — the part that is usually missing
 * when you need it most — what the table looked like when something went
 * wrong.
 */

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { DomTable } from '@shared/types';
import { mayTakeSession, type RecorderOwner } from '@shared/recording';
import { logger } from './logger';

export type { RecorderOwner };

export type RecordKind =
  | 'session-start'
  | 'session-end'
  | 'hand'
  | 'decision'
  | 'action'
  | 'deal-option'
  | 'skip'
  | 'error'
  | 'stop'
  | 'observation'
  // Money that moved outside a hand — a top-up or an unexplained drop. Its own
  // kind rather than an observation so no result query can sum one in.
  | 'rebuy'
  // The table's hand history, everybody included, rebuilt from the reads by
  // shared/handHistory.ts: the roster at the deal, one `act` per seat per
  // decision with its size and think time, cards shown, and every seat's
  // result plus the rake when the pot is awarded.
  | 'hand-start'
  | 'act'
  | 'cards'
  | 'hand-end'
  // What the Any Site reader said about its own reads while this session ran —
  // a warning appearing or clearing, a read that failed, a press it refused.
  // Mirrored from the site journal (siteJournal.ts) so a hand can be lined up
  // against the read that priced it. `what` names the event.
  | 'reader-note'
  // The session limits changed mid-run and settled: what is enforced from
  // here on. session-start carries the limits the run began with.
  | 'limits';

export interface RecordEntry {
  /** Epoch milliseconds. */
  at: number;
  /** Milliseconds since the session began — easier to scan than wall clock. */
  t: number;
  kind: RecordKind;
  /** Monotonic within the session, so ordering survives equal timestamps. */
  seq: number;
  [key: string]: unknown;
}

let fd: number | null = null;
let framesFd: number | null = null;
let sessionId = '';
let startedAt = 0;
let seq = 0;
let frameCount = 0;
let snapshotCount = 0;
/** Which half of the app opened the open session. See `mayTakeSession`. */
let owner: RecorderOwner = 'autopilot';

function root(): string {
  return path.join(app.getPath('userData'), 'sessions');
}

/** `2026-08-08T21-14-07` — sortable, and legal on Windows. */
function stamp(d: Date): string {
  const p = (n: number, w = 2): string => String(n).padStart(w, '0');
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T` +
    `${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`
  );
}

export function isRecording(): boolean {
  return fd !== null;
}

export function currentSession(): { id: string; dir: string; startedAt: number } | null {
  return fd !== null ? { id: sessionId, dir: path.join(root(), sessionId), startedAt } : null;
}

/**
 * Open a new session file. Safe to call when one is already open — the old one
 * is closed first, so a restart never interleaves two runs into one file.
 *
 * Except where the open session outranks the caller: see `RecorderOwner`. An
 * advisor start joins the autopilot's session and returns its id rather than
 * replacing it.
 */
export function start(meta: Record<string, unknown> = {}, by: RecorderOwner = 'autopilot'): string | null {
  if (!mayTakeSession(fd === null ? null : owner, by)) {
    logger.info(`[recorder] autopilot is already recording to ${sessionId} — advising into that session`);
    return sessionId;
  }
  stop({ reason: 'superseded by a new session' }, by);
  owner = by;

  const now = new Date();
  sessionId = stamp(now);
  startedAt = now.getTime();
  seq = 0;
  snapshotCount = 0;

  try {
    const dir = path.join(root(), sessionId);
    fs.mkdirSync(dir, { recursive: true });
    fd = fs.openSync(path.join(dir, 'session.jsonl'), 'a');
  } catch (err) {
    logger.warn(`[recorder] could not open a session file: ${(err as Error).message}`);
    fd = null;
    return null;
  }

  // Frames go in their own file, not into session.jsonl.
  //
  // There are two or three orders of magnitude between them: a long run writes
  // a few thousand decisions and a few hundred thousand frames. Interleaved,
  // the decision log — the thing anybody actually opens — becomes a needle in
  // a haystack of table states, and every grep over it pays for the frames.
  // Separate files, one `seq` space, so a frame still joins to the decision it
  // preceded.
  try {
    framesFd = fs.openSync(path.join(root(), sessionId, 'frames.jsonl'), 'a');
  } catch (err) {
    // Losing the frames is survivable; losing the session over them is not.
    logger.warn(`[recorder] could not open the frame file: ${(err as Error).message}`);
    framesFd = null;
  }

  // Stamp the build that is actually playing, not the one that later exports.
  //
  // Without this there is no way to tell which version recorded a session: the
  // export writes a single top-level `appVersion` at export time, so every
  // session in a file reads the same number whatever built it. On 2026-08-16
  // that made an unanswerable question out of a simple one — Alnsolis came back
  // 0.4% corrupt and CrapsCruz713 40.8% on the same nominal 1.4.1, and nothing
  // in either file could say whether the stack-read fix had shipped to them or
  // had shipped and failed. A fix nobody can confirm delivered gets re-diagnosed
  // every time its symptom reappears.
  write('session-start', {
    sessionId,
    appVersion: app.getVersion(),
    electron: process.versions.electron,
    platform: process.platform,
    ...meta,
  });
  logger.info(`[recorder] recording to sessions/${sessionId}/session.jsonl`);
  return sessionId;
}

export function stop(meta: Record<string, unknown> = {}, by: RecorderOwner = 'autopilot'): void {
  if (fd === null) return;
  // Switching the advisor off is not a reason to stop the autopilot's
  // recording. It used to be, and those runs end mid-session under "stopped
  // listening" with the rest of their hands nowhere. See `mayTakeSession`.
  if (!mayTakeSession(owner, by)) {
    logger.info(`[recorder] leaving ${sessionId} open — it belongs to the autopilot, not the advisor`);
    return;
  }
  write('session-end', { ...meta, frames: frameCount });
  try {
    fs.closeSync(fd);
  } catch {
    /* already gone */
  }
  fd = null;
  if (framesFd !== null) {
    try {
      fs.closeSync(framesFd);
    } catch {
      /* already gone */
    }
    framesFd = null;
  }
}

export function write(kind: RecordKind, data: Record<string, unknown>): void {
  if (fd === null) return;
  const at = Date.now();
  // Caller data first, so the four fixed fields always win. `halt()` passes a
  // `kind` of its own ("action-failed", "stop-win") and with the spread last it
  // overwrote the record's own kind — every stop in the logs is filed under a
  // kind that is not in `RecordKind` at all.
  const entry: RecordEntry = { ...data, at, t: at - startedAt, kind, seq: seq++ };
  try {
    fs.writeSync(fd, `${JSON.stringify(entry)}\n`);
  } catch (err) {
    // A write failure must never take the loop down with it. Losing the log of
    // a session is bad; losing the session because of the log is worse — so
    // recording stops and the hand carries on.
    logger.warn(`[recorder] write failed, recording stopped: ${(err as Error).message}`);
    try {
      fs.closeSync(fd);
    } catch {
      /* nothing left to do */
    }
    fd = null;
  }
}

/**
 * The whole table, every pass, to `frames.jsonl`.
 *
 * The event log above records the moments this app *decided* something. That is
 * the wrong shape for studying the other players: almost everything they do
 * happens on passes where hero has no decision to make, and the old log threw
 * all of it away. Nine seats sampled every ~900ms is a complete record of the
 * table — who bet what, when they folded, what was turned over at showdown —
 * from which any statistic can be recomputed later, including ones nobody has
 * thought of yet.
 *
 * That last part is the point. Derived counters can only ever answer the
 * questions they were written for, and the four sessions before this one showed
 * what happens when the derivation is quietly broken: the raw numbers were
 * gone, so there was nothing to recompute from. Frames are the insurance.
 *
 * Written flat and short-keyed. At roughly 40-70 frames a hand this is the
 * bulk of what a long session writes, and the difference between a 300MB run
 * and a 900MB one is entirely in how these lines are spelled.
 */
export function frame(table: DomTable): void {
  if (framesFd === null) return;
  const at = Date.now();

  const line = {
    at,
    t: at - startedAt,
    // Shares the event log's counter, so a frame can be placed either side of
    // any decision without comparing wall-clock times.
    seq: seq++,
    f: frameCount++,
    st: table.turn,
    b: table.board,
    p: r2(table.potBB),
    c: r2(table.toCallBB),
    bb: table.bigBlind,
    // Seats as fixed-order tuples rather than objects: nine repetitions of the
    // same eight key names, a few hundred thousand times, is most of the file.
    // [name, stackBB, betBB, betSource, lastAction, flags, position, cards]
    s: table.seats.map((s) => [
      s.name,
      r2(s.stackBB),
      r2(s.betBB),
      s.betSource,
      s.lastAction,
      (s.empty ? 'e' : '') +
        (s.folded ? 'f' : '') +
        (s.dealtIn ? 'd' : '') +
        (s.active || s.onClock ? 'a' : '') +
        (s.dealer ? 'D' : '') +
        (s.hero ? 'h' : ''),
      s.position,
      s.cards.length ? s.cards : 0,
    ]),
    // Present only when something bet-shaped went unclaimed, which is rare and
    // is exactly the case worth having on the record.
    ...(table.betCandidates.length ? { bc: table.betCandidates } : {}),
    // Likewise silent unless the client has benched us. Absent from the frames
    // of 2026-08-16, which is why reconstructing that run meant inferring the
    // sit-out from an empty seat list eleven minutes after the fact.
    ...(table.sittingOut ? { so: 1 } : {}),
    // Likewise: silent on a normal single table, loud the moment a second one
    // is mounted, so the recording says when the page stopped being what every
    // query in the extractor assumes it is.
    ...(table.tables.total === 1 && table.tables.visible === 1 ? {} : { tb: table.tables }),
  };

  try {
    fs.writeSync(framesFd, `${JSON.stringify(line)}\n`);
  } catch (err) {
    logger.warn(`[recorder] frame write failed, frames stopped: ${(err as Error).message}`);
    try {
      fs.closeSync(framesFd);
    } catch {
      /* nothing left to do */
    }
    framesFd = null;
  }
}

function r2(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/**
 * Freeze everything about a moment that went wrong.
 *
 * A log line says "the click did not land". This says what the table looked
 * like when it did not: the full DOM read, and a picture of the page. The
 * picture is not decoration — half the failures in this app are the client
 * showing something nobody anticipated, and no amount of structured logging
 * describes an unexpected modal as well as a screenshot of it does.
 *
 * `screenshot` is passed in rather than taken here so this module keeps no
 * dependency on the browser session, and so a failure to capture is just a
 * missing file rather than a failed snapshot.
 */
export async function snapshot(
  label: string,
  detail: Record<string, unknown>,
  table: DomTable | null,
  screenshot: (() => Promise<Buffer | null>) | null,
): Promise<string | null> {
  const session = currentSession();
  if (!session) return null;

  const name = `${String(++snapshotCount).padStart(3, '0')}-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
  const dir = path.join(session.dir, 'snapshots');
  const files: string[] = [];

  try {
    fs.mkdirSync(dir, { recursive: true });
    if (table) {
      fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(table, null, 2), 'utf8');
      files.push(`${name}.json`);
    }
  } catch (err) {
    logger.warn(`[recorder] could not write the table snapshot: ${(err as Error).message}`);
  }

  if (screenshot) {
    try {
      const png = await screenshot();
      if (png && png.length > 0) {
        fs.writeFileSync(path.join(dir, `${name}.png`), png);
        files.push(`${name}.png`);
      }
    } catch (err) {
      // Never fatal, and never silent — a snapshot with no picture is still
      // worth having, but you have to know the picture is missing.
      logger.warn(`[recorder] screenshot failed: ${(err as Error).message}`);
    }
  }

  write('error', { label, snapshot: name, files, ...detail });
  logger.warn(`[recorder] snapshot "${name}" saved (${files.join(', ') || 'nothing captured'})`);
  return name;
}

/** Every recorded session, newest first, for the UI. */
export interface SessionSummary {
  id: string;
  startedAt: number;
  bytes: number;
  events: number;
  snapshots: number;
  /**
   * What the table frames cost on disk. Size rather than a line count: these
   * files reach hundreds of megabytes, and no list view is worth reading one
   * into memory for. The exact count is on the session-end event.
   */
  frameBytes: number;
}

export function list(): SessionSummary[] {
  const out: SessionSummary[] = [];
  try {
    for (const id of fs.readdirSync(root())) {
      const dir = path.join(root(), id);
      const file = path.join(dir, 'session.jsonl');
      if (!fs.existsSync(file)) continue;
      const stat = fs.statSync(file);
      let events = 0;
      try {
        // Counting newlines beats parsing: these files are append-only and can
        // reach a few megabytes, and the count is only ever a rough figure in
        // a list view.
        events = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).length;
      } catch {
        /* unreadable mid-write; the size is still worth showing */
      }
      let snapshots = 0;
      try {
        snapshots = fs.readdirSync(path.join(dir, 'snapshots')).filter((f) => f.endsWith('.png')).length;
      } catch {
        /* no snapshots directory means no snapshots */
      }
      let frameBytes = 0;
      try {
        frameBytes = fs.statSync(path.join(dir, 'frames.jsonl')).size;
      } catch {
        /* sessions recorded before frames existed have none */
      }
      out.push({
        id,
        startedAt: stat.birthtimeMs || stat.mtimeMs,
        bytes: stat.size,
        events,
        snapshots,
        frameBytes,
      });
    }
  } catch {
    /* no sessions yet */
  }
  return out.sort((a, b) => b.id.localeCompare(a.id));
}

export function folder(): string {
  const dir = root();
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* the shell will report it if it truly cannot be made */
  }
  return dir;
}
