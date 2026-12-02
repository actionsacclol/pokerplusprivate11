import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw } from 'lucide-react';
import type { McpStatus } from '@shared/types';
import { Badge, Card, GhostButton, NumberInput, Page, SegButton, Section, Switch } from '../components/common';
import { useAppState } from '../state/AppStateProvider';
import { useToast } from '../state/ToastProvider';

type Client = 'cursor' | 'claude-code' | 'claude-desktop' | 'codex';

const CLIENTS: Array<{ value: Client; label: string }> = [
  { value: 'cursor', label: 'Cursor' },
  { value: 'claude-code', label: 'Claude Code' },
  { value: 'claude-desktop', label: 'Claude Desktop' },
  { value: 'codex', label: 'Codex' },
];

const TOOLS: Array<{ name: string; what: string; gated?: 'actions' | 'strategy' }> = [
  { name: 'get_status', what: 'Connection, autopilot, licence, live profile, permissions.' },
  { name: 'get_table', what: 'The live table: seats, stacks, board, pot, price, whose turn, buttons.' },
  { name: 'solve', what: 'Run the engine on the live table, as the advisor does.' },
  { name: 'solve_spot', what: 'Run the engine on a spot the AI describes, with any profile.' },
  { name: 'wait_for_turn', what: 'Wait for your turn; get the spot and the engine answer in one packet. The engine plays if the AI is too slow.', gated: 'actions' },
  { name: 'act', what: 'Fold, check, call, bet, raise or shove at the table.', gated: 'actions' },
  { name: 'autopilot', what: 'Start, stop or inspect the unattended loop.', gated: 'actions' },
  { name: 'configure_play', what: 'Opponent reads, bluff dial, style; session limits and the all-in switch.', gated: 'strategy' },
  { name: 'list_profiles · get_range', what: 'Read strategies and the ranges in force.' },
  { name: 'save_profile · delete_profile · activate_profile', what: 'Author strategies: knobs and range overrides.', gated: 'strategy' },
  { name: 'simulate', what: 'Paired simulation of two profiles, ranges included, against the measured pool.' },
  { name: 'replay', what: 'Your recorded decisions solved again under a candidate profile: what would change.' },
  { name: 'list_sessions · session_summary · get_frames', what: 'Learn from your own sessions, down to the raw table reads.' },
  { name: 'get_hands · get_session_events · get_opponents · get_runs · get_log', what: 'Review what happened.' },
  { name: 'read_notes · write_note', what: 'The AI keeps a notebook on this install across conversations.' },
];

/** What to paste into each client, built from the live status. */
function snippet(client: Client, st: McpStatus): { where: string; text: string } {
  const bridge = [st.bridgePath, '--url', st.url, '--token', st.token];
  switch (client) {
    case 'cursor':
      return {
        where: '.cursor/mcp.json in the project, or ~/.cursor/mcp.json',
        text: JSON.stringify({ mcpServers: { 'krypt-poker': { url: st.url, headers: { Authorization: `Bearer ${st.token}` } } } }, null, 2),
      };
    case 'claude-code':
      return {
        where: 'Run in a terminal',
        text: `claude mcp add --transport http krypt-poker ${st.url} --header "Authorization: Bearer ${st.token}"`,
      };
    case 'claude-desktop':
      return {
        where: 'claude_desktop_config.json (Settings → Developer → Edit Config). Needs Node on the PATH.',
        text: JSON.stringify({ mcpServers: { 'krypt-poker': { command: 'node', args: bridge } } }, null, 2),
      };
    case 'codex':
      return {
        where: '~/.codex/config.toml. Needs Node on the PATH.',
        text: `[mcp_servers.krypt-poker]\ncommand = "node"\nargs = ${JSON.stringify(bridge)}`,
      };
  }
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      toast.error('Could not copy — select the text and copy it by hand.');
    }
  };
  return (
    <GhostButton onClick={() => void copy()}>
      {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {done ? 'Copied' : label}
    </GhostButton>
  );
}

/**
 * AI access: the MCP server an outside AI connects to.
 *
 * The page is the only place the bearer token is shown, and it is shown
 * because the user has to paste it somewhere. Everything that moves money sits
 * behind its own switch, off by default, with the consequence spelled out next
 * to it rather than in a manual nobody reads.
 */
