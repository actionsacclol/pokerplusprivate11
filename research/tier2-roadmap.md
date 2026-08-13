# Tier 2 Profitability Roadmap — Krypt Poker+ (final, critique-integrated)

**Date:** 2026-08-12. **Supersedes** the pending list in `algo-roadmap.md` (which superseded `roadmap.md`).
**Provenance:** 7-agent research swarm (dossiers in `research/swarm-2026-08-12/`) → synthesis → adversarial critique → this document. The draft (`synthesis-roadmap-draft.md`) and critique (`critique.md`) are preserved; every CRITICAL/MAJOR critique finding is folded in below.

All amounts are Stake.us Gold Coin big blinds — free-play social casino, no real money.

---

## 0. Candid assessment: is the bot profitable post-Tier-1?

**Unknown, and unknowable from existing data — zero hands have been played on the actual current build.** The pot double-count fix, T1.1 capture fix, and the allowAllIn CALL-gate all landed 2026-08-12 09:17–17:18; the last recorded session ended 08:48 the same day. Every recorded hand ran old code. The 5k-hand Tier-1 validation is 0% complete.

What the evidence does support:

- **The baseline game wins; catastrophes lose it all back.** Old-data (1,281 result-validated bug-era hands): −22.0 bb/100 overall, but positive once big pots are excluded. Live-data (114 clean post-Tier-1 hands): heavily negative overall, positive with stack-offs excluded. **Caution (critique C1/m1): the two headline "non-catastrophe" numbers (+8.2 and +102.8) used incompatible filters — one symmetric (|result|<25BB, which also drops +693BB of wins), one loss-only (≥80%-stack losses removed, upward-biased by construction). They are not two estimates of one quantity.** The defensible claim is qualitative: both epochs show the same shape — small/medium pots net positive, a handful of huge pots produce the entire net loss. The honest non-catastrophe rate is likely nearer the low end and must be recomputed under one symmetric ex-ante filter (see §3 metric 3).
- **Tier-1 produced no measurable winrate change** (n=114 post; CI95 ≈ ±360 bb/100 — pure noise), and stack-off spew continued post-Tier-1: **7 genuine stack-offs**, top-3 = −162.1bb ≈ 165% of the epoch's net loss (the other 6 of the raw 13 were <13bb end-of-session short-stack shoves — a stack-depth policy issue, see R9). All three biggest went in via **CALL**, under or around the 98%-of-stack gate that was only fixed after those hands. **The shipped CALL-gate has zero validating hands.**
- **The prior "6 stack-offs = 89% of losses" generalizes and is stronger than stated.** Old-data: top-6 losers = −618.8BB = 2.2× the entire net loss.
- **Part of the leak may already be fixed:** 5 of the big −EV calls looked priced-in *because the pot was double-counted* (recorded requiredEquity 0.13–0.32 vs corrected 0.23–0.48). The 08-12 pot fix repairs the pricing input. **Do not assume it's all fixed** — the spew jams (2–5× corrected pot at 13–47% equity) and the cumulative-commitment call hole are independent of the pot bug.
- **A live policy violation exists right now:** `useOpponentReads` defaults **true** (`shared/types.ts:908`) and feeds `estimateVillainRange` (`charts.ts:457-490`) from both spot builders — violating the record-only rule and inflating hero equity exactly against loose-passives who only jam nuts. See R-1.

**Verdict: not currently demonstrably profitable; plausibly one gate away. Priority is instrumentation + hygiene, then a baseline on the real build, then closing the stack-off hole at every choke point.**

**Impact-number policy (critique M2):** every bb/100 range below is **mechanism-confirmed, magnitude unvalidated** — derived from ≤17 bug-era hands with ±20–30% pot corrections. Items are ranked by mechanism confidence and audit-detectability, not by the bb/100 guesses.

---

## 1. Ranked interventions

### R-1. Pre-baseline hygiene: opponent-reads flip + measurement instrumentation *(promoted per critique M4/M5 — lands before the first measured hand)*
Two half-day bundles that must precede R1, or the baseline is non-comparable to everything after:

**(a) Restore record-only opponent reads.** Default `useOpponentReads` to false at `types.ts:908` — **and migrate persisted settings files that already store `true`** (flipping the default constant alone silently does nothing on existing profiles). Log the effective flag per session. Belt-and-braces: exempt aggression-facing/jam nodes from the VPIP-width blend in `charts.ts:457-490`. Restores comparability with the historical corpus (prior sessions recorded with reads off, `types.ts:846-848`).

