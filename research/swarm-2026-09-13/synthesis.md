# Swarm 2026-09-13 — synthesis: how to make this bot profitable on Stake

Seven agents, seven dossiers, in this folder. This ranks what they found. It is
a draft for adversarial review, not a decision.

## Verdict

**The bot plays winning poker and hands all of it to the house.** Measured over
12,326 pooled hands the net is **+1.1 ±15.2 bb/100**; the seat pays **19.1
bb/100 of rake at 0.01/0.02 and 14.1 at 0.05/0.1**. Gross of rake this is a
**+15 to +26 bb/100 winner**. Rake is not one problem among several, it is the
entire deficit, and `grep -rn rake shared/` hits only the recorder — the engine
has never priced it.

That reframes all four of the questions asked. Three of them are dead ends and
the fourth is smaller than it looks:

| asked | verdict | why |
|---|---|---|
| auto table changing | **no, beyond measurement** | edge 0 to +30 bb/100, CI spans zero on modern builds; every leave rule cut 40–80% of volume; Stake shipped auto-seating this year specifically to stop table selection, and names seating scripts as prohibited |
| tournaments | **no** | 10% rake vs 7%; the pre-rake edge cannot pay it (ROI −7% to −10%); two hard blockers make one unplayable today |
| strategy change | **yes, but only sizing** | decision quality is largely fixed; the remaining lever is bet size |
| opponent profiling | **mostly no** | labels predict nothing postflop; 24 engineer-days for +0.2 to +3.8 bb/100 |

**Strategy can close +6 to +20 bb/100. Stake selection is worth +25 to +35.**

## What is already fixed (today, before this swarm)

Folded blinds counted as live villains preflop; a play-money table booked in
chips; limits enforced from half-typed values; and — caught by the tournaments
agent mid-swarm — antes reaching a limper-inference that assumed the only dead
money was two blinds, inventing a phantom limper on every ante hand. All four
landed with tests; 479 pass.

## Ranked plan

### 1. Stake steering (1.5 d) — the only replicated lever
−13.4 bb/100 at 0.01/0.02, +9.7 at 0.05/0.1, +24.4 at 0.1/0.2, and a big blind
is worth ten times more at the top. **The simulator reproduces 26.6 of the
measured 34.5 bb/100 gradient with identical strategy and no rake at all**,
driven by stack depth (62.6 vs 96.1bb) and multiway frequency. So this is
population, not rake, and there is no strategy fix for micro. The Autopilot page
already shows the warning; make it a Start gate with an override.
Files: `src/pages/Autopilot.tsx`, `shared/limits.ts`.

### 2. Iso-raise sizing (1 d, server pack) — biggest single strategy number
Hero isos one limper to **3.5bb — precisely the size this pool folds to 19% of
the time** — on 8.7% of all hands. At >5.5bb they fold 69% (n=886). `isoBig`
(5.5 + 1/limper) is positive in all three simulated cells (**+8.9 ±9.0 pooled**)
with an independent arithmetic bound of **+3.5 to +10.9 bb/100**. The strength
confound was checked and does not appear: villains' shown holdings show no
gradient by bet size. Board texture remains unquantified — the residual caveat.
This contradicts tier2 R6(b), which assumed the pool was price-*inelastic*.
Ships in `hornbotv2` `scout-strategy.ts`, not client charts.

### 3. Rake in the EV maths (2–3 d)
Required call equity scaled by 1/0.93, **postflop only** (no-flop-no-drop is
confirmed: 81/81 and 426/427 hands). Note honestly: this does not reduce rake
paid, it stops the engine pricing calls against a pot it will not fully win. The
gain is marginal-call accuracy, not the 14–19 bb/100 burden.
Files: `shared/poker/odds.ts`, `decision.ts`, `shared/sim/hero.ts`.

### 4. River bet sizing up (1 d, with the pack)
The sizing sweep separates cleanly by street: **river up is good, adding the
turn makes it worse, the flop is sign-unstable.** Ship river only. Hero
currently bets a 0.5-pot median, living in the 43–51% fold band and almost never
reaching 73–78%.

### 5. Big-blind flat defend (1–2 d)
The one surviving preflop leak: −201 ±144 bb/100 against −73.6 for folding the
same spot (blind-carry cancels), −1.27bb per defend, negative for 4 of 5 users,
concentrated against raises >3.5bb. Tighten the defend against large raises.

