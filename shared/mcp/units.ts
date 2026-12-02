/**
 * Big blinds and nothing else, for everything the MCP server sends.
 *
 * The client writes money in its own currency ("Call0.38", blinds of
 * 0.02/0.04, a typed amount of 0.76) and a model that sees both units in one
 * read will mix them up: call 0.38 when it meant 0.38bb, or treat a 38bb price
 * as cheap. So every number that leaves the server is a plain bb figure, and
 * the fields that only mean something in table currency are dropped. Pure, so
 * the tests can pin it.
 */

import { amountOf } from '../stake/labels';

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Keys that hold table currency or a stake written in it. Never sent. */
const CHIP_KEYS = new Set(['chipsPerBB', 'blinds', 'stake', 'smallBlind', 'bigBlind', 'bb', 'amount']);

/** A copy of `v` with every table-currency field removed, at any depth. */
export function stripChips<T>(v: T): T {
  if (Array.isArray(v)) return v.map(stripChips) as T;
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (!CHIP_KEYS.has(k)) out[k] = stripChips(x);
    return out as T;
  }
  return v;
}

// The amount may be abbreviated: from 1,000 chips up the client prints
// `Call4.24K`, `Raise8.08K`. This pattern was digits-only, so an AI client at
// a table with four-digit bets was shown a bar with nothing on it but Fold
// (seen live 2026-12-01: bar "Raise8.08K, Call4.24K, Fold", actions [FOLD]).
const ACTION_LABEL = /^\s*(fold|check|call|raise|bet|all[\s-]?in)\s*[$€£]?\s*([0-9](?:[0-9.,]*[0-9])?(?:\s?[kmb]\b)?)?\s*$/i;

export interface ActionView {
  action: string;
  /** The number printed on the button, in bb (what it means differs by button; see below). */
  amountBB: number | null;
  /** Chips this press adds now. CALL and ALL-IN print exactly this. */
  additionalBB?: number;
  /** Hero's street total after the press ("raise to"). */
  toBB?: number;
}

/**
 * An action-bar label as { action, amountBB }; null for anything that is not
 * an action button. Given hero's chips already in front this street, CALL and
 * ALL-IN also say both conventions: `additionalBB` (what the button prints:
 * the chips added) and `toBB` (hero's street total afterwards), which is the
 * convention `act`'s sizeBB uses. BET/RAISE sizes come from the presets and
 * the amount box's limits instead.
 */
export function actionView(label: string, chipsPerBB: number, heroBetBB?: number): ActionView | null {
  const m = ACTION_LABEL.exec(label);
  if (!m) return null;
  const verb = m[1].toLowerCase().replace(/[\s-]/g, '');
  const action = verb === 'allin' ? 'ALL-IN' : verb.toUpperCase();
  const chips = m[2] ? (amountOf(m[2]) ?? NaN) : NaN;
  const amountBB = Number.isFinite(chips) && chips > 0 && chipsPerBB > 0 ? r2(chips / chipsPerBB) : null;
  const out: ActionView = { action, amountBB };
  if (typeof heroBetBB === 'number' && amountBB !== null && (action === 'CALL' || action === 'ALL-IN')) {
    out.additionalBB = amountBB;
    out.toBB = r2(heroBetBB + amountBB);
  }
  return out;
}

/**
 * Free text from the click script, with its table-currency amounts rewritten
 * as bb: button labels ("Call0.38"), the typed amount ("0.76"), and the
 * table's minimum and maximum. Counts and other numbers are left alone.
 */
export function bbText(text: string, chipsPerBB: number): string {
  if (!(chipsPerBB > 0)) return text;
  const bb = (chips: string): string => String(r2((amountOf(chips) ?? NaN) / chipsPerBB));
  return text
    .replace(/\b(fold|check|call|raise|bet|all[\s-]?in)\s*[$€£]?\s*([0-9](?:[0-9.,]*[0-9])?(?:\s?[kmb]\b)?)/gi, (_, v: string, n: string) => `${v} ${bb(n)}bb`)
    .replace(/(minimum (?:bet|raise) is |minimum; |maximum; )([0-9](?:[0-9.,]*[0-9])?)/gi, (_, p: string, n: string) => `${p}${bb(n)}bb`)
    .replace(/([0-9](?:[0-9.,]*[0-9])?)( was chosen| would be rejected)/gi, (_, n: string, s: string) => `${bb(n)}bb${s}`)
    .replace(/"([0-9](?:[0-9.,]*[0-9])?)"/g, (_, n: string) => `"${bb(n)}bb"`)
    .replace(/(^|→ |: )([0-9](?:[0-9.,]*[0-9])?)(?= →|$)/g, (_, p: string, n: string) => `${p}${bb(n)}bb`);
}
