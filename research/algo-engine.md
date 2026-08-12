I now have a complete picture. Here is the technical index.

---

# PokerAI Strategy Engine — Technical Index

Deterministic, seedable, pure. Entry point `decide(spot)` (`decision.ts:223`) branches on `streetOf(board)` into `decidePreflop` or `decidePostflop`. No model call, no network. All units in big blinds. Spot is built in two places: `electron/system/engine.ts:557` (assistant/HUD) and `electron/system/autopilot.ts:1764` (bot). The autopilot version carries mid-hand memory the engine version does not (`heroWasAggressor`, `heroBetPriorStreet`, `villainCalledThreeBet`).

---

## 1. Decision pipeline, end to end

### 1a. Spot construction (inputs to the algorithm)
`buildSpot` (`autopilot.ts:1805`, `engine.ts:595`) assembles a `Spot` (`decision.ts:47`). Key derived inputs:
- **Position**: `resolvePosition` from dealer button read (`autopilot.ts:1784`); positional chart lookups key on it.
- **Effective stack**: `min(heroStack, max(villainStacks))` — deepest live opponent, not shallowest (`autopilot.ts:1777`, `engine.ts:569`). Deliberate: prevents a short misread from triggering jam charts.
- **Aggressor/initiative**: tracked as module-level mutable state across streets — `heroRaisedPreflop`, `preflopAggressor`, `heroBetStreet`, `heroThreeBetPreflop` (`autopilot.ts:103-122`), reset per hand (`:380`), written after each action (`:1427-1434`). These populate `villainWasAggressor`, `heroWasAggressor`, `heroBetPriorStreet`, `villainCalledThreeBet`, `facingThreeBet`.
- **Villain focus**: the seat with the largest bet in front (`autopilot.ts:1789-1792`) supplies `villainPosition` and `villainObserved`.
- **`villainAggression`**: 0 passive / 1 bet / 2 raised (`autopilot.ts:1824`).

### 1b. Preflop (`decidePreflop`, `decision.ts:234`)
Pure chart lookup gated by `weightGate = 0.5` (`decision.ts:213` — a hand must be in the chart ≥50% to take the chart action). `facingRaise` special-cases BB where any live toCall is a raise (`:257`). Branch order (priority):

1. **Short-stack jam** (`shoveRange`, `charts.ts:295`): if not facing a raise and `eff ≤ 15bb` tier → Nash-flavoured jam-or-fold, size = `eff` (`decision.ts:271-280`). Tables keyed by stack tier (8/12/15bb) × players-behind (`charts.ts:261-292`).
2. **Re-jam** (`reJamDepth`, `decision.ts:269`): facing a raise, not a 3-bet, `eff ≤ 15` → jam the union of 3-bet+call ranges (`:281-295`).
3. **4-bet / call vs 3-bet** (`facingThreeBet`, `decision.ts:296`): `vsThreeBetCharts()` (`charts.ts:250`) — fixed `QQ+, AKs, AKo:0.7, A5s:0.4, A4s:0.3` for 4-bet; size = `commitSize(clampBet(toCall*2.3,…))` (`:304`).
4. **vs single raise** (`facingRaise`, `decision.ts:314`): `vsRaiseCharts(hero, raiser, seats)` (`charts.ts:220`) selects IP/OOP/BB/SB 3-bet + call ranges. 3-bet size `toCall*(ip?3:3.8)` (`:325`); IP flats keep villain wide.
5. **RFI / iso** (open, `decision.ts:343`): `openRange(pos, seats, openShift)` (`charts.ts:184`) with limp detection → size `(SB?3:2.5)+limpers` (`:353`). BB-vs-limpers iso uses the 3-bet chart as the value shape (`:372-386`).

**Equity is informational preflop** (`decision.ts:396-412`) — 6000-iter sim vs `estimateVillainRange` only for the HUD and as a **price veto**: a chart-fold in BB facing ≤30% price with realization-discounted equity (`eq*0.8`) clearing the price defends anyway (`:420-436`). This is the one place postflop-style pricing overrides the preflop chart.

