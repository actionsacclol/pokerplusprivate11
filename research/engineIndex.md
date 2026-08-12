# Strategy Core Index — pokerai NLHE Autopilot

## Architecture in one line
`decide(spot)` in `shared/poker/decision.ts` is a pure, seedable function: preflop = chart lookup (`charts.ts`), postflop = Monte-Carlo/enumerated equity (`equity.ts`) vs an estimated villain range (`charts.ts:estimateVillainRange` + `response.ts`), priced by EV arithmetic (`odds.ts`). `electron/system/engine.ts` (advisor) and `electron/system/autopilot.ts` (actor) each build a `Spot` from the DOM read and call `decide()`; the autopilot then passes the result through the mixing/humanization layer (`humanize.ts`) before clicking.

---

## 1. Preflop

**Charts (`charts.ts`)** — all hand-curated notation strings, parsed by `ranges.ts:parseRange`, cached:
- **RFI**: `RFI_NOTATION` (charts.ts:129-148), keyed by *players left to act behind* (0=BTN ~45% … 8=full-ring UTG ~11%), so one table serves 2-9 handed. SB has its own ~44% raise-or-fold range (charts.ts:151). BB never RFIs. `openRange(position, seats, shift)` (charts.ts:184) applies the profile's `openShift` by stepping along the table (wider/tighter by whole seats).
- **vs single raise**: `vsRaiseCharts(hero, raiser, seats)` (charts.ts:220-247). Keyed by only **four buckets** — BB, SB, IP, OOP — each with a 3-bet range (value + weighted bluffs, e.g. `A5s-A2s, KJs:0.5`) and a flat/defend range. Sizing: 3-bet to 3x IP / 3.8x OOP of the raise (decision.ts:301).
- **vs 3-bet**: `vsThreeBetCharts()` (charts.ts:250-255) — a single global chart, `QQ+, AKs, AKo:0.7, A5s:0.4, A4s:0.3` 4-bets; `JJ, TT:0.6, 99:0.3, AQs, AJs:0.5, KQs:0.5, AQo:0.3` calls. 4-bet size = 2.3x the 3-bet (decision.ts:280).
- **Short stacks**: Nash-flavoured jam tiers at ≤8/≤12/≤15bb, by players behind (charts.ts:261-292), first-in only (`shoveRange`, charts.ts:295). Facing a raise at ≤15bb, a **re-jam** range = union(3-bet chart, call chart) — jam or fold (decision.ts:245-271).

**Application** (decision.ts:219-383): priority order is jam chart → re-jam depth → vs-3-bet → vs-raise → RFI. Chart weight ≥ 0.5 gate (`weightGate`, decision.ts:198); weights <0.95 record a fold/check alternative so the mixing layer can realize the chart's frequency (decision.ts:335). Open size fixed at 2.5bb (3bb from SB) (decision.ts:328). Preflop equity is computed but informational only; EV for a raise is the crude `eq*(pot+size)-(1-eq)*size` with **no fold-equity term** (decision.ts:378).

**Detection** (autopilot.ts:1666-1727, engine.ts:557-615): `facingPreflopRaise` = preflop && toCall > 1.05bb; `facingThreeBet` = hero already has >1.05bb committed and faces more.

