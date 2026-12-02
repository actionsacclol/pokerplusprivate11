// Which site, which currency, whether the money is real.
//
// None of this was recorded before 2026-09-13. The consequences were already in
// the corpus: an export whose `settings.tableUrl` said stake.com while its
// sessions were plainly stake.us tables, a 25/50 play-money table with every
// seat at exactly 5,000 entering the dataset as though it were real, and every
// fleet round pooling two sites with different rake caps and different pools.

import assert from 'node:assert/strict';
import test from 'node:test';
import { currencyFromWallet, currencyOf, looksLikePlayMoney, siteOf, venueOf } from './.build/stake-venue.mjs';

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

// ── The Gold Coin room names no currency in its path ─────────────────────────
//
// Seen live on 2026-12-01 with the packaged 2.8.0: Stake Cash is served from
// `sk-play.poker-server.com/stakepokersc/d/`, Gold Coins from
// `sk-play.poker-server.com/d/` on the same host. The frame path can therefore
// say "Stake Cash" and can never say "Gold Coins", and a 100/200 Gold Coin
// session was recorded with `playMoney: null` — which the fleet scripts treat
// as "not known to be play money" and pool. The host page's own currency
// switch is what says it.

test('the page currency switch settles what the frame path cannot', () => {
  const page = 'https://stake.us/casino/games/poker';
  const goldFrame = 'https://sk-play.poker-server.com/d/?lang=en&tableId=1310001';

  assert.equal(venueOf(page, goldFrame).playMoney, null, 'without the switch it is still unknown');

  const gold = venueOf(page, goldFrame, 'in-game-currency-gold GC');
  assert.equal(gold.currency, 'gc');
  assert.equal(gold.currencyVia, 'page-wallet');
  assert.equal(gold.playMoney, true);
  assert.equal(gold.walletMarker, 'in-game-currency-gold GC', 'kept verbatim');

  const cash = venueOf(page, 'https://skp223817.org/d/?tableId=7', 'neo-wallet-amount SC (In Play)');
  assert.equal(cash.currency, 'sc');
  assert.equal(cash.playMoney, false);
});

test('the frame path still wins when it names the room, and stake.com ignores the switch', () => {
  const page = 'https://stake.us/casino/games/poker';
  // The room actually being served outranks a switch that may lag behind it.
  const r = currencyOf(page, 'https://sk-play.poker-server.com/stakepokersc/d/?tableId=1', 'in-game-currency-gold GC');
  assert.deepEqual(r, { currency: 'sc', currencyVia: 'frame-path' });
  assert.deepEqual(currencyOf('https://stake.com/casino/games/poker', 'https://skp1.org/d/?tableId=1', 'GC'), { currency: 'real', currencyVia: 'site' });
  // A page that is not Stake at all says nothing about Stake's currencies.
  assert.deepEqual(currencyOf('https://example.com/poker', 'https://skp1.org/d/?tableId=1', 'GC'), { currency: null, currencyVia: null });
});

test('a marker that names both currencies, or neither, is unknown', () => {
  assert.equal(currencyFromWallet(null), null);
  assert.equal(currencyFromWallet(''), null);
  assert.equal(currencyFromWallet('in-game-currency'), null);
  assert.equal(currencyFromWallet('GC SC'), null, 'an open dropdown listing both decides nothing');
  assert.equal(currencyFromWallet('in-game-currency-gold'), 'gc');
  assert.equal(currencyFromWallet('GC (In Play)'), 'gc');
  assert.equal(currencyFromWallet('SC'), 'sc');
  // The Stake Cash marker exactly as the page carries it (read live 2026-12-01).
  assert.equal(currencyFromWallet('in-game-currency-sweeps SC'), 'sc');
  assert.equal(currencyFromWallet('SC (In Play)'), 'sc');
  // Letters inside other words do not count: "scroll" is not Stake Cash.
  assert.equal(currencyFromWallet('scroll-area'), null);
});
