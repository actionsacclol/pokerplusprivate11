I now have a complete, cross-validated picture. Compiling the final report.

---

# Leak-Mining Report — Krypt Poker+ NLHE Bot (current state, 2026-08-12)

**Corpus mined:** 59 autopilot sessions / **1,476 hand events / 4,321 decision events** from `session.jsonl` across owner (39 sessions, 1,106 hands), user 1 (3 sessions, 134 hands), user 2 (17 sessions, 236 hands), plus `runs.json` (users) and `hands.json` (2,590 advice records, used for corroboration). Scripts: `scratchpad/mine.js`, `mine2.js`, `mine3.js`. Compared against the prior baseline in `research/dataReport.md` (29 owner sessions, pre-2026-08-11).

**Two algorithm generations are in this data.** 30 of 59 sessions carry `tuning` params (`openShift`, `valueGate`, `betMargin`, `villainTightness`) and new decision fields (`readConfidence`, `villainWasAggressor`, `facingPreflopRaise`). All user sessions and 10/14 recent owner sessions are the **new tuned build**; the 25 older owner sessions are the build the baseline report measured. The new build behaves materially differently — several old leaks are fixed and one large new one appeared.

---

## 1. Pooled results — and why they are not trustworthy

Results are **not reliably measurable**. Three independent accounting methods inside the same files disagree by up to 40×, because every figure is derived from screen-scraped stack/pot reads that glitch.

| Cohort | Hands | `sum(resultBB)` | stack-tracked `netBB` | `runs.json` |
|---|---|---|---|---|
| owner OLD (pre-08-11) | 859 | −1,729 (−201 bb/100) | −227 (−26 bb/100) | — none |
| owner NEW (08-11/12) | 247 | −614 (−249 bb/100) | −172 (−70 bb/100) | — none |
| **owner all** | **1,106** | **−2,343 (−212)** | **−399 (−36)** | — none |
| user 1 | 134 | −59 (−44) | −5 (−4) | **−5.3 (−4)** |
| user 2 | 236 | −328 (−139) | −194 (−82) | **+392 (+166)** |
| **COMBINED** | **1,476** | **−2,730 (−185)** | **−598 (−41)** | — |

**The two internal methods contradict each other on 13 of 39 owner sessions (5 by >100 bb).** The worst: session `2026-08-10T15-53-04` — `sum(resultBB)` = **−1,041 bb**, but stack-tracked net = **−26 bb** (a 1,015-bb phantom in one session; flagged "internally contradictory" in the baseline too, and still present).

**The "heater" is a phantom.** User 2's positive `runs.json` (+392 bb) rests entirely on run `2026-08-12T02-33-48`: `runs.json` records **+463 bb, stop-win, stack 99→562**, but that run's own hand-by-hand log shows hero **busting 99→0 (−99 bb)** over 25 hands. A stack misread inflated the stack to 562 and **false-triggered the 200-bb stop-win**. Strip that one phantom and user 2 is a clear loser by every measure (−82 bb/100 stack-tracked). The 25-hand "heater" the brief warned about is not real winnings — it is a capture bug.

**Variance:** owner per-hand SD = **25.5 bb**; 95% CI on the winrate is **±150 bb/100** at n=1,106. The point estimate is negative under every method, so *losing* is near-certain, but the **magnitude is unmeasurable** — anywhere from −36 to −212 bb/100 depending on which corrupted field you believe.

**Autopilot vs assistant mode:** all results above are autopilot (`session.jsonl`, bot executed). Assistant-mode advice (`hands.json`, `followed:true`, 363 records for user 2 / 363 for user 1) **carries no result data** — it cannot produce a bb/100 and is used below only for decision-frequency corroboration. The decision *logic* is identical in both modes.

> **Bottom line for §1:** report frequencies, not winrate. Do **not** quote a bb/100 to anyone; the number swings 6× with the choice of field, and the only positive cohort is a proven misread.

---

## 2. Action distribution & profile shift vs baseline

**By street (pooled, 4,321 decisions):**