**Gaps**: no limp/iso-raise logic (a limped pot reads as unopened — hero "opens" over limpers at RFI size with RFI range); no vs-4-bet/5-bet logic (a 4-bet over hero's 3-bet re-triggers the vs-3-bet chart — see weaknesses); no squeeze charts (a raise+caller is treated as a lone raise); vs-raise charts ignore the *raiser's* position; no stack-depth adjustment between 15bb and deep; `villainPosition` defaults to `'CO'` when unknown (decision.ts:258, 291).

## 2. Postflop (decision.ts:430-728)

Per-street, memoryless re-solve. Steps:
1. **Villain range** — `estimateVillainRange` (charts.ts:417): base = raiser's opening range / caller's defend range / `CONTINUE_WIDE` unknown; optionally blended toward a measured VPIP/PFR width via `topFraction` over `handOrder.ts` orderings (ramped in over 20-60 hands, charts.ts:320-331,439-472). Current-street aggression then narrows: raise → fixed `TT+, AQs+, AKo` + A5s-A2s:0.3; bet ≥85% pot → `CONTINUE_TIGHT`; ≥50% → `CONTINUE_MEDIUM`; else `CONTINUE_WIDE`; checked river subtracts AA/KK (charts.ts:483-494).
2. **Board-aware bettor narrowing** — when facing a bet, `bettingRange` (response.ts:116) re-ranks the villain's *arrival* range by actual made hand on this board (same evaluator), takes a value fraction shrinking with bet size (`valueFraction`, response.ts:110) plus `s/(1+s)` bluffs off the bottom; `villainTightness` widens it. Applied to villain[0] only — everyone else keeps the ordinary range (decision.ts:505-507, the multiway-collapse fix).
3. **Equity** — `handEquity` (equity.ts:83): exact enumeration HU on turn/river within 400k budget, else Monte Carlo (default 15,000 iters, 350ms budget, weighted combo sampling, ties = half-win, card removal).
4. **Facing a bet**: `evCall` on realized equity (realization factors: IP 0.97 / unknown 0.9 / OOP 0.84, much lower when called: 0.82/0.75/0.68 — decision.ts:395-418, `realiseEquity` in odds.ts:132 makes the shortfall peak at mid equity). Value raise if eq ≥ valueGate+0.04 and category ≥ 2 and evRaise > evCall; semi-bluff raise on strong draws (non-conservative only); else call if evCall > 0; else implied-odds rescue (strong draw, SPR ≥ 2.5, evC > -0.35·toCall); else fold (decision.ts:568-637). Raise size fixed: toCall + 0.65·(pot + 2·toCall) (decision.ts:576).
5. **Checked to hero**: bet vs check EV comparison. `modelResponse` (response.ts:282) splits villain's range by `continueValue` per combo vs `continueBar(betToPot)` — fold equity is the folded fraction, `foldEquity = foldEquityOne^villains`; equity-when-called is re-solved against the continuing subset only (decision.ts:530-539). A bet must beat check EV by margin = pot·(betMargin + 0.06 if hero lacks initiative + 0.04/extra villain) (decision.ts:669-671). Bluff jams blocked when eq < 0.5 (decision.ts:659).

**Check-raise handling**: reactive only — `villainAggression=2` swaps in the fixed "Raised" range; hero never *plans* a check-raise (no check-with-intent line exists).
**Turn/river barreling**: emergent only — each street re-asks bet-vs-check with no memory that the flop bet was called and no barrel plan.

## 3. Bet sizing

- Preflop: fixed 2.5bb open (3bb SB); 3-bet 3x/3.8x; 4-bet 2.3x; `commitSize` (odds.ts:115) converts any raise leaving < max(1, 0.6·potAfter) behind into all-in; `clampBet`/`tidyBet` round to human numbers.
- Postflop bets: 2-3 candidate pot fractions only (`candidateFractions`, decision.ts:738-751): 0.33, plus `textureBetFraction` = 0.30 + wetness·0.55 (texture.ts:162, minus 0.05 on river) when it differs by >0.08, plus 0.75 when eq ≥ gate+0.15 with cards to come. Best-EV candidate wins. **No overbets, ever** (cap 1.0 pot).
- Postflop raises: single fixed formula (decision.ts:576). SPR is reported/commented but does not shape sizes beyond `commitSize`.
- Execution maps to client presets (`sizing.ts`): preset used if within 20% drift, else typed exact amount; `humanize.ts:jitterSizeBB` nudges typed sizes ±6% within legal bounds.

## 4. EV / confidence / mixing

- **EV**: `evCall = eq(pot+call) - (1-eq)call`; `evBet = FE·pot + (1-FE)(eqCalled(pot+size) - (1-eqCalled)size)` — explicitly showdown-terminal, no future streets (odds.ts:57-70).
- **Confidence** (decision.ts:812-817): `decisiveness = min(1, |equity - requiredEquity| / 0.2)`, capped by min(readConfidence, sample quality vs 12k, preflop chart quality) — redesigned after the old 4-term blend pinned at 0.84+ and the minConfidence floor never fired.
- **Mixing** (humanize.ts:562-681, applied only in autopilot at autopilot.ts:925): picks only from engine-offered alternatives. Preflop frequency = 1 - chartWeight (the chart's own mix); postflop tapers linearly with EV cost up to `maxCostBB` (default 0.4bb). Guards: maxFrequency 0.3, pot ≤ 40bb, no mixed folds, no mixed aggression (defaults). Everything runs on seeded mulberry32; think-time/tank/snap/tilt/warmup model in the same file changes timing only.

## 5. Wiring & opponent data

Autopilot: `buildSpot` (autopilot.ts:1666) → `decide` → record → `pickMixed` → humanized click. Advisor: `engine.ts:buildSpot` (557) mirrors it, advice only. `opponents.ts` records a rich book — VPIP, PFR, 3bet%, fold-to-3bet, cbet%, fold-to-cbet, per-street aggression, positional open counts, last-20 showdowns — but **only `{hands, vpip, pfr}` ever reach the engine** (`ObservedVillain`, charts.ts:305-312), and only when `settings.useOpponentReads` is on (autopilot.ts:1718, engine.ts:607). Note: the memory note says opponent stats are record-only, yet `villainObserved` *is* wired into `estimateVillainRange` behind that flag — it is off-by-default record-only, not structurally record-only.

---

## 6. Ten biggest strategic weaknesses

1. **No street-to-street range continuity.** `estimateVillainRange` narrows only on the *current* street's aggression; a villain who called a flop c-bet arrives on the turn with their full preflop range (`streetAggression=0` → base range, charts.ts:479-494). Calling ranges never remember prior calls, so turn/river equities vs callers are systematically optimistic. charts.ts:483-494, decision.ts:441-450.
2. **`villainWasAggressor` conflates "bet now" with "raised preflop".** Both spot builders set `villainWasAggressor: toCallBB > 0` (autopilot.ts:1709, engine.ts:602). When hero c-bets and gets raised, the villain — a preflop *caller* — is modeled with a preflop *opening* range (`raiserRange`, charts.ts:383), the wrong base for the board-aware narrowing that follows.
3. **Fixed street-aggression continue ranges ignore position, board and the villain's own arrival range.** A "large bet" villain becomes exactly `TT+, AQs+, AKo` (charts.ts:487) whether they are a 78%-VPIP BB defender on 9-8-7 or a UTG opener on A-K-2 — it *replaces* rather than intersects the base range, so measured reads are discarded the moment villain bets (partially mitigated postflop by `bettingRange`, but that path only runs when `board.length ≥ 3` and only for villain[0], decision.ts:463-507).
4. **No 4-bet-pot or 5-bet logic.** `facingThreeBet` is "hero has >1.05bb in and faces a raise" (autopilot.ts:1696), so a 4-bet over hero's 3-bet re-runs the same global `vsThreeBetCharts()` (charts.ts:250-255) — calling a 4-bet with JJ/AQs at any depth and "4-betting" (i.e., 5-betting) 2.3x with no jam logic above 15bb. Also no squeeze handling: raise + callers is priced as a lone raise. decision.ts:272-289.
5. **EV of preflop raises has no fold-equity term.** `ev = eq·(pot+size) - (1-eq)·size` (decision.ts:378) treats every open/3-bet as called-and-checked-down. Harmless while charts drive the action, but it poisons the recorded EV/alternative comparisons the mixing layer and replay tooling consume.
6. **One fixed postflop raise size and no bluff-raising without a strong draw.** Raise = toCall + 0.65·(pot+2·toCall) always (decision.ts:576); the only non-value raise is `canSemiBluff` gated on flush-draw/OESD (decision.ts:585). No river bluff-raises, no blocker-based bluffs, no check-raise bluffs, no small/large raise split — the raising range is transparently value + big draws.
7. **No overbets and a two-to-three-size bet menu.** `candidateFractions` caps at 1.0 pot and usually prices {0.33, texture-shaped, maybe 0.75} (decision.ts:738-751, texture.ts:162-168). Nut-heavy river spots and low-SPR geometric spots have no size above pot; SPR shapes nothing except the `commitSize` snap-to-all-in (odds.ts:115).
8. **Multiway model is a copy of one heads-up villain.** All villains get the identical range (decision.ts:512), fold equity assumes independent identical folds (`foldEquityOne^villains`, response.ts:322), and multiway tightening is a flat +0.07 equity/villain on the value gate (decision.ts:205) plus +0.04 pot margin (decision.ts:671). Nothing distinguishes the flop caller from the seat that just checked.
9. **Rich exploit data is collected and then unused.** fold-to-cbet, fold-to-3bet, 3bet%, positional steal frequencies and 20 showdowns per player exist in `opponents.ts` (46-140), but `ObservedVillain` carries only hands/vpip/pfr (charts.ts:305-312) — no bluff-more-vs-overfolder, no 3-bet-wider-vs-fit-or-fold, no showdown-derived range correction. (Deliberate per project memory, but it is the largest untapped edge in the codebase.)
10. **Preflop depth is three-state: jam-tier (≤15bb), or one 100bb-ish strategy for everything else.** No range/sizing adjustment for 20-40bb stacks (3-bet/call charts and 2.5x opens are depth-invariant, charts.ts:197-255, decision.ts:328), no adjustment for antes/straddles, and `vsRaiseCharts` ignores the opener's seat — defending identically vs UTG and BTN opens (charts.ts:220-247), with unknown raiser defaulting to CO (decision.ts:258, 291).

Minor but notable besides the ten: heads-up `isInPosition`-driven realization factors are constants untied to hand class (decision.ts:395-418); river "checked to villain" removes only AA/KK (charts.ts:493); `betToPotRatio` returns 10 on empty-pot all-ins (odds.ts:31), which drives `continueBar`/`valueFraction` off their calibrated ranges.

Key files: `C:/Users/Krypt/Desktop/pokerai/shared/poker/decision.ts`, `charts.ts`, `response.ts`, `equity.ts`, `odds.ts`, `texture.ts`, `ranges.ts`, `handOrder.ts`, `humanize.ts`, `sizing.ts`; wiring in `C:/Users/Krypt/Desktop/pokerai/electron/system/autopilot.ts` (buildSpot 1666, solve/act 817-940), `engine.ts` (buildSpot 557), `opponents.ts`.