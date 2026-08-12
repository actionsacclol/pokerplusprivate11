Verified the load-bearing references. All check out: the BB price-veto at `decision.ts:420-436`, `realisationFactor` at `:463`, the `facingThreeBet` branch with the exact "not in the continuing range against a 3-bet" reason at `:296-313`, `vsThreeBetCharts()` taking no args at `charts.ts:250`, `StrategyTuning` at `decision.ts:164`, and the replay harness at `scripts/replay-sessions.mjs` (which explicitly states it can report *decision divergence* but not EV). Here is the roadmap.

---

# Krypt Poker+ — Definitive Engineering Roadmap to a Self-Improving NLHE Engine

*Verified against `shared/poker/` and `electron/system/` on 2026-08-12. Line/function references confirmed by Read. Ranking follows the adversarial critique, not the raw brief enthusiasm.*

---

## 1. TL;DR

**Target architecture (3 sentences).** Keep the current deterministic, interpretable rule-engine core (`decide()` in `decision.ts`) as the frozen baseline, and back it with three bolt-on layers: an **offline solver-table lookup** for the spots it reaches (heads-up SRP/3-bet postflop + exact preflop charts), the **existing Monte-Carlo path as the off-tree fallback** (multiway, off-tree sizes, deep/short stacks), and a **bounded, sample-gated exploit layer that sits outside `decision.ts`** and nudges frozen dials toward population priors. The **learning loop is offline and static**: logged hands (now pooled across users via export) feed a replay-and-tune harness that adjusts a handful of continuous parameters and fills solver-derived realization constants — never a live per-hand EV optimizer against corrupt reward labels.

**Honest ceiling.** Against the soft/recreational Stake pool this can realistically reach a **positive win-rate driven by max-exploit value extraction and (if the autopilot can act on it) table/seat selection**, not by GTO perfection. The strategy edge from all the postflop refinement below is on the order of **single-digit bb/100**; the dominant levers are (a) fixing capture so anything is *measurable* at all, (b) killing the two internal contradictions (chart-blind 3-bet folds, aggressive-preset thin jams), and (c) selection. **What it cannot do:** prove its own win-rate to better than roughly ±150 bb/100 at current sample, beat rake on reg-heavy tables, or justify a runtime CFR engine.

---

## 2. Target Architecture — how one decision flows

```
                        Spot built in buildSpot()
             autopilot.ts:1805 (bot)  |  engine.ts:595 (assistant)
                                  │
                                  ▼
                    ┌──────────────────────────┐
                    │  decide(spot)  decision.ts:223  │   ◄── FROZEN CORE (θ = StrategyTuning)
                    └──────────────────────────┘
                                  │
              preflop ───────────┴─────────── postflop
                    │                              │
      ┌─────────────▼──────────┐     ┌─────────────▼───────────────┐
      │ [T2] PREFLOP SOLVER     │     │ [T2] POSTFLOP SOLVER TABLE   │
      │ TABLE lookup            │     │ lookup: canonical board →    │
      │ (169 × seat × hist ×    │     │ hand-bucket × snapped size   │
      │ stack) → mixed freqs    │     │ → mixed freqs                │
      │ populates chartWeight   │     │ populates chartWeight +      │
      │                         │     │ villainExpansions            │
      └───────────┬─────────────┘     └───────────┬──────────────────┘
                  │ on-tree                        │ on-tree
                  │                     off-tree ◄──┤ (multiway / off-size /
                  │                                 │  unsolved node / deep)
                  ▼                                 ▼
           chart lookup                    ┌────────────────────────┐
           (charts.ts)                     │ MONTE-CARLO FALLBACK    │
                  │                        │ estimateVillainRange    │  charts.ts:431
                  │                        │  → bettingRange         │  response.ts:123
                  │                        │  → handEquity (MC)      │  equity.ts:83
                  │                        │  → realiseEquity ×      │  odds.ts:132
                  │                        │    realisationFactor    │  decision.ts:463  ◄── [T1/T2] EQR table
                  │                        │  → evCall/evBet gates   │  odds.ts:57
                  │                        └───────────┬─────────────┘
                  └──────────────┬─────────────────────┘
                                 ▼
                    Decision { action, sizeBB, chartWeight, alternatives, ev }
                                 │
              ┌──────────────────▼───────────────────┐
              │ [T1/T3] EXPLOIT LAYER (NEW, outside   │   keyed on ObservedVillain (charts.ts:305)
              │ decision.ts) — bounded dial deltas +  │   + population priors; empirical-Bayes
              │ turn-barrel branch + jam cap.         │   shrink-to-prior; confidence multiplier c
              │ Mutates θ / chartWeight within caps.  │   NEVER wired into core EV path (memory note)
              └──────────────────┬───────────────────┘
                                 ▼
              ┌──────────────────────────────────────┐
              │ HUMANIZATION  humanize.ts             │
              │ pickMixed (:647) samples alternatives │  frequency = 1 − chartWeight
              │ thinkTime (:400), jitterSizeBB (:480) │  never invents actions
              └──────────────────────────────────────┘
                                 ▼
                       describeSizing → client  sizing.ts:125
```

