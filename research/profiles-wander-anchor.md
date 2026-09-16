# Wander and Anchor — two new built-in profiles

Cut 2026-09-14, from a user spec plus the AnteUp7899 2026-09-14 export.

## What was asked for, and what the code actually needed

Five things were asked for. One was already done, four were real.

| Ask | Status |
|---|---|
| See ~10% more flops | Built — `openShift -1`, sim VPIP 21.3% → 24.1% |
| Better at navigating opponents' preflop raise sizes | Built — `raiseSizeSense` |
| Play strong hands slower when it opens up | Built — `slowplay` |
| Spot traps; fold the 3rd/4th-best hand | Built as `trapAwareness`, **ships OFF** — it measured −3.3 ±2.0 bb/100. See the ablation section. |
| Stop chasing flushes/straights on the river | **Already fixed.** `strength.ts` gates every draw flag and every out on `cardsToCome > 0`, so a complete board yields `flushDraw: 'none'`, `outs: 0`, `strongDraw: false`, and the implied-odds rescue needs `streetsToCome >= 1`. Verified against the export: 14 river decisions, none mentions outs, draws or semi-bluffs, and the one busted flush draw folded at 0.0% equity. The behaviour that was seen was on a pre-fix build. |

## The four knobs

All four are new optional fields on `StrategyProfile` / `StrategyTuning`, and
**all default to 0, which is exactly the old behaviour**. `tests/wander-profile.test.mjs`
pins that: knobs-at-zero must produce the same action and the same size as no
tuning at all, on four spots chosen to touch each code path.

