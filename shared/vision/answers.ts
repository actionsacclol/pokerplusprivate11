/**
 * Whether an OCR answer for a region is the kind of thing that region shows —
 * the checks the self-teaching reader puts an automatic answer through before
 * it may become part of the taught font. Pure: tested without an OCR engine.
 */
import { PRESET_RE } from '../stake/labels';
import type { RegionRef } from './profile';

export const AMOUNT_REGION = /^(pot|blinds|seat\d+\.(stack|bet))$/;
const AMOUNT_WORDS = /\b(pot|total|main|side|blinds?|stack|bb)\b:?/gi;

/** Answer → the string teach() expects, or the reason it is not one. */
export function plausible(ref: RegionRef, text: string): { ok: true; text: string } | { ok: false; why: string } {
  let t = text
    .replace(/[—–−]/g, '-')
    .replace(/[‘’]/g, "'")
    .trim()
    // Decoration OCR reads at a button's edge ("— Fold —").
    .replace(/^[-–—_|.·•\s]+|[-–—_|·•\s]+$/g, '');
  if (!t) return { ok: false, why: 'nothing read' };
  if (AMOUNT_REGION.test(ref.id)) {
    const core = t.replace(AMOUNT_WORDS, '').replace(/\s+/g, '');
    if (!/\d/.test(core)) return { ok: false, why: `"${t}" has no digits` };
    if (!/^[$€£¥₹]?[\d.,/$€£¥₹]+([kKmM]|BB|bb)?$/.test(core)) return { ok: false, why: `"${t}" does not look like an amount` };
  } else if (ref.kind === 'button') {
    if (!/^[A-Za-z½]/.test(t) && !PRESET_RE.test(t)) return { ok: false, why: `"${t}" does not look like a button label` };
  }
  return { ok: true, text: t };
}

/** Every character of `short` appears in `long`, in order. */
export function isSubsequence(short: string, long: string): boolean {
  let j = 0;
  for (let i = 0; i < long.length && j < short.length; i++) if (long[i] === short[j]) j++;
  return j === short.length;
}

/** In an amount, a letter between digits is a misread digit. */
export function undoConfusions(t: string): string {
  // Run to a fixed point: "sl,ooo" only becomes "$1,000" one zero at a time.
  for (let i = 0; i < 8; i++) {
    const next = undoOnce(t);
    if (next === t) break;
    t = next;
  }
  return t;
}

function undoOnce(t: string): string {
  return t
    .replace(/^[sS](?=[\dlIoO|])/, '$')
    .replace(/(?<=[\d$€£,.])[oOQD]|[oOQD](?=[\d,.])/g, '0')
    .replace(/(?<=[\d$€£,.])[lI|!]|[lI|!](?=[\d,.])/g, '1')
    // "m" for "00" only where a thousands group is short by two ("$1,om");
    // "$1.5m" is a million.
    .replace(/(?<=,\d)m(?![\d])/g, '00')
    .replace(/(?<=[\d,.])[oO]/g, '0');
}