**Named interfaces each layer plugs into (all already exist):**

- **`chartWeight`** (`Decision.chartWeight`, `decision.ts:136`) — emitted as a *frequency*, consumed by `mixFrequency` (`humanize.ts:641`). A solver's mixed strategy populates this directly; the mixing machinery downstream is unchanged.
- **`estimateVillainRange`** (`charts.ts:431`) / **`bettingRange`** (`response.ts:123`) / **`EquityOptions.villainExpansions`** (`equity.ts:48`) — the MC fallback's range inputs. A solver-produced concrete-combo range that can't be written as `"77+, ATs+"` notation drops straight into `villainExpansions`.
- **`realisationFactor` / `calledRealisationFactor`** (`decision.ts:463`, `:482`) — isolated pure functions, position-only today. The EQR table replaces their bodies with a `(position, initiative, hand-class, SPR-bucket)` lookup.
- **`ObservedVillain` / `VillainRangeInput.observed`** (`charts.ts:305`) — per-opponent read injection, currently folded to a single *width* number. The exploit layer reads these but writes its deltas outside the core.
- **`StrategyTuning`** (`decision.ts:164`: `openShift`, `valueGate`, `betMargin`, `villainTightness`) — the four live dials the tuning loop and exploit layer move, threaded from profiles.

---

## 3. Tier 1 — biggest EV/effort, buildable now

> Guardrails first (A§5): do **not** regress the c-bet 13.5%→64–75% fix, the first-ever river bluffs, BB defense, or the <1% −EV call discipline. Every Tier-1 change below is additive or a bounded extension; none touches the postflop value/bluff construction that just started working.

### T1.1 — Fix table-state & result capture *(the only true prerequisite; not a strategy change)*

