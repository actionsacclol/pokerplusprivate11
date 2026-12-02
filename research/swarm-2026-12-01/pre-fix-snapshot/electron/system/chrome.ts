// Launching a debuggable Chrome for the poker client.
//
// `--remote-debugging-port` is refused by a Chrome that is already running with
// your normal profile, and pointing it at that profile would also mean this app
// could see every other tab you have open. So we launch a *separate* instance
// against a profile directory inside our own userData. Your everyday browser is
// untouched, this window holds one login, and closing it ends the session.
//
// The profile is persistent on purpose: Stake's login should survive a restart,
// otherwise every launch is a fresh sign-in with an email code.

import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import { logger } from './logger';
import { isRunning } from './cdp';

export const DEFAULT_PORT = 9333;

/**
 * Where a Chromium-family browser usually lives, most-preferred first.
 *
 * Per platform, and that is the whole point: this used to read `PROGRAMFILES`,
 * `PROGRAMFILES(X86)` and `LOCALAPPDATA` and append `.exe` names. On macOS and
 * Linux all three environment variables are undefined, so the roots list came
 * back empty, the loop never ran, and `findBrowser` returned null — which meant
 * the app could not launch a browser, could not attach to one, and therefore
 * could do nothing at all on either platform.
 */
function candidatePaths(): string[] {
  const env = process.env;

  if (process.platform === 'darwin') {
    // Both the system-wide and per-user Applications folders. The executable
    // inside a bundle is named after the bundle, not after the vendor.
    const homeApps = path.join(os.homedir(), 'Applications');
    const bundles = ['Google Chrome', 'Google Chrome Beta', 'Brave Browser', 'Microsoft Edge', 'Chromium'];
    const out: string[] = [];
    for (const root of ['/Applications', homeApps]) {
      for (const b of bundles) out.push(path.join(root, `${b}.app`, 'Contents', 'MacOS', b));
    }
    return out;
  }

  if (process.platform === 'linux') {
    // Binaries rather than bundles, and the names differ per distribution and
    // per packaging method — hence the spread of both directories and names.
    const names = [
      'google-chrome-stable',
      'google-chrome',
      'chromium-browser',
      'chromium',
      'brave-browser',
      'microsoft-edge-stable',
      'microsoft-edge',
    ];
    // No /snap/bin. A snap-confined browser cannot write to a --user-data-dir
    // outside its own sandbox, so preferring one over "none found" trades a clear
    // message for a browser that launches, fails to use the profile, and leaves the
    // launch polling for twenty seconds before blaming the debugging port.
    // Flatpak is kept: its exported wrapper honours a path under $HOME.
    const dirs = ['/usr/bin', '/usr/local/bin', '/opt/google/chrome', '/var/lib/flatpak/exports/bin'];
    const out: string[] = [];
    for (const dir of dirs) for (const n of names) out.push(path.join(dir, n));
    // Chrome's own .deb installs here under a fixed name.
    out.push('/opt/google/chrome/chrome');
    return out;
  }

  const roots = [env['PROGRAMFILES'], env['PROGRAMFILES(X86)'], env['LOCALAPPDATA']].filter(Boolean) as string[];
  const out: string[] = [];
  for (const root of roots) {
    out.push(path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    out.push(path.join(root, 'Google', 'Chrome Beta', 'Application', 'chrome.exe'));
    out.push(path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    out.push(path.join(root, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'));
  }
  return out;
}

/**
 * Resolve what the user typed into something that can actually be executed.
 *
 * On macOS the obvious thing to enter is `/Applications/Google Chrome.app`, and
 * that is a *directory*. `existsSync` says yes, `spawn` then fails with EACCES,
 * and because that arrives as an async 'error' event it used to be swallowed —
 * leaving the launch to time out after twenty seconds and report that the
 * browser "never opened its debugging port", which is not what happened.
 */
function resolveExecutable(p: string): string | null {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(p);
  } catch {
    return null;
  }
  if (stat.isFile()) return p;
  if (!stat.isDirectory()) return null;

  // A .app bundle: the binary is Contents/MacOS/<bundle name>, and when that
  // does not hold, whatever single executable is in there.
  const inner = path.join(p, 'Contents', 'MacOS');
  const named = path.join(inner, path.basename(p).replace(/\.app$/i, ''));
  try {
    if (fs.statSync(named).isFile()) return named;
  } catch {
    /* fall through to scanning */
  }
  try {
    const found = fs.readdirSync(inner).find((f) => fs.statSync(path.join(inner, f)).isFile());
    return found ? path.join(inner, found) : null;
  } catch {
    return null;
  }
}

export function findBrowser(explicit?: string): string | null {
  if (explicit) {
    const resolved = resolveExecutable(explicit);
    if (resolved) return resolved;
    // Deliberately falls through rather than returning null: a stale path in
    // settings should not stop the app finding the browser that is installed.
  }
  for (const p of candidatePaths()) {
    try {
      const resolved = resolveExecutable(p);
      if (resolved) return resolved;
    } catch {
      /* unreadable path, try the next */
    }
  }
  return null;
}

export function profileDir(): string {
  return path.join(app.getPath('userData'), 'browser-profile');
}

let child: ChildProcess | null = null;

export interface LaunchResult {
  ok: boolean;
  port: number;
  message: string;
  /** True when we attached to an instance that was already listening. */
  reused: boolean;
  browserPath?: string;
}

export async function launch(opts: { port?: number; url?: string; browserPath?: string } = {}): Promise<LaunchResult> {
  const port = opts.port ?? DEFAULT_PORT;

  if (await isRunning(port)) {
    return { ok: true, port, reused: true, message: `Attached to the browser already listening on ${port}.` };
  }

  const exe = findBrowser(opts.browserPath);
  if (!exe) {
    return {
      ok: false,
      port,
      reused: false,
      message: 'No Chrome, Edge or Brave install found. Set the browser path in Settings.',
    };
  }

  const dir = profileDir();
  fs.mkdirSync(dir, { recursive: true });

  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${dir}`,
    // `--remote-allow-origins=*` used to be here, justified by a comment about
    // the port binding somewhere random without it. That is not what the flag
    // does: it whitelists Origin headers on the DevTools WebSocket, and this app
    // sends none — cdp.ts constructs its `ws` client with no `origin` option, so
    // no header goes out and there is nothing for Chrome to check. All the flag
    // did was widen who else could drive this browser.
    '--no-first-run',
    '--no-default-browser-check',
    // ── Do not throttle the table ──────────────────────────────────────────
    //
    // Chrome assumes a window nobody can see is a window nobody needs. Cover it
    // with another app — which is exactly what this app's own window does — and
    // the renderer is deprioritised, its timers are throttled to about one wake
    // a minute, and on Windows the occlusion detector reaches the same verdict
    // for a window that is merely behind another one.
    //
    // For an ordinary page that is a battery saving. For an unattended autopilot
    // run it is a stalled client and a seat sat out of a table it is sitting at.
    // `CalculateNativeWinOcclusion` is the Windows-specific half: the switch
    // above it covers the case where Chrome has decided the window is occluded,
    // and disabling the feature stops it deciding that in the first place.
    //
    // None of this touches the read path — the table is read out of the DOM, not
    // off the screen, so being covered was never a problem for us. It is the
    // client's own timers that need the window to count as alive.
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-features=Translate,MediaRouter,CalculateNativeWinOcclusion',
    // Keep the window a normal, human-shaped browser. Nothing here disables a
    // security feature or hides the automation surface; it only stops the
    // first-run noise from covering the table.
    '--start-maximized',
  ];
  // Validated here rather than in the settings store, because this is the single
  // place a URL becomes a command-line argument. A hand-edited settings.json
  // holding `--headless` would otherwise be passed to Chrome as a switch rather
  // than opened as a page.
  if (opts.url) {
    try {
      const u = new URL(opts.url);
      if (u.protocol === 'http:' || u.protocol === 'https:') args.push(opts.url);
      else logger.warn(`[chrome] refusing to open a ${u.protocol} url — only http and https are passed through`);
    } catch {
      logger.warn('[chrome] the configured page is not a url — opening the browser without it');
    }
  }

  child = spawn(exe, args, { detached: true, stdio: 'ignore' });

  // A spawn failure arrives asynchronously, and with nothing listening it used
  // to reach the process-wide uncaughtException handler and be logged where
  // nobody was looking — while this function went on to poll for twenty seconds
  // and then blame the debugging port for a browser that never started.
  let spawnError: string | null = null;
  child.on('error', (err) => {
    spawnError = (err as NodeJS.ErrnoException).code
      ? `${(err as NodeJS.ErrnoException).code} — ${err.message}`
      : err.message;
    logger.error(`[chrome] could not start ${exe}: ${spawnError}`);
    child = null;
  });
  child.on('exit', (code) => {
    logger.info(`Browser exited (${code ?? 'signal'}).`);
    child = null;
  });
  child.unref();

  // Chrome writes the DevTools port only once it is ready to accept sockets,
  // so poll rather than assuming a fixed startup time on a cold profile.
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (spawnError) {
      return {
        ok: false,
        port,
        reused: false,
        message: `Could not start ${path.basename(exe)}: ${spawnError}`,
        browserPath: exe,
      };
    }
    if (await isRunning(port)) {
      return { ok: true, port, reused: false, message: `Browser launched on port ${port}.`, browserPath: exe };
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  return { ok: false, port, reused: false, message: 'Browser started but never opened its debugging port.', browserPath: exe };
}

export function stop(): void {
  if (!child) return;
  try {
    child.kill();
  } catch {
    /* already gone */
  }
  child = null;
}

export function launched(): boolean {
  return child !== null;
}
