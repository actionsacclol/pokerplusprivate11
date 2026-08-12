All analysis complete. Here is the report.

# Leak-Mining Report: Krypt Poker+ Autopilot

**Data:** 29 sessions in `C:/Users/Krypt/AppData/Roaming/Krypt Poker+/sessions` (session.jsonl: 1,554 decision events, 956 hand events, 1,527 action events), plus `hands.json` (139 records, all `followed:true`). Note: `runs.json` only retains the **last 4 runs** (97 hands, -6.5BB) — it is not the full history; all aggregates below come from session.jsonl. Stakes are mixed (0.01/0.02, 0.05/0.1, 0.25/0.5) but all values are BB-normalized.

## 1. Overall results

| Metric | Value |
|---|---|
| Hands (hand events) | 956 |
| Net (raw) | **-1,759 BB** → -184 bb/100 |
| Net (3 obvious stack-glitch hands removed) | -1,718 BB → -180 bb/100 |
| Net excluding suspect session `2026-08-10T15-53-04` | 658 hands, -718 BB → **-109 bb/100** |
| Per-hand SD | 26.7 BB → 95% CI on winrate: **±169 bb/100** |

**Variance caveat:** at n=956 with SD 26.7 BB/hand, the winrate is not measurable to better than ±170 bb/100. The point estimate (-184) is outside that band of zero, so "losing" is probable, but the magnitude is dominated by a handful of 100-465 BB pots — several of which are provably corrupted by table-state misreads (below). Frequency stats (fold%, cbet%) at n=100-1,000 are trustworthy to a few percentage points; the bb/100 figure is not.

