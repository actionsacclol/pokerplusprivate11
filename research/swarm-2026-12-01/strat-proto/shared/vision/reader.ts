/**
 * Every configured region, read: crops in, readings out.
 *
 * Cached per region on a hash of its pixels. Between two passes a quarter of a
 * second apart most of the table has not changed — the stacks of players not
 * in the hand, the blinds, empty board slots — and an unchanged region needs
 * no segmentation and no matching. The cache is dropped whenever the books
 * change, because the same pixels can read differently once taught.
 */
import { quickHash, type Bitmap } from './image';
import { GlyphBook, readText, segment, type Polarity } from './ocr';
import { PatternBook, patternVector } from './patterns';
import type { RegionRef } from './profile';
import type { RegionReading } from './assemble';

export interface Books {
  glyphs: GlyphBook;
  patterns: PatternBook;
}

export class RegionReader {
  private cache = new Map<string, { hash: string; reading: RegionReading }>();

  invalidate(): void {
    this.cache.clear();
  }

  read(ref: RegionRef, bmp: Bitmap, books: Books, polarity: Polarity = 'auto'): RegionReading {
    const hash = quickHash(bmp);
    const hit = this.cache.get(ref.id);
    if (hit && hit.hash === hash) return hit.reading;
    const reading = readRegion(ref, bmp, books, polarity);
    this.cache.set(ref.id, { hash, reading });
    return reading;
  }
}

export function readRegion(ref: RegionRef, bmp: Bitmap, books: Books, polarity: Polarity = 'auto'): RegionReading {
  const seg = segment(bmp, polarity);
  switch (ref.kind) {
    case 'text':
    case 'button':
      return { text: readText(seg, books.glyphs), blank: seg.empty };
    case 'card':
      return { match: books.patterns.classify(ref.group, 'card', patternVector(bmp, 'card')), blank: seg.empty };
    case 'flag':
      return { match: books.patterns.classify(ref.group, 'flag', patternVector(bmp, 'flag')), blank: seg.empty };
    default:
      return { blank: seg.empty };
  }
}
