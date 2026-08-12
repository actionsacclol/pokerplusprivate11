/**
 * The advice HUD: the recommendation, over the poker client.
 *
 * The window itself lives in `hudWindow.ts` — every flag in it is load-bearing
 * and the thought console wants exactly the same one, so it is built once
 * there. What is left here is this HUD's own concerns: which settings it reads,
 * and holding the last advice so a cold-started window does not miss the event
 * that opened it.
 */

import type { AdvicePayload, AppSettings } from '@shared/types';
import { HudWindow, type HudLook, type HudPlacement } from './hudWindow';
import * as store from './settings-store';

/**
 * The most recent advice, held so a cold-started overlay does not miss the
 * event that caused it to open. The renderer drains this on mount.
 */
let pending: AdvicePayload | null = null;

/**
 * Set when the user hid the HUD, cleared when they show it again.
 *
 * `publish()` calls `show()` so a HUD that has never been opened appears with the
 * first advice — which also meant pressing the hotkey to hide it bought one hand
 * of silence before the next read put it straight back. Hiding is now a decision
 * that lasts until it is reversed.
 */
let suppressed = false;

const hud = new HudWindow(
  {
    id: 'advice',
    title: 'Krypt Poker+ — HUD',
    file: 'overlay.html',
    minWidth: 280,
    minHeight: 140,
    place: (workArea, size) => ({
      x: Math.round(workArea.x + workArea.width - size.width - 24),
      y: Math.round(workArea.y + 24),
    }),
  },
  // Written as it moves rather than on a button: a HUD nudged into place should
  // stay there even if the app is killed rather than closed.
  (p) => store.update({ overlayX: p.x, overlayY: p.y, overlayWidth: p.width, overlayHeight: p.height }),
);

function placementOf(settings: AppSettings): HudPlacement {
  return {
    x: settings.overlayX,
    y: settings.overlayY,
    width: settings.overlayWidth,
    height: settings.overlayHeight,
  };
}

function lookOf(settings: AppSettings): HudLook {
  return {
    opacity: settings.overlayOpacity,
    scale: settings.overlayScale,
    locked: settings.overlayLocked,
    contentProtection: settings.overlayContentProtection,
  };
}

export function isVisible(): boolean {
  return hud.isVisible();
}

export function show(settings: AppSettings): void {
  if (!settings.overlayEnabled) return;
  suppressed = false;
  hud.show(placementOf(settings), lookOf(settings));
}

export function hide(): void {
  suppressed = true;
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
  pending = null;
  hud.destroy();
}

/** Push a new recommendation to the HUD, opening it if it is not already up. */
export function publish(advice: AdvicePayload, settings: AppSettings): void {
  pending = advice;
  if (!settings.overlayEnabled) return;
  // Still delivered while hidden, so re-showing it is instant and correct rather
  // than blank until the next hand.
  if (suppressed) {
    hud.send('overlay:advice', advice);
    return;
  }
  show(settings);
  hud.send('overlay:advice', advice);
}

/** Mirror the session tallies onto the HUD, so the stats strip stays live. */
export function publishState(state: unknown): void {
  hud.send('autopilot:state', state);
}

/** Drained by the overlay renderer on mount so a cold start shows the last advice. */
export function drainPending(): AdvicePayload | null {
  return pending;
}

export function applySettings(settings: AppSettings): void {
  if (!settings.overlayEnabled) {
    // `hud.hide()`, not `hide()`. Turning the feature off is not the user hiding
    // the HUD, and marking it suppressed here would mean switching it back on in
    // Settings left a HUD that never reappeared — `publish()` would keep feeding
    // a window it had been told to leave closed.
    hud.hide();
    return;
  }
  // Only forced when the window is not where the settings say it should be —
  // otherwise every save would yank a HUD the user had just dragged.
  const current = hud.placement();
  const want = placementOf(settings);
  if (current && (current.width !== want.width || current.height !== want.height)) {
    hud.setPlacement({ ...current, width: want.width, height: want.height });
  }
  hud.applyLook(lookOf(settings));
}

/** Current position, so Settings can persist where the user left it. */
export function position(): { x: number; y: number } | null {
  const p = hud.placement();
  return p ? { x: p.x, y: p.y } : null;
}

export function moveTo(x: number, y: number): void {
  const p = hud.placement();
  if (p) hud.setPlacement({ ...p, x, y });
}
