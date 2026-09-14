# Adversarial review of the 2026-09-13 swarm — the data

Everything below was re-run. Scripts in `critique/` (`c1`–`c10`), nothing in the
repo was modified. Tags: CONFIRMED / OVERSTATED / REFUTED / UNVERIFIABLE.

---

## Ranked findings

### 1. REFUTED — the stake gradient is a build-version gradient

`critique/c6-stake.mjs`. The cohort's version mix is almost perfectly
anti-correlated with stake:

| stake | 1.6.0 | 1.7.0 | 1.8.0 |
|---|---|---|---|
| 0.01/0.02 | 15% | **84%** | 0% |
| 0.05/0.1 | 38% | 58% | 4% |
| 0.1/0.2 | **88%** | 11% | 1% |

Within version the gradient largely disappears:

| | 0.01/0.02 | 0.05/0.1 | 0.1/0.2 |
|---|---|---|---|
| 1.6.0 | −51.1 ±66.9 (832) | +42.3 ±35.6 (1,949) | +32.4 ±47.4 (1,585) |
| 1.7.0 | **−6.5 ±21.4** (4,567) | **−7.4 ±33.9** (2,952) | +12.2 ±175.5 (194) |

On 1.7.0 — 61% of the cohort — 2NL and 10NL are **indistinguishable and both
negative**. The entire measured gradient lives inside 1.6.0, which memory
already records as the good build (+19.2 bb/100) and which happens to be where
almost all the 20NL hands are.

Within-user, the gradient has no support at all:
- 2NL→10NL: **one** user qualifies (nonamesign2, Δ +25.4, CI ≈ ±109).
- 10NL→20NL: harrytides **+31.0**, whaenth **−99.9** — opposite signs, pooled Δ +3.1 ±132.
- 2NL→20NL: **no user has ≥150 hands at both stakes.** The headline 38 bb/100 swing has zero within-user evidence.

Composition of the +24.4 cell: 1,750/1,793 hands on **one site** (stake.us), 98%
**two** users, 88% **one build**. Drop harrytides and it falls to **+7.0 ±65.2**.
The dossier's "82% one user" is itself wrong — it is 49% one user, 98% two.

And "micro is never positive" is a point estimate whose CI has always spanned
zero: the largest single micro contributor, iyainaja44 (2,324 hands, 39% of the
cell), is **+5.9 ±25.3**. Every drop-one re-estimate (−8.1 to −27.9) has a CI
crossing zero.

Play-money contamination cannot be ruled out anywhere: there is no currency
field, and `settings.tableUrl` is a user setting, so the "site" split in §2 of
`econ-stakes-by-site.mjs` is a *user* split wearing a site label. Note 2,324
hands carry site `?`.

**Consequence: recommendation 1, the swarm's only "replicated" lever and the one
claimed to be worth +25 to +35 bb/100, is not replicated.** It is one build
tested at one stake by two users on one site.

### 2. REFUTED — the simulator cannot be evidence for iso price-elasticity

`critique/c9-simelastic.mjs`, 700 deals at 0.05/0.1, hero forced to iso at three
sizes against identical villains and seeds:

| hero iso | mean size | limper responses | limper **fold** |
|---|---|---|---|
| shipped | 3.80 bb | 52 | **21%** |
| isoBig 5.5+1 | 6.68 bb | 52 | **21%** |
| iso 8+1 | 9.18 bb | 52 | **21%** |

Identical, because `shared/sim/villain.ts` hardcodes it: a limper facing the
isolation raise returns `rng() < 0.85 ? CALL : FOLD` — **no size term at all**.
Every other seat uses `sizeFactor = (3/openTo)^0.3`, an assumed power law (3.5bb
→ 0.955, 6.5bb → 0.833, a 13% relative change against the claimed 19%→69%).

