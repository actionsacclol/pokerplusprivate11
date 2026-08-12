import { useCallback, useEffect, useState } from 'react';
import { Chrome, Link2, Link2Off, Play, RefreshCw, Table2 } from 'lucide-react';
import type { BrowserStatus, DomTable } from '@shared/types';
import {
  Badge,
  Card,
  CardRow,
  Empty,
  GhostButton,
  Page,
  PrimaryButton,
  Section,
  Stat,
  TextInput,
} from '../components/common';
import { useAppState } from '../state/AppStateProvider';
import { useToast } from '../state/ToastProvider';
import { cls } from '../utils/format';

const IDLE: BrowserStatus = {
  running: false,
  connected: false,
  frameFound: false,
  port: 9333,
  pageUrl: null,
  frameUrl: null,
  message: 'Not connected.',
  browserPath: null,
};

/**
 * The browser read path.
 *
 * Three steps, in order, because each one can fail for its own reason and
 * lumping them into one button would report "failed" without saying which:
 * launch a debuggable browser, attach to the Stake tab, find the poker frame
 * inside it.
 */
export function Browser() {
  const { settings, saveSettings } = useAppState();
  const toast = useToast();
  const [status, setStatus] = useState<BrowserStatus>(IDLE);
  const [table, setTable] = useState<DomTable | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [username, setUsername] = useState(settings.tableUsername);
  const [seen, setSeen] = useState<Inspection | null>(null);

  useEffect(() => setUsername(settings.tableUsername), [settings.tableUsername]);

  const refresh = useCallback(async () => {
    const res = await window.krypt.browser.status();
    if (res.ok && res.data) setStatus(res.data);
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 4000);
    return () => clearInterval(t);
  }, [refresh]);

  const run = async (name: string, fn: () => Promise<{ ok: boolean; message: string }>): Promise<void> => {
    setBusy(name);
    try {
      const res = await fn();
      if (res.ok) {
        if (res.message) toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const inspect = async (): Promise<void> => {
    setBusy('inspect');
    try {
      const res = await window.krypt.browser.contexts();
      if (res.ok && res.data) setSeen(res.data);
      else toast.error(res.message);
    } finally {
      setBusy(null);
    }
  };

  const readNow = async (): Promise<void> => {
    setBusy('read');
    try {
      const res = await window.krypt.browser.read();
      if (!res.ok || !res.data) {
        toast.error(res.message || 'Read failed.');
        return;
      }
      setTable(res.data);
      if (res.data.unknownCards > 0) {
        toast.info(`${res.data.unknownCards} card face${res.data.unknownCards === 1 ? '' : 's'} not in the card book — teach on the Cards page.`);
      } else if (res.message) {
        toast.info(res.message);
      }
    } finally {
      setBusy(null);
    }
  };

  const step = (done: boolean, n: number, label: string, detail: string): JSX.Element => (
    <div className="flex items-start gap-3">
      <span
        className={cls(
          'mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border text-[11px] font-bold',
          done ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300' : 'border-white/10 bg-white/5 text-krypt-muted',
        )}
      >
        {done ? '✓' : n}
      </span>
      <div className="min-w-0">
        <div className={cls('text-sm font-semibold', done ? 'text-white' : 'text-krypt-muted')}>{label}</div>
        <div className="text-xs text-krypt-muted/80 mt-0.5">{detail}</div>
      </div>
    </div>
  );

  return (
    <Page
      title="Browser"
      subtitle="The table is a web client, so the app reads its own values instead of looking at pixels."
      actions={
        <GhostButton onClick={() => void refresh()}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </GhostButton>
      }
    >
      <Section title="Connection">
        <Card>
          <div className="flex flex-col gap-4">
            {step(
              status.running,
              1,
              'A debuggable browser is running',
              status.browserPath
                ? `Launches ${status.browserPath.split('\\').pop()} with its own profile, on port ${status.port}. Your everyday browser is untouched.`
                : 'No Chrome, Edge or Brave found. Set the path in Settings.',
            )}
            {step(status.connected, 2, 'Attached to the Stake tab', status.pageUrl ?? 'Open stake.us in that window and sign in.')}
            {step(
              status.frameFound,
              3,
              'Poker table frame found',
              status.frameUrl ?? 'Join a table — the client loads in its own frame and that is what gets read.',
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <PrimaryButton disabled={!!busy} onClick={() => void run('launch', () => window.krypt.browser.launch())}>
              <Chrome className="h-4 w-4" />
              {status.running ? 'Relaunch browser' : 'Launch browser'}
            </PrimaryButton>
            {status.connected ? (
              <GhostButton disabled={!!busy} onClick={() => void run('disconnect', () => window.krypt.browser.disconnect())}>
                <Link2Off className="h-4 w-4" />
                Disconnect
              </GhostButton>
            ) : (
              <GhostButton disabled={!!busy || !status.running} onClick={() => void run('connect', () => window.krypt.browser.connect())}>
                <Link2 className="h-4 w-4" />
                Connect
              </GhostButton>
            )}
            <GhostButton disabled={!!busy || !status.frameFound} onClick={() => void readNow()}>
              <Play className="h-4 w-4" />
              Read table now
            </GhostButton>
          </div>

          <p className="mt-4 text-xs text-krypt-muted/80">{status.message}</p>

          {status.connected && !status.frameFound && (
            <div className="mt-4">
              <GhostButton disabled={!!busy} onClick={() => void inspect()}>
                What can it see?
              </GhostButton>
              {seen && (
                <div className="mt-3 rounded-xl border border-white/10 bg-black/30 p-4 text-xs font-mono text-krypt-muted space-y-2">
                  {/* The frame is cross-origin, so Chrome runs it in its own
                      process and it shows up as a child target rather than a
                      context on the page. Both lists are shown because which
                      one is empty says where the search went wrong. */}
                  <Listing label="Execution contexts" items={seen.contexts.map((c) => c.origin || '(no origin)')} />
                  <Listing label="Child targets" items={seen.childTargets.map((t) => `${t.type} · ${t.url}`)} />
                  <Listing label="Frames" items={seen.frames.map((f) => f.url)} />
                  <Listing label="Browser tabs" items={seen.targets.map((t) => `${t.type} · ${t.url}`)} />
                </div>
              )}
            </div>
          )}
        </Card>
      </Section>

      <Section
        title="Your seat"
        description="The DOM gives every seat a name. Yours is how the app knows which cards and stack are yours."
      >
        <Card>
          <div className="flex flex-wrap items-center gap-3">
            <TextInput
              value={username}
              onChange={setUsername}
              placeholder="Your table username"
              className="w-64"
              onEnter={() => void saveSettings({ tableUsername: username.trim() })}
            />
            <GhostButton
              disabled={username.trim() === settings.tableUsername}
              onClick={() => void saveSettings({ tableUsername: username.trim() })}
            >
              Save
            </GhostButton>
            <span className="text-xs text-krypt-muted">Must match the table exactly, including case.</span>
          </div>
        </Card>
      </Section>

      <Section title="Last read" description="What the client is reporting right now — not an interpretation of a screenshot.">
        {table ? <TableView table={table} /> : <Empty title="Nothing read yet" message="Connect, sit at a table, and press “Read table now”." />}
      </Section>
    </Page>
  );
}

type Inspection = {
  targets: Array<{ type: string; title: string; url: string }>;
  contexts: Array<{ origin: string; name: string; sessionId: string | null }>;
  childTargets: Array<{ type: string; url: string }>;
  frames: Array<{ url: string }>;
};

function Listing({ label, items }: { label: string; items: string[] }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-krypt-muted/70">
        {label} ({items.length})
      </div>
      {items.length === 0 ? (
        <div className="text-white/30">none</div>
      ) : (
        items.map((s, i) => (
          <div key={`${s}-${i}`} className="truncate text-white/70" title={s}>
            {s}
          </div>
        ))
      )}
    </div>
  );
}

function TableView({ table }: { table: DomTable }) {
  const money = (bb: number): string => `${bb.toFixed(2)}bb`;
  const turnTone = table.turn === 'ours' ? 'success' : table.turn === 'theirs' ? 'warn' : 'neutral';
  const turnLabel =
    table.turn === 'ours' ? 'Your turn' : table.turn === 'theirs' ? 'Someone else' : table.turn === 'no-hand' ? 'No hand' : 'Unknown';

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Pot" value={money(table.potBB)} />
        <Stat label="To call" value={money(table.toCallBB)} />
        <Stat label="Your stack" value={money(table.heroStackBB)} />
        <Stat label="Read time" value={`${table.ms}ms`} />
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={turnTone}>{turnLabel}</Badge>
          <Badge>{table.dealtIn} in the hand</Badge>
          {table.heroPosition && <Badge tone="gradient">{table.heroPosition}</Badge>}
          <Badge>
            {table.smallBlind}/{table.bigBlind}
          </Badge>
          {table.tableId && <Badge>table {table.tableId}</Badge>}
          {table.unknownCards > 0 && <Badge tone="danger">{table.unknownCards} unknown card faces</Badge>}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-6">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-krypt-muted mb-1.5">Board</div>
            <CardRow cards={table.board} empty="—" />
          </div>
          {table.buttons.length > 0 && (
            <div>
              <div className="text-[11px] uppercase tracking-wider text-krypt-muted mb-1.5">Buttons on screen</div>
              <div className="flex flex-wrap gap-1.5">
                {table.buttons.map((b) => (
                  <span key={b} className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs font-semibold text-white/85">
                    {b}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {table.warnings.length > 0 && (
          <ul className="mt-4 space-y-1">
            {table.warnings.map((w) => (
              <li key={w} className="text-xs text-amber-300/90">
                {w}
              </li>
            ))}
          </ul>
        )}
        {table.blocking && <p className="mt-3 text-xs text-rose-300">{table.blocking}</p>}
      </Card>

      <Card padded={false}>
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/5">
          <Table2 className="h-4 w-4 text-krypt-purple" />
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Seats</span>
        </div>
        <div className="divide-y divide-white/5">
          {table.seats
            .filter((s) => !s.empty)
            .map((s) => (
              <div key={s.index} className="flex items-center gap-3 px-5 py-3">
                <span className="w-6 text-xs font-mono text-krypt-muted">{s.index + 1}</span>
                <span className={cls('flex-1 min-w-0 truncate text-sm', s.hero ? 'font-semibold text-white' : 'text-white/80')}>
                  {s.name || <span className="text-krypt-muted">unnamed</span>}
                </span>
                <div className="flex items-center gap-1.5">
                  {s.hero && <Badge tone="gradient">You</Badge>}
                  {s.dealer && <Badge>D</Badge>}
                  {s.position && <Badge tone="neutral">{s.position}</Badge>}
                  {s.active && <Badge tone="warn">on the clock</Badge>}
                  {s.folded && <Badge tone="danger">folded</Badge>}
                </div>
                {s.cards.length > 0 && <CardRow cards={s.cards} size="sm" />}
                {s.faceDown > 0 && (
                  <span className="text-[10px] uppercase tracking-wider text-krypt-muted/70" title="Card elements present but not readable — face down, or still turning over">
                    {s.faceDown} down
                  </span>
                )}
                <span className="w-24 text-right text-sm font-mono text-white/80">{money(s.stackBB)}</span>
                <span className="w-20 text-right text-xs font-mono text-krypt-muted">{s.betBB > 0 ? money(s.betBB) : ''}</span>
              </div>
            ))}
        </div>
      </Card>
    </div>
  );
}
