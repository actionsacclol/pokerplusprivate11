/**
 * Turning the saved settings into the numbers the engine actually reads.
 *
 * One function, in shared/ rather than electron/, because both the main process
 * (building spots for the advisor and the autopilot) and the renderer (showing
 * the panel, and previewing what a change would do) need the same answer. Two
 * implementations of "which profile is live" is how a panel ends up displaying
 * one strategy while the bot plays another.
 */

import { BUILT_IN_PROFILES, type AppSettings, type StrategyProfile } from '../types';
import { DEFAULT_ISO_BASE, tuningForStyle, type StrategyTuning } from './decision';

/** Built-ins first, then whatever the user has made. */
export function allProfiles(settings: AppSettings): StrategyProfile[] {
  return [...BUILT_IN_PROFILES, ...(settings.strategyProfiles ?? [])];
}

/**
 * The live profile, or null when the id matches nothing.
 *
 * Null rather than a silent fallback so the caller decides. `tuningFor` treats
 * it as "play to the risk style", which is what an install that predates
 * profiles — or one whose active profile was deleted — should do.
 */
export function activeProfile(settings: AppSettings): StrategyProfile | null {
  const id = settings.activeProfileId;
  return allProfiles(settings).find((p) => p.id === id) ?? null;
}

/**
 * What the engine plays with.
 *
 * Falls back to the style-derived defaults, so a missing or deleted profile
 * never leaves the bot playing something nobody chose.
 */
export function tuningFor(settings: AppSettings): StrategyTuning {
  const p = activeProfile(settings);
  if (!p) return tuningForStyle(settings.style);
  return tuningOfProfile(p);
}

/** One profile's knobs as the engine reads them, absent knobs at their historical defaults. */
export function tuningOfProfile(p: StrategyProfile): StrategyTuning {
  return {
    openShift: p.openShift,
    valueGate: p.valueGate,
    betMargin: p.betMargin,
    villainTightness: p.villainTightness,
    // Absent on every profile saved before the knob existed, and absent means
    // the historical size — so an old profile plays exactly as it always did.
    isoBase: p.isoBase ?? DEFAULT_ISO_BASE,
    // The behavioural knobs, same rule: absent is off, and off is exactly the
    // behaviour every profile had before they existed.
    blindDefence: p.blindDefence ?? 0,
    raiseSizeSense: p.raiseSizeSense ?? 0,
    slowplay: p.slowplay ?? 0,
    trapAwareness: p.trapAwareness ?? 0,
    exploit: p.exploit ?? 0,
    fieldSense: p.fieldSense ?? 0,
  };
}

/**
 * The tuning as it goes into `strategyHash`, with every knob that is at its
 * historical default left out.
 *
 * `strategyHash` is the fleet's cohort key: two sessions with different hashes
 * are two different bots and must never share a winrate. That cuts both ways,
 * and the second way is the one that bites. Adding four fields to
 * `StrategyTuning` changed the JSON for *every* profile, so Balanced — whose
 * play is byte-for-byte what it always was, pinned by a test that says so —
 * would have hashed differently and silently stopped pooling with every hand
 * the fleet has already sent. The 2026-09-13 release already spent one
 * fleet-wide cohort break on the watermark fix; spending another on a set of
 * knobs that are switched off is throwing away a baseline for nothing.
 *
 * So a knob at its default is not part of the strategy and is not hashed. A
 * profile that turns one on changes the hash exactly as it should, and every
 * profile that leaves them alone keeps the hash it had.
 */
export function hashableTuning(t: StrategyTuning): Record<string, number> {
  const out: Record<string, number> = {
    openShift: t.openShift,
    valueGate: t.valueGate,
    betMargin: t.betMargin,
    villainTightness: t.villainTightness,
    isoBase: t.isoBase,
  };
  if (t.blindDefence) out.blindDefence = t.blindDefence;
  if (t.raiseSizeSense) out.raiseSizeSense = t.raiseSizeSense;
  if (t.slowplay) out.slowplay = t.slowplay;
  if (t.trapAwareness) out.trapAwareness = t.trapAwareness;
  if (t.exploit) out.exploit = t.exploit;
  if (t.fieldSense) out.fieldSense = t.fieldSense;
  return out;
}

/**
 * Does this profile need per-villain reads to play the way its name says?
 *
 * Only `exploit` does. Every other knob is a constant the engine applies to
 * everybody, but `exploit` moves fold equity toward a villain's *measured*
 * fold-to-c-bet, and `exploitRead` returns null the moment
 * `useOpponentReads` is off — so the dial is not merely weaker without reads,
 * it is inert.
 */
