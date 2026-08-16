# Stack-off forensics

**The +28.6 / −60.8 asymmetry is two different things stacked on top of each other, and neither is hypothesis (a).**
1. **Two of the 57 "stack-offs" are not poker losses at all.** Caba73 session `2026-08-13T01-10-30` hands 20 and 10 book −241.0bb and −99.5bb — **−340.5bb, 47% of the entire reported stack-off loss** — in hands where hero checked a 3bb pot down and where the reader demonstrably swapped hero for villain `btk25` mid-hand.
2. **Nine more are ordinary hands wearing a stack-off's clothes**, admitted by an inflated `heroCommittedBB`; seven of the nine are wins, worth +89.0bb, which is what padded the *win* count to 53%.
3. **Hypothesis (a) is dead.** Hero is the covered player in 87% of wins and 91% of losses — no asymmetry. The residual size difference is p=0.079.
4. **The real finding is hypothesis (b), and it is significant.** On the 46 stack-offs whose books balance, money that went in at **60%+ claimed equity won 54% of the time (claimed 0.81, realised 0.54, z=−3.41, p=0.0003)**.
5. **Root cause is in code, not variance:** `shared/poker/charts.ts:593-605` re-derives the villain range from the *current street's* action only, so a villain who raised into a 3% range is handed a 23% range one street later.

---

## What was computed, and with what

Script: **`C:/Users/Krypt/Desktop/pokerai/scripts/stackoff-forensics.mjs`** (written for this dossier, committed to the repo).

```
node scripts/stackoff-forensics.mjs         --dir-style file list   # all 57, plus the audit
node scripts/stackoff-forensics.mjs --clean <files...>              # the 46 that survive the audit
node scripts/stackoff-forensics.mjs --json  <files...>              # per-hand rows
```

Run over the four clean exports, CrapsCruz713 excluded by omission:

- `C:/Users/Krypt/Desktop/data/krypt-poker-Alnsolis-2026-08-15T15-28-28.json`
- `C:/Users/Krypt/Desktop/data/krypt-poker-Caba73-2026-08-15T04-15-26.json`
- `C:/Users/Krypt/Desktop/data/krypt-poker-eranfuh-2026-08-15T04-59-55.json`
- `C:/Users/Krypt/Desktop/data/krypt-poker-tnofasho-2026-08-15T17-45-20.json`

All four data rules are applied (assistant-mode decisions dropped from strategy stats, phantom rebuy-wins excluded, rebuys never added back). The script reproduces the briefed population **exactly** before doing anything else — `30 won avg +28.6bb, 26 lost avg −60.8bb, 1 zero, net −723.3bb, n=57` — which is the check that the reconstruction is looking at the same hands the roadmap is.

Supporting one-off probes are in the scratchpad (`drill.mjs`, `drill2.mjs`, `ranges.mjs`, `sess.mjs`); their outputs are quoted inline below.

---

## 0. The audit that had to come first

`heroCommittedBB` is not a sum of hero's bets. It is **the high-water mark of the trusted stack's fall from the hand's starting stack** (`electron/system/autopilot.ts:195-202`, written at `:1944`, mirrored into the spot at `:2155`). That makes it exquisitely sensitive to a bad stack read: one garbage-low read books hero's entire stack as committed without hero moving a chip — and `committed / startStack >= 0.4` is precisely the test that admits a hand to the stack-off population.

So the population defines itself by the one field most likely to be wrong. Every decision event carries `stackBB` at the moment it was taken, which gives an independent lower bound on what the hand can have cost. `accountedCommitBB()` computes it: the deepest observed fall from the hand's first read, plus that decision's own outlay.

| verdict | n | net bb | what it means |
|---|---:|---:|---|
| `ok` | 46 | **−471.8** | trail, commitment and result agree |
| `commit-inflated` | 9 | **+89.0** | booked commitment exceeds anything hero put in, *and* the result does not corroborate it |
| `loss-unaccountable` | 2 | **−340.5** | hero booked losing more than hero can have put at risk |

