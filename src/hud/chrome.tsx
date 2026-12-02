import { useEffect, useState } from 'react';
import type { AutopilotState } from '@shared/types';
import { cls, money } from '../utils/format';
import { winrateInterval, winrateResolved } from '@shared/analysis/variance';

/**
 * The bit of a HUD you are allowed to grab.
 *
 * A HUD is click-through, which is the whole point of it — the mouse goes to
 * the poker client underneath and you forget the window is there. It is also
 * the reason a HUD cannot be moved: the drag goes to the table too.
 *
 * So placement lives behind a lock. Locked, this renders nothing at all and the
 * HUD is the transparent card it is meant to be. Unlocked, the main process has
 * already taken the mouse back and made the window resizable, and this draws
 * the two things that state needs: something to drag, and a way back out.
 *
 * Both HUDs use it, because "how do I move this" should have one answer.
 */

export type HudId = 'advice' | 'thoughts';

/** Which HUD this window is, from the query string the main process set. */
export function hudId(): HudId {
  try {
    return new URLSearchParams(window.location.search).get('hud') === 'thoughts' ? 'thoughts' : 'advice';
  } catch {
    return 'advice';
  }
}

/**
 * Whether this window is currently locked.
 *
 * Starts locked and waits to be told otherwise. The main process pushes the
 * look on every reveal and on every settings change, so the first message
 * arrives before the user can interact — and starting *unlocked* would show a
 * drag bar over the table for a frame, which is the wrong way round.
 */
export function useHudLocked(): boolean {
  const [locked, setLocked] = useState(true);
  const id = hudId();

  useEffect(() => {
    return window.krypt.hud.onLook((look) => {
      if (look.hud === id) setLocked(look.locked);
    });
  }, [id]);

  return locked;
}

/**
 * The always-available corner controls: scale, and the lock.
 *
 * A click-through window normally never hears about the mouse, so nothing in it
 * can know it is being hovered. The main process forwards move events anyway
 * (`forward: true`), which is enough for `onPointerEnter` to fire — and that is
 * the moment to take the mouse properly, for exactly as long as the pointer is
 * over these few pixels. Everywhere else on the HUD still passes clicks
 * straight through to the table, which is the whole point of a HUD.
 *
 * Left at low opacity until hovered: this sits over a poker table, and controls
 * that shout are controls in the way.
 */
export function HudCorner({ onLock }: { onLock?: () => void }) {
  const id = hudId();
  const locked = useHudLocked();

  const grab = (on: boolean) => (): void => {
    void window.krypt.hud.setInteractive(id, on);
  };

  return (
    <div
      // `no-drag` matters even inside the drag bar: a button that is also a
      // drag handle is a button that never fires.
      className="no-drag absolute right-1.5 top-1.5 z-10 flex items-center gap-0.5 rounded-lg border border-white/10 bg-black/60 px-1 py-0.5 opacity-35 transition hover:opacity-100"
      onPointerEnter={grab(true)}
      onPointerLeave={grab(false)}
    >
      <CornerButton label="−" title="Smaller" onClick={() => void window.krypt.hud.nudgeScale(id, -0.1)} />
      <CornerButton label="+" title="Bigger" onClick={() => void window.krypt.hud.nudgeScale(id, 0.1)} />
      <CornerButton
        label={locked ? '🔒' : '🔓'}
        title={locked ? 'Unlock to move and resize' : 'Lock'}
        onClick={() => {
          void window.krypt.hud.setLocked(id, !locked);
          if (!locked) onLock?.();
        }}
      />
    </div>
  );
}

function CornerButton({ label, title, onClick }: { label: string; title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="no-drag h-4 w-4 rounded text-[10px] leading-none text-white/80 hover:bg-white/20 hover:text-white transition"
    >
      {label}
    </button>
  );
}

