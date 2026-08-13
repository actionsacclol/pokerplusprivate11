# Adversarial Review — Tier 2 Profitability Roadmap

*Code claims spot-verified on disk before review: `shared/types.ts:908` (`useOpponentReads: true`), `types.ts:446` (`allowAllIn: false`), `decision.ts:554` (flop jam exemption), `decision.ts:692` (`evC > 0` call branch), `decision.ts:650-655` (raiseTo/plan against `villainRange`), `decision.ts:604-613` (equityWhenCalled `new Array(villains).fill(model.continuing)` — at :609, roadmap says :610), `charts.ts:250` (`vsThreeBetCharts()` takes no arguments). The engine-map dossier's feasibility substrate is accurate.*

## CRITICAL

**C1. The "non-stack-off bb/100" profitability proxy is outcome-conditioned and, in the live-data version, excludes losses only — the +102.8 figure is structurally upward-biased, and the success bar is built on it.**
- Claim at fault: Validation metric #3 ("This is the profitability proxy") and the success bar ("if the stack-off audit goes to ~0 and the frequency panel holds, the bot is profitable — claimable at ~5k hands").
- Problem: live-data's filter removes "13 **loss** hands with ≥80% stack committed" and keeps stack-off *wins* in the remaining 101 hands. Deleting only the biggest losers from any sample produces a positive residual; it is not evidence the rest of the game wins. Old-data's +8.2 uses a different, symmetric filter (|result|<25BB) that also drops +692.9 BB of big wins — so the two numbers the roadmap brackets as "+8 to +100" are not two estimates of one quantity. Even post-gate, true bb/100 = non-stack-off rate + cooler EV (negative, unmeasured: 4/17 old big losers were +EV coolers averaging ~−60BB each) + forfeited-commitment losses from gated folds. "Profitable, claimable at 5k hands" does not follow.
- Fix: (a) redefine the proxy ex-ante and symmetrically: exclude *all* hands crossing the commitment threshold, wins and losses, in both historical recomputations; (b) report cooler EV as a separate expected drag; (c) downgrade the success bar to "the identified historical leak is closed and full bb/100 is consistent with profitability," not "profitable is claimable."

**C2. R2 as specified does not cover preflop stack-offs — half the historical catastrophe money.**
- Claim at fault: R2 implementation: "In `decidePostflop`'s facing-a-bet branch (`decision.ts:642-727`) … Also gate `commitSize` outputs."
- Problem: old-data attributes −522.7 of −1,076.6 BB to **preflop** commitments (98s CALL 83bb, 77 CALL 104bb, AQs 3-bet-pot CALL, AKo 4-bet-jam, A5s/A2s open-jams). Preflop calls route through the preflop branch (`decision.ts:234-451`: re-jam :281-295, vs-3-bet :296-312, vs-raise :314-341, BB veto :421-433), never through `decidePostflop:642-727`. Gating `commitSize` (odds.ts:115-120) covers 3-bet/4-bet *sizing* auto-commits but no preflop CALL path. The single biggest historical loss category is outside the flagship intervention's blast radius; R5 only partially overlaps (3-bet pots, and it isn't the same gate).
- Fix: state R2's coverage explicitly as all four choke points from engine-map — preflop jam/re-jam charts, preflop vs-raise/vs-3-bet CALL continues, commitSize call-sites (decision.ts:304, 326, 651), and the postflop :642-727 branch — and add the cumulative-commitment equity floor to the preflop call paths. Revise the 2–3 day effort estimate upward accordingly.

## MAJOR

