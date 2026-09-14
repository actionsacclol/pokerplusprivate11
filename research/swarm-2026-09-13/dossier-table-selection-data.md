# Dossier: table and seat selection — the data

Swarm 2026-09-13, lens: table/seat selection, evidence side. Companion: `dossier-auto-table-change.md` (engineering). Scripts: `ts-corpus.mjs`, `ts-hh.mjs`, `ts-features.mjs`, `ts-pot.mjs`, `ts-score.mjs`, `ts-feat2.mjs`; outputs `*.out` alongside.

**Headline.** A table-quality score is *computable* and can be *primed at sit-down* — 79% of the villain-hands hero plays are against someone his own read book already holds ≥25 hands on [measured]. What it is worth is another matter. The one table feature that survives session-clustered inference is "a passive fish is here": +46.4 bb/100 [9.3, 85.2] pooled over 22,743 hands. But that whole effect lives in pre-1.6.0 builds (+91.7 [23.6, 177.6]) and at 0.01/0.02 (+76.3 [22.7, 144.5]); on 1.6.0+ it shrinks to +10.4 [−20.7, 43.0] — not distinguishable from zero [measured]. Read plainly: **a fish does not currently make the bot money, it stops the bot bleeding on the tables where it was losing anyway, and the stake rule already removes most of those.** The refuted table-size claim stays refuted. Seat selection has no support and the little evidence there is points the wrong way. Build the score as an *instrument* first; buy the leave action with measurement, not with this estimate.

---

## 0. Corpus and traps

| | |
|---|---|
| `ts-corpus.json` | 27,532 hero hands, 52 export files + raw folders, 12 users, 494 sessions; each hand carries the villain snapshot (`opponents[]`) held at hero's first decision |
| after trap filters | 26,401 hands. Dropped: session `2026-08-16T18-47-28`, the play-money `2026-09-13T01-00-23`, the CrapsCruz 08-15 file, fold-only hands with \|result\|>3 (stack-read-zero / blind-carry), and ≥20bb "wins" with ≤1bb committed (phantom wins) |
| `ts-hh.json` | 2,878 table-hands with **every seat's** roster, actions and result — 2,600 rebuilt by replaying 1.7data frames through `HandHistoryBuilder`, 478 native from AnteUp 1.8.0. 2,279 have a hero result |
| pooled rate | −26.1 ±13.7 bb/100 over all 26,401 hands. This is **not** the fleet headline (+4.6 ±16): it spans every era including the 08-15 round and pre-1.6.0. The 1.6.0+ subset is roughly break-even to positive, consistent with memory |

Everything below is session-clustered: CI95 on a single rate is 1.96·sd/√n·100; every *contrast* carries a bootstrap over whole sessions, which is the honest interval when hands within a table are correlated.

---

## 1. Where the money comes from and goes to

**Pot-level (who hero was actually in with).** From `ts-hh.json`, villain VPIP/PFR recomputed from their own observed actions (≥25 hands), independent of the bot's reads. 2,279 hero hands, of which hero voluntarily entered only **338**. That is the ceiling on this question and it is too low.

| heads-up pot, villain class | hands | bb/100 | CI95 |
|---|---|---|---|
| VPIP−PFR gap ≥25pt (passive) | 25 | +251.8 | ±340.2 |
| gap 10–25pt | 26 | −3.1 | ±363.2 |
| gap <10pt | 22 | +11.4 | ±278.0 |
| villain VPIP ≥45% | 17 | +217.6 | ±431.4 |
| villain VPIP <25% | 23 | +37.0 | ±237.2 |

| multiway pot | hands | bb/100 | CI95 |
|---|---|---|---|
| ≥1 VPIP≥40 villain in the pot | 139 | +128.2 | ±260.6 |
| no VPIP≥40 villain in the pot | 60 | −87.2 | ±327.1 |

[measured, underpowered] Direction is uniformly "money comes from passive loose players", magnitude is unmeasurable at these n. Do not quote these numbers as effect sizes; quote them as a consistent sign.

**Villain-side ledger.** Across the replayed tables, `calling station` was the only label net-losing (−30.2 bb/100 over 2,560 observed hands); every other label shows net-positive, which is arithmetically impossible in aggregate. Cause: partial observation — we see a player's stack only while hero is seated, so departures and rebuys bias the ledger upward. [inference] The *ranking* (stations lose) is credible; the levels are not. A real donor ledger needs the 1.8.0 everybody-history over a full session, which only AnteUp has (478 hands).

**Table-level (the estimator with real power).** Pooled corpus, "passive fish present" = a villain with VPIP ≥40% and VPIP−PFR ≥25pt over ≥25 read hands, versus "≥2 villains known, none of them a fish":

