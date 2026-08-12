// Session hand history. Kept separate from the settings store so a corrupt
// history file can never take app config down with it (kryptguidelines §5.9).
//
// Nothing leaves the machine. This exists so a session can be reviewed after
// the fact — which spots the engine liked, how often its reads were confident,
// and whether following it actually tracked the EV it predicted.

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { HandRecord, SessionStats } from '@shared/types';
import { logger } from './logger';

const CAP = 2000;

let records: HandRecord[] = [];
let loaded = false;

function file(): string {
  return path.join(app.getPath('userData'), 'hands.json');
}

function ensure(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8')) as { hands?: HandRecord[] };
    records = Array.isArray(raw.hands) ? raw.hands : [];
  } catch {
    records = [];
  }
}

/**
 * Write the history out, coalescing bursts.
 *
 * `add()` runs once per hand the autopilot plays, and each call stringified the
 * entire 2000-record array and wrote it synchronously on the main thread. The
 * trailing debounce turns a long run's thousands of full rewrites into one every
 * couple of seconds, and `flush()` exists so quitting, clearing and editing a
 * record are still immediate.
 */
const PERSIST_DEBOUNCE_MS = 2000;
let timer: NodeJS.Timeout | null = null;

function schedulePersist(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    persist();
  }, PERSIST_DEBOUNCE_MS);
}

/** Write immediately, cancelling any pending debounce so it cannot write twice. */
function persistNow(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  persist();
}

/** Write now if anything is pending. Called on quit. */
export function flush(): void {
  if (timer) persistNow();
}

function persist(): void {
  try {
    const f = file();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = `${f}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ hands: records }), 'utf8');
    fs.renameSync(tmp, f);
  } catch (err) {
    logger.warn(`[history] could not persist: ${(err as Error).message}`);
  }
}

export function add(record: HandRecord): void {
  ensure();
  records.unshift(record);
  if (records.length > CAP) records.length = CAP;
  schedulePersist();
}

export function list(limit = 200): HandRecord[] {
  ensure();
  return records.slice(0, limit);
}

export function markFollowed(id: string, followed: boolean): HandRecord | null {
  ensure();
  const r = records.find((x) => x.id === id);
  if (!r) return null;
  r.followed = followed;
  persistNow();
  return r;
}

export function clear(): void {
  ensure();
  records = [];
  persistNow();
}

/** Aggregate stats over the most recent `limit` hands. */
export function stats(limit = 500): SessionStats {
  ensure();
  const slice = records.slice(0, limit);
  if (slice.length === 0) {
    return { hands: 0, byAction: {}, avgEquity: 0, avgEv: 0, avgConfidence: 0, followedRate: null };
  }

  const byAction: Record<string, number> = {};
  let eq = 0;
  let ev = 0;
  let conf = 0;
  let answered = 0;
  let followed = 0;

  for (const r of slice) {
    byAction[r.action] = (byAction[r.action] ?? 0) + 1;
    eq += r.equity;
    ev += r.ev;
    conf += r.confidence;
    if (r.followed === true || r.followed === false) {
      answered++;
      if (r.followed) followed++;
    }
  }

  return {
    hands: slice.length,
    byAction,
    avgEquity: eq / slice.length,
    avgEv: ev / slice.length,
    avgConfidence: conf / slice.length,
    followedRate: answered > 0 ? followed / answered : null,
  };
}
