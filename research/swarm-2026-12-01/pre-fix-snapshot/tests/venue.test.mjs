// Which site, which currency, whether the money is real.
//
// None of this was recorded before 2026-09-13. The consequences were already in
// the corpus: an export whose `settings.tableUrl` said stake.com while its
// sessions were plainly stake.us tables, a 25/50 play-money table with every
// seat at exactly 5,000 entering the dataset as though it were real, and every
// fleet round pooling two sites with different rake caps and different pools.

import assert from 'node:assert/strict';
import test from 'node:test';
import { currencyOf, looksLikePlayMoney, siteOf, venueOf } from './.build/stake-venue.mjs';

test('the site comes from the host of the page actually attached to', () => {
  assert.equal(siteOf('https://stake.us/casino/games/poker'), 'stake.us');
  assert.equal(siteOf('https://stake.com/casino/games/poker'), 'stake.com');
  assert.equal(siteOf('https://www.stake.us/casino/games/poker'), 'stake.us');
});

test('the other site appearing in a path or query cannot decide it', () => {
  // An affiliate or redirect link is not the table you are sitting at.
  assert.equal(siteOf('https://stake.us/?ref=stake.com'), 'stake.us');
  assert.equal(siteOf('https://stake.com/promo?from=stake.us'), 'stake.com');
  // And a lookalike host is not either site.
  assert.equal(siteOf('https://stake.us.evil.example/casino'), 'unknown');
  assert.equal(siteOf('https://notstake.com/casino'), 'unknown');
});

test('no page means unknown, never a guess', () => {
  assert.equal(siteOf(null), 'unknown');
  assert.equal(siteOf(''), 'unknown');
});

test('the provider frame path names the wallet when it is there', () => {
  assert.deepEqual(currencyOf('https://stake.us/casino/games/poker', 'https://sk-play.poker-server.com/stakepokersc/d/?x&tableId=806001'), {
    currency: 'sc',
    currencyVia: 'frame-path',
  });
  assert.deepEqual(currencyOf('https://stake.us/casino/games/poker', 'https://sk-play.poker-server.com/stakepokergc/d/?x&tableId=806001'), {
    currency: 'gc',
    currencyVia: 'frame-path',
  });
});

test('the rotated host carries no wallet segment, and that is unknown — not the other one', () => {
  // skp<digits>.org is the rotated form; it has no /stakepokerXX/ segment.
  const r = currencyOf('https://stake.us/casino/games/poker', 'https://skp223817.org/d/?x&tableId=1294054');
  assert.equal(r.currency, null);
  assert.equal(r.currencyVia, null);
});

test('stake.com has one real balance, so the site settles it', () => {
  const r = currencyOf('https://stake.com/casino/games/poker', 'https://skp223817.org/d/?x&tableId=1');
  assert.deepEqual(r, { currency: 'real', currencyVia: 'site' });
});

test('play money is only asserted when something actually said so', () => {
  const gc = venueOf('https://stake.us/casino/games/poker', 'https://x/stakepokergc/d/?tableId=1');
  assert.equal(gc.playMoney, true);
  const sc = venueOf('https://stake.us/casino/games/poker', 'https://x/stakepokersc/d/?tableId=1');
  assert.equal(sc.playMoney, false);
  const unknown = venueOf('https://stake.us/casino/games/poker', 'https://skp1.org/d/?tableId=1');
  assert.equal(unknown.playMoney, null, '"we do not know" is not "it is real money"');
});

test('the evidence is kept verbatim so a better rule can be applied later', () => {
  const v = venueOf('https://stake.us/x', 'https://skp1.org/d/?tableId=9');
  assert.equal(v.pageUrl, 'https://stake.us/x');
  assert.equal(v.frameUrl, 'https://skp1.org/d/?tableId=9');
});

// ── The shape backstop, for when the URL cannot settle it ─────────────────

test('the 25/50 table with every seat at exactly 5,000 is caught', () => {
  // The real one, from the AnteUp 2026-09-13 export.
  assert.equal(looksLikePlayMoney(50, [5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000]), true);
});

test('real tables are never caught by it', () => {
  // The stakes the fleet actually plays, at the buy-ins it actually uses.
  assert.equal(looksLikePlayMoney(0.02, [100, 100, 100, 100]), false, 'a 0.01/0.02 table');
  assert.equal(looksLikePlayMoney(0.2, [100, 100, 100, 100, 100, 100]), false, 'everyone at a full buy-in is normal');
  assert.equal(looksLikePlayMoney(1, [5000, 5000, 5000]), false, 'a 0.5/1 table is inside the real band');
  assert.equal(looksLikePlayMoney(2, [5000, 5000, 5000]), false, 'and so is 1/2');
});

test('a big-stakes table with real, varied stacks is not play money', () => {
  assert.equal(looksLikePlayMoney(50, [5000, 4200, 6100, 3050]), false, 'players who chose their own buy-ins');
});

test('it needs enough seats to mean anything', () => {
  assert.equal(looksLikePlayMoney(50, [5000, 5000]), false, 'two identical stacks is a coincidence, not a lobby');
});

test('an unreadable blind decides nothing', () => {
  assert.equal(looksLikePlayMoney(0, [5000, 5000, 5000, 5000]), false);
});
