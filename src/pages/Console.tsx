import { useEffect, useRef, useState } from 'react';
import { Activity, Trash2 } from 'lucide-react';
import type { DiagnosticsReport } from '@shared/types';
import { Badge, Card, GhostButton, Page, Section, Stat } from '../components/common';
import { useAppState } from '../state/AppStateProvider';
import { useToast } from '../state/ToastProvider';
import { cls, fmtClock } from '../utils/format';

export function Console() {
  const { logs, status } = useAppState();
  const toast = useToast();
  const [report, setReport] = useState<DiagnosticsReport | null>(null);
  const [running, setRunning] = useState(false);
  const bottom = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [logs.length]);

  const runDiagnostics = async (): Promise<void> => {
    setRunning(true);
    try {
      const res = await window.krypt.diagnostics.run();
      if (res.ok && res.data) setReport(res.data);
      else toast.error(res.message);
    } finally {
      setRunning(false);
    }
  };

  const levelClass = (level: string): string =>
    level === 'error' ? 'text-rose-300' : level === 'warn' ? 'text-amber-300' : 'text-krypt-muted';

  return (
    <Page
      title="Console"
      subtitle="What the app is doing, and whether the pieces it depends on are working."
      actions={
        <>
          <GhostButton onClick={() => void runDiagnostics()} disabled={running}>
            <Activity className="h-4 w-4" />
            Run diagnostics
          </GhostButton>
          <GhostButton
            onClick={() => {
              void window.krypt.log.clear().then((r) => (r.ok ? toast.success(r.message) : toast.error(r.message)));
            }}
          >
            <Trash2 className="h-4 w-4" />
            Clear
          </GhostButton>
        </>
      }
    >
      <Section title="Health">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
          <Stat
            label="Table"
            value={status.connected ? 'Connected' : 'Not connected'}
            tone={status.connected ? 'success' : 'warn'}
          />
          <Stat
            label="Listening"
            value={status.listening ? 'Yes' : 'No'}
            tone={status.listening ? 'success' : 'neutral'}
          />
          <Stat label="Hands" value={status.handsThisSession} />
          <Stat label="HUD" value={status.overlayVisible ? 'Shown' : 'Hidden'} />
        </div>
      </Section>

      {report && (
        <Section title="Diagnostics">
          <Card>
            <div className="grid gap-2 text-sm">
              <Row label="Browser">
                {report.browser ? <Badge tone="success">connected</Badge> : <Badge tone="warn">not connected</Badge>}
              </Row>
              <Row label="Card book">
                {report.cardBook ? <Badge tone="success">complete</Badge> : <Badge tone="warn">incomplete</Badge>}
              </Row>
              <Row label="Last read / solve">
                <span className="font-mono">
                  {report.lastReadMs ?? '—'}ms / {report.lastSolveMs ?? '—'}ms
                </span>
              </Row>
            </div>
          </Card>
        </Section>
      )}

      <Section title="Log">
        <Card padded={false} className="p-3">
          <div className="max-h-[420px] overflow-auto font-mono text-[12px] leading-relaxed">
            {logs.length === 0 ? (
              <div className="px-2 py-6 text-center text-krypt-muted">Nothing logged yet.</div>
            ) : (
              logs.map((l, i) => (
                <div key={`${l.at}-${i}`} className="flex gap-3 px-2 py-0.5 hover:bg-white/5 rounded">
                  <span className="text-krypt-muted/60 flex-shrink-0">{fmtClock(l.at)}</span>
                  <span className={cls('flex-1 break-all', levelClass(l.level))}>{l.line}</span>
                </div>
              ))
            )}
            <div ref={bottom} />
          </div>
        </Card>
      </Section>
    </Page>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1 border-b border-white/5 last:border-0">
      <span className="text-krypt-muted">{label}</span>
      <span className="text-white/85 text-right">{children}</span>
    </div>
  );
}
