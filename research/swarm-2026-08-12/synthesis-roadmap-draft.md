# Tier 2 Profitability Roadmap — Krypt Poker+

## 0. Candid assessment: is the bot profitable post-Tier-1?

**Unknown, and unknowable from existing data — because zero hands have been played on the actual current build.** The pot double-count fix, T1.1 capture fix, and the allowAllIn CALL-gate all landed 2026-08-12 09:17–17:18 PDT; the last recorded session ended 08:48 PDT (live-data). Every recorded hand ran old code. The 5k-hand Tier-1 validation is 0% complete.

What the evidence *does* support:

- **The baseline game wins; catastrophes lose it all back.** Two independent datasets agree on the shape: old-data (1,281 result-validated hands): −22.0 bb/100 overall but **+8.2 bb/100 in pots <25BB**, with 17 big-pot losers summing −1,076.6 BB (24 hands losing ≥20BB = 4.4× total net loss). Live-data (post-Tier-1 clean, 114 hands): −86 bb/100 overall but **+102.8 bb/100 excluding ≥80%-stack/all-in hands** — same structure in both epochs. (The +8.2 vs +103 spread is a filter artifact — pot-size cutoff vs stack-commitment cutoff on different datasets; both say "everything except stack-offs is a winner." Treat the true non-catastrophe rate as somewhere in +8 to +100, unresolved.)
- **Tier-1 produced no measurable winrate change** (−16.5 pre vs −86 post on clean sessions; CI95 ±360 bb/100 at n=114 — noise), and **stack-offs continued post-Tier-1**: 13 stack-off losses = −201.9bb = 206% of the epoch's net loss. All three biggest went in via **CALL** (99: 106bb via BET>RAISE>CALL; JJ: check-call 46bb; 54s: 34.5bb at 56% of stack) — under or around the 98%-of-stack gate that was only fixed *after* these hands.
- **The prior "6 stack-offs = 89% of losses" generalizes.** Old-data: top-6 losers = −618.8 BB = 2.2× entire net loss. Confirmed, and stronger than stated.
- **Important mitigation already shipped:** old-data's smoking gun is that 5 of the big −EV calls looked priced-in *because the pot was double-counted* (recorded requiredEquity 0.13–0.32 vs corrected 0.23–0.48). The 08-12 pot fix repairs the pricing input, so part of the stack-off leak may already be fixed. **Do not assume it's all fixed** — the Qh8h-style spew jams (risking 2–5× corrected pot at 13–47% equity) and the cumulative-commitment call hole are independent of the pot bug.

**Verdict: not currently demonstrably profitable; plausibly one gate away from it. Priority #1 is measurement on the new build, then closing the stack-off hole structurally.**

---

## 1. Ranked interventions

### R1. Re-baseline on the current build (measurement, gates everything)
- **Evidence:** 0 hands on shipping code (live-data). `npm run check:session` is a standing precondition (MEMORY). Post-capture-fix, `sum(resultBB)` should equal `netBB` — verify on the very first session.
- **Implementation:** Run ~500 hands as a checkpoint. Verify: (a) sum(resultBB)==netBB per session; (b) requiredEquity now matches toCall/(pot+toCall) on corrected pots; (c) heroWasAggressor set on autopilot events; (d) frames.jsonl present in every export.
- **Impact:** 0 bb/100 directly; without it every other item is unvalidatable.
- **Effort:** 1 day of runtime + a check script. **Validation:** the build check itself; halt everything if accounting disagrees.

