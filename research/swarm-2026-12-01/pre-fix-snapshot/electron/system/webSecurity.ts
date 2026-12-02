import { shell, type WebContents } from 'electron';
import { logger } from './logger';
import { guardDevTools } from './hardening';

/**
 * Renderer lockdown. The UI never needs to navigate anywhere or open a child
 * window — the only external links are the two Krypt URLs, and those go to the
 * system browser. Anything else is refused, so a bad link in rendered content
 * cannot turn the app window into an uncontrolled browser.
 *
 * Takes a WebContents rather than a BrowserWindow so it can be wired to
 * `app.on('web-contents-created')` and cover every window the app will ever
 * open. It used to be called once, by hand, on the main window — which left the
 * advice HUD *and* the thought console holding the same preload bridge with none
 * of these restrictions, and would have left any window added later in the same
 * state.
 */
export function guardWebContents(wc: WebContents): void {
  // Swallow the DevTools chords and close a DevTools window that opened anyway.
  // Packaged-only and independent of the `devTools: false` on each window, so a
  // window created later without that flag still lands here.
  guardDevTools(wc);

  /**
   * Bring the renderer's own errors into the log.
   *
   * They had nowhere to go. A packaged app has no console attached, so a React
   * error, a failed fetch or a Content-Security-Policy violation left the window
   * blank or half-drawn and produced not one line anybody could read — the main
   * process went on logging "ready" quite happily. That is the worst shape a fault
   * can have: invisible to the user, invisible to the log, and invisible in the
   * diagnostics bundle.
   *
   * Warnings and errors only. Levels 0 and 1 are React's development chatter and
   * would bury everything else.
   */
  wc.on('console-message', (_event, level, message, line, sourceId) => {
    if (level < 2) return;
    const where = sourceId ? ` (${sourceId.split('/').pop()}:${line})` : '';
    const say = level >= 3 ? logger.error : logger.warn;
    say(`[renderer] ${message}${where}`);
  });

  const win = { webContents: wc };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) {
      shell.openExternal(url).catch((e) => logger.warn(`[web] openExternal failed: ${(e as Error).message}`));
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    const dev = process.env.VITE_DEV_SERVER_URL;
    if (dev && url.startsWith(dev)) return; // HMR
    event.preventDefault();
    if (/^https:\/\//i.test(url)) {
      shell.openExternal(url).catch((e) => logger.warn(`[web] openExternal failed: ${(e as Error).message}`));
    }
  });

  win.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
}