| Street | n | FOLD | CHECK | CALL | BET | RAISE | ALL-IN |
|---|---|---|---|---|---|---|---|
| preflop | 2,583 | 65.9% | 8.8% | 5.0% | — | 18.9% | 1.3% |
| flop | 755 | 21.9% | 38.3% | 16.8% | **22.1%** | 0.8% | 0.1% |
| turn | 511 | 21.3% | 43.8% | 16.6% | 15.5% | 0.8% | 2.0% |
| river | 472 | 27.8% | 38.8% | 10.4% | 19.1% | 0.2% | 3.8% |

**Preflop fold/raise by position (pooled):** UTG 81/13, HJ 79/20, CO 64/26, **BTN 57/30**, SB 74/15, **BB 44 fold / 16 call**.

**Derived stats (hand-bucketed) and the generational shift — this is the headline of §2:**

| Metric | owner OLD (baseline build) | owner NEW | user 1 | user 2 |
|---|---|---|---|---|
| VPIP / PFR | 23.4 / 20.7 | 24.6 / 21.4 | 37.8 / 28.9 | 29.2 / 22.2 |
| Flop c-bet (heroWasAggressor) | **13.5%** | 23.1% | **75.0%** | 64.3% |
| Postflop aggression (bet+raise / postflop dec.) | **13.4%** | 15.9% | 27.1% | 24.9% |
| River bets that were <50% equity (bluffs) | **0 / 17** | 4 / 4 | 13 / 31 | 4 / 57 |
| BB preflop fold% | 58.9% (was 82.8% w/ bug) | 48.6% | 43.2% | **29.4%** |

**What changed (all improvements, do not regress):**
- **The "never bluffs / never c-bets" leak from the baseline is largely fixed in the tuned build.** C-bet went **13.5% → 64–75%**; the bot that had literally **0 river bluffs in 105 rivers** now bluffs rivers (13/31 for user 1). Postflop aggression roughly doubled.
- **The BB "0% opening range" bug is fixed.** No current fold cites *"not in the 0% opening range from BB"* (39 such folds in the baseline). BB now defends by calling 16–22%.
- Preflop range discipline is stable and sound: owner **VPIP 23 / PFR 21**, opens 2.5 bb. User builds run looser by design (`style:aggressive`, `openShift:−1`).

**What did not change / regressed:** close-spot passivity (below) and a new 3-bet leak (below). Turn barreling is *weak in the owner build specifically* — owner NEW flops 18.3% bets but **turn-bets only 4.8%** (barrel gives up on the turn); users are more consistent (turn 16–23%).

---

## 3. EV-at-decision analysis

**Equity-edge (equity − requiredEquity) vs action taken, pooled:**

| Edge bucket | n | FOLD | CHECK | CALL | BET | RAISE | ALL-IN |
|---|---|---|---|---|---|---|---|
| < −10 pt | 992 | 926 | 0 | 10 | 0 | 52 | 4 |
| −10..−3 | 647 | 551 | 0 | 26 | 0 | 65 | 5 |
| −3..0 | 277 | 220 | 0 | 22 | 0 | 35 | 0 |
| 0..+3 | 301 | 146 | 53 | 44 | 13 | 42 | 3 |
| +3..+10 | 477 | 160 | 147 | 86 | 7 | 68 | 9 |
| > +10 pt | 1,627 | 105 | 723 | 203 | 316 | 238 | 42 |

- **Call discipline is excellent** (unchanged strength): only **36 −EV calls (<−3 pt) in 4,321 decisions (<1%)**; almost nothing in the two most-negative buckets is a call. The bot does not station off with junk.
- **Close-decision fold bias got worse, not better.** Facing a bet with |edge|<3 pt, the bot folds **71.5% pooled** (owner OLD 64.8% → owner NEW 74.1%, user 1 84.5%, user 2 69.1%). It still auto-takes the passive branch in marginal spots — the exact bias the baseline flagged, now slightly stronger in the tuned build.
- **Over-passivity persists in the owner build:** in the >+10-pt bucket, 723 CHECKs vs 316 BETs. Much of this is legitimate pot-control, but paired with owner's 13–16% postflop aggression it means owner-build still leaves value uncollected on later streets.