### R2. Cumulative-commitment stack-off gate (THE lever)
- **Evidence:** ~−650 BB of the −1,077 big-pot loss was avoidable (−330 −EV calls + −320 low-equity spew jams, old-data). Every post-Tier-1 catastrophe evaded the per-action 98%-stack gate: the −EV calls sat at **43–84% of stack**; 99 got there via a multi-action sequence; 54s at 56% (live-data). Engine-map: the all-in CALL path (`decision.ts:692-703`) requires only `evC>0` — **no stack-size discipline at all** — and flop jams are exempt from jam-range modeling (`decision.ts:554`, `street !== 'flop'`).
- **Theory:** Breakeven stack-off equity = SPR/(1+2·SPR) (bot-architecture, closed form: 40% @ SPR 2 → 50% deep). SPR bands (exploit-theory): SPR≤3 top-pair+ commits; 3–6 TPTK/overpair dry boards only; **SPR>6 requires two-pair+, set+ multiway**. Pool-profile confirms big bets from this pool are value: ~50% of 620 showdowns are two-pair-plus, PFR 13.7/c-bet 35% passive pool, 27 opponents have fired 100BB+ bets.
- **Implementation:** In `decidePostflop`'s facing-a-bet branch (`decision.ts:642-727`): when **cumulative hand commitment + toCall ≥ 40% of start-of-hand effective stack** (needs the autopilot's cross-street state, `autopilot.ts:1828-1910`), require equity vs a **jam-value range** (not the arrival range) ≥ SPR/(1+2·SPR) + 0.03–0.05, exact-enumerated where possible; overlay the SPR/hand-class bands (two-pair+ at SPR>6, set+ multiway). Remove the flop exemption at `decision.ts:554`. Also gate `commitSize` outputs (`odds.ts:115-120`).
- **Impact:** **+20–40 bb/100** above the pot-fix baseline (honest range; the pot fix already claims part of the historical −650BB, and ~4 of 17 big losers were +EV coolers that no gate should stop). Upper end speculative.
- **Effort:** 2–3 days. **Validation:** stack-off audit — count and total BB of hands committing ≥40% stack, per 100 hands; target zero hands stacking off <two-pair at SPR>6. Meaningful at ~1–2k hands (it's a count, not a winrate).

### R3. Jam sizing cap + raise-FE model fix
- **Evidence:** Qh8h turn all-in **115.5bb into a ~42bb corrected pot at eq 0.47** was the single biggest loss (−146.5); A5s/A2s/A9o jams at eq 0.06–0.20 risking 2–5× pot; ≥5 occurrences ≈ −320 BB (old-data). Mechanism (engine-map): `plan()` (`decision.ts:619-636`) prices hero's raise against the *arrival* range, not the `bettingExpansion` — a bettor folds far less than modeled, flattering evR and the semi-bluff FE floor (`decision.ts:662-668`).
- **Theory:** Fold-equity-dependent spew vs a pool that calls inelastically and whose bets are honest (pool-profile, exploit-theory).
- **Implementation:** (a) Cap: no bluff/semi-bluff raise risking >1.5× pot when equity-when-called <0.50, none >2× pot when <0.35 — at `decision.ts:650` (raiseTo formula) and the semi-bluff branch. (b) In `plan()`, split the `bettingExpansion` (not `villainRange`) into continue/fold when toCall>0, and re-check the 0.35 FE floor against that lower fold equity.
- **Impact:** **+10–25 bb/100** (the observed −320BB/1,281 ≈ 25 bb/100 gross; some overlap with R2).
- **Effort:** 1–2 days. **Validation:** replay divergence on the historical spew hands (all identified by file/hand in old-data); live: zero jams >1.5× pot at sub-50% eqCalled per 1k hands.

### R4. Restore record-only opponent reads (policy violation, live stack-off vector)
- **Evidence:** `useOpponentReads` defaults **TRUE** (`shared/types.ts:908`), consumed in `estimateVillainRange` (`charts.ts:457-490`) via both spot builders (`engine.ts:611`, `autopilot.ts:1893`) — directly violating the record-only rule in MEMORY. Mechanism: a 78%-VPIP villain's *arrival* range widens to ~78%, then `bettingRange` takes the value slice of that wider range — inflating hero equity **exactly against loose-passives who only jam nuts** (engine-map). Pool-profile independently proves per-villain reads are worthless anyway: median 9 hands/opponent, median lifetime 0.2h, 9.8% seen on >1 day.
- **Conflict resolved:** MEMORY says record-only; prior-research notes it's "off-by-default behind a flag" per engineIndex.md; engine-map read the current code and found the default is true. Trust the current-code read — flip it.
- **Implementation:** Default `useOpponentReads` to false at `types.ts:908`; additionally exempt aggression-facing/jam nodes from the VPIP-width blend in `charts.ts:457-490` as belt-and-braces. Log which setting each session ran under.
- **Impact:** +5–15 bb/100 (speculative — it's a contributing mechanism to stack-off mispricing, overlapping R2) plus dataset hygiene.
- **Effort:** Hours. **Validation:** confirm sessions record the flag; stack-off audit covers the EV effect.

### R5. Bounded 3-bet defense rework (T1.2, amended by newer data)
- **Evidence & conflict resolution:** algo-data called overfolding to 3-bets an 8–20 bb/100 leak (50 chart-blind folds, 31 with >10-pt equity edges at `decision.ts:296-313`). Old-data shows the *other* side: the 30 money-trusted 3-bet-pot hands ran ~−524 BB, and the losses were **calls and flats** (JJ/TT/AQs flat → stacked, −203.4 over 6 hands; premium 4-bets −212.9 over 4, partly deep-stack jam sizing like AKo 4-bet to 95.5bb at 194bb deep), while the folds cost only −108 over 20. Pool-profile: the pool 3-bets just 3.5% of hands and is value-heavy. **Resolution: fix the chart-blindness (an internal contradiction) but bias toward 4-bet-small-or-fold, never wide flats** — the naive T1.2 would feed R2's fire.
- **Implementation:** Extend the BB price-veto (`decision.ts:420-436`) to the facingThreeBet branch (`decision.ts:296-313`) with hard bounds: continue only when equity ≥ required + 0.03 at realization ≥0.8; prohibit OOP flats of JJ/TT/AQs-class at depth >100bb (4-bet-or-fold); cap 4-bet sizing at 2.3× (exists) and forbid deep-stack (>150bb) 4-bet-jams with one-pair/AK-class hands. Give `vsThreeBetCharts()` its missing position/depth args (`charts.ts:250`) as part of the R8 chart work.
- **Impact:** **+3–10 bb/100** (the 8–20 headline is a known upper bound built on an all-in-equity artifact — prior-research's own resolution).
- **Effort:** 1–2 days. **Validation:** 3-bet-pot hand audit at 2k hands: fold rate on >10-pt-edge hands drops, zero new 3-bet-pot stack-offs <two-pair.

### R6. Pool-static exploit layer (value-heavy, bluff-starved defaults)
- **Evidence (all from the one trustworthy pool sample — 336 opponents / 5,119 hands, post-capture-fix opponents.json):** fold-to-3-bet **21.9%** (±6pp, transients 14.5%); limp rate 17.4%/hand; 47.7% of 620 showdowns one-pair-or-worse; 57% of rivers reach showdown; fold-to-c-bet 45% and bimodal (p25=25/p75=80); pool 3-bets 3.5%.
- **Theory:** Inelastic callers → size up value, bluff ~never in big spots; multiway defense collapse kills bluffs; thin value at full frequency (exploit-theory, bot-architecture — both converge independently).
- **Implementation (constants in `decision.ts`/`charts.ts`, no opponent-store contact):** (a) 3-bet linear value-only, sized 4.5–5×; (b) iso-raise limpers ~5–6bb+1/limper with value/strong-broadway, over-limp small pairs/suited aces when price ≤10% of stack; (c) river bluffs without showdown value → ~0; multiway bluffs → 0 except nut-equity semi-bluffs flop/turn; max one no-equity barrel HU; (d) thin value one class wider HU (second-pair-good-kicker+) at 60–100% pot; multiway value threshold *up* one class; (e) **T1.3 turn barrel, retargeted**: implement the missing turn-continuation branch (owner bets 18.3% flops but 4.8% turns — a real structural gap) in the checked-to path (`decision.ts:728+`, keyed on `heroBetPriorStreet`, respecting :792/:806 guards) but as **equity/value barrels, not bluff barrels** — this resolves the algo-roadmap-vs-pool-data conflict: the branch is missing (fix it), but the pool's 57% river-showdown rate says fill it with merged value, not air.
- **Conflict resolved — "river bluffs >0" do-not-regress gate vs "near-zero bluffing":** the protected Tier-1 gain was fixing a broken never-bluff *pathology*; the pool measurement (n=1,103 rivers) outranks the literature-derived balance target. Keep the code path functional, tune frequency near zero, and **redefine the regression gate from "river bluffs >0" to "river aggression (value-bet) frequency healthy."**
- **Impact:** **+10–25 bb/100 combined (speculative** — pool numbers are solid, the EV mapping is not measured).
- **Effort:** 3–5 days. **Validation:** frequency stats at 2–5k hands vs targets (3-bet value ratio, iso rate, river no-SDV bluff rate ≈0, thin-value bet rate), plus non-stack-off bb/100 not degrading.

### R7. Multiway equityWhenCalled fill bug
- **Evidence:** `decision.ts:610` fills `model.continuing` across ALL villains — the same Array.fill bug class already fixed for calls at `:579-581`. Prices every multiway bet/raise against N copies of top-of-range, suppressing legitimate value bets (engine-map). Pool is multiway-heavy (44% of hands see flops, limp-dominated).
- **Impact:** +2–8 bb/100 (value recapture, speculative). **Effort:** hours. **Validation:** replay divergence — multiway value-bet frequency should rise; −EV-call rate stays <1%.

### R8. Preflop chart ingestion + EQR constant table (sanctioned T2 crumbs)
- **Evidence/theory:** `vsThreeBetCharts()` takes no arguments (`charts.ts:250`); `realisationFactor` is position-only (`decision.ts:463`, constants 0.97/0.9/0.84). Both are the only survivors of the killed solver program (algo-critique verdicts). 169-hand position×action lookup is zero runtime cost (bot-architecture).
- **Implementation:** position/depth-keyed vs-3-bet charts (JSON), exploit-shifted per R6; solver-constant EQR keyed position×initiative×hand-class×SPR bucket (<1,1-2,2-4,4-7,7-13,>13).
- **Impact:** +2–6 bb/100 (speculative). **Effort:** 2–4 days incl. data entry. **Validation:** replay divergence + frequency stats; no bb/100 claim.

### R9. Operational hardening (data integrity as strategy infrastructure)
- **Evidence:** table-change mid-session corrupted 33 of 150 post-Tier-1 hands (chipsPerBB switch, live-data); rebuys made 383 hands unusable (indistinguishable from pot awards, old-data); the assistant spot builder (`engine.ts:595`) omits `heroWasAggressor`/`heroBetPriorStreet` so assistant-mode data is incomparable; end-of-session short-stack shove grinding (2026-08-11T23-19-33: 41.8bb → 6.5bb).
- **Implementation:** stop-on-table-change (or re-emit session-start with new chipsPerBB) in `autopilot.ts`; explicit rebuy/top-up event + per-hand `heroCommittedBB` field; unify the two spot builders or tag assistant events as non-comparable; rebuy-to-full or stop policy below ~20bb; session anomaly tripwire (frame-vs-event net drift).
- **Impact:** 0 bb/100 directly; protects every measurement. **Effort:** 1–2 days.

### R10. Table/seat selection dependency check (one cheap task, then decide)
- **Evidence/conflict:** algo-roadmap rates it 5–10 bb/100 (largest raw lever); bot-architecture calls seat selection moot in an anonymous pool. Pool-profile splits the difference: transients (VPIP 37.7, fold-to-3bet 14.5%) vs reg-core (VPIP 25.3) differ enough that table choice matters, but nobody has verified `autopilot.ts` can join tables/seats. **Resolution: spend one grep/read task on autopilot.ts join control. If programmable, spec it as its own tier item; if assigned-table only, strike permanently.** Do not build anything speculatively.

---

## 2. Do NOT do

1. **Anything on the killed list** (algo-critique, reasons recorded): postflop solver tables, CMA-ES/Bayesian-opt/DR-OPE against realized EV, full CFR or runtime resolving, learned EQR tables, fine-grained per-villain stats, overbet sizing menus (~0–2 bb/100).
2. **Do not retune flop/river baseline play.** Flop +9.0 BB, river +14.6 BB (old-data); ordinary postflop losses are only 8% of post-Tier-1 gross loss (live-data). The turn's −178 bb/100 is 42 hands dominated by the jam/call disasters R2/R3 fix — it is not a turn-strategy problem.
3. **Do not validate anything by raw bb/100.** CI95 half-width ≈ 3920/√n: ±55 at 5k hands; a 30 bb/100 effect needs ~17k hands. Every dossier independently converges on this.
4. **Do not loosen 3-bet continues wide** ("call the equity edge") without R2's gate live — old-data shows the flats, not the folds, were the expensive half.
5. **Do not re-implement T1.1 capture work or the river dead-draw guard** — both shipped 08-12 (MEMORY); verify, don't rebuild.
6. **Do not enable `allowAllIn` or wire opponent reads into decisions** until R2 ships and R4 lands — the engine-side defense on a stack call is currently just `evC>0`.
7. **Do not use pre-2026-08-12 pot-odds/sizing numbers as baselines**, and never analyze decision events without filtering `mode==='assistant'` (85% are unacted previews).

---

## 3. Tier-2 validation protocol

**Metrics (in trust order):**
1. **Build-integrity gate** (every session): `sum(resultBB) == netBB`, frames present, single chipsPerBB. Any failure → halt, fix capture before more hands (this failure mode has burned the project three times).
2. **Stack-off audit** (primary): count + total BB of hands committing ≥40% of start-stack, per 100 hands, split cooler vs −EV-at-commitment (engine's own equity, corrected pot). Target: −EV stack-offs → 0; coolers persist.
3. **Non-stack-off bb/100**: stable, low-variance (+8 to +103 across datasets/filters); should hold or improve. This is the profitability proxy, not raw bb/100.
4. **Frequency panel vs agreed targets:** c-bet 55–75% HU / 30–40% multiway value-only, turn continuation 45–55% (value-weighted per R6), BB fold-vs-raise 40–48%, −EV-call rate <1% (protected strength: 36/4,321), river no-SDV bluff rate ≈0, VPIP 22–27/PFR 18–23, off-chart VPIP rate → ~0 (54 such hands ran −279 bb/100).
5. **Replay divergence** (`scripts/replay-sessions.mjs`) on held-out sessions, split by session never by hand — decision divergence only, it cannot report EV.

**Cadence:** 500-hand checkpoint (build integrity + gross gate behavior) → 2,000 hands (stack-off audit + frequency panel per change) → 5,000 hands (Tier-2 gate review). Land changes in rank order, one batch at a time (R2+R3+R4 may ship together — they guard the same failure mode; R5–R8 land individually).

**Stop conditions:** any accounting mismatch (halt); any single −EV stack-off <two-pair at SPR>6 slipping the gate (halt, fix gate); non-stack-off bb/100 dropping below ~0 over ≥1k hands (regression — bisect the last change); −EV-call rate >1% or c-bet leaving 55–75% (protected-strength regression).

**Success bar:** exploit-theory benchmarks put a tuned bot at 15–30+ bb/100 vs a pool this soft. Given the stable positive non-stack-off rate, the honest Tier-2 thesis is: **if the stack-off audit goes to ~0 −EV stack-offs and the frequency panel holds, the bot is profitable — and that becomes claimable at ~5k hands via the audit, roughly 10× sooner than raw bb/100 could ever show it.**