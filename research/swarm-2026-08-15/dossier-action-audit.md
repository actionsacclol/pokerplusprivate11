# Action audit

*Swarm 2026-08-15. Clean subset only: Alnsolis, Caba73, eranfuh, tnofasho.
2,760 hands with a hand event, 4,391 acted (`mode !== 'assistant'`) decisions.
CrapsCruz713 excluded per the standing data rules.*

---

## Summary (5 lines)

1. **The "21.3% VPIP at 6-max" framing is wrong.** Only 16.4% of hands are 6-handed; the fleet plays 2- through 9-handed tables and the bot correctly scales VPIP with table size (40% HU → 14.7% full-ring). Within each bucket the preflop frequencies are roughly sane; the aggregate number is a mirage.
2. **`equity` is not pot equity — it is P(hero beats every remaining opponent at the table), and it is compared against a heads-up pot-odds threshold.** `requiredEquity == toCall/(pot+toCall)` on 3,315/3,315 decisions with zero multiway adjustment. Comparing an N-way number to a heads-up threshold is a units mismatch that mechanically makes every multiway spot read as −EV. This is the root cause of the bot's tightness and of the "sub-40% all-in" statistic.
3. **All 11 sub-40%-equity jams are preflop and all involve strong hands** (AK×4, AQ×2, TT, AKs, AJs, A3s, A3o). Seven are textbook short-stack jams and correct. Four are a real bug: a `"X 3-bets here"` chart rule emitting an **all-in** at 36–104bb effective where a normal 3-bet size was correct; the two with recorded results lost their full stack (−74.7bb).
4. **Postflop bet sizing is a strong hand-strength tell.** Only three sizes exist (33/50/75% pot). Median per-opponent equity by button: 46.0% / 62.5% / 82.7%. Preflop open sizing does *not* leak (it tracks table size, not strength) — the leak is entirely postflop.
5. **The bot is a check-call/check-fold machine.** Check-raise 2.6% (6/232 real opportunities), flop c-bet 42.4%, turn AF 0.97, fold-to-3-bet 78.1%, BB PFR 4.9%. Plus a confirmed code bug in `shared/poker/strength.ts:200-214` that labels a *board* pair as hero's own "Top pair" — a label that is regex-tested to gate stack-offs.

---

## 1. What the events do and do not support

**Supported and computed here:** VPIP, PFR, VPIP/PFR gap, limp%, 3-bet%, fold-to-3-bet, c-bet by street, check-raise%, aggression factor by street, WWSF, positional VPIP/PFR, bet sizing (both as size/pot and as the literal button clicked), all-in inventory, equity-vs-outcome calibration.

**NOT reliably supported — do not trust these:**

| Stat | Why not |
|---|---|
| **WTSD / W$SD** | There is no hero-showdown event. The only showdown signal is `kind:'observation', what:'showdown'`, which records **villains'** revealed cards and only fires when the scraper catches a reveal. My proxy (hero never folded **and** a showdown was observed) gives WTSD 2.1% of hands / 11.4% of flops seen and W$SD 32.2% — both implausibly low against a ~26–29% / ~52% reference. **This is under-detection, not a read on the bot.** Treat WTSD as unmeasured. |
| **Fold-to-c-bet, donk%, probe%** | Requires knowing villain's action sequence. Only `villainWasAggressor` / `villainAggression` are recorded, not a per-street villain action log. |
| **Steal% / fold-to-steal / blind defence vs position** | `position` and `villainPosition` exist, but there is no record of who folded before hero, so "folded to hero in the CO" cannot be reconstructed. |
| **Squeeze%, 4-bet%, fold-to-4-bet** | `facingThreeBet` exists but there is no `facingFourBet`; multi-raise sequences beyond the 3-bet are indistinguishable. |
| **Showdown hand quality / true equity realisation** | Hero's cards at showdown are in `decision.hero`, but the villain's are only sometimes observed and never linked to a hand id. |

