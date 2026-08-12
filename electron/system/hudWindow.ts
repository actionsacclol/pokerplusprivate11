/**
 * A HUD window: transparent, always on top, and normally click-through.
 *
 * Both heads-up displays — the advice card and the thought console — want
 * exactly the same window, so it is built once here rather than twice. Every
 * flag is load-bearing (kryptguidelines §6):
 *
 *   - backgroundColor '#00000000' — eight zeros. Anything shorter tints dark
 *     games grey.
 *   - showInactive() on every reveal — a plain show() would steal focus from
 *     the table and cause an alt-tab stutter mid-hand. The window itself stays
 *     focusable; see applyLook, where that turns out to be what makes the
 *     unlock button clickable at all.
 *   - type:'toolbar' on win32 keeps it out of Alt-Tab.
 *   - the always-on-top / workspace / click-through flags are re-asserted on
 *     every reveal, because Windows quietly drops them across hide/show.
 *
 * ## Locked and unlocked
 *
 * A click-through window cannot be dragged, because the drags go to the poker
 * client underneath it — which is the whole point of click-through and also the
 * reason the HUD could never be moved. So placement lives behind a lock:
 *
 *   - **Locked** (the normal state) is the window described above. Nothing in
 *     it is interactive and the mouse never knows it is there.
 *   - **Unlocked** takes the mouse back and becomes resizable. The renderer
 *     draws a handle to grab.
 *
 * Position and size are saved as they change rather than on a button, so a
 * window nudged into place stays there even if the app is killed rather than
 * closed. The writes are debounced: a drag emits a `moved` per frame and
 * settings are on disk.
 */

import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import { logger } from './logger';
import { devToolsAllowed } from './hardening';

export interface HudPlacement {
  /** -1/-1 is the "never placed" sentinel. It cannot be `< 0`: secondary
   *  monitors legitimately live at negative coordinates on Windows (§6). */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HudLook {
  opacity: number;
  /** Content zoom, applied to the page rather than the box. */
  scale: number;
  /** Locked means click-through: no dragging, no resizing, no focus. */
  locked: boolean;
  /** Hides the HUD from OBS and other recorders. */
  contentProtection: boolean;
}

export interface HudSpec {
  /** Identifies the window in logs, and reaches the renderer as `?hud=`. */
  id: string;
  title: string;
  /** Entry HTML, relative to the built renderer root. */
  file: string;
  minWidth: number;
  minHeight: number;
  /** Where it lands the first time, measured from the work area's edges. */
  place: (workArea: Electron.Rectangle, size: { width: number; height: number }) => { x: number; y: number };
}

/** How long a drag has to settle before the placement is written to disk. */
const SAVE_DEBOUNCE_MS = 400;

export class HudWindow {
  private win: BrowserWindow | null = null;
  private shown = false;
  private saveTimer: NodeJS.Timeout | null = null;
  /**
   * The last look applied, replayed once the page is actually up.
   *
   * `applyLook` runs the moment the window is created, which is well before the
   * renderer has loaded enough to have a listener — so the first push is sent
   * into nothing. Without the replay, a HUD unlocked from Settings and then
   * opened comes up drawing itself as locked: no drag bar, on a window that is
   * perfectly draggable.
   */
  private lastLook: HudLook | null = null;

  constructor(
    private readonly spec: HudSpec,
    /** Called when the user has finished moving or resizing it. */
    private readonly onPlacement: (placement: HudPlacement) => void,
  ) {}

  isVisible(): boolean {
    return this.shown && !!this.win && !this.win.isDestroyed();
  }

  /** The live window, or null. Callers must handle null rather than assume. */
  private alive(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null;
  }

  private ensure(placement: HudPlacement, look: HudLook): BrowserWindow {
    const existing = this.alive();
    if (existing) return existing;

    const width = Math.max(this.spec.minWidth, Math.round(placement.width));
    const height = Math.max(this.spec.minHeight, Math.round(placement.height));
    const unplaced = placement.x === -1 && placement.y === -1;
    const pos = unplaced
      ? this.spec.place(screen.getPrimaryDisplay().workArea, { width, height })
      : { x: Math.round(placement.x), y: Math.round(placement.y) };

    const w = new BrowserWindow({
      x: pos.x,
      y: pos.y,
      width,
      height,
      minWidth: this.spec.minWidth,
      minHeight: this.spec.minHeight,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      // Always focusable — see applyLook for why this is not `!look.locked`.
      focusable: true,
      skipTaskbar: true,
      resizable: !look.locked,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      hasShadow: false,
      acceptFirstMouse: false,
      title: this.spec.title,
      ...(process.platform === 'win32' ? { type: 'toolbar' as const } : {}),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
        // Off in a packaged build, so the HUDs cannot be used as a DevTools way
        // in either (§9). The chord guard on web-contents-created is the belt to
        // this brace.
        devTools: devToolsAllowed(),
      },
      show: false,
    });

