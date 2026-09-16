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