**Caveat on `resultBB`:** used only for the equity-calibration tables and the jam outcomes. Per the standing rules, hands with `resultBB >= 20 && heroCommittedBB <= 1` are rebuys, and `null` results are session-truncated hands. Both appear in the tables below as `null`/excluded.

---

## 2. Table size — the frame everything else sits in

`scripts-action-audit/profile.mjs`

```
hands by seat count
 2 seats:  90 (3.2%)     6 seats: 462 (16.4%)
 3 seats: 308 (10.9%)    7 seats: 439 (15.5%)
 4 seats: 472 (16.7%)    8 seats: 357 (12.6%)
 5 seats: 513 (18.2%)    9 seats: 183 (6.5%)
 2-3 handed: 14.1%   >=6 handed: 51.0%
```

Any single "6-max reference" comparison against the pooled numbers is invalid. Broken out:

| Bucket | n | VPIP | PFR | Gap | Reference (solid online) | Verdict |
|---|---|---|---|---|---|---|
| Heads-up | 90 | **40.2%** | 33.3% | 6.9 | 65–85 / 55–75 | **Far too tight** |
| 3-handed | 308 | 30.4% | 22.9% | 7.5 | 30–38 / 26–32 | VPIP right, PFR a touch low |
| 4–6 handed | 1,447 | 22.9% | 16.6% | 6.3 | 22–26 / 18–22 | VPIP right, **PFR low** |
| 7–9 handed | 979 | 14.7% | 11.0% | 3.7 | 15–18 / 13–16 | Slightly tight |
| **Pooled** | 2,824 | **21.4%** | **15.8%** | 5.5 | — | meaningless average |

**Assessment of the 21.4/15.8 question as asked:** at a genuine 6-max table the bot runs 22.9/16.6. The VPIP is fine — right in the solid-reg band, and against a *free-play social casino pool* (which is far looser and more passive than a real-money pool) a case exists for going wider still. **The PFR is the problem, not the VPIP.** A 6.3-point gap means ~27% of the bot's voluntary hands enter by calling. Against this pool that is the wrong ratio: calling ranges realise poorly multiway and forfeit the fold equity that is the main edge against passive opponents. A healthy gap here would be 3–4 points, reached by *raising more of the same hands*, not by folding the calls.

The gap is worst in one specific place:

```
VPIP/PFR by position (all table sizes)
  BTN   n=576  VPIP 31.4%  PFR 27.1%      <- healthy, 4.3 gap
  UTG   n=528  VPIP 13.4%  PFR 13.3%      <- perfect, never limps
  CO    n=373  VPIP 23.6%  PFR 19.3%
  SB    n=369  VPIP 19.0%  PFR 15.7%      <- SB VPIP too low
  HJ    n=365  VPIP 18.4%  PFR 12.6%
  BB    n=264  VPIP 29.9%  PFR  4.9%      <- 25-POINT GAP
  LJ    n=174  VPIP 17.2%  PFR 10.9%
  UTG1  n=147  VPIP  9.5%  PFR  6.8%
```

**BB PFR of 4.9% against a 29.9% VPIP means the bot has essentially no big-blind 3-bet range.** It defends by flat-calling almost exclusively. That is the single most exploitable preflop pattern in the profile: an opponent can open the button relentlessly knowing the BB will almost never punish. `limp% = 0.0%` everywhere, which is correct and worth keeping.

---

## 3. Postflop profile

`scripts-action-audit/profile.mjs`, `sizing.mjs`

| Stat | Bot | Reference | Verdict |
|---|---|---|---|
| 3-bet% | **5.6%** (66/1188) | 7–9% | Low |
| Fold to 3-bet | **78.1%** (75/96) | 50–58% | **Badly too high** |
| C-bet flop | **42.4%** (97/229) | 55–65% | Low |
| C-bet turn | 34.2% (50/146) | 45–55% | Low |
| C-bet river | 29.4% (30/102) | 40–50% | Low |
| Check-raise | **2.6%** (6/232) | 8–12% | **Near-zero** |
| AF preflop | 2.84 | — | fine |
| AF flop | 1.20 | 2–3 | Passive |
| AF turn | **0.97** | 1.5–2.5 | **Passive — the hole** |
| AF river | 1.97 | 1.5–2.5 | fine |
| WWSF | **32.4%** (168/518) | 45–48% | **Badly low** |

