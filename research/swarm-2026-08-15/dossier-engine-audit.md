# Engine audit

*Swarm 2026-08-15 · code review of `shared/poker/` + `electron/system/` against the
fleet's stack-off asymmetry (30 won avg +28.6bb / 26 lost avg −60.8bb) and the
sub-40%-equity all-ins.*

## Summary (5 lines)

1. **The commitment gate guards one door out of three.** It only ever fires on a
   CALL (`decision.ts:563`, `decision.ts:892`/`915`). In the clean fleet subset
   **54 of 57 stack-offs had hero as the aggressor and exactly 1 was a call** —
   the gate is standing at the door nobody uses. It fired 41 times in 4,391 acted
   decisions, every single time producing a fold on the call side.
2. **A chart raise clamps to the whole stack and nothing prices it.** `clampBet`
   caps the raise target at `eff`, so the JAM_PREMIUM escalation guard
   (`decision.ts:408`, `decision.ts:441`) is a no-op whenever the *sizing formula
   itself* exceeds the stack. Reproduced on today's build: **TT 3-bets to 97.5bb
   of a 97.5bb stack** facing a 21.5bb open.
3. **`effectiveStackBB` is a heads-up concept applied to multiway pots**
   (`autopilot.ts:2088-2090`, `engine.ts:569` — `min(hero, max(villains))`).
   31 of 57 stack-offs were multiway and they carry **−686.5bb of the −723.3bb**;
   multiway losses average −72.9bb against heads-up losses of −37.8bb. This is
   the single best code-level explanation of the win/loss asymmetry.
4. **Hero's raise is priced against a different, friendlier villain than hero's
   call** (`decision.ts:776-793` uses the arrival range; the call at
   `decision.ts:679-746` uses the board-ranked, jam-narrowed betting range).
   Aggressor-side EV is systematically the optimistic one.
5. **The sub-40% all-ins are mostly a measurement artifact.** All 5 acted
   all-ins under 40% equity were preflop short-stack jams at 6.75–14.75bb, and
   preflop equity is computed against N copies of one range (`decision.ts:523-528`)
   with `villains` counting *everyone still dealt in* — 5 of the 5 were multiway.
   The real preflop leak is elsewhere: the ungated stack-sized chart raise.

---

## 1. How the bot decides to commit a large fraction of stack

**The threshold.** `shared/poker/decision.ts:253`
```
const COMMIT_TRIGGER_FRAC = 0.4;   // :253
const COMMIT_MIN_BB = 25;          // :260
```
`commitCall` is computed identically preflop (`:327-328`) and postflop
(`:648-649`):
```
committed + toCall >= COMMIT_MIN_BB && committed + toCall >= 0.4 * max(1, startEff)
```
where `committed = spot.committedBB ?? 0` and `startEff = eff + committed`.

**It is applied to the hand's TOTAL, not the action's increment** — correct, and
`committedBB` is fed from the same tracker that writes `heroCommittedBB`
(`autopilot.ts:2155`, tracked at `autopilot.ts:706`). Good.

**But `commitCall` is only ever consulted on a call:**

| path | file:line | gated? |
|---|---|---|
| preflop CALL | `decision.ts:563` `if (action === 'CALL' && commitCall)` | yes |
| preflop RAISE (3-bet / 4-bet / squeeze) | `decision.ts:391-457` | **no** |
| preflop jam charts | `decision.ts:366-390` | **no** (by design, short stacks) |
| postflop CALL | `decision.ts:892`, `:915` (`!commitBlocked`) | yes |
| postflop RAISE / ALL-IN facing a bet | `decision.ts:875`, `:884` | **partly** — see §5 |
| postflop BET with nothing to call | `decision.ts:1021-1058` | **no** |

The ordering matters: `commitBlocked` is computed at `decision.ts:822-823` but the
raise branches at `:875` and `:884` are evaluated *before* the call branch at
`:892`, so a spot the gate has already judged un-callable can still be raised.

