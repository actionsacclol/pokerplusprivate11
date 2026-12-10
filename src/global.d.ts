import type {
  AdvicePayload,
  AppSettings,
  AutopilotState,
  BrowserStatus,
  CardBookState,
  DomTable,
  DiagnosticsReport,
  EngineStatus,
  HandRecord,
  LicenseStatus,
  McpStatus,
  StrategyProfile,
  RunRecord,
  IpcResult,
  LogLine,
  OpponentView,
  SessionSummary,
  PokerEvent,
  RunEntry,
  RunStats,
  ScreenPoint,
  SessionStats,
} from '@shared/types';
import type { SiteProfile } from '@shared/vision/profile';
import type { VisionAutoDetect, VisionBooks, VisionDetectProgress, VisionReadResult, VisionSelfTeach, VisionStatus, VisionTeachReport, VisionWindow } from '@shared/vision/types';

interface HandContext {
  villains: number;
  facingThreeBet: boolean;
  villainPosition: string | null;
  villainRaised: boolean;
}

interface RangeView {
  label: string;
  percent: number;
  grid: Array<Array<{ cls: string; weight: number }>>;
  seatOrder: string[];
}

declare global {
  interface Window {
    krypt: {
      /** 'win32' | 'darwin' | 'linux' — the host OS, available synchronously. */
      platform: string;
      app: {
        version: () => Promise<IpcResult<string>>;
        openExternal: (url: string) => Promise<IpcResult>;
        openUserData: () => Promise<IpcResult>;
        exportData: () => Promise<IpcResult>;
        reportProblem: (note?: string) => Promise<IpcResult<{ files: number; bytes: number; sessions: number; screenshots: number }>>;
        previewNewUser: () => Promise<IpcResult>;
      };
      settings: {
        get: () => Promise<IpcResult<AppSettings>>;
        update: (patch: Partial<AppSettings>) => Promise<IpcResult<AppSettings>>;
        validateHotkey: (accelerator: string) => Promise<IpcResult<boolean>>;
      };
      engine: {
        status: () => Promise<IpcResult<EngineStatus>>;
        start: () => Promise<IpcResult<EngineStatus>>;
        stop: () => Promise<IpcResult<EngineStatus>>;
        analyse: () => Promise<IpcResult<AdvicePayload | undefined>>;
        latest: () => Promise<IpcResult<AdvicePayload | null>>;
        context: () => Promise<IpcResult<HandContext>>;
        setContext: (patch: Partial<HandContext>) => Promise<IpcResult<HandContext>>;
        resetContext: () => Promise<IpcResult<HandContext>>;
        runLog: () => Promise<IpcResult<{ entries: RunEntry[]; stats: RunStats }>>;
        clearRunLog: () => Promise<IpcResult>;
        onEvent: (cb: (ev: PokerEvent) => void) => () => void;
      };
      overlay: {
        toggle: () => Promise<IpcResult<boolean>>;
        pending: () => Promise<IpcResult<AdvicePayload | null>>;
        savePosition: () => Promise<IpcResult<ScreenPoint>>;
        resetPosition: () => Promise<IpcResult>;
        onAdvice: (cb: (advice: AdvicePayload) => void) => () => void;
      };
      /** Shared by both HUD windows; `hud` is the id each one gets in its URL. */
      hud: {
        setLocked: (hud: string, locked: boolean) => Promise<IpcResult<boolean>>;
        setInteractive: (hud: string, on: boolean) => Promise<IpcResult<boolean>>;
        nudgeScale: (hud: string, delta: number) => Promise<IpcResult<number>>;
        onLook: (
          cb: (look: { hud: string; locked: boolean; opacity: number; scale: number }) => void,
        ) => () => void;
      };
      session: {
        onState: (cb: (state: AutopilotState) => void) => () => void;
      };
      thoughts: {
        /** Omit `enabled` to flip whatever it is now. */
        setEnabled: (enabled?: boolean) => Promise<IpcResult<boolean>>;
        history: () => Promise<IpcResult<AutopilotThought[]>>;
        clear: () => Promise<IpcResult>;
        onOne: (cb: (thought: AutopilotThought) => void) => () => void;
        onClear: (cb: () => void) => () => void;
      };
      vision: {
        status: () => Promise<IpcResult<VisionStatus>>;
        macPane: (which: 'screen' | 'accessibility' | 'automation') => Promise<IpcResult>;
        macRepair: () => Promise<IpcResult>;
        profiles: () => Promise<IpcResult<SiteProfile[]>>;
        saveProfile: (profile: SiteProfile) => Promise<IpcResult<SiteProfile>>;
        deleteProfile: (id: string) => Promise<IpcResult<SiteProfile[]>>;
        windows: () => Promise<IpcResult<VisionWindow[]>>;
        target: (profileId: string, hwnd?: string | null) => Promise<IpcResult<VisionStatus>>;
        shot: () => Promise<IpcResult<{ png: string; w: number; h: number; title: string }>>;
        read: () => Promise<IpcResult<VisionReadResult>>;
        table: () => Promise<IpcResult<DomTable>>;
        teach: (regionId: string, answer: string) => Promise<IpcResult<{ ok: boolean; message: string }>>;
        forget: (profileId: string, what: { character?: string; group?: string; label?: string }) => Promise<IpcResult<number>>;
        books: (profileId: string) => Promise<IpcResult<VisionBooks>>;
        problems: (profileId: string) => Promise<IpcResult<{ problems: string[]; hints: string[] }>>;
        activate: (on: boolean) => Promise<IpcResult<VisionStatus>>;
        dryRun: (action: string) => Promise<IpcResult<unknown>>;
        autoDetect: (watchSeconds?: number) => Promise<IpcResult<VisionAutoDetect>>;
        detectProgress: () => Promise<IpcResult<VisionDetectProgress>>;
        stopDetect: () => Promise<IpcResult<boolean>>;
        autoTeach: () => Promise<IpcResult<VisionTeachReport>>;
        selfTeach: () => Promise<IpcResult<VisionSelfTeach>>;
        nameCard: (id: string, label: string) => Promise<IpcResult<{ ok: boolean; message: string }>>;
        dropCards: () => Promise<IpcResult<void>>;
      };
      browser: {
        status: () => Promise<IpcResult<BrowserStatus>>;
        launch: () => Promise<IpcResult<BrowserStatus>>;
        connect: () => Promise<IpcResult<BrowserStatus>>;
        disconnect: () => Promise<IpcResult<BrowserStatus>>;
        read: () => Promise<IpcResult<DomTable>>;
        raw: () => Promise<IpcResult<unknown>>;
        contexts: () => Promise<
          IpcResult<{
            targets: Array<{ type: string; title: string; url: string }>;
            contexts: Array<{ origin: string; name: string; sessionId: string | null }>;
            childTargets: Array<{ type: string; url: string }>;
            frames: Array<{ url: string }>;
          }>
        >;
        latestTable: () => Promise<IpcResult<DomTable | null>>;
      };
      autopilot: {
        state: () => Promise<IpcResult<AutopilotState>>;
        start: () => Promise<IpcResult<AutopilotState>>;
        stop: () => Promise<IpcResult<AutopilotState>>;
        dryRun: () => Promise<IpcResult<{ ok: boolean; message: string; detail: string[] }>>;
      };
      cards: {
        state: () => Promise<IpcResult<CardBookState>>;
        collect: () => Promise<IpcResult<CardBookState & { watching: boolean; faces: number }>>;
        teach: (key: string, card: string) => Promise<IpcResult<CardBookState>>;
        forget: () => Promise<IpcResult<CardBookState>>;
      };
      sessions: {
        list: () => Promise<IpcResult<SessionSummary[]>>;
        current: () => Promise<IpcResult<{ id: string; dir: string; startedAt: number } | null>>;
        openFolder: () => Promise<IpcResult>;
      };
      opponents: {
        list: () => Promise<IpcResult<OpponentView[]>>;
        atTable: () => Promise<IpcResult<OpponentView[]>>;
        forget: () => Promise<IpcResult<OpponentView[]>>;
      };
      strategy: {
        openRange: (position: string, seats: number) => Promise<IpcResult<RangeView>>;
      };
      history: {
        list: (limit: number) => Promise<IpcResult<HandRecord[]>>;
        stats: () => Promise<IpcResult<SessionStats>>;
        markFollowed: (id: string, followed: boolean) => Promise<IpcResult<HandRecord>>;
        clear: () => Promise<IpcResult>;
      };
      runs: {
        list: (limit: number) => Promise<IpcResult<RunRecord[]>>;
        clear: () => Promise<IpcResult>;
      };
      profiles: {
        profiles: () => Promise<IpcResult<{ profiles: StrategyProfile[]; activeId: string; tuning: StrategyTuning }>>;
        save: (profile: StrategyProfile) => Promise<IpcResult<StrategyProfile[]>>;
        remove: (id: string) => Promise<IpcResult<StrategyProfile[]>>;
      };
      license: {
        status: () => Promise<IpcResult<LicenseStatus>>;
        activate: (key: string) => Promise<IpcResult<LicenseStatus>>;
        deactivate: () => Promise<IpcResult<LicenseStatus>>;
      };
      mcp: {
        status: () => Promise<IpcResult<McpStatus>>;
        regenerateToken: () => Promise<IpcResult<McpStatus>>;
      };
      ai: {
        explain: (adviceId: string) => Promise<IpcResult<string>>;
        test: () => Promise<IpcResult<string>>;
      };
      diagnostics: {
        run: () => Promise<IpcResult<DiagnosticsReport>>;
      };
      log: {
        recent: () => Promise<IpcResult<LogLine[]>>;
        clear: () => Promise<IpcResult>;
      };
    };
  }
}

export {};
