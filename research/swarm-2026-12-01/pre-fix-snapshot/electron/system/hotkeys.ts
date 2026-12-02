import { globalShortcut } from 'electron';
import { logger } from './logger';

/**
 * Global-hotkey manager. Wraps Electron's `globalShortcut` with a
 * register-all / unregister-all lifecycle so the main process can rebind keys
 * atomically whenever the user edits them. The renderer never registers a
 * hotkey itself — it publishes intent through IPC.
 *
 * Electron's global shortcuts reach into fullscreen-windowed games, which is
 * how the poker client will be running. They do NOT reach into exclusive
 * fullscreen; that is a compositor limit and is documented rather than worked
 * around (kryptguidelines §6).
 */

export type HotkeyAction = 'analyse' | 'toggleOverlay' | 'panic';

export type HotkeyHandlers = Record<HotkeyAction, () => void>;

export interface HotkeyBindings {
  analyse: string;
  toggleOverlay: string;
  /**
   * Halts the autopilot from anywhere, including with the browser focused.
   * The one hotkey that matters while the loop is running, which is why it is
   * a global accelerator rather than a button in a window you may not have in
   * front of you.
   */
  panic: string;
}

export interface RegisterFailure {
  action: HotkeyAction;
  accelerator: string;
  reason: string;
}

let handlers: HotkeyHandlers | null = null;
let registered: string[] = [];

export function installHandlers(h: HotkeyHandlers): void {
  handlers = h;
}

export function register(bindings: HotkeyBindings): { ok: boolean; failed: RegisterFailure[] } {
  unregister();
  const failed: RegisterFailure[] = [];

  (Object.entries(bindings) as Array<[HotkeyAction, string]>).forEach(([action, accelerator]) => {
    const trimmed = accelerator?.trim();
    if (!trimmed) return; // empty = intentionally unbound
    try {
      const okReg = globalShortcut.register(trimmed, () => {
        handlers?.[action]?.();
      });
      if (okReg) registered.push(trimmed);
      else failed.push({ action, accelerator: trimmed, reason: 'Another app already owns this shortcut.' });
    } catch (err) {
      failed.push({ action, accelerator: trimmed, reason: (err as Error).message });
    }
  });

  if (failed.length) {
    for (const f of failed) logger.warn(`[hotkeys] ${f.action} → ${f.accelerator}: ${f.reason}`);
  } else {
    logger.info(`[hotkeys] bound ${registered.join(', ') || 'nothing'}`);
  }
  return { ok: failed.length === 0, failed };
}

export function unregister(): void {
  for (const accel of registered) {
    try {
      globalShortcut.unregister(accel);
    } catch {
      /* Electron GCs them on quit anyway */
    }
  }
  registered = [];
}

/**
 * Probe-register an accelerator and immediately release it, so the Settings
 * page can gate Save on validity without a round-trip per keystroke.
 */
export function isValidAccelerator(accelerator: string): boolean {
  const trimmed = accelerator?.trim();
  if (!trimmed) return true; // empty is allowed
  if (registered.includes(trimmed)) return true; // already ours
  try {
    const okReg = globalShortcut.register(trimmed, () => {});
    if (okReg) globalShortcut.unregister(trimmed);
    return okReg;
  } catch {
    return false;
  }
}
