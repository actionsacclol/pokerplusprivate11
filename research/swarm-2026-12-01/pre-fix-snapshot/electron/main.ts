import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import { broadcast, registerIpc, setMainWindowId } from './ipc';
import * as autopilot from './system/autopilot';
import * as discord from './system/discord';
import * as engine from './system/engine';
import * as history from './system/handHistory';
import * as hotkeys from './system/hotkeys';
import * as license from './system/license';
import * as mcp from './system/mcp';
import { resolveClientContext } from './system/identity';
import { migrateUserData } from './system/migrate';
import { logger } from './system/logger';
import * as opponents from './system/opponents';
import * as overlay from './system/overlay';
import * as recorder from './system/recorder';
import * as stakeTable from './system/stakeTable';
import * as thoughtHud from './system/thoughtHud';
import * as store from './system/settings-store';
import * as startup from './system/startup';
import { createTray, destroyTray, updateTray } from './system/tray';
import { guardWebContents } from './system/webSecurity';
import * as vision from './system/vision';
import { devToolsAllowed, refuseDebugLaunch } from './system/hardening';

// ──────────────────────────────────────────────────────────────────────
// Environment
// ──────────────────────────────────────────────────────────────────────
process.env.DIST_ELECTRON = __dirname;
process.env.DIST = path.join(__dirname, '..', 'dist');
process.env.VITE_PUBLIC = app.isPackaged ? process.env.DIST : path.join(__dirname, '..', 'public');

const ctx = resolveClientContext();

// ──────────────────────────────────────────────────────────────────────
// Startup gate: debug launches, then the single-instance lock
// ──────────────────────────────────────────────────────────────────────
// The debug check comes first on purpose. A process that is refusing to run
// must not take the single-instance lock on its way out: the real instance
// behind it would then be told it is the second copy and quit, so `--inspect`
// would become a way to close a running app rather than a way to be turned away.
if (refuseDebugLaunch()) {
  // app.exit() has already been called. Nothing else in this file runs.
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });
  app.whenReady().then(bootstrap);
}

let mainWindow: BrowserWindow | null = null;

/**
 * True once a real quit is under way. Closing the window only hides it, so
 * something has to distinguish "user pressed X" from "we are actually going
 * down" — every exit path sets this before `app.quit()`.
 */
let isQuitting = false;

function showMainWindow(): BrowserWindow {
  const win = ensureMainWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  return win;
}

function ensureMainWindow(startHidden = false): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;

  const win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 1060,
    minHeight: 700,
    backgroundColor: '#0A0A0F',
    title: ctx.product,
    autoHideMenuBar: true,
    icon: path.join(
      app.isPackaged ? path.join(process.resourcesPath, 'resources') : path.join(__dirname, '..', 'resources'),
      process.platform === 'win32' ? 'krypt.ico' : 'krypt.png',
    ),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // False in a packaged build, true in development (§9). This is the layer
      // that actually closes DevTools — with it off, `openDevTools()` is a
      // no-op inside Electron and no keybinding can reach it.
      devTools: devToolsAllowed(),
    },
    show: false,
  });

  // Reveal robustly: ready-to-show is ideal, but did-finish-load and a hard
  // timeout guarantee the window can never get stuck invisible. A tray boot
  // opts out of all three — it wants the renderer warm, not on screen.
  const reveal = (): void => {
    if (startHidden || win.isDestroyed() || win.isVisible()) return;
    win.show();
    win.focus();
  };
  win.once('ready-to-show', reveal);
  win.webContents.once('did-finish-load', reveal);
  const revealTimer = setTimeout(reveal, 4000);

  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    logger.error(`mainWindow: did-fail-load ${code} "${desc}" ${url}`);
    reveal();
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    logger.error(`mainWindow: render process gone (${details.reason})`);
  });

  // Close hides. The engine keeps listening — the whole point is that the HUD
  // works while you are looking at the poker client, not at this window.
  win.on('close', (e) => {
    if (isQuitting) return;
    e.preventDefault();
    win.hide();
  });

  win.on('closed', () => {
    clearTimeout(revealTimer);
    if (mainWindow === win) mainWindow = null;
  });

  // Guarded via app.on('web-contents-created') in bootstrap(), which covers the
  // advice HUD and the thought console too.

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl).catch((err) => logger.error(`loadURL failed: ${err}`));
  } else {
    win.loadFile(path.join(process.env.DIST!, 'index.html')).catch((err) => logger.error(`loadFile failed: ${err}`));
  }
  mainWindow = win;
  // Named so the settings handler knows which window may see the API keys.
  setMainWindowId(win.webContents.id);
  return win;
}

