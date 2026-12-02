import { useCallback, useEffect, useState } from 'react';
import { FolderOpen, RefreshCw, Trash2, Users } from 'lucide-react';
import type { OpponentView, SessionSummary } from '@shared/types';
import { Badge, Card, Empty, GhostButton, Page, Section, Stat } from '../components/common';
import { useModal } from '../state/ModalProvider';
import { useToast } from '../state/ToastProvider';
import { cls, fmtAgo } from '../utils/format';

/**
 * What the table looks like over time, and what the loop did in it.
 *
 * Two things on one page because they answer the same question from opposite
 * ends: the session files are what the app did, the player reads are who it
 * did it against. Reading either one alone tends to produce a confident wrong
 * conclusion — a losing session against three players with 60% VPIP is a very
 * different problem from the same session against three rocks.
 *
 * The sample size is shown next to every number, deliberately and everywhere.
 * A VPIP off nine hands is noise wearing a percentage sign, and a HUD that
 * displays it at the same weight as one off two hundred is not informing
 * anybody, it is inventing reads.
 */
export function Players() {
  const toast = useToast();
  const modal = useModal();
  const [players, setPlayers] = useState<OpponentView[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [current, setCurrent] = useState<{ id: string; startedAt: number } | null>(null);

  const refresh = useCallback(async () => {
    const [p, s, c] = await Promise.all([
      window.krypt.opponents.list(),
      window.krypt.sessions.list(),
      window.krypt.sessions.current(),
    ]);
    if (p.ok && p.data) setPlayers(p.data);
    if (s.ok && s.data) setSessions(s.data);
    setCurrent(c.ok && c.data ? { id: c.data.id, startedAt: c.data.startedAt } : null);
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 4000);
    return () => clearInterval(t);
  }, [refresh]);

  const forget = async (): Promise<void> => {
    const yes = await modal.confirm({
      title: 'Clear every player read?',
      body: 'Hands played, VPIP, PFR and every label go with it. The session files on disk are not touched.',
      confirmLabel: 'Clear',
      destructive: true,
    });
    if (!yes) return;
    const res = await window.krypt.opponents.forget();
    if (res.ok) {
      setPlayers([]);
      toast.success(res.message);
    } else {
      toast.error(res.message);
    }
  };

  const readable = players.filter((p) => p.hands >= 15);

  return (
    <Page
      title="Players"
      subtitle="Who is at the table, how they play, and what every session has on record."
      actions={
        <>
          <GhostButton onClick={() => void refresh()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </GhostButton>
          <GhostButton onClick={() => void window.krypt.sessions.openFolder()}>
            <FolderOpen className="h-4 w-4" />
            Session files
          </GhostButton>
          <GhostButton onClick={() => void forget()}>
            <Trash2 className="h-4 w-4" />
            Clear reads
          </GhostButton>
        </>
      }
    >
      <Section title="Overview">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Players on record" value={players.length} />
          <Stat label="With a usable read" value={readable.length} tone={readable.length ? 'success' : 'neutral'} />
          <Stat label="Showdowns seen" value={players.reduce((n, p) => n + (p.showdowns ?? 0), 0)} />
          <Stat label="Sessions recorded" value={sessions.length} />
          <Stat
            label="Recording now"
            value={current ? 'Yes' : 'No'}
            tone={current ? 'success' : 'neutral'}
          />
        </div>
      </Section>

      <Section
        title="Player reads"
        description="Built from the table itself, a few reads a second, over every hand the loop has watched — by the autopilot and the assistant alike. Anything under 15 hands is shown but not scored. The Shown column is the only column that is not an inference: those are cards they actually turned over."
      >
        {players.length === 0 ? (
          <Empty
            title="Nobody on record yet"
            message="Start the autopilot and leave it running. Every hand it watches — including the ones it folds — adds to this."
          />
        ) : (
          <Card padded={false} className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-krypt-muted border-b border-white/5">
                    <th className="text-left font-medium px-4 py-2.5">Player</th>
                    <th className="text-right font-medium px-3 py-2.5">Hands</th>
                    <th className="text-right font-medium px-3 py-2.5">VPIP</th>
                    <th className="text-right font-medium px-3 py-2.5">PFR</th>
                    <th className="text-right font-medium px-3 py-2.5">Folds</th>
                    <th className="text-left font-medium px-3 py-2.5">Shown</th>
                    <th className="text-left font-medium px-3 py-2.5">Read</th>
                    <th className="text-right font-medium px-4 py-2.5">Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  {players.map((p) => (
                    <tr key={p.name} className="border-b border-white/5 last:border-0 hover:bg-white/[0.03]">
                      <td className="px-4 py-2.5 font-medium text-white truncate max-w-[200px]">{p.name}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-krypt-muted">{p.hands}</td>
                      <td className={cls('px-3 py-2.5 text-right font-mono', p.vpip === null && 'text-krypt-muted/40')}>
                        {p.vpip === null ? '—' : `${(p.vpip * 100).toFixed(0)}%`}
                      </td>
                      <td className={cls('px-3 py-2.5 text-right font-mono', p.pfr === null && 'text-krypt-muted/40')}>
                        {p.pfr === null ? '—' : `${(p.pfr * 100).toFixed(0)}%`}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-krypt-muted">
                        {p.hands ? `${Math.round((p.foldedHands / p.hands) * 100)}%` : '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-krypt-muted whitespace-nowrap">
                        {p.shown?.length
                          ? p.shown.slice(-3).map((s) => s.cards.join('')).join('  ')
                          : <span className="text-krypt-muted/30">—</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        {p.label ? (
                          <Badge tone={p.confidence === 'solid' ? 'success' : 'neutral'}>{p.label}</Badge>
                        ) : (
                          <span className="text-xs text-krypt-muted/50">
                            {p.hands < 15 ? `${15 - p.hands} more hands` : '—'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs text-krypt-muted">{fmtAgo(p.lastSeen)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </Section>

      <Section
        title="Sessions"
        description="One append-only file per run, with every decision, every action and the table state behind anything that went wrong. Nothing here is ever overwritten."
      >
        {sessions.length === 0 ? (
          <Empty title="No sessions recorded yet" message="A file is opened each time the autopilot starts." />
        ) : (
          <div className="grid gap-2">
            {sessions.map((s) => (
              <Card key={s.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <div className="font-mono text-sm text-white flex items-center gap-2">
                    {s.id.replace('T', '  ').replace(/-/g, (_, i: number) => (i > 9 ? ':' : '-'))}
                    {current?.id === s.id && <Badge tone="success">recording</Badge>}
                  </div>
                  <div className="text-xs text-krypt-muted mt-0.5">
                    {s.events} events · {(s.bytes / 1024).toFixed(0)} KB
                    {s.snapshots > 0 && ` · ${s.snapshots} snapshot${s.snapshots === 1 ? '' : 's'}`}
                  </div>
                </div>
                {s.snapshots > 0 && <Users className="h-4 w-4 text-amber-300 flex-shrink-0" />}
              </Card>
            ))}
          </div>
        )}
      </Section>
    </Page>
  );
}
