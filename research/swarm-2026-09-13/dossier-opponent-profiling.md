# Dossier — Opponent profiling

Swarm 2026-09-13. Lens: building profiles on villains as they play, and using them.
Scratch: `op-villain-census.mjs/.json`, `op-label-profile.mjs`, `op-anteup-hh.mjs`,
`op-exploit.mjs`, `op-steal-ev.mjs` (this folder). Corpora: 52 exports'
`opponents` blocks (180,916 villain-hands, 4,530 villains, 11 users);
`ts-hh.json` (2,878 table-hands replayed from raw frames, 468 named villains,
17,789 villain-hands, 2,533 situation rows).

---

## 1. Inventory, end to end

**Collected** (`electron/system/opponents.ts`, counts not rates, persisted to
`opponents.json` on every hand boundary): hands, vpipHands, pfrHands,
foldedHands, sawFlopHands, postflopAggHands, maxBetBB, openRaiseHands,
threeBetHands, facedThreeBetHands/foldedToThreeBetHands,
cbetHands/cbetChanceHands, facedCbetHands/foldedToCbetHands,
flop/turn/riverAggHands, reachedRiverHands, `posHands`/`posOpenRaise` maps,
showdowns, and `shown[]` (last 20 hole-card + board reveals). All inferred from
~1 Hz snapshots; hands where hero is not dealt in are invisible.

**Labels** (`viewOf`, opponents.ts:640): a pure VPIP/PFR decision tree at ≥15
hands — rock / solid / tight aggressive / loose passive / loose aggressive /
calling station / maniac. Confidence is `hands`-only: thin 5, usable 15, solid 50.

**How a read changes a decision** — one path only. `observedOf()`
(autopilot.ts:2794, engine.ts:575) builds `{hands, vpip, pfr}` for the **focus
villain only**, gated on `settings.useOpponentReads`; that lands in
`spot.villainObserved` and is consumed exclusively by `estimateVillainRange`
(charts.ts:613): the villain's chart range is replaced by a `topFraction` slice
whose *width* is blended toward the measured frequency (PFR if they raised,
VPIP−PFR if they called, VPIP otherwise), weighted by `readWeight` — 0 below 20
hands, linear to 1 at 60 (charts.ts:498). That range then feeds the equity solve
at decision.ts:570 (preflop, informational + the size veto), 816 and 842
(postflop, and the board-aware betting-range narrowing).

**Nodes reads do NOT touch** [measured, by grep]: RFI/open charts, `vsRaiseCharts`
defence, `shoveRange`/jam nodes, bet sizing, bluff frequency, the iso-raise
branch. A read moves hero *only* through villain equity. Two faults:

- **`threeBet` is never populated.** `ObservedVillain.threeBet` exists and
  charts.ts:640 has a branch using it to price a 3-bettor at their 3-bet
  frequency rather than PFR — with a comment saying it was wired early "so
  flipping them on later does not flip this bug on with them". Both `observedOf`
  implementations return only `{hands, vpip, pfr}`. Turning reads on today runs
  the PFR blend on 3-bets, which is exactly the bug that comment was preventing.
  [measured — 2-line fix]
- **The focus villain's read is applied to every villain**: decision.ts fills
  `villainRanges` with one range N times. Multiway, one loose player widens the
  model of everyone.

**Record-only rule** (`opponent-stats-record-only`): adaptation mid-run
confounds the dataset. **R-1's default flip DID happen** — `types.ts:985` is
`false`, and `settings-store.ts:346` adds a one-time coercion of stored `true`
values behind a marker file. **R-1's belt-and-braces did NOT** — reads are still
unexempted at aggression-facing and jam nodes when the flag is on.

**Hands per villain** [measured, 5,966 (user,villain) pairs]:
p50 **12**, p75 29, p90 65, p99 313, max 1,311.

| threshold | pairs | % of pairs | share of villain-hands |
|---|---|---|---|
| ≥20 | 2,149 | 36% | 84% |
| ≥40 | 1,073 | 18% | **67%** |
| ≥100 | 340 | 5.7% | 43% |
| ≥300 | 65 | 1.1% | 18% |

Those are end-of-corpus totals. **At decision time** the ramp is much thinner:
replaying `ts-hh` in time order, only **64%** of villain-hands had ≥20 prior
hands (any read at all), 38% had ≥60 (full weight), mean `readWeight` **0.48**.

