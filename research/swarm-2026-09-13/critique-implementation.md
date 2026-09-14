# Critique — implementation reality

Adversarial review of `synthesis.md` and the seven dossiers, against the code.
Everything below was read in this repo (and in `hornbotv2`) on 2026-09-13.

**Headline: two of the top four recommendations have no delivery mechanism, one
is a near-no-op as specified, and the measurement plan they are all supposed to
be judged by was silently broken on 2026-09-01 by the very deploy the synthesis
is waiting for.**

---

## 1. Rake in the EV maths — "2–3 d, postflop only, required equity × 1/0.93"

**a) The arithmetic is right and irrelevant. WRONG (as specified).**
`1/(1−r)` is the correct breakeven scaling: hero's win branch nets
`pot − r(pot+toCall)`, so `eq* = potOdds/(1−r)`. Fine. But **`required` does not
decide any call.** `shared/poker/decision.ts:825` computes it; the call/fold
branch at `:1124` is `else if (evC > 0 && !commitBlocked && !honestBlocked &&
!barrelBlocked)`, where `evC` comes from `evCall` at `:1001`. `required` is used
only in reason strings, in `honestBlocked` (`:1041`, `eq < required + 0.1`), in
the barrel gate (`:1067`, `required * 0.6`), in `commitFloor` (`:356`), and in
the HUD. Scaling it changes three *fold* gates and nothing else — it cannot make
the engine fold a marginal call it currently takes on `evC > 0`. This is exactly
the failure mode `odds.ts:60-76` documents from 2026-08-17: "requiredEquity and
its own ev disagreed inside the same decision, and the ev was the one that
acted." The recommendation re-creates that bug in the opposite direction.

The honest change is to `evCall`, `evBet` (`odds.ts:88`, the fold branch
`fe × pot` is also raked once there is a flop) and `evCheck`
(`decision.ts:1185`). That touches every `ev` the engine emits: the alternatives
list, the mix layer's `maxCostBB` budget (`autopilot.ts:709`), the recorder's
`ev` field, `marginalityOf` in `humanize.ts:380` (which drives think-time, i.e.
the detection surface), and the value-tolerance comparison at `:1322`, whose
`pot * 0.05` bar is the same order as the rake correction itself.
**Effort: 4–6 d, not 2–3**, plus a re-baseline of every replay figure.

**b) "+2 to +5 bb/100" is not credible. WRONG.** The strategy dossier measured
that *three* calldown-tightening variants flipped **zero** decisions in 7,500
deals (synthesis line 111). A 7.5% bump to a threshold is a smaller perturbation
than any of those. Expect single-digit flips per 1,500 deals and an effect
indistinguishable from zero. The two dossiers contradict each other and the
synthesis ranks the economics one third.

**c) The cap. UNDERESTIMATED, and it blocks on item 7.** The economics dossier's
own table gives caps of 16 bb at 0.01/0.02 but **3.5 bb at 0.5/1 on stake.us**
(binding on 15% of flop pots) and 1.8 bb at 1/2 (28%). A flat 7% overstates the
tax on exactly the pots where the money is. Computing the cap needs
(site, currency, stake) — and `session-start` records **none of them**
(`shared/types.ts` has `chipsPerBB` and `tableUrl`, a user *setting*). So the
capped model cannot be built until recommendation 7 ships. **Rake must come
after currency/site, not before it.**

**d) "Postflop only" is implementable but not free.** `potOdds` (`odds.ts:12`)
and `evCall` are street-agnostic pure functions used by both `decidePreflop`
(`:397`, `:627`, `:649`, `:657`, `:726`) and `decidePostflop`. Rake-awareness
has to be a parameter threaded from `Spot`, not a constant in `odds.ts`, or the
BB price-defend override at `:649` and the preflop commit floor move too.

