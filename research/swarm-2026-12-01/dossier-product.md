# Product dossier — the app as a user meets it, and the field around it

Swarm 2026-12-01, product angle. Code read at v2.7.1 (`package.json:4`); nothing was launched, run or driven.

Claim tags: **VERIFIED** = read in the code at the cited file:line. **SOURCED(url)** = from a fetched page or search result. **INFERRED** = my reasoning from verified facts; treat as a hypothesis. **MEMORY** = from the project memory notes, not re-checked here.

---

## 0. The short version

1. The app has one honest page about numbers (Lab) and several that are not. The live autopilot view and the HUD print a coloured bb/100 after 10 hands with no interval; at the median run length of 27 hands the 95% interval on that figure is about ±320 bb/100. The session report that would fix this already exists in `shared/analysis/summary.ts` and is reachable only by an external AI over MCP.
2. Custom tuning is cheap to do and impossible to check. There are 11 strategy sliders and about 47 autopilot number boxes; the Lab can only compare the three built-in styles plus the bluff dial, so no user can measure the profile they built. Only 3 conditions produce a measured warning.
3. The one read that measured positive ("Play the player") is off on every recommended built-in, and built-ins are read-only, so switching it on requires leaving the default. The design manufactures custom hashes.
4. Sessions are short because the app ends them: a table change halts "so the recording stays one table's story", all-ins are off by default and halt mid-hand, and every restart is a manual Start plus a confirm dialog.
5. First-run copy contradicts itself on the licence (advisor is "free" in three places, the app is unreachable without a key) and on calibration ("nothing to calibrate" in four places, next to a screen-reader page that is all calibration).
6. Externally: the tolerated, growing market is study, review and training, including AI coaches that all carry a "post-session, not RTA" label. Live advice and unattended play are prohibited by every room checked, including the one this app is built for, and 2026 moved two more rooms to banning all third-party software. This product's distinctive assets (paired simulator against a fitted pool, an MCP surface that joins table, engine and simulator, numbers shown with their error bars) are all on the study side; its headline features are on the banned side. Part B has the sourced table.

Ranked improvements are in Part C.

---

# Part A — product surface audit

## A1. Page inventory

Navigation is a flat 13-item sidebar with no grouping (`src/components/Sidebar.tsx:35-49`), routed by a `useState` switch in `src/App.tsx:45-57`. Onboarding replaces the whole shell until `settings.onboardingComplete` (`src/App.tsx:29`). All VERIFIED unless tagged.

| # | Page (route) | File | What it does | State |
|---|---|---|---|---|
| 0 | Onboarding | `src/pages/Onboarding.tsx` | 6 steps: what → terms → Stake account (referral links) → connect browser → seat name → licence key. Licence is a hard gate (`:141`, `:233`). | Finished and polished. Stake-only. Copy contradicts the gate (see A3). |
| 1 | Table | `src/pages/Table.tsx` | The advisor: action, size, equity vs required, "confidence", reasons, alternatives, optional LLM explanation, auto-run log, manual hand-context overrides. | Finished. Three stale or misleading labels (A3). |
| 2 | Browser | `src/pages/Browser.tsx` | Launch the debuggable browser, attach to the Stake tab, find the poker frame, set seat name, dump the last read. | Finished; reads as a diagnostics page. Stake-specific wording (`:145`). |
| 3 | Any Site | `src/pages/Vision.tsx`, `VisionQuickSetup.tsx` | Screen-reader path: pick a window, Detect layout, name cards, set stakes, "Play through this window". Manual box drawing behind a switch. | Beta. Windows-only (`Vision.tsx:393`). MEMORY: verified on one free site; autopilot through it untested. Page promises "Play any poker client" (`:381`). |
| 4 | Autopilot | `src/pages/Autopilot.tsx` (1,254 lines) | Start/stop/dry-run, live session stats, stakes essay, limits, run-it-twice, all-in switch, block list, bluff dial, mixing, humanisation, panic key. | Functionally complete, badly overloaded: about 47 number boxes, 7 switches, 2 segmented controls on one scroll. |
| 5 | Cards | `src/pages/Cards.tsx` | Teach unknown card glyphs for the Stake client. | Finished. By its own comment "for almost everyone, this page has nothing to do" (`:35`) yet it holds a top-level nav slot. |
| 6 | Players | `src/pages/Players.tsx` | Opponent table (hands, VPIP, PFR, folds, shown cards, label) and a list of session files. | Half-finished. No sort, search, filter, detail or notes. Session rows show event counts and KB, not results, and are not clickable (`:172-186`). |
| 7 | Strategy | `src/pages/Strategy.tsx`, `src/components/StrategyPanel.tsx` | Profile picker, 11 sliders, recommendation card, Reset; one 13×13 grid of the **opening** range only; two explanatory cards. | Panel finished. Range viewer shows RFI only: no 3-bet, call, defend or jam charts, although the engine has all of them. |
| 8 | Lab | `src/pages/Lab.tsx` | In-house simulator: one or two strategies on duplicate deals, CI, "resolved / not resolved", hand-class table, bankroll bootstrap. | Finished and the most honest page in the app. Cannot run a custom profile (A2.4). |
| 9 | AI Access | `src/pages/AiAccess.tsx` | MCP server switch, port, token, permissions, paste-in config for 4 clients, tool list. | Finished. MEMORY: only Claude Code verified as a real client; page presents all four equally (`:10-15`). Tool list omits the `vision_*` tools. |
| 10 | History | `src/pages/History.tsx` | Averages over advisor decisions, list of autopilot runs, list of analysed spots with followed / not-followed marks. | Half-finished as a results page: no totals, graph, grouping, intervals, rake or replayer (A4). |
| 11 | Console | `src/pages/Console.tsx` | Log tail, 4 status tiles, a 3-row "diagnostics" card. | Finished, thin. Developer-facing. |
| 12 | Settings | `src/pages/Settings.tsx` | Hotkeys, browser path/port/URL, auto-watch, opponent reads, sim trials, overlay, thought console, AI key, licence, startup, export. | Finished. Holds one strategy switch that belongs on Strategy (`:249`). |
| 13 | About | `src/pages/About.tsx` | What-it-is, responsible-use text, "limits worth knowing", new-user preview tools, links. | Stale copy in 5 places (A3). Developer preview tools are exposed to every customer (`:128-162`). |
| – | HUD overlay | `src/overlay/App.tsx`, `src/hud/chrome.tsx` | Click-through advice card plus a one-line session strip. | Finished. |
| – | Thought console | `src/thoughts/App.tsx` | Second HUD streaming autopilot reasoning. Off by default (`shared/types.ts:673`). | Finished. Carries warnings nothing else shows (A2.3). |
| – | Terms | `src/pages/Terms.tsx` | Old terms screen. | Dead: not imported by `App.tsx`. |

