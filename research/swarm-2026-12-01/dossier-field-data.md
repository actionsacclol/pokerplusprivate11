# Field data dossier — what the data says on 2026-12-01

Agent angle: field data since the 2026-09-18 round. Everything here was run on
staged copies; originals and `scripts/`, `shared/`, `electron/`, `src/`, `tests/`
were only read. Tags: **VERIFIED** = I ran it and the output is in a `field-out-*`
file beside this one; **INFERRED** = reasoning or a third party's count I could not re-measure.

## 1. Bottom line

1. **There is no 2.6.1+ fleet data on this machine.** VERIFIED. The newest fleet
   export is `krypt-poker-Alnsolis-2026-09-18T05-09-47.json` — the round already
   analysed. Nothing has arrived in 74 days. Zero hands on 2.6.1. On 2.7.0: one
   developer session, 22 hands. On 2.7.1: zero hands with a result.
2. So the three headline questions are **unanswerable**: whether the Aggressive
   default helped, whether "postflop +33 / deficit is preflop" still holds, and
   whether the 83% fold-to-3-bet persists on 2.6.1+.
3. Re-reading the **last** round with correct intervals changes what it said:
   - "Postflop +33 bb/100 on both builds" does **not** replicate. On 2.5.0, 112.5bb
     of that bucket's +125.2bb was auto top-up money booked as winnings. Corrected,
     2.5.0 postflop is +2.4 bb/100. Neither build's postflop bucket is resolved.
   - "Accounting is clean" was too strong: at least 8 hands / 328bb of top-ups sit
     inside `resultBB`. Corrected rates are −10.4 (1.8.0) and −30.0 (2.5.0) bb/100.
   - Every winrate in that round is **unresolved**, corrected or not.
4. Of the nine fixes marked field-unverified, **four are confirmed on data already
   on disk** (blind carry, folded-blinds-as-villains, over-covering price,
   board-pair label), **one is smoke-confirmed with two residual cases**
   (position lock), and **four remain untestable** (top-up booking, preset raise
   sizing, failed blind read — partly —, stop-loss live binding — partly).
5. Two new recorder issues surfaced on 2.7.0 (section 6).

## 2. Inventory — everything on the machine

