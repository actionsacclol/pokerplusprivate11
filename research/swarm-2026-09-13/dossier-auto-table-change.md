# Dossier: auto table changing — engineering feasibility and design

Swarm 2026-09-13, lens: table changing. Companion: `dossier-table-selection-data.md` (not yet written when this was; the interface it must satisfy is in §3.0).

**Headline.** The app can *see* one poker frame and *click* twelve labelled buttons inside it; it cannot navigate, join, leave, buy in, pick a seat, or read the Stake lobby, and every departure from the seat is a session-ending halt by design. A "stand up and tell me" stage is 3–4 engineer-days on the existing click path and keeps the no-money principle intact. Auto-join with a buy-in is 5–8 days and crosses that principle. Both sit on two unverified facts that one browser session settles: what the client's leave/sit controls are called, and whether Stake's 2026 "auto-seating" still lets a player choose a table at all. Two things weigh against building any of it first: the project's only replicated selection signal is *stake*, not table [measured], and Stake's own poker policy names "seating scripts" as a banned category [literature].

Method note: the Chrome extension was not connected in this session, so the live lobby inventory (question 2b) was **not done**; every stake.us/stake.com policy URL returned 403 to fetch, so policy wording is quoted from search-engine excerpts of the official pages. Nothing below is [observed-in-browser].

---

## 1. What the app can and cannot do today

All [read-in-code] unless tagged.

**Browser.** `chrome.ts` spawns a separate Chrome with `--remote-debugging-port` and its own profile, opened at `settings.tableUrl` (default `https://stake.us/casino/games/poker`). The human signs in and sits down in that window; `Browser.tsx` step copy says exactly that ("Join a table — the client loads in its own frame").

**CDP surface** (`cdp.ts`): `Target.setAutoAttach` (flatten), `Runtime.enable`, `Page.enable`, `Page.getFrameTree`, `Runtime.evaluate`, `Page.captureScreenshot`. No `Page.navigate`, no `Target.createTarget/closeTarget`, no `Input.*`. Every click is `el.click()` dispatched by a script evaluated inside the poker iframe (`actions.ts` `pressButton`). One consequence worth knowing: `session.evaluate(src, {})` addresses the *page's* default world, i.e. the Stake lobby DOM is reachable on the socket the app already holds, and `location.assign(...)` from there is navigation — the capability exists, nothing uses it [inference from `evaluate()`'s "omitted contextId means the session's default world"].

**Frame discovery** (`stakeTable.ts`): `connect()` attaches to the first page target matching the host regex, preferring URLs containing `/poker/` ("having the lobby and a table open at once is normal"); `findFrame()` then wants a child target whose URL matches `TABLE_URL_SIGNATURE` (`/d/?…tableId=\d`) — see memory *poker frame domain rotation*. `session`, `frame`, `lastStake` are module singletons: one table, by construction.

**What the page-side extractor sees** (`extractor.ts`): `.r-seat` seats (name, `.player-cash`, bets, badges, cards, timer, dealer), board, pot, blinds via `.title/.value`, the action bar, presets, amount box, the "I'm Back" prompt, the player's own Sit-out toggle (**read, never clicked**), the deal-option prompt, the fold-confirm dialog, `tableId` from `location.href`, and `tables.total` = count of `.r-table-cards`. Two facts matter for this feature: (a) empty seats are detected by the text "Seat open" — the client renders click-to-sit placeholders inside the frame, so the sit/buy-in flow is at least partly in-client [inference]; (b) the client "can sit at several tables behind a tab strip" in one document, and because every query is document-wide, `read()` **blocks** when `tables.total > 1` ("multi-tabling needs each read scoped to its own table first").

**What it can click** (`actions.ts` `ActionPlan.action`): FOLD, CHECK, CALL, BET, RAISE, ALL-IN, OPEN, SIT-BACK, DEAL-ACCEPT/DECLINE, CONFIRM-CHECK/FOLD. Buttons are found by label regex (`labels.ts`) among `button, .button, .r-button, [class*="action-button"], [role="button"]`, label ≤ 24 chars. There is no LEAVE, JOIN, SIT-OUT or ADD-CHIPS, and **no record anywhere in the corpus of what those controls are called**: `DomTable.buttons` keeps only `ACTION_RE` matches, so `frames.jsonl` never captured the table chrome. The one existing instrument is the dry-run `probe` list (up to 40 button-selector matches with why kept/dropped) — enough to inventory the visible controls in an afternoon.