### 6. Reads: downside removal only (4 d)
`useOpponentReads` is a **null treatment** — it changed the villain range on 7
of 331 decisions and 0 of 252 preflop ones, so every reads-on/off cohort ever
compared was the bot against itself. `observedOf()` never populates
`threeBet`, so the guard written to stop a 3-bet bug is inert, and the focus
villain's read is applied to all N villains. Fix both, and add a **one-sided
clamp**: a read may only tighten a villain's range facing aggression, never
widen it. Do not build the shared store — encounter-weighted it is a cold-start
fix (+16 to +27 coverage points for a new user, +2 to +7 established), not a
steady-state edge.

### 7. Currency and site recording (0.5–1 d) — blocking data gap
`session-start` records neither. `settings.tableUrl` is a user setting, not a
table property, so Gold Coin play-money hands enter the fleet dataset undetected
and stake.us/stake.com are pooled despite different rake caps and pools.

### 8. Measurement (2.5 d)
Per-hand sd on modern builds is **8.51, not 11** — a ±25 bb/100 verdict is
**4,440 hands, one round**. Field floor is ~30 bb/100; anything smaller belongs
to the paired simulator (sd 4.35/deal, 8× variance reduction). Add the randomised
`arm` field, the mSPRT boundary (τ = 0.20 bb/hand), 10 recorder fields and 8
integrity gates. Style tuning **is** in `strategyHash` — stop cohorting on
`tuning` separately, it double-splits.

## Rejected, with reasons

- **Tournaments.** 10% vs 7% rake; ROI −7% to −10%; the stake guard halts at the
  end of level 1 and table balancing changes `tableId`, which halts too.
  Separating +10% ROI from zero needs ~700–1,000 SNGs (32–45k hands).
