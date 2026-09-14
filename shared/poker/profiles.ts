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
  };
}
