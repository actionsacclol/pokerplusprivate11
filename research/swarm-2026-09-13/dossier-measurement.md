# Dossier — measurement

Swarm 2026-09-13. Lens: how we will know whether any lever worked, and what the
recorder must capture to make that possible.

Scripts: `measure-probe.mjs` (integrity + coverage probe over the AnteUp 1.8.0
export), `power.mjs` (sd, subsets, volume, power tables). Both in this folder.

## 0. The three numbers everything else hangs off

| | value | source |
|---|---|---|
| per-hand sd, **modern builds** (1.6.0/1.7.0/1.8.0, corrupt sessions out) | **8.51 bb** | [measured] `power.mjs`, n=14,481 |
| per-hand sd, whole corpus incl. 1.4.1 and unknown builds | 14.11 bb | [measured] n=27,146 |
| fleet volume | median **1,103 hands / active fleet-day**; 271 / user-day; ~5k / round, rounds ~10 days | [measured] `power.mjs` |

**The project's working sd of 11 is itself too high for current builds.** 1.7.0
is 8.01, 1.6.0 9.07, 1.8.0 9.30. The 14.11 pooled figure is carried almost
entirely by one user (CrapsCruz713, sd 44.7 — the 1.4.1 stack-read corruption)
and by the 0.01/0.02 hands from unversioned sessions (sd 18.55). This confirms
[[per-hand-sd-is-11-not-39]]'s direction and tightens it again: **use 8.5, and
recompute it per round rather than carrying a constant.** At sd 8.5 a ±25
bb/100 verdict is **4,440 hands**, not 7,400 — one round.

Variance is still concentrated but far less than in 2026-08: the top 10 hands
carry 12.3% of variance (it was 44% in the 08-15 corpus), the top 100 carry 42%.
Winsorising at 1% drops sd to 5.3–6.1 on modern builds — worth reporting
alongside, never instead.

## 1. Power, per lever

Two-arm, 80% power, α=.05 two-sided, sd 8.5. "Fleet-days" at 1,100 hands/day;
"rounds" at ~5,000 hands.

| Δ to detect (bb/100) | total hands (both arms) | fleet-days | rounds |
|---|---|---|---|
| 10 | 227,300 | 207 | 45 |
| 15 | 101,000 | 92 | 20 |
| 20 | 56,800 | 52 | 11 |
| 25 | 36,400 | 33 | 7 |
| 30 | 25,300 | 23 | 5 |
| 40 | 14,200 | 13 | 3 |
| 50 | 9,100 | 8 | 2 |

**Nothing under ~30 bb/100 is field-decidable this quarter.** That is the single
most important planning fact in this dossier.

| lever | plausible Δ (bb/100) | field hands | calendar | verdict |
|---|---|---|---|---|
| **Table/seat selection** | +20 to +40 [inference] | 25k–57k | 5–11 rounds | Not field-decidable as a live A/B. **Score retroactively instead** (§1a). |
| **Opponent profiling in decisions** | **≈0 as currently wired** [measured] | — | — | The treatment barely exists (§1b). Fix first, then measure. |
| **Calldown fix** (check-call leak) | +10 to +30 [inference, from [[check-call-calldown-is-the-real-leak]]: 2.8% of hands, 60% of loss] | 25k–227k | 5–45 rounds | Sim/replay pre-screen **mandatory**; field can only confirm the top of the range. |
| **Exploit presets** (bluff dial, style) | ±10 [simulated — sim resolved neither balanced-vs-aggressive (+9.5±22) nor bluff-off-vs-5 (+2.5±13)] | 227k | 45 rounds | Never field-decidable. Ship on sim + replay evidence only, and only if the sim resolves it. |
| **Moving users up in stakes** | +40 to +60 [measured, confounded] — 0.01/0.02 −54.3 vs 0.1/0.2 +5.3 over 14k hands | 9k–14k | 2–3 rounds | Decidable, but cannot be randomised. Analyse **within-user, blocked on user×date** (§2). |
| **Tournaments** | unknown | ~2,600 SNGs/arm for a 10-pt ROI edge (sd~1.3 buy-ins); ~6,300 MTTs | > 1 year | **Unmeasurable by this fleet.** Do not ship as a measured lever. |

