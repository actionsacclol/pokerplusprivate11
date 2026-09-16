# How Krypt Poker+ Plays — 2.5.0

A plain-English description of every strategy the bot ships with, and of the
engine underneath them. Written so you can tell us where it is wrong.

**What we want from you:** the spots where this describes something you think is
a mistake. Concrete is better than general — "it flats too much from the SB with
three players behind" is something we can measure; "it plays too tight" is not.
There is a list of open questions at the end where your read is worth more than
another 10,000 simulated hands.

---

## 1. The engine, in one page

The bot is **curated preflop charts + a Monte-Carlo equity solve postflop**. It
is not a solver and it has no equilibrium — there is no node-locking, no balanced
frequency targets, and no game tree. Anyone who tells you a chart-and-equity bot
plays GTO is selling something.

**Preflop** runs off ranges keyed by *players left to act behind you* rather than
by position name, so a 9-max lojack and a 6-max UTG face the same three opponents
and open the same range. One chart set serves every table size.

**Postflop** is a price comparison. For each candidate action the engine:

1. Estimates each villain's range from their position (plus their measured read,
   if you have reads turned on).
2. Runs a Monte-Carlo equity solve of your hand against those ranges.
3. Haircuts that equity for **realisation** — how much of it you actually get to
   keep given position and streets remaining. Out of position with two streets
   left you keep noticeably less than your raw equity.
4. Compares the EV of betting (at two candidate sizes) against the EV of checking
   or calling, **after rake**, and takes the best by more than a margin.

Everything is deterministic: the same spot with the same seed always produces the
same action. That is what makes replaying old hands through a changed engine a
meaningful test rather than a coin flip.

### Preflop opening ranges

Index is players left to act behind you, so these serve every table size:

Percentages are computed from the notation (pairs 6 combos, suited 4, offsuit 12,
out of 1,326), so they are the true width of each range rather than the rounded
label in the source comments.

| Behind | Seat (6-max / full ring) | Open | Range |
|---|---|---|---|
| 0 | Button | 49.3% | `22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 95s+, 84s+, 74s+, 63s+, 53s+, 43s, A2o+, K7o+, Q8o+, J8o+, T8o+, 98o, 87o` |
| 1 | Cutoff | 28.2% | `22+, A2s+, K5s+, Q7s+, J8s+, T8s+, 97s+, 86s+, 75s+, 65s, 54s, A8o+, KTo+, QTo+, JTo` |
| 2 | Hijack | 21.0% | `22+, A2s+, K8s+, Q9s+, J9s+, T8s+, 97s+, 87s, 76s, 65s, ATo+, KJo+, QJo` |
| 3 | Lojack | 19.5% | `22+, A2s+, K9s+, QTs+, J9s+, T9s, 98s, 87s, 76s, ATo+, KJo+, QJo` |
| 4 | — | 15.1% | `33+, A7s+, A5s-A2s, K9s+, QTs+, JTs, T9s, 98s, AJo+, KQo` |
| 6 | — | ~13% | `55+, A9s+, A5s-A4s, KTs+, QJs, JTs, AJo+, KQo` |
| 8 | Full-ring UTG | 10.4% | `66+, ATs+, KTs+, QJs, JTs, AJo+, KQo` |

Small blind opens 42.1%, raise-or-fold, never limps.

### Facing a raise

| | 3-bet for value | Flat |
|---|---|---|
| In position, closing the action | `TT+, AQs+, AKo` | `22-99, ATs-AJs, KTs+, QTs+, J9s+, T9s, 98s, 87s, 76s, 65s, AQo, AJo:0.6, KQo` |
| In position, one player behind | same | `22-99, ATs-AJs, KTs+, QTs+, JTs, AQo` |
| In position, two or more behind | same | **nothing** |
| Out of position | `JJ+, AQs+, AKo` | `55-TT, AJs, ATs:0.5, KQs, KJs, QJs, JTs, T9s, AQo:0.7` |
| Big blind | `TT+, AJs+, AQo+` | `22-99, A2s-ATs, K2s+, Q6s+, J7s+, T7s+, 96s+, 85s+, 75s+, 64s+, 54s, A8o-AJo, KTo+, QTo+, JTo, T9o` |
| Small blind | `TT+, AJs+, AQo+` | `22-99, ATs-AJs, KQs, KJs, QJs, JTs, AQo:0.5` |

3-bet **bluffs** carry a token 5% weight on A5s and nothing else.

### Bet sizing

Only two sizes are ever priced, not a slider. A third of the pot, plus one
texture-driven size (`0.3 + wetness × 0.55`, so a dry board sizes small and a wet
one large, capped at pot). A third candidate of 75% is added when the hand is
well clear of the value gate and has a street left — a hand that wants to be
all-in by the river has to start building on the flop.

