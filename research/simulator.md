# The in-house table — simulator design, calibration and limits

Built 2026-09-01. Code in `shared/sim/`, CLI in `scripts/sim.mjs`, app page
"Lab" (`src/pages/Lab.tsx`, worker `src/workers/sim.worker.ts`), tests in
`tests/sim.test.mjs`. Read the limits section before quoting a number from it.

## What it is

Four layers, each usable on its own:

1. **A hand engine** (`table.ts`). No-limit hold'em in big blinds: blinds,
   heads-up button rules, a betting round per street with the min-raise rule
   and short all-ins that do not reopen the action, side pots by contribution
   level, split pots, uncalled bets returned. Actors are plain functions; the
   engine validates every action and logs what was actually done.
2. **The hero** (`hero.ts`) is the shipping engine. `spotFor` derives the
   engine's `Spot` from the simulated hand field for field the way
   `buildSpot` in `electron/system/autopilot.ts` derives it from a table read —
   aggressor position, barrel count, `villainCalledThreeBet`, the 1.05bb
   "facing a raise" bar, `committedBB` excluding the blind. The strategy being
   simulated is therefore the one that plays, with every tuning knob and the
   bluff dial.
3. **The population** (`population.ts`, `population.data.ts`, `villain.ts`).
   855 profiles — one per (stake, player) with 40+ recorded hands — extracted
   from the fleet's opponent statistics: VPIP, PFR, 3-bet, fold-to-3-bet,
   c-bet, fold-to-c-bet, aggression, went-to-showdown. A simulated table
   samples villains from the stake's list and plays them as their
   frequencies applied to a preflop hand ranking and a postflop made-hand
   bucket. Table size is drawn per hand from the measured mix (7-9 handed
   45% of the time) and villain stacks from the measured depth distribution.
4. **The harness** (`session.ts`). Hands, duplicate deals, the bankroll
   bootstrap. Everything is a pure function of the seed.

**Duplicate deals** are the reason to have it. For every deal, strategy A
plays it, the table is reset, and strategy B plays the identical deal against
identical opponents whose coin flips come from the same seed (the engine's own
equity sampling is seeded identically for both). The paired difference is
what the strategies did, not what the deck did:

| comparison, 1,500 deals at 0.05/0.1 | unpaired error bar | paired error bar |
|---|---|---|
| balanced vs aggressive | ±62 / ±67 bb/100 | **±22** (B − A = +9.5, not resolved) |
| bluff dial off vs level 5 | ±46 / ±47 | **±13** (B − A = +2.5, not resolved) |

Three times tighter for the same hands. Both comparisons came back "not
resolved", which is the honest answer at 1,500 deals for differences that
small.

**The bankroll layer** bootstraps sessions from a run's per-hand results with
the autopilot's stop-loss and stop-win applied, over thousands of paths, and
reports risk of ruin, final-bankroll percentiles and worst drawdowns.

## Calibration against the fleet

Fitted to the 2026-09-01 round's 1.7.0 default cohort (5,077 hands, mostly
0.01/0.02, median buy-in 40bb) — `node scripts/sim.mjs --validate --buyin 40`:

| measure | simulated | measured |
|---|---|---|
| villain fold to hero's HU flop bet | 38% | 40% |
| villain fold to hero's HU turn bet | 33% | 34% |
| villain VPIP / PFR | 34% / 11% | 31% / 13.5% |
| PFR, postflop passive, folded | −418 bb/100 | −496 |
| PFR, postflop aggressed then folded | −806 | −1,059 |
| PFR, postflop aggressed, not folded | +454 | +570 |
| preflop raised then folded | −308 | −398 |
| preflop raised, took it down | +134 | +206 |
| give-up share of hands / bb/100 | 9.2% / −218 | 8.0% / −174 |
| stack-off share | 4.7% | 3.7% |
| **stack-offs won** | **76%** | **58%** |
| **villains on hero's flops** | **1.7** | **2.5** |
| hero VPIP / PFR | 24% / 21% | 18% / 15% |
| non-stack-off bb/100 | −22 | −36 |
| **headline bb/100** | **+55** | **−12.5 ±20** |

