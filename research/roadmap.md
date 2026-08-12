All load-bearing claims verified against the code on disk (decision.ts:343-348 BB fallthrough, :576, :585, :624, :659, :669-671; charts.ts:479-494; response.ts:317-322; autopilot.ts:1709 / engine.ts:602). Roadmap follows.

# Engineering Roadmap: pokerai NLHE Autopilot → Profitable

## 1. TL;DR

The engine is a disciplined preflop TAG (VPIP 23 / PFR 19, only 19 −EV calls in 1,167 priced decisions) bolted to a postflop layer that almost never bets (c-bet 19.6%, zero river bluffs in 105 river decisions, non-showdown winnings +3 BB) and hero-calls big bets on an overconfident villain model. The headline −184 bb/100 is not a real measurement — 95% CI is ±170, and the three biggest pots (−1,135 BB, 64% of net loss) all show corrupted or missing table state — but the frequency data is clean and damning: the bot is maximally mis-fit to a pool that overfolds turns/rivers and underbluffs big bets. Fix state capture and one outright routing bug first, then aggression, then range discipline; no solver infrastructure is required for any Tier 1 item.

---

## 2. Tier 1 — do first (biggest bb/100 per effort)

### 1.1 Table-state capture integrity (not strategy, but it gates everything)
- **What:** Fix effective-stack reads (`effectiveBB: 1` while holding 464 BB), mid-hand position drift (45% of multi-decision hands), the never-set `heroWasAggressor` (false on all 956 hand events), and missing decision capture in large pots. Add hard sanity guards in `buildSpot`: refuse to act (check/fold safe-mode) when `effectiveBB` disagrees with `stackBB` by >50%, or position changed mid-hand.
- **Why:** The −464 QQ jam acted on `effectiveBB: 1`; a fold-only hand logged −100.8 BB; one internally contradictory session carries 62% of all losses. Any tuning before this is tuning against noise. Also: `heroWasAggressor === false` currently adds a permanent 0.06·pot penalty to every bet (decision.ts:670) — the capture bug is itself suppressing aggression.
- **Files:** `electron/system/autopilot.ts` (`buildSpot` ~1666, state capture upstream), `electron/system/engine.ts` (`buildSpot` 557), session logger. Enforce `npm run check:session` before every long run (per project memory — capture fails silently).
- **Validate:** In session.jsonl — zero fold-only hands with |resultBB| > 1.5; `heroWasAggressor` true on ~19% of hands (≈ PFR); position stable within a hand; `effectiveBB` ≤ `stackBB` always.

### 1.2 BB preflop routing bug + limp/iso branch
- **What:** `facingPreflopRaise = toCall > 1.05bb`, so a BB facing a min-raise or limp-complete (toCall ≤ 1 BB) falls through to the RFI branch (decision.ts:322-348), where BB has no opening range → auto-fold at line 347. Route any BB `toCall > 0` through defend logic (defend very wide vs min-raise — research says ~60%+); add a limp/iso branch: raise 4bb + 1bb/limper IP, 5bb+1 OOP, linear top ~15-25% range, instead of the current 2.5bb RFI-range "open" over limpers.
- **Why:** 41 of 43 BB decisions facing toCall ≤ 1 BB were folds, 39 citing "0% opening range" — folding A2s/A4o getting 3:1+. Critique estimates the BB fix alone ~5-10 bb/100. Also widen the BB defend chart one tier (`vsRaiseCharts`, charts.ts:220-247): BB folds 82.8% vs raises overall (baseline ~55-60%), with 44 folds of standard defends (KQo vs CO at 24.5% eq vs 19.2% needed).
- **Files:** `electron/system/autopilot.ts:~1696` and `engine.ts` (facing-raise detection: special-case BB), `shared/poker/decision.ts:290-348` (add BB-defend and iso branches), `shared/poker/charts.ts` (BB defend range, iso range).
- **Validate:** "not in the … opening range from BB" reason count → 0; BB fold-vs-raise from 82.8% → 55-65%; folds-with->5pt-edge from 90 → <30.

