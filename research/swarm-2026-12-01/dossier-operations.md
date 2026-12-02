# Dossier: operations — the non-strategy levers on profit

Swarm 2026-12-01, lens: everything that is not card play. Builds on `swarm-2026-09-13/dossier-auto-table-change.md`, `dossier-table-selection-data.md`, `dossier-economics.md` and `synthesis.md`; it does not repeat them.

Tags: **VERIFIED** = read in current code at file:line, or measured here from data on this machine. **INFERRED** = reasoned from verified facts, not observed. **SOURCED(url)** = from the web; "[A]" marks an affiliate review, "[O]" an official page, "[N]" news.

Scratch (this folder, all read-only against the data): `ops-collect.mjs` → `ops-sessions.json`, `ops-runs.json`; `ops-analyse.mjs`, `ops-restart.mjs`, `ops-downtime.mjs`, `ops-allin.mjs` (stops and run length); `ops-hh.mjs` → `ops-hh-hands.json`; `ops-hh-analyse.mjs`, `ops-hh-analyse2.mjs`, `ops-cap.mjs` (table quality, depth, rake); `ops-sim-*.txt`, `ops-simsum.mjs` (simulator matrix).

---

## Headline

1. **The site removed table selection.** Stake seats cash players through a "Seat Me" system: you pick a stake and are placed at random, and nicknames are hidden until you post the big blind. SOURCED [N] pokerlistings.com/news/whats-new-on-stake-poker-the-rundown (in place by August 2025), [A] pokercalendar.asia/en/stake-poker-review/. The only selection move left is leave-and-re-roll. On the newest hand-history data the leave rule replays at **−21 bb/100 [−62, +12]** (wrong sign, unresolved). Do not build a leave action.
2. **Rakeback is confirmed dead: 3.5% of rake, about 0.7 bb/100.** The official help page now states it for poker. There is no poker rake race or leaderboard on either site.
3. **The one structural rake lever on Stake is the "Next!" fast-fold pool** (launched March 2026): 6-max, 100bb, NL2–NL50, rake cap 7bb instead of 15–16bb. The cap alone is worth about +2 bb/100 (simulator +2.1; projection on the measured pots +1.9 to +2.5); hands per hour would roughly triple or more. The app cannot play it today (a new table id every hand is a halt), and the pool is unmeasured. A 5% room with a 4bb cap measures +8.0 in the same simulation, but there is no reader for one.
4. **Runs last longer than the 479-run baseline** (median 27 → 67 hands since 2026-09-13; within the one user present in every era, 19 → 33 → 100). Attended downtime is only 5.3% of time. Longevity is a volume lever, and volume multiplies an edge that is not yet distinguishable from zero.
5. **One operational default costs real big blinds.** With "Allow all-ins" off (the shipped default, `shared/types.ts:559`), 24 of 77 sessions ended on the all-in halt, one per 91 hands, with a mean 37bb of pot equity on the table at the stop. That is the cheapest fix in this dossier.
6. **Format: six-max, 100bb or less, and stand up when deep.** Six- and nine-handed show the same winrate, but six-handed has two thirds of the per-hand sd (6.1 vs 9.3). At 120bb and over the bot runs −46 bb/100 [−85, −11] and loses its big pots 17 to 11; at 160bb and over the sd is 14.1. The winrate gap is one user and unresolved; the variance is not in doubt.

---

## 1. Session longevity

### 1.1 Every path that ends or pauses a run (current code)

All VERIFIED in `electron/system/autopilot.ts` unless another file is named. "Passes" are loop ticks, about 0.9 s each (`intervalMs` default 900, `shared/types.ts:549`).

| # | Path | Where | Trigger | Stop kind | Status |
|---|---|---|---|---|---|
| 1 | Manual stop | `:578`; callers `ipc.ts:561`, `main.ts:207` (panic hotkey), `main.ts:351` (app closing), `mcp.ts:1698`, `mcp.ts:1986` | user or AI client | manual | by design |
| 2 | Blinds unreadable | `:925–937`, limit `BLINDS_UNREAD_HALT = 20` (`:294`) | no blind text and no carried stake for 20 passes | table-change | new since 2026-09-13; see 1.3 |
| 3 | Hero not in seat list | `:986–998`, `HERO_MISSING_HALT = 12` (`:410`) | no seat with hero's name for 12 passes | seat-lost | unchanged in shipped builds; `HandMemory` hold (source of 2026-11-21, unbuilt) covers only name flicker |
| 4 | Busted | `:1011–1016`, `BUST_CONFIRMATIONS = 3` (`:419`) | readable zero stack between hands, 3 passes | busted | by design (app never buys in) |
| 5 | User ticked Sit out | `:1032–1047` | client's own Sit-out box | none — waits forever | pause, by design |
| 6 | Benched, no chips readable | `:1083–1168`, `BENCHED_NO_CHIPS_HALT = 5` (`:439`) | client benched hero, stack not printed, 5 passes | busted if the pot explains it, else seat-lost | fixed 2026-08-21 |
| 7 | Benched with chips | `:1171–1207`, `SIT_BACK_ATTEMPTS = 3` (`:430`) | clicks "I'm Back"; halts after 3 consecutive re-benchings | action-failed | recovers, bounded |
| 8 | Table id changed | `:1221` | `tableId !== sessionTableId`, **one pass, no confirmation** | table-change | unchanged |
| 9 | Stake changed | `:1235–1256`, `STAKE_CHANGE_CONFIRMATIONS = 3` (`:278`) | chips-per-bb differs for 3 passes | table-change | false positives fixed (`shared/stake/price.ts:221` carries the last stake) |
| 10 | Blocked player dealt in | `:1416–1419` | name on the block list | blocked-player | by design |
| 11 | Licence invalid | `:1434–1439`, rechecked every 5 min (`:102`) | offline token check fails | error | by design |
| 12 | Stop-loss / stop-win | `:1463–1471` | net vs limits, after the 3 s settle in `shared/limits.ts` (`:1450–1462`) | stop-loss / stop-win | live-edit bug fixed 2026-09-13 |
| 13 | Hand / time limit | `:1475–1481` | shaped limits (defaults 200 hands, 120 min, `types.ts:557–558`) | hand-limit / time-limit | by design |
| 14 | Deliberate break | `:1703`, `maybeTakeBreak` `:2914` | humanize `breakEveryHands` (default off) | none — resumes | pause |
| 15 | Cards face down | `:1712–1725` | 5 passes on hero's turn | bad-read | bounded |
| 16 | No action bar | `:1736–1747` | 4 passes | bad-read | bounded |
| 17 | Doubtful read | `:1752–1797` | unknown card face, `table.blocking` (includes two tables mounted, `stakeTable.ts:956`), hole cards ≠ 2, pot zero, position unknown, duplicate card — **each on a single pass** | unknown-card / bad-read | single-pass, but rare in data (3 of 794 runs) |
| 18 | All-in with the switch off | `:2204–2241` | engine wants a stack-sized action and `allowAllIn` is false (default) | all-in | widened 2026-09-13 (`commitsStack`); see 1.3 |
| 19 | Click did not land | `:2500–2529`, `CLICK_GIVE_UP = 5` (`:132`) | 5 passes without an enabled button | action-failed | bounded retry |
| 20 | Transport failure | `:2629–2664`, `TRANSPORT_GIVE_UP = 8` (`:142`), classifier regex `:151–155` | 8 consecutive failed passes; reconnects in between | error | recovers, but see 1.3 |
| 21 | Any other thrown error | `:2632` | message not matched by the classifier | error | fatal on first occurrence |

