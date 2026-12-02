# Strategy levers inside the engine — status, measurement, ranking

Swarm 2026-12-01, angle: *which strategy changes are still worth making*.
Code read at v2.7.1 source (`C:\Users\Krypt\Desktop\pokerai\shared`). Nothing
under `shared/`, `electron/`, `src/`, `tests/`, `scripts/` was edited. All
scratch is `research\swarm-2026-12-01\strat-*`.

Tags: **VERIFIED** = code read at the cited line, or a sim run whose command is
given. **INFERRED** = reasoning from those, not itself measured.

---

## 0. The five things to take away

1. **One change measures positive under every way of pricing it: the multiway
   called-bet fix (tier2-roadmap R7).** `decision.ts:1512` prices a bet into
   several players as called by *all* of them and `evBet` pays one bet however
   many call. Prototype: **+5.8 ±2.7 bb/100** over 80,000 paired deals (two
   seeds), **+1.3 ±1.1** on deals where neither arm stacked off, +1.8 ±2.3 with
   stack-offs repriced to the field's value. Only multiway hands change (0 of
   1,596 differing deals were heads-up on the flop). VERIFIED.
2. **Every other lever has opposite signs on stack-off deals and non-stack-off
   deals**, so the simulator cannot sign it. Loosening (lower villainTightness,
   wider opens/defence/3-bets, bigger opens, removing the BB veto) wins raw and
   loses on non-stack-off deals; tightening does the reverse. The simulator
   pays +23bb per stack-off; the fleet measured +17.3 (1.6.0) and +6.0 (1.7.0).
   Whichever of those is true decides the sign. VERIFIED (the split), INFERRED
   (the conclusion that the field price decides it).
3. **The simulator's default hero is not the bot that ships.** `sim.mjs` runs a
   rake-aware hero with noiseless opponent reads; the app plays rake-blind with
   reads off by default. The gap between the two is **−7.4 ±5.1 bb/100** (40k
   deals). Every simulator number in memory was measured on the non-shipping
   hero. VERIFIED.
4. **Range carry measures negative** (−5.7 ±2.1 full form, −4.2 ±1.9
   equity-only, 80k deals each). It is "bet 41% fewer heads-up turns" and the
   villains fold at the same rate as before. Do not build it as specified.
   VERIFIED.
5. **Folding 83% to 3-bets is correct against the simulator's 3-bettors and
   cannot be fixed with charts there** — five chart variants all land within
   ±0.4 except tightening (−1.7 ±1.4). But the simulator re-raises hero's opens
   10.4% of the time and the field does it 18.8%, so the simulator is the wrong
   instrument for this lever. It needs the recorder's showdown data. VERIFIED
   (sim), INFERRED (instrument).

---

## 1. Method

### 1.1 Harness (VERIFIED — files exist, commands below were run)

| file | purpose |
|---|---|
| `strat-bundle.mjs` | esbuild a `shared/`-shaped tree's `sim/index.ts` to `strat-build/<name>.mjs`. Never touches `tests/.build`. |
| `strat-run.mjs` | one hero, one seed, per-hand rows to JSON |
| `strat-pair.mjs` | pair two runs deal for deal; `--tags` attributes the difference to preflop lines |
| `strat-table.mjs` | many variants against one baseline, with stack-off repricing (1.3) |
| `strat-batch.sh` | run a tab-separated jobs file N at a time |
| `strat-classes.mjs`, `strat-f3b.mjs` | ledgers for one run |
| `strat-proto/apply-patches.mjs` | copy `shared/` to `strat-proto/shared/` and apply the prototype switches |
| `strat-jobs*.txt` | the exact configuration of every run |
| `strat-out/*.json` | every result; `batch*.log` one line per finished run |

Deals, table churn, villain coin flips and the hero's equity seeds are pure
functions of (seed, hand index) and do not depend on hero's play
(`shared/sim/session.ts` deal setup), so two single-hero runs on the same seed
pair up deal for deal. N variants cost N+1 runs. Validated before use: a pair
of single-hero runs reproduces `scripts/sim.mjs`'s own DUPLICATE figure exactly.

Every prototype bundle was checked with all switches off against the shipping
bundle: 0 differing deals in 2,500 hands (seed 5).

Reproduce any row:

