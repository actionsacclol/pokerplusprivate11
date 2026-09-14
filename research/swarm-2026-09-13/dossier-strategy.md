# Strategy dossier — swarm 2026-09-13

Lens: does the playing strategy need to change, and what does the simulator say.
Scripts in this folder: `sim-matrix.mjs` (styles/bluff/station/nit + decomposition +
calldown), `sim-matrix2.mjs` (BB defence, HU bluff, open width, river catchers),
`sim-matrix3.mjs` (sizing policy), `sim-agg.mjs`, `leak-probe.mjs`,
`preflop-probe.mjs`, `thinvalue-probe.mjs`, `hero-sizing.mjs`, `stake-split.mjs`,
`anteup-river.mjs`, `size-confound.mjs`. Corpus: 9,577 hands on 1.6.0+1.7.0 at
default tuning (`datapok` + `1.7data`), 362 hands on 1.8.0 (AnteUp7899), 476
AnteUp table-hands with everybody's actions and 210 shown villain holdings.

## Verdict

**The engine no longer has a big identifiable postflop leak, and three of the
four leak classes this project has chased are now measurably closed.** Pooled
1.6.0+1.7.0 is **+4.6 ±16 bb/100** over 9,577 hands and every loss class in it
is either the mechanical cost of entering pots or too small to matter. What is
left is not a *decision* problem but a **sizing** problem: hero's bets sit in
exactly the size bands where this pool folds least, and the paired sim says
moving the iso and the river size up is the only lever that pays. Strategy can
plausibly close **+6 to +20 bb/100**; the rest of the gap to a product-grade
winrate is stake choice and rake.

---

## 1. Where the shipping strategy stands

### 08-17 ranked plan, status

**Shipped:** #2 evCall fix (1.5.4); #3 instrumentation, #4 calldown package,
#5 size-aware preflop range, #10a chart cleanups (1.6.0); #9 the duplicate-deal
simulator and `valueTolerance` (1.8.0). Plus the bluff dial and the realisation
haircut taper. **Not shipped:** #7 EV coherence, #8 SPRT machinery, #10b–d,
#12 rake in EV; #11 pack delivery is fixed server-side but **needs a deploy**.
**#1 (sit only ≥5 dealt) re-refuted here** — bb/100 by live table size, 2→8
players, is +41 / +6 / +31 / −20 / +25 / −4 / −9, no monotone pattern. **#6 was
refuted as a range change; its sizing half is now the top recommendation (§5).**

### 1b. Surviving leak classes, pooled 1.6.0+1.7.0 [measured]

| class | n | netBB | bb/100 ±CI95 | read |
|---|---|---|---|---|
| PFR, saw flop, never bet, folded | 344 | −1,858 | −540 ±63 | mostly **multiway air**, correct (§4b) |
| preflop fold only | 7,301 | −1,420 | −19.4 ±0.9 | mechanical (blinds) |
| PFR, barrelled then folded | 70 | −731 | −1,044 ±196 | cost of two-street bluffs |
| caller, saw flop, passive, folded | 407 | −694 | −171 ±23 | blind defends that miss |
| **BB defend by calling** | **196** | **−394** | **−201 ±144** | **the one live preflop leak** |
| check-call calldown, 1 street | 146 | −200 | −137 ±435 | **no longer a leak** |
| check-call calldown, 2+ streets | 24 | +53 | +219 ±1,180 | positive |
| non-blind cold calls | 114 | +46 | +40 ±253 | fixed by 1.6.0 chart tiering |
| PFR, aggressed, not folded | 263 | +1,593 | +606 ±119 | the money |

**The calldown thesis is refuted for 1.6.0+ builds.** On the 08-17 corpus 124
check-call hands (2.8%) carried 60% of the loss at −821 to −1,043 bb/100. Here
170 such hands (1.8%) are −147bb total, and the 2+-street bucket is *positive*.
Three independent confirmations: postflop acted calls that are −EV by the
engine's own numbers are 0.9% (1.7.0) and 1.4% (1.6.0); hero made **zero** calls
of a bet ≥75% of pot in 9,577 hands; and over 800 simulated deals the engine
calls a bet with a bluff-catcher (one pair or worse, no strong draw) **once**.
The barrel gate, the raise squeeze and the continuous bluff discount did their
job. Do not spend more effort here.