---

## 2. Recurrence: is a shared store worth building?

[measured, `op-villain-census.json`]

- 4,530 distinct villains. **1,038 (23%) are seen by ≥2 users**, and they carry
  **62.8% of all villain-hands**. Max overlap is 5 users (12 villains); none at 6+.
- Encounter-weighted, a villain hero sits with has **174 hands of self-history
  and 322 hands of fleet-pooled history — a 1.86× multiplier**.
- Cold-start lift, per user, share of their villain-hands vs a villain someone
  *else* already holds ≥40 hands on: self≥40 → self-or-others≥40 goes
  eranfuh 66→71, harrytides 72→75, Caba73 76→82, nonamesign2 79→81,
  Alnsolis 73→80, AnteUp 58→64, **xanntu 25→41, tnofasho 0→27**.
- Churn: only **19%** of villain-hands are against a villain whose first and
  last sighting span 14+ days; **29% are same-day-only**.
- **78% of villain-hands are against someone already seen 20+ times in the same
  session** [measured, ts-hh].

**Verdict:** this confirms and extends `measured-pool-profile` on 2.7× the data.
A shared store is a **cold-start fix worth +2 to +7 points of coverage for an
established user and +16 to +27 for a new one** — not a steady-state edge.
Within-session self-observation already supplies the sample the ramp needs on
most hands. Build it only after the read itself is proven to be worth having,
and build it for new users.

---

## 3. What is actually exploitable — with numbers

### 3a. Labels do not predict postflop behaviour [measured, refutes the premise]

Pooled over all exports, 1,073 villains with ≥40 hands / 121,337 villain-hands
(`op-label-profile.mjs`):

| label | players | vHands | VPIP | PFR | fold-to-cbet | fold-to-3bet | showdown ≤1 pair |
|---|---|---|---|---|---|---|---|
| rock | 261 | 37,815 | 11% | 6% | 55% | 28% | 43% |
| tight aggressive | 199 | 30,294 | 20% | 14% | 54% | 30% | 43% |
| solid | 197 | 19,734 | 22% | 7% | 55% | 18% | 43% |
| loose aggressive | 122 | 11,254 | 34% | 23% | 55% | 27% | 42% |
| loose passive | 148 | 12,222 | 35% | 11% | 51% | 18% | 42% |
| maniac | 71 | 5,029 | 54% | 32% | 42% | 20% | 44% |
| calling station | 75 | 4,989 | 57% | 18% | 47% | 21% | 42% |

Fold-to-c-bet spans 42–55% across the whole label axis; the showdown-strength
distribution is **identical to within 2 points for every label**. Split-half
reliability on 109 villains with ≥40 hands: **VPIP r=0.875 (Spearman-Brown
0.933), PFR r=0.665 (0.799)** — VPIP/PFR are genuinely stable, true
between-villain sd **20.3 points at n=40, 88% signal**. But fold-to-c-bet at a
realistic denominator (mean 14 observations) has **true between-villain sd ≈ 0,
signal share −4%** — it is binomial noise. Fold-to-steal retains 48% signal.
**Profile VPIP/PFR and positional steal defence. Everything postflop is noise at
the denominators this app can reach.**

### 3b. The one real profiling exploit: blind defence [measured, n=437]

| blinds' label | n | fold to a CO/BTN/SB steal |
|---|---|---|
| tight | 215 | **85% ±5** |
| station | 148 | **51% ±8** |
| aggro | 34 | 62% ±16 |

A 34-point gap on a stat the label predicts. EV of one marginal added open
(2.5bb into 1.5bb, −0.5bb realised when called): **+0.94 bb** vs two tights,
+0.42 at the pool mean, **+0.02** vs two stations. But the spot is rare:
CO/BTN/SB folded-to-hero is **166 of 2,828 hero hands (5.9%)**, of which 48
(1.7%) have both blinds tight-labelled. Widening 10 percentage points of range
in the tight subset buys **+0.16 bb/100**; widening across all steal spots with
label-correct sizing, **+0.2 to +0.6 bb/100** [inference from measured rates].

### 3c. Size beats identity everywhere else [measured]

