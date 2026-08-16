# The diffuse loss

**The non-stack-off loss is not diffuse. It is a single behaviour with a name: buy and abandon.**
Strip the ±15bb tail (54 hands whose net is *positive*, +380bb of pure variance) and the remaining
2,441 hands lose **-40.6 bb/100 ±10** — a 4σ signal that reproduces in all four clean users
independently. Of that, blinds account for -10.9 bb/100; **-42.1 bb/100 comes from 342 hands (14%)
where hero voluntarily put chips in and then folded**, 38% of every voluntary chip wagered.
The folds themselves are individually correct against the equity model; the leak is upstream —
the bot checks 71% of flops it is free to bet, c-bets 43%, folds to 78% of 3-bets, and arrives at
its folds having already bought the pot.

---

## 0. Provenance and method

| | |
|---|---|
| Files | `C:/Users/Krypt/Desktop/data/krypt-poker-{Alnsolis,Caba73,eranfuh,tnofasho}-*.json` (CrapsCruz713 never loaded) |
| Main script | `C:/Users/Krypt/Desktop/pokerai/scripts/diffuse-loss.mjs` |
| Follow-up probes | `C:/Users/Krypt/Desktop/pokerai/scripts/diffuse-loss-probes.mjs` (sections A–FF, cited inline below) |
| Reproduce | `node scripts/diffuse-loss.mjs --json hands.json && node scripts/diffuse-loss-probes.mjs hands.json` |

The four data rules are enforced in `diffuse-loss.mjs`: CrapsCruz713 excluded at the file filter
(line 44), `mode === 'assistant'` decisions ignored when reconstructing what hero did (line 74),
`resultBB >= 20 && heroCommittedBB <= 1` held out as a rebuy-booked-as-win (line 82, 4 hands /
157.6bb), rebuy events never added back.

**One extra restriction of my own.** Per-hand cuts need `heroCommittedBB`, so pre-R-1 sessions are
counted and reported but never binned: **206 hands across 11 eranfuh sessions are excluded from
every table below.** That leaves **2,552 binned hands** (vs the 2,762 headline), netting -1,335.0bb,
of which 57 stack-offs net -723.3bb — reconciling exactly with `fleet-report.mjs` on the stack-off
line (probe FF). The non-stack-off set analysed here is **2,495 hands / -611.7bb / -24.5 bb/100 ±21**.

CI95 throughout is `1.96 · sd/√n · 100` computed on **each subgroup's own** per-hand sd, not the
fleet-wide 39.2. That matters: the non-stack-off sd is 5.4 bb/hand, not 39.2, so subgroups here are
far better resolved than the headline error bar suggests.

A caveat that applies to every action count below: **`decision.action` is the *solved* action, not
always the action played.** 63 of 4,328 action events (1.5%) diverge, and 49 of those are
`CALL -> FOLD` (probe EE/probe 10). So every fold rate quoted from decision events is an
*under*-estimate and every call rate an over-estimate. Section 5 handles those 49 explicitly.

---

## 1. The headline number is an average of two different games

`ns` = the 2,495 non-stack-off hands.

| slice | n | net bb | bb/100 | CI95 |
|---|---:|---:|---:|---:|
| all non-stack-off | 2,495 | -611.7 | -24.5 | ±21 |
| tail, \|result\| ≥ 15bb | 54 | **+380.0** | +703 | ±1,150 |
| — of which losers | 24 | -619.1 | | |
| — of which winners | 30 | +999.1 | | |
| **core, \|result\| < 15bb** | **2,441** | **-991.7** | **-40.6** | **±10** |

(probe V, probe Z)

The 54 tail hands are 2.2% of the hands and swing +380bb — they are the same variance object as the
stack-offs, one threshold down (their committed fraction runs 6%–37% of stack, i.e. all *below* the
40% stack-off bar; probe V lists all 24 losers with session id and hand number, e.g.
`eranfuh 2026-08-14T23-57-16 #45 -51.5bb`, `Caba73 2026-08-13T01-31-15 #46 -42.5bb`,
`Alnsolis 2026-08-14T15-51-28 #9 -41.0bb`). Averaging them into the other 2,441 hands buys
+15.6 bb/100 of luck and hides the real rate.

**The core rate reproduces per user** (autopilot sessions only, probe Z):

