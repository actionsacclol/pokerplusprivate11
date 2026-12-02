import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

// Every backend call ends in a toast, on success and on failure
// (kryptguidelines §3.7). No silent anything.

type Level = 'info' | 'success' | 'warn' | 'error';

interface ToastEntry {
  id: number;
  level: Level;
  message: string;
}

interface ToastApi {
  info: (msg: string) => void;
  success: (msg: string) => void;
  warn: (msg: string) => void;
  error: (msg: string) => void;
}

const Ctx = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}

const COLORS: Record<Level, { ring: string; icon: typeof CheckCircle2; tint: string }> = {
  info: { ring: 'border-indigo-400/40 bg-indigo-500/10', icon: Info, tint: 'text-indigo-300' },
  success: { ring: 'border-emerald-400/40 bg-emerald-500/10', icon: CheckCircle2, tint: 'text-emerald-300' },
  warn: { ring: 'border-amber-400/40 bg-amber-500/10', icon: AlertTriangle, tint: 'text-amber-300' },
  error: { ring: 'border-rose-400/40 bg-rose-500/10', icon: XCircle, tint: 'text-rose-300' },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const idRef = useRef(0);

  const remove = useCallback((id: number) => {
    setToasts((cur) => cur.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (level: Level, message: string) => {
      const id = ++idRef.current;
      setToasts((cur) => {
        // Auto-watch can fire the same warning several times a second; collapse
        // an identical message rather than stacking a wall of them.
        const dupe = cur.find((t) => t.message === message && t.level === level);
        if (dupe) return cur;
        return [...cur, { id, level, message }].slice(-5);
      });
      window.setTimeout(() => remove(id), level === 'error' ? 7000 : 4500);
    },
    [remove],
  );

  const api = useMemo<ToastApi>(
    () => ({
      info: (m) => push('info', m),
      success: (m) => push('success', m),
      warn: (m) => push('warn', m),
      error: (m) => push('error', m),
    }),
    [push],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed top-4 right-4 z-[1000] flex flex-col gap-2 w-[380px]">
        {toasts.map((t) => {
          const c = COLORS[t.level];
          const Icon = c.icon;
          return (
            <div
              key={t.id}
              className={`pointer-events-auto animate-pop-in flex items-start gap-3 rounded-xl border ${c.ring} px-3 py-2.5 backdrop-blur-md shadow-krypt-card`}
            >
              <Icon className={`h-5 w-5 flex-shrink-0 mt-0.5 ${c.tint}`} />
              <div className="flex-1 text-sm text-white/95 leading-snug">{t.message}</div>
              <button onClick={() => remove(t.id)} className="text-krypt-muted hover:text-white transition">
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}
