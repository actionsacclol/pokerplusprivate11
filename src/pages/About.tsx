import { useEffect, useState } from 'react';
import { Globe, MessageSquare, RotateCcw, ShieldAlert, Sparkles } from 'lucide-react';
import { Card, GhostButton, Page, Section } from '../components/common';
import { useAppState } from '../state/AppStateProvider';
import { useModal } from '../state/ModalProvider';
import { useToast } from '../state/ToastProvider';

export function About() {
  const [version, setVersion] = useState('');
  const { saveSettings } = useAppState();
  const modal = useModal();
  const toast = useToast();

  useEffect(() => {
    void window.krypt.app.version().then((r) => {
      if (r.ok && r.data) setVersion(r.data);
    });
  }, []);

  const open = (url: string): void => {
    void window.krypt.app.openExternal(url);
  };

  const replayOnboarding = async (): Promise<void> => {
    await saveSettings({ responsibleUseAccepted: false, onboardingComplete: false });
    // The App shell watches these flags, so the welcome screen takes over the
    // moment they flip — nothing else to do here.
  };

  const previewNewUser = async (): Promise<void> => {
    const ok = await modal.confirm({
      title: 'Open a clean copy?',
      body: (
        <div className="space-y-2 text-sm">
          <p>
            This relaunches Krypt Poker+ into a blank profile — no licence, no opponent history, no settings,
            onboarding from the very first screen. Exactly what a brand-new install looks like.
          </p>
          <p className="text-krypt-muted">
            Your real data is not touched or copied. Quit and reopen the app normally to return to it.
          </p>
        </div>
      ),
      confirmLabel: 'Relaunch clean',
    });
    if (!ok) return;
    const res = await window.krypt.app.previewNewUser();
    if (!res.ok) toast.error(res.message || 'Could not open a clean copy.');
  };

  return (
    <Page title="About" subtitle={version ? `Krypt Poker+ ${version}` : 'Krypt Poker+'}>
      <Section title="What this is">
        <Card>
          <p className="text-sm text-white/85 leading-relaxed">
            Krypt Poker+ reads your poker table straight out of the client, works out the correct play with a real
            equity engine, and shows it on a click-through overlay. The client keeps every value it draws — names,
            stacks, bets, pot, blinds — as real text, so the numbers are exact rather than an estimate, and there is
            nothing to calibrate. The decision is made locally with a hand evaluator and a Monte Carlo simulator. No
            hand, card or table image is sent anywhere unless you explicitly ask for an AI explanation.
          </p>
          <div className="mt-4 grid gap-2 text-sm text-krypt-muted">
            <Row label="Reading">The client's own DOM over the DevTools protocol — exact values, ~5ms</Row>
            <Row label="Card recognition">Learned glyph fingerprints — hash equality, so the failure mode is "unknown", not "wrong"</Row>
            <Row label="Equity">7-card evaluator, exact on the turn and river heads-up, Monte Carlo otherwise</Row>
            <Row label="Preflop">Chart lookup by seat and action, with a jam-or-fold chart under ~15bb</Row>
            <Row label="Postflop">Board texture and a per-hand split of the opponent's range into what calls and what folds</Row>
            <Row label="AI">Optional — on-demand explanations only, never in the decision path</Row>
          </div>
        </Card>
      </Section>

      <Section title="Responsible use">
        <Card className="border-amber-400/25 bg-amber-500/[0.05] flex gap-3">
          <ShieldAlert className="h-5 w-5 text-amber-300 flex-shrink-0 mt-0.5" />
          <div className="text-sm text-amber-100/85 leading-relaxed space-y-2">
            <p>
              With the autopilot running, this plays for you: it reads the table, decides, and clicks the buttons
              itself, with real money and nobody watching. It keeps going until a limit you set stops it, so set the
              stop-loss and the hand limit before the first run rather than after.
            </p>
            <p>
              Essentially every online poker room prohibits automated play in their terms of service, and enforcement
              means a closed account and a confiscated balance — not a warning. The humanisation exists so the loop does
              not behave like a metronome; it is not a guarantee of anything and should not be treated as one.
            </p>
            <p>
              There is no promise of profit. The engine plays a reasonable game, and a reasonable game still loses over
              a session or a month. Gambling is genuinely addictive and losses escalate quickly — if it has stopped
              being a choice, help is free and confidential at{' '}
              <button
                className="underline underline-offset-2 hover:text-white"
                onClick={() => void window.krypt.app.openExternal('https://www.begambleaware.org')}
              >
                begambleaware.org
              </button>{' '}
              or your local equivalent.
            </p>
            <p>
              Whether you may use software like this where you live, and on the site you use it on, is your call and
              your responsibility. The app does not check and does not try.
            </p>
          </div>
        </Card>
      </Section>

      <Section title="Limits worth knowing">
        <Card>
          <div className="grid gap-2 text-sm text-krypt-muted">
            <Row label="Exclusive fullscreen">
              Cannot be captured or overlaid — a compositor limitation, not a bug. Use borderless windowed.
            </Row>
            <Row label="Resized tables">
              Regions are pixel-exact. Move or resize the client and you need a new profile.
            </Row>
            <Row label="Opponent ranges">
              Estimated from position and bet sizing, not from a database of their actual play. Treat postflop equity
              as a good estimate, not a solved number.
            </Row>
            <Row label="Multiway pots">
              The engine is tuned for heads-up and small multiway. Five-way limped pots are outside what it models
              well.
            </Row>
          </div>
        </Card>
      </Section>

      <Section
        title="See it as a new user"
        description="For checking the first-run experience without wiping what you already have."
      >
        <Card className="grid gap-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">Replay onboarding</div>
              <p className="mt-1 text-xs text-krypt-muted">
                Runs the full guided first-run again from the top — what it does, the terms, the Stake account step, the
                licence, connecting, and picking your seat. Your licence, history and settings are untouched; you just
                walk back through the flow.
              </p>
            </div>
            <GhostButton className="flex-shrink-0" onClick={() => void replayOnboarding()}>
              <RotateCcw className="h-4 w-4" />
              Replay
            </GhostButton>
          </div>
          <div className="flex items-start justify-between gap-4 border-t border-white/5 pt-4">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">Open a clean copy</div>
              <p className="mt-1 text-xs text-krypt-muted">
                Relaunches into a blank throwaway profile — no licence, no opponent reads, no history, default settings,
                onboarding from the top. The truest picture of a fresh install. Your real data is untouched; reopen the
                app normally to return to it.
              </p>
            </div>
            <GhostButton className="flex-shrink-0" onClick={() => void previewNewUser()}>
              <Sparkles className="h-4 w-4" />
              New-user copy
            </GhostButton>
          </div>
        </Card>
      </Section>

      <Section title="Krypt">
        <Card>
          <p className="text-sm text-krypt-muted leading-relaxed mb-4">
            Part of the Krypt suite of Windows tools. MIT licensed, no ads, no analytics, no bundled anything. The
            autopilot needs a licence key; reading the table and the advice HUD do not. The app contacts krypt.cc to
            activate and renew that licence, and Google Fonts for the interface font — nothing else leaves your machine
            unless you switch on an AI provider.
          </p>
          <div className="flex flex-wrap gap-2">
            <GhostButton onClick={() => open('https://krypt.cc/tools')}>
              <Globe className="h-4 w-4" />
              More free tools
            </GhostButton>
            <GhostButton onClick={() => open('https://discord.gg/muzFKR657F')}>
              <MessageSquare className="h-4 w-4" />
              Discord
            </GhostButton>
          </div>
        </Card>
      </Section>
    </Page>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 py-1.5 border-b border-white/5 last:border-0">
      <span className="w-40 flex-shrink-0 text-white/70">{label}</span>
      <span className="flex-1">{children}</span>
    </div>
  );
}