**(b) Measurement instrumentation** (pulled forward from R9): per-hand `heroCommittedBB` field; explicit rebuy/top-up event (383 old hands were unusable because rebuys are indistinguishable from pot awards); stop-on-table-change or re-emit session-start with new chipsPerBB (a mid-session table change corrupted 33/150 post-Tier-1 hands and defeats the build-integrity check); frame-vs-event net-drift anomaly tripwire.

- **Impact:** dataset hygiene + removes a live equity-inflation vector (any bb/100 effect is speculative and overlaps R2). **Effort:** ~1 day total. **Validation:** sessions record the flag; stack-off audit becomes computable.

### R1. Re-baseline on the current build (measurement, gates everything)
- **Evidence:** 0 hands on shipping code. `npm run check:session` is a standing precondition. Post-capture-fix, `sum(resultBB)` should equal `netBB` — verify on the very first session.
- **Implementation:** ~500 hands as a checkpoint, with R-1 already live. Verify: (a) sum(resultBB)==netBB per session; (b) requiredEquity matches toCall/(pot+toCall) on corrected pots; (c) heroWasAggressor set on autopilot events; (d) frames.jsonl present; (e) heroCommittedBB populated.
- **Impact:** 0 bb/100 directly; everything else is unvalidatable without it. **Effort:** 1 day runtime + check script. **Halt on any accounting mismatch** — this failure mode has burned the project three times.

### R2. Cumulative-commitment stack-off gate — at ALL FOUR choke points (THE lever)
- **Evidence:** ~−650BB of the −1,077 big-pot loss was avoidable (−330 −EV calls + −320 low-equity spew jams; bug-era-derived). Post-Tier-1 catastrophes evaded the per-action 98%-stack gate at 43–84% of stack, via multi-action sequences. The all-in CALL path (`decision.ts:692-703`) requires only `evC>0` — no stack-size discipline at all — and flop jams are exempt from jam-range modeling (`decision.ts:554`).
- **Coverage (critique C2 — the flagship gate must not miss preflop):** **−522.7BB of the historical catastrophe money was committed preflop** (98s call 83bb, 77 call 104bb, AQs 3-bet-pot call, AKo 4-bet-jam, A5s/A2s open-jams), which routes through `decision.ts:234-451`, never through `decidePostflop`. The gate therefore lands at all four choke points:
  1. preflop jam/re-jam paths (`decision.ts:281-295`),
  2. preflop vs-raise / vs-3-bet CALL continues (`decision.ts:296-341`),
  3. `commitSize` call-sites (`decision.ts:304, 326, 651`; `odds.ts:115-120`),
  4. the postflop facing-a-bet branch (`decision.ts:642-727`), removing the flop exemption at `:554`.