function applyHotkeys(): void {
  const s = store.load();
  const result = hotkeys.register({
    analyse: s.analyseHotkey,
    toggleOverlay: s.overlayHotkey,
    panic: s.panicHotkey,
  });
  for (const f of result.failed) {
    broadcast({ type: 'error', message: `Hotkey ${f.accelerator} could not be bound: ${f.reason}` });
  }
}

async function bootstrap(): Promise<void> {
  // Before anything reads a setting. The rename moved userData out from under
  // the previous build, and an app that comes up with no username and no
  // history looks broken rather than renamed.
  migrateUserData();

  // Every window, not just the main one. The advice HUD and the thought console
  // carry the same preload bridge and used to get none of these restrictions —
  // and no renderer fault in any of the three reached the log.
  app.on('web-contents-created', (_e, wc) => guardWebContents(wc));

  registerIpc(applyHotkeys);
  // The screen reader: loads its site profiles; the native helper only starts
  // when a profile is first pointed at a window.
  vision.init();
  engine.init(broadcast, () => store.load());
  autopilot.init(
    (state) => broadcast({ type: 'autopilot', state }),
    () => store.load(),
    (thought) => broadcast({ type: 'thought', thought }),
  );

  // AI access: the MCP server for Cursor, Claude, Codex and the like. Off
  // unless the user switched it on; local only either way.
  mcp.init(
    () => store.load(),
    (settings) => broadcast({ type: 'settings', settings }),
  );
  void mcp.applySettings();

  const state = store.load();
  startup.applyLaunchAtStartup(state.launchAtStartup);

  const hidden = startup.launchedHidden();
  ensureMainWindow(hidden);
  if (hidden) logger.info('autostarted — staying in the tray');

  hotkeys.installHandlers({
    analyse: () => {
      void engine.analyse();
    },
    toggleOverlay: () => {
      overlay.toggle(store.load());
      broadcast({ type: 'status', status: engine.status() });
    },
    panic: () => {
      // Deliberately unconditional and synchronous. This key exists for the
      // moment something is going wrong, so it must not depend on a window
      // being open, a read succeeding, or anything else being in a good state.
      autopilot.stop('Panic hotkey.');
      broadcast({ type: 'error', message: 'Autopilot halted by the panic hotkey.' });
    },
  });
  applyHotkeys();

  createTray({
    onOpen: () => void showMainWindow(),
    onToggleListening: () => {
      const s = engine.status();
      if (s.listening) engine.stop();
      else {
        const r = engine.start();
        if (!r.ok) broadcast({ type: 'error', message: r.message });
      }
    },
    onToggleOverlay: () => {
      overlay.toggle(store.load());
      broadcast({ type: 'status', status: engine.status() });
    },
    onQuit: () => void quit(),
  });

  // Discord Rich Presence is always on. syncRuntimeState() self-throttles, so
  // the presence tick doubles as the reconnect for a Discord that was not
  // running when we booted.
  discord.syncRuntimeState().catch(() => {});
  updatePresence();
  setInterval(updatePresence, 5_000);

  // Renew the licence while the app is open.
  //
  // This is where revocation actually lands: a key that has been revoked, or a
  // seat released from another machine, comes back 403 and the token is cleared
  // — so the app lapses within one interval rather than at the token's 48h
  // expiry. Fire once at boot too, so a machine left running overnight is not
  // half an hour stale the moment somebody wants to start a run.
  void license.heartbeat();
  setInterval(() => void license.heartbeat(), license.HEARTBEAT_INTERVAL_MS);

  logger.info(`${ctx.product} ready`);
}

/** Push the current engine state to Discord and the tray. */
function updatePresence(): void {
  const s = engine.status();
  updateTray(s);
  discord.syncRuntimeState().catch(() => {});

  // Presence never carries table, cards or stakes — only what the tool is
  // doing and how many hands it has looked at this session.
  if (s.analysing) {
    discord.setActivity('Analysing a hand', `${s.handsThisSession} hand${s.handsThisSession === 1 ? '' : 's'} this session`);
  } else if (s.listening) {
    discord.setActivity('Watching a table', `${s.handsThisSession} hand${s.handsThisSession === 1 ? '' : 's'} this session`);
  } else {
    discord.setActivity('Idle in Krypt Poker+', 'Real-time hold’em advisor');
  }
}

