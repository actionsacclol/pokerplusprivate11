/**
 * What an AI is told about this app: the handshake instructions, the two
 * guides it can read as resources, and the stdio bridge it can be launched
 * through. Text, not code, and kept together so the words the model reads are
 * reviewed in one place.
 */

import type { StrategyProfile } from '../types';

/** Handed over at `initialize`. Short, because every client shows it whole. */
export const SERVER_INSTRUCTIONS = [
  'Krypt Poker+ is a No-Limit Hold’em advisor and autopilot that reads a live poker table in the user’s browser.',
  'Start with get_status. Read krypt://guide/tools before acting and krypt://guide/strategy before writing a strategy.',
  'Money moves only through act and autopilot, and only when the user has switched "allow actions" on; everything else is read-only or edits saved strategies.',
  'To play live, loop on wait_for_turn then act with next: true: one call per decision, and a deadline hands the spot to the engine if you are slow. Never act while the autopilot is running.',
  'Every amount is a plain number of big blinds (bb); there is no currency anywhere. A raise size is the raise-to figure for the street.',
].join(' ');

export function toolsGuide(): string {
  return `# Krypt Poker+ tools — how to use them

Every amount is a plain number of big blinds (bb): \`toCallBB: 3.8\` means
3.8 big blinds. There is no currency, no stake and no chip count anywhere, so
there is nothing to convert. If \`stakeVerified\` is false the blinds did not
read and the bb figures are less certain than usual.

The table is read from the live client, so a read is a snapshot: stacks,
board and the action bar can each lag by a read.

## Orientation
- \`get_status\` — is a browser connected, is the autopilot running, which
  strategy profile is live, is the licence active, what this connection may do.
- \`get_table\` — the live table: seats, stacks, chips in front, board, pot,
  price to call, whose turn, the sizing presets on screen, and \`actions\`:
  the buttons as \`{ action, amountBB }\` (e.g. \`{ "action": "CALL",
  "amountBB": 3.8 }\`), which are the only moves \`act\` can make right now.

## Any other poker site: the screen reader
The app reads Stake from the page itself. Any other client is read off the
screen through a profile: boxes drawn over the table window, and a taught
font, card deck and markers. You can set one up for the user, once they have
switched on "Allow screen capture" on the AI Access page — listing windows,
pointing the reader at one, taking a picture and saving a profile all need it,
because they let you look at any window on the computer. Ask them to turn it
off again when the site is set up.

1. \`vision_windows\`, then \`vision_profile\` with a new profile (boxes as
   0-1 fractions of the window) and \`vision_target\` it.
2. \`vision_screenshot\` to see the table and place every box; save again.
3. \`vision_read\` to see what each box reads. For every "?" or unmatched
   card/marker, \`vision_screenshot\` with that \`region\` and
   \`vision_teach\` what it shows. Each character/card/marker is taught once.
4. When \`vision_status\` shows an empty checklist and reads are clean,
   \`vision_play\` with \`on: true\`. Every other tool now plays that window.

The reader refuses what it was not taught (it never guesses a digit), so a
missed character stops a hand rather than misplaying it.

## Deciding
- \`solve\` — read the table and run the engine on it exactly as the advisor
  would. Returns action, size, equity, required equity, EV, the reasons and the
  alternatives. Fails politely when it is not the hero's turn.
- \`solve_spot\` — the same engine on a spot you describe (cards, board, pot,
  price, stacks, position, who raised). Use it to probe a strategy without a
  table, or to ask "what would profile X do here".

## Playing live, fast (needs "allow actions" and a licence)
The table has an action clock, so play with one call per decision:

1. \`wait_for_turn\` blocks until it is your turn and returns a packet: your
   cards, board, position, pot, price, stacks, the live opponents, the legal
   \`actions\`, and \`engine\` — the engine's answer, already solved.
2. Decide, then \`act\` with \`next: true\`. It clicks, waits for your
   following turn and returns that packet as \`next\`. Repeat from 2.
3. If \`act\` returns \`next.status: "waiting"\`, call \`wait_for_turn\` again.

Routine spots never reach you: by default the engine plays preflop chart
folds itself (about three hands in four) and lists them in \`autoPlayed\`.
Pass \`askMinPotBB\` to hand it small pots too, or \`routine: false\` to see
everything. While waiting it also opens your cards and sits you back in.

Each packet runs a deadline (\`secondsLeft\`, default 8s). Answer fast: the
table's own clock starts before the packet reaches you. If you have not
acted by then the engine plays \`engine.action\` for you, and the next packet
says so in \`previous\`. That is a safety net, not a strategy: if you see
\`previous\` often, think less or take the engine's answer. Following
\`engine\` is always a sound play; deviate when you have a concrete reason.
The deadline never shoves when the user has "allow all-ins" off.

## Acting (needs "allow actions" and a licence)
- \`act\` — press FOLD, CHECK, CALL, BET, RAISE or ALL-IN. \`sizeBB\` is the
  raise-to total for the street. \`sizing\`: "auto" (a preset within
  \`maxDeviationPct\`, default 20%, else typed), "exact" (typed, or refused),
  "preset" (nearest preset). The reply's \`sizeBB\` / \`plannedToBB\` is what
  was actually planned; \`requestedSizeBB\` is what you asked; \`control\`
  says preset / typed / all-in-button. After a real click \`result.status\`
  is confirmed / timeout / unknown, with \`executedToBB\` read back.
  Pass \`expectHandId\` and \`expectTurnId\` (from \`get_table\` or the
  packet) and nothing is clicked if the spot has moved on (STALE_TURN);
  pass \`idempotencyKey\` and a retry never presses twice. \`dryRun: true\`
  shows the plan, including any min/max adjustment, without clicking.
- \`lease\` — acquire the only right to act; others get LEASE_HELD.
  \`stop_all\` turns every automation off (autopilot, deadlines, waits,
  lease); \`cancel_wait\` ends waits and disarms a pending deadline.
- \`open_cards\` and \`set_seat_state\` do the table-keeping on their own,
  without the engine; \`wait_for_change\` is a read-only wait that never clicks.
- Errors carry a stable code (\`structuredContent.error.code\`, also
  \`[CODE]\` at the start of the text) and a \`retryable\` flag: NOT_CONNECTED,
  NOT_HERO_TURN, STALE_TURN, READ_BLOCKED, LEASE_HELD, BAD_SIZE, NO_CONTROL,
  NOT_ALLOWED, NOT_LICENSED, AUTOPILOT_RUNNING, TOO_LATE, CLICK_FAILED.
- Amounts: every \`*BB\` is big blinds. \`toBB\`/\`totalBB\` is hero's street
  total after the action; \`additionalBB\` is chips added now. \`potBB\`
  includes the current street's bets (\`streetBetsBB\`); \`callAmountBB\` is
  the price capped at hero's stack.
- The client's turn clock is NOT readable yet: \`clock.deadlineAt\` and
  \`remainingMs\` are null. \`clock.heroTurnElapsedMs\` counts from when the
  reader first saw the turn; budget about 10s from there.
- \`autopilot\` — \`start\` (optionally with a \`profileId\`), \`stop\`, \`state\`.
  The autopilot plays unattended with the live profile; stop it before acting
  by hand.

## Strategy authoring (needs "allow strategy edits")
- \`list_profiles\`, \`save_profile\`, \`delete_profile\`, \`activate_profile\`.
- \`get_range\` — the preflop range in force for a seat, as a 13x13 grid.
- \`simulate\` — play two profiles against the fleet's measured opponent pool
  on the same deals and report the paired difference in bb/100 with a 95%
  interval. Knobs and range overrides both count (laid over the shipped
  charts, not the served pack).
- Read \`krypt://guide/strategy\` first: what every knob does, what has been
  measured, and the range notation.

## Learning from the user's own hands
- \`list_sessions\` — every recorded session; \`session_summary\` — one
  session read the way the fleet reports read it (hands, bb/100 with its
  interval, stack-offs, biggest hands, action mix, VPIP/PFR, by position, by
  hand class, rake, per-player ledger).
- \`replay\` — the user's recorded decisions solved again under a candidate
  profile: which decisions change, by street, and the spots where two
  candidates disagree. It measures difference, never profit.
- \`get_session_events\` — the raw log: decisions, actions, hand results,
  rebuys, and everybody's inferred hand history (hand-start, act, cards,
  hand-end). \`get_frames\` — the raw table reads underneath, one a second.
- \`get_hands\`, \`get_opponents\` (per-player reads and shown cards),
  \`get_runs\` (past autopilot runs), \`get_log\` (what the app has been saying).
- \`read_notes\` / \`write_note\` — your notebook on this install. Read it
  first; write down what you measured and what you tried.
- \`krypt://guide/findings\` — what has already been measured about the pool,
  the rake and the knobs, so you do not re-learn it from 200 hands.

## Configuring
- \`configure_play\` — opponent reads, the bluff dial, the risk style (strategy
  edits), and the session limits and all-in switch (actions).

## House rules
- Do not act on a stale read: act on the packet \`wait_for_turn\` just gave you,
  or call \`get_table\` right before \`act\`.
- Treat simulator numbers as a comparison between strategies, never as a
  promised winrate; the villains are recorded frequencies and never adapt.
- A few hundred hands say nothing about a win rate: the per-hand standard
  deviation is about 8.5 bb, so ±25 bb/100 needs some 4,400 hands. Proportions
  (fold rates, action mixes, what changed) are answerable at once.
- A change to the live profile changes what the autopilot plays on its next
  decision. Say so to the user when you activate one.
`;
}

