# Dossier: tournaments — should the bot play them

Swarm 2026-09-13, lens: tournaments. Companion: `dossier-auto-table-change.md` (its §1 "what the app can and cannot do" and §2 "the lobby" are assumed here and not repeated).

**Headline.** Stake charges **10% on tournaments and 7% on cash** [literature]. The bot's measured cash edge is **+4.6 ±16 bb/100** [measured] — i.e. its pre-rake edge is roughly the size of the rake it already pays. Moving that edge into a format with a *higher* fee, an engine that cannot price antes or pay jumps, and a measurement horizon of ~700–1,000 tournaments (≈32,000 hands, 3× the project's entire recorded corpus) is a worse bet than the two cash levers already sitting on measured evidence. **Verdict: no-go for MTTs and for JAQKpot spins; not-yet for on-demand 6-max turbo SNGs, at ~2.5–3 weeks, and only behind the cash work.** One free exception worth taking: stake.us daily **freerolls** are a zero-buy-in venue in which a tournament mode could be debugged without ever crossing the no-money principle.

Prior art: `grep -ri tournament` over `research/ shared/ electron/ src/` returns **four hits, none of them design work** — three passing remarks that "ICM is tournament-only" in the 2026-08-15 dossiers, and the multi-table cap line in the sibling dossier. There is no tournament research in this project. [read-in-code]

---

## 1. The offering

