// The learned map from card-SVG fingerprints to actual cards.
//
// The client's card faces are pure vector art — no text anywhere in the SVG —
// so a card cannot be read, only recognised. What makes that cheap is that the
// rank glyph and the suit pip are separate paths: learn 13 ranks and 4 suits
// and all 52 cards resolve, including combinations never seen.
//
// Once learned, lookup is hash equality. There is no confidence score, no
// threshold to tune, and no way to mistake a 6 for a 9 — the failure mode is
// "unknown", which is loud, rather than "wrong", which is not.
//
// A book ships with the app. The fingerprints are hashes of the client's own
// path data, so they are byte-identical for everyone looking at the same
// client — there was never anything user-specific about them, and asking every
// new user to answer seventeen questions before the app could read a single
// card was seventeen questions too many. The seed is a *floor*, not an
// override: anything the user has taught wins, and anything the seed cannot
// answer still goes to the queue exactly as before. That is what keeps this
// honest when the client changes its artwork — new glyphs miss every seeded
// hash, land in the queue, and get taught.

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import {
  RANKS,
  SUITS,
  bookProgress,
  emptyBook,
  fingerprintSvg,
  resolveCard,
  type CardBook,
  type CardFingerprint,
} from '@shared/stake/cards';
import { logger } from './logger';

/** The merged view — what every lookup goes through. */
let book: CardBook | null = null;
/**
 * Only what this user taught, and the only thing ever written to disk.
 *
 * Kept apart from the merged view on purpose. Saving the merge would bake the
 * shipped entries into the user's own file on the first card they ever taught,
 * and from then on a corrected seed in a later version could never reach them —
 * their file would out-rank it forever, for answers they never gave.
 */
let own: CardBook | null = null;
/**
 * The shipped book, read once. Null when there is no seed file or it is
 * unreadable — a missing seed is a degraded first run, never a failure.
 */
let seed: CardBook | null | undefined;

/** Cards seen whose rank or suit is not in the book yet, newest first. */
export interface UnknownCard {
  key: string;
  fingerprint: CardFingerprint;
  rankKnown: boolean;
  suitKnown: boolean;
  /** The face as a data URI, so the UI can show the card it is asking about. */
  svgDataUri: string;
  /** Where it came from, to help the user answer. */
  source: string;
  seenAt: number;
  count: number;
}

const unknowns = new Map<string, UnknownCard>();

function file(): string {
  return path.join(app.getPath('userData'), 'card-book.json');
}

/**
 * The marker written by `forget()`.
 *
 * Clearing the book has to clear the shipped entries too, or "forget" would
 * mean "forget the four you taught and keep the seventeen you did not". That
 * matters most in the one case the seed can hurt: a client whose artwork has
 * changed but whose hashes have not, where a stale seed would name cards
 * confidently and wrongly. Clearing is the escape hatch, so it has to work.
 */
function rejectedMarker(): string {
  return path.join(app.getPath('userData'), 'card-book-seed-rejected');
}

function seedBook(): CardBook | null {
  if (seed !== undefined) return seed;
  seed = null;
  try {
    if (fs.existsSync(rejectedMarker())) return seed;
    const dir = app.isPackaged
      ? path.join(process.resourcesPath, 'resources')
      : path.join(app.getAppPath(), 'resources');
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'card-book.json'), 'utf8')) as Partial<CardBook>;
    if (raw.ranks && raw.suits) {
      seed = { ranks: { ...raw.ranks }, suits: { ...raw.suits } };
      const p = bookProgress(seed);
      logger.info(`[cards] shipped book loaded — ${p.ranks}/13 ranks, ${p.suits}/4 suits`);
    }
  } catch (err) {
    logger.warn(`[cards] no shipped card book (${(err as Error).message}) — the deck will have to be taught`);
  }
  return seed;
}

/** Just this user's answers, from disk. */
function loadOwn(): CardBook {
  if (own) return own;
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8')) as Partial<CardBook>;
    own = {
      ranks: raw.ranks && typeof raw.ranks === 'object' ? { ...raw.ranks } : {},
      suits: raw.suits && typeof raw.suits === 'object' ? { ...raw.suits } : {},
    };
  } catch {
    // No book yet, or an unreadable one. Either way the seed is what is left,
    // and on a fresh install that is the whole deck.
    own = emptyBook();
  }
  return own;
}

export function load(): CardBook {
  if (book) return book;
  const mine = loadOwn();
  // Seed underneath, never over the top. A hash the user has answered keeps
  // their answer, because they are the one looking at the client.
  const s = seedBook();
  book = s ? { ranks: { ...s.ranks, ...mine.ranks }, suits: { ...s.suits, ...mine.suits } } : { ...mine };
  return book;
}

