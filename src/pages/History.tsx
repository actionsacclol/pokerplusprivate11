import { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw, Trash2, X } from 'lucide-react';
import type { HandRecord, RunRecord, SessionStats } from '@shared/types';
import { Badge, Card, CardRow, Empty, GhostButton, Page, Section, Stat } from '../components/common';
import { useModal } from '../state/ModalProvider';
import { useToast } from '../state/ToastProvider';
import { actionTone, bb, cls, fmtClock, fmtDayTime, fmtDuration, money, pct } from '../utils/format';

/** How a run ended, as a chip. Only a clean finish is good news. */
function stopTone(kind: string | null): 'success' | 'warn' | 'danger' | 'neutral' {
  if (kind === null) return 'neutral';
  if (kind === 'stop-win') return 'success';
  if (kind === 'manual' || kind === 'hand-limit' || kind === 'time-limit' || kind === 'blocked-player') return 'neutral';
  // A bust is the stop-loss the table enforced for you.
  if (kind === 'stop-loss' || kind === 'busted') return 'danger';
  return 'warn';
}

export function History() {
  const toast = useToast();
  const modal = useModal();
  const [hands, setHands] = useState<HandRecord[]>([]);
  const [stats, setStats] = useState<SessionStats | null>(null);
  const [runs, setRuns] = useState<RunRecord[]>([]);

  const load = useCallback(async () => {
    const [h, s, r] = await Promise.all([
      window.krypt.history.list(200),
      window.krypt.history.stats(),
      window.krypt.runs.list(100),
    ]);
    if (h.ok && h.data) setHands(h.data);
    if (s.ok && s.data) setStats(s.data);
    if (r.ok && r.data) setRuns(r.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const mark = async (id: string, followed: boolean): Promise<void> => {
    const res = await window.krypt.history.markFollowed(id, followed);
    if (res.ok) await load();
    else toast.error(res.message);
  };

  const clear = async (): Promise<void> => {
    const yes = await modal.confirm({
      title: 'Clear hand history?',
      body: 'Every recorded hand is deleted from this machine. Nothing was ever sent anywhere, so there is no copy elsewhere.',
      confirmLabel: 'Clear history',
      destructive: true,
    });
    if (!yes) return;
    const res = await window.krypt.history.clear();
    if (res.ok) {
      toast.success(res.message);
      await load();
    } else {
      toast.error(res.message);
    }
  };

  const clearRuns = async (): Promise<void> => {
    const yes = await modal.confirm({
      title: 'Clear run history?',
      body: 'The list of autopilot runs is deleted. The full session recordings on disk are left alone — only this summary list goes.',
      confirmLabel: 'Clear runs',
      destructive: true,
    });
    if (!yes) return;
    const res = await window.krypt.runs.clear();
    if (res.ok) {
      toast.success(res.message);
      await load();
    } else {
      toast.error(res.message);
    }
  };

  return (
    <Page
      title="History"
      subtitle="Every spot the engine has looked at, kept locally. Mark whether you followed it to see how the advice tracks."
      actions={
        <>
          <GhostButton onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </GhostButton>
          <GhostButton destructive onClick={() => void clear()} disabled={hands.length === 0}>
            <Trash2 className="h-4 w-4" />
            Clear
          </GhostButton>
        </>
      }
    >
      {stats && stats.hands > 0 && (
        <Section title="Session">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <Stat label="Hands" value={stats.hands} />
            <Stat label="Avg equity" value={pct(stats.avgEquity, 1)} />
            <Stat label="Avg EV" value={bb(stats.avgEv)} tone={stats.avgEv >= 0 ? 'success' : 'danger'} />
            <Stat label="Avg confidence" value={pct(stats.avgConfidence, 0)} />
            <Stat
              label="Followed"
              value={stats.followedRate === null ? '—' : pct(stats.followedRate, 0)}
              hint={stats.followedRate === null ? 'not marked yet' : undefined}
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {Object.entries(stats.byAction)
              .sort((a, b) => b[1] - a[1])
              .map(([action, n]) => (
                <Badge key={action} tone={actionTone(action)}>
                  {action} · {n}
                </Badge>
              ))}
          </div>
        </Section>
      )}

      <Section
        title="Autopilot runs"
        description="Each run from the moment it was started, with how it ended and where it finished."
        actions={
          <GhostButton destructive onClick={() => void clearRuns()} disabled={runs.length === 0}>
            <Trash2 className="h-4 w-4" />
            Clear runs
          </GhostButton>
        }
      >
        {runs.length === 0 ? (
          <Empty title="No runs yet" message="Every autopilot run is listed here once it has been started." />
        ) : (
          <div className="grid gap-2">
            {runs.map((r) => {
              const live = r.endedAt === null && r.stopKind === null;
              const cash = money(r.netBB, r.chipsPerBB, true);
              return (
                <Card key={r.id} padded={false} className="px-4 py-3">
                  <div className="flex items-center gap-4 flex-wrap">
                    <span className="text-[11px] font-mono text-krypt-muted w-28 flex-shrink-0">
                      {fmtDayTime(r.startedAt)}
                    </span>
                    <span className="text-[11px] font-mono text-krypt-muted w-20 flex-shrink-0">
                      {/* A run still going is timed against now, so the row ticks
                          up rather than sitting at the zero it was created with.
                          A run the app never closed is not: its end time is
                          genuinely unknown, and timing it against now would have
                          a session that died overnight claim to have lasted until
                          this morning. */}
                      {r.endedAt !== null ? fmtDuration(r.endedAt - r.startedAt) : live ? fmtDuration(Date.now() - r.startedAt) : '—'}
                    </span>
                    <Badge tone={live ? 'gradient' : stopTone(r.stopKind)}>
                      {live ? 'running' : (r.stopKind ?? 'unknown')}
                    </Badge>
                    <span className="text-xs text-krypt-muted w-24 flex-shrink-0">
                      {r.hands} hand{r.hands === 1 ? '' : 's'}
                    </span>
                    <span className="text-xs text-krypt-muted w-24 flex-shrink-0">
                      {r.actions} action{r.actions === 1 ? '' : 's'}
                    </span>
                    <span
                      className={cls(
                        'text-xs font-mono w-24 text-right',
                        r.netBB >= 0 ? 'text-emerald-300' : 'text-rose-300',
                      )}
                    >
                      {bb(r.netBB, 1)}
                    </span>
                    <span className="text-xs font-mono text-krypt-muted w-20 text-right">{cash ?? ''}</span>
                    <div className="flex-1 min-w-[160px] text-xs text-krypt-muted truncate">
                      {r.seats}-handed · {r.blinds}
                      {r.mixedActions > 0 ? ` · ${r.mixedActions} mixed` : ''}
                      {r.breaksTaken > 0 ? ` · ${r.breaksTaken} break${r.breaksTaken === 1 ? '' : 's'}` : ''}
                      {r.stopMessage ? ` · ${r.stopMessage}` : ''}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </Section>

      <Section title="Hands">
        {hands.length === 0 ? (
          <Empty title="Nothing here yet" message="Analysed and auto-played hands land here automatically." />
        ) : (
          <div className="grid gap-2">
            {hands.map((h) => (
              <Card key={h.id} padded={false} className="px-4 py-3">
                <div className="flex items-center gap-4 flex-wrap">
                  <span className="text-[11px] font-mono text-krypt-muted w-20 flex-shrink-0">{fmtClock(h.at)}</span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-krypt-muted w-14 flex-shrink-0">
                    {h.street}
                  </span>
                  <CardRow cards={h.heroCards} size="sm" />
                  <CardRow cards={h.boardCards} size="sm" empty="" />
                  <div className="flex-1 min-w-[140px] text-xs text-krypt-muted truncate">{h.handLabel}</div>
                  <Badge tone={actionTone(h.action)}>
                    {h.action}
                    {h.sizeBB > 0 ? ` ${h.sizeBB}bb` : ''}
                  </Badge>
                  <span className="text-xs font-mono text-krypt-muted w-16 text-right">{pct(h.equity, 0)}</span>
                  <span
                    className={cls('text-xs font-mono w-20 text-right', h.ev >= 0 ? 'text-emerald-300' : 'text-rose-300')}
                  >
                    {bb(h.ev)}
                  </span>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      title="I followed this"
                      onClick={() => void mark(h.id, true)}
                      className={cls(
                        'h-7 w-7 rounded-md border flex items-center justify-center transition',
                        h.followed === true
                          ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/10 bg-white/5 text-krypt-muted hover:text-white',
                      )}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      title="I did something else"
                      onClick={() => void mark(h.id, false)}
                      className={cls(
                        'h-7 w-7 rounded-md border flex items-center justify-center transition',
                        h.followed === false
                          ? 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                          : 'border-white/10 bg-white/5 text-krypt-muted hover:text-white',
                      )}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </Section>
    </Page>
  );
}
