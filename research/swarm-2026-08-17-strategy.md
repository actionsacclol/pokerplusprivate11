# Strategy swarm — 2026-08-17

14 agents: 3 ground-truth (engine map, roadmap/known-leaks, pool profile from all sessions),
8 research lenses (preflop, postflop model, multiway, exploitation+economics, stack-offs,
randomization, poker-AI state of the art, measurement), 1 synthesis, 2 adversarial verifiers
(data support; implementation reality). Every top-6 item was attacked before being accepted;
two were refuted and are marked so below. This document supersedes the swarm-2026-08-15
ranking where they conflict.

## Verdict

Not yet the best it can be, but the gap is now specific, not mysterious. The diagnostics are
strong; the engine carried a verified arithmetic bug (evCall — fixed the same day, see below);
the three structural model defects (single-street call EV with phantom bluff credit, size-blind
preflop villain ranges, incoherent raise-vs-call pricing) map mechanically onto the two measured
leaks (calldowns ≈60% of loss, stack-offs ≈33%). The measurement machinery is ~80% built but
unwired: per-action EVs are computed then discarded before logging, showdown records stopped
being written in v1.5.0, no strategyHash exists. The strategy-pack channel has never delivered
(52/52 session headers null) — "charts belong on the server" has been routing work into a dead
pipe; client-side is the only path that ships today. The big architectural calls (no CFR, no
solver runtime, reads off until hygiene) remain correct for this pool. The ranked fixes below
plausibly address 25–45 bb/100 of the −51.7 baseline. Nothing is proven until a
strategyHash-stamped run clears a sequential test.

## Randomization preset — verdict: do not build as a strategy feature

- The existing mixer is measurably inert (2 mixes in 2,716 decisions, lifetime EV cost <1bb) —
  and that is CORRECT for this pool: no HUD on Stake.us, hero shows down 12.4% of hands, the
  best-tracked villain has seen perhaps 35–40 hero showdowns in 298 shared hands. Against
  non-adaptive opponents every mixed percentage point is pure cost spent on deception nobody
  can consume (~2.3 bb/100 at 30% frequency if the guards were opened).
- If shipped anyway as a product feature: default to current (inert) values and print the
  bb/100 price next to every notch. maxFrequency alone is a dead knob unless allowFold /
  allowAggression open.
- Build instead: a ~50-line tripwire script that watches villains with ≥100 shared hands for
  statistically visible behavior shifts vs hero, alerting at ~500 shared hands. Until it fires,
  unpredictability has no customer; the block-list is the cheaper answer to a confirmed tracker.
- Timing/humanization layer: leave alone. Its adversary is site-side detection, not the pool.

## Ranked plan (verifier-annotated)

| # | Item | Status | EV (honest) | Effort |
|---|------|--------|-------------|--------|
| 1 | ~~Table selection: only sit 5+ dealt~~ | **REFUTED** on data | — | — |
| 2 | Fix evCall double-count | **SHIPPED 2026-08-17** (see below) | +2–8 bb/100 | done |
| 3 | Wire the instrumentation that already exists | HOLDS (conf 0.97) | 0 direct; 1.6–2.8× faster verdicts | ~1 day |
| 4 | Calldown discipline package (the 60% leak) | HOLDS | +5–15 bb/100 | 1–2 wks |
| 5 | Size-aware preflop villain range + chart-CALL equity backstop | HOLDS | +2–6 bb/100 | ~1 wk |
| 6 | ~~Iso-raise chart + sizing~~ | **REFUTED** as ranked; revisit after 3/5/9 | — | — |
| 7 | Postflop EV coherence (realisation ladder, one range per node) | plausible | +3–10 bb/100 | days |
| 8 | Verdict machinery: SPRT + Sklansky adjustment + calibration curves | plausible | 0 direct; 2–3× faster iteration | days |
| 9 | W12 offline duplicate-deal simulator | plausible (critique-ranked) | 0 direct; pre-ship gate | 1–2 wks |
| 10 | Chart value cleanups (kill 3-bet bluffs, BB-defend pricing, pot-size value bets) | plausible | +5–12 bb/100 aggregate | days |
| 11 | Fix strategy-pack delivery or formally demote it | plausible | 0 direct; unblocks fleet tuning | days |
| 12 | Rake term in EV formulas + stakes economics | plausible | +1–3 bb/100 | days |

### Why #1 was refuted (important — do not resurrect casually)

Recomputed on the same corpus: 2–4-handed is 320 hands (19.3% of volume), not 31%; 5–7-handed
is −78.6 ±101 bb/100, not break-even; 8–9-handed is −231.5 ±335 — no cliff at 5 players. The
2–4-handed excess is carried by 3 hands < −50bb (−535 of −941), the exact tail bin flagged for
zero-stack-read/rebuy artifacts; excluding <−50bb hands flips BOTH other buckets positive. The
loss is roughly uniform across table sizes. Table-size selection has no data support today.

### Why #6 was refuted (as ranked)