| user | n | bb/100 | CI95 | |
|---|---:|---:|---:|---|
| Alnsolis | 945 | -36.6 | ±17 | signal |
| Caba73 | 1,034 | -36.6 | ±15 | signal |
| eranfuh | 265 | -61.2 | ±26 | signal |
| tnofasho | 36 | -76.4 | ±51 | signal |
| **autopilot core** | **2,280** | **-40.1** | **±10** | signal |

Four independent users, four independent sessions sets, four negative rates whose CIs all exclude
zero and all overlap each other. This is the single most solid number in the fleet data — far more
solid than the -51.7 bb/100 headline, which is dominated by 57 hands.

---

## 2. Where the core loss actually is

Partition of the 2,441 core hands (probe W). "contribution" is each group's bb expressed per 100
*core* hands, so the column sums to the core rate.

| group | n | net bb | contribution bb/100 | group's own bb/100 | CI95 | |
|---|---:|---:|---:|---:|---:|---|
| A preflop fold, no chips in | 1,812 | -265.5 | **-10.9** | -14.7 | ±2 | signal |
| B preflop: chips in, then folded **preflop** | 152 | -339.2 | **-13.9** | -223.2 | ±38 | signal |
| C preflop played, won without a flop | 86 | +111.3 | +4.6 | +129.4 | ±59 | signal |
| D flop reached, gave up (FOLD) | 83 | -241.0 | **-9.9** | -290.4 | ±55 | signal |
| E turn reached, gave up (FOLD) | 61 | -230.8 | **-9.5** | -378.4 | ±78 | signal |
| F river reached, gave up (FOLD) | 46 | -216.0 | **-8.8** | -469.6 | ±106 | signal |
| G postflop, did not fold | 199 | +190.6 | +7.8 | +95.8 | ±85 | signal |
| H no acted spot | 2 | -1.0 | -0.0 | -50.0 | ±98 | noise |
| **total** | **2,441** | **-991.7** | **-40.6** | | ±10 | |

**B + D + E + F = -1,027.0bb = 104% of the entire core loss, from 342 hands (14.0%).**
Every bb of it is money hero chose to put in and then walked away from. Those 342 hands carry
1,019.5bb of voluntary chips out of the core's 2,678.7bb total — **38% of every voluntary chip the
bot wagers goes into a pot it later abandons.** On the full non-stack-off set the same four groups
run -1,228.5bb.

Everything else nets out: A (the irreducible blind bleed) is -10.9 bb/100, and C + G together give
back +12.4 bb/100. **If the abandon line were merely break-even the fleet would be a winner.**

Supporting cuts, all on the full non-stack-off set:

- **By street reached** (main script): preflop-only 2,055 hands -546.0bb (-26.6 ±8, signal);
  flop 142 / -79.7 (-56.1 ±78, noise); turn 92 / -204.0 (-221.7 ±203, signal); river 204 /
  +218.9 (+107.3 ±223, noise). The turn is the worst street to reach and the river the best —
  but that is the tail talking; in the core, give-up cost rises monotonically with street:
  -3.14bb (flop) → -5.10bb (turn) → -5.21bb (river) per abandoned hand (probe J).
- **By hero aggression** (main script): passive 2,137 hands -639.9bb (-29.9 ±13, signal);
  aggressor 358 hands +28.2bb (+7.9 ±128, noise). Being the aggressor is not itself profitable
  here, but not being one is reliably expensive.
- **By pot size** (main script): the 25–50bb bucket is the only large negative (137 hands,
  -395.6bb, -288.8 ±168, signal). Below 12bb the buckets are flat-to-positive. Pots the bot builds
  to medium size and then surrenders are the specific shape.
- **By won/lost** (main script): won 235 hands (9.4%) avg **+7.58bb**; lost 826 (33.1%) avg
  **-2.90bb**; flat 1,434 (57.5%). The size asymmetry is *favourable* — the bot wins much bigger
  than it loses. It loses because it loses 3.5× as often. That is the fingerprint of a player who
  buys pots cheaply and folds them, not of a player who calls off.
- **Chips accounting** (probe AA): 615/2,495 hands (24.6%) carry any voluntary chips at all;
  4,242.2bb wagered voluntarily for a -611.7bb net → **-14.4% return on every voluntary chip.**

---

## 3. Postflop passivity, against 6-max benchmarks

Autopilot hands only, non-stack-off (probe P, probe EE). Benchmarks are the standard online 6-max
regular ranges; treat them as ±3 points of judgement, not gospel. **Remember the CALL→FOLD skew:**
true fold rates are higher than shown.