/**
 * The measurements behind the defaults, so an AI building a strategy starts
 * from what a year of fleet data established instead of from a hunch and 200
 * hands. Numbers here are the project's own findings; each names its basis.
 */
export function findingsGuide(): string {
  return `# What has been measured

Everything below comes from this project's recorded sessions (the "fleet") and
its paired-deal simulator. Read the basis of each figure before leaning on it.

## The pool
- Tight-passive: about 24% VPIP / 12% PFR pooled over the measured players,
  with genuine fish in only about 4% of hands. It gets *tougher* as the stake
  rises, not softer.
- Folds to a 3-bet only 22–27% of the time (66k villain-hands). A 3-bet bluff
  needs about 60% to work at these sizes, so 3-bet bluffs are dead money; the
  shipped 3-bet ranges are value-only for that reason.
- Post-flop bets and raises from this pool are value-heavy; about half of its
  big-pot showdowns are two pair or better. A raise over a bet is treated as
  value by the engine for that reason.

## The rake
- The house takes roughly 21–26 bb/100 from the hero (rake on the pots hero
  wins), about half of the gross edge; median about 4% of the pot per hand.
  This is most of why the bot measures near break-even net.
- Pricing decisions *for* the rake measured worse (−1 to −6 bb/100 in the
  simulator), so the engine stays rake-blind. Do not "fix" that without a
  paired measurement.

## Where the money goes
- Postflop play measured about +33 bb/100 on the last clean round; the deficit
  is preflop. The biggest single preflop leak found: folding to 3-bets about
  83% of the time after opening.
- Historically a handful of stack-offs (40%+ of the stack committed) were most
  of the losses. The commitment gate exists for that; it prices the hand's
  whole commitment against the pool's measured stack-off range.
- Cold-calling a raise with four or more players still to act measured about
  −1012 bb/100 on a small sample (21 hands); raising from the same seats
  measured positive. The shipped charts flat almost nothing from there.

## The knobs, as measured (paired deals, 40,000 hands unless noted)
- Aggressive vs Balanced: **+7.5 ±4.1 bb/100**, resolved. All of it is
  villainTightness (+3.9), betMargin (+1.6) and valueGate (+1.0).
- openShift: **+0.1 ±2.0 per step** — nothing. Chart tuning is tapped.
- villainTightness 0.5: +8.1 ±3.8 over Aggressive in the simulator, but 75% of
  the gain is stack-offs, which the simulator flatters. Unproven in the field.
- trapAwareness: **−3.3 ±2.0**, resolved loss, no usable middle setting.
- exploit (fold-to-c-bet read): **+1.3 / +1.4** across two runs — the one
  opponent read that measured positive. Needs opponent reads switched on.
- fieldSense: 0.0 ±2.5 at loose tables, −1.1 ±1.5 mixed — nothing.
- blindDefence, raiseSizeSense, slowplay (the "Wander" profile): unresolved,
  −2.2 ±5.8 pooled. Tight and Anchor (the GTO-shaped profile) measured worse
  than Balanced: −6.9 ±5.7 and −7.8 ±6.6, resolved.
- The bluff dial: heads-up it buys something; multiway it does not; the top of
  the dial is not a winning setting.

## How much data a verdict needs
- Per-hand standard deviation is about 8.5 bb on modern builds. A ±25 bb/100
  verdict is about 4,400 hands; ±10 bb/100 needs some 28,000. Anything smaller
  is a proportion (fold rate, action mix), which is answerable at once.
- Treatment is per session, not per hand: sweeps that change a knob between
  sessions need session-level intervals, which are roughly 30x wider than
  per-hand ones.
- Sessions end operationally (manual stop, table change) after a median of
  about 27 hands, so "a session" is not a sample.

## Known open items
- The villain range is rebuilt from preflop on every street; a turn raise is
  forgotten on the river. Carrying it forward is a strategy change awaiting a
  paired measurement.
- Table selection does not exist (no lobby control), although loose tables
  measured +20 bb/100 in the simulator — all of it from stack-offs.
`;
}

