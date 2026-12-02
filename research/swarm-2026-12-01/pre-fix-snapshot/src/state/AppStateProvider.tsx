import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_SETTINGS,
  type AdvicePayload,
  type AppSettings,
  type EngineStatus,
  type LogLine,
} from '@shared/types';
import { useToast } from './ToastProvider';

interface HandContext {
  villains: number;
  facingThreeBet: boolean;
  villainPosition: string | null;
  villainRaised: boolean;
}

const IDLE_STATUS: EngineStatus = {
  listening: false,
  analysing: false,
  connected: false,
  handsThisSession: 0,
  lastAdviceAt: null,
  overlayVisible: false,
};

interface AppState {
  settings: AppSettings;
  settingsLoaded: boolean;
  status: EngineStatus;
  advice: AdvicePayload | null;
  context: HandContext;
  logs: LogLine[];
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  setContext: (patch: Partial<HandContext>) => Promise<void>;
  analyse: () => Promise<void>;
  toggleListening: () => Promise<void>;
  toggleOverlay: () => Promise<void>;
}

const Ctx = createContext<AppState | null>(null);

export function useAppState(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAppState must be used inside <AppStateProvider>');
  return ctx;
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [status, setStatus] = useState<EngineStatus>(IDLE_STATUS);
  const [advice, setAdvice] = useState<AdvicePayload | null>(null);
  const [context, setContextState] = useState<HandContext>({
    villains: 1,
    facingThreeBet: false,
    villainPosition: null,
    villainRaised: false,
  });
  const [logs, setLogs] = useState<LogLine[]>([]);

  // Toast bursts from auto-watch would drown the UI; the same message is
  // suppressed for a few seconds after it is first shown.
  const lastErrorRef = useRef<{ message: string; at: number }>({ message: '', at: 0 });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [s, st, ctxRes, lg] = await Promise.all([
        window.krypt.settings.get(),
        window.krypt.engine.status(),
        window.krypt.engine.context(),
        window.krypt.log.recent(),
      ]);
      if (cancelled) return;
      if (s.ok && s.data) setSettings(s.data);
      if (st.ok && st.data) setStatus(st.data);
      if (ctxRes.ok && ctxRes.data) setContextState(ctxRes.data);
      if (lg.ok && lg.data) setLogs(lg.data);
      setSettingsLoaded(true);

      const latest = await window.krypt.engine.latest();
      if (!cancelled && latest.ok && latest.data) setAdvice(latest.data);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // One subscription for the whole app. It returns a cleanup function —
  // forgetting it leaks a listener on every HMR reload and you end up with
  // five toasts per event (kryptguidelines §4.4).
  useEffect(() => {
    return window.krypt.engine.onEvent((ev) => {
      switch (ev.type) {
        case 'status':
          setStatus(ev.status);
          break;
        case 'advice':
          setAdvice(ev.advice);
          break;
        case 'error': {
          const now = Date.now();
          const last = lastErrorRef.current;
          if (last.message !== ev.message || now - last.at > 5000) {
            lastErrorRef.current = { message: ev.message, at: now };
            toast.error(ev.message);
          }
          break;
        }
        case 'log':
          setLogs((cur) => [...cur, { at: ev.at, level: ev.level, line: ev.line }].slice(-600));
          break;
        case 'settings':
          // Changed elsewhere — an AI client activating a profile through
          // MCP, say. Taken as is, so no page keeps a stale copy that its
          // next save would write back over the change.
          setSettings(ev.settings);
          break;
        default:
          break;
      }
    });
  }, [toast]);

  const saveSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const res = await window.krypt.settings.update(patch);
      if (res.ok && res.data) setSettings(res.data);
      else toast.error(res.message || 'Could not save that setting.');
    },
    [toast],
  );

  const setContext = useCallback(
    async (patch: Partial<HandContext>) => {
      const res = await window.krypt.engine.setContext(patch);
      if (res.ok && res.data) setContextState(res.data);
      else toast.error(res.message || 'Could not update the hand context.');
    },
    [toast],
  );

  const analyse = useCallback(async () => {
    const res = await window.krypt.engine.analyse();
    if (!res.ok) toast.error(res.message);
  }, [toast]);

  const toggleListening = useCallback(async () => {
    const res = status.listening ? await window.krypt.engine.stop() : await window.krypt.engine.start();
    if (res.ok) {
      if (res.data) setStatus(res.data);
      toast.success(res.message || (status.listening ? 'Stopped.' : 'Listening.'));
    } else {
      toast.error(res.message);
    }
  }, [status.listening, toast]);

  const toggleOverlay = useCallback(async () => {
    const res = await window.krypt.overlay.toggle();
    if (res.ok) toast.info(res.message);
    else toast.error(res.message);
  }, [toast]);

  const value = useMemo<AppState>(
    () => ({
      settings,
      settingsLoaded,
      status,
      advice,
      context,
      logs,
      saveSettings,
      setContext,
      analyse,
      toggleListening,
      toggleOverlay,
    }),
    [
      settings,
      settingsLoaded,
      status,
      advice,
      context,
      logs,
      saveSettings,
      setContext,
      analyse,
      toggleListening,
      toggleOverlay,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
