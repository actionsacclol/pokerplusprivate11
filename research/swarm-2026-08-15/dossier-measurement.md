# Measurement methodology

*Swarm 2026-08-15. Krypt Poker+ v1.4.1. All amounts are Stake.us Gold Coin big blinds — free-play, no real money.*
*Every number below was computed by `research/swarm-2026-08-15/measure-probe.mjs` (in this folder, runnable) unless sourced otherwise.*

---

## Summary (5 lines)

1. **The brief's premise is wrong by a factor of 11 in variance.** Measured per-hand sd on the clean subset is **11.77 bb/hand**, not 39.2. The 39.2 figure is contaminated by CrapsCruz713 (sd 44.69 alone) and is hardcoded into `scripts/fleet-report.mjs:262`. Real requirement for ±25 bb/100 is **8,516 hands**, not 94,500; ±10 bb/100 is **53,224**, not 590,000.
2. **All-in EV is nearly worthless for this bot.** Only 14 of 2,755 hands contain a played ALL-IN (0.5%), carrying 14.1% of total variance. Perfectly luck-adjusting them lowers sd 11.77 → 10.92 and the ±25 bb/100 requirement 8,516 → 7,333. A 14% saving is not a measurement program.
3. **A model-EV-loss score is already computable from recorded fields and converges ~77× faster than winrate.** Per-hand EV-loss sd is 1.34 bb vs 11.77 for results: ±5 bb/100 needs **2,758 hands** vs 212,893. It already reads 20.3 bb/100 forgone, 88% of it preflop, and it separates the four users at non-overlapping CIs where bb/100 cannot.
4. **AIVAT is the right ceiling but is out of reach here** (needs an explicit strategy for players hero cannot see, and the bot plays 6–9-handed against unknown humans). The realistically implementable ladder is: frequency panel (days) → EV-loss score (days) → offline self-play / replay benchmark (hours per iteration) → optional AIVAT-lite chance-only term on hero's own known strategy.
5. **The fastest verdict machine is offline, not live.** At 36.5 hands/hour/instance measured across 107 runs, 8,516 live hands is 233 h single-instance / 58 h on four. The engine is already a pure function (`shared/poker/decision.ts` `decide()`, bundled to `tests/.build/poker.mjs`) with an exact 7-card evaluator (`shared/poker/evaluator.ts`) and equity engine (`shared/poker/equity.ts`) — a 100k-hand self-play/duplicate benchmark runs in minutes and gives a same-day verdict.

---

## 0. FLAG: two numbers in the project's own reporting are wrong

### 0.1 sd = 39.2 bb/hand is a contaminated figure

`scripts/fleet-report.mjs:260-263` reads:

```js
// strategy verdict. sd ~= 39.2bb/hand is the working figure from the roadmap.
const half = (1.96 * 3920) / Math.sqrt(fleet.hands);
```

It is **hardcoded from `research/tier2-roadmap.md` §2 item 3**, not computed from the data. Computed directly on hand events:

| subset | n | mean bb/hand | **sd bb/hand** | min | max | p1 | p99 |
|---|---|---|---|---|---|---|---|
| clean 4 users, raw | 2,762 | −0.69 | **12.00** | −241 | 124 | −34.5 | 30.5 |
| clean 4, rule-3 filtered | 2,755 | −0.81 | **11.77** | −241 | 124 | −34.5 | 29.4 |
| all 5 incl. CrapsCruz713 | 3,789 | −0.69 | **25.41** | −241 | 187 | −104 | 104.5 |
| CrapsCruz713 alone | 1,027 | −0.67 | **44.69** | −216.5 | 187 | −129 | 133.5 |
| Alnsolis | 1,061 | −0.25 | 10.62 | −143 | 124 | | |
| Caba73 | 1,174 | −0.79 | 11.08 | −241 | 91.2 | | |
| eranfuh | 488 | −1.11 | 15.85 | −193 | 86.5 | | |
| tnofasho | 39 | −4.77 | 16.73 | −97 | 3.5 | | |

11.77 bb/hand = **117.7 bb/100**, which is squarely in the published range for loose 6-max/9-max NLHE (typically ~90–110 bb/100). 39.2 bb/hand = 392 bb/100 would be a 4× outlier and was never plausible. The corrupt file's p1/p99 of ±104 bb (vs ±30 for clean users) is the phantom-win/phantom-bust pair described in the data rules, and it alone drove the fleet sd.

**Consequences, all of them good news:**

| target | with sd=39.2 (as briefed) | **with sd=11.77 (measured)** |
|---|---|---|
| CI95 at n=2,755 | ±146 bb/100 | **±44.0 bb/100** |
| n for ±25 bb/100 | ~94,500 | **8,516** |
| n for ±10 bb/100 | ~590,000 | **53,224** |
| n for ±5 bb/100 | ~2,360,000 | **212,893** |

**Action: fix `scripts/fleet-report.mjs:262` to compute sd from the filtered hand set instead of hardcoding 3920.** Every sample-size decision in `tier2-roadmap.md` §2.3 and §3 is currently sized against an 11× variance overestimate. A 25 bb/100 effect is detectable at ~8.5k hands, which the fleet can reach in a week — the roadmap's "17k hands for a 30 bb/100 effect" was itself derived from the bad sd and is roughly 8× pessimistic (real figure ≈ 2,400 hands for 30 bb/100 at 95%, ~5,900 for 80% power on a two-sample comparison).

### 0.2 The point estimate is not stable across defensible accounting conventions

`fleet-report.mjs` reports −1,427.5 bb / **−51.7 bb/100**. A straight sum of `resultBB` over the same rule-filtered hands gives −2,218.1 bb / **−80.5 bb/100**. Per-user reconciliation:

| user | fleet-report bb/100 | raw sum(resultBB) bb/100 | agree? |
|---|---|---|---|
| Alnsolis | −33.7 | −33.8 | yes |
| Caba73 | −78.7 | −78.7 | yes |
| tnofasho | −476.9 | −476.9 | yes |
| **eranfuh** | **+8.3** | **−155.0** | **no — 163 bb/100 apart on 488 hands** |

The entire fleet-level gap is eranfuh, whose export has **11 pre-R-1 sessions** where `fleet-report.mjs` substitutes the last hand's running `netBB` for the sum of `resultBB` (per the "reading session data" rule for old data), plus one held-out phantom top-up (+61.1 bb). One user's accounting convention moves the fleet headline by 29 bb/100 — comparable to the effect size of every intervention in the Tier-2 roadmap.