The iso node's "value" tier loses at −7.2/hand vs the junk tier's −6.5/hand — range composition
is not the discriminating variable, which was the fix's entire premise. 13 tail hands < −50bb
carry 90% of the node's loss — the same hands already attributed to calldown/stack-off leaks,
so counting them here double-books loss. The node's real diagnosis waits for per-node
instrumentation (#3) and the simulator (#9).

## Shipped from this swarm — round 2 (2026-08-17, v1.6.0)

**#3 Instrumentation** — decision records now carry `handId` (joins decisions/actions to the
`hand` event's `n`), `alternatives[]` (the per-action EVs the engine always computed and
discarded), `model` (foldEquity + eqCalled behind the chosen aggressive plan), `betToPot`,
`barrels`. Session-start carries `strategyHash` (sha256 of app version + every chart in force,
via `chartFingerprint()`); sessions with different hashes must never share a winrate. Showdown
observation records restored — `commit()` now stashes showdowns before destroying the hand
buffer, fixing the v1.5.0-era regression where `settleHand` read a buffer `observe()` had
already nulled (330 records in old exports, 0 in new ones, silently).

**#5 Size-aware preflop villain range + backstop** — `estimateVillainRange` takes
`raiseToPot`/`raiseNumber`; multiplier 1.0 below 1.3× pot (ordinary opens/3-bets untouched),
lerping to 0.55 at 2×, 0.25 at 3×, floor 0.12; 3-bettors capped at 4% absolute width (pool
3-bets 3.35%). Read blend uses `observed.threeBet` instead of PFR for 3-bettors — wired while
reads are still off so R-1 doesn't flip the bug on later. New chart-CALL backstop: a chart call
of >4.5bb must clear `required − 0.02` vs the narrowed range or fold. Replay: 10/743 preflop
spots change, all CALL→FOLD, the 54s/37bb catastrophe among them.

**#4 Calldown package (a,b,c — (d) deferred)** — continuous bluff discount
`clamp(0.25, 1, 1.25 − 1.1·betToPot)` replacing the 0.75-pot cliff; ×0.6 at 2+ barrels; bluff
share capped ~10% at 3 barrels; flop value-widening capped ×1.55; crowd squeeze (value ×0.8,
bluffs ×0.5 per extra player) ramping in from half pot to full pot — flat application folded
recorded correct calls (JJ 6:1 vs a 20%-pot stab), so small stabs keep their width. New
bluff-catcher barrel gate: at 2+ barrels, ≥4bb, one-pair-or-less, no strong draw, the call must
win ≥60% of the price against the VALUE-ONLY slice or fold. Replay: 12/357 facing-bet spots
change (11 CALL→FOLD all equity-below-price, 1 CALL→RAISE monster), 1/581 free-bet. Caveat: old
sessions carry no barrel counts, so the gate itself is unreplayable on history — it starts
collecting its own evidence via the new `barrels` field. (d) — extending the raise-honesty
overlay to barrels≥2 — deferred until live barrel data exists; the gate covers those spots and
stacking a second class-rule risked the folding-station overcorrection.

**#10a Chart cleanups** — 3-bet bluff tiers cut to `A5s:0.05` token weights (pack machinery
rejects empty ranges; the token keeps the slot overridable), 4-bet chart value-only
(`QQ+, AKs, AKo:0.7`), value 3-bets upsized ×3→×4 IP, ×4→×5 OOP. Replay: 4 dead bluffs die,
13 value 3-bets bigger, nothing else moves. Note: these constants also serve as the *villain*
model for BB raisers — the tightening aligns with the measured 3.35% pool 3-bet rate.

Not done from the list: #7 (EV coherence), #8 (SPRT verdict machinery), #9 (W12 simulator),
#10b–d, #11 (pack delivery), #12 (rake). Next by rank: #8/#9 measurement, then #7.

## Shipped from this swarm — round 1 (2026-08-17, v1.5.4)

**evCall fix** (`shared/poker/odds.ts`): was `equity*(pot+toCall) − (1−equity)*toCall` under a
bet-inclusive pot convention — hero's own call counted as profit on the win branch, putting the
breakeven at toCall/(pot+2·toCall) while `potOdds` (correct) says toCall/(pot+toCall). Both
verifiers confirmed against the file's own convention comments. Replay over all 357 recorded
facing-bet postflop decisions: 26 CALL→FOLD, all in the phantom band (eq within a few points of
requirement); 5 CALL→RAISE/ALL-IN where monsters (made flush, sets) had been flat-calling
because the inflated call EV beat the raise branch; 326 unchanged. One test corrected
(`commitment-gate.test.mjs` "short stacks still get top pair in") — it passed the pre-bet pot,
and the two errors had been cancelling.

## Notable ground-truth findings not in the ranking

- Decision records carry ~37 fields but no `alternatives[]`, no `handId`; showdown observation
  records stopped being written in v1.5.0 (newest session has 0) — regression, part of #3.
- The 0.5 chart-weight gate rounds fractional chart weights to pure 0%/100% — the chart-mixing
  machinery is dead code in effect.
- `bettingRange` narrowing applies to villain #1 only in multiway pots (decision.ts:812 fills
  all villains with the same narrowed aggressor range — comment and behavior disagree; check).
- Many response-model constants (continueValue ladder, 0.7 FE damping, squeeze factors) were
  fitted post-hoc to individual disaster hands — calibration curves (#8) are the systematic fix.