```
cd C:\Users\Krypt\Desktop\pokerai
node research/swarm-2026-12-01/strat-bundle.mjs shared base
node research/swarm-2026-12-01/strat-proto/apply-patches.mjs
node research/swarm-2026-12-01/strat-bundle.mjs research/swarm-2026-12-01/strat-proto/shared proto3
cd research/swarm-2026-12-01
bash strat-batch.sh strat-jobs1.txt 40000 3 4        # knobs
bash strat-batch.sh strat-jobs2.txt 40000 3 3        # chart overlays
bash strat-batch.sh strat-jobs3.txt 40000 3 3        # prototypes (proto)
bash strat-batch.sh strat-jobs4.txt 40000 3 3        # prototypes (proto2/proto3)
bash strat-batch.sh strat-jobs-s11.txt 40000 11 4    # second seed
bash strat-batch.sh strat-jobs-s11b.txt 40000 11 4
node strat-table.mjs 3,11 40000 base p_mwev vt60 os0 ...
node strat-pair.mjs strat-out/base-s3-n40000.json strat-out/p_mwev-s3-n40000.json --tags
```

All runs: stake 0.01/0.02, table sizes drawn from the pool, 100bb buy-in, 3,000
equity iterations, 40,000 deals per seed, seeds 3 and 11. A 40k run takes
5–7 minutes.

### 1.2 Baseline: the hero that ships (VERIFIED)

| | `scripts/sim.mjs` default | live app | cite |
|---|---|---|---|
| profile | whatever `--profile` says | Aggressive | `shared/types.ts:1300` |
| rake | hero prices the table's rake | hero prices none | `shared/sim/session.ts:340-347`; `electron/system/autopilot.ts:3119` |
| opponent reads | always on, noiseless | off by default | `shared/sim/hero.ts:153`; `shared/types.ts:1286`; `autopilot.ts:3166` |

Baseline here = Aggressive (openShift −1, valueGate 0.55, betMargin 0,
villainTightness 0.8), rake-blind, reads off. Cost of each departure, seed 3,
40,000 paired deals:

| hero | raw | no-stack-off deals |
|---|---|---|
| rake-aware | −2.1 ±2.6 | −1.4 ±1.4 |
| reads on (exploit 0) | **−5.4 ±4.7** | +0.9 ±2.3 |
| both (= CLI default) | **−7.4 ±5.1** | −0.4 ±2.5 |

The CLI-default run reproduces memory's "897 stack-offs" for Aggressive, which
confirms earlier numbers were taken on it. The reads-on loss is entirely
stack-off volume (1,065 → 938). Note that the Strategy panel's "Use it" turns
reads on (memory, release 2.6.1), so some fleet users run the reads-on hero.

Also not exercised by the simulator, because `spotFor` (`shared/sim/hero.ts:138-188`)
never sets the field: `startEffectiveBB` (`decision.ts:646`), `deadBB` (781),
`preflopRaises` (789), `villainActedThisStreet` (1384, the river "checked"
subtraction). Those paths run in the app on live reads and on defaults here.
VERIFIED by grep.

### 1.3 Why every number is given three ways