**The BB flat defend is the one preflop class that still fails a stress test.**
CALL −201 ±144 vs FOLD −73.6 ±11 in the same position (so any blind-carry
offset, `blind-carry-fix-is-inert`, is common to both and cancels in the
difference) = **−1.27bb per defend**. Excluding every hand with |result| > 25bb
it is still −172 vs −74, i.e. −0.98bb. Per user the delta is −0.1 / −2.9 / −1.2
/ **+1.2** / −3.0 bb per defend — 4 of 5 negative, so this is *suggestive, not
proven*. It concentrates in the large-raise bucket: defends facing >3.5bb run
**−376 ±280 bb/100** (36 hands) against −169 ±161 facing ≤2.5bb. The narrow fix
is a raise-size-tiered BB flat range, not a blanket tightening.

**Thin value missed** is also nearly gone. HU turn/river checked to hero at 65%+
equity: 35 hands still CHECK (1.6.0+1.7.0), against 139 that BET at +7.3 to
+13.5bb/hand. `valueTolerance` flips ~16 of 4,067 replay spots — consistent with
this residual. Worth roughly +1 bb/100, not more.

**1.8.0 (362 hands) adds nothing statistically** — every class CI spans zero. Its
value is the everybody-hand-history, used in §4.

---

## 2. Paired simulations

Method: `sim-matrix*.mjs`. Every variant plays the **same deals against the same
villains with the same engine seeds**, so each row is a paired per-deal
difference vs `balanced`. 1,500 deals per seed, seeds 1–3, buy-in 100bb, 1,500–2,000 equity iterations.
`**` = CI excludes zero. Cost: 21 min of CPU for the three passes (60–110s per
1,500-deal cell per 7–14 variants), ~75 min wall under contention. **Coverage
gap, stated honestly: 8-max is covered only for the sizing pass at 0.05/0.1
(one seed).** Everything else is 6-max at two stakes.

**Styles, bluff dial, and the two constructed exploits** (`sim-matrix.mjs`,
6-max, 4,500 deals at 0.01/0.02 + 3,000 at 0.05/0.1; `balanced` = +32.0 ±33.3
and +58.6 ±52.4 respectively):

| variant | 0.01/0.02 | 0.05/0.1 | pooled (7,500) |
|---|---|---|---|
| `wetUpsize` (bigger value bets, wet boards) | +5.7 ±5.0 | +3.0 ±5.5 | **+4.6 ±3.7** |
| `aggressive` | +0.6 ±10.7 | +8.7 ±15.1 | +3.8 ±8.8 |
| `station` (thin value + no river bluff + wet upsize) | +4.1 ±7.0 | +1.7 ±9.6 | +3.1 ±5.7 |
| `bluff3` / `bluff6` | +0.9 / +1.9 | +6.0 / −1.4 | +2.9 / +0.6 |
| `noRiverBluff` | −0.7 ±3.4 | +1.5 ±6.1 | +0.2 ±3.2 |
| `stationCond` / `nitCond` (only vs a flagged villain) | ≈0, 0–1 flips | ≈0 | ±0.3 |
| `calldownBig` / `Barrel` / `Both` | **0.0, 0 flips** | **0.0, 0 flips** | **0.0** |
| `conservative` | −0.9 ±9.7 | −0.3 ±16.5 | −0.7 ±8.8 |
| `thinValue` (`valueGate` 0.55 HU) | −2.3 ±4.1 | −2.7 ±4.9 | **−2.4 ±3.2** |
| `nit` (fold to raises below 55% eq.) | −4.8 ±10.1 | −9.4 ±20.5 | **−6.6 ±10.2** |

