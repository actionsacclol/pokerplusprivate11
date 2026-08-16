# Adversarial review of `synthesis-plan.md`

**Date:** 2026-08-15. **Scope:** the plan and the eight dossiers in this folder.
**Method:** every load-bearing number was recomputed from the exports with independent scripts
(scratchpad, not committed — all one-file, all re-runnable; the formulas that matter are quoted
inline below). Nothing here is taken on the plan's word.

**Bottom line.** The plan is a real advance on `tier2-roadmap.md`: the sd correction is right, the
recorder forensics are real, the source-level defects are mostly real, and the honesty sections
(§6, the falsifiers) are better than anything this project has produced. But its three headline
conclusions — *the bot is a significant loser*, *the money is in "buy-and-abandon"*, and *W6 is a
free 3 bb/100* — do not survive checking. One of them is an arithmetic bug, one is an accounting
identity, and one is an artefact of pooling a corpus that is not stationary. The ranking that comes
out of them should not be executed as written.

---

## CRITICAL

### C1. W6 — the plan's highest-confidence item — rests on an EV formula that double-counts hero's own call. The true effect is ~0, and probably negative.

`scripts/diffuse-loss-probes.mjs:480`:

```js
const ev = eq*(pot+call) - (1-eq)*call;     // WRONG
```

EV of calling versus folding is `eq*pot - (1-eq)*call`, i.e. `eq*(pot+call) - call`. The probe's
version adds `eq*call` to every row — you cannot both win your own chips back *and* not risk them.
That term is exactly why "all 49 were +EV".

Recomputed on the same 49 rows, same matching rule:

| | probe | correct |
|---|---:|---:|
| total forgone EV | **76.5 bb** | **4.9 bb** |
| as bb/100 | ~3.0 | **0.18** |
| rows that were +EV calls | 49 / 49 | **33 / 49** |
| total excluding one hand with a recorded `potBB` of **702** | — | **−0.60 bb** |

Sixteen of the 49 were −EV calls that the edge floor **correctly declined** (e.g. `eq=0.232 /
req=0.250`, `eq=0.314 / req=0.333`, `eq=0.266 / req=0.283`). The entire positive residual is one
preflop row with `pot=702, toCall=116.5` — a pot read that cannot be real at these stakes and that
nobody audited. Strip it and reverting line 1367 is **EV-negative on the recorded evidence**.

The plan says: *"I could not construct a scenario in which this change is negative."* The scenario
is in the data.

Two aggravating factors. (i) These are, by construction, spots where `confidence < minConfidence`
— the engine has declared its own equity untrusted — and the median margin is under two points, so
this is a coin-flip called by a number the engine says not to believe. (ii) The same broken formula
produces the "74.1 bb of forgone EV" on the 3 +EV folds in `dossier-diffuse-loss.md` §3 (the 3/202
*classification* is fine; the bb figure is not). `research/swarm-2026-08-15/measure-probe.mjs:140`
has the correct formula — two agents used different EV definitions and the synthesis did not notice.

**Action:** delete the 3 bb/100 claim. Keep the *measurement* half of W6 (fold rates are understated
by these 49) which is unaffected. Re-derive the strategy half before touching line 1367.

### C2. The corpus is strongly non-stationary and no one looked. The headline verdict is a description of 2026-08-13.

Chronological quartiles, R-1 hands only, both proven-fabricated hands removed:

| | n | net bb | bb/100 | CI95 |
|---|---:|---:|---:|---:|
| q1 | 637 | −427.5 | **−67.1** | ±83 |
| q2 | 638 | −487.0 | **−76.3** | ±73 |
| q3 | 637 | −41.7 | **−6.5** | ±75 |
| q4 | 638 | −38.3 | **−6.0** | ±69 |
| first half | 1,275 | −914.5 | **−71.7** | ±55 |
| second half | 1,275 | −80.1 | **−6.3** | ±51 |

By session date on the full clean set: 08-12 −59.6 (n=47), **08-13 −180.1 (n=978, −1,761.7bb)**,
08-14 −17.7 (n=1,619), 08-15 +3.9 (n=114). The trend is not one user — Caba73 goes −96.3 → −3.2
across his own halves, eranfuh −53.6 → +147.4.