Baseline, both seeds: 2,110 stack-offs in 80,000 hands (2.6%), won 78–80%,
**+23.3 / +23.7bb each**; non-stack-off hands −23bb/100. The whole simulated
winrate is the stack-off bucket. Field: 85 stack-offs for +1,473bb on 1.6.0
(+17.3 each), 186 for +1,117bb on 1.7.0 (+6.0 each), pooled +9.6 (memory
`fleet-2026-08-21`, `fleet-2026-09-01`; `research/simulator.md` limit 1 puts the
field win rate at 58% against the simulator's 76%).

So each row reports:

- **raw** — the paired difference as simulated;
- **SO@9.6** — the same, after converting a fraction of every won stack-off
  into a loss of what was committed, the fraction chosen per seed so the
  *baseline's* mean stack-off is worth +9.6bb, and applied identically to both
  arms (`strat-table.mjs`). Also computed at 17.3 and 6.0; the tables give the
  pooled figure and the text mentions the others where the sign moves;
- **no-SO** — the difference on deals where neither arm stacked off.

The repricing is crude and strategy-independent: it says what an extra
stack-off is worth at the field's rate and nothing about which stack-offs a
lever adds. It is a sensitivity test, not a corrected estimate. INFERRED.

At SO@9.6 the baseline's absolute winrate is +2.4 / +1.8 bb/100, which is where
the fleet actually sits (memory: break-even). That is the one piece of evidence
that the pooled price is the right order of magnitude. INFERRED.

---

## 2. Status of every known lever

| lever | status in current code | prior measurement | this session |
|---|---|---|---|
| **Range carry across streets** | **OPEN.** `decision.ts:1374-1385` rebuilds the range from the preflop base each street; `charts.ts:1045-1052` narrows on the current street only. | none (memory: "sim first") | prototype: **−5.7 ±2.1** raw, −1.8 ±1.2 no-SO (80k). Equity-only form −4.2 ±1.9. Negative. |
| **Villain range vs raise size** | **FIXED.** Preflop `charts.ts:999-1019`; postflop `response.ts:229-231` (raise size and stack fraction squeeze), `decision.ts:1433-1445`. `raiseSizeSense` knob adds a flat-call discount `decision.ts:910-914`. | memory: was the stack-off cause | raiseSizeSense 1: −2.5 ±1.8 raw, **+2.0 ±0.7** no-SO (80k) |
| **Players behind in cold-call charts** | **FIXED.** `charts.ts:605` picks a tier from players behind; 4+ behind is an empty flat range (`charts.ts:523`). Pack (`hornbotv2/src/lib/scout-strategy.ts`, version 2026-08-17.1) matches the shipped keys in the local checkout; deployed state not checkable. | memory: −1012 bb/100 in the bucket | undoing it: +0.3 ±1.1 raw, **−1.0 ±0.4** no-SO. Pre-fix wide flats: **−1.9 ±0.5** no-SO. Fix holds on non-stack-off deals. |
| **BB defence vs large opens** | **FIXED 1.9.0.** `decision.ts:1129-1146`: toCall 2.5–4.5bb folds when equity×0.8 < required −0.02. Field-unverified. | memory: too small for the field | removing it: +1.3 ±1.5 raw, **−2.3 ±0.8** no-SO (80k). Extending it down to 1.9bb: −0.6 ±1.2, nothing. Tighter BB chart: −0.9 ±1.5, nothing. |
| **Response to 3-bets** | **PARTLY.** Read cap `charts.ts:1010` (`min(width, measured ?? 0.04)`) fixed 2026-09-18. Charts unchanged: `charts.ts:669-670`. Big-call veto `decision.ts:1097`. Set-mine 18:1 `decision.ts:634`. | field 82.9% fold (205 re-raised opens) | sim folds 82.7%. Five chart variants: nothing (section 4.3). |
| **Preflop raise EV gate / commitSize** | **PARTLY.** Jam escalation guarded `decision.ts:874`, `943`. Commit floor split `decision.ts:681-695`. `commitSize` still jams when behind < 0.6×pot (`odds.ts:160-165`) and the 3-bet call passes `pot + target*2` (`decision.ts:933`). The raise's logged `ev` has no fold-equity term and is not used to decide (`decision.ts:1255`). Raises are still chosen by chart weight alone. | 2026-09-18 fixes: +0.3 ±0.6 | not re-measured; 3-bet range width measured instead (4.4) |
| **Implied odds** | **OPEN, minimal.** `decision.ts:1787-1789`: strong draws only, flat allowance `min(toCall×0.35, 2)`. Set-mine ratio preflop only. | none | prototype: **−0.5 ±0.4** (55 deals differ). Dead. |
| **villainTightness 0.6** | knob; shipped 0.8 (`types.ts:929`); `response.ts:255` | memory: 0.5 = +8.1 ±3.8, 75% stack-offs (CLI-default hero) | 0.6: **+3.4 ±2.4** raw, −0.5 ±1.1 no-SO, +1.2 ±2.1 at SO@9.6 (80k) |
| **Fold-equity optimism** | **OPEN by decision.** `response.ts:486`. | memory: 10–17 pts high HU flop, air bets still beat checking | not re-measured; range carry is the nearest test and it loses |
| **Multiway handling** | **OPEN (bug).** `decision.ts:1512` `fill(model.continuing)`; `evBet` (`odds.ts:94`) pays one bet. Existing mitigations: crowd squeeze `response.ts:250-252`, fold-equity exponent `response.ts:486`, `crowdPenalty` `decision.ts:1889`, valueGate +0.07 per extra villain `decision.ts:526`. | tier2-roadmap R7, never measured | prototype: **+5.8 ±2.7** raw, **+1.3 ±1.1** no-SO (80k) |
| **Rake blindness** | **OPEN by decision.** Engine can price it (`decision.ts:494-510`, `Spot.rake`), the app does not pass it (`autopilot.ts:3119-3142`). | memory: −1 to −6 | −2.1 ±2.6 raw, −1.4 ±1.4 no-SO (40k). Still not positive. Leave off. |
| Open size | constant 2.5 (`decision.ts:994`); only the iso size is a knob | none | 3.0: +1.1 ±1.6 raw, −0.5 ±0.7 no-SO (80k). 3.5: −0.7 ±2.9, **−2.8 ±1.3** no-SO. Leave. |
| BB price-defend branch | `decision.ts:1154-1167` | none | disabling it changes **0 of 40,000** deals. Dead code in the simulator. |

---

## 3. Results, existing knobs (no code change)

B − A in bb/100, 95% paired CI. "differ" = deals where the action line or
result changed.

### 3.1 Two seeds, 80,000 paired deals

| variant | raw | SO@9.6 | no-SO | differ | stack-offs A→B |
|---|---|---|---|---|---|
| Balanced profile (vs Aggressive) | **−10.0 ±3.3** | **−3.5 ±2.8** | +1.2 ±1.5 | 4,638 | 2,110→1,743 |
| openShift 0 (tighter) | **−2.6 ±1.9** | −0.2 ±1.6 | **+1.4 ±1.0** | 2,732 | →1,972 |
| openShift −2 (wider) | +0.2 ±1.5 | **−1.3 ±1.3** | **−2.6 ±0.9** | 2,228 | →2,202 |
| villainTightness 0.6 | **+3.4 ±2.4** | +1.2 ±2.1 | −0.5 ±1.1 | 1,088 | →2,267 |
| blindDefence 1 | +1.2 ±1.2 | −0.5 ±1.0 | **−1.0 ±0.6** | 844 | →2,218 |
| raiseSizeSense 1 | **−2.5 ±1.8** | −0.4 ±1.5 | **+2.0 ±0.7** | 1,142 | →1,989 |

### 3.2 One seed, 40,000 paired deals

| variant | raw | SO@9.6 | no-SO | differ |
|---|---|---|---|---|
| villainTightness 0.5 | +4.1 ±4.1 | +0.8 ±3.6 | −1.8 ±1.9 | 905 |
| villainTightness 0.7 | +1.1 ±2.4 | +0.1 ±2.1 | −0.6 ±1.0 | 256 |
| villainTightness 0.9 | **−2.6 ±2.4** | −1.4 ±2.1 | +0.4 ±0.9 | 211 |
| blindDefence 2 | +0.5 ±1.8 | −1.5 ±1.5 | **−2.2 ±1.2** | 622 |
| isoBase 3.5 | +0.9 ±2.9 | 0.0 ±2.6 | +0.7 ±1.5 | 2,501 |
| exploit 1 (vs reads-on baseline) | +0.6 ±2.6 | −0.2 ±2.3 | +0.5 ±1.6 | 1,847 |

### 3.3 Reading

- **Aggressive over Balanced stands** (−10.0 ±3.3 the other way; still −3.5
  ±2.8 at the pooled field price, −1.8 ±2.7 at the 1.7.0 price). But its edge on
  non-stack-off deals is −1.2 ±1.5: the whole of it is getting more stacks in.
  VERIFIED.
- **villainTightness 0.6 is resolved raw (+3.4 ±2.4) and not otherwise.** The
  memory figure (+8.1 for 0.5) was on the CLI-default hero and its "+1.9 on
  non-stack-off hands" compared arm-level buckets, which shift composition. On
  paired deals the non-stack-off effect is −0.5 ±1.1 (0.6) and −1.8 ±1.9 (0.5).
  Expected field effect: between 0 and +2. Still a field A/B, and a weaker
  candidate than recorded. VERIFIED (numbers), INFERRED (field expectation).
- **openShift is tapped**, as memory says: tighter loses raw and wins no-SO,
  wider does the reverse, both under 3.
- **raiseSizeSense 1 is the cleanest "tighten" lever**: +2.0 ±0.7 on
  non-stack-off deals on both seeds (+2.2 ±1.1, +1.7 ±1.0), paid back by 121
  fewer stack-offs.
- isoBase and exploit: nothing new; consistent with memory.

---

## 4. Results, chart overlays (no code change — profile `charts` field)

Run through `HeroConfig.charts` (`shared/sim/hero.ts:56`), the same overlay a
profile carries. Exact notations are in `strat-jobs2.txt` and `strat-jobs5.txt`.

### 4.1 Cold-calls (vs the shipped players-behind tiers)

| variant | deals | raw | SO@9.6 | no-SO | differ |
|---|---|---|---|---|---|
| no flat calls at all outside the BB | 80k | −1.6 ±1.7 | +0.2 ±1.4 | **+2.2 ±0.6** | 898 |
| tighter BTN/CO flats | 80k | −0.4 ±0.8 | +0.1 ±0.6 | **+0.8 ±0.4** | 263 |
| restore flats with 4+ behind | 40k | +0.3 ±1.1 | −0.1 ±0.9 | **−1.0 ±0.4** | 91 |
| pre-fix wide flats everywhere | 40k | +0.2 ±1.4 | −0.6 ±1.0 | **−1.9 ±0.5** | 183 |

### 4.2 Baseline ledger, both seeds (VERIFIED, `strat-out/base-s{3,11}-n40000.json`)

bb/100 of all hands; second figure excludes hands where hero stacked off.

| line | share of hands | net | net excl. stack-offs |
|---|---|---|---|
| opened, no 3-bet faced | 19.7 / 19.8% | +43.1 / +40.9 | +3.3 / +2.1 |
| opened, folded to a 3-bet | 1.6 / 1.8% | −4.7 / −5.1 | −4.7 / −5.1 |
| opened, called a 3-bet | 0.1% | −0.2 / −0.4 | −0.4 / −0.5 |
| opened, 4-bet | 0.1% | +0.3 / +0.5 | +0.6 / +0.2 |
| cold-call | 0.8 / 0.7% | +2.1 / +0.6 | −1.7 / −1.2 |
| SB flat | 0.4% | −0.3 / +0.4 | −0.9 / −0.9 |
| BB defend, toCall ≤ 2.5bb | 0.7% | +0.3 / +0.6 | −1.4 / −1.4 |
| BB defend, toCall > 2.5bb | 0.7% | +0.7 / +1.2 | −0.9 / −0.4 |
| hero 3-bet | 1.4 / 1.5% | +10.8 / +13.4 | −1.1 / −0.8 |
| flop heads-up | 12.7 / 12.4% | +26.1 / +24.3 | +1.1 / +1.7 |
| flop vs 2 | 7.5 / 7.3% | +17.8 / +17.3 | **−5.4 / −6.7** |
| flop vs 3+ | 3.1% | +6.3 / +9.6 | **−6.3 / −5.8** |

Every calling line is negative without its stack-offs and positive with them.
Multiway non-stack-off play costs ~12 bb/100 of all hands; heads-up is positive.
That is where the multiway fix earns.

### 4.3 Response to 3-bets

Baseline: hero opens 21.6% of hands, is re-raised on 10.4% of opens, folds
82.7% (field: 82.9% of 205). Reasons for the folds, 12,000 hands
(`node strat-f3b.mjs 12000 3`): the folded hands hold **17–26% equity** against
the 3-bettor's range and need ~30%; they are off-chart, not vetoed.

| variant | deals | raw | no-SO | differ |
|---|---|---|---|---|
| call wider (adds 99, 88, KQs, ATs, KJs, QJs, JTs, all AQo) | 40k | +0.2 ±1.0 | +0.1 ±0.5 | 35 |
| call tighter (JJ at 60% only) | 40k | **−1.7 ±1.4** | −0.2 ±0.4 | 33 |
| 4-bet wider (JJ+, AK, AQs 60%) | 40k | −0.1 ±1.3 | −0.1 ±0.2 | 31 |
| 4-bet KK+ only, QQ/AK fold | 40k | −1.4 ±1.9 | **−0.8 ±0.5** | 60 |
| QQ and AKo flat instead of 4-bet | 80k | −0.4 ±1.0 | −0.1 ±0.3 | 116 |

The shipped charts sit on a flat optimum in the simulator. Open-then-fold costs
4.7–5.1 bb/100 of all hands, and opening as a whole nets +36 to +38, so in the
simulator it is the price of the open range and not a leak. VERIFIED.

**Why this does not settle the field.** Simulated villains 3-bet the top
`threeBet` fraction of hands, value only (`shared/sim/villain.ts`), and re-raise
hero's opens 10.4% of the time. The field re-raised 205 of 1,092 opens, 18.8%
(`dossier-field-data.md` §4.4). The field has nearly twice the 3-bets and the
simulator cannot say what the extra ones hold. INFERRED. What would settle it is
in section 7.

### 4.4 3-bet value range and blinds

| variant | deals | raw | SO@9.6 | no-SO |
|---|---|---|---|---|
| 3-bet value QQ+, AK only | 80k | −1.9 ±2.1 | +0.4 ±1.8 | **+1.8 ±1.0** |
| 3-bet value wider (99+/TT+, AJs+, KQs, AQo+) | 40k | +1.1 ±2.8 | −0.3 ±2.4 | **−1.8 ±1.3** |
| SB 3-bet-or-fold with a wider 3-bet | 40k | −1.4 ±2.1 | **−1.9 ±1.9** | **−1.3 ±1.1** |
| tighter BB flat chart | 40k | −0.9 ±1.5 | 0.0 ±1.2 | +0.2 ±0.7 |

Same shape as everything else preflop.

---

## 5. Results, code prototypes

Switches live in a copy of `shared/` and are read from `globalThis.__PROTO` at
call time; off = shipping behaviour (parity verified). Patch text:
`strat-proto/apply-patches.mjs`.

| prototype | deals | raw | SO@9.6 | no-SO | differ |
|---|---|---|---|---|---|
| **multiway called-bet, equity + payoff** (`mwCalled:"ev"`) | 80k | **+5.8 ±2.7** | +1.8 ±2.3 | **+1.3 ±1.1** | 1,596 |
| multiway called-bet, equity only (`mwCalled:true`) | 80k | **+3.9 ±2.4** | +0.8 ±2.0 | **+1.2 ±1.0** | 1,354 |
| — same, loose pool (VPIP ≥ 35%) | 30k | **+7.6 ±4.9** | +1.5 ±4.1 | **+3.3 ±2.0** | 570 |
| multiway non-bettors keep arrival range (`mwOthers`) | 40k | −0.9 ±1.4 | −0.9 ±1.2 | −0.3 ±0.6 | 87 |
| range carry, full (`carry:true`) | 80k | **−5.7 ±2.1** | **−3.5 ±1.9** | **−1.8 ±1.2** | 2,445 |
| range carry, equity only (`carry:"eq"`) | 80k | **−4.2 ±1.9** | **−2.1 ±1.6** | +0.3 ±0.9 | 1,278 |
| remove the BB large-raise veto (`noBBVeto`) | 80k | +1.3 ±1.5 | −0.6 ±1.3 | **−2.3 ±0.8** | 1,043 |
| BB veto from 1.9bb (`bbVetoFloor:1.9`) | 40k | −0.6 ±1.2 | −0.2 ±1.0 | +0.3 ±0.4 | 60 |
| disable BB price-defend (`noBBPriceDefend`) | 40k | 0 | 0 | 0 | **0** |
| open 3.0bb (`openSize:3`) | 80k | +1.1 ±1.6 | −1.2 ±1.4 | −0.5 ±0.7 | 8,324 |
| open 3.5bb | 40k | −0.7 ±2.9 | **−4.8 ±2.6** | **−2.8 ±1.3** | 4,193 |
| implied odds ×0.5 (`implied:0.5`) | 40k | **−0.5 ±0.4** | −0.5 ±0.4 | −0.5 ±0.4 | 55 |
| implied odds ×1.0 | 40k | **−0.5 ±0.4** | −0.5 ±0.4 | −0.6 ±0.4 | 57 |
| implied ×0.5 on a rake-aware hero (vs rake-aware) | 40k | **−0.6 ±0.4** | −0.6 ±0.4 | −0.6 ±0.4 | 65 |

### 5.1 The multiway fix, in detail

Payoff variant over equity-only variant, paired directly: +1.9 ±1.6 (80k).

Where the +5.8 comes from (bb/100 of all deals, 80k, by villains on the flop):

| | deals differing | stack-off in either arm | neither |
|---|---|---|---|
| flop vs 2 | 1,184 | +2.1 ±1.8 | **+1.3 ±0.9** |
| flop vs 3 | 339 | +0.7 ±1.3 | +0.1 ±0.6 |
| flop vs 4+ | 73 | +1.6 ±1.1 | 0.0 ±0.3 |

What it does: BET goes from 31.1% to 36.0% of postflop decisions (6,983/22,422
→ 7,914/21,966, seed 3), checks fall by the same amount. Villain fold rates to
hero's bets are unchanged. It is value bets and semi-bluffs that the shipping
engine discards three-way because it prices them against two continuing ranges
at once for the price of one call.

Caveats. (a) It is a "bet more" change and simulated villains do not adapt.
(b) 250 extra stack-offs in 80k hands carry three quarters of the raw gain; the
sign survives at every field price (+4.0 ±2.5 at 17.3, +1.8 ±2.3 at 9.6, +0.8
±2.3 at 6.0) but is only resolved at the top one. (c) The non-stack-off gain is
resolved and is the part to bank: about **+1 bb/100**. (d) Up to `villains`
small equity simulations per priced bet size instead of one; in the simulator
at 3,000 iterations run time did not move measurably (328s → 332s per 40k), but
the app runs 15,000 iterations — measure `decide()` latency four-way before
shipping. VERIFIED (numbers), INFERRED (the +1 expectation).

### 5.2 Range carry, in detail

Prototype: heads-up only; the arrival range is filtered through
`continueValue ≥ continueBar(betToPot)` for each earlier hero bet that was
called (floor 5% of the range), and used for equity and, in the full form, for
the fold/continue split of hero's next bet.

Heads-up turn bets fall 2,083 → 1,229 (−41%) while villains fold to them at the
same 35%. Postflop BET share 31.1% → 26.3%. It makes the engine believe a
caller is strong and stop barrelling, against villains whose calling ranges are
no stronger than before. That is the "calibrate fold equity into betting less"
change memory already warns against, arrived at by another route. The
equity-only form is flat on non-stack-off deals (+0.3 ±0.9) and loses only by
getting fewer stacks in. VERIFIED.

If it is revisited, the defensible half is the other direction: narrowing a
*villain's* range across the streets *they* bet (for hero's calls), which
`villainBarrels` already approximates (`response.ts:242`).