**Halts that a table change touches** (`autopilot.ts`): `seat-lost` after `HERO_MISSING_HALT = 12` passes without hero's name; `busted` after 3 confirmed zero reads between hands; `table-change` when `tableId !== sessionTableId`, when `chipsPerBB` moves for 3 passes, or when blinds are unreadable for 20 passes; bench-with-no-chips → `reconcileStack` → `busted` or `seat-lost` (memory *bench is not proof of a bust*); `sitOutRequested` → wait forever, never click. Stated principle, twice in comments: "The app does not buy back in. That is a decision to put money on a table, and it stays a human one." SIT-BACK exists precisely because it moves no money. Between-hand stack rises ≥ 2bb are booked as `rebuy` events.

**Session model.** "A session is a measurement of one table at one stake" — a new table is a halt plus a manual Start. `recorder` writes `session-start` with `table`, `blinds`, `chipsPerBB`, `strategyHash`; `stop` carries `kind`. `RecordKind` has no table-leave/join.

**Alerting.** `halt()` → `logger.warn`, `note()` to the thought HUD, a screenshot snapshot, `push()` → renderer `toast.warn`. `grep "new Notification"` finds nothing; `discord.ts` is Rich Presence with fixed strings; the tray exists. A user who walked away learns nothing until they come back.

**Humanize** (`shared/poker/humanize.ts`): think-time model (marginality, pot pressure, fatigue over 90 min, warm-up 8 hands, tilt), poll jitter, breaks between hands (`breakEveryHands` default 0 = off; 20–90 s), session-shape trim (12%), cursor drift, feints, fold-timeouts (off). Nothing models dwell at a table or table changes.

**Net: today the app cannot choose, leave, join, buy in, pick a seat, or play two tables.** It can stand up only by halting and letting the human act.

---

## 2. The lobby

