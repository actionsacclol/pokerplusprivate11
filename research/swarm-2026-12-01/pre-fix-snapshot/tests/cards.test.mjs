// Card fingerprinting — the only part of the browser read path that can be
// wrong quietly.
//
// The client draws cards as inline SVG with no text in them, so a card is
// recognised by its path geometry rather than read. Two things have to hold or
// the whole deck resolves incorrectly:
//
//  - the same rank in different suits must produce the same rank hash, and
//  - the card body outline must be excluded, because it differs between assets
//    in the last decimal place and would otherwise make every card unique.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  bookProgress,
  emptyBook,
  fingerprintSvg,
  hashString,
  maxCoord,
  resolveCard,
} from './.build/stake-cards.mjs';

/**
 * A card face shaped like the client's real assets: a 32x44 viewBox, a body
 * outline out at ~43, a suit pip in the middle band, and a small rank glyph in
 * the corner. The clip ids are deliberately different per card, as they are in
 * the real export.
 */
function face({ rankPaths, suitPath, clipId, bodyTail, ink }) {
  const rank = rankPaths.map((d) => `<path d="${d}" fill="${ink}"/>`).join('');
  return (
    `<svg width="32" height="44" viewBox="0 0 32 44" fill="none" xmlns="http://www.w3.org/2000/svg">` +
    `<g clip-path="url(#${clipId})">` +
    `<path d="M2.5706${bodyTail} 43.75C1.4 43.75 0.5 42.8 0.5 41.6V2.4C0.5 1.2 1.4 0.25 2.57 0.25H29.4C30.6 0.25 31.5 1.2 31.5 2.4V41.6C31.5 42.8 30.6 43.75 29.43 43.75H2.5706${bodyTail}Z" fill="white"/>` +
    `<path d="${suitPath}" fill="${ink}"/>` +
    rank +
    `</g>` +
    `<defs><clipPath id="${clipId}"><rect width="32" height="44" fill="white"/></clipPath></defs>` +
    `</svg>`
  );
}

const RANK_K = ['M3.1 2.4H4.9V6.2L8.3 2.4H10.5L7.2 6.1L10.8 11.2H8.6L5.9 7.4L4.9 8.5V11.2H3.1V2.4Z'];
const RANK_T = ['M2.2 2.4H5.9V11.2H4.1V3.9H2.2V2.4Z', 'M7.5 2.4C9.4 2.4 10.8 3.9 10.8 6.8C10.8 9.7 9.4 11.2 7.5 11.2Z'];

const SPADE = 'M16 14.5C13.2 17.8 10.5 20.1 10.5 23.4C10.5 25.6 12 27.2 14 27.2C15 27.2 15.7 26.8 16 26.3C16.3 26.8 17 27.2 18 27.2C20 27.2 21.5 25.6 21.5 23.4C21.5 20.1 18.8 17.8 16 14.5Z';
const DIAMOND = 'M16 14.2L22.4 22.6L16 31L9.6 22.6L16 14.2Z';

test('rank and suit fingerprint independently', () => {
  const ks = fingerprintSvg(face({ rankPaths: RANK_K, suitPath: SPADE, clipId: 'clip0_174_54', bodyTail: '6', ink: '#000000' }));
  const kd = fingerprintSvg(face({ rankPaths: RANK_K, suitPath: DIAMOND, clipId: 'clip0_48_1189', bodyTail: '7', ink: '#D3271E' }));
  const td = fingerprintSvg(face({ rankPaths: RANK_T, suitPath: DIAMOND, clipId: 'clip0_174_229', bodyTail: '6', ink: '#D3271E' }));

  // Same rank, different suit and different clip id and different body float.
  assert.equal(ks.rank, kd.rank, 'the king glyph must hash the same in both suits');
  assert.notEqual(ks.suit, kd.suit, 'spade and diamond must not collide');
  assert.notEqual(ks.rank, td.rank, 'K and T must not collide');
  assert.equal(kd.suit, td.suit, 'the same diamond pip must hash the same under any rank');
});

test('the card body outline is excluded from the fingerprint', () => {
  // Real assets differ in the last decimal of the body path (2.57066 vs
  // 2.57067). If the body reached the hash, these would be different cards.
  const a = fingerprintSvg(face({ rankPaths: RANK_K, suitPath: SPADE, clipId: 'clip0_1_1', bodyTail: '6', ink: '#000000' }));
  const b = fingerprintSvg(face({ rankPaths: RANK_K, suitPath: SPADE, clipId: 'clip0_9_9', bodyTail: '7', ink: '#000000' }));
  assert.deepEqual(a, b);
});

test('a taught rank and suit resolve every combination of them', () => {
  const book = emptyBook();
  const ks = fingerprintSvg(face({ rankPaths: RANK_K, suitPath: SPADE, clipId: 'c1', bodyTail: '6', ink: '#000000' }));
  const td = fingerprintSvg(face({ rankPaths: RANK_T, suitPath: DIAMOND, clipId: 'c2', bodyTail: '6', ink: '#D3271E' }));

  book.ranks[ks.rank] = 'K';
  book.suits[ks.suit] = 's';
  book.ranks[td.rank] = 'T';
  book.suits[td.suit] = 'd';

  assert.equal(resolveCard(ks, book).card, 'Ks');
  assert.equal(resolveCard(td, book).card, 'Td');

  // The pair never seen: Kd. This is the whole point of splitting rank from
  // suit — 17 answers cover all 52 cards.
  const kd = fingerprintSvg(face({ rankPaths: RANK_K, suitPath: DIAMOND, clipId: 'c3', bodyTail: '7', ink: '#D3271E' }));
  assert.equal(resolveCard(kd, book).card, 'Kd');
});

