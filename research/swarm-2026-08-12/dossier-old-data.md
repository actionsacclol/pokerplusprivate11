# Dossier: old-data

**Headline:** Over 1,281 result-validated bug-era hands the bot runs -22.0 BB/100 overall but +8.2 BB/100 in pots under 25BB — the entire loss (and more) sits in 17 big-pot hands (-1,076.6 BB), of which 7 preflop commitments (-522.7 BB) and a cluster of oversized low-equity jams and mispriced calls that the pot double-count bug made look priced-in.

## Key findings
- SAMPLE: 6 export dirs -> 53 unique sessions (deduped by sessionId|hero|table), 5 hero accounts, 1,664 hands with acted decisions. Money-trusted subset = 1,281 hands (28 frames-validated sessions covering 1,226 hands + 1 reconciled no-frames session). 383 hands (5 Alnsolis no-frames sessions from userdata/5) EXCLUDED from money aggregates: rebuys/stack-rebases corrupt both resultBB and netBB there (e.g. session 2026-08-12T15-17-10: per-hand sum -681 vs event net -25). Behavior stats (VPIP/PFR) use all 1,664.
- SCHEMA TRAP CONFIRMED: 85% of decision events are mode:'assistant' streaming previews, not acted decisions (e.g. session 08-08-33: 1,907 decisions, 1,672 previews, 233 actions). Any analysis that doesn't filter mode==='assistant' is garbage. Non-preview decision counts match action-event counts within ~1%.
- OVERALL: -281.8 BB / 1,281 hands = -22.0 BB/100. Small/medium pots (|result|<25BB, n=1,250): +102.0 BB = +8.2 BB/100. Big pots: 17 hands lost >=25BB summing -1,076.6 BB vs 14 hands won >=25BB summing +692.9 BB. The 24 hands losing >=20BB sum -1,233.8 BB = 4.4x the total net loss. Confirms the prior: stack-off discipline is THE lever; everything else is already a small winner.
- BY STREET (last hero decision): river is NOT a leak: +14.6 BB over 101 hands (+14.5 BB/100). Flop +9.0/76. Turn is the worst rate: -74.7 BB over 42 hands (-178 BB/100). Preflop -230.6/1,062 (-21.7, blinds + 3-bet disasters). Worst street/action cells: preflop-as-last-action CALL -214.8 BB over 16 hands (-1,343 BB/100), river FOLD -203.0 over 15 (money committed earlier then surrendered), flop CALL -104.0 over 7.
- POT SIZE (double-count-corrected, /2 pre, /1.5 post): pots 25-60BB net -298.9 over 32 hands; 60BB+ net -276.4 over 20; every bucket below 25BB is net positive (<3BB: +113.6/621; 3-10: +16.5/481; 10-25: +163.5/127).
- STACK-OFFS CHARACTERIZED (17 losers >=25BB): 7 preflop-committed (-522.7 BB): AKo 4-bet-jam raise-to 95.5BB at ~194BB deep (-115.6); 98s CALL 83BB = 84% of stack, eq 0.30 vs corrected req 0.48, EV -32BB (-97.0); 77 CALL 104BB all-in, eq 0.38 vs req 0.48, EV -22 (-87.8); AQs CALL 44.5BB in 3-bet pot, eq 0.29 vs req 0.40, EV -12 (-87.5); JJ CALL 58BB with 33BB stack (+EV cooler, -78.1); A5s open-jam 30.5BB into 6.5BB corrected pot at eq 0.13 (-30.7); A2s jam 26.5BB at eq 0.20 (-26.0). 10 postflop (-553.9 BB): worst is Qh8h turn ALL-IN 115.5BB into ~42BB corrected pot with FD+OESD eq 0.47 (-146.5, a 2.75x-pot semibluff jam); TQ river CALL 65BB with third pair+gutshot on complete board, eq 0.24 vs req 0.36, EV -22 (-84.4, the dead-draw bug in action); QQ turn call on 4-spade board (-76.5, marginally +EV); AK river overbet-bluff line (-51.5); two pure dead-draw river bluffs at eq 0.08/0.17 (-28.1/-32.0).
- EV VERDICT AT COMMITMENT: 5 of the big calls were -EV at the moment of commitment BY THE ENGINE'S OWN EQUITY once the pot is corrected (aggregate immediate EV deficit ~ -91BB); 4 were +EV coolers (JJ, QQ, overpair-JJ, two-pair) that are just variance; the jam-type losses relied on fold equity while risking 2-5x the corrected pot with 13-47% equity. Smoking gun: recorded requiredEquity on the -EV calls was 0.13-0.32 (computed off the ~2x inflated pot) while the corrected requirement was 0.23-0.48 — every one looked priced-in to the engine and was not. The double-count bug is causally upstream of most of the call-type stack-offs.
- 3-BET POTS: only 49 hands faced a 3-bet (2.9% of hands) but they account for ~-524 BB across the 30 money-trusted ones: FOLD n=36 (-108.2 over 20 money hands, forfeited opens), CALL n=8 with JJx3/TT/AQsx2/KQs (-203.4 over 6), RAISE n=5 with AKx2/QQx2/KK (-212.9 over 4). Flatting JJ/AQs and getting stacked postflop is the repeated shape (3 of the 17 big losers).
- REPEATED STRUCTURAL MISTAKES (counts): (a) oversized low-equity jams risking >=2x corrected pot at eq<=0.47: >=5 occurrences (A5s, A2s, A9o, 99, Qh8h), all lost when called; (b) dead draws on complete river boards: 24 hands had a draw-labeled river decision, 13 took aggressive action, net -46.7 BB — real but modest, confirms the disabled river guard was correct; (c) off-chart VPIPs (chartWeight=0): 54 hands, -97.8 BB over 35 money hands (-279 BB/100) vs on-chart -102 BB/100 — off-chart entries lose ~2.7x faster; (d) top-pair/overpair overvalue is NOT a major leak: only 7 money hands put >=15BB in postflop with one pair (net -115.2, dominated by 2 hands); (e) humanizer mixing is innocent: 12 mixed actions out of 2,599.
- VPIP/PFR (n=1,661 hands): overall 23.7% / 15.8%. UTG 15.4/14.4 (n=383), UTG1 16.0/10.7 (75), LJ 17.4/9.8 (92), HJ 21.8/17.3 (220), CO 24.4/17.6 (221), BTN 27.6/22.7 (330), SB 21.9/17.4 (178), BB 47.7/5.2 (155). Preflop discipline is structurally sane (tight-aggressive, positional widening). Results by position: CO +81.6, SB +53.8, BTN +52.0, UTG +17.7 BB/100 positive; BB -302 BB/100 (n=123; 5 of the 17 big losers were BB hands — far worse than the unavoidable -30 to -50) and HJ/LJ/UTG1 negative, but positional BB/100 at n=52-292 with 80BB-swing hands carries SE of roughly +/-25-90 BB/100 — treat as direction only.
- DATA RELIABILITY MEASUREMENTS: resultBB is near-exact on folds (1,035 non-blind preflop folds: 97.5% exactly 0) but misses late pot awards on wins; netBB running total is polluted by rebuys in no-frames sessions; frames-sampled stack deltas reconcile with event nets in 26/28 sessions (the +463 'garbage run' from memory is actually -99 by frames, confirmed). Fallback estimator (resultBB + clamped late award) validated against frames: 95% of non-fold hands within 2BB, MAE 4.4BB.