### 1a. Tables genuinely differ — by about 24 bb/100 of sd

[measured] Over 33 (user × stake × table) cells with ≥150 hands (9,066 hands,
modern builds), the sd of per-table bb/100 is 59.3 where pure sampling predicts
54.3 → a **real between-table sd of ~24 bb/100**. Tables differ. The ceiling on a
perfect table score is therefore a top-vs-bottom tercile gap of ~40 bb/100; a
score with r≈0.7 buys ~28.

The auto-table-change dossier's falsification test ("terciles separate by ~20
bb/100 with a CI clear of zero") needs **57,000 scored hands** — 11 rounds. But
it can be run **today, retroactively**, on the 14,481 modern-build hands, where a
tercile difference has CI95 ≈ ±34. So: score the existing corpus first; ship
stage i only if the retro separation is ≥ 30 bb/100. Zero field time, ~1 d of
analysis. This is the cheapest decision in the swarm.

### 1b. The opponent-reads lever is a null treatment, and the recorder hides it

[measured, AnteUp 1.8.0 export] On the six `useOpponentReads: true` sessions, a
read demonstrably changed the villain range on **7 of 331 decisions (2.1%)** —
and on **0 of 252 preflop decisions**, despite 135/135 decisions in one session
having a villain with ≥40 recorded hands.

Two mechanisms, both in `shared/poker/charts.ts`:
- The read blends only into the **focus** villain's range (`autopilot.ts:2905`,
  `engine.ts:635`), and only when `observed.hands ≥ 20` **and** the matching
  frequency is non-zero — this pool's "rocks" have pfr 0, so `measured` stays
  null and nothing happens.