The reasoning: the difference between betting 55% and 60% is not something anyone
can defend, and each extra candidate is another full equity solve. The difference
between a third and three quarters is the whole strategy.

### Putting a stack in

A stack-off needs a made hand class that matches the depth being risked — and
it uses **start-of-hand depth**, not the SPR at the decision, because by the time
the gate matters the pot is huge and decision-point SPR would read every deep
catastrophe as a short-stack commit.

| Effective depth | What may commit |
|---|---|
| ≤ 40bb | Top pair or better |
| 40–100bb | Two pair+; top-pair-class only heads-up on a dry board |
| 100bb+ | Two pair+ heads-up, sets+ multiway |

### What it will not do

- **3-bet bluff.** Effectively zero weight. This pool folds to a 3-bet only
  22–27% of the time (measured over 66,000 villain-hands) against the ~60% a
  bluff needs at these sizes. A 3-bet bluff here is not thin, it is dead money,
  and it then plays a bloated pot out of position with ace-five high.
- **Chase on the river.** Every draw flag and every out is gated on there being a
  card still to come, so a complete board yields no draws, no outs and no
  semi-bluff.
- **Cold-call with a crowd behind.** The flatting range shrinks with one player
  behind and is *empty* with two or more. Measured: cold-calls with 4+ behind ran
  −1012 bb/100 while *raising* those same seats ran +131.
- **Bluff into a crowd,** by default. Two players both have to fold, which needs
  ~50% each at a third pot; the pool folds 48.5%. The bluff dial can lift this
  guard, and the UI says plainly that it is doing so.

---

## 2. The six profiles

All six use the same engine. A profile is a set of numbers, nothing more — there
is no separate code path for any of them.

| | Opens | Value gate | Bet margin | Blind defence | Raise-size sense | Slowplay | Trap | Exploit |
|---|---|---|---|---|---|---|---|---|
| **Tight** | 1 seat tighter | 0.68 | 0.08 | — | — | — | — | — |
| **Balanced** *(default)* | baseline | 0.61 | 0.03 | — | — | — | — | — |
| **Aggressive** | 1 seat wider | 0.55 | 0.00 | — | — | — | — | — |
| **Wander** | 1 seat wider | 0.61 | 0.03 | 1 | 1 | 0.35 | off | — |
| **Anchor** | 1 seat tighter | 0.66 | 0.06 | 0 | 1 | 0 | off | — |
| **Predator** | baseline | 0.61 | 0.03 | 1 | 0 | 0 | off | 1 |