**Second set** (`sim-matrix2.mjs`, same 7,500 deals): every row is unresolved —
`huBluff3` (dial 3, heads-up only) +1.1 ±3.9; `bbTight`/`bbFold` (fold BB flat
defends) +0.1 ±9.0 on 32 flips per 1,500; `riverCatch` +0.1 ±0.6 on 3 flips;
`openTight` (`openShift +1`) −0.0 ±3.4; `huBluff` (dial 6 HU) −0.5 ±5.0;
`openWide` −1.6 ±6.0. `openTight` looked like **+3.1 ±3.4** on the micro cells
alone and went to **−4.7 ±6.8** when 0.05/0.1 was added — a clean illustration of
why one stake is not an answer.

Read: **balanced vs conservative vs aggressive and bluff 0/3/6 are all
unresolved at 7,500 deals**, exactly as `in-house-simulator` predicts. Two things
resolve, both against the constructed exploits: `wetUpsize` — again a *sizing*
row — is the only positive, and `thinValue` (widening the HU value gate) is
negative at both stakes. `nit` (folding more to raises) is −6.6 and negative at
both stakes, vindicating the `commitment-gate` test that blocked exactly this
change in 08-16. The conditional exploits flip 0–1 decisions per 1,500 deals
because only **3% of the micro pool and 6% of the 0.05/0.1 pool** clear
`foldToCbet ≤ 0.40`.

**Do not read the absolute `balanced` number** — `in-house-simulator` documents
it as +50–80 bb/100 optimistic (villains pay off big hands too generously; pots
are less multiway). That bias falls directly on the value-sizing variants, which
is the main caveat on §5.

### Knobs that do not exist

- **Thin value one class wider heads-up**: `valueGate` is global. Needs either a
  `spot.villains === 1` branch in `decision.ts` or a new `tuning.huValueGate`.
- **Anything conditioned on a villain label**: `spot.villainObserved` carries
  only `{hands, vpip, pfr}`, is off by default (`opponent-stats-record-only`),
  and `foldToCbet` never reaches the engine. Not worth building — the opponent
  dossier finds no postflop signal in labels, and the sims below agree.
- **Iso sizing** is code, not a knob. `decision.ts:543–547`:
  `limpers = clamp(round(pot − dead), 0, 3)`, `openSize = SB ? 3 : 2.5`,
  `sizeBB = tidyBet(clampBet(openSize + limpers, 2, eff))` → **3.5bb over one
  limper**. This is **client code, not a chart**: unlike the preflop ranges it
  cannot ship through the hornbotv2 pack and needs an app release.

---

## 3. Stake-specific tuning: is 0.01/0.02 a strategy problem?

**No.** Three lines of evidence.

1. **Class rates are the same at every stake** [measured]. Splitting the 9,577
   hands: the loss classes run within noise of each other (`PFR passive folded`
   −583/−669/−578 bb/100 at 0.01/0.02 / 0.05/0.1 / 0.1/0.2; `caller passive
   folded` −194/−167/−139). The *winning* class is what differs: `PFR,
   aggressed, to the end` is **+625 bb/100 at micro vs +1,398 at 0.05/0.1 and
   +1,328 at 0.1/0.2**. Hero's good hands get paid roughly half as much at micro.
2. **The mechanism is the table, not the decision** [measured]. Mean effective
   stack is **67.6bb at 0.01/0.02 vs 100.1bb at 0.05/0.1**, and hero's flops are
   **2.5-way at micro vs 2.1-way at 0.05/0.1**. Short + multiway caps exactly the
   class that makes the money. This is consistent with `micro-stake-gradient`'s
   finding that depth *within* a stake is noise — the composition differs across
   stakes, not the depth-response.
3. **The simulator reproduces most of the gradient with the same hero and no
   rake** [simulated]. `balanced`, identical strategy, `--stake` switched:
   **+32.0 ±33.3 bb/100 at 0.01/0.02 (4,500 deals) vs +58.6 ±52.4 at 0.05/0.1
   (3,000)** — a **26.6 bb/100** gap against a measured 34.5 (unpaired across
   stakes, so directional). The sim's inputs are right: per-stake stack sampling
   gives mean 62.6bb at micro vs 96.1bb, against a measured 67.6 vs 100.1. Its
   micro pool actually folds to c-bets *more* (52.3% vs 41.8%) and is looser
   (VPIP 31.3 vs 26.5), so the gradient it produces comes from **depth and
   multiway**, not villain tendencies — and not from rake, which it does not
   charge. **Same strategy, different table, most of the gap.**

