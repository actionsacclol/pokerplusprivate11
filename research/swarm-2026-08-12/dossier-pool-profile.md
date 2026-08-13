# Dossier: pool-profile

**Headline:** The Stake.us free-play pool is a high-churn loose-passive limper pool (VPIP 31 / PFR 14, limps 17% of hands, folds to 3-bets only 22%, half of showdowns are one-pair-or-worse) that regenerates ~140 new opponents/day — so static pool defaults (value-heavy, bluff-starved, hard stack-off caps) are both the correct exploit and the only feasible architecture.

## Key findings
- LIVE FILE IS THE ONLY VALID RATE SOURCE: C:/Users/Krypt/AppData/Roaming/Krypt Poker+/opponents.json (post-reset, spans 2026-08-10 07:28 to 2026-08-12 15:49) holds 336 opponents / 5,119 opponent-hands with working capture. Both backups have broken stat capture: opponents.pre-fix-backup.json shows VPIP=0.0% across 7,191 hands and opponents.pre-reset-2026-08-10.json VPIP=3.7% across 8,783 hands (numerators near-zero, denominators intact) — that is evidently why the 08-10 reset happened. Never use backup rates; they are only useful for turnover history.
- POOL AGGREGATE (hand-weighted, live): VPIP 31.1% (1592/5119), PFR 13.7% (701/5119) -> 17.4pp gap = limp rate 17.4%/hand (limp:raise 1.6:1). Open-raise 10.7%/hand, 3-bet 3.5%/hand. Fold-to-3-bet 21.9% (39/178, vs ~45-55% typical online). C-bet only 34.8% (165/474 opportunities). Fold-to-c-bet 45.4% (157/346). 44% of hands see flop; 49.0% of seen flops reach river (1103/2250); 56.7% of reached rivers go to showdown (625/1103); 12.2% of ALL opponent-hands reach showdown. River aggression 36.5% of rivers reached (403/1103).
- SHOWDOWN QUALITY (625 shown hands, 620 with full boards, board dupes deduped): made hand at showdown = one pair 29.7%, board-pair/high-card 9.5%, pure high card 8.5% (=> 47.7% one-pair-or-worse), two pair 24.5%, trips/set 6.9%, flush 6.6%, full house 6.0%, straight 5.6%, quads 0.5% (=> ~50% two-pair-plus). Hole cards shown: only 8.0% TT+, 14.4% AT+ broadway; 13.4% outright junk, 24.5% one-broadway-rag, 8.6% Axo — they get to showdown with dominated broadways and trash constantly.
- ARCHETYPE MIX (85 opps with >=20h, hand-weighted): tight-passive nit 33 opps/1246h, loose-passive station 22/745h, TAG 17/743h, LAG 10/401h, maniac 3/157h. Per-opp VPIP quantiles (p10/25/50/75/90) = 9.7/15.9/26.7/32.8/53.3; PFR = 0/5.7/10.6/16.1/24. CRITICAL SPLIT: transients (<20h, 251 opps, 1827h) are far looser-passive-stickier — VPIP 37.7, limp 21.1%, fold-to-3bet 14.5%, showdown/river 61% — while core regs (>=50h, 18 opps, 1334h) tighten to VPIP 25.3, fold-to-3bet 31.6%, fold-to-cbet 54.7%. The exploitable money is the daily churn of loose-passive limpers, and per-pot (VPIP-weighted) the average opponent you face in a pot IS the loose-passive caller even though nits are the plurality by headcount.
- TURNOVER IS EXTREME -> per-villain reads are structurally worthless, pool defaults are the only option: median opponent lifetime in data = 0.2 hours (p90 1.2h); only 33/336 (9.8%) seen on more than one calendar day; 130/146/60 new opponents first-seen on 08-10/08-11/08-12; median hands per opponent = 9; only 44 opponents have >=30 hands (covering 2309h = 45% of volume) and just 4 have >=100. Also 9 generic 'Player N' entries (463h, 9% of hands) each blend many different humans — fine for pool aggregates, poison for per-villain reads. This independently validates the record-only design decision.
- STACK-OFF CONTEXT: among >=20h opponents, median max single bet = 64BB, p90 = 191BB, and 27 opponents have made a 100BB+ bet. Given a passive pool (PFR 13.7, cbet 35%) whose showdowns are ~50% two-pair-plus, large raises/jams from this pool are overwhelmingly value — consistent with the prior that 6 stack-offs caused ~89% of hero losses.
- CROSS-VALIDATION: userdata/1, userdata/3/'all data for yuhgo', userdata/4 opponents.json (other bot profiles, all 2026-08-12, 1083/2542/3522 hands) corroborate the ratio-stats: fold-to-3bet 43.2/24.7/18.4% (pooled ~24%), fold-to-cbet 48/40/51%, cbet 42/51/38%. Their absolute VPIP reads lower (19.5-20.8) with implausibly low sawFlop% (13-33%), suggesting partial flop capture in those builds — trust their action ratios, not their per-hand levels. userdata/2,5,6 contain no opponents.json.
- SAMPLE-SIZE ADEQUACY OF POOL AGGREGATES: key denominators are 5119 hands, 178 faced-3-bets (fold-to-3bet 21.9% has ~±6pp 95% CI — the 'never folds to 3-bets' read is statistically solid), 346 faced c-bets, 474 cbet opportunities, 1103 rivers, 620 evaluated showdowns. Fold-to-cbet is genuinely bimodal per-opponent (p25=25%, p75=80%), so the 45% pool average hides a sticky half and a fit-or-fold half.