| subset | n(fish) | bb/100 | n(no fish) | bb/100 | diff | session-boot CI95 |
|---|---|---|---|---|---|---|
| all clean | 5,158 | +14.8 ±30.0 | 17,585 | −31.6 ±16.4 | **+46.4** | **[9.3, 85.2]** |
| 1.6.0+ | 3,524 | +13.9 ±29.9 | 9,721 | +3.5 ±16.7 | +10.4 | [−20.7, 43.0] |
| pre-1.6.0 | 1,634 | +16.9 ±69.2 | 7,864 | −74.9 ±30.4 | +91.7 | [23.6, 177.6] |
| 0.01/0.02 | 2,053 | +2.3 ±49.2 | 6,094 | −74.1 ±31.5 | +76.3 | [22.7, 144.5] |
| 0.05/0.1 and up | 2,901 | +28.6 ±38.4 | 10,579 | −12.4 ±19.9 | +41.0 | [−5.8, 93.7] |

[measured] The fish column is *flat* across eras and stakes (+2 to +29); the no-fish column is what moves (−75 → +3.5). Per-user the contrast flips sign in 3 of 8 users with enough volume (Caba73 −91.6, Alnsolis −30.3, iyainaja44 −14.8 against harrytides +55.2, MakeMMoney +92.4, eranfuh +87.3). That is not a stable per-user effect.

---

## 2. Table features vs hero winrate

OLS on hero's per-hand bb, user and stake dummies, SE clustered by session (`ts-features.out`). Coefficients ×100 = bb/100 per unit.

| feature | β (bb/100/unit) | SE | t | verdict |
|---|---|---|---|---|
| table size (seats live) | −3.8 | 3.7 | −1.03 | **no signal — refutation confirmed** |
| villains known to the bot (`nKnown`) | +10.1 | 5.0 | **+2.00** | the only t>2; a data-quality signal, not table quality |
| passive fish present (0/1) | +33.3 | 20.2 | +1.65 | weak, era-dependent (§1) |
| villains with VPIP ≥35 (count) | +15.8 | 9.4 | +1.67 | weak, collinear with the fish flag |
| table average VPIP (per 10pt) | +12.5 | 10.8 | +1.16 | no signal |
| running limp rate (per 10pt, ex-ante) | +5.4 | 5.9 | +0.92 | no signal |
| hero stack depth (per 100bb) | −24.0 | 22.7 | −1.06 | no signal; raw bins look strong but are confounded with stack-offs |
| villains with <40bb, average villain depth | — | — | — | no signal on 2,279 real-roster hands (`ts-feat2.out`) |