`'low-confidence'` exists in `AutopilotStopKind` (`shared/types.ts:461`) but nothing emits it. VERIFIED by grep.

There is no desktop notification on any halt: no `Notification` use anywhere in `electron/` or `src/`. VERIFIED by grep. A user who walked away learns of a stop when they come back.

### 1.2 Re-measurement

Corpus: every export and raw session folder on this machine (Downloads, Desktop, `Desktop/data`, `datapok`, `1.7data`, `%APPDATA%/Krypt Poker+/sessions`), deduplicated on session id + table. **794 autopilot runs, 38,766 hands, 13 named users plus unlabelled raw folders.** VERIFIED (`ops-collect.mjs`, `ops-analyse.mjs`). The earlier 479-run cut is a subset.

| era | runs | hands | median hands | mean hands | median minutes | stops per 1,000 hands | involuntary stops per 1,000 hands |
|---|---|---|---|---|---|---|---|
| A: to 2026-08-15 | 353 | 11,712 | 17 | 33.2 | 19.9 | 30.1 | 18.1 |
| B: 08-16 to 09-12 | 394 | 22,351 | 33 | 56.7 | 37.2 | 17.6 | 11.9 |
| C: from 09-13 (1.8.0 late, 2.5.0, one 2.7.0 run) | 47 | 4,703 | 67 | 100.1 | 46.4 | 10.0 | 4.7 |

"Involuntary" excludes manual stops and the four limits.

**Caveat that matters:** era C is two users, and 38 of its 47 runs are one of them. The clean comparison is within that user: median run **19 → 33 → 100 hands** across the three eras (35, 71 and 34 runs). VERIFIED (`ops-downtime.mjs`). The direction is real; attributing it to the fixes rather than to that user raising their own limits is INFERRED. No 2.6.x or 2.7.x fleet export is on this machine, so the newest builds are measured on one 22-hand local run.

Stop reasons, classified from the stop message (checked against `runs.json` `stopKind` on the 678 runs that have both; they disagree only where the message is generic, such as block-list stops):

| class | era A | era B | era C | what moved it |
|---|---|---|---|---|
| manual | 19.3% | 25.1% | 42.6% | — |
| table-change: stake "changed" | 19.3% | 1.0% | 0 | fixed (stake carry) |
| table-change: table id | 3.1% | 12.2% | 8.5% | not fixed |
| table-change: blinds unreadable | 0 | 0 | **19.1%** | introduced 2026-09-13 |
| seat-lost: hero missing | 0 | 20.8% | 2.1% | check added 2026-08-16; user mix after |
| busted (bench) | 0 | 15.5% | 4.3% | user mix |
| error: unrecovered transport | 11.3% | 2.3% | 0 | fixed (reconnect) |
| error: reconnect gave up | 0 | 3.6% | 4.3% | not fixed |
| stop-loss | 11.0% | 1.5% | 4.3% | limits settle; both era-C cases are pre-fix or play money |
| click failed | 5.4% | 0.8% | 2.1% | amount fallback; one "Max" failure remains on 1.8.0 |
| all-in halt | 5.1% | 1.3% | 4.3% | not fixed |
| time / hand limit | 3.4% | 3.6% | 2.1% | — |

**Recorder defect found on the way.** `recorder.write()` deliberately lets the record's own `kind` win (`electron/system/recorder.ts:205–209`), so the `stop` event loses the stop kind that `halt()` passes, and `session-end` carries only the message. VERIFIED on the newest local session's last line. The stop kind survives only in `runs.json`, which raw session folders do not include. Fix: write it as `stopKind`.

### 1.3 What still ends runs needlessly

**(a) The all-in halt strands the stack — the only item here that costs big blinds, not volume.** VERIFIED (`ops-allin.mjs`):

- 77 sessions ran with `allowAllIn: false` (2,190 hands, 12 users). **24 of them (31%) ended on the all-in halt: one per 91 hands.** The 717 sessions with it on had one.
- At those 24 stops the last decision shows a mean pot of 48bb and a mean **37bb equity share of the pot** (equity × pot; median 17bb) left for a human to collect. The engine's own EV for the action it was refused averages 45bb. Nine of the 24 are small preflop short-stack jams; the mean is carried by about ten large postflop spots. Examples: a flopped set at 90% with 13.3bb in; trip kings at 93% with 27.5bb in; a rivered set at 82% in a 100bb pot.
- After an all-in halt the same user's next session starts a median 3.2 minutes later; only 40% restart within 2 minutes. The action clock is far shorter. INFERRED: most of these hands were folded by the clock.
- Upper bound if every one was abandoned: 11.5 halts per 1,000 hands × 37bb ≈ **43 bb/100 on switch-off hands**. Those are 5.6% of fleet hands, so about 2.4 bb/100 fleet-wide, concentrated on new users in their first hundred hands.