| stat | fleet | n | CI95 | 6-max benchmark | verdict |
|---|---:|---:|---:|---|---|
| VPIP | 19.9% | 2,330 | ±1.6 | 22–26% | slightly tight |
| PFR | 14.8% | 2,330 | ±1.4 | 18–21% | tight |
| **WWSF** (won when saw flop) | **33.7%** | 415 | ±4.6 | **45–48%** | **badly low** |
| flop c-bet | 43.2% | 185 | ±7.1 | 55–70% | low |
| bet when free to act, flop | 29.1% | 375 | ±4.6 | ~55–65% | very low |
| bet when free to act, turn | 24.2% | 231 | ±5.5 | ~45–55% | very low |
| bet when free to act, river | 26.5% | 166 | ±6.7 | ~45–55% | very low |
| fold to a flop bet | 51.7% | 149 | ±8.0 | 45–50% | marginally high |
| fold to a turn bet | 47.2% | 125 | ±8.7 | 42–48% | in band |
| fold to a river bet | 60.5% | 81 | ±10.6 | 45–55% | marginally high |
| **fold to a 3-bet** | **77.9%** | 68 | ±9.9 | **50–60%** | **badly high** |
| postflop -EV calls | 4.9% (8/163) | 163 | | <10% | fine |
| **+EV folds** (should have called) | **1.5% (3/202)** | 202 | | | **folds are correct** |

Raw postflop action counts (non-stack-off, probe EE): flop CHECK 266 / BET 109 / RAISE 3 / CALL 71 /
FOLD 84; turn CHECK 175 / BET 56 / RAISE 4 / CALL 64 / FOLD 66; river CHECK 122 / BET 44 / RAISE 4 /
CALL 28 / FOLD 52. **Nine flop raises, four turn raises, four river raises in 2,495 hands.** The bot
essentially never raises postflop.

The critical negative result: **the folds are not the bug.** Probe I priced every postflop fold
facing a bet against the solver's own equity — median equity when folding is 12.8% (flop), 11.5%
(turn), 9.1% (river) against a median price of 26–30%. Only 3 of 202 folds were +EV, worth 74.1bb
of forgone EV in total. The bot is folding hands that genuinely have nothing. **The leak is that it
keeps arriving at those spots with money already in the pot** — a line problem, not a fold-threshold
problem. Both the low c-bet number and the near-zero postflop raise count point the same way: it
buys a flop, checks, and then has to fold to someone else's bet.

WWSF 33.7% vs a 45–48% benchmark on n=415 (±4.6) is the compact statement of the whole dossier.

---

## 4. Fold to 3-bet: the biggest single named leak

probe BB / probe CC, non-stack-off:

- Hero raised preflop in **358 hands** (14.3%).
- Hero raised and then **faced further preflop action 68 times**; he **folded 53 (77.9% ±9.9)**,
  called 4, 4-bet 11.
- Those 53 open-fold hands cost **-230.7bb**, burning **233.2bb** of chips, **avg -4.35bb each**.
- A further 100 hands were call-then-fold-preflop, costing -126.0bb.

-230.7bb is **23% of the entire core loss from 2.2% of hands**, and it is the cleanest to fix.
Two things are wrong at once: the fold frequency (78% vs a 50–60% benchmark makes the bot a free
money printer for any 3-bettor at the table), and the **4.35bb average already invested** — that is
a large open size to be surrendering, and it means the fold is being taken after more than a
standard 2.5bb open. The pool at a free-play social casino 3-bets loosely; folding 78% against that
is the single most exploitable statistic in the dataset.

Sample caveat: n=68 is small. The 77.9% point estimate is solid enough that the *direction* is not
in doubt (the CI floor of 68% is still above the benchmark ceiling), but the bb figure carries the
usual small-sample slop.

---

## 5. The edge floor turns solver calls into folds — measurable and one-directional

`electron/system/autopilot.ts:1357–1378`. When `decision.confidence < cfg.minConfidence` the solved
action is downgraded to a passive one, and **line 1367** does this:

```ts
const chosen = passive.action === 'CALL' ? 'FOLD' : passive.action;
```

The comment reasons that "inside the floor that call is a coin flip, so decline it instead of taking
it." That is wrong in one direction: declining forfeits the dead money the equity comparison already
accounted for, and the rule never converts a fold into a call, so its error never cancels.

