import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Camera, Plus, RefreshCw, ScanEye, Trash2 } from 'lucide-react';
import type { Rect, SiteProfile, VisionButton, VisionSeat } from '@shared/vision/profile';
import type { RegionView, VisionReadResult, VisionStatus, VisionWindow } from '@shared/vision/types';
import { Badge, Card, GhostButton, NumberInput, Page, PrimaryButton, Section, Select, Switch, TextInput } from '../components/common';
import { useToast } from '../state/ToastProvider';
import { cls } from '../utils/format';
import { VisionQuickSetup } from './VisionQuickSetup';
import { ReportProblem } from '../components/ReportProblem';

/**
 * Any poker site, through the screen.
 *
 * Pick the window, press Detect, watch a few hands naming new cards, play.
 * Drawing boxes and teaching by hand are still here under "Adjust by hand",
 * for a client detection gets wrong — most people never open it. When the
 * checklist is empty and the reads are clean, "Play through this window" makes
 * this reader the table the autopilot, the advisor and connected AIs use.
 */

type SlotKey = string;

interface Slot {
  key: SlotKey;
  label: string;
  group: string;
  hint: string;
}

const SEAT_FIELDS: Array<{ field: keyof VisionSeat; label: string; hint: string }> = [
  { field: 'stack', label: 'stack', hint: 'The stack amount. Also places the seat on the ring — draw it for every seat.' },
  { field: 'bet', label: 'bet', hint: 'Where this seat’s chips in front appear during a street.' },
  { field: 'dealer', label: 'dealer chip', hint: 'Where the dealer button sits when this seat has it. Teach "on" with it there, "off" without.' },
  { field: 'cards', label: 'cards', hint: 'Where this seat’s face-down cards show while in the hand. Teach "on"/"off".' },
  { field: 'name', label: 'name', hint: 'Optional. Without it the seat is "Seat N".' },
];

function slotsFor(p: SiteProfile): Slot[] {
  const out: Slot[] = [
    { key: 'pot', label: 'Pot', group: 'Table', hint: 'The pot amount.' },
    { key: 'blinds', label: 'Blinds', group: 'Table', hint: 'Optional: text like "0.01/0.02". Or type the stakes below.' },
    { key: 'turn', label: 'Your turn marker', group: 'Table', hint: 'Something that looks different when it is your turn (timer bar, glow). Teach "on"/"off".' },
    { key: 'betInput', label: 'Amount box', group: 'Table', hint: 'The box you type a bet size into.' },
  ];
  for (let i = 1; i <= 5; i++) out.push({ key: `board${i}`, label: `Board ${i}`, group: 'Board', hint: 'One community card slot. Draw left to right.' });
  for (let i = 1; i <= 2; i++) out.push({ key: `hero${i}`, label: `Your card ${i}`, group: 'Your cards', hint: 'One of your hole cards.' });
  p.seats.forEach((_, k) => {
    for (const f of SEAT_FIELDS) {
      out.push({ key: `seat${k + 1}.${f.field}`, label: `Seat ${k + 1} ${f.label}`, group: `Seat ${k + 1}${k === p.heroSeat ? ' (you)' : ''}`, hint: f.hint });
    }
  });
  for (const b of p.buttons) out.push({ key: `button:${b.id}`, label: `Button "${b.id}"`, group: 'Buttons', hint: 'An action button. Its label is read each pass: Fold, Check, Call 2, Raise 6, Pot, 1/2…' });
  return out;
}

function getRect(p: SiteProfile, key: SlotKey): Rect | undefined {
  if (key === 'pot' || key === 'blinds' || key === 'turn' || key === 'betInput') return p[key];
  let m = /^board(\d)$/.exec(key);
  if (m) return p.board[+m[1] - 1];
  m = /^hero(\d)$/.exec(key);
  if (m) return p.heroCards[+m[1] - 1];
  m = /^seat(\d+)\.(\w+)$/.exec(key);
  if (m) return p.seats[+m[1] - 1]?.[m[2] as keyof VisionSeat];
  if (key.startsWith('button:')) return p.buttons.find((b) => b.id === key.slice(7))?.rect;
  return undefined;
}

