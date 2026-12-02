import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AutopilotThought } from '@shared/types';
import { HudCorner, HudDragBar, HudResizeGrip, HudStats, useHudLocked } from '../hud/chrome';
import { cls } from '../utils/format';

/**
 * The thought console.
 *
 * What the loop is doing, while it does it. All of this already existed as log
 * lines, and a log is something you read afterwards — which is no use at all
 * when the question is "why has it not acted for a minute", asked while a hand
 * is in front of you.
 *
 * Read at a glance, over the top of a table, so: newest last and pinned to the
 * bottom like a terminal, one headline per line, and the supporting detail only
 * on the entry you are actually looking at. A console that shows everything at
 * once over a poker table is a console that covers the poker table.
 */

/** Bounded because this runs for hours. The main process keeps the longer tail. */
const MAX_ROWS = 200;

const TONE: Record<string, string> = {
  good: 'text-emerald-300',
  warn: 'text-amber-300',
  bad: 'text-rose-300',
  neutral: 'text-white/80',
};

const KIND_MARK: Record<AutopilotThought['kind'], string> = {
  read: '·',
  think: '~',
  decide: '▸',
  act: '✓',
  wait: '⏸',
  skip: '↷',
  stop: '■',
};

export function ThoughtsApp() {
  const [thoughts, setThoughts] = useState<AutopilotThought[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const locked = useHudLocked();
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  useEffect(() => {
    // Drain what happened before this window opened. A console that starts
    // blank mid-session is one that tells you nothing at the exact moment you
    // went looking for it.
    void window.krypt.thoughts.history().then((res) => {
      if (res.ok && res.data) setThoughts(res.data.slice(-MAX_ROWS));
    });

    const offOne = window.krypt.thoughts.onOne((t) =>
      setThoughts((prev) => {
        const next = [...prev, t];
        return next.length > MAX_ROWS ? next.slice(next.length - MAX_ROWS) : next;
      }),
    );
    const offClear = window.krypt.thoughts.onClear(() => setThoughts([]));
    return () => {
      offOne();
      offClear();
    };
  }, []);

  // Follow the tail, but only while the user is already at it. Yanking the view
  // back down while somebody is reading three entries up is the one thing a
  // scrolling log must not do.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [thoughts]);

  // Locking re-pins to the tail.
  //
  // Scrolling up unpins, which is right — but nothing ever pinned it back, and
  // while locked the window is click-through, so the wheel goes to the table
  // underneath and there is no way to scroll down again. The console then
  // appended new thoughts below the viewport forever and looked frozen on
  // whatever was last read.
  //
  // Locking is the moment to fix that: it is the user saying they have finished
  // reading and want it out of the way, which is exactly when it should go back
  // to showing the newest line.
  useLayoutEffect(() => {
    if (!locked) return;
    pinned.current = true;
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [locked]);

  const onScroll = (): void => {
    const el = scroller.current;
    if (!el) return;
    pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  };

  return (
    <div className="h-full w-full p-2">
      <div
        className={cls(
          'relative flex h-full w-full flex-col overflow-hidden rounded-2xl border bg-black/80 backdrop-blur-md shadow-krypt-card',
          locked ? 'border-white/10' : 'border-krypt-purple/50',
        )}
      >
        {!locked && <HudDragBar label="Thoughts" />}
        <HudCorner />

        <div
          ref={scroller}
          onScroll={onScroll}
          className={cls(
            'flex-1 overflow-y-auto overflow-x-hidden px-2.5 py-2 space-y-1',
            // Scrolling needs the mouse, and the mouse only exists here when
            // the window is unlocked. Locked, this is a display.
            locked ? 'pointer-events-none' : '',
          )}
        >
          {thoughts.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <span className="text-xs text-white/40">Nothing yet — start the autopilot.</span>
            </div>
          ) : (
            thoughts.map((t) => (
              <Row
                key={t.id}
                thought={t}
                open={expanded === t.id}
                interactive={!locked}
                onToggle={() => setExpanded((cur) => (cur === t.id ? null : t.id))}
              />
            ))
          )}
        </div>

        <HudStats />
        {!locked && <HudResizeGrip />}
      </div>
    </div>
  );
}

function Row({
  thought,
  open,
  interactive,
  onToggle,
}: {
  thought: AutopilotThought;
  open: boolean;
  interactive: boolean;
  onToggle: () => void;
}) {
  const tone = TONE[thought.tone ?? 'neutral'] ?? TONE.neutral;
  const detail = thought.detail?.filter(Boolean) ?? [];

  // Locked, the detail of the newest decision is the only thing worth the
  // space — that is the line you are actually reading mid-hand. Unlocked, it
  // opens on click like a log you are digging through.
  const showDetail = detail.length > 0 && (open || (!interactive && thought.kind === 'decide'));

  return (
    <div
      className={cls('rounded-md px-1.5 py-0.5', interactive && 'no-drag cursor-pointer hover:bg-white/5')}
      onClick={interactive ? onToggle : undefined}
    >
      <div className="flex items-baseline gap-1.5">
        <span className="w-3 flex-shrink-0 text-center text-[10px] text-white/30">{KIND_MARK[thought.kind]}</span>
        <span className="flex-shrink-0 font-mono text-[9px] text-white/25">{clock(thought.at)}</span>
        <span className={cls('min-w-0 flex-1 truncate text-[11px] font-semibold', tone)}>{thought.headline}</span>
        {thought.thinkMs != null && thought.thinkMs > 0 && (
          <span className="flex-shrink-0 font-mono text-[9px] text-white/30">{(thought.thinkMs / 1000).toFixed(1)}s</span>
        )}
      </div>

      {showDetail && (
        <ul className="mt-0.5 space-y-0.5 pl-[26px]">
          {detail.map((d, i) => (
            <li key={i} className="text-[10px] leading-snug text-white/45">
              {d}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function clock(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}