Measured (probe 11): **193 edge-floor skips, of which 49 are `CALL -> FOLD`** — 21 river, 10 flop,
9 turn, 9 preflop. Pricing each against the matching decision event's pot and price:
**all 49 were +EV calls, worth 76.5bb of forgone EV** (river 21.3, preflop 33.1, turn 12.1,
flop 10.0). That is ~3.0 bb/100 over the binned set — a real, free, code-level fix, but it is
**not** the main leak, and I want to be clear about that: it is 7.7% of the core loss, not 100%.

Its second effect is on measurement: those 49 spots are recorded in decision events as CALLs, so
every fold rate in section 3 is understated. Correcting the river line alone (49 folds + 21 forced)
would take fold-to-river-bet from 60.5% toward ~86%.

---

## 6. Session mode and style

**Mode** (probe Z). On the full non-stack-off set assistant-mode sessions look catastrophic
(165 hands, -164.1bb, -99.5 ±60) against autopilot (2,330 hands, -447.6bb, -19.2 ±22). **That gap
is a tail artifact.** In the core the two are indistinguishable: autopilot -40.1 ±10 (n=2,280),
assistant -48.1 ±31 (n=161). Assistant sessions belong to Alnsolis and Caba73 only, 5 sessions,
and 163 of 165 hands still carry acted decisions — so these are not a clean human control group
either. **No conclusion is available on mode**, and the apparent one on the raw set should not be
repeated.

**Style** (probe L, autopilot, within user):

| user | style | n | bb/100 | CI95 | VPIP | PFR |
|---|---|---:|---:|---:|---:|---:|
| Alnsolis | balanced | 969 | -13 | ±36 | 20.4% | 15.3% |
| Caba73 | conservative | 265 | -66 | ±45 | 18.9% | 12.5% |
| Caba73 | balanced | 783 | -23 | ±27 | 21.3% | 16.5% |
| eranfuh | balanced | 274 | +33 | ±108 | 15.7% | 10.9% |
| tnofasho | balanced | 35 | -140 | ±135 | 14.3% | 11.4% |
| eranfuh / tnofasho | aggressive | 2 each | — | — | — | — |

Caba73's conservative-vs-balanced CIs overlap heavily (-66 ±45 vs -23 ±27): **the style dial cannot
be shown to change the winrate.** It does move the knobs it claims to — VPIP 18.9 → 21.3,
PFR 12.5 → 16.5 within one user — which reproduces the roadmap's earlier finding. There are
**4 aggressive hands total** in the binned R-1 set. Any aggressive-style claim is unsupportable.

---

## 7. Dimensions the data cannot support — flagged, not fudged

These were on the assignment. I could not compute them, and the reasons are themselves findings.

### 7a. Position is NOT a seat. Every per-position P&L cut in this data is void.

The main script's position table looks like a finding — UTG 480 hands / -279.4bb / 46% of the loss,
BB 235 / -180.5bb — and it is an artifact. Evidence (probe S, probe T):

- `decision.seats` is **not the table size**: it varies hand-to-hand in 63 of 64 sessions (median 7
  distinct values per session), it **exceeds `session-start.seats` in 47 of 64 sessions**
  (a session starting at `seats: 2` records preflop spots at 6, 7 and 8), and it **drops between
  consecutive decisions inside the same hand 41% of the time** (623/1,515).
- `position` is drawn only from the label set of a `seats`-handed table: at `seats=9` the only
  labels that ever appear are UTG/UTG1/UTG2/LJ/HJ (126/48/19/5/4) — **zero CO, BTN, SB or BB**;
  at `seats=2` only BTN and BB.

Both fields therefore describe **live players remaining when hero acted**, and `position` is an
*effective* position within that reduced set. That is arguably a sound design for chart lookup, but
it means "UTG" mostly means "nobody had folded yet" and the position dimension cannot be summed
into a seat-level P&L. The consequence: the VPIP-by-table-size table (2-handed 69.6% falling to
9-handed 2.4%) is a **tautology**, not a discovery — it says the bot opens tight when eight players
are still live and loose when one is. Do not repeat it as a table-size finding.

### 7b. Per-hand blind attribution is inconsistent, so "blind defence" has no clean answer.