**11 of 57 stack-offs — 35% of the reported −723.3bb — are measurement, not poker.**

### The two unaccountable losses (both Caba73 `2026-08-13T01-10-30`)

**Hand 20, booked −241.0bb.** The complete acted trail is five CHECKs. The pot never exceeds 3bb. Hero's stack reads 273.5 on every decision from preflop to river:

```
preflop CHECK pot=1.5 stack=273.5   hero=8sAd
flop    CHECK pot=3   stack=273.5   board=AsTs7c
turn    CHECK pot=3   stack=273.5   board=AsTs7c4d
river   CHECK pot=3   stack=273.5   board=AsTs7c4d6c
river   FOLD  pot=3   stack=33.5    hero=9hQs   <-- cards changed, stack changed
[obs] showdown MakeMeWinPlz 9hQs board=AsTs7c4d6c
```
The final read's hole cards are `9hQs` — which the showdown observation confirms belong to **MakeMeWinPlz**, not hero. The reader latched onto another seat; the "loss" of 241.0bb is exactly hero's stack (273.5) minus that villain's stack (33.5). You cannot lose 241bb checking a 3bb pot.

**Hand 10, booked −99.5bb.** Same session, same failure. Hero (`Ah2h`) raised to 7.5 preflop and bet 6.25 on `JsJc7d` — about 13.75bb in. The next read shows `hero=JdQc stack=88`, and `[obs] showdown btk25 JdQc` confirms `JdQc` is villain **btk25**. Booked cost: 187.5 − 88 = 99.5bb.

That 21-hand session books −270.0bb, ≈19% of Caba73's entire recorded loss, on two hands neither of which happened.

### The nine inflated commitments (seven of them wins)

| user | session | n | booked commit | result | decisions account for |
|---|---|---:|---:|---:|---:|
| eranfuh | `2026-08-14T23-57-16` | 46 | 281.5 | +7.5 | 7.0 |
| Alnsolis | `2026-08-14T10-01-53` | 24 | 231.5 | +22.0 | 55.0 |
| eranfuh | `2026-08-14T21-18-59` | 16 | 181.5 | +30.5 | 95.5 |
| Caba73 | `2026-08-13T01-31-15` | 25 | 134.0 | −24.0 | 86.1 |
| Alnsolis | `2026-08-14T10-01-53` | 127 | 124.5 | 0.0 | 0.0 |
| Caba73 | `2026-08-13T17-22-33` | 13 | 105.4 | +1.5 | 0.0 |
| Alnsolis | `2026-08-15T01-14-42` | 71 | 101.0 | +43.5 | 39.0 |
| Alnsolis | `2026-08-14T07-22-06` | 6 | 94.5 | +2.0 | 12.5 |
| Alnsolis | `2026-08-14T17-32-34` | 44 | 47.5 | +6.0 | 12.0 |

Two worked examples:

- **Alnsolis `2026-08-14T10-01-53` n=127** — hero holds `8d9d`, CHECKs preflop / flop / turn / river, pot 3bb throughout, stack reads 230.5 on all four decisions, result **0.0**. Booked commitment: **124.5bb**. Nothing happened and the recorder booked half a stack.
- **Alnsolis `2026-08-15T01-14-42` n=71** — hero raises to 24 with `JhJd`, flops a set on `Js5d3s`, shoves 15.5 into a villain with exactly 15.5 behind (`eff=15.5`), wins +43.5. Real commitment 39.5bb. Booked: **101.0bb — hero's entire starting stack.** The click trail is `["Max","Raise"]`; the stack read during the max-slider moment is what gets booked.

This is why the win side looked cheap. Seven ordinary hands with inflated commitment counters entered the population as "stack-offs won", contributing +89.0bb of small results against enormous nominal commitments, dragging the average win down and the win *rate* up.

### The corrected population

```
57 raw : won 30 (53%)  avg +28.6bb   lost 26  avg -60.8bb   net -723.3bb
46 real: won 23 (50%)  avg +32.4bb   lost 23  avg -52.9bb   net -471.8bb
```

