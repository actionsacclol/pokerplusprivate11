// contextBridge — expose specific functions only, never raw ipcRenderer
// (kryptguidelines §4.4). Every event subscription returns a cleanup function;
// forgetting one leaks listeners across HMR and you get five toasts per click.

import { contextBridge, ipcRenderer } from 'electron';
import type {
  AdvicePayload,
  AppSettings,
  AutopilotState,
  AutopilotThought,
  PokerEvent,
} from '@shared/types';

const api = {
  /**
   * The host OS, available synchronously. The UI needs it to render at all —
   * some native window handling differs per OS — and an async round-trip
   * would flash the wrong copy first.
   */
  platform: process.platform as NodeJS.Platform,

  app: {
    version: () => ipcRenderer.invoke('app:version'),
    openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url),
    openUserData: () => ipcRenderer.invoke('app:openUserData'),
    exportData: () => ipcRenderer.invoke('app:exportData'),
    reportProblem: (note?: string) => ipcRenderer.invoke('app:reportProblem', note),
    previewNewUser: () => ipcRenderer.invoke('app:previewNewUser'),
  },

  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),
    validateHotkey: (accelerator: string) => ipcRenderer.invoke('settings:validateHotkey', accelerator),
  },

  engine: {
    status: () => ipcRenderer.invoke('engine:status'),
    start: () => ipcRenderer.invoke('engine:start'),
    stop: () => ipcRenderer.invoke('engine:stop'),
    analyse: () => ipcRenderer.invoke('engine:analyse'),
    latest: () => ipcRenderer.invoke('engine:latest'),
    context: () => ipcRenderer.invoke('engine:context'),
    setContext: (patch: Record<string, unknown>) => ipcRenderer.invoke('engine:setContext', patch),
    resetContext: () => ipcRenderer.invoke('engine:resetContext'),
    runLog: () => ipcRenderer.invoke('engine:runLog'),
    clearRunLog: () => ipcRenderer.invoke('engine:clearRunLog'),
    onEvent: (cb: (ev: PokerEvent) => void): (() => void) => {
      const handler = (_e: unknown, ev: PokerEvent): void => cb(ev);
      ipcRenderer.on('poker:event', handler);
      return () => ipcRenderer.removeListener('poker:event', handler);
    },
  },

  overlay: {
    toggle: () => ipcRenderer.invoke('overlay:toggle'),
    pending: () => ipcRenderer.invoke('overlay:pending'),
    savePosition: () => ipcRenderer.invoke('overlay:savePosition'),
    resetPosition: () => ipcRenderer.invoke('overlay:resetPosition'),
    onAdvice: (cb: (advice: AdvicePayload) => void): (() => void) => {
      const handler = (_e: unknown, advice: AdvicePayload): void => cb(advice);
      ipcRenderer.on('overlay:advice', handler);
      return () => ipcRenderer.removeListener('overlay:advice', handler);
    },
  },

  /** Shared by both HUD windows; `hud` is the id each one gets in its URL. */
  hud: {
    setLocked: (hud: string, locked: boolean) => ipcRenderer.invoke('hud:setLocked', hud, locked),
    setInteractive: (hud: string, on: boolean) => ipcRenderer.invoke('hud:setInteractive', hud, on),
    nudgeScale: (hud: string, delta: number) => ipcRenderer.invoke('hud:nudgeScale', hud, delta),
    onLook: (cb: (look: { hud: string; locked: boolean; opacity: number; scale: number }) => void): (() => void) => {
      const handler = (_e: unknown, look: { hud: string; locked: boolean; opacity: number; scale: number }): void => cb(look);
      ipcRenderer.on('hud:look', handler);
      return () => ipcRenderer.removeListener('hud:look', handler);
    },
  },

  /** Session tallies, pushed to whichever HUD windows are open. */
  session: {
    onState: (cb: (state: AutopilotState) => void): (() => void) => {
      const handler = (_e: unknown, state: AutopilotState): void => cb(state);
      ipcRenderer.on('autopilot:state', handler);
      return () => ipcRenderer.removeListener('autopilot:state', handler);
    },
  },

  thoughts: {
    /** Omit `enabled` to flip whatever it is now. */
    setEnabled: (enabled?: boolean) => ipcRenderer.invoke('thoughts:setEnabled', enabled),
    history: () => ipcRenderer.invoke('thoughts:history'),
    clear: () => ipcRenderer.invoke('thoughts:clear'),
    onOne: (cb: (thought: AutopilotThought) => void): (() => void) => {
      const handler = (_e: unknown, thought: AutopilotThought): void => cb(thought);
      ipcRenderer.on('thoughts:one', handler);
      return () => ipcRenderer.removeListener('thoughts:one', handler);
    },
    onClear: (cb: () => void): (() => void) => {
      const handler = (): void => cb();
      ipcRenderer.on('thoughts:clear', handler);
      return () => ipcRenderer.removeListener('thoughts:clear', handler);
    },
  },

  vision: {
    status: () => ipcRenderer.invoke('vision:status'),
    macPane: (which: 'screen' | 'accessibility' | 'automation') => ipcRenderer.invoke('vision:macPane', which),
    macRepair: () => ipcRenderer.invoke('vision:macRepair'),
    profiles: () => ipcRenderer.invoke('vision:profiles'),
    saveProfile: (profile: unknown) => ipcRenderer.invoke('vision:saveProfile', profile),
    deleteProfile: (id: string) => ipcRenderer.invoke('vision:deleteProfile', id),
    windows: () => ipcRenderer.invoke('vision:windows'),
    target: (profileId: string, hwnd?: string | null) => ipcRenderer.invoke('vision:target', profileId, hwnd ?? null),
    shot: () => ipcRenderer.invoke('vision:shot'),
    read: () => ipcRenderer.invoke('vision:read'),
    table: () => ipcRenderer.invoke('vision:table'),
    teach: (regionId: string, answer: string) => ipcRenderer.invoke('vision:teach', regionId, answer),
    forget: (profileId: string, what: { character?: string; group?: string; label?: string }) =>
      ipcRenderer.invoke('vision:forget', profileId, what),
    books: (profileId: string) => ipcRenderer.invoke('vision:books', profileId),
    problems: (profileId: string) => ipcRenderer.invoke('vision:problems', profileId),
    activate: (on: boolean) => ipcRenderer.invoke('vision:activate', on),
    dryRun: (action: string) => ipcRenderer.invoke('vision:dryRun', action),
    autoDetect: (watchSeconds?: number) => ipcRenderer.invoke('vision:autoDetect', watchSeconds),
    detectProgress: () => ipcRenderer.invoke('vision:detectProgress'),
    stopDetect: () => ipcRenderer.invoke('vision:stopDetect'),
    autoTeach: () => ipcRenderer.invoke('vision:autoTeach'),
    selfTeach: () => ipcRenderer.invoke('vision:selfTeach'),
    nameCard: (id: string, label: string) => ipcRenderer.invoke('vision:nameCard', id, label),
    dropCards: () => ipcRenderer.invoke('vision:dropCards'),
  },

  browser: {
    status: () => ipcRenderer.invoke('browser:status'),
    launch: () => ipcRenderer.invoke('browser:launch'),
    connect: () => ipcRenderer.invoke('browser:connect'),
    disconnect: () => ipcRenderer.invoke('browser:disconnect'),
    read: () => ipcRenderer.invoke('browser:read'),
    raw: () => ipcRenderer.invoke('browser:raw'),
    contexts: () => ipcRenderer.invoke('browser:contexts'),
    latestTable: () => ipcRenderer.invoke('browser:latestTable'),
  },

  autopilot: {
    state: () => ipcRenderer.invoke('autopilot:state'),
    start: () => ipcRenderer.invoke('autopilot:start'),
    stop: () => ipcRenderer.invoke('autopilot:stop'),
    dryRun: () => ipcRenderer.invoke('autopilot:dryRun'),
  },

  cards: {
    state: () => ipcRenderer.invoke('cards:state'),
    collect: () => ipcRenderer.invoke('cards:collect'),
    teach: (key: string, card: string) => ipcRenderer.invoke('cards:teach', key, card),
    forget: () => ipcRenderer.invoke('cards:forget'),
  },


  sessions: {
    list: () => ipcRenderer.invoke('sessions:list'),
    current: () => ipcRenderer.invoke('sessions:current'),
    openFolder: () => ipcRenderer.invoke('sessions:openFolder'),
  },

  opponents: {
    list: () => ipcRenderer.invoke('opponents:list'),
    atTable: () => ipcRenderer.invoke('opponents:atTable'),
    forget: () => ipcRenderer.invoke('opponents:forget'),
  },

  strategy: {
    openRange: (position: string, seats: number) => ipcRenderer.invoke('strategy:openRange', position, seats),
  },

  history: {
    list: (limit: number) => ipcRenderer.invoke('history:list', limit),
    stats: () => ipcRenderer.invoke('history:stats'),
    markFollowed: (id: string, followed: boolean) => ipcRenderer.invoke('history:markFollowed', id, followed),
    clear: () => ipcRenderer.invoke('history:clear'),
  },

  runs: {
    list: (limit: number) => ipcRenderer.invoke('runs:list', limit),
    clear: () => ipcRenderer.invoke('runs:clear'),
  },

  profiles: {
    profiles: () => ipcRenderer.invoke('strategy:profiles'),
    save: (profile: unknown) => ipcRenderer.invoke('strategy:save', profile),
    remove: (id: string) => ipcRenderer.invoke('strategy:delete', id),
  },

  license: {
    status: () => ipcRenderer.invoke('license:status'),
    activate: (key: string) => ipcRenderer.invoke('license:activate', key),
    deactivate: () => ipcRenderer.invoke('license:deactivate'),
  },

  /** The MCP server for outside AI clients. */
  mcp: {
    status: () => ipcRenderer.invoke('mcp:status'),
    regenerateToken: () => ipcRenderer.invoke('mcp:regenerateToken'),
  },

  ai: {
    explain: (adviceId: string) => ipcRenderer.invoke('ai:explain', adviceId),
    test: () => ipcRenderer.invoke('ai:test'),
  },

  diagnostics: {
    run: () => ipcRenderer.invoke('diagnostics:run'),
  },

  log: {
    recent: () => ipcRenderer.invoke('log:recent'),
    clear: () => ipcRenderer.invoke('log:clear'),
  },
};

contextBridge.exposeInMainWorld('krypt', api);

export type KryptApi = typeof api;
