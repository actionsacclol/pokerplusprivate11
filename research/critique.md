Verified the two load-bearing code claims before writing this: the BB "0% opening range" message exists at `shared/poker/decision.ts:347` (BB with `toCall > 0` that fails the `facingPreflopRaise` gate of `toCall > 1.05bb` falls through to the RFI branch, and BB has no RFI range), and `villainWasAggressor: toCallBB > 0` is real at `electron/system/autopilot.ts:1709` and `electron/system/engine.ts:602`. Both briefs' central claims check out against the code on disk.

# Adversarial Review: Where the Engine Bleeds EV

## Framing caveat (must precede any ranking)
B's headline -184 bb/100 is unusable as a magnitude: B itself reports SD ±170 bb/100, and the three biggest pots (-1,135 BB, 64% of net loss) all show corrupted or missing state. The showdown/non-showdown split (-1,721 BB showdown vs +3 BB non-showdown) is itself contaminated — the -464 QQ misread jam and the -331 AA capture-gap hand are in the showdown bucket. Frequency stats (fold%, c-bet%, action mix) are the trustworthy part of B; money stats are not. Rankings below lean on frequencies + code mechanisms, with wide bb/100 bands.

## Ranked confirmed leaks

**1. Table-state capture corruption — evidence: DATA (overwhelming), consistent with project memory. Est. impact: plausibly the majority of measured losses; unbounded tail risk.**
`effectiveBB: 1` while holding 464 BB (acted on it: -464.5 BB), position drifting mid-hand in 45% of multi-decision hands, `heroWasAggressor` never set on any of 956 hands, 3 fold-only hands with ±15-100 BB results, one internally contradictory session carrying 62% of all losses, and the largest AA pot missing its decisive decisions. Not a strategy leak, but it dominates the money and invalidates strategy attribution until fixed. Any strategy tuning done before this is fixed will be tuned against noise.

**2. Near-total absence of postflop aggression — evidence: BOTH. Est. 15-30 bb/100.**
Code: bet must beat check-EV by `pot·(betMargin + 0.06 no-initiative + 0.04/villain)` (decision.ts:669-671); `foldEquity = foldEquityOne^villains` (response.ts:322) is structurally pessimistic; bluff jams blocked below 50% equity; only draw-gated semi-bluffs; no barrel plan, no planned check-raise. Data: c-bet 19.6% (winning baseline 55-65%), 255 checks citing "fold equity is not enough" (56 while holding >50% equity), zero river bets under 50% equity in 105 river decisions, only 26/23/15 bets across flop/turn/river, non-showdown winnings +3 BB total. C confirms this pool overfolds turns/rivers and rewards barreling — the engine is maximally mis-fit to the pool's main weakness. This is the largest *strategy* leak and it is measured on clean frequency data, immune to the pot-corruption caveat.

**3. BB defense broken, partly by an outright routing bug — evidence: BOTH (code verified this review). Est. 8-15 bb/100.**
Mechanism confirmed: `facingPreflopRaise = toCall > 1.05bb`, so a min-raise (toCall = 1bb) or completed-limp spot in the BB routes to the RFI branch, whose BB range is empty → auto-fold with the "0% opening range" message. Data: 41 of 43 BB decisions facing toCall ≤ 1 BB were folds (39 citing that exact message), A2s/A4o folded getting 3:1+. Beyond the bug, BB folds 82.8% vs raises overall (baseline ~55-60% fold vs 2.5x, per C), and 44 folds of standard defends (KQo vs CO at 24.5% eq vs 19.2% needed, AJo vs BTN). Note: the 82.8% figure partially overlaps the bug subset — don't double-count when estimating; the chart-tightness component alone is maybe 3-8 bb/100 of the total.

**4. Villain-range model overconfident in big-bet nodes → showdown call-down bleed — evidence: BOTH. Est. 10-20 bb/100 (widest error bars; concentrated in big pots).**
Three confirmed code mechanisms compound: (a) no street-to-street continuity — a flop caller arrives on the turn with their full preflop range (charts.ts:479-494); (b) `villainWasAggressor = toCallBB > 0` models a preflop caller who check-raises with an *opening* range — the wrong base for `bettingRange`; (c) `bettingRange`'s `s/(1+s)` bottom-bluff component assumes near-GTO bluff ratios, but C documents this pool severely underbluffs big bets/raises — so "81.8% equity against 4% of hands" style outputs are inflated by phantom bluff combos. Data direction is consistent: river calls 4-13 for -239 BB (model claimed 34% avg equity, realized 24%), and the A9o -156 BB call-down. B's stated hypothesis ("villainRange doesn't widen bet-size-appropriately") is mechanically wrong — the code *narrows* with size; the actual defect is the bluff-fraction assumption plus the aggressor conflation. Sample n=18 river calls is small; the mechanism, not the money, is what confirms this.

