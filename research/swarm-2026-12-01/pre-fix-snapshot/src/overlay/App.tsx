import { useEffect, useState } from 'react';
import type { AdvicePayload } from '@shared/types';
import { HudCorner, HudDragBar, HudResizeGrip, HudStats, useHudLocked } from '../hud/chrome';
import { actionTone, cls, pct, splitCard } from '../utils/format';

/**
 * The HUD.
 *
 * Read at a glance, mid-hand, out of the corner of your eye: the action in the
 * largest type on screen, the size beside it, then equity against the price
 * you are getting. Everything else is one line of supporting detail.
 *
 * The window is click-through, so nothing in here is interactive and the app's
 * own window is where you press buttons — except when it is unlocked, which
 * takes the mouse back so the thing can be dragged and resized at all. See
 * `hud/chrome.tsx` for why that has to be a mode rather than always-on.
 */
export function OverlayApp() {
  const [advice, setAdvice] = useState<AdvicePayload | null>(null);
  const locked = useHudLocked();

  useEffect(() => {
    // Drain whatever was published before this window finished loading — a
    // cold-started HUD would otherwise show nothing until the *next* hand.
    void window.krypt.overlay.pending().then((res) => {
      if (res.ok && res.data) setAdvice(res.data);
    });
    return window.krypt.overlay.onAdvice(setAdvice);
  }, []);

  if (!advice) {
    return (
      <div className="h-full w-full p-2">
        <div
          className={cls(
            'relative flex h-full w-full flex-col overflow-hidden rounded-2xl border bg-black/70 backdrop-blur-md',
            locked ? 'border-white/10' : 'border-krypt-purple/50',
          )}
        >
          {!locked && <HudDragBar label="HUD" />}
          <HudCorner />
          <div className="flex flex-1 items-center justify-center">
            <span className="text-xs text-white/50">Krypt Poker+ — waiting for a hand</span>
          </div>
          <HudStats />
          {!locked && <HudResizeGrip />}
        </div>
      </div>
    );
  }

  const d = advice.decision;
  const tone = actionTone(d.action);
  const accent =
    tone === 'success'
      ? 'text-emerald-300'
      : tone === 'danger'
        ? 'text-rose-300'
        : tone === 'gradient'
          ? 'text-krypt-gradient'
          : tone === 'warn'
            ? 'text-amber-300'
            : 'text-white';
  const edge =
    tone === 'success'
      ? 'border-emerald-400/40'
      : tone === 'danger'
        ? 'border-rose-400/40'
        : tone === 'gradient'
          ? 'border-krypt-purple/50'
          : 'border-white/15';

  const size = d.action === 'CALL' ? d.toCallBB : d.sizeBB;

  return (
    <div className="h-full w-full p-2">
      <div
        className={cls(
          'relative h-full w-full rounded-2xl border bg-black/75 backdrop-blur-md shadow-krypt-card overflow-hidden flex flex-col',
          locked ? edge : 'border-krypt-purple/50',
        )}
      >
        {!locked && <HudDragBar label="HUD" />}
        <HudCorner />

        {/* Header: cards + street */}
        <div className="flex items-center gap-2 px-3 pt-2.5 pb-1.5">
          <div className="flex items-center gap-1">
            {d.heroCards.map((c, i) => (
              <MiniCard key={`h${i}`} card={c} />
            ))}
          </div>
          {d.boardCards.length > 0 && <span className="text-white/25 text-xs">|</span>}
          <div className="flex items-center gap-1">
            {d.boardCards.map((c, i) => (
              <MiniCard key={`b${i}`} card={c} />
            ))}
          </div>
          <span className="ml-auto text-[10px] uppercase tracking-[0.16em] text-white/40">{d.street}</span>
        </div>

        {/* The call */}
        <div className="px-3 flex items-baseline gap-2">
          <span className={cls('text-4xl font-bold leading-none tracking-tight', accent)}>{d.action}</span>
          {size > 0 && <span className="text-xl font-mono text-white/70">{size.toFixed(1)}bb</span>}
          <span className="ml-auto text-right">
            <span className={cls('text-xl font-mono font-bold', d.equity >= d.requiredEquity ? 'text-emerald-300' : 'text-rose-300')}>
              {pct(d.equity, 1)}
            </span>
            <span className="block text-[10px] text-white/40 leading-none">
              {d.requiredEquity > 0 ? `need ${pct(d.requiredEquity, 0)}` : 'no bet'}
            </span>
          </span>
        </div>

        {/* Equity bar with the required-equity marker */}
        <div className="px-3 pt-2">
          <div className="relative h-1 w-full rounded-full bg-white/10">
            <div
              className={cls('h-full rounded-full', d.equity >= d.requiredEquity ? 'bg-emerald-400' : 'bg-rose-400')}
              style={{ width: `${Math.max(0, Math.min(1, d.equity)) * 100}%` }}
            />
            {d.requiredEquity > 0 && (
              <div
                className="absolute -top-0.5 h-2 w-0.5 rounded-full bg-white/80"
                style={{ left: `${Math.max(0, Math.min(1, d.requiredEquity)) * 100}%` }}
              />
            )}
          </div>
        </div>

        {/* What to press — the action in the client's own words */}
        <div className="px-3 pt-2 text-[11px] truncate">
          <span className={cls('font-semibold', d.sizing.preset ? 'text-amber-300' : 'text-white/80')}>
            {d.sizing.instruction}
          </span>
        </div>

        {/* Hand label */}
        <div className="px-3 pt-1 text-[11px] text-white/60 truncate">{d.handLabel}</div>

        {/* Footer numbers */}
        <div className="mt-auto px-3 pb-2.5 pt-2 flex items-center gap-3 text-[10px] font-mono text-white/45">
          <span>pot {d.potBB.toFixed(1)}bb</span>
          <span>stack {d.stackBB.toFixed(0)}bb</span>
          {d.outs > 0 && <span>{d.outs} outs</span>}
          <span className={d.ev >= 0 ? 'text-emerald-400/70' : 'text-rose-400/70'}>
            EV {d.ev >= 0 ? '+' : ''}
            {d.ev.toFixed(2)}
          </span>
          <span
            className={cls(
              'ml-auto',
              d.confidence > 0.8 ? 'text-emerald-400/70' : d.confidence > 0.6 ? 'text-amber-400/80' : 'text-rose-400/80',
            )}
            title="Read confidence"
          >
            {pct(d.confidence, 0)}
          </span>
        </div>

        <HudStats />
        {!locked && <HudResizeGrip />}
      </div>
    </div>
  );
}

function MiniCard({ card }: { card: string }) {
  const { rank, suit, colour } = splitCard(card);
  return (
    <span
      className={cls(
        'inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-bold bg-white/10 border border-white/10',
        colour,
      )}
    >
      {rank}
      {suit}
    </span>
  );
}