**Conclusion:** there is no strategy change that fixes 0.01/0.02. The advice
stays "play 0.05/0.1 or higher", which the 1.8.0 stakes panel already gives.

---

## 4. Specific mechanisms

### 4a. The facing-a-bet branch — leave it alone

`decision.ts:1043` runs the bluff-catcher barrel gate
(`barrels ≥ 2 && toCall ≥ 4 && category ≤ 1 && !strongDraw` → equity vs the
value-only slice must reach 60% of the price), on top of `response.ts:214`'s
`sizeSqueeze × stackSqueeze` on raises and `barrelSqueeze` (0.7 / 0.5 at two /
three barrels). §1b says it works. Three further tightenings — fold
bluff-catchers facing bets ≥55% pot, facing 2+ barrels, or either — flipped
**zero decisions in 7,500 simulated deals**; the river one-pair fold flipped 3.
There is nothing left to fold. The one defensible extension is dropping the gate
to `barrels ≥ 1` on the river, since this pool's single river barrel is as
value-heavy as a triple elsewhere (§4c) — worth ≈ +0.1 bb/100 by sim.
**Hypothesis; below the risk budget.**

### 4b. Fold-equity optimism — where it is safe

`fold-equity-model-is-optimistic` reproduces on the pooled 9,577 hands, with a
clean slope: HU flop predicted→realised **33→33 (n=33), 51→40 (222), 66→47
(135)**; HU turn **33→21 (47), 50→38 (116), 65→33 (24)**; multiway flop 40–60%
is **52→19 (16)**. Below 20% predicted it is *pessimistic* (11→36, n=14). The
conclusion is unchanged and is *strengthened* by the counterfactual:

| HU, checked to hero, PFR | BET n | BET bb/100 | CHECK n | CHECK bb/100 |
|---|---|---|---|---|
| flop, equity <30% | 29 | +211 | 4 | −344 |
| flop, equity 30–45% | 71 | +30 | 20 | −388 |
| turn/river, equity <50% | 110 | +0 to +160 | 180 | −120 to −153 |

Safe to use where it drives **betting** (it is optimistic but the alternative is
worse). **Not** safe as an input to anything that *reduces* aggression, and not
safe multiway: with 2+ opponents at <35% equity, 275 hands checked for −252
bb/100 and only 3 bet — the `multiwayAir` guard is untestable from this data and
the pool arithmetic (0.485² = 23.5% both-fold vs 33% needed at half pot) says it
is right. **Keep `multiwayAir`.**

### 4c. What the AnteUp shown cards say this pool bets and calls rivers with

210 showdowns with a complete board, villain's last river action → category:

| villain river action | n | one pair or worse | two pair+ |
|---|---|---|---|
| checked the river | 68 | **50%** | 50% |
| **bet the river** | 64 | **16%** | **84%** |
| **raised the river** | 44 | **18%** | **82%** |
| shoved the river (subset) | 13 | 8% | **92%** |
| called a river bet | 8 | 38% | 63% |

River bet sizes: median **25bb** (p25 10.4, p75 55.1) — this pool bets the river
*large*. Three implications [measured]: a bluff-catcher facing a river bet beats
at most **16%** of that range, so the engine's folds are right and the rule
should extend to raises; a villain's river **check means very little** (half are
two pair+), confirming `measured-pool-profile`'s "do not treat checked-to-us as
weak"; and the villains who **call** rivers are not the ones who bet them (38%
of 8 observed calls are one pair or worse), so hero's thin river value bets face
a wider calling range than a generic model assumes.

---

## 5. Addendum: sizing policy (requested by the coordinator)

The opponent-profiling dossier's fold-vs-size gradient (limpers fold 19% to
≤3.5bb and 69% to >5.5bb, n=886; flop c-bet fold 51→78%; river fold 43→73%)
lands on a live target.

