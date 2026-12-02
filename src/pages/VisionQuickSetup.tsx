import { useCallback, useEffect, useState } from 'react';
import { BookOpenCheck, Eye, Square, Wand2, X } from 'lucide-react';
import type { SiteProfile } from '@shared/vision/profile';
import type { VisionAutoDetect, VisionDetectProgress, VisionPendingCard, VisionSelfTeach } from '@shared/vision/types';
import { Card, GhostButton, PrimaryButton, Section, Switch } from '../components/common';
import { useToast } from '../state/ToastProvider';
import { cls } from '../utils/format';

/**
 * The quick path through setting up a new site: one button finds the layout,
 * the font teaches itself from Windows OCR, and the only thing left for the
 * user is naming cards — two clicks each, as they turn up while watching.
 */

/** How long "Watch & detect" watches: two or three hands on most tables. */
const WATCH_SECONDS = 60;

const RANKS = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];
const SUITS: Array<{ s: string; glyph: string; tone: string }> = [
  { s: 's', glyph: '♠', tone: 'text-white' },
  { s: 'h', glyph: '♥', tone: 'text-rose-400' },
  { s: 'd', glyph: '♦', tone: 'text-sky-400' },
  { s: 'c', glyph: '♣', tone: 'text-emerald-400' },
];

interface Props {
  profile: SiteProfile;
  targeted: boolean;
  watching: boolean;
  onWatch: (on: boolean) => void;
  /** The detection changed the profile and the books: reload both. */
  onDetected: (p: SiteProfile) => void;
  onTaught: () => void;
}