**M1. The protected "−EV-call rate <1% (36/4,321)" metric is almost certainly polluted by unacted assistant previews — while Do-NOT #7 itself forbids exactly this.**
- Claim at fault: Validation metric #4 and stop-condition "−EV-call rate >1%".
- Problem: old-data proved 85% of decision events are `mode:'assistant'` previews and that "any analysis that doesn't filter mode==='assistant' is garbage." 36/4,321 comes from algo-data's full decision count. If the denominator is unfiltered, the acted-decision rate could be as high as ~36/650 ≈ 5.5% — meaning the "protected strength" baseline and its 1% tripwire are both miscalibrated. The roadmap cites this number twice while simultaneously ordering (Do-NOT #7) that assistant events never be analyzed.
- Fix: recompute the −EV-call rate on acted decisions only (old-data's loader already does this) before adopting it as a gate; set the tripwire relative to the corrected baseline.

**M2. All strategy-item impact numbers rest on ≤17 bug-era hands with approximate pot corrections.**
- Claim at fault: R2 "+20–40 bb/100", R3 "+10–25", R5 "+3–10", R4 "+5–15".
- Problem: the −650 BB "avoidable" figure comes from 5 −EV calls + ~5 spew jams whose EV verdicts use median-based pot division (/2, /1.5) with ±20–30% stated error; one "−EV" exemplar (KJ turn, eq .29 vs req .33, EV −3.1) is inside that error band. The pot fix already claims an unquantified fraction of the same BB. R5's flat-vs-fold comparison is n=6 flats vs n=20 folds. These are mechanism-confirming samples, not effect sizes. R2's honest floor, after pot-fix overlap, could be near zero on the call side (the jam-spew and cumulative-call mechanisms are the residual, and they're ~5 hands each).
- Fix: label every impact range "bug-era-derived, unvalidated"; rank by mechanism confidence and audit-detectability instead of bb/100; keep only R2's *count-based* validation logic (which is sound) as the load-bearing argument.

**M3. "Stack-offs continued post-Tier-1: 13 = 206% of net loss" overstates by ~2×.**
- Claim at fault: Section 0 and R2 evidence.
- Problem: live-data's own detail says 6 of the 13 are end-of-session short-stack shoves losing <13bb each in 2026-08-11T23-19-33 — "a stack-depth policy issue, not range spew," i.e. R9's problem. The genuine spew evidence is the top-3 (−162.1bb) plus a few mid hands, and all ran pre-gate, pre-pot-fix code. The rhetorical "206%" inflates the residual leak the gate must close.
- Fix: cite 7 genuine stack-offs / top-3 = 165%, and note explicitly that the shipped CALL-gate has zero validating hands (the roadmap says this elsewhere; the R2 evidence paragraph should too).

**M4. Ordering: R9's instrumentation gates R1 and R2's validation but is ranked ninth.**
- Claim at fault: R9 placement and R2's validation plan.
- Problem: the stack-off audit (metric #2) needs per-hand `heroCommittedBB` and rebuy/table-change disambiguation — both are R9 deliverables. R1's build-integrity check is defeated by mid-session chipsPerBB changes (33/150 post-Tier-1 hands lost that way). The roadmap's own note — "this failure mode has burned the project three times" — argues R9's measurement pieces are prerequisites, not item nine.
- Fix: split R9. heroCommittedBB field, rebuy event, stop-on-table-change, and the anomaly tripwire ship inside R1; short-stack rebuy policy and spot-builder unification can stay later.

**M5. Ordering + hygiene: R1's 500 baseline hands run with `useOpponentReads=true`.**
- Claim at fault: R1 before R4; cadence "R2+R3+R4 may ship together" after the checkpoint.
- Problem: verified default is `true` (types.ts:908). The re-baseline would be measured on a config R4 flips hours later — making the 500-hand baseline non-comparable to everything after, and violating the record-only policy during the one measurement the roadmap calls sacred. Additional feasibility gap: flipping the DEFAULT constant does not change a *persisted* user settings file that already stores `true`; R4 must migrate/override stored settings and log the effective value, or the flip silently doesn't happen on existing profiles.
- Fix: land R4 (default flip + persisted-settings migration + per-session flag logging) *before* R1's hands. It's hours of work and restores comparability with the historical corpus (types.ts:846-848 documents prior sessions recorded with reads off).

**M6. Missing high-leverage item: the honest-raise fold rule below R2's 40% trigger.**
- Claim at fault: absence; R2 only fires at cumulative commitment + toCall ≥ 40% of stack.
- Problem: exploit-theory's rule 3 (vs check-raise or river raise, fold < two pair HU / < set multiway; limp-reraise = QQ+/AK) and pool-profile's evidence (raises from a PFR-13.7/c-bet-35% pool are value; ~50% of showdowns two-pair-plus) apply to *every* raise, not just near-stack ones. A 20–35bb river raise mispriced against the arrival range is the same mechanism as the stack-offs — the 54s hand at 56%-of-stack barely trips a 40% gate, and smaller honest raises never will. The `evC>0` branch (decision.ts:692) remains the only defense there.
- Fix: add a constants-only "facing-a-raise honesty overlay" (hand-class floor vs check-raises/river raises, per exploit-theory bands) as an R2 sub-item or R6(f).

**M7. Stop condition "non-stack-off bb/100 below ~0 over ≥1k hands → bisect" will false-fire on variance.**
- Claim at fault: Section 3 stop conditions.
- Problem: even granting the filtered metric lower variance (sd maybe 8–12bb/hand), n=1k gives CI half-width ±50–75 bb/100. A metric whose historical point estimates range +8 to +103 will dip below zero on 1k-hand windows regularly; the prescribed response (halt + bisect the last change) turns noise into thrash.
- Fix: widen the trigger (e.g. below −25 bb/100 over ≥2k hands, or a sequential test), and pair it with the frequency panel before declaring regression.

## MINOR

**m1. "+8.2 vs +102.8: same structure in both epochs" conflates two incompatible filters** (symmetric |result|<25BB truncation vs loss-only ≥80%-commit exclusion). The "+8 to +100, unresolved" bracket is not an interval over one quantity. Fix: recompute both datasets under the single ex-ante filter from C1's fix; expect the honest number nearer the low end.

**m2. Sanctioned cheap items from the dossiers are absent:** (a) T1.5 offline dial tuning via replay solver-divergence (prior-research, explicitly sanctioned, uses existing `scripts/replay-sessions.mjs`); (b) bigger preflop opens 3.5–4x (pool-profile exploit #5 — R6 has iso-raises but not open sizing); (c) an actual mechanism for the off-chart-VPIP metric the panel tracks (old-data: 54 hands at −279 bb/100; recommended fix is tightening humanize `maxFrequency`/`maxCostBB` — no R-item touches it); (d) exploit-theory's in-hand maniac branch (low priority, but it's the only dossier item addressing the pool's 3-maniac tail and needs no opponent store). Fix: fold (a) into R8, (b)(c) into R6, note (d) as deferred-with-reason.

**m3. R6 iso sizing (5–6bb+1/limper) silently overrides exploit-theory's 3bb+1/limper (+1 OOP)** without acknowledging the conflict. Defensible given inelastic callers, but the roadmap resolves every other conflict explicitly; resolve this one too.

**m4. Do-NOT #2 ("do not retune flop/river baseline play") contradicts R6(c)/(d)**, which retune river bluffing, thin value, and c-bet composition. Also the stop condition "c-bet leaving 55–75%" drops its own HU/multiway split (30–40% multiway is *inside* spec, but the un-split tripwire would flag it). Fix: rewrite Do-NOT #2 as "do not retune flop/river in response to loss attribution; R6's exploit shifts are exempt," and split the c-bet gate HU vs multiway.

**m5. R2's threshold math mixes frameworks.** SPR/(1+2·SPR) is the breakeven for committing the *remaining* stack from the current pot; once ~40% is already in, the incremental call's required equity is plain pot odds, which can be far below the SPR formula (money in the pot is no longer hero's). Applying the formula to the incremental decision over-tightens; applying it to start-of-hand SPR under-specifies. Fix: define the gate as `required = max(incremental pot-odds + margin, remaining-stack breakeven at decision-point SPR)` with the hand-class bands as overlay — and say which SPR is meant.

**m6. "Exploit-theory benchmarks put a tuned bot at 15–30+ bb/100" is presented as a benchmark; the dossier explicitly states no published play-money bb/100 exists** and the figure is an extrapolated ceiling from NL2–NL10 real-money data. Fix: label it a hypothesis, not a bar.

**m7. Trivial:** R7's fill is at decision.ts:609 (not :610); the fix itself is real but "hours" assumes the multi-villain continue/fold modeling question is trivial — mirroring :579-581 only handles the responder, and what the *other* villains' ranges should be when one continues is a modeling choice, not a one-liner.

## Verdict

The roadmap's skeleton is right and unusually honest for this genre: measure first on the actual shipping build (R1), close the commitment hole (R2/R3), restore dataset hygiene (R4), exploit a well-measured pool (R6), and validate by counts and frequencies instead of unmeasurable bb/100. Its code-level feasibility claims check out against the repo. But it has two load-bearing defects: the profitability proxy and success bar rest on a loss-only-exclusion statistic that is upward-biased by construction (C1), and its flagship gate as specified misses the preflop call paths that produced half the historical catastrophe money (C2). Secondary but real: a protected-strength gate built on an assistant-preview-polluted denominator (M1), impact numbers laundered from ~17 bug-era hands into bb/100 ranges (M2), and an ordering that runs the sacred baseline on a config (opponent reads on, no commitment instrumentation) it intends to change hours later (M4/M5). All of these are repairable without changing the roadmap's shape: fix the proxy definition and success claim, extend R2 to the preflop choke points, recompute the −EV-call baseline on acted decisions, promote R4 and R9's instrumentation ahead of the first measured hand, and demote every impact range to "mechanism-confirmed, magnitude unvalidated." With those amendments the roadmap is sound; without C1 and C2 it risks declaring victory at 5k hands on a biased metric while the largest historical loss channel remains ungated.