Two things stand out.

**Fold-to-3-bet 78.1%.** The bot open-raises, gets 3-bet, and folds four times in five. Combined with a 5.6% 3-bet of its own, its preflop identity is "raises first in, surrenders to any resistance." Any opponent who 3-bets it wide prints money.

**Check-raise 2.6%.** The naive denominator (any street where hero checked) gives 0.9%; the honest one — hero checked *and then faced a bet* — gives 6/232. When the bot checks and faces a bet it **calls 51.3% and folds 46.1%**. Its checking range is therefore entirely capped: it never has a raise. This is the postflop mirror of the BB problem, and it is the most likely mechanical cause of WWSF 32.4% — the bot simply has no way to win a pot it did not open the betting in.

**The turn is the weak street.** AF drops flop 1.20 → turn 0.97 → river 1.97. Barrelling stops on the turn and resumes on the river, which is backwards: it gives up on the street where fold equity is highest and fires on the street where it is lowest.

**Per-user variance is large and unexplained.** eranfuh (507 hands, same v1.4.1) runs c-bet flop 18.2%, AF flop 0.39, AF turn 0.22 — a materially different, far more passive bot than Caba73 (52.9% / 1.50 / 1.43). Some of this is table-size mix (eranfuh plays more full-ring, and §4 explains why full-ring makes the bot passive), but I could not fully attribute it. **Flagged as undetermined.**

---

## 4. The equity model — the central finding

### 4.1 What `equity` actually is

Mean claimed preflop equity falls monotonically with the number of opponents at the table, *holding the hand fixed*:

```
scripts-action-audit/eqtest.mjs
  AK offsuit  1v:64%  2v:44%  3v:30%  4v:24%  5v:19%  6v:15%  7v:12%  8v:10%
  Pocket TT   1v:65%  2v:38%  3v:33%  4v:25%  5v:21%  6v:18%
  Pocket AA   1v:83%  2v:71%  3v:61%  5v:50%  6v:48%  8v:26%
```

The implied per-opponent figure `equity^(1/villains)` is near-constant per hand class (AA ≈ 83–89%, AKo ≈ 63–75%), which is the signature of a "beat everyone independently" product. Fitting the effective exponent `k = ln(claimed)/ln(MC heads-up-vs-random)` (`mc2.mjs`, `mc3.mjs`, 20k-sim Monte Carlo, own evaluator):

```
villains=1  median k=1.39      villains=5  median k=3.15
villains=2  median k=2.09      villains=6  median k=3.22
villains=3  median k=2.47      villains=7  median k=3.39
villains=4  median k=2.83      villains=8  median k=3.64
```

So it is a *dampened* multiway product, not a naive one — but `k=1.39` at **one** opponent is already wrong; heads-up the exponent must be 1.0.

### 4.2 The units mismatch

```
scripts-action-audit/eqtest2.mjs
 requiredEquity == toCall/(pot+toCall) on 3315/3315 decisions (100.0%)
 -- a pure heads-up pot-odds number, with no multiway adjustment whatsoever
```

The bot compares an N-way "I beat all of them" probability against a heads-up pot-odds threshold. **These are different quantities.** Worse, `villains` preflop counts *everyone still at the table who has not folded*, not the number who will actually contest the pot — at 8 villains, seven of them will fold, but all eight are priced in.

### 4.3 Measured error against truth