| Fact | Site | Source | Tag |
|---|---|---|---|
| **Tournament rake 10%**, all formats incl. SNG; cash rake 7% (caps $0.16–$10) | .com | [somuchpoker](https://somuchpoker.com/online-poker/review/stake-poker) | [literature] |
| MTT buy-ins $0.01–$100; 2–3 MTTs **per hour**, NLH + PLO; KO/PKO; "Early Bird bubble protection"; series to $200 ($300k GTD main) | .com | somuchpoker, [pokerfuse](https://pokerfuse.com/latest-news/2026/9/stake-poker-announces-1000-buy-stake-showdown-on/) | [literature] |
| **On-demand 6-max turbo SNGs $1–$10**; start when 6 register; **late reg + unlimited re-entry for 20 min** | .com | somuchpoker, [pokerlistings](https://www.pokerlistings.com/poker-sites/stake-us-poker) | [literature] |
| **JAQKpot** = spin & go: 3-max hyper-turbo, buy-ins $0.50 / $2 / $10 / $50, multipliers to 20,000× | .com | somuchpoker | [literature] |
| MTT buy-ins **SC 0.11–11**; flagship **SC 55 Sunday Deepstack, 750 SC GTD**; **SC 11 Daily Turbo, 100 SC GTD** (regularly overlays by "several hundred"); Sat **SC 20 Mystery Bounty, SC 5,000** | .us | [pokerfuse](https://pokerfuse.com/online-poker/sweepstakes/stake-us-poker-review/), pokerlistings | [literature] |
| Several **freerolls daily**, prize pools 50–200 SC, **1,000+ runners** | .us | pokerfuse | [literature] |
| SNGs in **HU / 6-max / 9-max**, **Standard or Turbo** structures; buy-ins SC 2–10 | .us | [insider-gaming](https://insider-gaming.com/stake-poker/), pokerlistings | [literature] |
| Formats: bounty, progressive bounty, turbo, deepstack/superstack, Crazy Pineapple (tournament-only) | .us | insider-gaming | [literature] |
| Prize currency is **SC only** (GC is free-play); 1 SC ≈ 1 USD | .us | pokerlistings | [literature] |
| **In-client tournament lobby** shows payouts, players remaining, starting stack, chip counts, clock, late-reg window | .us | pokerlistings, [gipsyteam](https://www.gipsyteam.com/pokerrooms/stake-us-poker) | [literature] |
| **Software breaks tables and balances by moving players individually** to a similar position relative to the blinds; disconnected players are dealt in and post blinds/antes; timing out while facing action = fold | .us | [Card Room Rules](https://stake.us/policies/card-room-rules) via search excerpt | [literature] |
| Multi-table cap 6, cash + tournaments combined | both | sibling dossier §2 | [literature] |

**What I could not find, at all:** blind-level *durations*, starting stack sizes, ante schedules (whether BB-ante or classic), re-entry counts for MTTs, schedule time zone, typical MTT field sizes outside freerolls, and any **lobby API**. Every policy URL returns 403 to a fetcher (same as the sibling dossier found), so the rules wording above is from search excerpts of the official pages. There is no evidence of a documented API; the sibling dossier established the client is EvenBet HTML5 behind a rotating iframe host, so **the tournament lobby is DOM only, and nothing in this repo has ever looked at it.** [read-in-code]

---

## 2. Field quality, rake, and what ROI would actually be

**The rake is the whole story.** Literature ROI figures for winning micro players are quoted *net of* a typical 7–9% fee. Stake charges 10% [literature].

| Format | Literature ROI for a solid winner | Source |
|---|---|---|
| Micro MTT, played correctly | **10–20%**, ITM ≈16% | [BlackRain79](https://www.blackrain79.com/2017/09/micro-stakes-poker-tournament-strategy.html), [mosesbet](https://www.mosesbet.com/micro-mtt-strategy/) |
| Micro SNG | up to ~45% claimed at the very softest, typically 5–15% | [2+2](https://forumserver.twoplustwo.com/23/no-limit-tournaments/46-roi-over-1400-microstakes-sngs-sustainable-thru-midstakes-952316/) |
| Spin & Go / JAQKpot | **1–3%** for a winning reg, 4–6% elite, before rakeback | [vip-grinders](https://www.vip-grinders.com/poker-strategy/spin-and-go/), [yourpokerdream](https://www.yourpokerdream.com/online-poker/strategy/mathematics-in-poker/how-profitable-are-spin-go-jackpot-tournaments/) |
| Cost of chip-EV play when ICM is live | "**upwards of 30% of buy-in**" in ICM-significant 3-bet pots; "upwards of 10% of buy-in on **every flop**" at bubble/FT | [GTO Wizard](https://blog.gtowizard.com/what-happens-when-playing-chip-ev-and-icm-is-significant/) |

**Bridging to what this bot actually is [inference, from measured inputs].** The cash result is +4.6 ±16 bb/100 *after* 7% rake. At 0.05/0.10 6-max the rake a regular pays is on the order of 5–8 bb/100, so the bot's **pre-rake chip edge is ≈ +10–13 bb/100**. A 6-max turbo SNG gives a player ~45 hands on average. 45 hands × ~11 bb/100 ≈ **5 bb of chip gain ≈ 5% of a 100bb starting stack ≈ a gross chipEV ROI of ~5%** (the average blind level being higher than the first makes this, if anything, generous). Then:

```
gross chipEV ROI        ≈  +5%   (from the measured cash edge)
ICM tax, no-ICM engine  ≈  −2 to −5%   (one bubble + one pay jump in a 6-max SNG)
Stake tournament fee    ≈ −10%
                          --------
expected ROI            ≈  −7% to −10%
```

**The bot does not currently have an edge large enough to pay a 10% fee.** This flips only if the tournament field is materially softer than the cash pool. That is plausible — freeroll and SC 0.11 fields draw pure recreationals, and the measured pool profile is already tight-passive with 22–27% fold-to-3bet [measured] — but it is an *assumption*, and it is exactly the assumption 200 tournaments cannot test (below).

**Hourly comparison.** Cash 0.05/0.10 SC, ~60 hands/hr, +10 bb/100 → **0.60 SC/hr**. A SC 2 turbo SNG at a (hypothetical) +10% ROI, ~20 min → **0.60 SC/hr**. Identical at best, and the cash ladder runs to 2/5 SC while SC tournaments top out at SC 55 once a week. **Tournaments do not raise the ceiling; they lower it.**

**Variance — this is the disqualifier.** Break-even 6-max SNG paying 2 (65/35 of a 5.4-buy-in pool): sd ≈ **1.36 buy-ins** [inference, computed]. Distinguishing a +10% ROI from zero at 95%:

| Format | sd/tournament | n to separate +10% ROI from 0 | Hands of play |
|---|---|---|---|
| 6-max SNG | ~1.4 bi | **~700–1,000** | ~32,000–45,000 |
| Small-field MTT (100–200) | ~5 bi | ~9,600 | >400,000 |
| 1,000-runner MTT/freeroll | ~10–18 bi | 40,000–120,000 | millions |

Corroboration: "in 1,000 SNGs the sd is still 5% [ROI]" ([thepokerbank](https://www.thepokerbank.com/strategy/tournament/roi/)) → per-tournament sd ≈ 1.6 bi, consistent. "At 500 tournaments the 95% CI for a 20% ROI player spans −140% to +180%" ([PrimeDope](https://www.primedope.com/tournament-variance-calculator/)) — for MTTs, worse still. **The project's entire recorded corpus is ~10.6k hands** [measured]; the *cheapest* tournament format needs 3–4× that before it says anything.

---

## 3. What the bot would need, component by component

All effort in engineer-days. "Blocker" = the run cannot complete a single tournament today.

| # | Component | Today [read-in-code] | Needed | Days |
|---|---|---|---|---|
| 1 | **Blind levels** | `chipsPerBB = bigBlind` (`stakeTable.ts:527`); autopilot halts `table-change` after 3 confirming passes of a >0.5% move (`autopilot.ts:1152-1166`). **Blocker — the run dies at the end of level 1.** | A tournament session model where the stake is *expected* to move; and since every stored number is bb-denominated, accounting must re-base to chips-as-fraction-of-starting-stack. Touches `autopilot.ts`, `shared/accounting.ts`, `recorder.ts` (`session-start` carries a `stake`), `runHistory.ts`, `scripts/fleet-round/`. | **3–4** |
| 2 | **Antes & dead money** | `BLINDS_RE` accepts `sb/bb/ante` but **discards the third number** (`extractor.ts:634`). Worse: `decision.ts` infers limpers/callers from the pot with three hardcoded `pot - 1.5` terms (lines 489, 523, 549). With a 1bb BB-ante the preflop pot is 2.5bb, so the engine **invents a limper that does not exist** on every ante hand. | Capture `ante`, add `anteBB`/`deadBB` to `DomTable` + `DecisionSpot`, replace the three `1.5` constants with a computed blinds+antes term, widen steal ranges for dead money. Full preflop regression. | **2–3** |
| 3 | **ICM / bubble** | Nothing. The engine is chip-EV by construction; `commitFloor`/`commitBandOk` (`decision.ts:306-360`) price risk in chips only. | Read the payout table + players-remaining from the tournament lobby DOM (selectors unknown), implement Malmuth-Harville, convert to a risk premium on the equity threshold of every committing action, and reconcile it with the commitment gate. | **5–8** |
| 4 | **Push/fold & short stacks** | **Mostly present.** `shoveRange()` (`charts.ts:463`) covers ≤8/12/15bb by position × players-behind. The 40% commitment gate has `COMMIT_MIN_BB = 25`, so it correctly never fires on tournament short stacks. | Gaps: no ante-adjusted jam ranges, **no calling-a-jam ranges**, no BB-defence-vs-jam table. | **2–3** |
| 5 | **Table balancing / seat moves** | Stake "breaks tables… and balances by moving players individually" [literature]. That trips `tableId !== sessionTableId` → halt (`autopilot.ts:1136`) and/or `seat-lost` at `HERO_MISSING_HALT = 12`. `stakeTable` holds one frame in module singletons; `read()` **blocks entirely when `tables.total > 1`**, which a mid-move overlap may produce. **Blocker for MTTs.** | Tournament-mode `refindFrame()` on tableId change, a `moved-table` record, a transition state that suppresses `seat-lost`. Unverifiable without a live run. | **3–4** |
| 6 | **Registration / late reg / re-entry** | Never registers, buys in, or rebuys — stated principle, twice. | Keep human. But that means **a human must be at the keyboard at the scheduled start**, which destroys the unattended-run value. Only on-demand SNGs let a human click once and walk away. Automating it: **4–6 d and it crosses the money principle.** | 0 (or 4–6) |
| 7 | **Final table / heads-up** | `seatOrder()` handles 2–9 and gives HU BTN/BB; `shoveRange` degrades sanely at 2 seats. But every chart is a 6-max *ring* chart — no HU opening/3-betting/postflop model exists. | HU charts + postflop HU tuning, largely unvalidated. Matters because most of the prize delta is in the last 20 hands. | **3–5** |
| 8 | **Run length & stop-loss** | `maxMinutes` default 120, `shapeLimit` trims 12%; stop-loss/stop-win are in bb. An MTT runs 3–5 h; **stopping mid-tournament forfeits the buy-in** (blinded off). | "Play until eliminated" limits, and a hard rule that the bot may never stop mid-tournament — which removes the project's main safety valve. Stop-loss becomes "how many buy-ins per day", a *bankroll* control the app does not have. | **1–2** |
| 9 | **Lobby + payout for the record** | Nothing reads the lobby. | Extend the sibling dossier's §3.0 DOM inventory to the tournament lobby: `tournamentId`, level, blinds/ante, players left, rank, payout table, next pay jump, finish position + prize. | **2 + 2** |

**Total for a real MTT/SNG mode: ~23–33 days ≈ 5–7 weeks**, plus a measurement campaign that is itself months of fleet volume.

**Detection note.** The sibling dossier established Stake's poker policy names "partially automated bots" and server-side monitoring [literature]. Tournaments make this worse, not better: a tournament is a *fixed-population, fully-logged* event with a published finish list, and a bot that plays 700 SNGs is 700 correlated appearances in one leaderboard.

---

## 4. A minimal viable tournament mode

**Format: on-demand 6-max turbo SNG** (stake.com $1, or stake.us SC 2). Cheapest and least wrong, because:
- **single table** → component 5 (balancing) drops entirely, the biggest unknown;
- **on-demand start** → the human registers once and leaves; no schedule, no late-reg decision;
- **~20 min** → fits `maxMinutes` unchanged;
- **fixed 6 seats** → the existing 6-max charts are in their home shape;
- **two pay jumps only** (bubble at 3-handed, then HU) → a crude bubble factor substitutes for full ICM;
- **unlimited re-entry for 20 min** → a human decision, left human.

Human keeps: register, re-register, re-entry, all bankroll decisions. Bot gets: play from first hand to elimination, never stop mid-tournament, halt loudly on anything unrecognised.

Scope: components **1, 2, 4, 7, 8, 9-lite** ≈ **11–15 days ≈ 2.5–3 weeks.**

**Debug it in freerolls first.** stake.us runs several daily, 1,000+ runners, zero buy-in [literature]. Every blind level, ante, table break and bubble the engine has never seen, at no money risk and with the no-money principle untouched. This is the single most useful thing in this dossier.

**What the first 200 SNGs would measure — and what they cannot.** At n=200 the 95% CI on ROI is roughly **±19%**, which cannot separate +10% from −10%. So the first 200 are a **mechanics shakedown, not an edge measurement**, and should be sold as such:

| Measure | Pass bar |
|---|---|
| Tournaments completed without a halt | >95% |
| Action failures per 1,000 decisions at <15bb | ≤ cash baseline |
| Hands where a phantom limper was inferred (ante bug) | 0 |
| Blinded-off / timed-out hands | 0 |
| ITM rate vs 33% chance baseline | ≥40% would be encouraging, not proof |
| Chip-EV per 100 hands **at a fixed blind level** | comparable to cash; this is the only stat with usable power at n=200 |

---

## 5. Verdict and ranking

**No-go: MTTs.** 10% rake, 5–7 weeks of work including the two riskiest components (ICM, table balancing), a human required at scheduled start times, and a measurement horizon of ~10,000 tournaments.

**No-go: JAQKpot / spins.** Winning regs make 1–3% ROI [literature] against a 6–10% fee; 3-max hyper-turbo is a near-pure push/fold solver game and the bot has no HU/3-max model at all. This is the format most likely to be populated by other people's bots.

**Not-yet: 6-max turbo SNG**, at 2.5–3 weeks, and only after the cash work, and only if the freeroll shakedown comes back clean.

**Profit per engineer-day, honestly, against the cash alternatives:**

| Work | Days | Evidence behind it |
|---|---|---|
| Stakes gate off 0.01/0.02 | 0.25 | [measured] within-user −27 bb/100 |
| Calldown leak | ~5 | [measured] 2.8% of hands, 60% of the loss, replicates across users |
| Table-quality instrument | 2 | zero behaviour change, produces a dataset |
| **Tournament MVP** | **11–15** | **zero project data; literature only; rake is higher than cash** |

The cash levers act on 10.6k hands of existing evidence and cost days. Tournaments cost weeks to reach a format whose fee is 43% higher than the one the bot is currently roughly break-even in. **Tournaments rank last.**

---

## Top 3 recommendations
1. **Do not build tournament mode this quarter.** Spend the 11–15 days on the calldown leak and the stakes gate, which are measured and cheap. Revisit only if cash reaches a *replicated* +15 bb/100 or better — an edge large enough to pay a 10% fee.
2. **Take the two cheap tournament-adjacent fixes anyway, because they are cash bugs too.** (a) Capture the ante from `BLINDS_RE` and replace the three `pot - 1.5` limper heuristics in `decision.ts` with a computed blinds+antes term — Stake is adding ante formats and the current code hallucinates a limper the moment one appears. (b) Make the `table-change` stake guard say *why* it halted in the log, so an ante or level change is distinguishable from the real thing. ~1.5 days total.
3. **If tournaments are ever revisited, the first spend is a freeroll shakedown, not an engine.** 2 days of lobby DOM inventory (component 9) plus letting the existing bot sit in daily SC freerolls with the stake guard relaxed, recording only. Zero money, zero principle crossed, and it answers the three unknowns — blind-level behaviour, ante rendering, and what a table break looks like over CDP — that every effort estimate above is guessing at.

## What would falsify this
- **Stake's tournament rake is not 10%** (e.g. it is 10% *added* on a 0.11 SC buy-in but capped, or SC tournaments carry a different fee): one lobby screenshot settles it, and a 5% fee moves the SNG estimate from ≈−8% to ≈−3% ROI.
- **The tournament field is measurably softer than the cash pool.** The hand-history recorder already fits villain profiles [measured]; if 50 freeroll/SC-0.11 tournaments show pool VPIP materially above the 66k-villain-hand cash baseline, the gross-edge input to §2 is too low and the whole arithmetic moves.
- **Tournament tables do not change `tableId` on a balance move** (the client re-renders in place): component 5 collapses from 3–4 days to ~0 and MTTs become as cheap as SNGs.
- **The bot's pre-rake cash edge is bigger than I inferred.** §2 backs it out of +4.6 bb/100 plus an assumed 5–8 bb/100 of rake paid. The rake figure is inferred, not measured — the hand-history recorder's per-hand rake median (~4%) [measured] could be turned into an exact bb/100 in an afternoon, and if the real figure is 12 bb/100 the pre-rake edge is ~17 and the SNG estimate flips to roughly break-even.
- **A single freeroll run completes end-to-end with the stake guard relaxed and nothing else changed** → components 1, 5 and 8 are far cheaper than estimated and the MVP is a week, not three.