export function needsOpponentReads(p: StrategyProfile): boolean {
  return (p.exploit ?? 0) > 0;
}

/**
 * The live profile, when it is one that cannot actually play as advertised.
 *
 * Reads are off by default and deliberately so — the record-only rule every
 * measured session depends on. That is the right default and this does not
 * change it. What it fixes is the silence: selecting Predator with reads off
 * produced a bot playing plain Balanced, with the profile picker still saying
 * Predator and nothing anywhere admitting the difference. That is the same
 * class of bug as the header once reading Balanced while the engine played
 * Aggressive, and it is fixed the same way — one shared predicate, used by
 * every surface that draws the profile, rather than each of them deciding for
 * itself.
 *
 * Null when there is nothing to warn about.
 */
export function profileNeedingReads(settings: AppSettings): StrategyProfile | null {
  if (settings.useOpponentReads) return null;
  const p = activeProfile(settings);
  return p && needsOpponentReads(p) ? p : null;
}

/**
 * The profile to put in front of somebody who has not chosen for themselves.
 *
 * Measured, not preferred. Paired against Balanced on the 1,020-profile pool,
 * 40,000 duplicate deals at seed 3, the five built-ins rank:
 *
 *   Aggressive  +7.5 +-4.1 bb/100 over Balanced   RESOLVED
 *   Wander      -2.2 +-5.8                        unresolved
 *   Tight       -6.9 +-5.7                        RESOLVED, worse
 *   Anchor      -7.8 +-6.6                        RESOLVED, worse
 *
 * The usual caveat from research/simulator.md applies with full force: the
 * villains are their recorded frequencies and nothing more, so this ranks
 * strategies against each other and promises nobody a winrate. What it is good
 * enough for is the question this constant answers — of the five things a user
 * can pick with one click, which one should be the click.
 *
 * `DEFAULT_SETTINGS.activeProfileId` is deliberately NOT changed to match.
 * Moving it would re-cohort every install that has never touched the panel and
 * cost the fleet its Balanced baseline, for a profile the field has never
 * tested. This is a recommendation the user accepts, not a default that moves
 * under them.
 */
export const RECOMMENDED_PROFILE_ID = 'aggressive';

/** One thing worth telling the user about the profile they are running. */
export interface ProfileNote {
  /** Stable id, so a surface that already says one of these can drop it. */
  kind: 'trap-awareness' | 'reads-off' | 'exploit-idle';
  /** `warn` is a measured problem; `info` is a suggestion they may ignore. */
  level: 'warn' | 'info';
  text: string;
  /** The knobs to write over this profile's, when the note can be acted on. */
  fix?: Partial<StrategyProfile>;
  fixLabel?: string;
}

/**
 * What is wrong with the settings somebody is actually running.
 *
 * Written because the 2026-09-18 round had two users across nineteen sessions
 * and not one of them on default tuning — twenty-odd distinct strategy hashes
 * in a week, several carrying knobs this project has already measured as
 * losing. `trapAwareness` was the worst of them: it is on in the field at 0.1
 * and at 1, and it measured -3.3 +-2.0 bb/100 over 40,000 paired deals, which
 * is resolved rather than borderline. Every built-in ships it at 0 for that
 * reason, and a hand-tuned profile is the one place that default can be
 * missed.
 *
 * Notes, not enforcement. The sliders stay where the user put them — this only
 * makes sure the measurement is on screen next to them.
 */
export function profileNotes(p: StrategyProfile, settings: AppSettings): ProfileNote[] {
  const notes: ProfileNote[] = [];
  if ((p.trapAwareness ?? 0) > 0) {
    notes.push({
      kind: 'trap-awareness',
      level: 'warn',
      text:
        `Trap awareness is at ${p.trapAwareness}. It measured −3.3 ±2.0 bb/100 over 40,000 paired deals — ` +
        'a resolved loss, not a close call — and there is no usable middle setting. Every built-in ships it off.',
      fix: { trapAwareness: 0 },
      fixLabel: 'Turn it off',
    });
  }
  if (needsOpponentReads(p) && !settings.useOpponentReads) {
    notes.push({
      kind: 'reads-off',
      level: 'warn',
      text:
        'The “Play the player” dial is on but opponent reads are off, so the dial is inert — ' +
        'you are getting the rest of the profile only.',
    });
  }
  if ((p.exploit ?? 0) === 0 && settings.useOpponentReads) {
    notes.push({
      kind: 'exploit-idle',
      level: 'info',
      text:
        'Reads are on but “Play the player” is off. It is the one read that measured positive ' +
        '(+1.3 and +1.4 bb/100 across two runs), and it is doing nothing at 0.',
    });
  }
  return notes;
}
