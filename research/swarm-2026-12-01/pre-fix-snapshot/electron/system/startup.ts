import { app } from 'electron';
import { logger } from './logger';

/**
 * OS login item. Uses Electron's own login-item API rather than writing to
 * HKCU\...\Run directly — same effect, no elevation, and Windows removes it
 * cleanly on uninstall.
 */

const HIDDEN_FLAG = '--krypt-autostart';

export function applyLaunchAtStartup(enabled: boolean): void {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return;
  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      // Autostart goes straight to the tray: nobody wants a poker HUD's
      // settings window in their face every time they log in.
      args: enabled ? [HIDDEN_FLAG] : [],
    });
  } catch (err) {
    logger.warn(`[startup] could not update login item: ${(err as Error).message}`);
  }
}

export function launchedHidden(): boolean {
  if (process.argv.includes(HIDDEN_FLAG)) return true;
  try {
    return app.getLoginItemSettings().wasOpenedAtLogin === true;
  } catch {
    return false;
  }
}