export function AiAccess() {
  const { settings, saveSettings } = useAppState();
  const toast = useToast();
  const [status, setStatus] = useState<McpStatus | null>(null);
  const [client, setClient] = useState<Client>('cursor');
  const [busy, setBusy] = useState(false);
  const mcp = settings.mcp;

  const refresh = useCallback(async () => {
    const res = await window.krypt.mcp.status();
    if (res.ok && res.data) setStatus(res.data);
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 2000);
    return () => clearInterval(t);
  }, [refresh]);

  const save = async (patch: Partial<typeof mcp>): Promise<void> => {
    await saveSettings({ mcp: { ...mcp, ...patch } });
    void refresh();
  };

  const regenerate = async (): Promise<void> => {
    setBusy(true);
    const res = await window.krypt.mcp.regenerateToken();
    setBusy(false);
    if (res.ok && res.data) {
      setStatus(res.data);
      // The settings copy in the renderer still holds the old token until it
      // is re-read; pull it so a later save does not write the stale one back.
      const s = await window.krypt.settings.get();
      if (s.ok && s.data) await saveSettings({ mcp: s.data.mcp });
      toast.success(res.message);
    } else {
      toast.error(res.message);
    }
  };

  const state = status?.enabled ? (status.listening ? 'listening' : status.error ? 'error' : 'starting') : 'off';
  const snip = status ? snippet(client, status) : null;

  return (
    <Page
      title="AI Access"
      subtitle="Let Cursor, Claude, Codex or any MCP client read the table, ask the engine, write strategies and — if you allow it — play."
    >
      <Section
        title="Server"
        description="Runs inside this app on 127.0.0.1 only. Every request needs the token below."
        actions={
          <Badge tone={state === 'listening' ? 'success' : state === 'error' ? 'danger' : state === 'starting' ? 'warn' : 'neutral'}>
            {state === 'listening' ? 'Listening' : state === 'error' ? 'Not listening' : state === 'starting' ? 'Starting' : 'Off'}
          </Badge>
        }
      >
        <div className="grid gap-3">
          <Switch
            checked={mcp.enabled}
            onChange={(v) => void save({ enabled: v })}
            label="Enable AI access"
            description="Starts the MCP server. Off, nothing listens and no client can connect."
          />
          <Card className="flex flex-wrap items-center gap-4">
            <div>
              <div className="text-xs text-krypt-muted mb-1.5">Port</div>
              <NumberInput value={mcp.port} onChange={(v) => void save({ port: Math.round(v) })} min={1024} max={65535} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-krypt-muted mb-1.5">Endpoint</div>
              <div className="font-mono text-sm text-white/90 truncate">{status?.url ?? `http://127.0.0.1:${mcp.port}/mcp`}</div>
              {status?.error && <div className="text-xs text-rose-300 mt-1">{status.error}</div>}
            </div>
            <div className="text-xs text-krypt-muted">
              {status ? `${status.calls} request${status.calls === 1 ? '' : 's'}` : ''}
              {status?.lastClient ? ` · last client: ${status.lastClient}` : ''}
            </div>
          </Card>
          <Card className="flex flex-wrap items-center gap-3">
            <KeyRound className="h-4 w-4 text-krypt-muted" />
            <div className="min-w-0 flex-1">
              <div className="text-xs text-krypt-muted mb-1">Token</div>
              <div className="font-mono text-sm text-white/90 break-all">{status?.token || mcp.token || 'issued when the server first starts'}</div>
            </div>
            {(status?.token || mcp.token) && <CopyButton text={status?.token || mcp.token} />}
            <GhostButton onClick={() => void regenerate()} disabled={busy}>
              <RefreshCw className="h-3.5 w-3.5" />
              New token
            </GhostButton>
          </Card>
        </div>
      </Section>

      <Section title="Permissions" description="Reading the table, solving spots and reviewing history are always allowed once connected.">
        <div className="grid gap-3">
          <Switch
            checked={mcp.allowStrategyEdits}
            onChange={(v) => void save({ allowStrategyEdits: v })}
            label="Allow strategy edits"
            description="The AI may create, change, delete and activate strategy profiles. Activating one changes what the autopilot plays from its next decision."
          />
          <Switch
            checked={mcp.allowActions}
            onChange={(v) => void save({ allowActions: v })}
            label="Allow actions"
            description="The AI may fold, call, bet, raise, shove and start the autopilot. Real money moves on its say-so. Needs the same licence the autopilot needs."
          />
          <Switch
            checked={mcp.allowScreenCapture}
            onChange={(v) => void save({ allowScreenCapture: v })}
            label="Allow screen capture"
            description="The AI may list your open windows, point the Any Site reader at one and take pictures of it, to set a new site up for you. It can look at any window on this computer while this is on, not only a poker table — switch it on for the set-up and off again after."
          />
        </div>
      </Section>

      <Section title="Connect a client" description="Pick your client; paste what it shows. The token is included, so treat the snippet as a password.">
        <Card>
          <SegButton options={CLIENTS} value={client} onChange={setClient} className="mb-4" />
          {snip ? (
            <div className="grid gap-2">
              <div className="text-xs text-krypt-muted">{snip.where}</div>
              <pre className="rounded-lg border border-white/10 bg-black/40 p-3 text-xs font-mono text-white/90 whitespace-pre-wrap break-all">{snip.text}</pre>
              <div className="flex items-center gap-2">
                <CopyButton text={snip.text} label="Copy config" />
                {(client === 'claude-desktop' || client === 'codex') && (
                  <span className="text-xs text-krypt-muted">
                    Uses the bridge script at <span className="font-mono">{status?.bridgePath}</span>, written when the server starts.
                  </span>
                )}
              </div>
              {!mcp.enabled && <div className="text-xs text-amber-300">Enable AI access above before connecting.</div>}
            </div>
          ) : (
            <div className="text-sm text-krypt-muted">Loading…</div>
          )}
        </Card>
      </Section>

      <Section title="What the AI can do" description="Read krypt://guide/tools and krypt://guide/strategy from the client for the full text the model sees.">
        <Card padded={false}>
          <div className="divide-y divide-white/5">
            {TOOLS.map((t) => (
              <div key={t.name} className="flex items-start justify-between gap-4 px-5 py-3">
                <div className="min-w-0">
                  <div className="font-mono text-sm text-white/90">{t.name}</div>
                  <div className="text-xs text-krypt-muted mt-0.5">{t.what}</div>
                </div>
                {t.gated === 'actions' && <Badge tone={mcp.allowActions ? 'warn' : 'neutral'}>{mcp.allowActions ? 'allowed' : 'needs "allow actions"'}</Badge>}
                {t.gated === 'strategy' && <Badge tone={mcp.allowStrategyEdits ? 'success' : 'neutral'}>{mcp.allowStrategyEdits ? 'allowed' : 'needs "allow strategy edits"'}</Badge>}
              </div>
            ))}
          </div>
        </Card>
      </Section>
    </Page>
  );
}
