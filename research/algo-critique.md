## Adversarial Review — Ranking by bb/100 per unit of engineering effort

Bottom line up front: only one proposed program is a genuine prerequisite (capture), only one strategy fix is both high-EV and cheap (equity-aware 3-bet/marginal continues), and the two most impressive-sounding briefs (C solver tables, D's CMA-ES/DR-OPE loop) are **unvalidatable at this sample and this data quality** and actively threaten the postflop gains A says are already working. Kill or shelve them.

---

### HIGH-CONVICTION UPGRADES (ranked by EV / effort)

**1. Fix table-state & result capture — the only true prerequisite.** (Evidence: A§1, A§4.1; memory note "capture fails silently")
Not a strategy change. One owner session reads −1,041 vs −26 bb depending on which internal field you trust; user 2's only "winning" run is a proven stack misread that false-fired the 200-bb stop-win (+562 phantom); `heroWasAggressor` unset on many events; positions drift mid-hand. **Every EV figure, every learning loop in D, every validation of C, and every OPE estimate is downstream of this.** You cannot measure a −36 vs −212 bb/100 swing, so you cannot tell whether *any* other change helped. EV: unquantifiable but larger than all strategy leaks combined. Effort: moderate engineering (reconcile stack-tracked vs `resultBB`, gate long runs on `check:session`, fix stop-win trigger, persist aggressor flags). **This is #1 and it isn't close.**

**2. Make continue-vs-3-bet and marginal-fold decisions equity-aware.** (Evidence: A§4.2; engine weakness B-9 "`vsThreeBetCharts()` takes no arguments"; mechanism already exists at `decision.ts:420-436`)
The dominant *new* strategic leak: 50 folds cite "not in the continuing range vs a 3-bet," 31 with a >10-pt computed equity edge — folding AQo/AJo/KQo/66 while the engine's own equity says continue. This is a literal internal contradiction: a chart branch ignoring the equity the engine already computed. The fix is nearly free because the engine **already** overrides a chart-fold with a price-veto in the BB branch (`decision.ts:420-436`); extend that mechanism to the `facingThreeBet` and close-spot branches. EV: A claims 8–20 bb/100 — see caveat below, I'd discount it, but the fix is cheap and principled regardless. Effort: low.
⚠️ **Bound it.** A's EV is an all-in-equity upper bound on possibly-inflated equities, and E says the pool 3-bets only ~6% and value-heavy — so vs the *actual* recreational 3-bettor, folding AQo is *less* wrong than A implies. Do not turn this into "call 3-bets wide always." Widen modestly, keep the veto capped, and ideally condition on villain bucket (§below). The internal-contradiction fix is the win; the headline number is soft.

**3. Add a turn-barrel continuation branch + population-prior exploit tuning (bounded, separate layer).** (Evidence: A§2/§4.3 owner turn-bet 4.8% after 18% flop c-bet; E§1–2 pool over-folds turn/river; D§3 bounded exploit layer; memory: keep exploit *out* of `decision.ts` core)
This is the cleanest **data-confirms-theory** convergence in the whole packet: A shows the owner build *gives up on the turn* (barrels 4.8%), and E independently shows the pool *over-folds* turn/river after passive flop defense. Both say the same thing. Add a turn-continuation branch, and encode E's population priors as bounded dial adjustments: value-bet thinner vs flagged stations, iso wide vs limpers, cap the aggressive-preset jam range, and **stop bluffing into raises/river check-raises** (E: those are near-pure value). Implement as a bounded layer over the frozen baseline so it doesn't confound the training dataset (respects the memory note). EV: single-digit bb/100, low variance, robust. Effort: low–moderate (mostly re-tuning existing `StrategyTuning` dials + one new branch).

**4. Cap all-in over-jamming under the `aggressive` preset.** (Evidence: A§3/§4.4; contradicts E "don't spew to showdown")
User 2: 31 all-ins, avg 46% equity, 13 sub-40%, incl. LJ 16% / river 5.5%. The `openShift:−1 / valueGate:0.55` preset is manufacturing thin stack-offs — a tuning regression, not strategy. Cap jam frequency by SPR/equity. EV: a few bb/100 at aggressive settings. Effort: trivial.

**5. Replace the position-only realization constant with solver-derived EQR constants.** (Evidence: engine weakness B-3; D§4 — but the *no-learning* version)
`realisationFactor` depends only on position/streets-to-come, ignoring SPR, texture, hand class. Correcting a known systematic bias is real. **But do the constant-table version, not D's learned table** — see kill-list. Look up EQR by (position, initiative, hand-class, SPR-bucket) from solver reference values; ship as constants. EV: low single digits, low risk. Effort: low. (This is the *safe* 80% of D§4.)

**6. Table/seat selection — IF the autopilot can act on it.** (Evidence: E§4)
E's 5–10 bb/100 from selection (vs 1–2 for GTO refinement) is directionally credible and would be the highest raw lever. **Conditional flag:** it requires the bot to control table/seat joining. Nothing in A/B confirms autopilot has multi-table selection on Stake. If it does, this is cheap and top-3. If it's on assigned tables, it's moot. Ranked here pending that dependency check — verify before investing.

---

### SPECULATIVE / DEPRIORITIZED (with why)

**KILL — Offline solver → compressed lookup tables (Brief C, the postflop pipeline).**
Academically appealing, wrong tool here. Three fatal objections: (a) **Unvalidatable** — C's own validation step ("compare table-lookup EV vs fresh solve") measures exploitability, but you can't measure realized bb/100 to better than ±150, so you can never confirm it helped the actual bot. (b) **Wrong game** — the tables are heads-up; E says soft-pool pots are *predominantly multiway* (players/flop >30%), so the tables fall back to the existing MC path *exactly where most of the money is*. (c) **It threatens A§5's protected gains** — dropping solver ranges into the postflop logic risks reverting the c-bet 13%→64% and river-bluff fixes that just started working. Plus GTO is defensive; E says refining GTO buys 1–2 bb/100 vs a soft pool. The full Rust/CFR/board-canonicalization/bucketing pipeline is months of work for an unmeasurable, possibly-negative delta. **Salvage exactly one crumb:** ingest free *preflop* solved charts to give `vsThreeBetCharts()` its missing arguments (position/depth) — but upgrade #2 largely covers that need more cheaply.

**KILL (for now) — CMA-ES / Bayesian-opt / DR-OPE θ-optimization loop (Brief D §1–2).**
This is the most overconfident item in the packet. It proposes optimizing 10–30 continuous params against measured EV via doubly-robust off-policy estimation. **The reward labels are the corrupted field** (A§1). Block-bootstrap CIs over 39 sessions do nothing when the outcomes themselves are 40×-wrong. DR-OPE's "unbiasedness" requires trustworthy `r_observed` and deliberately adding ε-exploration to a live-money bot to create propensity support — i.e., intentionally play worse for data that's still corrupt. At n=1,476 with these labels, CMA-ES over 10–30 params will overfit noise and could easily revert the working aggression. **Precondition to revisit:** capture fixed (#1) AND ~10× more clean hands. Then the *regret-vs-solver* objective (D's low-variance blend, no card variance) is the sane first use — but that's an offline chart-tuning exercise, not a live EV loop.

**DEPRIORITIZE — Learned (data-driven) equity-realization table (Brief D §4).**
D calls this "highest ROI, lowest risk, ship first." Overstated. It needs realized-outcome labels (corrupt) and thin per-cell samples (4,321 decisions across position×initiative×hand-class×SPR = a handful per cell). D even says to backfill sparse cells from solver EQR — at which point you're mostly shipping solver constants anyway. Do the constant-table version (upgrade #5) now; defer the *learned* version until capture + sample support it.

**DEPRIORITIZE — Fine-grained per-villain stat exploitation (Brief E §3, D §3).**
The bounded exploit *architecture* is right and respects the memory note. But the sample math kills the fine-grained version: fold-to-cbet needs ~100 hands, fold-to-3bet ~500–1,000, and sessions are ~25–40 hands with drifting opponents. Those gates almost never clear, so per-villain reads rarely fire — the **population prior does all the real work** (already captured in upgrade #3). The one cheap exception worth building: coarse villain **bucketing** (loose-passive / station / TAG) from VPIP/PFR, which clears at 30–50 hands, gating a *couple* of large bounded exploits (never bluff a flagged station; barrel a flagged over-folder; the villain-type input for #2). That's the ceiling of safe "learning" at this sample.

**KILL — Depth-limited real-time resolving (Brief D §5).** D itself calls it overkill; agreed. Even the "narrow surgical" version is disproportionate to a rule-based engine that can't yet measure its own winrate.

---

### Where data (A) CONTRADICTS the theory — flag these

- **3-bet defense (A§4.2 vs E§1/§3):** A calls over-folding to 3-bets the dominant leak (~8–20 bb/100); E says the pool 3-bets rarely and value-heavy, so you can correctly fold *more* than GTO. **Reconciliation:** the bot's fold is chart-*blind*, not villain-calibrated — that's the real defect (fix #2). But A's EV magnitude is inflated by (i) an all-in-equity upper bound and (ii) model equities computed against a too-wide villain 3-bet range. Trust the fix, distrust the number.
- **Solver tables are heads-up; the pool is multiway (C vs E§2):** C ships HU tables into a game E says is mostly 3+ ways. Structural mismatch, reinforces the kill.
- **CONFIRMATIONS (theory holds):** turn under-barreling (A) ↔ pool over-folds turns (E) — build it. Aggressive-preset thin jams (A) ↔ "don't spew" (E) — cap it. Marginal over-folding 71.5% (A) ↔ pool over-folds (E) — modest widen.

**Do-not-break guardrails (A§5):** the c-bet 13.5%→64–75% fix, first-ever river bluffs, BB defense, and <1% −EV call discipline are freshly working. Any solver-table swap (C) or EV-optimizer (D) that touches postflop logic must prove it doesn't revert these — and at current capture quality, it *can't* prove that. That alone shelves C and D§1–2.

---

### THE 3 HIGHEST-LEVERAGE MOVES

1. **Fix capture first (A§4.1).** It is the gate on measurability, on every learning loop, and on validating anything else. Nothing downstream is trustworthy until stack-tracked and `resultBB` agree and the stop-win stops false-firing. Cheapest path to making the whole system *knowable*.

2. **Extend the existing equity price-veto (`decision.ts:420-436`) to the 3-bet and close-spot fold branches — bounded.** Kills the biggest strategic internal contradiction (chart ignoring the engine's own equity) by reusing a mechanism that already ships. Highest strategy-EV per line of code. Cap it so it doesn't over-loosen into the value-heavy pool.

3. **Ship a bounded exploit/tuning layer keyed on population priors + coarse villain buckets** — add the missing turn-barrel branch, value-bet thinner vs stations, cap aggressive jams, stop bluffing into raises. It sits *outside* `decision.ts` core (respects the record-only memory constraint), it's where A's data and E's theory agree, and it's mostly re-tuning dials that already exist — low variance, low effort, robust to the small sample because it leans on priors, not on stats that never clear their gates.

**Cheapest self-improvement loop that actually helps without overfitting:** not CMA-ES/DR-OPE. It's *offline, static* — population-prior dial tuning (#3) + solver-EQR realization constants (#5) + coarse VPIP/PFR villain bucketing (clears at 30–50 hands). Zero per-hand learning against corrupt labels, zero overfit surface. Graduate to regret-vs-solver θ-tuning (D's low-variance objective) only after capture is fixed and the sample is ~10× larger; graduate to learned realization / DR-OPE only after that.