### 1c. Postflop (`decidePostflop`, `decision.ts:498`)
1. **Villain range estimate** `estimateVillainRange` (`charts.ts:431`) → base range from raiser/caller/3-bet-caller charts, optionally blended with observed VPIP/PFR (see §2), then narrowed by street action.
2. **Board-aware betting-range expansion** (`bettingRange`, `response.ts:123`): when facing a bet, re-rank villain's *arrival* range (`ignoreStreetAction:true`) by what each combo actually makes on the board, split into polarized value+bluff (`decision.ts:532-559`). This is the fix for calling off vs. board-blind chart ranges.
3. **Expansions array** (`decision.ts:579-581`): only the **bettor** (index 0) gets the narrowed range; other villains keep the generic range — fixes the multiway `Array.fill` over-narrowing collapse.
4. **Equity** (`handEquity`, `equity.ts:83`): exact enumeration heads-up turn/river (`:127`), else Monte-Carlo (15000 iters default, 350ms budget). Ties = half-win.
5. **Value gate** `valueGate` = `tuning.valueGate + 0.07·(villains-1)`, capped 0.9 (`decision.ts:218`).

**Facing a bet** (`toCall>0`, `decision.ts:642`):
- `evC = evCall(realiseEquity(eq, realisation), pot, toCall)` — call priced on *realized* equity (`:648`).
- Raise sizing `clampBet(toCall + 0.65·(pot+2·toCall), …)` → `commitSize` (`:650-651`).
- **Raise-for-value** gate: `eq ≥ valueGate+0.04 && category≥2 && evR>evC` (`:658, 675`).
- **Semi-bluff** gate: strong draw, ≥1 street to come, not conservative, `evR>evC`, and `foldEquity ≥ 0.35` (all-in) / `0.25` (`:663-668`) — the fold-equity floor prevents "value bet with a draw" jams.
- **Call** if `evC>0` (`:692`).
- **Implied-odds rescue** (`:713`): strong draw, `spr≥2.5`, `betToPot≤1.2`, loss capped at `min(toCall*0.35, 2)`bb — a flat allowance, not scaled to bet size.

**Checked to hero** (`decision.ts:728`):
- `evCheck = realiseEquity(eq, realisation)·pot` — checking is not worth zero (`:740`).
- Enumerate `candidateFractions` (`:742`, see §2), build `BetPlan` per size via `plan()` (`:619`) which calls `modelResponse` for fold equity + equity-when-called, pick max EV (`:752-753`).
- **Margin** a bet must beat check by: `pot·(betMargin + initiativeMargin + 0.03·(villains-1))` where `initiativeMargin` = −0.02 with initiative / +0.06 as non-aggressor / 0 unknown (`:767-770`).
- **Range c-bet** override (`:778-783`): aggressor, flop, heads-up, dry board (`wetness≤0.4`, `aggressorAdvantage≥0.05`) → bet smallest size, accept small EV deficit (chart answer over model).
- **Multiway-air guard** (`:806`): `villains≥2 && eq<0.35 && !strongDraw` → forced check.
- **Donk-air guard** (`:792`): no initiative, villain was PF aggressor, `aggressorAdvantage≥0.1`, `eq<0.45`, no strong draw → forced check.
- Bet decision `best.ev > evCheck + margin` (`:808`).

### 1d. Bet sizing
- **Fractions**: `candidateFractions` (`decision.ts:887`) returns only `[0.33, shaped, maybe 0.75]` where `shaped = textureBetFraction` (`texture.ts:162`, `0.3 + wetness·0.55`, river −0.05).
- **Preflop**: fixed multiples + limper adds; `commitSize`/`clampBet`/`tidyBet` (`odds.ts:94-144`) fold near-all-in raises into jams and round to human numbers.
- **Preset mapping**: `describeSizing` (`sizing.ts:125`) snaps engine BB to the client's on-screen preset buttons within 20% drift, else instructs a typed amount. Presets parsed live from labels (`sizing.ts:57`).

### 1e. EV / confidence
- EV primitives `evCall`, `evBet` (`odds.ts:57-70`). `evBet` **assumes showdown immediately after the call** — explicitly one-street (`odds.ts:61-64`).
- **Confidence** (`finish`, `decision.ts:961-982`): driven by `decisiveness = |equity − required| / 0.2`, capped by `min(readConfidence, sampleQuality, chartQuality)`. Aggressive actions get a floor (chart-weight distance preflop, 0.5 postflop) so bluffs/solved raises aren't read as coin-flips. Largely cosmetic since `readConfidence` is now always 1 (DOM read).

