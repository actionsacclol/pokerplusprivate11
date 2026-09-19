/**
 * The strategy panel: the numbers the engine plays by, as sliders and profiles.
 *
 * These four were constants in `decision.ts` — three ternaries on the risk
 * style, reachable only by editing the source and rebuilding. Worse, one of
 * them ("aggressive") moved the value gate and the bet margin but did nothing
 * whatever to whether hero continues against a bet, which is the half most
 * people mean by aggressive. Hence the fourth slider, which did not exist as a
 * concept before: how hard to narrow a villain's range when they bet.
 *
 * Built-ins are read-only on purpose. They are defined in code so that a later
 * change to what "Balanced" means reaches every install, rather than freezing
 * whatever it meant on the day somebody first opened this page. Copy one to get
 * something you can edit.
 *
 * Every slider says what it does to the play in plain words, because a number
 * between 0.45 and 0.85 with no units is not a setting anybody can reason
 * about.
 */

import { useCallback, useEffect, useState } from 'react';
import { Copy, Check, Trash2, Eye, RotateCcw, Sparkles } from 'lucide-react';
import { BUILT_IN_PROFILES, PROFILE_LIMITS, type StrategyProfile } from '@shared/types';
import { DEFAULT_ISO_BASE } from '@shared/poker/decision';
import { needsOpponentReads, profileNotes, RECOMMENDED_PROFILE_ID } from '@shared/poker/profiles';
import { Card, GhostButton, Section, TextInput } from './common';
import { useAppState } from '../state/AppStateProvider';
import { useToast } from '../state/ToastProvider';
import { cls } from '../utils/format';

/**
 * What each dial does, labelled at the ENDS OF THE SLIDER rather than by the
 * direction of the underlying number.
 *
 * The first version carried an `invert` flag because some of these read
 * backwards — a higher `preflopGate` plays FEWER hands. Applying that flag by
 * hand got two of the four labels the wrong way round, so the panel told you
 * that sliding right bet thinner when it did the opposite. There is no flag
 * now: `atMin` is what you get at the left end and `atMax` at the right, which
 * is the only thing the reader can see and so the only thing worth naming.
 */
