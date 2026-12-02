/**
 * Runtime lockdown for a packaged build (kryptguidelines §9).
 *
 * ## What this is for
 *
 * Krypt Poker+ is licensed — a run will not start without the server having
 * confirmed a key recently (see `license.ts`). That check lives in the main
 * process, so against a stock Electron app it is defeated the lazy way: unzip
 * the installer, open the main bundle — readable JavaScript, DevTools a
 * keystroke away — and delete the four lines that call it. This file, together
 * with the bytecode step and the Electron fuses, is what turns that ten-minute
 * patch into an afternoon's work against an opaque `.jsc` blob.
 *
 * So this is friction, not protection, and the distinction is load-bearing:
 *
 *   - It raises the cost of removing the licence check, or rebranding the app,
 *     from *ten minutes* to *an afternoon*.
 *   - It does not, and cannot, stop somebody who wants to spend the afternoon.
 *     Every Electron app can be unpacked by someone determined. Nothing here
 *     pretends otherwise, and no future change to this file should be justified
 *     by pretending otherwise.
 *
 * The three things that would make this worse rather than better, and are
 * therefore not here: a second phone-home (the licence already is one), refusing
 * to run for any reason but a failed licence, and anything that makes a genuine
 * fault harder for the user to report. A person whose app has broken needs the
 * log, the version and a support answer — never a lecture about tampering. Which
 * is why every check below either does nothing at all or logs one plain line and
 * exits, and why the whole file is inert unless `app.isPackaged`: development
 * must be exactly as debuggable as it was.
 *
 * ## The layers
 *
 * 1. `refuseDebugLaunch()` — the process will not start under a debugger or with
 *    Chromium's code-injection switches. Called before anything else in `main`.
 * 2. `devToolsAllowed()` — feeds `webPreferences.devTools` on every window.
 * 3. `guardDevTools()` — swallows the DevTools chords and shuts a DevTools
 *    window that somehow opened anyway. Wired per-WebContents, so it covers
 *    windows nobody has written yet.
 *
 * Two more layers live outside this file, because they are build-time:
 * `scripts/harden.mjs` compiles the main process to V8 bytecode, and
 * `scripts/after-pack.cjs` blows the Electron fuses. See those files.
 */

import { execFileSync } from 'node:child_process';
import inspector from 'node:inspector';
import { app, type WebContents } from 'electron';
import { isDevToolsChord, refusedSwitches, virtualMachineMarker } from '@shared/hardening';
import { logger } from './logger';

/**
 * Every check here is packaged-only.
 *
 * `npm run dev` must keep its DevTools, its `--inspect` and its stack traces. A
 * hardening layer that made the app harder to work on would cost the project
 * more than the rebrand it prevents, and it would be quietly disabled inside a
 * week — which is the worst of both.
 */
function active(): boolean {
  return app.isPackaged;
}

/**
 * Refuse to start under a debugger.
 *
 * Returns true if it has decided to exit, so `main` can stop rather than boot a
 * process that is on its way down.
 *
 * `app.exit` rather than `app.quit`: quit runs `before-quit`, and `before-quit`
 * tears down a session that was never built. Exit code 1 because this is a
 * refusal, and a supervisor should see it as one.
 */
export function refuseDebugLaunch(): boolean {
  if (!active()) return false;

  const found = refusedSwitches(process.argv);
  if (found.length === 0) return false;

  // One line, and it says what to do about it. Somebody who hit this by
  // accident — a launcher script, a Steam-style wrapper, an antivirus that
  // relaunches things with extra arguments — needs to know which argument to
  // drop, not that they have been caught doing something.
  logger.error(
    `refusing to start: this build does not run with ${found.map((f) => `--${f}`).join(' ')}. ` +
      'Remove the switch and launch it again.',
  );
  app.exit(1);
  return true;
}

/**
 * Whether windows may open DevTools. Spread into `webPreferences` as
 * `devTools: devToolsAllowed()` — Electron reads it once, at window creation.
 *
 * With this false, `openDevTools()` is a no-op inside Electron itself, which is
 * why it is the layer that actually matters and the chord blocking below is only
 * tidiness.
 */
export function devToolsAllowed(): boolean {
  return !active();
}

/**
 * Swallow the DevTools keystrokes on one WebContents, and close a DevTools
 * window that opened despite the above.
 *
 * Called from `guardWebContents`, which is wired to
 * `app.on('web-contents-created')` — so this reaches the main window, both HUDs,
 * and any window added later without anybody remembering to come back here.
 * That is the whole reason it takes a WebContents rather than a BrowserWindow.
 */
export function guardDevTools(wc: WebContents): void {
  if (!active()) return;

  wc.on('before-input-event', (event, input) => {
    if (isDevToolsChord(input)) event.preventDefault();
  });

  // Belt to the braces. `devTools: false` should make this unreachable; if a
  // window is ever created without going through it, this is what notices —
  // and it says so, because a window with default webPreferences is a bug in
  // this app rather than something the user did.
  wc.on('devtools-opened', () => {
    logger.warn('a DevTools window opened on a packaged build — closing it');
    wc.closeDevTools();
  });
}

// ── Environment signals (VM / debugger), reported to the licence server ─────
//
// These are NOT gates that ban or lock — a client-side ban would only ever hit
// honest users, since a cracker patches the check out. They are signals the
// app reports on its licence calls, so the SERVER can attach the buyer's
// identity and put an alert in front of a human. The one enforcement here is a
// polite run-start refusal on a VM (see license.assertRunnable), which the
// user is told about and can act on by moving to their own PC.

let vmReason: string | null | undefined;

/**
 * A definite virtual-machine marker for this machine, or null. Read once from
 * the SMBIOS strings in the registry — the same values Windows shows as system
 * manufacturer/model — and cached. Packaged-only and best-effort: a machine
 * whose registry cannot be read is treated as a real PC, never blocked on a
 * failed lookup.
 */
export function virtualMachineReason(): string | null {
  if (vmReason !== undefined) return vmReason;
  if (!active()) {
    vmReason = null;
    return vmReason;
  }
  try {
    const read = (value: string): string => {
      try {
        const out = execFileSync(
          'reg',
          ['query', 'HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS', '/v', value],
          { encoding: 'utf8', timeout: 4000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
        );
        // `…    REG_SZ    VMware, Inc.` → the tail after the type token.
        const m = out.match(/REG_\w+\s+(.+)\s*$/m);
        return m ? m[1].trim() : '';
      } catch {
        return '';
      }
    };
    vmReason = virtualMachineMarker(read('SystemManufacturer'), read('SystemProductName'), read('BIOSVendor'));
    if (vmReason) logger.warn(`[hardening] this machine looks virtual: ${vmReason}`);
  } catch {
    vmReason = null;
  }
  return vmReason;
}

/**
 * Whether a debugger (the Node inspector) is attached to THIS process right
 * now. Scoped to our own process on purpose — this app does not, and will not,
 * enumerate what else the user is running; that scans nothing and bans nobody,
 * it only reports that someone is poking at us. Cheap enough to call live.
 */
export function debuggerAttached(): boolean {
  if (!active()) return false;
  try {
    return typeof inspector.url() === 'string';
  } catch {
    return false;
  }
}
