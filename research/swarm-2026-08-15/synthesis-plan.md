# Synthesis plan — what to do next

**Date:** 2026-08-15. **Supersedes** `research/tier2-roadmap.md` as the ranking document.
**Provenance:** 8-agent swarm, dossiers in this folder. Every number below is attributed to the
dossier that computed it; where two dossiers disagree, §3 adjudicates explicitly.

**Correction to a premise this project has carried in writing for weeks:** these are almost
certainly **Stake Cash** tables, not Gold Coin. Every `session-start` in all five exports records
decimal blinds (0.01/0.02, 0.05/0.1, 0.1/0.2); Stake.us GC ring games run whole-number blinds from
100/200 up, SC ring games run from 0.01/0.02 (`dossier-pool-exploit.md` §1.1). SC redeems at
1.1 SC = 1 USD. The tables are **raked at 7%**, and the bot is paying an estimated **11.6 bb/100**
of it (§1.3, same dossier) which no line of code models. The inference is from denominations alone —
no currency field is recorded — so the first instrumentation item is to record one. But every
"it's free play, none of this matters" argument in the project's documents should be treated as
suspended until that field says otherwise, and the same dossier notes Stake's terms prohibit
automated play and third-party trackers outright. That is a decision for the owner, not a research
finding, but it should be made knowingly rather than by inheritance.

---

## 0. Candid assessment: where the bot actually stands

**We can now tell one thing we could not tell yesterday: the bot is losing, and it is not noise.**

The brief's own framing — "2,762 hands, −51.7 bb/100, CI95 ±146, statistically we cannot tell a
winner from a loser" — is wrong, and two dossiers killed it independently.
`scripts/fleet-report.mjs:262` hardcodes `sd = 3920` (39.2 bb/hand) with the comment *"the working
figure from the roadmap"*. It was never computed. Measured on the clean subset, per-hand sd is
**11.77 bb/hand** (`dossier-measurement.md` §0.1, `dossier-pool-exploit.md` §5.3 — same number,
two scripts, two agents, no coordination). 39.2 is approximately CrapsCruz713's sd (44.69), the file
the standing data rules say to exclude. 11.77 bb/hand = 117.7 bb/100, which is an entirely ordinary
NLHE standard deviation; 392 bb/100 was never plausible.

With the real sd:

| | briefed | measured |
|---|---:|---:|
| CI95 at n=2,755 | ±146 bb/100 | **±44 bb/100** |
| 95% interval around −51.7 | [−198, +94] | **[−96, −8]** |
| P(observe ≤ −51.7 \| true = 0) | ~24% | **1.1%** |
| hands for ±25 bb/100 | ~94,500 | **8,516** |
| hands for ±10 bb/100 | ~590,000 | **53,224** |

**The bot is a statistically significant loser at conventional thresholds.** Every point of the 95%
interval is negative. That is bad news about the bot and very good news about the project: the
sample-size wall this roadmap has been planning around for weeks does not exist. 8,516 hands is
about 58 hours on four instances, not months.

Three things follow, and they should be said plainly.

**(a) The headline number itself is convention-dependent and nobody owns the discrepancy.**
`fleet-report.mjs` says −51.7 bb/100; a straight sum of `resultBB` over the identical rule-filtered
hands says **−80.5**. The entire 29 bb/100 gap is eranfuh, whose 11 pre-R-1 sessions get the last
running `netBB` substituted for the per-hand sum (`fleet-report.mjs:185-193`). Three of four users
reconcile to 0.1 bb/100 (`dossier-measurement.md` §0.2). A disagreement the size of every
intervention in the old roadmap sits inside the project's own reporting. Both conventions are
defensible; publishing one number is false precision.

**(b) The gap to break-even is ~52–80 bb/100, and roughly 12 of it is rake nobody modelled.**
`grep -rni rake electron/ src/` returns zero hits. To *net* zero the bot has to beat the humans by
~11.6 bb/100 gross; to net +5 it needs +16.6 gross. The realistic ceiling for this pool, calibrated
against published 2NL reference points, is **+3 to +15 bb/100 net**, with 15 being elite and rarely
sustained (`dossier-pool-exploit.md` §5). Pluribus beat elite pros by 4.8 bb/100. Nothing here
should be scoped against a fantasy number.

**(c) What we still cannot tell is whether any specific fix helps.** Every intervention below is
mechanism-confirmed and magnitude-unvalidated. The corpus is a mixture of at least two strategies —
**890 of 2,762 clean hands (32%) ran with `useOpponentReads` ON** in violation of the standing
record-only rule (`dossier-engine-audit.md` §5.5) — and no strategy hash exists, so no two sessions
are provably comparable. That is fixable in an afternoon and gates everything else.

**Verdict:** not profitable, demonstrably, for the first time. The leak is now decomposed rather
than mysterious, and the decomposition says the money is *not* mostly where the previous roadmap
put it. The binding constraint is no longer sample size — it is that the project cannot yet
evaluate a change, because it has no offline harness, no strategy hash, and a recorder that
fabricates ~19% of its flagship statistic.

---

## 1. The central question: what explains the stack-off asymmetry?

**Answer: three different things, and the one the brief hypothesised is dead.**

The briefed object — 57 stack-offs, 30 won at +28.6bb, 26 lost at −60.8bb, net −723.3bb, 51% of the
fleet loss — does not survive audit.

### 1.1 About a fifth of it never happened

`heroCommittedBB` is not a sum of hero's bets. It is the **high-water mark of the trusted stack's
fall from the hand's starting stack** (`electron/system/autopilot.ts:195-202`). One bad stack read
books hero's entire stack as committed without hero moving a chip — and `committed/startStack ≥ 0.4`
is precisely the test that admits a hand to the stack-off population. **The population defines
itself by the field most likely to be wrong.**

`dossier-stackoff-forensics.md` §0 audits all 57 against an independent lower bound built from the
`stackBB` on each decision event:

| verdict | n | net bb | |
|---|---:|---:|---|
| books balance | 46 | **−471.8** | real hands |
| commitment inflated | 9 | **+89.0** | ordinary hands, inflated counter; **7 are wins** |
| loss unaccountable | 2 | **−340.5** | hero booked losing more than hero could risk |

The two unaccountable hands are proven, not inferred. Caba73 session `2026-08-13T01-10-30` hand 20
books **−241.0bb** — 33% of the entire raw stack-off loss — on a trail of five CHECKs in a pot that
never exceeded 3bb, where the final decision's hole cards are `9hQs` and a showdown observation in
the same session confirms `9hQs` belongs to villain **MakeMeWinPlz**. The reader latched onto
another seat; the "loss" is exactly hero's stack (273.5) minus that villain's (33.5). Hand 10 in the
same session is the same failure against villain `btk25`, worth another −99.5bb.
`dossier-engine-audit.md` reached the same conclusion independently from a different angle (frozen
`potBB`, frozen `stackBB`, `eff` reading 126 against a 273.5 stack) and also recommends excluding it.