const KNOBS = [
  {
    key: 'openShift' as const,
    label: 'Preflop range',
    limits: PROFILE_LIMITS.openShift,
    atMin: 'Wider — opens like a seat nearer the button',
    atMax: 'Tighter — opens like a seat further from it',
    describe: (v: number) =>
      v === 0
        ? 'opens the standard range for each seat'
        : v < 0
          ? `opens as if ${Math.abs(v)} seat${Math.abs(v) === 1 ? '' : 's'} later — wider`
          : `opens as if ${v} seat${v === 1 ? '' : 's'} earlier — tighter`,
  },
  {
    key: 'valueGate' as const,
    label: 'Value bet threshold',
    limits: PROFILE_LIMITS.valueGate,
    atMin: 'Bets thinner, more often',
    atMax: 'Only bets strong hands',
    describe: (v: number) => `needs ${(v * 100).toFixed(0)}% equity to bet or raise for value`,
  },
  {
    key: 'betMargin' as const,
    label: 'Bet margin',
    limits: PROFILE_LIMITS.betMargin,
    atMin: 'Takes any edge',
    atMax: 'Needs a clear edge before betting',
    describe: (v: number) => `a bet must beat checking by ${(v * 100).toFixed(1)}% of the pot`,
  },
  {
    key: 'isoBase' as const,
    absent: DEFAULT_ISO_BASE,
    label: 'Isolation raise size',
    limits: PROFILE_LIMITS.isoBase,
    atMin: 'Small — more limpers come along',
    atMax: 'Large — more limpers fold, but the pot is bigger when they do not',
    describe: (v: number) =>
      `raises limpers to ${v}bb plus one per limper` +
      (v <= 2.5 ? ' — the measured default' : ` — about ${Math.round(100 * (1 / (1 + Math.exp(-(3.4206 - 0.5633 * (v + 1))))))}% of limpers call one limper deep`),
  },
  {
    key: 'blindDefence' as const,
    absent: 0,
    label: 'Blind defence',
    limits: PROFILE_LIMITS.blindDefence,
    atMin: 'The historical range — the same defence at every table size',
    atMax: 'Much wider, and wider again short-handed',
    describe: (v: number) =>
      v <= 0
        ? 'defends the blinds with one fixed range, whatever the table'
        : `defends ${v} step${v === 1 ? '' : 's'} wider, plus one more step at four seats or fewer`,
  },
  {
    key: 'raiseSizeSense' as const,
    absent: 0,
    label: 'Raise-size sense',
    limits: PROFILE_LIMITS.raiseSizeSense,
    atMin: 'Ignores the size — a 5bb open is met like a 2.5bb one',
    atMax: 'Flats far less against a big open',
    describe: (v: number) =>
      v <= 0
        ? 'the flatting range is the same against any open size'
        : `against a 5bb open the flatting range shrinks to ${Math.max(0, Math.round((1 - v) * 100))}% of its width`,
  },
  {
    key: 'slowplay' as const,
    absent: 0,
    label: 'Slowplay',
    limits: PROFILE_LIMITS.slowplay,
    atMin: 'Never — every strong hand bets',
    atMax: 'Often checks a monster back',
    describe: (v: number) =>
      v <= 0
        ? 'always bets a hand worth betting'
        : `checks back ${(v * 100).toFixed(0)}% of monsters heads-up on a board that cannot run them down`,
  },
  {
    key: 'trapAwareness' as const,
    absent: 0,
    label: 'Trap awareness',
    limits: PROFILE_LIMITS.trapAwareness,
    atMin: 'Only bluff-catchers are asked what they beat',
    atMax: 'Every strong hand is asked what it beats',
    describe: (v: number) =>
      v <= 0
        ? 'strong hands continue on price alone'
        : `folds two-pair-and-better that beats under ${(v * 45).toFixed(0)}% of the value half of a big line`,
  },
  {
    key: 'exploit' as const,
    absent: 0,
    label: 'Play the player',
    limits: PROFILE_LIMITS.exploit,
    atMin: 'Everyone is the average opponent',
    atMax: 'Bluff the folders, not the callers',
    describe: (v: number) =>
      v <= 0
        ? 'plays the same way against everybody'
        : `moves fold equity up to ${(v * 20).toFixed(0)} points toward their measured fold-to-c-bet, heads-up — needs "Use opponent reads" on`,
  },
  {
    key: 'fieldSense' as const,
    absent: 0,
    label: 'Field sense',
    limits: PROFILE_LIMITS.fieldSense,
    atMin: 'Opens the same range whoever is behind',
    atMax: 'Opens up to two seats tighter into a loose field',
    describe: (v: number) =>
      v <= 0
        ? 'the open range ignores who is still to act — the measured default'
        : `into a field measured over 38% VPIP opens ${Math.round(v)} seat${Math.round(v) === 1 ? '' : 's'} tighter, over 50% ${Math.round(2 * v)} — needs "Use opponent reads" on; measured a wash in the simulator, so try it in the field`,
  },
  {
    key: 'villainTightness' as const,
    label: 'Trust in their bets',
    limits: PROFILE_LIMITS.villainTightness,
    atMin: 'Sceptical — they bet a wide range, so call more',
    atMax: 'Literal — a bet means a hand, so fold more',
    describe: (v: number) =>
      v >= 0.95
        ? 'assumes a bettor holds the top of their range'
        : `widens the range it puts a bettor on by ${(((1 - v) / v) * 100).toFixed(0)}%`,
  },
];

function Slider({
  value,
  limits,
  onChange,
  disabled,
}: {
  value: number;
  limits: { min: number; max: number; step: number };
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <input
      type="range"
      min={limits.min}
      max={limits.max}
      step={limits.step}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
      className={cls('w-full accent-krypt-purple', disabled && 'opacity-40 cursor-not-allowed')}
    />
  );
}