**e) Sim parity is a lie today. BLOCKING for validation.** `shared/sim/table.ts`
`settle()` (`:261`) awards the **whole pot** — `grep -n rake shared/sim/*.ts`
returns nothing. A rake-aware hero dropped into a rake-free simulator will
measure as a *loss*. Adding rake to the sim is another 1–2 d — **and it
invalidates every sizing cell in the strategy dossier**, because `isoBig`,
`allBig`, `riverBig` and `wetUpsize` all win by building bigger pots that a
rake-free sim never taxes.

---

## 2. Iso-raise sizing — "ships in hornbotv2 scout-strategy.ts, 1 day"

**WRONG, and the synthesis contradicts its own dossier.** `dossier-strategy.md`
line 329 says `decision.ts:546`, "Client code — **no pack path**". The synthesis
line 54 says the opposite.

**The pack cannot carry sizing.** Client side, `applyStrategyPack`
(`charts.ts:196`) accepts `Record<string,string>` and rejects any value that
does not `parseRange` to a non-empty range. Server side,
`pokerStrategyPack` (`hornbotv2/src/lib/scout-strategy.ts:85`) returns
`{version, charts: Record<string,string>}` from a hardcoded `POKER_CHARTS` of
rfi/vsr/vs3b notations. There is no sizing field at either end. The iso size is
`openSize + limpers` at `decision.ts:546-547` (2.5, or 3 from the SB) and
`4 + bbLimpers` at `:578`. Changing it is a client release — **cracked builds
get it too**, which is the opposite of the reason the pack exists.

**The execution path changes underneath it. UNDERESTIMATED.**
`STAKE_PREFLOP_PRESETS` (`sizing.ts:30`) is `2BB, 2.5BB, 3BB, Max`.
`describeSizing` takes a preset when drift ≤ 20% (`sizing.ts:169`), and
`autopilot.ts:3009` sends `amount: sizing.preset ? null : exactBB × chipsPerBB`.
So today's "3.5bb iso" is **clicked as the 3BB preset** (drift 14.3%) — hero
actually raises 3.0bb, not 3.5. At 5.5–6.5bb no preset is within 20%, so ~832
spots (8.7% of all hands) move from the one-click preset path onto the
typed-amount path in `shared/stake/actions.ts:620-700`, with its min/max clamp
(`:816-828`), its greyed-preset fallbacks, and the failure class that has
already ended fleet sessions (memory: *presets need an amount fallback*). Also
requires `npm run bake` if `actions.ts` is touched. **Effort: 0.5 d for the
constant, 2–3 d to ship it safely with skip-reason telemetry.**

**The evidence is thinner than presented. UNDERESTIMATED.** The "independent"
paired-sim confirmation (+8.9 ±9.0) is a direct function of one unfitted
constant: `shared/sim/villain.ts:165`, `sizeFactor = (3/max(3,openTo))^0.3`. At
0.3 an iso from 3.5 → 6.5bb cuts the call share by ~17% relative; the measured
pool gradient the dossier quotes (19% → 69% fold) implies something far steeper.
No sensitivity analysis on that exponent is reported. Plus (1e) the sim charges
no rake on the bigger pots the change creates. The measured gradient is the leg
the dossier itself calls confounded. Net: keep the direction, discount the
magnitude hard.

---

## 3. Pack delivery — CONFIRMED fixed in source, UNVERIFIABLE here, and it
breaks measurement when it lands

`hornbotv2/src/lib/csrf.ts:74` now exempts `/api/scout/strategy`; commit
`bc01904` is on `origin/master`. Whether the site is **deployed** I cannot check
offline — verify before planning anything around the pack.

