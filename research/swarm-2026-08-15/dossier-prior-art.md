# Prior art

**Date:** 2026-08-15. **Author:** prior-art survey agent, swarm-2026-08-15.
**Scope:** state of the art in poker AI, open-source landscape, and what is realistically portable into a TypeScript/Electron client that must decide in ~1 s on a laptop.
**Supersedes nothing.** Extends `research/botResearch.md` and `research/algo-solver.md`, and **corrects their central assumption** (see §3).

---

## Summary (5 lines)

1. Every superhuman poker system since 2017 is CFR-plus-search; the *expensive* part is always offline, and Pluribus proved the offline part is laptop-scale (~$144 of cloud compute, 2 CPUs at play time) — so the "ship precomputed tables" architecture in `algo-solver.md` is genuinely sound and well-precedented.
2. **But the whole open-source solver ecosystem is two-player, and this bot is not.** Measured on the clean fleet subset: **only 21.2% of live decisions are heads-up**, only **41.8% of flop decisions** are heads-up, and **92.9% of preflop decisions** have ≥2 villains still live. A heads-up postflop table set would address ~16% of the bot's real decision load.
3. The runtime budget is not the constraint and never was: measured `solveMs` is **mean 23.5 ms, p99 59 ms, max 105 ms** over 4,391 live decisions. On a ~1 s deadline the engine uses ~2–6% of it. Roughly 900 ms/decision is unspent. Anything table-driven is free; even a small runtime search is affordable.
4. The highest-leverage portable idea is not postflop solving. It is **more preflop chart slots delivered through the existing pack channel** — preflop is 67.5% of live decisions, the pack already carries weighted (mixed-frequency) range notation, and the shipped chart set has only 17 slots, none of them multiway-shaped.
5. LLMs cannot play poker at a useful level (best frontier model: **−16 ± 3 bb/100** vs GTO Wizard AI over 5,000 hands, arXiv:2603.23660). The "AI poker" hype of 2025–26 is almost entirely benchmark papers showing LLMs losing. Ignore it.

---

## 1. Landmark systems: what each does, what it costs, what is portable

| System | Year | Game | Method | Compute to build | Compute to play | Portable idea |
|---|---|---|---|---|---|---|
| **DeepStack** | 2017 | HUNL | Continual re-solving + deep counterfactual value nets at depth limit | Nets trained offline on millions of randomly generated solved sub-games (GPU) | Re-solve in <5 s on a **gaming laptop with a GTX 1080** | "Value net = learned equity-realization function." Directly analogous to the bot's `realisationFactor` (`shared/poker/decision.ts:606`, `:625`) — that hand-tuned function is a crude DeepStack value net |
| **Libratus** | 2017 | HUNL | Blueprint (MCCFR + abstraction) + **nested safe subgame re-solving** + overnight self-improver patching blueprint holes | **~15 million core-hours** on PSC Bridges | ~1,400 CPU cores live | The self-improver: mine your own played hands for the lines opponents exploit, patch those nodes. This is cheap and maps onto the fleet dataset |
| **Pluribus** | 2019 | 6-max NLHE | Coarse blueprint (MCCFR, 169 preflop buckets + potential-aware postflop clusters) + **depth-limited search with k continuation strategies** | **12,400 core-hours / 8 days / 64-core, <512 GB RAM ≈ $144** | **28 CPU cores, no GPU** | Two ideas: (a) blueprint played *directly* on the first betting round as a pure lookup — exactly the current chart architecture; (b) depth-limited search where leaves are evaluated by picking among ~4 precomputed continuation strategies instead of solving to the end |
| **Slumbot** | 2016–present | HUNL | Pure precomputed CFR lookup, **no runtime search**, disk-indexed by card bucket × betting sequence | Large offline CFR | Trivial — table lookup | The existence proof that a static lookup table with zero runtime search is a strong bot. Also the cautionary tale (below) |
| **ReBeL** | 2020 | HUNL + general | RL+search over **public belief states**; unifies self-play RL with search | Up to **128 machines × 8 GPUs** | GPU inference + search | Conceptually beautiful, operationally irrelevant here |
| **GTO Wizard AI / Ruse** | 2023–26 | HUNL, now 3-way | Deep RL self-play, **solves each spot in real time**, stores no complete strategy | Undisclosed, commercial | Seconds per spot, server-side | Proof that real-time-solving beats static tables: **+19.4 ± 4.1 bb/100 vs Slumbot over 150,000 hands** |

