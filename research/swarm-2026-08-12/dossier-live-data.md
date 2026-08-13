# Dossier: live-data

**Headline:** There are ZERO hands recorded on the current fixed build (pot fix + capture fix + all-in-CALL gate all landed 8/12 ~09:17-10:01 PDT, after the last session ended 08:48 PDT), post-Tier-1 winrate is statistically indistinguishable from pre-fix (-86 vs -17 bb/100 on clean sessions, CI95 spans ±360 bb/100 at n=114), and stack-off spew is confirmed still the dominant leak: excluding all-in/≥80%-stack hands the bot runs +103 bb/100 in both epochs.

## Key findings
- POST-POT-FIX SAMPLE IS ZERO. All 39 session dirs in C:/Users/Krypt/AppData/Roaming/Krypt Poker+/sessions/ span 2026-08-08T23:10 to 2026-08-12T08:48 PDT. The pot double-count fix, T1.1 capture fix, and allowAllIn CALL-gate fix were memorialized 8/12 09:17-17:18 PDT — after the last recorded hand. Every conclusion below is from PRE-pot-fix, PRE-capture-fix code; the 5k-hand Tier-1 validation is 0% complete for the actual current build.
- Q1 winrate, pre vs post Tier-1 (cutoff 8/11 16:00 PDT; first post-fix session 16:11): using the trusted metric (last hand event's netBB per session, per reading-session-data.md), clean sessions only (frame-derived net agrees AND single chipsPerBB): pre-Tier1 = 349 hands, -57.6bb, -16.5 bb/100; post-Tier1 = 114 hands, -98.1bb, -86.1 bb/100. All-sessions figures: pre 956 hands -24.4 bb/100; post 150 hands -110.7 bb/100. Nominally WORSE post-fix, but per-hand sd is 15-26bb, so CI95 on the post sample is [-448, +276] bb/100 — no measurable difference either way. Note Tier-1 itself was a moving target inside epoch B: the minConfidence veto fix, position lock, 3-bet-caller range, and jam cap all landed mid-epoch; the 'after all follow-ups' subset (>=8/11 18:00) is only 78 clean hands at -72.3 bb/100, CI95 [-581, +436].
- Q3 stack-off claim CONFIRMED on fresh data: in post-Tier1 clean sessions (114 hands, net -98.1bb, glitch-filtered), 13 loss hands with >=80% stack committed or all-in lost -201.9bb = 206% of the net loss; the other 101 hands run +102.8 bb/100. Same shape pre-Tier1 clean: 21 stack-off losses -412.7bb vs net -57.6bb; excluding them +108.3 bb/100. The prior '6 stack-offs = 89% of losses' (from Desktop/userdata, 1513 hands) generalizes: loss concentration in a handful of stack-offs is the structural signature of this bot in both datasets and both epochs.
- Q3 detail — post-Tier1 stack-offs still happened and all big ones went in via CALL, the exact allowAllIn gate hole later fixed: (a) 2026-08-11T18-47-59 hand 30: 99 UTG, committed 106bb on an 87.1bb start stack via flop BET>RAISE>CALL, -87.1bb; (b) 2026-08-11T17-31-49 hand 11: JJ BB check-CALLed off 46bb/40.5bb stack on the turn, -40.5bb (this is the documented JJ bust that prompted the 3-bet-caller range fix); (c) 2026-08-12T08-31-23 hand 5: 54s CO, 34.9bb (56% of stack) on the river, -34.5bb — under the 98%-of-stack gate threshold, matching the open 'range/price question' flagged in where-the-money-actually-goes.md. Top 3 stack-offs = -162.1bb = 165% of the epoch's entire net loss.
- Q2 top loss sources post-Tier1 (clean, glitch-filtered; gross loss -322.8bb over 114 hands): (1) postflop all-in CALLs: flop-CALL -87.1 + turn-CALL x4 -70.8 = -157.9bb, 49% of gross loss; (2) preflop attrition without stack-off: n=5, -48.7bb (15%), dominated by AQo SB -31.1bb (committed 31.6bb of 96bb preflop, then lost); (3) big-commit 40-80% of stack: n=2, -46.5bb (14%), incl. the 54s river hand. River/flop/turn 'normal' losses total only -27.2bb (8%) — consistent with the prior finding that ordinary postflop play is fine.
- Q4 sample sizes and power: post-Tier1 hands = 150 total / 114 clean (2-3% of the 5k target); post-current-build = 0. Per-hand sd ~20bb means even 5,000 hands gives a CI95 of ~±55 bb/100; detecting a 30 bb/100 improvement needs ~17k hands at this variance. Raw bb/100 is not a usable validation metric at feasible sample sizes; the non-stack-off winrate (+103 to +108 bb/100, stable across epochs, much lower variance) plus a count/size audit of stack-off hands is.
- Data-quality: 10 glitch hands where recorded loss exceeds committed+3bb (phantom loss -1,584bb total, e.g. 2026-08-10T15-53-04 hand 227: QQ resultBB -464.5 with only 1bb committed) — 9 of 10 are in non-clean sessions; the glitch filter and clean-session restriction were applied to everything above. Session 2026-08-11T16-11-00 spans a chipsPerBB change (eventNet -67 vs frameNet -16.4) making its per-hand units garbage — it was excluded; this is 33 of the 36 excluded post-Tier1 hands. runs.json sums -131.8bb over 14 runs/246 hands but only covers 8/11-8/12 and includes table-change garbage rows; hands.json holds 391 decision records (8/11 01:43 - 8/12 08:48), no results — neither adds winrate signal beyond sessions/.

## Recommendations
- Highest priority is measurement, not tuning: run the next batch (target >=500 hands as a first checkpoint) on the current build — pot fix, T1.1 capture fix, and the allowAllIn CALL-gate all have ZERO live hands. Re-baseline before judging Tier 1 or starting Tier 2, exactly as pot-was-double-counted.md prescribes. Run npm run check:session first per standing memory.
- Extend stack-off protection from per-action to cumulative-commitment: the fixed gate (toCallBB >= stackBB*0.98) would have caught none of the three biggest post-Tier1 losses cleanly — 99 got there via BET>RAISE>CALL sequence, JJ via check-call, 54s at 56% of stack. Add a rule that once cumulative hand commitment crosses ~40% of start-of-hand stack, further CALLs require equity >= corrected required equity + margin against a stack-off range (not the generic caller range).
- Never let a run span a table change: chipsPerBB switching mid-session corrupted netBB and per-hand resultBB units in 2026-08-11T16-11-00 (and pre-fix sessions 16-57-58, 21-56-54, 15-53-04), costing 33 of 150 post-fix hands their attribution. Enforce stop-on-table-change in autopilot.ts, or at minimum re-emit a session-start event with the new chipsPerBB so units can be rebuilt.
- Change the Tier-1 validation metric: track (a) non-stack-off bb/100 (stable ~+103-108 both epochs, low variance) and (b) count + total bb of hands with >=80% stack committed per 100 hands, instead of raw bb/100 which needs ~17k hands for a 30bb/100 resolution. The tier1-strategy-fixes-shipped.md watch-metrics (c-bet %, BB fold-vs-raise, heroWasAggressor rate) remain valid complements.
- Keep the glitch filter (|resultBB| <= committed + 3bb for losses) and the clean-session restriction (frame-net agreement + single chipsPerBB) in any future analysis of pre-8/12 sessions; without them epoch A gross loss is inflated ~1.9x by -1,584bb of phantom stack-read losses. Post-capture-fix sessions should sum exactly — verify sum(resultBB)==netBB on the first new session as a build check.
- Watch the end-of-session short-stack pattern: 2026-08-11T23-19-33 ground 41.8bb down to 6.5bb partly via a series of <13bb preflop all-ins (AJo, AKo, A3s, KJo) — individually small but a stop-loss or rebuy-to-full policy would remove the degenerate short-stack regime from the data.

## Detail
# Live app data mining — Krypt Poker+ (C:/Users/Krypt/AppData/Roaming/Krypt Poker+/)

## Methodology
- Scripts: `C:/Users/Krypt/AppData/Local/Temp/claude/C--Users-Krypt-Desktop-pokerai/d544ae4b-214d-4855-9d22-a0f18a686f5e/scratchpad/refine.js` (authoritative; outputs `refine_report.txt`, plus `hands_flat.json`). An earlier first-pass script in the same dir was superseded (and later overwritten by another agent working the Desktop/userdata set — its numbers here all come from `refine.js`).
- Field-trust rules from `reading-session-data.md` applied: session totals = last `hand` event's `netBB`; per-hand losses = `resultBB`; per-hand wins never trusted raw (award lag); `frames.jsonl` used as ground-truth cross-check (hero seat stack, first vs last frame).
- **Clean session** = frame-derived net agrees with event net (tolerance max(2bb, 15%)) AND a single `chipsPerBB` across all frames. 39 dirs → 36 with events → 18 clean with hands (12 pre-Tier1, 6 post).
- **Glitch filter**: loss hands with |resultBB| > committed+3bb are stack-read artifacts (10 found, -1,584bb phantom, e.g. QQ -464.5bb with 1bb committed in 2026-08-10T15-53-04 hand 227); excluded from loss attribution.
- **Epoch cutoffs** (all PDT, ms timestamps in session-start events): Tier-1 = 2026-08-11 16:00 (first post-fix session 16:11, per tier1-strategy-fixes-shipped.md \"first post-fix session 2026-08-11 evening\"); pot fix = 2026-08-12 09:00. Timezone verified: session-start `at` 1786548683876 = 8/12 08:31:23 PDT, matching dir name.

## Q1 — Winrate pre vs post fixes
| Cohort | Sessions | Hands | Net bb | bb/100 | CI95 (bb/100) |
|---|---|---|---|---|---|
| Pre-Tier1, all | 23 | 956 | -232.8 | -24.4 | [-272, +224] |
| Pre-Tier1, clean | 12 | 349 | -57.6 | -16.5 | [-171, +138] |
| Post-Tier1, all | 9 | 150 | -166.1 | -110.7 | [-531, +310] |
| Post-Tier1, clean | 6 | 114 | -98.1 | -86.1 | [-448, +276] |
| Post-all-8/11-followups (>=18:00), clean | 4 | 78 | -56.4 | -72.3 | [-581, +436] |
| Post-pot-fix (8/12 >=09:00) | 0 | **0** | — | — | — |

CI from per-hand netBB deltas (aggregate-reliable per trust notes; sd 15-26 bb/hand). **Verdict: no measurable improvement; nominally worse but the sample cannot distinguish -86 from -17.** Epoch B is also internally heterogeneous — the minConfidence-veto fix, position lock, THREE_BET_CALLER range, and jam cap all landed *during* it (bust session 2026-08-11T17-31-49, 11 hands -42.95bb, is both data and the trigger for fixes 2-3).

**Critical timeline fact:** last recorded hand 8/12 08:48 PDT; capture-fix memory written 09:17 PDT, pot-fix 10:01 PDT, allowAllIn-CALL-gate (where-the-money) 17:18 PDT. The 8/12 morning sessions (08-31-23: -77.5bb bust in 8 hands HU 0.01/0.02; 08-40-14/08-46-36: 3 hands at 100/200 chips ended by \"Could not find an enabled Call button\" action-failures) all ran the OLD code. Epoch C is empty; the 5k validation is 0% done for the shipping build.

## Q2 — Top loss sources (post-Tier1 clean, glitch-filtered; gross loss -322.8bb / net -98.1bb / 114 hands)
1. **Postflop all-in CALLs — -157.9bb (49% of gross)**: flop CALL n=1 (99 UTG, 2026-08-11T18-47-59 n30, committed 106bb on 87.1bb stack via BET>RAISE>CALL, -87.1) + turn CALL n=4 -70.8 (JJ BB check-call-off 46bb/40.5bb stack, -40.5, in 17-31-49 n11; KQo -17.3; J4o BB -12.5; 43o -6.0).
2. **Preflop non-stack-off attrition — -48.7bb (15%)**: n=5, dominated by AQo SB -31.1 (committed 31.6bb of 96.1bb preflop, 2026-08-11T16-51-10 n8).
3. **Big-commit 40-80% of stack — -46.5bb (14%)**: n=2, incl. 54s CO river -34.5 at 56% of stack (2026-08-12T08-31-23 n5) — exactly the under-the-gate-threshold case left open in where-the-money-actually-goes.md.
Residual river/flop/turn small losses: -27.2bb (8%). Ordinary postflop play is not the leak.

## Q3 — Stack-off claim re-test
Prior claim (Desktop/userdata, 1,513 hands): 6 preflop stack-offs = -289.6 of -325.1bb net (89%). Fresh live data (different dataset, hero flippedpro):
- Post-Tier1 clean: **13 all-in/≥80%-committed loss hands = -201.9bb = 206% of the -98.1bb net**; the other 101 hands run **+102.8 bb/100**. Top 3 alone (-87.1, -40.5, -34.5) are 165% of net loss.
- Pre-Tier1 clean: 21 such hands = -412.7bb vs -57.6 net (716%); excluding them **+108.3 bb/100**.
So the concentration structure replicates in both epochs: **stack-off spew is still happening post-Tier-1** and remains THE lever. Mechanism note: every large post-fix stack-off went in via CALL (not raise) — the `allowAllIn` gate hole — and the gate fix has zero validating hands. Six of the 13 post-fix \"stack-offs\" are end-of-session short-stack shoves in 2026-08-11T23-19-33 losing <13bb each (a stack-depth policy issue, not range spew).

## Q4 — Sample size & power
- Post-Tier1: 150 hands (114 clean) = 2.3-3% of the 5k target. Post-current-build: 0.
- With per-hand sd ~20bb: CI95 half-width ≈ 3920/√n bb/100 → n=114: ±367; n=1,000: ±124; n=5,000: ±55. Detecting a 30 bb/100 change needs ~17k hands. **Raw bb/100 cannot validate Tier 1 at any feasible N**; use non-stack-off bb/100 (+103-108, stable, low sd) plus stack-off count/size per 100 hands, and the process metrics from tier1-strategy-fixes-shipped.md (c-bet %, BB fold-vs-raise, heroWasAggressor≈PFR).

## Caveats
- All \"post-fix\" numbers still ran the doubled-pot sizing code (pre-8/12), so post-Tier-1 sizing behavior observed here does not represent the current build.
- resultBB wins lag one hand (award timing), so win-side attribution (e.g. the +63.5bb session 2026-08-11T18-47-59) is only trusted at session level.
- Excluded from attribution: 2026-08-11T16-11-00 (33 hands, chipsPerBB changed mid-run; eventNet -67 vs frameNet -16.4 — runs.json/netBB and per-hand units garbage there, consistent with the documented table-change failure mode).
- hands.json (391 rows, 8/11-8/12, decisions only, no results) and runs.json (14 runs, sum -131.8bb, includes table-change garbage) add no independent winrate signal; sessions/*/session.jsonl + frames.jsonl are the record.