### 5.3 The rest

- **BB large-raise veto: keep.** Worth +2.3 ±0.8 on non-stack-off deals, both
  seeds agreeing (+2.1, +2.5).
- **Open size: keep 2.5.** 3.0 is noise; 3.5 is negative everywhere but raw.
- **Implied odds: dead.** Changes 55 deals in 40,000 and loses on them.
- **`decision.ts:1154-1167`** (BB price-defend) never fires in 40,000 simulated
  hands. Either the chart and the veto above it cover every case or its
  condition is unreachable. Worth a unit test before anyone tunes it. INFERRED.

---

## 6. What turned out already fixed

VERIFIED by reading the current source:

| item | where |
|---|---|
| villain range ignores raise size | `charts.ts:999-1019`, `response.ts:229-231` |
| cold-call range ignores players behind | `charts.ts:605`, `:523`, `:654`, `:658` |
| BB flat defence vs large opens | `decision.ts:1129-1146` |
| 3-bettor read capped at 4% regardless of read | `charts.ts:1010` |
| multiway jam escalation | `decision.ts:874`, `:943` |
| flop commit floor | `decision.ts:681-695` |
| board pair labelled as hero's | `decision.ts:705-710` (`madeWithHoleCards`) |
| river "checked" subtraction when hero acts first | `charts.ts:1059`, `decision.ts:1384` |

