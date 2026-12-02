/**
 * The second HUD: what the autopilot is thinking, while it thinks it.
 *
 * The loop already produced all of this — it went to the log file one
 * `logger.warn` at a time, where it is neither live nor readable while a hand
 * is in progress. Watching an unattended bot play through a log tail is how you
 * find out twenty hands later that it has been folding every turn.
 *
 * So the same reasoning is emitted as structured thoughts and drawn on a second
 * always-on-top window beside the table. It is a *view*: nothing here decides
 * anything, and a HUD that is closed changes nothing about how the loop plays.
 *
 * The ring buffer is the other half. A window opened halfway through a session
 * would otherwise start blank and stay blank until the next hand, which is
 * exactly when you want to see what it has been doing.
 */

import type { AppSettings, AutopilotThought } from '@shared/types';
import { HudWindow, type HudLook, type HudPlacement } from './hudWindow';
import * as store from './settings-store';

/**
 * How much history a freshly opened console shows.
 *
 * Bounded because this runs for hours unattended and every thought is retained
 * in the main process. A few hundred lines is more than anybody scrolls back
 * through, and the log file is still there for the rest.
 */
const HISTORY = 300;

const history: AutopilotThought[] = [];
let counter = 0;

const hud = new HudWindow(
  {
    id: 'thoughts',
    title: 'Krypt Poker+ — Thoughts',
    file: 'thoughts.html',
    minWidth: 260,
    minHeight: 140,
    // Down the *left* edge by default. The advice HUD lives top-right, and two
    // always-on-top windows opening on the same corner is how you discover the
    // second one by finding it underneath the first.
    place: (workArea, size) => ({
      x: Math.round(workArea.x + 24),
      y: Math.round(workArea.y + Math.max(12, (workArea.height - size.height) / 2)),
    }),
  },
  (p) =>
    store.update({
      thoughtHud: { ...store.load().thoughtHud, x: p.x, y: p.y, width: p.width, height: p.height },
    }),
);

function placementOf(settings: AppSettings): HudPlacement {
  const h = settings.thoughtHud;
  return { x: h.x, y: h.y, width: h.width, height: h.height };
}

function lookOf(settings: AppSettings): HudLook {
  const h = settings.thoughtHud;
  return { opacity: h.opacity, scale: h.scale, locked: h.locked, contentProtection: h.contentProtection };
}

export function isVisible(): boolean {
  return hud.isVisible();
}

export function show(settings: AppSettings): void {
  hud.show(placementOf(settings), lookOf(settings));
}

export function hide(): void {
  hud.hide();
}

export function toggle(settings: AppSettings): boolean {
  if (isVisible()) {
    hide();
    return false;
  }
  show(settings);
  return true;
}

/** Take the mouse while the pointer is over the HUD's own controls. */
export function setInteractive(on: boolean): void {
  hud.setInteractive(on);
}

export function destroy(): void {
  hud.destroy();
}

export function applySettings(settings: AppSettings): void {
  if (!settings.thoughtHud.enabled) {
    hide();
    return;
  }
  const current = hud.placement();
  const want = placementOf(settings);
  if (current && (current.width !== want.width || current.height !== want.height)) {
    hud.setPlacement({ ...current, width: want.width, height: want.height });
  }
  hud.applyLook(lookOf(settings));
}

/**
 * Record a thought and show it.
 *
 * Always recorded, even with the HUD closed — the history is what makes opening
 * it mid-session useful, and a thought that was never kept cannot be shown
 * later. Sending to a closed window is a no-op rather than an error.
 */
export function publish(
  thought: Omit<AutopilotThought, 'id' | 'at'>,
  emit: (t: AutopilotThought) => void,
): AutopilotThought {
  counter += 1;
  const full: AutopilotThought = { ...thought, id: `t${counter}`, at: Date.now() };

  history.push(full);
  if (history.length > HISTORY) history.splice(0, history.length - HISTORY);

  hud.send('thoughts:one', full);
  // Also to the main window, so the Console page can show the same stream
  // without a second copy of any of this.
  emit(full);
  return full;
}

/** Mirror the session tallies onto the HUDs, so the stats strip stays live. */
export function publishState(state: unknown): void {
  hud.send('autopilot:state', state);
}

/** Drained by the renderer on mount, so a window opened mid-session is not blank. */
export function drainHistory(): AutopilotThought[] {
  return history.slice();
}

export function clear(): void {
  history.length = 0;
  hud.send('thoughts:clear', null);
}