Missing as pages, relative to what the backend already computes: a session report, a hand replayer, a results graph, a leak or position breakdown. `summariseSession` (`shared/analysis/summary.ts:80`) and `replay` (`shared/analysis/replay.ts`) exist and are wired only to MCP (`AiAccess.tsx:29-30`; no reference anywhere under `src/`).

## A2. First-run walk-through

### A2.1 Install to first advised hand

| Step | What the user does | Where it can go wrong | Evidence |
|---|---|---|---|
| 1 | Reads "What this does". | Told "No screenshots, no calibration" and that only the autopilot needs a licence. Both are contradicted later. | VERIFIED `Onboarding.tsx:287`, `:302-303` |
| 2 | Ticks the terms box. | None; this is the one unskippable content step and it is clear about bans and confiscation. | VERIFIED `Onboarding.tsx:319-361` |
| 3 | "A Stake account": two referral buttons labelled "Sign up — get $25". | The step is skippable but its only buttons are sign-up links; picking one also silently rewrites `tableUrl`. A user on any other site has no path here; Any Site is not mentioned anywhere in onboarding. | VERIFIED `Onboarding.tsx:198-200`, `:395-398` |
| 4 | Launch the app's browser, sign in again inside it, sit at a table. | Three sub-steps that must all turn green; "Continue anyway" lets the user leave with none done. Second sign-in in a separate profile is unexplained friction for anyone with 2FA. | VERIFIED `Onboarding.tsx:243`, `:577-582` |
| 5 | Types the seat name, "exactly, capitals included". | Free-text box. The app can already list every seat name at the table (`Browser.tsx:321-345`) but offers no pick-list. A typo yields "reads the table perfectly and advises on nobody". The name is editable in three places with three save behaviours: here (every keystroke), Browser (Save button, `Browser.tsx:206-218`), Settings (every keystroke, `Settings.tsx:194-199`). | VERIFIED |
| 6 | Pastes a licence key. | Hard wall: "there is no way past this step without it" (`Onboarding.tsx:532-533`). There is no trial, and the advisor that steps 1, Settings and About all describe as licence-free cannot be reached. "Skip setup" jumps here, so a user can arrive with nothing configured. | VERIFIED `Onboarding.tsx:141`, `:233`, `:241`; `Settings.tsx:73`; `About.tsx:168` |
| 7 | Lands on Table. If not connected: one button, "Go to Browser". | Empty state repeats "nothing to calibrate" and does not mention Any Site. | VERIFIED `Table.tsx:43-52` |
| 8 | Presses "Start listening" in the top bar. | Fails with "Set your table username in Settings" if step 5 was skipped, although the same field is on the Browser page the user was just sent to. | VERIFIED `electron/system/engine.ts:229-234` |
| 9 | Waits for their turn. | `adviseOnlyOnTurn` defaults on, so the page says "No hand read yet" until the action arrives. Unknown card faces block the read and send the user to the Cards page. | VERIFIED `shared/types.ts:1279`; `engine.ts:333-334` |
| 10 | Reads the advice. | "Confidence" is drawn red under 60% but measures distance from break-even, so a routine correct fold 5 points under the price shows about 25% in red (A3). "Explain in plain English" is always shown and fails with "No API key entered" on a default install, because the provider defaults to Anthropic with an empty key. | VERIFIED `Table.tsx:141-148`, `:181`; `shared/poker/decision.ts:2184-2205`; `shared/types.ts:1290-1291`; `electron/system/ai.ts:217` |

Settings a new user must touch to get one advised hand: seat name and licence key. Everything else has a workable default. The risk is not the number of settings; it is that both required ones are free-text and one of them is behind a purchase.

### A2.2 First advised hand to first autopilot hand

| Step | What the user does | Where it can go wrong | Evidence |
|---|---|---|---|
| 1 | Opens Autopilot. | A single page with the session view, a four-paragraph stakes essay, and every limit, bluff, mixing and humanisation control. No "recommended first run", no collapsed sections except one ("click and seed detail", `:1044-1052`). | VERIFIED `Autopilot.tsx` |
| 2 | Optionally presses Dry run. | Described as something to "do once on a live turn before arming it" (`:416`) but must be pressed while the action is on the user, against the client's clock, and nothing requires it. | VERIFIED |
| 3 | Presses Start, confirms the modal. | Refused unless connected, seat named, licensed, blinds read and stack read. Messages are clear. | VERIFIED `electron/system/autopilot.ts:594-630` |
| 4 | Run begins. | Stake and play-money warnings are emitted only as "thoughts" (`autopilot.ts:467-469`, `:767`, `:786`) and the thought console is off by default (`shared/types.ts:673`), so a default user never sees them. | VERIFIED |
| 5 | First big pot. | `allowAllIn` is off by default (`shared/types.ts:559`); the loop "stops and hands the spot to you" (`Autopilot.tsx:547`) with the client clock running. MEMORY: this strands a partly committed stack. The fix is offered only after the halt (`Autopilot.tsx:358-369`). | VERIFIED + MEMORY |
| 6 | Run ends. | See A2.3. Restart is always manual: Start, then the confirm dialog again. | VERIFIED `Autopilot.tsx:134-151` |