*(One seat is roughly the gap between the hijack at 21% and the cutoff at 27%.
Tight/Balanced/Aggressive also move `villainTightness` — how much the engine
believes a villain's bet — to 1.0, 1.0 and 0.8 respectively.)*

### Balanced — the default
Opens 10.4% under the gun at a full ring and 49.3% on the button. Bets when the
model says betting beats checking by more than 3% of the pot. This is the
baseline every other profile is measured against, and the only one with a
meaningful amount of field data behind it.

### Tight / Aggressive
The two original risk styles. Tight demands 68% equity before it value-bets and
opens a seat tighter. Aggressive drops the gate to 55%, removes the betting
margin entirely, and is quicker to disbelieve a villain's bet.

### Wander — the volume profile
Built for players who said the bot folds too much preflop. Sees ~10% more flops
(sim VPIP 22.6% → 25.1%), and takes that volume **entirely from late-position
opens and isolation, never from cold-calling** — because cold-calling is the line
that measured −1012 bb/100 while raising the same seats measured +131.

It also fixes a real bug class: the blinds used to defend a three-handed table on
nine-max ranges. `blindDefence 1` gives a short table an extra tier. And
`raiseSizeSense 1` means a 5bb open no longer buys the same flatting range as a
2.5bb one — the flat is discounted linearly in how far the open exceeds 2.5bb,
while the **3-bet range is deliberately untouched** (a hand that wants to re-raise
wants it more once the opener has built the pot).

`slowplay 0.35` checks back about a third of qualifying monsters — heads-up, with
initiative, SPR ≥ 3, on a board that cannot run you down, never on the river.

### Anchor — the low-variance grinder
Tight and patient, for bigger stakes and bankrolls that cannot ride out swings.
Keeps raise-size sense (that is a correction, not a style), never slowplays,
never widens the blinds.

Deliberately **not** called "GTO". It is the lowest-variance thing this engine can
express, which is a different claim.

### Predator — plays the player
The only profile that treats opponents as individuals, and it took three failed
attempts to find the one read that works.

Range *width* reads are useless here. Measured across real exports they moved
**7 decisions out of 331, and 0 of 252 preflop** — because this pool's VPIP runs
16.7% at the first quartile and 35.7% at the third with the chart sitting in the
middle, so knowing someone is 27% rather than 24% changes a range by three points
and a decision by nothing.

What *does* vary is how they respond: **fold-to-c-bet runs 37.5% at the first
quartile, 50% median, 62.5% at the third.** That 25-point spread is the
difference between a bluff that prints and a bluff that donates, and nothing in
the engine could previously see it. `exploit` wires it to your fold-equity model,
heads-up only, clamped to 20 points either side. It needs at least 20 hands on a
villain and gives full weight at 60.

In the simulator this shows up as a visibly more aggressive postflop bot: it bets
25% of postflop decisions against Balanced's 22%, because it has found the
players who fold. The read is symmetric, not a licence to bluff — it bets less
against the callers exactly as often as it bets more against the folders.

**We expected the simulator to understate this profile, and we were wrong.** The
argument was that only ~10% of simulated villains carried a fold-to-c-bet stat at
all, so the dial rarely fired. On 2026-09-16 we widened the pool and roughly
tripled that coverage at micro — and Predator's measured edge went *down*, from
+4.1 to +2.0 bb/100. Both numbers are inside the noise, so the honest summary is
that this profile is unresolved and our reasoning about why it would be
understated did not survive its own test.

**Predator requires "Use opponent reads" to be ON.** With it off the exploit dial
is not weaker, it is inert — you are playing Balanced. Reads are off by default,
so as of 2.5.0 the app says so: the profile carries a warning in the picker and
the header, with a one-click "Turn reads on". We do not flip the setting for you,
because reads-off is what keeps your sessions comparable with everyone else's.

---

## 3. The dials, and what each actually does

| Dial | Range | What it changes |
|---|---|---|
| **Opens** | −2…+2 | Shifts the chart lookup by whole seats. Widens with real hands in a curated order rather than by a percentile cut. |
| **Value gate** | 0.45–0.85 | Equity a made hand needs before betting or raising *for value*. Controls less than you would think — the bet/check call is an EV comparison, and the gate mostly labels the result. |
| **Bet margin** | 0–0.15 | How much better than checking a bet has to be, as a fraction of pot. |
| **Trust in their bets** | 0.5–1 | How much a villain's bet narrows their range in the solve. |
| **Isolation size** | 2.5–7bb | Base raise over limpers. Default 2.5 and **unchanged** — limpers are price-elastic, but the simulated gain is only +2 to +3 bb/100 at micro and it flips sign at 0.05/0.1. |
| **Blind defence** | 0–2 | Extra defending tiers for short tables. A table of ≤4 seats gets one step free. |
| **Raise-size sense** | 0–1 | Discounts the flatting range as the open exceeds 2.5bb. 3-bet range untouched. |
| **Slowplay** | 0–0.6 | Frequency of checking back a qualifying monster. Never on the river. |
| **Trap awareness** | 0–1 | Folds two-pair-plus that beats too little of a value-only range. **Ships off — see below.** |
| **Play the player** | 0–1 | Moves fold equity toward a villain's measured fold-to-c-bet. Needs reads on. |
| **Bluff dial** | off / 1–10 | Lowers the bar the existing betting reasons must clear, and lifts two hard refusals. Off by default, and off is byte-identical to the engine before the dial existed. |

**Trap awareness ships off, and this is the honest part.** The knob works, but at
1 it measured **−3.3 ±2.0 bb/100 over 40,000 paired deals** — resolved, not
borderline — and there is no usable middle (at 0.5 it touches 13 deals in 40,000
against 162 at 1, so it is effectively binary).

We think the *bar* is wrong, not the idea. The gate asks you to beat 30–45% of
the **value-only** slice, which excludes every bluff from the denominator. That is
the right question for a bluff-catcher facing a second barrel — the case it was
built for, and which still runs — and far too strict for two pair facing one bet,
where beating 44% of pure value is an ordinary call. Rebuilding it against the
*continuing* range is an open task, and **this is a place where your judgement is
worth more than our simulator**, whose villains bet by measured frequency and
therefore make "a big bet means value" false by construction.

---

## 4. Defaults on a fresh install

| Setting | Default | Note |
|---|---|---|
| Profile | Balanced | |
| Opponent reads | **off** | Record-only, so the dataset stays clean. Predator needs this on. |
| Bluff dial | **off** | |
| Allow all-ins | **off** | The bot halts and hands you the decision rather than stacking off unattended. |
| Stop loss / stop win | 100bb / 200bb | |
| Max hands / minutes | 200 / 120 | |
| Humanize | on | Think-time distribution, 12% snap decisions, 4% tanks, fatigue over 90 min, 6% size jitter. |
| Action mixing | on, ≤30% | Capped at 0.4bb EV cost and pots ≤40bb. **Never** mixes a fold or an extra aggression — only flatting instead of 3-betting, or checking instead of betting. |

---

## 5. What we actually know, and what we do not

This matters more than any of the above, because most numbers quoted about poker
bots are noise presented as fact.

**Per-hand standard deviation is 8.5bb.** A ±25 bb/100 verdict therefore needs
about 4,400 hands. Anything smaller than a ~30 bb/100 effect cannot be resolved
in the field at our volumes — it has to go through the paired-deal simulator,
where both strategies play the same deals.

**The simulator compares strategies. It never promises a winrate.** Its villains
are their measured frequencies and nothing more.

Simulated head-to-head against Balanced, 12,000 paired deals each, identical
deals for both sides, 0.01/0.02, table sizes drawn from the measured mix:

| Profile | VPIP | PFR | Postflop bet % | vs Balanced (bb/100) | Verdict |
|---|---|---|---|---|---|
| **Aggressive** | 25.8% | 23.6% | 24% | **+7.8 ±7.2** | clears zero, barely |
| **Predator** | 23.6% | 20.6% | 25% | +2.0 ±4.3 | not resolved |
| **Balanced** | 22.6% | 20.5% | 22% | — | baseline |
| **Wander** | 25.1% | 23.7% | 22% | −2.1 ±5.8 | not resolved |
| **Tight** | 18.6% | 16.5% | 18% | **−9.2 ±7.2** | measurably worse |
| **Anchor** | 17.5% | 16.5% | 20% | **−10.3 ±7.0** | measurably worse — but it is buying variance, not EV (per-hand sd 7.1 against Balanced's 7.9) |

Read that table carefully. **Three of the five differences sit inside their own
error bars**, which means we cannot tell those profiles apart on this evidence.

Aggressive clearing zero is one seed at one stake, and it carries a caveat that
matters: the simulator's villains play fixed measured frequencies and never
adjust, which structurally flatters an aggressive strategy. Real players fight
back. We would not bet on that +7.8 surviving contact with a live pool, and we
would rather say so than put it on a graph.

The two tight profiles now measure clearly behind Balanced. Take that as a
statement about *this pool* rather than about tight poker: against opponents who
fold to a flop c-bet only about a third of the time and rarely punish anybody,
folding more is simply giving up equity you could have realised.

Anchor losing a little is the intent — it has the lowest per-hand standard
deviation of the six, which is the whole reason to pick it.

**These numbers moved on 2026-09-16** when the simulated pool was widened from
855 measured villains to 1,020, roughly tripling fold-to-c-bet coverage at
micro. Worth knowing in both directions: Predator's edge *shrank* (+4.1 → +2.0)
when more opponents carried a real fold-to-c-bet read, which is the opposite of
what we expected, and both figures are inside the noise anyway. And 163 of the
454 micro profiles now come from a single user's tables, so the micro pool
leans toward the opponents that user happened to face.

**Rake is roughly half the edge.** The pool is about 24/12 with genuine fish at
only 4.2% of hands, and rake takes ~21.6 bb/100 from hero. We tried pricing
decisions *for* rake and it measured **worse** (−1 to −6 bb/100), so the engine
stays rake-blind for now. Implied odds are the thing to fix first.

**Table selection does not exist.** It is probably the single largest available
gain, and nothing in the product currently does it.

---

## 6. Open questions — where your suggestions land hardest

1. **Trap awareness.** Should the gate price against the continuing range
   (bluffs included) rather than the value-only slice? What would you want it to
   fold, concretely?
2. **Blind defence vs raise size.** Big-blind flat defence against raises over
   3.5bb is the surviving preflop leak we know about. Fold more? Or 3-bet more,
   given the pool almost never folds to a 3-bet?
3. **Implied odds.** The engine under-values set-mining and draw equity because
   it cannot model what it wins on later streets. Where does this cost you most?
4. **Isolation sizing.** Default 2.5bb over limpers. Our data says bigger helps
   at micro and hurts at 0.05/0.1. Does that match what you see?
5. **Table selection.** If the bot could leave a table, what would make you want
   it to leave?
6. **The all-in halt.** Off by default, the bot builds a pot and then hands you
   the decision. Across 479 real sessions this ended only 2.1% of runs — is that
   the right trade, or should it play the stack-off itself?
7. **Slowplay.** Currently about a third of qualifying monsters, heads-up only,
   never on the river. Too much? Too little? Wrong spots?

Send whatever you have. **Hand histories with a spot you disagree with are the
most useful thing possible** — we can replay them through the engine directly and
see exactly what it was thinking.
