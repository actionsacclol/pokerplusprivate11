# Commitment theory

*Swarm 2026-08-15. Scope: when solver/GTO consensus says a stack goes in, expressed as rules
this bot can execute. Sources cited with URLs; fleet numbers computed by
`research/swarm-2026-08-15/commitment-theory.mjs` (in this directory).*

---

## Summary (5 lines)

1. **SPR is the right index and the bot does not use it.** `shared/poker/decision.ts` computes `spr`
   (line 748) and then uses it for one draw-exception (line 914) and one cosmetic string (line 1085);
   the commitment gate at line 297 keys on *start-of-hand depth* instead. Depth and SPR disagree
   constantly — the fleet's first-flop SPR runs p10 2.4 → p90 27.0 at broadly similar depths.
2. **The folk SPR bands are not folklore — they are geometry.** With pot-sized bets, stacks are
   *exactly* all-in after 1 / 2 / 3 / 4 bets at SPR **1 / 4 / 13 / 40**. That derivation reproduces
   the published bands (≤3 committed, 4–7, 7–13, 13+) and is confirmed independently by
   [plo365](https://www.plo365.com/spr-poker-explained/) and [grindlab](https://www.grindlab.gg/en/blog/spr-poker-explained).
3. **Pot odds are the wrong price for a committing action**, because the range that puts a stack in
   is not the range that bet. Hero needs equity against the *continuing* range, and the last-bet pot
   odds (33% at a pot-sized bet) understate it by roughly 15–25 points at low SPR against this pool.
4. **The fleet proves the point at p = 0.031.** The 18 stack-offs where the engine claimed 50–75%
   equity netted **−730.0bb** — more than the entire stack-off loss of −723.3bb — and won only
   7/18 = 38.9% against a claimed mean of 63.2%. Outside that band the engine's equity is fine
   (all-57 calibration p = 0.30). The leak is precisely the medium-strength commit.
5. **The implementable fix is a two-key gate**: (flop SPR band) × (hand class, with nut-ness and
   kicker), plus a hard "no one-pair stack-off above SPR 4" rule and a multiway shift of one full
   class. Concrete thresholds in §7.

---

## 1. SPR commitment theory: the bands, and why they are where they are

### 1.1 Definition and the standard bands

SPR = effective stack ÷ pot, measured **on the flop**, with effective stack = the smaller of the two
stacks ([GTO Wizard](https://blog.gtowizard.com/stack-to-pot-ratio/),
[thepokerbank](https://www.thepokerbank.com/strategy/concepts/spr/)).

Published band tables disagree at the margins but agree on the shape. Collected:

| Source | Low | Medium | High |
|---|---|---|---|
| [somuchpoker](https://somuchpoker.com/poker-term/mastering-poker-stack-to-pot-ratio-spr-strategy) | < 4 | 4–10 | > 10 |
| [thepokerbank](https://www.thepokerbank.com/strategy/concepts/spr/) | 0–6 | 7–16 | 17+ |
| [grindlab](https://www.grindlab.gg/en/blog/spr-poker-explained) | ≤ 3 committed | 3–8 | > 8 |
| [vip-grinders](https://www.vip-grinders.com/poker-strategy/stack-to-pot-ratio/) (403 to fetch; via search index) | "4 commitment zones", SPR 3–6 is the "decision range" | | |

The most usable published hand-class table is grindlab's, which is the one I would implement from:

| Flop SPR | Minimum hand to commit |
|---|---|
| 1–2 | Top pair, medium kicker |
| 2–4 | Top pair, top kicker |
| 4–7 | Two pair or better |
| 7–13 | Set or better |
| 13+ | Set or better, **or** a draw with equity *and* fold equity |

Corroborating fragments: "above SPR 4, stacking off with a single pair, no matter how strong, starts
to get dicey" and "overpairs do well in SPRs of 6 and below"
([Upswing glossary](https://upswingpoker.com/glossary/stack-to-pot-ratio-spr/),
[Upswing worked hands](https://upswingpoker.com/stack-to-pot-ratio-poker-hands/)). GTO Wizard's own
worked example moves the same way with depth: at SPR ~2 any top pair is committed and most flush
draws are live; at SPR ~5 top pair is marginal and a bare OESD folds; at SPR 16 top pairs are
*indifferent to folding* and only combo draws remain pure calls
([GTO Wizard](https://blog.gtowizard.com/stack-to-pot-ratio/)).

**Consensus level: solid.** Every source above puts one-pair commitment below SPR ~4 and demands
two-pair-plus above it. The disagreement is over where "high" starts (8 vs 10 vs 17), not the order.

### 1.2 Why 1 / 4 / 13 — the geometric derivation

This is the part usually asserted rather than derived. It is elementary and worth putting in code
comments, because it tells you the bands are *not* a matter of taste.

Take k equal bets of fraction *f* of the pot, each called. Each round multiplies the pot by
(1 + 2f), and after k rounds each player has put in ((1+2f)^k − 1)/2 pots. Set that equal to the
starting SPR and you get the SPR at which exactly k bets get the stacks in:

```
bet size   1 bet   2 bets  3 bets  4 bets    (SPR at which stacks are exactly all-in)
33% pot     0.33    0.89    1.81    3.36
half pot    0.50    1.50    3.50    7.50
2/3 pot     0.67    2.22    5.85   14.32
pot         1.00    4.00   13.00   40.00
```

(computed by `commitment-theory.mjs`, §7d of its output.)

So the canonical bands are the pot-sized-bet ladder: **SPR 1 = one bet, SPR 4 = two bets, SPR 13 =
three bets, SPR 40 = four bets.** plo365 states exactly this ladder independently — "New SPR =
(Current SPR − 1)/3 after a pot-sized bet", and SPR 13 → 4 → 1 → all-in across flop/turn/river
([plo365](https://www.plo365.com/spr-poker-explained/)).

Two consequences a bot can use directly:

- **Below SPR 1 there is no decision left**: one bet is a shove, and the pot odds on it are so good
  that "folding is rarely correct" (plo365 puts the forced-commitment threshold at SPR 1.0–1.5).
- **At SPR 4 you are two bets from stacks.** That is why one pair dies there: you must be willing to
  put the stack in on the *second* bet, which means being right about a range that has already
  bet twice.

### 1.3 What the fleet's SPRs actually are

`commitment-theory.mjs`, run over the four clean exports:

```
postflop SPR distribution:  p10=1.2  p25=2.7  median=5.9  p75=12.2  p90=22.6   (n=1399 acted)
first-flop-decision SPR:    p10=2.4  p25=4.1  median=8.4  p75=15.6  p90=27.0   (n=525)
```

The **median flop SPR is 8.4**. Under every table in §1.1 that is set-or-better territory, and the
bot's own gate (§6) is happy to commit a single pair there whenever the stack is 40–100bb. That
mismatch is the single clearest actionable finding in this dossier.

---

## 2. The equity threshold: why pot odds understate it

### 2.1 Three different prices, and the bot only prices two of them

**(a) Last-bet pot odds.** Facing a bet of *f* × pot that puts you all-in, break-even equity is
f/(1+2f):

| f (bet ÷ pot) | 0.33 | 0.5 | 0.67 | 1.0 | 1.5 | 2.0 |
|---|---|---|---|---|---|---|
| break-even equity | 19.9% | 25.0% | 28.6% | 33.3% | 37.5% | 40.0% |

**(b) Whole-stack price.** If calling now means calling again on later streets, the honest price is
the price of the whole remaining stack, not the increment. `decision.ts:283-287` already implements
this as `commitFloor` = max(potOdds + 0.03, rest/(pot + 2·rest − toCall)). That is correct in shape.

**(c) Equity against the range that *continues*.** This is the price the bot mostly does not pay,
and it is the one that matters. The engine has the machinery — `equityWhenCalled` at
`decision.ts:761-772` and the `jam` / `raise` narrowing flags at `decision.ts:706-712` — but the
`commitBlocked` test at `decision.ts:822-823` compares `eq` against `commitFloor`, i.e. against a
*pot-odds-derived* number, with only a +0.03 cushion and a +0.05 escape hatch.

### 2.2 Why the conditioning matters, formally

When hero bets or raises for a stack, the outcomes are not "I have E equity". They are:

```
EV(jam) = F·P  +  (1 − F)·[ (P + 2r)·E_c − r ]
```

where F = fold frequency, P = pot before the jam, r = remaining stack, and **E_c = equity against
the continuing range**, not against the arrival range. Solving for the break-even:

```
E_c* = [ r − F·P/(1 − F) ] / (P + 2r)
```

The fold-equity term is a *subsidy*, and it collapses exactly when the pot is big and the stack is
small relative to it — i.e. exactly at the commitment point. At F = 0 this reduces to the last-bet
pot-odds line. The asymmetry consensus states plainly: betting "folds out weaker hands (winning
100% of the pot) while inducing calls from stronger hands"; medium-strength hands used
polarized "would simply fold out worse and get called by better"
([Upswing, raw vs realized equity](https://upswingpoker.com/raw-equity-vs-realized-equity/)).

For a **call** that closes the action there is no F term at all, so the whole question is E_c, and
E_c is computed against a range that has voluntarily put a stack in. GTO Wizard's equity-realization
work is the canonical statement of the general effect: hands "that would call if the bet were
all-in (guaranteeing equity realization) must fold because they will play poorly on future streets";
realization runs "over 100% against small bets" and "half or less against very large bets"
([GTO Wizard, Equity Realization](https://blog.gtowizard.com/equity-realization/)). Their worked
J♥T♦9♥ example gives real magnitudes: 98s with a backdoor flush realizes ~50%, without it <25%,
and A♦2♦ realizes <2% out of position versus ~100% in position — the *same hand*, and a 50×
difference in what the equity number is worth.

**Consensus level: solid on the mechanism, soft on the magnitude.** No source gives a universal
"add X points". The magnitude is board- and range-specific, which is why the rule below is expressed
as a hand-class gate rather than an equity offset.

### 2.3 The magnitude, measured on this pool

The fleet gives a direct read. For the 57 stack-offs, `commitment-theory.mjs` compares the equity
the engine claimed at the committing decision with whether the hand actually won:

```
claimed equity      n   won   net(bb)    avg   meanClaim  actualWin%
< 40%              18     8    -134.7    -7.5      21.7%       44.4%
40-50%              3     2     -55.0   -18.3      46.6%       66.7%
50-60%              8     3    -373.8   -46.7      56.0%       37.5%
60-75%             10     4    -356.1   -35.6      69.0%       40.0%
75%+               18    13     196.3    10.9      88.0%       72.2%

all 57: mean claimed 57.0%, actual win rate 52.6%
```

Combining the two middle-strength bands:

```
claimed 50-75%: n=18, mean claim 63.2%, won 7/18 = 38.9% [Wilson 95%: 20.3-61.4%], net -730.0bb
```

Binomial test (computed inline, see §9): P(X ≤ 7 | n=18, p=0.632) = **0.031**. The claimed mean sits
*outside* the 95% interval. By contrast the whole-sample test P(X ≤ 30 | n=57, p=0.570) = 0.296 —
not significant. **The engine's equity is well calibrated in general and badly overstated in exactly
the band where commitment theory says you must not commit.** The 75%+ band is also low
(13/18 vs 88% claimed, p = 0.056) which is the same effect in weaker form.

Caveat, stated plainly: "won the hand" ≠ "won the all-in" — folded-out pots count as wins and chops
count as losses in this measure. It is a proxy. But the direction and the money agree: those 18
hands are −730.0bb against a total stack-off loss of −723.3bb.

---

## 3. Effective stacks: covered vs covering

**Theory answer: in a cash game there is no asymmetry, and any model that says otherwise is wrong.**
Cash chips have linear dollar value; ICM is tournament-only
([GTO LAB](https://gtolab.com/tournament-poker-strategy/icm-strategy/icm-vs-chip-ev/),
[legaluspokersites](https://www.legaluspokersites.com/blogs/differences-between-icm-and-chip-ev/)).
In an all-in, both players risk min(stacks) and win min(stacks). The covering player's excess chips
are simply not in the hand. There is no "risk premium" for the covered player and no bubble factor.
Stake.us free-play with unlimited top-ups is the purest possible chip-EV game — there is not even a
bankroll-ruin argument.

Where the covering player genuinely differs is **before** the all-in: they can threaten multiple
streets against the *other* opponents in a multiway pot, and they are the only one who can put a
second opponent to a decision for their whole stack. That is a multiway effect (§5), not a
heads-up one.

The measured fleet split, for completeness (`effectiveBB` vs `stackBB` on the hand's first decision;
`effectiveBB` is `min(heroStack, max(villainStacks))` — `electron/system/autopilot.ts:2088-2090`):

```
hero COVERED (eff == own stack):  47 stack-offs, net -251.5bb, avg  -5.4bb
hero COVERS  (eff <  own stack):  10 stack-offs, net -471.9bb, avg -47.2bb
```

This is the *opposite* of the covered-player hypothesis sketched in
`scripts/stackoff-forensics.mjs` (option (a) in its header). Hero loses far more per hand when hero
is the one doing the covering. n = 10 so this is not conclusive, and the measurement is taken
preflop, when the effective stack still counts villains who later fold — but the theory says there
should be no covered/covering asymmetry at all, and the data does not support building one.

**Recommendation: do not add covered/covering logic.** Use effective stack for SPR and stop there.

---

## 4. Reverse implied odds and the second-best-hand traps

### 4.1 The class list

Consensus hand classes with reverse implied odds, from
[Upswing](https://upswingpoker.com/reverse-implied-odds/),
[PokerStrategy](https://www.pokerstrategy.com/glossary/Reverse-implied-odds/) and
[somuchpoker](https://somuchpoker.com/poker-term/reverse-implied-odds-definition-poker-strategy-guide):

| Trap class | Why it loses stacks | Detectable from the code's current data? |
|---|---|---|
| Top pair, weak/medium kicker | Dominated by the same top pair with a better kicker; cannot fold | **Yes** — `strength.ts:35-43` already labels ", weak kicker" / ", good kicker" / ", top kicker" |
| Underfull (e.g. 55 on K-5-5, or 2nd-nut boat) | Loses only to a bigger boat, but that is exactly what jams | **No** — `MADE_LABELS[6]` is a bare "Full house" (`strength.ts:226-233`) |
| Non-nut flush | The 4th/5th flush stacks off; yours pays it | **No** — `MADE_LABELS[5]` is a bare "Flush"; nut-ness only exists for *draws* (`nut-draw`) |
| Low end of a straight | The other end has it | **No** — `MADE_LABELS[4]` is a bare "Straight" |
| Dominated flush draw | Hitting costs a stack | **Partly** — `flushDraw: 'nut-draw' \| 'draw'` distinguishes it |
| Second pair / weak pair calling down | No outs, RIO on every street | Yes via `PAIR_LABELS` |

Upswing's worked numbers: 6♥6♣ on K93-2 facing 75% pot has 39% equity against a 30% pot-odds
requirement and is still a **fold**, because there are only 2 outs and a river bet is coming. And
PioSolver has J5s-without-a-flush-draw folding ~73% of the time where 53s is close to a pure call —
same equity ballpark, opposite conclusion, purely on reverse implied odds
([Upswing](https://upswingpoker.com/reverse-implied-odds/),
[thebettingstrategy](https://thebettingstrategy.com/reverse-implied-odds-the-hidden-cost-of-dominated-hands-explained/)).

The scaling rule is the one to implement: **reverse implied odds scale with the remaining stack.**
The same top-pair-weak-kicker costs a portion of a 30bb stack and an entire 200bb stack
([somuchpoker](https://somuchpoker.com/poker-term/reverse-implied-odds-definition-poker-strategy-guide)).

### 4.2 The fleet's traps, by name

`commitment-theory.mjs` classifies each stack-off by the engine's own `handLabel` at the committing
decision (`~` marks rows where the exact commit decision could not be reconstructed and the last
logged decision was used instead):

```
class               n   won   net(bb)     avg   meanEq  actualWin%
set/trips           8     6     139.4    17.4    85.0%      75.0%
full house          1     1      91.2    91.2    85.3%     100.0%
TP good kicker      2     1      -3.5    -1.8    67.8%      50.0%
straight            2     1      -5.0    -2.5    93.8%      50.0%
weak pair          13     9     -77.9    -6.0    43.2%      69.2%
overpair            3     2    -109.2   -36.4    71.7%      66.7%
two pair            6     2    -134.8   -22.5    62.8%      33.3%
TPTK                4     1    -185.7   -46.4    46.5%      25.0%
TP mid kicker       1     0    -241.0  -241.0    56.8%       0.0%
flush               4     2     -82.2   -20.5    92.8%      50.0%
```

Read that column of losses against §4.1. **Every category on the loss side is a
second-best-hand class**: one pair (TPTK/TP mid, −426.7bb over 5 hands), two pair on boards where
better two pairs and sets exist (−134.8bb), a bare made flush that was presumably not the nuts
(−82.2bb over 4, despite a claimed **92.8%** mean equity), an overpair (−109.2bb). Sets and boats —
the classes with no reverse implied odds — are the only ones showing net profit (+230.6bb over 9).

The single worst flush hand: `Alnsolis 2026-08-14T07-22-06` hand 30, turn ALL-IN, 143.0bb committed
at **82% claimed equity**, result −143.0bb, start-of-hand effective 164.5bb, flop SPR 8.9. A made
flush at 82% claimed equity losing a 164bb stack is the textbook non-nut-flush stack-off, and the
engine has no representation for "is this the nuts".

---

## 5. Multiway

Two solid, implementable numbers from [GTO Wizard's multiway
material](https://blog.gtowizard.com/10-tips-multiway-pots-in-poker/):

**(a) Per-player defence collapses as α^(1/n).** With α = f/(1+f) the total defence required, each
of n defenders folds α^(1/n):

```
half-pot bet (alpha 33.3%): 1 defender folds 33.3% | 2 each fold 57.7% | 3 each fold 69.3%
pot-sized bet (alpha 50.0%): 1 defender folds 50.0% | 2 each fold 70.7% | 3 each fold 79.4%
```

So each individual defender is *much tighter* multiway — which means the range that continues
against your commit is much stronger per player, on top of there being more of them.

**(b) Hand-strength requirements move up a full class.** GTO Wizard notes two pair and strong top
pair can fall *behind* the collective calling range facing standard overbets multiway;
somuchpoker's summary of the same solver data puts "two pair is often the minimum threshold for pot
commitment in multiway pots" *at SPRs where top pair suffices heads-up*.

The fleet agrees on the money if not the frequency:

```
heads-up        36 stack-offs, net -261.1bb, avg  -7.3bb, meanEq 62.9%, won 52.8%
multiway (2+)   21 stack-offs, net -462.3bb, avg -22.0bb, meanEq 47.0%, won 52.4%
```

Same win rate, triple the loss per hand. That is the signature of committing with hands that beat
one range and not two.

`decision.ts:297-311` already shifts by `villains` — but only in the deep bands, and it uses
`villains === 1` as the heads-up test. That part of the design is correct and should be kept and
extended down into the shallower bands.

---

## 6. What the code does today

`shared/poker/decision.ts`, read at 2026-08-15 (file mtime 2026-08-13 16:20):

| Location | What it does | Verdict against §1–§5 |
|---|---|---|
| `:253` `COMMIT_TRIGGER_FRAC = 0.4` | a stack-off is ≥40% of start-of-hand stack | fine as a *trigger*, wrong as the *index* |
| `:260` `COMMIT_MIN_BB = 25` | gate ignores pots under 25bb | fine |
| `:283-287` `commitFloor` | max(potOdds + 0.03, whole-stack breakeven) | right shape, cushion far too small (§2) |
| `:297-311` `commitBandOk` | hand class by **start-of-hand effective depth** (≤40 / ≤100 / deep) | **wrong key** — should be flop SPR (§1.3) |
| `:300`, `:306` `/^(Overpair\|Top pair)/` | permits any top pair, including ", weak kicker" | **regex admits the #1 RIO class** (§4) |
| `:706-712` `jam` / `raise` narrowing | prices `eq` against a jam-narrowed range | correct, and the best thing in the file |
| `:761-772` `equityWhenCalled` | equity vs the continuing model | **computed but not used by the commit gate** |
| `:822-823` `commitBlocked` | `eq < floor \|\| (!bandOk && eq < floor + 0.05)` | the +0.05 escape hatch is how a deep one-pair stack-off gets through |
| `:748`, `:914`, `:1085` | `spr` is computed and then used for a draw exception and a HUD string | **SPR is present and unused** |

Worked example of the escape hatch firing: `Alnsolis 2026-08-14T13-51-25` hand 40 — TPTK, turn CALL,
132.0bb committed of a 181.5bb start-of-hand effective stack, flop SPR 3.9, engine equity 59%
against a 31% requirement, **result −132.5bb**. `commitBandOk` returns false there (deep + category
1), but 0.59 clears `floor + 0.05` easily, so the class rule is overridden by an equity number that
§2.3 shows is systematically overstated in exactly this band.

---

## 7. The rules, concrete enough to implement

Numbers below are the synthesis of §1–§5. Where sources disagree I took the tighter of the two,
because §2.3 shows this engine's equity is optimistic precisely at the margin.

### R1 — Index commitment on flop SPR, not depth

Compute and cache `flopSPR = effectiveStackAtFlop / potAtFlop` once, at the first flop decision, and
carry it through the hand. `decision.ts` already has `sprOf` (`shared/poker/odds.ts:36`); the change
is to snapshot it at the flop instead of recomputing per decision (the decision-point SPR is ~0.5–2
by the time the gate matters — see the `cSPR` column in §9 — which is why the current code was right
to distrust it).

### R2 — The commitment band table

Replace `commitBandOk`'s depth ladder with this, keyed on `flopSPR`, using `strength.category`
(0=high card … 3=trips/set, 4=straight, 5=flush, 6=boat):

| flopSPR | heads-up minimum | multiway (2+) minimum |
|---|---|---|
| ≤ 1 | any pair, or any draw with ≥8 outs | top pair |
| 1 – 2 | top pair with a kicker ≥ T *(not "weak kicker")* | top pair top kicker / overpair |
| 2 – 4 | top pair top kicker, or overpair | two pair |
| 4 – 7 | two pair | set (category ≥ 3) |
| 7 – 13 | set (category ≥ 3) | set, and see R4 for nut-ness |
| > 13 | set, **or** a draw with ≥12 outs *and* modelled fold equity ≥ 0.35 | two-pair-plus that is the effective nuts |

Hard rule sitting over the top: **no single pair commits above flop SPR 4, at any depth, ever.**
Every source in §1.1 supports this; the fleet's five one-pair stack-offs cost −426.7bb.

### R3 — Kill the weak-kicker admission

The regex `/^(Overpair|Top pair)/` at `decision.ts:300` and `:306` must not match
`"Top pair, weak kicker"`. Concretely: require `!/weak kicker/.test(strength.label)` in every band
at or above SPR 2, and at SPR 2–4 require `/top kicker|good kicker|^Overpair/`.
`strength.ts:35-43` already produces these labels — this is a one-line change with, on this data,
a −241.0bb hand behind it (`Caba73 2026-08-13T01-10-30` hand 20, "Top pair" mid kicker).

### R4 — Add nut-ness, then use it

`shared/poker/strength.ts` has no notion of nut-ness for *made* hands: categories 4, 5 and 6 come
back as bare "Straight" / "Flush" / "Full house" (`strength.ts:226-233`). Add a `nutness` field —
"nuts" / "second-nuts" / "weak" — computed by enumerating the boards' better completions:

- **Flush**: rank hero's flush card against the missing higher cards of that suit. A flush below the
  second-nut is not a commit hand above SPR 4.
- **Full house**: an *underfull* (hero's pair is lower than the board's pairable card, or hero holds
  the smaller of two board-paired ranks) is not a commit hand above SPR 7.
- **Straight**: the low end of a two-way straight is not a commit hand above SPR 4.

Fleet evidence: 4 made-flush stack-offs at a **92.8% mean claimed equity** netting −82.2bb, and the
worst single one (`Alnsolis 2026-08-14T07-22-06` hand 30) losing 143.0bb at 82% claimed equity.
An engine that thinks a flush is 92.8% to win and loses half of them does not know what the nuts is.

### R5 — Price the commit against the continuing range, not against pot odds

At the commitment point, replace `eq` in `commitBlocked` (`decision.ts:822-823`) with
`equityWhenCalled(model)` — the function already exists at `:761`. Then:

- raise the cushion from **+0.03 to +0.10** over `commitFloor` for any committing CALL, and
- **delete the `+0.05` band-override escape hatch**, or restrict it to `strength.category >= 3`.

Rationale, with the number: on this pool the medium band overstates by ~24 points (63.2% claimed
vs 38.9% realised, p = 0.031). A +0.10 cushion is conservative against that, not aggressive.

### R6 — Multiway shifts one full class

For `villains >= 2`, apply R2's right-hand column at every SPR, not only in the deep bands. The
justification is arithmetic, not taste: each defender folds α^(1/n), so with two defenders facing a
pot-sized bet each is folding 70.7% rather than 50% — the continuing range per player is far
stronger. Fleet: multiway stack-offs lose 3× per hand what heads-up ones do (−22.0 vs −7.3bb).

### R7 — Semi-bluff commits need real fold equity, and the threshold should scale with SPR

`decision.ts:857-866` already requires `raisePlan.foldEquity >= 0.35` for an all-in semi-bluff and
blocks deep jams. Keep it, and add the SPR key: a draw may commit **only** at flopSPR ≤ 1 (pot odds
carry it) or at flopSPR > 13 with ≥12 outs and fold equity ≥ 0.35 (the GTO Wizard SPR-16 result:
"only combo draws remain pure calls"). Between SPR 1 and 13 a bare draw is never a commit —
GTO Wizard's SPR-5 example folds a bare OESD outright.

### R8 — Do not build covered/covering logic

§3. In a chip-EV cash game the covered player has no different problem. Use effective stack for SPR
and nothing else. (This contradicts hypothesis (a) in `scripts/stackoff-forensics.mjs`'s header, and
the data leans the other way anyway: hero's 10 covering stack-offs average −47.2bb against −5.4bb
for the 47 covered ones.)

---

## 8. Confidence

**Confident (solid consensus + fleet agreement):**

- SPR, measured on the flop off the effective stack, is the correct index for commitment. Universal
  across every source in §1.1.
- The 1 / 4 / 13 / 40 ladder is arithmetic, not opinion, and it is independently stated by plo365.
- One pair should not commit above SPR ~4 heads-up. Every source; five fleet hands at −426.7bb.
- Multiway requires roughly one class more. GTO Wizard's α^(1/n) result is a proof, not a heuristic.
- Reverse-implied-odds classes (weak kicker, underfull, non-nut flush, low-end straight, dominated
  draw) are the stack-off traps. Universal, and the fleet's loss column is entirely made of them.
- The engine's equity is significantly overstated in the 50–75% band (p = 0.031) and fine elsewhere
  (p = 0.30).
- Cash games have no covered/covering asymmetry (ICM is tournament-only).

**Reasonably confident, one-source or inferred:**

- The specific SPR→minimum-hand table in R2 is grindlab's, tightened by one notch using GTO Wizard's
  worked examples. No solver output I could reach states it as a table; it is a synthesis.
- The +0.10 cushion in R5 is calibrated from this pool's 24-point overstatement, not from theory. It
  is a bot-specific correction and should be re-measured after 1,000 more hands.
- "≥12 outs" in R7 for a deep draw commit is my rendering of GTO Wizard's "combo draws"
  (9♥7♥ / 7♥6♥ on JT9 = pair + open-ender + backdoor ≈ 12–15 outs). Not a quoted threshold.

**Speculation, flagged as such:**

- That the −730.0bb medium-band loss would become ~0 under R2+R3+R5. Folding those hands earlier
  still costs whatever was already in; the counterfactual is not computable from the export because
  the log does not record the pot at each committing action reliably (see §10).
- That the loss column's "flush" and "two pair" hands were non-nut. The export has `handLabel`, not
  the board-relative nut-ness, so this is inference from class frequencies, not measurement.

---

## 9. Numbers, and the script that produced them

Script: `C:/Users/Krypt/Desktop/pokerai/research/swarm-2026-08-15/commitment-theory.mjs`

```
node research/swarm-2026-08-15/commitment-theory.mjs \
  C:/Users/Krypt/Desktop/data/krypt-poker-Alnsolis-2026-08-15T15-28-28.json \
  C:/Users/Krypt/Desktop/data/krypt-poker-Caba73-2026-08-15T04-15-26.json \
  C:/Users/Krypt/Desktop/data/krypt-poker-eranfuh-2026-08-15T04-59-55.json \
  C:/Users/Krypt/Desktop/data/krypt-poker-tnofasho-2026-08-15T17-45-20.json
```

It applies all four data rules (CrapsCruz713 excluded by not being passed; `mode !== 'assistant'`;
`resultBB ≥ 20 && heroCommittedBB ≤ 1` dropped; rebuys never added back), and defines a stack-off
exactly as `scripts/fleet-report.mjs:141-149` does, so the count reconciles: **57 stack-offs,
net −723.3bb**, matching the canonical fleet report.

Binomial p-values were computed with:

```js
const C=(n,k)=>{let r=1;for(let i=0;i<k;i++)r=r*(n-i)/(i+1);return r};
const cdf=(k,n,p)=>{let s=0;for(let i=0;i<=k;i++)s+=C(n,i)*Math.pow(p,i)*Math.pow(1-p,n-i);return s};
cdf(7,18,0.632)  // 0.0312  medium-strength band
cdf(13,18,0.880) // 0.0558  75%+ band
cdf(30,57,0.570) // 0.2959  all stack-offs
```

Key output tables (full run reproduces all of these):

```
── commitment SPR (effective/pot at the committing decision) ──
band          n  won   net(bb)    avg  meanEq  realWin%
SPR <= 1     23   10    -428.6  -18.6   64.8%     43.5%
SPR 1-2      17   10      15.4    0.9   63.3%     58.8%
SPR 2-4       6    3     -47.0   -7.8   45.9%     50.0%
SPR 4-7       5    4     -11.0   -2.2   53.5%     80.0%
SPR 7-13      2    1     -99.0  -49.5   21.2%     50.0%
SPR 13+       4    2    -153.0  -38.3   25.4%     50.0%

── flop SPR (the SPR solver theory indexes on) ──
SPR <= 1      4    3     101.0   25.3   71.1%     75.0%
SPR 1-2       6    4     109.8   18.3   63.6%     66.7%
SPR 2-4      15    7    -310.8  -20.7   70.8%     46.7%
SPR 4-7       8    4    -100.4  -12.6   56.9%     50.0%
SPR 7-13      5    2    -245.7  -49.1   53.8%     40.0%
SPR 13+       4    1    -242.0  -60.5   56.4%     25.0%

── street the commitment happened on ──
preflop      15    9     -35.3   -2.4   38.3%     60.0%
flop          9    5      73.3    8.1   61.9%     55.6%
turn         18   10    -411.4  -22.9   68.7%     55.6%
river        15    6    -350.0  -23.3   59.0%     40.0%

── start-of-hand depth (what commitBandOk keys on today) ──
<= 25bb      11    7      51.5    4.7   49.5%     63.6%
25-40bb       8    3     -33.6   -4.2   46.4%     37.5%
40-100bb     19   11    -165.1   -8.7   56.3%     57.9%
100bb+       19    9    -576.2  -30.3   66.7%     47.4%
```

Note the **turn** row: 18 commits, −411.4bb, at a 68.7% mean claimed equity and a 55.6% win rate.
The turn is where the medium-strength commit lives — one card to come, SPR compressed to ~1, and the
hand class one notch too weak. Under the pot-sized ladder (§1.2) a turn commit at flop SPR 4 is the
*second* bet, which is exactly the spot R2 says needs two pair.

Worst individual hands, all reproducible from the per-stack-off dump the script prints last:

| who | session | hand | street | action | committed | claimed eq | result | class |
|---|---|---|---|---|---|---|---|---|
| Caba73 | 2026-08-13T01-10-30 | 20 | (trail broken) | — | 241.0bb | 57% | −241.0 | top pair, mid kicker |
| Caba73 | 2026-08-13T01-31-15 | 37 | turn | CALL | 156.4bb | 73% | −156.4 | overpair |
| Alnsolis | 2026-08-14T07-22-06 | 30 | turn | ALL-IN | 143.0bb | 82% | −143.0 | flush |
| Alnsolis | 2026-08-14T13-51-25 | 40 | turn | CALL | 132.0bb | 59% | −132.5 | TPTK |
| Caba73 | 2026-08-13T16-42-16 | 1 | turn | ALL-IN | 100.0bb | 72% | −100.0 | set |
| Alnsolis | 2026-08-13T21-50-40 | 89 | river | BET | 96.5bb | 87% | −99.5 | two pair |
| Caba73 | 2026-08-13T01-10-30 | 10 | flop | BET | 99.5bb | 19% | −99.5 | TPTK |
| tnofasho | 2026-08-13T23-29-53 | 4 | flop | CALL | 96.0bb | 46% | −97.0 | weak pair |

---

## 10. What I could NOT determine — flags

1. **Whether the commitment gate was live in the build these hands were played on.** The gate's own
   comment (`decision.ts:243-251`) cites the 2026-08-13 fleet report, `decision.ts` was last
   modified 2026-08-13 16:20 PDT, and `dist-electron/main.js` is dated **2026-08-12 23:07** — i.e.
   the local build predates the gate. The only local installer is
   `release/Krypt-Poker-Plus-Setup-1.0.0.exe` (2026-08-11) while the exports report app 1.4.1, so the
   shipped binary was built elsewhere and I cannot inspect it. 34 of the 57 stack-offs are dated
   after the source edit. **Someone with the 1.4.1 build must confirm** whether §6's findings
   describe shipped behaviour or only source. If the gate is *not* shipped, §6 is a forecast, not a
   post-mortem, and the theory rules in §7 are still what to ship.
2. **`committedBB` is missing on 1,042 of 4,391 acted decisions (23.7%)** — cleanly all-or-nothing
   per session, and every affected session is dated ≤ 2026-08-13T20:50 (Caba73's 17 early sessions,
   eranfuh's 12). `commitCall` at `decision.ts:327` and `:648` reads `spot.committedBB ?? 0`, so if
   the field was absent in the *Spot* (not merely in the recorder), the entire telescoping-commitment
   detection degrades to "this single action is ≥40% of the remaining stack" — which is precisely the
   failure the gate exists to prevent. **I could not determine whether the field was absent from the
   Spot or only from the recorded snapshot.** Grep target: whoever populates `committedBB` in
   `electron/system/autopilot.ts`.
3. **Two stack-off decision trails are entirely stale.** `Caba73 2026-08-13T01-10-30` hand 20 logs
   four CHECK decisions across preflop/flop/turn/river with `potBB` frozen at 3, `stackBB` frozen at
   273.5 and `spr` frozen at 42 — while the hand event books 241.0bb committed and −241.0bb. The
   engine was solving a stale table read. The fleet's single biggest loss therefore cannot be
   attributed to a strategy decision at all. Same pattern on `Alnsolis 2026-08-14T10-01-53` hand 127.
   That is 2/57 by the frozen-pot test, but only 35/57 stack-offs have a *reconstructible* commit
   decision at all, so the true rate of degraded trails is somewhere between 2 and 22 of 57.
4. **The per-hand ledger and the canonical net disagree by ~790bb.** Summing `resultBB` over the
   4 clean files gives −2,072.6bb / 2,758 hands (−75.1 bb/100); `scripts/fleet-report.mjs` reports
   −1,427.5bb / −51.7 bb/100 because it uses the last `netBB` on pre-R-1 sessions instead of the
   per-hand sum (`fleet-report.mjs:185-193`). Both are defensible; they are not the same number.
   **Every ratio in this dossier is computed on stack-off subsets where the two agree** (the
   stack-off total of −723.3bb reconciles exactly), but any "share of total loss" claim inherits the
   ambiguity. I have avoided making one.
5. **Vip-grinders' "4 commitment zones and breakeven equity table"** returned HTTP 403 to direct
   fetch and I only have it via the search index. Its numbers are quoted in §1.1 second-hand and
   should not be treated as verified.
6. **No true solver output.** Everything here is training-site and book-derived consensus plus this
   fleet's own data. Nobody ran PioSolver or GTO Wizard for this dossier, and I could find no
   free, citable solver dump giving an SPR × hand-class commitment matrix. If a GTO Wizard
   subscription is available, the single highest-value query is: *BTN vs BB single-raised pot, 100bb,
   what fraction of top-pair combos are in the flop check-raise-all-in range at SPR 4 vs SPR 9?*
   That would replace R2's synthesised table with measurement.

---

## Sources

- [GTO Wizard — Stack-to-pot ratio](https://blog.gtowizard.com/stack-to-pot-ratio/)
- [GTO Wizard — Equity Realization](https://blog.gtowizard.com/equity-realization/)
- [GTO Wizard — The Trouble With Implied Odds](https://blog.gtowizard.com/the-trouble-with-implied-odds/)
- [GTO Wizard — 10 Tips for Multiway Pots](https://blog.gtowizard.com/10-tips-multiway-pots-in-poker/)
- [GTO Wizard glossary — Pot committed](https://pages.gtowizard.com/glossary/pot-committed/)
- [GTO Wizard help — Force all-in threshold / custom solving](https://help.gtowizard.com/how-to-build-custom-solutions/)
- [Upswing — Reverse Implied Odds](https://upswingpoker.com/reverse-implied-odds/)
- [Upswing — Raw equity vs realized equity](https://upswingpoker.com/raw-equity-vs-realized-equity/)
- [Upswing — SPR glossary](https://upswingpoker.com/glossary/stack-to-pot-ratio-spr/)
- [Upswing — Stack-to-Pot Ratio: 3 Hands](https://upswingpoker.com/stack-to-pot-ratio-poker-hands/)
- [The Poker Bank — Stack to Pot Ratio](https://www.thepokerbank.com/strategy/concepts/spr/)
- [GrindLab — SPR in Poker](https://www.grindlab.gg/en/blog/spr-poker-explained)
- [SoMuchPoker — SPR advanced guide](https://somuchpoker.com/poker-term/mastering-poker-stack-to-pot-ratio-spr-strategy)
- [SoMuchPoker — Reverse implied odds](https://somuchpoker.com/poker-term/reverse-implied-odds-definition-poker-strategy-guide)
- [PLO365 — SPR, commitment thresholds and geometric sizing](https://www.plo365.com/spr-poker-explained/)
- [PokerStrategy — Reverse implied odds](https://www.pokerstrategy.com/glossary/Reverse-implied-odds/)
- [The Betting Strategy — Reverse implied odds (PioSolver J5s/53s)](https://thebettingstrategy.com/reverse-implied-odds-the-hidden-cost-of-dominated-hands-explained/)
- [GTO LAB — ICM vs Chip EV](https://gtolab.com/tournament-poker-strategy/icm-strategy/icm-vs-chip-ev/)
- [LegalUSPokerSites — ICM vs Chip EV](https://www.legaluspokersites.com/blogs/differences-between-icm-and-chip-ev/)
- [VIP-Grinders — SPR: 4 commitment zones](https://www.vip-grinders.com/poker-strategy/stack-to-pot-ratio/) *(403 to direct fetch; quoted via search index only)*
- Flynn, Mehta & Miller, *Professional No-Limit Hold'em Vol. I* — origin of SPR and "the commitment
  threshold" ([publisher listing](https://www.amazon.com/Professional-No-Limit-Hold-em-I/dp/188068540X));
  I could not obtain the book's own SPR tables and have not cited numbers from it.
