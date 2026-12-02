/**
 * The terms gate: shown once, before anything else, until it is accepted.
 *
 * This app is not an advisor. It presses the buttons, with real money, while
 * nobody is watching — so the things it can cost somebody are a closed account,
 * a confiscated balance, and a losing session that ran for six hours before
 * anyone noticed. None of that is recoverable by reading a warning afterwards,
 * which is why this blocks rather than sits on a page nobody opens.
 *
 * Deliberately a hard gate on the whole UI rather than a checkbox in Settings.
 * `responsibleUseAccepted` already existed as a setting and nothing had ever
 * read it, which is the same as not having terms at all.
 *
 * The copy states the risk plainly and does not soften it. Anyone shipping an
 * autoplayer to paying users owes them the version they would have wanted
 * before their account was closed, not after.
 */

import { useState } from 'react';
import { ShieldAlert, TriangleAlert } from 'lucide-react';
import { useAppState } from '../state/AppStateProvider';
import { cls } from '../utils/format';

export function Terms() {
  const { saveSettings } = useAppState();
  const [risk, setRisk] = useState(false);
  const [money, setMoney] = useState(false);
  const [busy, setBusy] = useState(false);

  const accept = async (): Promise<void> => {
    setBusy(true);
    await saveSettings({ responsibleUseAccepted: true });
    setBusy(false);
  };

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-krypt-void">
      <div className="pointer-events-none fixed inset-0 bg-krypt-radial" />

      {/* Pinned header and footer, scrolling middle. A terms screen taller than
          the window that pushes its own accept button off the bottom is a screen
          with no way forward — which is exactly the bug the Lite onboarding
          shipped with. */}
      <div className="relative flex flex-1 min-h-0 justify-center px-6 py-8">
        <div className="flex min-h-0 w-full max-w-2xl flex-col">
          <div className="flex-shrink-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-krypt-muted">
              Before you start
            </div>
            <h1 className="mb-5 mt-1 text-2xl font-bold tracking-tight text-white">
              What this app does, and what it can cost you
            </h1>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 animate-ink">
            <div className="flex gap-3 rounded-xl border border-rose-400/30 bg-rose-500/[0.06] px-4 py-3.5">
              <TriangleAlert className="mt-0.5 h-5 w-5 flex-shrink-0 text-rose-300" />
              <div className="space-y-2 text-sm leading-relaxed text-rose-100/90">
                <p>
                  <span className="font-semibold text-white">This plays for you.</span> With the autopilot running it
                  reads the table, decides, and clicks the buttons itself — calling, raising and folding real money in
                  your account, with nobody watching.
                </p>
                <p>
                  It keeps going until a limit you set stops it, so a setting you got wrong runs for as long as you
                  leave it. Set the stop-loss and the hand limit before the first run, not after.
                </p>
              </div>
            </div>

            <div className="flex gap-3 rounded-xl border border-amber-400/30 bg-amber-500/[0.06] px-4 py-3.5">
              <ShieldAlert className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-300" />
              <div className="space-y-2 text-sm leading-relaxed text-amber-100/90">
                <p>
                  <span className="font-semibold text-white">Automated play is forbidden</span> by essentially every
                  online poker room, including the one this app is built for. Enforcement is not a warning — it is a
                  closed account and a confiscated balance, and there is no appeal that this app can help you with.
                </p>
                <p>
                  Nothing here hides what it is doing from the site. The humanisation exists to avoid behaving like a
                  metronome; it is not a guarantee of anything, and you should not treat it as one.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/20 px-4 py-3.5">
              <div className="space-y-2 text-sm leading-relaxed text-krypt-muted">
                <p>
                  <span className="font-semibold text-white/90">There is no promise of profit.</span> The engine plays a
                  reasonable game; a reasonable game still loses over a session, a week, or longer. Do not put money on
                  this table that you need for anything else.
                </p>
                <p>
                  Gambling is genuinely addictive and losses can escalate quickly. If it has stopped being a choice,
                  help is free and confidential at{' '}
                  <button
                    className="text-krypt-purple underline underline-offset-2 hover:text-white"
                    onClick={() => void window.krypt.app.openExternal('https://www.begambleaware.org')}
                  >
                    begambleaware.org
                  </button>
                  {' '}or your local equivalent.
                </p>
                <p>
                  Whether you may use software like this where you live, and on the site you use it on, is your call and
                  your responsibility. The app cannot tell and does not try.
                </p>
              </div>
            </div>

            {[
              {
                checked: risk,
                set: setRisk,
                label:
                  'I understand this plays automatically with real money, that automated play is against the site’s terms, and that I risk losing the account and its balance.',
              },
              {
                checked: money,
                set: setMoney,
                label:
                  'I understand it can lose money, that no result is promised, and that I am responsible for the limits I set and for anything it does while I am not watching.',
              },
            ].map((box, i) => (
              <label
                key={i}
                className={cls(
                  'flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3.5 transition',
                  box.checked
                    ? 'border-krypt-purple/50 bg-krypt-purple/10'
                    : 'border-white/10 bg-black/20 hover:border-white/25',
                )}
              >
                {/* autoComplete="off" because consent must be an affirmative act
                    every time this screen is shown. Chromium restores form
                    control state across navigations and session restores, and a
                    restored tick fires a change event that React records as a
                    real one — so the screen can come up with both boxes already
                    ticked and the button live. That was observed once here on a
                    fresh launch and could not be reproduced through an ordinary
                    reload, which is reason to pin it shut rather than to explain
                    it away: a pre-ticked consent box is the one bug on this
                    screen that matters. */}
                <input
                  type="checkbox"
                  autoComplete="off"
                  checked={box.checked}
                  onChange={(e) => box.set(e.target.checked)}
                  className="mt-0.5 h-4 w-4 flex-shrink-0 accent-krypt-purple"
                />
                <span className="text-sm text-white/90">{box.label}</span>
              </label>
            ))}
          </div>

          <div className="mt-5 flex flex-shrink-0 items-center justify-between gap-4 border-t border-white/10 pt-4">
            <p className="text-xs text-krypt-muted">
              You can read this again on the About page.
            </p>
            <button
              disabled={!risk || !money || busy}
              onClick={() => void accept()}
              className={cls(
                'rounded-xl px-5 py-2.5 text-sm font-semibold transition',
                risk && money && !busy
                  ? 'bg-krypt-gradient text-white hover:opacity-90'
                  : 'cursor-not-allowed bg-white/5 text-krypt-muted',
              )}
            >
              I understand — continue
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
