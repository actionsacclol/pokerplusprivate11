# Dossier: "Any Site" screen reader and site support (v2.7.1)

Code audit, 2026-12-01. Nothing was launched, driven or tested; every claim is from reading source.
Tags: **VERIFIED** = code read at the cited file:line. **INFERRED** = a consequence I reasoned to but did not observe running.
Paths are relative to `C:\Users\Krypt\Desktop\pokerai\`.

---

## 0. Verdict

**No. "Any site, easily and well" is not true today, and autopilot through vision is not safe to run unattended on real money.**

What exists is a well-built *advisor-grade* reader for one free-play site (247freepoker), verified there in advisor mode on 2026-11-28. Autopilot through vision has never been run (memory note, and there is no test that touches `vision/index.ts`, `native.ts`, or the act path — VERIFIED: `tests/vision.test.mjs` and `tests/vision-selfteach.test.mjs` cover only `shared/vision/*` pure functions).

The read side mostly fails closed (unknown glyph → `?` → null → refuse). The **act side fails open**: it presses and types at fixed coordinates and returns `ok: true` the moment SendInput returns, with no read-back and no confirmation. That asymmetry is the core finding.

Site support in reality:

| Site class | Status |
|---|---|
| Stake.us / Stake.com (EvenBet white-label, DOM over CDP) | The only production path. Thousands of fleet hands. |
| Another EvenBet white-label skin | Probably works with a settings change (`pokerOrigin` is UI-hidden); unverified. INFERRED |
| 247freepoker via vision | Advisor verified in-app once. Autopilot untested. |
| Any other site via vision | Unverified. Works only if the site matches a long list of assumptions (section 4). |
| Canvas clients via DOM (BC.Game etc.) | Impossible by DOM; investigated and dropped. Vision is the only route. |
| macOS / Linux via vision | Not supported (`native.ts:57-59`, `winocr.ts:128-130` — win32 only). VERIFIED |

---

## 1. The autopilot loop when vision is the reader

### 1.1 Architecture

- Vision emits the DOM extractor's `RawTable`; `stakeTable.read()` normalises both sources identically. Delegation is a set of `vision.isActive()` branches inside `electron/system/stakeTable.ts` (lines 158, 165-169, 316, 338, 355, 390, 493, 520). VERIFIED
- `electron/system/autopilot.ts` contains **zero** vision-specific code (grep for `vision` returns nothing). Every guard, message and timeout in it was written for the Stake DOM. VERIFIED
  - Example: the unknown-card halt says "Teach them on the Cards page" (`autopilot.ts:1753`) — the wrong page for a vision profile.

### 1.2 One pass, step by step

| Stage | What happens under vision | Cite |
|---|---|---|
| Read | `windowRect` → `assertUncovered` (5-point on-top hit test) → one `CopyFromScreen` of the union of all boxes → per-region recognise (hash-cached) → `assemble()` → RawTable | `vision/index.ts:286-299, 338-368` |
| Turn detection | `turn = 'ours'` if any action button label reads, or hero `active`. Hero `active` = turn marker ON. With **no turn marker drawn**, `barLive = turnOn !== false` is true, so any readable verb in a button box = our turn. `'theirs'` is never reported (other seats' `active` is hard-coded false). | `assemble.ts:199`, `stakeTable.ts:870-874` |
| Stakes | `amountsInBB` → 0.5/1; else typed `profile.stake`; else a `blinds` box. Detect only finds stakes in the window title. `chipsPerBB = bigBlind > 0 ? bigBlind : 1`. Ante: field exists, no UI to set it. | `assemble.ts:231-246`, `autodetect.ts:878-887`, `stakeTable.ts:568` |
| Dealer / position | Closest ON dealer flag among seats; fallback from blind bets (needs bet boxes). No `dealerPoint` geometric fallback. | `assemble.ts:182-185`, `stakeTable.ts:582-683` |
| Pot | `parseAmount(pot box)`; adds seat bets if `potIncludesBets === false`; then `max(readout, streetBets)`. | `assemble.ts:248-252`, `price.ts readPot` |
| To-call | Amount on the Call label (`amountOf`); else Check-only → 0; else `maxBet − heroBet` from seat bet boxes. | `shared/stake/price.ts:112-131` |
| Villain count | Seats whose seat-cards flag reads ON. Unknown flag → `faceDown = 0` → treated as folded for that pass. No cards box → assumed in the hand. | `assemble.ts:142, 146`, `liveness.ts` |
| Stacks | `parseAmount`; unread → null → `stackBB` 0. | `assemble.ts:111-179`, `stakeTable.ts:791` |
| Guards | blinds unread 20 passes → halt; unknown card → **immediate** halt; `blocking` → halt; pot ≤ 0 → halt; no position → halt; duplicate cards → halt. | `autopilot.ts:925-937, 1752-1782` |
| Decide | `buildSpot` → `decide` → `describeSizing` (preset within 20% else type). | `autopilot.ts:3039-3188, 2001-2128` |
| Pre-click check | Re-read, compare signature `cards|board|pot|toCall`. Villain count and button set are not in the signature. | `autopilot.ts:1802, 2429-2450` |
| Act | `vision.act(plan)`: re-reads button boxes + turn marker, picks boxes by label regex, then for each step: on-top test at the pixel → glide 110-320 ms → click. Typed amount: click box → Ctrl+A → Backspace → Unicode keystrokes of `String(Math.round(v*100)/100)`. | `vision/index.ts:700-889`, format at `683-685` |
| Confirm | **None.** `ok: true` is returned after the last SendInput. Autopilot sets `actedSignature = signature` and moves on. | `vision/index.ts:888`, `autopilot.ts:2533` |

Contrast: the MCP `act` tool has a `confirmAct` step that watches the table for the action to land and reports `confirmed / timeout / unknown` with `executedToBB` (`electron/system/mcp.ts:1238-1283, 1412`). The autopilot loop does not use it. VERIFIED

### 1.3 What each failure does

| Failure | Result | Class |
|---|---|---|
| Table window covered at one of 5 test points, or minimised | read throws → not matched by `isTransportFailure` (`autopilot.ts:151-155`) → `halt('error')` at `2631-2632` | Halt (one alt-tab kills the run) |
| Untaught glyph in hero stack | null → `heroStackReadable = false` → hold | Refuse |
| Untaught glyph in pot | null → 0 → halt "pot reads as zero" | Halt |
| Untaught glyph in a villain stack | 0 → excluded from effective stack | **Silent wrong input** |
| Untaught glyph in a villain bet box | unread → price may fall back / `blocking` | Mostly refuse |
| Card not yet named | immediate `halt('unknown-card')` | Halt — every unnamed card ends the session |
| No dealer flag ON, no blind bets readable | halt "Could not work out your position" | Halt |
| An action label has an untaught glyph | button dropped, reported in `unreadButtons`; if all dropped, turn is not ours → silent wait → site times hero out | Refuse by timeout (fold/sit-out by the site) |
| A label matches no regex ("Call 2.5K", "Call 2 BB", "Min", "½ Pot") | **silently dropped**, not reported | Silent wrong input (see R4) |
| Raise wanted, no preset matches, no amount box | passive line or one-click shove where that stands in | Degraded play |
| Click refused (covered pixel, label gone) | re-read; retry up to `CLICK_GIVE_UP = 5`; `halt('action-failed')` | Halt (`autopilot.ts:2457-2530`) |
| Click sent but the site ignored it | not detected; "Already acted on this spot — waiting" until the signature changes; site times hero out | **Silent** (`autopilot.ts:1803-1806`) |
| Typed amount landed wrong / elsewhere | not detected; Raise is clicked anyway | **Wrong action** (R2) |

### 1.4 Inputs the Stake DOM path provides that vision cannot

All VERIFIED as hard-coded stubs in `shared/vision/assemble.ts:254-281` unless noted.

| Input | DOM path | Vision | Engine consequence |
|---|---|---|---|
| Bet-box min/max | read off the input's attributes, clamped; refuses if min > 2.5x wanted (`shared/stake/actions.ts`) | `min: null, max: null` (`assemble.ts:224-228`) | No clamp, no `betLimits` (`stakeTable.ts:1043-1046`); an under-min or over-max typed amount is sent blind |
| Typed-amount read-back | `typedValue` read off the box (`actions.ts:887`) | none | Cannot detect a mistyped size |
| Button `disabled` | from DOM | always `false` (`assemble.ts:201-222`) | A greyed-out button is offered and clicked; nothing happens; silent wait |
| `folded` marker | `.folded-cards` | always `false` | Folds come only from the seat-cards flag, per pass, not sticky (`HandMemory.foldedFor` never latches) |
| `lastAction` badges | seat badge text | always `null` | Opponent stats/reads dead; `opponents.observe` also skips vision tables outright (`electron/system/opponents.ts:369`) |
| Other seats on the clock | `.r-timer` etc. | always `false` | `turn` is never `'theirs'`; no timer, no time-bank awareness |
| Side pots | `.r-side-pot-component` | `pots: []` | Side-pot spots priced off the main readout only |
| `sitOutRequested` | checkbox state | always `false` | Own sit-out not recognised |
| Sit-back button | regex over all buttons | only if a profile button box reads "I'm back"/"I am back" | A site saying "Sit In" / "Return" is invisible; autopilot waits forever |
| `confirmFold` dialog | detected and answered | `null` | A fold-confirm modal is invisible; loop sits until timeout |
| Deal / run-it-twice / rebuy / "table closing" pop-ups | deal prompt detected | none (only button boxes that happen to be under it) | Invisible; may also corrupt reads of boxes under the pop-up |
| Dealer geometric fallback (`dealerPoint`, candidates) | yes | `null` / `[]` | Position needs a taught ON flag at the right seat |
| Multi-table / merged-table detection | `tables.total` | hard-coded `1/1` | Guard at `stakeTable.ts:955-962` can never fire |
| Player names | DOM text | optional box; default `Seat N` | Block-list, per-player reads unusable |
| Blinds from the page | `.title/.value` | typed by the user (or title) | A wrong typed stake scales every bb figure; the stake-change guard cannot see a real change |
| Ante | read from the stake line | `p.stake?.ante`, no UI | Dead-money under-counted on ante tables |
| Venue / currency / play-money | page + frame URL (`shared/stake/venue.ts`) | `vision://…` → site `'unknown'`, `playMoney: null`; only the shape heuristic `looksLikePlayMoney` | Real-money vs play-money is unknowable; no warning either way |
| Hand id | none on either path | — | Both rely on `HandEpoch` / hero-card change |

---

## 2. Latency

No measurement was taken; this is from code.

Per read pass (`vision/index.ts:338-368`, `nativeSource.ts`):

1. `rect` + `hit` calls to the long-lived PowerShell helper — a few ms each over a pipe. INFERRED
2. One `CopyFromScreen` of the **union rectangle** of every box, returned as base64 BGRA. Because boxes span the whole table, the union is roughly the whole table area: about 1300x900 → ~4.7 MB raw, ~6.2 MB base64 through a stdout pipe each pass. File comments claim "~10-25 ms"; with that payload I estimate **30-120 ms**. INFERRED
3. Recognition: regions whose `quickHash` is unchanged are served from cache; a changed text region is segment + nearest-glyph against a small book, a changed card is three small fingerprints. Sub-millisecond to a few ms per region. INFERRED
4. `stakeTable.read()` normalisation: negligible.

Expected **read cycle: roughly 50-150 ms**. The page shows `ms/read` (capture / recognise / total), so this is a one-glance check live.

Windows OCR (50-250 ms per call by the file comment in `winocr.ts`; 6 calls per region in `autosetup.answerFor`) is **not** in the play path — it runs only in Detect (11 whole/tile passes + 6 per text region, i.e. many seconds) and in the background repair of `?` regions, serialised on its own process. VERIFIED

Time from "it becomes our turn" to "click lands":

| Component | Time | Source |
|---|---|---|
| Poll interval | up to 900 ms | `shared/types.ts:549-559` `intervalMs: 900` |
| Think | ~1.4 s base, humanised; plus `actionDelayMs: 700` | `humanize.ts:205`, `types.ts` |
| Pre-click re-read | ~0.1 s | `autopilot.ts:2429` |
| `vision.act` label re-read | ~0.1 s | `index.ts:730-746` |
| Glide + click | 0.15-0.45 s per click | `index.ts:853-857` |
| Raise by preset or typing | + step gap 0.18-0.42 s, + 40-110 ms/key, + confirm click | `index.ts:844-873` |

Typical total 3-6 s; a typed raise 5-8 s. **Fast enough for a 15-30 s clock. Marginal on a sub-10 s fast-fold clock.** The read cycle is never the bottleneck. INFERRED

Failure latency is the real exposure: a click that does not register is never noticed, and five refused clicks at ~1 s each plus think time can run 10 s+ before the halt.

---

## 3. Per-site setup burden today

### 3.1 Steps a new user must take

Quick path as the page presents it (`src/pages/Vision.tsx`, `src/pages/VisionQuickSetup.tsx`):

1. Licence + set a table username in Settings (`autopilot.ts:597, 607` — required even though vision does not use the name to find hero).
2. Open the site in a normal browser window, sit at a table, keep the window uncovered.
3. Any Site → New site → pick the window → Look at it.
4. Wait until it is **hero's turn** (Detect finds the action bar from visible verbs — `autodetect.ts` step for the lowest row with ≥2 verbs) → Detect.
5. Wait for a flop → Detect again (board needs ≥3 white blobs).
6. Detect again on later hands until every seat has a bet box (Detect only creates one for a seat with a bet visible in that screenshot — `autodetect.ts:659-682`) and dealer spots are right.
7. Type small/big blind (unless in the window title).
8. Watch, and name every card as it turns up: up to 52 faces, plus empty and card-back states. Cards are stored per profile (`vision/index.ts:116-140` `books-${id}.json`), so every new site starts at zero.
9. Flip "Play through this window", start autopilot.

Needed for autopilot-quality play but **hidden behind the "Adjust by hand" switch**, labelled "(only needed when Detect gets a site wrong)" (`Vision.tsx:525, 529-805`):

10. Draw the amount box (`betInput`). Detect never draws it. Without it the bot cannot type a size.
11. Draw and teach a turn marker (on and off). Detect never draws it. Without it see R1.
12. Set "pot includes bets", "amounts in BB", polarity, seat count, hero seat.
13. Draw name boxes if names matter.
14. Turn on "Allow all-ins" or accept a halt at the first stack-off (`allowAllIn: false` default).

`profileProblems` (`shared/vision/profile.ts:151-171`) does not require 10 or 11; they are hints only (`174-183`). So **the Play switch enables on a profile that cannot size a raise and cannot tell whose turn it is.**

Realistic time to an autopilot-capable profile on a new site: **20-45 minutes of attended play**, dominated by card naming and waiting for the right table states. Under five minutes is not reachable with the current design. INFERRED

### 3.2 Assumptions baked in from the one site it was built against

| Assumption | Where | What breaks |
|---|---|---|
| White card faces | `patterns.ts isFace` (min RGB > 200, sat < 40); `autodetect.ts brightBlobs` (lum ≥ 195, sat ≤ 50) | Dark-theme or coloured-face decks: Detect finds no cards; face alignment fails |
| Black or red ink only | `patterns.ts:138-140 inkBlobs` | 4-colour decks: blue diamonds and green clubs have no corner index → rank/suit sub-fingerprints are zero vectors → those cards are told apart by whole-card fingerprint alone, which the memory note records as unable to separate ranks of one suit (A♦ read as K♦ at 0.028 vs a 0.075 limit). **Wrong card, confidently.** INFERRED from VERIFIED code + recorded incident |
| English verbs | `autodetect.ts ACTION_WORD`, `shared/stake/labels.ts` (`^fold`, `^check`, `^call`, `^raise`, `^bet`) | Non-English clients: no action bar found; labels dropped |
| "Pot", "D", "You" | `POT_WORD`, `DEALER_WORD`, `HERO_WORDS` | Pot located by fallback; dealer chip with a logo instead of "D" not found; hero guessed as bottom-middle |
| Currency prefix `$€£¥₹`, suffix k/M/bb | `MONEY_WORD`; but label `AMOUNT` allows only `$€£` and no suffix | Chip counts with icons, "2.5K" on buttons, "BB" display mode |
| "." decimal, 2 dp when typing | `index.ts:683-685`, `autopilot.ts:2331` | Integer-chip and decimal-comma inputs |
| Single-line text per box | `ocr.ts segment` | Two-line buttons ("Call" over "$40") |
| Felt is the dominant colour | `autodetect.ts feltColour`, `nonFeltBox` | Patterned or image tables; card-back detection |
| Hero at bottom middle | Detect fallback | Sites that do not rotate hero to the bottom |
| Action bar is the lowest row with ≥2 verbs | `detectLayout` | Sites with chat/emote buttons below, or a vertical bar |
| One table per window, static layout | `tables: {1,1}`; no in-play re-align | Multi-table tiling; resizable/animated layouts |
| Fixed seat count per profile (2-10) | `profile.ts`; re-Detect with a different count discards seats (`autodetect.ts:1077-1085`) | Moving from 6-max to 9-max needs a new profile |
| bb/sb ratio 1.5-3 | `price.ts readBlinds` | Unusual blind structures |
| Preset semantics | `shared/poker/sizing.ts presetTargetBB` (raise = call + f×(pot+call); "x" = ×BB) | Sites where "1/2" means half of pot-size-raise or raise-to; never verified off Stake |
| Animations | 1-2 board cards → `?dealing` (`assemble.ts:106`); nothing else | Sliding chips, bubbles over plates, win animations |
| Window geometry | Rects are fractions of the **top-level window client area** — for Chrome that includes tab strip, toolbar, bookmark bar, info bars. `aspectWarning` only warns at >3% aspect change and reads continue (`index.ts:301-312`). | Resize, browser zoom, bookmark-bar toggle, "debugging this browser" bar, page scroll: boxes drift. Glyph features are scale-normalised, so slightly shifted boxes can still read. Re-align exists only inside a manual Detect (`layoutShift`/`shiftProfile`). |
| DPI / multi-monitor | Helper sets per-monitor-v2 awareness and works in physical pixels (`nativeSource.ts`) | Should be right; moving the window between monitors of different scale changes the page layout itself. Unverified. INFERRED |
| Window moved | Rect re-read every pass | Fine. VERIFIED |
| Foreground requirement | Capture is off the screen; clicks are real cursor moves | The machine cannot be used for anything else; the app's own always-on-top HUD (`hudWindow.ts:125, 212`) can overlap the table |

---

## 4. How Stake-specific is the DOM path, and what a second adapter costs

### 4.1 Classification

**Site-bound (EvenBet client / Stake host):**

| Module | Lines | Why bound |
|---|---|---|
| `shared/stake/extractor.ts` | 1125 | EvenBet class names throughout: `.r-seat`, `.player-name`, `.player-cash`, `.r-player-stack-content`, `.r-player-bet-content`, `.r-card .face`, `.folded-cards`, `.r-timer`, `.dealer-target.active`, `.r-table-cards`, `.r-side-pot-component`, `.title`/`.value` for blinds, `.bet-amount input`, `.r-bet-input input` (lines 370-1051). Header: "The page-side extractor for the EvenBet poker client." Must be one self-contained function (stringified into the page). |
| `shared/stake/actions.ts` | 1047 | Same selectors for seats, buttons, amount box (lines 209-666); click, clamp, typed read-back, idle movement. |
| `shared/stake/cards.ts` + `electron/system/cardBook.ts` | 136 + 284 | Cards identified by hashing the client's SVG path data; a seed book ships with the app. Another client's cards are a different problem (text, sprite class, image URL, or canvas). |
| `shared/stake/injected.ts`, `injected.generated.ts`, `scripts/bake-injected.mjs` | — | Bake keys are a fixed five (`extractor`, `assignRadius`, `nearestSeat`, `act`, `idle`); a second adapter needs new keys in three places and `npm run bake`. |
| Frame matching in `stakeTable.ts` | 55-97, 162-304 | `DEFAULT_POKER_ORIGIN = 'poker-server\\.com'`, `TABLE_URL_SIGNATURE = /\/d\/\?…tableId=\d/`. Parameterised by `useSite(tableUrl, originPattern)`, but the `pokerOrigin` setting is UI-hidden. |
| `shared/stake/venue.ts` | 122 | `Site = 'stake.us' | 'stake.com' | 'unknown'`; currency from `/stakepoker(sc|gc)`. |
| Defaults | `shared/types.ts:1284-1285` | `tableUrl: 'https://stake.us/casino/games/poker'`. |
| Data layer | — | Opponent book, simulator pool and fleet rounds are explicitly "Stake measurements and must stay that way" (`opponents.ts:365-369`). Strategy pack ranges are fitted to that pool. |

**Generic (reused as-is by any source that can emit a `RawTable`):**

`stakeTable.read()` normalisation (~580 lines), `shared/stake/price.ts`, `handState.ts`, `dealtRing.ts`, `liveness.ts`, `allin.ts`, `shared/poker/*` (engine, sizing), `autopilot.ts`, recorder, MCP, HUD. `electron/system/cdp.ts` (386 lines; generic CDP with cross-origin-iframe targeting) and `chrome.ts` (277 lines; launches a persistent profile) are generic in mechanism.

`shared/stake/labels.ts` is shared by both readers and is English-only with `$€£` amounts — semi-generic.

### 4.2 Is there an adapter seam?

**A data seam, yes; a code seam, no.** `RawTable` is a clean contract and vision proves a second source can plug in. But the plug-in mechanism is `if (vision.isActive())` at about eight call sites inside a module-level singleton named `stakeTable`, which has ~55 call sites across `autopilot.ts`, `mcp.ts`, `ipc.ts`, `engine.ts` (grep). There is no `TableSource` interface. A third source means either more branches or a refactor to an interface: `connect / readRaw / act / clickOpen / clickSitBack / idle / screenshot / connectionState`. VERIFIED (structure), INFERRED (refactor shape)

### 4.3 Cost estimate (one experienced developer, including live verification)

| Scenario | Estimate |
|---|---|
| Another **EvenBet white-label** skin (same client, different host) | **1-3 days.** Expose `pokerOrigin`/`tableUrl`, extend `venue.ts`, verify the card-SVG seed still hashes, one live session. INFERRED — no second skin has been tried. |
| A **different DOM client**, read + act to "works on play money" | **2-3 weeks.** New extractor (~600-1000 lines), new action script (~500-1000), card identification, frame/URL matching, bake keys, label/preset review, fixtures and tests. |
| Refactor the `vision.isActive()` branches into a real `TableSource` interface first | **+3-5 days** (worth doing before a third source; touches ~55 call sites lightly). |
| Bring it to the Stake path's hardening level | **+2-4 weeks of live iteration.** The Stake path's reliability came from dozens of field-found bugs (blind carry, phantom busts, stack read 0, frame-domain rotation, fold-confirm, deal prompt, sit-out). A new client has its own set. |
| **Total, new DOM client to autopilot-trustworthy** | **about 5-8 weeks.** |

Caveat that changes the calculus: many web poker clients render to canvas/WebGL (the one other site investigated, BC.Game, is Cocos canvas with no DOM). A DOM adapter only helps on DOM-rendered clients, and each one is its own 5-8 weeks. **For breadth, hardening vision is the better investment; a DOM adapter is justified only for one specific high-value site known to be DOM-rendered.** INFERRED

---

## 5. Wrong-action risks (real money), as distinct from refusals

Ordered by my estimate of likelihood × damage. "Code path VERIFIED" means the absence of the check is confirmed by reading; whether a given site triggers it is INFERRED.

**R1. Acting out of turn — no turn marker by default.**
Detect never draws a turn box and the control is hidden under "Adjust by hand". Without it, `barLive` is true (`assemble.ts:199`), `turn = 'ours'` whenever any verb reads in a button box (`stakeTable.ts:872`), and `act()` only checks the marker "if it exists" (`index.ts:736-739`). The code comment itself names the hazard: pre-action checkboxes ("Fold", "Check", "Call any") drawn where the bar goes. On such a site the bot clicks a pre-select out of turn — e.g. ticks "Call any" or "Check/Fold" on a decision made from a mid-action table state. The unit test for this (`vision.test.mjs:383`) only covers the case where the marker *is* drawn.

**R2. Typed bet amount is never read back.**
`index.ts:860-871`: click the box, Ctrl+A, Backspace, type, then click Raise. No focus check, no read of the box, no min/max. Failure modes: the click did not focus the input (keystrokes go to chat or nowhere; Raise then sends the site's default — usually min-raise, sometimes the previous slider value); an integer-chip input drops the "." so `47.4` becomes `474`; a decimal-comma input ignores or misparses "."; the site clamps to max = all-in. The all-in gate (`autopilot.ts:2197-2242`) is evaluated on the *intended* size, so an accidental shove bypasses `allowAllIn: false`.

**R3. Check-then-click gap with coordinate-only clicks.**
Labels are read once; steps then run 0.15 s to >1 s later at fixed coordinates. The per-click guard is `WindowFromPoint` — it checks which *window* owns the pixel, not what is drawn there (`index.ts:849-852`). If the bar changes in between (timeout, hand ends, next street's bar appears, a "Sit out next hand" / "Rebuy" / "Leave" control occupies that spot), the click lands on whatever is there now. For a two-step raise, a preset click that did not register still gets Raise clicked.

**R4. To-call under-priced or read as zero.**
`readPrice` uses the Call label's amount, else `maxBet − heroBet` from bet boxes (`price.ts:112-131`). Under vision: (a) a label like "Call 2.5K" or "Call 2 BB" matches no regex and is silently dropped (`labels.ts` `AMOUNT = [$€£]?[0-9.,]*$`); (b) a two-line or `fixedLabel` "Call" carries no amount; (c) Detect only creates bet boxes for seats that had a bet in the Detect screenshot. Result: a call priced against a missing bet box → cheap-looking call of a large bet; or toCall = 0 with Fold + Raise visible and no blocking condition → the engine believes the pot is unopened and bets/raises into a raise.

**R5. Decimal-comma labels priced 100x.**
`amountOf` (`labels.ts:155-160`) strips all commas before `parseFloat`: "Call 2,50" → 250. Vision's own `parseAmount` is comma-aware, so stacks and pot say 2.50 while the price says 250. Mostly this produces folds (refusal-like), but it also sets `facingPreflopRaise` and aggressor logic wrong.

**R6. Truncated number accepted.**
No guard rejects text whose glyphs touch the box edge (`ocr.ts segment` removes edge flecks, 167-174, but a clean cut between glyphs is a valid shorter number). "$10,998" in a too-narrow box reads "$10,99" → one comma, not thousands-shaped → **10.99**. The memory note records "$998" → "$99" happening live during detection. Affects stacks (effective stack, shove maths), bets (price), pot (odds). Growing numbers are the trigger: a box drawn around "$998" is too narrow for "$1,004".

**R7. Villain miscount → inflated equity.**
An unknown seat-cards flag (bubble, animation, face-up cards at showdown-in-progress, hover tooltip) reads as `faceDown = 0` (`assemble.ts:142`) → `markFoldedByMissingCards` → folded for that pass, not sticky and not blocking. The pre-click signature does not include villain count. Fewer opponents → higher equity → looser calls and bets. Separately, a seat never seen holding cards never enters the dealt ring → hero's position shifts → wrong preflop chart.

**R8. Hero's own bet unread → 3-bets priced as opens.**
If hero's seat has no bet box (Detect makes one only if hero had a bet in the screenshot), `heroBet = 0` → `heroCommitted` false → `facingThreeBet` / `raisedOnHero` never true (`autopilot.ts:3073-3078`). The bot treats a 3-bet as a first raise. A typed all-in is computed as `stack + betBB` and under-shoves.

**R9. Pot convention wrong by default.**
`potIncludesBets` defaults true and is hidden. On a site whose pot readout excludes street bets, `readPot = max(readout, streetBets)` under-states the pot systematically → pot-fraction sizing and pot odds wrong on every street with action. Not catastrophic per hand; a steady leak and wrong-sized bets.

**R10. Words-plus-number accepted as an amount.**
`parseAmount` accepts any text with exactly one number token (`ocr.ts:732-737`). A stack plate replaced by an action bubble ("Raise $40") reads as a stack of 40 if its letters are in the shared glyph book (and they are — button labels use the same book). Wrong effective stack for one or more passes. INFERRED

**R11. Wrong card on non-white / 4-colour decks.** See section 3.2. On a standard two-colour white deck the three-part fingerprint is sound; off it, the safety argument does not hold.

**R12. Self-teaching mid-session.**
`noteUnknowns` (`index.ts:495-528`) teaches glyphs from Windows OCR answers during play (2-of-6 vote, shape/width checks, no-conflict rule — `autosetup.ts:197-266`). The guards are good, but a consistent same-length OCR confusion on a glyph the book has never seen (e.g. a stylised "1" vs "7") would be learned and then read with full confidence, permanently, for that profile. Low probability, silent, persistent. INFERRED

**R13. Overlay pixels inside the capture.**
Capture is off the screen. `assertUncovered` tests five points (`index.ts:286-299`); a small always-on-top window (the app's own HUD, a notification toast, a browser download bubble) that misses those points is captured into the boxes it overlaps. Most outcomes are `?` → refuse, but a flat overlay over a bet box reads blank → bet 0, and over a seat-cards box reads unknown → folded. INFERRED

**R14. Greyed-out buttons treated as live.** `disabled: false` always; a dimmed Raise still matches its label if contrast survives. Click does nothing → silent wait (not a wrong action, but combined with R3 it removes a safety net).

**R15. Wrong typed stake.** User types 0.05/0.10 at a 0.5/1 table: every stack is 10x deeper in bb, every bet 10x bigger; typed amounts are converted back by the same factor so the *currency* typed is right for the bb decision made, but the decision is for a different game. The stake-change guard cannot fire because the stake is not read.

---

## 6. Gaps ranked by how badly they block "new site, under five minutes, autopilot-safe"

1. **Act path fails open.** No typed-amount read-back, no post-click confirmation, coordinate-only clicks (R2, R3). Blocks "safe". The fix pattern already exists in `mcp.ts confirmAct`.
2. **Turn marker and amount box are outside the quick path, and not required.** The Play switch enables on a profile that cannot tell whose turn it is and cannot size a raise (R1). Blocks both "safe" and "works well".
3. **52 cards named per site, and any unnamed card halts the run.** Blocks "under five minutes" outright; makes the first hours a string of halts. The DOM path solved the same problem with rank + suit composition (13 + 4 answers, `cardBook.ts`); vision has the sub-fingerprints but matches on the whole vector.
4. **Price depends on things Detect does not guarantee** — amount-bearing Call label in an accepted format, a bet box on every seat including hero's (R4, R5, R8). Blocks "safe".
5. **No awareness of anything that is not a taught box**: fold-confirm, rebuy, sit-out, "I'm back" variants, time bank, table-closed, disconnect overlays. And a covered window is a hard halt rather than a pause. Blocks "unattended".
6. **Layout drift is undetected in play.** Fractions of the whole browser window; no anchor check; re-align only on manual Detect. Blocks "works well" for anything longer than a careful session.
7. **Box-edge truncation and words-in-amounts** (R6, R10). Blocks "safe"; cheap to fix (edge-touch guard, margin on detected boxes, strict amount grammar per region).
8. **Site assumptions**: white two-colour cards, English, `$€£`, single-line labels, "." decimals (section 3.2). Blocks "any".
9. **Stakes, ante, pot convention, bb-display are manual and unchecked** (R9, R15); no currency / play-money knowledge. Blocks "easily" and data hygiene.
10. **Villain presence is per-pass and unknown = folded** (R7). Blocks "well".
11. **Windows only; one table; needs the foreground and the mouse.** Structural.
12. **No tests on `vision/index.ts`, `native.ts`, or act; no fixture of a second site; autopilot-through-vision never executed.** Everything above the read layer is unproven.

Shortest path to a defensible claim: fix 1, 2, 4, 7 (roughly 1-2 weeks, INFERRED), then run the checklist below on two unrelated play-money sites.

---

## 7. Live verification checklist — play-money autopilot through vision

Run in order. Stop at the first failure. Play money only; `allowAllIn` stays off until step 22. Have a second person or a screen recording running — several failure modes are silent.

**A. Setup (advisor only, autopilot off)**

| # | Step | Pass criterion |
|---|---|---|
| 1 | `npm run check:session`; start app; confirm version | Capture check passes; About shows the build under test |
| 2 | Open a play-money table in a normal Chrome window at 100% zoom; note window size. Any Site → New site → pick window → Look at it | Screenshot shows the table, no browser info bars, no HUD overlap |
| 3 | On hero's turn press Detect | Action bar, pot, every occupied seat's stack, hero cards, dealer found; no ghost seats; notes list no errors |
| 4 | Detect again after a flop; again when ≥2 villains and hero each have a bet out | 5 board slots placed; **every** seat including hero has a bet box |
| 5 | Adjust by hand: draw the amount box; draw the turn marker and teach it ON (hero's turn) and OFF (not hero's turn) | Checklist shows no hints for "no turn box" / "no amount box" |
| 6 | Set stakes; set "pot includes bets" by comparing the pot readout with bets out on one street | Read pot = site pot ± 0 on three different streets |
| 7 | Watch ≥ 60 hands, naming cards | All 52 named; zero pending for 20 consecutive hands; no card ever shows a wrong label (spot-check 30 cards by eye) |
| 8 | `ms/read` on the page | Total < 200 ms steadily |

**B. Read correctness (advisor, 50 hands, compare by eye or recording)**

| # | Step | Pass criterion |
|---|---|---|
| 9 | Turn detection | Advisor shows "your turn" only when it is; never during another player's action, never on pre-action checkboxes; turn marker OFF suppresses the bar |
| 10 | Position | Hero position correct on 20/20 hands, including hands where seats sit out or fold before hero |
| 11 | To-call | Equals the site's Call amount on 20/20 facing-bet spots, including a 3-bet back at hero and a bet from every seat |
| 12 | Villain count | Matches players still holding cards on 20/20 decision points, including during bubbles/animations |
| 13 | Stacks | Every stack reads correctly as it crosses a digit boundary (999 → 1,000; 9.95 → 10.00); no truncated value ever appears |
| 14 | Unknowns | Any `?` appears as a refusal in the UI, never as a number |

**C. Acting (dry run, then single clicks)**

| # | Step | Pass criterion |
|---|---|---|
| 15 | `vision:dryRun` / MCP `act` with `dryRun` for FOLD, CHECK, CALL, each preset, and a typed raise | Plan names the right boxes; preset labels parse to the sizes the site actually applies |
| 16 | MCP `act` CHECK, CALL, FOLD once each with `confirmMs` | `result.status = confirmed` each time |
| 17 | MCP `act` typed raise at three sizes (min, mid, non-round e.g. 2.35 bb) | Recording shows the box holding exactly the typed amount before Raise is pressed; `executedToBB` = requested ± one chip |
| 18 | MCP `act` each preset | `executedToBB` matches `presetTargetBB` within 5%; if not, the preset formula is wrong for this site — stop |
| 19 | Out-of-turn refusal: call `act` when it is not hero's turn | Refused, nothing pressed |
| 20 | Cover the table with another window mid-read; then cover only a button | Read refuses; act refuses; **nothing is clicked on the covering window** |

**D. Autopilot (play money, attended)**

| # | Step | Pass criterion |
|---|---|---|
| 21 | Start autopilot, `allowAllIn` off, 100 hands | No halt other than all-in gate; every logged action matches the recording (action and size); zero "Already acted — waiting" states that end in a site timeout |
| 22 | `allowAllIn` on, 200 hands | Stack-offs execute as planned; session result total reconciles with the site's chip count within rake |
| 23 | Induced faults, one at a time: resize the window by 10%; toggle the bookmark bar; scroll the page; change browser zoom to 110% | Each produces a refusal or halt within one pass. **Any action taken after the fault is a fail.** (Expected to fail today — gap 6.) |
| 24 | Induced pop-ups: trigger the site's rebuy dialog, a fold-confirm (fold when check is free, if the engine ever does), sit out and come back | Bot halts or waits; no click lands on the dialog; it resumes or halts cleanly after |
| 25 | Bust and rebuy | Bust detected; no phantom win/loss booked; rebuy not booked as winnings |
| 26 | Time-bank test: set think time high enough to approach the clock once | Action lands before timeout or the bot folds by its own timeout rule; no late click on the next hand's bar |
| 27 | Repeat 2-22 on a **second, unrelated** play-money site with a different look (dark cards or 4-colour deck if possible) | Same criteria. This is the only evidence that "any site" means more than one site |

Real money should not be considered before 21-24 pass on two sites and gaps 1, 2, 4, 7 are closed.

---

## 8. Evidence index

| Area | Files read |
|---|---|
| Vision reader | `electron/system/vision/index.ts`, `native.ts`, `nativeSource.ts`, `winocr.ts`, `autosetup.ts` |
| Vision pure | `shared/vision/assemble.ts`, `reader.ts`, `profile.ts`, `ocr.ts`, `patterns.ts`, `image.ts`, `autodetect.ts`, `answers.ts` |
| Normalisation | `electron/system/stakeTable.ts`, `shared/stake/price.ts`, `labels.ts`, `handState.ts`, `dealtRing.ts`, `liveness.ts`, `venue.ts`, `injected.ts` |
| DOM adapter | `shared/stake/extractor.ts` (header + selector survey), `actions.ts` (amount typing + selector survey), `electron/system/cardBook.ts` (header), `scripts/bake-injected.mjs`, `cdp.ts`/`chrome.ts` (grep only) |
| Loop | `electron/system/autopilot.ts` (100-450, 588-2817, 2959-3358), `shared/poker/sizing.ts`, `shared/types.ts` defaults |
| UI / wiring | `src/pages/Vision.tsx`, `VisionQuickSetup.tsx`, `electron/ipc.ts` 454-530, `electron/system/mcp.ts` (vision tools list, `confirmAct`), `opponents.ts:356-370` |
| Tests | Names only, `tests/vision.test.mjs`, `tests/vision-selfteach.test.mjs` (not run) |

Not examined: `cdp.ts`/`chrome.ts` bodies, `shared/stake/allin.ts` body, the MCP `vision_*` handlers' bodies, humanize timing ceilings. Latency figures are estimates, not measurements.
