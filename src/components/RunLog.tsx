import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, Trash2 } from 'lucide-react';
import type { RunEntry, RunStats } from '@shared/types';
import { Badge, Card, GhostButton, Section, Stat } from './common';
import { useAppState } from '../state/AppStateProvider';
import { useToast } from '../state/ToastProvider';
import { actionTone, cls, fmtClock, pct } from '../utils/format';

/**
 * The auto-run log.
 *
 * Deliberately shows every pass, not just the ones that produced advice. A
 * validation run that hides its failures looks perfect and tells you nothing —
 * the useful number here is how often it *could not* read the table, and why.
 */
export function RunLog() {
  const { status, settings } = useAppState();
  const toast = useToast();
  const [entries, setEntries] = useState<RunEntry[]>([]);
  const [stats, setStats] = useState<RunStats | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    const res = await window.krypt.engine.runLog();
    if (res.ok && res.data) {
      setEntries(res.data.entries);
      setStats(res.data.stats);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Poll while the loop is running, so the page reflects what it is doing
  // without needing an event per pass.
  useEffect(() => {
    if (!status.listening || !settings.autoWatch) return;
    const t = window.setInterval(() => void load(), 1500);
    return () => window.clearInterval(t);
  }, [status.listening, settings.autoWatch, load]);

  const outcomeTone = (o: RunEntry['outcome']): 'success' | 'warn' | 'danger' | 'neutral' => {
    if (o === 'advice') return 'success';
    if (o === 'blocked' || o === 'error') return 'danger';
    if (o === 'not-your-turn' || o === 'no-hand' || o === 'unchanged') return 'neutral';
    return 'warn';
  };

  return (
    <Section
      title="Auto-run log"
      description="Every pass the loop made, successes and failures alike. The failure count is the honest measure of whether this works."
      actions={
        <>
          <GhostButton
            onClick={() => {
              setLoading(true);
              void load().finally(() => setLoading(false));
            }}
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Refresh
          </GhostButton>
          <GhostButton
            destructive
            disabled={entries.length === 0}
            onClick={() => {
              void window.krypt.engine.clearRunLog().then(async (r) => {
                if (r.ok) toast.success(r.message);
                await load();
              });
            }}
          >
            <Trash2 className="h-4 w-4" />
            Clear
          </GhostButton>
        </>
      }
    >
      {stats && stats.total > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
          <Stat label="Passes" value={stats.total} />
          <Stat label="Produced advice" value={stats.advice} tone={stats.advice > 0 ? 'success' : 'neutral'} />
          <Stat
            label="Success rate"
            value={stats.successRate === null ? '—' : pct(stats.successRate, 0)}
            hint="of passes where it was your turn"
            tone={stats.successRate === null ? 'neutral' : stats.successRate > 0.8 ? 'success' : 'warn'}
          />
          <Stat
            label="Avg confidence"
            value={stats.avgConfidence === null ? '—' : pct(stats.avgConfidence, 0)}
          />
        </div>
      )}

      <Card padded={false} className="p-3">
        <div className="max-h-[380px] overflow-auto text-[12px]">
          {entries.length === 0 ? (
            <div className="px-2 py-6 text-center text-krypt-muted">
              Nothing yet. Turn on auto-watch in Settings and press Start listening.
            </div>
          ) : (
            entries.map((e, i) => (
              <div
                key={`${e.at}-${i}`}
                className="flex items-start gap-3 px-2 py-1.5 rounded hover:bg-white/5 border-b border-white/5 last:border-0"
              >
                <span className="font-mono text-krypt-muted/60 flex-shrink-0 w-20">{fmtClock(e.at)}</span>
                <span className="flex-shrink-0 w-28">
                  <Badge tone={outcomeTone(e.outcome)}>{e.outcome}</Badge>
                </span>
                {e.action ? (
                  <span className="flex-shrink-0 w-24">
                    <Badge tone={actionTone(e.action)}>
                      {e.action}
                      {e.sizeBB ? ` ${e.sizeBB}` : ''}
                    </Badge>
                  </span>
                ) : (
                  <span className="flex-shrink-0 w-24" />
                )}
                <span className="font-mono text-krypt-muted flex-shrink-0 w-24">
                  {e.heroCards?.join(' ') ?? ''}
                </span>
                <span className="flex-1 text-krypt-muted leading-snug">{e.reason}</span>
                <span
                  className={cls(
                    'font-mono flex-shrink-0 w-12 text-right',
                    (e.confidence ?? 0) > 0.8 ? 'text-emerald-300' : (e.confidence ?? 0) > 0 ? 'text-amber-300' : 'text-krypt-muted/50',
                  )}
                >
                  {e.confidence !== undefined ? pct(e.confidence, 0) : ''}
                </span>
                <span className="font-mono text-krypt-muted/50 flex-shrink-0 w-14 text-right">{e.ms}ms</span>
              </div>
            ))
          )}
        </div>
      </Card>
    </Section>
  );
}
