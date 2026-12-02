/**
 * "Report a problem": everything needed to work out what went wrong on a table
 * nobody here can sit at, in one zip the user sends themselves.
 *
 * The older export (`app:exportData`) answers a different question — how did
 * the strategy do — and leaves out exactly what a reader bug needs: the frames,
 * the halt snapshots, the log, the site profile and the font the reader was
 * taught. A report on an unfamiliar site with none of those is a description
 * of a symptom.
 *
 * What goes in:
 *
 *   manifest.json            build, OS, displays, what the reader is pointed at
 *                            right now, the user's own note, what was packed
 *   settings.json            with every credential removed (see redact.ts)
 *   logs/                    the tail of the app log and the one before it
 *   diagnostics/             the site journal and its screenshots
 *   vision/                  site profiles and each one's taught font
 *   card-book.json           the Stake reader's card book
 *   runs.json                the run list, so a session can be placed
 *   sessions/<id>/           the newest sessions, whole: decisions, frames,
 *                            halt snapshots
 *
 * What stays out, on purpose: the licence, the AI keys and the AI Access
 * token; the opponent book (other people's names and statistics, and no use to
 * a reader bug); the browser profile.
 *
 * Nothing is uploaded from here. The file is written where the user chooses
 * and the folder is opened on it.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, screen } from 'electron';
import { pickSessions, redactSettings } from '@shared/diagnostics/redact';
import { logger } from './logger';
import * as journal from './siteJournal';
import * as stakeTable from './stakeTable';
import * as vision from './vision';
import { ZipWriter } from './zip';

/** Newest sessions packed, and the most they may weigh uncompressed. The newest always goes. */
const MAX_SESSIONS = 6;
// Raw bytes, before the zip: session files shrink about fifteenfold, so this is
// roughly 4 MB of the finished report. It was 160 MB, which could produce a file
// no chat app would carry.
const MAX_SESSION_BYTES = 60 * 1024 * 1024;
const LOG_TAIL = 4 * 1024 * 1024;
const PREVIOUS_LOG_TAIL = 1024 * 1024;
/** One session file is tailed past this, so a single marathon run cannot make the report unsendable. */
const MAX_ONE_FILE = 60 * 1024 * 1024;

export interface ReportResult {
  file: string;
  files: number;
  bytes: number;
  sessions: string[];
  screenshots: number;
}

function dirBytes(dir: string): number {
  let total = 0;
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) total += dirBytes(f);
      else if (e.isFile()) total += fs.statSync(f).size;
    }
  } catch {
    /* unreadable counts as empty */
  }
  return total;
}

function addDir(zip: ZipWriter, prefix: string, dir: string): number {
  let n = 0;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) n += addDir(zip, `${prefix}/${e.name}`, f);
    else if (e.isFile() && zip.addFile(`${prefix}/${e.name}`, f, MAX_ONE_FILE)) n++;
  }
  return n;
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
}

export function build(file: string, userNote: string): ReportResult {
  const base = app.getPath('userData');
  const zip = new ZipWriter(file);
  try {
    // The reader's tallies as they stand, so a report made mid-run has them.
    stakeTable.flushReaderStats('problem report');

    const sessionsDir = path.join(base, 'sessions');
    let all: { id: string; bytes: number }[] = [];
    try {
      all = fs
        .readdirSync(sessionsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => ({ id: e.name, bytes: dirBytes(path.join(sessionsDir, e.name)) }));
    } catch {
      /* no sessions yet */
    }
    const picked = pickSessions(all, MAX_SESSIONS, MAX_SESSION_BYTES);
    const diag = journal.files();

    let displays: unknown[] = [];
    try {
      displays = screen.getAllDisplays().map((d) => ({
        size: d.size,
        workArea: d.workAreaSize,
        scaleFactor: d.scaleFactor,
        rotation: d.rotation,
        primary: d.id === screen.getPrimaryDisplay().id,
      }));
    } catch {
      /* before the app is ready */
    }

    const conn = stakeTable.connectionState();
    zip.add(
      'manifest.json',
      JSON.stringify(
        {
          reportVersion: 1,
          createdAt: new Date().toISOString(),
          appVersion: app.getVersion(),
          electron: process.versions.electron,
          platform: process.platform,
          osRelease: os.release(),
          arch: process.arch,
          locale: app.getLocale(),
          displays,
          note: userNote.slice(0, 4000),
          reader: stakeTable.viaScreen() ? 'screen' : 'page',
          connection: { connected: conn.connected, frameFound: conn.frameFound, pageUrl: conn.pageUrl, frameUrl: conn.frameUrl, message: conn.message },
          screenStatus: vision.status(),
          screenSite: vision.siteRecord(),
          screenStats: vision.readStats(),
          siteProfiles: vision.listProfiles().map((p) => ({ id: p.id, name: p.name, windowTitle: p.windowTitle, seats: p.seats.length, buttons: p.buttons.length })),
          sessionsOnDisk: all.length,
          sessionsPacked: picked,
          screenshots: diag.shots.length,
          leftOut: ['licence', 'AI provider keys', 'AI Access token', 'opponent book', 'browser profile'],
        },
        null,
        2,
      ),
    );

    const settings = readJson(path.join(base, 'settings.json'));
    if (settings) zip.add('settings.json', JSON.stringify(redactSettings(settings), null, 2));

    zip.addFile('logs/krypt-poker.log', path.join(base, 'krypt-poker.log'), LOG_TAIL);
    zip.addFile('logs/krypt-poker.previous.log', path.join(base, 'krypt-poker.previous.log'), PREVIOUS_LOG_TAIL);

    for (const f of diag.journals) zip.addFile(`diagnostics/${path.basename(f)}`, f);
    for (const f of diag.shots) zip.addFile(`diagnostics/shots/${path.basename(f)}`, f);

    // The profiles and the fonts only — the folder also holds the native helper.
    try {
      for (const name of fs.readdirSync(path.join(base, 'vision'))) {
        if (name === 'profiles.json' || /^books-.*\.json$/.test(name)) zip.addFile(`vision/${name}`, path.join(base, 'vision', name));
      }
    } catch {
      /* the screen reader was never used */
    }

    zip.addFile('card-book.json', path.join(base, 'card-book.json'));
    zip.addFile('runs.json', path.join(base, 'runs.json'));

    for (const id of picked) addDir(zip, `sessions/${id}`, path.join(sessionsDir, id));

    const done = zip.close();
    logger.info(`[report] wrote ${done.files} file(s), ${(done.bytes / 1048576).toFixed(1)} MB, ${picked.length} session(s)`);
    return { file, files: done.files, bytes: done.bytes, sessions: picked, screenshots: diag.shots.length };
  } catch (err) {
    zip.abort();
    try {
      fs.rmSync(file, { force: true });
    } catch {
      /* nothing written */
    }
    throw err;
  }
}