**Hero's actual sizes** [measured, 9,577 hands]. Postflop HU medians are 0.5
pot on the flop (n=396, only 20.7% above 0.7 pot), 0.6 on the turn (184) and
0.5 on the river (120) — i.e. hero lives in the 43–51%-fold band and almost
never reaches the 73–78% one. Preflop, the iso is **3.5bb over one limper**
(n=395), 4.5bb over two (235), 5.5bb over three (202), against a 2.5bb RFI
(530). 832 iso spots = **8.7% of all hands**, with the modal size sitting
squarely in the 19%-fold bucket: the single largest addressable mismatch here.

### Is the gradient confounded? [measured — the honest answer]

Two distinct objections, and they do not fare the same.

1. **"Bigger bets come from stronger ranges."** Testable on the AnteUp shown
   cards: bettor's holding by bet/pot, share one pair or worse —
   river **28% / 13% / 25% / 20%** across <0.40, 0.40–0.70, 0.70–1.05, >1.05 pot;
   turn 37 / 33 / 50 / 0; flop 15 / 22 / 80 / 0. **No strength gradient with
   size** (n = 5–20 per cell, so this bounds rather than proves). The AnteUp
   sample also independently reproduces the fold gradient (flop 57→75%, turn
   52→64%, river 43→67% from <0.40 to 0.40–0.70 pot), so the effect is not an
   artifact of one corpus.
2. **"A bigger bet mechanically folds out more of a fixed calling range."**
   True, and it is *the effect we want*, not a confound. Priced out: a river
   bluff at 0.35 pot getting 43% folds nets +0.23 pot; at 0.55 pot getting 67%
   folds it nets +0.49 pot. For pure value the two roughly wash
   (0.35×0.57 = 0.20 pot vs 0.55×0.33 = 0.18 pot collected) — so **size gains
   come from the bluff/semi-bluff and iso branches, not from value**.
3. **Unquantified:** board texture and street selection. Big bets cluster on
   dynamic boards and in polarised spots. This is the residual caveat and I
   cannot size it from 210 showdowns. **Flag it; the sim is the only control.**

**Hero's own isos already show the gradient** [measured, 830 iso raises]: the
share that ends the hand preflop runs **26.1% at ≤3.5bb → 18.5% at 3.6–5.5bb →
38.1% at >5.5bb**, and that bucket returns +421 ±361 bb/100 against +108 and +86.
Confounded — hero's size rises with the limper count, so the >5.5bb bucket also
faces *more* opponents on the flop (2.7 vs 2.0), which should hurt it and does
not. Treat as corroboration of direction only.

### An independent estimate for the iso change [inference from measured inputs]

Over one limper the pot is 2.5bb (1.5 blinds + 1 limp) and hero risks 3.5bb,
folding the field 19% of the time: fold-branch value **+0.475bb**. At 6.5bb the
same field folds 69%: **+1.725bb**. The fold branch alone is worth **+1.25bb per
iso spot**, and iso spots are 8.7% of hands → **+10.9 bb/100** as an upper bound.
The called branch is unpriced — hero risks 3bb more into a pool that calls with a
weaker range in a pot hero enters with a range and (usually) position advantage,
which should be non-negative but is not measured. Discounting the called branch
to zero-to-neutral gives a working range of **+3.5 to +10.9 bb/100**, which
brackets the paired sim below.

### Sim result

`sim-matrix3.mjs`: 4,500 deals at 0.01/0.02 6-max, 6,000 at 0.05/0.1 6-max,
1,500 at 0.05/0.1 8-max. `**` = CI excludes zero.

| variant | 0.01/0.02 6-max | 0.05/0.1 6-max | 0.05/0.1 8-max | pooled 6-max (10,500) |
|---|---|---|---|---|
| `allBig` (iso + flop 0.66 + turn/river 0.75) | +10.9 ±13.5 | +17.3 ±17.8 | +19.6 ±44.2 | **+14.5 ±11.7** |
| `isoBig` 5.5bb + 1/limper | +5.9 ±10.3 | +11.1 ±13.6 | +12.2 ±33.9 | +8.9 ±9.0 |
| `isoMid` 4.5bb + 1/limper | +3.6 ±8.4 | +6.8 ±10.8 | −0.7 ±22.7 | +5.4 ±7.2 |
| `riverBig` river ≥0.75 pot | +3.7 ±5.1 | +3.6 ±5.5 | +7.2 ±13.6 | +3.7 ±3.8 |
| `turnRiverBig` turn+river ≥0.75 | +5.1 ±6.0 | +1.1 ±8.2 | −4.3 ±24.3 | +2.8 ±5.3 |
| `cbet90` flop HU ≥0.90 pot | −4.4 ±7.8 | +7.8 ±9.0 | +9.7 ±16.7 | +2.6 ±6.1 |
| `cbet66` flop HU ≥0.66 pot | −1.7 ±5.0 | −0.9 ±5.3 | +9.1 ±15.7 | −1.3 ±3.7 |