**Data-integrity red flags found while computing this:**
- One session (`2026-08-10T15-53-04`, 298 hands, 0.01/0.02) accounts for **-1,086 BB of the -1,760 total** and contains internally contradictory records (see leak #1).
- 3 hands where hero's only action was a preflop fold yet `resultBB` was -100.8, +44.5, +14.9 (stack-read glitches).
- Position field drifts **within** a hand (e.g. CO → BB → BTN on consecutive streets of one hand) in **111 of 247 multi-decision hands (45%)** — position-based stats below carry that noise.
- `heroWasAggressor` is `false` on all 956 hand events — the field is never set.

## 2. Action distribution

**By street (all 1,554 decisions):**

| Street | n | FOLD | CHECK | CALL | BET | RAISE | ALL-IN |
|---|---|---|---|---|---|---|---|
| preflop | 1034 | 71.2% | 5.7% | 2.9% | — | 19.0% | 1.3% |
| flop | 241 | 19.5% | 53.9% | 15.8% | 10.0% | 0.8% | — |
| turn | 174 | 17.2% | 46.6% | 21.3% | 10.9% | 2.3% | 1.7% |
| river | 105 | 21.9% | 44.8% | 17.1% | 14.3% | — | 1.9% |

**Preflop fold% by position:** UTG 79%, UTG1 81%, HJ 80%, CO 77%, LJ 76%, BTN 60% (raise 32%), SB 67%, BB 61%.

**VPIP 23.0% / PFR 19.2%** (n=955 hands with logged preflop decision) — a reasonable TAG profile for 7-9 handed. Opens are 2.5bb (157/175) or 3bb. 194 hands reached a hero postflop decision. Raised 19.7% when facing an open (183/930, includes limp-isos).

## 3. EV analysis (1,167 decisions facing a bet)

Equity-edge distribution (equity minus requiredEquity) vs action taken:

| Edge | n | FOLD | CALL | RAISE/JAM |
|---|---|---|---|---|
| < -10pt | 385 | 361 | 3 | 21 |
| -10..-3 | 244 | 206 | 5 | 33 |
| -3..0 | 134 | 104 | 11 | 19 |
| 0..+3 | 97 | 51 | 22 | 24 |
| +3..+10 | 141 | 63 | 25 | 53 |
| > +10pt | 166 | 51 | 57 | 58 |

- **-EV calls are rare:** 19 total, only 8 with a >3pt deficit, and most are deliberate ("flats in position", implied-odds calls). Call discipline vs its own model is good.
- **Folds with >5pt equity edge: 90.** Breakdown: 21 SB open-folds of trash (chart-driven, equity-vs-random, mostly fine), **16 folds from the "0% opening range from BB" bug** (see leak #2), **44 folds of legitimate defends** (KQo vs CO open at 24.5% eq vs 19.2% needed; AJo vs BTN at 30.2% vs 11.1%; ATo, 97s, K4s...), 9 other — an over-tight blind-defense chart, not a solver disagreement.
- **Close decisions (|edge| < 3pt): folds 152/226 (67%)** — systematically takes the passive branch in marginal spots.

## 4. Bet sizing actually used (sizeBB/potBB)

| Street | n | median | q25-q75 | range |
|---|---|---|---|---|
| preflop (raises) | 196 | 0.56x pot (2.5bb opens; 3-bets median 3.75x the raise) | 0.36-0.83 | 0.03-1.67 |
| flop | 26 | 0.53x | 0.34-0.59 | 0.32-1.48 |
| turn | 23 | 0.73x | 0.33-0.77 | 0.33-1.23 |
| river | 15 | 0.41x | 0.33-0.48 | 0.33-0.74 |

Sizes themselves are normal. The striking number is the **counts**: 26 flop bets, 23 turn bets, 15 river bets across ~194 flops seen.

## 5. Outcome analysis (hand events)

- Won 56 hands (+1,513 BB, median win 11.5), lost 179 (-3,272 BB, median loss 2.5), 721 zero-result hands.
- **Showdown vs non-showdown (approximate — "showdown" = a showdown observation occurred during that hand):** showdown-involved hands net **-1,721 BB (n=32)**; non-showdown hands with nonzero result net **+3 BB (n=200)**. Essentially breakeven red line, catastrophic blue line: the bot picks up small uncontested pots and loses nearly all its money in shown-down pots.
- Hands where hero went all-in: 18, net -191 BB (avg all-in equity per model: 33%).
- **River calls: 18, won 4 / lost 13, net -239 BB.** Model claimed avg 34% equity vs 21% required at those calls; realized win rate 24%. Sample too small to prove miscalibration, but direction is consistent with the villain-range model being too optimistic in big-bet nodes.
- Saw-flop hands where hero never bet/raised postflop: **143 hands, net -963 BB**; hands with postflop aggression: 52, net -246 BB.

**Biggest losers (what the bot did):**
1. **-464.5 BB** — QQ BTN: log shows `stackBB: 464.5` but `effectiveBB: 1, spr: 0.04`; reasoning "1bb effective... goes in" → jammed the entire real 464 BB stack with 16.9% modeled equity vs a re-jam range. Pure state-misread disaster.
2. **-338.5 BB** — AA, 3-bet to 48 into pot 83, lost at showdown.
3. **-331.5 BB** — AA BTN: logged decisions stop at a 44 BB pot (call of 11.5 on flop with 79.5% eq); the remaining ~290 BB of loss has no logged decision — missing/failed decision capture during the biggest pot.
4. **-156.3 BB** — A9o: called down flop/turn/river including a 110.8 BB pot-sized river call that the model rated "81.8% equity against 4% of hands" — and lost. Villain-range model badly wrong at the largest node.
5. **-109.5 BB** — 76s: called a 348%-pot flop overbet with 41% eq vs 44% required (a knowingly -EV call), then turn call, check back river.
6. **-103 BB** — 88 on TdTh7d9s: turn all-in semi-bluff for 69.5 BB with 22.3% equity rated as "folds out 2% of their bets" — a semi-bluff with almost zero modeled fold equity.

Biggest winners are +160.5, +141.5, +99.5 — the loss tail is roughly 3x the win tail.

## 6. Leak hypotheses (data-backed, ranked)

1. **Table-state misreads are the #1 money leak, ahead of any strategy issue.** Evidence: the QQ hand (-464.5 BB) acted on `effectiveBB: 1` while holding 464 BB; 45% of multi-decision hands show position drift mid-hand; `heroWasAggressor` never set; 3 fold-preflop hands with ±15-100 BB results; one session with contradictory records contributes 62% of all losses; the -331 BB AA hand is missing its decisive decisions. Fix state capture before tuning strategy — most of the -184 bb/100 is not cleanly attributable to decisions. (Consistent with the existing memory note that capture fails silently.)
2. **BB defense is broken, partly by an outright bug.** BB folds 82.8% vs preflop raises (n=87; solver baseline vs 2.5x is ~55-60% fold). Worse: **41 of 43 BB decisions facing toCall ≤ 1 BB were folds**, including 39 folds citing "X is not in the 0% opening range from BB" — folding A2s, A4o, 74o for 0.5-1 BB into pots it had odds to take (16 of these had a >5pt equity edge). The BB is being run through an *opening* chart that returns an empty range instead of a defend/check logic branch.
3. **Near-total absence of postflop aggression / never bluffs.** C-bet after raising preflop and being checked to: **19.6% (19/97)**. 255 postflop checks cite "fold equity is not enough", 56 of them while holding >50% equity. **0 of 15 river bets had <50% equity — the bot has literally never bluffed a river** in 105 river decisions. Result: only 56 winning hands in 956, and non-showdown winnings of just +3 BB.
4. **Loses at showdown in call-down lines.** Showdown hands net -1,721 BB vs +3 non-showdown; 143 passive saw-flop hands net -963 BB; river calls went 4-13 for -239 BB. The pattern in the top losers is call-call-call guided by a villain-range estimate ("4% of hands", "81.8% equity") that is too narrow when villains make huge bets. Hypothesis: villainRange doesn't widen bet-size-appropriately, so big-bet nodes systematically overestimate hero equity.
5. **Over-folds SB/BB vs opens even outside the bug.** 44 folds of standard defends with >5pt equity edges (KQo, AJo, ATo, 97s vs CO/BTN opens) — the defend charts are one tier too tight, and marginal spots break 67% toward fold (152/226 close decisions).
6. **Not leaks:** open sizing (2.5bb), 3-bet sizing (3.75x), and raw preflop range discipline (VPIP 23/PFR 19, only 19 -EV calls in 1,167 facing-bet decisions) all look fine.

**What this sample cannot support:** any bb/100 estimate tighter than ±170; opponent-specific reads; river-bluff-catch calibration (n=18); or attributing the loss rate to strategy while the state-capture bugs in #1 remain — the three biggest pots (-1,135 BB combined, 64% of net loss) all show corrupted or missing state.