- **What:** Reconcile the two disagreeing accounting paths (`sum(resultBB)` vs stack-tracked `netBB`, which differ up to 40× — one owner session reads −1,041 vs −26 bb). Fix the stop-win false-fire (user 2's +562 "heater" is a proven stack misread that triggered the 200-bb stop). Persist `heroWasAggressor` on every hand event (currently unset on many). Stop mid-hand position drift.
- **Why (A§1, A§4.1; memory "capture fails silently"):** Every EV number, every validation gate, and every learning loop below is downstream of this. You cannot measure a −36 vs −212 bb/100 swing, so you cannot tell whether *anything* helped. EV: unquantifiable but larger than all strategy leaks combined.
- **Files/functions:** spot + result capture in `electron/system/autopilot.ts` (initiative/aggressor module state `:103-122`, reset `:380`, writes `:1427-1434`; stack/pot reads feeding `resultBB`); stop-win trigger logic; `scripts/inspect-session.mjs` (the `check:session` gate). Note the assistant path `engine.ts:595` omits `heroWasAggressor`/`heroBetPriorStreet` entirely — the two entry points play different strategies; unify or document.
- **Validate from `session.jsonl`:** after the fix, `sum(resultBB)` and stack-tracked `netBB` must agree within a few bb per session on ≥95% of sessions; no session shows a >100-bb divergence; no stop-win fires without a corroborating stack delta. Gate: `npm run check:session` clean before any long run.

### T1.2 — Make continue-vs-3-bet and marginal folds equity-aware *(highest strategy-EV per line)*

- **What:** Extend the **existing BB price-veto** (`decision.ts:420-436`) — which already overrides a chart-fold when discounted equity clears the price — to the `facingThreeBet` branch (`:296-313`) and the close-spot fold branches. Reuse the exact mechanism: `eq.equity * realizationDiscount >= required + margin`.
- **Why (A§4.2; engine weakness B-9 `vsThreeBetCharts()` takes no arguments):** 50 folds cite *"not in the continuing range against a 3-bet"* (the literal string at `decision.ts:312`); 31 have a >10-pt computed equity edge — folding AQo (model eq 62% vs 21% req), AJo, KQo, 66. A chart branch ignoring the equity the engine already computed is an internal contradiction. The fix is nearly free because the veto mechanism already ships.
- **⚠️ Bound it:** A's 8–20 bb/100 is an all-in-equity upper bound against a too-wide villain 3-bet range; E says the pool 3-bets only ~6% and value-heavy, so folding AQo is *less* wrong than A implies. **Cap the veto** (small margin, e.g. `required + 0.03`, realization discount ≥0.8), condition on villain bucket when available (T3), and do **not** turn it into "call 3-bets wide always." The internal-contradiction fix is the win; the headline number is soft.
- **Files/functions:** `decidePreflop` `facingThreeBet` branch (`decision.ts:296-313`); factor the `:420-436` veto into a reusable helper `priceVeto(eq, required, realization, cap)`. Give `vsThreeBetCharts()` its missing `(position, depth)` args (`charts.ts:250`) if free preflop solved charts are ingested (T2.1).
- **Validate:** replay via `scripts/replay-sessions.mjs` — count how many of the 50 flagged 3-bet folds flip to call and confirm they are exactly the >10-pt-edge hands (the harness *can* report this decision divergence; it cannot report EV — see §6). No hand with a negative edge should flip.

### T1.3 — Add a turn-barrel continuation branch *(data-confirms-theory convergence)*

- **What:** Add a turn-continuation branch so the engine doesn't abandon pots it c-bet. Owner NEW flops 18.3% bets but turn-bets only **4.8%**.
- **Why (A§2/§4.3 + E§1–2):** The cleanest convergence in the packet — A shows the owner build gives up on the turn, E independently shows the pool over-folds turn/river after passive flop defense. Both say barrel more.
- **Files/functions:** `decidePostflop` checked-to-hero path (`decision.ts:728`+) and the `candidateFractions`/`plan()` machinery (`:619`, `:887`); add a "had-initiative-on-prior-street" continuation that fires a delayed/second barrel when `heroBetPriorStreet` is set and equity+fold-equity justify it. Respect the multiway-air guard (`:806`) and donk-air guard (`:792`).
- **Validate:** turn-bet frequency after a flop c-bet rises from 4.8% toward the users' 16–23% in replay; the multiway-air and −EV-call guards still hold (no new −EV calls appear in the `<−3 pt` bucket).

### T1.4 — Cap all-in over-jamming under the `aggressive` preset

- **What:** Gate jam frequency by SPR/equity so the `openShift:−1 / valueGate:0.55` preset stops manufacturing thin stack-offs (user 2: 31 all-ins, avg 46% eq, 13 sub-40%, incl. LJ 16% / river 5.5%).
- **Why (A§3/§4.4; E "don't spew to showdown"):** A tuning regression, not strategy. Trivial to cap.
- **Files/functions:** the semi-bluff all-in gate already has a fold-equity floor (`decision.ts:663-668`); add an equity/SPR floor to the value-jam and re-jam paths (`decidePreflop` `reJamDepth` `:281-295`; postflop raise sizing `:650-651`). Simplest: refuse all-in when `eq < 0.40 && spr < X` unless strong-draw semi-bluff with the existing fold-equity floor met.
- **Validate:** sub-40%-equity all-ins drop toward zero in replay under the aggressive profile; disciplined owner-build jam count is unchanged.

### T1.5 — The cheapest self-improvement loop: offline static dial-tuning

- **What:** Use `scripts/replay-sessions.mjs` (already compares Tight/Balanced/Aggressive/edge profiles at a fixed seed) as the tuning harness, but replace "eyeball the divergence" with a **regret-vs-solver objective** on the four `StrategyTuning` dials, plus an L2-to-baseline prior. **Not** CMA-ES against measured EV (see §5/kill-list) — the reward labels are the corrupt field.
- **Why:** Zero per-hand learning against corrupt labels, zero overfit surface. The harness itself states it *cannot* say a different action won more money (`replay-sessions.mjs:16-21`) — so the objective must be solver-divergence (no card variance), not realized EV.
- **Files/functions:** extend `scripts/replay-sessions.mjs`; objective `L(θ) = Σ divergence(decide(spot, θ), solverAction(spot))` over spots the solver table (T2) covers, `+ λ·‖θ − θ_baseline‖²`. Grid/coordinate search over 4 dials is sufficient at this dimensionality — no need for CMA-ES yet.
- **Validate:** ship a θ only if it reduces solver-divergence on a **held-out session split** (split by session/time, not by hand) without increasing the −EV-call rate. See §6 gate.

### T1.6 — Table/seat selection *(conditional — highest raw lever IF actionable)*

- **What:** If the autopilot controls table/seat joining, gate entry on **players-to-flop >30%** and **≥2 flagged fish** (VPIP>40 / VPIP-PFR gap>8), and prefer seats with the fish to hero's right.
- **Why (E§4):** 5–10 bb/100 from selection vs 1–2 for GTO refinement; on soft tables strategy edge is 15–20 bb/100 pre-rake vs 2–4 on reg tables, and rake is 8–15 bb/100 — selection decides whether the same strategy is a winner or loser.
- **Dependency check FIRST:** nothing in the engine index confirms the Stake autopilot has multi-table selection. Verify in `electron/system/autopilot.ts` whether table/seat joining is programmable. If assigned-table only, this is moot; if controllable, it is top-3.

---

## 4. Tier 2 — offline solver-table pipeline + learned realization + live bounded stats

### T2.1 — Offline solver → compressed lookup tables

> The critique **kills the full postflop pipeline** as unvalidatable at this sample, wrong-game (HU tables into a mostly-multiway pool), and a threat to the protected postflop gains. **Salvage the two cheap crumbs; shelve the postflop solve until capture is fixed and the pool is confirmed heads-up-heavy in the spots that matter.**

**Ship now (cheap, safe):**
- **Preflop charts.** Ingest free solved preflop charts (or generate with `krukah/robopoker` MCCFR) into `{stackBucket → seat → history → 169 × [raise,call,fold]}` (tens of KB JSON, loads at boot). Your engine already consumes mixed chart frequencies via `chartWeight`, so this is a straight JSON load that also supplies `vsThreeBetCharts()` its missing `(position, depth)` arguments (T1.2). This is the single crumb worth taking from Brief C.

**Build later, gated (do NOT ship until capture fixed + pool confirmed):**
- **Postflop tables** via `b-inary/postflop-solver` (Rust, MIT) in an offline batch (arch A: native Rust bin), 8–12 node configs × a **184-flop probability-weighted subset**, solved to river with a geometric bet menu (`33%,66%,e,a`). Aggregate `game.strategy()` 1326 combos → ~12 made-hand×draw buckets, quantize to `uint8`, ship single-digit-MB `postflop.bin` in the asar.
- **Runtime lookup (TS):** board→canonical (precomputed `1755→subsetIndex` map) → hand-bucket → snap live bet to nearest tree size → index table → mixed freqs into `chartWeight` and concrete ranges into `EquityOptions.villainExpansions`.
- **Why gated:** (a) unvalidatable — you can't measure realized bb/100 to ±150, so "table helped" is unprovable; (b) HU tables fall back to MC *exactly where most money is* (multiway, players/flop >30%); (c) risks reverting the c-bet/river-bluff fixes. Only build after T1.1 makes it measurable and after confirming the fraction of decisions that are genuinely heads-up on-tree.

### T2.2 — Runtime lookup + fallback contract

- **On-tree** (preflop always; postflop only if built): O(1) table index, µs.
- **Fallback to the existing MC path** whenever: multiway (>2 to flop), stack/pot outside solved buckets, bet size beyond tree-rung tolerance, unsolved node type, or board-feature distance above threshold. The MC path (`estimateVillainRange` → `bettingRange` → `handEquity`) stays exactly as-is — it is the safety net where tables don't reach.
- **Instrument fallback rate** in `session.jsonl`; a high rate means "add node configs," and also tells you honestly how little of the pool the HU tables actually cover.

### T2.3 — Learned equity realization *(ship the constant-table version; defer the learned one)*

- **What:** Replace the position-only `realisationFactor` (`decision.ts:463-468`) and `calledRealisationFactor` (`:482`) with a **solver-derived constant lookup** by `(position, initiative, hand-class, SPR-bucket)`. Correct a known systematic bias: IP realizes >100%, OOP <100%, effect grows with SPR, draws realize differently from weak pairs — the current formula treats a gutshot and a weak pair identically.
- **Why constants, not learned (critique on D§4):** the learned version needs realized-outcome labels (corrupt until T1.1) and has thin per-cell samples (4,321 decisions across position×initiative×hand-class×SPR = a handful per cell); D itself says to backfill sparse cells from solver EQR, at which point you're mostly shipping solver constants anyway.
- **Files/functions:** swap the bodies of `realisationFactor`/`calledRealisationFactor` for a static table keyed as above; SPR buckets `<1,1–2,2–4,4–7,7–13,>13`; hand-class from `analyseStrength` categories. Anchor values to GTO Wizard EQR references.
- **Validate:** replay — realized-vs-raw equity ratio per cell should move toward solver EQR; no regression in the bet/check margin logic (`decision.ts:767-770`). Defer the *learned* table until capture is fixed and sample is ~10× larger.

### T2.4 — Safe path: switch opponent stats from record-only to live bounded exploitation

> Respects the memory note ("opponent stats are record-only; don't wire into `decision.ts`"). The exploit layer lives **outside** the core EV path so it never confounds the training dataset.

- **What:** A separate bounded module that reads `ObservedVillain` (`charts.ts:305`), maintains **Beta/Dirichlet posteriors over population priors** per stat, and applies **bounded, confidence-scaled deltas** to `StrategyTuning` dials and `chartWeight` — never mutating the frozen core logic.
- **Empirical-Bayes shrink-to-prior:** `p̂ = (observed + k·p₀)/(opportunities + k)` with confidence multiplier `c = opportunities/(opportunities+k)`; scale every deviation by `c`, cap it (`δ_max`), and require `c ≥ 0.5` before any *categorical* flip (bluff→value, call→fold). Safe-exploitation guarantee: bounded deviation stays within ε of baseline value.
- **What clears the gates (E§3 sample math):** only **coarse villain bucketing** (loose-passive / station / TAG from VPIP/PFR, reliable at 30–50 hands). Fine-grained fold-to-cbet (~100 hands), fold-to-3bet (~500–1,000 hands) almost never clear against ~25–40-hand drifting-opponent sessions — so the **population prior does the real work** and per-villain reads only refine the bucket.
- **Files/functions:** new `shared/poker/exploit.ts` (or `electron/system/`), consuming `Decision` + `ObservedVillain`, emitting bounded θ/chartWeight deltas before humanization. Do not touch `decidePostflop`/`decidePreflop`.
- **Validate:** every fired deviation logs a human-readable reason ("villain bucket=station, c=0.6 → value-gate −δ, bluff freq→0"); confirm no deviation fires below its sample gate; confirm the training dataset (core decisions) is unchanged with the layer off.

---

## 5. Tier 3 — CFR blueprint / depth-limited search

**Verdict: overkill. State it plainly and do not build it.**

- **Full CFR blueprint — KILL.** Months of abstraction + MCCFR trainer + days of compute to produce a *black-box, defensive* strategy that fights the interpretable, exploit-first design. Your edge is a weak non-equilibrium pool; a Nash-ish blueprint is the wrong objective, and you already have GTO Wizard exports as a *reference* to anchor θ (T1.5, T2.3) without training your own.
- **Depth-limited real-time resolving — KILL.** Brief D itself calls it overkill; even the "narrow surgical" version is disproportionate to a rule-based engine that cannot yet measure its own win-rate (T1.1).
- **The one legitimate use of CFR here is offline and passive:** a solver as a **reference oracle** for the regret-vs-solver tuning objective (T1.5) and EQR anchors (T2.3). That is already captured in Tier 1/2. No runtime CFR, ever, at this stage.

Revisit only if, post-capture-fix, you have ~10× clean hands **and** the fallback-rate instrumentation (T2.2) shows a large, measurable, genuinely heads-up deep-SPR turn/river population where the rule gate is provably lossy — then a *single* safe-resolving subgame (no-worse-than-baseline guarantee) for that narrow node set, nothing more.

---

## 6. The self-improvement flywheel

```
   POOLED LOGS (owner + users via export)                 [gate: capture fixed, T1.1]
   session.jsonl  → AppData/Roaming/Krypt Poker+/sessions
                       │
                       ▼  npm run check:session  (must be clean — capture fails silently)
              ┌─────────────────────────┐
              │ VALIDATION GATE          │  ≥ N clean hands (see below) AND
              │                          │  block-bootstrap CI over SESSIONS clears zero
              └───────────┬─────────────┘
                          │ pass
                          ▼
       ┌──────────────────────────────────────────────┐
       │ OFFLINE REPLAY  scripts/replay-sessions.mjs    │
       │ objective = regret-vs-solver (NO card variance)│  ◄── NOT measured-EV (labels corrupt)
       │ over 4 StrategyTuning dials + L2-to-baseline    │
       │ + solver-EQR realization constants (T2.3)       │
       │ + coarse VPIP/PFR villain buckets (T2.4)        │
       └───────────┬─────────────────────────────────────┘
                   │ candidate θ  (+ exploit dials)
                   ▼
       ┌──────────────────────────────────┐
       │ HELD-OUT SPLIT (by session/time,  │  overfitting guard: never split by hand
       │ not by hand). Ship θ ONLY if it   │  (within-session correlation)
       │ beats baseline by > 1 SE AND does │
       │ not raise the −EV-call rate.      │
       └───────────┬───────────────────────┘
                   │ accept
                   ▼
       FROZEN BASELINE updated → new logs → repeat (slowly, as clean sample grows)
```

**How pooled logs become better strategy over time:**
1. **Capture must be trustworthy first (T1.1).** Until `check:session` is clean and the two accounting paths agree, every downstream number is poison. This is the flywheel's ignition, not an optional step.
2. **The replay harness is the engine.** `scripts/replay-sessions.mjs` re-runs every logged spot (hole cards, board, position, pot, price, initiative) through a candidate θ at a fixed seed. It can honestly report *which decisions move and by how much* — it explicitly **cannot** report that a different action won more money (`:16-21`). So the flywheel optimizes **solver-divergence**, which has no card variance, not realized EV.
3. **Static tuning, not live learning.** Population-prior dial tuning + solver-EQR realization constants + coarse VPIP/PFR bucketing. Zero per-hand learning against corrupt labels, zero overfit surface.

**Overfitting guards (non-negotiable):**
- **Split by session/time, never by hand** (respects within-session correlation).
- **L2-to-baseline prior** on θ: a dial moves off its solver-justified value only when a lot of hands demand it.
- **Solver-divergence objective** as the low-variance regularizer (removes card variance entirely).
- **Confidence-gated acceptance:** ship a θ only if the validation improvement exceeds one standard error (block-bootstrap the *sessions* for the CI).
- **Categorical exploit flips require `c ≥ 0.5`** and cap every deviation at `δ_max` (T2.4).

**Validation gate — concrete thresholds:**
- **N clean hands:** owner per-hand SD ≈ 25.5 bb ⇒ 95% CI ≈ ±150 bb/100 at n≈1,100. To resolve even a 20-bb/100 change you need ~n·(150/20)² ≈ **~60,000+ clean hands** — which is why the flywheel uses solver-divergence (needs far fewer) and treats measured bb/100 as unusable for gating until the pooled export reaches that order of magnitude.
- **CI clears zero:** any accepted θ's held-out improvement, block-bootstrapped over sessions, must have its confidence interval entirely on the positive side.
- **No-regression floor:** −EV-call rate stays <1% (`<−3 pt` bucket), c-bet frequency stays in the 55–75% band, river bluffs remain non-zero.

**Explicitly deferred until capture + 10× sample:** CMA-ES/Bayesian-opt over 10–30 params, DR-OPE against realized labels, learned (not constant) realization, ε-exploration on a live-money bot. All of these require trustworthy reward labels the data does not yet have; adding ε-exploration to a live bot means deliberately playing worse for data that's still corrupt.

---

## 7. Honest ceiling & risks

**What this architecture can achieve:**
- A **measurable** engine (after T1.1) — the single biggest unlock; today the win-rate swings 6× with the choice of internal field.
- Elimination of two internal contradictions (chart-blind 3-bet folds T1.2; aggressive-preset thin jams T1.4) and one abandonment leak (turn under-barreling T1.3) — collectively **single-digit bb/100, low variance, robust** because they lean on priors and the engine's own computed equity, not on stats that never clear their gates.
- A **max-exploit value-extraction profile** vs the soft pool (thin value vs stations, relentless barreling vs over-folders, value-heavy 3-betting, iso wide vs limpers, stop bluffing into raises) delivered by a bounded exploit layer that stays interpretable and provably safe.
- If the autopilot can select tables/seats (T1.6), **5–10 bb/100** — the largest single lever, dwarfing all postflop refinement.

**What it cannot achieve:**
- **Provable win-rate at current sample.** ±150 bb/100 CI at n≈1,100 means "losing is near-certain, magnitude unmeasurable" — no strategy change can be validated on realized money until the pooled export is ~50–100× larger.
- **Beating rake on reg-heavy tables.** Strategy edge vs regs is ~2–4 bb/100; rake is 8–15 bb/100. Without selection, the same strategy is a net loser on a reg table and a big winner on a fishy one.
- **Solver-level postflop play in the spots that matter.** The pool is predominantly multiway (players/flop >30%); HU solver tables fall back to MC exactly there, so the postflop pipeline (T2.1) buys little and risks the protected gains — hence shelved.
- **Anything from a runtime CFR/search engine** — overkill, black-box, and against a rule-based engine's whole design.

**Where variance/rake/sample-size cap conclusions:**
- The only "winning" cohort in the data (user 2's +392 bb) is a **proven capture bug** (99→0 bust misread as 99→562, false-firing the stop-win). Treat every positive result as suspect until T1.1.
- The 3-bet-leak EV (A§4.2) is an all-in-equity **upper bound** against a too-wide modeled villain range; the *fix* is right (internal contradiction), the *number* is soft — E shows the pool 3-bets rarely and value-heavy, so folding AQo is less wrong than A's 8–20 bb/100 implies. Bound the veto; distrust the headline.
- Per-user samples (134 / 236 hands) are pure noise for win-rate; use them only for decision-frequency corroboration.
- VPIP/PFR/c-bet are hand-bucketed with known mid-hand position-drift noise (~a few points) — another reason capture (T1.1) gates everything.

**One-line north star:** fix capture so the system is *knowable*, kill the two internal contradictions with the veto and the jam cap, ship a bounded population-prior exploit layer for max value extraction, and let a static solver-anchored offline loop tune four dials — resisting every impressive-sounding live-EV optimizer until the pooled data is trustworthy and 10× larger.

---

*Note: an existing `research/roadmap.md` is present in the repo. This document supersedes it; I did not overwrite it (returned as text per the orchestration contract). Merge or replace at the parent's discretion.*