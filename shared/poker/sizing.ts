/**
 * Turning a bet size into the button the client actually offers.
 *
 * The engine reasons in big blinds, because that is the only unit in which
 * "raise to 2.4" means the same thing at every stake. Clients do not offer a
 * text box in big blinds — they offer preset buttons, and the preset set
 * changes by street: multiples of the big blind before the flop, fractions of
 * the pot after it. "Raise 2.4bb" is a number you have to convert under a
 * 30-second clock; "click 2.5BB" is not.
 *
 * The preset list is passed in rather than hard-coded, so this stays true for
 * a client with a different set.
 */

import type { ActionKind, Street } from './decision';

export interface SizingPreset {
  /** Exactly as the button is labelled. */
  label: string;
  /** Multiple of the big blind (preflop presets). */
  bb?: number;
  /** Fraction of the pot (postflop presets). */
  potFraction?: number;
  /** The all-in / max button. */
  allIn?: boolean;
}

/** Stake's presets. Preflop is big-blind multiples, postflop pot fractions. */
export const STAKE_PREFLOP_PRESETS: SizingPreset[] = [
  { label: '2BB', bb: 2 },
  { label: '2.5BB', bb: 2.5 },
  { label: '3BB', bb: 3 },
  { label: 'Max', allIn: true },
];

export const STAKE_POSTFLOP_PRESETS: SizingPreset[] = [
  { label: '33%', potFraction: 0.33 },
  { label: '50%', potFraction: 0.5 },
  { label: '75%', potFraction: 0.75 },
  { label: 'Pot', potFraction: 1 },
];

/**
 * Read a preset button's own label.
 *
 * The lists above are what this client was *expected* to render, and matching
 * against them is guesswork: a preset resolved from a label the page does not
 * actually show is a preset that cannot be clicked, so every raise fails while
 * folds and calls keep working. Parsing what is on screen removes the guess.
 *
 * Deliberately generous about wording, because the whole point is not to
 * assume: `Pot`, `POT`, `1/2`, `50%`, `2.5BB`, `3 bb`, `2.5x`, `Max`, `All in`.
 * Anything it cannot read returns null and is simply not offered — an
 * unrecognised label is a button whose size is unknown, and betting an unknown
 * size is exactly what this file exists to prevent.
 */
export function parsePresetLabel(label: string): SizingPreset | null {
  const s = label.trim();
  if (!s) return null;

  if (/^(max|all[\s-]?in|shove|jam)$/i.test(s)) return { label, allIn: true };
  if (/^pot$/i.test(s)) return { label, potFraction: 1 };

  // "1/2", "3/4" — a fraction of the pot written the way a player says it.
  const fraction = /^([0-9]+)\s*\/\s*([0-9]+)(\s*pot)?$/i.exec(s);
  if (fraction) {
    const denominator = Number(fraction[2]);
    if (denominator > 0) {
      const value = Number(fraction[1]) / denominator;
      if (value > 0 && value <= 10) return { label, potFraction: value };
    }
  }

  const percent = /^([0-9]+(?:\.[0-9]+)?)\s*%(\s*pot)?$/i.exec(s);
  if (percent) {
    const value = Number(percent[1]) / 100;
    if (value > 0) return { label, potFraction: value };
  }

  // "2.5BB" before the flop, and "2.5x" which means the same thing on an open.
  const blinds = /^([0-9]+(?:\.[0-9]+)?)\s*(bb|x)$/i.exec(s);
  if (blinds) {
    const value = Number(blinds[1]);
    if (value > 0) return { label, bb: value };
  }

  return null;
}

/**
 * The presets actually on screen, in a form the mapper can price.
 *
 * Returns null when nothing could be read, so the caller can fall back to the
 * built-in list rather than concluding the client offers no presets at all.
 */
export function presetsFromLabels(labels: string[]): SizingPreset[] | null {
  const out: SizingPreset[] = [];
  for (const label of labels) {
    const parsed = parsePresetLabel(label);
    if (parsed) out.push(parsed);
  }
  return out.length ? out : null;
}

/**
 * What a preset button puts in, as the street total ("raise to") in big
 * blinds, or null when it cannot be priced (the all-in button, or a pot
 * fraction with no pot read). The same arithmetic the mapper uses to choose a
 * preset, so a client can be told what a button will bet before it is pressed.
 */