| node | <0.4 pot | 0.4–0.7 | 0.7–1.05 | label spread |
|---|---|---|---|---|
| fold to flop c-bet (n=549) | 51% | 65% | 78% | station 62 / tight 66 |
| fold to river bet (n=661) | 43% | 47% | 73% | station 47 / tight 59 |
| fold to iso-raise (n=886) | 19% (≤3.5bb) | 43% (3.5–5.5) | 69% (>5.5) | station 47 / tight 53 |

The bet-size gradient is 20–50 points; the label gradient is 4–12 and mostly
inside its CI. **The iso-raise line is the largest single number in this dossier:
limpers fold 19% to ≤3.5bb and 69% to >5.5bb**, on 886 observations. That is a
pool-wide sizing fix, not a profiling one — hand it to the sizing agent.
Caveat: river "raise" rates of 24–44% are inflated by the known pot-push-reads-
as-raise artifact (`hand-history-recorder`); read the fold column only.

### 3d. The four asked-for EV estimates

(a) **Thin value / zero bluffs vs stations.** Hero as river bettor vs a station:
21 observations, 29% fold / 52% call / 19% raise. Directionally supports thin
value; **n is far too small for a bb/100** [measured, underpowered]. Pool-level,
`value-bet-tolerance` already shipped this (+1.5 bb/100 claimed, unverified).
Zero bluffs is already policy. Literature would put station-targeted thin value
at +2–4 bb/100; sweeps pools are looser, so plausibly higher — but the
label carries no extra information here (3a), so **the gain is pool-level, not
per-villain**.

(b) **Steal / fold-to-c-bet vs rocks.** Steal: **+0.2 to +0.6 bb/100** (3b).
Fold-to-c-bet exploitation: **no measurable per-villain signal** (3a) — the
c-bet lever is size, worth more and available without any profile.

(c) **Calling down / inducing vs maniacs.** 71 maniacs, 4,989 villain-hands, 4%
of the pool; river callers show ≤1 pair only 35% of the time overall and the
aggro bucket has n=4 showdowns. **The data cannot support a number.** Literature
range for maniac-specific calldown is +3–8 bb/100 *against a table with one*,
i.e. ~4% of hands here → +0.1–0.3 bb/100 fleet-wide. Note
`check-call-calldown-is-the-real-leak` says hero's calldown is already the
biggest loser; loosening it on a read is the most dangerous change on this list.

(d) **Iso-raising limpers.** 192 of 476 AnteUp hands (40%) are limped pots;
across `ts-hh`, 886 limper-responses. Sizing dominates (3c). Per-villain: the
limper's label moves the fold rate 6 points. **Worth +2–5 bb/100 as a sizing
change, ~0 as a profiling change** [inference].

---

## 4. Profile system design

**Schema** (counts, never rates; one row per villain per site per stake band):

```
key: hmac(site + '|' + stakeBand + '|' + name)      // server-side HMAC at ingest
n:   { hands, vpip, pfr, sawFlop,
       pos: { BTN:{n,open}, CO:{n,open}, ... },      // steal denominators
       stealFaced: { SB:{n,fold}, BB:{n,fold} },     // the stat with signal
       faced3b, fold3b, cbetChance, cbet,
       facedCbet: [{n,fold} x 3 size buckets],
       riverFaced: [{n,fold,call} x 3 size buckets],
       showdowns }
shown:  [{at, cards, board}]  cap 20
meta:   { firstSeen, lastSeen, sessions, schemaVersion, srcSelf, srcPooled }
```

Reliability is **per-stat**, from its own denominator, not from `hands` —
today's single `confidence` field is what makes fold-to-c-bet look usable at 14
observations. Stake band matters: `micro-stake-gradient` shows 0.01/0.02 is a
different game; a profile pooled across stakes mixes populations.

**Client → server.** Client keeps `opponents.json` as today. At session end (and
every 200 hands) POST a **delta** of counters to a new
`/api/scout/opponents/sync`, token-authed exactly like `/api/scout/strategy`
(`verifyToken` → active licence → activated hwid; remember `strategy-pack-lives-
on-server` — the CSRF exemption must be added for the new route too). Server
merges counters into `scout_opponents`. On sitting down, POST the roster (≤10
names) to `/api/scout/opponents/lookup`; the server returns **pooled minus this
licence's own contribution** so a user never double-counts their own hands.