The plan diagnoses the mixture problem correctly (W3, §0(c): no strategy hash, 32% reads-ON) and
then pools anyway for its verdict, its decomposition and its ranking. Every magnitude in §1.3–§1.4
is dominated by the earlier half. **Nowhere does the plan check whether any named leak is still
present in the recent 1,275 hands.** Until it does, the ranking is a post-mortem of a build that
may no longer be running.

The honest headline is two sentences, not one: *the pooled corpus is a significant loser; the most
recent half of it is not distinguishable from break-even in either direction.*

### C3. The "core loss" of −40.6 bb/100 is manufactured by truncating the winning tail. It is not a finding, and it is what re-ranks the whole roadmap.

`dossier-diffuse-loss.md` strips `|result| ≥ 15bb` and reports the remaining 2,441 hands at
−40.6 ±10, "a 4σ signal", concluding **"The best-measured loss in this dataset is the one nobody was
working on."** That conclusion is not available from this partition.

Conditioning on `|result| < 15` is conditioning on the outcome. In this corpus:

- 28 hands (1.0%) supply **1,434 bb of the 2,807 bb the fleet ever won** — 51% of all winnings.
- the `|r| ≥ 15` tail is **95.5% of total variance** from 3.8% of hands.

A poker player's profit lives in the tail that this filter deletes; the blinds, the rake and the
abandoned c-bets all remain. **E[result | |result| < 15] < E[result] for essentially any player,
winning or losing.** A break-even player run through this partition would also show a large,
tight, "4σ", per-user-reproducing negative core. The plan supplies no benchmark for what the core
*should* be, so −40.6 ±10 is uninterpretable, and "it reproduces in all four users" is what an
arithmetic identity does.

It is also subset-dependent. The `+380 bb` "pure variance" bucket (54 non-stack-off tail hands)
only exists inside the 2,552-hand R-1 subset. On the full 2,758-hand clean set the same bucket is
**68 hands at −229.0 bb**. Flipping a bucket from +380 to −229 by changing which hands are in scope
is not a stable basis for reordering a roadmap.

### C4. "342 hands of buy-and-abandon = 104% of the core loss" is an accounting identity, not a leak. So is the −230.7 bb in W13.

Groups B, D, E, F are *by definition* hands where hero put chips in and folded. A folded hand
returns exactly zero of what went in. Their sum can therefore never be anything but negative, for
any player at any skill level, and its size is set by how much was invested, not by how badly it
was played. The dossier's own numbers make this explicit: **1,019.5 bb invested, −1,027.0 bb net** —
the bucket recovers ~nothing because recovering something would mean not folding.

So:

- *"38% of every voluntary chip the bot wagers goes into a pot it later abandons"* is a normal
  number with no benchmark attached. Ordinary winning 6-max regs abandon a comparable share.
- *"If the abandon line were merely break-even the fleet would be a winner"* is not a counterfactual
  anyone can act on. It is "if I had not lost the pots I lost, I would not have lost."
- W13's *"−230.7 bb = 23% of the core loss from 2.2% of hands"* is the same construction: it is the
  sum of what hero had already put in before folding to a 3-bet. The counterfactual value of calling
  or 4-betting instead is not 230.7 bb and is nowhere estimated.

This matters because §1.4 uses this line to demote stack-offs and promote W15 ("the item that most
directly attacks the buy-and-abandon line"). The promotion is unearned.

### C5. "The bot is a statistically significant loser" is fragile, and it does not survive the plan's own corrections applied consistently.

The sd correction itself is right — I reproduce **11.90 bb/hand** on the clean set (plan: 11.77;
the difference is filter detail), and 39.2 was never plausible. But the significance table is
built by pairing a mean from one accounting convention with a dispersion from another:

- `−51.7 bb/100` is the **fleet-report** convention (netBB substituted for eranfuh's 11 pre-R-1
  sessions). It is not the sample mean of any hand set, so no per-hand sd applies to it.
- `sd = 11.77` is measured on the **straight-sum** hand set, whose mean is **−75.1**, not −51.7.

Recomputed properly, and then with the plan's own forensic correction applied (the two Caba73 hands
it *proves* never happened, −340.5 bb):