Flips per 1,500 deals: 84–111 isos, 64–73 flop bets, 41–43 turn, 25–28 river.

**What resolves and what does not.** `allBig` is the only row whose pooled CI
excludes zero, and **`isoBig` is positive in all three cells** — that is the
robust finding, and it is also the one with independent measured support (§5,
above). `riverBig` is positive in all three cells but never clears its CI alone.
`turnRiverBig` is *weaker* than river-only and goes negative 8-max — adding the
turn does not help, so ship the river and leave the turn. The flop rows are
simply **unresolved**: negative at micro, positive at 0.05/0.1, sign-unstable.
One caveat cuts against every row here — the sim's villains call too wide
(`in-house-simulator`), which flatters the value half of any bigger-bet policy.

---

## 6. Ranked strategy changes

| # | change | evidence | effort | files / knobs |
|---|---|---|---|---|
| 1 | **Iso-raise sizing 5.5bb + 1/limper** (currently 3.5bb over one limper) | confirmed-by-sim (direction), measured pool gradient 19→69% fold, no strength confound | **0.5 d** + release | `decision.ts:546`; add `tuning.isoBase`/`isoPerLimper` for A/B. Client code — no pack path |
| 2 | **River bets floored at 0.75 pot** (river only — adding the turn made it worse) | confirmed-by-sim in direction (+3.7 ±3.8 pooled, positive in all 3 cells) | **0.5 d** + release | `sizing.ts` postflop fraction ladder, made street-conditional |
| 3 | **Value bets ≥0.75 pot on wet boards when equity ≥61%** | **confirmed-by-sim** — `wetUpsize` +4.6 ±3.7 pooled, the only style-pass row that resolves, and 34 flips / 1,500 deals | **0.5 d** + release | `sizing.ts`, gated on `analyseTexture().wetness > 0.5` |
| 4 | **Do not touch the flop c-bet size** | sim unresolved and sign-unstable (−4.4 micro, +7.8 at 0.05/0.1) | — | leave the flop ladder alone until a cleaner test |
| 5 | **Tighten BB flat defence** (fold the bottom of `CALL_BB`) | measured −201 ±144 vs −74 for folding — same position, so a blind-carry offset cancels in the differential; sim unresolved (+0.1 ±9.0 pooled to fold) | 1 d, **server pack only** | hornbotv2 `scout-strategy.ts`, key `vsr:BB:call` — ships without a client release |
| 6 | ~~Open one class tighter (`openShift +1`)~~ | **withdrawn** — +3.1 ±3.4 at micro but −4.7 ±6.8 at 0.05/0.1, −0.0 ±3.4 pooled | — | leave `openShift` at 0 |
| 7 | River bluff-catcher gate at `barrels ≥ 1` | hypothesis, ~3 decisions/3,000 deals | 0.5 d | `decision.ts:1057` |
| 8 | ~~Calldown discipline~~ | **closed** — do not reopen | — | — |
| 9 | ~~Station / nit profile exploits~~ | **refuted** (`nit` −6.6 ±10.2; conditional forms flip ~1 decision / 1,500 deals) | — | — |
| 10 | ~~Bluff dial as a default~~ | unresolved at 7,500 deals (+2.9 / +0.6 for level 3 / 6) | — | keep default off |
| 11 | ~~Widen the HU value gate~~ | **refuted by sim** (−2.4 ±3.2, both stakes) | — | `valueGate` stays at 0.61 |

