import { Eye, EyeOff, Loader2, Play, ScanLine, Square } from 'lucide-react';
import { useAppState } from '../state/AppStateProvider';
import { Kbd, SegButton } from './common';
import { cls } from '../utils/format';
import { allProfiles, needsOpponentReads } from '@shared/poker/profiles';
import type { RiskStyle } from '@shared/types';

/** The three the segmented control can draw. Anything else needs the name chip. */
const SEGMENTED = ['tight', 'balanced', 'aggressive'];

export function TopBar() {
  const { status, settings, saveSettings, analyse, toggleListening, toggleOverlay } = useAppState();

  // The live profile whenever the segmented control cannot represent it — a
  // profile the user made, and also the built-ins that are not one of the three
  // (Wander, Anchor, Predator). Searching only the user's own profiles meant
  // those three lit up nothing and showed nothing: the header claimed no
  // strategy at all while the engine played one.
  const named = allProfiles(settings).find(
    (p) => p.id === settings.activeProfileId && !SEGMENTED.includes(p.id),
  ) ?? null;
  // Live, but missing the reads it needs to mean anything. Same predicate the
  // Strategy page uses, so the two cannot disagree about it.
  const readsMissing = named !== null && needsOpponentReads(named) && !settings.useOpponentReads;

  return (
    <div className="px-6 py-3 border-b border-white/5 bg-krypt-void/60 backdrop-blur-md flex items-center gap-3 flex-shrink-0 relative z-10">
      <button
        onClick={() => void toggleListening()}
        className={cls(
          'inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition',
          status.listening
            ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 glow-live'
            : 'border-white/10 bg-white/5 text-white/90 hover:bg-white/10 hover:border-white/20',
        )}
      >
        {status.listening ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        {status.listening ? 'Stop' : 'Start listening'}
      </button>

      <button
        onClick={() => void analyse()}
        disabled={status.analysing}
        className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-white/90 hover:bg-white/10 hover:border-white/20 transition disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {status.analysing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}
        Analyse now
        <Kbd>{settings.analyseHotkey}</Kbd>
      </button>

      <div className="flex-1" />

      {/*
        These select the live STRATEGY PROFILE, not a separate risk style.
        There used to be two controls: this one wrote `settings.style` while the
        Strategy page wrote `activeProfileId`, and only the second decided how
        the bot actually played — so the header could read Balanced while the
        engine was playing Aggressive, with nothing on screen admitting it.
        Both now write the same field, through the same `saveSettings`, which is
        what keeps them in step rather than a promise to remember.

        `style` is written alongside because it is still the fallback when no
        profile matches, and leaving it stale would put that fallback out of
        step in exactly the same way.

        A custom profile matches none of the three, so none of them highlights
        and its name is shown instead — better than lighting up a preset the
        user is not on.
      */}
      {named ? (
        <div
          className={cls(
            'rounded-xl border px-3 py-1.5 text-xs',
            readsMissing
              ? 'border-amber-400/40 bg-amber-400/15 text-amber-100'
              : 'border-krypt-purple/40 bg-krypt-purple/15 text-white/90',
          )}
          title={
            readsMissing
              ? `${named.name} needs "Use opponent reads", which is off — its Play-the-player dial is doing nothing. Turn it on from the Strategy page.`
              : `${named.name} is live — change it on the Strategy page`
          }
        >
          {named.name}
          {readsMissing && <span className="ml-1.5">⚠</span>}
        </div>
      ) : (
        <SegButton<string>
          value={settings.activeProfileId}
          onChange={(id) => {
            const style: RiskStyle =
              id === 'tight' ? 'conservative' : id === 'aggressive' ? 'aggressive' : 'balanced';
            void saveSettings({ activeProfileId: id, style });
          }}
          options={[
            { value: 'tight', label: 'Tight' },
            { value: 'balanced', label: 'Balanced' },
            { value: 'aggressive', label: 'Aggro' },
          ]}
        />
      )}

      <button
        onClick={() => void toggleOverlay()}
        title={status.overlayVisible ? 'Hide the HUD' : 'Show the HUD'}
        className={cls(
          'inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition',
          status.overlayVisible
            ? 'border-krypt-purple/50 bg-krypt-purple/15 text-white shadow-krypt-glow'
            : 'border-white/10 bg-white/5 text-krypt-muted hover:bg-white/10 hover:text-white hover:border-white/20',
        )}
      >
        {status.overlayVisible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
        HUD
      </button>
    </div>
  );
}