### A2.3 Why the median run is 27 hands — what the UI and loop do to cause it

MEMORY gives the stop table (479 runs): manual 27.8%, table-change 20.9%, error + action-failed 12.3%, busted 7.7%, seat-lost 6.9%, stop-loss 6.5%, blocked-player 6.5%. Mapping those to code:

- **Table changes end the run by design, for the dataset's benefit.** "The table changed mid-session — stopping so the recording stays one table's story. Start again to keep playing." VERIFIED `autopilot.ts:1221-1222`. The recorder could close one session and open the next; instead the user's run dies. One fifth of all stops.
- **No resume.** Every stop requires the user to return, press Start and confirm. There is no auto-restart, no "keep going on the new table", no queue. VERIFIED: no such path in `autopilot.ts`; `Autopilot.tsx:134-151`.
- **Stop-loss is one buy-in.** Default 100bb (`shared/types.ts:555`), which is a single lost all-in. INFERRED: with stack-offs at 2-4% of hands (MEMORY), a 100bb stop fires inside the first hundred hands often.
- **All-in halt** as above.
- **Manual stops are the largest class and the live view invites them.** The session panel and the HUD strip both show money first and a coloured bb/100 from hand 10 (`Autopilot.tsx:263-309`; `src/hud/chrome.tsx:127-146`). INFERRED: a user watching "−180 bb/100" in red after 15 hands stops the run and goes to the sliders.
- **Default max hands is 200 and is reached in 0.4% of runs** (MEMORY); the limit that looks like the session length is not the one that binds.

### A2.4 Why nobody runs default tuning — what the UI does to cause it

MEMORY: 19 of 19 sessions in the 09-18 round were on custom knobs; 20+ strategy hashes for one user in a week; several knobs set to values measured negative.

1. **The positive read cannot be switched on without leaving the default.** "Play the player" (`exploit`) is the one read measured positive (`shared/poker/profiles.ts:207-214`). Aggressive, the default and recommended profile, has no `exploit` value (`shared/types.ts:929`). Built-in sliders are disabled (`StrategyPanel.tsx:482`). To use it a user must Copy, which creates a custom profile and a new hash. VERIFIED.
2. **Fresh installs never see the "Use it" card.** It renders only when the active profile is not the recommended one (`StrategyPanel.tsx:403`); the default already is. That card is also the only thing that turns opponent reads on (`:411`). So a new install runs Aggressive with reads off (`shared/types.ts:1286`), an upgraded install that pressed "Use it" runs Aggressive with reads on, and neither is told. VERIFIED.
3. **The opponent-reads switch lives in Settings**, under "Reading the table" (`Settings.tsx:249-253`), not on the Strategy page whose dials depend on it. Its description (range sizing, 20/60-hand ramp) does not match what the dial it gates is documented to do (fold equity from fold-to-c-bet, `StrategyPanel.tsx:141`). VERIFIED text mismatch; which is current is for the engine dossier.
4. **Eleven sliders, three warnings.** `profileNotes` knows about trap awareness, reads-off and exploit-idle only (`profiles.ts:161`). The field settings MEMORY flags as negative or unresolved — slowplay 0.35, isoBase 3.5, exploit 0, villainTightness at the 0.5 floor — produce no note. VERIFIED.
5. **Sliders print a raw three-decimal number** (`StrategyPanel.tsx:475`) and a behavioural sentence, but never the measured effect of the current value, its sample, or "unmeasured".
6. **The Lab cannot test what the user built.** `HeroConfig` accepts `tuning` (`shared/sim/hero.ts:22`) but the Lab form passes only `style` and `bluff` (`Lab.tsx:14-18`, `:27-32`). A user can drag eleven sliders and has no way, inside the app, to learn whether the result is better or worse. The MCP `simulate` tool can do it (`AiAccess.tsx:28`); the human cannot. VERIFIED.
7. **Three more strategy surfaces sit on the Autopilot page** — bluff dial, mixing, edge floor (`Autopilot.tsx:481-490`, `:563-667`) — separate from profiles, each changing play, none summarised anywhere as "what you are currently running".
8. **Two hard-coded, conflicting stake recommendations.** The Autopilot page says "prefer 0.05/0.1 or above" (`Autopilot.tsx:409`); the loop warns "the bot is tuned for 0.01/0.02 … above it the numbers are unproven at best" (`autopilot.ts:788-791`). A user who reads both learns that the vendor does not know, and tunes for themselves. VERIFIED.

## A3. Half-finished, unmounted, misleading or stale UI

All VERIFIED unless tagged.