// ──────────────────────────────────────────────────────────────────────
// Lifecycle
// ──────────────────────────────────────────────────────────────────────

let quitInProgress = false;

/**
 * Run one teardown step, and never let it take the others down with it.
 *
 * Shutdown used to be a straight sequence, which meant the first throw skipped
 * everything after it — and what came after included `destroyTray()`. A
 * `discord.stopRuntimeState()` that threw on a dead RPC socket left the tray
 * icon orphaned: the process exits, Windows keeps drawing the icon until
 * something makes it repaint, and you find fifty of them that all vanish the
 * moment you hover the tray.
 */
function step(label: string, work: () => void): void {
  try {
    work();
  } catch (err) {
    logger.warn(`[quit] ${label} failed: ${(err as Error)?.message ?? err}`);
  }
}

async function quit(): Promise<void> {
  if (isQuitting || quitInProgress) return;
  quitInProgress = true;
  isQuitting = true;

  step('engine shutdown', () => engine.shutdown());
  // Flush before the process goes. The recorder appends as it goes so a crash
  // loses at most the last line, but a clean exit should lose nothing at all.
  step('recorder shutdown', () => recorder.stop({ reason: 'application quit' }));
  step('opponent reads', () => {
    opponents.commit();
    opponents.save();
  });

  app.quit();

  // Last resort. Everything above is time-boxed and everything in `before-quit`
  // is guarded, but a socket or a native handle nobody knows about can still
  // hold the loop open — and a process that will not die is worse than an
  // untidy exit, because it is the one you cannot see to kill. Unref'd, so on a
  // clean exit this timer never fires and never delays anything.
  setTimeout(() => {
    logger.warn('[quit] still alive after asking nicely — forcing the exit');
    app.exit(0);
  }, 3000).unref();
}

// Closing the last window is not a reason to exit — the tray icon is still
// there and the hotkey still works. Only quit() ends the process.
app.on('window-all-closed', () => {
  /* stay resident in the tray */
});

app.on('activate', () => {
  showMainWindow();
});

// A stray asynchronous error — a broken RPC socket, a dropped CDP session — must
// not take down a process the user is relying on mid-session. Electron shows
// its own crash dialog by default; this logs the cause and keeps going.
process.on('uncaughtException', (err) => {
  logger.error(`uncaught exception in main: ${err?.stack ?? err}`);
});
process.on('unhandledRejection', (reason) => {
  logger.error(`unhandled rejection in main: ${String(reason)}`);
});

/**
 * The single funnel for every exit — the tray's Quit, the window menu, Cmd+Q,
 * and a Windows shutdown all arrive here, so the hotkeys are always released
 * and the RPC socket is always closed. Leaking either means the next launch
 * cannot bind its own shortcut or connect to Discord.
 */
app.on('before-quit', () => {
  isQuitting = true;

  // Every step is on its own. Ordered by what it costs to skip: a loop still
  // acting on a live table first, then the things that outlive the process if
  // they are missed — the tray icon, the always-on-top windows, the global
  // hotkeys — and the merely tidy last.
  step('stopping the autopilot', () => autopilot.stop('Application closing.'));
  // After the autopilot, because stopping it closes the run — and the closing
  // record is the one worth not losing.
  step('flushing the hand history', () => history.flush());
  step('destroying the tray icon', () => destroyTray());
  step('closing the advice HUD', () => overlay.destroy());
  step('closing the thought console', () => thoughtHud.destroy());
  step('releasing hotkeys', () => hotkeys.unregister());
  step('closing the AI access server', () => void mcp.stop());
  step('closing the table connection', () => stakeTable.disconnect());
  step('stopping the screen reader', () => vision.shutdown());
  step('engine shutdown', () => engine.shutdown());
  step('Discord presence', () => discord.stopRuntimeState());
});

/**
 * Ctrl+C, and whatever a supervisor sends.
 *
 * Without these the signal killed the process outright: no `before-quit`, so no
 * `destroyTray()`, so an icon left behind in the tray — one per run, which is
 * how a few weeks of `npm run dev` becomes fifty of them.
 */
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    // Handling the signal means Node stops killing the process for us, so the
    // second one has to mean what the first one used to. Anybody pressing
    // Ctrl+C twice has decided they are done negotiating.
    if (quitInProgress) {
      logger.warn(`received ${signal} while already shutting down — exiting now`);
      app.exit(1);
      return;
    }
    logger.info(`received ${signal} — shutting down`);
    void quit();
  });
}