The nine inflated commitments are the other half of the illusion, and they explain the *win rate*:
seven of them are wins with tiny real results and enormous nominal commitments (e.g. Alnsolis
`2026-08-15T01-14-42` #71 — a set of jacks shoved 15.5bb into a villain with 15.5 behind, won
+43.5, booked as a **101.0bb** commitment because the stack read during the `["Max","Raise"]` click
is what gets recorded). Padding the win column with cheap hands is what produced both the 53% win
rate and the small average win.

**Corrected population: 46 stack-offs, 23 won (50%), avg +32.4 / −52.9, net −471.8bb.**
Stack-offs are **33% of the clean fleet loss, not 51%.** A further 17.6% of the fleet loss is
recorder failure that has been sitting inside the stack-off bucket for two roadmaps.

### 1.2 Hypothesis (a) — the covered/capped-win artefact — is directly tested and rejected

`effectiveBB` on every decision is `min(heroStackBB, max(villainStacks))`
(`autopilot.ts:2088-2090`), so `effectiveBB == stackBB` means somebody covers hero. On the 46 real
stack-offs:

| | n | hero COVERED | win-capped (eff < stack) |
|---|---:|---:|---:|
| won | 23 | 20 (87%) | 10/23 |
| lost | 23 | 21 (91%) | 10/23 |

Identical on both tests. The residual money-at-risk difference (39.9bb in wins vs 53.6bb in losses)
fails a bootstrap at **p=0.079** and a permutation test at **p=0.090**. At n=23/23 it is
indistinguishable from chance (`dossier-stackoff-forensics.md` §a).

`dossier-commitment-theory.md` §3 independently rejects the same hypothesis from theory: cash-game
chips are linear, ICM is tournament-only, both players risk `min(stacks)` in any all-in, and there
is no risk premium for being covered. Its measured split leans the *opposite* way (hero's 10
covering stack-offs average −47.2bb against −5.4bb for the 47 covered).

**Do not build covered/covering logic. Do not spend a Tier on stack or table selection on this
evidence.** Both an empirical test and a theory argument say no, from two agents who did not talk.

### 1.3 What is actually left, after both corrections

The real −471.8bb has a consistent fingerprint that three dossiers found separately:

- **It is the turn.** 18 of 46 commitments are on the turn and they carry **−447.9 of −471.8bb
  (95%)**. Flop commitments are the only *profitable* street (+98.8bb over 6).
  (`dossier-stackoff-forensics.md` §c; `dossier-commitment-theory.md` §9 gets −411.4bb on the turn
  from a different partition of the raw 57.)
- **It is medium-to-strong claimed equity, not weak.** Money in at **60%+ claimed equity won 54% of
  the time against a claimed 0.81 (z=−3.41, p=0.0003)**. Independently, the 18 stack-offs in the
  **50–75%** claimed band netted **−730.0bb** and won 7/18 = 38.9% against a 63.2% claim
  (binomial p=0.031). These are largely the same hands seen through two partitions.