### 1f. Mixing / humanization (`humanize.ts`)
- **Strategy mixing** `pickMixed` (`humanize.ts:647`): picks *only from the engine's own `alternatives`*, never invented. Preflop frequency = `1 − chartWeight` (`:641`); postflop tapers linearly by EV cost vs `maxCostBB`. Guards: `allowFold`/`allowAggression` off by default (`:585-586`), pot ≤ `maxPotBB`, freq ≤ `maxFrequency` (0.3). Single RNG draw shares the budget across candidates.
- **Timing** `thinkTime` (`:400`): log-normal noise × action/street factors × marginality × pot-pressure × fatigue/warmup/tilt, plus snap/tank outliers. Never touches *what* is played.
- **Sizing jitter** `jitterSizeBB` (`:480`) ±6%, bounded; `shouldDodgePreset` types nearby numbers.

---

## 2. Where it is hand-tuned heuristic, and the slots for a solver/learned table

| Heuristic | Location | What a solver/table replaces |
|---|---|---|
| **Preflop ranges** (RFI, vs-raise, vs-3bet, jam) as hand-written notation strings | `charts.ts:129-292`, `197-255` | A learned/solved frequency table per (position, seats, depth, action). |
| **Value fraction & bluff ratio** of a betting range | `response.ts:117-161` (`valueFraction`, `sizeDiscount`, `s/(1+s)` ratio) | Solver range construction per node. |
| **Continue thresholds** (what folds to a bet) | `response.ts:203-290` (`continueBar`, `continueValue` — all magic constants: 0.88 overpair, 0.72 top pair, etc.) | MDF / solved defending ranges. |
| **Multiway fold-equity damping** `pow(fe, 1+0.7·(v-1))` | `response.ts:342` | Correlated multiway fold model. |
| **Villain narrowing buckets** by bet size (0.85/0.5 thresholds → TIGHT/MEDIUM/WIDE) & aggression 0/1/2 | `charts.ts:376-379, 521-532` | Continuous board+size-conditioned range. |
| **Equity realization** factors (0.97/0.9/0.84; called 0.82/0.75/0.68) | `decision.ts:463-486` | Learned realization by SPR/texture/hand-class. |
| **Bet-size grid** (2 fractions) | `decision.ts:887-900` | Full solved sizing distribution. |
| **Texture → advantage / wetness** weights | `texture.ts:107-133, 162-167` | Board-class equity/EV lookups. |

**Interfaces already built to slot one in:**
- **`chartWeight`** (`Decision.chartWeight`, `decision.ts:136`) is emitted as a *frequency* and consumed directly by `mixFrequency` (`humanize.ts:641`). A learned mixed strategy can populate it as-is.
- **`StrategyTuning`** (`decision.ts:164`: `openShift`, `valueGate`, `betMargin`, `villainTightness`) — four live dials threaded from profiles (`profiles.ts:37`). `villainTightness` scales `bettingRange` narrowing (`response.ts:127`); `betMargin` the bet/check bar.
- **`ObservedVillain` / `VillainRangeInput.observed`** (`charts.ts:305, 373`): per-opponent read injection. Blended as *range width* via `topFraction` over `handOrder` orderings (`charts.ts:457-490`), ramped by `readWeight` (`charts.ts:328`).
- **`realisationFactor` / `calledRealisationFactor`** (`decision.ts:463, 482`): isolated pure functions — a learned realization model drops in here.
- **`EquityOptions.villainExpansions`** (`equity.ts:48`): accepts arbitrary pre-expanded concrete-combo ranges. A solver-produced range (not expressible in "77+, ATs+" notation) slots straight into the equity engine.
- **`bettingRange` / `modelResponse`** (`response.ts`) are the two replaceable range-splitters; both return `ExpandedRange`, the equity engine's native input.

---

## 3. Structural weaknesses that cap strength

1. **One-street EV model — no turn/river planning.** `evBet` assumes the hand checks down to showdown right after the call (`odds.ts:61-64, 66-70`); `decidePostflop` re-solves each street from scratch with no memory of a planned barrel line or future streets' value. `candidateFractions` gestures at pot-building with a lone `0.75` add when `eq ≥ gate+0.15` (`decision.ts:898`) but there is no multi-street bet-sizing tree. **Consequence: systematically undervalues pot-building with strong hands and thin value/protection, and cannot plan a bluff across streets.**

