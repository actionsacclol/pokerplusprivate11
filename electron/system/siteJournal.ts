/**
 * A standing record of what the Any Site reader was pointed at and how it went.
 *
 * The screen reader is the part of the app that runs on tables nobody here has
 * ever seen, and before this file it left almost nothing behind. A setup that
 * failed threw an error into a toast and was gone. A read warning lived in
 * memory until the next pass replaced it. A refused press was a line in a log
 * the export never included. So "it does not work on site X" arrived with no
 * way to learn which window it was, what the detector found there, which boxes
 * read as "?", or what the table looked like.
 *
 * This is the missing trail. It is written whether or not a session is being
 * recorded — most failures happen during setup, before there is one — and when
 * a session is open the same event goes into it too, so a played hand can be
 * lined up against the read that priced it.
 *
 * Two things keep it small enough to send:
 *
 *  - events are gated on change (`ChangeGate`): a warning that stands for ten
 *    minutes is one line with a count, not six thousand; and
 *  - screenshots are of the table window only, at most one per reason per
 *    minute, and only the newest `MAX_SHOTS` are kept.
 *
 * Nothing here is uploaded. The files sit in the data folder until the user
 * presses "Report a problem", which packs them into a zip they send themselves.
 */

import fs from 'node:fs';
import path from 'node:path';
import { app, nativeImage } from 'electron';
import { ChangeGate } from '@shared/diagnostics/redact';
import { logger } from './logger';
import * as recorder from './recorder';
import * as store from './settings-store';

const FILE = 'sites.jsonl';
const PREVIOUS = 'sites.previous.jsonl';
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_SHOTS = 24;
const SHOT_GAP_MS = 60_000;
/** A standing condition is restated this often, so its duration can be read off the journal. */
const RESTATE_MS = 5 * 60_000;

let dir = '';
const gate = new ChangeGate(RESTATE_MS);
const lastShot = new Map<string, number>();
let shooting = false;

export function folder(): string {
  if (!dir) dir = path.join(app.getPath('userData'), 'diagnostics');
  return dir;
}

function shotsDir(): string {
  return path.join(folder(), 'shots');
}

function append(entry: Record<string, unknown>): void {
  try {
    fs.mkdirSync(folder(), { recursive: true });
    const file = path.join(folder(), FILE);
    try {
      if (fs.statSync(file).size > MAX_BYTES) fs.renameSync(file, path.join(folder(), PREVIOUS));
    } catch {
      /* first write */
    }
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch (err) {
    // The journal exists to explain failures; it must never be one.
    logger.warn(`[journal] could not write: ${(err as Error).message}`);
  }
}

/**
 * Record one event, always.
 *
 * `kind` is what happened ("detect", "detect-failed", "activate-refused",
 * "press-refused", …); `data` is whatever explains it. Kept flat and small:
 * the reader of this file is somebody grepping a few hundred of them from
 * different users' machines.
 */
export function note(kind: string, data: Record<string, unknown> = {}): void {
  const entry = { at: Date.now(), iso: new Date().toISOString(), appVersion: app.getVersion(), kind, ...data };
  append(entry);
  // Into the session as well, when there is one. `what` rather than `kind`:
  // the record's own kind has to stay the recorder's.
  if (recorder.isRecording()) recorder.write('reader-note', { what: kind, ...data });
}

/**
 * Record a condition that is re-evaluated on every pass — the read warnings, a
 * read that keeps failing — only when it changes, and otherwise once every few
 * minutes. Returns true when this pass was written, so the caller can take a
 * screenshot on the same edge.
 */
export function noteOnChange(
  channel: string,
  signature: string,
  kind: string,
  data: Record<string, unknown> = {},
  minGapMs = 0,
): boolean {
  const repeats = gate.pass(channel, signature, Date.now(), minGapMs);
  if (repeats === null) return false;
  note(kind, repeats > 0 ? { ...data, passesSinceLastNote: repeats } : data);
  return true;
}

/** A new window or profile: every standing condition is worth stating afresh. */
export function resetGates(): void {
  gate.reset();
}

/**
 * Save a picture of the table window, for a reason.
 *
 * `grab` is handed in rather than imported so this file does not depend on the
 * reader it is describing. Fire-and-forget: a screenshot is evidence, and
 * nothing that plays a hand waits for evidence.
 */
export function shot(reason: string, grab: () => Promise<Buffer | null>): void {
  if (shooting) return;
  try {
    if (!store.load().diagnosticScreenshots) return;
  } catch {
    return;
  }
  const now = Date.now();
  if (now - (lastShot.get(reason) ?? 0) < SHOT_GAP_MS) return;
  lastShot.set(reason, now);
  shooting = true;
  void grab()
    .then((png) => {
      if (!png || png.length === 0) {
        // No picture: the table window was covered (the grab refuses rather than
        // photograph whatever is on top of it) or it is gone. Say so, and let
        // the next request for this reason try again straight away.
        lastShot.delete(reason);
        note('screenshot-skipped', { reason, why: 'table window covered or unavailable' });
        return;
      }
      fs.mkdirSync(shotsDir(), { recursive: true });
      const stamp = new Date(now).toISOString().replace(/[:.]/g, '-').slice(0, 19);
      // Kept as JPEG. A table window is about 1 MB as PNG and a report carries
      // up to MAX_SHOTS of them — 24 MB of pictures in a file people send
      // through a chat app that stops at 10 or 20. The same picture is roughly a
      // tenth of that as JPEG and every label on it is still readable.
      let out = png;
      let ext = 'png';
      try {
        const jpg = nativeImage.createFromBuffer(png).toJPEG(78);
        if (jpg.length > 0 && jpg.length < png.length) {
          out = jpg;
          ext = 'jpg';
        }
      } catch {
        /* keep the PNG */
      }
      const name = `${stamp}-${reason.replace(/[^a-z0-9-]/gi, '_').slice(0, 40)}.${ext}`;
      fs.writeFileSync(path.join(shotsDir(), name), out);
      note('screenshot', { reason, file: name, bytes: out.length });
      prune();
    })
    .catch((err: unknown) => logger.warn(`[journal] screenshot failed: ${(err as Error).message}`))
    .finally(() => {
      shooting = false;
    });
}

function prune(): void {
  try {
    const files = fs
      .readdirSync(shotsDir())
      .filter((f) => /\.(png|jpg)$/.test(f))
      .sort();
    for (const f of files.slice(0, Math.max(0, files.length - MAX_SHOTS))) fs.rmSync(path.join(shotsDir(), f), { force: true });
  } catch {
    /* nothing to prune */
  }
}

/** What the report packs: the journal files and the screenshots, as absolute paths. */
export function files(): { journals: string[]; shots: string[] } {
  const journals = [FILE, PREVIOUS].map((f) => path.join(folder(), f)).filter((f) => fs.existsSync(f));
  let shots: string[] = [];
  try {
    shots = fs
      .readdirSync(shotsDir())
      .filter((f) => /\.(png|jpg)$/.test(f))
      .sort()
      .map((f) => path.join(shotsDir(), f));
  } catch {
    /* none taken */
  }
  return { journals, shots };
}