The simulator confirms three of them on non-stack-off deals (players-behind
−1.0 ±0.4 if undone, BB veto −2.3 ±0.8 if removed, raise-size knob +2.0 ±0.7).
None is confirmed in the field.

---

## 7. Change specs

### 7.1 Multiway called-bet pricing (do this first)

- **File / function:** `shared/poker/decision.ts`, `decidePostflop`:
  `equityWhenCalled` (1507-1516) and `plan` (1522-1550).
- **Rule.** When `villains >= 2`, let `c = clamp(model.continueFraction, 0.02,
  0.98)` and `p_k = C(n,k)·c^k·(1−c)^(n−k)` for k = 1..n callers, dropping
  `p_k < 0.02` for k > 1. `eq_k` = hero equity against k opponents each holding
  `model.continuing` (iterations `max(1500, simIterations/5)`, 80ms budget).
  - Equity when called = Σ p_k·eq_k / Σ p_k.
  - For a bet (`toCall <= 0`), EV = FE·pot·(1 − rakeUncontested) + (1 − FE)·
    Σ p_k·[e_k·(pot + k·bet)·(1 − rake_k) − (1 − e_k)·bet] / Σ p_k, with
    `e_k = realiseEquity(eq_k, aheadOfCallersFactor(eq_k, calledRealisation))`
    and `rake_k = rakeFractionOf(spot, pot + bet·(k+1))`.
  - Raises keep `evBet` with the mixture equity (callers owe different amounts).
  - Heads-up is untouched.
