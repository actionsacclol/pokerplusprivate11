/**
 * Every ipcMain.handle() in the app lives here (kryptguidelines §4.3), so the
 * contract is greppable in one place and cannot drift channel by channel.
 *
 * Handlers never throw across the boundary — they catch, and return
 * `{ ok, message, data? }`. A thrown error gets swallowed by Electron and the
 * UI would render "success" for a no-op.
 */

import { BrowserWindow, dialog, ipcMain, shell, app } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  fail,
  ok,
  type AdvicePayload,
  type AppSettings,
  type BrowserStatus,
  type CardBookState,
  type DiagnosticsReport,
  type EngineStatus,
  BUILT_IN_PROFILES,
  type HandRecord,
  type LicenseStatus,
  type StrategyProfile,
  type RunRecord,
  type IpcResult,
  type LogLine,
  type OpponentView,
  type PokerEvent,
  type SessionSummary,
  type SessionStats,
} from '@shared/types';
import { openRange, seatOrder, type Position } from '@shared/poker/charts';
import { allProfiles, tuningFor } from '@shared/poker/profiles';
import { rangeGrid, rangePercent } from '@shared/poker/ranges';
import * as ai from './system/ai';
import * as autopilot from './system/autopilot';
import * as cardBook from './system/cardBook';
import * as cdp from './system/cdp';
import * as chrome from './system/chrome';
import * as stakeTable from './system/stakeTable';
import * as engine from './system/engine';
import * as opponents from './system/opponents';
import * as recorder from './system/recorder';
import * as reportBundle from './system/reportBundle';
import { redactSettings } from '@shared/diagnostics/redact';
import * as hotkeys from './system/hotkeys';
import * as history from './system/handHistory';
import * as license from './system/license';
import * as mcp from './system/mcp';
import * as runHistory from './system/runHistory';
import { logger } from './system/logger';
import * as overlay from './system/overlay';
import * as thoughtHud from './system/thoughtHud';
import * as store from './system/settings-store';
import * as vision from './system/vision';
import * as startup from './system/startup';

/** Broadcast to every window — never a hardcoded recipient list (§6). */
export function broadcast(event: PokerEvent): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed()) continue;
    try {
      w.webContents.send('poker:event', event);
    } catch {
      /* a window mid-teardown is not an error */
    }
  }
}

/** The browser read path, collapsed into one thing the UI can render. */
async function browserStatus(): Promise<BrowserStatus> {
  const settings = store.load();
  const state = stakeTable.connectionState();
  return {
    running: await cdp.isRunning(settings.browserPort),
    connected: state.connected,
    frameFound: state.frameFound,
    port: settings.browserPort,
    pageUrl: state.pageUrl,
    frameUrl: state.frameUrl,
    message: state.message,
    browserPath: chrome.findBrowser(settings.browserPath || undefined),
  };
}

function cardBookState(): CardBookState {
  const s = cardBook.state();
  return {
    ranksKnown: s.progress.ranks,
    suitsKnown: s.progress.suits,
    complete: s.progress.complete,
    missingRanks: s.progress.missingRanks,
    missingSuits: s.progress.missingSuits,
    unknown: s.unknown.map((u) => ({
      key: u.key,
      rankKnown: u.rankKnown,
      suitKnown: u.suitKnown,
      svgDataUri: u.svgDataUri,
      source: u.source,
      seenAt: u.seenAt,
      count: u.count,
    })),
  };
}

/** Wrap a handler so a thrown error becomes a failed result, not a dead promise. */
function guard<T>(name: string, fn: () => Promise<IpcResult<T>> | IpcResult<T>): Promise<IpcResult<T>> {
  return Promise.resolve()
    .then(fn)
    .then(async (result) => {
      // A forgotten `await` inside a handler puts a Promise in `data`, and
      // Electron rejects it with "An object could not be cloned" — an error
      // that names neither the channel nor the field, and repeats on every
      // poll. TypeScript cannot catch this: `ok<T>(data?: T)` cheerfully
      // infers `T = Promise<…>`. So settle it here, and say which channel did
      // it, because a handler returning a promise is always a bug in the
      // handler rather than something the user can act on.
      const data = result.data as unknown;
      if (data && typeof (data as PromiseLike<unknown>).then === 'function') {
        logger.warn(`[ipc] ${name} returned a promise as its payload — a missing await in the handler`);
        return { ...result, data: (await data) as T };
      }
      return result;
    })
    .catch((err: unknown) => {
      const message = (err as Error)?.message ?? String(err);
      logger.error(`[ipc] ${name} failed: ${message}`);
      return fail<T>(message);
    });
}

let applyHotkeys: () => void = () => {};

/**
 * The main window's webContents id, so the API keys can be withheld from every
 * other renderer. Set during bootstrap, before any window has asked.
 */
let mainWindowId: number | null = null;