So the simulated **+8.9 ±9.0 contains none of the mechanism the recommendation
invokes**, and is not an independent confirmation of the arithmetic bound — it
is measuring pot-building with a stronger range against an inelastic pool. The
two estimates do not corroborate each other; they answer different questions.

### 3. OVERSTATED — the measured iso gradient survives confounds, but the operative cell is n=25

`critique/c4-iso.mjs`, `c5-isofine.mjs`. Credit where due: I attacked this hard
and the gradient held. Dropping intervening re-raises, dropping near-shoves
(26% of the >5.5bb bucket **are** ≥85%-of-stack jams), and requiring the limper
to have ≥30bb all leave it intact (7% / 37% / 63%), and it reproduces *within*
limper count (nLimp=1: 23% / 47% / 77%). The number of limpers is a real
confound (mean raise size 7.9bb at 1 limper vs 20.8bb at 4) but stratifying does
not remove the effect.

What does not survive is the **magnitude at the size actually proposed**. Fine
bins, clean subset, Wilson CI95:

| iso size | n | fold |
|---|---|---|
| 0–3.0 | 172 | 7% [4, 12] |
| 3.75–4.5 | 112 | 34% [26, 43] |
| 4.5–5.5 | 133 | 41% [33, 50] |
| 5.5–7 | 96 | 53% [43, 63] |
| 7–10 | 56 | 63% [49, 74] |
| **10+** | 45 | **80% [66, 89]** |

The 69% headline is carried by 10bb+ raises. The proposal is 5.5+1/limper = 6.5bb
over one limper; the like-for-like comparison is **19% [12,28] at 3.0–4.0bb vs
56% [37,73] at 5.5–7.5bb, n=95 vs n=25.**

Re-deriving the dossier's own arithmetic bound with those numbers: fold-branch
delta = (0.56 − 0.19) × 2.5bb = 0.925bb, × 8.7% of hands = **+8.0 bb/100**, and
propagating the CIs gives **[+2.0, +13.3] bb/100** — before subtracting the cost
of the extra 3bb risked on the 44% of the time it is called, which the "bound"
never does. The dossier's +10.9 upper is not reachable at 6.5bb.

**The strength-confound check is not a check.** `size-confound.mjs` measures the
*shown postflop holding of postflop bettors* at **n = 2 to 20 per cell**, and
never looks at a preflop iso raise. Its own output is non-monotone (flop: 15%
weak at <0.4 pot, 80% weak at 0.7–1.05 pot). "The strength confound was checked
and does not appear in the data" is unsupported by the artefact cited.

### 4. REFUTED — `rakeBB` is not missing at random, and the ≤12–14% filter censors asymmetrically

`critique/c1`, `c3`, `c10`. Two independent breaks.

**(a) The filter.** `econ-rake-v4/v5` keep only hands where
`rake / reconstructedPot ≤ 0.12–0.14`. That drops **408 of 1,934 ts-hh hands
(21%)**, and the dropped hands have **mean rake 7.18 bb against 1.38 bb kept** —
5.2× — with reconstructed pots of 9.4bb against a recorded `potBB` of 36.7bb.
Unfiltered, the same script gives **36.1 bb/100/seat instead of 19.1**. The
filter selects on the ratio, so hands where the estimator errs *high* are removed
and hands where it errs *low* are kept — a one-sided censor on exactly the
quantity being estimated. The dossier labels 36.1 an "upper bound including bad
reconstructions"; it is equally an argument that the surviving 7.0% is a lower
bound.

**(b) MAR is false.** 33% of hands have `rakeBB == null`, and the nulls are
systematically the **big pots**:

| | flop-only mean potBB (null) | (observed) | p90 null | p90 obs |
|---|---|---|---|---|
| 1.7data replay | **58.6** | 41.0 | 143 | 104 |
| AnteUp 1.8.0 | **56.5** | 36.3 | 153 | 81 |

