# Everybody's hand history — what the recorder writes from 1.8.0

Built 2026-09-01. `shared/handHistory.ts` (pure), fed every read by the
autopilot loop, written by the recorder as four new event kinds beside the
hero's own `decision` / `action` / `hand` events. Tests in
`tests/hand-history.test.mjs`; validated by replaying 38 recorded sessions'
raw frames (145,827 reads, 2,423 hands).

## Why

Until now the recorder wrote what the hero decided and what the hero's stack
did, and nothing about anyone else. Every question the 2026-09-01 round left
open needs the rest of the table: what villains call a river bet with,
whether a bigger value bet is paid as often, how often a barrel gets through,
who the money comes from, what the house keeps. The extractor already reads
each seat's chips in front, fold marker, action badge, on-the-clock flag,
stack and face-up cards on every pass; this turns that stream into hands.

## What is written

| event | when | fields |
|---|---|---|
| `hand-start` | cards appear | `hand`, `button`, `seats[]` (seat, name, position, stack at the deal blinds included, hero, dealer) |
| `act` | each inferred action | `street`, `seat`, `name`, `action` (POST/FOLD/CHECK/CALL/BET/RAISE/ALL-IN), `amountBB` added, `toBB` street total, `potBB` before the action, `thinkMs` when the clock was seen, `via` |
| `cards` | a villain's hole cards become visible | `seat`, `name`, `cards` |
| `hand-end` | the pot is cleared (or the next deal, or the stop) | `board`, `potBB` (largest read — a display figure, uncalled excess included), `matchedPotBB` (what was actually contested, null when a stack could not be read), `results[]` (every seat's stack delta net of `fundedBB`, money that arrived mid-hand from outside), `rakeBB` when every seat was readable at both ends and the award was seen, `winners`, `closedBy` |

Everything is in big blinds. `hand` numbers are the builder's own and run
across sit-outs, so they exceed the hero's `hand.n`; join on time.

### Rules added 2026-09-28 (from the evidence handoff)

- **An all-in seat never acts.** Chips appearing in front of it are the pot
  or a side pot coming back. A side pot paid while a bigger pot was still on
  display used to be written as a river `ALL-IN` by its winner.
- **A fold marker on a seat that cannot fold is a muck**, and nothing is
  written: the seat is all-in, has shown cards, or river betting has closed
  with it level. The reader marks a villain folded the moment its cards
  vanish while hero holds two, which is also what losing a showdown looks
  like; that produced "hero FOLD" after hero had paid a river call.
- **Funding.** Chips behind only fall during a live hand, except when the
  displayed pot falls by at least as much (the award merging, an uncalled
  bet returning). A rise the pot does not cover is outside money: it is
  accumulated as `fundedBB` on the seat and taken out of its `deltaBB`. The
  client's automatic top-up lands exactly here. A top-up that lands on the
  same read as the opponent's award is not caught by the builder; the hero
  ledger's own detector (autopilot `rebuy`, note "top-up during the hand")
  covers hero for that case using the other seats' rises.
- **The "chips ≈ pot means award" fallback now also needs the pot not to
  have grown.** It keyed on the seat's clock marker, which this client never
  sets, so any opening bet of most of the pot by a level seat was swallowed
  as the award. A bet grows the displayed pot by about its size; an award
  does not. Unvalidated against the 38-session replay yet — re-run it.
- **Counters the engine now reads live:** `preflopRaises()`,
  `streetAggressiveActs(heroSeat)`, `seatActed(seat)`, `startStacks()`.
  They feed the decision record's `preflopRaises`, `streetRaises`,
  `villainActed` and `startEffBB`.

## How actions are inferred, and `via`

Reads arrive roughly once a second and several things can happen between
two of them, so every action carries how it was inferred:

- **`chips`** — the seat's chips in front grew. Above the street's high bet
  it is a RAISE (BET when nothing was bet yet postflop), level with it a
  CALL, to zero stack an ALL-IN, a blind-sized chip at the deal a POST.
- **`fold`** — the fold marker appeared.
- **`badge`** — the seat's action badge changed to "Check".
- **`clock`** — the seat was on the clock and left it with no chip moved and no
  marker: a check.
- **`order`** — the action passed the seat by: a later seat acted, or the
  street closed, while this seat was still in, not all-in, level with the bet
  and never seen acting. It checked; the read arrived after the fact.

Two things that look like actions and are not: the pot being pushed to the
winner is drawn as chips in front of the seat and reads exactly like a raise
— it is ignored when nobody is left to raise against, when the seat was
already level and betting had closed, or when a level seat with no clock grows
by about the pot; and a "Check" badge that survives a street change is not a
new check unless it is genuinely a new badge.

Think times are bounded by the read cadence: `thinkMs` is the time from the
clock first being seen on the seat to the read that showed the action, so it
is accurate to about a second and null when the clock was never seen.

## Measured against the recorded sessions

Replaying 38 sessions' frames (`scratchpad` script, 2026-09-01):

| check | result |
|---|---|
| hands inferred vs the hero's own `hand` events | 2,423 vs 2,324 (the extra are hands dealt while the hero sat out) |
| actions | 5,589 posts, 13,638 folds, 9,462 checks, 5,831 calls, 2,012 bets, 2,279 raises, 540 all-ins |
| inferred by | chips 16,251 · fold 13,638 · order 6,021 · badge 3,441 |
| villain hole cards recorded | 2,252 |
| hero's inferred actions vs the app's own clicks, per hand | exact match 1,782 of 2,001 (89%); one extra 98, one missing 121 |
| hands closed on the award | 1,946 of 2,417; 460 by the next deal, 11 by the stop |
| rake measurable | 1,632 hands: 8.2% of the pot in total; per hand p10 0%, p50 4.0%, p90 9.1% |

The 11% of hands where the hero's count differs are mostly a check or a call
that fell between two reads and could not be placed by order (a heads-up
check-through, for instance, leaves no later actor to imply it). Villain
actions are inferred by the same rules and should be assumed to have the
same accuracy; there is no ground truth for them yet.

The rake figure is a first measurement, not a settled one: it is the stack
the table lost between the deal and the award, and a stack misread lands in
it. The median per hand, 4%, is the number to quote until the recorder has a
cleaner read of the award.

## What it unlocks, in order

1. **Villain calling ranges** — `cards` at showdown joined to the `act` line
   that got there. This is the input the engine's response model has never
   had; the value-bet tolerance shipped today was a workaround for its absence.
2. **Fold-versus-size** — does a bigger bet get folded to more often. Bet
   sizing has had no data behind it.
3. **River fold equity**, which no fleet analysis has been able to measure.
4. **Per-villain results** — who the money comes from — which is what table
   and seat selection run on, and per-villain reads beyond VPIP/PFR
   (fold to the turn barrel, check-raise, limp-fold, went to showdown).
5. **Rake by stake**, so "micro loses" can be split into strategy and house.
6. **Think times** for everyone — the only signal that separates other bots
   from people.
7. **Reproducing the fleet's hands in the simulator**, and fitting its villain
   model, whose biggest limitation is exactly what this records.

## Also in this change

- The engine now records the best bet it declined, as an alternative with
  its EV, on every CHECK decision. Together with the check's own `ev` that
  makes every bet-or-check decision re-scorable from the log.
- `useOpponentReads` is part of `strategyHash`, so a reads-on cohort can
  never pool with a reads-off one.