- Preflop the recorded `decision.villainRange` is the **chart** label ("UTG
  open", "3-bet in position"), not the read-blended range, so even when a read
  does apply preflop it leaves no trace in the record.

Consequence: cohorting on `useOpponentReads` compares a bot against itself.
`strategyHash` faithfully splits the sessions, and the split means nothing.

### 1c. The simulator as pre-screen

[simulated] `research/simulator.md` reports paired error ±22 bb/100 at 1,500
duplicate deals vs ±62 unpaired → paired sd ≈ **4.35 bb/deal**, a 8× variance
reduction. At ~6 ms/hand:

| Δ | paired deals for 80% power | CPU |
|---|---|---|
| 20 | 3,700 | ~40 s |
| 10 | 14,900 | ~3 min |
| 5 | 59,400 | ~12 min |

**It can decide**: whether a strategy change moves EV against the *fitted* pool
at all, and its sign, down to ~3 bb/100 — for any change expressible inside
`shared/poker`. **It cannot decide**: anything about the real client (table
choice, leaving, joining, presets, limits, misreads, disconnects), anything
where the pool adapts, rake and stake effects, or any absolute winrate.

`scripts/replay-sessions.mjs` is the second pre-screen and answers a different
question: how many *recorded* decisions the change flips. A change that flips
<0.5% of decisions cannot produce a field-detectable effect and must not consume
a cohort. (Precedent: the value-bet tolerance flipped 16/4,067 —
[[value-bet-tolerance]] — and was correctly shipped on sim evidence, not field.)

## 2. Cohort design

**Cohort key** (all from `session-start`, never the export header):

`appVersion · strategyHash · strategyPack · site · stake-band · tableScoreBand · arm`

- `strategyHash` — [measured, **refutes the memory note and
  `scripts/fleet-round/README.md`**] style tuning **is** hashed now. `autopilot.ts:759`
  hashes `appVersion + chartFingerprint() + bluff + tuning + reads`, and the
  AnteUp export shows three hashes separating exactly (tuning, reads) pairs.
  **Delete the "Style tuning is not in `strategyHash`; cohort on `tuning` too"
  line from the fleet-round README** — it is now false and will cause
  over-splitting.
- `strategyPack` — not hashed by version *string*, but its charts are, through
  `chartFingerprint()`'s overlay. Correct. Keep the version on the row for
  provenance only.
- **`site` is not recorded at all.** stake.us (sweepstakes, GC/SC) and stake.com
  (real money) are different economies with different rake and different pools,
  and nothing in an export says which one produced a hand. **Blocking gap.**
- `stake-band` — bands `≤0.02 / 0.05–0.1 / 0.1–0.25 / ≥0.5`, not raw blinds:
  raw splits the fleet into unusable slivers and the gradient is monotone anyway.
- `arm` — **new**: a randomisation unit, seeded `hash(user + UTC date)`, drawn at
  session start and written to `session-start`. Without it every comparison is
  observational and confounded by the user choosing when to run what. The AnteUp
  export is the cautionary case: one user, one day, 3 hashes, 3 stakes, 2 styles,
  table sizes 2–9, limits edited mid-run — **uncohortable**
  ([[anteup7899-2026-09-13-verdict]]).

**Analysis**: per-hand results, blocked on user × UTC-date; report the pooled
difference and the within-user difference side by side. Never compare a new
round's arm to an old round's baseline — 1.6.0 (+27.3) vs 1.7.0 (−12.1) had
identical hand classes and differed only in stakes/depth
([[fleet-2026-09-01-first-1.7.0-round]]).

**Sequential test.** Use an **mSPRT** on the two-arm per-hand mean difference
with mixing sd τ = 0.20 bb/hand (a 20 bb/100 prior on lever size). Reject H₀
the first time the likelihood ratio crosses 1/α = 20; look after every round,
as often as you like, with no penalty.

Λ_n = √(V/(V+τ²)) · exp( τ²Δ̂² / (2V(V+τ²)) ),  V = 2s²/n per arm

| n/arm | total hands | mSPRT boundary (bb/100) | fixed-n 95% CI (bb/100) |
|---|---|---|---|
| 2,500 | 5,000 | 96.1 | ±47.2 |
| 5,000 | 10,000 | 58.5 | ±33.4 |
| 10,000 | 20,000 | 38.0 | ±23.6 |
| 20,000 | 40,000 | 25.9 | ±16.7 |
| 40,000 | 80,000 | 18.3 | ±11.8 |

The always-valid boundary costs ~1.5× the fixed-n interval — cheap, and it is the
only honest way to look after each round. Twenty engineer-minutes as one function
in `scripts/fleet-round/lib.mjs`.

## 3. Recorder gaps

All effort ≤ 0.5 d each unless noted; total ≈ **2.5 engineer-days**.

| # | field / event | where | why one line |
|---|---|---|---|
| 1 | `site` + `currency` on `session-start` | `autopilot.ts` ~line 720 (`recorder.start` meta) | stake.us and stake.com are different economies and nothing in any export distinguishes them. **Do this first.** |
| 2 | `arm` on `session-start` | same | without a randomisation unit every lever comparison stays observational. |
| 3 | `readApplied: {weight, hands, measured, what} \| null` on `decision` | `charts.ts:636–681` must return it; surfaced at `autopilot.ts:1687` | §1b — the treatment is 2.1% and invisible; nothing downstream can tell an applied read from a switch that is merely on. |
| 4 | preflop `villainRange` should carry the blended label when a read applied | `decision.ts:575` | today it records the chart label, so a preflop read leaves no trace at all. |
| 5 | `tableScore` + `confidence` + `villainLabels` + `limpCount` + `avgStackBB` on `hand-start` | `shared/handHistory.ts:64` (`HHRosterSeat`/`hand-start`) | the per-hand table features the selection lever is scored on; retro-derivable today but 10× cheaper recorded. |
| 6 | `table-leave {reason, score, confidence, handsAtTable, minutesAtTable, netBB}` / `table-join {tableId, stake, currency, buyInBB, viaAutoSeat}` | new `RecordKind`s in `recorder.ts:40`; emitted in `autopilot.ts` | the auto-table-change dossier's stage-i instrument; without them a leave is indistinguishable from a crash. |
| 7 | `skip` rows for the new fallbacks (`why: 'size not dialable'`, `'no unit'`) | shipped 2026-09-13, **unverified in field** | the AnteUp export's only skip reason is `inside the edge floor` ×17; the fallback skips are how the KK-fold class becomes countable. |
| 8 | `limits` event on settled mid-run change | shipped 2026-09-13, **unverified** | `session-start.limits` is not what was enforced ([[autopilot-limits-are-live-bound]]); an unexplained halt is otherwise unattributable. |
| 9 | `rakeNullReason` on `hand-end` | `handHistory.ts:538` | 33% of hands have `rakeBB: null`; the probe had to reconstruct why (51 `closedBy: next-hand`, 6 `flush`, ~98 "table gained Nbb" = a seat topped up between deal and award). One enum field replaces a 40-line diagnosis. |
| 10 | tournament fields | — | none exist and none should be added until §1 says tournaments are measurable. |

Rake, meanwhile, **is** measurable where it lands: Σrake/Σpot = 6.1% at
0.01/0.02, 5.2% at 0.05/0.1, 4.6% at 0.1/0.2 [measured, n=320]. That gradient is
itself part of the stakes case.

## 4. Integrity — which traps still bite in 1.8.0

Tested on the AnteUp export (`measure-probe.mjs`, section C):

| trap | status on 1.8.0 | evidence |
|---|---|---|
| Blind attribution by position | **Partly fixed, still wrong.** Fold-only BB mean −0.667 (should be −1.00): 8 of 24 book 0. BTN books −0.5 on 26 hands and −7.5 on one. Per-position stats remain a mixture. | C1 |
| Phantom wins | **Gone** — 0 hands with result ≥20 and committed ≤1. | C3 |
| All-in `committed = 0` | **Fixed** on 4 of 5 all-ins; 1 still books committed 8.0 against a −99 result. | C4 |
| Rebuys | Detector fires, but filed a play-money 100→5,000 jump as a +4,900bb top-up. | C5 |
| Bust halts | 3 of 10 sessions halted on "no chips readable" / "no seat named"; all three explained by the pot. | C6 |
| Stack-read zero | 2 of 331 fold-only hands corrupt (0.6%). | C2 |
| Failed blind read | **Still bites** — 5 hands at stackBB ≈ 4,900. Fix shipped today, unverified. | C7 |
| Accounting drift | **Clean** — 0 sessions with \|Σresult − netBB\| > 2. | C8 |
| `decision.villains` over-count | **Still bites** — 35% of plain preflop decisions and **53% of 3-bet+** decisions over-count. | E |

**Checks to add to `scripts/fleet-round/integrity.mjs`** (~1 d), each a one-line
PASS/FAIL so a round validates in minutes:

1. Fold-only mean by position vs (−1.00, −0.50, 0.00) ± 0.05 → blind attribution.
2. `decision.villains` vs the `act`-stream live count, split plain / facing-raise
   / 3-bet+ → catches [[folded-blinds-count-as-live-villains]] regressions.
3. Any `hand.stackBB` > 400, any stake outside 0.01/0.02–0.5/1, any rebuy > 200bb
   → failed blind read; quarantine the **session**, not the hand.
4. All-in hands where `heroCommittedBB` < 0.5 × |result| → committed regression.
5. `rakeBB` null rate by reason; alarm above 40%.
6. `limits` events vs `session-start.limits`; any stop whose message cites a
   limit not in either → an unsettled mid-run edit.
7. `skip` counts by `why`; alarm on any `size not dialable`.
8. Sessions with hands and no `session-end`, or `endedAt: null` → suspect
   ([[session-2026-08-16-is-corrupt]]).

**Historical "−EV at commitment" labels.** Every preflop stack-off the
fleet-round scripts labelled −EV was priced against phantom villains (the folded
blinds), so `equity`/`ev` on 3-bet+ preflop decisions is wrong on **every build
before 2026-09-13**. Do not repair them and do not compare them across the fix.
Handling: `stackoffs.mjs` should emit `evLabel: 'unpriceable'` for any preflop
decision with `facingThreeBet` on a pre-fix `appVersion`, count those hands
separately, and compare **outcomes** (bb won/lost, showdown rate) across builds
rather than the engine's own EV. The fix date is a hard break in the series — put
it in `compare-rounds.mjs` as a named boundary the way the pot-double-count date
already is.

## 5. Round protocol (one page)

**The user sends**: the single-file export (Settings → Export), plus — new — the
`frames.jsonl` folder for at least one session per week. No screenshots, no
"it felt bad". If the user changed style, stake, reads or limits mid-day, they
say so; otherwise we assume they did, because they do.

**The analyst runs, in order**:
1. `integrity.mjs` — **gate**. Any FAIL → quarantine those sessions and re-run
   before anything else. Nothing downstream is read until this is green.
2. `inventory.mjs` — cohort census: user × build × hash × pack × site × stake-band
   × arm. Any cohort under 1,000 hands is reported and **not** interpreted.
3. `stakes-and-bets.mjs`, `classes.mjs`, `stackoffs.mjs` — the standing cuts.
4. `compare-rounds.mjs` with the mSPRT boundary — the only place a verdict is
   pronounced.
5. Sim/replay for anything the round suggests, before it becomes a proposal.

**Go/no-go to promote a lever from cohort to default** — all four, no exceptions:
1. **Pre-screened**: replay flips ≥ 0.5% of recorded decisions **and** the paired
   sim resolves the sign at ≥ 14,900 deals.
2. **Field-crossed**: the mSPRT boundary crossed upward on a *randomised arm*
   (not an observational cut), pooled **and** within-user with the same sign.
3. **Integrity-clean**: the cohort passes all 8 checks, and the verdict survives
   dropping the 10 largest-|result| hands.
4. **Replicated**: the same sign in ≥ 2 users and ≥ 2 rounds.

Fail any one → the lever stays in cohort. A lever that has sat in cohort for 6
rounds without crossing is retired, not extended.

## Top 3 recommendations

1. **Record `site`, `arm` and `readApplied`, and fix the preflop range label
   (~1.5 d, `autopilot.ts` / `recorder.ts` / `charts.ts` / `decision.ts`).**
   Until there is a randomisation unit, every number this project produces is
   observational; until `site` is recorded, two different economies are pooled;
   and until `readApplied` exists, the opponent-reads lever is a cohort split
   with no treatment behind it.
2. **Score the existing 14,481 modern-build hands by table retroactively (1 d)
   before shipping any table-change code.** Tables really do differ by ~24 bb/100
   of sd, but proving a 20 bb/100 tercile gap prospectively takes 11 rounds,
   whereas the retro test runs today at ±34 resolution. If the retro gap is under
   30, the engineering days go to the calldown leak instead.
3. **Adopt sd 8.5 and the mSPRT boundary as the project's standard, and declare
   30 bb/100 the field-decidability floor.** Every lever smaller than that must
   be decided by paired sim plus replay, or not shipped. Delete the stale
   "tuning is not hashed" line from the fleet-round README, which now
   over-splits every cohort.

## What would falsify this

- Next round's measured per-hand sd on a single clean cohort comes back above 11
  → the 8.5 figure is an artefact of which sessions survived quarantine, and
  every hands-needed number here multiplies by (sd/8.5)².
- A 1.8.x export shows `readApplied` on more than ~20% of decisions → the 2.1%
  is specific to AnteUp's tables (rocks with pfr 0) and the reads lever is a real
  treatment worth a cohort after all.
- The retro table score separates terciles by more than 40 bb/100 → the
  between-table sd of 24 is an underestimate (it is confounded with user and
  stake) and the selection lever is bigger and cheaper than §1a says.
- Two randomised arms run concurrently within one user still differ by more than
  their pooled CI on a *null* change (A vs A) → the per-hand independence
  assumption behind every CI here is wrong, probably through session-level
  correlation, and everything needs a cluster-robust interval keyed on session.
- The paired simulator calls a change that the field later reverses at ≥2σ →
  the fitted pool no longer represents the live one, and the pre-screen gate in
  §5 is licensing bad ships rather than blocking them.