The engine still is not told the switch is off: `allowAllIn` appears nowhere in `shared/poker/` (VERIFIED by grep), so it commits most of a stack and the limits layer refuses the last step. Cheapest fix: ship the default on. Better fix: when the switch is off and the clock is nearly out, take the engine's action rather than fold a 90% hand.

**(b) "Cannot find context with specified id" is still fatal.** The transport classifier (`autopilot.ts:151–155`) does not match it, nor "CDP Runtime.evaluate timed out". VERIFIED by reading the regex and by grep. 9 runs ended on the first and 1 on the second (eras A and B, builds 1.2.0–1.7.0). None in era C, but nothing changed in the code. One alternation fixes it.

**(c) The reconnect gives up after 8 passes.** Eight consecutive failures is roughly 8–30 seconds depending on connect timeouts. 16 runs ended that way (median 37 hands, two of them past 100 hands in era C); **10 of the 16 had no restart within an hour**, the highest unattended-death share of any class. A back-off that keeps trying for a few minutes costs nothing: the client benches hero meanwhile and path 7 already sits back in.

**(d) "The table went away" is 20% of all runs and the app cannot follow.** Table id changed (63 runs), hero missing (83), blinds unreadable (9), reconnect found no table frame (8). VERIFIED (`ops-restart.mjs`):

- After a table-id halt the same user's next session is on a **different table within 10 minutes in 90%** of cases; after hero-missing, 70%. Only 5–6% resume on the same table. So these are real moves, not misreads, and the `HandMemory` name-hold will remove few of them.
- The 9 blinds-unreadable halts all hit one user, median 122 hands in (one at 525). In the two traced, the halt lands 19–20 s after a hand closes at a table that had thinned to two or three players. INFERRED: hero is no longer at a table (it broke, or the user left without pressing Stop), the table id went null, so the stake carry in `price.ts:227` refused and the 20-pass guard fired. The label "table-change" is right; the message blames the blind read.
- Sessions ending in a table change had a mean 4.4 players dealt in at the end against 6.3 for manual stops (n = 9 and 33, 1.8.0+ only). INFERRED: thin tables are what people leave.

Under Seat Me a human "table change" is leave → Seat Me → new table. The cheap repair is a **rollover**: when the table id changes and hero is found seated with readable blinds for a few passes, close the recording and open a new one instead of halting. No new click, no money moved by the app.

**(e) Busts.** 63 runs; 49% had no restart within an hour. By design the app does not buy in. The client's own auto-rebuy would cover it, and memory says to keep that off until the 2.7.0 in-hand top-up accounting is field-verified.

**(f) Manual stops are 23–43% of runs and mostly not "done for the day".** 48% are followed by a new session on the same table within 10 minutes (median gap 0.1 min). INFERRED: users stop to change a setting and start again.

### 1.4 What longevity is worth

VERIFIED (`ops-downtime.mjs`): summing every between-run gap of an hour or less, **attended downtime is 5.3% of attended time** (2,661 minutes of gaps against 47,145 in a run). By class, as a share of in-run time: manual 0.8%, seat-lost 0.8%, table-change 0.7%, busted 0.6%, error 0.6%. Removing every involuntary stop buys an attended user about 4% more hands.

The unattended case is larger but unmeasurable from stops alone. About 120 involuntary stops (15% of runs) had no restart within an hour. If each would have run another hour at 54 hands, that is roughly +17% volume. INFERRED upper bound.

On a median user-day there are 6 runs and 277 hands, with 66% of the span between first start and last end spent in a run (105 user-days). VERIFIED.

**Volume is worth winrate × hands. At a net winrate of +4.6 ±16 bb/100 that is zero within error.** Longevity work earns data, and it earns money only after an edge exists.

---

## 2. Table selection

### 2.1 Capability today

VERIFIED: none.

- No lobby read, no join, no leave, no seat choice, no buy-in. The click vocabulary is still FOLD, CHECK, CALL, BET, RAISE, ALL-IN, OPEN, SIT-BACK, DEAL-ACCEPT/DECLINE, CONFIRM-CHECK/FOLD (`shared/stake/actions.ts`); grep for leave/lobby/join/buy-in in `stakeTable.ts`, `labels.ts`, `actions.ts`, `extractor.ts` finds only comments.
- MCP `set_seat_state` supports `sitIn: true` only and refuses anything else (`electron/system/mcp.ts:1639–1656`).
- Two tables mounted blocks every read (`electron/system/stakeTable.ts:956–962`).
- No `tableQuality` / `scoreTable` exists anywhere. `opponents.atTable(table)` (`electron/system/opponents.ts:696`) and the hand-history roster are the inputs it would use; both are computed every pass and nothing consumes them for this.
- New since September: MCP `inspect_table_markup` (`mcp.ts:1720`) can inventory the table chrome in one live session, which was the missing prerequisite ("3.0") in the September dossier.

### 2.2 The site side changed the question

SOURCED: Stake cash seating runs through "Seat Me"; no table picking; nicknames hidden until the big blind is posted; no source shows average pot, players per flop or a waitlist in the lobby. [N] pokerlistings.com/news/whats-new-on-stake-poker-the-rundown, [A] pokercalendar.asia/en/stake-poker-review/, [A] somuchpoker.com/online-poker/review/stake-poker, [A] worldpokerdeals.com/rakeback-deals/stake-poker-review. The September dossier had this as "new for 2026, unverified"; it is real and older (August 2025).

So "table selection" on Stake means exactly one thing: score the table you were dealt, and leave to be re-seated at random.