- **Reference implementation:** the two entries named
  `equityWhenCalled: caller-count mixture` and `mwCalled "ev": k callers put k
  bets in` in `strat-proto/apply-patches.mjs`.
- **Expected sign:** positive. About +1 bb/100 on non-stack-off play; raw
  simulator +5.8 ±2.7.
- **Acceptance:** (1) no deal that is heads-up on the flop changes; (2) the
  rebuilt bundle reproduces `strat-out/p_mwev-s3-n40000.json` deal for deal:

  ```
  node research/swarm-2026-12-01/strat-bundle.mjs shared after
  cd research/swarm-2026-12-01
  node strat-run.mjs --engine after --out strat-out/after-s3-n40000.json --hands 40000 --seed 3 --cfg '{"id":"aggressive","reads":false}'
  node strat-pair.mjs strat-out/p_mwev-s3-n40000.json strat-out/after-s3-n40000.json   # expect 0 deals differ
  node strat-pair.mjs strat-out/base-s3-n40000.json  strat-out/after-s3-n40000.json   # expect +5.6 ±4.1
  ```
- **Before shipping:** time `decide()` at 15,000 iterations with 3 and 4
  opponents. It is decision-affecting, so the build is a new cohort.

### 7.2 Make the simulator's default hero the shipped one