function setRect(p: SiteProfile, key: SlotKey, r: Rect | undefined): SiteProfile {
  const n: SiteProfile = { ...p, board: [...p.board], heroCards: [...p.heroCards], seats: p.seats.map((s) => ({ ...s })), buttons: p.buttons.map((b) => ({ ...b })) };
  if (key === 'pot' || key === 'blinds' || key === 'turn' || key === 'betInput') {
    n[key] = r;
    return n;
  }
  let m = /^board(\d)$/.exec(key);
  if (m) {
    const i = +m[1] - 1;
    if (r) n.board[Math.min(i, n.board.length)] = r;
    else n.board.splice(i, 1);
    return n;
  }
  m = /^hero(\d)$/.exec(key);
  if (m) {
    const i = +m[1] - 1;
    if (r) n.heroCards[Math.min(i, n.heroCards.length)] = r;
    else n.heroCards.splice(i, 1);
    return n;
  }
  m = /^seat(\d+)\.(\w+)$/.exec(key);
  if (m) {
    const s = n.seats[+m[1] - 1];
    if (s) s[m[2] as keyof VisionSeat] = r;
    return n;
  }
  if (key.startsWith('button:')) {
    const id = key.slice(7);
    if (r) n.buttons = n.buttons.map((b) => (b.id === id ? { ...b, rect: r } : b));
    else n.buttons = n.buttons.filter((b) => b.id !== id);
  }
  return n;
}

function newProfile(): SiteProfile {
  return {
    id: `site-${Date.now().toString(36)}`,
    name: 'New site',
    windowTitle: '',
    refSize: { w: 0, h: 0 },
    heroSeat: 0,
    seats: Array.from({ length: 6 }, () => ({})),
    board: [],
    heroCards: [],
    buttons: [],
    stake: null,
    potIncludesBets: true,
    polarity: 'auto',
  };
}

const KIND_TONE: Record<RegionView['kind'], string> = {
  text: 'border-sky-400/80 bg-sky-400/10',
  card: 'border-amber-300/80 bg-amber-300/10',
  flag: 'border-fuchsia-400/80 bg-fuchsia-400/10',
  button: 'border-emerald-400/80 bg-emerald-400/10',
  input: 'border-white/70 bg-white/10',
};

function kindOf(key: SlotKey): RegionView['kind'] {
  if (key.startsWith('button:')) return 'button';
  if (key === 'betInput') return 'input';
  if (/^(board|hero)\d$/.test(key)) return 'card';
  if (key === 'turn' || /\.(dealer|cards)$/.test(key)) return 'flag';
  return 'text';
}

