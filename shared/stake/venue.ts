/**
 * Which site, which currency, and whether the money is real.
 *
 * None of this was recorded until 2026-09-13, and its absence was quietly
 * corrupting every conclusion the project drew:
 *
 *  - `settings.tableUrl` is what the user typed into a settings box, not a
 *    property of the table they are sitting at. An export carrying
 *    "stake.com" has been seen whose sessions were plainly stake.us tables.
 *  - stake.us and stake.com have different rake caps, different pools and
 *    different currencies, and every fleet round to date has pooled them.
 *  - On stake.us, Gold Coins are play money and Stake Cash is redeemable. The
 *    app will grind Gold Coins perfectly happily, and those hands enter the
 *    dataset as though they were real. One 25/50 table with every seat at
 *    exactly 5,000 and a 4,900 top-up on the first hand is already in there.
 *
 * The rule here is to record the *evidence* and derive only what the evidence
 * actually supports. Where a signal is missing the answer is `null` and the
 * caller says "unknown" — never a guess that later reads as a measurement.
 */

/** Where the hands were played. */
export type Site = 'stake.us' | 'stake.com' | 'unknown';

/**
 * Which currency was on the table.
 *
 * `sc` Stake Cash and `gc` Gold Coins are the stake.us pair; `real` is
 * stake.com's crypto balance. `null` means nothing on screen said so.
 */
export type Currency = 'sc' | 'gc' | 'real' | null;

export interface Venue {
  site: Site;
  currency: Currency;
  /** How the currency was decided, so a wrong call can be traced rather than guessed at. */
  currencyVia: 'frame-path' | 'page-wallet' | 'site' | null;
  /** What the host page's own currency switch said, verbatim, when it was read. */
  walletMarker?: string | null;
  /**
   * The table is not playing for anything redeemable, as far as can be told.
   * True for Gold Coins. Null when the currency is unknown — "we do not know"
   * is a different claim from "it is real money".
   */
  playMoney: boolean | null;
  /** Kept verbatim so a later, better rule can be applied to old sessions. */
  pageUrl: string | null;
  frameUrl: string | null;
}

/**
 * The host page decides the site. This is the one signal that cannot be
 * confused with a user setting, because it is the page the debugger is
 * actually attached to.
 */
export function siteOf(pageUrl: string | null): Site {
  if (!pageUrl) return 'unknown';
  // Match the host only. A path or query containing the other site's name —
  // an affiliate link, a redirect parameter — must not decide this.
  const host = /^[a-z]+:\/\/([^/?#]+)/i.exec(pageUrl)?.[1]?.toLowerCase() ?? '';
  if (/(^|\.)stake\.us$/.test(host)) return 'stake.us';
  if (/(^|\.)stake\.com$/.test(host)) return 'stake.com';
  return 'unknown';
}

/**
 * The currency, from the provider's own frame path where it says so.
 *
 * The white-label client is served from a path segment naming the wallet —
 * `sk-play.poker-server.com/stakepokersc/d/?…` is the Stake Cash room. The
 * host rotates (see the frame-domain note) and the rotated form
 * `skp223817.org/d/?…` carries no segment at all, so this is a bonus signal
 * rather than a dependable one: absent means unknown, never "the other one".
 *
 * On stake.com there is a single real-money balance, so the site settles it.
 */
export function currencyOf(
  pageUrl: string | null,
  frameUrl: string | null,
  walletMarker: string | null = null,
): Pick<Venue, 'currency' | 'currencyVia'> {
  const path = frameUrl ?? '';
  // Anchored on the path segment, not a substring anywhere in the URL, so a
  // query parameter that happens to contain "gc" cannot decide it.
  if (/\/stakepoker(sc|gc)\b/i.test(path)) {
    const which = /\/stakepoker(sc|gc)\b/i.exec(path)![1].toLowerCase();
    return { currency: which === 'sc' ? 'sc' : 'gc', currencyVia: 'frame-path' };
  }
  if (siteOf(pageUrl) === 'stake.com') return { currency: 'real', currencyVia: 'site' };
  // The Gold Coin room is served with NO path segment at all — seen live on
  // 2026-12-01: Stake Cash at `sk-play.poker-server.com/stakepokersc/d/`, Gold
  // Coins at `sk-play.poker-server.com/d/` on the same host. So on stake.us the
  // frame path can say "Stake Cash" and can never say "Gold Coins", and a
  // 100/200 Gold Coin session was recorded with the currency unknown. The host
  // page's own currency switch is what says it.
  if (siteOf(pageUrl) === 'stake.us') {
    const fromPage = currencyFromWallet(walletMarker);
    if (fromPage) return { currency: fromPage, currencyVia: 'page-wallet' };
  }
  return { currency: null, currencyVia: null };
}

/**
 * The currency named by the host page's currency switch.
 *
 * `marker` is the switch's test id and its label, joined — for example
 * `in-game-currency-gold GC`. Both are read as words; when they name one
 * currency that is the answer, and when they name both or neither it is
 * unknown.
 */
export function currencyFromWallet(marker: string | null): 'sc' | 'gc' | null {
  if (!marker) return null;
  const words = marker.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const gold = words.includes('gc') || words.includes('gold');
  const cash = words.includes('sc') || words.includes('sweeps') || words.includes('sweepstakes') || words.includes('cash');
  if (gold === cash) return null;
  return gold ? 'gc' : 'sc';
}

export function venueOf(pageUrl: string | null, frameUrl: string | null, walletMarker: string | null = null): Venue {
  const site = siteOf(pageUrl);
  const { currency, currencyVia } = currencyOf(pageUrl, frameUrl, walletMarker);
  return {
    site,
    currency,
    currencyVia,
    walletMarker,
    playMoney: currency === null ? null : currency === 'gc',
    pageUrl,
    frameUrl,
  };
}

/**
 * A table that does not look like it is playing for real money, judged on the
 * shape of the game rather than on any label.
 *
 * Independent of `venueOf` on purpose: it is the backstop for the case the
 * URL cannot settle. The signature that is already in the corpus is a table
 * whose blinds are orders of magnitude above anything the fleet plays and
 * whose seats all sit at a suspiciously round number.
 *
 * Deliberately conservative — it only fires on stakes far outside the band the
 * fleet actually plays (0.01/0.02 up to 1/2), because a false positive here
 * would discard real hands.
 */
export function looksLikePlayMoney(bigBlind: number, stacks: number[]): boolean {
  if (!(bigBlind > 0)) return false;
  if (bigBlind <= 2) return false;
  const real = stacks.filter((s) => s > 0);
  if (real.length < 3) return false;
  // Every seat sitting at exactly the same round number is a lobby handing out
  // chips, not players who bought in at sizes of their own choosing.
  const identical = real.every((s) => Math.abs(s - real[0]) < 1e-9);
  return identical && real[0] >= 1000;
}