| set | n | bb/100 | CI95 |
|---|---:|---:|---|
| straight sum, all clean | 2,758 | −75.1 | [−119.5, −30.7] |
| R-1 subset (the one every dossier analyses) | 2,552 | −52.3 | [−94.8, −9.8] |
| **R-1 subset, 2 fabricated hands removed** | 2,550 | **−39.0** | **[−76.6, −1.4]** |
| same, clustered by user, t(3) | 2,550 | −39.0 | **[−86.1, +8.1]** |

The margin is **36.9 bb** of loss — on a corpus where the plan itself has identified 251.5 bb of
recorder artefacts and audited only the 57 stack-offs for them. The same two hands are **17.3% of
the total variance**, so the sd that powers the whole sample-size table is contaminated by hands
the plan says did not happen (sd excluding them: 10.82).

Add C2 and the claim reduces further: the significance is carried by the first half.

**Keep W1 — it is correct and it matters.** But "the sample-size wall does not exist" should be
stated as "the wall is 3–4× lower than believed and the corpus is too heterogeneous to spend it
yet", and §0's *"the bot is losing, and it is not noise"* should be softened to match its own §1.1.

---

## MAJOR

### M6a. The stack-off audit excludes hands on an outcome-dependent test, and the equity-calibration finding is then computed on what survives.

`commit-inflated` requires that the booked commitment exceed the trail **"*and* the result does not
corroborate it."** Seven of the nine excluded hands are wins; both `loss-unaccountable` hands are
losses. The audit removes 7 wins and 4 losses, moving the population from 30/57 won to 23/46 won —
mechanically.

That filtered population is then the denominator of the swarm's flagship strategy finding: *"60%+
claimed equity won 54% of the time, z=−3.41, p=0.0003."* A filter that preferentially removes wins
lowers the realised win rate of everything downstream of it. The z-score is not clean and its
p-value should not be quoted to four decimals.

### M6b. "Calibrated on average, overstated conditional on a stack going in" is the expected signature of an unbiased-but-noisy estimator. It is not evidence of the mechanism the plan names.