**Privacy / abuse / leak.** A leaked shared DB is a HUD for everyone, so treat it
like the pack: (i) never return bulk — lookup is roster-scoped, ≤10 names,
rate-limited per licence, and the request volume is logged and alertable;
(ii) **watermark the returned counters** the way `pokerStrategyPack` watermarks
frequencies — perturb each counter's low digit by a hash of `kid`, so any dump
identifies its source; (iii) store only `HMAC(secret, site|stake|name)`, so a
DB dump without the app secret is not a name list (honest caveat: the handle
space is small enough to brute-force if the secret leaks too); (iv) exclude
our own users' hero names from the store; (v) publish nothing in the client UI
that a user could screenshot as a HUD for hand-selling.

**Sim refresh.** `shared/sim/population*.ts` (855 profiles) should be refitted
from the store's joint VPIP/PFR distribution **weighted by hands-met, not by
villain count** — the census shows the encounter-weighted pool is materially
different from the villain-weighted one. Add fold-to-steal-by-blind and
fold-to-bet-by-size-bucket as fitted villain parameters; those are the two
postflop dimensions with a real denominator.

**How decisions consume it — one-sided, ramped, capped.**

1. **The clamp (do this first, it is the safety property):** a read may only
   **tighten** a villain's range relative to the chart, never widen it, whenever
   villain is the aggressor or the street action is aggression-facing. Widening
   is the exact mechanism `opponent-stats-record-only`, `villain-range-ignores-
   raise-size` and `check-call-calldown-is-the-real-leak` all warn about — it
   inflates hero equity against value-heavy aggression and buys stack-offs.
2. **Allowed nodes** (hero-aggression only, where a read cannot inflate hero
   equity): open/steal width from CO/BTN/SB keyed on the blinds' fold-to-steal;
   iso-raise sizing vs limpers; river value-bet thinness keyed on the caller's
   river-call rate — **widening value only, never adding bluffs**.
3. **Forbidden:** any widening of hero's continue/call range, jam nodes,
   3-bet bluff frequency (the pool folds 22–27%, `measured-pool-profile`).
4. **Ramp and cap:** keep `readWeight`, but per-stat, and cap the blend's
   displacement at ±15 points of range width so no single read can halve or
   double a chart.

---

## 5. Validation without confounding

**Sample sizes at sd 11 bb/hand** [measured, `per-hand-sd-is-11-not-39`]:
a two-arm field A/B at 80% power / α=0.05 needs **760,000 hands per arm** to
resolve +5 bb/100 and **190,000 per arm** for +10. At ~5,000 hands per fleet
round that is 38–152 rounds. **Field winrate A/B on these effect sizes is not
achievable.** The reads-on/reads-off comparison that already exists in the data
proves it: 1.8.0 reads-off 202 hands at −104.9 ±145, reads-on 238 hands at
−83.3 ±114 — indistinguishable from anything [measured].

**So measure at the spot, not the hand.** The steal change touches 5.9 spots per
100 hands with a ~0.9 bb per-spot swing and per-spot sd ≈ 4 bb: detecting
0.5 bb/spot needs ~1,000 spots per arm ≈ **17,000 hands per arm — three fleet
rounds**. Log `readApplied`, `readStat`, `readWeight`, `spotClass` and the
counterfactual EV on every decision so the spot-level estimator exists.

**Design.** (i) Cohort on `strategyHash` — `useOpponentReads` is already in it
(`hand-history-recorder`), so add the read-policy version too and assign users
deterministically by hash of licence id, half reads-on/half reads-off, for a
whole round. (ii) Keep a clean baseline arm always. (iii) **Paired simulation
first**: `shared/sim` duplicate deals (`in-house-simulator`) remove most of the
variance — run reads-on vs reads-off over the same ~25,000 duplicated deals
against refreshed fitted villains and gate the field test on the sim showing the
sign. Never bank the sim's absolute number.

**Tripwire** (from `swarm-2026-08-17-ranked-plan`): hero shows down **10.2%** of
hands [measured, ts-hh], and the p90 villain has 65 shared hands — so the
best-tracked villain has seen ~7 hero showdowns, and at 300 shared hands, ~31.
Nobody can profile hero yet. Ship the ~50-line watcher anyway: for villains with
≥100 shared hands, compare their fold-to-hero-c-bet and 3-bet-vs-hero against
their same stats vs the rest of the table; alert at ≥500 shared hands on a 2σ
divergence. Until it fires, randomization has no customer and the block-list is
the answer.