| Fact | Source | Tag |
|---|---|---|
| Nothing about the lobby is captured in the repo (no DOM dump, no frame, no note). `connect()` only knows it is a separate tab. | grep of `electron/ shared/ src/ research/` | [read-in-code] |
| Table iframe URL carries `tableId=` and `stakepokersc` on a rotating host; provider is EvenBet. | memory *poker frame domain rotation* | [measured] |
| Lobby labels show currency (GC/SC), seat count (6-max/9-max), buy-in min/max, straddle flag; SC cash from 0.01/0.02 to 2/5 (Hold'em); "many tables from 0.01 SC". | [thespike.gg](https://www.thespike.gg/reviews/stake-us/poker), [somuchpoker](https://somuchpoker.com/online-poker/review/stake-us-poker) | [literature] |
| Multi-table cap 6, cash and tournaments combined (stake.us); stake.com "maximum of six … recently lowered". | [cardplayer](https://www.cardplayer.com/online-poker/stake-us-review), [pokerfuse](https://pokerfuse.com/online-poker/international/stake-poker-review/) | [literature] |
| **"Auto-seating" new for 2026, which "eliminates waiting times and prevents experienced players from selecting tables."** | somuchpoker, cardplayer (via search excerpt) | [literature], unverified against the live client |
| Rake 7% on cash; caps vary by stake and player count. | pokerfuse, somuchpoker | [literature] |
| Ring games: join or leave any time if a seat is free; leaving with more than you bought in for restricts rejoining with less for ≥ 60 min ("going south"); seated players are expected to be dealt in more than they sit out, removal at discretion; a disconnected player facing action is folded. | [stake.us Card Room Rules](https://stake.us/policies/card-room-rules) via search excerpt | [literature] |
| No source — official or review — mentions avg pot, players/flop, hands/hour or a waitlist column for Stake's lobby. EvenBet's product pages advertise "Anti-Bot & Anti-Fraud Control" and an HTML5 client, no lobby stats. | [evenbeter.com](https://evenbeter.com/products/poker-platform-development/) | [literature] |

So the softness proxies the literature wants (players/flop, avg pot — `algo-exploit.md` §4) are **not known to be in the lobby**; if they are not, table quality can only be measured *after* sitting, from our own reads (`opponents.atTable()`, hand-history rosters). And if auto-seating is in force, "choose a table" collapses to "choose a stake", and the only selection move left is leave-and-re-roll — the exact behaviour PokerStars' SeatFinder was built to defeat [literature: [pokerfuse](https://pokerfuse.com/latest-news/2025/7/pokerstars-no-longer-lets-you-pick-table-low/)].

---

## 3. Design, in stages

### 3.0 Prerequisite: a DOM inventory (1 day)
Add `browser:controls` IPC that runs the existing `probe` in the poker frame **and** a labels-only sweep in the page default world, and store one lobby snapshot per session in `frames.jsonl`. Answers: leave/sit-out/add-chips labels and whether they sit behind a menu; whether join and buy-in happen in-frame or in Stake's page; whether a table or seat can be chosen at all. Files: `electron/ipc.ts`, `stakeTable.ts` (`inspectControls`), `Browser.tsx`. Everything below is priced assuming its answers are benign.

### Interface needed from the data dossier
```ts
interface TableQuality {
  score: number;        // [0,1], 0.5 = pool average; higher = softer
  confidence: number;   // [0,1], from hands observed per seat and roster stability
  handsObserved: number;
  fishSeats: number[];  // seats with VPIP > 40 over >= 30 hands (or the dossier's rule)
  reasons: string[];    // human-readable, written to the record
}
scoreTable(seats: OpponentView[], recent: HandEndLike[], dealtIn: number): TableQuality
```
Inputs already exist: `opponents.atTable(table)` (VPIP/PFR/labels, `hands`-gated), `hand-start` rosters and `act` streets (players-to-flop), `hand-end.potBB`. Pure function in `shared/tableQuality.ts`, unit-tested on the fleet corpus.

### Stage i — leave and alert (3–4 days)
- **Trigger**, evaluated only at a hand boundary (`turn === 'no-hand'`, `settlePendingAt === 0`, same gate as `maybeTakeBreak`): `score < θ` with `confidence ≥ c` for K consecutive boundaries, **or** every seat in `fishSeats` has left the roster and residual `score < θ'`. Hysteresis and a minimum dwell (§4) are part of the trigger, not an afterthought.
- **Mechanism**: new `ActionPlan.action = 'LEAVE'` clicking the client's leave control (label from 3.0; expect menu → Leave → possibly a confirm), via `stakeTable.clickLeave()`. Not the Sit-out toggle: it leaves the chips on the table, the loop treats a ticked box as the human's decision, and Card Room Rules remove players who sit out too much.
- **Loop change**: a `leaving` state so the following `heroIndex < 0` reads produce a new stop kind `table-left` instead of `seat-lost` after 12 passes. Record `table-leave { reason, score, confidence, handsAtTable, minutesAtTable, netBB, fishLeft: boolean }` before the click and `table-left` as the stop; also write `table-quality` as an `observation` every 20 hands whether or not a leave fires — that is the dataset that validates the score.
- **Alert**: Electron `Notification` (0.25 d) plus the tray tooltip; existing toast/HUD stay. The message must say what to do next ("stood up from table 1428009 — score 0.21 after 63 hands; sit at another table and press Start").
- **Failure modes**: leave clicked as the deal starts → the client may queue "leave after this hand": re-read for up to 15 s, then treat like a bench; confirm dialog missing → halt `action-failed`, nothing else clicked (the "never improvises" rule); transport drop between click and confirming read → next read decides by `heroIndex`, no signature trick needed; domain rotation mid-leave → `refindFrame()` path already covers it. Going-south: record `netBB` so stage ii knows a rejoin at the same stake with less is blocked for 60 min.
- **Files**: `shared/stake/labels.ts` (+ tests), `extractor.ts` (`leaveButton`), `actions.ts` (+ `npm run bake` — memory *presets need an amount fallback*), `stakeTable.ts`, `autopilot.ts`, `shared/types.ts` (`AutopilotStopKind`), `recorder.ts` (`RecordKind`), `shared/tableQuality.ts`, `Autopilot.tsx` (threshold, dwell, "why it left"), `electron/system/notify.ts` (new).

### Stage ii — auto-join with a buy-in policy (5–8 days after 3.0)
**Against automating the buy-in.** The principle is the app's whole safety story: every doubtful path halts, and a bust is the one place a human is forced to look at the bankroll. A misread amount box is the difference between 40bb and the table max (today's fix #4 was a blinds text that changed shape). SC on stake.us is redeemable and stake.com is crypto — this is money. And it is one more automated action under a policy that already prohibits the app (§4).

**For.** Without a join, a leave is a session end, and the users this fleet has run unattended sessions where every avoidable halt cost a session of hands (memory *transport drops*). The one selection signal that has replicated is *stake* (0.01/0.02 never positive, 0.05/0.1+ never negative — memory *micro stake gradient*), and acting on it is a join policy. `tier2-roadmap.md` R9 already wanted a rebuy-to-full-or-stop rule because short-stack shove-grinding was 6 of 13 "stack-offs". A bounded, recorded policy is safer than the ad-hoc top-ups the `rebuy` detector already sees.

**Bounded policy** (all confirmed in the Start dialog, all in `session-start`):
- currency pinned (GC **or** SC, read from the lobby label and the blinds unit; never cross);
- stakes allow-list (default excludes 0.01/0.02 — the measured gradient);
- buy-in as a fixed bb figure (e.g. 100bb, or table max if lower), jittered ±10% above the table minimum;
- session cap: N buy-ins total, in currency, shown as money; joins ≤ M per session; **never a top-up** — under X bb the bot leaves, and a rejoin counts against N;
- verification: after the join, the first three reads must show hero's stack within 1% of the intended buy-in, else halt `error` and notify;
- rejoin rule: never the table left in the last 60 min (going south), never within the cadence limits of §4.
- record `table-join { tableId, stake, currency, buyInBB, buyInChips, reason, score?, joinsThisSession, capRemainingChips, viaAutoSeat: boolean }`; one recorder session per table (keeps the one-table invariant) chained by a `tourId` so fleet scripts can sum a tour.

**Mechanism**: from the page default world, drive Stake's lobby (stake card → GC/SC → table row or auto-seat → buy-in modal → Join), or the in-frame "Seat open" click if 3.0 shows the buy-in dialog is in-client. Then `refindFrame()` (new host, new `tableId`) and `start()`.

**Failure modes**: seat taken during join (modal error → back off, count as a failed join, max 2 retries); waitlist offered → decline, never wait; table closes → `seat-lost` path; auto-seat lands us where we did not choose → score from zero, dwell clock restarts; the old table still mounted → `tables.total > 1` **blocks every read** — the join must be preceded by a verified leave; GC/SC confusion → currency pin; domain rotation → covered.

### Stage iii — seat selection (1–2 days on top of ii, only if seats are choosable)
Click the open `.r-seat` immediately left of (acting after) the seat with the highest VPIP at ≥ 30 hands, using `ringOrder()` and `opponents.atTable()`. With auto-seating there is nothing to click; 3.0 decides. The measured payoff is unknown: per-position stats were a mixture until 1.8.0 (memory *blind carry fix is inert*), so nothing in the corpus yet says what position on the fish is worth here.

### Stage iv — multi-tabling (10–15 days; not recommended now)
Needs: `stakeTable.ts` and `autopilot.ts` state turned into a per-table `TableSession` instance (~80 module `let`s); every extractor query scoped to a table root because the client keeps hidden tables mounted in one document; a tab-strip click before any action, since a click on a hidden table is something no human can do; a shared think-time queue so two decisions never resolve within the same second; per-table recorder sessions. CDP needs nothing new (flatten auto-attach already maps child targets). Why risk rises: simultaneous action timestamps, one think-time distribution on two tables, zero tab-switch latency, plus the site cap of 6. And the profit case is absent: doubling the volume of a break-even strategy (+4.6 ±16 bb/100 [measured]) doubles rake, not winnings.

---

## 4. Detection and terms

**What Stake says** [literature, from search excerpts of [stake.us/policies/poker-security-ecology](https://stake.us/policies/poker-security-ecology)]: prohibited are tools enabling play "without User intervention or reduce the requirement of a User to make decisions", including "partially automated bots", plus "seating scripts, virtual machines, remote control software", solvers and real-time advice; enforcement is "server-side monitoring". Stated plainly: the autopilot is already outside these terms, and this feature adds the one category the policy names by its own name. Card Room Rules add the going-south rule and discretionary removal for sitting out. Reviews say Stake moved to auto-seating in 2026 to "prevent experienced players from selecting tables" — the site is watching this behaviour class specifically.

**What hopping looks like to a site** [literature: PokerStars' and iPoker's stated reasons for the bans — table blocking, leaving when a mark leaves, joining on opponent stats; [pokernews](https://www.pokernews.com/news/2019/04/pokerstars-bans-all-automated-seating-scripts-33979.htm)]: short dwell, departures within a hand of a specific player's departure across many sessions, re-buys to the same exact figure, joins seconds after a seat opens, always the seat left of the same player class.

**Human baseline** — measurable, not yet measured: villain dwell per table is derivable from `hand-start` rosters (names per hand across every session). The data dossier should publish the dwell distribution; until then the limits below are [inference].

**Cadence limits I would impose**: min dwell 40 hands *and* 25 min; ≤ 1 voluntary leave per hour; ≤ 3 joins per session; leave 1–4 hands *after* the trigger, never the hand the fish leaves; 30–180 s off-table between leave and join (reuse `breakDurationMs`); never rejoin a table left within 60 min; buy-in jittered; dwell target shaped per session like `shapeLimit`. Session shaping, warm-up and fatigue already exist and need no change.

---

## 5. What first, and week versus month

Profit per engineer-day, honestly ranked:

1. **Stakes gate (0.25 d).** Turn the existing 0.01/0.02 warning on the Autopilot page into a Start gate with an override. The only selection effect this project has replicated [measured].
2. **3.0 inventory + `table-quality` observation (2 d).** Zero behaviour change; produces the dataset that decides whether any of the rest is worth it.
3. **Stage i leave-and-alert (3–4 d).** Principle intact, no money, ships in a week with 1–2. It costs volume until stage ii exists, so measure restart rate in `runHistory`.
4. **Stage ii bounded auto-join (5–8 d, month).** Only if 3.0 shows a choosable table or, under auto-seating, a choosable stake; only with the cap dialog; only after the score predicts winrate out of sample.
5. Stage iii if seats are choosable (1–2 d). Stage iv: not this quarter.

**Week:** 1 + 2 + 3. **Month:** 4, and 5 if applicable.

---

## Top 3 recommendations
1. Ship the stakes gate and the `table-quality` observation before any table-change behaviour; they are cheap and one of them is the only measured lever.
2. Build stage i as an instrument first: stand up, notify, record `table-leave` with the score, and let the fleet data say whether the tables it left were worse than the ones users then chose.
3. Do not automate the buy-in until three things hold: the 3.0 inventory shows a choosable table or stake, the score predicts hero bb/100 out of sample, and the Start dialog shows the cap in money. If auto-seating removes table choice, stop at stage i and spend the days on the calldown leak instead (`swarm-2026-08-17-strategy.md` #4).

## What would falsify this
- 3.0 shows auto-seating with no table or seat choice → stages ii(b)/iii are void; the feature is leave-and-re-roll, which is what the site built auto-seating to stop.
- The data dossier's score does not separate hero bb/100 across table terciles by more than ~20 bb/100 with a CI clear of zero → leaving costs blinds and rake and buys nothing.
- Villain dwell from rosters shows a median under 30 min → the cadence limits above are stricter than the population and can be loosened; a median over 2 h → even one leave per hour is an outlier.
- After stage i ships, `runHistory` shows fewer hands per user-day → alerting without joining is net negative for volume and stage ii moves up, or stage i is reverted to observation-only.
- A single stage-ii join lands at a stack more than 1% off the intended buy-in in the field → the buy-in path is not trustworthy and reverts to human-only.
