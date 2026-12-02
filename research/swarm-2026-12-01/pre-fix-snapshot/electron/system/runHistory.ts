/**
 * Every autopilot run, with a start, an end, and what happened in between.
 *
 * This exists because none of the three things that already recorded a run
 * answered the question anybody actually asks after one. `handHistory` is
 * per-hand and, until now, was never written by the autopilot at all. The
 * recorder's JSONL is complete but forensic — hundreds of thousands of lines
 * across a session, opened with a text editor, never a UI. And `engine.runLog`
 * is a 500-entry ring buffer that dies with the process.
 *
 * So a six-hour run left nothing you could point at and say "that was a run".
 * This is that row: when it started, when it stopped, why it stopped, and the
 * tallies as they stood at the end.
 *
 * The file is small by construction — one object per run, not per hand — so it
 * is written whole on each change rather than debounced like the hand history.
 * A run starts and stops a handful of times an hour; there is no burst to
 * coalesce.
 */

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { RunRecord } from '@shared/types';
import { logger } from './logger';

/** Runs kept. Well past a year of ordinary use, and the file stays tiny. */
const CAP = 500;

let runs: RunRecord[] | null = null;

function file(): string {
  return path.join(app.getPath('userData'), 'runs.json');
}

function ensure(): void {
  if (runs) return;
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8').replace(/^﻿/, '')) as { runs?: RunRecord[] };
    runs = Array.isArray(raw.runs) ? raw.runs : [];
  } catch {
    runs = [];
  }

  // Close anything left open by a run the app did not survive. Without this a
  // crashed or force-quit session stays "running" in the list for good — and
  // worse, it would be indistinguishable from the run happening right now.
  // The end time is unknowable, so it is left null and the row says why.
  for (const r of runs) {
    if (r.endedAt === null && r.stopKind === null) {
      r.stopKind = 'interrupted';
      r.stopMessage = 'The app closed before this run was stopped.';
    }
  }
}

function persist(): void {
  try {
    const f = file();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = `${f}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ runs }), 'utf8');
    fs.renameSync(tmp, f);
  } catch (err) {
    logger.warn(`[runs] could not persist: ${(err as Error).message}`);
  }
}

/**
 * Open a run. `id` is the recorder's session id so the two line up.
 *
 * Returns nothing useful on purpose: the caller already holds the id, and a
 * run that failed to be written down is not a reason to refuse to play.
 */
export function begin(run: {
  id: string;
  startedAt: number;
  startStackBB: number;
  chipsPerBB: number;
  seats: number;
  blinds: string;
}): void {
  ensure();
  runs!.unshift({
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
    stopMessage: null,
  });
  if (runs!.length > CAP) runs!.length = CAP;
  persist();
  logger.info(`[runs] run ${run.id} started`);
}

/**
 * Close the run with that id, writing the final tallies.
 *
 * Matched by id rather than "the newest one" so a stop that arrives after the
 * next run has already begun cannot overwrite the wrong row. Silently does
 * nothing if the id is unknown — the alternative is inventing a run that was
 * never started.
 */
export function finish(
  id: string,
  final: {
    endedAt: number;
    hands: number;
    actions: number;
    endStackBB: number;
    netBB: number;
    chipsPerBB: number;
    breaksTaken: number;
    mixedActions: number;
    stopKind: string;
    stopMessage: string;
  },
): void {
  ensure();
  const r = runs!.find((x) => x.id === id);
  if (!r) return;
  r.endedAt = final.endedAt;
  r.hands = final.hands;
  r.actions = final.actions;
  r.endStackBB = final.endStackBB;
  r.netBB = final.netBB;
  // Only overwrite once it is known: the blinds are often unread at the moment
  // a run starts, and a later read is better than the zero it began with.
  if (final.chipsPerBB > 0) r.chipsPerBB = final.chipsPerBB;
  r.breaksTaken = final.breaksTaken;
  r.mixedActions = final.mixedActions;
  r.stopKind = final.stopKind;
  r.stopMessage = final.stopMessage;
  persist();
  logger.info(
    `[runs] run ${id} ended — ${final.hands} hands, ${final.actions} actions, ` +
      `${final.netBB >= 0 ? '+' : ''}${final.netBB.toFixed(1)}bb, ${final.stopKind}`,
  );
}

/**
 * Keep the open run's tallies current.
 *
 * So a run in progress shows real numbers rather than the zeros it was created
 * with, and so a crash leaves behind roughly where it got to instead of nothing.
 * Cheap: the caller throttles this to once a hand, and the file holds one object
 * per run.
 */
export function progress(
  id: string,
  tallies: { hands: number; actions: number; endStackBB: number; netBB: number; chipsPerBB: number },
): void {
  ensure();
  const r = runs!.find((x) => x.id === id);
  if (!r || r.endedAt !== null) return;
  r.hands = tallies.hands;
  r.actions = tallies.actions;
  r.endStackBB = tallies.endStackBB;
  r.netBB = tallies.netBB;
  if (tallies.chipsPerBB > 0) r.chipsPerBB = tallies.chipsPerBB;
  persist();
}

export function list(limit = 100): RunRecord[] {
  ensure();
  return runs!.slice(0, limit);
}

export function clear(): void {
  ensure();
  runs = [];
  persist();
}