If the labels were seats, a BB fold would always cost exactly 1.0bb. Observed (probe Q), among 118
BB-labelled preflop folds: 19% cost -1.0, **53% cost -0.5**, 19% cost 0. Among 236 SB-labelled
folds: 34% cost -0.5, 10% cost -1.0, **47% cost 0**. And 41% of *UTG*-labelled folds cost -1.0.
Blind cost is being booked, but not to the seat the label names.

What is trustworthy is the **aggregate**: cold preflop folds (1,812 core hands, zero voluntary
chips) cost **-265.5bb = -10.9 bb/100 (±2)**. Hero books a blind on 22.3% of hands he folds cold
(13.1% at -1.0, 9.2% at -0.5), implying an effective table of ~9 seats and a fold-everything
baseline near -17.7 bb/100 — but the SB figure is biased low (SB steals leave the committed==0 set),
so read that as a floor. Against the core rate of -40.6 bb/100, the honest statement is:
**the bot loses roughly 2–3× the pure cost of folding every hand.** I could not pin the multiplier
tighter than that, because the true table size is not recorded anywhere in the export.

### 7c. Showdown / W$SD cannot be computed. The observation stream is biased.

`observation` events with `what: 'showdown'` fire on **table** showdowns, not hero's:
**422 of 491 (86%) land on hands hero folded preflop** (probe DD). Hero reached the river without
folding in 152 non-stack-off hands, but only **34** of those carry a showdown observation — a ~22%
capture rate, and biased toward hands villain showed (i.e. hands villain won). The main script's
"showdown 491 hands, -511.8bb, -104.2 ±36 signal / won 16 of 491" is **entirely this artifact** and
must not be quoted. **W$SD, WTSD and showdown/non-showdown winnings are not measurable from these
exports.** Fixing that needs a recorder change: stamp hero's own showdown participation on the hand
event.

### 7d. Fold-to-c-bet as such is too small to score.

Clean c-bet spots (hero the preflop raiser, first in on the flop with nothing to call) number 193,
of which 80 were bet. But the mirror — hero not the preflop raiser, facing a flop bet — has only
**22 instances** (11 folds, 11 continues), because the bot cold-calls preflop so rarely. Section 3's
"fold to a flop bet" (149 spots) is the broader measure and is the one to use; a true
fold-to-c-bet-as-caller statistic has no sample here.

---

## 8. What I am confident of, and what is speculation

### Confident (tight CI, reproduces across users, or mechanically verified in code)

1. **The core rate is -40.6 bb/100 ±10** over 2,441 hands, and independently negative and
   significant for all four users (-36.6 ±17, -36.6 ±15, -61.2 ±26, -76.4 ±51). The headline
   -24.5 bb/100 is the core diluted by a +380bb variance tail.
2. **342 hands (14%) in which hero invested and then folded carry -1,027bb = 104% of the core
   loss**, absorbing 38% of all voluntary chips. This is the structure the assignment asked for.
3. **The bot is extremely passive postflop**: bets 29.1% ±4.6 of flops it is free to bet, c-bets
   43.2% ±7.1, raises postflop 11 times in 2,495 hands, and wins when it saw the flop only
   **33.7% ±4.6** against a 45–48% benchmark.
4. **Fold to 3-bet is 77.9% ±9.9** (53/68) against a 50–60% benchmark, costing -230.7bb.
5. **Postflop folds are individually correct** against the equity model — 3 of 202 were +EV
   (median folding equity 9–13% vs a 26–30% price). The fold threshold is not the bug.
6. **The edge floor at `electron/system/autopilot.ts:1367` converts solved CALLs into FOLDs**,
   49 times, all +EV, worth 76.5bb (~3 bb/100). Verified in code and in the skip event stream.
7. **Position, table size and showdown are not measurable** from these exports, for the reasons in
   section 7 — each backed by a direct structural test, not an inference from noise.

### Plausible (right direction, sample-limited)

- **Fold to a river bet is too high.** 60.5% ±10.6 measured, and the 21 river CALL→FOLD edge-floor
  conversions push the true figure much higher. Benchmark 45–55%.
- **Opens are oversized.** 4.35bb average invested before folding to a 3-bet is well above a 2.5bb
  open; if real, it multiplies the fold-to-3bet leak. I did not isolate open sizing directly.
- **The turn is where abandonment costs most per hand** (-5.10bb, n=61 core) and the 25–50bb pot
  bucket is the worst pot size (-395.6bb, n=137). Both point at medium pots built on the flop and
  surrendered on the turn.
- **Style does not move the winrate.** Overlapping CIs within Caba73; 4 aggressive hands total.