The small-pot game is reproduced: what a bet buys, what opening and missing
costs, how often a flop is given up. Two things are not, and they are the
tool's limits.

## Limits — read before believing a number

1. **Villains pay off big hands too generously.** The hero wins three
   stack-offs in four in the simulation and fewer than three in five at the
   real tables. The villain model's stack-off range is its made-hand bucket;
   the real pool's is narrower and hits harder. Every absolute winrate the
   simulator prints is therefore optimistic, by tens of bb/100. **Use it to
   compare strategies on duplicate deals, never to bank a winrate.**
2. **Pots are less multiway than the real ones.** The pool the bot actually
   sits with is looser than the regulars whose statistics survive the 40-hand
   bar: only 46% of seated villains had 40+ hands recorded at decision time,
   and those had a hand-weighted VPIP of 22%. The unmeasured half is what
   makes real pots three-way. The limp and call multipliers in `villain.ts`
   are fitted to hero-side observables (limpers before the bot acts, players
   on its flops) rather than to the profile means, and still come up short.
   Consequence: the hero is heads-up on 52% of flops against 35% measured,
   bets more (27% of postflop spots vs 19%), and its opens go uncontested
   more often.
3. **Short-handed looseness is a guess.** Recorded frequencies are averages
   over 6-9 handed tables; `tableLooseness` scales VPIP/PFR up short-handed
   (2.6x heads-up) because without it the pool folded to the big blind on
   6.5% of hands against 0.4% measured. The scale is poker common knowledge,
   not a fit — there is no short-handed cohort in the data to fit it to.
4. **The villains do not reason.** No ranges, no reads, no adjustment to
   the hero. They are their frequencies. A strategy that exploits a
   frequency-driven opponent (bluffing a fixed fold rate, value-betting a
   fixed call rate) will look better here than against players who notice.
5. **Nothing on the river is measured.** The recorder does not capture
   villain river actions, so the villain's river behaviour is extrapolated
   from flop/turn frequencies. This is the same gap the fleet analysis has.

What would tighten it, in order: record villain per-street actions in the
app (unblocks 5 and a real calibration of 1); fit the population hand-weighted
with the unknown players modelled as a looser class (2); use the 15k recorded
showdowns to fit the stack-off range directly (1).

## Using it

```
node scripts/build-tests.mjs                       # once, bundles the simulator
node scripts/sim.mjs --hands 3000 --stake 0.05/0.1  # one strategy
node scripts/sim.mjs --vs-style aggressive          # duplicate deals, A vs B
node scripts/sim.mjs --bluff 0 --vs-bluff 5 --hands 4000
node scripts/sim.mjs --validate --buyin 40          # against the measured table
node scripts/sim.mjs --bankroll --bankroll-bb 800 --sessions 60 --session-hands 300 --stoploss 40 --stopwin 80
```

Flags: `--seats pool|2..9`, `--buyin`, `--stacks pool|match`, `--seed`,
`--iters` (equity samples per decision; 3,000 default, the app uses 15,000),
`--json out.json`. About 6ms a hand; a 5,000-hand duplicate run is a minute.

In the app the same thing is the **Lab** page: stake, table size, hands,
buy-in, strategy A (prefilled from your settings), optional strategy B on
the same deals, and a bankroll section under the result. It runs in a worker
so the app stays usable, and steps on the UI thread if a worker cannot be
created.

## Tests

17 in `tests/sim.test.mjs`: positions and blinds, min-raise lifting, short
all-ins not reopening the action, side pots paid by level, split pots,
uncalled bets returned, villain sanity (a 0% VPIP folds, a 100% VPIP raises),
the hero's Spot matching the app's derivation, determinism in the seed, a
strategy against itself on duplicate deals being an exact dead heat, the hand
classifier matching the fleet report, and the bankroll bootstrap ruining a
loser and never a winner.