- **`blindDefence`** (0-2). `CALL_SB` and `CALL_BB` were single fixed ranges —
  the same blind defence at a nine-max table and a three-handed one. Curated
  tiers in `SB_DEFEND` / `BB_DEFEND`, stepped rather than percentile-cut for the
  reason `openRange` already gives. A table of four seats or fewer gets one
  extra step free. Fixes the recorded A9s fold (SB vs BTN, three-handed, 39.9%
  equity against a 33.3% price — a fold the engine's own solve refuted).
- **`raiseSizeSense`** (0-1). The vs-raise charts cannot see the raise size, so a
  2.2x and a 5x open bought the same flatting range. The two existing size-aware
  vetoes are floors (4.5bb to call; big blind only) and neither reaches the 4bb
  open this pool makes constantly. The flat weight is now discounted linearly in
  how far the open exceeds 2.5bb. **The 3-bet range is untouched** — a hand that
  wants to re-raise wants it more once the opener has built the pot.
- **`slowplay`** (0-0.6). Checks a monster back with the initiative, heads-up, on
  a board that cannot run it down, with SPR ≥ 3 and a street left to collect on.
  Never on the river. The coin is `spotCoin()` — a hash of the seed and the
  cards — so a replay, a duplicate-deal sim and a test all see the same choice.
- **`trapAwareness`** (0-1). Generalises the barrel gate's question ("if this is
  never a bluff, what do I beat?") from one-pair-facing-a-second-barrel to every
  made hand at two pair or better facing real money. Floor scales with class
  (45% of the value slice for two pair, 30% for a set or better); genuine nuts
  are exempt outright. Gates the value **raise** as well as the call — a trapped
  hand escaping by raising is the same mistake, more expensive.

## The profiles

| | openShift | valueGate | betMargin | blindDefence | raiseSizeSense | slowplay | trapAwareness |
|---|---|---|---|---|---|---|---|
| Balanced | 0 | 0.61 | 0.03 | 0 | 0 | 0 | 0 |
| **Wander** | −1 | 0.61 | 0.03 | 1 | 1 | 0.35 | 0 |
| **Anchor** | +1 | 0.66 | 0.06 | 0 | 1 | 0 | 0 |

Wander holds `valueGate`, `betMargin`, `villainTightness` and `isoBase` at
Balanced's values deliberately. Five changed numbers is already more than one
round of field data can attribute; holding the rest still is what makes the
comparison mean anything.

Anchor is **not** called GTO and the name is the honest part. This engine is
curated charts plus a Monte-Carlo equity solve — no equilibrium, no balanced
frequencies, no node-locking — so no profile it can express is a GTO strategy.
What Anchor is: tight, patient, hard to trap, lowest-variance. Note also that
*unexploitable is not the same as profitable*: equilibrium play guarantees you
cannot be beaten, not that you win, and at the measured 4.4%-of-pot rake a true
equilibrium is a small loser. Beating this pool means exploiting it.

## Cohorting

`hashableTuning()` drops any knob sitting at its default before the tuning goes
into `strategyHash`. Without it, adding four fields would have changed the hash
for **every** profile, orphaning Balanced from every hand the fleet has already
sent — for knobs that are switched off. Wander and Anchor each get their own
key, so a mixed-profile round separates itself with no extra bookkeeping.

**The version string is hashed too**, so the 2.0.0 bump changes every key
regardless: `Balanced a8f1e93ae7ec5f03`, `Wander f4ed2e902a2a9a34`,
`Anchor 3406457c7ca94d32`. The 2.0 round is a fresh baseline that cannot pool
with any 1.x data. What `hashableTuning` buys is that the new knobs do not
*additionally* split the three old profiles, and that a profile which turns one
on is separable from one that does not — within the 2.0 round.

## Measurement

Paired duplicate deals, 8,000 hands, 6-max, 0.01/0.02, seed 7:

```
Wander    24.1% VPIP  22.9% PFR   14.9 bb/100 ±19.2
Balanced  21.3% VPIP  18.8% PFR   15.8 bb/100 ±19.3
DUPLICATE B − A = 0.9 ±7.2 bb/100   (differs on 481 of 8,000 deals)
```

**The volume target is hit and the winrate is unresolved.** Wander is 0.9 bb/100
behind inside a ±7.2 error bar — which is the honest summary: the extra three
points of VPIP cost nothing measurable, and nothing here shows a gain. All of
the extra volume went into PFR, which is the point: the widening comes from
late-position opens and isolation, never from cold-calling (flatting with four
players behind measured −1012 bb/100 over 21 hands in this dataset; raising the
same seats measured +131 over 87).

On the 191 real recorded hands, Wander changes 7 of 279 decisions and Anchor 6 —
so a field round is mostly the same bot, and the differences are concentrated in
exactly the spots the spec named.

**What the field can and cannot settle.** Per-hand sd is ~8.8 in the sim and 4.9
in the last export; a ±25 bb/100 verdict needs roughly 4,400 hands, and
separating Wander from Balanced at the ±7 the sim suggests would need tens of
thousands. Treat a single round as a check that nothing is broken and that the
VPIP/PFR shape matches, not as a verdict. Run the profiles as separate sessions,
never mixed within one, and cohort on `strategyHash`.

## Ablations, and why trap awareness ships off

Paired duplicate deals. `B − A` positive means Wander's setting is better.

| knob ablated | hands | B − A bb/100 | deals differing |
|---|---|---|---|
| `openShift` −1 → 0 | 12,000 | **+3.7** ±5.6 | 462 |
| `blindDefence` 1 → 0 (6-max) | 12,000 | +0.8 ±2.2 | 22 |
| `blindDefence` 1 → 0 (3-handed) | 25,000 | +0.3 ±2.4 | 337 |
| `slowplay` 0.35 → 0 | 12,000 | +0.2 ±0.7 | 5 |
| `raiseSizeSense` 1 → 0 (6-max) | 12,000 | −0.4 ±2.9 | 171 |
| `raiseSizeSense` 1 → 0 (3-handed) | 25,000 | −2.1 ±3.8 | 701 |
| `trapAwareness` 1 → 0 | 40,000 | **−3.3** ±2.0 | 162 |
| `trapAwareness` 0.5 → 0 | 40,000 | 0.1 ±0.2 | 13 |

Whole-profile with `trapAwareness` still at 1 — i.e. the version that did NOT
ship: 6-max 8,000 deals, Balanced ahead 0.9 ±7.2; 3-handed 25,000 deals,
Balanced ahead 6.3 ±4.8.

**With `trapAwareness` at 0, which is what ships, both signs flip:**

| table | hands | Wander | Balanced | B − A |
|---|---|---|---|---|
| 6-max 0.01/0.02 | 20,000 | 20.0 bb/100, VPIP 25.3, PFR 24.1 | 18.2, VPIP 22.5, PFR 20.3 | −1.7 ±5.2 |
| 3-handed 0.05/0.1 | 20,000 | 31.3 bb/100, VPIP 30.7 | 30.7, VPIP 31.1 | −0.6 ±5.0 |

Wander is now nominally ahead in both and the short-handed deficit is gone
entirely — which is what the ablation predicted, since `trapAwareness` was
costing 3.3. **Both are still unresolved**: ±5 error bars over a ~1 bb/100
effect. The claim this supports is "the widening costs nothing and may help a
little", not "Wander is better".

Note the three-handed VPIP: Wander 30.7 against Balanced's 31.1 — slightly
*tighter*. `openShift` is inert there (the button is already on the widest row
and the small blind has its own range), so all that is left short-handed is
`raiseSizeSense` folding flats against the 3bb-plus opens that are normal at
that table size. Wander is essentially Balanced three-handed.

`trapAwareness` is the only resolved effect and it is negative, with no usable
middle setting. It ships at 0 in both profiles with the slider exposed. Full
reasoning, including why the simulator may be structurally unable to judge it,
is in the memory note `trap-awareness-measured-negative`.

Anchor against Balanced: 12,000 deals, Balanced ahead 2.9 ±6.5. Unresolved, but
the direction does not support "tighter is safer" — consistent with the rake
argument, since a tighter bot pays the same rake over fewer won pots.
