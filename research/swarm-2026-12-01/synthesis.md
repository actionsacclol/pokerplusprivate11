# Swarm 2026-12-01 — synthesis

Eight agents, one dossier each (same folder). "Checked" below means the lead
session re-read the code or re-ran the search after the agent reported;
everything else is the agent's own measurement or source and has not been
repeated.

## State in one paragraph

Source is healthy (typecheck clean, 684/684 tests, baked script in sync) but
nothing written since 2026-09-30 is in a shipped binary: the MCP fixes and all
of Any Site are absent from the 2.7.1 asar. No fleet data has arrived since
2026-09-18; there are 22 autopilot hands on 2.7.0 and none on 2.6.1 or 2.7.1.
The last round, re-read with auto top-ups removed and session-clustered
intervals, is 1.8.0 −10.4 bb/100 (5,397 hands) and 2.5.0 −30.0 (2,094 hands),
both unresolved. "Postflop +33 on both builds" does not replicate (2.5.0 is
+2.4; pooled +25, CI −59 to +108).

## Does any site work easily and well?

- Stake (DOM reader): yes, and it is the only one.
- Any Site (screen reader): advisor-grade on one free site. Not autopilot-safe.
  Checked in code: the act path returns ok without reading anything back
  (`electron/system/vision/index.ts:860-888`); with no turn marker any readable
  button counts as hero's turn (`shared/vision/assemble.ts:199`); `amountOf`
  strips commas so "2,50" parses as 250 (`shared/stake/labels.ts:156`).
- Best second DOM target: PokerNow (private play-money games, existing HUD
  extensions). Its terms were not found; confirm before building.
- Policy: every real-money room surveyed prohibits tools that act or advise in
  real time. Checked by search: Stake's Poker Security & Ecology policy names
  automated bots and real-time assistance, with confiscation as a penalty
  (snippets only; the page returned 403). GGPoker banned third-party software
  on 2026-10-15; its Screen Guard is optional and player-enabled.

## Ranked: do

| # | Change | Evidence | Cost |
|---|---|---|---|
| 1 | Simulator default hero = the shipped hero (rake-blind, reads off) | Checked: `shared/sim/session.ts:340-347` passes rake and reads to both heroes. Agent: default differs from shipped by −7.4 ±5.1 (40k deals) | hours |
| 2 | Multiway called-bet pricing | Checked: `decision.ts:1512` prices a called bet as if every villain continues. Agent prototype: +5.8 ±2.7 raw, +1.3 ±1.1 on non-stack-off deals (80k) | ~40 lines, spec in dossier-strategy-levers §7.1 |
| 3 | All-ins: default on, or refuse the pot up front | Checked: `allowAllIn: false` at `shared/types.ts:559`. Agent: 24 of 77 switch-off sessions ended on the halt, ~+2.4 bb/100 fleet-wide | minutes |
| 4 | Results page with interval and rake; stop the naked bb/100 at hand 10 | Checked: `Autopilot.tsx:293-309`; `summariseSession` reachable only from MCP | days |
| 5 | Ship 2.8.0 as a new cohort | Agent: version still 2.7.1; reader change is decision-affecting and invisible to strategyHash. Checked: MCP `vision_target` + `vision_screenshot` capture any window ungated (`mcp.ts:688`, `:2469`) | 1–2 days plus a play-money run |
| 6 | Get data on one strategyHash | ~4,600 hands for ±25 bb/100. First ask: astra6ultra's 2.6.1 session folders | none |
| 7 | Harden the Any Site act path before any autopilot through it | Three wrong-action risks checked above; agent lists six more | agent estimate 1–2 weeks |
| 8 | Longevity: classify "Cannot find context" as a transport drop | Checked: absent from `autopilot.ts:152` | hours |
| 9 | Fix contradictory copy (stake advice, licence, "nothing to calibrate") | Checked: `Autopilot.tsx:409` vs `autopilot.ts:788` | hours |

## Ranked: do not build

- Range carry across streets: prototype −5.7 ±2.1 (80k). The external-research
  agent ranks it second on method; the simulator says this form just bets
  fewer turns. Unresolved between them — do not ship the prototype.
- Auto-leave / table selection: Stake seats cash players at random (agent,
  affiliate-sourced); leave-rule replay −21, CI −62 to +12.
- Rake-aware pricing (−2.1 ±2.6), implied odds (−0.5 ±0.4), 3.0–3.5bb opens,
  openShift, blindDefence: null or negative again.
- Multi-tabling (10–15 days, volume only), a second full DOM adapter (5–8
  weeks) unless the target is PokerNow.
- Rakeback as a lever: 3.5% of rake, about 0.7 bb/100.

## Already fixed, memory was stale

Players-behind cold-call tiers (`charts.ts:605`, checked), villain range vs
raise size, BB veto vs 2.5–4.5bb raises (`decision.ts:1129-1146`, checked),
3-bettor read cap. Blind carry, folded-blinds-as-villains, over-covering
all-in price and the board-pair label are confirmed on recorded data.

## Open questions the simulator cannot sign

Loosening wins raw and loses on non-stack-off deals; tightening does the
reverse. The simulator pays +23bb per stack-off where the fleet measured
+17.3 (1.6.0) and +6.0 (1.7.0). Until stack-offs are priced from fleet hands
by preflop line, villainTightness, 3-bet defence, reads on/off and the bluff
dial are field questions, and the field cannot resolve 1–3 bb/100.

Probable regression to check: on 2.7.0, 3 of hero's 5 opens were recorded as
POST in the hand history (22 hands, one session).