test('an unknown half reports which half is missing, not a guess', () => {
  const book = emptyBook();
  const ks = fingerprintSvg(face({ rankPaths: RANK_K, suitPath: SPADE, clipId: 'c1', bodyTail: '6', ink: '#000000' }));
  book.ranks[ks.rank] = 'K';

  const r = resolveCard(ks, book);
  assert.equal(r.card, null);
  assert.equal(r.rankKnown, true);
  assert.equal(r.suitKnown, false);
});

test('book progress counts 13 ranks and 4 suits, not 52 cards', () => {
  const book = emptyBook();
  const p0 = bookProgress(book);
  assert.equal(p0.complete, false);
  assert.equal(p0.missingRanks.length, 13);
  assert.equal(p0.missingSuits.length, 4);

  for (const [i, r] of [...'23456789TJQKA'].entries()) book.ranks[`r${i}`] = r;
  for (const [i, s] of [...'cdhs'].entries()) book.suits[`s${i}`] = s;

  const p1 = bookProgress(book);
  assert.equal(p1.complete, true);
  assert.equal(p1.ranks, 13);
  assert.equal(p1.suits, 4);
});

test('maxCoord finds the largest magnitude in a path', () => {
  assert.equal(maxCoord('M2.5 43.75C1.4 43.75 0.5 42.8 0.5 41.6Z'), 43.75);
  assert.equal(maxCoord('M16 14.2L22.4 22.6Z'), 22.6);
  assert.equal(maxCoord('M-9.5 2L3 4'), 9.5);
});

test('a face with no usable paths is refused rather than hashed to a constant', () => {
  assert.equal(fingerprintSvg(''), null);
  // Body outline only — the card back, which must not be mistaken for a card.
  const backOnly =
    '<svg viewBox="0 0 32 44"><path d="M2.57 43.75C1.4 43.75 0.5 42.8 0.5 41.6V2.4Z" fill="white"/></svg>';
  assert.equal(fingerprintSvg(backOnly), null);
});

test('hashString is stable and distinguishes near-identical input', () => {
  assert.equal(hashString('abc'), hashString('abc'));
  assert.notEqual(hashString('abc'), hashString('abd'));
});

// ── The shipped card book ─────────────────────────────────────────────────
//
// A book ships with the app so a new user is not asked seventeen questions
// before their first hand can be read. That only works if it is right, and a
// wrong entry is the one failure this design cannot shout about — hash
// equality means a bad mapping reads a card confidently and incorrectly. So
// the file is checked here rather than trusted.

const SHIPPED = JSON.parse(fs.readFileSync(new URL('../resources/card-book.json', import.meta.url), 'utf8'));

test('the shipped card book covers the whole deck', () => {
  const p = bookProgress(SHIPPED);
  assert.equal(p.ranks, 13, `missing ranks: ${p.missingRanks.join('') || 'none'}`);
  assert.equal(p.suits, 4, `missing suits: ${p.missingSuits.join('') || 'none'}`);
  assert.equal(p.complete, true);
});

test('the shipped book resolves 52 distinct cards and no others', () => {
  const seen = new Set();
  for (const rankHash of Object.keys(SHIPPED.ranks)) {
    for (const suitHash of Object.keys(SHIPPED.suits)) {
      const out = resolveCard({ rank: rankHash, suit: suitHash, colour: '' }, SHIPPED);
      assert.ok(out.card, `${rankHash}/${suitHash} did not resolve`);
      assert.ok(!seen.has(out.card), `two fingerprints both mean ${out.card}`);
      seen.add(out.card);
    }
  }
  assert.equal(seen.size, 52);

  // And it is the actual deck, not 52 arbitrary strings.
  for (const rank of '23456789TJQKA') {
    for (const suit of 'cdhs') {
      assert.ok(seen.has(`${rank}${suit}`), `${rank}${suit} is not in the shipped book`);
    }
  }
});

test('no fingerprint in the shipped book means two different things', () => {
  // Guards a hand-edited file: the ranks and suits maps are hash → symbol, so
  // a duplicated *key* is impossible in JSON, but a duplicated value means two
  // distinct glyphs were both taught as the same card face.
  assert.equal(new Set(Object.values(SHIPPED.ranks)).size, 13, 'two rank glyphs share a rank');
  assert.equal(new Set(Object.values(SHIPPED.suits)).size, 4, 'two suit pips share a suit');
  // A rank hash and a suit hash must never collide, or one lookup would answer
  // for the other.
  for (const k of Object.keys(SHIPPED.ranks)) {
    assert.ok(!(k in SHIPPED.suits), `${k} is both a rank and a suit fingerprint`);
  }
});
