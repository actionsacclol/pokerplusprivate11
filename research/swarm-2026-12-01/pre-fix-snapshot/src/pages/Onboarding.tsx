import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Chrome,
  ExternalLink,
  Eye,
  Gift,
  Globe,
  KeyRound,
  Keyboard,
  Link2,
  Loader2,
  PlayCircle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { BrowserStatus, LicenseStatus } from '@shared/types';
import { Card, GhostButton, Kbd, PrimaryButton, TextInput } from '../components/common';
import { useAppState } from '../state/AppStateProvider';
import { useToast } from '../state/ToastProvider';
import { cls } from '../utils/format';

/**
 * First run.
 *
 * A guided path through the order the work actually has to happen in: understand
 * what it is, accept the terms, get an account, activate a licence, connect the
 * browser, name your seat. Everything here is reachable afterwards from Settings
 * and the Browser page — each step writes its result immediately rather than at
 * the end, so somebody who quits halfway keeps what they did. The terms step is
 * the only one that cannot be skipped.
 */

const VIDEO_URL = 'https://www.youtube.com/watch?v=pNz6WBpp0oI';

/**
 * The two Stake sites, and where each one's poker tables live.
 *
 * Separate products with separate accounts: `.us` is the sweepstakes site, `.com`
 * the international real-money one, unavailable in the US among other places —
 * which is why `.us` exists. Choosing here also sets the page the app opens,
 * because a `.com` account pointed at the `.us` table URL never reaches a table.
 * The `c=` parameter is the project's referral code.
 */
const STAKE_SITES = [
  {
    id: 'us' as const,
    name: 'Stake.us',
    blurb: 'The sweepstakes site. Plays with Gold Coins and Stake Cash rather than a currency balance.',
    who: 'Most of the United States, and where Stake.com is unavailable.',
    signup: 'https://stake.us/?c=HuMNm4fZ&offer=edge',
    tableUrl: 'https://stake.us/casino/games/poker',
  },
  {
    id: 'com' as const,
    name: 'Stake.com',
    blurb: 'The international site, played in real currency and crypto.',
    who: 'Outside the United States, where Stake.com accepts players.',
    signup: 'https://stake.com/?c=HuMNm4fZ&offer=edge',
    tableUrl: 'https://stake.com/casino/games/poker',
  },
];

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

const basename = (p: string): string => p.split(/[\\/]/).pop() || p;

type StepId = 'what' | 'terms' | 'account' | 'connect' | 'seat' | 'license';

// Licence is last and there is no step after it: it is the gate into the app,
// not one setup task among several. Everything before it is skippable; it is
// not.
const ORDER: StepId[] = ['what', 'terms', 'account', 'connect', 'seat', 'license'];

const TITLES: Record<StepId, string> = {
  what: 'What this does',
  terms: 'Before you start',
  account: 'A Stake account',
  connect: 'Connect to a table',
  seat: 'Which seat is yours',
  license: 'Activate to finish',
};