**Table size, re-tested as instructed.** Corpus bins: 2–4 handed −13.9 ±23.3, 5–7 −30.9 ±20.1, 8–9 −28.9 ±29.0. On 1.6.0+: +22.0 ±27.4 / +1.8 ±19.3 / −9.0 ±29.3. On the *real rosters* in `ts-hh` (players actually dealt in, not the bot's live villain count): 2–4 −15.1 ±45.8, 5–6 +2.3 ±66.1, 7–9 +2.5 ±27.5 — the opposite ordering. [measured] **Refuted again.** The short-table direction that keeps reappearing in the corpus is an artifact of how `villains` is counted mid-hand, and the real-roster cut kills it.

**What does carry signal is `nKnown`, and it is a warning, not an edge.** fracKnown = 1 → −8.1 ±16.5 (n=15,387); fracKnown <0.5 → −80.9 ±56.8 (n=2,230). Playing against seats the bot has no history on is where the money goes. That is partly session-start confounding, partly placeholder names, and partly real. It argues for a *play-tight-while-blind* rule long before it argues for a leave rule.

---

## 3. The selection edge

Policy simulated on features only, never on hero's own result: score the table from the snapshot at hand N, count only hands N+1…, sessions with ≥N+40 hands, bootstrap over sessions (`ts-score.out`).

| rule | N | stay bb/100 (n) | leave bb/100 (n) | stay−leave | session-boot CI95 | % volume cut |
|---|---|---|---|---|---|---|
| fish ≥1 | 20 | +0.6 (4,022) | −23.0 (11,751) | +23.6 | [−12.1, 64.7] | 75% |
| fish ≥1 | 40 | +13.1 (4,852) | −17.4 (6,798) | +30.5 | [−10.9, 79.1] | 58% |
| maxVPIP ≥45% | 40 | +24.1 (3,093) | −13.5 (8,244) | +37.6 | [−8.1, 85.5] | 73% |
| composite score ≥0.5 | 40 | +4.9 (6,668) | −14.9 (4,669) | +19.9 | [−37.7, 64.8] | 41% |
| *same four rules, 1.6.0+ sessions only* | 20/40 | — | — | **−25 to +25** | all span zero | 30–83% |

**Honest range: 0 to +30 bb/100 on the retained hands, and zero cannot be excluded on current builds.** Three things bound it further:

1. **Selection bias.** Conditioning is on features only, but those features come from the bot's own read book, which is deeper on tables hero survived longer at — correlated with not busting. The bootstrap CIs do not remove that.
2. **Volume cost.** Every rule discards 40–80% of hands, plus the fixed cost of finding and buying into a new table (`dossier-auto-table-change.md` §3 ii).
3. **The tables do not hold still.** Between hand 20 and hand 60, **59.8% of the named roster is gone**, and where a fish was present at hand 20 he had **left by hand 60 in 74% of sessions**; the fish-present verdict agrees between those two points in only 73% of sessions [measured]. A score that needs 30 hands of confidence is scoring a table that no longer exists.

By comparison the *stake* rule is measured and replicated: 0.01/0.02 −55.0 ±23.3 (n=10,173) vs 0.05/0.1 −21.0 ±21.1 and 0.1/0.2 +5.4 ±36.2 — a ~+35 to +60 bb/100 lever that needs no new click path (memory *micro stake gradient*).

---

## 4. Seat selection

Only `ts-hh` has seats. 1,595 hero hands with an identified fish (VPIP ≥40, ≥25 observed hands), one primary user.

| fish position relative to hero | hands | bb/100 | CI95 |
|---|---|---|---|
| immediately on hero's **right** (acts before) | 170 | −18.5 | ±59.2 |
| elsewhere on the right | 637 | −1.0 | ±41.7 |
| elsewhere on the left | 520 | +25.0 | ±56.6 |
| immediately on hero's **left** | 268 | +40.7 | ±77.9 |

[measured] **No evidence for the fish-on-the-right heuristic; the point estimates run the other way.** Restricted to hands hero voluntarily played the reversal is larger still (+366.7 ±303.3 with the fish acting after hero vs +41.1 ±213.3 before, n≈110 each) — which is a sample-size artifact, not a finding. Two confounds: per-position stats were a mixture on every build before 1.8.0 (memory *blind carry fix is inert*), and this is one user's tables. **Do not build stage iii** of the engineering dossier on this. It is not "wrong direction proven", it is "nothing measured".

---

## 5. Persistence — can the score be primed at sit-down?

From `op-villain-census.json` (5,966 user×villain pairs, 4,530 distinct villains, 180,916 villain-hands met), weighted by how often hero actually meets each villain:

| history held on the villain at the moment of the encounter | own user's book | whole fleet's book |
|---|---|---|
| ≥15 hands | 88.8% | 92.1% |
| ≥25 hands | **79.2%** | **84.8%** |
| ≥40 hands | 67.1% | 75.1% |
| ≥100 hands | 42.7% | 54.0% |

62.8% of villain-hands are against someone another fleet user has also seen; half of all villain-hands come from 271 villains (6% of the pool). At the **first hand of a session**, 58.9% of villain seats already carry ≥25 hands of history (2.4 of 4.7 seats) [measured].

**Answer: primed, not learned.** A useful score exists at the deal for roughly 6 tables in 10; the in-session ramp only adds the last 1–2 seats (≥25-hand coverage 2.4 → 4.0 by hand 40).

---

## 6. Deliverable: the score

Matching `dossier-auto-table-change.md` §3.0 exactly.

```ts
// shared/tableQuality.ts
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

scoreTable(seats, recent, dealtIn): TableQuality {
  const k = seats.filter(s => s.hands >= 25 && s.vpip != null);          // read-gated
  const fish = k.filter(s => s.vpip >= 0.40 && s.vpip - s.pfr >= 0.25);  // §1 cut
  const avgV = k.length ? mean(k.map(s => s.vpip)) : 0.24;               // pool mean
  const limp = limpRate(recent);                                         // last 25 hands, 0.45 = pool mean
  const index = 1.9 * Math.min(fish.length, 2)
              + 6.0 * (avgV - 0.24)
              + 1.2 * (limp - 0.45)
              - 0.8 * Math.max(0, 2 - k.length);        // blind tables score low on purpose (§2)
  const score = 1 / (1 + Math.exp(-index));             // 0.5 = pool average table
  const depth = mean(seats.map(s => Math.min(s.hands, 40) / 40));
  const stability = rosterOverlap(recent, 20);          // share of the roster present 20 hands ago; 1 at sit-down
  return { score, confidence: clamp01(depth * (0.6 + 0.4 * stability)),
           handsObserved, fishSeats: fish.map(s => s.seat), reasons };
}
```

Weights are the measured contrasts of §1–2 mapped onto a logit whose median is the pool table; they are **priors, not fits** — nothing here has a t>2 except `nKnown`, so the honest calibration step is the observation record below, not a regression on this corpus.

**Hands to meaningful.** confidence ≥0.6 at sit-down in ~59% of sit-downs; otherwise 25–30 in-session hands. confidence ≥0.8 needs ~40 hands.

**Leave rule (for stage i).** Leave when `score < 0.35 && confidence ≥ 0.6` holds at **3 consecutive** hand boundaries, with a minimum dwell of 30 hands; **or** immediately (dwell waived) when every seat in `fishSeats` has left the roster and the residual score is < 0.45 — that branch is the one the churn data supports (74% of fish are gone by hand 60). Hard gate on top, and worth more than the score: **never sit at 0.01/0.02.**

**Estimated edge.** +10 to +30 bb/100 on retained hands pooled [session-boot CI spans zero]; **0 ±25 on 1.6.0+ alone**; the fish-departure branch is unestimated. Against the ~+40 bb/100 of the stake rule, this is the second lever, not the first.

---

## 7. Fields to add, so the next round can measure this properly

`shared/handHistory.ts` `hand-start` today carries `{hand, at, button, seats[{seat,name,position,stackBB,hero,dealer}], smallBlind, bigBlind}`. Add, all cheap because the extractor already reads them:

| field | why |
|---|---|
| `seats[].handsSeen`, `seats[].vpip`, `seats[].pfr`, `seats[].label` (from `opponents.atTable()`) | today the class of a villain must be joined post-hoc to the export's *final* book — a look-ahead bias in every §1 number here |
| `seats[].sittingOut`, `seats[].justSat` (first hand for this name) | roster churn is the dominant effect and is currently inferred |
| `tableId`, `tableSeatsTotal`, `emptySeats` | "Seat open" count is read and thrown away; it is the cheapest liquidity feature |
| `waitingCount` / `dealtIn` split | distinguishes a 9-max with 4 playing from a 4-max |
| new `observation` record `table-quality {score, confidence, fishSeats, handsAtTable, reasons}` every 10 hands | **the dataset that validates the score**; without it the next round repeats this dossier |
| `hand-end` already has `results[]` — add `seats[].stackBB` at end | makes the villain donor ledger (§1) unbiased instead of the partial-observation mess it is now |

**Effort.** `shared/tableQuality.ts` + unit tests against `ts-corpus.json`: **1.5 d**. `hand-start`/`hand-end` field additions in `shared/handHistory.ts`, `electron/system/recorder.ts` (`RecordKind`), `electron/system/opponents.ts` (expose `atTable` to the builder): **0.5 d**. `table-quality` observation + Autopilot HUD line: **0.5 d**. Total **2.5 engineer-days for the measurement-only stage**, which is a strict prerequisite to the 3–4 d leave stage in the companion dossier, and can ship without any new click path.

---

## Top 3 recommendations

1. **Ship the score as an instrument, not as an action (2.5 d).** `shared/tableQuality.ts` + the `table-quality` observation + the `hand-start` villain fields. The current selection estimate (0 to +30, CI spanning zero) does not justify a leave click; two fleet rounds of recorded scores would settle it at a cost of zero risk and zero new automation surface.
2. **Enforce the stake rule before any table rule.** 0.01/0.02 is −55.0 ±23.3 bb/100 over 10,173 hands and is where the fish effect's entire magnitude lives. A stakes allow-list in the Start dialog is hours of work and is the largest measured selection lever the project has.
3. **Do not build seat selection, and do not build table-size logic.** Neither has support; table size is now refuted twice (08-17 swarm, and again here on real rosters). Spend that budget on the "play tighter while the table is unread" rule instead — `nKnown` is the only feature in the set with t>2, and fracKnown<0.5 hands run −80.9 ±56.8.

## What would falsify this

- **The fish effect is real and I have era-confounded it.** If the 1.8.0 cohort, with the three bugs fixed and the value-bet tolerance in, shows fish-present minus no-fish ≥ +30 bb/100 with a session-boot CI clear of zero on ≥6,000 hands, the "fish only blunts losses" reading dies and the leave rule becomes worth its 3–4 days.
- **Churn is an artifact of the frames replay.** If the 1.8.0 everybody-history over full sessions shows roster churn materially below 60% per 40 hands, the dwell/hysteresis design here is too pessimistic and a slower, more confident score becomes usable.
- **The seat finding reverses.** With 1.8.0's fixed per-position accounting and ≥3,000 hands with an identified fish across ≥3 users, a fish-on-the-right advantage ≥ +15 bb/100 with a clean CI would reinstate stage iii.
- **`nKnown` is pure session-start confounding.** If, restricted to hands 40+ of a session, fracKnown shows no gradient, then §2's one significant coefficient is an artifact and recommendation 3's second half should be dropped.
- **Volume is free.** If an auto-join path lands hero at a new table in under ~2 minutes with no halt, the volume cost of a 50%-cut rule collapses and even a +10 bb/100 selection edge pays.