### 2.3 Fresh field evidence

1.8.0+ hand history, 96 sessions, 8,039 hero hands, two users (over 90% one user, 91% at 0.01/0.02, tunings swept). Villain stats are **causal**: each villain's VPIP/PFR is built only from hands seen before the deal, in this user's own history, minimum 20 hands, placeholder "Player N" names excluded. All intervals are session bootstraps. VERIFIED (`ops-hh.mjs`, `ops-hh-analyse.mjs`).

| cut | hands | bb/100 | CI95 |
|---|---|---|---|
| loose player (VPIP ≥ 40%) known at the table | 5,078 | −15.7 | [−37.0, +5.8] |
| none known | 2,155 | −11.6 | [−29.9, +8.0] |
| **difference** | | **−4.1** | [−40.5, +24.6] |
| passive fish (VPIP ≥ 40, gap ≥ 25) present | 4,656 | −6.2 | [−29.4, +14.8] |
| none | 2,577 | −29.5 | [−47.5, −10.9] |
| **difference** | | **+23.3** | [−10.3, +53.9] |
| loosest third of tables minus tightest third (average VPIP ≥ 33% vs < 25%) | 2,411 each | +14.5 | [−26.8, +65.2] |
| **leave rule replay**: from hand 15, stay only while a loose player is known present — stay minus leave | 4,427 / 1,889 | **−21.4** | [−61.6, +12.0] |
| same, from hand 30 | 3,771 / 1,718 | −22.9 | [−69.9, +13.5] |

Three readings:

- **Nothing resolves, and the two fish definitions disagree in sign.** This matches the September result on 1.6.0+ (+10.4 [−20.7, +43.0]). Three independent cuts across two dossiers now span zero.
- **A loose player is the normal case at 0.01/0.02, not the rare one.** 70% of scored hands had one known present. The 20-hand minimum inflates that (a 28% player shows ≥ 40% over 20 hands about one time in ten), but the "four tables in five have no fish" figure came from the hand-weighted fish share and understates presence at nine-handed micro tables. A "no loose player → leave" rule would cut about 30% of volume, not 80%.
- **Rosters do not hold still.** 60.2% of named villains are gone 40 hands later (n = 814), replicating September's 59.8%.

The simulator result stands as the memory records it: the loose-table gain is entirely stack-offs, the channel the sim flatters, and non-stack-off play is six times worse at loose tables. Nothing here rescues it.

### 2.4 The cheapest version, and where to stop

| stage | what | cost | verdict |
|---|---|---|---|
| i | **Instrument.** `shared/tableQuality.ts` pure function over `opponents.atTable()` + the last 25 hand-history hands; write an `observation` `table-quality {score, confidence, looseSeats, dealtIn, handsAtTable}` every 20 hands from the place `recorder.frame()` is called (`autopilot.ts:951`) | 0.5–1 d | build — zero behaviour change, and it is the only way the next round can answer this |
| ii | **Recommend.** One HUD line and a desktop notification when the score has been low for 3 boundaries | +0.25 d | optional; harmless |
| iii | **Auto-leave.** Label inventory via `inspect_table_markup`, a LEAVE action, `npm run bake`, a `table-left` stop kind | 3–4 d | **do not build** on a −21 [−62, +12] replay, at a site whose stated purpose for Seat Me is to stop this, and whose policy names seating scripts |

**How to validate (stage i data).** Hero bb/100 by score tercile, session bootstrap, on a cohort with one strategy hash. At a per-hand sd of 8.5 a two-arm difference of ±30 bb/100 needs about 6,200 hands per arm before clustering, so plan on 18,000+ scored hands — four rounds. Cross-check in the simulator with `--pool-vpip-min/--pool-vpip-max`, reading the non-stack-off row only. Kill criterion: top minus bottom tercile under +20 with a CI through zero.

---

## 3. Rake and rakeback

### 3.1 The rake table

SOURCED, six affiliate pages agree; stake.com's Card Room Rules page refuses automated fetches, so no official copy was read. [A] worldpokerdeals.com/rakeback-deals/stake-poker-review (checked 2026-11-22), [A] worldpokerdeals.com/rakeback-deals/stake-us-poker-review, [A] pokerfuse.com/online-poker/international/stake-poker-review/, [A] cardplayer.com/online-poker/stake-us-review, [A] pokerlistings.com/poker-sites/stake-us-poker/stake-us-poker-rakeback.

**7% of the pot, no flop no drop, unchanged in 2026.** It was raised from 5% in late 2024: [N] pokerlistings.com/news/stake-poker-follows-pokerstars-in-raising-rake-what-players-are-saying. stake.com and stake.us now show the same caps; the tighter stake.us caps in the September dossier appear in no current source.

| blinds | cap, 2 players | 3–4 players | 5+ players | 5+ cap in bb | Next! 6-max cap |
|---|---|---|---|---|---|
| 0.01/0.02 | 0.16 | 0.26 | 0.32 | 16 | 0.14 (7bb) |
| 0.02/0.04 | 0.32 | 0.52 | 0.60 | 15 | 0.28 (7bb) |
| 0.05/0.10 | 0.75 | 1.20 | 1.50 | 15 | 0.70 (7bb) |
| 0.10/0.20 | 1.25 | 2.00 | 2.50 | 12.5 | 1.40 (7bb) |
| 0.25/0.50 | 2.50 | 4.00 | 5.00 | 10 | 3.50 (7bb) |
| 0.50/1 | 4.00 | 6.40 | 8.00 | 8 | not offered |