### 1.3 Postflop aggression overhaul (largest clean-data strategy leak, est. 15-30 bb/100)
- **What:** (a) As PFR on dry/disconnected boards, range-bet 33% without asking the EV question — a chart-style c-bet rule that bypasses the margin test; (b) drop the bet-vs-check margin (decision.ts:669-671) — with heroWasAggressor fixed, set `initiativeMargin` bonus for *having* initiative, not just penalty for lacking it, and cut the +0.04/villain term; (c) dampen `foldEquity = foldEquityOne^villains` (response.ts:322) — structurally pessimistic vs a pool that overfolds; calibrate `continueBar` to measured pool folding; (d) add barrel memory: if hero bet the prior street and got one caller, lower the bar to barrel scare cards (pool calls flop wide, folds turns/rivers — strategy brief).
- **Why:** C-bet 19.6% vs 55-65% winning baseline; 255 checks citing "fold equity is not enough", 56 while holding >50% equity; 26/23/15 bets across flop/turn/river; +3 BB total non-showdown. The pool's documented #1 weakness is folding to sustained aggression.
- **Files:** `shared/poker/decision.ts` (checked-to-hero branch 638-700, margin 669-671), `shared/poker/response.ts` (`modelResponse` 282+, foldEquity 322, `continueBar`), `shared/poker/texture.ts` (dry-board classification for range-bets). Needs a `heroWasAggressor`/prior-street-bet field threaded through `Spot`.
- **Validate:** Flop c-bet 19.6% → 50-65%; river bets with <50% equity > 0 (bluffs exist); non-showdown net meaningfully positive; "fold equity is not enough" reason count collapses.