Nulls are also 13.5% no-flop vs 22.5% among observed — they concentrate in
raked hands — and have higher showdown rates. Pot-band imputation raises the
table rake from 189 to **313 bb/100** (replay) and 103 to **168** (AnteUp).
"Missing-at-random with respect to pot size" is **flatly refuted**.

**(c) The estimator produces impossible values.** 8 of 435 preflop-ending hands
carry non-zero `rakeBB`, including **42bb, 56bb and 15.9bb of "rake"** on hands
that never saw a flop (`c10`). The estimator is broken on a few percent of
hands; the 14% filter hides the worst of it but cannot be assumed to catch it
all. "No-flop-no-drop confirmed 426/427" should read 427/435.

**What survives:** the ~7% rate *conditional on a good reconstruction* is
consistent across two sources and six pot bands — CONFIRMED as a rate. The
**bb/100 burden is UNVERIFIABLE to better than roughly a factor of 1.6**, and
every number downstream of it (the cap projection table, the "5 bb/100 of the
micro gradient", "rake is the entire deficit") inherits that.

### 5. OVERSTATED — 13.8 bb/100 hero-attributable is the wrong arithmetic, and it is not a cross-check

Rake is deducted from the **winner's award**; losers lose their contributions
either way. So hero's rake cost is rake in pots hero *won*, not the table's rake
divided by seats. Computed directly (`c2`):

| stake | rake in pots hero won | hero contribution-share | table/seats |
|---|---|---|---|
| 0.01/0.02 | **18.2** | 15.2 | 25.8 |
| 0.05/0.1 | **9.4** | 15.4 | 14.0 |

(bb/100, denominator = all hero hands, nulls zero-imputed → lower bounds.)

The dossier's 13.8 is 9.4 × (388/265) — it divides by the **rake-observed** hands
only. That is the right correction *if* the nulls are MAR, and finding 4(b) says
they are not, so the honest figure is a wide range (roughly 18–30 at 2NL, 9–15
at 10NL). Crucially, "13.8 matching the fair per-seat share 14.1 is a useful
cross-check" is circular: they are the same quantity computed two ways that
happen to differ by the null-rate, not two independent estimates.

The add-back operation itself is defensible **as a description** (hero's edge
against the players = measured net + rake hero's own pots paid). It is not
defensible as a lever, which the synthesis does concede. But "gross of rake
+15 to +26" was derived from the per-seat share, which is the wrong number, and
its inputs come from a 2NL/1.7.0-dominated hand set while the +1.1 net comes
from a different stake and build mix.

### 6. REFUTED (as stated) — "calldowns are refuted" is zero power, not a null result

`critique/c7-calldowngate.mjs`, 800 deals at 0.05/0.1, instrumenting the exact
gate in `sim-matrix*.mjs`:

```
postflop decisions 398 | facing a bet 135 | hero CALLs 36
  ... of which bet ≥55% pot:            0
  ... of which pass weakCatcher():      0
  ... reaching the equity+pad test:     0
```

The variants flipped zero decisions because **the addressable set is empty by
construction**: the shipped bot makes ~36 postflop calls per 800 deals and not
one is a weak-bluff-catcher call facing a ≥55%-pot bet. The experiment tested
nothing. Worse, the simulated pool is the thing generating the bets, and its
sizing is `pot × (0.45 + rng()×0.3)` — it can barely *produce* the spot.

The field-data half is also mis-stated: the 1-street calldown bucket is
**−137 ±435 bb/100** on n=146. That is "the data cannot resolve it", not "no
longer a leak". The prior finding (memory: *check-call calldown is the real
leak*, 60% of the loss, replicated across users) is not overturned by a CI three
times wider than the effect.

### 7. OVERSTATED — sd 8.51 is real but the wrong constant for this plan

`critique/c8-sd.mjs`. 8.51 reproduces on n=14,481. Bootstrap CI95 on sd is
**[7.80, 9.22]**, so "±25 bb/100 = 4,440 hands" is really **3,740–5,230**.

The quarantine is defensible: excluded hands carry **5.7× the rate of
|result| ≥ 60bb** (2.38% vs 0.42%), the signature of the known stack-read-zero
corruption, and CrapsCruz713 (1.4.1) sits at sd 44.7. But it is not clean —
harrytides runs sd 18.70 on unversioned hands and 9.43 on modern ones, and I
cannot separate corruption from genuinely different play. Call the exclusion
directionally right, magnitude UNVERIFIABLE.

The plan-breaking part: **sd rises with stake** — 7.83 at 2NL, 8.72 at 10NL,
**10.01 [7.5, 12.1] at 20NL**. Recommendation 1 moves the fleet to 20NL;
recommendation 8 then needs ~6,160 hands per arm, up to ~8,900 at the CI top,
not 4,440. The two recommendations are internally inconsistent.

### 8. CONFIRMED — the reads null-treatment

Code-level, no statistics needed. `electron/system/autopilot.ts:2794` and
`engine.ts:575`: `observedOf` returns `{ hands, vpip, pfr }` only. The
`charts.ts:677` guard requires `observed.threeBet != null && > 0`, so it is
**dead code**. Both call sites pass `observedOf(focus.name)` — one villain's
read, applied table-wide. Recommendation 6's premise holds.

### 9. Numbers quoted without a CI (all of them should carry one)

"7.0% rake"; "19.1 / 14.1 / 13.8 bb/100"; "72% flop"; "26.6 of 34.5 bb/100
reproduced by the sim"; "+3.5 to +10.9 arithmetic bound" (a range, not a CI);
"19% / 43% / 69% fold"; "8.7% of all hands"; "12.5% vs 14.9% pot-win share";
"+25 to +35 for stake selection"; "+6 to +20 for strategy". Also: the headline
**+1.1 ±15.2** is a 45% subset of the 27,146-hand corpus; the excluded 55% runs
**−57.9 bb/100**. The claim "the bot plays winning poker" rests entirely on that
selection, which is defensible but must be stated as such.

---

## What the plan should do

**Survives unchanged**
- **#6 reads / downside removal.** Code-verified; the work is bug removal, not an edge claim.
- **#7 currency and site recording.** Strengthened — finding 1 shows the site split is currently a user split, and the play-money hole is real.
- **#3 rake in the EV maths.** Unaffected: it needs the *rate* (7%, confirmed), not the burden.

**Needs its claim weakened**
- **#1 stake steering.** Drop "the only replicated lever" and the +25 to +35. It is one build, one site, two users, and it vanishes on 1.7.0. Keep the *warning*; do not make it a Start gate on this evidence. The bankroll argument (a bb is worth 10× more at 20NL) stands on its own and needs no gradient.
- **#2 iso sizing.** Keep — the measured gradient survived every confound I could construct — but restate as **+2 to +13 bb/100, upper-bounded, from n=25 in the treatment cell**, delete "the simulated +8.9 confirms it" and delete "the strength confound was checked". Ship it as an A/B arm, which is what `tuning.isoBase` already allows, not as a known win.
- **#8 measurement.** sd 8.5 [7.8, 9.2], and 10.0 if the fleet moves to 20NL. Recompute per round as the dossier itself says.
- **Economics headline.** "Rake is the entire deficit" → "hero pays somewhere between 9 and 30 bb/100 of rake depending on stake, and the estimate cannot currently be tightened." Fixing `rakeBB` reliability is a prerequisite for any rake-based reasoning, and belongs in #7.

**Should be dropped**
- **"Further calldown tightening — refuted."** The sim test had zero power and the field CI is ±435. Move it back to *unresolved*; the prior leak finding is not overturned.
- **The "gross of rake +15 to +26 bb/100" framing** as the swarm's verdict. It is built on the wrong rake quantity, a censored estimator, and a non-MAR missingness assumption, and it licenses no action.