## Recommendations
- Gate PRICED commitments, not just all-in clicks: the five -EV stack-off calls were at 43-84% of stack — under the existing toCallBB >= 0.98*stack gate. Add: any CALL or RAISE committing >40% of effective stack must pass corrected-pot required equity with a margin (e.g. equity >= req + 0.05). This alone addresses ~-330 BB of the observed -1,077 BB big-pot loss.
- Cap jam sizing: forbid semibluff/bluff jams risking more than ~1.5x the (corrected) pot when equity-when-called < 0.50, and any raise-jam risking >2x pot with equity < 0.35 (kills the A5s/A2s/A9o/Qh8h pattern, ~-320 BB observed). The Qh8h hand alone (115.5BB into a 42BB pot with 47% equity) was the single biggest loss in the dataset.
- 3-bet defense rework: at these stack depths stop flatting JJ/TT/AQs out of position to 3-bets (observed -203 BB on 6 flats); prefer 4-bet-or-fold, and restrict deep-stack (>150BB) AK 4-bet-jams. Re-measure after the pot fix — the doubled pot made every 3-bet call look priced.
- Trust the post-2026-08-12 pot fix as the primary EV repair: most call-type stack-offs were 'correctly' taken by the engine against a 2x-inflated pot. Re-baseline on >=5k post-fix hands expecting the +8.2 BB/100 small-pot skill to survive; do NOT retune postflop aggression (flop/river are already winning; turn's -178 BB/100 is 42 hands, mostly the jam/call disasters).
- Trim the marginal leaks after the big ones: drop off-chart VPIPs (54 hands, -279 BB/100 — set mix maxFrequency lower or maxCostBB tighter), and keep the river dead-draw guard fix (13 aggressive dead-draw river actions cost ~-47 BB).
- Data hygiene for future mining: log an explicit rebuy/top-up event and a per-hand heroCommittedBB field (the 383 excluded Alnsolis hands were unusable because rebuys are indistinguishable from pot awards in resultBB/netBB); always filter decision events with mode==='assistant'; keep frames.jsonl in every export — it was the only way to adjudicate totals.

## Detail
## Data & Methodology

Sources: `C:/Users/Krypt/Desktop/userdata/{1..6}` — dirs 1 and 4 standard exports; 2 nests under `untitled folder/`; 3 under `all data for yuhgo/`; 5 is a single bundle `krypt-poker-Aln-2026-08-12T23-48-42.json` (24 sessions, events only, no frames); 6 holds 9 bare session dirs. After dedupe by `sessionId|hero|table`: **53 sessions, 5 heroes (CrapsCrus809, Alnsolis, ruirob, nonamesign2, limasakw78), 1,664 hands**.

Analysis scripts (Node): `.../scratchpad/load.js` (loader/hand-grouper), `frames_result.js` (frames stack sampling), `result_model.js` (per-hand result estimator + validation), `final.js` (loss surface + stack-offs), `behavior.js` (VPIP/PFR, 3-bet, patterns), `validate.js`, `debug_lag.js`.

**Critical schema findings** (verified numerically):
1. **85% of `decision` events are `mode:"assistant"` previews** that were never acted on; non-preview decisions match `action` event counts within ~1%. All prior conclusions drawn without this filter are suspect.
2. **Per-hand result model**: `resultBB` is near-exact on folds (97.5% of 1,035 non-blind preflop folds read exactly 0) but misses pot awards landing after the hand-end stamp; `netBB` is reliable per-session but its deltas lag and it absorbs rebuys. Final estimator: folds → `min(resultBB,0)`; non-folds → hero (stack+bet) sampled from `frames.jsonl` 2.2s after each hand event; no-frames non-folds → `resultBB` + non-negative clamped late award (validated vs frames: MAE 4.4BB, 95% within 2BB). Frames reconcile with event nets in 26/28 sessions; the memory's "+463 garbage run" (2026-08-12T02-33-48) is -99 by frames.
3. **Excluded from money aggregates**: 5 Alnsolis no-frames sessions (383 hands) where rebuys/stack-rebases corrupt both result fields (worst: session 15-17-10, per-hand sum -681 vs event net -25; a river-fold hand shows +144.5). They still count for behavior stats.
4. Pot correction for the double-count bug: recorded `potBB` divided by 2 preflop / 1.5 postflop (per measured medians in project memory). `requiredEquity` recomputed as `toCall/(potCorr+toCall)`.

## Q1 — Where the money goes (1,281 result-trusted hands, -281.8 BB, -22.0 BB/100)

- **Concentration**: 24 hands losing ≥20BB sum -1,233.8 BB (438% of net). Top-10 losers -866.7. Big-pot ledger: 17 losses ≥25BB (-1,076.6) vs 14 wins ≥25BB (+692.9). **All other 1,250 hands: +102.0 BB = +8.2 BB/100.**
- **Street** (last hero decision): preflop -230.6/1,062; flop +9.0/76; turn -74.7/42 (-178 BB/100); river +14.6/101 (**river fine — prior confirmed**). Worst cells: preflop/CALL -214.8/16; river/FOLD -203.0/15; flop/CALL -104.0/7.
- **Corrected pot bucket**: 25-60BB -298.9/32 (-934 BB/100); 60BB+ -276.4/20 (-1,382 BB/100); every bucket <25BB net positive.
- **Hand class at biggest-money decision** (worst): POST combo-draw -182.3/5; PRE AKo -119.0/8; PRE 98s -98.0/5; PRE 77 -89.3/4; POST weak-pair -82.0/9; PRE JJ -70.1/8.

## Q2 — Stack-off census (all 17 ≥25BB losers, plus all-in/committing candidates)

Preflop-committed 7 hands / -522.7 BB; postflop 10 / -553.9 BB. Calls 9, jams/bets 8. Verdicts at commitment (engine's own equity, corrected pot):
- **Clearly -EV calls (5)**: 98s call 83BB (eq .30 / req .48, EV -31.9), 77 call 104BB (.38/.48, -21.8), AQs 3-bet-pot call 44.5BB (.29/.40, -12.3), TQ river call 65BB third-pair+gutshot on complete board (.24/.36, -22.3), KJ turn call 26BB (.29/.33, -3.1). Aggregate immediate EV deficit ≈ -91BB. In every case recorded `requiredEquity` (off the doubled pot) sat below true requirement — the bug made them look priced.
- **+EV coolers (4)**: JJ 58BB for 33BB stack (+48.7), QQ turn (+6.4), JJ overpair flop (+52.1), 64-two-pair turn (+31.4). Not fixable; variance.
- **Oversized low-equity jams (5+)**: Qh8h turn ALL-IN 115.5BB into ~42BB pot, eq .47 (-146.5, biggest single loss); AKo 4-bet to 95.5 at 194BB deep (-115.6); A5s jam 30.5 into 6.5, eq .13 (-30.7); A2s jam 26.5, eq .20 (-26.0); A9o jam eq .06 (-5). Risk 2-5x corrected pot with 13-47% equity — fold-equity-dependent spew.
- Gate coverage: only 2 of the 9 big calls exceeded the shipped `toCallBB ≥ 0.98·stack` gate; the -EV ones sat at 43-84% of stack.

## Q3 — Repeated structural mistakes

1. Oversized semibluff/bluff jams (≥5 cases, ~-320BB) — sizing, not hand selection.
2. Mispriced huge calls under the inflated pot (5 cases, ~-330BB realized).
3. 3-bet pots: 49 faced (2.9% of hands), ~-524 BB across 30 money hands; flatting JJ/AQs then stacking off is the repeated line. Even the premium-4-bet bucket (AK/QQ/KK) ran -212.9/4 — partly coolers, partly deep-stack jam sizing.
4. Dead draws on river: 24 hands, 13 aggressive, -46.7 BB (two pure-air bets at eq .08/.17 cost -60.1). Real, modest, already fixed.
5. Off-chart VPIPs: 54 hands, -279 BB/100 vs on-chart -102 BB/100 (the latter inflated by stack-offs in strong hands).
6. NOT found: systemic top-pair overvalue (7 qualifying hands, 2 drive the loss); humanizer mixing (12/2,599 actions); river fold-model miscalibration.

## Q4 — Preflop discipline (n=1,661)

Overall VPIP 23.7 / PFR 15.8. By position (VPIP/PFR, n): UTG 15.4/14.4 (383), UTG1 16.0/10.7 (75), LJ 17.4/9.8 (92), HJ 21.8/17.3 (220), CO 24.4/17.6 (221), BTN 27.6/22.7 (330), SB 21.9/17.4 (178), BB 47.7/5.2 (155). Structurally sound TAG profile. Results: CO +81.6, SB +53.8, BTN +52.0, UTG +17.7 BB/100; BB -302 BB/100 (5 of 17 big losers were BB hands); HJ -59.6, LJ -194.7, UTG1 -156. **Caveat**: positional BB/100 at n=52-292 with individual hands swinging ±150BB has standard errors of ±25-90 BB/100; only the BB's excess loss (driven by identifiable stack-offs) and the positive late-position trend are meaningful.

## Confidence & caveats

- All amounts are Gold-Coin BB (free-play). Bug-era data: recorded pots ~2x; corrections are median-based approximations, so per-decision EV numbers carry ±20-30% uncertainty.
- 17 big losers is a small sample; per-category verdicts rest on the engine's own equity estimates vs assumed villain ranges.
- Per-hand attribution can smear ±few BB between adjacent hands around late pot awards; totals are frames-anchored.
- The prior "6 stack-offs = 89% of losses" is directionally confirmed on this larger set: top-6 losers = -618.8 BB = 2.2x the entire net loss; the tail fully explains the deficit.