The only commitment-flavoured checks on the aggressive side are:
* `decision.ts:852` — `!(commitRaise && !bandOk && raisePlan.eqCalled < 0.45)`,
  disabled entirely whenever `commitBandOk` returns true;
* `decision.ts:867-868` — the deep semi-bluff-jam guards (these look sound; a
  hand-built 70bb draw-jam is correctly refused by them today);
* `decision.ts:962` — `if (size >= eff && eq < 0.5) continue`, the only thing
  standing between a checked-to-hero spot and a stack-sized bet. `eq` there is
  computed against the *arrival* range (no bet to narrow on), which is the
  friendly one.

**Measured reach of the gate** (`research/swarm-2026-08-15/gate-reach.mjs`):
```
acted decisions: 4391
  with a committedBB field: 3349 (76.3%)   <- 23.7% of decisions ran with committed = 0
  of those, committedBB > 0: 996
  commitment gate fired:     41            <- all on the CALL side, all -> FOLD
  honest-raise overlay fired: 2
```
23.7% of acted decisions carry no `committedBB` at all (older clients: every
Caba73 session before 2026-08-13T17, all of eranfuh's early ones). On those the
gate saw `committed = 0` and could only trigger on a single ≥25bb call.

**Single actions that risked 40%+ of the effective stack**
(`research/swarm-2026-08-15/commit-paths.mjs`):
```
  through a CALL/RAISE facing a bet (gate-eligible path): 49
  through a BET with nothing to call (no gate at all):    23
```

---

## 2. Effective stack: the engine knows a villain stack, but the wrong one

Both spot builders agree, and both are heads-up reasoning:

* `electron/system/autopilot.ts:2088-2090`
  ```ts
  const effectiveStackBB = villainStacks.length
    ? Math.min(table.heroStackBB, Math.max(...villainStacks))
    : table.heroStackBB;
  ```
* `electron/system/engine.ts:569` — identical.

`villainStacks` is every live opponent, so `eff` is **hero's stack capped by the
deepest opponent at the table** — not by the opponent hero is actually playing
against, and not by hero's exposure to the field.

`decision.ts` uses `eff` and *never* `heroStackBB` (grep: `heroStackBB` appears
in the `Spot` interface at `:53` and nowhere else in the engine). So:

* **Sizing** (`clampBet`/`commitSize` at `odds.ts:94`, `:115`), the **jam charts**
  (`decision.ts:356`, `shoveRange` at `charts.ts:368`), the **trigger**
  (`0.4 * startEff`), the **band** (`commitBandOk(strength, startEff, …)` at
  `:297`) and the **price** (`commitFloor(toCall, pot, eff)` at `:283`) are all
  denominated in a number that is only correct heads-up.
* Multiway, hero's *exposure* is bounded by hero's own stack against the union of
  villains, while hero's *upside* against any one villain is bounded by that
  villain's stack. `min(hero, max(villains))` is the upper bound of the wins and
  understates the losses. **That is exactly the shape of the observed
  asymmetry.**
* A worked case: Caba73 `2026-08-13T01-10-30` hand #20 acted on `eff = 126`
  while `stackBB = 273.5`, and the hand booked **−241bb** — nearly twice the
  "effective" stack the engine believed was at risk. (This hand is also a
  data-integrity outlier; see §Flags.)

Measured split (`stackoff-anatomy.mjs`):
```
heads-up at the big spot   n= 26  net=  -36.9bb  won 15 avg 25.3  lost 11 avg -37.8
multiway at the big spot   n= 31  net= -686.5bb  won 15 avg 32.0  lost 16 avg -72.9
eff === stack (covered)    n= 42  net= -328.1bb  won 22 avg 28.4  lost 20 avg -47.7
eff <  stack (hero covers) n= 15  net= -395.2bb  won  8 avg 29.1  lost  7 avg -89.8
```
Heads-up stack-offs are approximately break-even (−36.9bb over 26 hands). **The
entire stack-off deficit is multiway**, and it is worst in exactly the rows where
`eff` was set by somebody else's stack.

Also note the comment/code mismatch at `autopilot.ts:1279-1281`: "everything that
can still be won or lost **against the shortest opponent**" — the value it uses
is the deepest. Cosmetic today, but it is the belief the shove path is written
under.

---

## 3. Where `.equity` comes from

`shared/poker/equity.ts`. Exact enumeration heads-up with ≤1 card to come
(`:127-135`, budget 400k combos), Monte Carlo otherwise (`:149`), xorshift32 RNG
(`:54`), time-budgeted (`:150`).

| call site | iterations | budget | villain model |
|---|---|---|---|
| preflop headline (`decision.ts:523`) | `simIterations ?? 6000` | 120ms | N copies of one `estimateVillainRange` |
| preflop commit-gate re-solve (`:565`) | ≥2000 | 120ms | `PREFLOP_COMMIT_RANGE` = AA,KK,QQ,JJ,AKs,AKo (`:267`) |
| postflop headline (`:740`) | `simIterations ?? 15000` | 350ms | villain 0 = board-ranked betting range, everyone else the arrival range (`:736-738`) |
| equity-when-called (`:763`) | ≥3750 | 120ms | **all** villains filled with `model.continuing` (`:767`) |

**Facing a large bet the range estimate is reasonable** — arguably the best part
of the engine. `bettingRange` (`response.ts:134`) re-ranks the arrival range by
what each combo *makes on this board*, `jam` and `raise` flags collapse the bluff
share to ≤0.3 (`response.ts:175`), and `decision.ts:706` sets `jam` whenever
`toCall >= 0.9·eff` or the call is a commitment. The pot-odds identity
(`requiredEquity == toCall/(pot+toCall)`) holds on 3,315/3,315 decisions.

Two caveats:

* **Preflop equity is not a decision input and should not be read as one**
  (`decision.ts:511-512` says so explicitly). It fills `villainRanges` with
  `villains` copies of the same range, and `villains` counts everyone still
  dealt in (`autopilot.ts:2080`, `:2125`) — 6 and 8 in recorded hands. AA reads
  25.6% (Caba73 `2026-08-13T01-31-15` #37, 8 villains). **Every "sub-40% all-in"
  in the dataset is one of these.**
* `equityWhenCalled` (`:761-770`) fills *all* villains with the continuing range —
  the same `new Array(villains).fill(...)` mistake that was fixed on the calling
  side at `:736-738`, kept here. It makes hero's own bets look worse multiway,
  which partly offsets the damped `foldEquity` at `response.ts:357`.

### The five sub-40% all-ins, in full
```
Alnsolis preflop eq=18.5% req=22% villains=5 eff=12    | 77  | re-jam chart
Alnsolis preflop eq=14.8% req=42% villains=5 eff=14.5  | AQo | re-jam chart, 10.5bb to call
Caba73   preflop eq=38.8% req=15% villains=2 eff=13.3  | AQo | re-jam chart
Caba73   preflop eq=23.9% req=40% villains=4 eff=14.75 | AKs | Jam 13bb chart
Caba73   preflop eq=18.0% req=40% villains=3 eff=6.75  | A3o | Jam 7bb chart
```
Three are textbook short-stack jams. Two are the **re-jam path**
(`decision.ts:364`, `:376-390`): at `eff <= 15` facing a raise, the jamming range
is `union(threeBet, call)` from the vs-raise chart — *everything the chart would
have continued with*, jammed. AQo putting 14.5bb in for a 10.5bb call needs 42%
and had 14.8% by the engine's own (multiway-deflated) number. The re-jam range
should at minimum be the value half; it is currently the whole continuing range.

---

## 4. Aggressor vs caller: the asymmetry is in the code, twice

**(a) Two different villains in one decision.** When hero faces a bet:
* the CALL is priced on `eq` from `decision.ts:740`, which uses `bettingExpansion`
  — board-ranked, jam-narrowed, bluffs discounted to 0.3;
* the RAISE is priced by `plan()` at `decision.ts:776-793`, which calls
  `modelResponse({ villain: villainRange, … })` — the **arrival** range, narrowed
  only by the coarse chart rules in `estimateVillainRange` (`charts.ts:594-601`).
  `raisePlan.eqCalled` therefore contains hands that would never have bet.

So `evR` is computed against a friendlier opponent than `evC`, and the branch
order (`:875` `canRaiseForValue && evR > evC`) compares them directly. Every
comparison between raising and calling in a big pot is tilted toward raising.

**(b) `plan()` also understates the raise's own size.** `decision.ts:812`
```ts
const raisePlan = plan(raiseTo, pot, betToPotRatio(raiseTo - toCall, pot + raiseTo), …)
```
`betToPotRatio(x, potIncludingBet)` subtracts `x` from the pot (`odds.ts:28-32`),
so the ratio comes out as `(raiseTo − toCall) / (pot + toCall)` — and `pot`
already contains villain's bet. Villain's bet is counted twice in the
denominator, the modelled bet looks smaller than it is, `continueBar`
(`response.ts:218`) is lower, and the raise gets credited with a wider calling
range. (Direction here is conservative for `foldEquity`, optimistic for
`eqCalled`.)

**(c) Confidence.** `decision.ts:1186-1191` floors decisiveness at 0.5 for
BET/RAISE/ALL-IN; a call's decisiveness is the raw equity-to-price margin. The
edge floor (`autopilot.ts:1357`) can therefore decline a marginal call but never
an aggressive line. Default `minConfidence` is 0.1 (`shared/types.ts:453`), so
this rarely bites — but it is the same tilt again.

**Measured** (`stackoff-anatomy.mjs`):
```
all                           n=57  net=-723.3bb  won 30 avg 28.6  lost 27 avg -58.6
hero aggressor (BET/RAISE/AI) n=54  net=-606.3bb  won 29 avg 25.3  lost 25 avg -53.6
hero caller (CALL top)        n= 1  net= 124.0bb
```
After dropping the 18 hands whose recorded decisions cannot account for half the
money (`attribution.mjs`), the 39 engine-attributable stack-offs net −518.6bb,
won 18 avg +29.7, lost 21 avg −50.2 — the asymmetry survives the filter.

---

## 5. Everything else in the commitment path that looks wrong

**5.1 `commitSize` + `clampBet` manufacture jams, and the guard against it is a
no-op.** `odds.ts:115-120`: any raise leaving less than `max(1, 0.6 × potAfter)`
behind becomes the whole stack. `decision.ts:408` and `:441` try to hold that
back for non-premium hands:
```ts
let size = commitSize(target, eff, pot + target * 2);
if (size >= eff && startEff > 40 && weightOf(JAM_PREMIUM, a, b) < gate) size = target;
```
but `target = clampBet(…, eff)` is itself capped at `eff` (`odds.ts:94-100`, which
also rounds anything within 1bb of the stack *up* to all-in). When the sizing
formula overshoots the stack — a squeeze over an open plus callers, a 4-bet at
sub-100bb depth — `target === eff` and the "guard" assigns the jam to itself.

Reproduced on the current build (`tests/.build/poker.mjs`, 2026-08-15):
```
TT, CO, pot 66, toCall 21.5, eff 97.5, facing an open + 2 callers
  -> RAISE 97.5bb   ("Pocket TT 3-bets here.")      // the entire stack
AA, same spot       -> RAISE 97.5bb                 // JAM_PREMIUM, intended
KK, 4-bet, pot 31.5, toCall 22.5, eff 88.5, committed 2.5
  -> RAISE 88.5bb                                   // the Alnsolis #85 hand, -91bb
```
Recorded instances of a raise coming out at ≥90% of the effective stack
(`commit-paths.mjs`, n=26; the preflop ones):
```
eranfuh  2026-08-12T23-03-34 RAISE  97.5bb of eff  97.5  pot=66   toCall=21.5  | TT
eranfuh  2026-08-12T23-09-13 RAISE   104bb of eff   104  pot=215  toCall=99    | AJs
eranfuh  2026-08-13T19-39-53 RAISE   154bb of eff 153.5  pot=814  toCall=404.5 | QJs
tnofasho 2026-08-13T23-40-27 RAISE  38.5bb of eff  38.5  pot=9.5  toCall=4     | AKo
Alnsolis 2026-08-14T08-43-20 RAISE  88.5bb of eff  88.5  pot=31.5 toCall=22.5  | KK
```
The QJs line is the extreme case: `toCall` (404.5) exceeds the stack, so a chart
3-bet clamps to a 153.5bb call-off — through the RAISE branch, which the preflop
gate at `:563` does not inspect.

**5.2 `passiveInstead` calls off a stack on raw pot odds.**
`autopilot.ts:1815-1834`. When the solver wants to raise and the bar offers no
raise (someone is already all-in — i.e. precisely the stack-off spot):
```ts
const call = decision.equity >= decision.requiredEquity;
return { action: call ? 'CALL' : 'FOLD', sizeBB: call ? table.toCallBB : 0, … };
```
`requiredEquity` is the *incremental* price (`decision.ts:1206`). Neither
`commitFloor` (which adds the remaining-stack breakeven and a 3-point margin) nor
`commitBandOk` nor `commitBlocked` is re-consulted. This is reached from
`availableAction` (`:1798-1800`) and from the "size cannot be dialled in" branch
(`:1323`). A gate-blocked hand that happened to be routed through a raise can
come out the other side as a call for stacks.

**5.3 The postflop BET branch has no commitment concept at all.**
`decision.ts:1021-1058` picks the best of `candidateFractions` (max 0.75 pot,
`:1100-1113`) on an EV-vs-check race. `commitBandOk` is never called; `committed`
is never read. Alnsolis `2026-08-13T21-50-40` #89 (−99.5bb) is the archetype: an
A7s open, two cheap calls, a 28bb turn call, then a **57bb river value bet with
93.5bb behind** and 39.5bb already in — 73% of a 133bb stack, reasoned "87.0% of
the time … bet for value", against a range the model had only subtracted AA/KK
from (`charts.ts:604`). 23 recorded actions risked 40%+ of the stack through this
branch.

**5.4 `commitBandOk` keys on `startEff`, which is the villain-capped number.**
`decision.ts:297-311` picks the band from `startEff = eff + committed`. When hero
covers the field, `startEff` is the deepest villain's stack, so a 275bb hero at a
table whose biggest opponent has 126bb is judged in the "≤ 100bb" band — where a
lone top pair may commit heads-up.

**5.5 Opponent reads do feed the decision.** Policy says record-only. They are
wired: `autopilot.ts:2140` and `engine.ts:611` pass `villainObserved` when
`settings.useOpponentReads`, and `charts.ts:530-562` blends the measured
VPIP/PFR width into the range the equity solve uses (≥20 hands, full weight at
60). **890 of 2,762 clean hands (32%) were played with the flag on** — 4/31
Alnsolis sessions, 18/53 Caba73, 15/29 eranfuh, 0/6 tnofasho. Flagging only, per
the brief: no proposal here, but any style/strategy comparison that ignores this
split is comparing two different engines.

**5.6 Test coverage gap.** `tests/commitment-gate.test.mjs` (12 tests) covers
preflop calls, top-pair call-downs, deep semi-bluff jams, the honest-raise
overlay and re-raise sizing. There is **no test with `toCallBB: 0`** (the bet
branch), **no test with `villains > 1`** (every spot is heads-up), and **no test
that a chart raise cannot clamp to the whole stack**. All three holes line up
exactly with the findings above.

---

## Numbers, and the scripts that produced them

All scripts live in `C:/Users/Krypt/Desktop/pokerai/research/swarm-2026-08-15/`
and honour the four data rules (CrapsCruz713 excluded, `mode==='assistant'`
ignored, rebuy-as-win hands dropped, rebuys never added back).

| script | what it answers |
|---|---|
| `stackoff-anatomy.mjs` | stack-offs split by aggressor/caller, heads-up/multiway, eff-vs-stack, street; every acted ALL-IN |
| `gate-reach.mjs` | how often the gate had `committedBB` and how often it fired |
| `commit-paths.mjs` | which branch put 40%+ of the stack in; raises that came out at ≥90% of the stack |
| `attribution.mjs` | stack-offs whose recorded decisions cannot account for the money |
| `drill-hand.mjs` | every acted decision inside one hand |

Run: `node --max-old-space-size=8192 research/swarm-2026-08-15/<script>.mjs C:/Users/Krypt/Desktop/data`

Headline outputs are quoted inline above. Base: 4 files, 2,762 hands, 4,391 acted
decisions, 57 stack-offs netting −723.3bb.

---

## Confidence

**Confident (code read + reproduced on the current build):**
* The commitment gate is call-only; raise/bet paths reach commitment unpriced.
  (`decision.ts:563`, `:875`, `:884`, `:892`, `:1021`.)
* The JAM_PREMIUM escalation guard is a no-op when the sizing formula exceeds the
  stack; TT/KK reproduce as whole-stack raises today.
* `effectiveStackBB = min(hero, max(villain))` and `decision.ts` never sees
  `heroStackBB`.
* `plan()` prices hero's raise against the arrival range while the call is priced
  against the board-ranked betting range.
* `passiveInstead` calls off a stack on incremental pot odds alone.
* Opponent reads change the range used by the equity solve when the flag is on.

**Confident (data, computed here):**
* 54/57 stack-offs hero-aggressor; 1 caller.
* Multiway stack-offs carry −686.5 of −723.3bb; heads-up ones are ≈break-even.
* All 5 acted sub-40%-equity all-ins are preflop short-stack jams, all multiway.
* Gate fired 41 times / 4,391 acted decisions; 23.7% of decisions had no
  `committedBB`.

**Speculation (mechanism plausible, magnitude not established):**
* That the multiway effective-stack error is *the* cause of the +28.6/−60.8
  split rather than one of several contributors. The exports do not carry villain
  stacks, so I could not compute the true effective stack per hand and compare.
  What I can show is that the asymmetry is concentrated in multiway pots and in
  the `eff < stack` rows, which is what the error predicts.
* That the aggressor-side range mismatch (§4a) is worth material EV. It is
  directionally certain; sizing it needs a replay experiment.
* That the re-jam range being `union(threeBet, call)` costs money. Two recorded
  hands, both losers; that is an anecdote, not a measurement.

**Could not determine:**
* Villain stacks at decision time — not recorded. `effectiveBB` is logged
  (`autopilot.ts:1118`) but not the vector it was derived from. **Recording
  `villainStacksBB[]` on the decision event would settle §2 outright**, and is the
  cheapest instrumentation change available.
* Whether hero's loss in a multiway all-in went to one villain or several — no
  showdown or per-villain settlement data.
* Caba73 `2026-08-13T01-10-30` #20 (**−241bb**, the largest single loss in the
  clean subset, 33% of all stack-off losses): the four recorded decisions are all
  CHECK, with `potBB` frozen at 3 and `stackBB` frozen at 273.5 across all four
  streets, while `eff` read 126. Either the table read was stale for the whole
  hand or hero acted outside the loop. **It should not be attributed to the
  engine, and it should probably be excluded from stack-off statistics** — doing
  so moves the stack-off net from −723.3bb to −482.3bb. 17 further hands
  (`attribution.mjs`) have the same signature in milder form, netting −204.7bb in
  total and including several *wins*, so this class is noisy in both directions.
* Whether `commitSize`'s 0.6×potAfter escalation threshold was ever tuned against
  anything. No test pins it; git history is unavailable here (not a repo).