**The single most important comparative fact:** Slumbot is a static precomputed table; GTO Wizard AI beats it by 19.4 bb/100 purely by re-solving live. And a strong *human* found and exploited Slumbot's abstraction seams for double-digit bb/100. So a shipped lookup table has a known, quantified ceiling — roughly "Slumbot-class," which is *far* above any recreational pool but demonstrably beatable by anything adaptive.

Sources: [DeepStack (Science 2017)](https://www.science.org/doi/10.1126/science.aam6960) · [DeepStack PDF](https://poker.cs.ualberta.ca/publications/17science.pdf) · [Amii DeepStack writeup](https://www.amii.ca/updates-insights/deepstack-poker-ai) · [Libratus (Wikipedia)](https://en.wikipedia.org/wiki/Libratus) · [PSC: Bridges-Powered AI Defeats Human Poker Experts](https://www.psc.edu/bridges-powered-ai-defeats-human-poker-experts/) · [Pluribus (Science aay2400)](https://www.science.org/doi/10.1126/science.aay2400) · [Pluribus supplement](https://noambrown.github.io/papers/19-Science-Superhuman_Supp.pdf) · [PSC: Life Isn't Chess—Times Six](https://www.psc.edu/pluribus/) · [Depth-Limited Solving (arXiv 1805.08195)](https://arxiv.org/pdf/1805.08195) · [ReBeL (arXiv 2007.13544)](https://arxiv.org/pdf/2007.13544) · [Meta AI ReBeL blog](https://ai.meta.com/blog/rebel-a-general-game-playing-ai-bot-that-excels-at-poker-and-more/) · [GTO Wizard AI Benchmarks](https://blog.gtowizard.com/gto-wizard-ai-benchmarks/) · [GTO Wizard: Crushing a Top HUNL Poker Bot](https://blog.gtowizard.com/crushing-a-top-hunl-poker-bot/) · [Student of Games (Science Advances)](https://www.science.org/doi/10.1126/sciadv.adg3256)

### DeepStack's number worth remembering
DeepStack beat 11 professionals over 44,000 hands at **+49 bb/100**. That is what "superhuman vs pros" looks like in bb/100 terms, and it calibrates how far below the frontier a heuristic bot at −51.7 bb/100 (current corrected fleet figure) actually is: the gap is ~100 bb/100, and most of it is not solver quality — it is the six stack-offs.

---

## 2. Open-source inventory: licence, quality, usable-or-not

### Research frameworks (offline generation only)

| Project | Licence | Quality | Verdict for this project |
|---|---|---|---|
| [OpenSpiel](https://github.com/google-deepmind/open_spiel) | Apache-2.0 | Battle-tested CFR/MCCFR/CFR+/Deep-CFR; `universal_poker` ACPC game | Usable for *offline* preflop MCCFR with custom stacks. Full NLHE with continuous bet sizing is not directly supported — you get an abstracted tree |
| [RLCard](https://github.com/datamllab/rlcard) | MIT | 3.5k stars; CFR, DMC, NFSP, DQN | **NLHE action space is 6 discrete actions** (fold / check / call / raise-half-pot / raise-pot / all-in) — [rlcard.org/games.html](https://rlcard.org/games.html). This is a research toy, not a source of shippable strategy |
| [PokerRL](https://github.com/EricSteinberger/PokerRL) + [Deep-CFR](https://github.com/EricSteinberger/Deep-CFR) | MIT | Vectorised CFR, cited as one of the most efficient open implementations | Offline only; needs GPUs to be interesting; author inactive |
| [deepstack-leduc](https://github.com/lifrordi/DeepStack-Leduc) | Educational | Leduc hold'em only (6-card toy game) | **Pedagogical only.** Do not confuse "there is open DeepStack code" with "there is open DeepStack for hold'em" — there is not |
| [PokerKit](https://github.com/uoftcprg/pokerkit) | MIT | 99% test coverage, multi-variant, University of Toronto CPRG | Best-in-class *game logic and hand evaluation* reference. Useful as an oracle for validating the TS engine's pot/side-pot/showdown maths |

### Solvers (the ones that could actually produce shippable tables)

| Project | Licence | Status | Note |
|---|---|---|---|
| [b-inary/postflop-solver](https://github.com/b-inary/postflop-solver) | AGPL-3.0 | **Development suspended Oct 2023** (author went commercial) | Still the best free library-shaped solver. Rust, Discounted CFR, programmatic strategy extraction. **AGPL is a real problem for a shipped closed product if you link it — but AGPL does not reach the *data* you generate offline.** Using it as a build-time generator and shipping only the numeric tables is the clean path |
| [bupticybee/TexasSolver](https://github.com/bupticybee/TexasSolver) | AGPL-3.0 | Maintained-ish, GUI + console | Scriptable batch solving, JSON dump. Same AGPL reasoning |
| [JoakimMich/opensolver](https://github.com/JoakimMich/opensolver) | Open | Rust, DCFR, UPI protocol | Easiest to drive from Node |
| [ericgjackson/slumbot2019](https://github.com/ericgjackson/slumbot2019) | Open | The actual Slumbot CFR code | Reference, not a product |

**Every free solver in this list is two-player.** There is no open-source multiway postflop solver. Multiway postflop solving arrived commercially at GTO Wizard in **August 2025 (3-way only)** and multiway *preflop* up to 9 players in **February 2026** — and even they note "post-flop solving remains limited to three players." ([PokerNews Aug 2025](https://www.pokernews.com/news/2025/08/gto-wizard-becomes-even-more-powerful-3-way-postflop-spots-49408.htm), [PokerNews Feb 2026](https://www.pokernews.com/news/2026/02/gto-wizard-launches-multiway-preflop-solver-50550.htm), [GTO Wizard: Introducing Multiway Preflop Solving](https://blog.gtowizard.com/introducing-multiway-preflop-solving/), [GTO Wizard 3-way benchmarks](https://blog.gtowizard.com/gto_wizard_ai_3_way_benchmarks/))

There is also a theoretical caveat GTO Wizard itself flags: in >2-player games Nash equilibria lose their two-player-zero-sum guarantees — if two players switch equilibria, the third is the one who suffers. "Solved multiway" is not the same kind of object as "solved heads-up."

### Benchmarking
[Slumbot's public API](https://www.slumbot.com/) is still live and free, no auth, no signup (confirmed current as of April 2026 write-ups; reference client: [Gongsta/Poker-AI slumbot_api.py](https://github.com/Gongsta/Poker-AI/blob/main/slumbot/slumbot_api.py)). It is **heads-up only**, so it can benchmark ~21% of this bot's decision distribution. Still worth doing — it is the only free absolute yardstick in existence.

---

## 3. The measured constraint that overturns the earlier plan

`research/botResearch.md:69` and `research/algo-solver.md:3` both recommend a heads-up solver-table pipeline as "the realistic ceiling-raiser." I measured how much of the bot's actual decision load that reaches.

Script: **`C:/Users/Krypt/Desktop/pokerai/research/swarm-2026-08-15/prior-art-coverage.mjs`** (run: `node research/swarm-2026-08-15/prior-art-coverage.mjs`). Clean subset only — CrapsCruz713 excluded, `mode === 'assistant'` previews excluded.

```
=== CORPUS ===
hands by user: { Alnsolis: 1061, Caba73: 1174, eranfuh: 488, tnofasho: 39 } total 2762
decision events total: 20766 | assistant previews: 16375 (78.9%) | LIVE: 4391

=== 1. TABLE-ADDRESSABILITY: villains at decision time ===
  villains=1: 929 (21.2%)   villains=2: 727 (16.6%)   villains=3: 656 (14.9%)
  villains=4: 582 (13.3%)   villains=5: 491 (11.2%)   villains=6: 437 (10.0%)
  villains=7: 368 (8.4%)    villains=8: 201 (4.6%)
  HEADS-UP: 929 / 4391 = 21.2%
  seats at table: 2:761  3:763  4:700  5:621  6:517  7:453  8:374  9:202

=== 2. STREET MIX (live decisions) ===
  preflop: 2962 (67.5%)  flop: 661 (15.1%)  turn: 463 (10.5%)  river: 305 (6.9%)
  postflop total 1429; heads-up among those 718 (50.2%)

=== 3. RUNTIME BUDGET (solveMs, live decisions) ===
  n=4391 mean=23.5ms p50=22 p90=43 p99=59 max=105
  >350ms: 0 (0.0%)   >1000ms: 0 (0.0%)

=== 4. EFFECTIVE STACK / SPR SPREAD ===
  effectiveBB p10=34.5 p25=63.5 p50=96 p75=115.5 p90=165 max=358
  <15bb 1.2% | 15-25 5.5% | 25-40 7.4% | 40-60 9.6% | 60-100 36.5% | 100-150 27.3% | >=150 12.5%
  postflop SPR p10=1.17 p50=5.84 p90=22.63

=== 5. OFF-TREE BET SIZING (postflop facing a bet) ===
  facing-bet postflop decisions: 498
  bet/pot p10=0.10 p50=0.43 p90=1.00
  within 25% (geometric) of a solved rung {25,33,50,66,75,100,150}%: 361 (72.5%); OFF-TREE: 137 (27.5%)

=== 6. DISTINCT NODE KEYS TOUCHED ===
  distinct (street,position,villains,context) keys: 236  (preflop: 130)
  positions: BTN 1177, BB 827, SB 632, UTG 569, CO 444, HJ 397, LJ 176, UTG1 150, UTG2 19

=== 7. LOW-SPR SPOTS ===
  postflop decisions at SPR<=2: 266 (18.6% of postflop)
  decisions facing >=20bb to call: 157 (3.6% of all live decisions)

=== 8. PREFLOP CONTEXT MIX ===
  villain-agg (limp/other) | 4+way: 1348 (45.5%)
  vs open/raise      | 4+way:  972 (32.8%)
  vs open/raise      | 3-way:  145 (4.9%)
  villain-agg        | 3-way:  131 (4.4%)
  vs open/raise      | HU:      71 (2.4%)
  unopened (RFI)     | 4+way:   70 (2.4%)
  villain-agg        | HU:      54 (1.8%)
  unopened (RFI)     | HU:      48 (1.6%)
  vs 3bet | HU 38 (1.3%) · 3-way 32 (1.1%) · 4+way 26 (0.9%)
  unopened (RFI)     | 3-way:   27 (0.9%)
  preflop decisions with >=2 villains live: 2751 (92.9% of preflop)
```

Supplementary run (postflop villains by street):

```
POSTFLOP villains: 1→718 (50.2%)  2→392 (27.4%)  3→196 (13.7%)  4→81 (5.7%)
                   5→32 (2.2%)    6→7 (0.5%)     7→3 (0.2%)
flop  n=661  HU=41.8%
turn  n=463  HU=54.0%
river n=305  HU=63.0%
```

### What these numbers mean for portability

- **A heads-up postflop table set covers 718 / 4,391 = 16.4% of live decisions.** Extending to 3-way (the commercial frontier, no free implementation) reaches 718+392 = 1,110 / 1,429 = **77.7% of postflop** decisions but still only 25% of all decisions. The flop — where postflop money is decided — is **58.2% multiway**.
- **Preflop is 67.5% of live decisions** and is the one place where free multiway strategy exists (published multiway charts, and preflop MCCFR is tractable to run yourself). It is also the only place the shipping delivery channel reaches today.
- **`solveMs` p99 = 59 ms.** The ~1 s deadline is not a constraint on anything discussed here. Equity Monte-Carlo already runs at 12,000 iterations (`shared/poker/equity.ts:93`) and still finishes in tens of ms. There is roughly **900 ms of unused compute per decision** — enough for a genuine depth-limited search, or 10–50× more MC samples, or MC against modelled ranges.
- **Off-tree bet sizing is 27.5%** of facing-bet spots — worse than the 10–15% one would hope for, and the p10 of bet/pot is 0.10 (min-bets and dribbles that no solver tree contains). Any table lookup needs a well-designed fallback for a quarter of postflop bet-facing spots, and `botResearch.md:30`'s "round geometrically" advice is confirmed necessary, not optional.
- **Stack depth is genuinely spread**: 36.5% at 60–100bb, 27.3% at 100–150bb, 12.5% ≥150bb. That is at least 3 stack-depth table families, not one.
- **236 distinct node keys** touched by real traffic (130 preflop). That is a small enough universe that hand-curated coverage is feasible — you do not need to solve the whole game, you need to cover 236 keys.

---

## 4. Precomputed / abstracted strategy: how it compresses, and whether the channel exists

The compression story in `algo-solver.md` §1–§4 is accurate and I found nothing to contradict it: 22,100 flops → 1,755 suit-isomorphic → a probability-weighted 25/49/85/184-flop subset; 1,326 combos → 8–16 hand-class buckets; uint8-quantised frequencies; single-digit MB. That is real and well-established practice ([GTO Wizard: poker subsets and abstractions](https://blog.gtowizard.com/poker-subsets-and-abstractions/)).

**What I checked that the earlier docs did not: whether this project's delivery channel can actually carry it.**

The strategy pack is implemented at `shared/poker/charts.ts:190-216` (`applyStrategyPack` / `strategyPackVersion`) and fetched at `electron/system/license.ts:414-440` (`ensureStrategyPack` → POST `strategy`). Findings:

- **Payload shape is `Record<string, string>` — chart-slot key → range *notation string*, each capped at 2,000 chars** (`charts.ts:200`). Every entry must parse to a non-empty range or that one slot silently falls back to the shipped value (`charts.ts:201-205`). Failure is quiet by design; the shipped charts carry on.
- **Mixed frequencies ARE deliverable.** `parseRange` supports a `:0.5` weight suffix per token (`shared/poker/ranges.ts:68-100`), explicitly commented as being for mixed strategies. So solver-derived mixed preflop frequencies can ship *today* with no protocol change.
- **There are only 17 chart slots** (`charts.ts:240`–`:326`): `rfi:SB`, `rfi:{behind}`, `vsr:{BB,SB,IP,OOP}:{3b-value,3b-bluff,call}`, `vs3b:4b`, `vs3b:call`. All two-player-shaped. **Nothing for limped pots, multiway cold-calls, squeezes, isolation raises, or stack-depth variants** — and §8 above says limp/multiway spots are 45.5% of preflop decisions.
- **The channel cannot carry postflop bucket tables at all.** It carries range notation, not numeric arrays. Delivering `postflop.bin` would need a new payload type on both client and server.

So the framing in the assignment — "precomputed tables ARE a viable delivery mechanism" — is **half right and worth being precise about**: a *preflop chart pack with mixed frequencies* is deliverable today with zero protocol work; a *postflop strategy table* needs a new channel. Given §3's numbers, that split falls exactly the right way round.

**Is "solver preflop chart + postflop heuristic" the practical ceiling for a client-side bot?** For a heads-up bot, no — a shipped postflop table would beat a heuristic and Slumbot proves a static table alone is strong. For *this* bot, playing 6–9 handed against a recreational free-play pool, it is close to the ceiling for the effort available, because the postflop half of the problem is multiway and the free world has no multiway postflop solver to derive tables from. The realistic upgrade above "heuristic" postflop is not tables — it is **using the 900 ms of unused budget** for better equity estimation (vs modelled ranges, with equity-realization correction), which the engine already has scaffolding for at `shared/poker/decision.ts:606-640`.

---

## 5. LLMs and the 2025–26 hype

Two independent 2026 benchmarks, both worth citing when someone proposes "just ask a model":

- **GTO Wizard Benchmark** (arXiv:2603.23660, 24 Mar 2026): public HUNL API with AIVAT variance reduction, 5,000 hands per model. Best result was **GPT-5.3 Extra-High reasoning at −16 ± 3 bb/100**; GPT-5.4 XH −17.8 ± 3.7; Claude Opus 4.6 −20.4 ± 8.6; Gemini 3.1 Pro −30.8 ± 4.5. **No LLM won.** ([paper](https://arxiv.org/html/2603.23660v1), [leaderboard](https://gtowizard.com/benchmark), [PokerNews coverage](https://www.pokernews.com/news/2026/04/gto-wizard-ai-outperforms-gpt-5-and-grok-4-in-new-benchmark-51020.htm))
- **PokerBench** (arXiv:2501.08328): 11,000 GTO-labelled scenarios (1,000 preflop / 10,000 postflop). GPT-4 scored **53.55% action accuracy** — near coin-flip on a benchmark where the correct answer is known. Fine-tuning helps but the paper concludes supervised fine-tuning alone is insufficient. ([arXiv](https://arxiv.org/abs/2501.08328))
- **PokerSkill** (arXiv:2605.30094) is the most favourable recent result and it still reports **−57 ± 21 to −87 ± 64 mbb/hand** losses, i.e. a 49–61% reduction in losing, not a win.

For calibration: the bot's own corrected fleet figure is −51.7 bb/100 with CI95 ±146. An LLM at −16 bb/100 heads-up is *better than the current bot's point estimate* — but it needs seconds of frontier-model inference per decision, costs money per hand, is heads-up-only in that benchmark, and cannot run client-side. Not portable. The honest read is: LLM poker is a benchmark genre, not a technology to adopt.

---

## 6. The free-bot bar: what "best free poker bot in the world" actually has to clear

This is thinner than it sounds, and the bar is low.

- **[dickreuter/Poker](https://github.com/dickreuter/Poker)** ("DeeperMind"), GPL-3.0, 2.4k stars, 649 commits — the most prominent free full-stack poker bot. OpenCV table scraping on PartyPoker/PokerStars/GGPoker; decisions from **Monte-Carlo equity + a genetic algorithm over threshold parameters**. It publishes **no measured winrate at all** — the docs only advise collecting 2,000–5,000 hands before drawing conclusions. Architecturally this is the same class as Krypt Poker+ (scrape + MC equity + tuned thresholds), and arguably less sophisticated (no charts, no equity realization, no mixing).
- **OpenHoldem** — the long-standing free scriptable bot framework. It is an *engine for other people's rules*; strength is entirely whatever formula file you load.
- **Free trainers, not bots** — [LibreGTO](https://libregto.com/), [GTO Gecko free tier](https://gtogecko.com/blog/free-gto-resources), TexasSolver. These raise the strategy *knowledge* floor but none of them plays.
- **Free playable strong bots:** Slumbot (heads-up only, free API) is the only genuinely strong free bot in existence, and it does not play 6-max.

**Conclusion on the bar:** there is no free 6-max bot with a published winrate. The competitive claim "best free poker bot" is currently **unfalsifiable in either direction** because no one in the free tier publishes numbers. The differentiators available are (a) actually measuring and publishing a winrate on a defined pool, (b) mixed-frequency chart play rather than fixed thresholds, (c) equity realization, (d) not spewing stacks. The bot already has (b) and a crude (c). Notably: **the fleet dataset itself is the rarest asset here** — 2,762 clean hands with per-decision equity/requiredEquity is more measurement than any free bot project publishes.

---

## 7. Realistic assessment: weeks vs. research team

### Adoptable in weeks (high confidence)
1. **Extend the pack chart-slot set to multiway/limped preflop contexts.** New slots for limped-pot iso ranges, multiway cold-call, squeeze, and BvB. Touches 45.5% of preflop decisions (= 30.7% of all live decisions) and needs **zero protocol change** — `applyStrategyPack` already accepts arbitrary keys, and `parseRange` already accepts `:0.5` weights. Server-side only after the client learns the new keys. This is the single best effort-to-coverage ratio in this dossier.
2. **Spend the idle 900 ms.** `solveMs` p99 is 59 ms against a ~1 s budget. Raise MC iterations, and more importantly run MC **against a modelled villain range rather than random hands**, and add nut-potential tracking. Pure compute, no new data, no new dependency.
3. **Geometric bet-size rounding + an explicit off-tree path.** 27.5% of facing-bet spots are >25% (geometric) from any standard solver rung; whatever strategy source is used, that fraction must degrade gracefully.
4. **Benchmark against Slumbot's free API.** Heads-up only (21.2% of the distribution) but it is the only absolute yardstick that exists, it is free, and it converts "we think it's break-even" into a number.
5. **The Libratus self-improver idea, cheaply.** Mine the fleet dataset for the node keys where the bot loses most, and patch those specific keys. Only 236 distinct node keys are touched by real traffic — this is a tractable, finite list.

### Months, with real risk
6. **Offline heads-up postflop table generation** via `postflop-solver` or `TexasSolver` (AGPL — generate offline, ship only the numbers). Real engineering: Rust build pipeline, bucket scheme that must be *identical* offline and online, a new numeric pack payload, plus a validation harness. **Payoff is capped at ~16% of live decisions**, and mostly on the streets where less money moves. Given §3, this should rank *below* items 1–5, which reverses the recommendation in `botResearch.md:69`.
7. **A depth-limited search using k continuation strategies** (the Pluribus idea). Affordable in 900 ms. But it needs a value estimator at the leaves, which is either a solver-derived table (see 6) or the existing heuristic — in which case the search mostly amplifies whatever bias the heuristic has.

### Needs a research team (do not attempt)
8. Anything ReBeL/DeepStack-shaped: neural value networks, continual re-solving, public belief states. GPU training, months of work, and the deployment target is a laptop.
9. **A multiway (4+ player) postflop solver.** GTO Wizard shipped 3-way in Aug 2025 and explicitly says >3 players is unsolved for postflop. This is at the commercial research frontier; it is not a side project.
10. Training an LLM to play. See §5.

---

## 8. Confident vs. speculation

**Confident (measured or directly cited):**
- All compute figures in §1 (each cited to the primary paper or the supercomputing centre that ran it).
- Every number in §3 — computed from the clean fleet subset by `prior-art-coverage.mjs`, reproducible.
- Pack channel mechanics in §4 — read directly from `charts.ts:190-216`, `charts.ts:200`, `ranges.ts:68-100`, `license.ts:414-440`.
- rlcard's 6-action NLHE space (from rlcard's own docs), licences as stated on the repos.
- LLM benchmark numbers in §5.
- That no free open-source multiway postflop solver exists (searched; found none; GTO Wizard's own commercial announcements confirm 3-way is the 2025–26 frontier).

**Speculation / judgement (flagged as such):**
- That extending preflop chart slots is the highest-EV intervention. The coverage arithmetic is solid; the *EV per covered decision* is unmeasured. It is possible the current limped-pot heuristic is already fine and the money is entirely in the six stack-offs (which the corrected fleet analysis argues).
- The "practical ceiling" claim in §4. Reasoned, not measured.
- That 900 ms of extra MC compute converts to bb/100. More samples reduce variance in the equity estimate, but the fleet data shows postflop −EV calls are only 3.3% — the fold model is already calibrated, so better equity precision may buy very little. **This is the strongest counter-argument to item 2 and should be tested before it is built.**
- Whether AGPL-generated tables are legally clean to ship. My reading (offline generator, ship only data) is the standard one, but this is not legal advice and the project ships a licensed commercial product.

**Could NOT determine:**
- **The `villains` field's exact semantics preflop.** At preflop decision time `villains` appears to count opponents still live/yet to act, not opponents who will see a flop — so the "4+way preflop" figures (45.5% / 32.8%) likely overstate genuine multiway *pots*. The postflop figures (flop 58.2% multiway) are the trustworthy ones and I have anchored the argument on those. Someone should confirm the field's definition in `electron/system/autopilot.ts` before quoting §8's preflop way-counts externally.
- **GTO Wizard AI's actual compute cost per solve**, and Ruse's architecture — commercial, undisclosed.
- **Whether Slumbot's API rate limits permit a meaningful benchmark run** (thousands of hands). Not tested.
- **Any published winrate for a free 6-max bot.** I searched and found none. If one exists it is not indexed.
- **Whether the hornbotv2 server's `strategy` endpoint validates or caps the number of chart keys.** I only read the client side; the server repo was not in scope.

---

## 9. Reproduction

```
node C:/Users/Krypt/Desktop/pokerai/research/swarm-2026-08-15/prior-art-coverage.mjs
```

Reads the four clean exports in `C:/Users/Krypt/Desktop/data/` (CrapsCruz713 hard-excluded at the file-filter level), drops `mode === 'assistant'` previews, and prints §3 verbatim. Runtime a few seconds; ~34 MB of JSON parsed. **Do not open those files with a file-reading tool.**

---

## Sources

[Science aay2400 (Pluribus)](https://www.science.org/doi/10.1126/science.aay2400) · [Pluribus supplement](https://noambrown.github.io/papers/19-Science-Superhuman_Supp.pdf) · [PSC Pluribus](https://www.psc.edu/pluribus/) · [Science aam6960 (DeepStack)](https://www.science.org/doi/10.1126/science.aam6960) · [DeepStack PDF](https://poker.cs.ualberta.ca/publications/17science.pdf) · [Amii DeepStack](https://www.amii.ca/updates-insights/deepstack-poker-ai) · [Libratus (Wikipedia)](https://en.wikipedia.org/wiki/Libratus) · [PSC Bridges/Libratus](https://www.psc.edu/bridges-powered-ai-defeats-human-poker-experts/) · [CMU: Upping the Ante](https://csd.cmu.edu/news/upping-the-ante-top-poker-pros-face-off-vs-artificial-intelligence) · [ReBeL (arXiv 2007.13544)](https://arxiv.org/pdf/2007.13544) · [Meta ReBeL blog](https://ai.meta.com/blog/rebel-a-general-game-playing-ai-bot-that-excels-at-poker-and-more/) · [Depth-Limited Solving (1805.08195)](https://arxiv.org/pdf/1805.08195) · [Deep CFR (1811.00164)](https://arxiv.org/pdf/1811.00164) · [ESCHER (2206.04122)](https://arxiv.org/pdf/2206.04122) · [Student of Games](https://www.science.org/doi/10.1126/sciadv.adg3256) · [GTO Wizard Benchmark (2603.23660)](https://arxiv.org/html/2603.23660v1) · [GTO Wizard benchmark leaderboard](https://gtowizard.com/benchmark) · [GTO Wizard AI Benchmarks blog](https://blog.gtowizard.com/gto-wizard-ai-benchmarks/) · [GTO Wizard: Crushing a Top HUNL Poker Bot](https://blog.gtowizard.com/crushing-a-top-hunl-poker-bot/) · [GTO Wizard: subsets & abstractions](https://blog.gtowizard.com/poker-subsets-and-abstractions/) · [GTO Wizard 3-way benchmarks](https://blog.gtowizard.com/gto_wizard_ai_3_way_benchmarks/) · [GTO Wizard: multiway preflop](https://blog.gtowizard.com/introducing-multiway-preflop-solving/) · [PokerNews: 3-way postflop (Aug 2025)](https://www.pokernews.com/news/2025/08/gto-wizard-becomes-even-more-powerful-3-way-postflop-spots-49408.htm) · [PokerNews: multiway preflop (Feb 2026)](https://www.pokernews.com/news/2026/02/gto-wizard-launches-multiway-preflop-solver-50550.htm) · [PokerNews: LLM benchmark](https://www.pokernews.com/news/2026/04/gto-wizard-ai-outperforms-gpt-5-and-grok-4-in-new-benchmark-51020.htm) · [PokerBench (2501.08328)](https://arxiv.org/abs/2501.08328) · [PokerSkill (2605.30094)](https://arxiv.org/pdf/2605.30094) · [PokerGPT (2401.06781)](https://arxiv.org/pdf/2401.06781) · [OpenSpiel](https://github.com/google-deepmind/open_spiel) · [RLCard](https://github.com/datamllab/rlcard) · [RLCard games/action spaces](https://rlcard.org/games.html) · [RLCard paper (1910.04376)](https://arxiv.org/pdf/1910.04376) · [PokerRL](https://github.com/EricSteinberger/PokerRL) · [Deep-CFR](https://github.com/EricSteinberger/Deep-CFR) · [DeepStack-Leduc](https://github.com/lifrordi/DeepStack-Leduc) · [PokerKit](https://github.com/uoftcprg/pokerkit) · [PokerKit paper (2308.07327)](https://arxiv.org/pdf/2308.07327) · [postflop-solver](https://github.com/b-inary/postflop-solver) · [wasm-postflop](https://github.com/b-inary/wasm-postflop) · [desktop-postflop](https://github.com/b-inary/desktop-postflop) · [TexasSolver](https://github.com/bupticybee/TexasSolver) · [opensolver](https://github.com/JoakimMich/opensolver) · [slumbot2019](https://github.com/ericgjackson/slumbot2019) · [Slumbot API client](https://github.com/Gongsta/Poker-AI/blob/main/slumbot/slumbot_api.py) · [dickreuter/Poker](https://github.com/dickreuter/Poker) · [LibreGTO](https://libregto.com/) · [GTO Gecko free resources](https://gtogecko.com/blog/free-gto-resources)