export function presetTargetBB(p: SizingPreset, potBB: number, toCallBB = 0): number | null {
  if (typeof p.bb === 'number') return p.bb;
  if (typeof p.potFraction === 'number' && potBB > 0) {
    // Facing a bet the button is a raise: call it, then bet the fraction of
    // the pot that call has just made. `potBB` is the displayed pot, which
    // already contains the bet being answered.
    return toCallBB > 0 ? toCallBB + p.potFraction * (potBB + toCallBB) : potBB * p.potFraction;
  }
  return null;
}

/** How close a preset must land to be clicked instead of typing. 0.2 = within 20%. */
export const DEFAULT_PRESET_DRIFT = 0.2;

export interface SizingAdvice {
  /** What to do, in the client's own words. */
  instruction: string;
  /** The preset to click, when one is close enough. */
  preset: string | null;
  /** How far the preset is from the engine's number, as a fraction. */
  drift: number;
  /** The exact amount, for typing into the box instead. */
  exactBB: number;
}

/**
 * Pick the preset closest to `sizeBB`.
 *
 * A preset is only offered when it lands within 20% of the engine's number.
 * Beyond that the difference is worth typing: the gap between a half-pot and a
 * pot-sized bet is a different strategy, not a rounding error, and silently
 * clicking the nearest button would quietly play a hand the engine never
 * recommended.
 */
export function describeSizing(
  action: ActionKind,
  sizeBB: number,
  potBB: number,
  street: Street,
  effectiveStackBB: number,
  presets?: SizingPreset[],
  /**
   * What hero is facing, in big blinds. Zero when nothing is in front of hero,
   * which is what every caller before 2026-09-28 implicitly assumed.
   *
   * A pot-fraction button is priced by the client as a *raise* when there is
   * a bet to answer: the call, plus the fraction of the pot after that call
   * has gone in. The mapper used to price every button as a bet — pot times
   * fraction — so on the turn, facing 4.5bb into 31.5, the engine's 31.5bb
   * raise matched "Pot" with zero drift and the client put in 40.5. Two field
   * hands fitted pot + 2×call exactly (31.5→40.5, 34→42.8). The recorded
   * `exactBB` was the intent; the debit was the client's arithmetic.
   */
  toCallBB = 0,
  /**
   * The widest drift at which a preset is clicked rather than the amount
   * typed. 0 types every size no preset hits exactly; Infinity always takes
   * the nearest preset.
   */
  maxDrift = DEFAULT_PRESET_DRIFT,
): SizingAdvice {
  const list = presets ?? (street === 'preflop' ? STAKE_PREFLOP_PRESETS : STAKE_POSTFLOP_PRESETS);
  const exactBB = Number(sizeBB.toFixed(2));

  if (action === 'FOLD') return { instruction: 'Click Fold.', preset: null, drift: 0, exactBB: 0 };
  if (action === 'CHECK') return { instruction: 'Click Check.', preset: null, drift: 0, exactBB: 0 };
  if (action === 'CALL') return { instruction: `Click Call (${exactBB}bb).`, preset: null, drift: 0, exactBB };

  if (action === 'ALL-IN' || (effectiveStackBB > 0 && sizeBB >= effectiveStackBB * 0.98)) {
    // Not every street offers an all-in button. Stake has Max before the flop
    // but only pot fractions after it, so postflop the instruction has to name
    // the slider instead of a button that is not on screen.
    const maxPreset = list.find((p) => p.allIn);
    return {
      instruction: maxPreset
        ? `Click ${maxPreset.label}, then Raise — this is for stacks.`
        : `Drag the amount slider to maximum (${exactBB}bb), then Raise — this is for stacks.`,
      preset: maxPreset?.label ?? null,
      drift: 0,
      exactBB,
    };
  }

  let best: SizingPreset | null = null;
  let bestDrift = Infinity;
  for (const p of list) {
    const target = presetTargetBB(p, potBB, toCallBB);
    if (target === null || target <= 0) continue;
    const drift = Math.abs(target - sizeBB) / sizeBB;
    if (drift < bestDrift) {
      bestDrift = drift;
      best = p;
    }
  }

  const verb = action === 'BET' ? 'Bet' : 'Raise';
  // 0.5% is the exact-match tolerance: a preset that lands on the number is
  // the number, typed or clicked.
  if (best && bestDrift <= Math.max(maxDrift, 0.005)) {
    return {
      instruction: `Click ${best.label}, then ${verb}.`,
      preset: best.label,
      drift: Number(bestDrift.toFixed(3)),
      exactBB,
    };
  }

  return {
    instruction: `Type ${exactBB} in the amount box, then ${verb}. No preset is close enough.`,
    preset: null,
    drift: best ? Number(bestDrift.toFixed(3)) : 1,
    exactBB,
  };
}