**BLOCKING, and nobody in the swarm caught it:** `pokerStrategyPack`
(`scout-strategy.ts:88-95`) rewrites every fractional weight with a per-licence
hash wobble (`:0.6` → `:0.598`). `chartFingerprint()` (`charts.ts:236-269`)
builds the fingerprint **from the notations in force**, and `strategyHash`
(`autopilot.ts:759-766`) hashes that. Live pack ⇒ **every licensed user gets a
unique `strategyHash`**. The measurement dossier's entire cohort key
(`appVersion · strategyHash · strategyPack · …`) degenerates to one cohort per
user the moment the deploy lands. Fix: hash the *de-wobbled* notation, or hash
the pack `version` instead and stop hashing per-key fractions. **1 d, and it is
a prerequisite for every A/B in this plan.**

Second, smaller: `chartFingerprint` enumerates `vsr:IP+1` / `IP+2` but **not**
`vsr:OOP+1` / `OOP+2`, while the server *does* serve `vsr:OOP+1:call`
(`scout-strategy.ts:62`). A served change to that slot moves the strategy and
not the hash. 0.5 d.

---

## 4. Stake steering — "1.5 d"

**Effort CONFIRMED-ish (I make it 1 d), file list WRONG, and it is defeated by
the currency gap.** `shared/limits.ts` is the mid-run stop-loss settle helper —
nothing to do with stakes. The gate belongs in `electron/system/autopilot.ts`
`start()`, which already reads and refuses on `table.bigBlind <= 0` (`:595`) and
sets `sessionChipsPerBB` at `:653-655`. One more check there plus an override
setting is ~1 d, and it must live in main, not in `Autopilot.tsx` (renderer
gates are cosmetic in a cracked build).

**Two real problems.** (a) `chipsPerBB` is *table units per big blind* — the
existing renderer warning `state.chipsPerBB <= 0.02` (`Autopilot.tsx:374`) fires
on a **Gold Coin** table at 0.05/0.1 just the same. Without a currency field the
gate reads play money as real stakes and vice versa. (b) Mid-session there is
already a stake-change guard (`stakeChangeSeen`) and the memory note
*blind-read fallback killed sessions* says that path halted 18 sessions. Adding
a second stake predicate to that machinery is where the regression risk is, not
in the Start button. **And an override that everyone clicks makes it cosmetic
anyway — if it is not a default-on gate with a friction step, do not bother.**

---

## 5. Reads — "one-sided clamp + populate threeBet, 4 d"

**`threeBet` is dead. CONFIRMED.** `observedOf` (`autopilot.ts:2794`, mirrored
at `engine.ts:575`) returns `{hands, vpip, pfr}`. The branch at `charts.ts:646`
requires `observed.threeBet != null && > 0` and can never fire. Populating it is
genuinely small — ~1 d if `opponents.ts` already tracks the raise-facing
denominator, 2 d if it does not.

**"Focus villain's read applied to all N villains" — CONFIRMED.**
`autopilot.ts:2876` picks `focus = aggressor ?? (villains.length === 1 ? … )`,
`:2927` passes one `villainObserved`, and `decision.ts:609 / 936 / 1063` do
`new Array(villains).fill(villainRange)`. Fixing *that* is not a clamp: `Spot`
would need per-seat observed reads **and** per-seat positions, `estimateVillainRange`
would need calling N times, and `modelResponse` in `response.ts` takes a single
range. **6–8 d, not 4** — and it changes the multiway equity number on every
hand, so the whole engine test suite re-baselines.

**The clamp itself is a strategy risk, not a safety measure.** The read blends
*widths* (`charts.ts:670-681`). "Only ever tighten" means a measured 78%-VPIP
fish is still modelled with the chart's tight range, which *lowers* hero's
equity and makes hero fold more — against the one player type the bot is
supposed to get paid by. It then stacks on top of three existing fold gates
(`commitBlocked`, `honestBlocked`, `barrelBlocked`) in a bot the swarm already
found is *not* over-calling. Do not ship the clamp as written.

---

## 6. Verification reality — the arbiter is not independent

- **Field**: floor ~30 bb/100 per the measurement dossier; every strategy item
  here is +3 to +11. **None of them is field-decidable.** The plan must say so
  out loud instead of listing "verify on the next round".
