# fleet-round — the 2026-09-01 round's analysis, kept runnable

Reads a folder of user data in BOTH shapes the fleet sends: single-file
exports (`krypt-poker-<user>-<stamp>.json`) and raw session folders
(`<stamp>/session.jsonl` + `frames.jsonl`). Sessions are deduped by id across
sources. Every script cohorts on `session-start` fields (appVersion,
strategyHash, tuning, bluff, useOpponentReads), never on the export header.

    ROUND_DIR=C:/Users/Krypt/Desktop/1.7data ROUND_VERSION=1.7.0 node scripts/fleet-round/inventory.mjs

| script | answers |
|---|---|
| `inventory.mjs` | who sent what: user × build × hash × bluff × tuning, hands, dates, stop reasons |
| `integrity.mjs` | build-identity tests (blind attribution), accounting drift, bust-halt audit, winrate by cohort |
| `stackoffs.mjs` | fold-only-by-position blind test, "phantom win" listing, stack-off audit, the 1.4.1 outlier |
| `classes.mjs` | non-stack-off loss by hand class, postflop mix, give-up bucket, preflop lines, fold-equity calibration |
| `details.mjs` | the PFR-then-fold hands listed, BB pricing the engine saw |
| `compare-rounds.mjs` | same cuts on PREV_DIR/PREV_VERSION and ROUND_DIR/ROUND_VERSION side by side |
| `stakes-and-bets.mjs` | stake gradient (pooled + within-user), value/air bet economics by stack |
| `opens.mjs` | open/iso sizes and what they return |
| `framestats.mjs` | raw-frame ground truth (folder sessions only): what the seat bet reader saw, the settle race |

Rules baked in (see research/fleet-2026-09-01.md):
- `heroCommittedBB` is 0 on all-in hands; never use "result ≥ 20 with committed ≤ 1" as a phantom-win test without excluding all-ins.
- Style tuning IS in `strategyHash` (verified 2026-09-13: the hash is version +
  chartFingerprint + bluff + tuning + reads). Cohorting on `tuning` as well
  double-splits every modern round. It is still needed to read 1.7.0-era and
  older data, where the hash did not include it.
- Per-position figures are a mixture on every build until the blind carry is fixed.

## Hand-history events (1.8.0+)

Sessions recorded from 1.8.0 carry four more event kinds beside the hero's own:
`hand-start` (roster, button, stacks), `act` (one per seat per decision:
street, action, amountBB, toBB, potBB, thinkMs, and `via` — how it was
inferred), `cards` (villain hole cards shown) and `hand-end` (every seat's
result, the rake when the award was seen, winners). `lib.mjs`'s `hands()`
keeps them inside the hand they belong to (`h.events`). See
research/hand-history.md for the inference rules and their measured accuracy.