### Speculation (stated so it can be tested, not relied on)

- The passivity and the abandonment are **the same bug seen twice**: a bot that will not bet without
  a large edge must check, and a checked flop hands the initiative to a villain whose bet it must
  then fold to. If so, raising the c-bet frequency fixes both lines at once and the fold rates
  correct themselves. I have no A/B evidence for this.
- The stack-off asymmetry (30 wins avg +28.6 vs 26 losses avg -60.8) may be the *same* right-tail /
  left-tail object as the +380bb non-stack-off tail here, i.e. variance rather than a distinct
  pathology. Both tails are ~2% of hands and both are dominated by a handful of hands.
- The high fold-to-3bet may be a strategy-pack range issue rather than a client one, since
  `MEMORY.md` records that charts moved server-side to hornbotv2's `scout-strategy.ts` in v1.4.0.
  I did not inspect the server pack.

---

## 9. Could not determine — recorder changes that would fix it

| question | blocker | fix |
|---|---|---|
| Per-seat P&L, blind defence by seat | `position` is effective position among live players | stamp true seat + button offset on the decision event |
| Winrate by table size | `seats` is live-player count; `session-start.seats` is too | stamp table capacity once per hand |
| W$SD, WTSD, showdown winnings | showdown observations are table-wide and ~22% capture | stamp `heroSawShowdown` / `heroWonAtShowdown` on the hand event |
| True fold rates | decision events store the *solved* action | stamp the played action on the decision event, or join skip/action events at export |
| Blind cost per hand | blind not carried in `heroCommittedBB` and not reliably in `resultBB` | record `blindPostedBB` on the hand event |
| Assistant-mode as a human control | 163/165 assistant hands still carry acted decisions | separate "advised" from "acted" in the recorder |
| Fold-to-c-bet as caller | only 22 instances | needs volume, not a fix |
| Pre-R-1 hands (206, eranfuh) | no `heroCommittedBB` | none — historical |

---

## Appendix: verbatim outputs

Main script (`node scripts/diffuse-loss.mjs`) headline:

```
  hands binned 2552   pre-R-1 hands excluded from bins 206 (11 sessions)
  phantom (rebuy-as-win) hands held out: 4 worth 157.6bb
  ALL          n=2552 total  -1335.0bb     -52.3 bb/100 ±43  sd/hand 11.0
  STACK-OFFS   n=57 total   -723.3bb   -1269.0 bb/100 ±1643  sd/hand 63.3
  NON-STACKOFF n=2495 total   -611.7bb     -24.5 bb/100 ±21  sd/hand 5.4
```

Core decomposition (`probe W`):

```
  A preflop fold, cold (no chips)    n= 1812 net    -265.5      -14.7 bb/100 ±   2  chips in     0.0  SIGNAL
  B preflop fold after chips in      n=  152 net    -339.2     -223.2 bb/100 ±  38  chips in   342.2  SIGNAL
  C preflop, played, no flop         n=   86 net     111.3      129.4 bb/100 ±  59  chips in   303.6  SIGNAL
  D flop reached, gave up (FOLD)     n=   83 net    -241.0     -290.4 bb/100 ±  55  chips in   235.0  SIGNAL
  E turn reached, gave up (FOLD)     n=   61 net    -230.8     -378.4 bb/100 ±  78  chips in   217.3  SIGNAL
  F river reached, gave up (FOLD)    n=   46 net    -216.0     -469.6 bb/100 ± 106  chips in   225.0  SIGNAL
  G postflop, did not fold           n=  199 net     190.6       95.8 bb/100 ±  85  chips in  1355.6  SIGNAL
```

Seats/position integrity (`probe T`) — the reason section 7a voids the position cut:

```
  seats= 2: BTN:51 BB:38
  seats= 3: BTN:153 SB:109 BB:66
  seats= 6: UTG:133 HJ:123 CO:99 BTN:59 BB:36 SB:34
  seats= 9: UTG:126 UTG1:48 UTG2:19 LJ:5 HJ:4
```

Edge floor (`probe 11`):

```
  edge-floor CALL->FOLD conversions: 49
    turn     n=  9  forgone EV 12.1bb   flop  n= 10  forgone EV 10.0bb
    river    n= 21  forgone EV 21.3bb   preflop n= 9  forgone EV 33.1bb
    TOTAL 49/49 priced, forgone EV 76.5bb (all 49 were +EV calls)
```