**Remaining spew (small):**
- **All-in over-jamming, concentrated in user 2:** 63 all-ins pooled, **avg model equity 46%, 31 of them <40% equity**. User 2 alone: 31 all-ins, 13 sub-40%, with LJ all-in 16% and river all-in 5.5% — the `aggressive` tuning is manufacturing thin stack-offs. Owner build is disciplined here (18 all-ins, but those were mostly misread-driven, e.g. the baseline QQ 464-bb jam on `effectiveBB:1`).
- **Villain-range over-optimism at big nodes** (carry-over, less data now): river call-downs still show model equity well above realized; e.g. current user-1 river node rating a bluff-catch that loses. n too small to price.

---

## 4. Top leaks a stronger algorithm must fix — ranked by estimated bb/100

1. **Table-state / result capture corruption — #1 by far, and it is not a strategy problem.** One owner session shows −1,041 vs −26 bb depending on which internal field you read; user 2's only winning run is a proven stack misread that false-fired the stop-win (+562-bb phantom); `heroWasAggressor` still unset on many hand events; positions still drift mid-hand. **This dominates every recorded loss and makes the winrate unmeasurable.** *Est. impact: unquantifiable but larger than all strategy leaks combined — fix capture before trusting any EV tuning.* (Consistent with the standing memory note that capture fails silently — run `check:session` before long runs.)

2. **Over-folding to 3-bets — the dominant NEW strategic leak.** 50 preflop folds cite *"not in the continuing range against a 3-bet"*; **31 have a >10-pt equity edge (avg edge 12.5 pt, avg toCall 31.9 bb)**. It is folding **AQo (model eq 62% vs 21% req), AJo (59%), KQo, 66 (×8), 77, 44, A8s, ATo** for ~30 bb. The continue-vs-3-bet decision is **chart-driven and ignores the bot's own computed equity** — an internal contradiction. Crude call-line EV surrendered ≈ **1,077 bb across 50 folds** (all-in-equity upper bound). *Est. impact: ~8–20 bb/100 recoverable (upper bound 40+); highest-value strategy fix.*

3. **Marginal-spot passivity + owner-build turn under-barreling.** Folds 71.5% of |edge|<3-pt spots; owner build c-bets 18% on the flop but barrels only 4.8% on the turn, abandoning the pot. *Est. impact: single-digit bb/100; widen defends one tier and add a turn-continuation branch.* Note this leak is **already smaller in the tuned/aggressive build** — the fix is partly shipped.

4. **All-in over-jamming under `aggressive` tuning (user 2 pattern).** 31 all-ins avg 46% equity, 13 sub-40%, incl. LJ 16% / river 5.5%. The `openShift:−1 / valueGate:0.55` preset thins the stack-off range too far. *Est. impact: a few bb/100 at aggressive settings; cap jam frequency by SPR/equity.*

5. **Villain-range too tight at large-bet nodes → river call-down leak.** Carry-over from baseline; model equity exceeds realized on big rivers. *Sample too small (n≈dozens) to price; widen villain range as bet size grows.*

---

## 5. What is already good — do not break it

- **The postflop-aggression and river-bluff fix (§2).** C-bet 13.5%→64–75%, first river bluffs ever recorded. This was the baseline's #3 leak and it is largely solved in the tuned build — **protect it; do not let a "reduce variance" tuning pass revert it.**
- **The BB empty-opening-range bug is fixed.** No more "0% opening range from BB" folds; BB defends 16–22% by calling.
- **Call discipline / not spewing off with junk.** <1% −EV calls (36 / 4,321); the two most-negative equity buckets are almost pure folds.
- **Preflop range width & sizing.** Owner **VPIP 23 / PFR 21** is a clean TAG profile; opens 2.5 bb, 3-bet sizing sane. User looseness is intentional style, not a bug.
- **Fold-vs-clearly-behind is correct:** 926/992 of the <−10-pt spots are folds — it lays down trash properly. The leak is *over*-folding the close and 3-bet spots, never *under*-folding the bad ones.

---

**Honest caveats:** (a) every bb/100 in §1 is unreliable — quote frequencies only; (b) per-cohort user samples are tiny (134 / 236 hands) — user-level winrates are noise; (c) the 3-bet-leak EV (§4.2) is an all-in-equity upper bound and the model's own equities may be inflated by a too-tight villain range, but folding AQo/AJo/KQo/66 to a single 3-bet is a real leak regardless of the exact number; (d) VPIP/PFR/c-bet are hand-bucketed by counting `hand` events between decisions and carry the known mid-hand position-drift noise (~a few points).