export function setMainWindowId(id: number): void {
  mainWindowId = id;
}

export function registerIpc(onHotkeysChanged: () => void): void {
  applyHotkeys = onHotkeysChanged;

  logger.subscribe((line) => broadcast({ type: 'log', ...line }));

  // ── App ─────────────────────────────────────────────────────────────────
  ipcMain.handle('app:version', () => guard('app:version', () => ok(app.getVersion())));

  ipcMain.handle('app:openExternal', (_e, url: string) =>
    guard('app:openExternal', async () => {
      if (!/^https:\/\//i.test(url)) return fail('Only https links can be opened.');
      await shell.openExternal(url);
      return ok(undefined, 'Opened in your browser.');
    }),
  );

  ipcMain.handle('app:openUserData', () =>
    guard('app:openUserData', async () => {
      await shell.openPath(app.getPath('userData'));
      return ok(undefined, 'Opened the data folder.');
    }),
  );

  // Pack the play data into one shareable JSON file, for a user who wants to send
  // it in for analysis. One file rather than a folder or a zip: it needs no
  // dependency, it is trivial to attach and send, and it parses straight back.
  //
  // What goes in: every session's decisions and outcomes, the hand history, run
  // summaries and opponent reads — the things a strategy review needs. What stays
  // out: the raw `frames.jsonl` (megabytes of screen state, useless here and huge),
  // the AI API keys (the user's own billable credentials), and the licence file
  // (which is not in userData's settings and is never read here). Version and
  // platform are stamped in so a v1.0 session is never averaged with a v1.1 fix.
  ipcMain.handle('app:exportData', () =>
    guard('app:exportData', async () => {
      const base = app.getPath('userData');
      const readJson = (name: string): unknown => {
        try {
          return JSON.parse(fs.readFileSync(path.join(base, name), 'utf8').replace(/^﻿/, ''));
        } catch {
          return null;
        }
      };
      const readLines = (file: string): unknown[] => {
        try {
          return fs
            .readFileSync(file, 'utf8')
            .trim()
            .split('\n')
            .map((l) => {
              try {
                return JSON.parse(l);
              } catch {
                return null;
              }
            })
            .filter((v) => v !== null);
        } catch {
          return [];
        }
      };

      const sessions: Record<string, unknown[]> = {};
      try {
        const dir = path.join(base, 'sessions');
        for (const id of fs.readdirSync(dir)) {
          const sj = path.join(dir, id, 'session.jsonl');
          if (fs.existsSync(sj)) sessions[id] = readLines(sj);
        }
      } catch {
        /* no sessions yet */
      }

      const settings = (readJson('settings.json') as Record<string, unknown>) ?? {};
      // Every credential, not only the two AI keys: this file is made to be
      // sent to somebody, and it used to carry the AI Access token with it —
      // the one that lets its holder press buttons at this user's table.
      const safeSettings = redactSettings(settings);

      const payload = {
        exportVersion: 1,
        appVersion: app.getVersion(),
        platform: process.platform,
        exportedAt: new Date().toISOString(),
        settings: safeSettings,
        hands: readJson('hands.json'),
        runs: readJson('runs.json'),
        opponents: readJson('opponents.json'),
        sessions,
      };

      const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null;
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const who = typeof settings.tableUsername === 'string' && settings.tableUsername ? settings.tableUsername : 'user';
      const suggested = `krypt-poker-${who}-${stamp}.json`.replace(/[^\w.-]/g, '_');

      const result = await dialog.showSaveDialog(win ?? undefined, {
        title: 'Export my data to share',
        defaultPath: path.join(app.getPath('desktop'), suggested),
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePath) return ok(undefined, 'Export cancelled.');

      fs.writeFileSync(result.filePath, JSON.stringify(payload), 'utf8');
      shell.showItemInFolder(result.filePath);
      const sessionCount = Object.keys(sessions).length;
      return ok(undefined, `Saved ${sessionCount} session(s) of data — send that file to share it.`);
    }),
  );

  // One zip with what a reader problem needs: the log, the site journal and its
  // screenshots, the site profiles and fonts, and the newest sessions whole.
  // Written where the user chooses; nothing is uploaded.
  ipcMain.handle('app:reportProblem', (_e, note?: string) =>
    guard('app:reportProblem', async () => {
      const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null;
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const opts = {
        title: 'Save a problem report to send',
        defaultPath: path.join(app.getPath('desktop'), `krypt-poker-report-${stamp}.zip`),
        filters: [{ name: 'Zip archive', extensions: ['zip'] }],
      };
      const result = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (result.canceled || !result.filePath) return ok(undefined, 'Report cancelled.');
      const r = reportBundle.build(result.filePath, typeof note === 'string' ? note : '');
      shell.showItemInFolder(r.file);
      const mb = (r.bytes / 1048576).toFixed(1);
      return ok(
        { files: r.files, bytes: r.bytes, sessions: r.sessions.length, screenshots: r.screenshots },
        `Saved a ${mb} MB report: ${r.sessions.length} session(s), ${r.screenshots} picture(s). Send that file.` +
          (r.bytes > 10 * 1048576 ? ' It is over 10 MB, so some chat apps will refuse it — share it as a link instead.' : ''),
      );
    }),
  );

  // Open a SECOND copy of the app pointed at a throwaway, empty profile, so the
  // first-run experience can be seen exactly as a new user sees it — no licence,
  // no opponents, no history, no settings, onboarding from the top — without
  // disturbing the real session, which keeps running in this window.
  //
  // A spawned second instance rather than a relaunch of this one: `--user-data-dir`
  // gives the child its own single-instance lock (the lock lives in userData), so
  // it runs independently instead of being bounced as a duplicate, and the real
  // profile in `userData` is never opened. `--user-data-dir` is a Chromium switch
  // honoured before any app code runs and is not on the refused-switch list, so it
  // works in packaged/hardened builds too. Close the clean window when done; the
  // temp profile is disposable.
  ipcMain.handle('app:previewNewUser', () =>
    guard('app:previewNewUser', async () => {
      const dir = path.join(app.getPath('temp'), `krypt-poker-newuser-${Date.now().toString(36)}`);
      fs.mkdirSync(dir, { recursive: true });
      const args = process.argv.slice(1).filter((a) => !a.startsWith('--user-data-dir'));
      const child = spawn(process.execPath, [...args, `--user-data-dir=${dir}`], {
        detached: true,
        stdio: 'ignore',
        env: process.env,
      });
      child.unref();
      return ok(undefined, 'Opened a clean copy in a new window.');
    }),
  );

  // ── Settings ────────────────────────────────────────────────────────────
  ipcMain.handle('settings:get', (event) =>
    guard('settings:get', () => {
      const s = store.load();
      // The API keys go only to the window that has the fields for editing
      // them. Every renderer used to receive the whole settings object, which
      // put both keys inside the advice HUD and the thought console — two
      // always-on-top windows that sit over a browser and have no business
      // holding a billable credential. Nothing else about the settings is
      // sensitive, so only these two fields are withheld.
      if (mainWindowId === null || event.sender.id === mainWindowId) return ok(s);
      // The MCP bearer token is a credential too: whoever holds it can read
      // the table and, if the user allowed it, press the buttons.
      return ok({ ...s, anthropicApiKey: '', openaiApiKey: '', mcp: { ...s.mcp, token: '' } });
    }),
  );

  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) =>
    guard('settings:update', () => {
      const before = store.load();
      const next = store.update(patch);

      if (before.launchAtStartup !== next.launchAtStartup) startup.applyLaunchAtStartup(next.launchAtStartup);
      if (before.mcp.enabled !== next.mcp.enabled || before.mcp.port !== next.mcp.port) void mcp.applySettings();
      if (before.analyseHotkey !== next.analyseHotkey || before.overlayHotkey !== next.overlayHotkey) applyHotkeys();
      if (before.autoWatch !== next.autoWatch || before.autoWatchIntervalMs !== next.autoWatchIntervalMs) {
        engine.restartWatch();
      }
      overlay.applySettings(next);
      thoughtHud.applySettings(next);
      broadcast({ type: 'status', status: engine.status() });
      return ok(next);
    }),
  );

  ipcMain.handle('settings:validateHotkey', (_e, accelerator: string) =>
    guard('settings:validateHotkey', () => ok(hotkeys.isValidAccelerator(accelerator))),
  );

  // ── Engine ──────────────────────────────────────────────────────────────
  ipcMain.handle('engine:status', () => guard('engine:status', () => ok<EngineStatus>(engine.status())));

  ipcMain.handle('engine:start', () =>
    guard('engine:start', () => {
      const r = engine.start();
      return r.ok ? ok(engine.status(), r.message) : fail(r.message);
    }),
  );

  ipcMain.handle('engine:stop', () =>
    guard('engine:stop', () => {
      engine.stop();
      return ok(engine.status(), 'Stopped listening.');
    }),
  );

  ipcMain.handle('engine:analyse', () =>
    guard('engine:analyse', async () => {
      const r = await engine.analyse();
      return r.ok ? ok<AdvicePayload | undefined>(r.advice, 'Analysed.') : fail(r.message);
    }),
  );

  ipcMain.handle('engine:latest', () => guard('engine:latest', () => ok(engine.latest())));

  ipcMain.handle('engine:context', () => guard('engine:context', () => ok(engine.getContext())));

  ipcMain.handle('engine:setContext', (_e, patch: Partial<engine.HandContext>) =>
    guard('engine:setContext', () => ok(engine.setContext(patch))),
  );

  ipcMain.handle('engine:resetContext', () => guard('engine:resetContext', () => ok(engine.resetContext())));

  ipcMain.handle('engine:runLog', () =>
    guard('engine:runLog', () => ok({ entries: engine.log(), stats: engine.runStats() })),
  );

  ipcMain.handle('engine:clearRunLog', () =>
    guard('engine:clearRunLog', () => {
      engine.clearLog();
      return ok(undefined, 'Run log cleared.');
    }),
  );

  // ── Browser read path ───────────────────────────────────────────────────
  //
  // The table is a web client, so the app reads its DOM rather than its pixels.
  // Chrome refuses to open a debugging port on a profile that is already
  // running, and pointing it at the everyday profile would also expose every
  // other tab — so the app launches its own instance against its own profile
  // directory, and this is the whole surface for driving it.

  ipcMain.handle('browser:status', () => guard('browser:status', async () => ok(await browserStatus())));

  ipcMain.handle('browser:launch', () =>
    guard('browser:launch', async () => {
      const settings = store.load();
      const result = await chrome.launch({
        port: settings.browserPort,
        url: settings.tableUrl,
        browserPath: settings.browserPath || undefined,
      });
      if (!result.ok) return fail(result.message);
      return ok(await browserStatus(), result.message);
    }),
  );

  ipcMain.handle('browser:connect', () =>
    guard('browser:connect', async () => {
      const settings = store.load();
      // Before attaching, not once at startup: the site can be changed in
      // Settings between one connect and the next, and a reader still looking
      // for the previous casino's hostname reports "no tab open" while the new
      // one sits in front of it.
      stakeTable.useSite(settings.tableUrl, settings.pokerOrigin);
      const state = await stakeTable.connect(settings.browserPort);
      broadcast({ type: 'status', status: engine.status() });
      const status = await browserStatus();
      // Connected-but-no-table is a real, common, and fixable state — the tab
      // is open on the lobby. Reporting it as success with a message beats
      // reporting failure, because the connection genuinely did succeed.
      return state.frameFound ? ok(status, state.message) : fail(state.message);
    }),
  );

  ipcMain.handle('browser:disconnect', () =>
    guard('browser:disconnect', async () => {
      stakeTable.disconnect();
      broadcast({ type: 'status', status: engine.status() });
      return ok(await browserStatus(), 'Disconnected.');
    }),
  );

  ipcMain.handle('browser:read', () =>
    guard('browser:read', async () => {
      const settings = store.load();
      const table = await stakeTable.read(settings.tableUsername);
      return ok(table, table.blocking ?? '');
    }),
  );

  ipcMain.handle('browser:raw', () =>
    guard('browser:raw', async () => {
      const settings = store.load();
      const raw = await stakeTable.readRaw(settings.tableUsername);
      // The card SVGs are the bulk of this and are useless in a diagnostics
      // dump; their count is what tells you whether the read worked.
      return ok({
        ...raw,
        board: raw.board.map((s) => `svg:${s.length}b`),
        seats: raw.seats.map((s) => ({ ...s, cards: s.cards.map((c) => `svg:${c.length}b`) })),
      });
    }),
  );

  ipcMain.handle('browser:contexts', () =>
    guard('browser:contexts', async () => {
      const settings = store.load();
      const targets = await cdp.listTargets(settings.browserPort).catch(() => []);
      const inner = await stakeTable.inspect();
      return ok({
        targets: targets.map((t) => ({ type: t.type, title: t.title, url: t.url })),
        ...inner,
      });
    }),
  );

  ipcMain.handle('browser:latestTable', () => guard('browser:latestTable', () => ok(engine.latestTable())));

  // ── Screen reader ───────────────────────────────────────────────────────
  //
  // Any poker client, read off the pixels through a profile the user draws.
  // Pointing it at a window changes nothing about what the app plays through;
  // only `vision:activate` does, and only for a complete profile.

  ipcMain.handle('vision:status', () => guard('vision:status', () => ok(vision.status())));
  ipcMain.handle('vision:macPane', (_e, which: string) => guard('vision:macPane', () => ok(vision.openMacPane(String(which)))));
  ipcMain.handle('vision:macRepair', () => guard('vision:macRepair', () => ok(vision.repairMacPermissions())));
  ipcMain.handle('vision:profiles', () => guard('vision:profiles', () => ok(vision.listProfiles())));
  ipcMain.handle('vision:saveProfile', (_e, profile: unknown) =>
    guard('vision:saveProfile', () => ok(vision.saveProfile(profile), 'Saved.')),
  );
  ipcMain.handle('vision:deleteProfile', (_e, id: string) =>
    guard('vision:deleteProfile', () => {
      vision.deleteProfile(String(id));
      broadcast({ type: 'status', status: engine.status() });
      return ok(vision.listProfiles(), 'Deleted.');
    }),
  );
  ipcMain.handle('vision:windows', () => guard('vision:windows', async () => ok(await vision.listWindows())));
  ipcMain.handle('vision:target', (_e, profileId: string, hwnd?: string | null) =>
    guard('vision:target', async () => ok(await vision.target(String(profileId), hwnd ?? null))),
  );
  ipcMain.handle('vision:shot', () => guard('vision:shot', async () => ok(await vision.calibrationShot())));
  ipcMain.handle('vision:read', () =>
    guard('vision:read', async () => {
      const r = await vision.readAll(store.load().tableUsername);
      return ok({ ...r, images: vision.regionImages() });
    }),
  );
  ipcMain.handle('vision:table', () =>
    guard('vision:table', async () => {
      // The full normalised read — what the engine would be handed — which
      // only exists while the reader is the active source.
      if (!vision.isActive()) return fail('Turn on "Play through this window" to see the table as the engine sees it.');
      const table = await stakeTable.read(store.load().tableUsername);
      return ok(table, table.blocking ?? '');
    }),
  );
  ipcMain.handle('vision:teach', (_e, regionId: string, answer: string) =>
    guard('vision:teach', async () => {
      const r = await vision.teachRegion(String(regionId), String(answer));
      return r.ok ? ok(r, r.message) : fail(r.message);
    }),
  );
  ipcMain.handle('vision:autoDetect', (_e, watchSeconds?: unknown) =>
    guard('vision:autoDetect', async () => {
      const secs = typeof watchSeconds === 'number' && Number.isFinite(watchSeconds) ? watchSeconds : 0;
      const r = await vision.autoDetect(store.load().tableUsername, { watchSeconds: secs });
      return ok(r, `Layout found: ${r.profile.seats.length} seats, ${r.profile.buttons.length} buttons; taught ${r.font.taught.length} text box(es).`);
    }),
  );
  ipcMain.handle('vision:detectProgress', () => guard('vision:detectProgress', () => ok(vision.detectProgress())));
  ipcMain.handle('vision:stopDetect', () => guard('vision:stopDetect', () => ok(vision.stopDetect())));
  ipcMain.handle('vision:autoTeach', () =>
    guard('vision:autoTeach', async () => {
      const r = await vision.autoTeach();
      return ok(r, r.taught.length ? `Learned the font from ${r.taught.length} box(es).` : 'Nothing new to learn on screen right now.');
    }),
  );
  ipcMain.handle('vision:selfTeach', () => guard('vision:selfTeach', () => ok(vision.selfTeachState())));
  ipcMain.handle('vision:nameCard', (_e, id: string, label: string) =>
    guard('vision:nameCard', () => {
      const r = vision.nameCard(String(id), String(label));
      return r.ok ? ok(r, r.message) : fail(r.message);
    }),
  );
  ipcMain.handle('vision:dropCards', () => guard('vision:dropCards', () => ok(vision.dropPendingCards())));
  ipcMain.handle('vision:forget', (_e, profileId: string, what: { character?: string; group?: string; label?: string }) =>
    guard('vision:forget', () => ok(vision.forget(String(profileId), what ?? {}))),
  );
  ipcMain.handle('vision:books', (_e, profileId: string) => guard('vision:books', () => ok(vision.bookSummary(String(profileId)))));
  ipcMain.handle('vision:problems', (_e, profileId: string) => guard('vision:problems', () => ok(vision.problems(String(profileId)))));
  ipcMain.handle('vision:activate', (_e, on: boolean) =>
    guard('vision:activate', () => {
      if (on && autopilot.isRunning()) return fail('Stop the autopilot before switching table source.');
      if (!on && autopilot.isRunning() && vision.isActive()) return fail('Stop the autopilot before switching table source.');
      const st = on ? vision.activate() : vision.deactivate();
      broadcast({ type: 'status', status: engine.status() });
      return ok(st, st.message);
    }),
  );
  ipcMain.handle('vision:dryRun', (_e, action: string) =>
    guard('vision:dryRun', async () => {
      const outcome = await vision.act({ action: (action || 'FOLD') as never, preset: null, amount: null, dryRun: true });
      return outcome.ok ? ok(outcome, outcome.message) : fail(outcome.message);
    }),
  );

  // ── Autopilot ───────────────────────────────────────────────────────────
  //
  // Unattended play. It never starts on its own, and every path that could act
  // on something doubtful stops the loop instead.

  ipcMain.handle('autopilot:state', () => guard('autopilot:state', () => ok(autopilot.state())));

  ipcMain.handle('autopilot:start', () =>
    guard('autopilot:start', async () => {
      // Licence first, and against the server rather than a stored yes. This
      // app cannot read a table without a live browser on stake.us, so it has
      // a network by definition and asking costs nothing — see
      // license.assertRunnable. Checked here AND inside autopilot.start(),
      // because a gate that exists in one place is a gate with one line to
      // delete.
      const allowed = await license.assertRunnable();
      if (!allowed.ok) return fail(allowed.message);

      const result = await autopilot.start();
      if (!result.ok) return fail(result.message);
      return ok(autopilot.state(), result.message);
    }),
  );

  ipcMain.handle('autopilot:stop', () =>
    guard('autopilot:stop', () => {
      autopilot.stop();
      return ok(autopilot.state(), 'Autopilot stopped.');
    }),
  );

  ipcMain.handle('autopilot:dryRun', () =>
    guard('autopilot:dryRun', async () => {
      const result = await autopilot.dryRun();
      return result.ok ? ok(result) : fail(`${result.message}${result.detail.length ? ` — ${result.detail.join(' · ')}` : ''}`);
    }),
  );

  // ── Card book ───────────────────────────────────────────────────────────
  //
  // The client's cards are vector art with no text in them, so they are
  // recognised by fingerprint. Rank and suit are separate paths, which is why
  // this asks for 17 answers rather than 52.

  ipcMain.handle('cards:state', () => guard('cards:state', () => ok(cardBookState())));

  /**
   * Read the table purely to harvest card faces.
   *
   * Teaching the deck otherwise means catching each card on screen by hand,
   * which is a poor use of a person: cards are visible for a couple of seconds
   * at a time and there are seventeen shapes to collect. This lets the Cards
   * page watch while you simply play. It reads and discards everything except
   * the fingerprints — no advice, no history, no clicking.
   */
  ipcMain.handle('cards:collect', () =>
    guard('cards:collect', async () => {
      if (!stakeTable.isConnected()) return ok({ ...cardBookState(), watching: false, faces: 0 });
      const settings = store.load();
      try {
        const table = await stakeTable.read(settings.tableUsername);
        const faces = table.board.length + table.seats.reduce((a, s) => a + s.cards.length, 0) + table.unknownCards;
        return ok({ ...cardBookState(), watching: true, faces });
      } catch {
        // A read that fails mid-hand is normal — the frame reloads between
        // tables. Staying quiet keeps the watcher from spamming toasts.
        return ok({ ...cardBookState(), watching: true, faces: 0 });
      }
    }),
  );

  ipcMain.handle('cards:teach', (_e, key: string, card: string) =>
    guard('cards:teach', () => {
      const result = cardBook.teach(key, card);
      if (!result.ok) return fail(result.message);
      return ok(cardBookState(), result.message);
    }),
  );

  ipcMain.handle('cards:forget', () =>
    guard('cards:forget', () => {
      cardBook.forget();
      return ok(cardBookState(), 'Card book cleared. The deck has to be taught again.');
    }),
  );

  // ── Overlay ─────────────────────────────────────────────────────────────
  ipcMain.handle('overlay:toggle', () =>
    guard('overlay:toggle', () => {
      const visible = overlay.toggle(store.load());
      broadcast({ type: 'status', status: engine.status() });
      return ok(visible, visible ? 'Overlay shown.' : 'Overlay hidden.');
    }),
  );

  ipcMain.handle('overlay:pending', () => guard('overlay:pending', () => ok(overlay.drainPending())));

  ipcMain.handle('overlay:savePosition', () =>
    guard('overlay:savePosition', () => {
      const pos = overlay.position();
      if (!pos) return fail('The overlay is not open.');
      store.update({ overlayX: pos.x, overlayY: pos.y });
      return ok(pos, `Overlay position saved (${pos.x}, ${pos.y}).`);
    }),
  );

  ipcMain.handle('overlay:resetPosition', () =>
    guard('overlay:resetPosition', () => {
      store.update({ overlayX: -1, overlayY: -1 });
      overlay.destroy();
      overlay.show(store.load());
      return ok(undefined, 'Overlay moved back to the default corner.');
    }),
  );

  /**
   * Locking and unlocking a HUD.
   *
   * One handler for both windows rather than two nearly identical ones: the
   * only thing that differs is which slice of settings it writes, and the
   * renderer already knows which HUD it is from its own query string.
   */
  ipcMain.handle('hud:setLocked', (_e, hud: string, locked: boolean) =>
    guard('hud:setLocked', () => {
      const next = Boolean(locked);
      if (hud === 'thoughts') {
        const s = store.update({ thoughtHud: { ...store.load().thoughtHud, locked: next } });
        thoughtHud.applySettings(s);
      } else {
        const s = store.update({ overlayLocked: next });
        overlay.applySettings(s);
      }
      return ok(next, next ? 'HUD locked.' : 'HUD unlocked — drag it, or drag an edge to resize.');
    }),
  );

  /** Held only while the pointer is over a HUD's own controls. */
  ipcMain.handle('hud:setInteractive', (_e, hud: string, on: boolean) =>
    guard('hud:setInteractive', () => {
      if (hud === 'thoughts') thoughtHud.setInteractive(Boolean(on));
      else overlay.setInteractive(Boolean(on));
      return ok(Boolean(on));
    }),
  );

  /**
   * Scale a HUD up or down from its own corner button.
   *
   * A step rather than a value, because the caller is a plus/minus pair over a
   * transparent window with no room for a number — and the clamping has to
   * happen somewhere that knows the bounds either way.
   */
  ipcMain.handle('hud:nudgeScale', (_e, hud: string, delta: number) =>
    guard('hud:nudgeScale', () => {
      const step = Number(delta) || 0;
      const clamp = (v: number): number => Math.max(0.7, Math.min(2, Math.round(v * 100) / 100));
      if (hud === 'thoughts') {
        const cur = store.load().thoughtHud;
        const next = store.update({ thoughtHud: { ...cur, scale: clamp(cur.scale + step) } });
        thoughtHud.applySettings(next);
        return ok(next.thoughtHud.scale);
      }
      const next = store.update({ overlayScale: clamp(store.load().overlayScale + step) });
      overlay.applySettings(next);
      return ok(next.overlayScale);
    }),
  );

  // ── Thought console ─────────────────────────────────────────────────────
  /**
   * Open or close the console, and remember which.
   *
   * One handler rather than "save the setting, then toggle the window": those
   * are two round trips on two channels, and nothing orders them against each
   * other — so the toggle could read the settings back before the save landed
   * and close the window it had just been asked to open.
   */
  ipcMain.handle('thoughts:setEnabled', (_e, enabled?: boolean) =>
    guard('thoughts:setEnabled', () => {
      const want = typeof enabled === 'boolean' ? enabled : !thoughtHud.isVisible();
      const next = store.update({ thoughtHud: { ...store.load().thoughtHud, enabled: want } });
      if (want) thoughtHud.show(next);
      else thoughtHud.hide();
      return ok(want, want ? 'Thought console shown.' : 'Thought console hidden.');
    }),
  );

  ipcMain.handle('thoughts:history', () => guard('thoughts:history', () => ok(thoughtHud.drainHistory())));

  ipcMain.handle('thoughts:clear', () =>
    guard('thoughts:clear', () => {
      thoughtHud.clear();
      return ok(undefined, 'Cleared.');
    }),
  );


  // ── Strategy reference ──────────────────────────────────────────────────
  ipcMain.handle('strategy:openRange', (_e, position: string, seats: number) =>
    guard('strategy:openRange', () => {
      const range = openRange(position as Position, seats);
      return ok({
        label: range.label,
        percent: rangePercent(range),
        grid: rangeGrid(range),
        seatOrder: seatOrder(seats),
      });
    }),
  );

  // ── History ─────────────────────────────────────────────────────────────
  ipcMain.handle('history:list', (_e, limit: number) =>
    guard('history:list', () => ok<HandRecord[]>(history.list(limit))),
  );

  ipcMain.handle('history:stats', () => guard('history:stats', () => ok<SessionStats>(history.stats())));

  ipcMain.handle('history:markFollowed', (_e, id: string, followed: boolean) =>
    guard('history:markFollowed', () => {
      const r = history.markFollowed(id, followed);
      return r ? ok(r) : fail('That hand is no longer in the history.');
    }),
  );

  ipcMain.handle('history:clear', () =>
    guard('history:clear', () => {
      history.clear();
      return ok(undefined, 'Hand history cleared.');
    }),
  );

  // ── Strategy profiles ───────────────────────────────────────────────────
  ipcMain.handle('strategy:profiles', () =>
    guard('strategy:profiles', () => {
      const s = store.load();
      return ok({ profiles: allProfiles(s), activeId: s.activeProfileId, tuning: tuningFor(s) });
    }),
  );

  ipcMain.handle('strategy:save', (_e, profile: StrategyProfile) =>
    guard('strategy:save', () => {
      if (BUILT_IN_PROFILES.some((b) => b.id === profile?.id)) {
        return fail('The built-in profiles cannot be edited — copy one first.');
      }
      const s = store.load();
      const mine = s.strategyProfiles ?? [];
      const at = mine.findIndex((p) => p.id === profile.id);
      const next = at >= 0 ? mine.map((p, i) => (i === at ? profile : p)) : [...mine, profile];
      // Through the store, so the clamps apply to anything the UI sends.
      const saved = store.update({ strategyProfiles: next });
      return ok(allProfiles(saved), at >= 0 ? 'Profile saved.' : 'Profile created.');
    }),
  );

  ipcMain.handle('strategy:delete', (_e, id: string) =>
    guard('strategy:delete', () => {
      if (BUILT_IN_PROFILES.some((b) => b.id === id)) return fail('Built-in profiles cannot be deleted.');
      const s = store.load();
      const next = (s.strategyProfiles ?? []).filter((p) => p.id !== id);
      // Deleting the live one falls back to Balanced rather than leaving the
      // engine pointed at a profile that no longer exists.
      const saved = store.update({
        strategyProfiles: next,
        ...(s.activeProfileId === id ? { activeProfileId: 'balanced' } : {}),
      });
      return ok(allProfiles(saved), 'Profile deleted.');
    }),
  );

  // There is deliberately no `strategy:activate` channel. Making a profile live
  // is a settings change like any other and goes through `settings:update`, so
  // every window's copy of the settings is refreshed by the same write. A second
  // path that updated the store without refreshing the renderer is precisely how
  // the header came to show one profile while the engine played another.

  // ── AI access (MCP) ─────────────────────────────────────────────────────
  ipcMain.handle('mcp:status', () => guard('mcp:status', () => ok(mcp.status())));

  ipcMain.handle('mcp:regenerateToken', () =>
    guard('mcp:regenerateToken', async () => {
      await mcp.regenerateToken();
      return ok(mcp.status(), 'New token issued — every connected client needs the new one.');
    }),
  );

  // ── Licence ─────────────────────────────────────────────────────────────
  ipcMain.handle('license:status', () =>
    guard('license:status', async () => ok<LicenseStatus>(await license.status())),
  );

  ipcMain.handle('license:activate', (_e, key: string) =>
    guard('license:activate', async () => {
      try {
        const s = await license.activate(key);
        return ok<LicenseStatus>(s, 'Licence activated on this machine.');
      } catch (err) {
        // A failed activation is a message the user has to act on — a wrong
        // key, a seat limit, a server that cannot be reached — so it comes back
        // as a plain failure rather than a thrown error nobody sees.
        return fail<LicenseStatus>((err as Error)?.message ?? 'Activation failed.');
      }
    }),
  );

  ipcMain.handle('license:deactivate', () =>
    guard('license:deactivate', async () =>
      ok<LicenseStatus>(await license.deactivate(), 'Licence removed from this machine.'),
    ),
  );

  // ── Runs ────────────────────────────────────────────────────────────────
  ipcMain.handle('runs:list', (_e, limit: number) => guard('runs:list', () => ok<RunRecord[]>(runHistory.list(limit))));

  ipcMain.handle('runs:clear', () =>
    guard('runs:clear', () => {
      runHistory.clear();
      return ok(undefined, 'Run history cleared.');
    }),
  );

  // ── AI ──────────────────────────────────────────────────────────────────
  ipcMain.handle('ai:explain', (_e, adviceId: string) =>
    guard('ai:explain', async () => {
      const advice = engine.latest();
      if (!advice || advice.id !== adviceId) return fail('That hand is no longer the current one.');
      const result = await ai.explain(store.load(), advice.decision);
      return result.ok ? ok(result.data ?? '') : fail(result.message);
    }),
  );

  ipcMain.handle('ai:test', () =>
    guard('ai:test', async () => {
      const result = await ai.testKey(store.load());
      return result.ok ? ok(result.message, result.message) : fail(result.message);
    }),
  );

  // ── Sessions and opponents ──────────────────────────────────────────────
  ipcMain.handle('sessions:list', () => guard('sessions:list', () => ok<SessionSummary[]>(recorder.list())));

  ipcMain.handle('sessions:current', () => guard('sessions:current', () => ok(recorder.currentSession())));

  ipcMain.handle('sessions:openFolder', () =>
    guard('sessions:openFolder', async () => {
      await shell.openPath(recorder.folder());
      return ok(undefined, 'Opened the sessions folder.');
    }),
  );

  ipcMain.handle('opponents:list', () => guard('opponents:list', () => ok<OpponentView[]>(opponents.list())));

  ipcMain.handle('opponents:atTable', () =>
    guard('opponents:atTable', () => {
      const t = engine.latestTable();
      return ok<OpponentView[]>(t ? opponents.atTable(t) : []);
    }),
  );

  ipcMain.handle('opponents:forget', () =>
    guard('opponents:forget', () => {
      opponents.forget();
      return ok<OpponentView[]>([], 'Every player read cleared.');
    }),
  );

  // ── Diagnostics ─────────────────────────────────────────────────────────
  ipcMain.handle('diagnostics:run', () =>
    guard('diagnostics:run', () => {
      const t = engine.timings();
      const report: DiagnosticsReport = {
        browser: stakeTable.isConnected(),
        cardBook: cardBook.state().progress.complete,
        lastReadMs: t.read,
        lastSolveMs: t.solve,
      };
      return ok(report);
    }),
  );

  // ── Log ─────────────────────────────────────────────────────────────────
  ipcMain.handle('log:recent', () => guard('log:recent', () => ok<LogLine[]>(logger.recent())));

  ipcMain.handle('log:clear', () =>
    guard('log:clear', () => {
      logger.clear();
      return ok(undefined, 'Console cleared.');
    }),
  );
}