function save(): void {
  const mine = loadOwn();
  try {
    const f = file();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = `${f}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(mine, null, 2), 'utf8');
    fs.renameSync(tmp, f);
  } catch (err) {
    logger.warn(`Could not save the card book: ${(err as Error).message}`);
  }
}

export function progress(): ReturnType<typeof bookProgress> {
  return bookProgress(load());
}

export function state(): { book: CardBook; progress: ReturnType<typeof bookProgress>; unknown: UnknownCard[] } {
  return {
    book: load(),
    progress: progress(),
    unknown: [...unknowns.values()].sort((a, b) => b.seenAt - a.seenAt),
  };
}

/**
 * Identify one card face.
 *
 * Anything unresolved is queued with its picture attached rather than dropped.
 * A card the app cannot name is a question it can ask once and never again —
 * but only if the actual image survives the read, so the queue carries the
 * data URI and not just the hash.
 */
export function identify(svg: string, source: string): string | null {
  const fp = fingerprintSvg(svg);
  if (!fp) return null;

  const resolved = resolveCard(fp, load());
  if (resolved.card) return resolved.card;

  const key = `${fp.rank}:${fp.suit}`;
  const existing = unknowns.get(key);
  if (existing) {
    existing.count++;
    existing.seenAt = Date.now();
    existing.rankKnown = resolved.rankKnown;
    existing.suitKnown = resolved.suitKnown;
  } else {
    unknowns.set(key, {
      key,
      fingerprint: fp,
      rankKnown: resolved.rankKnown,
      suitKnown: resolved.suitKnown,
      svgDataUri: `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`,
      source,
      seenAt: Date.now(),
      count: 1,
    });
    // Cap it: a client change that invalidates every fingerprint would
    // otherwise queue a card per read forever.
    if (unknowns.size > 60) {
      const oldest = [...unknowns.values()].sort((a, b) => a.seenAt - b.seenAt)[0];
      if (oldest) unknowns.delete(oldest.key);
    }
  }
  return null;
}

/** Teach one card. Both halves are learned from a single answer. */
export function teach(key: string, card: string): { ok: boolean; message: string } {
  const entry = unknowns.get(key);
  if (!entry) return { ok: false, message: 'That card is no longer in the queue.' };

  const text = card.trim();
  if (text.length < 2) return { ok: false, message: 'Give a rank and a suit, like "As" or "Td".' };

  // Accept "10d" as well as "Td" — the client prints ten as 10, so that is
  // what a user reading it off the screen will type.
  const rank = text.startsWith('10') ? 'T' : text[0].toUpperCase();
  const suit = text.slice(text.startsWith('10') ? 2 : 1).trim().toLowerCase()[0] ?? '';

  if (!RANKS.includes(rank)) return { ok: false, message: `"${rank}" is not a rank. Use 2-9, T, J, Q, K or A.` };
  if (!SUITS.includes(suit)) return { ok: false, message: `"${suit}" is not a suit. Use c, d, h or s.` };

  const b = load();

  // Refuse a contradiction rather than overwrite. If this fingerprint already
  // means something else, one of the two answers is wrong, and silently taking
  // the newer one would corrupt every future read of the other card. The clash
  // can be against the shipped book as well as the user's own, which is the
  // one case where clearing is the right answer rather than a drastic one — so
  // the message says so.
  const clashRank = b.ranks[entry.fingerprint.rank];
  if (clashRank && clashRank !== rank) {
    return {
      ok: false,
      message: `That rank glyph already reads as ${clashRank}. If the client has changed its cards, clear the book and teach it again.`,
    };
  }
  const clashSuit = b.suits[entry.fingerprint.suit];
  if (clashSuit && clashSuit !== suit) {
    return {
      ok: false,
      message: `That suit pip already reads as ${clashSuit}. If the client has changed its cards, clear the book and teach it again.`,
    };
  }

  const mine = loadOwn();
  mine.ranks[entry.fingerprint.rank] = rank;
  mine.suits[entry.fingerprint.suit] = suit;
  b.ranks[entry.fingerprint.rank] = rank;
  b.suits[entry.fingerprint.suit] = suit;
  save();

  // Anything else queued that this answer just resolved is no longer a
  // question — learning one card routinely clears several.
  for (const [k, u] of [...unknowns]) {
    if (resolveCard(u.fingerprint, b).card) unknowns.delete(k);
  }
  unknowns.delete(key);

  const p = progress();
  logger.info(`[cards] learned ${rank}${suit} — ${p.ranks}/13 ranks, ${p.suits}/4 suits`);
  return {
    ok: true,
    message: p.complete
      ? `Learned ${rank}${suit}. The full deck is now readable.`
      : `Learned ${rank}${suit}. Still missing ranks ${p.missingRanks.join('') || '—'} and suits ${p.missingSuits.join('') || '—'}.`,
  };
}

export function forget(): void {
  // The marker goes down first, so a crash between the two leaves the seed
  // rejected rather than silently restored on the next read.
  try {
    fs.mkdirSync(path.dirname(rejectedMarker()), { recursive: true });
    fs.writeFileSync(rejectedMarker(), 'The shipped card book was cleared by the user.\n', 'utf8');
  } catch (err) {
    logger.warn(`Could not record that the shipped book was cleared: ${(err as Error).message}`);
  }
  seed = null;
  own = emptyBook();
  book = emptyBook();
  unknowns.clear();
  save();
  logger.warn('[cards] card book cleared, including the shipped entries');
}

export function clearQueue(): void {
  unknowns.clear();
}