| # | Where | Problem |
|---|---|---|
| 1 | `Onboarding.tsx:302-303`, `Settings.tsx:73`, `About.tsx:168`, `Sidebar.tsx:141` vs `Onboarding.tsx:141`, `:233`, `:530-533` | Four places say the advisor needs no licence; the app cannot be entered without one. |
| 2 | `Onboarding.tsx:287`, `Table.tsx:48`, `About.tsx:59`, `Browser.tsx:126`, `Settings.tsx:188` vs the Any Site page and the Cards page | "No screenshots, no calibration", "reading pixels is neither [exact nor fast]", next to a shipped screen reader whose status badge reads "Calibrating" (`Vision.tsx:385`). |
| 3 | `Strategy.tsx:68-71` | "Tight only plays the solid cells, Aggro plays most of the faded ones." The chart-weight gate is a constant 0.5 for every style (`shared/poker/decision.ts:519-521`); styles differ by `openShift`. False. |
| 4 | `Strategy.tsx:54-61` | The range viewer's "Your seat" dropdown writes `settings.heroPosition`, which the advisor uses as its fallback position (`engine.ts:607`). Browsing a chart changes a play setting. |
| 5 | `Table.tsx:141-148`, `overlay/App.tsx:151-159`, `RunLog.tsx:92-94`, `History.tsx:104`, `Autopilot.tsx:481-483` | One number, four names: "Confidence", "Read confidence" (HUD tooltip), "Avg confidence", "Edge floor". It is `min(1, |equity − required| / 0.2) × quality` (`decision.ts:2184-2205`), i.e. closeness to break-even. Coloured red below 60%, so clear folds look alarming. Only the Autopilot hint explains it. |
| 6 | `Table.tsx:255-256`, `:273-274` | Hand-context controls are called "overrides" but the opponent count is a fallback used only when detection fails (`engine.ts:598-601`). "Overridden automatically when you calibrate per-seat stacks" refers to a calibration flow that no longer exists. |
| 7 | `About.tsx:113-115` | "Resized tables: regions are pixel-exact … you need a new profile." Left over from the pre-DOM reader; untrue for the Stake path. |
| 8 | `About.tsx:116-118` | "Opponent ranges … not from a database of their actual play", in an app with a Players page and a "Use opponent reads" switch. |
| 9 | `About.tsx:167`, `:173-175`; `package.json:13`; `LICENSE` | "MIT licensed", "More free tools", on a paid, licence-gated, hardened binary. LICENSE names "PokerAI", 2024. A licensing statement the product does not honour. |
| 10 | `Settings.tsx:464` | AI key is "used to read one hand during calibration". No such flow. |
| 11 | `Settings.tsx:198` | Seat-name placeholder is a specific username. MEMORY: the same name is a hidden built-in blocked player. A customer sees a stranger's handle as the example. |
| 12 | `Settings.tsx:249-253` vs `Players.tsx:103`, `:150` | Reads are "ignored below 20 hands" in one place and "under 15 hands is shown but not scored" in the other. |
| 13 | `Settings.tsx:533-548` | "Help improve the engine: export … and send it in." No destination, no statement of what happens to it. |
| 14 | `Autopilot.tsx:590-604` | "Across 79,763 hands of the players you actually sit with" — a hard-coded fleet figure presented as the user's own pool. Same pattern at `:392-409` and `StrategyPanel.tsx:406-408`: dated measurements baked into JSX with no date and no link to how they were made. |
| 15 | `StrategyPanel.tsx:150-153` | Field-sense text uses `Math.round(v)` on a 0–1 slider, so settings 0.1–0.4 read "opens 0 seats tighter". |
| 16 | `History.tsx:101-103` | "Hands" is the count of analysed decisions, capped at the last 500 (`electron/system/handHistory.ts:108-110`). "Avg EV" is the model's EV for its own recommendation, coloured green when positive. It reads as a result and is not one. |
| 17 | `History.tsx:84`, `:213-236` | "Mark whether you followed it to see how the advice tracks." Nothing ever tracks: the mark feeds one percentage and is never joined to an outcome. |
| 18 | `Console.tsx:72-90` | "Run diagnostics" returns three rows. |
| 19 | `Sidebar.tsx:86`; `package.json:5` | Tagline "Hold'em advisor"; package description "Unattended No-Limit Hold'em autopilot". The product has not decided which it is. |
| 20 | `About.tsx:128-162` | "See it as a new user" (replay onboarding, spawn a clean profile) is a developer tool shipped to customers. |
| 21 | `src/pages/Terms.tsx` | Dead file. |
| 22 | whole app | No tooltip or tour system: no `Tooltip`, `Tour`, `Coachmark` or `data-tour` anywhere under `src/` (grep, 0 matches); only native `title=` attributes on a few elements. Help is long inline prose; the Autopilot page alone carries several thousand words. |
| 23 | `Vision.tsx:381`, `:513` | "Play any poker client … the autopilot, the advisor and AI access use it". MEMORY: autopilot through vision has never been run. The page's own caution is one grey line: "Start on play money" (`:517`). |
| 24 | `AiAccess.tsx:136` | "Let Cursor, Claude, Codex or any MCP client …". MEMORY: one client verified. |

## A4. What the app tells users about their results, and whether it is honest