### 1.4 Villain-range continuity + big-bet call-down discipline (est. 10-20 bb/100, concentrated in the loss tail)
- **What:** Three linked fixes in the range model. (a) **Persist and intersect** ranges across streets: a villain who called flop arrives on turn with the intersection of arrival range and flop-continue range — today `streetAggression=0` returns the full base range (charts.ts:479-494), and aggression *replaces* the base with fixed `CONTINUE_TIGHT/MEDIUM/WIDE` instead of intersecting. (b) Fix `villainWasAggressor: toCallBB > 0` (autopilot.ts:1709, engine.ts:602) to mean *preflop aggressor* — track it in table state; today a preflop caller who check-raises hero is modeled with an opening range. (c) Slash the `s/(1+s)` bottom-bluff component in `bettingRange` (response.ts:110-116) for bets ≥ 75% pot and for raises — this pool severely underbluffs big bets, so "81.8% equity vs 4% of hands" outputs are inflated by phantom bluffs. The exploit is folding one-pair to big river aggression, not hero-calling.
- **Why:** River calls 4-13 for −239 BB (model claimed 34% avg equity, realized 24%); the −156 A9o call-down. Mechanism confirmed in code; note the data report's own stated mechanism ("range doesn't narrow with size") is wrong — the code narrows, the bluff-fraction assumption is the defect.
- **Files:** `shared/poker/charts.ts` (`estimateVillainRange` 417-494 — intersect, don't replace), `shared/poker/response.ts` (bluff fraction), `electron/system/autopilot.ts` + `engine.ts` (real preflop-aggressor tracking).
- **Validate:** River call count drops and river-call realized-vs-claimed equity gap closes (claimed − realized < 5pt); big-pot (>50 BB) loss tail shrinks; no more "vs 4% of hands" calls that lose.

### 1.5 Two one-line gates: implied-odds cap + semi-bluff FE floor (est. 3-8 bb/100 combined)
- **What:** (a) `evC > -toCall * 0.35` (decision.ts:624) scales the knowing −EV allowance with bet size — a bigger villain bet licenses a bigger losing call. Replace with a flat bb cap (e.g. `evC > -Math.min(0.35 * toCall, 2)`) and require `betToPot ≤ 1.2`. (b) `canSemiBluff` (decision.ts:585) gates on draw class only; the 88 hand jammed 69.5 BB with 22.3% equity while its own model said villain folds 2%. Add `raisePlan.foldEquity >= 0.25` (higher when the raise is all-in).
- **Why:** 76s called a 348%-pot overbet at 41% vs 44% required for −109 BB — exactly the mechanism. Both are gate constants, minutes of work.
- **Files:** `shared/poker/decision.ts:624` and `:584-585`.
- **Validate:** Zero calls with equity edge < −3pt at bet > 150% pot; zero semi-bluff raises/jams with modeled foldEquity < 20%.

---

## 3. Tier 2 — structural upgrades (after Tier 1 is validated on ≥5k clean hands)

1. **Offline solver-baked strategy tables (the Slumbot/Pluribus-preflop pattern).** Batch-solve ~50 canonical flops × {SRP IP, SRP OOP, 3-bet pot} with TexasSolver or b-inary/postflop-solver (both free, CPU-only, JSON output); compress to strategy-per-hand-class-bucket (overpair, TPGK, second pair, FD, combo draw, air — the vocabulary `strength.ts`/`texture.ts` already speaks); runtime maps real flop → nearest canonical by texture features and looks up action frequencies, falling back to the current MC path for turn/river/off-tree. Also replace the hand-curated preflop charts with MCCFR-derived mixed strategies (169-hand abstraction, few KB of JSON) — the existing `chartWeight`/mixing plumbing already consumes mixed frequencies. Guard against abstraction seams: round opponent bets to tree sizes geometrically, keep a sanity layer over lookups.
2. **Equity-realization table replacing the three constants.** `realisationFactor` (decision.ts:395-418) is position-only. Replace with `R(position, initiative, players 2/3+, handClass ∈ {made, marginal, nut-draw, weak-draw, air}, SPR bucket)` — ~40 constants, calibrated offline against the solver EVs from item 1. Suited connectors/nut draws over-realize; dominated offsuit broadways and weak pairs under-realize; low SPR pushes toward raw equity.
3. **Opponent-stat exploitation — the safe path to enable it.** Respect the record-only decision (it is deliberately the frozen-baseline control; note the plumbing already exists behind `settings.useOpponentReads` — it's off-by-default, not structural). Enable in this order: (a) keep baseline `decide()` frozen; implement exploits as *bounded deviations* (threshold/multiplier nudges on the baseline output), logging both baseline and adjusted action per decision so the dataset stays interpretable and A/B-able; (b) gate each stat on confidence — Wilson/Bayesian interval with per-stat minimum samples (VPIP/PFR ~30-50 hands, fold-to-cbet ~100+, river stats ~300+), population priors from hand one; (c) start with the low-risk printers: barrel more vs fold-to-cbet > 65%, iso wider vs high-VPIP limpers, tighten call-downs vs never-bluffs, never bluff stations; (d) slow decay windows. Widen `ObservedVillain` (charts.ts:305-312) to carry fold-to-cbet/3bet%/fold-to-3bet only when the consuming exploit ships.
4. **4-bet pots, squeezes, raiser-position-aware defends.** `facingThreeBet` re-runs the same global chart when hero's 3-bet gets 4-bet (decision.ts:272-289) — add a vs-4-bet branch (pool underbluffs 4-bets: fold everything but QQ+/AK, jam-or-fold ≤ 40bb). Add squeeze sizing (12bb IP / 12-15bb OOP) when raise+caller. Make `vsRaiseCharts` key on the opener's seat (currently ignored; unknown defaults to 'CO', decision.ts:258, 291).
5. **Multiway model.** Distinguish the flop caller from the blind check-through instead of copying one HU villain to all seats (decision.ts:505-512); per-villain continue ranges feed a corrected multi-fold FE.

---

## 4. Tier 3 — long-term / optional

- **Overbets + geometric value sizing** on nut-advantage turn/river nodes. Deliberately last: GTO Wizard's own measurement puts one-size-per-node cost at ~0-2 bb/100, less in a station pool. Cosmetic next to Tiers 1-2.
- **Planned check-raises and river bluff-raises** (blocker-driven) — currently the raising range is transparently value + big draws; matters only if the pool ever starts observing.
- **Depth-aware preflop 20-40bb** (charts are three-state today: jam-tiers ≤15bb, else 100bb).
- **Benchmarking harness vs Slumbot's public API** for an mbb/hand baseline independent of the live pool.
- **Full CFR blueprint** (OpenSpiel MCCFR / Deep-CFR): sound architecture, explicitly not a near-term fix — every current leak is a routing bug, gate constant, or missing branch.

---

## 5. Calibration targets

Measure from session.jsonl decision/hand/action events (BB-normalized as the data report already does). C-bet/WWSF require the `heroWasAggressor` fix (1.1) to be measurable at all.

| Stat | Current | Target | How to measure |
|---|---|---|---|
| VPIP / PFR | 23.0 / 19.2 | 23-27 / 18-21 (gap ≤ 5) | preflop decisions: voluntary call/raise ÷ hands |
| BB fold vs raise | 82.8% | 40-48% (defend 52-58% vs 2.5x; ~60% vs min-raise) | BB decisions with toCall > 0 |
| 3-bet | ~n/a | 6-10%, linear/value-heavy | preflop raises facing an open ÷ opportunities |
| Flop c-bet | 19.6% | 55-65% | bets when `heroWasAggressor` and checked-to on flop |
| Turn barrel after flop c-bet called | ~0 | 45-55% | consecutive-street bet sequences per hand |
| River bets with <50% equity | 0/15 | >0 (bluffs exist, but few — station pool) | river BET decisions × logged equity |
| WWSF | n/a (unmeasurable) | 44-48 | hands won ÷ saw-flop hands |
| WTSD / W$SD | ~n/a / ~24% realized on calls | 25-28 / 55%+ (skew high-W$SD, low-bluff in this pool) | showdown observations ÷ saw-flop; wins ÷ showdowns |
| Non-showdown net | +3 BB | clearly positive (the pool's overfolding pays here) | resultBB on hands without showdown |
| bb/100 | not measurable (±170 CI) | judge only at ≥10k clean hands; SD 26.7 BB/hand means even 10k gives ±52 | net BB ÷ hands, only after capture fixes |

Close-decision fold bias (currently 67% fold when |edge| < 3pt) should drift toward 50% as Tier 1.3 lands.

---

## 6. What NOT to change

- **Open/3-bet/4-bet sizing:** 2.5bb opens (3bb SB), 3x/3.8x 3-bets, 2.3x 4-bets — all within solver-consensus bands. Data confirms sizes used are normal; the problem is counts, not sizes.
- **Preflop range discipline outside the blinds:** RFI charts, weight-gate mixing, short-stack jam tiers. VPIP/PFR profile is fine.
- **Call discipline vs its own model:** only 19 −EV calls in 1,167 priced decisions, mostly deliberate. Don't loosen the caller — fix the model it prices against (1.4).
- **The equity engine** (`equity.ts`): enumeration/MC with card removal, weighted sampling, time budgets is solid. It computes the right number for the range it's given; the range is the bug.
- **The mixing/humanization layer** (`humanize.ts`): picks only engine-offered alternatives, seeded, cost-capped — exactly right. It will inherit new alternatives automatically.
- **The one-size-per-node bet menu / no overbets:** measured cost ~0-2 bb/100; don't spend effort here before Tier 2.
- **Opponent stats record-only default:** the frozen baseline is the control group for everything above — keep it until Tier 1 is validated and the Tier 2.3 gating exists.
- **The confidence redesign** (decision.ts:812-817): recently fixed, leave it.

Key paths: `C:/Users/Krypt/Desktop/pokerai/shared/poker/decision.ts`, `charts.ts`, `response.ts`, `texture.ts`, `odds.ts`; wiring in `C:/Users/Krypt/Desktop/pokerai/electron/system/autopilot.ts` and `engine.ts`; data at `C:/Users/Krypt/AppData/Roaming/Krypt Poker+/sessions`.