export function StrategyPanel() {
  const toast = useToast();
  // Through the shared settings, deliberately. Activating used to go down its
  // own IPC channel, which updated the store but left the renderer's copy of
  // the settings untouched — so the header still showed whatever profile it had
  // been told about last, while the engine played this one. One writer, one
  // refresh, and the two controls cannot disagree.
  const { settings, saveSettings } = useAppState();
  const [profiles, setProfiles] = useState<StrategyProfile[]>(BUILT_IN_PROFILES);

  const [draft, setDraft] = useState<StrategyProfile | null>(null);

  const load = useCallback(async () => {
    const res = await window.krypt.profiles.profiles();
    if (res.ok && res.data) {
      setProfiles(res.data.profiles);
      setDraft((d) => d ?? res.data!.profiles.find((p) => p.id === res.data!.activeId) ?? null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeId = settings.activeProfileId;
  const selected = draft ?? profiles.find((p) => p.id === activeId) ?? profiles[0];
  const isBuiltIn = Boolean(selected?.builtIn);
  const recommended = BUILT_IN_PROFILES.find((p) => p.id === RECOMMENDED_PROFILE_ID);
  const dirty =
    selected && !isBuiltIn && JSON.stringify(selected) !== JSON.stringify(profiles.find((p) => p.id === selected.id));

  const pick = (p: StrategyProfile): void => setDraft(p);

  const activate = async (id: string, extra: { useOpponentReads?: boolean } = {}): Promise<void> => {
    // `style` rides along because it is still the fallback when no profile
    // matches; leaving it stale would desync the fallback instead of the UI.
    const style = id === 'tight' ? 'conservative' : id === 'aggressive' ? 'aggressive' : 'balanced';
    // The recommended path also switches reads on: from 2.6.0 the open range
    // tightens into a field measured loose, and that needs the book open.
    await saveSettings({ activeProfileId: id, style, ...extra });
    toast.success('Profile is live.');
  };

  const save = async (): Promise<void> => {
    if (!selected || isBuiltIn) return;
    const res = await window.krypt.profiles.save(selected);
    if (res.ok && res.data) {
      setProfiles(res.data);
      // Re-read from what the store actually kept: the clamps live there, so a
      // value pulled back to the edge should show as the edge, not as typed.
      setDraft(res.data.find((p) => p.id === selected.id) ?? null);
      toast.success(res.message);
    } else toast.error(res.message);
  };

  const copy = async (): Promise<void> => {
    if (!selected) return;
    const copyOf: StrategyProfile = {
      ...selected,
      id: `p${Date.now().toString(36)}`,
      name: `${selected.name} copy`,
      builtIn: undefined,
    };
    const res = await window.krypt.profiles.save(copyOf);
    if (res.ok && res.data) {
      setProfiles(res.data);
      setDraft(res.data.find((p) => p.id === copyOf.id) ?? null);
      toast.success('Copied — this one is yours to edit.');
    } else toast.error(res.message);
  };

  /**
   * Put a hand-tuned profile back on the recommended numbers, keeping its name.
   *
   * The 2026-09-18 round found nineteen sessions across two users and not one
   * on default tuning — twenty-odd strategy hashes in a week, several carrying
   * knobs already measured as losing. Copying a built-in is easy; finding the
   * way back from a drifted copy was not possible at all without deleting it
   * and starting again, which also loses the name.
   *
   * Every knob is written explicitly, including the optional ones. Spreading
   * the built-in over the draft would leave a knob the built-in omits sitting
   * at whatever the user last dragged it to, which is exactly the state this
   * button exists to clear.
   */
  const resetToRecommended = (): void => {
    if (!selected || isBuiltIn) return;
    const rec = recommended;
    if (!rec) return;
    setDraft({
      ...selected,
      openShift: rec.openShift,
      valueGate: rec.valueGate,
      betMargin: rec.betMargin,
      villainTightness: rec.villainTightness,
      isoBase: rec.isoBase ?? DEFAULT_ISO_BASE,
      blindDefence: rec.blindDefence ?? 0,
      raiseSizeSense: rec.raiseSizeSense ?? 0,
      slowplay: rec.slowplay ?? 0,
      trapAwareness: rec.trapAwareness ?? 0,
      exploit: rec.exploit ?? 0,
      fieldSense: rec.fieldSense ?? 0,
    });
    toast.success(`Knobs set to ${rec.name}. Nothing reaches the engine until you save.`);
  };

  const applyFix = (fix: Partial<StrategyProfile>): void => {
    if (!selected || isBuiltIn) return;
    setDraft({ ...selected, ...fix });
  };

  const remove = async (): Promise<void> => {
    if (!selected || isBuiltIn) return;
    const res = await window.krypt.profiles.remove(selected.id);
    if (res.ok && res.data) {
      setProfiles(res.data);
      setDraft(null);
      await load();
      toast.success(res.message);
    } else toast.error(res.message);
  };

  if (!selected) return null;

  return (
    <Section
      title="Strategy profiles"
      description="The numbers the engine plays by. The live profile applies to the advisor and the autopilot alike."
    >
      <div className="grid gap-3">
        <Card className="flex flex-wrap items-center gap-2">
          {profiles.map((p) => (
            <button
              key={p.id}
              onClick={() => pick(p)}
              className={cls(
                'rounded-lg border px-3 py-1.5 text-xs transition',
                selected.id === p.id
                  ? 'border-krypt-purple/50 bg-krypt-purple/15 text-white'
                  : 'border-white/10 bg-white/[0.03] text-krypt-muted hover:text-white',
              )}
            >
              {p.name}
              {needsOpponentReads(p) && !settings.useOpponentReads && (
                <span className="ml-1.5 text-amber-300" title="Needs opponent reads, which are off">
                  ⚠
                </span>
              )}
              {activeId === p.id && <span className="ml-1.5 text-emerald-300">● live</span>}
            </button>
          ))}
        </Card>

        {/*
          Reads off is the right default — the record-only rule every measured
          session depends on — so this warns rather than flipping it. What it
          will not do is let the picker go on saying "Predator" while the engine
          plays plain Balanced, which is what happened before: `exploitRead`
          returns null with reads off, so the dial is inert, not merely weaker.
        */}
        {needsOpponentReads(selected) && !settings.useOpponentReads && (
          <Card className="flex flex-wrap items-center justify-between gap-3 border-amber-400/30 bg-amber-400/[0.07]">
            <div className="text-xs text-amber-100/90">
              <span className="font-semibold">{selected.name} is not playing as itself.</span>{' '}
              Its &ldquo;Play the player&rdquo; dial reads each villain&rsquo;s measured fold-to-c-bet, and
              &ldquo;Use opponent reads&rdquo; is off — so that dial does nothing at all and you are getting
              the rest of the profile only.
            </div>
            <GhostButton onClick={() => void saveSettings({ useOpponentReads: true })}>
              <Eye className="h-4 w-4" />
              Turn reads on
            </GhostButton>
          </Card>
        )}

        {/*
          What the measurements say about the profile in front of you.
          `profileNotes` owns the judgements so the panel and anything else
          that draws a profile cannot disagree about them; the reads-off case
          is already covered by the card above, so it is filtered out here
          rather than said twice.
        */}
        {profileNotes(selected, settings)
          .filter((n) => n.kind !== 'reads-off')
          .map((note) => (
            <Card
              key={note.kind}
              className={cls(
                'flex flex-wrap items-center justify-between gap-3',
                note.level === 'warn'
                  ? 'border-amber-400/30 bg-amber-400/[0.07]'
                  : 'border-white/10 bg-white/[0.03]',
              )}
            >
              <div className={cls('text-xs', note.level === 'warn' ? 'text-amber-100/90' : 'text-krypt-muted')}>
                {note.text}
              </div>
              {note.fix && !isBuiltIn && (
                <GhostButton onClick={() => applyFix(note.fix!)}>{note.fixLabel ?? 'Fix it'}</GhostButton>
              )}
            </Card>
          ))}

        {/*
          The way back, for the two ways of getting lost: running a hand-tuned
          profile with no route to a known-good setting (Reset, in the toolbar
          below), and never having picked one at all. Stated with the number
          attached, because "recommended" with nothing behind it is how the
          field ended up on twenty-odd strategy hashes in a week.
        */}
        {activeId !== RECOMMENDED_PROFILE_ID && (
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-krypt-muted">
              <span className="text-white/90">{recommended?.name ?? 'Aggressive'} is the recommended profile.</span> It
              measured +7.5 ±4.1 bb/100 over Balanced across 40,000 duplicate deals — the only built-in that beat it.
              That ranks strategies against recorded opponent frequencies; it is not a promised winrate.
              {!isBuiltIn && ' To keep your own profile but put its dials back there, use Reset.'}
            </div>
            <GhostButton onClick={() => void activate(RECOMMENDED_PROFILE_ID, { useOpponentReads: true })}>
              <Sparkles className="h-4 w-4" />
              Use it
            </GhostButton>
          </Card>
        )}

        <Card className="grid gap-5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            {isBuiltIn ? (
              <div className="text-sm text-white/90">
                {selected.name}
                <span className="ml-2 text-xs text-krypt-muted">built in — copy it to make changes</span>
              </div>
            ) : (
              <div className="flex-1 min-w-[220px]">
                <TextInput
                  value={selected.name}
                  onChange={(name) => setDraft({ ...selected, name })}
                  placeholder="Profile name"
                />
              </div>
            )}
            <div className="flex items-center gap-2">
              <GhostButton onClick={() => void copy()}>
                <Copy className="h-4 w-4" />
                Copy
              </GhostButton>
              {!isBuiltIn && (
                <>
                  <GhostButton onClick={resetToRecommended}>
                    <RotateCcw className="h-4 w-4" />
                    Reset
                  </GhostButton>
                  <GhostButton onClick={() => void save()} disabled={!dirty}>
                    Save
                  </GhostButton>
                  <GhostButton destructive onClick={() => void remove()}>
                    <Trash2 className="h-4 w-4" />
                  </GhostButton>
                </>
              )}
              {activeId !== selected.id && (
                <GhostButton onClick={() => void activate(selected.id)}>
                  <Check className="h-4 w-4" />
                  Make live
                </GhostButton>
              )}
            </div>
          </div>

          {KNOBS.map((k) => {
            // Every knob added after the first release is optional on the saved
            // profile, and each has its own meaning for "absent": `isoBase`
            // falls back to the historical size, the behavioural knobs to off.
            // A single shared fallback got this wrong the moment there was more
            // than one optional knob — it would have drawn a brand-new profile
            // as slowplaying 250% of the time.
            const v: number = selected[k.key] ?? ('absent' in k ? (k.absent as number) : 0);
            return (
              <div key={k.key}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-white/90">{k.label}</span>
                  <span className="text-[11px] font-mono text-krypt-muted">
                    {k.limits.step >= 1 ? (v > 0 ? `+${v}` : String(v)) : v.toFixed(3)}
                  </span>
                </div>
                <div className="mt-1.5">
                  <Slider
                    value={v}
                    limits={k.limits}
                    disabled={isBuiltIn}
                    onChange={(next) => setDraft({ ...selected, [k.key]: next })}
                  />
                </div>
                <div className="mt-1 flex justify-between gap-4 text-[10px] text-krypt-muted/70">
                  <span>{k.atMin}</span>
                  <span>{k.atMax}</span>
                </div>
                <div className="mt-1 text-xs text-krypt-muted">{k.describe(v)}</div>
              </div>
            );
          })}

          {dirty && (
            <div className="text-xs text-amber-300/90">
              Unsaved changes — nothing reaches the engine until you save.
            </div>
          )}
        </Card>
      </div>
    </Section>
  );
}
