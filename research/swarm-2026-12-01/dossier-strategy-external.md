# External strategy and poker-AI dossier — swarm 2026-12-01

Scope: web research only, mapped onto the chart + equity/EV engine. Every external claim has a URL. Anything I could not source is marked **UNSOURCED**. Numbers I derived by arithmetic from sourced inputs are marked **derived**. Code facts were read from `shared/poker/charts.ts` and `STRATEGY.md` (2.5.0 text); verify against the current build before acting.

Evidence scale used below:
- **Strong** — solver output or peer-reviewed result, reproduced by at least two independent sources, or pure arithmetic.
- **Moderate** — one primary source (solver vendor study, database study with a described population), or solver output for a rake structure milder than ours.
- **Weak** — coaching content, a nodelocked hypothetical, or a dataset with no disclosed sample size.

## 0. What matters most

1. **The big blind chart is blind to who raised and how much.** `vsRaiseCharts` keys the BB on `vsr:BB` only; the raiser's seat is used for IP/OOP and nothing else, and no raise size is passed in. The default BB range is about 26.8% call + 5.0% 3-bet = 31.8% against every opener and every size (derived from the notation in `STRATEGY.md`). Solver output at a *milder* rake (5%, 4bb cap, 2.5bb opens) defends 18.3% vs UTG, 21.4% vs LJ, 25.6% vs HJ, 31.4% vs CO, 41.3% vs BTN ([gtopreflop.com](https://gtopreflop.com/posts/big-blind-defense)). The bot over-defends against early seats and the call range does not shrink as the raise grows, which is exactly the measured ">3.5bb" leak.
2. **The 83% fold-to-3-bet is structural, and may not be the leak it looks like.** `VS3B_FOUR_BET` + `VS3B_CALL` is one fixed set of about 53 combos whatever seat opened. Against a 49.3% button open that is a 92% fold; against a 21% hijack open, 81% (derived). A solver's best response to a raiser who never bluffs is to fold about 82% ([GTO Wizard](https://blog.gtowizard.com/how-to-adjust-when-villain-has-no-bluffs/)), so against a value-only pool the fold rate is defensible. The avoidable cost is in how much is risked before the 3-bet arrives, and in treating every 3-bettor as the same 4% range.
3. **The rake here is effectively uncapped at every stake the bot plays.** The published table has 7% with caps of 16bb (0.01/0.02), 15bb (0.05/0.10), 12.5bb (0.10/0.20) and 10bb (0.25/0.50) at 5+ players ([PokerListings, Stake.us card-room rules](https://www.pokerlistings.com/poker-sites/stake-us-poker/stake-us-poker-rakeback)). Vendor "NL50 rake" solutions assume 5% with a 4bb cap ([GTO Wizard](https://blog.gtowizard.com/status-and-info-about-our-solutions/)). Every published solver range is therefore an upper bound on how wide this bot should call.
4. **Public mass-data with a disclosed sample size is nearly absent.** The bot's own 66k villain-hand profile is larger than anything I could find in the open. Treat external "population" claims as hypotheses to test on the fleet data, not as facts.

## 1. Rake-adjusted preflop

### R1. Index big-blind defence by opener seat and raise size
- **Sources.** Solver defence by opener at 5%/4bb cap, 2.5bb opens: call/3-bet of 14.6/3.6 (UTG), 16.8/4.5 (LJ), 19.6/5.9 (HJ), 23.8/7.7 (CO), 29.8/11.5 (BTN), 33.8/16.2 vs a 3bb SB open ([gtopreflop.com](https://gtopreflop.com/posts/big-blind-defense)). Size effect: vs a button min-raise the BB folds 36%, vs 3bb about 67%; vs LJ 60% and 82%; the 3-bet share stays flat so the whole change is the call range ([bluffaces.com](https://bluffaces.com/articles/how-to-defend-from-the-big-blind/), no rake modelled). In raked 100NL solves the BB folds about 50% more often to a 50% larger raise, and calls a min-raise only about 60% as often as in the unraked game ([GTO Wizard, raise sizing](https://blog.gtowizard.com/preflop-raise-sizing-examining-2-key-factors/)). With 10% rake capped at 2bb and a 5bb open, the BB never calls: 3-bet or fold ([GTO Wizard, multiway preflop](https://blog.gtowizard.com/introducing-multiway-preflop-solving/)). NL50 vs NL500 rake alone moves the BB fold vs LJ from 59% to 62% ([GTO Wizard, rake](https://blog.gtowizard.com/rake-rakeback-explained-optimize-your-poker-earnings/)). Hands to drop first vs early seats: QJo, KJo, QTo, A9o, K2s, Q7s ([Upswing podcast transcript](https://static.libsyn.com/p/assets/8/6/c/1/86c1d025baefcdc3e55e3c100dce7605/How-to-Beat-the-Rake.srt)).
- **Evidence.** Strong on direction (three independent sources agree). Moderate on exact widths: none of them solves 7% uncapped, and all assume a solver-width opener where this pool opens tighter (PFR 12).
- **Targets.** BB flat-defend vs raises above 3.5bb; also the unmeasured over-defence vs early seats.
- **Conflict.** Partial, with "rake-aware pot-odds pricing (measured worse)". The new argument: this is not a rake term in the EV formula. It is a chart tier taken from solver output, aimed at a leak already measured in the field, and it can be judged by replaying the recorded BB-flat hands rather than by the simulator.
- **Price table (derived, heads-up, 7% on the final pot, no further betting).** Required equity to call from the BB: 2bb open 23.9%, 2.5bb 29.3%, 3bb 33.1%, 3.5bb 35.8%, 4bb 38.0%, 5bb 41.0%. At an out-of-position realisation of about 0.7 (the 60–75% band is from a weak source, [GTO Gecko](https://gtogecko.com/blog/poker-equity-explained)) the raw equity needed is about 34 / 42 / 47 / 51 / 54 / 59%.
- **Engine expression.** `vsRaiseCharts(hero, raiser, seats, blindDefence, raiseBB)`: BB call tier = seat tier (opener's players-behind) + size tier (≤2.2, ≤2.8, ≤3.5, ≤4.5, >4.5bb). Starting widths, to be validated by replay, **derived** by shaving the 5%-rake solver calls about 10–15% for 7% rake: vs 2.5bb call about 13–15% (early), 20% (CO), 26% (BTN); multiply by about 0.6 at 3–3.5bb; at 4bb and above keep pairs and suited broadways only; above 4.5bb, value 3-bet or fold. Offsuit broadways and A8o–AJo leave first.

### R2. Do not widen the BB because the SB came along
- **Sources.** "Monkey in the middle is not strong"; BB should not defend much wider after an SB call; BB's squeezes become linear and top-heavy ([GTO Wizard, 10 multiway tips](https://blog.gtowizard.com/10-tips-multiway-pots-in-poker/); [GTO Wizard, two callers](https://blog.gtowizard.com/playing-in-position-against-two-callers/)). Multiway from the BB, tighten and prefer hands that do not share cards with the raiser's range (65o, 53s over JTo) ([Upswing transcript](https://static.libsyn.com/p/assets/8/6/c/1/86c1d025baefcdc3e55e3c100dce7605/How-to-Beat-the-Rake.srt)).
- **Evidence.** Moderate. **Targets.** Multiway pots; BB flat leak. **Conflict.** None.
- **Engine expression.** With one or more callers already in, BB uses the same size tier, removes dominated offsuit broadways, keeps pairs and suited connected hands.

### R3. Price the response to a 3-bet instead of using one fixed continue range
- **Sources.** Solver baseline, CO vs BTN 3-bet to 7.5bb: fold 52.3%, 4-bet about 19%, call the rest ([GTO Wizard, Punish the Unstudied](https://blog.gtowizard.com/punish-the-unstudied-preflop-mistakes-sizing-tells/)). Best response to a never-bluffing raiser: fold rate roughly doubles, 40% to 82%, and the hands that continue are the ones that can outdraw a value range, not bluff-catchers ([GTO Wizard](https://blog.gtowizard.com/how-to-adjust-when-villain-has-no-bluffs/)). The BB is "heavily under-3-bet" in mass data, so over-folding to it is the exploit; no sample size given ([GTO Wizard, 3 leaks](https://blog.gtowizard.com/the_3_biggest_leaks_killing_your_winrate/)).
- **Evidence.** Moderate (one vendor, nodelocked hypothetical for the 82%).
- **Targets.** Open-then-fold to 3-bets.
- **Conflict.** Touches "opponent labels driving range width (inert)". The new argument: the input is the 3-bettor's measured 3-bet frequency feeding a price comparison, not a label resizing a chart.
- **Engine expression.** 3-bettor range = posterior on their observed 3-bet rate, shrunk to the pool prior (few observations, so the prior dominates at first). Continue when equity vs that range × realisation (in/out of position) beats the price, including the 4-bet option for QQ+/AK. Report the fold rate per opening seat, not pooled: a pooled 83% hides a 92% button and a 61% full-ring UTG (derived).
- **Caveat.** If the pool's 3-bets really are QQ+/AK, this change mostly confirms the folds. Pairs have about 35% raw equity against QQ+/AK because AK is nearly half that range — **UNSOURCED**, compute in the engine. The saving then comes from R4, not from calling more.

### R4. Make the open size depend on seat: small early, larger late
- **Sources.** Raked 100NL solves: "the case for small raises in early position is compelling" as a hedge against 3-bets and cold-calls; raise size barely changes in-position players' VPIP in the raked game; on the button larger opens gain, especially under no-flop-no-drop, for both the strongest and the weakest opens ([GTO Wizard, raise sizing](https://blog.gtowizard.com/preflop-raise-sizing-examining-2-key-factors/)). Vendor default sizes: 2x early, 2.3x CO, 2.5x BTN, 3x SB ([GTO Wizard](https://blog.gtowizard.com/status-and-info-about-our-solutions/)). Same source warns that against casual players who call often and 3-bet rarely, a larger, stronger opening range may be the better exploit.
- **Evidence.** Moderate. **Targets.** Open-then-fold to 3-bets (each fold costs the open size).
- **Conflict.** None; "bigger iso-raise sizes" concerned limpers, not first-in opens.
- **Engine expression.** `openSizeBB = [2.0–2.2 for 3+ behind, 2.3 CO, 2.5–3.0 BTN, 3.0 SB]`. Expected gain is small: about 0.5–1 bb/100 on the fold-to-3-bet line (**derived**, assuming 20% opens, 10% 3-bet, 83% fold). Run it in the paired simulator before the field; the BB will call the small size more, which sends more pots to the +33 bb/100 postflop game.

### R5. Button and cutoff: fewer flats, value 3-bets gated on equity
- **Sources.** NL50 solve: button flats 4% vs a UTG 2.5bb open (6% at NL500), because winning preflop avoids rake entirely under no-flop-no-drop ([GTO Wizard](https://blog.gtowizard.com/c-betting-as-the-oop-preflop-raiser/)). CO vs LJ on a no-flop-no-drop site: raise 9%, call 1.4% ([GTO Wizard, rake](https://blog.gtowizard.com/rake-rakeback-explained-optimize-your-poker-earnings/)). Button vs hijack at high rake: 3-bet 9.2%, call 4.3% ([Upswing transcript](https://static.libsyn.com/p/assets/8/6/c/1/86c1d025baefcdc3e55e3c100dce7605/How-to-Beat-the-Rake.srt)). In-position players VPIP 25–35% fewer hands in raked games, mostly by calling less ([GTO Wizard, raise sizing](https://blog.gtowizard.com/preflop-raise-sizing-examining-2-key-factors/)). Against players who under-4-bet, 3-bet more linearly ([GTO Wizard](https://blog.gtowizard.com/punish-the-unstudied-preflop-mistakes-sizing-tells/)).
- **Evidence.** Strong that flats shrink with rake; weak that value 3-bets should widen in *this* pool.
- **Targets.** Cold-calling; multiway pots.
- **Conflict.** Yes, with "3-bet bluffing (pool does not fold)". The new argument: no fold equity is assumed. A 3-bet is made only when equity against the opener's *calling* range exceeds 50%. Against a 12% opener that calls three times in four, this adds almost nothing; against the wider late-position openers it adds AQ, TT, 99, AJs.
- **Engine expression.** The button flat is about 10.2% today (derived); cut toward 5–6% by dropping the offsuit and weakest suited flats. Add `threeBetValue(hand) = equity(hand, openerRange × continueFrac) > 0.5`, the same gate the memory note says preflop raises lack.

### R6. Small blind: leave it
- **Sources.** Solver SB vs BTN at 5%/4bb: 11.5% 3-bet, 4.7% call ([gtopreflop.com](https://gtopreflop.com/posts/big-blind-defense)). With rake and no ante the SB should 3-bet or fold ([Card Player](https://www.cardplayer.com/cardplayer-poker-magazines/1632969-acr-poker-39-1/articles/1633660-more-rake-is-not-better-for-a-wider-range)).
- **Evidence.** Moderate. The bot's SB flat is about 5.9% (derived), close to the solver's 4.7%.
- **Engine expression.** No change beyond the same size tier as R1. Low priority.

### R7. Buy one offline raked, nodelocked preflop solve for the real rake structure
- **Sources.** Custom multiway preflop solving up to 9 players with a custom rake structure, custom open sizes and nodelocking exists as a product; in the vendor's own example, nodelocking the opener to a realistic range changed the BB's answer to "never call" ([GTO Wizard](https://blog.gtowizard.com/introducing-multiway-preflop-solving/)). Price quoted there: $229–$359 per month.
- **Evidence.** Moderate that the tool does this; none yet that its output beats the current charts.
- **Targets.** All three preflop leaks at once.
- **Conflict.** Partial, with "chart-width tuning (flat)" and "integrating a solver (rejected)". The new argument: this is offline, one-off, shipped as ranges through the existing strategy pack, and it is a best response to the measured pool (PFR 12, 25% fold to 3-bet), not a GTO chart and not a width dial.
- **Caveats.** Licence terms for redistributing derived ranges to fleet users: **UNSOURCED**, read them before shipping. Holdem Resources Calculator is the usual alternative; price and rake features **UNSOURCED** here.
- **Engine expression.** Export per-node 169-hand frequencies for 6-max and 9-max at 7% / no-flop-no-drop; load as pack slots.

## 2. Exploiting a tight-passive pool

What is supported by data with a described population:
- **River bets are under-bluffed at every size, even by 500NL–10kNL professionals (2025 data, total sample not disclosed).** Heads-up bluff share vs solver: 12% vs 18% (small), 16% vs 25% (40–59% pot), 19% vs 30% (60–89%), 22% vs 33% (pot), 25% vs 37% (overbet). Still multiway on the river: block bets 7% vs 18%, half pot 9% vs 25% ([Upswing](https://upswingpoker.com/3-cash-game-exploits-regs-backed-by-data/)).
- **Out-of-position callers over-fold turns** after the flop checks through: 6–11 points too many vs a delayed c-bet, 7–10 points vs a turn probe (same source, same population).
- **Fold to c-bet by street, NL10, about 400k hands, one forum poster:** 45% flop, 34% turn, 37% river ([Two Plus Two, via search summary](https://forumserver.twoplustwo.com/15/poker-theory-amp-gto/fold-c-bet-betting-frequency-1777835/); page itself not fetched).

What is folklore or assumption-based:
- "Micro-stakes turn probes are 56% unmade hands" cites mass data with no stake range or sample, and the rest of that article is nodelocked assumptions ([GTO Wizard](https://blog.gtowizard.com/calling-down-the-over-bluffed-lines-in-lower-limits/)). It describes a 5NL Zoom pool that bets draws; do not import it into a pool with a 23% WTSD without checking.
- Limp handling: I found **no** dataset with limp-fold or limp-call rates. Everything on isolating limpers is **UNSOURCED** coaching advice. The fleet's own finding (limpers are price-elastic, small gain) outranks it.
- Steal frequency vs tight blinds: **UNSOURCED**. Arithmetic only: a 2.5bb button open needs the blinds to fold 62.5% of the time to profit with any two cards, a 2bb open 57% (derived). Solver blinds fold about 49% combined at 5% rake (derived from [gtopreflop.com](https://gtopreflop.com/posts/big-blind-defense)). Measure the pool's combined fold-to-steal before touching anything; global width tuning already measured flat.

### R8. Treat raises and multiway river bets as value until shown otherwise
- **Sources.** Upswing data above; never-bluffer best response ([GTO Wizard](https://blog.gtowizard.com/how-to-adjust-when-villain-has-no-bluffs/)); multiway stack-off ranges tighten and bluff-catchers lose value ([GTO Wizard](https://blog.gtowizard.com/10-tips-multiway-pots-in-poker/)).
- **Evidence.** Moderate (a tougher pool than ours under-bluffs by 6–16 points; a passive pool should be no better, which is an inference).
- **Targets.** The villain range ignoring raise size; stack-off losses.
- **Conflict.** Possible, with "trap awareness (negative)". The new argument: trap awareness discounted hero's equity when villains were *passive*. This conditions on an aggressive action and its size, which is what the range model currently throws away.
- **Engine expression.** In the villain betting/raising range, scale the bluff share to a prior of about 0.6× the balanced share (the Upswing ratio), lower multiway, then fit it from the fleet's showdowns (R10). One-pair hands facing a turn or river raise continue only with outs to beat value.

### R9. Bet more often and smaller for value against a pool that folds before showdown
- **Sources.** Against a never-bluffer the solver's own bet frequency rises from 67% to 100%, because the rest of villain's range only calls or folds and a raise is an easy fold ([GTO Wizard](https://blog.gtowizard.com/how-to-adjust-when-villain-has-no-bluffs/)).
- **Evidence.** Weak (one nodelocked spot). The link to a 23% WTSD pool is my inference, **UNSOURCED**.
- **Targets.** Protects the +33 bb/100 postflop edge; no measured leak.
- **Conflict.** Overlaps the shipped value-bet tolerance; not new enough to rank high.

## 3. Multiway postflop

### R10 (multiway). Check more, bet smaller, weight nut potential, share the defence
- **Sources.** Opener vs two blinds, 8-max 100bb, 20-flop subset: checking rises 11 points vs heads-up; pot-sized c-bets fall from 18% to 1.3% ([GTO Wizard](https://blog.gtowizard.com/playing-in-position-against-two-callers/)). Per-defender fold rate is α^(1/n) with α = bet/(bet+pot); range-betting "fails miserably"; never bluff without real equity before the river; nut potential decides which draws and overpairs keep value; overbets nearly disappear ([GTO Wizard](https://blog.gtowizard.com/10-tips-multiway-pots-in-poker/)). Out-of-position preflop raiser vs an in-position cold-caller checks 72% of flops overall ([GTO Wizard](https://blog.gtowizard.com/c-betting-as-the-oop-preflop-raiser/)). After a multiway check-down, ranges are weak and capped, which is the one place study groups favour river bluffs (same 10-tips article; no data).
- **Evidence.** Strong on direction (solver output plus arithmetic). No published per-texture frequencies.
- **Targets.** Multiway pots.
- **Conflict.** None; the bot already refuses multiway bluffs by default.
- **Engine expression.** Fold equity vs n players = product of per-player folds (confirm the model multiplies rather than averages). Cap the bet-size candidates at about two-thirds pot when 3+ see the flop. Raise the value gate one hand class per extra opponent. Add a "draws to the nuts" flag that lifts realisation for nut flush draws and lowers it for bottom-end draws. Equity-realisation numbers by seat multiway: **UNSOURCED** beyond weak coaching figures; fit from the fleet's own hands.

## 4. Range estimation without a solver

### R11. Carry a weighted range across streets and condition it on bet size
- **Sources.** Loki/Poki keep a weight per possible holding for each opponent and multiply it by the probability that holding would take the observed action; weights are floored at 0.01 so nothing is ruled out; specific modelling swaps in each opponent's observed frequencies so a tight player's raise narrows further ([University of Alberta thesis chapters](https://webdocs.cs.ualberta.ca/~jonathan/PREVIOUS/Grad/pena/node26.html), [AAAI-98 paper](https://poker.cs.ualberta.ca/publications/AAAI98.pdf); described from search summaries, PDFs not machine-readable here). Per-hand Bayes updates are slow, so a bucketed form is used: P(hand | action) = P(bucket | action) / P(bucket) × P(hand) ([Stanford CS229 project](https://cs229.stanford.edu/proj2009/WittenTurkiHuang.pdf)). Belief table updated by Bayes' rule after every action ([Maîtrepierre and Mary, ECAI-08](https://chercheurs.lille.inria.fr/munos/papers/files/poker_ecai08.pdf)). Cap the total update per hand because one player's flop, turn and river actions are correlated ([implementation note](https://github.com/yashlad1/pokercpp/issues/37)). Bayesian posteriors over opponent strategy ([Bayes' Bluff](https://arxiv.org/pdf/1207.1411)).
- **Evidence.** Strong as a method (25 years of use); none on its value in this engine.
- **Targets.** Both known flaws: range resets each street, range ignores raise size.
- **Conflict.** None. Different from "labels driving range width": the weights move on actions in this hand, not on a player label.
- **Engine expression.**
  1. Preflop prior: 169-class weights from the villain's seat and action (open, flat, 3-bet), scaled by their VPIP/PFR posterior.
  2. Each street, bucket every live combo by strength percentile on the board (6–8 buckets: nuts, strong, top pair, middling, weak pair, strong draw, weak draw, air).
  3. Multiply weights by `L[street][action][sizeBucket][strengthBucket]`, floor 0.01, renormalise, and persist to the next street.
  4. Fit `L` from the hand-history recorder's showdowns with Dirichlet shrinkage to a pool-wide table. Showdowns under-sample folded bluffs, so correct for it or the table will read too value-heavy — the correction method is **UNSOURCED** here.
  5. Cost: 1,326 multiplications per villain per action. The existing Monte-Carlo solve samples combos in proportion to weight, so latency is unchanged.
- **Sizing tells.** The claim that players size by hand strength is a nodelock assumption in the source ([GTO Wizard](https://blog.gtowizard.com/punish-the-unstudied-preflop-mistakes-sizing-tells/)), not a measurement. The `L` table measures it directly.

## 5. Practical poker AI, late 2026

| Option | What it is | Licence | Compute / latency | Verdict for this bot |
|---|---|---|---|---|
| GTO Wizard AI custom solving | CFR + neural value net; multiway preflop to 9 players with custom rake; postflop to 3 players ([source](https://blog.gtowizard.com/introducing-multiway-preflop-solving/)) | Proprietary, $229–$359/mo | Hosted | Offline chart source only (R7) |
| GTO Wizard Benchmark | Public REST API, heads-up 200bb vs their agent, AIVAT scoring; their agent beat Slumbot by 19.4 ± 4.1 bb/100 over 150k hands ([arXiv 2603.23660](https://arxiv.org/html/2603.23660v1)) | Public; pricing not stated | Remote | A free-standing strength check for heads-up play only; no rake, no multiway |
| [robopoker](https://github.com/krukah/robopoker) | Rust MCCFR, EMD abstraction, depth-limited search, six-max behind a flag | MIT | Training 16 vCPU / 120 GB plus Postgres; −13.1 ± 14.0 bb/100 vs Slumbot over 86k hands; no blueprint published | Library to learn from, not a drop-in |
| [NexusGTO](https://github.com/ZHANGV25/nexusgto) | Pluribus-design six-max: blueprint plus search with 2–3 players left | Apache-2.0 code | 12.2 GB blueprint not in the repo; 3-second re-solve on 8 threads; no rake; tested only against itself | Too slow, rake-free, unproven against people |
| [Poker Sharingan](https://sharingan.poker/) | Rust six-max blueprint, weights downloadable, optional turn/river search | Apache-2.0 | Not stated; self-described "known exploitable weaknesses" | Possible source of rake-free reference ranges |
| postflop-solver, TexasSolver | Heads-up postflop solvers | AGPL (per the repo's earlier research and [a downstream README](https://github.com/JulienDanh/cuda-poker-solver)) | CPU, seconds to minutes per flop | Heads-up only; already rejected |
| ReBeL, DeepStack | Neural search | Only Liar's Dice code was released for ReBeL ([repo](https://github.com/facebookresearch/rebel)) | GPU | Nothing usable |
| LLM agents | General chat or reasoning models | API terms | See below | Not competitive |

Honest reading:
- **No open six-max artefact models rake, and all are equilibrium-shaped.** The bot's own equilibrium-shaped profile lost 16 bb/100 to the exploitative one against this pool, so adopting a blueprint as policy repeats a rejected experiment at much higher cost.
- **LLMs lose to solvers and roughly tie a simple equity bot.** Best result against GTO Wizard AI heads-up: −16 ± 3 bb/100 over 5,000 hands (GPT-5.3, highest reasoning setting); Claude Opus 4.6 −20.4 ± 8.6; always-fold scores −64.6; one model mislabelled suits in about 2% of hands ([arXiv 2603.23660](https://arxiv.org/html/2603.23660v1)). A hobby duplicate benchmark has a Monte-Carlo equity bot level with mid-table LLMs, at $0.60–$22 per 1,000 hands for the LLMs ([HoldemBench](https://github.com/ChrystianSchutz/poker-holdembench); unverified repo, 7.7k hands). Tournament rankings of LLMs change with the aggregation method ([Poker Arena, arXiv 2606.13815](https://arxiv.org/abs/2606.13815)). Per-decision latency: **UNSOURCED**.
- **A 2025 "profit-maximising agents" paper reports no win rates at all** and its tables contradict its abstract ([arXiv 2509.23747](https://arxiv.org/html/2509.23747)). Ignore it.

### R12. Borrow the evaluation method, not the agents: variance-reduced field measurement
- **Sources.** AIVAT is an unbiased estimator using control variates on chance events and on the known agent's own strategy; 85% lower standard deviation and 44× fewer games in a man-machine match ([AAAI-18](https://ojs.aaai.org/index.php/AAAI/article/view/11481), [arXiv 1612.06915](https://ar5iv.arxiv.org/html/1612.06915)). GTO Wizard's benchmark gets about 3× lower standard deviation, 10× fewer hands ([arXiv 2603.23660](https://arxiv.org/html/2603.23660v1)).
- **Evidence.** Strong (peer-reviewed), though full AIVAT needs the agent's action probabilities; this engine is deterministic, so only the chance-event half applies cleanly.
- **Targets.** The field floor of about 30 bb/100 per round, which is what stops every recommendation above from being verified.
- **Conflict.** None.
- **Engine expression.** At each chance event (hole cards dealt, each board card, all-in run-outs) subtract "value after the card minus expected value before it", using the engine's own equity as the value estimate. Start with all-in equity adjustment and a dealt-hand baseline by seat. The achievable reduction in this setting is **UNSOURCED**; measure it on existing rounds.

## 6. Bankroll, variance, stake selection

- **Risk of ruin** = exp(−2 × winrate × bankroll / σ²), all in bb per 100 hands ([simulation study](https://www.deucescracked.com/blog/poker-risk-of-ruin-variance-simulation-study)). With the fleet's measured σ of about 85 bb/100 (**derived**): a 1 bb/100 winner needs 108 buy-ins for 5% ruin and 167 for 1%; 2 bb/100 needs 54 and 83; 5 bb/100 needs 22 and 33. At break-even or below, ruin is certain given enough hands.
- **Proving the edge** takes about 700,000 hands at 2 bb/100 and about 110,000 at 5 bb/100 for a 95% interval that excludes zero (**derived** from σ = 8.51 bb per hand; the same study gives 778k and 124k at σ = 90).
- **A break-even player over 100,000 hands** has a median worst downswing of about 32 buy-ins and a 95th-percentile one of 63 ([same study](https://www.deucescracked.com/blog/poker-risk-of-ruin-variance-simulation-study), σ = 90).
- **Rakeback here is close to nothing.** Reported at 3.5% (one page says 5% on the sweepstakes site), and sources disagree on whether it applies to poker at all ([PokerListings](https://www.pokerlistings.com/poker-sites/stake-us-poker/stake-us-poker-rakeback); [review round-up via search](https://www.vip-grinders.com/rakeback-deals/stake-poker-review/)). On 21–26 bb/100 of rake that is 0.7–1.3 bb/100 (**derived**). Mainstream sites return 17.5–60% ([GTO Wizard](https://blog.gtowizard.com/rake-rakeback-explained-optimize-your-poker-earnings/)). Still worth claiming: at a 2 bb/100 edge, one extra bb/100 cuts the bankroll needed by a third.
- **Moving up inside the micro range buys no rake relief.** The cap is 10–16bb through 0.25/0.50, so only pots above about 143bb are capped. The cap starts to bite at 0.5/1 (8bb), 1/2 (4.5bb) and 2.5/5 (2bb) ([PokerListings table](https://www.pokerlistings.com/poker-sites/stake-us-poker/stake-us-poker-rakeback)). Since the measured pool gets tougher as stakes rise, the lowest stake with the most weak players is the best in bb/100 until at least 1/2. Whether the real-money site uses the same table as the sweepstakes site is unconfirmed; one review gives 15–16bb at NL2–NL10, 10bb at NL50, 2bb at NL500 ([search summary of floprooms.com](https://floprooms.com/reviews/stake-review-2026)).
- **Fewer players, lower cap.** Heads-up and three-handed caps are 50–80% of the 5+ cap (same table). At 0.25/0.50 this matters only in pots above about 70bb heads-up or 115bb three-handed, and in larger pots still at lower stakes (**derived**).
- **Engine expression.** A stake advisor that shows required buy-ins from the session's measured winrate interval and σ, and refuses to recommend moving up while the interval includes zero.

## 7. Where the repo's earlier research was wrong or thin

- `research/gtoResearch.md` assumed a calling-station pool that over-folds to 3-bets, limps constantly and should be 3-bet light. The measured pool is the opposite on all three. Its "trim the bottom 5% of BB defence for rake" understates the effect by a factor of several: at a milder rake the solver already defends 18–25% against early and middle seats.
- Neither `gtoResearch.md` nor `botResearch.md` noticed that vendor "NL50" solutions use a 4bb cap, about a third of this site's cap in bb.
- `botResearch.md` recommends an offline CFR lookup pipeline with no rake and no pool model. The later GTO-profile result shows why that would not have paid.
- Nothing earlier addresses measurement variance reduction (R12), which is the binding constraint on verifying anything.

## 8. Ranked top 10

| # | Recommendation | Evidence | Targets | Conflict with tried list |
|---|---|---|---|---|
| 1 | R1 — BB defence tiered by opener seat and raise size | Strong direction, moderate widths | BB flat vs >3.5bb; over-defence vs early seats | Partial (rake pricing); chart tier, replay-testable |
| 2 | R11 — weighted range carried across streets, size-conditioned, fitted from own showdowns | Strong method, untested here | Range resets each street; ignores raise size | None |
| 3 | R12 — variance-reduced field measurement | Strong (peer-reviewed) | 30 bb/100 field floor | None |
| 4 | R3 — price the 3-bet response per villain and per opening seat | Moderate | Open-fold to 3-bets | Touches "labels inert"; uses measured rate in a price test |
| 5 | R5 — cut button/CO flats to about 5%; equity-gated value 3-bets | Strong on flats, weak on 3-bets | Cold-calling; multiway | Yes (3-bet bluffing); no fold equity assumed |
| 6 | R8 — raises and multiway river bets are value; bluff share prior about 0.6× balanced | Moderate | Raise-size blindness; stack-offs | Possible (trap awareness); conditions on aggression |
| 7 | R4 — open 2.0–2.2bb early, 2.5–3bb late | Moderate | Open-fold to 3-bets | None |
| 8 | R10 — multiway: smaller sizes, higher value gate, nut-potential flag | Strong direction | Multiway pots | None |
| 9 | R7 — one offline raked, nodelocked preflop solve shipped as a pack | Moderate | All preflop leaks | Partial (chart tuning, solver); offline best response |
| 10 | Section 6 — stay at the lowest stake, claim rakeback, 55–110 buy-ins for a 1–2 bb/100 edge | Strong maths, moderate site data | Rake; break-even result | None |

Not recommended: LLM-driven play, adopting an open six-max blueprint, further global chart-width tuning, anything built on unsourced limp or steal folklore.