Per user (46 real): Alnsolis 18 / −239.0bb, Caba73 23 / −103.5bb, tnofasho 2 / −135.5bb, eranfuh 3 / +6.1bb.

**Stack-offs are 33% of the clean fleet's −1,427.5bb, not 51%.** Another 17.6% of the fleet loss is recorder failure sitting inside the stack-off bucket.

---

## (a) Is hero the covered player? **No. Rejected.**

`effectiveBB` on every decision event is `min(heroStackBB, max(villainStacks))` — `electron/system/autopilot.ts:2088-2090`, mirrored at `electron/system/engine.ts:569`. So `effectiveBB == stackBB` means at least one villain covers hero; `effectiveBB < stackBB` means hero covers the table. This is a direct test and it comes back flat:

| | n | hero stack | effective | eff/stack (mean, median) | hero COVERED |
|---|---:|---:|---:|---:|---:|
| won | 23 | 53.2bb | 47.5bb | 0.96, **1.00** | **20/23 (87%)** |
| lost | 23 | 62.3bb | 60.4bb | 0.98, **1.00** | **21/23 (91%)** |

Hero is the covered-or-equal player in the overwhelming majority of stack-offs — **and equally so whether the hand wins or loses.** The count of hands where hero committed more than the deepest villain could pay (a genuinely capped win) is **10/23 wins vs 10/23 losses**: identical.

There *is* a residual size difference — mean money at risk is 39.9bb in wins and 53.6bb in losses — but it is not the covered/covering mechanism, it is simply "the losses landed in the bigger pots", and it does not survive testing:

```
GAP DECOMPOSITION  raw gap (avg loss - avg win) = 20.5bb
  money-at-risk term (same 0.99 bb-per-bb rate, different risk sizes): 13.5bb = 66%
  payout-rate term (wins pay 0.81/bb vs losses cost 0.99/bb at equal size): 7.0bb = 34%
bootstrap on mean risk (lost - won): 13.8bb, CI95 [-5.2, 33.0], p = 0.079
permutation test, wins reassigned at random:                          p = 0.090
```

Both tests sit the wrong side of 0.05. At n=23/23 the surviving size asymmetry is **indistinguishable from chance**.

> **This changes the Tier-2 priority in the opposite direction from the brief's expectation.** Stack/table selection is not the lever. Do not spend Tier-2 on seat or stack selection on this evidence.

---

## (b) Does hero get in with worse equity than it realises? **Yes — and this is the finding.**

Average equity at commitment is 0.61 in wins and 0.55 in losses; only 3/23 on each side were below `requiredEquity`. Averages hide it. The calibration table does not:

```
calibration — claimed equity vs how often the hand actually won:
  equity 0.0-0.4  n=15  claimed 0.24  actually won  7/15 = 0.47  shortfall -0.22   net  -36.7bb
  equity 0.4-0.6  n= 7  claimed 0.53  actually won  3/7  = 0.43  shortfall +0.10   net -223.7bb
  equity 0.6-0.8  n=12  claimed 0.72  actually won  5/12 = 0.42  shortfall +0.30   net -276.8bb
  equity 0.8-1.0  n=12  claimed 0.91  actually won  8/12 = 0.67  shortfall +0.24   net  +65.3bb
  ALL             n=46  claimed 0.58  actually won 23/46 = 0.50  shortfall +0.08

committed at 60%+ claimed equity: n=24, claimed 0.81, actually won 13 (0.54)  z=-3.41, p=0.0003
   net -211.5bb; the losses inside it total -671.2bb
committed at 70%+ claimed equity: n=20, claimed 0.84, actually won 12 (0.60)  z=-3.00, p=0.0014
   net  -84.8bb; the losses inside it total -528.1bb
```

**The bias is one-directional and it is on the favourites.** Where the model claims hero is behind (0.0–0.4) it *under*-claims by 0.22. Where it claims hero is well ahead (0.6+) it over-claims by ~0.27.

Two things make this stronger than the raw z-score suggests:

- **The comparison is conservative.** "Won" here means `resultBB > 0`, which includes pots won when villain folded. A hand with 85% equity should win *more* often than 85% of the time under this definition, because some of them win uncontested. The 60%+ bucket claims 0.81 and realises 0.54 **including** its free wins.
- **That same effect explains the 0.0–0.4 bucket's negative shortfall** — those are mostly preflop jams winning without a showdown — so the low bucket is not evidence of the model being pessimistic, and it should not be read as offsetting.

### What the losing stack-offs were actually holding

```
Flush                     n=2  -162.5bb      Two pair, As and 7s   n=1   -99.5bb
Overpair, As              n=1  -156.4bb      Pocket Ks             n=1   -97.0bb
Top pair, top kicker      n=2  -134.7bb      Pocket KK             n=1   -91.0bb
Three of a kind           n=2  -100.6bb      Gutshot               n=2   -81.4bb
```

This is a catalogue of **second-best made hands**, not missed draws. That is the fingerprint of a range model that does not condition on villain's willingness to put a stack in.

### The mechanism, traced to code

Reconstructing the four largest accountable losses shows the same defect each time.

**`Alnsolis 2026-08-13T21-50-40` n=89, −99.5bb.** Hero `7hAh`, two pair on `9s Ad 7d 3c Kc`. Villain **raised the flop** — the model correctly narrowed to `"Raised" rangePct=0.031`. One street later the range **reopens**:

```
flop  CALL  eq=0.532  range="Raised"         rangePct=0.031
turn  CALL  eq=0.766  range="Small bet"      rangePct=0.229   <-- 3% reopens to 23%
river BET   eq=0.870  range="Checked river"  rangePct=0.229
      reasons: "Two pair, As and 7s is good 87.0% of the time here - bet for value."
               "SPR is 0.8 - this pot is already committed, so the bet is effectively for stacks."
[obs] showdown ZenZitch Kh As   <-- better two pair, the exact hand the flop raise represented
```

**This is `shared/poker/charts.ts:593-605`.** The selector branches on `streetAggression` — villain's aggression **on the current street** — and intersects a fixed shape against `base`, where `base` is the *preflop arrival* range. The narrowing does not compound: the flop check-raise is discarded the moment the turn begins. The comment at `:575-583` says "Narrows — it does not *replace*", and against `base` that is true; but there is no running range, so across streets it does exactly the replace it warns about.

Fleet-wide, of the street transitions that follow a raise-narrowed (≤10%) range, **4 of 7 reopen to ≥15% and to at least double the previous width**:
```
Alnsolis 2026-08-13T21-50-40 flop→turn : 3.1% ("Raised") reopens to 22.9% ("Caller")
Caba73   2026-08-13T12-41-24 flop→turn : 5.0% ("Raised") reopens to 26.8% ("BB defend")
Caba73   2026-08-14T14-18-23 turn→river: 4.1% ("Raised") reopens to 43.9% ("Checked river")
Caba73   2026-08-14T17-36-15 flop→turn : 4.1% ("Raised") reopens to 22.8% ("17% limps and calls")
```
n=7 is small — see *Not established* below — but three of the four reopenings sit inside losing stack-offs.

**`Alnsolis 2026-08-14T13-51-25` n=40, −132.5bb.** A second, distinct failure: here the range *was* narrowed correctly and the equity against it is still wrong.
```
turn BET  eq=0.858 range="Called a 3-bet" rangePct=0.034   hero Ks Ac, board 2d Ah 7s 9d
turn CALL eq=0.588 range="Raised"         rangePct=0.017   toCall=86  (82%-pot turn raise)
     reasons: "58.8% equity against 2% of hands, and you need 31% to call a 82%-pot bet."
              "14 outs with 1 card to come."
```
Top pair top kicker is credited with 58.8% against a 1.7% range in a 3-bet pot. It is not; that range is sets and two pair. Hero called 86bb.