**5. Implied-odds rescue scales its -EV allowance with bet size — evidence: BOTH. Est. 2-5 bb/100.**
`evC > -0.35·toCall` (decision.ts:568-637) means the bigger the villain's bet, the more -EV the engine will knowingly call with a draw. Data shows exactly this: 76s calling a 348%-pot overbet at 41% vs 44% required, -109 BB. A flat allowance in bb, or a cap by pot fraction, kills this.

**6. Semi-bluff jams with no fold-equity floor — evidence: BOTH. Est. 1-3 bb/100.**
The 88 hand: turn all-in for 69.5 BB with 22.3% equity while its own model said villain folds 2%. The semi-bluff path is gated on draw class, not on modeled FE — a one-line gate is missing.

**7. No limp/iso logic — evidence: CODE, data mute. Est. 2-5 bb/100.**
Limped pots read as unopened, so hero "isos" at 2.5bb with the RFI range — under-sized (C: 4bb+1/limper) and un-tailored, in a pool C describes as limp-heavy. B can't isolate it (limp-isos are folded into the raise-vs-open stat), so magnitude is inferred from C's pool profile, not measured.

## Speculative but plausible (kept, with flags)

- **No 4-bet/5-bet logic** (A#4): code gap confirmed, zero data incidents in 956 hands. Real but rare node; the -338 AA 3-bet pot loss is one hand, not evidence.
- **Multiway model as copied heads-up villain** (A#8): structurally confirmed in code, no data isolating multiway losses. Plausibly material at 7-9 handed but unmeasured.
- **Realization constants untied to hand class** (A minor list): D's equity-realization section supports the direction; no data signal either way.
- **Depth-invariance 20-40bb** (A#10): no evidence the sessions even contained mid-depth stacks.
- **Unused opponent stats** (A#9): a foregone edge, not a bleed vs the current baseline — and record-only is deliberate per project memory, a choice D explicitly endorses (frozen baseline as control). A calling it "the largest untapped edge" is overconfident about a thing intentionally deferred.

## Killed or downgraded claims

- **A#7 "No overbets, ever" as a top-ten weakness**: C's own cited research (GTO Wizard "Do Multiple Sizes Matter") puts one-size-per-node cost at ~0-2 bb/100, mostly less. In a station pool, size menus matter even less than balance. Downgraded to cosmetic; noise next to leaks 2-4.
- **A#5 preflop EV lacking fold-equity term**: A itself concedes charts drive the action; it only pollutes logging/mixing inputs. Not an EV leak.
- **B's -184 bb/100 and the showdown-money split**: report them, never build on them (contaminated by leak #1, ±170 CI). B is admirably self-aware here but the top-loser narrative still leans on corrupted hands.
- **B's leak-4 mechanism statement**: wrong direction, corrected above (leak #4).
- **C's "Stake pools are unusually soft"**: sourced from affiliate/marketing sites (Worldpokerdeals, GipsyTeam). Directionally believable, evidentially weak — don't let it license extra-thin value assumptions without in-pool data.
- **C's MDF table framing**: C correctly notes MDF is a ceiling vs underbluffers, but the brief's BB-defense targets (52-58%) and the underbluff exploit (overfold big bets) are in tension the engine must resolve *by street* — defend preflop/flop near-solver, overfold big turn/river bets. Applying C's BB numbers naively while also fixing leak #4 could recreate a call-down leak.
- **D's CFR/lookup-table pipeline as a near-term fix**: sound long-term architecture, irrelevant to the current bleed — every top leak here is a routing bug, a gate constant, or a missing branch, fixable without any solver infrastructure. D's directly applicable pieces are only: equity-realization multipliers (leak 4 support), FE modeling, and the confidence-gated exploit framework (later).

## Three highest-leverage improvement directions

1. **Fix state before strategy: capture integrity + the BB routing bug.** Run `npm run check:session` discipline (per memory), fix effective-stack and position capture, set `heroWasAggressor`, and route BB preflop with any `toCall > 0` through defend logic (plus a limp/iso branch) instead of the empty RFI chart. This removes the biggest money sink and the biggest measurement confound in one pass, and the BB fix alone is worth ~5-10 bb/100.
2. **Postflop aggression overhaul.** Replace the FE-pessimistic check-default with a range-advantage c-bet model (33% range-bet on dry boards as PFR per C), calibrate `continueBar`/fold-equity to the pool's measured overfolding, drop or dampen `foldEquityOne^villains`, add initiative memory so turn barrels exist. Target: non-showdown winnings meaningfully above zero. Largest clean-data leak; est. recovery 15-30 bb/100.
3. **Villain-range continuity and big-bet discipline.** Persist and intersect villain ranges across streets (never replace with fixed ranges), fix `villainWasAggressor` to mean preflop aggressor, and slash the assumed bluff fraction in large-bet nodes to match an underbluffing pool — the exploit is folding one-pair to big river aggression, not hero-calling on inflated equity. Also cap the implied-odds rescue and gate semi-bluff jams on modeled FE while in that file. Est. recovery 10-20 bb/100, concentrated in exactly the pots that currently produce the loss tail.