Next! caps: [A] pokerfuse.com/l493 (stake.us; stake.com's not found, presumed the same). No rake-free or reduced-rake tables were found. Short-handed play keeps 7% and only lowers the cap.

Field check, VERIFIED (`ops-hh-analyse2.mjs`): at 0.01/0.02 the median rake is 14bb in pots of 200–400bb and still 14bb above 400bb, so the cap binds where the table says. Two corrections follow:

- **The simulator's rake cap is wrong but harmless.** `MEASURED_RAKE` is `{percent: 0.07, capBB: 30}` (`shared/poker/rake.ts:43`); the published and observed cap is 15–16bb. Rerun at 16bb the result moves 0.1 bb/100 (section 3.4).
- Recorded `rakeBB` has misread outliers up to 369bb at 0.01/0.02. Any rake total must clamp at the cap.

### 3.2 Rakeback, VIP, promotions

| item | terms | value to a micro grinder | source |
|---|---|---|---|
| VIP rakeback | "Regarding poker, it is calculated as 3.5% of the rake." Flat; no tier escalation found | 3.5% × ~21 bb/100 = **0.7 bb/100**. At $5/day of rake, $0.18/day | [O] help.stake.com/en/articles/4821738-what-is-rakeback |
| unlocking it | VIP Bronze ($10,000 wagered) or a code at sign-up | — | [O] same; [A] pokerfuse |
| poker toward VIP progress | counts, per three reviews; conversion rate not published | ~0 at micro | [A] pokercalendar, worldpokerdeals, cardplayer |
| affiliate rakeback deals | all the same 3.5%; no uplift found | 0 | [A] somuchpoker.com/online-poker/rakeback-deal/stake-poker |
| Bad Beat Jackpot ($1M) | funded by 3% of ring-game rake; quads beaten; runs to 2026-12-31 | a lottery; expectation at most the 3% it is funded from | [A] pokerfuse, worldpokerdeals |
| Next! Drops ($1M per site) | random 3–100bb drops, Next! tables only; odds not published | not quantifiable | [A] worldpokerdeals.com/promotions/next-tables-promotion-drops-at-stake-poker |
| rake race / leaderboard | none exists on either site | 0 | all sources |
| poker deposit bonus | none | 0 | all sources |
| freerolls | sources conflict (daily $500 × 3, code-gated $200–300, or none) | ≤ cents per entry | [A] |
| stake.us daily bonus | 1 SC per day, 3× playthrough; whether poker clears playthrough not found | about $0.90/day regardless of play — larger than the rakeback at micro | [A] worldpokerdeals stake-us review |

**The September conflict is resolved: poker qualifies, and it is 3.5% of rake.** Of the ~21 bb/100 the bot pays, rakeback returns about 0.7. Nothing else on the site returns a measurable amount to a micro-stakes player. The lever stays dead.

### 3.3 Other rooms at the same stakes

SOURCED: [A] worldpokerdeals.com/poker-rooms-rake-comparison (May 2026, reproducing primedope), primedope.com/online-poker-rake-comparison-rake-calculator/ (November 2026), [A] worldpokerdeals.com/rakeback-deals/ggpoker-rakeback, [N] pokerlistings.com/news/coinpoker-updates-coinrewards-in-july-2026, [A] vip-grinders.com/rakeback-deals/wpt-global-review, [N] pokerlistings.com/news/bcpoker-rake-cap-lowered-starting-may-9-2026. "Gross" is the per-player average from primedope's hand database for 6-max; it is not the same metric as the hero-attributed ~21 here.

| room | rake / 5+ cap at micros | gross bb/100 (NL2 / 5 / 10 / 25) | rakeback | net |
|---|---|---|---|---|
| Stake | 7% / 10–16bb (Next! 7bb) | not published | 3.5% | — |
| RedStar (iPoker) | 6.67% to NL10 | 11.9 / 11.2 / 11.9 / 8.5 | not found | — |
| GGPoker | 5% / 10bb | 9.1 / 9.1 / 9.1 / 8.8 | about 5% effective at the lowest tier | ~8.6 |
| ACR | 5% / $3 (never binds at micro) | 8.9 / 8.9 / 8.9 / 8.85 | 27% flat | ~6.5 |
| CoinPoker | 5% / 8–10bb | 8.9 / 8.1 / 8.4 / 8.3 | daily 15% removed July 2026 | not found |
| WPT Global | 4% / 6bb at NL5–NL20 | 6.2 (NL50 only) | none at NLH micros | ~6.2 |
| BCPoker | 5% / 4bb since May 2026 | 7.4 (NL50 only) | not found | — |

Unresolved: primedope's per-stake numbers for several rooms sit behind its interactive calculator; the researcher's attempt to pull the data endpoint was blocked by the permission system and was not worked around.

What it means for this bot, INFERRED by scaling the measured burden: at micros the percentage drives cost because pots rarely reach the cap. A 5% room charges the same play about 5/7 of ~21 = 15 bb/100 (saves ~6); 4% with a 6bb cap about 10–12 (saves ~9–11). Projected on the measured hero-won pots (`ops-cap.mjs`): 5% saves 28% of hero's rake, 4% with a 6bb cap saves 46%. That is larger than every strategy lever measured this year, and it is not free: the app reads one client. BC.Game was investigated and dropped (canvas). The vision reader exists, but autopilot through it is untested. Pool softness elsewhere is unknown.

### 3.4 What the cap change alone is worth

VERIFIED projection on the recorded hero-won raked pots, misreads clamped at the cap (`ops-cap.mjs`):

| cohort | hero rake on pots won, now | at a 7bb cap | saved |
|---|---|---|---|
| 0.01/0.02, all (6,278 hands) | 12.1 bb/100 | 10.3 | 1.9 (15%) |
| 0.01/0.02, 7–9 dealt | 12.1 | 9.5 | 2.5 |
| 0.01/0.02, 5–6 dealt | 9.7 | 8.9 | 0.8 |
| 0.05/0.1 (375 hands) | 10.2 | 7.8 | 2.4 |

The 12.1 is a floor: `rakeBB` is null on 10–18% of hand-ends and the nulls skew to big pots (memory: *fleet 2026-09-18*). Scaled to the 21–26 bb/100 measured on the cleaner export, a 7bb cap is worth **about +2 to +4 bb/100**. Only 5% of hero's raked wins exceed 7bb of rake, so this is a tail effect and a small one.

The simulator agrees. Same seed, same deals, six-handed, 20,000 hands, only the rake rule changed (`ops-sim-cap*.txt`, `ops-sim-rake*.txt`). VERIFIED runs; the differences between rows are what the sim is for:

| rake rule | total bb/100 | vs Stake standard |
|---|---|---|
| none | +34.8 | +18.5 |
| 7%, cap 30bb (the sim's default) | +16.2 | −0.1 |
| **7%, cap 16bb (Stake standard)** | +16.3 | — |
| 7%, cap 7bb (Next!) | +18.4 | **+2.1** |
| 5%, cap 4bb (the cheapest structure found elsewhere) | +24.3 | **+8.0** |

So the rake costs this bot 18.5 bb/100 six-handed in simulation, the Next! cap returns 2.1 of it, and a 5%/4bb structure returns 8.0. The sim's wrong default cap moves the answer by 0.1 and does not matter. Nine-handed, where pots are larger, the same 16bb → 7bb change is worth +4.4 (`ops-sim-s9cap*.txt`), but Stake offers the 7bb cap only in the six-max Next! pool.

---

## 4. Volume

### 4.1 Hands per hour

VERIFIED, sessions of 20+ hands, first hand to last hand (`ops-analyse.mjs`):

| players dealt in | sessions | hands | hands/hour |
|---|---|---|---|
| 7–9 | 29 | 2,809 | 53.5 |
| 5–6 | 25 | 3,848 | 57.6 |
| 3–4 | 9 | 889 | 74.9 |
| 2 | 4 | 176 | 107 |
| all sessions | 437 | — | median 53.9 (p25 49.3, p75 59.8) |

The September figure of 65 was five sessions; **54 is the fleet number.** Pace is set by other players' clocks, not by the app: the engine solves a hand in milliseconds.

At 54 hands/hour one table earns, per +1 bb/100 of true winrate: $0.011/hour at 0.01/0.02, $0.054 at 0.05/0.10, $0.108 at 0.10/0.20.

### 4.2 Multi-tabling

Site cap: six tables. SOURCED [N][A] pokerlistings, pokerfuse, cardplayer.

Architecture, VERIFIED: one of everything.

- One CDP session and one frame handle as module singletons (`electron/system/stakeTable.ts:101–102`), one remembered stake (`:125`). `connect()` attaches to the first matching page target (`:188`).
- `autopilot.ts` holds its whole run state in **71 module-level `let`s**; `stakeTable.ts` in 11. One recorder file descriptor, one `runId`.
- The extractor queries the whole document; a second mounted table blocks every read (`stakeTable.ts:956`).
- One app instance per machine: `app.requestSingleInstanceLock()` (`electron/main.ts:44`).
- CDP itself is not the limit: `Target.setAutoAttach` with `flatten: true` (`electron/system/cdp.ts:150`) already maps child targets.

So there is no cheap route. Two instances are blocked by the lock; two tables in one page are blocked by the read. The September estimate of 10–15 days stands. What limits volume after that is the site cap and the think-time model, which would have to queue decisions across tables.

### 4.3 The fast-fold pool is the real volume lever

SOURCED: "Next!" launched 2026-03-03 (stake.us) and 03-05 (stake.com): fast-fold, 6-max, 100bb buy-in, NL2 to NL50. [N] pokerlistings.com/news/stake-launches-next-tables-and-1m-drops-from-february-26.

INFERRED from how fast-fold formats behave elsewhere (not measured on Stake): 200+ hands per hour per entry, three to four times a regular table, without multi-tabling. Add the 7bb cap and the Drops promotion.

What it would need, INFERRED from code: a new table id each hand trips `autopilot.ts:1221` on the first pass, so the session model ("one table at one stake") needs a pool mode; the client needs a fast-fold button label; villain reads lose most of their value if opponents change every hand (the opponent book is keyed by name, so it still accumulates). What is unknown and decides it: the pool. Fast-fold pools elsewhere are tighter and more regular-heavy, and this bot's edge is against the loose passive tail.

---

## 5. Stake, table size, buy-in depth

### 5.1 Stake

- **Rake in bb/100 is flat across the ladder.** The 5+ cap falls only from 16bb to 10bb between 0.01/0.02 and 0.25/0.50, and the cap binds on a few percent of pots. SOURCED table above plus the September projection (21.8 → 20.1 bb/100).
- **The pool gets tougher with stake** (fish share of hands 6.2% → 4.4% → 2.3% → 1.6% → 0%; memory, measured).
- **The micro-is-worse finding is direction-only** (+68.5 ±59 within user and build, one of four users reversed; memory).
- New here, VERIFIED but weak: on the 1.8.0+ hand-history set, 0.01/0.02 runs −11.4 [−27.9, +3.7] over 7,303 hands; 0.05/0.10 is 554 hands and 0.10/0.20 is 182, too few to say anything.

- Simulator, six-handed, 20,000 hands per stake pool (`ops-sim-seats6.txt`, `ops-sim-s6stake*.txt`): 0.01/0.02 **+16.2**, 0.05/0.10 **+39.6**, 0.10/0.20 **+36.9** (each ±12.5). The whole gap is the stack-off channel (+45, +69, +64 bb/100); everything else is stake-invariant (−29.5, −30.1, −27.6). VERIFIED runs. So the simulator's "move up" is the same flattered channel as its "play nine-handed" and its "play deep", and it does not add independent support.

With a net edge of about zero, stake does not change expected profit; it scales variance in money. The defensible advice is unchanged: 0.05/0.10 rather than 0.01/0.02, stated as a direction. **Unresolved:** whether any stake has a positive net winrate on a current build. One clean 4,440-hand cohort per stake answers it to ±25.

### 5.2 Table size

| | field, hero bb/100 [session-boot CI] | hero rake on pots won | hands/hour | cap |
|---|---|---|---|---|
| 7–9 dealt | −9.6 [−28.9, +9.3], n = 5,192 | 16.5 bb/100 | 53.5 | 15–16bb |
| 5–6 dealt | −9.6 [−45.4, +19.4], n = 1,515 | 9.0 | 57.6 | 15–16bb (Next!: 7bb) |
| 3–4 dealt | −45.4 [−101.7, +15.3], n = 898 | 10.3 | 74.9 | 12–13bb |
| heads-up | −18.5 [−129.9, +75.9], n = 434 | 18.8 | 107 | 7.5–8bb |

VERIFIED (`ops-hh-analyse.mjs`). Rake figures are floors (null ledgers) and one user's.

Simulator, 20,000 hands per cell, Aggressive profile, 0.01/0.02 pool, seed 3, 100bb (`ops-sim-seats*.txt`; totals ±12.5). VERIFIED runs; read the gaps, never the levels:

| seats | total bb/100 | from stack-offs | everything else | villains per flop |
|---|---|---|---|---|
| 9 | +51.6 | +78.3 (won 78%) | −27.4 ±6.4 | 2.1 |
| 6 | +16.2 | +45.1 (won 80%) | −29.5 ±5.9 | 1.7 |
| 3 | +17.9 | +41.0 (won 85%) | −23.7 ±5.4 | 1.3 |
| 2 | +17.3 | +23.9 (won 88%) | −6.8 ±4.8 | 1.0 |

The simulator's 35 bb/100 preference for nine-handed is entirely the stack-off channel, the one `research/simulator.md` says it overstates. On everything else six and nine are the same (−29.5 vs −27.4), which is what the field shows. The two- and three-handed rows reuse ring-game villain frequencies and should not be read as heads-up results.

**Reading:** hero's winrate does not differ between six-handed and nine-handed in the field (identical point estimates). Six-handed pays less rake on hero's own pots in this data (9.0 vs 16.5 bb/100, one user), is 8% faster, is the only size with a 7bb-cap variant, and has the lower variance: per-hand sd 6.1 against 9.3 in the field (8.2 against 11.9 in the simulator), so a ±25 bb/100 verdict needs about 2,300 hands instead of 5,300. Short-handed and heads-up are unmeasured (CIs of ±60 to ±100) and Stake lists no heads-up cash tables; they arise only when a table thins. **Choose 6-max; treat anything under five dealt as a table to leave by hand.** Unresolved: whether the 6-max rake advantage survives a second user.

### 5.3 Buy-in depth

Site limits: 40–100bb; Next! is 100bb. SOURCED [A] somuchpoker, vip-grinders.

VERIFIED on the 1.8.0+ set, impossible wins (result above the displayed pot, 11 hands, +592bb — the top-up artifact) removed (`ops-hh-analyse2.mjs`):

| hero stack at the deal | hands | bb/100 | CI95 |
|---|---|---|---|
| under 40bb | 499 | +25.8 | [−38.3, +100.0] |
| 40–80bb | 1,650 | +4.5 | [−28.5, +40.1] |
| 80–120bb | 3,535 | −23.8 | [−53.6, +2.7] |
| **120bb and over** | 2,344 | **−46.3** | **[−84.8, −10.6]** |
| 120+ minus under 120 | | −35.1 | [−83.7, +7.0] |

The gradient is monotonic and the mechanism is visible: hands of 40bb or more net **+18.6 bb/100** below 120bb (34 won, 19 lost) and **−26.9 bb/100** at 120bb and over (11 won, 17 lost). Deep, the bot loses its big pots.

Against it: the difference does not clear zero; it is one user with swept tunings; on 2.5.0 alone the gap nearly vanishes (−16.2 vs −20.7, 504 deep hands); and memory records an earlier depth cut as noise. INFERRED mechanism, consistent with memory (*villain range ignores raise size*): the stack-off bands are tuned around 100bb, and a 150bb stack-off needs a much stronger hand.

**The simulator cannot arbitrate this, and says the opposite.** Six-handed, 20,000 hands per cell (`ops-sim-buy*.txt`), per-hand sd from 5,000-hand reruns:

| hero buy-in | villain stacks | total bb/100 | from stack-offs | everything else | sd, bb/hand |
|---|---|---|---|---|---|
| 40bb | pool | +14.0 | +41.5 (4.4% of hands, won 70%) | −28.7 ±3.5 | 7.0 |
| 100bb | pool | +16.2 | +45.1 (2.2%, won 80%) | −29.5 ±5.9 | 8.2 |
| 200bb | pool | +16.7 | +36.2 (1.7%, won 82%) | −19.8 ±8.1 | — |
| 200bb | matched at 200bb | +56.1 | +84.0 (1.2%, won 72%) | −28.3 ±9.2 | 21.5 |

The simulated hero wins 72% of 200bb stack-offs. In the field at 120bb and over he won 11 of 28 big pots. Simulated villains stack off at their recorded frequency whatever the depth; real ones putting 150bb in have it. This is the same sim-versus-field disagreement memory records for Anchor against Aggressive, on the same channel.

Two things the simulator can be trusted on here, because neither depends on stack-off outcomes:

- **Buying in short costs nothing it can see.** 40bb and 100bb are the same total and the same non-stack-off rate.
- **Depth is variance.** The per-hand sd is 7.0 at 40bb, 8.2 at 100bb and 21.5 at a matched 200bb. The field agrees: sd 7.2–8.4 in every bucket under 160bb and **14.1 at 160bb and over** (794 hands, −73 bb/100). A verdict that takes 4,440 hands at 100bb takes about 12,000 at 160bb+.

So the operational answer is supported on variance alone and costs nothing to build: buy in for 100bb or less and stand up once the stack passes about 130–150bb (a stop-win near +40bb), then take a new seat. Deep hands are 29% of this sample, so if the −20 to −35 gap is real it is worth roughly **+6 to +10 bb/100 overall**; if it is not, the change is winrate-neutral and still removes the fattest part of the variance. The site's "going south" rule concerns rejoining the same table with less, and Seat Me gives a different table anyway. **The winrate half is unresolved and only the field can settle it.**

---

## 6. Expected-value table

Field arithmetic at a per-hand sd of 8.5bb and 54 hands/hour. Hands for a single-arm 95% interval of ±X bb/100: ±25 → 4,440 (82 table-hours); ±10 → 27,800 (514 h); ±5 → 111,000 (2,060 h); ±3 → 308,000. A two-arm difference needs twice that per arm, and session clustering adds more. **Nothing under about 25 bb/100 is field-decidable in one round.**

| # | lever | effect | evidence | build | how to measure |
|---|---|---|---|---|---|
| 1 | Ship "Allow all-ins" on by default (or act at clock expiry instead of abandoning) | up to +43 bb/100 on switch-off hands; ~+2.4 fleet-wide; 0 for users who already turned it on | VERIFIED counts (24 halts / 2,190 hands, 37bb mean pot equity); abandonment INFERRED | minutes (`types.ts:559`) to 1 d | count `all-in` stops per 1,000 hands by setting; no winrate test needed |
| 2 | Stack-depth cap: stand up above ~130–150bb, re-seat at 100bb | +6 to +10 bb/100 if the −35 gap is real; variance falls either way (sd 14.1 at 160bb+ vs ~8) | VERIFIED field cut, CI [−84, +7], one user; the simulator disagrees on the channel it flatters | 0 (stop-win setting) to 0.5 d | the simulator cannot judge it; field: within-user bb/100 by stack bucket, about 4,400 hands under 120bb and 12,000 above |
| 3 | Play the Next! pool (7bb cap; 3–4× hands/hour) | +2 bb/100 from the cap (sim +2.1; projection +1.9 to +2.5, up to +4 scaled); volume ×3–4; pool effect unknown, could be negative | cap SOURCED; cap effect VERIFIED two ways; pace and pool INFERRED | 2–4 d plus one live markup session | field: one 4,440-hand cohort in the pool, ±25 |
| 4 | Six-max over nine-max | 0 on winrate; rake on hero's pots 9.0 vs 16.5 bb/100 in one user's data; +8% pace; verdicts in half the hands (sd 6.1 vs 9.3) | VERIFIED, one user, null-ledger floor | 0 (advice) | rake per 100 by dealt-in on a second user; exact per hand, a few thousand hands suffice |
| 5 | A 5% or 4% room | +6 to +11 bb/100 from rake arithmetic; sim +8.0 for 5%/4bb | SOURCED rates; VERIFIED in sim on this pool; the other room's pool unknown | weeks (new client reader; vision autopilot untested) | not measurable until a reader exists |
| 6 | Longevity repairs: classify "cannot find context", back off before giving up on transport, roll over on a table change, notify on halt | 0 bb/100; +4% attended volume, up to ~+17% unattended | VERIFIED stop counts and restart gaps; unattended bound INFERRED | 10 min + 0.5 d + 1 d + 0.25 d | stops per 1,000 hands by class (baseline 10.0, involuntary 4.7); exact counts, no variance problem |
| 7 | Table-quality score, record only | 0 now; the only route to ever answering table selection | field: −4 [−41, +25], +23 [−10, +54]; leave replay −21 [−62, +12] | 0.5–1 d | bb/100 by score tercile, session bootstrap, 18,000+ scored hands |
| 8 | Auto-leave on a low score | 0 ± 25; sign unstable; Seat Me allows only re-roll; policy names seating scripts | VERIFIED field cuts; SOURCED site design | 3–4 d | do not build |
| 9 | Stake: 0.05/0.10 over 0.01/0.02 | direction only; scales $ per bb ×5 | memory (+68.5 ±59, 1 of 4 users reversed); rake flat in bb (SOURCED caps) | 0 | 4,440 hands per stake on one strategy hash |
| 10 | Rakeback / VIP | +0.7 bb/100 | SOURCED [O], settled | 0 (a sign-up code) | not worth measuring |
| 11 | Multi-tabling regular tables | 0 bb/100; volume up to ×6 | VERIFIED architecture | 10–15 d | only after a positive net edge exists |

In money, for scale: +5 bb/100 at 0.05/0.10 on one table is $0.27 an hour.

---

## 7. What to build first

1. **"Allow all-ins" default on** — one line, the only operational item with a measured big-blind cost.
2. The three hygiene edits that make the next round readable: `stopKind` on the `stop` record (`recorder.ts:209`); "cannot find context" and "evaluate timed out" in the transport classifier (`autopilot.ts:152`); the simulator's cap from 30bb to 16bb (`shared/poker/rake.ts:43`).
3. Advise a stop-win near +40bb and a fresh 100bb seat, and cut the next round by stack bucket. The simulator was asked the depth question here and cannot answer it (section 5.3).
4. The `table-quality` observation, record only.
5. One live session with `inspect_table_markup` at a Next! table to learn whether the client is the same DOM. Everything about lever 3 waits on that.

Not now: auto-leave, auto-join, seat selection, multi-tabling, rakeback.

## What would falsify this

- **All-in stranding.** If frames from the 24 halted sessions show the user finishing the hand by hand inside the clock, the cost is the interruption, not 37bb. Raw folders with `frames.jsonl` for a switch-off session would settle it; none of the 24 is on this machine in raw form.
- **Depth.** If a second user's 120bb+ bucket is not negative on a current build, the gradient is one user's variance and the winrate half of lever 2 is void. The variance half stands regardless.
- **Next!.** If the pool's measured VPIP is several points tighter than the regular 0.01/0.02 tables, the cap saving is smaller than the edge given up.
- **Six-max rake.** A second user showing equal hero rake at 5–6 and 7–9 dealt reduces lever 4 to pace.
- **Table selection.** A 1.8.0+ cohort on one strategy hash with fish-present minus none at +30 or better, CI clear of zero, on 6,000+ hands per arm would reopen it; the leave-rule replay must also turn positive.
- **Longevity.** Era C is two users. A 2.6.x/2.7.x fleet export with a median run back under 40 hands would mean the improvement was that user, not the fixes.