export function Onboarding() {
  const { settings, saveSettings } = useAppState();
  const toast = useToast();
  const [step, setStep] = useState<StepId>(settings.responsibleUseAccepted ? 'account' : 'what');
  const [accepted, setAccepted] = useState(settings.responsibleUseAccepted);
  const [status, setStatus] = useState<BrowserStatus>(IDLE);
  const [busy, setBusy] = useState(false);
  // Held here rather than only inside the licence step, because the footer's
  // one way into the app is gated on it.
  const [licensed, setLicensed] = useState(false);

  useEffect(() => {
    void window.krypt.license.status().then((r) => {
      if (r.ok && r.data) setLicensed(r.data.licensed);
    });
  }, []);

  const index = ORDER.indexOf(step);

  const refresh = useCallback(async () => {
    const res = await window.krypt.browser.status();
    if (res.ok && res.data) setStatus(res.data);
  }, []);

  useEffect(() => {
    if (step !== 'connect' && step !== 'seat') return;
    void refresh();
    const t = setInterval(() => void refresh(), 2000);
    return () => clearInterval(t);
  }, [step, refresh]);

  const go = (dir: 1 | -1): void => {
    const next = ORDER[index + dir];
    if (next) setStep(next);
  };

  const accept = async (): Promise<void> => {
    await saveSettings({ responsibleUseAccepted: true });
    setAccepted(true);
    go(1);
  };

  const finish = async (): Promise<void> => {
    // The only door into the app, and it does not open without a validated
    // licence. The button that calls this is already disabled until `licensed`;
    // this guard is the belt to that brace.
    if (!licensed) return;
    await saveSettings({ responsibleUseAccepted: true, onboardingComplete: true });
  };

  const launch = async (): Promise<void> => {
    setBusy(true);
    try {
      const res = await window.krypt.browser.launch();
      if (res.ok) toast.success(res.message || 'Browser launched.');
      else toast.error(res.message);
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  const connect = async (): Promise<void> => {
    setBusy(true);
    try {
      const res = await window.krypt.browser.connect();
      if (res.ok) toast.success(res.message || 'Connected.');
      else toast.error(res.message);
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-krypt-void">
      <div className="pointer-events-none fixed inset-0 bg-krypt-radial" />

      <div className="relative flex flex-1 min-h-0 justify-center px-6 py-8">
        <div className="flex min-h-0 w-full max-w-2xl flex-col">
          <div className="mb-6 flex flex-shrink-0 items-center gap-2">
            {ORDER.map((id, i) => (
              <div
                key={id}
                className={cls(
                  'h-1 flex-1 rounded-full transition-all',
                  i < index ? 'bg-krypt-purple/70' : i === index ? 'bg-krypt-gradient' : 'bg-white/10',
                )}
              />
            ))}
          </div>

          <div className="flex-shrink-0 text-[11px] font-semibold uppercase tracking-[0.2em] text-krypt-muted">
            Step {index + 1} of {ORDER.length}
          </div>
          <h1 className="mb-5 mt-1 flex-shrink-0 text-2xl font-bold tracking-tight text-white">{TITLES[step]}</h1>

          <div className="min-h-0 flex-1 overflow-y-auto pr-1 animate-ink">
            {step === 'what' && <WhatStep />}
            {step === 'terms' && <TermsStep accepted={accepted} onToggle={setAccepted} />}
            {step === 'account' && (
              <AccountStep
                tableUrl={settings.tableUrl}
                onPick={(site) => {
                  void saveSettings({ tableUrl: site.tableUrl });
                  void window.krypt.app.openExternal(site.signup);
                }}
              />
            )}
            {step === 'connect' && (
              <ConnectStep status={status} busy={busy} onLaunch={() => void launch()} onConnect={() => void connect()} />
            )}
            {step === 'seat' && (
              <SeatStep
                connected={status.frameFound}
                username={settings.tableUsername}
                onChange={(v) => void saveSettings({ tableUsername: v })}
              />
            )}
            {step === 'license' && <LicenseStep licensed={licensed} onLicensed={setLicensed} settings={settings} />}
          </div>

          <div className="mt-6 flex flex-shrink-0 items-center gap-2 border-t border-white/5 pt-5">
            {index > 0 && (
              <GhostButton onClick={() => go(-1)}>
                <ArrowLeft className="h-4 w-4" />
                Back
              </GhostButton>
            )}
            <div className="ml-auto flex items-center gap-2">
              {step === 'terms' ? (
                <PrimaryButton disabled={!accepted} onClick={() => void accept()}>
                  I understand — continue
                  <ArrowRight className="h-4 w-4" />
                </PrimaryButton>
              ) : step === 'license' ? (
                // The one door into the app. No skip, and disabled until the
                // licence validates — this is the whole point of the change.
                <PrimaryButton disabled={!licensed} onClick={() => void finish()}>
                  {licensed ? 'Enter Krypt Poker+' : 'Activate a licence to continue'}
                  <ArrowRight className="h-4 w-4" />
                </PrimaryButton>
              ) : (
                <>
                  {/* Skip jumps to the licence gate, never past it — the setup
                      steps are optional, the licence is not. */}
                  {accepted && <GhostButton onClick={() => setStep('license')}>Skip setup</GhostButton>}
                  <PrimaryButton onClick={() => go(1)}>
                    {step === 'connect' && !status.frameFound ? 'Continue anyway' : 'Next'}
                    <ArrowRight className="h-4 w-4" />
                  </PrimaryButton>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function WhatStep() {
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => void window.krypt.app.openExternal(VIDEO_URL)}
        className="group flex items-center gap-4 rounded-2xl border border-krypt-purple/40 bg-krypt-purple/10 p-4 text-left transition hover:border-krypt-purple/60 hover:bg-krypt-purple/15"
      >
        <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-krypt-gradient shadow-krypt-glow">
          <PlayCircle className="h-6 w-6 text-white" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-white">Watch the setup video</span>
          <span className="mt-0.5 block text-xs leading-relaxed text-krypt-muted">
            The whole thing done once, start to finish. Opens on YouTube in your normal browser — quicker than reading if
            you would rather be shown.
          </span>
        </span>
        <ExternalLink className="h-4 w-4 flex-shrink-0 text-krypt-muted transition group-hover:text-white" />
      </button>

      <Card className="border-krypt-purple/25">
        <div className="flex items-start gap-3.5">
          <Icon>
            <Eye className="h-4 w-4" />
          </Icon>
          <div>
            <div className="text-sm font-semibold text-white">It reads, solves, and shows you the play</div>
            <p className="mt-1 text-xs leading-relaxed text-krypt-muted">
              Your poker client keeps every value it draws — names, stacks, bets, pot, blinds — as real text. Krypt
              Poker+ reads that directly, works out the correct play with a real equity engine, and puts it on a
              click-through overlay over the table. No screenshots, no calibration, and it takes milliseconds.
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <div className="flex items-start gap-3.5">
          <Icon>
            <Sparkles className="h-4 w-4" />
          </Icon>
          <div>
            <div className="text-sm font-semibold text-white">And it can play the hand for you</div>
            <p className="mt-1 text-xs leading-relaxed text-krypt-muted">
              With the autopilot on, it reads, decides, and clicks the buttons itself — unattended, at real stakes, until
              a limit you set stops it. That is the part that needs a licence. Reading the table and the advice HUD do
              not.
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-krypt-muted">
              Everything runs on this machine: the evaluator and the simulator are local, and no hand, card or table is
              sent anywhere unless you switch on an AI explanation yourself.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function TermsStep({ accepted, onToggle }: { accepted: boolean; onToggle: (v: boolean) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <Card className="flex gap-3 border-amber-400/30 bg-amber-500/[0.06]">
        <ShieldAlert className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-300" />
        <div className="space-y-2 text-sm leading-relaxed text-amber-100/90">
          <p>
            With the autopilot running, this plays for you at real stakes with nobody watching. Essentially every online
            poker room forbids automated play in their terms of service, and enforcement is not a warning — it is a
            closed account and a confiscated balance.
          </p>
          <p>
            The humanisation exists so the loop does not behave like a metronome; it is not a guarantee of anything.
            There is no promise of profit — a reasonable game still loses over a session or a month.
          </p>
          <p>
            The app cannot tell where or how you are using it and does not try. That judgement, and the consequences of
            it, are yours. If gambling has stopped being a choice, help is free at{' '}
            <button
              type="button"
              className="underline underline-offset-2 hover:text-white"
              onClick={() => void window.krypt.app.openExternal('https://www.begambleaware.org')}
            >
              begambleaware.org
            </button>
            .
          </p>
        </div>
      </Card>

      <label
        className={cls(
          'flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3.5 transition',
          accepted ? 'border-krypt-purple/50 bg-krypt-purple/10' : 'border-white/10 bg-black/20 hover:border-white/25',
        )}
      >
        <input
          type="checkbox"
          checked={accepted}
          onChange={(e) => onToggle(e.target.checked)}
          className="mt-0.5 h-4 w-4 flex-shrink-0 accent-krypt-purple"
        />
        <span className="text-sm text-white/90">
          I have read this, I understand the risk to any account I use it on, and I accept that it is my responsibility.
        </span>
      </label>
    </div>
  );
}

function AccountStep({
  tableUrl,
  onPick,
}: {
  tableUrl: string;
  onPick: (site: (typeof STAKE_SITES)[number]) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-krypt-muted">
        Two separate sites with separate accounts, available in different places. Pick the one you play on.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        {STAKE_SITES.map((site) => {
          const active = tableUrl.includes(site.id === 'us' ? 'stake.us' : 'stake.com');
          return (
            <Card key={site.id} className={cls('flex flex-col', active && 'border-krypt-purple/40')}>
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-krypt-purple" />
                <span className="text-sm font-semibold text-white">{site.name}</span>
                {active && <span className="ml-auto text-[10px] uppercase tracking-wider text-krypt-pink">current</span>}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-krypt-muted">{site.blurb}</p>
              <p className="mt-1.5 text-xs leading-relaxed text-krypt-muted/80">
                <span className="text-white/70">Who it is for: </span>
                {site.who}
              </p>
              <div className="mt-auto pt-4">
                <PrimaryButton className="w-full" onClick={() => onPick(site)}>
                  Sign up — get $25
                  <ExternalLink className="h-4 w-4" />
                </PrimaryButton>
                <p className="mt-1.5 text-center text-[10px] text-krypt-muted/70">on {site.name}</p>
              </div>
            </Card>
          );
        })}
      </div>

      <Card className="flex items-start gap-2.5 py-3">
        <Gift className="mt-px h-4 w-4 flex-shrink-0 text-krypt-pink" />
        <p className="text-xs leading-relaxed text-krypt-muted">
          <span className="font-semibold text-white">$25 free on a new account through these links.</span> Stake&apos;s
          offer, on their terms — the details are on their page. They are referral links, so the project earns a
          commission; using your own or none changes nothing about the app.
        </p>
      </Card>

      <Card className="flex items-start gap-2.5 border-amber-400/25 bg-amber-500/[0.05] py-3">
        <ShieldAlert className="mt-px h-4 w-4 flex-shrink-0 text-amber-300" />
        <p className="text-xs leading-relaxed text-amber-100/85">
          Gambling: 18+, higher in some places, and neither site is available everywhere. The warning you just accepted
          applies to whatever account you make here — an account used with this is an account you could lose.
        </p>
      </Card>

      <p className="px-1 text-xs text-krypt-muted/80">Already have an account? Press Next — nothing here is required.</p>
    </div>
  );
}

/**
 * Activate the licence. Required — this is the gate into the app.
 *
 * Reports the validated result up to the parent, which is what unlocks the
 * "Enter Krypt Poker+" button. There is no skip: the whole point of this step
 * being last is that nothing reaches the app without a licence the server has
 * confirmed for this machine.
 */
function LicenseStep({
  licensed,
  onLicensed,
  settings,
}: {
  licensed: boolean;
  onLicensed: (v: boolean) => void;
  settings: { analyseHotkey: string; overlayHotkey: string; tableUsername: string };
}) {
  const toast = useToast();
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await window.krypt.license.status();
    if (res.ok && res.data) {
      setStatus(res.data);
      onLicensed(res.data.licensed);
    }
  }, [onLicensed]);

  useEffect(() => {
    void load();
  }, [load]);

  const activate = async (): Promise<void> => {
    setBusy(true);
    const res = await window.krypt.license.activate(key);
    setBusy(false);
    if (res.ok && res.data) {
      setStatus(res.data);
      onLicensed(res.data.licensed);
      setKey('');
      toast.success(res.message || 'Licence activated.');
    } else {
      onLicensed(false);
      toast.error(res.message || 'Could not activate that key.');
    }
  };

  if (licensed) {
    return (
      <div className="flex flex-col gap-3">
        <Card className="flex gap-3 border-emerald-400/30 bg-emerald-500/[0.05]">
          <ShieldCheck className="mt-0.5 h-5 w-5 flex-shrink-0 text-emerald-300" />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white">This machine is licensed</div>
            <p className="mt-1 text-xs leading-relaxed text-krypt-muted">
              Active{status?.plan ? ` on the ${status.plan} plan` : ''}. Press{' '}
              <span className="text-white">Enter Krypt Poker+</span> below to go in — you can release this seat later in
              Settings.
            </p>
          </div>
        </Card>

        <Card className="border-krypt-purple/25">
          <div className="flex items-start gap-3.5">
            <Icon>
              <Keyboard className="h-4 w-4" />
            </Icon>
            <div>
              <div className="text-sm font-semibold text-white">Two keys, while the game has focus</div>
              <p className="mt-1 text-xs leading-relaxed text-krypt-muted">
                <Kbd>{settings.analyseHotkey}</Kbd> re-reads and solves the current hand.{' '}
                <Kbd>{settings.overlayHotkey}</Kbd> shows or hides the overlay. Both are editable in Settings.
              </p>
            </div>
          </div>
        </Card>

        <Card>
          <div className="grid gap-2 text-sm text-krypt-muted">
            <Line>
              Press <strong className="text-white">Start listening</strong> once, on the Table page — it then re-reads on
              a timer.
            </Line>
            <Line>The autopilot has its own tab. Set the stop-loss and hand limit before the first unattended run.</Line>
            <Line>
              {settings.tableUsername
                ? `Your seat is set to “${settings.tableUsername}”.`
                : 'You have not set your seat yet — do that on the Browser page before expecting advice.'}
            </Line>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Card className="flex gap-3 border-krypt-purple/25">
        <KeyRound className="mt-0.5 h-5 w-5 flex-shrink-0 text-krypt-purple" />
        <div className="min-w-0">
          <div className="text-sm font-semibold text-white">A licence is required to use Krypt Poker+</div>
          <p className="mt-1 text-xs leading-relaxed text-krypt-muted">
            Paste your key to bind it to this machine. It is checked with the server, so this is where the app confirms
            you can go in — there is no way past this step without it.
          </p>
        </div>
      </Card>

      <Card className="flex flex-col gap-3">
        <div className="flex gap-2">
          <TextInput value={key} onChange={setKey} onEnter={() => void activate()} placeholder="Licence key" className="flex-1" mono />
          <PrimaryButton disabled={busy || !key.trim()} onClick={() => void activate()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            Activate
          </PrimaryButton>
        </div>
        {status?.reason === 'expired_or_invalid' ? (
          <p className="text-xs text-amber-200/80">
            The stored licence has expired or is not valid for this machine. Enter a current key to continue.
          </p>
        ) : null}
        <button
          type="button"
          onClick={() => void window.krypt.app.openExternal('https://krypt.cc/tools/poker')}
          className="inline-flex items-center gap-1.5 self-start text-xs font-semibold text-krypt-muted transition hover:text-white"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Get a licence key
        </button>
      </Card>
    </div>
  );
}

function ConnectStep({
  status,
  busy,
  onLaunch,
  onConnect,
}: {
  status: BrowserStatus;
  busy: boolean;
  onLaunch: () => void;
  onConnect: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <Card>
        <p className="text-sm leading-relaxed text-krypt-muted">
          The app drives its own browser window with its own profile, because a debugging port cannot be opened on a
          Chrome that is already running — and pointing it at your everyday profile would expose every other tab. Your
          normal browser is untouched, which is also why you have to sign in again inside this one.
        </p>
        <button
          type="button"
          onClick={() => void window.krypt.app.openExternal(VIDEO_URL)}
          className="mt-3 inline-flex items-center gap-2 rounded-lg border border-krypt-purple/40 bg-krypt-purple/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-krypt-purple/20"
        >
          <PlayCircle className="h-4 w-4" />
          Watch this part being done
        </button>
      </Card>

      <Card>
        <div className="flex flex-col gap-4">
          <Step
            done={status.running}
            n={1}
            label="Launch the browser"
            detail={
              status.browserPath
                ? `Uses ${basename(status.browserPath)} on port ${status.port}.`
                : 'No Chrome, Edge or Brave was found — you can set the path in Settings later.'
            }
          />
          <Step
            done={status.connected}
            n={2}
            label="Open your poker site in that window and sign in"
            detail={
              status.connected
                ? `Attached to ${status.pageUrl ?? 'the tab'} — sign in if you have not yet.`
                : 'The app attaches on its own within a few seconds of the tab being there.'
            }
          />
          <Step
            done={status.frameFound}
            n={3}
            label="Sit down at a table"
            detail={status.frameUrl ?? 'The table loads in its own frame, and that frame is what gets read.'}
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <PrimaryButton disabled={busy} onClick={onLaunch}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Chrome className="h-4 w-4" />}
            {status.running ? 'Relaunch browser' : 'Launch browser'}
          </PrimaryButton>
          {!status.connected && (
            <GhostButton disabled={busy || !status.running} onClick={onConnect}>
              <Link2 className="h-4 w-4" />
              Attach now
            </GhostButton>
          )}
        </div>

        <p className="mt-4 text-xs text-krypt-muted/80">{status.message}</p>
      </Card>
    </div>
  );
}

function SeatStep({
  connected,
  username,
  onChange,
}: {
  connected: boolean;
  username: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <Card>
        <p className="text-sm leading-relaxed text-krypt-muted">
          Every seat at the table carries a name. Telling the app which one is yours is how it knows whose cards and
          whose stack to solve for — get it wrong and it will read the table perfectly and advise on nobody. It has to
          match the name on your seat exactly, capitals included.
        </p>
      </Card>
      <Card>
        <div className="text-xs font-semibold text-white mb-1.5">Your seat name</div>
        <TextInput value={username} onChange={onChange} placeholder="Exactly as it appears at the table" mono />
      </Card>
      {!connected && (
        <p className="px-1 text-xs text-krypt-muted/80">
          Not sitting at a table yet — you can also set this on the Browser page once you are.
        </p>
      )}
    </div>
  );
}

function Icon({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-krypt-purple/30 bg-krypt-purple/10 text-krypt-purple">
      {children}
    </div>
  );
}

function Line({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5 text-xs leading-relaxed">
      <span className="mt-1.5 h-1 w-1 flex-shrink-0 rounded-full bg-krypt-purple" />
      <span>{children}</span>
    </div>
  );
}

function Step({ done, n, label, detail }: { done: boolean; n: number; label: string; detail: string }) {
  return (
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
        <div className="mt-0.5 truncate text-xs text-krypt-muted/80" title={detail}>
          {detail}
        </div>
      </div>
    </div>
  );
}