## Recommendations
- (1) Make 3-betting linear value-only and size it up: pool folds to 3-bets 21.9% (transients 14.5%). Delete all 3-bet bluff combos from decision.ts static ranges; 3-bet a purely dominating value range (roughly 99+/AQ+ vs typical opens, widened only where domination of their Ax/one-broadway calling range holds) at 4.5-5x the open — callers are price-insensitive, so bigger 3-bets are pure EV.
- (2) Iso-raise limpers big, with equity hands, and value-bet after: 17.4% of pool hands are limps (transients 21%). Static rule: iso 5-6BB + 1BB per limper with value + strong-broadway range; expect the limper to peel (fold-to-cbet only 45%), so follow with equity-backed c-bets, not obligatory air stabs.
- (3) Slash bluffing, especially multi-street and river; value bet thinner and larger: 49% of flops reach river, 57% of rivers reach showdown, and 47.7% of shown hands are one-pair-or-worse (13.4% junk holdings). Static defaults: near-zero river bluffs, no double/triple-barrel bluff lines, and thin value (second pair+/any decent top pair) bet on all three streets at 60-75% pot — the pool pays one-pair-or-worse into showdown 12% of ALL its hands.
- (4) Hard-code a stack-off cap (this is THE loss lever per the 1513-hand analysis): facing a raise or jam larger than ~40-50BB from this pool, continue only with two-pair-plus or nut-equity combos — pool showdowns are ~50% two-pair-plus, big bets from a 13.7-PFR/35-cbet passive pool are value-weighted, and 27 tracked opponents have fired 100BB+ bets. Static threshold in decision.ts, no villain-conditioning needed.
- (5) Open bigger preflop and merge the c-bet range: only 3.5% of pool hands are 3-bets and limpers dominate, so raise 3.5-4x with the value/playability range to build pots in position against callers; c-bet a merged value-leaning range at 50-75% pot (never range-cbet air — fold-to-cbet is bimodal 25/80 and unknowable per-villain under the record-only constraint). Re-derive all sizing baselines ONLY from post-2026-08-12 data (pot double-count fix); re-validate these five defaults on the next ~5k hands since pool aggregates converge fast (a full pool sample regenerates in ~2 days at ~140 new opponents/day).

## Detail
## Opponent pool characterization — Krypt Poker+ on Stake.us free-play

### Data provenance and validity
- **Valid source**: `C:/Users/Krypt/AppData/Roaming/Krypt Poker+/opponents.json` (225KB, live) — 336 opponents, 5,119 opponent-hands, 2026-08-10 07:28Z → 2026-08-12 15:49Z. Post-reset, post-capture-fix.
- **Invalid for rates**: `opponents.pre-fix-backup.json` (56 opps, 7,191h, VPIP recorded 0.0%) and `opponents.pre-reset-2026-08-10.json` (131 opps, 8,783h, VPIP 3.7%) — numerator capture was broken pre-fix; the 08-10 reset was clearly a response. Use only for existence/turnover history.
- **Corroboration**: `C:/Users/Krypt/Desktop/userdata/{1,3/all data for yuhgo,4}/opponents.json` (1,083 / 2,542 / 3,522 hands, all 2026-08-12; userdata 2/5/6 have none). Their fold-to-3bet (43/25/18%), fold-to-cbet (48/40/51%), cbet (42/51/38%) match live; their VPIP levels (19-21) read low with implausible sawFlop% (13-33%) — partial flop capture, so trust ratios not levels.
- **Schema**: per-opponent counters — hands, vpipHands, pfrHands, openRaiseHands, threeBetHands, facedThreeBetHands, foldedToThreeBetHands, cbetHands/cbetChanceHands, facedCbetHands/foldedToCbetHands, flop/turn/riverAggHands, sawFlopHands, reachedRiverHands, showdowns, shown[] (hole cards + board), posHands/posOpenRaise, maxBetBB, firstSeen/lastSeen. Note: 3-bet is per-hand, not per-opportunity; `shown` boards occasionally contain duplicated cards (deduped in analysis).
- Scripts: `.../scratchpad/agg.js`, `agg2.js`, `agg3.js` (Node, re-runnable).