**`Caba73 2026-08-13T16-42-16` n=1, −100.0bb.** Set of 4s on `5s 4d 8d Kh`, shoved into `K0rbenDalas`'s set of 5s. The reasoning is internally contradictory:
> "Three of a kind is ahead of their betting range 72.4% of the time — raise for value. **Raising still gets called by 100% of it, and you beat that 81% of the time.**"

If 100% of the betting range calls, equity-vs-callers is 72.4% by definition, not 81%. **11/268 such "what continues" claims across the clean files assert the continuing range is *weaker* than the overall range** — backwards, since continuing ranges are stronger. Examples include `Alnsolis 2026-08-14T07-22-06` turn `eq=0.82` reasoned "you beat that 85%", which is hand 30, the −143.0bb loss.

**`Caba73 2026-08-13T12-41-24` n=30, −66.9bb.** Hypothesis (d)'s only real appearance, and it comes with a third defect. Hero `Td Kh`, gutshot on `Qs 2h 9c`, bet-called twice into `Buggi69`'s `KsQh`:
> "44.5% equity against 5% of hands, and you need 30% to call a 75%-pot bet." / "**19 outs with 2 cards to come.**"
> "28.2% equity against 5% of hands…" / "**22 outs with 1 card to come.**"

A gutshot has 4 outs. `shared/poker/strength.ts:118-127` counts **every remaining card that lifts hero's hand category** — pairing a kicker against top pair counts as an "out". **56/195 outs claims across the clean files exceed 15**, including *"31 outs with 1 card to come"* (`Alnsolis 2026-08-13T21-50-40`, flush draw + open-ender) and *"25 outs with 1 card to come"* for a bare flush draw. With one card to come there are 46 unseen cards.

*Caveat, stated plainly:* I traced `strength.outs` through `shared/poker/decision.ts` and it appears only in **reason strings** (`:889, :901, :919, :1032`) and the HUD payload (`:1209`). The implied-odds rescue at `:914` gates on `strongDraw`, not on the outs count. **This defect misleads the human reading the log; I could not show that it moves EV.**

---

## (c) Do the losses arrive by CALL? **Yes, and overwhelmingly on the turn.**

On the 46 real stack-offs:

```
by committing action:                        by committing street:
  CALL    n=11  won 36%  net -257.1bb          turn     n=18  won 50%  net -447.9bb
  ALL-IN  n= 8  won 75%  net -160.4bb          river    n= 9  won 44%  net  -84.1bb
  BET     n=17  won 47%  net  -45.1bb          preflop  n=13  won 54%  net  -38.8bb
  RAISE   n=10  won 50%  net   -9.3bb          flop     n= 6  won 50%  net  +98.8bb
```

- **CALL is 24% of the stack-offs and 54% of the loss.** Committing by calling wins 36% of the time; committing by raising wins 50%.
- **The turn is 39% of the stack-offs and 95% of the loss (−447.9 of −471.8bb).** Turn commitments claim mean equity 0.66 and win 50%, and their average loss (−74.0bb) is triple their average win (+24.2bb).
- Preflop stack-offs are close to free (−38.8bb over 13 hands) despite the lowest mean equity (0.37) — they win uncontested often enough to pay for themselves.
- Hero as preflop aggressor: 38 hands, −350.3bb (avg −9.2). Not the aggressor: 8 hands, −121.5bb (avg −15.2). Directionally worse when passive, but n=8.

**The turn + CALL intersection is the single actionable target.** That is precisely where the reopened-range defect bites hardest: the flop raise gets forgotten exactly one street before the biggest call of the hand.

## (d) Reverse implied odds on draws? **Minor.**

Only 2 of 23 losses committed on a draw (`Gutshot`, −81.4bb combined, 17% of the loss). Flop commitments are the *only profitable* street (+98.8bb over 6 hands). The losing population is made hands that were second-best, not draws that missed. Hypothesis (d) is real but small, and it arrives bundled with the inflated-outs defect above rather than as an independent leak.

---

## Confident vs speculative

