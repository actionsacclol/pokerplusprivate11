# Dossier — Economics

Swarm 2026-09-13. Lens: what the game costs, what it can pay, and which economic levers
dominate the strategy levers.

Scripts (this folder): `econ-rake-anteup.mjs`, `econ-rake-anteup-v2.mjs` (predecessor),
`econ-rake-v3.mjs` / `econ-rake-v4.mjs` / `econ-rake-v5.mjs` (rake vs a pot reconstructed from the
act stream), `econ-cap-projection.mjs`, `econ-stakes-by-site.mjs`, `econ-bankroll.mjs`.

---

## Headline

**The bot already beats the Stake pool. It does not beat the pool *plus* the rake.** Pooled
cohort net is **+1.1 ±15.2 bb/100 over 12,326 hands** [measured, `econ-stakes-by-site.mjs`], and the
measured rake burden on hero's seat is **14–24 bb/100**. Gross of rake the bot is a **+15 to +26
bb/100 winner**. Every remaining strategy lever in this swarm is competing for a few bb/100 against
a house tax that is five to twenty times larger, and which the engine models **nowhere** —
`grep -rn rake shared/` returns only `shared/handHistory.ts`, the recorder [measured].

---

## 1. What "profit" means, per site and currency

| Site | Currency | Redeemable? | Stakes offered | Fleet users |
|---|---|---|---|---|
| stake.us | **Stake Cash (SC)** | yes, **1.1 SC = $1** (≈$0.909/SC), after **3× playthrough** | 0.01/0.02 → 200/400 SC; traffic only to ~0.5/1 | harrytides, whaenth, xanntu, eranfuh, MakeMMoney |
| stake.us | **Gold Coins (GC)** | **no** — entertainment only | same ladder, GC-denominated | — |
| stake.com | crypto/fiat USD-equivalent | yes | 0.01/0.02 → 2.5/5 | Caba73, nonamesign2, CrapsCrus713, Alnsolis, tnofasho, AnteUp7899 |