- **`arm` does not exist.** `grep readApplied` → nothing; there is no
  feature-flag or variant-select anywhere in `decision.ts`/settings. A
  *randomised* arm needs both variants shipped in the client and a switch keyed
  off it: **+2 d before any A/B is possible at all.** `tuning` is a user setting,
  not a randomiser.
- **Circularity: partly real, and worse in one specific place.** Comparing two
  strategies on duplicate deals against a fixed population is legitimate — the
  population is a constant, not a fit to the treatment. The circularity that
  bites is narrower: the sim's *response to bet size* is `sizeFactor^0.3`
  (`villain.ts:165`) and `foldScale 0.92` (`:50`), hand-set from hero-side
  observables generated by hero's *current* sizes. The simulator is therefore
  weakest on exactly the question the top strategy recommendation asks it.
  `research/simulator.md:80-110` already lists four limits that all push the same
  way (villains pay off too well, pots too heads-up, villains do not reason).
  **Verdict: legitimate for sign, not for magnitude, and not at all for sizing
  until the size-response is fitted and rake is in `settle()`.**

## 7. Sequencing and collision — CONFIRMED, and worse than stated

Iso sizing (`decision.ts:546`), BB-defend tightening and rake pricing all land
in `decision.ts`, and none of them move `chartFingerprint` — they move
`app.getVersion()`, which every other change in the release also moves. Shipped
together they are **one cohort with one hash and zero attributability**. The
measurement dossier's cohort design cannot separate them.

**Delivery mechanisms that do not exist:** sizing over the pack (§2);
raise-size-dependent BB defend (the chart keys have no size dimension —
`vsRaiseCharts`, `charts.ts:357`; §5 of the synthesis needs new client code, not
a chart edit); randomised `arm` (§6); capped-rake model (no site/currency/stake,
§1c); per-villain reads (§5). **The one recommendation that *is* pack-servable
is BB defend width — `vsr:BB:call` already exists as a live slot — and the
synthesis is the only one that does not route it there.**

---

## Ship order that keeps effects attributable

1. **Record `site` (from `ConnectionState.pageUrl` — the real attached page, not
   `settings.tableUrl`), `arm`, `readApplied`, and the de-wobbled
   `strategyHash`.** ~2 d. Currency is *not* 0.5 d — SC/GC is not visible in the
   poker iframe; ship `site` now and treat currency as a separate investigation.
2. **De-wobble the fingerprint + add the two missing `OOP+n` keys.** 1.5 d.
   Nothing else is measurable until this lands.
3. **Release A — iso sizing alone**, behind `tuning.isoBase`/`isoPerLimper`
   selected by `arm`, with typed-amount skip telemetry. Nothing else in it.
4. **Release B — BB defend width, served by pack** (`vsr:BB:call`). Zero client
   code, instantly reversible, and separable from A because it moves the chart
   fingerprint and A does not.
5. Stake gate (main-process, default-on) — orthogonal, can ride with either.
6. Rake: only after site recording, and only as `evCall`/`evBet`/`evCheck`
   with rake added to `sim/table.ts` first.

## This week

**Build:** the recorder fields (`site`, `arm`, `readApplied`); the
`strategyHash` de-wobble; the `arm` variant switch. That is the whole week and
it is the only work that makes the rest of the plan knowable. If the pack deploy
has not actually happened, verify that first — it takes ten minutes and three
recommendations depend on the answer.

**Do not build:** the rake required-equity scaling as specified (near-no-op,
wrong layer, blocked on data the app does not record); the one-sided read clamp
(a fold-more change bolted onto a bot with three fold gates already); per-villain
reads (6–8 d for a payoff the profiling dossier prices at +0.2 to +3.8); the
"1-day" iso pack delivery (it does not exist — ship it as client code and accept
that cracked builds get it).