export interface StrategyGuideInput {
  limits: Record<string, { min: number; max: number; step: number }>;
  chartKeys: ReadonlyArray<{ key: string; what: string }>;
  shipped: Record<string, string>;
  builtIns: StrategyProfile[];
  recommendedId: string;
}

export function strategyGuide(input: StrategyGuideInput): string {
  const L = input.limits;
  const lim = (k: string): string => (L[k] ? `${L[k].min} to ${L[k].max}, step ${L[k].step}` : '');
  const builtIns = input.builtIns
    .map((p) => {
      const knobs = Object.entries(p)
        .filter(([k]) => !['id', 'name', 'builtIn', 'charts'].includes(k))
        .map(([k, v]) => `${k}=${v}`)
        .join(', ');
      return `- **${p.name}** (\`${p.id}\`): ${knobs}`;
    })
    .join('\n');
  const slots = input.chartKeys
    .map((c) => `- \`${c.key}\` — ${c.what}\n  shipped: \`${input.shipped[c.key] === '' ? '(empty)' : input.shipped[c.key]}\``)
    .join('\n');

  return `# Writing a strategy for Krypt Poker+

A strategy is a **profile**: a name, a handful of numeric knobs the engine
reads, and optionally your own preflop ranges laid over the shipped charts.
Save one with \`save_profile\`, measure it with \`simulate\`, make it live with
\`activate_profile\`. The engine itself — the equity solver, the response model,
the commitment gates — is not editable; the knobs are the levers it exposes.

## The knobs

| knob | range | what it does |
|---|---|---|
| openShift | ${lim('openShift')} | Opening range shift. -1 opens like a seat closer to the button (wider), +1 like a seat further away (tighter). Measured: about +0.1 ±2.0 bb/100 per step, i.e. nothing. |
| valueGate | ${lim('valueGate')} | Overall equity a made hand needs before a bet is described and treated as a value bet. Lower bets thinner. Aggressive uses 0.55, Balanced 0.61, Tight 0.68. |
| betMargin | ${lim('betMargin')} | How much better than checking a bet must look, as a fraction of the pot, before it is made. 0 bets whenever betting is at all better. |
| villainTightness | ${lim('villainTightness')} | How hard an opponent's range narrows when they bet. 1 trusts bets fully; 0.8 (Aggressive) calls down lighter. 0.5 measured +8 bb/100 in the simulator but with 75% of hands as stack-offs; unproven in the field. |
| isoBase | ${lim('isoBase')} | Isolation raise over limpers, raise-to in bb, before one bb per limper. |
| blindDefence | ${lim('blindDefence')} | 0 keeps the shipped blind-defence ranges; 1 and 2 step wider. A table of four seats or fewer gets one step free. |
| raiseSizeSense | ${lim('raiseSizeSense')} | How hard the preflop flatting range tightens as the open grows. 1 halves it at a 5bb open and closes it at 7bb. |
| slowplay | ${lim('slowplay')} | Share of qualifying monsters checked back heads-up with the initiative. |
| fieldSense | ${lim('fieldSense')} | How far the open range tightens into a field measured loose. Ships at 0; A/B measured 0.0 ±2.5. |
| trapAwareness | ${lim('trapAwareness')} | Folds strong hands the value half of a line has beaten. **Measured −3.3 ±2.0 bb/100 and there is no usable middle setting — leave it at 0.** |
| exploit | ${lim('exploit')} | Moves fold equity toward each opponent's measured fold-to-c-bet. The one read that measured positive (+1.3 / +1.4). Needs the app's opponent reads switched on or it is inert. |

## The built-in profiles

${builtIns}

Recommended: \`${input.recommendedId}\` (+7.5 ±4.1 bb/100 over Balanced on 40,000 paired deals).

## Range notation

Comma-separated hand classes, with an optional frequency after a colon:

- \`22+\` every pocket pair from 22 up; \`77-TT\` a span of pairs
- \`A2s+\` every suited ace; \`KTs+\` KTs, KJs, KQs; \`T8s+\` T8s, T9s
- \`AJo+\` offsuit; \`A8o-AJo\` a span
- \`AQo:0.5\` play the hand half the time; \`A5s:0.05\` almost never
- an empty string means no hands

Example: \`22+, A2s+, K9s+, QTs+, JTs, T9s, 98s, ATo+, KJo+\`

## The chart slots you can override

A profile's \`charts\` object maps slot → notation. Any slot left out keeps the
chart in force (the served pack, or the shipped chart below). Slots are also
part of the strategy fingerprint, so a profile with overrides is a different
cohort in the session log.

${slots}

## How to work

1. \`list_profiles\` to see what exists and the limits.
2. Start from a built-in: copy its knobs, change one or two things, give it a
   new name. Do not edit the built-ins; they are the measured baselines.
3. \`simulate\` your profile against its base on 2,000+ hands. A difference
   inside the 95% interval is noise; the field floor for a real verdict is
   about 30 bb/100 per 4,000 hands.
4. \`save_profile\`, then \`activate_profile\` when the user wants to play it.
5. Say clearly which numbers are measured and which are your guess.

## What the simulator cannot tell you

Its opponents are the fleet's recorded frequencies: they bet, call and fold at
measured rates and never adapt, never bluff-catch by read, never notice hero's
tendencies. It ranks strategies against each other; it does not promise a
winrate, and it flatters stack-off-heavy strategies. Range overrides are not
simulated at all yet — knobs only.
`;
}