[literature: [worldpokerdeals stake.us](https://worldpokerdeals.com/rakeback-deals/stake-us-poker-review),
[worldpokerdeals stake.com](https://worldpokerdeals.com/rakeback-deals/stake-poker-review),
[thespike GC](https://www.thespike.gg/reviews/stake-us/gold-coins)]

**The 25/50 table in the AnteUp export is play money.** Session `2026-09-13T01-00-23`, table
`1575161`: 8 seats, **every seat holding exactly 5,000 bb** (250,000 chips at `chipsPerBB: 50`), and
a `rebuy` event of `+4900 bb` on the very first hand [measured]. Eight identical max stacks never
happens at a real-money table. `settings.tableUrl` says `https://stake.com`, but that field is the
**user's launch URL setting**, not a property of the table — it cannot identify currency
[read-in-code: `settings.tableUrl` in the export's `settings` block].

**Finding: the app has no currency field at all.** `session-start` records `blinds`, `chipsPerBB`,
`table`, `seats` — nothing that distinguishes SC from GC from play money [measured, event schema].
This means (a) the fleet dataset silently mixes play-money hands into real results until someone
notices a 25/50 anomaly, and (b) a user can point the autopilot at a GC table and grind a
statistically perfect zero. **This is the cheapest high-value fix in the whole swarm.**

---

## 2. Rake — measured

Published: **7% of the pot, no-flop-no-drop, capped by stake × player count**, both sites
[literature: worldpokerdeals, pokerlistings, pokerfuse].

Measuring it needs the *raked* pot — not `potBB` (the largest pot reading, which over-counts) and
not the sum of losers' losses (which under-counts by the winner's own contribution). `econ-rake-v4/v5`
reconstruct it from the `act` stream: per street, sum the max `toBB` per seat, then subtract the top
bettor's uncalled excess.

**Rake / reconstructed raked pot, flop hands** [measured]:

| Pot band (bb) | AnteUp 1.8.0 n | rake/pot | ts-hh 0.01/0.02 n | rake/pot |
|---|---|---|---|---|
| 5–10 | 34 | 7.1% | 315 | 6.7% |
| 10–20 | 44 | 6.9% | 296 | 6.3% |
| 20–40 | 22 | 7.1% | 172 | 6.8% |
| 40–80 | 11 | 6.4% | 102 | 7.1% |
| 80–150 | 6 | 6.7% | 67 | 6.5% |
| 150+ | 7 | 5.2% | 42 | 5.6% |

Two independent sources (1.8.0 `hand-end.rakeBB` from stack deltas; the 1.7data frame replay)
land on **7% flat**, falling to ~5% only in the largest pots where the cap starts to bite.
**No-flop-no-drop confirmed**: 81/81 AnteUp and 426/427 ts-hh pre-flop-ending hands had zero rake
[measured]. `rakeBB` is **null on 156 of 476** AnteUp hand-ends — `shared/handHistory.ts:538` only
vouches for rake when every seat was readable at both ends *and* an award was seen; the nulls are
read failures, not unraked hands, and are missing-at-random with respect to pot size.

This **confirms and sharpens** `research/hand-history.md:70` ("8.2% of the pot, p50 4.0%") — that
figure used the inflated `potBB` denominator — and **confirms** `dossier-pool-exploit.md`'s
≈11.6 bb/100 lower bound, which was too low.

### The burden, in bb/100

| Stake | Source | n | flop % | mean raked pot (flop) | table rake bb/100 | seats | **per-seat bb/100** |
|---|---|---|---|---|---|---|---|
| 0.01/0.02 | ts-hh replay | 1,526 | 72% | 29.5 bb | 137.9 | 7.2 | **19.1** |
| 0.01/0.02 | ts-hh, all raked hands | 1,922 | — | — | 260.5 | 7.2 | 36.1 (upper, includes bad reconstructions) |
| 0.05/0.1 | AnteUp 1.8.0 | 217 | 72% | 22.9 bb | 94.7 | 6.7 | **14.1** |
| 0.05/0.1 | AnteUp, hero-attributable (rake in pots hero won) | 265 | — | — | — | — | **13.8** |

The hero-attributable figure (13.8) matching the fair per-seat share (14.1) is a useful cross-check:
this bot pays roughly its pro-rata rake — it wins fewer pots than average (12.5% vs 14.9% fair) but
the pots it wins are bigger.

**Micro costs more.** 19.1 vs 14.1 bb/100 is not a cap effect — at these stakes the cap essentially
never binds (1–2% of flop pots). It is **pot size in big blinds**: the 2NL pool is looser, so the
mean raked pot is 29.5 bb against 22.9 bb. This is a **measured, mechanical component of the
micro-stake gradient** (memory: *micro stake gradient*, −14.6 pooled at 0.01/0.02) — worth about
**5 bb/100 of the ~25–35 bb/100 gap**, i.e. real but not the whole story.

### Where the cap actually bites

`econ-cap-projection.mjs`, published caps applied to the measured pot distribution [simulated from
measured pots]:

| Stake | stake.com cap (bb, 5+p) | rake bb/100/seat | binds | stake.us SC cap (bb) | rake bb/100/seat | binds |
|---|---|---|---|---|---|---|
| 0.01/0.02 | 16.0 | 21.8 | 1% | 37.5 | 22.6 | 0% |
| 0.05/0.1 | 15.0 | 21.6 | 2% | 15.0 | 21.6 | 2% |
| 0.1/0.2 | 12.5 | 21.0 | 3% | 10.0 | 20.1 | 4% |
| 0.25/0.5 | 10.0 | 20.1 | 4% | 6.0 | 17.7 | 8% |
| 0.5/1 | 8.0 | 19.1 | 5% | 3.5 | **14.5** | 15% |
| 1/2 | 4.5 | 16.0 | 12% | 1.8 | **10.7** | 28% |
| 2.5/5 | 2.0 | 11.4 | 24% | — | — | — |

**Rake in bb/100 is nearly flat from 2NL to 50NL.** Moving up does not make the game cheaper in big
blinds until 0.5/1 (stake.us, whose SC caps are much tighter in bb) or 1/2 (stake.com). What moving
up *does* do is multiply the dollar value of every big blind. Above 0.25/0.5, **stake.us SC is the
cheaper site** by 5–6 bb/100; below it, stake.com's caps are marginally tighter.

---

## 3. Rakeback and bonuses — a dead lever

| Programme | Applies to poker? | Worth |
|---|---|---|
| VIP rakeback, "3.5% of the house edge" | **contested**. somuchpoker and pokerlistings say yes, 3.5% of poker rake; worldpokerdeals' stake.com review says "rakeback… is limited to casino games and is not available to poker room players" | **≤ 0.7 bb/100** (3.5% × 19 bb/100) |
| VIP level progress from poker wagering | yes, per somuchpoker; **how a poker "wager" is computed is undocumented** — Stake's help centre does not mention poker | Bronze = $10,000 wagered. Hero wagers **3.0 bb/hand** at 0.05/0.1 [measured] = $0.30 → **33,000 hands ≈ 510 single-table hours** for a ~$15 level-up bonus. Dead. |
| Weekly Boost / Monthly Bonus / reloads | VIP-gated, so behind the same 33,000 hands | ~0 at micro |
| stake.us free SC stream | **1 SC/day + 25 SC signup** ≈ 30 SC/month ≈ **$27/month** | See below |
| Rakeback races / leaderboards | no poker-specific programme found | 0 |

[literature: [somuchpoker rakeback](https://somuchpoker.com/skins/stake-poker-rakeback-deal),
[pokerlistings stake.us rakeback](https://www.pokerlistings.com/poker-sites/stake-us-poker/stake-us-poker-rakeback),
[Stake help: rakeback](https://help.stake.com/en/articles/4821738-what-is-rakeback),
[thespike daily bonus](https://www.thespike.gg/reviews/stake-us/daily-bonus)]

**The one real bonus lever, and it is small.** stake.us SC must be wagered **3×** before redemption
[literature: [Stake.us help](https://help.stake.us/en/articles/6465093-redemption-progress)]. A
break-even-after-rake bot clears that playthrough at ~100% retention; a slots player at 97% RTP
retains ~0.97³ ≈ 91%. On a $27/month free-SC stream that is **~$2.4/month of arbitrage**, plus the
bot's own edge on the ~300 hands needed. Real, but not a business.

**Conclusion: rakeback and bonuses move the break-even line by under 1 bb/100.** Do not build for
them. Do tell stake.us users that the bot is the highest-retention way to clear SC playthrough — it
is a marketing fact, not a profit engine.

---

## 4. Break-even and bankroll

Per-hand sd: **11 bb** (memory: *per-hand sd is 11, not 39*; the cohort pooled print gives 8.6, the
ts-hh replay 5.9 — both are narrowed by pre-flop folds dominating; 11 is the conservative figure).

| True winrate | Bankroll, RoR 5% | RoR 20% | Hands for CI95 to exclude 0 | Hands, 80% power | Hands per buy-in earned |
|---|---|---|---|---|---|
| −5 bb/100 | ∞ | ∞ | 185,933 | 379,456 | never |
| 0 | ∞ | ∞ | ∞ | ∞ | never |
| +5 | 3,625 bb (36 BI) | 1,947 bb (19 BI) | 185,933 | 379,456 | 2,000 |
| +10 | 1,812 bb (18 BI) | 974 bb (10 BI) | 46,483 | 94,864 | 1,000 |
| +20 | 906 bb (9 BI) | 487 bb (5 BI) | 11,621 | 23,716 | 500 |

**$/hour, single table, 65 hands/hour** (measured pace: 51–78 h/hr across five AnteUp sessions):

| Stake | +5 bb/100 | +10 | +20 |
|---|---|---|---|
| 0.01/0.02 | $0.07 | $0.13 | $0.26 |
| 0.05/0.1 | $0.33 | $0.65 | $1.30 |
| 0.1/0.2 | $0.65 | $1.30 | $2.60 |
| 0.5/1 | $3.25 | $6.50 | $13.00 |

### Rational target by bankroll

| Bankroll | Stake | Why |
|---|---|---|
| **$50 / 55 SC** | **0.05/0.1** (25 BI) — *not* 0.01/0.02 | 0.01/0.02 has never been positive in any round (−14.6 ±21 pooled, −13.4 ±20.8 cohort here) and carries 5 bb/100 more rake. 25 buy-ins at 10NL is RoR ≈ 20% at +10, which is the honest price of admission. |
| **$200 / 220 SC** | **0.05/0.1**, move to 0.1/0.2 at $400 | 0.05/0.1 cohort +9.7 ±24.4; 20 BI at 20NL is too thin until the winrate is established. |
| **$1,000 / 1,100 SC** | **0.1/0.2**, shot-take 0.25/0.5 | 0.1/0.2 cohort **+24.4 ±47.1** (n=1,793); 50 BI. 0.25/0.5 needs $906 at +20, $1,812 at +10 — it is a shot, not a home. |

**Is moving users up the biggest lever? Yes, and it is nearly free.** The cohort winrate by stake is
**−13.4 (0.01/0.02) → +9.7 (0.05/0.1) → +24.4 (0.1/0.2)** [measured, n = 5,407 / 5,081 / 1,793], and
the dollar value of a big blind rises 10× from 2NL to 20NL. The combined effect of the sign flip and
the denomination is roughly **50× the dollar winrate**, against a best case of maybe +5 bb/100 from
every strategy fix in this swarm. The constraint is bankroll, not code — and the app currently does
nothing to steer it.

---

## 5. Traffic

| Claim | Source | Confidence |
|---|---|---|
| stake.com peak ≈ **1,500 active connections**, late-Europe-night / US-evening; most volume at **NL10, NL20, NL100** | worldpokerdeals stake.com review | low–medium |
| stake.us: "most stakes have **several dozen active tables** during peak hours"; traffic concentrated on Hold'em **up to 0.5/1 SC** | worldpokerdeals stake.us review | low |
| Fleet tables are **essentially always full**: mean live seats 5.5–7.0 at every UTC hour at 0.01/0.02 and 0.05/0.1, with no hour below 5.3 | [measured] `econ-stakes-by-site.mjs` §7, 12,326 hands | **high** |
| 0.1/0.2 thins out at 10h–16h UTC (mean seats drops to 2.0–3.8) and has **no fleet hands at all 16h–20h UTC** | [measured] same | medium (single-user coverage) |
| Table-size mix at 0.05/0.1: 2p 2%, 3–4p 20%, 5–6p 38%, 7–9p 21% | [measured] | high |

**So: a choice of tables exists at 0.01/0.02 and 0.05/0.1 around the clock, and at 0.1/0.2 only
outside 10h–20h UTC.** That is the traffic precondition for the table-selection agent's work, and it
is satisfied at exactly the two stakes where the money is smallest. Note also stake.us's new
**auto-seating**, which reportedly "prevents experienced players from selecting tables"
[literature, unverified — see `dossier-auto-table-change.md` §2]; if real, table selection at
stake.us collapses to stake selection.

---

## 6. The economics table

| Site | Currency | Stake | Rake | Cap (5+p) | **Measured rake bb/100/seat** | **Break-even pre-rake winrate** | Rakeback | Tables running |
|---|---|---|---|---|---|---|---|---|
| stake.com | crypto | 0.01/0.02 | 7%, NFND | $0.32 = 16 bb | **19.1** [m, n=1526] | +19.1 bb/100 | ≤0.7 | many, 24h |
| stake.com | crypto | 0.05/0.1 | 7% | $1.50 = 15 bb | **14.1** [m, n=217] | +14.1 | ≤0.5 | many, 24h |
| stake.com | crypto | 0.1/0.2 | 7% | $2.50 = 12.5 bb | ~17–21 [proj] | +17–21 | ≤0.7 | good |
| stake.com | crypto | 0.5/1 | 7% | $8.00 = 8 bb | ~15–19 [proj] | +15–19 | ≤0.7 | thin |
| stake.us | SC | 0.01/0.02 | 7% | 0.75 SC = 37.5 bb | ~19–23 [proj] | +19–23 | ≤0.8 | many |
| stake.us | SC | 0.05/0.1 | 7% | 1.5 SC = 15 bb | ~17.5–21.6 [proj] | +18–22 | ≤0.7 | many |
| stake.us | SC | 0.1/0.2 | 7% | 2 SC = 10 bb | ~16–20 [proj] | +16–20 | ≤0.7 | good |
| stake.us | SC | 0.5/1 | 7% | 3.5 SC = 3.5 bb | **~11.6–14.5** [proj] | +12–15 | ≤0.5 | thin |
| stake.us | **GC** | any | 7% | GC caps | irrelevant | — | none | many |

[m] = measured; [proj] = published cap × measured pot distribution.

---

## 7. Economic levers vs strategy levers, ranked

| # | Lever | Size | Effort | Files |
|---|---|---|---|---|
| 1 | **Stake selection / bankroll steering.** Refuse or warn at 0.01/0.02; recommend a stake from the live balance; block a stake the bankroll can't support (25 BI floor). | **10–50× dollar winrate**; −13.4 → +24.4 bb/100 across the ladder | **1.5 d** | `shared/limits.ts`, `src/pages/Table.tsx` (stakes panel already exists per memory *fleet 2026-09-01*), `electron/system/autopilot.ts` |
| 2 | **Put rake into the EV maths.** The engine is rake-blind. A 7% pot tax multiplies required call equity by **1/0.93 = 1.075** (25% → 26.9%, 33% → 35.5%) and required fold equity for a pot-size bluff from 50% → 51.8%. Applies post-flop only (NFND). | +2 to +5 bb/100 [inference from the required-equity shift over the measured call distribution] | **2–3 d** | `shared/poker/odds.ts`, `shared/poker/decision.ts`, `shared/sim/hero.ts` (parity), rake config in `shared/types.ts` |
| 3 | **Currency/table-type detection.** Read SC/GC/play-money from the client and stamp it on `session-start`; halt on a non-redeemable table unless the user opted in. Also fixes the dataset. | Prevents 100% losses of user time; unblocks every fleet measurement | **0.5–1 d** | `electron/system/stakeTable.ts`, `shared/recording.ts`, `shared/types.ts` |
| 4 | **Pot-size discipline as a rake lever.** Mean raked pot is 29.5 bb at 2NL vs 22.9 at 10NL; rake is linear in pot. Declining marginal multiway limped pots cuts rake exposure *and* the check-call calldown class at once. | ~3–5 bb/100 [measured pot-size delta] | 1 d on top of #2 | `shared/poker/decision.ts` |
| 5 | Rakeback / VIP / bonus farming | **< 1 bb/100.** Do not build. | — | — |

**The ranked view:** rake is worth 14–24 bb/100 and stake choice is worth 10–50× in dollars; the
entire strategy surface this swarm is arguing over is worth single-digit bb/100. The bot's poker
problem is solved to within the rake. Its economics problem is not even started.

---

## Top 3 recommendations

1. **Ship stake steering (1.5 d).** Recommend and gate stakes on the user's balance: 0.01/0.02
   never, 0.05/0.1 from 25 buy-ins, 0.1/0.2 from $400, 0.25/0.5 from $900. This is the single
   largest measured effect in the dataset and it needs no strategy change.
2. **Make the engine rake-aware (2–3 d).** Multiply required call equity by 1/(1−0.07) on post-flop
   decisions, leave pre-flop-terminating pots alone (no-flop-no-drop is confirmed), and mirror it in
   `shared/sim/hero.ts` so the simulator stops flattering every marginal call. Then re-run the
   simulator's strategy comparison — every prior A/B was run in a rake-free world.
3. **Stamp currency on `session-start` (0.5–1 d)** and halt on Gold Coin / play-money tables. The
   25/50 session proves the app will happily grind a currency that cannot be redeemed, and that such
   hands enter the fleet dataset undetected.

## What would falsify this

- **Rake.** If `hand-end.rakeBB`'s nulls are *not* missing-at-random — e.g. reads fail
  systematically on the biggest pots — the 14–24 bb/100 burden is biased. Test: compare the pot-size
  distribution of null-rake vs non-null hand-ends in a 1.8.0 export with ≥2,000 raked hands.
  The 0.05/0.1 figure rests on **217 flop hands from one user**; the 0.01/0.02 figure on one user's
  replay. A second 1.8.0 export at 0.1/0.2 would settle it.
- **The stake gradient.** 0.1/0.2's +24.4 ±47.1 is 82% one user (harrytides) on one site. If a
  second user at 0.1/0.2 comes back negative, recommendation 1 collapses to "don't play 2NL" and
  nothing more. The gradient also predates today's three bug fixes.
- **Rake-awareness.** If adding the 1.075 equity multiplier moves fewer than ~2% of replayed
  decisions (run it the way the value-bet tolerance was validated — memory: *value-bet tolerance*,
  16/4,067 flips), the lever is smaller than claimed and recommendation 2 drops below #4.
- **Rakeback.** If Stake support confirms poker rake earns the full 3.5% *and* poker pot
  contributions count 1:1 toward VIP wagering, the VIP lever at 0.5/1+ is worth re-checking — at
  $1/bb the 33,000-hand Bronze threshold becomes ~10,000 hands. I found no source that settles it;
  one support ticket would.
- **Auto-seating.** If stake.us auto-seating is real and unavoidable, §5's traffic and the entire
  table-selection thesis apply only to stake.com.