2. **Villain range estimation is coarse and discretized.** Postflop narrowing collapses all bets into three buckets on two hard thresholds (`betToPot ≥ 0.85 / ≥ 0.5`) and aggression ∈ {0,1,2} (`charts.ts:521-532`), off fixed chart shapes `CONTINUE_TIGHT/MEDIUM/WIDE` (`charts.ts:376-379`). No continuous conditioning on exact size, no per-street lineage (a turn range doesn't remember the flop bet pattern beyond the single `streetAggression` int).

3. **Equity realization is position-only.** `realisationFactor` depends solely on `inPosition` and `streetsToCome` (`decision.ts:463-468`); ignores SPR, board texture, hand class (a gutshot and a weak pair realize identically), and range/nut advantage. `realiseEquity` applies a symmetric `2·eq·(1-eq)` haircut (`odds.ts:132-136`) regardless of *why* equity won't realize.

4. **Opponent stats are record-only and shallow.** `ObservedVillain` carries just VPIP/PFR (`charts.ts:305-312`); the read is folded into a single *width* number (`charts.ts:482-488`) — no postflop tendencies (aggression frequency, fold-to-cbet, WTSD, check-raise rate). Reads are deliberately **not wired into the decision beyond range width** (also per project memory: opponent stats kept out of `decision.ts` to avoid confounding the dataset). **Cap: cannot exploit the two mistakes that decide low-stakes games (too-loose, never-fold) except by nudging preflop range width.**

5. **Bet sizing is a 2-3 point grid, not a distribution.** `candidateFractions` (`decision.ts:887-900`) prices at most `{0.33, texture-shaped, 0.75}`. No overbets in the checked-to line, no block bets, no size as a function of range polarity. Sizing carries strategic information the engine can neither send nor read at resolution.

6. **No hero range / no range-vs-range reasoning.** Hero is always a single known holding. There is no construction of hero's own betting/checking/calling range, so the engine cannot balance, cannot reason about how its own line is perceived, and exploits blockers only through mechanical card-removal (`ranges.ts:213-235`). `modelResponse` splits *villain*; nothing splits hero.

7. **Betting-range polarization is a fixed formula.** `valueFraction = 0.34 − 0.16·betToPot`, widened by streets (`response.ts:117-121`), plus a hardcoded `sizeDiscount` step (`0.25/0.45/1` at 1.5/0.75 pot, `response.ts:159`) and the textbook `s/(1+s)` bluff ratio. These are pool-average guesses baked as constants, not learned per opponent or per board.

8. **Fold-equity model is threshold-based and uncalibrated.** `continueValue` assigns hands absolute continue-scores from a table of magic numbers (`response.ts:222-290`) and `continueBar` is a linear ramp (`response.ts:203-206`); the multiway "everyone folds" term `pow(foldEquityOne, 1+0.7·(v-1))` (`response.ts:342`) is explicitly a hand-picked damping between the independent-fold floor and reality. No empirical fold curve.

9. **Preflop charts are static and depth/size-blind.** `vsThreeBetCharts()` takes **no arguments** — same 4-bet/call range regardless of position, seats, or stack depth (`charts.ts:250-255`). Single open size per position, no min-raise vs 3x adjustment in the ranges themselves, no 5-bet node. Jam tables stop at 15bb with coarse tiers (`charts.ts:261-292`).

10. **Multiway equity models non-bettors with one shared generic range.** `new Array(villains).fill(villainRange)` (`decision.ts:583-589`) — every non-aggressor villain is the *same* range object; only index-0 (the bettor) gets a board-aware expansion (`:579-581`). Distinct opponents' distinct positions/reads collapse into one range, and correlations between opponents' holdings are ignored.

11. **Confidence is decoupled from true EV variance.** `finish` derives confidence from `|equity − required|/0.2` (`decision.ts:961-982`), a proxy that the code itself notes is coincidental for aggressive actions; it is not a calibrated estimate of decision variance or model uncertainty, so downstream throttles (mixing, think-time marginality) ride on a semi-cosmetic number.

12. **Street-transition state is fragile module-global memory.** Initiative/aggressor lineage (`heroRaisedPreflop`, `preflopAggressor`, `heroBetStreet`, `heroThreeBetPreflop`) lives in mutable module scope in `autopilot.ts:103-122`, reset per hand and written on each action (`:1427-1434`). The assistant path (`engine.ts:595`) omits these entirely (`heroWasAggressor`/`heroBetPriorStreet` unset → cautious defaults), so the two entry points play measurably different strategies, and any missed read desyncs the whole hand's initiative model.

---

**Files indexed:** `shared/poker/{decision,sizing,ranges,charts,response,equity,strength,texture,odds,profiles,handOrder,humanize}.ts`; spot construction in `electron/system/{engine.ts:557-619, autopilot.ts:1764-1846}` with prior-street memory at `autopilot.ts:103-122, 1427-1434`.