- **File:** `scripts/sim.mjs` (flags) and `shared/sim/session.ts:340-347`.
- **Rule:** add `--hero-rake blind|aware` and `--reads on|off`; default to blind
  and off, matching `autopilot.ts:3119` and `types.ts:1286`. Print both in the
  header line.
- **Why:** the present default differs from the shipped bot by −7.4 ±5.1.
- **Check:** with the same seed, stake and pool-drawn seats as the harness, the
  new default should reproduce `strat-out/base-s3-n40000.json` (1,065
  stack-offs); today's default reproduces `strat-out/clidefault-s3-n40000.json`
  (897).

### 7.3 Price stack-offs from the fleet's own hands (measurement, unlocks section 3 and 4)

- **Input:** existing exports, via `scripts/fleet-round/stackoffs.mjs`.
- **Rule:** for each stack-off, record the preflop line (opened / cold-called /
  BB defend / 3-bet), street the money went in, made-hand class and result.
  Report bb per stack-off by line with session-clustered intervals.
- **Why:** every preflop lever above reduces to "is one more stack-off from this
  line worth +23bb or +6bb". One table answers all of them at once, where an
  A/B per lever cannot (the field floor is ~30 bb/100 per round; these effects
  are 1–3).
- **Then:** rerun `strat-table.mjs` with the per-line prices in place of the
  single pooled 9.6.

