/**
 * The stack-commitment rules that sit between "the solver chose this" and
 * "the client can do that".
 *
 * Three small decisions, each of which was made inline in the autopilot loop
 * until an AnteUp7899 export on 2026-09-13 showed two of them wrong at once:
 * the bot 3-bet pocket kings to 19bb, was jammed on for 114bb, the solver said
 * get it in — and the bot clicked Fold. No preset, no amount box (the client
 * offers only Fold and Call against an all-in), so the loop dropped to "the
 * passive line, priced by the engine's own numbers", and the engine's number
 * was 28% equity because two folded blinds were still being counted as live
 * opponents. Nineteen big blinds burned and a +EV call declined, on a rule
 * whose only job was to avoid shoving chips nobody asked for.
 *
 * Pure, so each rule is pinned by a test rather than by the next export.
 */

import { ALL_IN_RE, CALL_RE, CALL_ZERO_RE, CHECK_RE } from './labels';

export type AggressiveWant = 'BET' | 'RAISE' | 'ALL-IN';

export interface PassiveChoice {
  action: 'FOLD' | 'CHECK' | 'CALL';
  sizeBB: number;
  note: string;
}

/** What the solver actually asked for, so the fallback can tell a stack from a bet. */
export interface PassivePlan {
  /** The size the solver chose. Raise-to for an ordinary raise; chips behind when it is the stack. */
  plannedSizeBB: number;
  /** Hero's chips behind. */
  stackBehindBB: number;
}

/**
 * The passive line to take when an aggressive action cannot be made at the
 * size the solver chose.
 *
 * When the raise the solver wanted *was* the stack and a call is on the bar,
 * the call is the same commitment with a different label — against an all-in
 * the client offers nothing else — so it is taken as chosen, not re-priced.
 * Re-pricing is what folded the kings: the equity on offer in exactly these
 * spots is the one number the loop has least reason to trust, because the
 * multiway count behind it is wrong whenever a blind has folded (see
 * `liveness.ts`), and the chart decision that produced the raise had already
 * priced the spot.
 *
 * Every other case keeps the original rule: call if the engine's equity clears
 * the price, otherwise fold; check when a check is free; fold when nothing
 * else is on the bar.
 */
export function passiveInstead(
  want: AggressiveWant,
  why: string,
  decision: { equity: number; requiredEquity: number },
  table: { buttons: string[]; toCallBB: number },
  plan?: PassivePlan,
): PassiveChoice {
  const has = (re: RegExp): boolean => table.buttons.some((b) => re.test(b));
  const canCall = has(CALL_RE) && !has(CALL_ZERO_RE);
  const canCheck = has(CHECK_RE) || has(CALL_ZERO_RE);
  const priced = `${(decision.equity * 100).toFixed(1)}% equity against a ${(decision.requiredEquity * 100).toFixed(0)}% price`;
  const wanted = `wanted to ${want.toLowerCase()} but ${why}`;

  if (canCall && plan && want !== 'BET' && plan.stackBehindBB > 0 && plan.plannedSizeBB >= plan.stackBehindBB * 0.9) {
    return {
      action: 'CALL',
      sizeBB: table.toCallBB,
      note:
        `${wanted}. The ${plan.plannedSizeBB.toFixed(1)}bb it wanted in is the stack (${plan.stackBehindBB.toFixed(1)}bb behind), ` +
        `and calling ${table.toCallBB.toFixed(1)}bb puts the same chips in — calling as chosen rather than re-pricing it.`,
    };
  }

  if (canCall) {
    const call = decision.equity >= decision.requiredEquity;
    return {
      action: call ? 'CALL' : 'FOLD',
      sizeBB: call ? table.toCallBB : 0,
      note: `${wanted}. ${priced}, so ${call ? 'calling' : 'folding'} instead.`,
    };
  }
  if (canCheck) {
    return {
      action: 'CHECK',
      sizeBB: 0,
      note: `${wanted} — checking rather than passing up a free card.`,
    };
  }
  return {
    action: 'FOLD',
    sizeBB: 0,
    note: `${wanted}, and there is no call on the bar either. Folding.`,
  };
}

/**
 * Whether the client's lone All-In button honestly stands in for the raise the
 * solver chose.
 *
 * `shoveToBB` is a raise-to figure: everything that can still be won against
 * the shortest opponent plus what hero already has in front this street. The
 * engine's size is a raise-to figure for an ordinary raise but *chips behind*
 * once it is capped at the stack — so a shove chosen after a 3-bet (19bb in
 * front, 99 behind) arrived here as 99 against a shove-to of 118 and failed
 * the old 90% test. Comparing against the chips behind as well closes that.
 */
export function shoveStandsIn(plannedSizeBB: number, shoveToBB: number, stackBehindBB: number): boolean {
  if (!(shoveToBB > 0)) return false;
  if (plannedSizeBB >= shoveToBB * 0.9) return true;
  if (shoveToBB - plannedSizeBB <= 1) return true;
  return stackBehindBB > 0 && plannedSizeBB >= stackBehindBB * 0.9;
}

export type CommitHow = 'all-in' | 'call' | 'preset' | 'size';

export interface CommitInput {
  action: 'FOLD' | 'CHECK' | 'CALL' | 'BET' | 'RAISE' | 'ALL-IN';
  /** The preset that will be clicked, if any — by label, as the client prints it. */
  preset: string | null;
  /** The presets on screen, parsed; `allIn` marks Max / All-In. */
  presetsOnScreen: { label: string; allIn?: boolean }[] | null;
  /** The size that will be dialled in when no preset is clicked. */
  sizeBB: number;
  stackBehindBB: number;
  toCallBB: number;
}

/**
 * Whether carrying out `action` commits hero's whole stack, and how.
 *
 * The all-in switch is documented as covering every stack-off: "a call priced
 * at everything behind is a stack-off whatever the button says". The gate that
 * enforced it tested the action's *name* — ALL-IN, or a call for the stack —
 * so a RAISE whose size was the stack walked through it whenever the client
 * happened to show a Max preset: the same export has a 91bb "raise" pressed via
 * Max with the switch off, three hands before the switch halted a run over a
 * flopped set because only pot-fraction presets were on screen. One rule now,
 * matched to what will actually be clicked or typed.
 */
export function commitsStack(i: CommitInput): CommitHow | null {
  if (i.action === 'ALL-IN') return 'all-in';
  if (i.action === 'CALL') return i.stackBehindBB > 0 && i.toCallBB >= i.stackBehindBB * 0.98 ? 'call' : null;
  if (i.action !== 'BET' && i.action !== 'RAISE') return null;
  if (i.preset !== null) {
    const p = (i.presetsOnScreen ?? []).find((x) => x.label === i.preset);
    if (p?.allIn || ALL_IN_RE.test(i.preset) || /^max$/i.test(i.preset.trim())) return 'preset';
  }
  // The sizing mapper treats anything from 98% of the stack up as "for stacks"
  // and routes it to Max or the slider's maximum; the same line decides here.
  if (i.stackBehindBB > 0 && i.sizeBB >= i.stackBehindBB * 0.98) return 'size';
  return null;
}
