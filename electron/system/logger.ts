// Tiny in-process logger with a renderer feed and a file on disk. The Console
// page reads history through window.krypt.log.recent(); live lines also ride the
// poker:event stream so a long analysis is visible as it happens.

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { LogLine } from '@shared/types';

type Level = LogLine['level'];

const listeners = new Set<(l: LogLine) => void>();
const recent: LogLine[] = [];
const CAP = 600;

/**
 * The log on disk.
 *
 * `console.log` goes nowhere in a packaged app — there is no console attached —
 * and the in-memory ring is 600 lines that die with the process. An unattended
 * autopilot run is exactly the case where the interesting event happened hours
 * ago and has long since been evicted, so the one question that matters after a
 * long session ("what actually happened?") had no answer at all.
 *
 * Two files, rotated on launch. The current run is what you want most of the
 * time, but a crash-and-restart would otherwise destroy the only copy of the
 * interesting one — and the run *before* the restart is precisely the run that
 * went wrong. One generation is enough; a third has never once been the one
 * anybody needed.
 *
 * Writes are synchronous and best-effort. A buffered stream loses its tail in
 * exactly the crash whose tail you wanted. Any failure disables the file for the
 * rest of the session rather than throwing: a logger that can take the app down
 * is worse than no log.
 */
const FILE_NAME = 'krypt-poker.log';
const PREVIOUS_NAME = 'krypt-poker.previous.log';

/** Resolved lazily — `app.getPath` is not dependable before the app is ready. */
let filePath: string | null | undefined;

function resolveFile(): string | null {
  if (filePath !== undefined) return filePath;
  filePath = null;
  try {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, FILE_NAME);

    // Rotate once, at the moment the first line of a new run is written.
    try {
      if (fs.existsSync(target)) fs.renameSync(target, path.join(dir, PREVIOUS_NAME));
    } catch {
      /* a locked previous file is not a reason to lose this run's log */
    }

    // ASCII only, deliberately. A log file gets opened in whatever the reader
    // has to hand, and box-drawing characters are the first thing to arrive as
    // mojibake in an editor that guessed the wrong codepage — on the one file
    // whose whole job is to be legible to somebody else.
    fs.writeFileSync(
      target,
      `=== ${new Date().toISOString()} | ${app.getName()} ${app.getVersion()} | ` +
        `${process.platform} ${process.arch} | electron ${process.versions.electron} ===\n`,
      'utf8',
    );
    filePath = target;
  } catch {
    filePath = null;
  }
  return filePath;
}

function toDisk(entry: LogLine): void {
  const target = resolveFile();
  if (!target) return;
  try {
    const stamp = new Date(entry.at).toISOString().slice(11, 23);
    fs.appendFileSync(target, `${stamp} ${entry.level.padEnd(5)} ${entry.line}\n`, 'utf8');
  } catch {
    // Disk full, permissions, a folder that vanished. Stop trying for the rest
    // of the session rather than throwing on every line from here on.
    filePath = null;
  }
}

function push(level: Level, line: string): void {
  const entry: LogLine = { at: Date.now(), level, line };
  recent.push(entry);
  if (recent.length > CAP) recent.splice(0, recent.length - CAP);
  for (const l of listeners) {
    try {
      l(entry);
    } catch {
      /* a listener blowing up must never take the logger with it */
    }
  }
  toDisk(entry);
  // eslint-disable-next-line no-console
  const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  fn(`[poker] ${line}`);
}

export const logger = {
  info: (line: string) => push('info', line),
  warn: (line: string) => push('warn', line),
  error: (line: string) => push('error', line),
  subscribe: (cb: (l: LogLine) => void): (() => void) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  recent: (): LogLine[] => [...recent],
  /**
   * Clear the in-memory feed only.
   *
   * The file is deliberately left alone. "Clear" is a button for tidying a
   * console you are reading; silently destroying the record a support request
   * depends on is not what anybody pressing it is asking for.
   */
  clear: (): void => {
    recent.length = 0;
  },
  /** Where the log is, for revealing it. Null when the file could not be opened. */
  file: (): string | null => resolveFile(),
};