| Surface | What is shown | Honest? | Evidence |
|---|---|---|---|
| Autopilot → Session | Net in money (headline) and bb; stack; "Win rate" in bb/100 once hands ≥ 10, green or red; fold %, VPIP. | No. No interval, no sample warning beyond "needs 10+ hands", no rake, no all-in-EV adjustment. | VERIFIED `Autopilot.tsx:263-309` |
| HUD strip | Same net and bb/100, coloured, on top of the table for the whole run. | No, for the same reason, and it is the number the user stares at. | VERIFIED `hud/chrome.tsx:127-146` |
| History → Autopilot runs | One row per run: time, duration, stop kind, hands, actions, net bb (green/red), net $. | Accurate per row, useless in aggregate: no total, no cumulative line, no bb/100 across runs, no grouping by stake, profile or build, no interval. A user sees a column of mostly red and green short runs. | VERIFIED `History.tsx:133-184` |
| History → Session | Averages of model equity, model EV and "confidence" over advisor decisions. | Misleading by label (A3 #16). | VERIFIED |
| Players | Per-opponent counts with the sample size beside every number; unscored under 15 hands. | Yes. The page's own header comment states the principle the results pages ignore. | VERIFIED `Players.tsx:18-21` |
| Lab | bb/100 with ±CI, never green, amber banner that the number is not a prediction, "resolved / not resolved" on paired differences, bankroll bootstrap with risk of ruin. | Yes. This is the house standard. | VERIFIED `Lab.tsx:172-231`, `:240-251` |
| Strategy | "+7.5 ±4.1 bb/100 … not a promised winrate". | Yes, but hard-coded. | VERIFIED `StrategyPanel.tsx:406-408` |
| Rake | Never shown as a number anywhere in the UI. Mentioned once in prose. | Absent. MEMORY: rake is roughly half the edge and the entire deficit; the session report computes `rakeBB100` (`summary.ts:60-62`). | VERIFIED `Autopilot.tsx:404` is the only mention under `src/` |
| Variance | Never shown for real play. | Absent. `summariseSession` already returns `sdPerHand` and `ci95` (`summary.ts:37-39`). | VERIFIED |

The arithmetic the UI omits (per-hand sd about 8.5 bb, `summary.ts:6-7`; 95% half-width = 1.96 × 8.5 × 100 / √n):

| Hands | 95% interval on bb/100 |
|---|---|
| 10 (first figure shown) | ±527 |
| 27 (median run) | ±321 |
| 46 (mean run) | ±246 |
| 200 (default hand limit) | ±118 |
| 1,000 | ±53 |
| 4,400 | ±25 |

INFERRED: a tool whose true rate is near zero, showing a coloured point estimate with a ±300 interval it does not print, will look broken half the time and brilliant the other half. Both readings send users to the sliders. This is the most direct UI cause of the tuning spread in the fleet data.

What already exists and is not surfaced to the human: per-session hands, net, bb/100, sd, CI, won/lost hands, rebuys, stack-off subtotal, biggest pots, accounting drift, VPIP/PFR, by-position and by-hand-class results, rake and rake bb/100, showdowns, a per-villain ledger, and free-text notes (`summary.ts:20-68`); plus decision replay under a candidate profile (`shared/analysis/replay.ts`). The app records full hand histories for every seat (MEMORY, `electron/system/handHistory.ts`, `shared/handHistory.ts`) and has no replayer.

---

# Part B — external landscape, late 2026

Method: a research sub-agent ran the searches and fetches and wrote `research/swarm-2026-12-01/product-landscape-raw.md` (about 70 products, every row tagged fetched or snippet, 18 items it could not verify). I re-fetched three load-bearing sources myself: the PokerStars policy page, the PokerNews report of the GGPoker ban, and search fragments of Stake's policy. Rows below are a selection; the raw file has the rest. Prices are as shown on the cited page on 2026-12-01.

Limits of this section: Stake's policy pages return HTTP 403, so its wording comes from search fragments and third-party reviews. Almost no first-hand forum sentiment surfaced; praise and complaints are mostly from affiliate reviews. GTO Wizard's official pricing is login-gated and third-party figures conflict.

## B5. Comparable products

### Trackers and HUDs

| Product | What it does | Price | Sites | Praise / complaints | Source |
|---|---|---|---|---|---|
| PokerTracker 4 | Hand database, HUD, reports, LeakTracker (your stats against winning ranges), luck bell curve | $64.99–$159.99 one-time | PokerStars, 888, iPoker, Winamax, WPN and others | One-time price, Mac-native; static HUD, slow on huge databases | SOURCED(https://www.pokertracker.com/products/PT4/purchase.php) |
| Hold'em Manager 3 | Tracker, HUD, situational views | $65–$160 one-time, 14-day trial | PokerStars, partypoker, iPoker, WPN, 888, Ignition, club apps | Static HUD, slowest in one large-DB test | SOURCED(https://www.holdemmanager.com/hm3/) |
| Hand2Note 4 | Dynamic HUD, range research, "Decision Analysis" ranking leaks by profit lost | $15.99–$49/mo | Widest, incl. club apps | Powerful; steep learning curve, subscription, Windows-only | SOURCED(https://hand2note.com/pricing) |
| DriveHUD 3 | Tracker, HUD, leak analysis priced in bb/100, replayer, built-in solver, **AI hand review with the user's own ChatGPT / Claude / Gemini key** | $59.99–$199.99 first year, then $19.99–$78.99/yr | Ignition, BetOnline, club apps, CoinPoker, WPT | No independent sentiment found | SOURCED(https://drivehud.com/) |
| Poker Copilot 8 | Simple tracker with all-in EV and leak detectors | $39–$99 one-time | PokerStars, 888, Winamax, iPoker, WPN | Cheap, Mac-native | SOURCED(https://pokercopilot.com/) |
| GGPoker PokerCraft / Smart HUD | Operator's own stats, EV graph (all-in EV against actual), luck meter | Free, in client | GGPoker only | Results shown without rake; HUD limited to hands you saw | SOURCED(https://www.vip-grinders.com/?p=150941) |

No tracker supports Stake: its client has a per-table history tab that cannot be exported, and no extension, HUD or converter for it turned up in any search. SOURCED(https://worldpokerdeals.com/rakeback-deals/stake-poker-review)

### GTO trainers and solvers

| Product | What it does | Price | Positioning | Source |
|---|---|---|---|---|
| GTO Wizard | Pre-solved library, trainer with EV-loss grading, hand analyzer, custom AI solves, 9-player preflop solver (2026), free 1v1 arena | About $39–$279/mo by tier (third-party figures; conflict on the top tier) | Study only. Runs a "Fair Play Check" with GGPoker so a room can ask whether a board was solved during a live hand | SOURCED(https://www.pokernews.com/poker-tools/gto-wizard/plans-and-pricing.htm), SOURCED(https://www.vip-grinders.com/players-gto-wizard-block-poker-client-open/) |
| PioSOLVER 3 | Local heads-up postflop solver, scripting | €450–€800 one-time | Off-table solver | SOURCED(https://piosolver.com/products) |
| GTO+ | Local solver, budget | $75 one-time | Off-table solver | SOURCED(https://www.gtoplus.com/purchase/) |
| MonkerSolver | Multiway and preflop solving | €499 | Off-table solver | SOURCED(https://monkerware.com/solver.html) |
| Deepsolver | Cloud solver and trainer, "find exploits" | $49–$69/mo billed yearly | Study | SOURCED(https://deepsolver.com/pricing) |
| GTO Strategy | Gamified solve / train / compete with leaderboards | Free; $39–$79/mo | Study | SOURCED(https://casinobeats.com/2026/06/07/gto-strategy-launches-as-new-gamified-poker-tool/) |
| Lucid, DTO, Postflop+, GTO Gecko | Mobile and web drill trainers, quizzes, ratings | $10–$50/mo | Study | SOURCED(https://gtogecko.com/blog/best-gto-apps-platforms) (a competitor's own comparison) |
| WASM Postflop, TexasSolver | Free open-source solvers | Free | Off-table solver | SOURCED(https://github.com/bupticybee/TexasSolver) |
| Flopzilla Pro | Range and equity visualiser | $25 one-time | Study | SOURCED(https://www.flopzilla.com/purchase/) |
| Primedope | Free variance simulator: 70% and 95% bands, sample paths, downswing odds, risk of ruin, and your actual results plotted against the simulated bands | Free | Study | SOURCED(https://www.primedope.com/poker-variance-calculator/) |

### AI coaching and hand review

| Product | What it does | Price | Positioning | Source |
|---|---|---|---|---|
| EdgeCore | Voice AI coach that reviews uploaded hand histories and ranks leaks by severity | Closed beta, no public price | "Not an RTA tool … post-session" | SOURCED(https://www.pokernews.com/poker-tools/edge-core/) |
| QuintAce in WPT Global | Operator-built AI coach in the client: session review, street-by-street review, AI chat | Not stated | "Exclusively for post-session analysis" | SOURCED(https://worldpokerdeals.com/blog/quintace-wpt-global-built-in-ai-coach-hand-analysis) |
| Octopi Poker | Training site with leak analytics and an assistant that navigates study material | Free; $25–$300/mo | Study | SOURCED(https://www.pokernews.com/poker-tools/octopi-poker/) |
| DriveHUD 3 AI review | As above | Included | Study | SOURCED(https://drivehud.com/) |

Research context: two benchmarks report unaided LLMs far below solver baselines at poker (PokerBench; the GTO Wizard Benchmark, March 2026). One eval repository claims large gains once equity tools are attached, on the author's own numbers. SOURCED(https://arxiv.org/abs/2603.23660), SOURCED(https://arxiv.org/abs/2501.08328v2), SOURCED(https://github.com/yangstar89/poker-agent-evals)

### Real-time assistance and bots sold to consumers

| Product | What it does | Price and model | How it pitches detection | Reputation | Source |
|---|---|---|---|---|---|
| RTA.poker | Second PC reads the table through a capture card and overlays solver advice; the user clicks | €750–€850/mo; trial of a few hours; no refunds after | "Close to impossible" to detect because of the two-computer setup | One negative directory review found | SOURCED(https://rta.poker/) |
| PokerBotAI | Advice mode or autopilot on Android/PC; managed "farm"; also sells liquidity bots and bot detection to club owners | Licence from about $1,000 plus per-hand "fuel", or a profit split | Timing randomisation, IP/GPS matching; states bots break most rooms' terms and restriction is always a risk | Winrate claims are the vendor's own; no independent review found | SOURCED(https://pokerbotai.com/) |
| 3UpGaming | Bot and white-label software | $1,800 to $15,000 cited by reviewers | "Zero ban rate" alleged by a reviewer | 2 of 3 Trustpilot reviews allege a scam and refused refunds; company disputes | SOURCED(https://www.trustpilot.com/review/3upgaming.com) |
| OpenHoldem | Open-source screen-scraping bot framework | Free | — | Long-lived hobby project | SOURCED(https://www.wikipedia.org/wiki/Computer_poker_player) (search snippet only) |
| Holdem Indicator | Odds overlay with opponent stats | About $99 one-time (affiliate page) | Sold as an "allowed" calculator | Vendor-side claims only | SOURCED(https://statsdrone.com/affiliate-programs/iholdem-indicator-affiliates) |

How the segment is sold: three models (high monthly subscription, licence plus metered hands, profit share), at 10 to 30 times the price of study tools; refund terms are hostile; much of the promotion runs through Telegram and spam pages on hijacked domains. Several names often cited (GTO Hero, NZT, Shanky, Warbot) returned no reliable source at all. No "works on any site" vision advisor with a reliable source was found other than the capture-card product above.

### LLM and MCP poker agents

| Item | What it is | Maturity | Source |
|---|---|---|---|
| PokerVector | Local hand-history engine with 54 MCP tools; ACR histories only | v1.0, listed 2026-10 | SOURCED(https://lobehub.com/mcp/nicrook-pokervector) |
| pokerai-bet/mcp | MCP wrapper over a paid solver API; README says RTA at real-money tables is prohibited | 0 stars | SOURCED(https://github.com/pokerai-bet/mcp) |
| Smarter-Poker MCP, vedsmehta/poker-mcp, mcp_poker | Equity and range utilities, a study simulator, a sandbox game server | Hobby | SOURCED(https://github.com/Smarter-Poker/smarter-poker-mcp), SOURCED(https://github.com/vedsmehta/poker-mcp) |
| Kaggle Game Arena poker, PokerBattle.ai, Husky Hold'em Bench | LLM-versus-LLM exhibitions and benchmarks, play money | Benchmarks, not products | SOURCED(https://blog.google/innovation-and-ai/models-and-research/google-deepmind/kaggle-game-arena-updates/), SOURCED(https://neurips.cc/virtual/2025/loc/san-diego/122372) |

No MCP server found drives a real client, and none joins live table state, an engine, a simulator and gated action tools.

## B6. Their features against Part A's gaps

| Gap found in Part A | Who ships it | State here |
|---|---|---|
| Hand review / replayer | DriveHUD, HM3, PT4, CoinPoker in-client; AI review in DriveHUD, EdgeCore, QuintAce | Hands are recorded; no replayer, no review screen. An on-demand LLM explanation exists for the current spot only (`Table.tsx:181`). |
| Leak report ranked by money lost | Hand2Note, DriveHUD, PT4 LeakTracker, EdgeCore | By-position and by-hand-class results are computed (`summary.ts:52-53`) and shown to nobody but an MCP client. |
| Results graph with all-in EV | PokerCraft, Poker Copilot | None. No graph of any kind. |
| Variance bands on real results | Primedope (standalone). No tracker found drawing bands on its own graph | Lab has intervals for simulated play; real play has none. Building this would put the app ahead of the trackers, not level with them. |
| Rake and rakeback tracking | Not advertised by any tracker page fetched; Primedope has a rake calculator; PokerCraft is criticised for omitting rake | Exact per-session rake is computed (`summary.ts:60-62`) and not displayed. |
| Range visualiser | Flopzilla, every trainer | One opening chart. Other charts exist in the engine and over MCP `get_range`. |
| Training / drill mode | GTO Wizard, Lucid, DTO, Gecko, PokerSnowie | None. The simulator already seats the engine against a fitted pool; a human seat is the missing piece. |
| Table / seat selection | Dead on major rooms: PokerStars prohibits ring-game selection tools, CoinPoker banned seat scripts, Stake hides names until you post | MEMORY: unbuildable here (no lobby access). Not worth pursuing. |
| Mobile companion | Bankroll and session apps, most now with an "AI coach" chat | None. Low priority. |

What this product has that the field does not (INFERRED from absence in the landscape, so "not found" rather than "does not exist"):

- **Paired, duplicate-deal comparison of two strategies against a pool fitted from recorded opponents, with a resolved / not-resolved verdict and a bankroll bootstrap.** Trainers grade against GTO; Primedope simulates from a winrate you type in. Nothing found measures "is setting B better than A against the players I actually meet".
- **An MCP surface that joins live table state, the engine, the simulator, decision replay and session summaries.** Other poker MCP servers are utilities or sandboxes.
- **Numbers shown with their caveats.** The Lab banner, the "+7.5 ±4.1, not a promised winrate" card and the Players sample-size rule are unusual in a segment where vendors quote unaudited 10–40 bb/100.
- **A hand-history source for a room that publishes none.** That is also a prohibited act on that room (below).

What the field has that this product lacks: any solver or GTO baseline, a replayer, a leak report a human can open, a results graph, more than one verified site, any platform but Windows.

## B7. Where the durable value is

Stated plainly, because it decides which features are worth building.

**How rooms draw the line** (operator policy, not opinion):

- PokerStars permits at all times only basic odds displays, static charts and hotkeys; permits solvers and "any AI models to get advice on what action to take" only with the client closed; and prohibits at all times bots, "any tool or service that offers real-time advice", tools that delay a decision "by either a specific or randomised amount of time", ring-game selection tools, and "the use of AI models/tools to develop any type of software/tools that are against our rules". SOURCED(https://www.pokerstars.com/poker/room/prohibited/), re-fetched.
- Stake's Security & Ecology policy prohibits software that enables play "without User intervention or reduce[s] the requirement of a User to make decisions and/or execute actions", "any tool enabling real-time advice during a Poker Game", seating scripts, virtual machines and remote control software; a third-party review adds hand-history import and conversion tools. SOURCED(https://stake.com/policies/poker-security-ecology) via search fragments only (page returns 403); SOURCED(https://worldpokerdeals.com/rakeback-deals/stake-poker-review).
- GGPoker announced in October 2026 that all third-party poker and automation software must be closed before its client opens, naming PokerTracker 4, Hold'em Manager 3 and Jurojin, alongside screen-capture blocking and win-rate anomaly detection. SOURCED(https://www.pokernews.com/news/2026/10/ggpoker-bans-huds-52622.htm), re-fetched. The sub-agent's source gives 2026-12-01 as the date client-side scanning begins. SOURCED(https://www.vip-grinders.com/?p=150941)
- CoinPoker banned HUDs, trackers, in-play study tools and live coaching from 2026-06-09. SOURCED(https://somuchpoker.com/news/coinpoker-bans-huds-and-third-party-tools)
- The trigger for the 2026 tightening was security: trojaned builds of two table managers in a superuser case with reported losses up to $4M. SOURCED(https://www.casino.org/news/online-poker-cheating-scandal-may-have-cost-players-up-to-4m/)

**Enforcement** is contractual: closure and confiscation, with proceeds redistributed to affected players (CoinPoker: 98 bot accounts, $156,446 to 1,360 players, January 2026; QQPK: 893 accounts, October 2026). No 2025–2026 prosecution or regulator action aimed at bot sellers or users was found. SOURCED(https://www.pokerlistings.com/news/and-yet-there-are-poker-bots-there-ignition-bovada-controversy-of-january-2026), SOURCED(https://www.pokerlistings.com/news/over-800-bots-or-more-the-madness-surrounding-qqpk)

**What that means for this product:**

1. Its two headline features — live advice over the table and unattended play — are in the category every room checked prohibits, and the room it is built for names both. The app says so itself at the terms step (`Onboarding.tsx:323-326`). The other players at those tables have not agreed to play against software, which is why rooms confiscate and redistribute. That is the market's view and it is not softening: the 2026 direction is toward scanning for any third-party process.
2. The humanisation, session-shaping, capture-hiding and cursor-drift controls (`Autopilot.tsx:669-1155`; `Settings.tsx:314-318`) exist to defeat that enforcement. They are also the least durable engineering in the product: each is a bet against a detection team, on a room with about 600 peak players (SOURCED, same Stake review), and PokerStars' policy already names timing randomisers specifically.
3. The economics do not carry the risk. MEMORY: the engine is about break-even after rake, with rake taking roughly half the gross edge. A user stakes their whole account balance on a tool whose own measured expectation is near zero.
4. The parts with value that survives any room's policy are the ones used away from a live real-money table: the paired simulator, the session report and replay, the range and profile tooling, opponent-pool statistics from past sessions, post-session LLM review, and MCP as a study interface. These are also where the unmet needs in Part A sit and where the tolerated market is growing (EdgeCore, QuintAce, DriveHUD's AI review all launched or shipped in 2026 with an explicit "post-session" label).
5. Play-money and private games are legitimate places for the live features. The app already detects play money (`autopilot.ts:756-776`) and the Any Site page already says "Start on play money" (`Vision.tsx:517`). A product positioned as "practise against the pool, review afterwards, automate only where you are allowed to" could be sold in the open; the current one is positioned by its package description as an "unattended … autopilot" and inherits the reputation of the segment in the RTA table above.

So for prioritising: anything that makes the tool better for study, review and measurement holds its value whatever the rooms do. Anything that only makes unattended real-money play run longer or look more human has value only while it goes undetected, and puts the customer's balance at stake for an expectation the project's own data puts near zero.

---

# Part C — ranked improvements

Ranked by durable user value first, effort second. Items 1–8 are worth doing under any positioning. Items 9–12 are ordinary UX debt.

| # | Improvement | User impact | Effort | Evidence |
|---|---|---|---|---|
| 1 | **Results page for the human.** Surface `summariseSession` per session and across sessions: hands, net, bb/100 with its 95% interval, rake paid, stack-off subtotal, by position, by hand class, biggest pots; a cumulative graph with a variance band; filters by stake, profile hash and build. | Ends the cycle of reading noise and re-tuning. Gives the first honest answer to "is it working". Puts rake on screen. | M (the computation exists) | VERIFIED `summary.ts:20-68`; `History.tsx:133-184`; A4 table. Competitors rank leaks by money lost; none found draws bands on real results. |
| 2 | **Honest live readout.** Remove the coloured bb/100 from the Autopilot panel and HUD strip below a meaningful sample; show net with "±" and a neutral colour; relabel History's "Avg EV" as model EV. | Removes the most direct trigger for manual stops and slider changes. | S | VERIFIED `Autopilot.tsx:293-309`; `hud/chrome.tsx:127-146`; ±321 bb/100 at 27 hands. |
| 3 | **Let the Lab test what the user built.** Any saved profile, with the bluff and mixing settings, as strategy A or B; a "Test against recommended" button on the Strategy page; store the verdict on the profile ("−2.1 ±3.0 vs Aggressive, not resolved"). | Turns tuning from guesswork into measurement, in the app, for a human. | M (`HeroConfig.tuning` exists; MCP `simulate` already does it) | VERIFIED `Lab.tsx:14-32`; `shared/sim/hero.ts:22`; `AiAccess.tsx:28`. |
| 4 | **One strategy surface.** A "what you are running" card (profile, reads, bluff, mixing, edge floor, hash); move "Use opponent reads" onto it; make the measured-positive read available without leaving a built-in; give every knob a badge: measured better / worse / wash / unmeasured, with the number. | Stops the design from manufacturing custom hashes; makes the default the best-supported choice. | M | VERIFIED `StrategyPanel.tsx:403`, `:482`; `profiles.ts:161`, `:207-214`; `Settings.tsx:249`; `shared/types.ts:929`, `:1286`. |
| 5 | **Fix copy that is false.** Licence scope (four places), "nothing to calibrate" (five), "MIT licensed / free tools", "Tight only plays solid cells", the two opposite stake recommendations, About's stale limits, the confidence label, the username placeholder. | Trust. A paying customer finds contradictions on the first three screens. | S | VERIFIED A3 #1–#12. |
| 6 | **Hand replayer and post-session review.** Step through recorded hands with the engine's answer at each hero decision; optional LLM explanation per hand using the existing bring-your-own-key path. | The table-stakes study feature the app lacks; the tolerated growth area in the market. | L | VERIFIED recorder exists, no replayer; `electron/system/ai.ts`. SOURCED DriveHUD, EdgeCore, QuintAce. |
| 7 | **Practice mode.** Seat the human in the simulator against the fitted pool, with the advisor grading each decision afterwards. | A use for the engine that needs no room's permission and no licence risk; a reason to open the app when not playing. | L | VERIFIED `shared/sim/*`; Lab runs engine-only. SOURCED GTO Wizard, Lucid, PokerSnowie trainers. |
| 8 | **Complete the range viewer.** All charts (3-bet, call, defend, jam) by seat and facing action; show the active profile's shift and any overrides; stop the viewer writing `heroPosition`. | Makes advice checkable against its source, as the page's own comment intends. | S–M | VERIFIED `Strategy.tsx:14-19`, `:54-61`; `global.d.ts:160-162` exposes only `openRange`. |
| 9 | **Onboarding repairs.** Seat pick-list from the live read; a site step that includes Any Site and play money rather than two referral buttons; either let the advisor run unlicensed as the copy says or change the copy; default the AI provider to off until a key exists. | Fewer dead ends in the first ten minutes. | S–M | VERIFIED A2.1 steps 3, 5, 6, 10. |
| 10 | **Restructure the Autopilot page.** Run view / limits / advanced, with humanisation reduced to its presets by default; surface start-of-run warnings in the page, not only the off-by-default thought console; add a real tooltip component. | The page is currently unusable as a first-run surface. | M | VERIFIED 47 number boxes; `autopilot.ts:786`; `shared/types.ts:673`. |
| 11 | **Players page that can be used.** Sort, search, the measured fold-to-c-bet and 3-bet columns, a per-villain ledger from the session report, notes; clickable sessions that open item 1. | Makes the opponent data a study asset. | M | VERIFIED `Players.tsx:113-158`, `:172-186`; `summary.ts:64`. |
| 12 | **Run continuity, where automation is allowed.** Roll the recording on a table change without ending the run; resolve the all-in switch so it never abandons a committed hand; make these the defaults for play-money and private tables first. | Addresses the 27-hand median at its cause. | M | VERIFIED `autopilot.ts:1221-1222`; `shared/types.ts:559`; MEMORY stop table. Ranked last because its value on real-money rooms is the non-durable kind described in B7. |

---

# Part D — what I did not verify

- Nothing was run. Every Part A claim is from reading source; behaviour that depends on runtime state (for example whether `status.connected` is true when playing through Any Site) is not established.
- MEMORY-tagged facts (fleet numbers, stop-kind table, which MCP clients were tested, Any Site verification status) come from the project notes, some over two months old.
- This product's own price and plan structure: not in the repo, not looked up.
- Part B: see the limits at the top of that section and section C of `product-landscape-raw.md`. In particular Stake's policy is quoted from fragments, GGPoker's 2026-12-01 scanning date is single-sourced, and user sentiment for trackers and solvers is thin.

