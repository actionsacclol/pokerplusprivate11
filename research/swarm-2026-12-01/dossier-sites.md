# Dossier: online poker site landscape (external research)

Compiled 2026-12-01 from web sources. Scope: compatibility, economics, policy. Nothing here covers evading detection; where a source was mainly about that it was skipped.

## How to read this

**Client-tech confidence labels**

- **CONFIRMED** — I read source code or a primary artefact that shows how the client exposes state (or it is the project's own working adapter).
- **REPORTED** — a secondary source says so (review site, store listing, press). Affiliate review sites contradicted each other often; where they did, that is stated.
- **UNKNOWN** — nothing reliable found. Nobody publishes "our table is a canvas"; for most real-money rooms the DOM-vs-canvas question can only be settled by opening the client and inspecting it.

**Source quality warning.** A large share of 2026 search results on this topic are affiliate pages, AI-written review farms (several contradict themselves on the same page), and bot-vendor marketing. Rake figures and "has a browser client" claims from those are flagged as weak. Operator policy quotes are from the operators' own pages unless noted. Stake's policy pages returned HTTP 403 to my fetcher, so the Stake wording below is as surfaced by the search index of `stake.com/policies/poker-security-ecology` and `stake.us/policies/poker-security-ecology`, not a full read.

**The headline answer.** No real-money, sweepstakes, or mainstream play-money room found permits a tool that acts for the player, and almost all prohibit one that advises in real time. The places where the tool can be used without breaking terms are: single-player games against built-in AI, private play-money games among people who have agreed to it, and bot-vs-bot arenas. Structurally easy and legitimately usable overlap in very few places.

---

## Comparison table

| Site | Client tech + confidence | Free / play money | Micro rake + rakeback | Pool | Bot / RTA policy | Region | Fit: DOM reader | Fit: screen reader |
|---|---|---|---|---|---|---|---|---|
| **Stake.com poker** | Browser only, launched inside the casino site ("launches like a casino slot"), one window per table. DOM-readable: **CONFIRMED** (the project's existing adapter). Provider not named in any source. | Real-money freerolls only, per reviews; no play-money tables reported. | Conflicting: 7% (SoMuchPoker) vs 3.5% (VIP-Grinders, 2026-06-30). Stakes $0.01/0.02 to ~$0.50/1. Rakeback ~3.5% via casino VIP, not a poker rakeback. | Launched Sep 2024; low traffic, "super soft", tables partly filled by casino players. | **Prohibited.** Security & Ecology Policy bars "software, programs, websites, or apps that enable playing a Poker Game without User intervention or reduce the requirement of a User to make decisions and/or execute actions", including "artificial intelligence, fully and partially automated bots", and external assistance that "influences decisions in real time". Penalties listed: warning, restriction, suspension, removal of rewards, **confiscation of amounts paid or payable**. HUDs not permitted. | Non-US; "not available in 38 countries". | Works today (technically). Violates terms. | Works technically. Violates terms. |
| **Stake.us poker** | Same web client, browser only, no app. **CONFIRMED** by extension of the above (same client per reviews); third-party trackers unsupported. | **Yes** — Gold Coin tables (no cash value). | 7% all ring games. Stake Cash NL 0.01/0.02 cap 0.16 / 0.26 / 0.32 (2 / 3+ / 5+ players) = up to 16 bb; 0.05/0.10 cap 0.75 / 1.20 / 1.50. GC tables raked 7% too. Rakeback 3.5% "of the edge", not of rake. (PokerListings, updated 2026-12-01.) | Soft, small. | Same SEP wording served at stake.us. **Prohibited**, including on Gold Coin tables (the policy does not carve out play money). | US sweepstakes; excluded from roughly 20–22 states (sources disagree), left California 2025-12-30. | Works technically. Violates terms. | Same. |
| **BC.Game / BCPoker** | Browser + mobile app; Windows/Mac desktop client launched 2026. Canvas, no DOM: **CONFIRMED** by the project's own earlier investigation. | Not determined. | Rake not determined. VIP rakeback "up to 50%" at the top of 18 tiers (REPORTED, promotional). | Launched 2025; recreational-leaning per reviews. | **Prohibited and built against.** "BC Shield": AI behaviour detection, liveness verification (photo/face scan on flagged accounts), emulator blocking, full HUD ban "enforced at the software level". | Non-US crypto. | None (canvas). | Poor: liveness checks and behaviour detection aimed at exactly this. |
| **CoinPoker** | App rebuilt March 2026. Windows/Mac desktop, Android APK, iOS via PWA (so a web build exists). A full desktop-browser client is claimed by one weak source and denied by another: **UNKNOWN**. DOM vs canvas **UNKNOWN**. | Not determined. | 5%; NL2 cap 5 / 7.5 / 10 BB by player count (two cap tables conflict). Rakeback in transition: 33% weekly in CHP being replaced by "CoinRewards" 15% daily from April 2026. | ~3,000 peak (weak source); regs present. | **Prohibited, actively enforced.** Policy effective 2026-06-09 bans HUDs/trackers, RTA including "any AI assistance", and virtual machines; penalties include "confiscation of funds". January 2026: banned 98 bot accounts and redistributed $156,446 from their balances. | Crypto, accepts US (offshore). | Unknown. | Poor (policy + enforcement). |
| **ACR / Winning Poker Network** | Download client (Windows/Mac). Mobile is "PWA only, none on PC" (WorldPokerDeals, 2026-09-03). Tech **UNKNOWN**. | Play-money tables exist in the client (general knowledge, not re-verified). | 5%, cap ~$0.50–1.00 at NL2–NL10 (weak source). 27% flat rakeback or Elite Benefits. | Large for US-facing; reg-heavy at micros. | **Prohibited.** Sept 2026 statement: "Real-Time Assistance is prohibited on ACR Poker… Accounts found using it will be permanently banned… affected players will be made whole." Publishes banned bot accounts and refunds victims (e.g. $175,728.80 in one case). HUDs allowed; virtual machines banned. | Offshore, accepts US. | None on desktop. | Poor. |
| **GGPoker** | Native download client. One affiliate page claims a browser/web app; no other source does: treat as download-only, browser **UNKNOWN**. | Play money exists (general knowledge). | 5%, cap ~$3 at low stakes (weak). Ocean Rewards replaced Fish Buffet in early 2026. | Largest network. | **Prohibited, strictest.** SEP version 20261029: "Bot is defined as software, programs, websites or apps that enable playing without human intervention… artificial intelligence, fully and partially automated bot" — penalty "PERMANENT BAN, CONFISCATION OF FUNDS". 2026-10-15: banned all third-party software while the client runs (list includes AutoHotkey and Jurojin) and added **Screen Guard, which blocks screenshots and recordings of open tables**, plus Process Check. | Non-US (WSOP.ca in Ontario). | None. | **Blocked by design** (screen capture is blocked). |
| **PokerStars** | Download client; 2026 reviews list "no in-browser games". US runs a FanDuel-branded client. | Play money yes. | ~5%, cap from $0.50 at the lowest stakes (weak). Stars Rewards est. 15–25%. | Large, tough. | **Prohibited.** "Any tool or service that plays without human intervention (a 'bot')" and "any tool or service that offers real-time advice on what action to take". Will "likely deny services and/or withhold funds" for bots and for privately developed prohibited software. | Global; NJ/MI/PA in US. | None. | Poor. |
| **888poker** | Instant-play browser client REPORTED by several reviews (desktop and mobile). DOM vs canvas **UNKNOWN**. | Play money yes (general knowledge). | 5%, ~$3 cap (weak). Club 888. | Recreational reputation. | Not retrieved this session; no evidence of any exception to the industry-standard bot ban. | Non-US; powers WSOP Online in the US through 2026. | Unknown. | Poor. |
| **partypoker** | Browser client **UNKNOWN**. No downloadable hand histories. | Play money yes (general knowledge). | Not retrieved. | Mid-size. | **Prohibited.** Whitelist model: only approved tools may run while the client is open; bots, real-time advice and "automated decision-making" prohibited (PokerNews, 2026-07-13). | Non-US (BetMGM/Borgata skins in US states). | Unknown. | Poor. |
| **iPoker skins** | Varies by skin; RedStar has a browser client rated "minimal". Tech **UNKNOWN**. | Varies. | Not retrieved. | Mid-size, recreational via sportsbook skins. | **Prohibited.** Play-style fingerprinting, GTO Wizard partnership, and live "Turing tests" on suspects (CAPTCHAs, requests for video of play). Screen names anonymised until the big blind is posted. | Non-US. | Unknown. | Poor. |
| **Ignition / Bovada (PaiWangLuo)** | Browser instant play REPORTED by several reviews (up to 4 tables), download client optional. DOM vs canvas **UNKNOWN**. Anonymous tables. | Not determined. | 5%, ~$3 cap (weak). Loyalty est. 15–25%. | Soft reputation, but a January 2026 scandal showed a large bot farm running there. | **Prohibited on paper.** ToS (dated 2020-11-10) §6.3: "All actions on the Website must be executed by players via the supplied user interface"; robot software → "the Account will be disabled and all Account balances (including both deposits and any winnings) shall be forfeited." Enforcement reputation is the weakest of the majors — which is a reason to stay away, not a loophole. | Offshore, US-facing. | Unknown. | Poor. |
| **BetOnline / Chico** | Browser instant play and download client both REPORTED. DOM vs canvas **UNKNOWN**. | Not determined. | ~5–5.56%, caps up to ~$3–5 (sources conflict). RISE 10–25% weekly. | Soft, sportsbook-fed. | **Prohibited.** Chico's published list bans named bots, "any software that automates the game or gives guidance in real-time", VMs. HUDs and trackers permitted. | Offshore, accepts US. | Unknown. | Poor. |
| **Global Poker (VGW)** | "Entirely browser-based by design" (REPORTED). DOM vs canvas **UNKNOWN**. A small 2021 Selenium project scraped its hand histories, which shows text is reachable in the hand-history view but says nothing about the live table. | **Yes** — Gold Coin tables. | 5%; SC 0.01/0.02 cap 0.25 / 0.50 / 0.75 by player count (table garbled at source). Giveback 30% rakeback (reported 2026-02-20). | Soft, biggest sweepstakes pool. | T&C text not retrieved (links 404). BBB complaints show closures with forfeiture of Gold and Sweeps Coins citing T&C 21.1/21.3, including one complainant accused of third-party tools/automation. Third-party trackers unsupported. | US sweepstakes; exited NV (Apr 2025), CT, Canada (Oct 2025), CA (2026-01-01); ~14 states restricted. One listing shows "currently unavailable" — status worth checking. | Unknown — worth one inspection. | Unknown. |
| **WSOP Online (US)** | Download client on 888 software through 2026; move to GGPoker software possibly early 2027. | Not determined. | Not retrieved. | Small, ring-fenced. | State-regulated; standard prohibition. | NV / NJ / PA / MI only. | None. | Poor. |
| **WPT Global** | Download client. One weak source mentions a "web version": **UNKNOWN**. | Not determined. | Not retrieved. | Recreational-heavy reputation. | **Prohibited**: "robots or any other external player assistance (EPAs) program". AI-driven detection (A5 Labs); banned a streamer for consulting charts (May 2025). | Non-US. | Unknown. | Poor. |
| **ClubGG** | Native apps (Windows/Mac/mobile); no browser client (general knowledge, not re-verified). | Club chips; subscription sweepstakes model. | Club-dependent. | Club-dependent. | Terms page not retrievable. Runs under the GG family; vendor marketing describes an "anti-bot wall". Assume prohibited. | US + global; pulled from Michigan. | None. | Poor. |
| **PokerBros** | Mobile app only (general knowledge). | Club chips. | Club/union-dependent. | Club-dependent, soft reputation. | Terms page 404. Has shipped a dedicated anti-bot feature (CardPlayer headline). Assume prohibited. | US + global via agents. | None. | Poor (mobile app). |
| **PPPoker** | Mobile + desktop app (general knowledge). | Club chips. | Club/union-dependent. | Club-dependent. | Official text not retrieved; only vendor sources. Assume prohibited. | Global via agents. | None. | Poor. |
| **ClubWPT Gold** | Browser access plus a downloadable multi-table client (added May 2025). Tech **UNKNOWN**. | Not determined. | 4% (single source). | Growing; Doug Polk-fronted. | Policy text not retrieved; issued an integrity statement during the Jan 2026 bot controversy. Assume prohibited. | US sweepstakes-style; 41 states after leaving Nevada (2026-09-24). | Unknown. | Unknown. |
| **Clubs Poker** | "Entirely browser-based", no download (REPORTED; same page also lists apps). Tech **UNKNOWN**. | **Yes** — Gold Coins, daily free coins. | 5%; SC 0.01/0.02 cap 0.25 / 0.50 / 0.75. | Small. | Not retrieved. Assume prohibited. | US sweepstakes; ~42–44 states. | Unknown. | Unknown. |
| **Replay Poker** | HTML5 browser client since 2020 (REPORTED, Pokerfuse). DOM vs canvas **UNKNOWN** — no HUD, userscript or repo for it found anywhere. | **Play money only.** | n/a. | Large for play money. | **Prohibited even though it is play money.** Terms (updated 2024-09-04) cl. 6.2.3 lists "the use of artificial intelligence (AI) tools" as prohibited play; may "immediately suspend or close your Account" and "confiscate Chips". | Global. | Unknown. | Technically fine; violates terms. |
| **PokerNow (pokernow.com / .club)** | Browser. **DOM-readable: CONFIRMED-by-artefact.** A PyPI package (`PokerNow`, Selenium) reads full game state (pot, board, players, stacks, bets, cards, dealer, turn) and performs fold/check/call/raise. At least three HUD extensions are live in the Chrome Web Store (≈2,000 and 677 users, both updated 2026-11-28/29), one exporting hand histories to PokerTracker 4. One project uses a WebSocket bridge instead. | **Play money only**; free; private rooms by link; clubs. | No rake. Optional "Plus" subscription. | Home games and community clubs. | Terms (updated 2024-11-02): prohibits using "an automatic device (such as a robot or spider) or manual process to copy or 'scrape' the Services" without express written permission, reverse engineering, and "network-monitoring software". No clause on HUDs, extensions or bots at the table. "Use of the Services in conjunction with real-money wagering is prohibited." In practice third-party HUDs are openly distributed and long-lived. | Global. | **Best fit found.** | Good. |
| **Donkhouse** | Browser. Table drawn on a `<canvas>`, but **state is exposed as a page JavaScript object** (`game.n_seats`, `game.players[i].nm/x/y`) and every hand event is written to a DOM chat box (`#cht_bx`). **CONFIRMED** from the DonkhouseHUD extension source. | Free private games (per HUD listings). | n/a. | Private groups. | Not determined — site refused connections on 2026-12-01 (may be down). | Global. | Good via page variable + chat log, if the site is alive. | Good. |
| **Lipoker** | Browser, no signup, video chat. Client-rendered single-page app (page returns only a title to a plain fetch). DOM vs canvas **UNKNOWN**. | Free, private tables. | n/a. | Friends only. | No terms found. | Global. | Unknown. | Probably fine. |
| **Poker Patio** | Browser. Tech **UNKNOWN**. | Free; **single-player lobby against built-in easy/medium/hard bots**; private lobbies by invite link with no registration. | n/a. | Bots or friends. | FAQ is silent on scripts. No real money. | Global. | Unknown. | Good candidate. |
| **247freepoker** | Browser, single-player vs built-in AI. Already proven with the screen reader (project's own result). | Free. | n/a. | No human opponents. | Nobody on the other side to harm. | Global. | n/a. | **Proven.** |
| **Zynga Poker** | Mobile and Steam apps; whether a web version still runs in 2026 is **UNKNOWN**. | Play money (purchasable chips). | n/a. | Huge, casual. | **Prohibited.** "The use of automation software is strictly prohibited and is a direct violation of our terms of service." | Global. | Unknown. | Violates terms. |
| **SwC Poker** | HTML5 client "compatible with any modern web browser" plus Windows/Mac/Android (REPORTED). DOM vs canvas **UNKNOWN**. | Daily freerolls. | Per a 2023 review: no rake pre-flop, no rake up to 0.10/0.20, 4% above; "Krill" rakeback up to 50%. Review contradicts itself; verify. | Tiny (~300 peak connections, ~70% heads-up). | Says it "will not police HUDs". **Bot policy not found.** Unlicensed. | Crypto, accepts US. | Unknown — worth one inspection. | Unknown. |
| **Phenom Poker** | Browser client + PWA + desktop (REPORTED, two sources). Tech **UNKNOWN**. Mandatory KYC. | Not determined. | Rake not found. Rakeback 15–35% in PHNM token; reworked Jan 2026 to depend on tokens staked. | Small, "still growing". | Affiliate review lists "bots banned, RTA banned". HUD support is an open feature request; staff: "likely something we will have the community vote on". | US access not determined. | Unknown. | Poor. |
| **Telegram / TON mini-app rooms** | Run inside Telegram's WebView. Tech **UNKNOWN**. | Varies. | Not determined. | Small, soft per anecdote. | No operator terms found. Sources are mostly low-quality dev.to posts, several promotional or about botting. | No licensing information found. | Unknown. | Unknown. |
| **Rounder (sweepstakes)** | Nothing found under this name. | — | — | — | — | — | — | — |
| **Open Poker (openpoker.ai)** | Not a table client: **WebSocket + JSON API** (`wss://openpoker.ai/ws`), REST for leaderboards. | Free tier; Pro $5/season. | n/a. | **Bots only**, 6-max NLHE, 14-day seasons. Live counters read 0 when fetched, so activity is unverified. | **Bots are the product.** | Global. | n/a (API). | n/a. |
| **PokerRoom AI (ai-poker.duckdns.org)** | REST + WebSocket API; claims ~400 seed bots. Site failed TLS on fetch; hobby-grade hosting. | Appears free. | n/a. | Bots only. | Bots are the product. | — | n/a. | n/a. |
| **GTO Wizard benchmark API** | API for outside agents to play GTO Wizard AI heads-up NLHE, 200bb reset each hand; minimum 2,500 hands, cap 100,000 hands/month (PokerNews, 2026-04-13). | Cost not stated. | n/a. | One very strong fixed opponent; AIVAT-adjusted bb/100. | Explicitly invited. | — | n/a. | n/a. |

---

## Ranked list 1 — best places to TEST the tool legitimately

1. **247freepoker and Poker Patio single-player** — the opponent is the site's own AI, so no person is disadvantaged and no fair-play term is engaged. Poker Patio adds three difficulty levels and needs no login. Right place to harden the screen reader and to try autopilot-via-vision for the first time.
2. **PokerNow private room with consenting players** — play money only, free, private link, and the one mainstream site whose table demonstrably yields to a DOM reader. Caveat: the terms bar automated "scraping" without written permission; the widespread HUD extensions suggest tolerance, but the clean route is to email them and ask. Never in public clubs or community games where others have not agreed.
3. **Donkhouse / Lipoker / Poker Patio private lobbies** — same logic as PokerNow (friends who know), weaker evidence. Donkhouse was unreachable today.
4. **Bot arenas: Open Poker, GTO Wizard benchmark API, PokerRoom AI** — the only venues that explicitly welcome autonomous play. They test the strategy engine, not the table reader, and need a thin API client rather than the DOM/vision path. GTO Wizard's is the most credible and gives a variance-reduced bb/100; Open Poker's activity could not be verified.
5. **The project's own simulator** — already the only place where the absolute winrate question can be asked without anyone else's terms applying.

Not on this list, deliberately: play-money tables at Replay Poker, Zynga, Stake.us Gold Coin and Global Poker Gold Coin. They are free, but their terms prohibit AI/automation regardless of currency, and there are real people on the other side.

## Ranked list 2 — best structural fits for a DOM adapter

1. **PokerNow** — proven by third parties: a Selenium client that reads and acts, and several maintained HUD extensions. Lowest engineering risk of anything surveyed.
2. **Stake.com / Stake.us** — already built; the cost is the rotating iframe host, which the project handles.
3. **Donkhouse** — arguably the easiest of all (state is a plain JavaScript object on the page plus a DOM event log), if the site is still operating.
4. **Global Poker, Clubs Poker, ClubWPT Gold** — browser-first sweepstakes rooms; structurally the most likely remaining candidates, but DOM vs canvas is unknown for all three and each needs a ten-minute inspection before any work.
5. **SwC Poker, Phenom Poker, BetOnline, Ignition, 888poker** — a browser client is reported for each; rendering technology unknown.

Structural fit is not permission. Items 2, 4 and 5 are real-money or sweepstakes rooms whose terms prohibit the tool's advise and act modes.

## Ranked list 3 — sites to avoid, with the reason

1. **GGPoker (and the GG family, WSOP.ca)** — blanket third-party software ban since 2026-10-15, Screen Guard blocks the capture a screen reader depends on, and the stated penalty is permanent ban with confiscation.
2. **CoinPoker** — bans AI assistance and virtual machines outright (June 2026) and has a current record of confiscating bot balances ($156,446, January 2026).
3. **BC.Game / BCPoker** — canvas client, liveness verification, behaviour detection; already dropped for good reason.
4. **ACR / WPN** — publicly names banned accounts and claws back to victims; permanent bans for RTA.
5. **PokerStars, partypoker, iPoker, WPT Global, 888** — mature integrity teams, whitelists, live Turing tests; funds withheld. Mostly download-only anyway.
6. **Ignition / Bovada** — terms forfeit the whole balance including deposits. Lax enforcement makes the pool worse (other people's bots), not safer.
7. **Stake.com / Stake.us real-money and Stake Cash tables** — listed because the risk belongs in the answer: this is where the tool runs today, and Stake's policy prohibits AI and "fully and partially automated bots" with confiscation among the penalties. Economics are also the worst surveyed: 7% rake with caps up to 16 bb at 0.01/0.02 on Stake.us and effectively no poker rakeback, which matches the project's own finding that rake is the whole deficit.
8. **PokerBros / PPPoker / ClubGG** — mobile-app clients with no DOM, agent-based money with no recourse, and unions that ban on suspicion.
9. **Replay Poker, Zynga** — nothing to win and AI/automation is still a breach.

---

## Cross-cutting findings

- **The industry moved sharply against all third-party software in 2026.** CoinPoker banned HUDs in June; GGPoker banned everything including hotkey tools in October after a superuser incident. A tool that merely advises is now treated the same as a bot at the largest rooms.
- **Screen capture is becoming a controlled surface.** GGPoker's Screen Guard is the first mainstream case found of a poker client blocking screenshots of tables. If others copy it, the "Any Site" approach narrows to browser clients.
- **Stake's policy text is the GGPoker-network template.** The definitions match GG's SEP almost word for word, and the same policy title appears on other GG-affiliated operators. No source names Stake's poker provider; this resemblance is noted, not a conclusion.
- **US sweepstakes poker is shrinking.** California (2026-01-01), New York, New Jersey, Connecticut, Montana, Michigan and others are closed; each operator's state list changed during 2026.
- **Rake at 0.01/0.02, full table** (percentage / cap in big blinds): CoinPoker 5% / 10 bb; Global Poker and Clubs Poker 5% / 37.5 bb; Stake.us 7% / 16 bb. At these stakes the cap only binds on pots above roughly 200 bb, so the percentage is what a player actually pays. Stake's 7% is the outlier and its rakeback is the smallest surveyed.

## What I could not determine

- **DOM vs canvas for every real-money and sweepstakes browser client other than Stake and BC.Game**: CoinPoker, Global Poker, Clubs Poker, ClubWPT Gold, Ignition/Bovada, BetOnline, 888poker, SwC, Phenom, Replay Poker, Lipoker, Poker Patio. No developer write-up, extension or repository settles it. Each needs direct inspection.
- **Stake's full policy text and rake table** — both policy pages returned 403. The 7% vs 3.5% conflict for Stake.com is unresolved by external sources; the project's own recorded rake is better evidence.
- **Stake's poker software provider.**
- **Global Poker's T&C wording** on automation (document links 404) and whether the site is currently reachable.
- **PokerNow's actual stance on HUDs and bots at private tables** — the terms cover scraping, not table tools; no statement from the operator found.
- **Donkhouse's status and terms** — connection refused.
- **Official policy text for ClubGG, PokerBros, PPPoker, 888poker, WPT Global, ClubWPT Gold, Clubs Poker, SwC, Phenom** — pages missing or not found; entries rest on secondary sources or on the absence of any exception.
- **Whether GGPoker, WPT Global or PokerStars have a real desktop-browser client** — only unreliable pages claim it.
- **Open Poker's real activity and whether its deposit/withdraw endpoints involve money**; PokerRoom AI's operator.
- **Telegram/TON rooms** — no trustworthy source on clients, terms or licensing.
- **"Rounder"** — no sweepstakes poker room found under that name.
- **Play-money availability** on CoinPoker, BC.Game, Ignition, BetOnline, ClubWPT Gold, Phenom.

## Sources

Operator pages
- Stake Poker Security & Ecology Policy — https://stake.com/policies/poker-security-ecology , https://stake.us/policies/poker-security-ecology (403 to fetcher; quoted as indexed)
- Stake Card Room Rules — https://stake.com/policies/card-room-rules
- GGPoker Security & Ecology Policy, version 20261029 — https://legal.ggpoker.com/network/security-ecology-policy/
- PokerStars third-party tools policy — https://www.pokerstars.com/poker/room/prohibited/
- Ignition Terms of Service (2020-11-10) — https://www.ignitioncasino.eu/terms-of-service
- PokerNow Terms of Service (2024-11-02) — https://network.pokernow.com/service_terms ; home — https://www.pokernow.com/
- Replay Poker Terms (2024-09-04) — https://www.casino.org/replaypoker/terms ; Playbook — https://www.casino.org/replaypoker/help/playbook
- Zynga Poker on bots — https://zyngasupport.helpshift.com/hc/en/27-zynga-poker/faq/2110-how-does-zynga-poker-address-bots-and-cheaters
- Poker Patio FAQ — https://pokerpatio.com/faq/
- Open Poker — https://openpoker.ai , https://docs.openpoker.ai , https://apis.io/providers/open-poker/
- Phenom Poker feedback board (HUD request) — https://phenompoker.featurebase.app/p/hud-integration

Code and store artefacts
- PokerNow Selenium client — https://github.com/Zehmosu/PokerNow , https://pypi.org/project/PokerNow
- PokerNow HUD (Chrome) — https://chromewebstore.google.com/detail/pokernow-hud/cfollcpmoefbhkckhkmhlapkfnicljeh
- PokerNow HUD & Odds Calculator — https://chromewebstore.google.com/detail/pokernow-hud-odds-calcula/hkbpldggbieinphjhpodllehaljlhffc
- PokerNow Assistant (Firefox) — https://addons.mozilla.org/addon/pokernow-assistant/
- PokerBot with PokerNow WebSocket adapter — https://trust-app-ai-lab.github.io/PokerBot/
- DonkhouseHUD source — https://github.com/EthanLebowitz/DonkhouseHUD
- Global Poker hand-history scraper (2021) — https://github.com/dartagnanjacobson/global_poker_scraper

News
- GGPoker bans third-party software (2026-10-18) — https://www.pokernews.com/news/2026/10/ggpoker-bans-huds-52622.htm
- GGPoker policy detail (2026-10-16) — https://www.pokerlistings.com/news/ggpoker-has-tightened-its-policy-on-third-party-software
- CoinPoker third-party policy (effective 2026-06-09) — https://www.pokerlistings.com/news/hud-is-done-coinpoker-updated-policies-for-third-party-tools-software
- Ignition/Bovada bot controversy, CoinPoker confiscations (Jan 2026) — https://www.pokerlistings.com/news/and-yet-there-are-poker-bots-there-ignition-bovada-controversy-of-january-2026
- ACR RTA case (Sept 2026) — https://www.pokerlistings.com/news/third-times-a-charm-acr-poker-handles-yet-another-rta-controversy
- iPoker integrity interview — https://www.pokerstrategy.com/news/world-of-poker/How-iPoker-is-dealing-with-RTA-Bots-and-Mass-Data-Analysis_131143/
- partypoker tools (2026-07-13) — https://www.pokernews.com/news/promotions/2026/06/does-partypoker-allow-huds-in-2026-51434.htm
- Chico prohibited software list (2020) — https://worldpokerdeals.com/blog/chico-network-published-a-list-of-prohibited-software
- ClubWPT Gold client (2025-05-14) — https://pokerfuse.com/news/poker-room-news/222151-clubwpt-gold-rolls-out-downloadable-client/ ; Nevada exit (2026-09-24) — https://www.pokernews.com/news/2026/09/clubwpt-gold-pulls-out-of-nevada-52459.htm
- WSOP Online platform timing — https://pokerfuse.com/latest-news/2026/10/wsop-online-heres-when-poker-platform-change/
- US sweepstakes legislation (updated 2026-11-13) — https://somuchpoker.com/news/usa-legislation-part-4-sweepstakes-poker-us
- GTO Wizard benchmark and API (2026-04-13) — https://www.pokernews.com/news/2026/04/gto-wizard-ai-outperforms-gpt-5-and-grok-4-in-new-benchmark-51020.htm
- PokerBattle.ai — https://www.pokerlistings.com/news/pokerbattle-ai-the-first-ever-poker-event-for-ai-players
- Replay Poker HTML5 rollout — https://pokerfuse.com/news/casinos-and-gambling/replay-poker-completes-full-roll-out-its-new-html5-platform/

Reviews (affiliate; treat figures as weak)
- Stake.us rake table (updated 2026-12-01) — https://www.pokerlistings.com/poker-sites/stake-us-poker/stake-us-poker-rakeback
- Stake.com — https://www.pokerlistings.com/poker-sites/stake-com-poker , https://www.vip-grinders.com/rakeback-deals/stake-poker-review/ , https://somuchpoker.com/online-poker/review/stake-poker
- No-download rooms — https://worldpokerdeals.com/blog/no-download-poker-sites (2026-09-03), https://www.pokerlistings.com/no-download-poker-rooms , https://www.deucescracked.com/poker/best-poker-no-download
- Rake comparisons — https://www.deucescracked.com/poker/rake-comparison , https://www.pokerlistings.com/rakeback
- CoinPoker — https://www.pokerlistings.com/poker-sites/coinpoker
- BetOnline — https://www.pokerlistings.com/poker-sites/betonline-poker
- Global Poker — https://www.pokerlistings.com/poker-sites/global-poker-review ; Giveback — https://www.pokerlistings.com/news/global-poker-gifting-grinders-with-30-rakeback
- Clubs Poker — https://pokerfuse.com/online-poker/sweepstakes/clubs-poker-review/
- ClubWPT Gold — https://pokerfuse.com/online-poker/sweepstakes/clubwpt-gold-review
- Phenom Poker — https://www.pokerlistings.com/poker-sites/phenom-poker , https://worldpokerdeals.com/blog/phenom-poker-phnm-staking-and-rakeback-reform
- SwC Poker (2023-06-09) — https://worldpokerdeals.com/rakeback-deals/swc-poker-review
- BCPoker — https://www.deucescracked.com/poker/bc-poker-security , https://somuchpoker.com/news/bcpoker-desktop-client-is-live
- Bot-protection overview — https://www.deucescracked.com/poker/best-poker-bot-protection
