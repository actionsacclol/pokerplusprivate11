# AI access — the app as an MCP server

Built 2026-09-28. `electron/system/mcp.ts` (server, auth, tools),
`shared/mcp/protocol.ts` (the JSON-RPC dispatcher, pure), `shared/mcp/guide.ts`
(what the model reads, and the stdio bridge script), `src/pages/AiAccess.tsx`
(the page). Tests in `tests/mcp.test.mjs`.

## What it is

A Streamable-HTTP MCP endpoint at `http://127.0.0.1:<port>/mcp`, bound to
loopback only, bearer-token protected, off by default. Cursor and Claude Code
connect to the URL directly. Claude Desktop and Codex spawn the bridge script
the server writes to `<userData>/mcp/krypt-poker-mcp.mjs`, which forwards
newline-delimited JSON-RPC from stdin to the endpoint. The AI Access page
prints the exact config for each of the four.

Hand-rolled rather than the reference SDK: installs are gated in this tree,
the protocol surface used is small (initialize, ping, tools/list, tools/call,
resources/list, resources/read, prompts/list), and a pure dispatcher is
testable without sockets. Protocol revisions 2025-06-18, 2025-03-26 and
2024-11-05 are accepted; server-initiated streams (GET) are not offered.

## Permissions

| needs | tools |
|---|---|
| a connection | get_status, get_table, solve, solve_spot, list_profiles, get_range, simulate, replay, list_sessions, session_summary, get_session_events, get_frames, get_hands, get_opponents, get_runs, get_log, read_notes, write_note |
| "allow strategy edits" (default on) | save_profile, delete_profile, activate_profile, autopilot start with a profileId, configure_play (reads, bluff dial, style) |
| "allow actions" (default off) + licence | act, autopilot start, configure_play (session limits, allow all-in) |

Resources: `krypt://guide/tools`, `krypt://guide/strategy`,
`krypt://guide/findings` (the measured knowledge behind the defaults),
`krypt://table`, `krypt://status`, `krypt://notes`.

## Learning and building (added the same day)

- `session_summary` (`shared/analysis/summary.ts`, pure) reads a session the
  way the fleet reports do; `list_sessions`, `get_frames` (tail or seq
  window, read from the end of a multi-hundred-MB file), `get_log`.
- `replay` (`shared/analysis/replay.ts`, pure, on the worker) solves the
  user's recorded decisions again under one or two candidate profiles and
  reports what changes, by street, with the disagreeing spots. Difference,
  never profit.
- Range overrides now run in the simulator and the replay: `HeroConfig.charts`
  and `ReplayCandidate.charts` are applied per hero before each solve
  (`applyProfileCharts` short-circuits on the same object, so switching
  heroes on paired deals costs one cache clear per hand). `solve_spot` with a
  named profile applies that profile's overrides for the one solve and
  restores the live overlay after.
- `configure_play` for the settings a strategy author reaches for; every
  settings write made on an AI's behalf is broadcast as a `settings` event so
  no page keeps a stale copy.
- `act` opens face-down cards first (when the user allows auto-open) and
  answers the client's fold-confirm dialog the way the autopilot does.
- `read_notes` / `write_note`: an append-only markdown notebook at
  `<userData>/mcp/notes.md` (capped at 512 KB) so an AI can carry what it
  learned across conversations.

Verified 2026-09-28 against the running dev build with two scripted clients
(51 checks) and with the Claude Code CLI as a real HTTP client
(`claude mcp add --transport http … --header "Authorization: Bearer …"` →
✔ Connected). Cursor, Claude Desktop and Codex not yet tried.

`act` also refuses while the autopilot is running, when it is not the hero's
turn, and when the read is blocking. It maps `sizeBB` through the same
`describeSizing` the autopilot uses (including the raise-facing-a-bet fix),
detects the one-click All-In the same way, and writes an `observation`
(`what: 'mcp-act'`) into the session when one is recording.

## Strategy authoring

A profile is the existing `StrategyProfile` plus an optional `charts`
object: chart slot → range notation, laid over the served pack and the
shipped charts while that profile is live (`applyProfileCharts` in
charts.ts, synced by the settings store on every load and update). The slots
are `CHART_KEYS`; the fingerprint sees the overrides, so a profile with them
is its own cohort. `validateChartOverrides` checks every token, because the
parser skips what it does not recognise.

`simulate` runs the in-house simulator on a worker thread
(`electron/simWorker.ts`, its own Vite entry, bytecoded by harden.mjs like
main.js) — a paired 1,000-hand run is roughly ten seconds. Range overrides
are applied per hero (see Learning and building above); an earlier note here
said knobs only, and the guide repeated it until 2026-09-30.

## Not done

- No observed-amount read-back after `act`; the hand-history `act` is the
  observed wager, as for the autopilot.
- The simulator and the replay run on the shipped charts, never the served
  pack (it lives only in the main process). A profile's overrides sit on top
  of the shipped charts there and on top of the pack in live play.
- Server-initiated notifications (list changes, progress).
- Claude Desktop's remote-connector path (HTTPS + OAuth) — the bridge covers it.
