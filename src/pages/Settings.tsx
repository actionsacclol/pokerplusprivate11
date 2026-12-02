import { useCallback, useEffect, useState } from 'react';
import { FolderOpen, Loader2, Move, RotateCcw, Sparkles, Upload } from 'lucide-react';
import type { AiProvider, LicenseStatus } from '@shared/types';
import { ReportProblem } from '../components/ReportProblem';
import {
  Badge,
  Card,
  GhostButton,
  Kbd,
  NumberInput,
  Page,
  Section,
  Select,
  Switch,
  TextInput,
} from '../components/common';
import { useAppState } from '../state/AppStateProvider';
import { useToast } from '../state/ToastProvider';

/**
 * Licence: activate this machine, or release its seat.
 *
 * Its own component with its own state because it is the one block on this page
 * that talks to the network and can fail in ways the user has to act on — a
 * wrong key, a seat limit reached, a server that cannot be reached. Folding that
 * into the page's settings state would mean a failed activation looked like a
 * failed save.
 */
function LicenceSection() {
  const toast = useToast();
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await window.krypt.license.status();
    if (res.ok && res.data) setStatus(res.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activate = async (): Promise<void> => {
    setBusy(true);
    const res = await window.krypt.license.activate(key);
    setBusy(false);
    if (res.ok && res.data) {
      setStatus(res.data);
      setKey('');
      toast.success(res.message);
    } else {
      toast.error(res.message);
    }
  };

  const deactivate = async (): Promise<void> => {
    setBusy(true);
    const res = await window.krypt.license.deactivate();
    setBusy(false);
    if (res.ok && res.data) {
      setStatus(res.data);
      toast.success(res.message);
    } else {
      toast.error(res.message);
    }
  };

  const licensed = status?.licensed === true;

  return (
    <Section
      title="Licence"
      description="Autopilot needs an active licence. Reading the table and the advice HUD do not."
    >
      <div className="grid gap-3">
        <Card className="flex items-center justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Badge tone={licensed ? 'success' : 'danger'}>{licensed ? 'Active' : 'Not licensed'}</Badge>
              {licensed && status?.plan && <Badge tone="neutral">{status.plan}</Badge>}
              {/* Worth surfacing: the difference between "your licence is fine"
                  and "your licence is fine but I cannot reach the server, so a
                  run will not start" is otherwise invisible until you press
                  Start and it refuses. */}
              {licensed && status?.fresh === false && <Badge tone="warn">server unreachable</Badge>}
            </div>
            <div className="text-xs text-krypt-muted mt-2">
              {licensed
                ? `Renews automatically${status?.expiresAt ? ` · valid until ${new Date(status.expiresAt).toLocaleString()}` : ''}` +
                  `${status?.activations != null && status?.maxSeats != null ? ` · seat ${status.activations}/${status.maxSeats}` : ''}`
                : status?.reason === 'expired_or_invalid'
                  ? 'The stored licence has expired or is not valid for this machine.'
                  : 'Enter the key from your krypt.cc dashboard.'}
            </div>
            <div className="text-[11px] font-mono text-krypt-muted/70 mt-1">machine {status?.hwid ?? '—'}</div>
          </div>
          {licensed && (
            <GhostButton destructive onClick={() => void deactivate()} disabled={busy}>
              Release this machine
            </GhostButton>
          )}
        </Card>

        {!licensed && (
          <Card className="flex items-end gap-3 flex-wrap">
            <div className="flex-1 min-w-[260px]">
              <div className="text-xs text-krypt-muted mb-1.5">Licence key</div>
              <TextInput
                value={key}
                onChange={setKey}
                onEnter={() => void activate()}
                placeholder="KRYPT-XXXX-XXXX-XXXX-XXXX"
                mono
              />
            </div>
            <GhostButton onClick={() => void activate()} disabled={busy || key.trim().length === 0}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Activate
            </GhostButton>
          </Card>
        )}
      </div>
    </Section>
  );
}

export function Settings() {
  const { settings, saveSettings } = useAppState();
  const toast = useToast();
  const [hotkeyDraft, setHotkeyDraft] = useState(settings.analyseHotkey);
  const [overlayHotkeyDraft, setOverlayHotkeyDraft] = useState(settings.overlayHotkey);
  const [testing, setTesting] = useState(false);

  const commitHotkey = async (which: 'analyse' | 'overlay', value: string): Promise<void> => {
    const res = await window.krypt.settings.validateHotkey(value);
    if (!res.ok || res.data === false) {
      toast.error(`"${value}" is not a shortcut this system can bind. Try a different combination.`);
      return;
    }
    await saveSettings(which === 'analyse' ? { analyseHotkey: value } : { overlayHotkey: value });
    toast.success('Hotkey saved.');
  };

  const testKey = async (): Promise<void> => {
    setTesting(true);
    try {
      const res = await window.krypt.ai.test();
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } finally {
      setTesting(false);
    }
  };

  return (
    <Page title="Settings" subtitle="Hotkeys, the overlay, the solver, and the optional pieces.">
      <Section title="Hotkeys" description="These work while the poker client has focus — that is the whole point.">
        <Card className="grid gap-4 md:grid-cols-2">
          <div>
            <div className="text-xs text-krypt-muted mb-1.5">Analyse the current hand</div>
            <div className="flex gap-2">
              <TextInput value={hotkeyDraft} onChange={setHotkeyDraft} mono className="flex-1" />
              <GhostButton onClick={() => void commitHotkey('analyse', hotkeyDraft)} disabled={hotkeyDraft === settings.analyseHotkey}>
                Save
              </GhostButton>
            </div>
            <div className="mt-2 text-[11px] text-krypt-muted">
              Electron accelerator syntax — e.g. <Kbd>Alt+Space</Kbd>, <Kbd>CommandOrControl+Shift+P</Kbd>, <Kbd>F9</Kbd>.
            </div>
          </div>
          <div>
            <div className="text-xs text-krypt-muted mb-1.5">Show / hide the HUD</div>
            <div className="flex gap-2">
              <TextInput value={overlayHotkeyDraft} onChange={setOverlayHotkeyDraft} mono className="flex-1" />
              <GhostButton
                onClick={() => void commitHotkey('overlay', overlayHotkeyDraft)}
                disabled={overlayHotkeyDraft === settings.overlayHotkey}
              >
                Save
              </GhostButton>
            </div>
          </div>
        </Card>
      </Section>

      <Section
        title="Where the table is read from"
        description="The Stake client renders its felt to a canvas but keeps every value — names, stacks, bets, pot, blinds — as real text on top of it. Reading that text is exact and takes milliseconds; reading pixels is neither."
      >
        <Card className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="text-xs text-krypt-muted mb-1.5">Your table username</div>
                <TextInput
                  value={settings.tableUsername}
                  onChange={(v) => void saveSettings({ tableUsername: v })}
                  placeholder="flippedpro"
                  className="w-full"
                />
                <p className="mt-1.5 text-[11px] text-krypt-muted/80">Case-sensitive — it is matched against the seat labels.</p>
              </div>
              <div>
                <div className="text-xs text-krypt-muted mb-1.5">Debugging port</div>
                <NumberInput
                  value={settings.browserPort}
                  min={1024}
                  max={65535}
                  step={1}
                  onChange={(v) => void saveSettings({ browserPort: Math.round(v) })}
                />
                <p className="mt-1.5 text-[11px] text-krypt-muted/80">
                  Only the app's own browser instance listens here. Change it if something else already has the port.
                </p>
              </div>
              <div className="sm:col-span-2">
                <div className="text-xs text-krypt-muted mb-1.5">Browser executable</div>
                <TextInput
                  value={settings.browserPath}
                  onChange={(v) => void saveSettings({ browserPath: v })}
                  placeholder="Leave blank to find Chrome, Edge or Brave automatically"
                  className="w-full"
                  mono
                />
              </div>
              <div className="sm:col-span-2">
                <div className="text-xs text-krypt-muted mb-1.5">
                  Page to open on launch — its hostname is how the table&rsquo;s tab is found
                </div>
                <TextInput
                  value={settings.tableUrl}
                  onChange={(v) => void saveSettings({ tableUrl: v })}
                  className="w-full"
                  mono
                />
              </div>
            </div>
        </Card>
      </Section>

      <Section title="Reading the table">
        <div className="grid gap-3">
          <Switch
            label="Auto-watch"
            description="Re-read the table on a timer instead of waiting for the hotkey. Convenient, but it burns CPU continuously and republishes on every change."
            checked={settings.autoWatch}
            onChange={(v) => void saveSettings({ autoWatch: v })}
          />
          <Switch
            label="Use opponent reads"
            description="Size each villain's range from what they have actually been doing rather than from the chart for their seat. Ignored below 20 hands on a player and phased in up to 60, so a stranger is still played as the chart says. Turn off to play pure charts — which is how every session recorded before this existed was played, so it is the setting to match when comparing against them."
            checked={settings.useOpponentReads}
            onChange={(v) => void saveSettings({ useOpponentReads: v })}
          />
          <Card className="flex flex-wrap items-end gap-6">
            <div>
              <div className="text-xs text-krypt-muted mb-1.5">Auto-watch interval</div>
              <NumberInput
                value={settings.autoWatchIntervalMs}
                min={400}
                max={10000}
                step={100}
                suffix="ms"
                disabled={!settings.autoWatch}
                onChange={(v) => void saveSettings({ autoWatchIntervalMs: v })}
              />
            </div>
            <div>
              <div className="text-xs text-krypt-muted mb-1.5" title="More trials, tighter equity estimate, more time">
                Simulation trials
              </div>
              <NumberInput
                value={settings.simIterations}
                min={2000}
                max={120000}
                step={1000}
                suffix="hands"
                onChange={(v) => void saveSettings({ simIterations: v })}
              />
            </div>
            <div className="flex-1 min-w-[220px] text-xs text-krypt-muted leading-relaxed">
              15,000 trials puts equity within roughly ±0.4%, which is far finer than the decision thresholds care
              about. Raise it if you want tighter numbers on the Table page; lower it if a solve ever feels slow.
            </div>
          </Card>
          <Switch
            label="Only advise when it is your turn"
            description="Reads the action bar and stays quiet while someone else is deciding. Turn this off to get a read on any spot, including ones you are only watching."
            checked={settings.adviseOnlyOnTurn}
            onChange={(v) => void saveSettings({ adviseOnlyOnTurn: v })}
          />
          <Switch
            label="Reveal face-down cards"
            description="Clicks the client's Open prompt so your hole cards are visible before a read. This takes no game action — no chips move and no opponent learns anything — but it is still a real click, so it has its own switch."
            checked={settings.autoOpenCards}
            onChange={(v) => void saveSettings({ autoOpenCards: v })}
          />
        </div>
      </Section>

      <Section title="Overlay">
        <div className="grid gap-3">
          <Switch
            label="Show the HUD"
            description="A click-through window over the table with the recommendation."
            checked={settings.overlayEnabled}
            onChange={(v) => void saveSettings({ overlayEnabled: v })}
          />
          <Switch
            label="Unlock to move and resize"
            description="A HUD is click-through, which is the point of it — and also why it cannot be dragged: the drag goes to the table underneath. Unlocking takes the mouse back and makes it resizable. Lock it again from the bar that appears on the HUD itself."
            checked={!settings.overlayLocked}
            onChange={(v) => void saveSettings({ overlayLocked: !v })}
          />
          <Switch
            label="Hide from screen recorders"
            description="Excludes the HUD from OBS and other capture software. Good for streaming, and the reason a demo recording can look like nothing is there."
            checked={settings.overlayContentProtection}
            onChange={(v) => void saveSettings({ overlayContentProtection: v })}
          />
          <Card className="flex flex-wrap items-end gap-6">
            <div>
              <div className="text-xs text-krypt-muted mb-1.5">Opacity</div>
              <NumberInput
                value={Math.round(settings.overlayOpacity * 100)}
                min={30}
                max={100}
                step={5}
                suffix="%"
                onChange={(v) => void saveSettings({ overlayOpacity: v / 100 })}
              />
            </div>
            <div>
              <div className="text-xs text-krypt-muted mb-1.5">Text size</div>
              <NumberInput
                value={Math.round(settings.overlayScale * 100)}
                min={70}
                max={200}
                step={10}
                suffix="%"
                onChange={(v) => void saveSettings({ overlayScale: v / 100 })}
              />
            </div>
            <div>
              <div className="text-xs text-krypt-muted mb-1.5">Width</div>
              <NumberInput
                value={settings.overlayWidth}
                min={280}
                max={2000}
                step={10}
                suffix="px"
                onChange={(v) => void saveSettings({ overlayWidth: v })}
              />
            </div>
            <div>
              <div className="text-xs text-krypt-muted mb-1.5">Height</div>
              <NumberInput
                value={settings.overlayHeight}
                min={140}
                max={2000}
                step={10}
                suffix="px"
                onChange={(v) => void saveSettings({ overlayHeight: v })}
              />
            </div>
            <div className="flex gap-2">
              <GhostButton
                onClick={() => {
                  void window.krypt.overlay.savePosition().then((r) => (r.ok ? toast.success(r.message) : toast.error(r.message)));
                }}
              >
                <Move className="h-4 w-4" />
                Save current position
              </GhostButton>
              <GhostButton
                onClick={() => {
                  void window.krypt.overlay.resetPosition().then((r) => (r.ok ? toast.success(r.message) : toast.error(r.message)));
                }}
              >
                <RotateCcw className="h-4 w-4" />
                Reset position
              </GhostButton>
            </div>
          </Card>
        </div>
      </Section>

      <Section
        title="Thought console"
        description="A second HUD showing what the autopilot is doing while it does it — the spot it read, the line it chose and why, how long it sat on it, and what it clicked. All of this was already going to the log file, which is somewhere you look afterwards rather than during."
      >
        <div className="grid gap-3">
          <Switch
            label="Show the thought console"
            description="Opens beside the advice HUD. It is a view: nothing in it decides anything, and closing it changes nothing about how the loop plays."
            checked={settings.thoughtHud.enabled}
            onChange={(v) => void window.krypt.thoughts.setEnabled(v)}
          />
          <Switch
            label="Unlock to move and resize"
            description="Also makes it scrollable and lets you click an entry to see the full reasoning behind it."
            checked={!settings.thoughtHud.locked}
            onChange={(v) => void saveSettings({ thoughtHud: { ...settings.thoughtHud, locked: !v } })}
          />
          <Switch
            label="Hide from screen recorders"
            checked={settings.thoughtHud.contentProtection}
            onChange={(v) => void saveSettings({ thoughtHud: { ...settings.thoughtHud, contentProtection: v } })}
          />
          <Card className="flex flex-wrap items-end gap-6">
            <div>
              <div className="text-xs text-krypt-muted mb-1.5">Opacity</div>
              <NumberInput
                value={Math.round(settings.thoughtHud.opacity * 100)}
                min={30}
                max={100}
                step={5}
                suffix="%"
                onChange={(v) => void saveSettings({ thoughtHud: { ...settings.thoughtHud, opacity: v / 100 } })}
              />
            </div>
            <div>
              <div className="text-xs text-krypt-muted mb-1.5">Text size</div>
              <NumberInput
                value={Math.round(settings.thoughtHud.scale * 100)}
                min={70}
                max={200}
                step={10}
                suffix="%"
                onChange={(v) => void saveSettings({ thoughtHud: { ...settings.thoughtHud, scale: v / 100 } })}
              />
            </div>
            <div className="flex gap-2">
              <GhostButton
                onClick={() => {
                  void window.krypt.thoughts.setEnabled().then((r) => (r.ok ? toast.success(r.message) : toast.error(r.message)));
                }}
              >
                <Move className="h-4 w-4" />
                Show / hide
              </GhostButton>
              <GhostButton
                onClick={() => {
                  void saveSettings({ thoughtHud: { ...settings.thoughtHud, x: -1, y: -1 } });
                  toast.info('It will go back to the default corner next time it opens.');
                }}
              >
                <RotateCcw className="h-4 w-4" />
                Reset position
              </GhostButton>
              <GhostButton
                onClick={() => {
                  void window.krypt.thoughts.clear().then((r) => (r.ok ? toast.success(r.message) : toast.error(r.message)));
                }}
              >
                Clear
              </GhostButton>
            </div>
          </Card>
        </div>
      </Section>

      <Section
        title="AI assistance"
        description="Optional, and never in the per-hand path. Used to read one hand during calibration and to explain a decision when you ask."
      >
        <Card className="grid gap-4">
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <div className="text-xs text-krypt-muted mb-1.5">Provider</div>
              <Select<AiProvider>
                value={settings.aiProvider}
                onChange={(v) => void saveSettings({ aiProvider: v })}
                options={[
                  { value: 'anthropic', label: 'Anthropic (Claude)' },
                  { value: 'openai', label: 'OpenAI' },
                  { value: 'none', label: 'Off — fully offline' },
                ]}
                className="w-56"
              />
            </div>
            {settings.aiProvider !== 'none' && (
              <div className="flex-1 min-w-[260px]">
                <div className="text-xs text-krypt-muted mb-1.5">
                  {settings.aiProvider === 'anthropic' ? 'Anthropic API key' : 'OpenAI API key'}
                </div>
                <div className="flex gap-2">
                  <TextInput
                    password
                    mono
                    className="flex-1"
                    placeholder={settings.aiProvider === 'anthropic' ? 'sk-ant-…' : 'sk-…'}
                    value={settings.aiProvider === 'anthropic' ? settings.anthropicApiKey : settings.openaiApiKey}
                    onChange={(v) =>
                      void saveSettings(settings.aiProvider === 'anthropic' ? { anthropicApiKey: v } : { openaiApiKey: v })
                    }
                  />
                  <GhostButton onClick={() => void testKey()} disabled={testing}>
                    {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    Test
                  </GhostButton>
                </div>
              </div>
            )}
          </div>
          <p className="text-xs text-krypt-muted leading-relaxed">
            Keys are stored in this app’s own settings file on your machine and are sent only to the provider you
            picked. Turning the provider off stops those requests entirely — the engine’s own reasoning lines replace
            the written explanation. It does not stop the app talking to the network altogether: the licence is
            activated and renewed against krypt.cc, and the interface font is fetched from Google Fonts.
          </p>
        </Card>
      </Section>

      <LicenceSection />

      <Section title="System">
        <div className="grid gap-3">
          <Switch
            label="Launch at startup"
            description="Starts minimised to the tray so the hotkey is available without opening this window."
            checked={settings.launchAtStartup}
            onChange={(v) => void saveSettings({ launchAtStartup: v })}
          />
          <Card className="flex items-center justify-between gap-4">
            <div className="text-sm text-krypt-muted">
              Settings, the learned card book and your hand history all live in this app’s data folder.
            </div>
            <GhostButton onClick={() => void window.krypt.app.openUserData()}>
              <FolderOpen className="h-4 w-4" />
              Open data folder
            </GhostButton>
          </Card>
          <Card className="flex items-center justify-between gap-4">
            <div className="text-sm text-krypt-muted">
              Help improve the engine: export your play data to one file and send it in. It packs your hands,
              sessions, results and opponent reads — no cards or keys leave with it beyond what you share, and the
              huge raw screen frames are left out.
            </div>
            <GhostButton
              onClick={async () => {
                const res = await window.krypt.app.exportData();
                if (res.ok) toast.success(res.message || 'Exported.');
                else toast.error(res.message || 'Could not export.');
              }}
            >
              <Upload className="h-4 w-4" />
              Export my data
            </GhostButton>
          </Card>
          <ReportProblem />
          <Card>
            <Switch
              label="Keep pictures of the table for problem reports"
              description="When the Any Site reader is set up, or stops being able to read a table or press a button, the app keeps a picture of that table window — the newest 24, in its data folder. No picture is taken while another window is over the table. They are never uploaded; they only leave this computer inside a problem report you save and send yourself. They show your cards and stack, so this is a switch."
              checked={settings.diagnosticScreenshots}
              onChange={(v) => void saveSettings({ diagnosticScreenshots: v })}
            />
          </Card>
        </div>
      </Section>
    </Page>
  );
}
