import { useCallback, useEffect, useState } from 'react';
import { Coffee, FlaskConical, MessageSquareText, Play, Square, X } from 'lucide-react';
import type { AutopilotState, BluffSettings, HumanizePresetName, HumanizeSettings, MixSettings } from '@shared/types';
import { BLUFF_MAX_LEVEL, BLUFF_MIN_LEVEL, HUMANIZE_PRESETS, describeBluff } from '@shared/types';
import {
  Badge,
  Card,
  Empty,
  GhostButton,
  Kbd,
  NumberInput,
  Page,
  PrimaryButton,
  SegButton,
  Section,
  Stat,
  Switch,
  TextInput,
} from '../components/common';
import { useAppState } from '../state/AppStateProvider';
import { useModal } from '../state/ModalProvider';
import { useToast } from '../state/ToastProvider';
import { cls, money } from '../utils/format';
import { handsForInterval, winrateInterval, winrateResolved } from '@shared/analysis/variance';

const IDLE: AutopilotState = {
  running: false,
  startedAt: null,
  handsPlayed: 0,
  actionsTaken: 0,
  startStackBB: 0,
  currentStackBB: 0,
  netBB: 0,
  lastAction: '',
  stopReason: null,
  pausedUntil: null,
  breaksTaken: 0,
  lastThinkMs: 0,
  lastThinkKind: '',
  mixedActions: 0,
  foldTimeouts: 0,
  tiltHandsLeft: 0,
  shapedMaxHands: 0,
  shapedMaxMinutes: 0,
  waitingOn: '',
  dealPromptsAnswered: 0,
  chipsPerBB: 0,
  preflopSpots: 0,
  preflopFolds: 0,
  preflopVpip: 0,
  byAction: {},
};

/**
 * Which named preset the current numbers correspond to, or 'custom'.
 *
 * Compared field by field rather than tracked as its own setting: the presets
 * are only starting points, and a stored "you picked Human" that no longer
 * matches the numbers on screen would be a label that lies.
 */
function presetOf(h: HumanizeSettings): HumanizePresetName | 'custom' {
  const names: HumanizePresetName[] = ['off', 'subtle', 'human', 'distracted'];
  for (const name of names) {
    const p = HUMANIZE_PRESETS[name];
    // The seed is deliberately excluded — replaying a run does not make the
    // profile a different one.
    const keys = Object.keys(p) as Array<keyof HumanizeSettings>;
    if (keys.every((k) => k === 'seed' || p[k] === h[k])) return name;
  }
  return 'custom';
}