export function Vision() {
  const toast = useToast();
  const [status, setStatus] = useState<VisionStatus | null>(null);
  const [profiles, setProfiles] = useState<SiteProfile[]>([]);
  const [profile, setProfile] = useState<SiteProfile | null>(null);
  const [windows, setWindows] = useState<VisionWindow[]>([]);
  const [hwnd, setHwnd] = useState<string>('');
  const [shot, setShot] = useState<{ png: string; w: number; h: number; title: string } | null>(null);
  const [slot, setSlot] = useState<SlotKey>('pot');
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [read, setRead] = useState<VisionReadResult | null>(null);
  const [live, setLive] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [checklist, setChecklist] = useState<{ problems: string[]; hints: string[] }>({ problems: [], hints: [] });
  const [newButton, setNewButton] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [byHand, setByHand] = useState<boolean>(() => {
    try {
      return localStorage.getItem('vision.byHand') === '1';
    } catch {
      return false;
    }
  });
  const showByHand = (on: boolean): void => {
    setByHand(on);
    try {
      localStorage.setItem('vision.byHand', on ? '1' : '0');
    } catch {
      /* per-viewer convenience only */
    }
  };
  const imgRef = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshStatus = useCallback(async () => {
    const r = await window.krypt.vision.status();
    if (r.ok && r.data) setStatus(r.data);
  }, []);

  const loadProfiles = useCallback(async () => {
    const r = await window.krypt.vision.profiles();
    if (r.ok && r.data) {
      setProfiles(r.data);
      setProfile((cur) => (cur ? r.data!.find((p) => p.id === cur.id) ?? cur : r.data![0] ?? null));
    }
  }, []);

  const loadWindows = useCallback(async () => {
    const r = await window.krypt.vision.windows();
    if (r.ok && r.data) setWindows(r.data);
    else if (!r.ok) toast.error(r.message);
  }, [toast]);

  useEffect(() => {
    void refreshStatus();
    void loadProfiles();
    const t = setInterval(() => void refreshStatus(), 3000);
    return () => clearInterval(t);
  }, [refreshStatus, loadProfiles]);

  useEffect(() => {
    if (!profile) return;
    void window.krypt.vision.problems(profile.id).then((r) => r.ok && r.data && setChecklist(r.data));
  }, [profile]);

  // Saved shortly after every edit: reads and teaching run against the
  // profile in the main process, so an unsaved box is a box that is not read.
  const edit = (next: SiteProfile): void => {
    setProfile(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const r = await window.krypt.vision.saveProfile(next);
      if (!r.ok) toast.error(r.message);
      else void loadProfiles();
    }, 350);
  };

  const flushSave = async (): Promise<void> => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (profile) await window.krypt.vision.saveProfile(profile);
  };

  const run = async (name: string, fn: () => Promise<void>): Promise<void> => {
    setBusy(name);
    try {
      await fn();
    } finally {
      setBusy(null);
      void refreshStatus();
    }
  };

  const create = (): void => {
    const p = newProfile();
    setProfiles((ps) => [...ps, p]);
    setProfile(p);
    setShot(null);
    setRead(null);
    edit(p);
    void loadWindows();
  };

  const remove = (): Promise<void> =>
    run('delete', async () => {
      if (!profile) return;
      const r = await window.krypt.vision.deleteProfile(profile.id);
      if (r.ok && r.data) {
        setProfiles(r.data);
        setProfile(r.data[0] ?? null);
        setShot(null);
        setRead(null);
      }
    });

  const lookAt = (): Promise<void> =>
    run('target', async () => {
      if (!profile) return;
      let p = profile;
      const win = windows.find((w) => w.hwnd === hwnd);
      if (win && !p.windowTitle.trim()) {
        p = { ...p, windowTitle: win.title };
        setProfile(p);
      }
      // "New site" twice in the list is how a Detect lands on the wrong one:
      // name it after its window ("Free Poker Games - Google Chrome" → "Free Poker Games").
      if (win && p.name === 'New site') {
        const name = win.title.replace(/\s+[-–—|]\s+(Google Chrome|Microsoft Edge|Mozilla Firefox|Brave|Opera)\s*$/i, '').trim().slice(0, 40);
        if (name) {
          p = { ...p, name };
          setProfile(p);
        }
      }
      await window.krypt.vision.saveProfile(p);
      const t = await window.krypt.vision.target(p.id, hwnd || null);
      if (!t.ok) return toast.error(t.message);
      const s = await window.krypt.vision.shot();
      if (!s.ok || !s.data) return toast.error(s.message);
      setShot(s.data);
      if (!p.refSize.w) edit({ ...p, refSize: { w: s.data.w, h: s.data.h } });
      toast.success(`Looking at "${s.data.title}".`);
    });

  const retake = (): Promise<void> =>
    run('shot', async () => {
      const s = await window.krypt.vision.shot();
      if (!s.ok || !s.data) return toast.error(s.message);
      setShot(s.data);
    });

  const doRead = useCallback(async (): Promise<void> => {
    await flushSave();
    const r = await window.krypt.vision.read();
    if (r.ok && r.data) setRead(r.data);
    else {
      setLive(false);
      toast.error(r.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => void doRead(), 700);
    return () => clearInterval(t);
  }, [live, doRead]);

  const teach = async (id: string, answer: string): Promise<void> => {
    const r = await window.krypt.vision.teach(id, answer);
    if (r.ok) {
      toast.success(r.message);
      setAnswers((a) => ({ ...a, [id]: '' }));
      await doRead();
    } else toast.error(r.message);
  };

  const togglePlay = (on: boolean): Promise<void> =>
    run('activate', async () => {
      await flushSave();
      const r = await window.krypt.vision.activate(on);
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    });

  // ── Drawing ───────────────────────────────────────────────────────────────
  const frac = (e: ReactMouseEvent): { x: number; y: number } => {
    const box = imgRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (e.clientY - box.top) / box.height)),
    };
  };
  const onDown = (e: ReactMouseEvent): void => {
    const p = frac(e);
    setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
  };
  const onMove = (e: ReactMouseEvent): void => {
    if (!drag) return;
    const p = frac(e);
    setDrag({ ...drag, x1: p.x, y1: p.y });
  };
  const onUp = (): void => {
    if (!drag || !profile) return setDrag(null);
    const r: Rect = {
      x: Math.min(drag.x0, drag.x1),
      y: Math.min(drag.y0, drag.y1),
      w: Math.abs(drag.x1 - drag.x0),
      h: Math.abs(drag.y1 - drag.y0),
    };
    setDrag(null);
    if (r.w < 0.004 || r.h < 0.004) return;
    edit({ ...setRect(profile, slot, r), guessed: (profile.guessed ?? []).filter((g) => g !== slot) });
    // Move on to the next slot that has no box yet — drawing a whole table is
    // forty boxes, and picking each from a list doubles the clicks.
    const all = slotsFor(profile);
    const i = all.findIndex((s) => s.key === slot);
    const next = all.slice(i + 1).find((s) => !getRect(profile, s.key) && !s.key.endsWith('.name') && s.key !== 'blinds');
    if (next) setSlot(next.key);
  };

  const slots = useMemo(() => (profile ? slotsFor(profile) : []), [profile]);
  const groups = useMemo(() => [...new Set(slots.map((s) => s.group))], [slots]);
  const current = slots.find((s) => s.key === slot);
  const viewOf = (id: string): RegionView | undefined => read?.regions.find((r) => r.id === id);

  const addButton = (): void => {
    if (!profile) return;
    const id = newButton.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-') || `b${profile.buttons.length + 1}`;
    if (profile.buttons.some((b) => b.id === id)) return toast.error(`There is already a button "${id}".`);
    // A placeholder box; it is redrawn immediately.
    const b: VisionButton = { id, rect: { x: 0.45, y: 0.9, w: 0.08, h: 0.05 } };
    edit({ ...profile, buttons: [...profile.buttons, b] });
    setSlot(`button:${id}`);
    setNewButton('');
  };

  const setSeats = (n: number): void => {
    if (!profile) return;
    const seats = Array.from({ length: n }, (_, i) => profile.seats[i] ?? {});
    edit({ ...profile, seats, heroSeat: Math.min(profile.heroSeat, n - 1) });
  };

  return (
    <Page
      title="Any Site"
      subtitle="Play any poker client by reading the screen: pick the table window, press Detect, name new cards as they show up, then play through it."
      actions={
        status && (
          <div className="flex items-center gap-2">
            {status.active ? <Badge tone="success">Playing through screen</Badge> : status.targeted ? <Badge tone="warn">Calibrating</Badge> : <Badge>Off</Badge>}
            {status.lastReadMs !== null && <Badge>{status.lastReadMs} ms/read</Badge>}
          </div>
        )
      }
    >
      {status && !status.supported && (
        <Card className="mb-6 border-rose-400/30">
          <p className="text-sm text-rose-300">The screen reader runs on Windows and macOS only.</p>
        </Card>
      )}
      {status?.supported && window.krypt.platform === 'darwin' && (!status.targeted || status.helperError) && (
        <Card className="mb-6">
          <p className="text-sm text-white/90">
            On macOS, Krypt Poker+ needs three permissions in System Settings → Privacy &amp; Security: <b>Screen Recording</b> (to see the
            table), <b>Accessibility</b> (to click and type) and <b>Automation → System Events</b> (to type amounts). macOS asks for each when
            you pick the table window; after turning Screen Recording on, quit and reopen the app. macOS 15 and later also re-asks about screen
            recording about once a month.
          </p>
          <p className="text-xs text-white/70 mt-2">
            After an update a switch can still show ON but no longer work. If that happens, press Repair: it clears Krypt Poker+'s entries
            and restarts the app so macOS asks again.
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            <GhostButton onClick={() => void window.krypt.vision.macPane('screen')}>Screen Recording</GhostButton>
            <GhostButton onClick={() => void window.krypt.vision.macPane('accessibility')}>Accessibility</GhostButton>
            <GhostButton onClick={() => void window.krypt.vision.macPane('automation')}>Automation</GhostButton>
            <GhostButton onClick={() => void window.krypt.vision.macRepair()}>Repair permissions</GhostButton>
          </div>
        </Card>
      )}
      {status?.helperError && (
        <Card className="mb-6 border-amber-400/30">
          <p className="text-sm text-amber-300">Screen helper: {status.helperError}</p>
        </Card>
      )}

      <Section title="1 · Site and window">
        <Card>
          <div className="flex flex-wrap items-center gap-3">
            <Select
              value={profile?.id ?? ''}
              onChange={(id) => {
                setProfile(profiles.find((p) => p.id === id) ?? null);
                setShot(null);
                setRead(null);
              }}
              options={profiles.length ? profiles.map((p) => ({ value: p.id, label: p.name })) : [{ value: '', label: 'No sites yet' }]}
              className="min-w-[180px]"
            />
            <GhostButton onClick={create}>
              <Plus size={14} /> New site
            </GhostButton>
            {profile && (
              <GhostButton destructive onClick={() => void remove()} disabled={busy !== null}>
                <Trash2 size={14} /> Delete
              </GhostButton>
            )}
          </div>

          {profile && (
            <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
              <label className="text-xs text-krypt-muted">
                Name
                <TextInput value={profile.name} onChange={(v) => edit({ ...profile, name: v })} className="w-full mt-1" />
              </label>
              <label className="text-xs text-krypt-muted">
                Window title contains (keep only the part that never changes)
                <TextInput value={profile.windowTitle} onChange={(v) => edit({ ...profile, windowTitle: v })} className="w-full mt-1" mono />
              </label>
              <div className="flex items-end gap-2 lg:col-span-2">
                <Select
                  value={hwnd}
                  onChange={setHwnd}
                  options={[{ value: '', label: windows.length ? 'Find by title…' : 'Refresh to list windows' }, ...windows.map((w) => ({ value: w.hwnd, label: `${w.title.slice(0, 70)} (${w.w}×${w.h})` }))]}
                  className="flex-1 min-w-0"
                />
                <GhostButton onClick={() => void loadWindows()}>
                  <RefreshCw size={14} /> Windows
                </GhostButton>
                <PrimaryButton onClick={() => void lookAt()} disabled={busy !== null || !status?.supported}>
                  <ScanEye size={14} /> Look at it
                </PrimaryButton>
              </div>
            </div>
          )}
        </Card>
      </Section>

      {profile && (
        <VisionQuickSetup
          profile={profile}
          targeted={!!status?.targeted}
          watching={live}
          onWatch={setLive}
          onDetected={(p) => {
            setProfile(p);
            void loadProfiles();
            void window.krypt.vision.shot().then((s) => s.ok && s.data && setShot(s.data));
          }}
          onTaught={() => void doRead()}
        />
      )}

      {profile && (
        <Section title="3 · Play through it">
          <Card>
            <div className="flex flex-wrap items-end gap-3 mb-4 text-xs text-krypt-muted">
              <label>
                Small blind
                <NumberInput
                  value={profile.stake?.smallBlind ?? 0}
                  onChange={(v) => edit({ ...profile, stake: { smallBlind: v, bigBlind: profile.stake?.bigBlind ?? 0 } })}
                  min={0}
                  step={0.01}
                  className="w-28 mt-1"
                />
              </label>
              <label>
                Big blind
                <NumberInput
                  value={profile.stake?.bigBlind ?? 0}
                  onChange={(v) => edit({ ...profile, stake: { smallBlind: profile.stake?.smallBlind ?? 0, bigBlind: v } })}
                  min={0}
                  step={0.01}
                  className="w-28 mt-1"
                />
              </label>
              <span className="pb-2">Stakes — only needed when the window title doesn’t show them.</span>
            </div>
            {!profile.seats.some((s) => s.stack) && profile.buttons.length === 0 ? (
              <p className="text-sm text-krypt-muted mb-3">Press “Detect layout” above first — this checks what it found.</p>
            ) : checklist.problems.length > 0 ? (
              <ul className="text-sm text-amber-300 space-y-1 mb-3">
                {checklist.problems.map((p) => (
                  <li key={p}>• {p}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-emerald-300 mb-3">The profile is complete. Check that a few reads come back clean before playing.</p>
            )}
            {checklist.hints.map((h) => (
              <p key={h} className="text-xs text-krypt-muted mb-1">{h}</p>
            ))}
            {/* Not behind "Adjust by hand": without a turn marker this is the
                only thing standing between "a button is readable" and a click,
                and Detect does not draw the marker. */}
            {!profile.turn && (
              <div className="mt-3">
                <Switch
                  checked={!!profile.barOnlyOnTurn}
                  onChange={(v) => edit({ ...profile, barOnlyOnTurn: v, barOnlyOnTurnLearned: false, turnLearning: 'off' })}
                  label="On this site the action buttons only appear when it is my turn"
                  description={
                    profile.barOnlyOnTurnLearned
                      ? 'Learned by watching: the buttons came and went with your turns. Untick it if the site shows tick-boxes such as “Check/Fold” or “Call any” while others act.'
                      : 'The app turns this on by itself once it has seen the buttons appear and disappear on two of your turns. Leave it off if the site shows tick-boxes such as “Check/Fold” or “Call any” in the same place while others are acting — then draw the “your turn” marker under “Adjust by hand” instead.'
                  }
                />
              </div>
            )}
            <div className="mt-4 flex items-center gap-4">
              <Switch
                checked={!!status?.active}
                onChange={(v) => void togglePlay(v)}
                label="Play through this window (the autopilot, the advisor and AI access use it instead of the browser)"
              />
            </div>
            <p className="text-xs text-krypt-muted mt-3">
              Clicks are real mouse input at the boxes, so keep the table window visible and uncovered while playing. Start on play money.
            </p>
          </Card>
        </Section>
      )}

      {profile && (
        <div className="mb-6">
          <Switch checked={byHand} onChange={showByHand} label="Adjust by hand — draw boxes over a screenshot and teach what reads “?” (only needed when Detect gets a site wrong)" />
        </div>
      )}

      {profile && byHand && (
        <Section
          title="Draw the boxes"
          description="Pick a slot on the right, then drag a box over it on the screenshot. Boxes are tight around the text or card — a loose box catches extra shapes."
          actions={
            shot && (
              <GhostButton onClick={() => void retake()} disabled={busy !== null}>
                <Camera size={14} /> New screenshot
              </GhostButton>
            )
          }
        >
          <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-4">
            <Card padded={false} className="overflow-hidden">
              {shot ? (
                <div
                  ref={imgRef}
                  className="relative select-none cursor-crosshair"
                  onMouseDown={onDown}
                  onMouseMove={onMove}
                  onMouseUp={onUp}
                  onMouseLeave={() => setDrag(null)}
                >
                  <img src={shot.png} alt="table" className="block w-full h-auto pointer-events-none" draggable={false} />
                  {slots.map((s) => {
                    const r = getRect(profile, s.key);
                    if (!r) return null;
                    const v = viewOf(s.key);
                    const bad = v && (v.unknown > 0 || ((v.kind === 'card' || v.kind === 'flag') && v.value === null && !v.blank));
                    return (
                      <div
                        key={s.key}
                        title={`${s.label}${v ? ` → ${v.value ?? '?'}` : ''}`}
                        onMouseDown={(e) => {
                          if (e.altKey) {
                            e.stopPropagation();
                            setSlot(s.key);
                          }
                        }}
                        className={cls(
                          'absolute border pointer-events-none',
                          KIND_TONE[kindOf(s.key)],
                          s.key === slot && 'ring-2 ring-white',
                          bad && 'border-rose-500 bg-rose-500/20',
                        )}
                        style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
                      >
                        <span className="absolute -top-4 left-0 text-[9px] font-mono text-white bg-black/70 px-1 rounded whitespace-nowrap">
                          {s.key}
                          {v && v.value !== null && v.value !== '' ? ` = ${v.value}` : ''}
                        </span>
                      </div>
                    );
                  })}
                  {drag && (
                    <div
                      className="absolute border-2 border-dashed border-white pointer-events-none"
                      style={{
                        left: `${Math.min(drag.x0, drag.x1) * 100}%`,
                        top: `${Math.min(drag.y0, drag.y1) * 100}%`,
                        width: `${Math.abs(drag.x1 - drag.x0) * 100}%`,
                        height: `${Math.abs(drag.y1 - drag.y0) * 100}%`,
                      }}
                    />
                  )}
                </div>
              ) : (
                <div className="p-10 text-center text-sm text-krypt-muted">Pick the table window above and press “Look at it”.</div>
              )}
            </Card>

            <div className="space-y-4">
              <Card>
                <p className="text-xs text-krypt-muted mb-1">Drawing</p>
                <p className="text-sm font-semibold text-white">{current?.label ?? '—'}</p>
                <p className="text-xs text-krypt-muted mt-1">{current?.hint}</p>
                {current && getRect(profile, slot) && (
                  <GhostButton className="mt-3" destructive onClick={() => edit(setRect(profile, slot, undefined))}>
                    <Trash2 size={13} /> Remove this box
                  </GhostButton>
                )}
              </Card>

              <Card className="max-h-[420px] overflow-auto">
                {groups.map((g) => (
                  <div key={g} className="mb-3">
                    <p className="text-[10px] uppercase tracking-wider text-krypt-muted mb-1">{g}</p>
                    <div className="flex flex-wrap gap-1">
                      {slots
                        .filter((s) => s.group === g)
                        .map((s) => (
                          <button
                            key={s.key}
                            onClick={() => setSlot(s.key)}
                            className={cls(
                              'rounded-md border px-2 py-1 text-[11px] transition',
                              s.key === slot ? 'border-white text-white bg-white/10' : 'border-white/10 text-krypt-muted hover:text-white',
                              getRect(profile, s.key) && s.key !== slot && 'text-emerald-300 border-emerald-400/30',
                            )}
                          >
                            {s.label.replace(/^Seat \d+ /, '')}
                          </button>
                        ))}
                    </div>
                  </div>
                ))}
                <div className="flex gap-2 mt-2">
                  <TextInput value={newButton} onChange={setNewButton} placeholder="button name (left, call…)" className="flex-1" onEnter={addButton} />
                  <GhostButton onClick={addButton}>
                    <Plus size={13} />
                  </GhostButton>
                </div>
              </Card>

              <Card>
                <div className="grid grid-cols-2 gap-3 text-xs text-krypt-muted">
                  <label>
                    Seats
                    <NumberInput value={profile.seats.length} onChange={(v) => setSeats(Math.max(2, Math.min(10, Math.round(v))))} min={2} max={10} step={1} className="w-full mt-1" />
                  </label>
                  <label>
                    You sit in
                    <Select
                      value={String(profile.heroSeat)}
                      onChange={(v) => edit({ ...profile, heroSeat: Number(v) })}
                      options={profile.seats.map((_, i) => ({ value: String(i), label: `Seat ${i + 1}` }))}
                      className="w-full mt-1"
                    />
                  </label>
                  <label>
                    Small blind
                    <NumberInput
                      value={profile.stake?.smallBlind ?? 0}
                      onChange={(v) => edit({ ...profile, stake: { smallBlind: v, bigBlind: profile.stake?.bigBlind ?? 0 } })}
                      min={0}
                      step={0.01}
                      className="w-full mt-1"
                    />
                  </label>
                  <label>
                    Big blind
                    <NumberInput
                      value={profile.stake?.bigBlind ?? 0}
                      onChange={(v) => edit({ ...profile, stake: { smallBlind: profile.stake?.smallBlind ?? 0, bigBlind: v } })}
                      min={0}
                      step={0.01}
                      className="w-full mt-1"
                    />
                  </label>
                  <label>
                    Text colour
                    <Select
                      value={profile.polarity ?? 'auto'}
                      onChange={(v) => edit({ ...profile, polarity: v })}
                      options={[
                        { value: 'auto', label: 'Auto' },
                        { value: 'light', label: 'Light on dark' },
                        { value: 'dark', label: 'Dark on light' },
                      ]}
                      className="w-full mt-1"
                    />
                  </label>
                </div>
                <div className="mt-3 space-y-2">
                  <Switch checked={profile.potIncludesBets !== false} onChange={(v) => edit({ ...profile, potIncludesBets: v })} label="Pot already includes the bets in front" />
                  <Switch checked={!!profile.amountsInBB} onChange={(v) => edit({ ...profile, amountsInBB: v })} label="Site shows amounts in big blinds" />
                  <Switch
                    checked={!!profile.amountIsAdded}
                    onChange={(v) => edit({ ...profile, amountIsAdded: v })}
                    label="Amount box takes the chips to add, not the total to raise to"
                  />
                </div>
              </Card>
            </div>
          </div>
        </Section>
      )}

      {profile && shot && byHand && (
        <Section
          title="Read and teach"
          description='Every "?" is a character, card or marker nobody has taught yet. Type what the box shows and press Teach — each one is learned once for the whole site. Use _ for an icon you cannot type.'
          actions={
            <div className="flex items-center gap-2">
              <Switch checked={live} onChange={setLive} label="Live" />
              <PrimaryButton onClick={() => void run('read', doRead)} disabled={busy !== null}>
                <ScanEye size={14} /> Read now
              </PrimaryButton>
            </div>
          }
        >
          {read && (
            <Card className="mb-4">
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <span className="text-krypt-muted">
                  read in <span className="text-white font-mono">{read.ms.total}ms</span> (capture {read.ms.capture}, recognise {read.ms.recognise})
                </span>
                <span className="text-krypt-muted">
                  pot <span className="text-white font-mono">{read.raw.pot ?? '?'}</span>
                </span>
                <span className="text-krypt-muted">
                  board <span className="text-white font-mono">{read.raw.board.map((c) => c.replace(/^=/, '')).join(' ') || '—'}</span>
                </span>
                <span className="text-krypt-muted">
                  you <span className="text-white font-mono">{read.raw.seats[read.raw.heroIndex]?.cards.map((c) => c.replace(/^=/, '')).join(' ') || '—'}</span>
                </span>
                <span className="text-krypt-muted">
                  your turn <span className="text-white font-mono">{read.notes.turn === null ? 'no marker' : read.notes.turn ? 'yes' : 'no'}</span>
                </span>
                <span className="text-krypt-muted">
                  buttons <span className="text-white font-mono">{[...read.raw.buttons, ...read.raw.presets].map((b) => b.label).join(' · ') || '—'}</span>
                </span>
                <span className="text-krypt-muted">
                  dealer <span className="text-white font-mono">{(() => { const d = read.raw.seats.findIndex((s) => s.dealer); return d >= 0 ? `seat ${d + 1}` : '?'; })()}</span>
                </span>
              </div>
              {read.warnings.map((w) => (
                <p key={w} className="text-xs text-amber-300 mt-2">{w}</p>
              ))}
            </Card>
          )}

          {read && (
            <Card padded={false}>
              <table className="w-full text-sm">
                <tbody>
                  {read.regions
                    .filter((r) => r.kind !== 'input')
                    .map((r) => {
                      const img = read.images?.[r.id];
                      const unread = r.unknown > 0 || ((r.kind === 'card' || r.kind === 'flag') && r.value === null && !r.blank);
                      return (
                        <tr key={r.id} className={cls('border-b border-white/5', unread && 'bg-rose-500/5')}>
                          <td className="px-4 py-2 text-xs font-mono text-krypt-muted whitespace-nowrap">{r.id}</td>
                          <td className="px-2 py-2">{img && <img src={img} alt="" className="max-h-10 max-w-[180px] rounded border border-white/10" style={{ imageRendering: 'pixelated' }} />}</td>
                          <td className="px-2 py-2 font-mono text-white">
                            {r.value === null ? (
                              <span className="text-rose-300">{r.blank ? '(blank)' : `? ${r.nearest ? `(looks like ${r.nearest})` : ''}`}</span>
                            ) : r.value === '' ? (
                              <span className="text-krypt-muted">(blank)</span>
                            ) : (
                              r.value
                            )}
                          </td>
                          <td className="px-4 py-2">
                            <div className="flex items-center gap-1 justify-end">
                              {r.kind === 'flag' && (
                                <>
                                  <GhostButton onClick={() => void teach(r.id, 'on')}>on</GhostButton>
                                  <GhostButton onClick={() => void teach(r.id, 'off')}>off</GhostButton>
                                </>
                              )}
                              {r.kind === 'card' && (
                                <>
                                  <GhostButton onClick={() => void teach(r.id, 'none')}>empty</GhostButton>
                                  <GhostButton onClick={() => void teach(r.id, 'back')}>back</GhostButton>
                                </>
                              )}
                              {r.kind !== 'flag' && (
                                <>
                                  <TextInput
                                    value={answers[r.id] ?? ''}
                                    onChange={(v) => setAnswers((a) => ({ ...a, [r.id]: v }))}
                                    onEnter={() => void teach(r.id, answers[r.id] ?? '')}
                                    placeholder={r.kind === 'card' ? 'Ah, Td…' : 'what it says'}
                                    className="w-36"
                                    mono
                                  />
                                  <GhostButton onClick={() => void teach(r.id, answers[r.id] ?? '')}>Teach</GhostButton>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </Card>
          )}
        </Section>
      )}

      <Section title="Not working on this site?" description="Send what the reader saw, so the site can be fixed.">
        <ReportProblem />
      </Section>
    </Page>
  );
}