### (1) Pool distributions (live, hand-weighted)
| Stat | Pool aggregate | Per-opp quantiles p10/25/50/75/90 (n≥20h, 85 opps) |
|---|---|---|
| VPIP | 31.1% (1592/5119) | 9.7 / 15.9 / 26.7 / 32.8 / 53.3 |
| PFR | 13.7% (701/5119) | 0 / 5.7 / 10.6 / 16.1 / 24 |
| Limp/hand | 17.4% | — |
| 3-bet/hand | 3.5% | — |
| Fold to 3-bet | **21.9%** (39/178) | — |
| C-bet | 34.8% (165/474) | 0 / 14.3 / 33.3 / 50 / 73.3 |
| Fold to c-bet | 45.4% (157/346) | **0 / 25 / 50 / 80 / 100 (bimodal)** |
| Postflop agg / flop seen | 53.6% | 31 / 43 / 58 / 67 / 83 |
| River agg / river reached | 36.5% (403/1103) | median 43 among 29 opps with ≥8 rivers |
| Flop→river | 49.0% (1103/2250) | — |
| River→showdown | 56.7% (625/1103) | 14 / 35 / 50 / 67 / 80 |

Showdown quality (n=620): one-pair-or-worse **47.7%** (one pair 29.7 + board-pair/high 9.5 + high card 8.5); two-pair-plus ~50%. Shown hole cards: TT+ only 8.0%, AT+ 14.4%, junk 13.4%, one-broadway-rag 24.5%, Axo 8.6%.

### (2) Dominant archetype
By headcount (≥20h): nit 33, station 22, TAG 17, LAG 10, maniac 3. But **the pool the bot faces per-pot is loose-passive**: transients (<20h; 251 opps, 1827h, 36% of volume) run VPIP 37.7 / PFR 16.6 / limp 21.1% / fold-to-3bet 14.5% / showdown-per-river 61%, and loose players enter disproportionately many pots. Core regs (≥50h) tighten to VPIP 25.3 / fold-to-3bet 31.6 / fold-to-cbet 54.7. Verdict: **loose-passive limping station pool with a nitty reg core — not a maniac pool** (PFR 13.7, cbet 35%, river agg 36.5% are all passive markers). Big bets from this pool are value: median maxBetBB 64, p90 191, 27 opponents fired ≥100BB.

### (3) Top 5 static exploits (see recommendations)
Value-only oversized 3-bets; big iso-raises of limpers; near-zero bluffing with thin+large value bets; a hard 40-50BB stack-off continuation cap (two-pair-plus only); bigger opens + merged c-bet range. All implementable as constants in decision.ts without touching the record-only opponent store.

### (4) Stability
- **Pool-level: stable.** Denominators — 5119 hands, 178 faced-3-bets (fold-to-3bet CI ±~6pp), 346 faced c-bets, 1103 rivers, 620 showdowns. Cross-profile corroboration from 3 independent userdata captures. Pool regenerates a full sample in ~2 days.
- **Per-opponent: unusable.** Median 9 hands/opponent; median lifetime 0.2h (p90 1.2h); 9.8% (33/336) seen on >1 day; 130/146/60 new opponents on 08-10/11/12; only 4 opponents ≥100h; top-10 opponents = 17.8% of hands. Plus 9 generic `Player N` aliases (463h, 9%) each blend many humans. This independently validates keeping opponent reads record-only.
- **Caveats**: showdown-quality data is selection-biased toward hands that reach showdown; 3-bet% is per-hand not per-opportunity; userdata profiles may sample some of the same tables (mild double-counting in corroboration only, never mixed into headline numbers); pre-2026-08-12 pot-size baselines remain void per the double-count fix — none were used here.
