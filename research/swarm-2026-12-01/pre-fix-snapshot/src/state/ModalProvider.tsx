import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { GhostButton, PrimaryButton, TextInput } from '../components/common';

/**
 * In-app modal, prompt and confirm.
 *
 * Electron disables `window.prompt` / `confirm` / `alert` — they silently
 * no-op, so any flow built on them dies without a trace (kryptguidelines §3.7).
 * One provider holds a queue; each hook pushes onto it and returns a Promise.
 */

interface ConfirmRequest {
  kind: 'confirm';
  title: string;
  body: ReactNode;
  confirmLabel: string;
  destructive: boolean;
  resolve: (value: boolean) => void;
}

interface PromptRequest {
  kind: 'prompt';
  title: string;
  body: ReactNode;
  placeholder: string;
  initial: string;
  confirmLabel: string;
  resolve: (value: string | null) => void;
}

type Request = ConfirmRequest | PromptRequest;

interface ModalApi {
  confirm: (opts: { title: string; body: ReactNode; confirmLabel?: string; destructive?: boolean }) => Promise<boolean>;
  prompt: (opts: { title: string; body?: ReactNode; placeholder?: string; initial?: string; confirmLabel?: string }) => Promise<string | null>;
}

const Ctx = createContext<ModalApi | null>(null);

export function useModal(): ModalApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useModal must be used inside <ModalProvider>');
  return ctx;
}

export function ModalProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<Request[]>([]);
  const [draft, setDraft] = useState('');
  const draftInitialised = useRef<Request | null>(null);

  const current = queue[0] ?? null;
  if (current && draftInitialised.current !== current) {
    draftInitialised.current = current;
    setDraft(current.kind === 'prompt' ? current.initial : '');
  }

  const pop = useCallback(() => setQueue((q) => q.slice(1)), []);

  const api = useMemo<ModalApi>(
    () => ({
      confirm: (opts) =>
        new Promise<boolean>((resolve) => {
          setQueue((q) => [
            ...q,
            {
              kind: 'confirm',
              title: opts.title,
              body: opts.body,
              confirmLabel: opts.confirmLabel ?? 'Confirm',
              destructive: opts.destructive ?? false,
              resolve,
            },
          ]);
        }),
      prompt: (opts) =>
        new Promise<string | null>((resolve) => {
          setQueue((q) => [
            ...q,
            {
              kind: 'prompt',
              title: opts.title,
              body: opts.body ?? null,
              placeholder: opts.placeholder ?? '',
              initial: opts.initial ?? '',
              confirmLabel: opts.confirmLabel ?? 'OK',
              resolve,
            },
          ]);
        }),
    }),
    [],
  );

  const cancel = (): void => {
    if (!current) return;
    if (current.kind === 'confirm') current.resolve(false);
    else current.resolve(null);
    pop();
  };

  const accept = (): void => {
    if (!current) return;
    if (current.kind === 'confirm') current.resolve(true);
    else current.resolve(draft);
    pop();
  };

  return (
    <Ctx.Provider value={api}>
      {children}
      {current && (
        <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="w-[460px] max-w-[92vw] rounded-2xl border border-white/10 bg-krypt-panel shadow-krypt-card animate-pop-in">
            <div className="px-6 pt-5 pb-3">
              <h2 className="text-lg font-bold tracking-tight text-white">{current.title}</h2>
              {current.body && <div className="mt-2 text-sm text-krypt-muted leading-relaxed">{current.body}</div>}
              {current.kind === 'prompt' && (
                <TextInput
                  value={draft}
                  onChange={setDraft}
                  placeholder={current.placeholder}
                  onEnter={accept}
                  className="mt-4 w-full"
                />
              )}
            </div>
            <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-white/5">
              <GhostButton onClick={cancel}>Cancel</GhostButton>
              {current.kind === 'confirm' && current.destructive ? (
                <GhostButton destructive onClick={accept}>
                  {current.confirmLabel}
                </GhostButton>
              ) : (
                <PrimaryButton onClick={accept}>
                  {current.kind === 'confirm' ? current.confirmLabel : current.confirmLabel}
                </PrimaryButton>
              )}
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