Searched: `%APPDATA%\Krypt Poker+`, `Krypt Poker`, `Krypt Poker Lite`; all of
`Desktop`, `Downloads`, `Documents`, `OneDrive` recursively for `session.jsonl`,
`frames.jsonl`, `krypt-poker-*.json`, `runs.json`, `evidence*.json`; `E:\` to depth 5.
Reader: `field-inventory.mjs` → `field-inventory.out.txt`, `field-inventory.json`. VERIFIED.

Totals: 1,825 session rows across 36 sources (33 export files from 14 user
names, 3 raw-folder locations), **983 distinct session ids**.

| session-start appVersion | sessions | hands |
|---|---|---|
| (none — pre-1.5 builds) | 563 | 17,341 |
| 1.5.0 / 1.5.1 | 4 | 346 |
| 1.6.0 | 111 | 6,065 |
| 1.7.0 | 179 | 8,317 |
| 1.8.0 (includes first 1.9.0 builds, stale string) | 107 | 6,082 |
| 2.5.0 | 15 (+4 in the zip below = 19) | 1,844 (+250 = 2,094) |
| **2.6.1** | **0** | **0** |
| 2.7.0 | 2 | 22 |
| 2.7.1 | 2 | 0 |

### Sessions newer than 2026-09-18 — all four of them, all local, all hero `flippedpro`

| id | UTC start | appVersion | strategyHash | mode | site / currency / play | stake | hands | profile |
|---|---|---|---|---|---|---|---|---|
| 2026-09-30T18-24-53 | 10-01 01:24 | 2.7.0 | none | assistant, 2 MCP acts | — | — | 0 (5 decisions) | aggressive |
| 2026-09-30T18-29-08 | 10-01 01:29 | 2.7.0 | `d0e2287f2632fb76` | autopilot | stake.us / sc / playMoney false | 0.05/0.1, 9-max | **22**, +15.2bb | aggressive, reads on, bluff null |
| 2026-09-30T19-14-50 | 10-01 02:14 | 2.7.1 | none | assistant, 261 MCP acts (`claude-code-direct 1`) | — | — | 0 (262 decisions, ~124 hands seen) | aggressive |
| 2026-11-28T17-21-22 | 11-28 23:21 | 2.7.1 | none | assistant, vision ("Any Site") | — | — | 0 (1 decision) | aggressive |

Tuning on all four: `openShift −1, valueGate 0.55, betMargin 0, villainTightness 0.8,
isoBase 2.5`, every other knob 0 — the built-in Aggressive. Note `exploit: 0`.

The 2.7.0 autopilot session ran on the **first** 2.7.0 binary (18:24 install; two
binaries share that version per memory). It does contain the 09-28 source fixes:
`matchedPotBB` is on all 23 hand-ends and labels read "A high on a paired board".

### Text reports that describe newer field data which is NOT on this machine

- `Downloads\message (6).txt` — astra6ultra handoff, ~5k hands on **2.6.1**,
  24–27 Sep. Names five session folders: `2026-09-24T19-17-59`,
  `2026-09-26T00-03-54`, `2026-09-26T11-09-11`, `2026-09-26T12-59-16`,
  `2026-09-27T01-12-41`. Neither they nor `evidence-excerpts.json` are here. VERIFIED absent.
- `Downloads\message (10).txt` — external MCP bot, 45 sessions on **2.7.1**,
  9–30 Oct, 9-max Stake. Counts only; no hands, no results. Their own B9 says the
  Krypt session log held no hand events — consistent with my finding in 6.3.

`message (4), (5), (7), (8), (9).txt` and `m6dn669.txt` are unrelated to poker.
`hands.json` in AppData is the advisor's decision log (no results; 301 rows in Oct, 1 in Nov).

The four iyainaja44 raw folders from the 09-18 round are no longer on the Desktop;
they survive in `Downloads\2026-09-16T16-31-48.zip`.

## 3. Staging and scripts

`field-stage/post-0918/` — copies of the four sessions above.
`field-stage/round-0918/` — the Alnsolis 09-18 export plus the four iyainaja44
folders unzipped (snapshots excluded). 106 MB total.

`scripts/fleet-round/inventory.mjs` and `integrity.mjs` ran unmodified on both
stages (`field-out-post-*.txt`, `field-out-r0918-*.txt`). They read the 2.7.0
shapes without error. Limits found, not fixed:
- `integrity.mjs` and `stackoffs.mjs` hardcode the 4-knob default tuning, so the
  "default tuning" cohort is empty on every build since 2.5.0 and `stackoffs.mjs`
  prints nothing useful for them.
- Both cohort on one `ROUND_VERSION`; "1.8.0" silently pools real 1.8.0 with
  first 1.9.0 builds.
- Their CIs are per-hand only.

integrity on the 2.7.0 session: drift 0/1, 0 maxPot-impossible, 0 phantom wins,
0 rebuys, 11/11 non-blind preflop folds book 0. VERIFIED, n=22 hands.

My own readers (all `field-*.mjs`, all read-only): `field-ci.mjs` (intervals),
`field-analyse.mjs` (cohorts, fold-to-3-bet), `field-fixes.mjs` (fix regressions),
`field-poslock.mjs`, `field-topups.mjs`, `field-postbug*.mjs`, `field-phantom.mjs`.
`field-analyse.mjs` reproduces memory's 09-18 numbers exactly (2,094 / −23.9 ±31.2;
5,397 / −6.7 ±24.6; buckets +32/+34, −239/−52, −17/−13; 50 and 120 folded opens),
so differences below are corrections, not method drift.

## 4. Winrates — there is no new round, so this is the last round re-read

Cohort definition: all recorded autopilot hands in sessions whose `session-start`
reports that appVersion; `hand.resultBB` per hand; users Alnsolis + iyainaja44;
09-10..09-18; all `style: balanced` with custom knobs; **35 distinct strategyHashes
in 85 sessions**. Three intervals each; the verdict uses the widest.

### 4.1 As recorded (VERIFIED, `field-out-r0918-ci.txt`)

| cohort | hands | sessions | bb/100 | naive ±| session-clustered (t) ± | session bootstrap | verdict |
|---|---|---|---|---|---|---|---|
| 1.8.0 (+1.9.0) | 5,397 | 66 | −6.7 | 24.6 | 21.3 | [−28.1, +15.6] | unresolved |
| 2.5.0 | 2,094 | 19 | −23.9 | 31.2 | 24.4 | [−48.7, −1.2] | unresolved |
| pooled | 7,491 | 85 | −11.5 | 19.8 | 16.6 | [−28.0, +5.4] | unresolved |

### 4.2 With the airtight impossible wins removed (VERIFIED, `field-out-topups.txt`, `field-out-r0918-ci-corrected.txt`)

A hand whose last acted decision is FOLD cannot pay hero. Eight hands booked
+6.5 to +73bb anyway, and the stack afterwards sits on a round buy-in minus the
chips in (100, 100, 100, 100, 100, 100, 99, 97.5). These are auto top-ups landing
before the settle — the in-hand top-up bug, on pre-fix builds.

| build | impossible wins | bb | shift |
|---|---|---|---|
| 1.8.0 | 5 hands | +200.5 | −3.7 bb/100 |
| 2.5.0 | 3 hands | +127.5 | −6.1 bb/100 |

| cohort | hands | bb/100 | naive ± | clustered ± | bootstrap | verdict |
|---|---|---|---|---|---|---|
| 1.8.0 (+1.9.0) | 5,397 | −10.4 | 24.3 | 22.1 | [−32.9, +12.2] | unresolved |
| 2.5.0 | 2,094 | −30.0 | 30.2 | 25.6 | [−57.1, −6.3] | unresolved (naive spans zero by 0.2) |
| pooled | 7,491 | −15.9 | 19.5 | 17.3 | [−33.3, +1.3] | unresolved |

This is a **floor** on the contamination. A top-up that lands in a hand hero
contested is invisible to any test I could build on exports (the pre-2.7 builder
infers `winners` from stack rises, so a topped-up seat reads as a winner). 13
further top-ups were caught by the recorder as explicit `rebuy` events (597bb,
correctly outside results). So 8 of 21 observable top-ups leaked.

### 4.3 Three buckets (corrected data)

Rate inside the bucket, per 100 hands of that bucket:

| bucket | 1.8.0 | 2.5.0 | pooled | pooled interval | verdict |
|---|---|---|---|---|---|
| reached a postflop decision | +33.5 (1,037) | **+2.4** (391) | +25.0 (1,428) | [−59, +108] | unresolved |
| preflop only, chips in | −51.7 (336) | −239.0 (154) | −110.6 (490) | [−250, +37] | unresolved |
| preflop only, folded | −18.3 (4,024) | −17.4 (1,549) | −18.0 (5,573) | ±2.1 | resolved negative |

Uncorrected, 2.5.0 postflop read +32.0; two of the three 2.5.0 top-ups were in
that bucket.

**Does "postflop +33, deficit is all preflop" still hold?** It cannot be tested on
new data, and on the old data it was weaker than recorded:
- the two-build agreement was partly an accounting artifact (VERIFIED);
- no postflop interval excludes zero on either build (VERIFIED);
- the only resolved bucket is folded blinds, which is the cost of posting, not a leak;
- INFERRED: the partition is conditioned on the outcome. Hands that continue are
  the stronger ones, so "postflop positive, folded negative" is the shape any
  non-terrible strategy produces. It does not locate a leak.
- Resolving the postflop bucket to ±25 needs about 18,700 postflop hands
  (sd 17.4 bb/hand) ≈ 98,000 dealt. It is not a one-round question.

### 4.4 Fold to 3-bet (VERIFIED, `field-out-r0918-analyse.txt`)

| build | opens | re-raised | folded | rate | Wilson 95% |
|---|---|---|---|---|---|
| 1.8.0 | 788 (14.6% of hands) | 145 | 120 | 82.8% | [75.8, 88.0] |
| 2.5.0 | 304 (14.5%) | 60 | 50 | 83.3% | [72.0, 90.7] |
| pooled | 1,092 | 205 | 170 | 82.9% | — |

Reproduced. On 2.6.1+: one re-raised open in the 2.7.0 session, folded. n=1, untestable.

### 4.5 Did the Aggressive default help?

Untestable. Aggressive-profile hands on this machine: 22. Every one of the 7,491
last-round hands was `style: balanced`.

### 4.6 The 2.7.0 session, for completeness

22 hands, 1 session, +15.2bb = +69 bb/100, naive ±131. Unresolved and one session
cannot be clustered. The hand-history ledger sums to +14.2bb; the 1.0bb gap is the
first hand's big blind, posted before the session baseline was read.

## 5. The field-unverified fixes

"Pre" and "post" cohorts are split by build date, since "1.8.0 ≥09-14" is the
first 1.9.0 build with a stale string. Source: `field-out-r0918-fixes.txt`,
`field-out-post-fixes.txt`, `field-out-poslock.txt`.

| fix (ship) | verdict | evidence |
|---|---|---|
| **Blind carry** (1.8.0) | **CONFIRMED** on old data | Fold-only hands grouped by what hero actually POSTED in the hand history. BB post books exactly −1.00 in 96.7% / 98.9% / 97.0% (n=210 / 177 / 164); SB post books −0.50 in 94.9% / 94.4% / 94.7% (n=373 / 268 / 227); no post books 0.00 in 99.8–100% (n=4,118). Pre-fix mixture was BB −0.52, SB −0.21, UTG −0.50. 2.7.0: 2/3, 3/3, 10/10. |
| **Folded blinds counted as live villains** (1.9.0) | **CONFIRMED** on old data | Hero opened and decides again preflop; `decision.villains` vs seats not yet folded per history. Over-count in 56/103 (54%) before, **0/56 and 0/65** after. Anecdote only: KK in those spots read 0.23–0.49 with 2–5 recorded villains before; after, 0.28, 0.63 and 0.68 with one villain each. |
| **Over-covering all-in price** (2.5.0) | **CONFIRMED** on old data | Decisions with `toCallBB` > stack: `requiredEquity` matches the uncapped price in 34/34 distinguishable cases before, the capped price in **15/15** on 2.5.0. The raw `toCallBB` field itself is still uncapped (33 decisions on 2.5.0, 2 on 2.7.1) — only the price is fixed. |
| **Board pair labelled as hero's** (2.7.0) | **CONFIRMED** (label) | Paired board, hero pairs nothing and holds no pocket pair: label claimed a made pair in 2,199/2,927 decisions (75%) before; **0/48** on 2.7.0 + 2.7.1 (6 autopilot, 42 assistant). Whether stack-off behaviour changed is untested — 0 relevant hands. |
| **Dealt-ring position lock** (2.7.0) | **SMOKE-CONFIRMED, incomplete** | Raw frames, in-hand only (st ≠ no-hand, seq-bounded). A seat's label changed in 248/250 hands on 2.5.0 (hero's own in 206, dealer flag on >1 seat in 180); on 2.7.0 in **2/23** (hero 0, dealer 0). The two residuals: H2 a seat joined mid-hand and the union grew (UTG→UTG1); H9 a seat emptied mid-hand and was dropped (UTG2→UTG1). Both renamed an already-folded early seat only. One session, one table. |
| **In-hand top-up booking** (2.7.0) | **UNTESTABLE** | 0 top-ups in 22 hands. Regression checks pass vacuously: 0 acts after an ALL-IN by the same seat (pre-fix 216 in 7,692 history hands), 0 FOLD after a river CALL (pre-fix 11), matchedPot ≤ pot on 23/23. Pre-fix damage is now quantified (4.2). |
| **Preset raise sizing** (2.7.0) | **UNTESTABLE** | 0 postflop preset raises facing a bet on 2.7.0. Pre-fix they occurred 9 times in 7,491 hands. Postflop BET presets on 2.7.0 logged = observed in 5/5. |
| **Failed blind read** (1.9.0) | **PARTLY CONFIRMED, new cost** | After the fix: 0 sessions at chipsPerBB 1, 0 "stake changed" halts, no phantom-unit hands (pre-fix example survives: "Down 2010.0bb, at the 100bb stop-loss" after 4 hands). But "Could not read the blinds for 20 passes — stopping" is **9 of 35** recorded stops after the fix (34 sessions with hands; 0 of 54 stops before), firing after 15 to 525 hands. Whether those halts were justified needs frames; none of the nine sessions has them. |
| **Stop-loss live binding** (1.9.0) | **SMOKE only** | One session (2026-09-14T23-31-36) logged three `limits` edits in its first 62s (stop-win 5 → 50 → 0, stop-loss off) and played on 67 hands to a manual stop. No stop-loss edit and no allowAllIn=false run exists after the fix (0 sessions on 2.5.0). |

Fixes not on the list that the same data speaks to:
- `act.sinceLastMs` (2.6.1): set on 284/337 non-post acts on 2.7.0 (84%). `thinkMs` still null on every act. VERIFIED.
- `currency / site / playMoney` in session-start: present on 2.5.0 and 2.7.0. VERIFIED.

## 6. New findings

### 6.1 Top-ups were inside results on 1.8.0 and 2.5.0 — VERIFIED
Section 4.2. Memory's "accounting is clean for the first time … the loss is real,
not an artifact" should carry this caveat; the loss is real and slightly larger.

### 6.2 On 2.7.0 a hero open is recorded as a POST — VERIFIED, n small
In 3 of hero's 5 preflop raises the hand-history builder wrote
`act POST 2.5/3` + `CHECK` instead of a RAISE. In each case `hand-start` was
emitted after the autopilot's click (e.g. decision seq 606, action 607,
hand-start 610), after nine or more no-hand frames with blinds already posted.
Earlier builds: 0/868 on 1.8.0, 3/326 on 2.5.0. Chance of 3/5 at the old rate is
under 2 in a million, even using only first-to-act opens (3/544) as the base. Cause is INFERRED: the 2.7.0 hand-epoch waits for cards, so
a first-to-act hero has chips in front when the hand opens. Effect: hero's own
PFR in history-derived stats. Villains look unaffected: the only other POST above
1bb is a 2bb post in the session's first hand, which may be a real straddle.
One session — treat as a probable regression to reproduce, not a rate.

### 6.3 MCP / assistant sessions record no hands — VERIFIED
The 2.7.1 MCP session logged 262 decisions and 261 `mcp-*act` observations over
2 hours and **zero** `hand`, `hand-start`, `hand-end` or `rebuy` events, no
frames, no `strategyHash`, no stake, no site. Hero's stack went 97.3 → 30.6 with
three >20bb jumps and nothing to explain them. Any play driven over MCP is
invisible to every fleet script. The external bot's 45 sessions are the same.

### 6.4 Smaller observations — VERIFIED unless marked
- Open sizing: preset "3BB" was clicked for a 3.5bb intent and went in at 3.0
  (2.7.0, twice). `exactBB` is still intent. Pre-fix data shows the same pattern.
- "Checked river" still labels 22 decisions in the 2.7.1 assistant session,
  including BB vs one opponent with nothing to call. Assistant decisions lack
  `villainActed`, `handId`, `preflopRaises`, `startEffBB`. INFERRED: the 2.7.0
  wording fix lives on the autopilot path only.
- The shipped Aggressive profile runs with `exploit: 0`; only Predator sets it to 1.
- First-hand blind: when a session starts after hero has posted, that blind is
  outside the baseline (12 BB + 5 SB hands in the round, ≈ +0.2 bb/100). Negligible.
- Session clustering did not widen any cohort mean here (design effect 0.5–1.2).
  It still matters for per-session treatment comparisons with few sessions per arm.

## 7. Third-party reports as indirect evidence (INFERRED — their counts, not re-measured)

External MCP bot on 2.7.1 (1.59M `get_table` reads):
- Positions: hero's label changed mid-hand 141–236 times, dealer flag moved
  49–87 times, `*RESERVED*` seats were dealt in on 577 rows. Far below the
  pre-fix rate I measured (82% of hands) but not zero, and it names a third
  residual my 23 hands never met (reserved seats). Their hand boundaries are
  guessed from cards, so some may be boundary artifacts — mine were until I
  bounded on seq.
- `toCallBB` exceeded hero's stack on 2,839 frames (525 on hero's turn): matches
  my finding that the raw field is uncapped.
- Folded seats flipped back to live about 30k times; an already-folded opponent
  showed live on 515 hero-decision frames. Fixed in source 2026-11-21, unbuilt.
- 118 of 909 measurable bets went in at a size other than requested, median 12% off.

astra6ultra on 2.6.1: describes the pre-fix defects only; it verifies no fix.

## 8. Minimum data collection

Measured per-hand sd on the last two builds: 9.12 (1.8.0), 7.05 (2.5.0), 8.6 pooled.

| question | what it takes |
|---|---|
| Cohort winrate to ±25 bb/100 | ~4,600 hands on **one** strategyHash |
| … to ±15 | ~12,700 |
| … to ±10 | ~28,500 |
| Aggressive vs Balanced (sim says +7.5) | ~101,000 hands **per arm** just for the interval half-width to equal the effect; ~206,000 per arm for 80% power. Not a field question. With 4,600 per arm the field can only detect a gap of about 35. |
| Fold-to-3-bet to ±5–6 points | ~200 re-raised opens ≈ 7,300 hands (2.7% of hands) |
| Postflop bucket to ±25 | ~18,700 postflop hands ≈ 98,000 dealt (sd 17.4, 19% of hands reach it) |

Prerequisites, each of which sank the last round:
1. **One hash.** 35 hashes in 85 sessions; the largest single-hash cohort was
   1,124 hands (±64). Ask a few users to run untouched default Aggressive.
2. **Auto top-up off**, or 2.7.x with `rebuy` events confirmed first.
3. **Autopilot mode.** MCP and assistant sessions produce no ledger.
4. **Raw session folders, zipped**, from at least one user — exports carry no frames.
5. Cohort on `strategyHash`, split by `site`/`currency`/`playMoney`.

Event counts for the untested fixes:
- Top-up booking: ≥10 `rebuy` events noted "during the hand" / "while the last
  hand was settling", and zero fold-then-win hands. Pre-fix rate was about one
  top-up per 360 hands for a top-up user, so ~3,600 hands, or one deliberate
  short-buy hour.
- Preset raise sizing: ≥10 postflop preset raises facing a bet, comparing
  `played.exactBB` to `act.toBB`. About 8,300 hands at the old frequency, or a
  scripted play-money check of one 75% raise.
- Position lock: 200+ hands with frames at a 6+ handed table; pass is <2% of
  hands with an in-hand label change. Add cases for a seat joining or leaving.
- Failed blind read: frames from one session that ends on the 20-pass halt.
- Stop-loss live binding: one run where stop-loss is edited while down.

Cheapest first step: ask astra6ultra for the five 2.6.1 folders named in
section 2 (~5k hands, already recorded). Their user had auto top-up on, so the
ledger needs the 4.2 treatment, but it would be the first Aggressive-era round
and it has frames.

## 9. Could not determine

- Anything about 2.6.1, 2.7.0 or 2.7.1 winrate, by profile or by hash.
- Whether Aggressive helped; whether fold-to-3-bet moved.
- How much top-up money is hidden in contested hands on the last round.
- Whether the 20-pass blind halt fires on real stake changes or on read glitches.
- Whether the 6.2 POST regression is the hand-epoch change or a 9-max timing
  effect — one session.
- Whether the external bot's position counts are per-hand rates; no denominators given.
- Rake on any of this: not re-examined (memory already marks the estimator
  untrustworthy on partial ledgers).

## 10. Files

Folder: `C:\Users\Krypt\Desktop\pokerai\research\swarm-2026-12-01\`

Scripts: `field-inventory.mjs`, `field-analyse.mjs`, `field-ci.mjs`,
`field-fixes.mjs`, `field-poslock.mjs`, `field-posdump.mjs`, `field-topups.mjs`,
`field-phantom.mjs`, `field-postbug.mjs`, `field-postbug2.mjs`,
`field-ledger27.mjs`, `field-order.mjs`, `field-misc.mjs`, `field-shapes.mjs`.

Outputs: `field-inventory.out.txt`, `field-inventory.json`,
`field-out-post-inventory.txt`, `field-out-post-integrity.txt`,
`field-out-post-fixes.txt`, `field-out-r0918-inventory.txt`,
`field-out-r0918-integrity-2.5.0.txt`, `field-out-r0918-integrity-1.8.0.txt`,
`field-out-r0918-analyse.txt`, `field-out-r0918-ci.txt`,
`field-out-r0918-ci-corrected.txt`, `field-out-r0918-fixes.txt`,
`field-out-poslock.txt`, `field-out-posdump-2.7.0.txt`, `field-out-topups.txt`,
`field-out-phantom.txt`, `field-out-postbug.txt`, `field-out-misc.txt`.

Usage: `ROUND_DIR=<stage dir> node research/swarm-2026-12-01/field-ci.mjs`
(`CORRECT=1` removes the impossible wins). `field-poslock.mjs` and
`field-posdump.mjs` take the stage directory as an argument.

Note: the T2 block inside `field-fixes.mjs` uses time windows and over-counts;
`field-poslock.mjs` is the position-lock result to quote.
