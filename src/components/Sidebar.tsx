import {
  BookOpen,
  Bot,
  Chrome,
  Globe,
  History as HistoryIcon,
  Info,
  MessageSquare,
  Plug,
  Settings as SettingsIcon,
  Spade,
  Sparkles,
  Terminal,
  Users,
  FlaskConical,
  ScanEye,
} from 'lucide-react';
import { cls } from '../utils/format';

export type RouteId =
  | 'table'
  | 'browser'
  | 'vision'
  | 'autopilot'
  | 'cards'
  | 'players'
  | 'strategy'
  | 'history'
  | 'console'
  | 'settings'
  | 'about'
  | 'lab'
  | 'ai';

const NAV: Array<{ id: RouteId; label: string; icon: typeof Spade }> = [
  { id: 'table', label: 'Table', icon: Spade },
  { id: 'browser', label: 'Browser', icon: Chrome },
  { id: 'vision', label: 'Any Site', icon: ScanEye },
  { id: 'autopilot', label: 'Autopilot', icon: Bot },
  { id: 'cards', label: 'Cards', icon: Sparkles },
  { id: 'players', label: 'Players', icon: Users },
  { id: 'strategy', label: 'Strategy', icon: BookOpen },
  { id: 'lab', label: 'Lab', icon: FlaskConical },
  { id: 'ai', label: 'AI Access', icon: Plug },
  { id: 'history', label: 'History', icon: HistoryIcon },
  { id: 'console', label: 'Console', icon: Terminal },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
  { id: 'about', label: 'About', icon: Info },
];

export function Sidebar({
  current,
  onNavigate,
  listening,
  analysing,
  connected,
}: {
  current: RouteId;
  onNavigate: (route: RouteId) => void;
  listening: boolean;
  analysing: boolean;
  connected: boolean;
}) {
  const open = (url: string): void => {
    void window.krypt.app.openExternal(url);
  };

  const dot = analysing ? 'bg-amber-400' : listening ? 'bg-emerald-400' : 'bg-krypt-muted/50';
  const dotLabel = analysing ? 'Analysing' : listening ? 'Listening' : 'Idle';

  return (
    <aside className="w-[220px] flex-shrink-0 border-r border-white/5 bg-krypt-void/80 backdrop-blur-md flex flex-col relative z-10">
      <div className="px-5 pt-6 pb-5 flex items-center gap-3">
        <img
          src="./krypt.png"
          alt=""
          className="h-9 w-9 rounded-md drop-shadow-[0_0_6px_rgba(168,85,247,0.55)]"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
        />
        <div className="min-w-0">
          <div className="text-lg font-bold leading-none">
            <span className="text-krypt-gradient">Krypt</span> <span className="text-white">Poker</span>
          </div>
          <div className="mt-1 text-[11px] uppercase tracking-[0.2em] text-krypt-muted">Hold’em advisor</div>
        </div>
      </div>

      <nav className="flex-1 px-3 flex flex-col gap-1 overflow-auto">
        {NAV.map(({ id, label, icon: Icon }) => {
          const active = current === id;
          return (
            <button
              key={id}
              onClick={() => onNavigate(id)}
              className={cls(
                'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition relative',
                active
                  ? 'bg-white/10 text-white border border-white/10'
                  : 'text-krypt-muted hover:text-white hover:bg-white/5 border border-transparent',
              )}
            >
              <Icon className={cls('h-4 w-4', active && 'text-krypt-purple')} />
              {label}
              {id === 'browser' && !connected && (
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-amber-400" title="Not connected to a table" />
              )}
              {active && <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full bg-krypt-gradient" />}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/5">
        <div className="flex items-center gap-2 px-2 py-2 mb-2">
          <span className={cls('h-2 w-2 rounded-full', dot, (listening || analysing) && 'animate-pulse-slow')} />
          <span className="text-xs text-krypt-muted">{dotLabel}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => open('https://krypt.cc')}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-2 text-xs font-semibold text-white/85 hover:bg-white/10 hover:border-white/20 transition"
          >
            <Globe className="h-3.5 w-3.5" />
            krypt.cc
          </button>
          <button
            onClick={() => open('https://discord.gg/muzFKR657F')}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-2 text-xs font-semibold text-white/85 hover:bg-white/10 hover:border-white/20 transition"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Discord
          </button>
        </div>
        <p className="mt-3 px-1 text-[10px] leading-relaxed text-krypt-muted/70">
          {/* Accurate rather than flattering: the app phones krypt.cc to renew
              the licence, so "no telemetry, no network" was no longer true once
              licensing landed — and that is exactly the claim a paying customer
              is entitled to have kept. */}
          No ads, no analytics · autopilot needs a licence
        </p>
      </div>
    </aside>
  );
}