/**
 * The session, in one line.
 *
 * Chosen for what they answer at a glance while a bot is playing on its own:
 * whether it is winning, how much it has played, and how often it is giving up
 * before the flop. That last one is the tell — a loop folding nine buttons out
 * of ten is one whose seat or position is being misread, and the number says so
 * long before the graph does.
 */
export function HudStats() {
  const [state, setState] = useState<AutopilotState | null>(null);

  useEffect(() => window.krypt.session.onState(setState), []);
  if (!state || (!state.running && state.handsPlayed === 0)) return null;

  const foldPct = state.preflopSpots > 0 ? (state.preflopFolds / state.preflopSpots) * 100 : null;
  const vpipPct = state.preflopSpots > 0 ? (state.preflopVpip / state.preflopSpots) * 100 : null;
  // Per 100 hands, the only unit a win rate means anything in. Below a handful
  // of hands it is noise wearing a number's clothes, so it is not shown.
  const bb100 = state.handsPlayed >= 10 ? (state.netBB / state.handsPlayed) * 100 : null;

  const net = money(state.netBB, state.chipsPerBB, true);

  return (
    <div className="flex items-center gap-2.5 border-t border-white/10 px-3 py-1 font-mono text-[10px] text-white/45">
      <span className={state.netBB >= 0 ? 'text-emerald-400/80' : 'text-rose-400/80'}>
        {/* Money first: it is the thing you actually want to know, and blinds
            are the unit the decisions were made in. */}
        {net ? `${net} · ` : ''}
        {state.netBB >= 0 ? '+' : ''}
        {state.netBB.toFixed(1)}bb
      </span>
      <span>{state.handsPlayed}h</span>
      {bb100 != null && (
        // With its interval, and coloured only when the interval clears zero:
        // over a session's worth of hands this number is mostly the deck.
        <span
          title="Win rate per 100 hands, with its 95% interval at this many hands"
          className={!winrateResolved(state.netBB, state.handsPlayed) ? '' : bb100 >= 0 ? 'text-emerald-400/60' : 'text-rose-400/60'}
        >
          {bb100 >= 0 ? '+' : ''}
          {bb100.toFixed(0)}/100 ±{(winrateInterval(state.handsPlayed) ?? 0).toFixed(0)}
        </span>
      )}
      {foldPct != null && <span title="Preflop folds">fold {foldPct.toFixed(0)}%</span>}
      {vpipPct != null && <span title="Voluntarily put money in preflop">vpip {vpipPct.toFixed(0)}%</span>}
      {state.pausedUntil ? <span className="ml-auto text-krypt-purple">break</span> : null}
    </div>
  );
}

export function HudDragBar({ label, onLock }: { label: string; onLock?: () => void }) {
  const id = hudId();

  return (
    <div
      className={cls(
        // `drag` is `-webkit-app-region: drag`. It only does anything because
        // the window has stopped ignoring mouse events — the CSS was always
        // here and never worked.
        'drag flex items-center gap-2 rounded-t-2xl border-b border-krypt-purple/40 bg-krypt-purple/25 px-3 py-1.5',
      )}
    >
      <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/80">{label}</span>
      <span className="text-[10px] text-white/50">drag to move · pull an edge to resize</span>
      <button
        type="button"
        // The one thing in an unlocked HUD that must *not* be a drag handle.
        className="no-drag ml-auto rounded-md bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-white/25 transition"
        onClick={() => {
          void window.krypt.hud.setLocked(id, true);
          onLock?.();
        }}
      >
        Lock
      </button>
    </div>
  );
}

/**
 * A corner grip.
 *
 * Purely an affordance: the window is resizable from any edge once unlocked,
 * but a frameless transparent window gives no hint of that, and an invisible
 * 4px hit area is not something anybody discovers.
 */
export function HudResizeGrip() {
  return (
    <div className="no-drag pointer-events-none absolute bottom-0 right-0 h-4 w-4 opacity-60">
      <svg viewBox="0 0 16 16" className="h-full w-full text-white/70">
        <path d="M15 5 L5 15 M15 10 L10 15" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      </svg>
    </div>
  );
}