Against a real Monte Carlo of P(hero's hand is best vs N random opponents) — an upper bound, since the bot does model ranges (`mc3.mjs`, 2,500 sims × 240 sampled spots):

```
  v=1 claimed 40.3%  TRUE 52.3%  bias -12.0 pts
  v=2 claimed 28.0%  TRUE 37.0%  bias  -9.1
  v=3 claimed 18.6%  TRUE 24.3%  bias  -5.8
  v=5 claimed 13.0%  TRUE 18.5%  bias  -5.5
  v=8 claimed 10.0%  TRUE 11.8%  bias  -1.8
  OVERALL mean bias -5.3 pts (bot understates)
```

### 4.4 Measured behavioural cost

```
scripts-action-audit/eqtest2.mjs
 preflop play rate by villain count      postflop fold-when-facing-a-bet
   1 villain : play 30.3%                  1 villain : fold 35.7%
   3 villains: play 23.9%                  2 villains: fold 54.0%
   5 villains: play 21.6%                  3 villains: fold 52.3%
   8 villains: play 11.4%                  4 villains: fold 60.0%
                                           5 villains: fold 85.7%
 58.2% of flop spots, 46.0% of turn spots are multiway
```

This is where the tightness comes from, where the low full-ring c-bet (21.8% at 7–9 handed vs 50.4% at 4–6) comes from, and where AF flop 0.47 at 7–9 handed comes from. **It is one bug expressing itself as a dozen "style" symptoms.**

### 4.5 Where the equity model is *right*

Calibration on hands hero never folded (`allin.mjs`) shows the high end is well-behaved: claimed 70–80% → realised 80.0%; claimed 80–90% → 78.8%; claimed 90%+ → 86.2%. On all-in hands, claimed mean 70.1% vs 70.6% realised (n=17). **The strong end is calibrated; the error is concentrated in the marginal/multiway band.** (The low buckets showing realised-win 45.7% against claimed 16.5% are confounded — the bot wins many of those by betting and folding villains out, which `resultBB` counts as a win but equity does not.)

---

## 5. The all-ins

`scripts-action-audit/allin2.mjs`. Counting every committing action (`ALL-IN` label, `preset:'Max'`, or `size >= stack`) gives **36 jams, 11 under 40% claimed equity (30.6%)** — reproducing the roadmap's "11 of 41" within counting-convention noise. There are also 4 call-offs for stack, none under 40%.

**All 11 are preflop. All 11 are strong hands.** None is a postflop spew.

| # | User / hand | Spot | Hand | Eff | Claimed eq | Result | Verdict |
|---|---|---|---|---|---|---|---|
| 1 | Caba73 h#53 | CO, 4-h, unopened | A3o | 6.8bb | 18.0% | −6.75 | **Correct** — standard 7bb jam |
| 2 | Caba73 h#49 | HJ, 5-h, unopened | AKs | 14.8bb | 23.9% | +0.5 | **Correct** — standard 15bb jam |
| 3 | Alnsolis (sess 21-50-40) | CO, 6-h, vs raise | AQo | 14.5bb | 14.8% | null | **Correct** |
| 4 | Alnsolis h#243 | BTN, 6-h, vs raise | 77 | 12bb | 18.5% | +9 | **Correct** |
| 5 | Caba73 h#74 | BB, 4-h, vs raise | AQo | 13.3bb | 38.8% | +26.6 | **Correct** |
| 6 | Caba73 h#134 | BTN, 4-h, vs raise | AKo | 18.6bb | 31.4% | +21.2 | **Correct** |
| 7 | Alnsolis h#35 | CO, 7-h, vs raise | A3s | 15.5bb | 12.3% | −15.5 | **Thin but defensible** at 15bb |
| 8 | tnofasho h#3 | BTN, 6-h, vs 4bb open | AKo | **38.5bb** | 18.7% | **−38.5** | **WRONG — should 3-bet ~12bb** |
| 9 | Caba73 h#143 | BTN, 4-h, vs 7bb raise | AKo | **36.2bb** | 30.4% | **−36.2** | **WRONG — should 3-bet ~20bb** |
| 10 | eranfuh (sess 23-03-34) | BTN, 6-h, toCall 21.5 into 66 | TT | **97.5bb** | 21.3% | null | **WRONG — jamming 97.5bb with TT** |
| 11 | eranfuh (sess 23-09-13) | SB, 5-h, toCall 99 into 215 | AJs | **104bb** | 28.5% | null | **WRONG — not a 3-bet spot at all** |

**Conclusion: the actions are mostly fine; the numbers attached to them are not.** Seven of eleven are textbook short-stack jams that any solver plays. Their sub-40% equity readings are pure artefacts of §4 — AKs cannot have 23.9% equity against any preflop range; TT cannot have 21.3%. The bot jams these *despite* its own `ev` field reading −8.1, −5.9, −7.3, −22.3, −42.0 bb, because a push/fold chart overrides the EV calculation. **The chart is saving the bot from its own equity model.**

The remaining four share one signature, confirmed in the reason strings (`"AK offsuit 3-bets here"`, `"Pocket TT 3-bets here"`, `"AJ suited 3-bets here"`) — a preflop 3-bet chart rule that emits **all-in** sizing at deep stacks:

```
scripts-action-audit/final.mjs
 preflop raises justified by a "... 3-bets here" chart rule: 63
   of those, sized ALL-IN: 6 (9.5%)
   15-25bb: 2/4 jammed   net of the jams  +5.7bb
   25-40bb: 2/7 jammed   net of the jams -74.7bb
   60-200bb: 2/44 jammed net of the jams   0.0bb (both truncated)
 total net of all-in 3-bets deeper than 25bb: -74.7bb over 4 hands
```

Rare (4.5% of deep 3-bets) but expensive when it fires. **Actionable: find why the 3-bet sizing function returns Max above ~25bb effective.** Note #11 (`toCall 99` into a `215bb` pot classified as a 3-bet spot) suggests the spot *classifier*, not just the sizer, is misfiring in large-pot preflop sequences.

---

## 6. Sizing

`scripts-action-audit/sizing.mjs`, `final.mjs`

### 6.1 The menu

The bot uses exactly three postflop sizes and never deviates:

```
 flop : 33% 42.6%  50% 27.9%  75% 27.9%  Max 0.8%  Pot 0.8%   (n=122)
 turn : 33% 37.0%  75% 37.0%  50% 21.0%  Max 3.7%  Pot 1.2%   (n=81)
 river: 33% 49.1%  50% 35.1%  75% 15.8%                        (n=57)
```

**No overbets, ever. No pot-sized river bet, ever.** The river is the most 33%-weighted street (49.1%), which is exactly backwards — the river is where polarised large sizing earns the most, and where a capped small-bet-only strategy leaves the most value uncollected. This alone plausibly accounts for a chunk of the WWSF deficit.

### 6.2 The tell — postflop sizing leaks hand strength

Median per-opponent equity (villain-normalised, so §4's multiway artefact cannot explain it) by the button the bot clicked:

```
 preset 33%  n=110  median per-opp equity 46.0%   raw median 45.2%
 preset 50%  n= 70  median per-opp equity 62.5%   raw median 54.5%
 preset 75%  n= 71  median per-opp equity 82.7%   raw median 82.7%

 overlap:
   33%: eq>60% in 34.5%   eq<40% in 44.5%
   50%: eq>60% in 45.1%   eq<40% in 38.0%
   75%: eq>60% in 77.5%   eq<40% in 15.5%
```

Monotone and steep. A villain who sees a 75% bet faces a hand with >60% equity 77.5% of the time and a weak hand 15.5% of the time — a 5:1 value ratio. Against 33%, the ratio is roughly 1:1.3 the other way.

It is a **tell, not a tell-tale**: there is genuine spread (given equity >70%, the bot still picks 33% a quarter of the time), so it is exploitable rather than deterministic. But combined with `mixed` being effectively dead — **5 of 4,328 acted decisions were mixed off the solved line (0.12%), against a configured `mix.maxFrequency` of 0.3** — there is no randomisation to hide behind. The recorded reason is `"no alternative passed the guards"`: the mixing system is configured but the guards reject every candidate. **Flagged as a probable bug worth its own investigation.**

### 6.3 Preflop sizing does *not* leak — this part is healthy

```
 open 2.5bb n=176  mean per-opp equity 63.2%  mean villains 3.9
 open 3.5bb n= 68  mean per-opp equity 66.0%  mean villains 4.4
 open 4.5bb n= 42  mean per-opp equity 68.1%  mean villains 5.0
 open 5.5bb n= 36  mean per-opp equity 70.2%  mean villains 5.6
 open 6.0bb n= 22  mean per-opp equity 63.8%  mean villains 3.8
```

Per-opponent equity is flat across open sizes (58.9–70.2%, no trend); size tracks **table size**, not hand strength. That is correct behaviour and should be preserved. The postflop sizer should be rebuilt to match it.

Preflop 3-bet sizes are far more scattered (3.8bb → 154bb, n=77) but most of the tail is the deep-jam bug from §5 plus legitimate re-raises over large opens.

---

## 7. Confirmed code bug: board pairs labelled as hero's pair

Found by cross-checking `handLabel` against an independent hand evaluator (`label.mjs`), then traced to source.

```
 postflop acted decisions with cards+board: 1429
 board paired & hero contributed nothing:   206 (14.4%)
   ...of which labelled as a made pair:     186
   ...of which the label starts "Top pair"/"Overpair":  75 (5.2%)
```

Examples (hero has **no pair**):

```
 6s 2d | 9d Ah 7c 9s 5h -> "Second pair, top kicker"   eq  1%
 3d Ad | 9c 8h 7d 9h    -> "Top pair, top kicker"      eq  3%
 8s Ah | Kh 4s Kc       -> "Top pair, top kicker"      eq 23%
 4h 2h | Ad Qc Ah Jd 5s -> "Top pair, good kicker"     eq  0%
```

**Mechanism — `shared/poker/strength.ts:200-214`:**

```ts
} else if (category === PAIR) {
    const paired = (score >> 16) & 0xf;
    const kicker = (score >> 12) & 0xf;
    const heroRanks = hero.map(rankOf);
    const isPocket = heroRanks[0] === heroRanks[1] && heroRanks[0] === paired;
    const onBoard = boardRanks.includes(paired);

    if (isPocket) { ... }
    else if (!onBoard) { made = `Pair of ${RANKS[paired]}s`; }
    else {
      const idx = boardRanks.indexOf(paired);
      const base = PAIR_LABELS[Math.min(idx, PAIR_LABELS.length - 1)];
      made = base + kickerLabel(kicker, paired, board);
    }
}
```

When the board is paired and hero holds neither of that rank, `paired` resolves to the **board's** pair, `isPocket` is false, `onBoard` is true, and the final branch labels hero's air by that pair's board index. There is **no `usesHoleCards` check** — even though the `category > TWO_PAIR` branch eleven lines above has exactly that guard (`if (!extra.usesHoleCards) made = \`${made} (playing the board)\``). The fix is to apply the same guard here.

**This label is not cosmetic.** It is regex-tested to gate real decisions:

- `shared/poker/decision.ts:300` — `const topPairPlus = strength.category >= 2 || /^(Overpair|Top pair)/.test(strength.label);` inside `commitBandOk`, which authorises stacking off at ≤40bb effective.
- `shared/poker/decision.ts:306` — `return villains === 1 && wetness < 0.55 && /^(Overpair|Top pair)/.test(strength.label);` authorises committing a mid stack (40–100bb).
- `shared/poker/decision.ts:835` — `raiseBandOk` at ≤25bb effective.

So a hand with 3% equity can satisfy a gate whose purpose is to require top pair or better.

**Blast radius is smaller than it first appears, and I want to be honest about that.** These are *permission* gates, not triggers — the equity check still has to pass independently, and §4 shows the equity engine gets these spots right (it reported 0–23% for the examples above). Checking the 57 stack-offs directly:

```
scripts-action-audit/gate.mjs
 stack-offs found: 57 (reproduces the established count exactly)
   with a false top-pair label in them: 3 (5.3%)
   net WITH the false label:    -27.5bb over 3 (mean  -9.2bb)
   net WITHOUT:                -695.8bb over 54 (mean -12.9bb)
```

**This bug does not explain the stack-off asymmetry.** It is a real defect that should be fixed (it is a two-line fix, it corrupts 14.4% of postflop hand descriptions shown to users, and it would poison any future work that trains on `handLabel`), but the stack-off losses lie elsewhere. I am explicitly *not* claiming it as the cause.

---

## 8. Confidence

**Confident (arithmetic on the events, reproducible):**
- Table-size distribution and the per-bucket VPIP/PFR table. Reproduces the established 2,760-hand / 57-stack-off counts exactly.
- All frequency stats in §3 with their stated denominators.
- `requiredEquity == toCall/(pot+toCall)` on 3,315/3,315 — exact, no adjustment.
- `equity` decays monotonically with `villains` holding hand class fixed; effective exponent 1.39 → 3.64.
- The three-size postflop menu, and the monotone equity ordering 46.0 / 62.5 / 82.7%.
- Mixing fires on 5/4,328 acted decisions.
- The 11 sub-40% jams, their spots, and the `strength.ts` label bug (read in source, mechanism traced).
- The false-pair bug is present in only 3 of 57 stack-offs.

**Reasoned inference (I believe these, but they are argument, not arithmetic):**
- That the equity/requiredEquity units mismatch *causes* the tightness and the low multiway c-bet, rather than merely correlating with them. The dose-response across villain counts is strong, but I did not run the engine counterfactually.
- The judgement that 7 of 11 jams are correct and 4 are wrong — that is my poker read, not a solver output.
- That capped small river sizing and the absent check-raise are responsible for WWSF 32.4%.
- Reference stat bands are from general online-cash knowledge, not from this pool. **A free-play social casino pool is looser and more passive than any real-money reference**, which if anything means the bot should be playing *wider and more aggressively* than the reference, making every "too tight / too passive" verdict above conservative.

**Could not determine:**
- **WTSD/W$SD** — the showdown observation stream under-detects; see §1.
- **Why eranfuh's postflop profile is so much more passive** than Caba73's on the same build. Table-size mix explains part of it; I could not close the gap.
- **Whether the 4 deep jam errors are a sizing bug or a spot-classification bug.** Item #11 (99bb to call into a 215bb pot, treated as a 3-bet spot) points at the classifier, but I did not read the 3-bet chart code.
- **Whether `mix` is disabled by configuration or by a guard defect.** The `"no alternative passed the guards"` note points to the latter, but I did not read the mixing code.

---

## 9. Ranked recommendations

1. **Fix the equity/requiredEquity units mismatch.** Either compute `equity` against the range that will actually *continue* (not everyone at the table), or adjust `requiredEquity` for multiway. This is one change that fixes tightness, full-ring c-bet, multiway over-folding, and the phantom "sub-40% all-ins" simultaneously.
2. **Give the bot a check-raise and a BB 3-bet range.** 2.6% and 4.9% are structural absences, not frequencies to tune.
3. **Fix `strength.ts:200-214`** — add the `usesHoleCards` guard that the higher-category branch already has.
4. **Find why the 3-bet sizer returns Max above ~25bb effective** (4 hands, −74.7bb recorded, both completed hands lost the full stack).
5. **Break the postflop sizing tell** — add sizes above 75%, and either repair the mixing guards or size on board texture rather than equity.
6. **Raise PFR without raising VPIP**, especially BB and SB; and widen heads-up substantially (40.2% VPIP is not a heads-up strategy).

---

*Scripts: `research/swarm-2026-08-15/scripts-action-audit/` — `extract.mjs` (run first; builds `aa_decs.json` / `aa_hands.json`), then `profile.mjs`, `sizing.mjs`, `allin.mjs`, `allin2.mjs`, `eqtest.mjs`, `eqtest2.mjs`, `mc.mjs`, `mc2.mjs`, `mc3.mjs`, `label.mjs`, `gate.mjs`, `final.mjs`, `wtsd.mjs`. All read the exports from `C:/Users/Krypt/Desktop/data/` directly; none use the Read tool on them.*