**Why the two constructed exploit variants failed.** The *station* bundle
decomposes into three parts and only the wet-board value upsize contributes
(**+4.6 ±3.7** pooled); thin value HU is reliably negative (−2.4 ±3.2) and zero
river bluffs is inert. The *nit* bundle is **−6.6 ±10.2** pooled and negative at
both stakes — folding more to raises loses money here. Their conditional versions flip **0–1 decisions per
1,500 deals**, because the flagged set is tiny and is not where the money is.
This independently confirms the opponent dossier: **the lever is sizing, not
profiling.**

---

## 7. How much of the gap can strategy close?

| source | estimate | basis |
|---|---|---|
| iso sizing | +4 to +11 bb/100 | paired sim +8.9 ±9.0 (positive in all 3 cells); arithmetic bound +3.5 to +10.9 |
| river sizing | +1 to +5 bb/100 | paired sim +3.7 ±3.8, positive in all three cells |
| BB defence tightening | 0 to +2.5 bb/100 | measured differential (4/5 users); sim unresolved (+0.1 ±9.0) |
| wet-board value sizing | +1 to +4 bb/100 | paired sim +4.6 ±3.7 |
| everything else | +0 to +1.5 bb/100 | residual thin value, river gate |
| **strategy total** | **+6 to +20 bb/100** | the iso row carries it |
| stake selection (0.01/0.02 → 0.05/0.1+) | **+25 to +35 bb/100** | measured within- and across-user gradient |
| rake / table selection | not my lens | see the economics and table-selection dossiers |

**Honest framing:** strategy is now a *second-order* lever; the first-order one
is which table the user sits at. The package above, on top of a stake move, is
the difference between break-even and a product — but it will not get there from
0.01/0.02 on its own.

---

## Top 3 recommendations

1. **Raise the iso over limpers to 5.5bb + 1bb/limper** (`decision.ts:546`).
   Largest measured mismatch — 8.7% of hands sized into a 19%-fold bucket when a
   69%-fold bucket exists — and the only change with a large observational
   gradient, a positive paired sim at both stakes, and a showdown check that
   fails to find the obvious confound. Ship behind
   `tuning.isoBase`/`isoPerLimper` so the fleet can A/B it on `strategyHash`.
2. **Floor river bets at 0.75 pot; leave the turn and the flop alone.** River
   upsizing is positive in every sim cell, adding the turn makes it worse, and
   the flop is sign-unstable. The AnteUp data explains the river: this pool bets
   a 25bb median river itself and folds 43→67% across size bands.
3. **Stop funding calldown, profiling and fold-equity-calibration work.** All
   three are now measured dead ends: calldowns are 1.8% of hands and no longer
   negative; labels carry no postflop signal and the conditional exploits flip
   ~1 decision per 1,500 deals; and every fold-equity correction makes hero bet
   less, which the counterfactual says loses. Redirect to sizing and to the
   stakes/table-selection product surface.

## What would falsify this

- **Iso sizing.** An `isoBase 5.5` cohort shows the limped-pot class at or below
  the 3.5bb cohort over ≥2,000 iso spots. Or: re-running the fold gradient with
  board/street controls shows the >5.5bb bucket is mostly short-stack shoves —
  the size-strength confound I could only bound at n=5–20 per cell.
- **Turn/river sizing.** The paired delta reverses at 8-max, or the gain
  disappears once the sim's stack-off payoff bias (76% vs 58% real) is corrected;
  this is the variant most exposed to it.
- **Calldown "closed".** A clean ≥3,000-hand 1.8.0 cohort shows check-call hands
  back at −500 bb/100 with a monotone dose-response. The refutation rests on 170
  hands at ±435: it says "no longer measurable", not "zero".
- **BB defence.** Emptying the bottom of `CALL_BB` moves that class from −201
  toward −74 over ≥400 defends. If the *overall* winrate falls instead, the sim
  was right and the differential was a range-composition artifact.
- **The whole framing.** A 1.8.0+ round at 0.05/0.1, default tuning, clearly
  negative over ≥7,400 hands (`per-hand-sd-is-11`'s power figure for a ±25
  bb/100 verdict) means there is a leak the class breakdown cannot see.