- **Auto-join / seat selection / multi-tabling.** Seat selection's estimates run
  *backwards* (fish on hero's left +40.7 ±77.9). Multi-tabling doubles rake, not
  winnings. Auto-join crosses the app's no-money principle for an edge whose CI
  spans zero.
- **Shared opponent store.** 24 engineer-days for +0.2 to +3.8 bb/100.
- **Rakeback / VIP.** <1 bb/100; VIP Bronze needs ~33,000 hands for ~$15.
- **Further calldown tightening.** Refuted: 1.8% of hands, −147bb, the 2+-street
  bucket is positive, zero calls of a bet ≥75% pot in 9,577 hands, and three
  tightening variants flipped **zero** decisions in 7,500 deals.
- **Constructed exploits.** `nit` −6.6 pooled; `thinValue` −2.4 ±3.2. Only 3–6%
  of the pool clears `foldToCbet ≤ 0.40`. Two variants that looked good on micro
  alone reversed sign when 0.05/0.1 was added.

## The honest caveats

- The **+24.4 at 0.1/0.2 is 82% one user on one site**; the 0.05/0.1 rake figure
  rests on 217 flop hands from one user; `rakeBB` is null on 156/476 AnteUp
  hand-ends (argued missing-at-random, not proven).
- The table-selection fish signal is **era-confounded**: +91.7 pre-1.6.0 but
  +10.4 [−20.7, 43.0] on 1.6.0+, and 0.01/0.02 carries most of the magnitude —
  which the stake rule already addresses.
- Everything the fleet has ever recorded **mixes two sites**.
- The whole autopilot is outside Stake's stated poker terms, which prohibit
  partially automated bots. That is a business decision, not a technical one,
  but it should not be discovered later.

---

# POST-REVIEW FINAL RANKING (supersedes everything above)

Two adversarial reviewers attacked the draft. Between them they refuted the
top two recommendations, downgraded a third, and found a latent defect none of
the seven research agents saw. The plan below is what survived.

## What the reviews destroyed

| draft claim | verdict | what is actually true |
|---|---|---|
| stake steering is "the only replicated lever" | **confounded** | build version is not evenly spread across stakes (2NL is 43% 1.7.0, 20NL is 0% 1.7.0). Within 1.6.0 it holds; within 1.7.0 it reverses. Clean within-user/within-build delta: **+68.5 ±59.4**, 3 of 4 users the same way, one reversed. Direction probably real, the quoted numbers are not. |
| iso sizing "+8.9 ±9.0 confirmed by sim" | **not confirmed by sim** | `shared/sim/villain.ts` hardcodes `rng() < 0.85 ? CALL : FOLD` for a limper facing an iso, **with no size term**. Forced isos at 3.80/6.68/9.18bb all fold at 21%. The simulator is structurally incapable of testing a price-elasticity claim. |
| rake burden 19.1 bb/100 | **rate confirmed, burden unverifiable** | 7.0% flat and no-flop-no-drop both hold. But the `rake/pot ≤ 12–14%` filter drops 21% of hands whose mean rake is 5.2× the kept mean (unfiltered: 36.1 bb/100). Null-rake hands are **not** missing-at-random (flop pots 58.6 vs 41.0bb). The burden is probably *understated*. |
| "calldowns are refuted" | **zero power, not a null** | In 800 deals the bot makes 36 postflop calls; **0** face a ≥55%-pot bet and **0** pass `weakCatcher`. The variants could not bind. Field CI −137 ±435. Unresolved, not closed. |
| rake pricing = required equity × 1/0.93, 2–3 d | **near-no-op** | `decision.ts:1124` takes calls on `evC > 0`, not on equity clearing `required`. The real target is `evCall`/`evBet`/`evCheck`: 4–6 d, and blocked on the rake **cap**, which needs the site/currency that is never recorded. |
| iso sizing ships in the strategy pack | **no such mechanism** | the pack is `Record<string,string>` of range notation only. Sizing is hardcoded client-side, so it also reaches cracked builds. `STAKE_PREFLOP_PRESETS` tops out at 3BB — today's "3.5bb iso" is *clicked as 3BB*, and 5.5bb+ moves 8.7% of hands onto the typed-amount path that has ended fleet sessions before. |

## What survived

- **The iso fold gradient itself.** It beat every confound the reviewer built (re-raises, near-shoves, stack depth, limper count). The operative 3.5→6.5bb comparison is 19% vs 56% folding, n=25, bound **[+2.0, +13.3] bb/100**. Arithmetic only — no simulator support exists yet.
- **Rake is 7.0% flat, no-flop-no-drop**, on two independent sources, and the engine cannot see it.
- **Reads are a null treatment**, confirmed at code level: `observedOf()` never populates `threeBet`, and one focus villain's read is applied to all N villains.
- **Every rejection.** Tournaments, auto-join, seat selection, multi-tabling, the shared profile store and rakeback all stay rejected; nothing in either review rehabilitated them.

## Fixed during the swarm

Beyond the morning's four: **the strategy pack would have destroyed fleet
cohorting on deploy.** Each pack is watermarked per licence (±0.002 on every
fractional weight); `chartFingerprint()` hashed that verbatim and feeds
`strategyHash`, so every user would have reported a unique hash and cohorting
would have collapsed to one cohort per user, silently. Weights are now rounded
before hashing, and two servable charts that were missing from the fingerprint
(`vsr:OOP+1:call`, `vsr:OOP+2:call`) were added. Four tests pin it.

## Build order

Evidence infrastructure first, because **three of the four remaining
recommendations currently have no way to be tested.**

1. **Record site and currency in `session-start`** (0.5–1 d). Unblocks the rake
   cap, separates two pools that have always been mixed, and stops play-money
   Gold Coin hands entering the dataset. No strategy risk. Everything else
   depends on it.
2. **Add a feature-flag / `arm` field** (1 d). It does not exist anywhere, so no
   A/B in this plan is currently possible.
3. **Give the simulator rake and limper price-elasticity** (2–3 d).
   `shared/sim/table.ts:261` awards the whole pot and `villain.ts` folds at a
   constant rate. Until both are fixed the simulator cannot arbitrate the iso
   change, the rake change, or any sizing change — and a rake-aware hero would
   measure as a *loss* in it.
4. **Reads bug-fixes** (2 d of the 6–8 d item): populate `threeBet`, stop the
   all-villain fan-out. Pure defect removal, independent of the rest. **Skip the
   one-sided clamp** — it is a fold-more change on a bot with three fold gates
   and would mis-model the fish it targets.
5. **Iso sizing** (2 d) — only after 3, and only with the typed-amount path
   verified, since it moves 8.7% of hands onto it.
6. **Rake in the EV maths** (4–6 d) — after 1 and 3.
7. **BB flat defend** — the one surviving preflop leak, and the *only*
   recommendation the strategy pack can actually deliver (`vsr:BB:call`).

Stake advice: keep, worded as a direction rather than a number. The Autopilot
page was corrected during the swarm.

**Do not ship 5, 6 and 7 in one release** — they all touch preflop and none
would be separately attributable.

## The number that should govern expectations

Nothing here is field-decidable on its own. The field floor is ~30 bb/100 per
round; these effects are +2 to +13 each. Either the simulator becomes a
trustworthy arbiter (item 3) or these ship on argument rather than evidence.