### 7.4 3-bet defence — data first

- **Input:** hand-history recorder (1.8.0+): every hand where a villain 3-bet
  and showed down.
- **Rule:** tabulate 3-bettors' shown hands and their 3-bet frequency by seat
  count; compare with the 4% cap at `charts.ts:1010` and with the simulator's
  10.4% re-raise rate against the field's 18.8%.
- **If the field range is wider than value-only:** widen `VS3B_CALL`
  (`charts.ts:670`, served from `hornbotv2/src/lib/scout-strategy.ts`) and raise
  the simulated `threeBet` to match before measuring; the simulator overlay to
  start from is `v3callwide` in `strat-jobs2.txt`.
- **If it is value-only:** close the item. The simulator already says the
  shipped response is right against that.

### 7.5 Not to build

Range carry as specified (5.2); general implied odds (5.3); a larger open size;
rake-aware pricing in the app; further chart tuning of opens, blinds or the
4-bet range.

---

## 8. Ranking

Expected bb/100 × confidence ÷ cost. "Expected" is my estimate of the field
effect, INFERRED from the measured rows.

| # | lever | measured | expected in field | confidence | cost | who can resolve it |
|---|---|---|---|---|---|---|
| 1 | Multiway called-bet pricing (7.1) | +5.8 ±2.7 raw; +1.3 ±1.1 no-SO; 80k | +1 to +2 | medium-high: sign holds under every pricing, and it corrects an arithmetic error | ~40 lines, one function, latency check | **simulator (done)** |
| 2 | Price stack-offs by line from fleet data (7.3) | — | 0 itself; decides the sign of rows 4–7 | high that it is needed | one script over existing exports | fleet data, no A/B |
| 3 | Simulator default = shipped hero (7.2) | default is off by −7.4 ±5.1 | 0 itself; every later sim number depends on it | high | two flags | — |
| 4 | raiseSizeSense 1 | −2.5 ±1.8 raw; **+2.0 ±0.7** no-SO; 80k | −1 to +2 | low until #2 | none (existing knob) | #2, then field |
| 5 | Drop non-blind flat calls | −1.6 ±1.7 raw; **+2.2 ±0.6** no-SO; 80k | −1 to +2 | low until #2 | none (profile overlay) | #2, then field |
| 6 | villainTightness 0.6 | **+3.4 ±2.4** raw; −0.5 ±1.1 no-SO; 80k | 0 to +2 | low | none | **field A/B** (villains must not adapt) |
| 7 | Tighter 3-bet value range | −1.9 ±2.1 raw; **+1.8 ±1.0** no-SO; 80k | −1 to +1 | low | pack edit | #2 |
| 8 | 3-bet defence (7.4) | all variants within ±0.4; tighter −1.7 ±1.4 | unknown; sim is the wrong instrument | — | recorder analysis | **recorder data** |
| — | Keep: Aggressive default, BB veto, players-behind tiers, open 2.5, rake-blind | see sections 3–5 | | | | |
| — | Drop: range carry (−5.7 ±2.1), implied odds (−0.5 ±0.4), open 3.0/3.5, openShift, blindDefence, isoBase, wider 4-bets | | | | | |

### Simulator can resolve

Multiway pricing (done); anything that changes hero's own arithmetic against a
fixed opponent: sizing formulas, commitment thresholds, chart edges on
non-stack-off deals.

### Needs the field (or fleet data)

- anything whose effect is stack-off volume: villainTightness, profile choice,
  open width, flat-call ranges, 3-bet value width — via 7.3 first;
- anything that depends on villains adapting or on what they actually hold:
  the bluff dial, trap awareness, exploit reads (the simulator's reads are
  noiseless), reads on vs off, 3-bet defence, fold-equity calibration,
  Aggressive vs Anchor.

---

## 9. Limits of this dossier

- Two seeds at most. A row marked resolved at 80k is resolved against this
  pool and this villain model, nothing wider.
- The stack-off repricing uses one field price for every stack-off. It is a
  sensitivity band, not an estimate.
- The licensed pack was compared with shipped charts in a local checkout of
  `hornbotv2`; what the server actually serves was not checked.
- `dossier-field-data.md` (this swarm) finds the "postflop +33, deficit all
  preflop" split weaker than recorded (no postflop interval excludes zero). The
  ledger in 4.2 agrees in shape — calling lines negative without stack-offs —
  but that is the simulator, not the field.
- Not re-measured here: trapAwareness, slowplay, fieldSense, the bluff dial,
  the commitSize jam rule.
