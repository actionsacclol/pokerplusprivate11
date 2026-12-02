/**
 * The second step of a two-step raise.
 *
 * Some casual clients do not size a raise on the bar. Their Raise button opens
 * a sizing panel (a slider, a value bubble, a back arrow) and the raise only
 * happens when a confirm button on that panel is pressed. 247freepoker draws
 * "OK" at the right end of the slider, outside every box the profile knows
 * (live, 2026-12-02). Without the second press the raise never happens and,
 * on a table with no turn clock, the hand never moves on.
 *
 * The panel is only on screen after Raise is pressed, so it cannot be taught
 * during setup. It is found by reading the words on screen right after the
 * press: a confirm verb that was not there before, outside the boxes of the
 * buttons already known, nearest the action bar.
 */

import type { OcrLine, OcrWord } from './autodetect';

/** Words a confirm control says, once punctuation is gone. */
const CONFIRM_WORDS = /^(ok|okay|confirm|done|submit|apply|go|raise|bet|place\s*bet|raise\s*to|bet\s*to)$/i;

export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function overlaps(a: PxRect, b: PxRect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function centre(r: PxRect): { x: number; y: number } {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/**
 * The confirm control among `words`, read just after Raise was pressed.
 *
 * `known` are the action bar's boxes in the same pixels: a word inside one of
 * them is that button (a Raise that is still drawn), and pressing it again can
 * just as well close the panel, so it is never picked. `before` are the words
 * read before the press, when there were any: a confirm word already on screen
 * then is not the panel's.
 */
export function findConfirm(words: OcrWord[], known: PxRect[], before: OcrWord[] = []): OcrWord | null {
  // Windows OCR reads 247freepoker's "OK" as "0K" (a zero) at every scale
  // (live, 2026-12-02), so a zero is taken as the letter before anything else.
  const clean = (t: string): string =>
    t
      .replace(/0/g, 'o')
      .replace(/[^a-z\s]/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  const wasThere = (w: OcrWord): boolean => before.some((b) => clean(b.text).toLowerCase() === clean(w.text).toLowerCase() && overlaps(b, w));
  const hits = words.filter((w) => CONFIRM_WORDS.test(clean(w.text)) && !known.some((k) => overlaps(k, w)) && !wasThere(w));
  if (!hits.length) return null;
  if (!known.length) return hits[0];
  // Nearest the bar: the panel opens where the buttons were.
  const bar = known.reduce(
    (acc, k) => ({
      x: Math.min(acc.x, k.x),
      y: Math.min(acc.y, k.y),
      x1: Math.max(acc.x1, k.x + k.w),
      y1: Math.max(acc.y1, k.y + k.h),
    }),
    { x: Infinity, y: Infinity, x1: -Infinity, y1: -Infinity },
  );
  const bc = { x: (bar.x + bar.x1) / 2, y: (bar.y + bar.y1) / 2 };
  const dist = (w: OcrWord): number => {
    const c = centre(w);
    // Vertical distance counts double: the panel replaces the bar's row.
    return Math.hypot(c.x - bc.x, (c.y - bc.y) * 2);
  };
  return [...hits].sort((a, b) => dist(a) - dist(b))[0];
}

/** An amount shown on the panel (the value bubble), nearest the confirm word; null when none was read. */
export function panelAmount(words: OcrWord[], confirm: OcrWord, known: PxRect[]): number | null {
  const amounts = words
    .filter((w) => !known.some((k) => overlaps(k, w)))
    .map((w) => ({ w, v: Number(w.text.replace(/[^0-9.]/g, '')) }))
    .filter((x) => /\d/.test(x.w.text) && Number.isFinite(x.v) && x.v > 0)
    // The panel's row: within a few word-heights of the confirm.
    .filter((x) => Math.abs(centre(x.w).y - centre(confirm).y) < confirm.h * 4);
  if (!amounts.length) return null;
  return amounts.sort((a, b) => Math.abs(centre(a.w).y - centre(confirm).y) - Math.abs(centre(b.w).y - centre(confirm).y))[0].v;
}

/**
 * A between-hands prompt that waits for a click.
 *
 * Some casual clients stop after every hand until somebody clicks: 247freepoker
 * prints "Press anywhere to continue" and the next hand is never dealt until
 * then. A person clicks without thinking; the autopilot sat there. Matched on
 * a whole line, so a lone "continue" in an advert's copy does not count, and
 * never inside the action bar's boxes.
 */
const CONTINUE_LINE =
  /\b(press|click|tap|touch)\s+(anywhere|here|the\s+(table|screen))?\s*(to\s+)?(continue|start|play|deal)\b|^\s*(continue|next\s+hand|deal(\s+next)?)\s*$/i;

export function findContinue(lines: OcrLine[], known: PxRect[]): { text: string; x: number; y: number; w: number; h: number } | null {
  for (const l of lines) {
    // Windows OCR reads an "o" as a zero often enough to matter here too.
    const text = l.text
      .replace(/0/g, 'o')
      .replace(/[^a-z\s]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!CONTINUE_LINE.test(text) || !l.words.length) continue;
    const box = l.words.reduce(
      (a, w) => ({ x: Math.min(a.x, w.x), y: Math.min(a.y, w.y), x1: Math.max(a.x1, w.x + w.w), y1: Math.max(a.y1, w.y + w.h) }),
      { x: Infinity, y: Infinity, x1: -Infinity, y1: -Infinity },
    );
    const r = { x: box.x, y: box.y, w: box.x1 - box.x, h: box.y1 - box.y };
    if (known.some((k) => overlaps(k, r))) continue;
    return { text: l.text, ...r };
  }
  return null;
}

/**
 * Where to click a between-hands prompt, in the same pixels as `hit`.
 *
 * "Press anywhere" means the table, not the words: on 247freepoker five clicks
 * on the prompt's text did nothing (it is printed over the hidden action bar,
 * which takes the click), and one click on the felt just above the bar dealt
 * the next hand at once (live, 2026-12-02). So an "anywhere" prompt is clicked
 * on the felt above the bar; a prompt that is a button ("Continue", "Next
 * hand") in its middle. Attempts alternate, in case a site is the other way.
 */
export function continuePoint(
  hit: { text: string } & PxRect,
  known: PxRect[],
  attempt: number,
  jitter: () => number = () => 0.5,
): { x: number; y: number } {
  const j = (): number => jitter() - 0.5;
  const middle = { x: hit.x + hit.w * (0.5 + 0.4 * j()), y: hit.y + hit.h * (0.5 + 0.4 * j()) };
  const anywhere = /anywhere|thes+(table|screen)/i.test(hit.text);
  if (!anywhere === (attempt % 2 === 0)) return middle;
  const cx = hit.x + hit.w / 2 + hit.w * 0.2 * j();
  if (known.length) {
    const top = Math.min(...known.map((k) => k.y));
    const barH = known.map((k) => k.h).sort((a, b) => a - b)[Math.floor(known.length / 2)];
    return { x: cx, y: top - barH * (0.8 + 0.2 * j()) };
  }
  return { x: cx, y: hit.y - hit.h * (3 + j()) };
}