---

## 6. Build plan, effort, honest upside

| stage | files | days | bb/100 |
|---|---|---|---|
| **S0. Fix `observedOf` to pass `threeBet`; apply the read per-villain not per-focus** — `autopilot.ts:2794`, `engine.ts:575`, `decision.ts:570/816/842` | 2 | 0 alone; **prevents a −5 to −15 regression** the day reads are switched on |
| **S1. One-sided clamp** (reads may only tighten vs aggression) + per-stat reliability — `charts.ts:613-690`, `opponents.ts:633` | 2 | 0 to +3 (it removes a loss mode, it does not add a gain) |
| **S2. Spot-level instrumentation** (`readApplied`, `spotClass`, counterfactual EV) — `autopilot.ts`, `shared/types.ts`, `scripts/fleet-round/lib.mjs` | 3 | 0 — the prerequisite for measuring S3 |
| **S3. Steal/iso nodes consume the read** (blinds' fold-to-steal; limper labels) — `decision.ts` preflop branch, `charts.ts` | 4 | **+0.2 to +0.8** |
| **S4. Sim population refresh + paired reads-on/off run** — `shared/sim/population*.ts`, `scripts/sim.mjs` | 4 | 0 — gates S3/S5 |
| **S5. Shared store** (sync + lookup routes, HMAC, watermark, rate-limit) — hornbotv2 `src/app/api/scout/opponents/*`, `src/lib/scout-opponents.ts`, prisma migration; client `opponents.ts` + a sync task | 8 | **+0 for established users; +1 to +3 for a user's first ~2,000 hands** |
| **S6. Adaptation tripwire** — one script in `scripts/` | 1 | 0 (insurance) |

Total **24 engineer-days** for a realistic **+0.2 to +3.8 bb/100**, most of it
front-loaded on new users. Compare: the iso-sizing gradient in §3c (19%→69% fold
across 886 observations) is a constants change worth plausibly **+2 to +5
bb/100** and needs no profile at all.

---

## Top 3 recommendations

1. **Do not build the shared profile store yet, and do not flip
   `useOpponentReads` on.** Recurrence is real (62.8% of villain-hands are
   multi-user, 1.86× pooled multiplier) but the payoff is a cold-start fix worth
   +2 to +7 coverage points for existing users, and labels have been shown here
   not to predict the postflop stats you would exploit. Reserve S5 for an
   onboarding feature after S3 proves the read is worth consuming.
2. **Ship S0 + S1 now anyway** (4 days). `threeBet` is silently unpopulated, so
   the flag's own author-documented protection is inert; and the one-sided clamp
   turns reads from a stack-off risk into a bounded one. These are the cheapest
   changes in this dossier and they are pure downside removal.
3. **Take the money that is not in the profile.** The bet-size gradients — iso
   19%→69%, flop c-bet 51%→78%, river 43%→73% — are 3–8× larger than any label
   effect and apply to every hand, not to 1.7% of them. Hand §3c to the sizing
   agent as measured evidence.

## What would falsify this

- **Denominators.** If the 1.8.0 everybody-hand-history reaches 20,000+ hands per
  user, per-villain fold-to-c-bet could cross from 0% signal to usable; re-run
  `op-exploit.mjs`'s variance decomposition and if true sd exceeds ~8 points at a
  40-observation denominator, §3a is refuted and per-villain postflop reads earn
  their keep.
- **Steal frequency.** My 5.9%-of-hands steal-spot rate comes from 2,828 hero
  hands at mostly full tables. If table selection moves the fleet to 6-max, that
  doubles and §3b's upside roughly doubles with it.
- **The clamp.** If a paired sim (S4) shows reads-on beating reads-off by more
  than +5 bb/100 *without* the one-sided clamp, my claim that widening is the
  dangerous direction is wrong and S1 is costing money.
- **Churn.** 29% of villain-hands are same-day-only and only 19% span 14+ days.
  If a later census shows the 14+ day share above ~40%, the shared store's decay
  argument weakens and S5 moves up the list.
- **Adaptation.** If the S6 tripwire ever fires, every "the pool does not adapt"
  conclusion in this dossier and in `swarm-2026-08-17` expires.