export function Autopilot() {
  const { settings, saveSettings, status } = useAppState();
  const toast = useToast();
  const modal = useModal();
  const [state, setState] = useState<AutopilotState>(IDLE);
  const [dry, setDry] = useState<{ message: string; detail: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const cfg = settings.autopilot;
  const h = cfg.humanize;
  const patch = (p: Partial<typeof cfg>): void => void saveSettings({ autopilot: { ...cfg, ...p } });
  const patchH = (p: Partial<HumanizeSettings>): void => patch({ humanize: { ...h, ...p } });
  const mix = cfg.mix;
  const patchM = (p: Partial<MixSettings>): void => patch({ mix: { ...mix, ...p } });
  const bluff = cfg.bluff;
  const patchB = (p: Partial<BluffSettings>): void => patch({ bluff: { ...bluff, ...p } });
  const activePreset = presetOf(h);

  // Only ticks while a break is running, so the countdown is live without the
  // page re-rendering once a second for no reason the rest of the time.
  useEffect(() => {
    if (!state.pausedUntil) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [state.pausedUntil]);

  const breakLeftS = state.pausedUntil ? Math.max(0, Math.ceil((state.pausedUntil - now) / 1000)) : 0;

  const refresh = useCallback(async () => {
    const res = await window.krypt.autopilot.state();
    if (res.ok && res.data) setState(res.data);
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 1500);
    return () => clearInterval(t);
  }, [refresh]);

  // A stop is pushed rather than polled, so the reason lands the moment it
  // happens instead of up to a poll interval later.
  useEffect(() => {
    return window.krypt.engine.onEvent((ev) => {
      if (ev.type === 'autopilot') {
        setState(ev.state);
        if (!ev.state.running && ev.state.stopReason) {
          const kind = ev.state.stopReason.kind;
          const clean =
            kind === 'manual' ||
            kind === 'stop-win' ||
            kind === 'hand-limit' ||
            kind === 'time-limit' ||
            kind === 'blocked-player';
          if (clean) toast.info(ev.state.stopReason.message);
          else toast.warn(`Autopilot stopped — ${ev.state.stopReason.message}`);
        }
      }
    });
  }, [toast]);

  const start = async (): Promise<void> => {
    const confirmed = await modal.confirm({
      title: 'Let it play on its own?',
      body: (
        <div className="space-y-2 text-sm">
          <p>It will act without asking, at real stakes, until a limit is hit or you stop it.</p>
          <p className="text-krypt-muted">
            Stops at {cfg.stopLossBB}bb down, {cfg.stopWinBB}bb up, {cfg.maxHands} hands or {cfg.maxMinutes} minutes —
            whichever comes first. It also stops on anything it cannot read, name or click.
          </p>
          <p className="text-krypt-muted">
            Panic key is <Kbd>{settings.panicHotkey}</Kbd>, and it works with the browser focused.
          </p>
        </div>
      ),
      confirmLabel: 'Start',
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      const res = await window.krypt.autopilot.start();
      if (res.ok && res.data) {
        setState(res.data);
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const stop = async (): Promise<void> => {
    const res = await window.krypt.autopilot.stop();
    if (res.ok && res.data) setState(res.data);
    toast.info('Stopped.');
  };

  const dryRun = async (): Promise<void> => {
    setBusy(true);
    setDry(null);
    try {
      const res = await window.krypt.autopilot.dryRun();
      if (res.ok && res.data) {
        setDry({ message: res.data.message, detail: res.data.detail });
        toast.success('Dry run complete — nothing was clicked.');
      } else {
        toast.error(res.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const netTone = state.netBB > 0 ? 'success' : state.netBB < 0 ? 'danger' : 'neutral';

  return (
    <Page
      title="Autopilot"
      subtitle="Read, solve, act — with nobody in between."
      actions={
        <>
          {/* Here rather than only in Settings: this is the page you are on when
              you want to know what it is doing, and a window you cannot find is
              a window that does not exist. */}
          <GhostButton
            onClick={() => {
              void window.krypt.thoughts
                .setEnabled(!settings.thoughtHud.enabled)
                .then((r) => (r.ok ? toast.success(r.message) : toast.error(r.message)));
            }}
          >
            <MessageSquareText className="h-4 w-4" />
            {/* State, not the verb. "Show thoughts" reads as "thoughts are
                showing" at least as easily as "click to show them", and the
                console opens on whichever monitor it was last left on — so a
                misread here looks exactly like a window that failed to open. */}
            Thoughts · {settings.thoughtHud.enabled ? 'on' : 'off'}
          </GhostButton>
          {state.running ? (
            <PrimaryButton onClick={() => void stop()}>
              <Square className="h-4 w-4" />
              Stop
            </PrimaryButton>
          ) : (
            <>
              <GhostButton disabled={busy || !status.connected} onClick={() => void dryRun()}>
                <FlaskConical className="h-4 w-4" />
                Dry run
              </GhostButton>
              <PrimaryButton disabled={busy || !status.connected} onClick={() => void start()}>
                <Play className="h-4 w-4" />
                Start
              </PrimaryButton>
            </>
          )}
        </>
      }
    >
      {!status.connected && (
        <Card className="mb-6 border-amber-400/25">
          <div className="text-sm text-krypt-muted">
            Not connected to a table. Open the Browser page, sign in and sit down first.
          </div>
        </Card>
      )}

      <Section title="Session">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Status"
            value={state.running ? 'Running' : 'Stopped'}
            tone={state.running ? 'success' : 'neutral'}
            hint={state.running ? state.waitingOn || 'Acting.' : undefined}
          />
          <Stat
            label="Hands"
            value={state.running && state.shapedMaxHands > 0 ? `${state.handsPlayed}/${state.shapedMaxHands}` : state.handsPlayed}
            hint={[
              `${state.actionsTaken} actions`,
              state.mixedActions ? `${state.mixedActions} mixed` : '',
              state.foldTimeouts ? `${state.foldTimeouts} timed out` : '',
              state.dealPromptsAnswered ? `${state.dealPromptsAnswered} run-it-twice` : '',
              state.breaksTaken ? `${state.breaksTaken} breaks` : '',
            ]
              .filter(Boolean)
              .join(', ')}
          />
          <Stat
            label="Net"
            // Money is the headline and blinds are the hint, not the other way
            // round: the blind is the unit the decisions were made in, and the
            // dollar is the one the session is judged in.
            value={money(state.netBB, state.chipsPerBB, true) ?? `${state.netBB >= 0 ? '+' : ''}${state.netBB.toFixed(1)}bb`}
            tone={netTone}
            hint={`${state.netBB >= 0 ? '+' : ''}${state.netBB.toFixed(1)}bb${
              state.chipsPerBB > 0 ? ` · 1bb = ${money(1, state.chipsPerBB)}` : ''
            }`}
          />
          <Stat
            label="Stack"
            value={money(state.currentStackBB, state.chipsPerBB) ?? `${state.currentStackBB.toFixed(1)}bb`}
            hint={`${state.currentStackBB.toFixed(0)}bb, from ${state.startStackBB.toFixed(0)}bb`}
          />
        </div>

        {state.preflopSpots > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat
              label="Fold before the flop"
              value={`${((state.preflopFolds / state.preflopSpots) * 100).toFixed(0)}%`}
              hint={`${state.preflopFolds} of ${state.preflopSpots} spots`}
            />
            <Stat
              label="VPIP"
              value={`${((state.preflopVpip / state.preflopSpots) * 100).toFixed(0)}%`}
              hint="money in by choice, preflop"
            />
            <Stat
              label="Win rate"
              value={state.handsPlayed >= 10 ? `${((state.netBB / state.handsPlayed) * 100).toFixed(0)}bb/100` : '—'}
              // Left in blinds on purpose. This is the one figure that is meant
              // to be compared against another session at another stake, which
              // is exactly what converting it to money would destroy.
              // The interval goes beside the number, always. A win rate over a
              // few hundred hands is mostly card luck (±320 bb/100 at 27 hands,
              // ±25 only around 4,400), and a bare green or red figure here is
              // what people were tuning their settings on.
              hint={
                state.handsPlayed >= 10
                  ? `±${(winrateInterval(state.handsPlayed) ?? 0).toFixed(0)} at 95% over ${state.handsPlayed} hands${
                      winrateResolved(state.netBB, state.handsPlayed)
                        ? ''
                        : ` — too few to tell a winning run from a losing one (about ${handsForInterval(25).toLocaleString()} hands for ±25)`
                    }${
                      state.chipsPerBB > 0
                        ? ` · ${money((state.netBB / state.handsPlayed) * 100, state.chipsPerBB, true)} per 100 at this stake`
                        : ''
                    }`
                  : 'needs 10+ hands'
              }
              // Coloured only once the interval clears zero.
              tone={
                state.handsPlayed >= 10 && winrateResolved(state.netBB, state.handsPlayed)
                  ? state.netBB >= 0
                    ? 'success'
                    : 'danger'
                  : 'neutral'
              }
            />
            <Stat
              label="Lines"
              value={Object.entries(state.byAction)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 2)
                .map(([k, v]) => `${k} ${v}`)
                .join(' · ') || '—'}
              hint={`${Object.values(state.byAction).reduce((a, b) => a + b, 0)} decisions`}
            />
          </div>
        )}

        {state.pausedUntil && (
          <Card className="mt-3 border-krypt-purple/25">
            <div className="flex items-center gap-2 text-sm">
              <Coffee className="h-4 w-4 text-krypt-purple" />
              <span className="text-white">On a break — back in {breakLeftS}s.</span>
              <span className="text-krypt-muted">
                It is sitting out, so a hand dealt now is folded by the clock. Limits still apply.
              </span>
            </div>
          </Card>
        )}

        {(state.lastAction || state.stopReason) && (
          <Card className="mt-3">
            {state.lastAction && (
              <div className="text-sm">
                <span className="text-krypt-muted">Last action: </span>
                <span className="font-mono text-white">{state.lastAction}</span>
                {state.lastThinkMs > 0 && (
                  <span className="text-krypt-muted">
                    {' '}
                    after {(state.lastThinkMs / 1000).toFixed(1)}s
                    {state.lastThinkKind && state.lastThinkKind !== 'normal' ? ` (${state.lastThinkKind})` : ''}
                  </span>
                )}
              </div>
            )}
            {state.stopReason && (
              <div className="mt-2 flex items-start gap-2">
                <Badge tone={state.stopReason.kind === 'manual' ? 'neutral' : 'warn'}>{state.stopReason.kind}</Badge>
                <span className="text-sm text-krypt-muted">{state.stopReason.message}</span>
              </div>
            )}
            {/* The halt names the setting, but naming it and making you go and
                find it are different things — this is the one stop reason with
                a single obvious remedy, so offer it here. */}
            {state.stopReason?.kind === 'all-in' && !cfg.allowAllIn && (
              <div className="mt-3">
                <GhostButton
                  onClick={() => {
                    patch({ allowAllIn: true });
                    toast.info('All-ins allowed. Start again when you are ready.');
                  }}
                >
                  Allow all-ins from now on
                </GhostButton>
              </div>
            )}
          </Card>
        )}
      </Section>

      {/* The one lever the fleet data ranks above every strategy item. Across
          9,577 hands on 1.6.0 and 1.7.0 the bot has never been positive at
          0.01/0.02 and never negative at 0.05/0.1 or above. Stack depth is
          deliberately NOT mentioned: cut by depth within a stake the winrate
          shows no pattern that survives its error bar, so "buy in deeper" is
          not something the data supports. Quoted rather than enforced: it is
          the user's money and their choice of table. */}
      <Section title="Stakes" description="Where the bot's edge actually shows up, measured on the fleet's own hands.">
        <Card>
          <div className="text-xs font-semibold text-white mb-1.5">What the numbers say</div>
          <p className="text-[11px] leading-relaxed text-krypt-muted">
            Comparing the same player on the same build at 0.01/0.02 against 0.05/0.1 and above — the only comparison
            free of the confounds below — micro runs about 68 bb/100 worse, with an error bar of ±59 that only just
            excludes zero. Three of the four players who span both stakes show it; one runs the other way.
          </p>
          <p className="mt-2 text-[11px] leading-relaxed text-krypt-muted">
            Read that as a direction, not a number. Pooling every round instead gives a much bigger gap, but the builds
            are not evenly spread across the stakes — most micro hands come from a later build than most of the bigger
            ones — so the pooled figure is measuring two things at once and this page no longer quotes it.
          </p>
          <p className="mt-2 text-[11px] leading-relaxed text-krypt-muted">
            The strategy is identical at every stake. What differs is the pool: micro tables are short-stacked, run
            multiway, and fold less to bets, and the bot's edge is in getting paid by worse hands. Rake is also a
            heavier tax there, because the pots are bigger measured in big blinds. Buy-in depth on its own shows no
            measurable effect either way.
          </p>
          <p className="mt-2 text-[11px] leading-relaxed text-krypt-muted">
            Against that, the opponent data points the other way: loose-passive players — the ones the bot is paid
            by — are 6.2% of hands dealt at 0.01/0.02, 4.4% at 0.05/0.1 and 2.3% at 0.1/0.2, and the rake measured in
            big blinds barely falls until 0.5/1. That is the note a run shows above 0.01/0.02.
          </p>
          <p className="mt-2 text-[11px] leading-relaxed text-krypt-muted">
            On the evidence as it stands the stake question is open: the results lean one way and the pool leans the
            other, and neither is strong enough to call. Pick the stake you are comfortable losing at.
          </p>
        </Card>
      </Section>

      <Section
        title="Dry run"
        description="Resolves the current spot and reports exactly which buttons it would click — without clicking any of them. Do this once on a live turn before arming it."
      >
        {dry ? (
          <Card>
            <div className="font-mono text-sm text-white">{dry.message}</div>
            <ul className="mt-3 space-y-1">
              {/* Indexed, not keyed by text: the candidate dump can legitimately
                  contain two identical lines for two identical buttons. */}
              {dry.detail.map((d, i) => (
                <li key={i} className="whitespace-pre-wrap font-mono text-xs text-krypt-muted">
                  {d}
                </li>
              ))}
            </ul>
          </Card>
        ) : (
          <Empty title="No dry run yet" message="Press Dry run while the action is on you." />
        )}
      </Section>

      <Section
        title="When it stops"
        description="These are the point of the whole thing. The loop refuses rather than improvising, so every limit here is a real halt with a reason attached. Edits made while a run is going take effect once the number has sat still for three seconds, so a half-typed value never ends a session."
      >
        <Card className="grid gap-5 sm:grid-cols-2">
          <Limit
            label="Stop-loss"
            hint="Down this many big blinds from where the session started."
            value={cfg.stopLossBB}
            min={0}
            max={100000}
            step={5}
            suffix="bb"
            onChange={(v) => patch({ stopLossBB: v })}
          />
          <Limit
            label="Stop-win"
            hint="Up this many. Zero disables it."
            value={cfg.stopWinBB}
            min={0}
            max={100000}
            step={5}
            suffix="bb"
            onChange={(v) => patch({ stopWinBB: v })}
          />
          <Limit
            label="Max hands"
            hint="Zero disables it."
            value={cfg.maxHands}
            min={0}
            max={100000}
            step={10}
            suffix="hands"
            onChange={(v) => patch({ maxHands: v })}
          />
          <Limit
            label="Max time"
            hint="Zero disables it."
            value={cfg.maxMinutes}
            min={0}
            max={10000}
            step={15}
            suffix="min"
            onChange={(v) => patch({ maxMinutes: v })}
          />
          <Limit
            label="Edge floor"
            hint="How far a spot must be from a coin flip before the loop will act on it. Measured against the gap between the equity you hold and the equity the price demands, where 100% means twenty points of equity clear. On recorded play, 10% skips about one decision in twelve, 15% about one in eight, and 25% one in five."
            value={Math.round(cfg.minConfidence * 100)}
            min={1}
            max={100}
            step={1}
            suffix="%"
            onChange={(v) => patch({ minConfidence: v / 100 })}
          />
          <Limit
            label="Action delay"
            hint="Pause between deciding and clicking, so the client has settled. Only used when humanisation is off — otherwise the think-time model below decides."
            value={cfg.actionDelayMs}
            min={0}
            max={10000}
            step={100}
            suffix="ms"
            onChange={(v) => patch({ actionDelayMs: v })}
          />
          <Limit
            label="Read interval"
            hint="How often to look at the table. Not a limit, but it belongs with them: too slow and a turn arrives while it is not looking. 400ms is the floor."
            value={cfg.intervalMs}
            min={400}
            max={10000}
            step={100}
            suffix="ms"
            onChange={(v) => patch({ intervalMs: v })}
          />
        </Card>

        <Card className="mt-3">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">Run it twice</div>
              <p className="mt-1 text-xs text-krypt-muted">
                When the money is in with cards to come, the client offers to split the pot and deal the rest more than
                once — on a five-second clock, over the top of the table. The choice is EV-neutral: the extra runs come
                off the same deck, so your equity does not move, only the variance. Left to itself the prompt expires
                and the board runs once.
              </p>
              <p className="mt-1 text-xs text-krypt-muted">
                <span className="text-white">Mixed</span> is the default, and not for EV reasons. Answering every prompt
                the same way inside the same one-second window is the most mechanical thing this loop does — it is the
                one decision in the game real players are openly inconsistent about. Mixed takes the extra run most of
                the time, declines some of it, and occasionally lets the clock have it, over a wider delay.
              </p>
            </div>
            <SegButton
              className="flex-shrink-0"
              value={cfg.dealOption}
              options={[
                { value: 'mixed' as const, label: 'Mixed' },
                { value: 'accept' as const, label: 'Accept' },
                { value: 'decline' as const, label: 'Decline' },
                { value: 'leave' as const, label: 'Leave it' },
              ]}
              onChange={(v) => patch({ dealOption: v })}
            />
          </div>
        </Card>

        <div className="mt-3">
          <Switch
            label="Allow all-ins"
            description="On by default. This covers calling for your whole stack as well as shoving — a call priced at everything behind is a stack-off whatever the button says. With it on, the shove is clicked when the client offers an all-in preset and typed into the amount box when it does not — and the size is never jittered, so it goes in whole. Turned off, the loop stops and hands the spot to you — but only at the final all-in action, which is often after most of the stack is already in the pot, so stay at the table if you switch it off. The stop-loss is what limits a session's loss."
            checked={cfg.allowAllIn}
            onChange={(v) => patch({ allowAllIn: v })}
          />
        </div>

        <Card className="mt-3">
          <div className="text-sm font-semibold text-white">Blocked players</div>
          <p className="mt-1 mb-3 text-xs text-krypt-muted">
            Usernames you never want to play against. The moment one is dealt into a hand at your table the run stops
            with a reason, before it acts — for dodging a specific regular, a friend, or a bot you have clocked.
          </p>
          <BlockedPlayers names={cfg.blockedPlayers} onChange={(v) => patch({ blockedPlayers: v })} />
        </Card>
      </Section>

      <Section
        title="Bluffing"
        description="How willing it is to put money in without a hand. Off by default, and off is not level zero — with the switch down the engine is exactly the strategy it ships as, which was checked by replaying every recorded hand and finding none of them moved. Turned up, it does not invent new reasons to bet; it lowers the bar the existing ones have to clear, and then starts lifting the two refusals sitting in front of them."
      >
        <Switch
          label="Let it bluff more than the maths says"
          description="Your bankroll, your call. What follows is what the recorded data actually says about it, not a warning for the sake of one."
          checked={bluff.enabled}
          onChange={(v) => patchB({ enabled: v })}
        />

        <div className={cls('mt-3 space-y-3', !bluff.enabled && 'opacity-50 pointer-events-none')}>
          <Card>
            <Limit
              label="How degen"
              hint="1 is barely — close spots that were checked get bet. 10 is almost everything, almost nowhere refused."
              value={bluff.level}
              min={BLUFF_MIN_LEVEL}
              max={BLUFF_MAX_LEVEL}
              step={1}
              suffix=""
              onChange={(v) => patchB({ level: v })}
            />
            <p className="mt-3 text-[11px] leading-relaxed text-krypt-muted">{describeBluff(bluff)}</p>
          </Card>

          <Card>
            <div className="text-xs font-semibold text-white mb-1.5">What the numbers say</div>
            <p className="text-[11px] leading-relaxed text-krypt-muted">
              Across 79,763 hands of the players you actually sit with, the pool folds to a continuation bet 48.5% of
              the time. Heads-up that is money: a half-pot bluff needs 33% to break even and a third-pot one needs 25%,
              so turning this up is buying something real.
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-krypt-muted">
              Multiway it is not. Two players both have to fold, which needs 50% each at a third of the pot and 57.7% at
              half — and 48.5% clears neither. Past about 5 this dial starts dismantling the refusal that stops air
              going into a crowd, which is the setting that loses stacks rather than slivers.
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-krypt-muted">
              Replayed over 2,537 recorded spots: level 1 bets 5% more often, level 5 about 38% more, level 10 twice as
              often — and at 10 it puts air into two or more players 355 times where the default does it never.
            </p>
          </Card>
        </div>
      </Section>

      <Section
        title="Mixing"
        description="The one thing timing cannot disguise. Everything below changes how an action arrives; this changes which action it is. Left off, the strategy is a pure function — identical cards, identical board, identical answer, for as long as the account exists — which is both the only fingerprint an observer can actually compute and, separately, a leak. The engine's own reasoning already says things like 'a 62% frequency hand — mix in a call sometimes'."
      >
        <Switch
          label="Play some spots the other way"
          description="Only ever picks from the alternatives the engine itself offered. It never invents a line."
          checked={mix.enabled}
          onChange={(v) => patchM({ enabled: v })}
        />

        <div className={cls('mt-3 space-y-3', !mix.enabled && 'opacity-50 pointer-events-none')}>
          <Card className="grid gap-5 sm:grid-cols-2">
            <Limit
              label="Mix ceiling"
              hint="The most often an eligible spot takes the alternative. Preflop the real rate comes from the chart frequency itself — a 62%-weight hand mixes 38% — and this only caps it. Postflop it tapers with what the deviation costs."
              value={Math.round(mix.maxFrequency * 100)}
              min={0}
              max={50}
              step={1}
              suffix="%"
              onChange={(v) => patchM({ maxFrequency: v / 100 })}
            />
            <Limit
              label="Most it may cost"
              hint="Postflop only, where EV is a real number. An alternative that gives up more than this is not a mix, it is a mistake with a frequency attached."
              value={mix.maxCostBB}
              min={0}
              max={5}
              step={0.1}
              suffix="bb"
              onChange={(v) => patchM({ maxCostBB: v })}
            />
            <Limit
              label="Only in pots under"
              hint="Above this it always takes the best line. Big pots are not the place to be balanced against nobody in particular."
              value={mix.maxPotBB}
              min={0}
              max={100000}
              step={5}
              suffix="bb"
              onChange={(v) => patchM({ maxPotBB: v })}
            />
          </Card>

          <Switch
            label="Let a mix fold"
            description="Off by default. Folding a hand the solver wanted to play is the most expensive deviation there is, and it is the one that turns a small EV concession into a lost pot."
            checked={mix.allowFold}
            onChange={(v) => patchM({ allowFold: v })}
          />
          <Switch
            label="Let a mix raise"
            description="Off by default. Putting in money the solver did not choose to escalates — the pot it builds is one the engine never sized. Left off, what remains is flatting instead of 3-betting and checking instead of betting, which is exactly the set the engine annotates as mixes itself."
            checked={mix.allowAggression}
            onChange={(v) => patchM({ allowAggression: v })}
          />
        </div>
      </Section>

      <Section
        title="Humanisation"
        description="The loop's tell is not that it plays well — it is that it plays identically. Same gap between the turn arriving and the button going down, whether the spot is a trash-hand fold or a river shove; same four bet sizes forever; a read that ticks like a metronome. These settings change timing and, within a clamped margin, the roundness of a typed bet. They never change which action gets taken."
        actions={
          <SegButton
            value={activePreset === 'custom' ? 'custom' : activePreset}
            options={[
              { value: 'off' as const, label: 'Off' },
              { value: 'subtle' as const, label: 'Subtle' },
              { value: 'human' as const, label: 'Human' },
              { value: 'distracted' as const, label: 'Distracted' },
              ...(activePreset === 'custom' ? [{ value: 'custom' as const, label: 'Custom' }] : []),
            ]}
            onChange={(v) => {
              if (v === 'custom') return;
              // The seed is a session concern, not a profile one — keep it.
              patchH({ ...HUMANIZE_PRESETS[v], seed: h.seed });
            }}
          />
        }
      >
        <Switch
          label="Humanise the loop"
          description="Off means the fixed action delay above and nothing else — the behaviour this had before any of this existed."
          checked={h.enabled}
          onChange={(v) => patchH({ enabled: v })}
        />

        <div className={cls('mt-3 space-y-3', !h.enabled && 'opacity-50 pointer-events-none')}>
          <Card>
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-krypt-muted mb-4">Think time</div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Limit
                label="Base think"
                hint="The centre of the distribution, before the spot is taken into account. Everything below multiplies this."
                value={h.baseThinkMs}
                min={0}
                max={30000}
                step={100}
                suffix="ms"
                onChange={(v) => patchH({ baseThinkMs: v })}
              />
              <Limit
                label="Spread"
                hint="Width of the noise, as a percentage. The distribution is right-skewed like real reaction time: a floor you cannot beat, and a long tail of being distracted."
                value={Math.round(h.thinkSpread * 100)}
                min={0}
                max={150}
                step={5}
                suffix="%"
                onChange={(v) => patchH({ thinkSpread: v / 100 })}
              />
              <Limit
                label="Hard difficulty weight"
                hint="How much a close, low-confidence spot lengthens the think. A river call that is almost exactly break-even is where a person stares at the screen."
                value={Math.round(h.marginalityWeight * 100)}
                min={0}
                max={500}
                step={10}
                suffix="%"
                onChange={(v) => patchH({ marginalityWeight: v / 100 })}
              />
              <Limit
                label="Big-pot weight"
                hint="How much a pot that is most of the stack lengthens it. A 4bb pot 100bb deep is a shrug."
                value={Math.round(h.potWeight * 100)}
                min={0}
                max={500}
                step={10}
                suffix="%"
                onChange={(v) => patchH({ potWeight: v / 100 })}
              />
              <Limit
                label="Floor"
                hint="Nothing is ever faster than this, not even a snap."
                value={h.minThinkMs}
                min={0}
                max={10000}
                step={50}
                suffix="ms"
                onChange={(v) => patchH({ minThinkMs: v })}
              />
              <Limit
                label="Ceiling"
                hint="Nothing is ever slower. Keep this under the client's action clock — a pause that outlasts the timer folds the hand instead of disguising it."
                value={h.maxThinkMs}
                min={h.minThinkMs}
                max={25000}
                step={500}
                suffix="ms"
                onChange={(v) => patchH({ maxThinkMs: v })}
              />
            </div>
          </Card>

          <Card>
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-krypt-muted mb-4">
              Snaps, tanks and fatigue
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Limit
                label="Snap chance"
                hint="How often an action goes in instantly, as if it was decided before the turn arrived. Weighted towards folds and checks, because that is where it happens."
                value={Math.round(h.snapChance * 100)}
                min={0}
                max={60}
                step={1}
                suffix="%"
                onChange={(v) => patchH({ snapChance: v / 100 })}
              />
              <Limit
                label="Tank chance"
                hint="How often it genuinely gets stuck and sits there."
                value={Math.round(h.tankChance * 100)}
                min={0}
                max={50}
                step={1}
                suffix="%"
                onChange={(v) => patchH({ tankChance: v / 100 })}
              />
              <Limit
                label="Shortest tank"
                hint="Added on top of the normal think, not instead of it."
                value={h.tankMinMs}
                min={0}
                max={60000}
                step={500}
                suffix="ms"
                onChange={(v) => patchH({ tankMinMs: v })}
              />
              <Limit
                label="Longest tank"
                hint="Still clamped by the ceiling above."
                value={h.tankMaxMs}
                min={h.tankMinMs}
                max={60000}
                step={500}
                suffix="ms"
                onChange={(v) => patchH({ tankMaxMs: v })}
              />
              <Limit
                label="Fatigue"
                hint="How much slower it gets by the end of the horizon. Sessions slow down."
                value={Math.round(h.fatiguePct * 100)}
                min={0}
                max={300}
                step={5}
                suffix="%"
                onChange={(v) => patchH({ fatiguePct: v / 100 })}
              />
              <Limit
                label="Fatigue horizon"
                hint="How long that ramp takes to reach full."
                value={h.fatigueHorizonMin}
                min={1}
                max={10000}
                step={15}
                suffix="min"
                onChange={(v) => patchH({ fatigueHorizonMin: v })}
              />
            </div>
          </Card>

          <Card>
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-krypt-muted mb-4">
              Reading and sizing
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Limit
                label="Poll jitter"
                hint={`Spread on the read interval above, so the scan is not a metronome. At ${cfg.intervalMs}ms that is roughly ${Math.max(400, Math.round(cfg.intervalMs * (1 - h.pollJitterPct)))}–${Math.round(cfg.intervalMs * (1 + h.pollJitterPct))}ms.`}
                value={Math.round(h.pollJitterPct * 100)}
                min={0}
                max={90}
                step={5}
                suffix="±%"
                onChange={(v) => patchH({ pollJitterPct: v / 100 })}
              />
              <Limit
                label="Size jitter"
                hint="Spread on a typed bet size. Clamped so it never drops below the minimum raise or climbs into the stack. Only applies to typed amounts — a preset button is a fixed label."
                value={Math.round(h.sizeJitterPct * 100)}
                min={0}
                max={25}
                step={1}
                suffix="±%"
                onChange={(v) => patchH({ sizeJitterPct: v / 100 })}
              />
            </div>
            <div className="mt-5">
              <Limit
                label="Type instead of clicking a preset"
                hint="How often to skip the preset button and type a nearby number, so not every bet is one of four exact sizes. Needs an amount box on that street — if there is none the loop halts with the usual reason rather than pressing something close, so raise this only after a dry run shows the box. Never applied to an all-in."
                value={Math.round(h.presetDodgeChance * 100)}
                min={0}
                max={100}
                step={5}
                suffix="%"
                onChange={(v) => patchH({ presetDodgeChance: v / 100 })}
              />
            </div>
          </Card>

          <Card>
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-krypt-muted mb-2">
              Away from the table
            </div>
            <p className="text-[11px] leading-relaxed text-krypt-muted/80 mb-4">
              Between hands the page currently sees nothing from us at all — no pointer exists until the instant a
              button is clicked, and then nothing again for thirty seconds. No session looks like that.
            </p>
            <div className="grid gap-5 sm:grid-cols-2">
              <Limit
                label="Cursor drift"
                hint="Chance, on a pass where it is not our turn, of wandering the cursor across the page. Move events only — it resolves no buttons and can activate nothing. Never during a break, since somebody who has left the desk is not moving the mouse."
                value={Math.round(h.idleChance * 100)}
                min={0}
                max={100}
                step={5}
                suffix="%"
                onChange={(v) => patchH({ idleChance: v / 100 })}
              />
              <Limit
                label="Drift length"
                hint="How many move events one wander is made of."
                value={h.idleMoves}
                min={0}
                max={40}
                step={1}
                suffix="moves"
                onChange={(v) => patchH({ idleMoves: v })}
              />
            </div>
            <div className="mt-5">
              <Limit
                label="Let a fold time out"
                hint="How often to simply not act on a fold and let the clock take it. Free by construction — the hand was going in the muck anyway — and it only fires facing a bet, where a timeout folds rather than checking away a free card. Off by default all the same: some clients sit you out after enough timeouts, and being removed from the table ends the session."
                value={Math.round(h.foldTimeoutChance * 100)}
                min={0}
                max={50}
                step={1}
                suffix="%"
                onChange={(v) => patchH({ foldTimeoutChance: v / 100 })}
              />
            </div>
          </Card>

          <Card>
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-krypt-muted mb-2">Session shape</div>
            <p className="text-[11px] leading-relaxed text-krypt-muted/80 mb-4">
              Across sessions this is a louder signature than anything inside one: every run stopping on the same round
              number, starting at full speed, and never once being rattled by a cooler.
              {state.running && state.shapedMaxHands > 0 && (
                <>
                  {' '}
                  This session is running to <strong className="text-white">{state.shapedMaxHands} hands</strong> and{' '}
                  <strong className="text-white">{state.shapedMaxMinutes} minutes</strong>.
                </>
              )}
            </p>
            <div className="grid gap-5 sm:grid-cols-2">
              <Limit
                label="Trim the limits by up to"
                hint="Applied once at the start, to the hand and time limits. Downwards only — a shaped limit can never overrun the one you actually asked for."
                value={Math.round(h.sessionShapePct * 100)}
                min={0}
                max={50}
                step={1}
                suffix="%"
                onChange={(v) => patchH({ sessionShapePct: v / 100 })}
              />
              <Limit
                label="Warm-up"
                hint="Hands over which the first-of-the-session slowness wears off. The mirror of fatigue: nothing about the table is familiar yet."
                value={h.warmupHands}
                min={0}
                max={500}
                step={1}
                suffix="hands"
                onChange={(v) => patchH({ warmupHands: v })}
              />
              <Limit
                label="Warm-up slowness"
                hint="How much slower the very first hand is, decaying to nothing over the hands above."
                value={Math.round(h.warmupPct * 100)}
                min={0}
                max={300}
                step={5}
                suffix="%"
                onChange={(v) => patchH({ warmupPct: v / 100 })}
              />
              <Limit
                label="A pot that hurts"
                hint="A hand that costs at least this much rattles the next few. Zero disables it."
                value={h.tiltThresholdBB}
                min={0}
                max={100000}
                step={5}
                suffix="bb"
                onChange={(v) => patchH({ tiltThresholdBB: v })}
              />
              <Limit
                label="Rattled for"
                hint="How many hands it takes to settle down again."
                value={h.tiltHands}
                min={0}
                max={500}
                step={1}
                suffix="hands"
                onChange={(v) => patchH({ tiltHands: v })}
              />
              <Limit
                label="Rattled tempo"
                hint="How the tempo shifts while it lasts. Negative speeds up, positive slows down — losing a big one sends some people into the tank and others into a hurry. Tempo only: it never changes which hands get played."
                value={Math.round(h.tiltPct * 100)}
                min={-90}
                max={300}
                step={5}
                suffix="%"
                onChange={(v) => patchH({ tiltPct: v / 100 })}
              />
            </div>
          </Card>

          <Card>
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-krypt-muted mb-2">Breaks</div>
            <p className="text-[11px] leading-relaxed text-krypt-muted/80 mb-4">
              Only ever taken between hands. A break that began mid-hand would sit on a live decision until the clock
              folded it, which is a losing play dressed up as realism — but a hand dealt <em>during</em> one is still
              sat out, so the cost is the blinds, the same as it is for a person. Zero disables breaks entirely.
            </p>
            <div className="grid gap-5 sm:grid-cols-2">
              <Limit
                label="Break every"
                hint="Roughly this many hands. Zero disables it."
                value={h.breakEveryHands}
                min={0}
                max={100000}
                step={5}
                suffix="hands"
                onChange={(v) => patchH({ breakEveryHands: v })}
              />
              <Limit
                label="Vary by"
                hint="So breaks are not on a schedule."
                value={h.breakHandsJitter}
                min={0}
                max={1000}
                step={1}
                suffix="±hands"
                onChange={(v) => patchH({ breakHandsJitter: v })}
              />
              <Limit
                label="Shortest break"
                value={Math.round(h.breakMinMs / 1000)}
                hint="In seconds."
                min={0}
                max={3600}
                step={5}
                suffix="s"
                onChange={(v) => patchH({ breakMinMs: v * 1000 })}
              />
              <Limit
                label="Longest break"
                value={Math.round(h.breakMaxMs / 1000)}
                hint="In seconds."
                min={Math.round(h.breakMinMs / 1000)}
                max={3600}
                step={5}
                suffix="s"
                onChange={(v) => patchH({ breakMaxMs: v * 1000 })}
              />
            </div>
          </Card>

          <div>
            <button
              type="button"
              onClick={() => setAdvanced((v) => !v)}
              className="text-xs font-semibold text-krypt-muted hover:text-white transition"
            >
              {advanced ? '− Hide' : '+ Show'} click and seed detail
            </button>
          </div>

          {advanced && (
            <Card>
              <div className="text-xs font-semibold uppercase tracking-[0.14em] text-krypt-muted mb-2">
                The click itself
              </div>
              <p className="text-[11px] leading-relaxed text-krypt-muted/80 mb-4">
                The button is always activated the same way it always was. What changes is the approach: the cursor
                arrives somewhere inside the button rather than on its exact centre pixel, rests there, and only then
                clicks. A full press is deliberately <em>not</em> simulated — plenty of clients act on pointer-down, and
                on one of those the press would fire the action and the click would fire it again.
              </p>
              <div className="mb-5">
                <Switch
                  label="Move the cursor to the button first"
                  description="Off clicks it from nowhere, instantly, dead centre."
                  checked={h.mouseEvents}
                  onChange={(v) => patchH({ mouseEvents: v })}
                />
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <Limit
                  label="Shortest hover"
                  hint="How long the cursor rests on the button before it goes down."
                  value={h.pressMinMs}
                  min={0}
                  max={2000}
                  step={5}
                  suffix="ms"
                  onChange={(v) => patchH({ pressMinMs: v })}
                />
                <Limit
                  label="Longest hover"
                  value={h.pressMaxMs}
                  min={h.pressMinMs}
                  max={2000}
                  step={5}
                  suffix="ms"
                  onChange={(v) => patchH({ pressMaxMs: v })}
                />
                <Limit
                  label="Shortest step gap"
                  hint="Between dialling a size and confirming it. Clicking both in the same millisecond is the most obvious tell in the sequence, because no hand can do it."
                  value={h.stepGapMinMs}
                  min={0}
                  max={10000}
                  step={10}
                  suffix="ms"
                  onChange={(v) => patchH({ stepGapMinMs: v })}
                />
                <Limit
                  label="Longest step gap"
                  value={h.stepGapMaxMs}
                  min={h.stepGapMinMs}
                  max={10000}
                  step={10}
                  suffix="ms"
                  onChange={(v) => patchH({ stepGapMaxMs: v })}
                />
                <Limit
                  label="Shortest keystroke"
                  hint="Per character when typing an amount. Zero pastes the whole number at once."
                  value={h.typeKeyMinMs}
                  min={0}
                  max={2000}
                  step={5}
                  suffix="ms"
                  onChange={(v) => patchH({ typeKeyMinMs: v })}
                />
                <Limit
                  label="Longest keystroke"
                  value={h.typeKeyMaxMs}
                  min={h.typeKeyMinMs}
                  max={2000}
                  step={5}
                  suffix="ms"
                  onChange={(v) => patchH({ typeKeyMaxMs: v })}
                />
                <Limit
                  label="Consider the other button"
                  hint="How often to rest the cursor on a button it is not going to press, first. A hover is not an activation, so this commits nothing — and a player whose cursor only ever visits the button they chose is not considering the alternatives at all."
                  value={Math.round(h.feintChance * 100)}
                  min={0}
                  max={100}
                  step={5}
                  suffix="%"
                  onChange={(v) => patchH({ feintChance: v / 100 })}
                />
                <Limit
                  label="Seed"
                  hint="Zero draws a fresh stream every session. Any other value replays the same one exactly, which is the only way to reproduce a run that did something strange. The seed of every run is written to the log either way."
                  value={h.seed}
                  min={0}
                  max={4294967295}
                  step={1}
                  suffix=""
                  onChange={(v) => patchH({ seed: Math.round(v) })}
                />
              </div>
            </Card>
          )}
        </div>
      </Section>

      <Section title="Panic key">
        <Card>
          <div className="text-sm text-krypt-muted">
            <Kbd>{settings.panicHotkey}</Kbd> halts the loop instantly from anywhere, including with the browser
            focused. It is unconditional — it does not wait for a read, a window, or anything else to be in a good
            state. Closing the app stops it too.
          </div>
        </Card>
      </Section>
    </Page>
  );
}

function Limit({
  label,
  hint,
  value,
  onChange,
  min,
  max,
  step,
  suffix,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  suffix: string;
}) {
  return (
    <div>
      <div className="text-xs font-semibold text-white mb-1.5">{label}</div>
      <NumberInput value={value} min={min} max={max} step={step} suffix={suffix} onChange={onChange} />
      {hint && <p className={cls('mt-1.5 text-[11px] leading-relaxed text-krypt-muted/80')}>{hint}</p>}
    </div>
  );
}

/**
 * The block list: usernames the loop will not sit against. Add on Enter or the
 * button, remove with the x. Kept case-insensitively unique so the same name in
 * two casings is one entry, and comparison at the table is case-insensitive too.
 */
function BlockedPlayers({ names, onChange }: { names: string[]; onChange: (next: string[]) => void }) {
  const [draft, setDraft] = useState('');

  const add = (): void => {
    const name = draft.trim().slice(0, 40);
    if (!name) return;
    if (names.some((n) => n.toLowerCase() === name.toLowerCase())) {
      setDraft('');
      return;
    }
    onChange([...names, name]);
    setDraft('');
  };

  const remove = (name: string): void => onChange(names.filter((n) => n !== name));

  return (
    <div>
      <div className="flex gap-2">
        <TextInput value={draft} onChange={setDraft} onEnter={add} placeholder="Username to avoid" className="flex-1" mono />
        <GhostButton onClick={add} disabled={!draft.trim()}>
          Add
        </GhostButton>
      </div>
      {names.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {names.map((name) => (
            <span
              key={name}
              className="inline-flex items-center gap-1.5 rounded-md bg-white/5 border border-white/10 pl-2.5 pr-1.5 py-1 text-xs font-mono text-white"
            >
              {name}
              <button
                type="button"
                onClick={() => remove(name)}
                aria-label={`Remove ${name}`}
                className="rounded p-0.5 text-krypt-muted hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-[11px] leading-relaxed text-krypt-muted/80">
          No blocked players. Add a username and the loop stops the moment they are dealt into a hand at your table —
          it never acts against them. Blocking your own table name does nothing to your own run.
        </p>
      )}
    </div>
  );
}