- **It is second-best made hands, not missed draws.** The loss column is Flush −162.5, Overpair
  −156.4, TPTK −134.7, sets −100.6, two pair −99.5, KK −97.0/−91.0; draws are 2 hands and −81.4bb.
  A bare made flush at **92.8% mean claimed equity** lost across 4 hands. That is the signature of a
  model with no notion of nut-ness (`strength.ts:226-233` returns bare "Flush"/"Straight"/"Full
  house") committing against ranges that only continue with better.
- **It is multiway.** 31 of the raw 57 were multiway and carry −686.5 of −723.3bb; heads-up
  stack-offs are approximately break-even over 26 hands (`dossier-engine-audit.md` §2).

And the code paths that let it happen are all read directly from source:

| defect | file:line | what it does |
|---|---|---|
| commitment gate is call-only | `decision.ts:563`, `:892`, `:915` | 54 of 57 stack-offs had hero as **aggressor**; exactly 1 as caller. The gate fired 41 times in 4,391 decisions, every time a fold on the call side. It is standing at the door nobody uses. |
| chart raise clamps to whole stack | `decision.ts:408`/`:441` + `odds.ts:94`/`:115` | `target` is already capped at `eff`, so the anti-jam guard assigns the jam to itself. **Reproduced on today's build: TT 3-bets 97.5bb of a 97.5bb stack; KK 4-bets 88.5 of 88.5.** |
| postflop BET branch has no commitment concept at all | `decision.ts:1021-1058` | never reads `committedBB`. 23 recorded actions risked 40%+ of stack through it. |
| band keys on depth, not SPR | `decision.ts:297-311` | median **flop SPR is 8.4** (set-or-better territory under every published table) while the gate cheerfully commits one pair at 40–100bb depth. `spr` is computed at `:748` and used for one draw exception and one HUD string. |
| the regex admits the #1 trap class | `decision.ts:300`, `:306` | `/^(Overpair\|Top pair)/` matches `"Top pair, weak kicker"`. |
| range narrowing does not compound across streets | `charts.ts:593-605` | branches on the **current street's** aggression against the **preflop arrival** range. A villain who check-raised into a 3.1% range is handed 22.9% one street later. 4 of 7 qualifying transitions reopen; 3 sit inside losing stack-offs. |
| `passiveInstead` calls off a stack on raw pot odds | `autopilot.ts:1815-1834` | reached exactly when a villain is already all-in; re-consults neither `commitFloor` nor `commitBandOk`. |

### 1.4 So: is the framing of the existing tier2-roadmap wrong? Yes, in two ways.

**Wrong in magnitude.** "Stack-offs are 51% of the loss" is 33%, and a fifth of the raw figure is
the recorder measuring itself. Its headline numbers were computed on data that included the corrupt
file *and* on an uncorrected `heroCommittedBB`.

**Wrong in rank, which matters more.** `dossier-diffuse-loss.md` establishes that the *other* loss —
the one the old roadmap called diffuse and deprioritised — is neither diffuse nor small. Strip the
±15bb tail (54 hands whose net is **+380bb** of pure variance) and the remaining **2,441 hands run
−40.6 bb/100 ±10**, reproducing independently in all four users (Alnsolis −36.6±17, Caba73
−36.6±15, eranfuh −61.2±26, tnofasho −76.4±51). That is a 4σ signal on 2,441 hands. The stack-off
finding rests on 46. **The best-measured loss in this dataset is the one nobody was working on.**

The unified accounting, on `dossier-diffuse-loss.md`'s 2,552 binned hands (−1,335.0bb, −52.3 bb/100),
with the forensics correction applied:

```
recorder artefacts inside the stack-off bucket   -251.5   (19%)   <- not poker
real stack-offs (46)                             -471.8   (35%)
non-stack-off |result| >= 15bb tail              +380.0  (-28%)   <- variance, both directions
core: 2,441 hands, |result| < 15bb               -991.7   (74%)
                                                 -------
                                                 -1335.0
```

and inside the core:

```
A  cold preflop folds, no chips in       1,812 hands   -265.5   (blind bleed, -10.9 bb/100)
B  invested preflop, folded preflop        152 hands   -339.2
D  reached flop, gave up                    83 hands   -241.0
E  reached turn, gave up                    61 hands   -230.8
F  reached river, gave up                   46 hands   -216.0
C+G everything that did not fold           285 hands   +301.9
                                                       -------
B+D+E+F = 342 hands (14%) = -1,027.0bb = 104% of the core loss
```

**342 hands where hero bought a pot and abandoned it eat 38% of every voluntary chip the bot
wagers, and account for the entire core loss.** If that line were merely break-even the fleet would
be a winner. Rake (~11.6 bb/100) cuts across all of these numbers rather than adding to them — a
rough split of the core is blinds ≈ −11, rake ≈ −10 to −12, strategy residual ≈ −18 bb/100. That
split is arithmetic-by-inspection, not a computed result; **computing it properly is a half-day job
and it materially changes how much strategy improvement is even required.**

### 1.5 The synthesis nobody dossier reached alone

Three dossiers report apparently contradictory things about the equity model:

- `dossier-action-audit.md` §4.5: the strong end is **calibrated** — claimed 70–80% realises 80.0%,
  claimed 90%+ realises 86.2%, over all hands hero never folded.
- `dossier-stackoff-forensics.md` §b: claimed 60%+ realises **0.54**, p=0.0003 — on stack-offs.
- `dossier-commitment-theory.md` §2.3: whole-sample calibration p=0.30 (fine), medium band p=0.031
  (broken).

They are all correct, and together they are the finding: **the equity model is calibrated on
average and badly overstated conditional on a stack going in.** That is exactly what a model that
does not condition on villain's *willingness to commit* produces. The engine has the machinery —
`equityWhenCalled` at `decision.ts:761`, the `jam`/`raise` narrowing flags at `:706-712` — and
`commitBlocked` at `:822-823` does not use it, pricing instead against pot odds plus 0.03, with a
+0.05 escape hatch that let a deep TPTK call off 132.5bb at a claimed 59%.

**The one-line statement of the leak: the bot puts stacks in on the turn, multiway, with the
second-best made hand, priced against the range that arrived rather than the range that continues,
through a code path the commitment gate does not inspect.** Every part of that sentence is
independently sourced above.

---

## 2. Ranked work

Ordered by (confidence × expected value) ÷ cost. Everything in Tier 0 and Tier 1 is a code defect
read directly in source or a reporting error verified by arithmetic — none of it requires believing
a strategy argument.

### Tier 0 — Reporting and recorder. Nothing else is measurable until these land.

**W1. Compute sd instead of hardcoding it.**
*Change:* `scripts/fleet-report.mjs:262` — replace `3920` with the sd of the filtered hand set.
*Why:* the project has been planning against an 11× variance overestimate. Every sample-size gate in
`tier2-roadmap.md` §2.3/§3 is sized wrong, and the "we can't tell" verdict that framed this swarm is
an artefact of it.
*Measure:* CI95 at n=2,755 should print ±44, not ±146.
*Falsifier:* none — this is arithmetic on data already in hand. Two agents got 11.77 independently.
*Cost:* minutes.

**W2. Stop the recorder fabricating stack-offs.**
*Change:* (a) floor `heroCommittedBB` at the sum of hero's observed outlays rather than trusting the
stack high-water mark (`electron/system/autopilot.ts:195-202`, written `:1944`, mirrored `:2155`);
(b) lock hero's seat identity mid-hand the way `resolvePosition` already locks position on
`cardsKey` (`autopilot.ts:2065-2072`); (c) emit a per-hand integrity flag when the trail cannot
account for the booked result.
*Why:* 11 of 57 stack-offs (−251.5bb net, 35% of the reported loss) are measurement. Two hands, one
of them the largest single loss in the corpus, are provably another player's cards and stack.
*Measure:* re-run `scripts/stackoff-forensics.mjs --clean` on the next 1,000 hands; the
`commit-inflated` + `loss-unaccountable` count should go to ~0.
*Falsifier:* if the audit verdicts persist at the same rate after the fix, the failure is upstream in
`stakeTable.ts`'s stack read, not in the commitment tracker.
*Cost:* ~1 day. **Do not bank another baseline before this lands** — today the stack-off audit
measures the reader on one hand in five.

**W3. Make sessions comparable: `strategyHash` on `session-start`.**
*Change:* git SHA (or content hash) of `decision.ts` + `charts.ts` + the fetched strategy pack, per
`dossier-measurement.md` M3.
*Why:* 32% of the clean corpus ran with `useOpponentReads` ON — reads feed `estimateVillainRange`
via `charts.ts:530-562`, so those hands were played by a different engine. Without a hash, no A/B in
this project is defensible, including every comparison already published.
*Measure:* every session records it; the corpus partitions cleanly.
*Falsifier:* none.
*Cost:* hours.

**W4. Record the fields that close the open questions.**
*Change:* on the decision event, `villainStacksBB[]` (the vector `effectiveBB` was derived from) and
the **played** action alongside the solved one. On the hand event, a `handSummary`: `finalBoard[5]`,
`finalPotBB`, `wentToShowdown`, `heroSawShowdown`, `showdownCards[]`, per-seat `committedBB`,
`blindPostedBB`, table capacity, true seat. On `session-start`, a currency field.
*Why:* each one closes a "could not determine" that appears in two or more dossiers. Villain stacks
settle the multiway effective-stack question outright (`dossier-engine-audit.md` §2, the cheapest
instrumentation change available). Played-vs-solved action fixes every fold rate in this swarm being
understated (`decision.action` is the *solved* action; 63/4,328 diverge, 49 of them CALL→FOLD).
`heroSawShowdown` makes WTSD/W$SD computable at all — today 422 of 491 showdown observations land on
hands hero folded preflop, so the entire showdown dimension is void. Table capacity and true seat
un-void the position dimension: `decision.seats` is the count of **live players**, not table size
(it exceeds `session-start.seats` in 47/64 sessions and drops mid-hand 41% of the time), and
`position` is effective position within that reduced set, so at `seats=9` the only labels that ever
appear are UTG/UTG1/UTG2/LJ/HJ — **zero CO, BTN, SB or BB**. Every per-position P&L cut ever
published from this data is an artefact.
*Measure:* the dimensions become computable.
*Falsifier:* none. Cost is ~300 B/hand.
*Cost:* ~1.5 days.

**W5. Reconcile the two accounting conventions.**
*Change:* report the fleet number under both conventions, or exclude pre-R-1 sessions from the
headline entirely.
*Why:* −51.7 vs −80.5 on identical hands, the whole gap being one user's 11 old sessions
(`fleet-report.mjs:185-193`).
*Measure:* the two numbers agree, or the doc says which is being quoted.
*Falsifier:* none.
*Cost:* hours.

### Tier 1 — Code defects. Verified in source, one-directional, cheap.

**W6. The edge floor turns solved CALLs into FOLDs.** *(highest confidence-per-byte in the swarm)*
*Change:* `electron/system/autopilot.ts:1367` — `const chosen = passive.action === 'CALL' ? 'FOLD' : passive.action;`
*Why:* inside the confidence floor the rule declines a call rather than taking it, forfeiting dead
money the equity comparison already counted. It never converts a fold into a call, so the error
never cancels. Measured: 49 occurrences, **all 49 were +EV calls**, 76.5bb ≈ **3 bb/100**.
*Measure:* the skip-event stream stops producing CALL→FOLD conversions; recorded fold rates rise
(they are currently understated by exactly these 49).
*Falsifier:* if the 49 were priced against a pot that the double-count era inflated — but
`requiredEquity == toCall/(pot+toCall)` holds on **3,315/3,315** decisions, so the pricing input is
clean. I could not construct a scenario in which this change is negative.
*Cost:* one line, plus deciding what the floor *should* do (probably: take the passive action,
including calling).

**W7. Chart raises clamp to the whole stack; the anti-jam guard is a no-op.**
*Change:* `shared/poker/decision.ts:408` and `:441` — the guard `if (size >= eff && …) size = target`
is vacuous because `target = clampBet(…, eff)` is already capped at `eff` (`odds.ts:94-100`), and
`commitSize` (`odds.ts:115`) escalates anything leaving less than `0.6 × potAfter` behind. Cap chart
raises at a real multiple of the open (3–4×) independent of the stack, and gate any raise ≥ 60% of
`eff` through the commitment band.
*Why:* **reproduced on today's build** — TT 3-bets 97.5bb of a 97.5bb stack facing a 21.5bb open;
KK 4-bets 88.5 of 88.5 (= Alnsolis #85, −91bb). Recorded fleet instances include eranfuh's QJs
clamping a chart 3-bet into a **153.5bb call-off**, and 4 deep "X 3-bets here" jams netting −74.7bb
with both completed hands losing the full stack.
*Measure:* no raise exceeding 60% of effective stack outside `JAM_PREMIUM` and the short-stack jam
charts; the `commit-paths.mjs` ≥90%-of-stack raise list goes empty.
*Falsifier:* if the deep jams turn out to be correct spots badly labelled — but two agents rated all
four as errors on poker grounds, and the two with recorded results lost their full stack.
*Cost:* half a day. **Add the missing tests while you are there:** `tests/commitment-gate.test.mjs`
has no case with `toCall: 0`, no case with `villains > 1`, and no case asserting a chart raise
cannot clamp to the whole stack. All three holes line up exactly with the findings.

**W8. `equityWhenCalled` models every villain as continuing.**
*Change:* `decision.ts:761-770` fills **all** `villains` slots with `model.continuing` — the same
`new Array(villains).fill(...)` mistake that was already fixed on the calling side at `:736-738` and
left here.
*Why:* this is the best available mechanism for the passivity that `dossier-diffuse-loss.md` and
`dossier-action-audit.md` both document. In a 5-way pot it models five opponents each holding a
continuing range, which makes hero's own bets look catastrophic. And **58.2% of flop decisions are
multiway**. The dose-response is right there in the data: flop c-bet **50.4% at 4–6 handed vs 21.8%
at 7–9 handed**; AF flop 0.47 at 7–9 handed. Fix: model each villain as continuing with probability
`1 − foldEquity` rather than assuming all do.
*Measure:* multiway c-bet frequency rises toward the heads-up figure; the 7–9-handed AF gap narrows.
Offline: replay the frozen corpus and count how many CHECKs become BETs.
*Falsifier:* if multiway c-bet frequency does not move, the passivity is coming from somewhere else
(candidates: `foldEquity` damping at `response.ts:357`, or the confidence floor). Cheap to test
before shipping.
*Cost:* half a day. **Highest-leverage single strategy line in Tier 1.**

**W9. `passiveInstead` calls off a stack on incremental pot odds.**
*Change:* `autopilot.ts:1815-1834` — `decision.equity >= decision.requiredEquity` with no
`commitFloor`, no `commitBandOk`, no `commitBlocked`.
*Why:* it is reached from `availableAction` (`:1798-1800`) and the size-undialable branch (`:1323`),
i.e. **exactly when a villain is already all-in** — the stack-off spot. A gate-blocked hand routed
through a raise comes out the other side as a call for stacks.
*Measure:* count of stack-committing actions taken through this path (currently unmeasured; instrument it).
*Falsifier:* if the path turns out to be unreachable in practice, it is free to fix anyway.
*Cost:* hours.

**W10. Extend the commitment gate to the paths that actually commit.**
*Change:* `decision.ts` — the raise branches at `:875`/`:884` are evaluated *before* the call branch
at `:892`, and the checked-to-hero BET branch at `:1021-1058` never reads `committedBB` at all.
*Why:* **54 of 57 stack-offs had hero as the aggressor; exactly 1 as caller.** The gate fired 41
times in 4,391 acted decisions and every single one was a fold on the call side. 23 recorded actions
risked 40%+ of stack through the ungated BET path — including Alnsolis `2026-08-13T21-50-40` #89, a
57bb river value bet with 93.5bb behind and 39.5bb already in, reasoned "87.0% of the time … bet for
value" against a range the model had only subtracted AA/KK from.
*Measure:* the gate's fire count by branch; stack-off rate per 100 hands (halving is detectable at
**2,240 hands**, 80% power).
*Falsifier:* if gating the aggressive paths costs more in forgone value bets than it saves — which is
exactly what the offline simulator (W12) exists to answer. **Do not ship this one blind.**
*Cost:* 1–2 days including the tests.

**W11. Board pairs labelled as hero's own pair.**
*Change:* `shared/poker/strength.ts:200-214` — add the `usesHoleCards` guard that the
`category > TWO_PAIR` branch eleven lines above already has.
*Why:* 206/1,429 postflop decisions (14.4%) have a paired board hero did not contribute to; 75
(5.2%) get a `"Top pair"`/`"Overpair"` prefix. `6s2d` on `9dAh7c9s5h` is labelled "Second pair, top
kicker" at 1% equity. The label is **regex-tested to gate real decisions** at `decision.ts:300`,
`:306` and `:835`.
*Why it is ranked here and not higher:* the agent who found it checked honestly and found it in only
**3 of 57 stack-offs** (−27.5bb, against −695.8bb for the other 54) and explicitly declined to claim
it as the cause. These are *permission* gates, not triggers — the equity check still has to pass
independently, and the equity engine gets these spots right (0–23% on the examples). Fix it because
it is two lines and it poisons every future statistic keyed on `handLabel`, not because it is the leak.
*Measure:* zero postflop decisions where `handLabel` claims a pair hero does not hold.
*Falsifier:* none.
*Cost:* two lines.

**W12. Build the offline duplicate-deal simulator.** *(parallel track; start it now)*
*Change:* a table engine (deal, post, betting rounds, side pots, showdown) seating `decide()` — which
is already a pure function bundled at `tests/.build/poker.mjs` — against scripted opponents
calibrated to the measured pool. Play every deal twice with seats rotated so card luck cancels.
*Why:* live throughput is **36.5 hands/hour/instance** measured across 107 runs. 8,516 hands is 233 h
single-instance. A 100k-hand duplicate run is <1 h on 8 cores. **Live play is 100–1,000× slower per
unit of statistical information.** Nothing in Tier 2 can be evaluated without this, and half of
Tier 1 should be validated on it before shipping.
*Measure:* verdict latency per candidate change, and reproducibility to the chip under a fixed deck seed.
*Falsifier / limit, stated loudly:* it measures the bot against *your model of the pool*, not the
pool. It cannot find leaks the opponent model does not contain. **Treat its absolute bb/100 as
meaningless; use only differences between candidate strategies, and require live corroboration on
the frequency panel before any improvement claim.**
*Cost:* 2–3 days. Calibrate opponents from the 320-villain book in §2.2 of `dossier-pool-exploit.md`
(VPIP 24–32 / PFR 13–18, 3-bet 3.3%, median flop bet 0.40× pot, limpers in 31% of pots), not from
the free-play folklore.

### Tier 2 — Strategy. Real evidence, but validate on W12 before shipping.

**W13. Give the bot a 3-bet defence range.** *(cheapest strategy change available)*
*Change:* the `vs3b:call` and `vs3b:4b` chart slots **already exist** (`charts.ts:240-326`) and the
pack channel ships range notation with `:0.5` mixed-frequency weights today
(`ranges.ts:68-100`) — so this is a **server-side change in hornbotv2's `scout-strategy.ts` with
zero client release**, per the standing memory note.
*Why:* fold-to-3-bet is **77.9%** (`dossier-diffuse-loss.md`, 53/68) and **78.1%**
(`dossier-action-audit.md`, 75/96) — two agents, two denominators, same answer, against a 50–60%
benchmark. Cost: **−230.7bb = 23% of the core loss from 2.2% of hands**, at an average of **4.35bb
already invested** before folding. Meanwhile the pool 3-bets only **3.3%**, so the ranges hero is
folding to are strong-but-narrow and hero's opens are being harvested by anyone who noticed.
*Measure:* fold-to-3-bet toward 55–60%. **Note the denominator:** ±5pp needs ~242 3-bet-facing
spots ≈ **7,200 hands**. Do not gate on it at a 2,000-hand checkpoint; use the simulator for the
fast read and live play for the direction.
*Falsifier:* if the pool's 3-betting range is genuinely nutted (possible at 3.3% frequency), defending
wider loses money. The simulator can test this against a 3.3%-frequency, tight-range opponent
directly — do that first.
*Small-sample warning:* n=68 spots. The direction is safe (CI floor 68% is still above the benchmark
ceiling); the −230.7bb figure carries ordinary small-sample slop.

**W14. Give the big blind a 3-bet range.**
*Change:* the `vsr:BB:3b-value` / `vsr:BB:3b-bluff` slots exist. Server-side.
*Why:* **BB PFR 4.9% against a BB VPIP of 29.9% — a 25-point gap.** The bot defends the blind almost
exclusively by flat-calling. An opponent can open the button relentlessly knowing the BB will never
punish. Rake interacts favourably: "no flop no drop" means preflop-only pots are typically unraked,
so blind-stealing and re-stealing are worth strictly more than an un-raked model thinks.
*Measure:* BB PFR toward 10–14%; VPIP/PFR gap by position.
*Falsifier:* if flat-calling wins more against this specific pool's post-flop passivity. Testable
offline.
*Caveat:* the `position` field is effective position among live players, not seat (see W4), so this
measurement is only trustworthy once table capacity and true seat are recorded. Until then, use the
`BB` label as a proxy and know it is one.

**W15. Isolate limpers.** *(largest measured pool leak; needs new chart slots)*
*Change:* new chart slots for limped-pot isolation (open large over limpers, 4bb + 1bb per limper,
wider than a standard RFI in position). **This one needs a client release** — there are only 17 chart
slots and all are two-player-shaped; **nothing exists for limped pots, multiway cold-calls, squeezes
or isolation raises**, and limp/multiway preflop contexts are **45.5%** of preflop decisions.
*Why:* **30.9% of hero's preflop spots already contain a limper**; the median open hero faces is
3.5bb with a p90 of 9bb. This is not a studied preflop pool. Preflop is 67.5% of live decisions and
is the only place free multiway strategy exists — the world has no free multiway postflop solver,
and even GTO Wizard's postflop solving stops at 3 players.
*Measure:* isolation-raise frequency in limped pots; net bb/100 in pots hero enters over a limper.
*Falsifier:* if the limpers are limp-3-betting traps. The opponent book can answer this: check the
limpers' PFR and their fold-to-c-bet.
*Cost:* client slot plumbing (~2 days) + server ranges. **Best effort-to-coverage ratio in the
prior-art survey**, and it is the item that most directly attacks the buy-and-abandon line, since
raising instead of limping-behind changes who has initiative on the flop.

**W16. Index commitment on flop SPR, and kill the weak-kicker admission.**
*Change:* `decision.ts:297-311` — replace the depth ladder in `commitBandOk` with a flop-SPR ladder,
snapshotted at the first flop decision (`sprOf` already exists at `odds.ts:36`). Require
`!/weak kicker/` in every band at or above SPR 2. Delete or restrict the `+0.05` escape hatch at
`:822-823` and raise the `commitFloor` cushion from +0.03 for committing calls.
*Why:* median flop SPR is **8.4** (p25 4.1, p75 15.6) — set-or-better territory under every published
band table — while the current gate commits one pair at 40–100bb depth. The 1/4/13/40 SPR ladder is
geometry, not folklore: with pot-sized bets, stacks are exactly all-in after 1/2/3/4 bets at exactly
those SPRs. The fleet's five one-pair stack-offs cost **−426.7bb**, and the worst single hand in the
corpus is a "Top pair" with a middle kicker.
*Measure:* stack-offs below two-pair at flop SPR > 6 → zero. That is a count metric and it is
detectable at ~2,240 hands.
*Falsifier:* the R2 band table in `dossier-commitment-theory.md` §7 is a **synthesis** of one
training site's table tightened by GTO Wizard worked examples, not solver output. If the bot's win
rate on committed pots falls after the change, the bands were too tight. The specific numbers are
the least-evidenced part of that dossier and its author says so.
*Prerequisite:* the same dossier could not confirm the commitment gate is even **live** in the 1.4.1
build the fleet ran — `decision.ts` mtime (08-13 16:20) postdates the only local build (08-12 23:07),
and 34 of 57 stack-offs are later. **Somebody with the shipped binary must confirm this before any
of §1.3's gate findings are treated as a post-mortem rather than a forecast.**

**W17. Add nut-ness to made hands.**
*Change:* `shared/poker/strength.ts:226-233` returns bare `"Flush"` / `"Straight"` / `"Full house"`.
Add a `nutness` field (nuts / second-nuts / weak) by enumerating better completions; nut-ness exists
today only for *draws*.
*Why:* four made-flush stack-offs at a **92.8% mean claimed equity** netted −82.2bb, the worst single
one losing 143.0bb at 82% claimed. An engine that thinks a flush is 92.8% to win and loses half of
them does not know what the nuts is. Underfulls and low-end straights are the same class.
*Measure:* claimed-vs-realised calibration on category ≥ 4 commitments.
*Falsifier:* n=4 flushes and n=2 straights. **This is the weakest-evidenced item in Tier 2 by
sample size** — it is here because the mechanism is certain from source (the field simply does not
exist) and the fix is self-contained, not because 4 hands proved anything.

**W18. Carry the narrowed villain range across streets.**
*Change:* `shared/poker/charts.ts:593-605` — the selector branches on the **current street's**
aggression and intersects a fixed shape against the **preflop arrival** range. There is no running
narrowed range, so a flop check-raise is discarded the moment the turn begins. The comment at
`:575-583` says "narrows — it does not replace"; against `base` that is true, and across streets it
does exactly the replace it warns about.
*Why:* it is aimed squarely at the turn, which is 95% of the real stack-off loss, and at the
"second-best made hand" fingerprint. The worked case: hero calls a flop raise correctly narrowed to
3.1%, then on the turn the range reopens to 22.9%, hero's two pair reads 76.6%, and villain turns
over the exact better two pair the flop raise represented.
*Measure:* range width should be monotone non-increasing within a hand across streets, given
continued villain aggression.
*Falsifier / honesty:* the *mechanism* is certain (read in source); the *magnitude* is not. Only **7**
qualifying street transitions exist in the clean data, of which 4 reopen. Three of the four sit
inside losing stack-offs, which is suggestive and nothing more.
*Cost:* this is the most invasive change in the plan — it changes the range object's lifetime.
Rank it here, not higher, because of that. Validate on W12.

**W19. Postflop aggression and sizing.**
*Change:* raise c-bet frequency; build a check-raise; add sizes above 75% pot; repair or remove the
mixing guards.
*Why:* the structural absences are stark and multiply-sourced. Check-raise **2.6%** (6/232 spots
where hero checked *and then faced a bet*); when checked into, the bot calls 51.3% and folds 46.1% —
its checking range is fully capped and has no raise in it. Bets only **29.1% ±4.6** of flops it is
free to bet. AF by street runs flop 1.20 → **turn 0.97** → river 1.97, which gives up on the street
where fold equity is highest and fires where it is lowest. Only three postflop sizes exist
(33/50/75%), **no overbets ever**, and the river is the most 33%-weighted street (49.1%) — exactly
backwards. And the sizing is a hand-strength tell: median per-opponent equity by button is
46.0 / 62.5 / 82.7%, with a 75% bet meaning >60% equity 77.5% of the time. Mixing, which would hide
it, fires on **5 of 4,328 acted decisions** against a configured `mix.maxFrequency` of 0.3, with the
recorded reason `"no alternative passed the guards"` — probably a bug, and worth its own hour.
*Measure:* WWSF (currently **32–34%** against a 45–48% reference, on n=415–518, the compact statement
of the whole problem); c-bet by street; AF turn.
*Falsifier:* against a pool that folds to c-bets only ~49%, more betting is not automatically better.
Test on W12 with a fold-to-bet-calibrated opponent before shipping.
*Sequencing note:* **do W8 first.** If the multiway equity pessimism is what suppresses betting,
several of these frequencies correct themselves and tuning them by hand first would double-count.

**W20. Model the rake.**
*Change:* rake-adjust pot odds and the marginal-call thresholds; add "no flop no drop" awareness.
*Why:* 7% capped, binding on only 15.4% of pots, ~11.6 bb/100 measured, and the codebase contains
zero references to it. Three concrete consequences: marginal small pots are worth ~7% less than the
model thinks; big pots are relatively cheaper because the cap binds, which cuts *against* the bot's
current tightness; and preflop-only pots are unraked, so stealing is worth more than modelled.
*Measure:* net bb/100 in small pots.
*Falsifier:* if the currency/rake inference in §0 is wrong (no currency field exists — this rests on
blind denominations), the whole item evaporates. **Record the currency field (W4) before building
this.**

### Tier 3 — Do not do these, and why

- **Covered/covering or stack-selection logic.** Rejected empirically (87% vs 91%, p=0.079/0.090)
  and theoretically (cash chips are linear; ICM is tournament-only). Two agents, two methods.
  *But note the distinction:* `effectiveStackBB = min(hero, max(villain))` is still **wrong multiway**
  as an exposure denominator (`autopilot.ts:2088`, `engine.ts:569`; `decision.ts` never sees
  `heroStackBB`). Fixing that formula is not covered/covering logic — it is a bug — and W4's
  `villainStacksBB[]` is what will let you size it.
- **A heads-up postflop solver-table pipeline.** `botResearch.md:69` and `algo-solver.md:3` both
  recommend it as the ceiling-raiser. Measured: only **21.2% of live decisions are heads-up**, only
  **41.8% of flop decisions**, and a HU postflop table set reaches **16.4% of live decisions**.
  Months of Rust pipeline for a sixth of the decision load, mostly on streets where less money moves.
  This reverses the earlier recommendation and it is one of the clearest results in the swarm.
- **A Slumbot leaderboard chase.** Heads-up only, equilibrium opponent, wrong game. Useful once, as
  a sanity floor ("do we lose catastrophically to a competent HU opponent?"), never as a score.
- **AIVAT.** Needs explicit villain strategies, which do not exist against anonymous humans. Its
  hero-only degenerate form buys ≲20% variance for weeks of work, and the 2026 pathologies paper
  (arXiv:2605.14261) shows a value function fitted on the data it then evaluates can certify
  contradictory conclusions at p < 10⁻⁷³. Given this project's history of retro-fitting corrections
  to data, that is a live risk.
- **All-in EV as a headline.** 14 of 2,755 hands contain a played ALL-IN; perfect luck-adjustment of
  them removes **13.9%** of variance and saves 1,183 hands out of 8,516. Record the fields (W4);
  skip the estimator. Stack-offs, by contrast, carry **60.9%** of total variance from 2.1% of hands.
- **LLMs.** Best frontier model on the GTO Wizard Benchmark: **−16 ± 3 bb/100** over 5,000 hands.
  No LLM won. It is a benchmark genre, not a technology.

---

## 3. Where the dossiers disagree, and how I am calling it

**3.1 sd = 39.2 vs 11.77.** `dossier-measurement.md` and `dossier-pool-exploit.md` both measure
11.77 from independent scripts. **11.77 wins decisively** — 39.2 was never computed and is
approximately the excluded corrupt file's sd. Consequence: the "we cannot tell a winner from a
loser" premise that framed this entire swarm is false.

**3.2 Is the covered-player hypothesis dead?** `dossier-stackoff-forensics.md` tests it directly and
rejects it. `dossier-engine-audit.md` argues effective stack **is** the best code-level explanation
of the asymmetry. **These are not the same claim and both survive.** Forensics tested *covered-ness*
(does someone cover hero, and does it differ between wins and losses — no, 87% vs 91%). Engine-audit
identified a *formula* defect (`min(hero, max(villains))` bounds the wins and understates the losses
*in multiway pots*). The data supports the second: multiway stack-offs carry −686.5 of −723.3bb while
heads-up ones are approximately break-even. **Call: no covered/covering strategy logic; yes to fixing
the multiway exposure denominator; record `villainStacksBB[]` so the question can be settled rather
than argued.**

**3.3 Direction of the covering effect.** Forensics finds no frequency asymmetry (10/23 vs 10/23);
commitment-theory finds hero's 10 covering stack-offs average −47.2bb against −5.4bb covered.
**Both can be true** — equal frequency, different size — and that is exactly what the multiway
formula bug predicts. n=10 either way. Neither should be acted on directly.

**3.4 "The equity model is calibrated" vs "the equity model is overconfident".** Resolved in §1.5:
calibrated unconditionally, overstated conditional on a stack going in. Not a contradiction; it is
the finding.

**3.5 The claimed "units mismatch" between `equity` and `requiredEquity`.**
`dossier-action-audit.md` §4.2 calls it the central finding: `equity` is P(hero beats every remaining
opponent) while `requiredEquity` is a heads-up pot-odds number, and comparing them is a units error.
**I do not think that is right, and this matters because it changes what to fix.** In a multiway pot,
P(win the whole pot) *is* the correct pot equity, and `toCall/(pot+toCall)` *is* the correct
break-even for a call that closes the action, regardless of how many players are in. They are
dimensionally consistent. The genuine defects hiding behind that framing are two, and both are real:
(i) `villains` preflop counts **everyone still dealt in**, most of whom will fold — so the model
prices against seven opponents who are about to muck (`decision.ts:523-528`, `autopilot.ts:2080`);
(ii) `equityWhenCalled` fills *all* villains with the continuing range (W8). The dose-response
`dossier-action-audit.md` measures preflop is also confounded: preflop equity is **not a decision
input** (`decision.ts:511-512` says so explicitly), and `dossier-diffuse-loss.md` §7a shows that
"more villains" is nearly synonymous with "earlier effective position", so the falling preflop play
rate is substantially a chart/position tautology. **Call: keep W8 (postflop, real, one-directional),
fix the preflop `villains` semantics as a correctness matter, and drop the "units mismatch" framing.**

**3.6 "Postflop folds are individually correct."** `dossier-diffuse-loss.md` §3 reports only 3 of 202
folds were +EV, concluding the fold threshold is not the bug and the leak is upstream. **This
negative result is weaker than it looks**, because it is scored against the engine's own equity — the
same self-referential flaw `dossier-measurement.md` §3.2 flags in its own EV-loss score. If W8's
multiway pessimism is real, those folds are being priced against an equity number that is biased low
in exactly the spots being tested. **Call: the "upstream, not the threshold" conclusion is probably
right (the passivity evidence is independent and overwhelming) but the supporting test does not
establish it. Re-run it against an external reference range after W8.**

**3.7 Pooled VPIP/PFR vs 6-max benchmarks.** `dossier-diffuse-loss.md` compares pooled 19.9/14.8 to
6-max bands; `dossier-action-audit.md` and `dossier-pool-exploit.md` both show **only 16% of hands
are 6-handed** (seats span 2–9). **Call: the framing dossier wins.** Broken out, the bot scales
correctly (HU 40.2/33.3, 3-handed 30.4/22.9, 4–6 handed 22.9/16.6, 7–9 handed 14.7/11.0). At a true
6-max table VPIP is fine and **PFR is the leak**. The conditional findings (WWSF, c-bet, fold-to-3-bet,
check-raise) survive because they are conditioned on reaching the spot — though c-bet must be split
by table size or it will false-flag.

**3.8 The sub-40% all-ins: 11 or 5?** Counting convention. `dossier-action-audit.md` counts every
committing action (36 jams, 11 under 40%); `dossier-engine-audit.md` counts labelled ALL-INs (5).
**They agree on the substance**: the sub-40% statistic is an artefact of preflop equity being
computed against N copies of one range with `villains` counting everyone dealt in, and most of these
are correct short-stack jams that the push/fold charts make *despite* the equity model reading −8 to
−42bb. **The chart is saving the bot from its own numbers.** The real bug they both isolate is the
deep chart-3-bet clamping to all-in (W7). **Call: retire the "26.8% of all-ins go in under 40%
equity" statistic. It measures the logger.**

**3.9 Free-play swamp vs ordinary micro pool.** `dossier-pool-exploit.md` measures 320 villains /
17,349 villain-hands: VPIP 23.8 / PFR 12.7 hand-weighted, bimodal (30% of *players* are VPIP ≥ 35%
but only 18% of *hands*; half of hands come from VPIP ≤ 20% players). **Call: this is a normal-to-soft
micro pool, not a no-fold-em swamp.** The free-play playbook ("never bluff, value bet everything") is
calibrated to a pool that does not exist here. Caveat honestly flagged by that dossier: the tracker
reads c-bet at 33.6%, which is implausible and proves it under-detects aggression, so true pool VPIP
is somewhat higher than 23.8 by an uncalibrated amount.

---

## 4. Knowable now vs needs more hands

**Knowable now, from data already on disk — no new hands required:**

- The bot is losing, significantly (§0).
- 11 of 57 stack-offs are recorder artefacts, with two of them proven by showdown observations naming
  the villain whose cards the reader adopted.
- Hypothesis (a) is rejected.
- The core loss is −40.6 bb/100 ±10 and reproduces in all four users.
- 342 hands of buy-and-abandon carry 104% of the core loss.
- Every code defect in Tier 0/1 — all read in source, one reproduced live on the current build.
- Rake is ~11.6 bb/100 and unmodelled (subject to the currency inference).
- Which dimensions are void: position, table size, showdown, per-hand blind attribution.

**Needs more hands, with the honest denominators** (from `dossier-measurement.md` §4 — note these
are *denominators*, not hand counts, which is where the old roadmap's gates went wrong):

| statistic | converges at | in hands |
|---|---|---|
| VPIP / PFR ±5pp | 250 trials | **~250 hands (7 h single instance)** |
| WTSD, saw-flop | ~1,000 | ~1,000 |
| stack-off rate halving (80% power) | 2,240 hands | **2,240 (15 h on four instances)** |
| c-bet ±5pp | 377 spots | **~4,650** |
| fold-to-3-bet ±5pp | 242 spots | **~7,200** |
| realized bb/100 ±25 | — | **8,516 (58 h on four)** |
| realized bb/100 ±10 | — | 53,224 |

**Cannot be known from live play at any realistic sample, and needs the simulator instead:** whether
any individual change in Tier 2 is positive. A +5 bb/100 improvement needs ~109,000 hands to separate
from −5 at 80% power. That is 3,000 hours of live play. It is under an hour offline. **This is the
single strongest argument for W12 and it is why W12 outranks every Tier 2 item.**

---

## 5. The measurement plan that makes the next round decisive

**Gate 0 — before a single new baseline hand:** W1, W2, W3, W5 land. `useOpponentReads` is off and
verified per session. `npm run check:session` passes (standing precondition). If the recorder still
fabricates commitments, stop; the flagship statistic is unmeasurable.

**Gate 1 — 500 hands, build integrity only.** Per session: `sum(resultBB) == netBB`; single
`chipsPerBB`; `heroCommittedBB` present and floored; `strategyHash` present; `villainStacksBB[]`
present; `requiredEquity == toCall/(pot+toCall)`. **Halt on any mismatch** — this failure mode has
burned the project three times and it just cost 19% of the flagship number.

**Gate 2 — 2,500 hands, the fast panel.** VPIP/PFR **split by table size** (converged at 250);
WTSD/saw-flop; stack-off count per 100 with the corrected definition and the audit verdicts printed
alongside; the buy-and-abandon partition (B+D+E+F as a share of voluntary chips) — that last one is
the most sensitive single line in the whole dataset and it converges fast because it uses 14% of
hands, not 2%.

**Gate 3 — 8,500 hands, the profitability verdict.** Realized bb/100 under **both** accounting
conventions, CI95 ±25. This is now reachable in ~58 hours on four instances, which is the genuinely
new possibility this swarm opens. It is not reachable at all under the old sd.

**Continuous, offline:** W12 duplicate-deal deltas for every candidate change; the frozen
4,276-decision replay corpus for divergence; the EV-loss score **rescored against a frozen, git-hashed
external reference range** rather than hero's own equity. The self-referential version already
converges 77× faster than winrate (per-hand sd 1.34 vs 11.77) and already separates users at
non-overlapping CIs where bb/100 cannot — but 88% of its charged loss is preflop-scored-on-pot-odds,
which is not a real leak; **the honest number today is the 2.4 bb/100 postflop figure over 25 charged
decisions.** Fix the reference and it becomes the project's primary fast metric.

**Ship gate per change:** replay corpus clean → simulator delta positive at 100k duplicate hands →
frequency panel unchanged outside the intended stat → EV-loss score not worse. All four.

**What counts as an improvement claim:** the −EV stack-off count strictly lower at non-overlapping
Poisson CIs, **or** postflop EV-loss lower at 95% over ≥2,000 hands. Neither is a profitability
claim. Only Gate 3 is.

**Freeze the reference before you look at the data.** The 2026 AIVAT-pathologies result is not
academic here: a value function fitted after seeing the evaluation set can be made to certify
contradictory conclusions. Git-hash it, then start the run.

---

## 6. Findings that could evaporate

Listed so that nobody quotes them in six months as settled.

- **The residual stack-off size asymmetry** (39.9 vs 53.6bb at risk): p=0.079 / p=0.090 on 23 vs 23.
  Re-test at n≈150 stack-offs. Do not act on it.
- **The range-reopening magnitude** (W18): 7 qualifying transitions, 4 reopen. Mechanism certain from
  source, magnitude entirely unmeasured.
- **The deep chart-jam bug** (W7): 4 hands, −74.7bb. But it is *reproduced live on the current build*,
  which makes the mechanism certain even though the money figure is anecdotal.
- **Fold-to-3-bet cost** (−230.7bb): n=68 spots. Direction safe, magnitude slop.
- **Nut-ness** (W17): 4 flushes, 2 straights. The field genuinely does not exist in source; that is
  the argument, not the sample.
- **The SPR band table** (W16): a synthesis of one training site's table tightened by worked examples.
  No solver output backs the specific rows. The `+0.10` cushion is calibrated from this pool's
  24-point overstatement on 18 hands and should be re-measured after 1,000 more.
- **tnofasho (39 hands) and eranfuh's anomalies.** tnofasho contributes 2 of the 46 stack-offs and
  −135.5bb. eranfuh's postflop profile (c-bet flop 18.2%, AF flop 0.39) is far more passive than
  Caba73's (52.9%, 1.50) **on the same v1.4.1**, and nobody could explain it. That unexplained
  divergence is itself a reason to suspect the corpus mixes builds — see W3.
- **The currency and rake inference.** From blind denominations only. If wrong, W20 evaporates and
  the achievable-winrate arithmetic shifts.
- **The pool profile.** The tracker demonstrably under-detects aggression (c-bet 33.6% is not a real
  number). True pool VPIP is higher than 23.8 by an unknown amount.
- **Whether the commitment gate shipped at all in 1.4.1.** Unresolved. If it did not, §1.3's gate
  findings are a forecast rather than a post-mortem — the theory conclusions are unchanged, but the
  claim that "the gate guards the wrong door" would need re-checking against what actually ran.
- **`committedBB` is missing on 23.7% of acted decisions** (every session ≤ 2026-08-13T20:50). If the
  field was absent from the `Spot` and not merely from the recorded snapshot, telescoping-commitment
  detection was **disabled** on a quarter of the corpus, which would change the interpretation of the
  gate's 41 firings. Someone should grep who populates it in `autopilot.ts`.

---

## 7. So what does "best free poker bot in the world" actually require?

Two honest observations from the prior-art survey, and one conclusion.

**The bar is unfalsifiable in either direction.** No free 6-max bot publishes a winrate.
`dickreuter/Poker` (GPL, 2.4k stars) is the same architecture class — scrape, Monte Carlo equity,
tuned thresholds — and publishes nothing. Slumbot is the only genuinely strong free bot in existence
and it plays a different game. There is nothing to beat, only something to *demonstrate*.

**The rarest asset this project has is not the engine — it is the dataset.** 2,762 clean hands with
per-decision equity, requiredEquity, pot, stack, position, opponent snapshots and solve time is more
measurement than any free bot project has ever published. The entire eight-dossier analysis above was
possible only because that data exists.

**Therefore the strategic answer is: become the free bot that can prove a number.** Not the one with
the most sophisticated solver — the multiway postflop problem is at the commercial research frontier
and no free tooling exists for it. The differentiators actually available are (a) a measured,
defensible, published winrate on a defined pool, (b) mixed-frequency chart play rather than fixed
thresholds, which the pack channel already supports today, (c) equity realization, which exists in
crude form at `decision.ts:606-640`, and (d) not spewing stacks. The bot has (b) and half of (c).

The sequence that gets there is the one above: **fix the instrument (W1–W5), fix the defects that are
free (W6–W11), build the thing that lets you evaluate a change at all (W12), and only then spend
effort on strategy (W13–W20).** The current gap to break-even is ~52–80 bb/100 with ~12 of it rake.
That is large, but for the first time it is decomposed, the decomposition points at 342 hands of
buy-and-abandon rather than at 46 coolers, and the sample size needed to check the answer is 8,500
hands rather than 94,500.

There is also roughly **900 ms of unused compute per decision** — measured `solveMs` is mean 23.5 ms,
p99 59 ms against a ~1 s budget, with zero decisions over 350 ms. Whatever gets built, latency is not
the constraint and never was.

---

*Dossiers synthesised: `dossier-stackoff-forensics.md`, `dossier-diffuse-loss.md`,
`dossier-action-audit.md`, `dossier-engine-audit.md`, `dossier-commitment-theory.md`,
`dossier-pool-exploit.md`, `dossier-prior-art.md`, `dossier-measurement.md` — all in this folder,
each with its own reproducible scripts. This document changes no source file.*