- **Gate definition (critique m5 — don't mix frameworks):** when cumulative commitment + toCall ≥ 40% of start-of-hand effective stack, require
  `equity_vs_jam_value_range ≥ max(incremental pot-odds + 0.03, remaining-stack breakeven at decision-point SPR)`
  where remaining-stack breakeven = SPR/(1+2·SPR) computed at the decision point, equity exact-enumerated vs a **jam-value range** (not the arrival range). Overlay SPR/hand-class bands (exploit-theory): SPR≤3 top-pair+ commits; 3–6 TPTK/overpair on dry boards; **SPR>6 two-pair+ HU, set+ multiway**.
- **Sub-item R2b — honest-raise fold overlay below the 40% trigger (critique M6):** the same mispricing applies to every raise, not just near-stack ones (pool raises are value: PFR 13.7, c-bet 35%, ~50% of showdowns two-pair-plus). Constants-only hand-class floors: vs check-raise or river raise, continue with two-pair+ HU / set+ multiway; treat limp-reraise as QQ+/AK.
- **Impact:** the single highest-confidence mechanism in the corpus; bug-era guess +20–40 bb/100, honest floor materially lower since the pot fix claims part of the same money. **Effort:** 3–5 days (raised per C2). **Validation (count-based, the load-bearing argument):** stack-off audit — count + total BB of hands committing ≥40% stack per 100 hands, split cooler vs −EV-at-commitment. Target: −EV stack-offs → 0; coolers persist. Meaningful at 1–2k hands.

### R3. Jam sizing cap + raise-FE model fix
- **Evidence:** Qh8h turn all-in 115.5bb into a ~42bb corrected pot at eq 0.47 (−146.5, single biggest loss); A5s/A2s/A9o jams at eq 0.06–0.20 risking 2–5× pot; ≥5 occurrences ≈ −320BB (bug-era-derived). Mechanism: `plan()` (`decision.ts:619-636`) prices hero's raise against the *arrival* range, not the `bettingExpansion` — a bettor folds far less than modeled, flattering evR and the semi-bluff FE floor (`decision.ts:662-668`).
- **Implementation:** (a) cap: no bluff/semi-bluff raise risking >1.5× pot when equity-when-called <0.50, none >2× pot when <0.35 — at `decision.ts:650` and the semi-bluff branch; (b) in `plan()`, split the `bettingExpansion` into continue/fold when toCall>0 and re-check the 0.35 FE floor against that lower fold equity.
- **Impact:** mechanism-confirmed; bug-era guess +10–25 bb/100, overlaps R2. **Effort:** 1–2 days. **Validation:** replay divergence on the identified historical spew hands; live: zero jams >1.5× pot at sub-50% eqCalled per 1k hands.

### R5. Bounded 3-bet defense rework (T1.2, amended by newer data)
- **Evidence & conflict resolution:** algo-data called overfolding to 3-bets an 8–20 bb/100 leak (50 chart-blind folds at `decision.ts:296-313`, 31 with >10-pt equity edges). Old-data shows the other side: the 30 money-trusted 3-bet-pot hands ran ~−524BB, and the expensive half was **calls and flats** (JJ/TT/AQs flat → stacked, −203.4 over 6 hands; deep 4-bet disasters −212.9 over 4), while folds cost only −108 over 20 (n=6 vs n=20 — mechanism evidence, not effect size). Pool 3-bets just 3.5%, value-heavy. **Resolution: fix the chart-blindness, but bias toward 4-bet-small-or-fold; never widen flats.** Requires R2 live first.
- **Implementation:** extend the BB price-veto (`decision.ts:420-436`) to the facingThreeBet branch with hard bounds: continue only when equity ≥ required + 0.03 at realization ≥0.8; prohibit OOP flats of JJ/TT/AQs-class at depth >100bb (4-bet-or-fold); forbid deep (>150bb) 4-bet-jams with one-pair/AK-class. Position/depth args for `vsThreeBetCharts()` (`charts.ts:250`) arrive with R8.
- **Impact:** bug-era guess +3–10 bb/100 (the 8–20 headline is a known all-in-equity artifact). **Effort:** 1–2 days. **Validation:** 3-bet-pot audit at 2k hands: fold rate on >10-pt-edge hands drops; zero new 3-bet-pot stack-offs below two-pair.

### R6. Pool-static exploit layer (value-heavy, bluff-starved defaults)
- **Evidence (the one trustworthy pool sample — 336 opponents / 5,119 hands, post-capture-fix opponents.json):** fold-to-3-bet 21.9% (±6pp); limp rate 17.4%/hand; 47.7% of 620 showdowns one-pair-or-worse; 57% of rivers reach showdown; fold-to-c-bet 45%, bimodal; pool 3-bets 3.5%.
- **Implementation (constants in `decision.ts`/`charts.ts`, no opponent-store contact):**
  (a) 3-bet linear value-only, sized 4.5–5×; **open sizing 3.5–4× (critique m2b)**;
  (b) iso-raise limpers **5–6bb + 1/limper** — deliberately larger than exploit-theory's 3bb+1/limper textbook line because this pool's callers are price-inelastic (conflict acknowledged and resolved, critique m3); over-limp small pairs/suited aces when price ≤10% of stack;
  (c) river bluffs without showdown value → ~0; multiway bluffs → 0 except nut-equity semi-bluffs flop/turn; max one no-equity barrel HU;
  (d) thin value one class wider HU (second-pair-good-kicker+) at 60–100% pot; multiway value threshold up one class;
  (e) **T1.3 turn barrel, retargeted:** implement the missing turn-continuation branch (owner bets 18.3% flops but only 4.8% turns — a real structural gap) in the checked-to path (`decision.ts:728+`, keyed on `heroBetPriorStreet`, respecting the `:792/:806` guards) as **equity/value barrels, not bluff barrels** — the branch is missing (fix it), but the pool's 57% river-showdown rate says fill it with merged value, not air;
  (f) **off-chart-VPIP mechanism (critique m2c):** tighten humanize `maxFrequency`/`maxCostBB` so off-chart entries actually fall — 54 off-chart hands ran −279 bb/100, and no other item touches the cause.
- **Do-not-regress gate, redefined:** the protected Tier-1 gain was fixing a never-bluff *pathology*, not a bluff-frequency target. The pool measurement (n=1,103 rivers) outranks literature balance targets: keep the river-bluff code path functional, tune its frequency near zero, and gate on **river value-bet frequency staying healthy**, not "river bluffs >0".
- **Impact:** pool numbers solid, EV mapping unmeasured — speculative +10–25 bb/100 combined. **Effort:** 3–5 days. **Validation:** frequency panel at 2–5k hands (3-bet value ratio, iso rate, open size, river no-SDV bluff rate ≈0, thin-value rate, off-chart VPIP → ~0) plus the symmetric non-stack-off bb/100 not degrading.
- **Deferred with reason (critique m2d):** exploit-theory's in-hand maniac branch — the only item addressing the pool's 3-maniac tail, needs no opponent store, but low priority until the panel above is stable.

### R7. Multiway equityWhenCalled fill bug
- **Evidence:** `decision.ts:609` fills `model.continuing` across ALL villains — the same Array.fill bug class already fixed for calls at `:579-581`. Prices every multiway bet/raise against N copies of top-of-range, suppressing legitimate value bets in a multiway-heavy pool (44% of hands see flops).
- **Implementation note (critique m7):** mirroring `:579-581` handles the responder; what the *other* villains' ranges should be when one continues is a modeling choice — decide it explicitly (e.g. keep arrival ranges for non-responders), don't treat this as a one-liner.
- **Impact:** speculative +2–8 bb/100 value recapture. **Effort:** ~1 day. **Validation:** replay divergence — multiway value-bet frequency rises; acted −EV-call rate stays under its recomputed gate (§3 metric 4).

### R8. Preflop chart ingestion + EQR constant table + offline dial tuning (sanctioned T2 crumbs)
- **Evidence:** `vsThreeBetCharts()` takes no arguments (`charts.ts:250`); `realisationFactor` is position-only (`decision.ts:463`). Both are the only survivors of the killed solver program. Plus **T1.5 offline dial tuning** (critique m2a): tune the existing StrategyTuning dials (openShift/valueGate/betMargin/villainTightness) via `scripts/replay-sessions.mjs` against a solver-divergence objective — explicitly sanctioned, never scheduled.
- **Implementation:** position/depth-keyed vs-3-bet charts (JSON), exploit-shifted per R6; solver-constant EQR keyed position×initiative×hand-class×SPR bucket (<1,1-2,2-4,4-7,7-13,>13); dial sweep on held-out sessions split by session.
- **Impact:** speculative +2–6 bb/100. **Effort:** 2–4 days incl. data entry. **Validation:** replay divergence + frequency stats; no bb/100 claim.

### R9. Remaining operational items
What's left after R-1 absorbed the instrumentation: rebuy-to-full-or-stop policy below ~20bb (6 of the 13 post-Tier-1 "stack-offs" were end-of-session short-stack shove-grinding — a policy hole, not range spew); unify the two spot builders or tag assistant events non-comparable (`engine.ts:595` omits `heroWasAggressor`/`heroBetPriorStreet`).
- **Impact:** 0 bb/100 directly; protects measurement and removes a fake-stack-off noise source. **Effort:** ~1 day.

### R10. Table/seat selection dependency check (one cheap task, then decide)
- algo-roadmap rates it 5–10 bb/100 (largest raw lever); bot-architecture calls seat selection moot in an anonymous pool; pool-profile splits the difference (transients VPIP 37.7 vs reg-core 25.3 — table choice matters). Nobody has verified `autopilot.ts` can join tables/seats. **Spend one grep/read task on autopilot.ts join control. If programmable, spec as its own tier item; if assigned-table only, strike permanently.** Build nothing speculatively.

---

## 2. Do NOT do

1. **Anything on the killed list** (algo-critique verdicts stand): postflop solver tables, CMA-ES/Bayesian-opt/DR-OPE against realized EV, full CFR or runtime resolving, learned EQR tables, fine-grained per-villain stats, overbet sizing menus (~0–2 bb/100).
2. **Do not retune flop/river baseline play in response to loss attribution** — flop +9.0BB, river +14.6BB (old-data); ordinary postflop losses were only 8% of post-Tier-1 gross loss; the turn's −178 bb/100 is 42 hands dominated by the jam/call disasters R2/R3 fix. **R6's exploit shifts are the explicit exemption** (critique m4) — they retune composition on pool evidence, not loss attribution.
3. **Do not validate anything by raw bb/100.** CI95 half-width ≈ 3920/√n: ±55 at 5k hands; a 30 bb/100 effect needs ~17k hands.
4. **Do not loosen 3-bet continues wide** without R2 live — the flats, not the folds, were the expensive half.
5. **Do not re-implement T1.1 capture work or the river dead-draw guard** — both shipped 08-12; verify, don't rebuild.
6. **Do not enable `allowAllIn` broadly or wire opponent reads into decisions** — the engine-side defense on a stack call is currently just `evC>0` until R2 ships.
7. **Do not use pre-2026-08-12 pot-odds/sizing numbers as baselines**, and never analyze decision events without filtering `mode==='assistant'` (85% are unacted previews).

---

## 3. Validation protocol

**Metrics (in trust order):**
1. **Build-integrity gate** (every session): `sum(resultBB) == netBB`, frames present, single chipsPerBB (or clean re-emit on table change). Any failure → halt and fix capture.
2. **Stack-off audit (primary):** count + total BB of hands committing ≥40% of start-stack per 100 hands, split cooler vs −EV-at-commitment (engine's own equity, corrected pot). Target: −EV stack-offs → 0; coolers persist and are the expected residual drag — **report cooler EV separately** (critique C1; historical +EV coolers averaged ~−60BB each when lost).
3. **Symmetric non-stack-off bb/100 (critique C1 — redefined):** exclude *all* hands crossing the ≥40%-commitment threshold, **wins and losses alike**, defined ex-ante, recomputed identically on both historical datasets. The prior +8.2/+102.8 figures used incompatible filters (one loss-only, upward-biased by construction) and are void as targets. Expect the honest number nearer the low end.
4. **Frequency panel:** c-bet **55–75% HU / 30–40% multiway** (split gates — an un-split tripwire would false-flag in-spec multiway play, critique m4); turn continuation 45–55% value-weighted; BB fold-vs-raise 40–48%; river no-SDV bluff ≈0; river value-bet frequency healthy; VPIP 22–27 / PFR 18–23; off-chart VPIP → ~0. **−EV-call rate: recompute the baseline on acted decisions only before adopting any gate** (critique M1 — the cited 36/4,321 uses the unfiltered denominator the roadmap itself forbids; the acted rate could be ~5%; set the tripwire relative to the corrected baseline).
5. **Replay divergence** (`scripts/replay-sessions.mjs`) on held-out sessions, split by session never by hand — decision divergence only; it cannot report EV.

**Cadence:** R-1 → R1's 500-hand checkpoint (build integrity + gross gate behavior) → 2,000 hands (stack-off audit + frequency panel per change) → 5,000 hands (Tier-2 gate review). Land in rank order; R2+R3 may ship together (same failure mode); R5–R8 land individually.

**Stop conditions (critique M7 — variance-hardened):** any accounting mismatch (halt); any −EV stack-off below two-pair at SPR>6 slipping the gate (halt, fix gate); symmetric non-stack-off bb/100 **below −25 over ≥2k hands AND corroborated by a frequency-panel deviation** (regression — bisect); acted −EV-call rate above its recomputed gate or HU c-bet leaving 55–75% (protected-strength regression).

**Success bar (critique C1/m6 — downgraded to what the data can support):** the "15–30+ bb/100 vs soft pools" figure is an extrapolated ceiling from real-money micro-stakes, not a published play-money benchmark — treat as hypothesis. The claimable Tier-2 outcome at ~5k hands is: **the identified historical leak is closed (−EV stack-off audit ≈ 0), the frequency panel holds, and full bb/100 is consistent with profitability.** Actually *demonstrating* a winrate needs ~17k hands; the audit gets there roughly 10× sooner on the leak itself.