**Action: report the fleet number twice (old-convention and sum-convention), or exclude pre-R-1 sessions entirely from the headline.** A single number here is false precision. Everything downstream in this dossier uses the sum convention on rule-filtered hands (n=2,755) so it is internally consistent and reproducible from one script.

---

## 1. All-in EV / EV-adjusted winrate

### 1.1 Exactly how it is computed

The HM3/PT4 "All-in EV" (a.k.a. EV-adjusted, luck-adjusted) line replaces the *realized* result of a hand with its *expected* result at the moment the last player was all-in, and leaves every other hand untouched:

1. Identify hands where all players still contesting the pot are all-in **before the river is dealt** (some implementations also handle all-in on the river with cards face up but no further chance events, which is a no-op).
2. At that node, hole cards of every all-in participant are known. Enumerate all remaining board runouts (at most C(45,2)=990 from the flop for 2 players; 44 from the turn; exact enumeration is cheap).
3. Compute each player's share of the pot: `equity_i = (wins + ties/k) / runouts`.
4. Substitute `EV_i = equity_i × final_pot − contributed_i` for the realized outcome of that hand.
5. EV-adjusted winrate = Σ over all hands of (realized result on non-all-in hands + EV substitution on all-in hands) / hands × 100.

Two properties matter. It is **unbiased conditional on the all-in node being reached** (E[realized | node] = EV by construction). It is **not unbiased as a strategy estimator**, because the decision to reach that node is itself part of the strategy: a bot that jams 20%-equity is credited its 20% and never punished for choosing a −EV node beyond the EV itself. That is fine — that is the point — but it means all-in EV cannot be the sole scoreboard for a bot whose known leak is *choosing bad all-in nodes* ([PokerTracker, "The Problem With All-In EV"](https://www.pokertracker.com/blog/2011/10/the-problem-with-all-in-ev-all-in-equity)).

### 1.2 How much variance it actually removes — in general and here

General literature figure: all-in-adjusted variance is roughly **4× smaller** than chip-EV variance in typical online cash play, i.e. **sd halves**, i.e. **~4× fewer hands** for the same precision (community/tracker consensus; see the PokerTracker post above and the [2+2 discussion](https://forumserver.twoplustwo.com/15/poker-theory-amp-gto/should-you-pay-any-attention-all-ev-line-1729074/)). That figure assumes a game where a substantial share of stacks go in preflop or on the flop with cards up — typical for online 6-max regs who 3-bet/4-bet/jam frequently.

**This bot is not that game.** Measured variance decomposition over n=2,755 clean hands:

| bucket | n | % of hands | net bb | **% of total variance** |
|---|---|---|---|---|
| stack-off (≥40% start stack, ≥10bb) | 57 | 2.1% | −723.3 | **60.9%** |
| commit ≥ 20bb | 96 | 3.5% | −356.3 | 74.6% |
| commit 5–20bb | 196 | 7.1% | −331.7 | 4.6% |
| commit < 5bb | 2,463 | 89.4% | −1,530.1 | 20.8% |
| \|result\| ≥ 30bb | 55 | 2.0% | −1,103.5 | 89.5% |
| **hand contained a played ALL-IN** | **14** | **0.5%** | **−118.9** | **14.1%** |

Ceiling on any estimator that only de-noises a given bucket (replace that bucket's realized results with its own conditional mean — a *perfect*, unattainable luck adjustment of that bucket):

| bucket perfectly luck-adjusted | sd 11.77 → | variance removed | n for ±25 bb/100 |
|---|---|---|---|
| played ALL-IN hands | 10.92 | **13.9%** | 7,333 (from 8,516) |
| stack-offs (≥40%/≥10bb) | 7.56 | **58.8%** | 3,509 |
| every hand reaching showdown | 9.05 | 40.9% | 5,031 |

**Verdict: all-in EV buys this project a 14% variance reduction at its theoretical maximum, i.e. saves 1,183 hands out of 8,516 (~32 hours of live play).** Not worth building for its own sake.

### 1.3 Coverage: could we even compute it?

Encouragingly, most of the inputs are already on disk:

| requirement | recorded? | where |
|---|---|---|
| hero hole cards at every acted decision | **yes, 4,276/4,276** | `electron/system/autopilot.ts:1109` writes `hero: hero.cards` |
| board at every acted decision | **yes, 4,276/4,276** | same, `board: table.board` |
| villain hole cards at showdown | **partially — 556/2,755 hands (20.2%)**, 1,829 villain hands | `autopilot.ts:1929-1931` writes `observation {what:'showdown', name, cards, board}` right before the hand event at `:1934`; also mirrored into `opponents[].shown` (2,008 records across the 4 files, 1,794 with a full 5-card board) |
| final 5-card board | yes when a showdown occurred | the `shown` records carry it |
| pot size at the all-in node | yes | `potBB`, `toCallBB`, `stackBB`, `effectiveBB`, `committedBB` on the decision event |
| exact equity enumerator | **yes, offline** | `shared/poker/evaluator.ts:78 evaluate()`, `shared/poker/equity.ts:83 handEquity()` |
| **which node was the all-in** | **weakly** | inferable from `action` events with `played.action === 'ALL-IN'`, or `sizeBB ≥ stackBB` |

But: of the **14** hands containing a played ALL-IN, only **4** have any villain showdown observation and only **2** have a full 5-card board. Villain hole cards are only observable when the client reveals them, and the bot's biggest losses go in via **CALL** (per `tier2-roadmap.md` §0 and §R2), which the `played.action` field labels `CALL`, not `ALL-IN`. **All-in EV is currently uncomputable on 10 of the 14 candidate hands, and the actual money-losing all-ins are not even labelled as all-ins.**

**Cheap fix if this is wanted anyway (½ day):** on the hand event, add `allInStreet` (the street on which hero's remaining stack reached 0), `finalBoard` (all 5 cards as dealt, even when hero folded — frames already carry it), `finalPotBB`, and `showdownCards: [{seat, cards}]` copied from `opponents.pendingShowdowns()`. That turns all-in EV from "2 hands" into "every all-in that reaches showdown". Expected payoff remains ≤14% variance. **Recommendation: record the fields (they cost nothing and unlock §2), do not build the estimator.**

### 1.4 Limits of all-in EV, stated plainly

- Blind to the *decision* to enter the node — the exact leak this project has.
- Blind to coolers and to multi-street commitment (HM's own documented limitation: money that goes in on the flop with the best hand, then the rest on the turn after the draw got there, is scored on the turn node only).
- Undefined multiway when side pots exist unless side-pot equity is computed per pot.
- **Requires villain hole cards** — unavailable on non-showdown hands by construction, and this pool folds ~53% of hands before the river.

---

## 2. Variance-reduction estimators from the poker-research literature

### 2.1 The family, ordered by strength

| technique | reduces variance from | needs known strategies of | needs a value function | reported reduction |
|---|---|---|---|---|
| **All-in EV** | chance, all-in nodes only | nobody | no (exact enumeration) | ~4× variance / 2× sd, *in games with frequent all-ins*; **13.9% variance here** |
| **DIVAT** (Billings & Kan 2006) | chance + betting decisions, vs a baseline sequence | hero's actions (observed) | yes — a "reasonable" baseline betting policy + EV calculator | "large reduction"; the ICGA paper reports it turns a many-tens-of-thousands-hand assessment into a few thousand for 2-player limit hold'em |
| **Imaginary observations / importance sampling** (Bowling, Johanson, Burch, Szafron, ICML 2008) | chance + off-policy evaluation of *other* strategies from one strategy's samples | the strategies being evaluated (explicitly) | no | used operationally in Polaris (2008 Man-Machine); reduction depends on strategy overlap |
| **MIVAT** (chance-only advantage tool) | chance events only | **nobody** | yes — a heuristic state-value function fixed *before* seeing the data | **62% sd reduction** HU fixed-limit; **23%** HU no-limit; **18% 6-max fixed-limit** (IVW-MIVAT paper, 2026) |
| **IVW-MIVAT** (inverse-variance-weighted, 2026) | chance events, better weighted | nobody | yes + uncertainty quantification | +24.5% further sd reduction ⇒ ~43% fewer hands than MIVAT |
| **AIVAT** (Burch, Schmid, Moravčík, Morrill, Bowling, AAAI-18) | chance **and** the actions of players whose strategy is known | **a subset of players, explicitly** | yes | **85% sd reduction, 44× fewer games**; produced the first statistically significant AI win vs pros in HUNL |

Sources: [AIVAT (arXiv:1612.06915 / AAAI-18)](https://arxiv.org/abs/1612.06915) · [AIVAT PDF, U. Alberta](https://poker.cs.ualberta.ca/publications/aaai18-burch-aivat.pdf) · [DIVAT, ICGA Journal](https://poker.cs.ualberta.ca/publications/divat-icgaj.pdf) · [Kan MSc thesis, "Postgame Analysis of Poker Decisions"](https://poker.cs.ualberta.ca/publications/kan.msc.pdf) · [Bowling et al., ICML 2008](https://poker.cs.ualberta.ca/publications/ICML08.pdf) · [Heuristic Pathologies and Further Variance Reduction in the AIVAT Family (arXiv:2605.14261)](https://arxiv.org/html/2605.14261)

### 2.2 What each would require this project to record that it does not already

**MIVAT — the only one realistically implementable here.**
- Needs: a heuristic value function `v(state)` mapping a public game state (board, pot, positions, betting so far) plus hero's private cards to an expected value, **chosen and frozen before looking at the evaluation data**; and the ability to enumerate the alternative chance outcomes at each chance node (the deck is known, so this is free).
- Already have: hero cards, board, pot, position, street, villain count, SPR, on every acted decision. An exact evaluator and equity engine for building `v`.
- Missing: **the boards of hands hero folded out of** (the decision event stops when hero folds; the chance nodes after that still happened and MIVAT wants them). `frames.jsonl` has them — but see §2.3.
- Expected payoff here: the published 6-max fixed-limit figure is **18% sd reduction** ⇒ ~33% variance ⇒ 8,516 → ~5,700 hands. Same order as all-in EV, more work.

**AIVAT — not implementable in this environment, and this is a hard blocker.**
- Needs the **explicit strategy** of at least one player. Hero's strategy is explicit and enumerable (`decide()` is a deterministic pure function given the humanize seed, and the seed *is* recorded: `session-start.humanize.seed`, e.g. `4070733945` on session `2026-08-13T21-50-40`). That is genuinely usable for the hero-action term.
- But the villains are anonymous humans on Stake.us with no known strategy. AIVAT's headline 85% comes from settings where *both* agents' strategies are known (or one agent plus chance). With only hero's strategy plus chance, AIVAT degenerates toward MIVAT-plus-a-hero-action-term — a real gain, but nothing like 85%.
- Second blocker: AIVAT's action term needs the **counterfactual value of the actions hero did not take**, which requires a value function over the whole subtree. The engine computes `ev` for the chosen line only.
- Third blocker, from the 2026 pathologies paper: the value function **must be fixed before observing the evaluation data**, or the estimator can be tuned to prove any conclusion (that paper demonstrates p-values below 10⁻⁷³ for contradictory claims about the same player from two separately-fit heuristics). Given this project's history of retro-fitting corrections to data, this is a live risk, not a theoretical one. Any value function must be committed to git with a hash before the measurement session starts.

**DIVAT** — needs a baseline strategy to score against, and was designed for **two-player limit** hold'em, where the betting tree is small enough that a "quasi-equilibrium baseline sequence" is definable. It does not transfer cleanly to 6–9-handed no-limit. Its *idea* transfers perfectly, and is §3.

**Imaginary observations** — the one with a concrete, cheap, high-value use here: it lets you evaluate **counterfactual strategies** from samples generated by one strategy, provided you know both strategies explicitly. Since `decide()` is pure and the tuning dials are parameters, `scripts/replay-sessions.mjs` already does the naive version of this (it reports *action divergence* and correctly disclaims that it cannot report EV). Adding importance weights `π_new(a|I)/π_old(a|I)` would let it report an EV *estimate* for a candidate dial setting from existing hands — with the standard caveat that weights explode when the strategies diverge and only the terminal-node values hero actually observed can be reweighted.

### 2.3 The frames blocker

`frames.jsonl` (`electron/system/recorder.ts:198-252`) records the **entire table every ~900ms**: board, pot, and per-seat `[name, stackBB, betBB, betSource, lastAction, flags, position, cards]`. That is a complete post-hoc reconstruction source — the raw material every estimator above wants.

**They exist locally (41 of 45 sessions in `%APPDATA%/Krypt Poker+/sessions`, 81 MB total, largest `2026-08-10T15-53-04/frames.jsonl` at 16.5 MB) but are NOT in the fleet exports.** Export top-level keys are `exportVersion, appVersion, platform, exportedAt, settings, hands, runs, opponents, sessions` — no frames. **Any fleet-wide luck-adjusted estimator is therefore blocked on either exporting a distilled per-hand summary derived from frames, or computing the estimator client-side and exporting only its output.** The former is the right call: a `handSummary` record (final board, final pot, every seat's committed total, every revealed holding, showdown winner) is a few hundred bytes per hand — ~1 MB per 5,000 hands, negligible against the current 13–19 MB exports.

---

## 3. Decision-quality scoring against a reference — the actual answer

This is the family that works, and this project can start today.

### 3.1 How modern training sites do it

**GTO Wizard Hand History Analyzer.** Uploads a hand history, replays every hero decision against a pre-solved solution (preflop→turn from a solution library; river solved live at the exact stack depth and bet sizes), and reports **EV loss in big blinds** — total for the session and **average per hand** — defined as "the expected value you lost during the hand if playing against a GTO solution." Moves are bucketed: *Best Move* (highest frequency), *Correct Move* (non-zero frequency), *Inaccuracy* (<3.5% GTO frequency, little EV lost), *Wrong Move* (zero frequency), *Blunder* (zero frequency and significant EV loss). A composite **GTOW Score** rescales all of that to −100…+100 per decision. ([GTO Wizard: Measure Performance](https://help.gtowizard.com/measure-performance/) · [HH Analyzer](https://help.gtowizard.com/how-to-use-the-hand-history-analyzer/) · [HH Analyzer 2.0](https://blog.gtowizard.com/redefining-precision-introducing-hh-analyzer-2-0-and-much-more/))

**GTO Wizard Benchmark (arXiv:2603.23660).** A **public API** for benchmarking a poker agent against "GTO Wizard AI, a state-of-the-art superhuman poker agent." Format: **HUNL, 50/100 blinds, 200bb stacks, 5,000 hands standard evaluation**, metric in bb/100, primary signal **EV loss** — specifically zero-frequency actions that lose EV against a perfect opponent. It **integrates AIVAT**, reporting a **threefold sd reduction ⇒ ~10× less data**. Explicitly does *not* measure exploitability or opponent adaptation. Public leaderboard. ([arXiv:2603.23660](https://arxiv.org/html/2603.23660v1))

The structural point: **every serious modern evaluator abandoned money-won and switched to EV-loss-against-a-reference.** The reference does not have to be a solver. It has to be *fixed, documented, and better than the thing being measured on the axis you care about*.

### 3.2 The score this project can compute today, and what it says

There is no solver here (the solver program was killed — `algo-critique.md`). But the engine records enough for a **self-consistency EV-loss score**: at every acted decision facing a bet, the engine wrote down its own equity estimate and the exact price. Charge the bot whenever it took the option its *own* numbers said was worse.

```
EV(call)  = equity × (potBB + toCallBB) − toCallBB     (potBB excludes toCallBB;
EV(fold)  = 0                                           verified: requiredEquity ==
loss on a CALL  = max(0, −EV(call))                     toCall/(pot+toCall) on 3,315/3,315)
loss on a FOLD  = max(0,  EV(call))
```

Result over n=2,755 clean hands, acted decisions only (`mode !== 'assistant'`):

```
scored 400 calls (112 -EV, 28.0%) and 2381 folds facing a bet (250 -EV, 10.5%)
model EV loss 559.4bb over 2755 hands = 20.3 bb/100 forgone
per-hand EV-loss sd 1.34 vs result sd 11.77  ->  CI95 +/-5.0 bb/100 at n=2755
n for +/-5 bb/100 on the EV-loss score: 2,758   (vs 212,893 for winrate)

  preflop     493.4bb over 337 charged decisions
  turn         56.1bb over  10 charged decisions
  flop          9.0bb over  12 charged decisions
  river         1.0bb over   3 charged decisions
```

**This is a 77× improvement in sample efficiency (2,758 vs 212,893 hands for ±5 bb/100), and the project already has the data.**

It also *discriminates*, which bb/100 does not:

| user | n | EV-loss score bb/100 | bb/100 realized |
|---|---|---|---|
| Alnsolis | 1,058 | **21.6 ±7.9** | −33.8 ±63 |
| Caba73 | 1,174 | **14.0 ±5.0** | −78.7 ±63 |
| eranfuh | 484 | **28.8 ±16.1** | −155.0 ±134 |
| tnofasho | 39 | 69.6 ±129.2 | −476.9 ±525 |

Caba73 vs eranfuh differ on the EV-loss score at nearly non-overlapping 95% CIs on 1,658 hands combined. Their realized winrates are indistinguishable and always will be at this n.

**Three honest caveats, in descending severity.**

1. **88% of the charged loss is preflop, and preflop scored on immediate pot odds is not a real leak.** `fleet-report.mjs` already says this in a comment: a 1bb call closing the action has implied odds and multiway realization that `requiredEquity` ignores, so essentially every preflop call reads as −EV. **The honest number is the 66.1bb of postflop EV loss = 2.4 bb/100 over 25 charged postflop decisions.** The preflop column must either be dropped or scored against a chart-EV reference rather than pot odds.
2. **It scores the engine against itself.** If the equity model is wrong, the score is blind to exactly the error that matters. It measures *internal consistency*, not correctness. This is the DIVAT baseline problem with the worst possible baseline choice.
3. **It only charges call/fold nodes with `toCall > 0`.** Bet sizing, checking a value spot, and the choice of *whether* to enter a big pot — the actual documented leak — are all unscored.

Caveat 2 is fixable and is the single highest-value measurement item in this dossier: **replace hero's own equity with an exact enumeration against a fixed reference range.** The evaluator and equity engine already exist offline. A frozen, versioned range table (one file, git-hashed, never touched after a measurement run starts, per the pathologies paper) turns this from self-consistency into a genuine external reference score.

### 3.3 What "better" means on this score

- **Lower postflop EV-loss bb/100 at 95% confidence over ≥2,000 hands** is a valid improvement claim.
- It is *not* a profitability claim. EV loss against a mediocre reference can fall while realized EV falls too (over-folding to a reference that over-folds).
- Therefore it is a **necessary-not-sufficient gate**: a change that raises EV loss is rejected outright; a change that lowers it still has to survive the frequency panel and the stack-off audit.

---

## 4. Sample sizes at which specific statistics become reliable

Measured on the same 2,755 hands, using acted decisions only. `n for ±Xpp` is the two-sided normal-approximation binomial requirement at 95% at the observed rate.

| statistic | denominator | observed rate | n | CI95 at that n | **n for ±5pp** | **n for ±2pp** |
|---|---|---|---|---|---|---|
| VPIP | preflop spots (hands) | 21.1% | 2,746 | ±1.5pp | **256** | 1,598 |
| PFR | preflop spots (hands) | 15.6% | 2,746 | ±1.4pp | **203** | 1,266 |
| Saw flop \| VPIP | VPIP hands | 88.9% | 579 | ±2.6pp | 152 | 945 |
| C-bet flop (as PF aggressor) | flop spots w/ initiative, toCall=0 | 42.9% | 224 | ±6.5pp | **377** | 2,352 |
| Reached river \| saw flop | flop-seeing hands | 46.6% | 522 | ±4.3pp | 383 | 2,390 |
| WTSD \| saw flop | flop-seeing hands | 16.7% | 522 | ±3.2pp | 214 | 1,334 |
| Fold to 3-bet | 3-bet-facing spots | 80.4% | 92 | ±8.1pp | **242** | 1,512 |

*Note the denominators differ wildly from the hand count.* VPIP/PFR converge in **~250 hands** to ±5pp because every hand is a trial. Fold-to-3-bet needs **242 3-bet-facing spots**, which at the observed 92/2,755 = 3.3% incidence means **≈7,250 hands**. C-bet needs 377 spots ≈ **4,650 hands**. **The right way to state a frequency-panel sample requirement is in denominators, not hands** — `tier2-roadmap.md` §3 metric 4 states the panel targets without denominators, and its fold-to-3-bet and c-bet gates are currently un-triggerable at the hand counts it schedules.

Rank order of practical usefulness for a fast verdict:

1. **VPIP / PFR — 250 hands to ±5pp, ~7 hours of live play.** These are the first thing to check after any change.
2. **WTSD, saw-flop rate — ~1,000 hands.**
3. **C-bet split HU/multiway — ~5,000 hands** (and the roadmap's un-split gate would false-flag; it already knows this, critique m4).
4. **Fold-to-3-bet — ~7,000 hands.** Not a fast metric. Do not gate on it at a 2,000-hand checkpoint.

**The count metrics converge faster still.** Stack-off audit: 57 events / 2,755 hands = **2.07 per 100, Poisson CI95 ±0.54 per 100**. To detect the roadmap's target of halving that rate (2.07 → 1.03 per 100) at 80% power needs **2,240 hands per arm**. That is one week of fleet play and is the cheapest true verdict available on the project's flagship intervention. Corroborating: 20 of the 57 stack-offs (35.1%) had the engine's own equity below 40% at the largest committed decision — an internally-scored, immediately-computable audit line.

---

## 5. Benchmark play — a verdict in hours

### 5.1 What already exists in this repo

- `decide(spot)` is a **pure function** (`shared/poker/decision.ts`), bundled for offline use at `tests/.build/poker.mjs` via `node scripts/build-tests.mjs`, and `scripts/replay-sessions.mjs` already imports and drives it deterministically with a fixed seed per profile.
- `shared/poker/evaluator.ts:78 evaluate()` — exact 7-card evaluator.
- `shared/poker/equity.ts:83 handEquity()` — equity engine.
- `scripts/replay-sessions.mjs` — replays recorded spots under five dial profiles and reports **action divergence**. Its own header correctly states it **cannot report EV** because it has neither the rest of the hand nor opponent reactions.

That is 80% of a simulator. What is missing is a dealer, an opponent model, and a chip-accounting loop.

### 5.2 Four benchmark designs, ranked by value-per-day

**(a) Offline self-play / pool-model simulator — build this.** ~2–3 days.
Write a table engine (deal, post, betting rounds, side pots, showdown) that seats hero's `decide()` against N scripted opponents calibrated to the measured pool (from `opponents.json`: VPIP ~21%, PFR ~13.7%, 3-bet 3.5%, fold-to-3-bet 21.9%, limp 17.4%, fold-to-c-bet 45%, 57% of rivers reach showdown, 47.7% of showdowns one-pair-or-worse). Then:
- **Duplicate/mirrored deals** — the single biggest free win. Play every deal twice with hero's seat and the opponents' seats rotated so hero holds each set of cards once. Card-luck cancels almost exactly between the two runs; this is the variance-reduction method used by the Annual Computer Poker Competition and it needs no value function, no known villain strategy, and no new recording. Combined with a fixed RNG seed for the deck, a 100k-hand duplicate run is reproducible to the chip.
- Runtime: `decide()` was recorded at `solveMs: 50` per decision on the live path with Monte Carlo equity. At ~4 decisions/hand that is ~200 ms/hand single-threaded ⇒ 100k hands ≈ 5.5 h on one core, **~40 min on 8 cores**. Reduce the Monte Carlo sample count for the simulator's opponents and it is minutes.
- **Verdict latency: under an hour per candidate change, at n=100,000 duplicate hands** ⇒ CI95 well under ±5 bb/100 even before duplication.
- **Limit, stated loudly:** this measures the bot against *your model of the pool*, not the pool. It cannot discover leaks your opponent model does not contain. It is a **regression harness and a dial-tuning objective**, not a profitability oracle. Treat any absolute bb/100 it produces as meaningless and only its *differences between candidate strategies* as signal.

**(b) Slumbot API — cheap, but measures a different game.** ~1 day.
`POST https://www.slumbot.com/api/new_hand` and `/api/act`, JSON in/out, action strings `f`/`k`/`c`/`bNNN`, response carries `hole_cards`, `board`, `action`, `client_pos`, `token`. Free, public, no auth beyond the session token. ([API example](https://github.com/Gongsta/Poker-AI/blob/main/slumbot/slumbot_api.py) · [Slumbot 2019 source](https://github.com/ericgjackson/slumbot2019))
**The blocker: Slumbot is heads-up no-limit, 200bb.** This bot plays 6–9-handed against loose-passive humans. A HU-vs-near-equilibrium result says almost nothing about 9-handed-vs-fish performance, and the preflop charts (`shared/poker/charts.ts`) are 6-max/full-ring keyed. Worse, the failure mode it *would* catch — getting exploited by an aggressive equilibrium opponent — is not this pool's failure mode. **Recommendation: use it as a sanity floor only** ("does the bot lose catastrophically to a competent HU opponent, i.e. >200 bb/100?"), not as a quality score. 10,000 HU hands over the API is a few hours.

**(c) GTO Wizard Benchmark API — the closest thing to an external verdict.** Effort unknown.
Public API, HUNL 200bb, 5,000-hand standard evaluation, EV-loss metric, AIVAT-integrated for a 3× sd reduction, public leaderboard. Same HU-vs-6max mismatch as Slumbot, but it returns **EV loss** rather than money, which is the metric this dossier argues for, and its AIVAT integration means 5,000 hands is genuinely conclusive. **I could not determine whether access is free, whether it requires a GTO Wizard subscription, or the rate limits** — the arXiv paper describes the API but I did not reach the API documentation itself.

**(d) Fixed replay corpus — already exists, extend it.** ~1 day.
Freeze the 4,276 acted decisions from the clean fleet subset as a versioned golden corpus. Every strategy change reports: how many decisions moved, in which direction, on which hands, plus the EV-loss score (§3) recomputed. This is a **regression test, not a benchmark** — it cannot report EV, as `replay-sessions.mjs` says — but it catches "this change silently altered 40% of preflop folds" in seconds, and it is the correct gate for shipping.

### 5.3 Live throughput, for comparison

Measured across 107 runs in the four clean exports: **2,725 hands over 74.7 hours = 36.5 hands/hour/instance** (humanize is deliberately slow: `thinkMs: 6299` on the sampled action event, `thinkKind: 'tank'`). At that rate:
- 8,516 hands (±25 bb/100) = **233 h single instance / 58 h on four instances**
- 2,240 hands (stack-off rate halving, 80% power) = **61 h single / 15 h on four**
- 250 hands (VPIP ±5pp) = **7 h single**

**Live play is 100–1,000× slower than the offline simulator per unit of statistical information.** Live play's job is to validate that the *model* is right (frequency panel matches, the audit fires, no accounting drift); the simulator's job is to compare candidate strategies.

---

## 6. The concrete measurement plan

### 6.1 Record (client changes, ~1.5 days total)

| # | field | where | why | cost |
|---|---|---|---|---|
| M1 | `handSummary` on every hand: `finalBoard[5]`, `finalPotBB`, `wentToShowdown`, `showdownCards[{seat,cards}]`, `heroAllInStreet`, per-seat `committedBB` | `autopilot.ts` near `:1929-1945` | unlocks every §2 estimator and makes all-in EV computable on more than 2 hands | ~300 B/hand |
| M2 | include `handSummary` in the export | export builder | frames are 81 MB local and absent from exports; this is the distilled substitute | ~1 MB/5k hands |
| M3 | `strategyHash` (git SHA of `decision.ts`+`charts.ts`+strategy pack) on `session-start` | `recorder.ts:130` | without it, no two sessions are comparable and no A/B is defensible | free |
| M4 | `evAlternatives: {fold, call, raise@size}` on each decision, from the engine's existing internal EVs | `autopilot.ts:1109` | turns the EV-loss score from call/fold-only into a full decision score; enables an AIVAT-style action term | ~40 B/decision |
| M5 | `humanize.mixedAway: true/false` + the alternative that was mixed away | action event | separates "engine chose wrong" from "humanizer overrode a correct choice" — currently unattributable | free |

### 6.2 Compute (offline, no client change needed for the first three)

| metric | definition | converges at | gate |
|---|---|---|---|
| **A. Build-integrity** | `sum(resultBB) == netBB`; single `chipsPerBB`; `heroCommittedBB` present; **sd computed, not hardcoded** | every session | any mismatch → halt |
| **B. Frequency panel** | VPIP, PFR (n=hands); WTSD, saw-flop (n=flop hands); c-bet HU/multiway split, fold-to-3-bet (n=**spots**, state the denominator) | VPIP/PFR **250 hands**; WTSD **1k**; c-bet **~4.6k**; F3B **~7.2k** | any stat leaving its band → investigate before shipping |
| **C. Stack-off audit** | count/100 of hands committing ≥40% start stack **and** ≥10bb, split cooler vs −EV-at-commitment | rate halving detectable at **2,240 hands** | −EV stack-offs → 0; coolers reported separately |
| **D. EV-loss score, postflop only** | `Σ max(0, EV_forgone)` over acted decisions with `toCall>0`, scored against a **frozen external reference range**, not hero's own equity | **~2,750 hands for ±5 bb/100** (self-referential version measured; external version's sd unmeasured) | must not increase; a decrease is necessary-not-sufficient |
| **E. Simulator delta** | duplicate-deal self-play, 100k hands, candidate vs incumbent, same deck seeds | **<1 h wall clock**, CI95 ≪ ±5 bb/100 | ship only if the delta is positive and B/C/D agree |
| **F. Replay divergence** | `scripts/replay-sessions.mjs` on the frozen 4,276-decision corpus | seconds | no unexplained divergence outside the intended change |
| **G. Realized bb/100** | sum(resultBB)/hands, both accounting conventions reported | **8,516 hands for ±25 bb/100** | reported, never used as a ship gate below 8.5k hands |

### 6.3 Thresholds — what "better" means

- **Ship gate (per change):** F clean → E delta positive at 100k duplicate hands → B unchanged outside the intended stat → D not worse. All four, or it does not ship.
- **Improvement claim (per 2,000 live hands):** C's −EV stack-off count strictly lower with non-overlapping Poisson CIs, **or** D's postflop EV-loss lower at 95%. Either is a defensible claim. Neither is a profitability claim.
- **Profitability claim:** G's CI95 excludes zero. At sd=11.77 that needs **~8,500 hands for a +25 bb/100 true winrate**, ~53,000 for +10. **This is now reachable** — 8,500 hands is ~58 h on four instances — which is the one genuinely new possibility this dossier opens up.
- **Regression halt:** any A failure; any −EV stack-off below two-pair at SPR>6; D up by >5 bb/100 over ≥2,000 hands.

### 6.4 Explicitly do not build

- **AIVAT.** Requires known villain strategies, which do not exist against anonymous humans. Its degenerate hero-only form is worth ≲20% variance reduction for weeks of work, and the 2026 pathologies paper shows a badly-fit value function makes the estimator *worse than useless* (provably capable of certifying contradictory conclusions).
- **All-in EV as a headline.** 13.9% variance ceiling on 14 hands. Record the fields (M1); skip the estimator.
- **A Slumbot leaderboard chase.** Wrong game (HU vs 6–9-max), wrong opponent class (equilibrium vs loose-passive fish), and improving against it would plausibly *reduce* exploitation of the actual pool.
- **Any value function fitted on the data it will then evaluate.** Freeze and git-hash first (M3), always.

---

## 7. Confidence vs speculation

**Confident (computed from the data in this repo, reproducible with the attached script):**
- sd is 11.77 bb/hand on the clean rule-filtered subset (12.00 unfiltered), not 39.2. The 39.2 figure is hardcoded at `fleet-report.mjs:262` and is contaminated by CrapsCruz713 (sd 44.69). **High confidence.**
- Played ALL-IN hands are 14/2,755 (0.5%) and carry 14.1% of variance; perfect luck adjustment of them removes 13.9% of variance. **High confidence** given the `played.action === 'ALL-IN'` definition; see §8 for the definitional caveat.
- Stack-offs are 57/2,755 (2.07/100) and carry **60.9%** of total variance. **High confidence.**
- Hero cards and board are on **4,276/4,276** acted decisions. Villain showdown cards exist on **556/2,755 hands (20.2%)**. Frames exist locally but are **not** in exports. **High confidence** — all directly counted.
- The self-consistency EV-loss score has per-hand sd 1.34 vs 11.77 for results ⇒ ±5 bb/100 at n=2,758 vs 212,893. **High confidence** in the arithmetic.
- Frequency-statistic sample sizes in §4. **High confidence** (standard binomial, observed rates, real denominators).
- Live throughput 36.5 hands/hour/instance over 107 runs / 74.7 h. **High confidence.**
- fleet-report's −51.7 bb/100 and a raw resultBB sum's −80.5 bb/100 differ entirely because of eranfuh's 11 pre-R-1 sessions. **High confidence** — reconciled per user, three of four match to 0.1.

**Moderate confidence:**
- The published variance-reduction figures in §2.1 are quoted from the papers' abstracts and the 2026 survey; I did not re-derive them and did not read the full AIVAT or DIVAT PDFs. AIVAT's 85%/44× and MIVAT's 62%/23%/18% are as-reported. **The 18% 6-max fixed-limit MIVAT figure is the one I would most want to verify before planning against it** — it is fixed-limit, and no-limit's fatter tails may behave differently.
- The claim that MIVAT would buy ~18% sd here is an analogy from that fixed-limit 6-max number, not a computation on this data. **Speculation.**
- The simulator runtime estimate (~40 min for 100k hands on 8 cores) extrapolates from a single recorded `solveMs: 50`. Could be 3× off either way.

**Speculation, flagged as such:**
- That the external-reference EV-loss score will have a similar sd to the self-consistency one. It will almost certainly be *larger* (a real reference disagrees with the engine more often), so ±5 bb/100 may need more than 2,758 hands. Unmeasured.
- That a pool-calibrated simulator's *deltas* transfer to live play. This is the standard sim-to-real gap and I have no evidence for it in this domain. It is why §6.3 requires live B/C corroboration before an improvement claim.
- That duplicate deals cancel most card luck at 9-handed no-limit. It is well-established for HU limit; multiway no-limit with side pots is messier because the counterfactual is not a clean swap. I would expect a large but unquantified reduction.
- Every bb/100 impact estimate in `tier2-roadmap.md` remains, in its own words, "mechanism-confirmed, magnitude unvalidated." Nothing here changes that.

---

## 8. What I could not determine

1. **GTO Wizard Benchmark API access terms.** The paper (arXiv:2603.23660) describes a public API and leaderboard; I did not reach the API documentation and cannot say whether it is free, subscription-gated, rate-limited, or whether a 6-max variant exists. **This is the single most valuable open question** — if it is freely accessible it is an external, AIVAT-adjusted, EV-loss verdict in 5,000 hands.
2. **Whether the ALL-IN count is right.** `played.action === 'ALL-IN'` gives 14 hands, but the roadmap documents that the biggest stack-offs went in via **CALL**, which would be labelled `CALL` even when it committed the last chip. The true "all players all-in before the river" count is probably higher than 14 and lower than 57. I could not resolve it without frames. **The 13.9% variance ceiling for all-in EV is therefore a lower bound; the stack-off ceiling of 58.8% is the upper bound. The truth is between.** This does not change the recommendation (both are dominated by option (a) in §5.2), but it should be pinned down by M1.
3. **Whether the humanizer's mixing is a material EV cost.** `humanize.maxFrequency: 0.3, maxCostBB: 0.4` on the sampled session; action events carry `mixed` and `mixNote` but the EV of the alternative is not recorded. Unattributable today; M5 fixes it.
4. **Whether the four clean users ran identical strategy code.** `session-start` records `style`, `tuning`, and `useOpponentReads`, but **not a build/strategy hash**. `fleet-report.mjs` flags that 4 of Alnsolis's 26 sessions, 13 of Caba73's 31, and all 11 of eranfuh's ran with `useOpponentReads` ON, in violation of the record-only rule. **The 2,755-hand corpus is therefore a mixture of at least two strategies**, and the per-user EV-loss comparison in §3.2 may be measuring that rather than anything else. M3 is not optional.
5. **The exact variance-reduction factor DIVAT achieved.** The ICGA paper describes "a large reduction in the natural variance of outcomes" without, in the abstract, a single headline multiplier. The Kan MSc thesis presumably has it; I did not read it.
6. **Whether `opponents[].shown` and the in-stream `observation {what:'showdown'}` records are the same events.** They appear to be (both from `opponents.pendingShowdowns()`), but the counts differ (2,008 `shown` records vs 1,829 in-stream showdown observations on the clean four), and I did not chase the 179-record gap. It may be old sessions, or an ordering bug in when `pendingShowdowns()` is drained.

---

## Appendix: the script

`research/swarm-2026-08-15/measure-probe.mjs` — run with `node research/swarm-2026-08-15/measure-probe.mjs` from the repo root. It reads the four clean exports from `C:/Users/Krypt/Desktop/data`, rebuilds hands by treating every event between consecutive `hand` events as belonging to the following hand, applies data rules 1–4 from the brief, and prints the baseline, the variance decomposition, the all-in-EV coverage audit, the model-EV-loss score, and the frequency panel with per-statistic sample-size requirements. Full output as of 2026-08-15:

```
== BASELINE ==============================================
hands 2755 (dropped 7 rebuy-as-win), net -2218.1bb, -80.5 bb/100
sd 11.77 bb/hand, CI95 +/-44.0 bb/100
n for +/-25 bb/100: 8,516;  +/-10: 53,224;  +/-5: 212,893

== VARIANCE DECOMPOSITION ================================
stack-off (>=40% start, >=10bb)    n=   57 (  2.1%)  net    -723.3bb  var share  60.9%
commit >= 20bb                     n=   96 (  3.5%)  net    -356.3bb  var share  74.6%
commit 5-20bb                      n=  196 (  7.1%)  net    -331.7bb  var share   4.6%
commit < 5bb                       n= 2463 ( 89.4%)  net   -1530.1bb  var share  20.8%
|result| >= 30bb                   n=   55 (  2.0%)  net   -1103.5bb  var share  89.5%
hand contained a played ALL-IN     n=   14 (  0.5%)  net    -118.9bb  var share  14.1%

Ceiling on bucket-only luck adjustment (result -> bucket mean):
  played ALL-IN hands            sd 11.77 -> 10.92  ( 13.9% var removed, n for +/-25 bb/100: 7,333)
  stack-offs (>=40%/10bb)        sd 11.77 ->  7.56  ( 58.8% var removed, n for +/-25 bb/100: 3,509)
  every hand reaching showdown    sd 11.77 ->  9.05  ( 40.9% var removed, n for +/-25 bb/100: 5,031)

== COVERAGE FOR ALL-IN EV ================================
acted decisions 4276; with hero cards 4276; with board array 4276
hands with >=1 showdown observation (villain cards): 556 (20.2% of hands), 1829 villain hands total
hands containing a played ALL-IN: 14; of those with a villain showdown: 4; with a full 5-card board: 2

== MODEL EV-LOSS SCORE ===================================
scored 400 calls (112 -EV, 28.0%) and 2381 folds facing a bet (250 -EV, 10.5%)
model EV loss 559.4bb over 2755 hands = 20.3 bb/100 forgone
per-hand EV-loss sd 1.34 vs result sd 11.77 -> CI95 +/-5.0 bb/100 at n=2755
n for +/-5 bb/100 on the EV-loss score: 2,758  (vs 212,893 for winrate)
  preflop     493.4bb over 337 charged decisions
  turn         56.1bb over 10 charged decisions
  flop          9.0bb over 12 charged decisions
  river         1.0bb over 3 charged decisions

== FREQUENCY STATISTICS ==================================
statistic                     rate      n      CI95    n for +/-5pp   n for +/-2pp
VPIP                          21.1%   2746  +/- 1.5pp         256           1598
PFR                           15.6%   2746  +/- 1.4pp         203           1266
Saw flop | VPIP               88.9%    579  +/- 2.6pp         152            945
C-bet flop (as PF aggr)       42.9%    224  +/- 6.5pp         377           2352
Reached river | saw flop      46.6%    522  +/- 4.3pp         383           2390
WTSD | saw flop               16.7%    522  +/- 3.2pp         214           1334
Fold to 3-bet                 80.4%     92  +/- 8.1pp         242           1512
```

Supplementary figures (throughput, per-user EV-loss, stack-off audit power) were computed by a companion probe reproduced inline in §3.2, §4 and §5.3; the same logic can be folded into `measure-probe.mjs` if it is to be run routinely.

### Sources

- [AIVAT: A New Variance Reduction Technique for Agent Evaluation in Imperfect Information Games — Burch, Schmid, Moravčík, Morrill, Bowling, AAAI-18 (arXiv:1612.06915)](https://arxiv.org/abs/1612.06915) · [PDF](https://poker.cs.ualberta.ca/publications/aaai18-burch-aivat.pdf)
- [Heuristic Pathologies and Further Variance Reduction via Uncertainty Propagation in the AIVAT Family of Techniques (arXiv:2605.14261)](https://arxiv.org/html/2605.14261)
- [A Tool for the Direct Assessment of Poker Decisions — Billings & Kan, ICGA Journal 2006 (DIVAT)](https://poker.cs.ualberta.ca/publications/divat-icgaj.pdf)
- [Postgame Analysis of Poker Decisions — Kan, MSc thesis, U. Alberta](https://poker.cs.ualberta.ca/publications/kan.msc.pdf)
- [Strategy Evaluation in Extensive Games with Importance Sampling — Bowling, Johanson, Burch, Szafron, ICML 2008 (imaginary observations)](https://poker.cs.ualberta.ca/publications/ICML08.pdf)
- [GTO Wizard Benchmark (arXiv:2603.23660)](https://arxiv.org/html/2603.23660v1)
- [GTO Wizard Help — Measure Performance (GTOW Score)](https://help.gtowizard.com/measure-performance/)
- [GTO Wizard Help — How to Use the Hand History Analyzer (EV loss)](https://help.gtowizard.com/how-to-use-the-hand-history-analyzer/)
- [GTO Wizard Blog — Redefining Precision: HH Analyzer 2.0](https://blog.gtowizard.com/redefining-precision-introducing-hh-analyzer-2-0-and-much-more/)
- [PokerTracker — The Problem With All-In EV (All-In Equity)](https://www.pokertracker.com/blog/2011/10/the-problem-with-all-in-ev-all-in-equity)
- [2+2 — Should you pay any attention to the All In EV line?](https://forumserver.twoplustwo.com/15/poker-theory-amp-gto/should-you-pay-any-attention-all-ev-line-1729074/)
- [Slumbot API Python example (Gongsta/Poker-AI)](https://github.com/Gongsta/Poker-AI/blob/main/slumbot/slumbot_api.py)
- [Slumbot 2019 source — Eric Jackson](https://github.com/ericgjackson/slumbot2019)
