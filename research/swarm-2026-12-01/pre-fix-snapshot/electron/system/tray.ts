import { app, Menu, nativeImage, Tray } from 'electron';
import path from 'node:path';
import type { EngineStatus } from '@shared/types';
import { resolveClientContext } from './identity';
import { logger } from './logger';

/**
 * Tray icon. The app stays resident here when the window is closed — a HUD you
 * have to keep a window open for is not a HUD.
 */

let tray: Tray | null = null;
let handlers: TrayHandlers | null = null;
let lastStatus: EngineStatus | null = null;

export interface TrayHandlers {
  onOpen: () => void;
  onToggleListening: () => void;
  onToggleOverlay: () => void;
  onQuit: () => void;
}

function iconPath(): string {
  const base = app.isPackaged
    ? path.join(process.resourcesPath, 'resources')
    : path.join(__dirname, '..', 'resources');
  return path.join(base, process.platform === 'win32' ? 'krypt.ico' : 'krypt.png');
}

export function createTray(h: TrayHandlers): void {
  if (tray) return;
  handlers = h;
  const ctx = resolveClientContext();
  try {
    const image = nativeImage.createFromPath(iconPath());
    tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image);
    tray.setToolTip(ctx.product);
    tray.on('double-click', () => handlers?.onOpen());
    rebuild();
  } catch (err) {
    logger.warn(`[tray] could not create tray icon: ${(err as Error).message}`);
    tray = null;
  }
}

function rebuild(): void {
  if (!tray || !handlers) return;
  const ctx = resolveClientContext();
  const s = lastStatus;

  const menu = Menu.buildFromTemplate([
    { label: ctx.product, enabled: false },
    { type: 'separator' },
    {
      label: s?.listening ? `Listening · ${s.handsThisSession} hand${s.handsThisSession === 1 ? '' : 's'}` : 'Not listening',
      enabled: false,
    },
    { label: s?.listening ? 'Stop listening' : 'Start listening', click: () => handlers?.onToggleListening() },
    { label: s?.overlayVisible ? 'Hide overlay' : 'Show overlay', click: () => handlers?.onToggleOverlay() },
    { type: 'separator' },
    { label: 'Open window', click: () => handlers?.onOpen() },
    { label: 'Quit', click: () => handlers?.onQuit() },
  ]);
  tray.setContextMenu(menu);

  const state = s?.listening ? (s.analysing ? 'analysing' : 'listening') : 'idle';
  tray.setToolTip(`${ctx.product} — ${state}`);
}

export function updateTray(status: EngineStatus): void {
  const changed =
    !lastStatus ||
    lastStatus.listening !== status.listening ||
    lastStatus.overlayVisible !== status.overlayVisible ||
    lastStatus.analysing !== status.analysing ||
    lastStatus.handsThisSession !== status.handsThisSession;
  lastStatus = status;
  if (changed) rebuild();
}

export function destroyTray(): void {
  try {
    tray?.destroy();
  } catch {
    /* ignore */
  }
  tray = null;
  handlers = null;
  lastStatus = null;
}