export function VisionQuickSetup({ profile, targeted, watching, onWatch, onDetected, onTaught }: Props) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<VisionAutoDetect | null>(null);
  const [state, setState] = useState<VisionSelfTeach | null>(null);
  const [rankFor, setRankFor] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<VisionDetectProgress | null>(null);
  const [now, setNow] = useState(Date.now());

  // While a watch runs: how many screenshots so far and how long is left.
  useEffect(() => {
    if (busy !== 'watch') return;
    const t = setInterval(() => {
      setNow(Date.now());
      void window.krypt.vision.detectProgress().then((r) => r.ok && r.data && setProgress(r.data));
    }, 1000);
    return () => clearInterval(t);
  }, [busy]);

  const refresh = useCallback(async () => {
    const r = await window.krypt.vision.selfTeach();
    if (r.ok && r.data) setState(r.data);
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), watching ? 1500 : 5000);
    return () => clearInterval(t);
  }, [refresh, watching]);

  const detect = async (watchSeconds = 0): Promise<void> => {
    setBusy(watchSeconds > 0 ? 'watch' : 'detect');
    setProgress(null);
    try {
      const r = await window.krypt.vision.autoDetect(watchSeconds);
      if (!r.ok || !r.data) return toast.error(r.message);
      setLast(r.data);
      onDetected(r.data.profile);
      toast.success(r.message);
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const learnFont = async (): Promise<void> => {
    setBusy('font');
    try {
      const r = await window.krypt.vision.autoTeach();
      if (!r.ok || !r.data) return toast.error(r.message);
      toast.success(r.message);
      onTaught();
    } finally {
      setBusy(null);
    }
  };

  const name = async (c: VisionPendingCard, label: string): Promise<void> => {
    const r = await window.krypt.vision.nameCard(c.id, label);
    if (r.ok) {
      setRankFor((m) => ({ ...m, [c.id]: '' }));
      onTaught();
    } else toast.error(r.message);
    void refresh();
  };

  const pending = state?.pending ?? [];
  // A rank picked by hand wins; otherwise the hint from cards already named.
  const rankOf = (c: VisionPendingCard): string => (c.id in rankFor ? rankFor[c.id] : c.rankHint ?? '');

  // Naming from the keyboard: rank then suit names the first waiting card
  // ("k" "d"), so a queue of cards goes as fast as it can be typed.
  useEffect(() => {
    const first = pending[0];
    if (!first) return;
    const onKey = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const rank = k === '1' ? 'T' : RANKS.find((r) => r.toLowerCase() === k);
      if (rank) {
        setRankFor((m) => ({ ...m, [first.id]: rank }));
      } else if ('shdc'.includes(k) && k.length === 1) {
        const r = rankOf(first);
        if (r) void name(first, r + k);
      } else if (k === 'n') void name(first, 'none');
      else if (k === 'b') void name(first, 'back');
      else if (k === 'escape') setRankFor((m) => ({ ...m, [first.id]: '' }));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, rankFor]);
  const guessed = profile.guessed ?? [];

  return (
    <Section
      title="2 · Set it up automatically"
      description={`Sit at the table and press Watch & detect, then play or sit through two or three hands while it watches (about ${WATCH_SECONDS / 60 === 1 ? 'a minute' : WATCH_SECONDS + ' s'}). One screenshot never shows a whole table: the buttons are only labelled on your turn, the board only exists after a flop and the dealer chip sits at one seat per hand. Then name the cards that turn up below.`}
    >
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          {busy === 'watch' ? (
            <GhostButton onClick={() => void window.krypt.vision.stopDetect()}>
              <Square size={13} /> Stop and use what it saw
            </GhostButton>
          ) : (
            <PrimaryButton onClick={() => void detect(WATCH_SECONDS)} disabled={!targeted || busy !== null}>
              <Eye size={14} /> Watch &amp; detect
            </PrimaryButton>
          )}
          <GhostButton onClick={() => void detect(0)} disabled={!targeted || busy !== null}>
            <Wand2 size={14} /> {busy === 'detect' ? 'Detecting…' : 'Detect from one screenshot'}
          </GhostButton>
          <GhostButton onClick={() => void learnFont()} disabled={!targeted || busy !== null}>
            <BookOpenCheck size={14} /> {busy === 'font' ? 'Learning…' : 'Learn font now'}
          </GhostButton>
          <Switch checked={watching} onChange={onWatch} label="Watch the table (reads live, collects cards to name, teaches itself)" />
        </div>
        {!targeted && <p className="text-xs text-krypt-muted mt-3">Pick the table window above and press “Look at it” first.</p>}
        {busy === 'watch' && (
          <p className="text-xs text-white/90 mt-3">
            Watching the table — {progress?.shots ?? 0} screenshot(s) kept
            {progress && progress.startedAt > 0 && progress.seconds > 0
              ? `, ${Math.max(0, Math.round((progress.startedAt + progress.seconds * 1000 - now) / 1000))} s left`
              : ''}
            . Keep the table uncovered and play as usual{progress && progress.covered > 0 ? ` (${progress.covered} skipped while something covered it)` : ''}.
          </p>
        )}
        {state?.ocr.error && <p className="text-xs text-amber-300 mt-3">Windows OCR: {state.ocr.error}</p>}

        {last && (
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div>
              <p className="uppercase tracking-wider text-[10px] text-krypt-muted mb-1">Found ({last.words} words read, {last.ms}ms)</p>
              <ul className="space-y-1 text-white/90">
                {last.notes.map((n) => (
                  <li key={n}>• {n}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="uppercase tracking-wider text-[10px] text-krypt-muted mb-1">Taught</p>
              <p className="text-white/90">
                {last.font.taught.length} text box(es) and {last.markersTaught} marker sample(s).
              </p>
              {last.font.skipped.length > 0 && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-krypt-muted">{last.font.skipped.length} box(es) not taught yet — they teach themselves while watching</summary>
                  <ul className="mt-1 space-y-0.5 text-krypt-muted">
                    {last.font.skipped.map((s) => (
                      <li key={s.id}>
                        <span className="font-mono">{s.id}</span>: {s.why}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </div>
        )}
        {guessed.length > 0 && (
          <p className="text-xs text-krypt-muted mt-3">
            Dashed boxes are estimates ({guessed.length}): {guessed.join(', ')}. Detect again when the button or a later street shows them, or turn on “Adjust by hand” and drag them into place.
          </p>
        )}
        {state?.lastRepair && state.lastRepair.taught.length > 0 && (
          <p className="text-xs text-emerald-300 mt-2">Taught itself: {state.lastRepair.taught.slice(-4).join(' · ')}</p>
        )}
      </Card>

      <Card className="mt-4">
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-semibold text-white">Cards to name {pending.length > 0 && <span className="text-krypt-muted font-normal">({pending.length})</span>}</p>
          {pending.length > 0 && (
            <GhostButton onClick={() => void window.krypt.vision.dropCards().then(refresh)}>
              <X size={13} /> Clear
            </GhostButton>
          )}
        </div>
        {pending.length === 0 ? (
          <p className="text-xs text-krypt-muted">
            {watching
              ? 'Every card the reader cannot read yet shows up here. You do not name all 52 in every spot: once a rank and a suit have each been named in a spot, the cards they make up read by themselves (the 7♣ and the K♠ teach the K♣).'
              : 'Turn on “Watch the table” and play or watch a few hands.'}
          </p>
        ) : (
          <>
          <p className="text-xs text-krypt-muted mb-2">
            Keyboard: type the rank then the suit for the outlined card — <span className="font-mono text-white">k d</span> is K♦, <span className="font-mono text-white">t</span> or <span className="font-mono text-white">1</span> is 10, <span className="font-mono text-white">n</span> empty, <span className="font-mono text-white">b</span> card back. A rank already picked for you just needs its suit.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {pending.map((c, i) => {
              const rank = rankOf(c);
              return (
                <div key={c.id} className={cls('flex gap-3 rounded-lg border p-2', i === 0 ? 'border-white/40' : 'border-white/10')}>
                  <img src={c.png} alt={c.label} className="h-20 w-auto rounded border border-white/10 self-start" style={{ imageRendering: 'pixelated' }} />
                  <div className="min-w-0">
                    <p className="text-[11px] text-krypt-muted mb-1">
                      {c.label}
                      {c.rankHint ? ` · rank looks like ${c.rankHint === 'T' ? '10' : c.rankHint}` : ''}
                    </p>
                    <div className="flex flex-wrap gap-0.5 mb-1">
                      {RANKS.map((r) => (
                        <button
                          key={r}
                          onClick={() => setRankFor((m) => ({ ...m, [c.id]: r }))}
                          className={cls('w-6 h-6 rounded text-[11px] font-mono border', rank === r ? 'border-white bg-white/15 text-white' : 'border-white/10 text-krypt-muted hover:text-white')}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-1 items-center">
                      {SUITS.map((s) => (
                        <button
                          key={s.s}
                          disabled={!rank}
                          onClick={() => void name(c, rank + s.s)}
                          className={cls('w-7 h-7 rounded border border-white/10 text-base disabled:opacity-30', s.tone)}
                        >
                          {s.glyph}
                        </button>
                      ))}
                      <GhostButton onClick={() => void name(c, 'none')}>empty</GhostButton>
                      <GhostButton onClick={() => void name(c, 'back')}>back</GhostButton>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          </>
        )}
      </Card>
    </Section>
  );
}