/**
 * The stdio bridge: a plain Node script that forwards newline-delimited
 * JSON-RPC from a client that can only spawn a command to the app's HTTP
 * endpoint, and writes the replies back. No dependencies, so the user's
 * Node is all it needs.
 */
export const BRIDGE_SOURCE = `#!/usr/bin/env node
// Krypt Poker+ MCP bridge — stdio in, the app's local HTTP endpoint out.
//
// Usage (what the AI Access page prints for each client):
//   node krypt-poker-mcp.mjs --url http://127.0.0.1:47331/mcp --token <token>
// or set KRYPT_MCP_URL and KRYPT_MCP_TOKEN in the environment.
//
// Written by the app; edits are overwritten the next time AI access starts.
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const arg = (name, env) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : process.env[env];
};
const url = arg('url', 'KRYPT_MCP_URL') || 'http://127.0.0.1:47331/mcp';
const token = arg('token', 'KRYPT_MCP_TOKEN') || '';

const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async (line) => {
  const text = line.trim();
  if (!text) return;
  let id = null;
  try {
    const m = JSON.parse(text);
    id = Array.isArray(m) ? null : (m.id ?? null);
  } catch {
    out({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'The message is not JSON.' } });
    return;
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer ' + token,
      },
      body: text,
    });
    if (res.status === 202 || res.status === 204) return;
    const body = await res.text();
    if (!res.ok) {
      if (id !== null) out({ jsonrpc: '2.0', id, error: { code: -32000, message: 'Krypt Poker+ answered ' + res.status + ': ' + body.slice(0, 300) } });
      return;
    }
    process.stdout.write(body.trim() + '\\n');
  } catch (err) {
    if (id !== null) {
      out({
        jsonrpc: '2.0',
        id,
        error: { code: -32001, message: 'Cannot reach Krypt Poker+ at ' + url + ' — is the app open with AI access switched on? (' + (err && err.message) + ')' },
      });
    }
  }
});

rl.on('close', () => process.exit(0));
`;