    // The id reaches the renderer as a query parameter, so one preload can
    // serve both HUDs and each still knows which one it is.
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    const load = devUrl
      ? w.loadURL(`${new URL(this.spec.file, devUrl).href}?hud=${this.spec.id}`)
      : w.loadFile(path.join(process.env.DIST!, this.spec.file), { query: { hud: this.spec.id } });
    load.catch((e) => logger.error(`[hud:${this.spec.id}] load failed: ${(e as Error).message}`));

    w.webContents.on('did-finish-load', () => {
      if (this.lastLook) w.webContents.send('hud:look', { hud: this.spec.id, ...this.lastLook });
    });

    const remember = (): void => this.scheduleSave();
    w.on('moved', remember);
    w.on('resized', remember);
    w.on('closed', () => {
      if (this.win === w) {
        this.win = null;
        this.shown = false;
      }
    });

    this.win = w;
    return w;
  }

  /**
   * Write the placement out, once the user stops moving things.
   *
   * A drag fires `moved` continuously, and settings are a file. Debouncing is
   * the difference between one write and a hundred.
   */
  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      const p = this.placement();
      if (p) this.onPlacement(p);
    }, SAVE_DEBOUNCE_MS);
  }

  placement(): HudPlacement | null {
    const w = this.alive();
    if (!w) return null;
    const [x, y] = w.getPosition();
    const [width, height] = w.getSize();
    return { x, y, width, height };
  }

  /**
   * Re-apply everything Windows drops across hide/show, plus the lock state.
   *
   * Cheap, and called on every reveal: the alternative is a HUD that silently
   * stops being always-on-top after the first time it is hidden.
   */
  applyLook(look: HudLook): void {
    this.lastLook = look;
    const w = this.alive();
    if (!w) return;
    try {
      w.setAlwaysOnTop(true, 'screen-saver');
      w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      w.setOpacity(look.opacity);
      w.setContentProtection(look.contentProtection);

      // `forward: true` is requested, but nothing may rely on it — see
      // `watchCorner` below. Measured on Electron 30 / Windows 10: a locked
      // (click-through) HUD receives ZERO forwarded mousemove events with the
      // cursor sitting on top of it, against 32 for the same window unlocked.
      // It is left on because it costs nothing and does work elsewhere.
      //
      // Focusable even while locked. A non-focusable frameless window will not
      // drag reliably on Windows, and there is nothing to gain by refusing
      // focus: `showInactive()` below is what stops the HUD stealing it, and
      // that does not depend on this flag.
      w.setFocusable(true);
      w.setResizable(!look.locked);
      w.setIgnoreMouseEvents(look.locked, { forward: true });

      // Zoom the page rather than the box, so scale means "bigger text" and
      // resizing means "more room" — two different wants that used to be the
      // same setting, where turning one up only added empty space.
      w.webContents.setZoomFactor(Math.max(0.5, Math.min(3, look.scale)));

      w.webContents.send('hud:look', { hud: this.spec.id, ...look });
    } catch (err) {
      logger.warn(`[hud:${this.spec.id}] could not apply window flags: ${(err as Error).message}`);
    }
  }

  /**
   * Hand the mouse to the corner controls when the cursor is over them.
   *
   * This exists because the design it replaces did not work. The corner cluster
   * was supposed to notice its own hover through mouse events forwarded by
   * `setIgnoreMouseEvents(true, { forward: true })`, and then call
   * `setInteractive` to take the mouse. On Electron 30 / Windows 10 those
   * forwarded events never arrive: measured with the cursor parked on the lock
   * button, the renderer received 0 mousemove events, against 32 for the same
   * window unlocked. Nothing in the renderer could know it was being hovered,
   * so the window never took the mouse, so the unlock button was unclickable —
   * and a HUD that opens locked, which is the default, could not be unlocked,
   * moved or resized at all.
   *
   * So the main process watches the cursor instead. `screen.getCursorScreenPoint`
   * needs no cooperation from the window and no events to be delivered anywhere.
   * When the pointer is inside the top-right corner region the window takes the
   * mouse; the moment it leaves, click-through is restored, so everywhere else
   * on the HUD still passes clicks to the table underneath.
   *
   * A poll, deliberately: there is no OS event for "cursor entered a rectangle
   * of screen I do not own". 120ms is imperceptible for a hover target and is
   * two orders of magnitude cheaper than the read loop this app already runs.
   */
  private cornerTimer: NodeJS.Timeout | null = null;
  private cornerHot = false;

  private watchCorner(on: boolean): void {
    if (!on) {
      if (this.cornerTimer) clearInterval(this.cornerTimer);
      this.cornerTimer = null;
      this.cornerHot = false;
      return;
    }
    if (this.cornerTimer) return;
    this.cornerTimer = setInterval(() => {
      const w = this.alive();
      const look = this.lastLook;
      // Only while locked: an unlocked window already owns the mouse, and
      // re-asserting click-through under the user's cursor mid-drag is how a
      // window gets dropped halfway across the screen.
      if (!w || !this.shown || !look?.locked) return;
      try {
        const p = screen.getCursorScreenPoint();
        const b = w.getBounds();
        // The cluster sits at the top-right, and grows with the content zoom
        // because the whole page is scaled. Generous on purpose — it is a hover
        // target a few pixels across, and being slightly too easy to hit costs
        // nothing while being slightly too hard costs the only way back in.
        const cw = Math.round(120 * look.scale);
        const ch = Math.round(40 * look.scale);
        const inside =
          p.x >= b.x + b.width - cw && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + ch;
        if (inside !== this.cornerHot) {
          this.cornerHot = inside;
          w.setIgnoreMouseEvents(!inside, { forward: true });
        }
      } catch {
        /* the window can be closing under us */
      }
    }, 120);
  }

  /**
   * Take the mouse for a moment, or give it back.
   *
   * Still wired to the renderer's pointer enter/leave, which works once the
   * window has the mouse — `watchCorner` is what gets it there in the first
   * place. Harmless when the two agree, and it keeps the HUD responsive between
   * polls.
   */
  setInteractive(on: boolean): void {
    const w = this.alive();
    if (!w || !this.lastLook?.locked) return;
    try {
      w.setIgnoreMouseEvents(!on, { forward: true });
    } catch {
      /* the window can be closing */
    }
  }

  show(placement: HudPlacement, look: HudLook): void {
    const w = this.ensure(placement, look);

    if (!w.isVisible()) {
      // showInactive, always: show() would pull focus off the table mid-hand.
      // Unlocked windows are focusable but still should not grab focus on their
      // own — the user clicks them when they want them.
      w.showInactive();
    }

    // AFTER the reveal, and that is the whole point.
    //
    // This used to run before `showInactive()`, which meant the click-through
    // and mouse-forwarding flags were applied to a window that did not exist on
    // screen yet — and Windows drops them when the window is actually revealed.
    // The header of this file has always said these flags have to be re-asserted
    // on every reveal; asserting them just before one does not count.
    //
    // The visible symptom was that the HUD's own unlock button could never be
    // clicked: no forwarded mouse events ever reached the renderer, so the
    // pointer-enter that takes the mouse never fired, so the window stayed
    // click-through over its own controls. Measured on a locked HUD with the
    // cursor parked on the lock button: 0 forwarded mousemove events before this
    // change. A HUD that opens locked — the default — could not be unlocked,
    // moved or resized by any means short of editing settings.json.
    this.applyLook(look);
    this.shown = true;
    this.watchCorner(true);
  }

  hide(): void {
    this.shown = false;
    this.watchCorner(false);
    const w = this.alive();
    if (w?.isVisible()) w.hide();
  }

  /** Resize and reposition an already-open window, e.g. after a reset. */
  setPlacement(placement: HudPlacement): void {
    const w = this.alive();
    if (!w) return;
    try {
      w.setBounds({
        x: Math.round(placement.x),
        y: Math.round(placement.y),
        width: Math.max(this.spec.minWidth, Math.round(placement.width)),
        height: Math.max(this.spec.minHeight, Math.round(placement.height)),
      });
    } catch {
      /* a bounds call can fail while the window is closing */
    }
  }

  send(channel: string, payload: unknown): void {
    const w = this.alive();
    if (w) w.webContents.send(channel, payload);
  }

  destroy(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.watchCorner(false);
    const w = this.win;
    this.win = null;
    this.shown = false;
    if (w && !w.isDestroyed()) w.destroy();
  }
}