§1.5 calls this "the synthesis nobody dossier reached alone" and attributes it to the model not
conditioning on villain's willingness to commit. But selecting the subset of decisions where the
model's own estimate was *highest* guarantees that the estimates in that subset are biased high,
even from a perfectly unbiased estimator — the optimizer's curse. Committing 40% of stack is
precisely selection-on-the-estimate. The named mechanism (villain's continuing range) is plausible
and probably also present; the data as analysed cannot separate the two, and the plan asserts the
causal one. Fixing it is not free: the proposed cure (price against `equityWhenCalled`, kill the
+0.05 hatch) makes the bot fold more in the exact spots where it currently gets its value.

### M6c. The covered-player hypothesis is not "rejected"; it is untested at n=23/23, and the test instrument is the field the plan elsewhere calls broken.

Two problems, and they compound:

1. **Power.** 87% vs 91% on 23 vs 23 has roughly 6% power. Failing to reject there is not evidence
   of absence. The plan correctly refuses to act on p=0.079 for the size effect, then treats
   p≈nothing on the frequency effect as a positive result strong enough for a Tier-3 "do not do
   this" — an asymmetric standard applied to the same sample.
2. **Instrument.** The test *is* `effectiveBB == stackBB`, and `effectiveBB = min(hero, max(villain))`
   is the exact formula that §3.2 and Tier 3 declare **wrong multiway** — on a population that is
   54% multiway. §3.2 tries to have it both ways ("these are not the same claim and both survive").
   They are the same field. Either the field is trustworthy enough to reject the hypothesis, or it
   is broken enough to need W4's `villainStacksBB[]`. Not both.

The *conclusion* ("don't build stack-selection logic") may well be right, and the theory argument in
`dossier-commitment-theory.md` §3 (cash chips are linear) is independently sound. Lean on the theory
argument; retire the empirical one.

### M7. W7's second reproduction is the guard working as designed, and the guard is not a no-op.

`decision.ts:269`: `JAM_PREMIUM = AA, KK, QQ, AKs, AKo`.

The guard is `if (size >= eff && startEff > 40 && weightOf(JAM_PREMIUM,a,b) < gate) size = target`.
**KK is in JAM_PREMIUM**, so "KK 4-bets 88.5 of 88.5" is the code deliberately allowing a premium
4-bet jam — a defensible play, not a defect. Half of W7's "reproduced on today's build" evidence,
including the −91 bb Alnsolis #85 attribution, is the guard doing its job.

And the guard is not vacuous in general. `clampBet` returns a value strictly below `eff` whenever
more than 1 bb would be left behind; `commitSize` can then escalate to `eff`, and the guard then
correctly walks it back to `target`. The failure is narrower than stated: it is vacuous **only when
`clampBet` has already snapped `target` to `eff`** (the TT case: `openTo*4 + callers*openTo ≥ eff−1`).
That is a real bug worth fixing, but the fix is in `clampBet`'s snap-to-all-in, not in a "guard that
assigns the jam to itself", and W7's proposed blanket "no raise above 60% of `eff` outside
JAM_PREMIUM" would also ban ordinary correct 4-bets at 40–60 bb depth.

### M8. W8 is mis-filed as a one-directional code defect. It is a strategy change that raises multiway aggression.

The mechanism is real and I confirmed it in source: `decision.ts:761-770` uses
`new Array(villains).fill(model.continuing)` while the calling side at `:736-738` correctly gives
only villain 0 the expansion. But Tier 1 is advertised as *"a code defect read directly in source…
none of it requires believing a strategy argument"*, and W8 does. Its effect is to make hero's bets
look better multiway and to raise c-bet frequency in 58.2% of flop decisions — against a pool whose
fold-to-c-bet the plan's own §3.9 says the tracker **under-detects by an uncalibrated amount**.
Increasing multiway barrelling against an unmeasured calling frequency is the single most classic
way to lose money faster while every frequency stat "improves". Move it to Tier 2 behind W12, or
ship it behind a flag with the c-bet-EV panel watched.

### M9. W13 (defend 3-bets wider) points the wrong way against this specific pool.

The 50–60% fold-to-3-bet benchmark is calibrated to opponents who 3-bet **8–13%**. `dossier-pool-exploit.md`
measures this pool at **3.3%** — a quarter of that. A 3.3% 3-betting range is roughly TT+/AK, and the
game-theoretically correct response to it is to fold *more* than 78%, not less. The plan's falsifier
says this, then ranks the item as "the cheapest strategy change available" and puts it first in
Tier 2.

Worse, the dossier that produced the number justifies it with *"the pool at a free-play social
casino 3-bets loosely"* (`dossier-diffuse-loss.md` §4) — which contradicts its sibling dossier, and
contradicts the plan's own §3.9 and §0 premise correction. The synthesis carried the number forward
without noticing the reasoning behind it had been retracted elsewhere in the same folder.

Note also what the data actually suggests: **4.35 bb average already invested** before folding.
The candidate fix "open smaller" is never considered, and it is cheaper and safer than widening a
defence range against a nutted 3-betting population.

### M10. Tier 3's rejection of a heads-up postflop pipeline is argued on decision counts rather than money.

"Only 21.2% of live decisions are heads-up" is true (I reproduce it exactly), but 67.5% of decisions
are preflop and most of those are instant folds costing 0–1 bb. The relevant figure is the one the
plan buries: **41.8% of flop decisions are heads-up**, and postflop is where the variance and the
loss live (the `|r| ≥ 15` tail is 95.5% of variance). Weighting a solver's value by share of
decision *count* is a category error. The conclusion may still be right — `dossier-engine-audit.md`'s
"heads-up stack-offs are approximately break-even, multiway carries −686.5 bb" is a much better
argument for the same call — but the stated reasoning ("months of Rust for a sixth of the decision
load") is not sound, and it is presented as "one of the clearest results in the swarm."

### M11. W20's falsifier is factually wrong: rake does not depend on the currency inference.

PokerListings' Stake.us rake page states **7% for Gold Coins as well as Stake Cash**, cap varying by
blind level and table size. So "if the currency inference is wrong, the whole item evaporates" is
false — the rake item stands either way, and gating W20 behind W4's currency field needlessly delays
the one change in Tier 2 with a mechanism nobody disputes. (The currency *inference* itself remains
a single-source web deduction from blind denominations, and the memory note that the poker frame is
a rotating third-party iframe host is a reason to be more cautious about applying Stake's published
schedule, not less.)

### M12. The non-stack-off tail was never audited by the method that found 19% fabrication next door.

The forensic audit (`accountedCommitBB` against the decision-event `stackBB` trail) was run on the
57 stack-offs and found 11 bad. It was not run on the 68 other `|r| ≥ 15` hands, which the plan then
labels "variance, both directions" and nets out at +380 (or −229 — see C3). Given that the failure
mode is a mid-hand seat latch that has nothing to do with commitment size, there is no reason to
believe it stops at the stack-off boundary. Two of the corpus's largest single losses sit outside
the audited set entirely (`Caba73 2026-08-13T16-42-16 #1 = −100.0` on hand **one** of a one-hand
session; `eranfuh 2026-08-13T20-50-59 #2 = −101.0`). Both should be drilled before any of the
loss decomposition is trusted.

### M13. Three incompatible fleet totals are used interchangeably as percentage denominators.

−1,427.5 (fleet-report convention, 2,762 hands) / −2,072.6 (straight sum, 2,758) / −1,335.0
(R-1 subset, 2,552 — I reproduce this exactly). §1.1 says stack-offs are "33% of the clean fleet
loss"; §1.4's unified block makes the same quantity 35%; against the straight sum it is 23%. The
206 pre-R-1 hands dropped from the R-1 subset carry **−737.5 bb** — 36% of the straight-sum loss
from 7.5% of hands — and their disappearance is never accounted for in the unified block.

### M14. §0(a) is wrong that both accounting conventions are "equally defensible".

`fleet-report.mjs`'s own header documents why the substitution exists: pre-R-1 per-hand `resultBB`
**misses pot awards that land after the hand event**, i.e. it systematically drops wins. The
straight-sum convention is therefore known-biased negative on exactly those sessions. The evidence
is stark:

| eranfuh | n | net bb | bb/100 |
|---|---:|---:|---:|
| pre-R-1 sessions (11) | 206 | −737.5 | **−358.0** |
| R-1 sessions (11) | 281 | +132.8 | **+47.3** |

A −358 bb/100 stretch is not a poker result. Publishing −80.5 alongside −51.7 as co-equal is not
extra honesty; it is quoting a number the codebase already explains is broken. W5 should say
"exclude pre-R-1 sessions from the headline", not "report both".

### M15. W4 asks for data that is already being recorded.

"the **played** action alongside the solved one" already exists: `action` events carry
`solved:{action,sizeBB}` and `played:{action,sizeBB,exactBB}` plus `clicked[]`, 4,328 of them in
the clean set, and the swarm's own probe used them to find the 63 divergences. The fold rates in
this swarm are understated because the analyses read `decision` events by choice, not because the
data is missing. This is a half-hour of analysis, not 1.5 days of instrumentation, and mis-scoping
it inflates the Tier-0 critical path.

### M16. The natural experiment sitting in the data was never run.

The plan treats the 890 reads-ON hands purely as contamination. Split:

| | n | net bb | bb/100 | CI95 |
|---|---:|---:|---:|---:|
| reads ON | 889 | +129.8 | **+14.6** | ±48 |
| reads OFF | 1,869 | −2,202.3 | **−117.8** | ±61 |
| 1st half, ON / OFF | 119 / 1,260 | | +38.1 / −154.6 | |
| 2nd half, ON / OFF | 770 / 609 | | +11.0 / −41.8 | |

Confounded with user, day and stake — this is not a claim that reads help. It is a claim that a
32%-of-corpus split with a 130 bb/100 gap, positive in both chronological halves, deserved one
paragraph before being written off as a violation to be purged. If opponent reads are in fact
helping, W3's remediation (turn them off, hash the strategy, rebaseline) discards the best-performing
configuration in the dataset.

### M17. "It is the turn — 95% of the real loss" is n=18 and definition-dependent.

Classifying the 57 stack-offs by the last street hero acted on gives river 22 hands / −326.0 bb,
turn 16 / −403.3, flop 4 / +41.2, preflop 15 / −35.3. The dossier's own script notes it had to
choose a commitment-street convention and that an earlier one "moved five of the largest losses"
into a different bucket. The finding survives directionally (the turn is bad) but "95% of the loss
is the turn" is one convention's answer on 18 hands, and it is the primary justification for W18 —
which the plan itself calls "the most invasive change in the plan", supported by **7** qualifying
street transitions of which 4 reopen.

### M18. Gate 3 assumes a stationary fleet it has no way to enforce.

8,516 hands for ±25 bb/100 is correct iid arithmetic (I get 7,200 using the fabrication-cleaned sd),
but it presumes 2,762→8,516 hands drawn from one strategy, one stake mix and one recorder. The
corpus swings 65 bb/100 between its own halves, spans three stake levels with per-stake results from
−95.8 to +13.0 bb/100, and comes from four self-installing users whose builds the project cannot
pin. A pooled ±25 CI over a non-stationary mixture is a precise number about nothing. Gate 3 needs
a per-session `strategyHash` **and** an enforcement story (auto-update pinning, or refusing to count
sessions whose hash is not the target), which W3 provides only the first half of.

### M19. The LLM dismissal does not transfer.

−16 ± 3 bb/100 is the best LLM's luck-adjusted result **heads-up against GTO Wizard AI**, a
near-equilibrium solver bot that itself scores +19.4 bb/100 against the field. Losing 16 bb/100 to a
superhuman HU bot says nothing about performance against 6–9-handed 2NL-equivalent humans, which is
this project's game. Also: that benchmark's headline number is produced **by AIVAT** — the technique
the plan discards two bullets earlier, citing (correctly, and the paper is real —
arXiv:2605.14261, Kim & Sandholm, 14 May 2026) that a value function fitted after seeing the
evaluation set can be p-hacked. The plan cannot use an AIVAT-derived number as evidence in one
bullet and reject AIVAT as unusable in the next without saying why the two cases differ.

---

## MINOR

- **The rake estimate is not a "lower bound".** 101 of hero's 271 won pots had no postflop decision
  at all; under "no flop no drop" those are unraked, and `rake-burden.mjs` rakes everything over
  2.2 bb. Recomputing uncapped: 13.70 bb/100 raking all won pots vs **12.29 raking only pots that
  reached a postflop decision**. The correction is ~10%, so the item survives — but the omission
  runs the opposite way to the stated one-sidedness, in a section that also flags "no flop no drop"
  as a *strategy* insight (W14, W20) while not applying it to its own measurement.
- **Rake is attributed to the core, where it mostly is not charged.** §1.4's split ("blinds ≈ −11,
  rake ≈ −10 to −12, strategy residual ≈ −18") assigns rake to the `|r| < 15` core, but rake is
  charged on pots hero *wins*, whose mean is 27.7 bb (p75 29, p90 75) — largely in the tail the
  core excludes. The plan flags the split as "arithmetic-by-inspection"; it is worse than that, it
  is misallocated. It should not be quoted as "how much strategy improvement is even required".
- **Median flop SPR is 7.18, not 8.4** (p25 3.58, p75 14.14, n=661 flop decisions with `spr`
  recorded). The argument for W16 is unaffected; the number should be corrected.
- **W16 does not engage with the comment that answers it.** `decision.ts:290-296` explains in prose
  why `commitBandOk` keys on start-of-hand depth rather than SPR — "by the time the gate matters the
  pot is huge and the decision-point SPR is tiny, which would read every deep catastrophe as a
  short-stack commit." W16's "snapshot at the first flop decision" probably does address that, but
  the plan should say so rather than presenting the current design as an oversight.
- **W10 and W16 interact and the plan does not model it.** Both tighten commitment; together they
  would stop the bot stacking off with one pair at flop SPR > 6 *and* gate the aggressive paths.
  Against a pool that 3-bets 3.3% and raises postflop almost never, the bot's overpair/TPTK
  stack-offs are also where a large share of its *value* comes from. Neither the count metric
  ("stack-offs below two pair at SPR > 6 → zero") nor anything else in §5 would detect the value
  forgone. Only W12 can, and W16 carries no "do not ship blind" warning while W10 does.
- **Core partition arithmetic does not close.** §1.4's A–G rows sum to 2,439 hands and −990.6 bb
  against a stated 2,441 / −991.7. Rounding, but it should be reconciled in a document that is
  auditing other people's arithmetic.
- **"Cold preflop folds, no chips in — 1,812 hands, −265.5 bb"** is self-contradictory as labelled;
  the money is posted blinds. And blinds are not a recoverable loss — a break-even player also
  posts them — so their −10.9 bb/100 should not sit in a table of leaks.
- **"Every per-position P&L cut is an artefact" is overstated.** `decision.seats` being live players
  makes `position` *effective* position within the live field, which is a meaningful (arguably more
  decision-relevant) variable than nominal seat. It is a different variable, not a void one; the
  per-position cuts need relabelling, not deletion.
- **sd should be reported robustly.** Per-hand results have skew −6.83 and excess kurtosis 128.6.
  Normal-theory ±1.96σ happens to agree with a bootstrap here (I checked: [−121.4, −32.1] iid,
  [−126.1, −33.8] session-block), but W1 should install the bootstrap, not another point sd, so the
  next outlier does not silently move the CI.
- **W2's proposed fix depends on the `action` event stream** (`played.exactBB`) to build "the sum of
  hero's observed outlays". Fine, but say so — the `decision` stream records solved sizes.

---

## What the plan MISSED

1. **No known-answer calibration of the money instrument.** The cheapest decisive test available is
   not in Gate 1: run a session with the bot folding every hand. Net must equal exactly the blinds
   posted, per hand, to the chip. Given that this project has now been burned four times by the
   stack reader — and that C5 shows the entire verdict rides on 37 bb of margin — an end-to-end
   test with a known answer should precede every statistical gate. Same for a hand where hero calls
   a fixed amount and folds.
2. **No check that the named leaks are present in the recent half.** See C2. Everything in §1.3–1.4
   should be recomputed on the post-08-13 corpus before any of it is scheduled.
3. **No benchmark for either headline decomposition.** Both C3 (core loss) and C4 (buy-and-abandon)
   are stated as absolute magnitudes with no reference value. The plan spends web-research budget on
   rake schedules and Slumbot but never asks what a winning 2NL reg's abandoned-chip share or
   small-pot bucket looks like — which is the only thing that would make either number a finding.
4. **The two largest single-session losses outside the stack-off set were never drilled** (M12).
5. **Loss concentration is never stated.** The 20 worst hands are **96% of the entire clean-fleet
   loss**; the 10 worst are 66%; one hand is 12%. A document that reorganises a roadmap around a
   2,441-hand "diffuse" bucket should say out loud that the total it is decomposing is 20 hands
   wide, and that 2 of those 20 are already proven fabrications.
6. **"Open smaller" is never considered** as the response to 4.35 bb invested before folding to a
   3-bet (M9) — nor is "play fewer tables at 0.01/0.02", where the fleet runs −95.8 bb/100 against
   +13.0 at 0.1/0.2.
7. **No plan to hold the fleet's build constant** (M18). W3 records a hash; nothing acts on it.

---

## What survives, and should still be done

Stated plainly, because an adversarial review that returns only defects is not useful:

- **W1 (compute the sd)** — correct, cheap, and the single most valuable line in the plan. Install a
  bootstrap CI rather than a new constant.
- **W2 (stop the recorder fabricating commitments)** — the two Caba73 hands are proven beyond
  argument (a showdown observation names the villain whose cards the reader adopted), they are 17.3%
  of total variance, and nothing measured on this corpus is safe until the seat identity is locked.
  This should be the only Tier 0 item that blocks new hands.
- **W3 (strategyHash)** — necessary, and C2 makes it more urgent than the plan does.
- **W11 (board pairs labelled as hero's pair)** — verified in source (`strength.ts:200-214`, no
  `usesHoleCards` guard on the `PAIR` branch while the branch above has one). Two lines, and the
  plan's own honesty about its irrelevance to the leak is exactly right.
- **W12 (offline duplicate-deal simulator)** — the correct #1 priority, and C1–C4 strengthen the
  case: every strategy item in this plan is now either unmeasured or measured wrongly, and the
  simulator is the only thing on the list that changes that. Its stated limitation ("it measures the
  bot against your model of the pool") should be kept in bold.
- **W18's mechanism** (`charts.ts:593-605` branches on the current street's aggression against the
  preflop arrival range) — confirmed in source. The magnitude claim should be dropped; the fix is
  worth doing on correctness grounds alone.
- **W20's mechanism** (zero rake references in the engine) — confirmed, and it does not depend on
  the currency question (M11).

**Suggested re-ranking:** W2 → W1/W3 (with bootstrap and enforcement) → the fold-everything
calibration run → W12 → re-derive §1.3–1.4 on the post-08-13 corpus → *then* choose strategy work.
W6 comes off the list until re-derived. W13 comes off the list entirely on current evidence. W8, W10
and W16 move behind W12.