**Confident (multiple independent lines of evidence, or directly visible in code):**
- 11 of 57 stack-offs are recorder artifacts worth −251.5bb net; the two loss-unaccountable hands are proven by showdown observations naming the villain whose cards and stack the reader adopted.
- `heroCommittedBB` is a stack high-water mark and inflates to hero's full starting stack on a bad read (`autopilot.ts:195-202`). Confirmed on 9 hands, including one where the click trail is `["Max","Raise"]`.
- Hypothesis (a) is rejected. 87% vs 91% covered is not an asymmetry, and it is measured with the engine's own `effectiveBB`.
- The equity model is overconfident on favourites: 60%+ claimed equity realises 0.54, p=0.0003. This holds under a definition of "won" that is biased *in the model's favour*.
- The turn carries 95% of the real stack-off loss; CALL carries 54%.
- `charts.ts:593-605` keys the postflop range on the current street's aggression against the preflop arrival range, with no running narrowed range. This is read directly from source, not inferred.
- `strength.ts:118-127` counts category improvements as outs, producing 56/195 claims above 15 outs.

**Speculative / not established:**
- **The size of the range-reopening effect.** Only 7 qualifying street transitions exist in the clean data (4 reopen). The *mechanism* is certain from source; the *magnitude* is not measured.
- **That fixing the range model recovers the −471.8bb.** The calibration shortfall proves the model is wrong on favourites; it does not prove how much of the loss a corrected range prevents.
- **The residual money-at-risk asymmetry (39.9 vs 53.6bb).** p=0.079 / p=0.090. Could be real stack-depth selection, could be 46 hands. Do not act on it; re-test at n≈150 stack-offs.
- **Per-user attribution.** tnofasho contributes −135.5bb from **2 hands** and eranfuh +6.1bb from 3. Only Alnsolis (18) and Caba73 (23) have enough to speak individually.
- **The "what continues" contradiction** appears in 11/268 claims. I did not trace which function produces that figure or whether it feeds the chosen action.

**Could not determine:**
- **Villain stack sizes per seat.** Decision events carry `seats`/`villains` as *counts*, not a seat array; `opponents[]` carries behavioural stats (`vpip`, `maxBetBB`) but **no stack**. `effectiveBB` — `min(hero, deepest villain)` — is the only stack information in the export, so hypothesis (a) is tested against the *deepest* villain, not the specific villain hero got all-in against. In multiway pots the two can differ. Adding per-seat stacks to the decision event would close this.
- **Whether hero's all-in was called or folded to.** No event records it. `resultBB > 0` conflates showdown wins with fold-equity wins, which is the main soft spot in the calibration table (and, as argued, biases it toward exonerating the model).
- **Which villain hero was all-in against in multiway pots** — showdown observations are recorded only for players who show.
- **Whether Caba73 session `2026-08-13T01-10-30` is broadly corrupt or just holds two bad hands.** Its mid-hand card-flip rate (14%) is inside the normal range for these files (0–17%, mostly the 4s settle-grace boundary bleed), and its `foldOnly-broken` count is 0/14, so it passes the existing corruption test. The two hands are condemned on their own trails, not on a session-level statistic.

---

## Recommended reordering of Tier-2

1. **Fix the recorder before any more baseline hands.** `heroCommittedBB` needs a floor tied to observed bets, and the seat/hero-cards read needs a mid-hand lock (`resolvePosition` already locks position on `cardsKey` at `autopilot.ts:2065-2072` — hero's *identity* needs the same treatment). Until then the stack-off audit measures the reader on 1 hand in 5.
2. **Carry the narrowed villain range across streets** (`charts.ts:593-605`). Highest-confidence strategy fix, aimed squarely at the turn, which is 95% of the loss.
3. **Re-derive equity against the range that continues, not the range that arrived**, and fix the contradiction where "what continues" scores weaker than the overall range.
4. **Do not** spend Tier-2 on stack or table selection. Hypothesis (a) was tested directly and is flat.
5. Fix `strength.outs` to count outs to *the best hand*, not category lifts — log honesty, low EV priority.
