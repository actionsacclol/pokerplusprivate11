# Dossier: engineering state and release readiness

Audit date 2026-12-01 (16:30-16:45 local). Package `krypt-poker-plus` 2.7.1. Not a git repo, so "what changed" is by file mtime plus a content check of the shipped binary.

Every claim is tagged **VERIFIED** (ran it or read the code; file:line cited) or **INFERRED**.

## Verdict

**Source is healthy; it is not shippable as it stands.** Typecheck is clean, 684/684 tests pass, the production bundle builds, the baked injected script matches its source, and all 90 IPC channels are wired end to end. What blocks a release is not code quality:

1. `package.json` still says 2.7.1, so `npm run dist` today would overwrite the shipped 2.7.1 installer with different code under the same version and the same `strategyHash`.
2. Roughly 5,900 lines of main-process code that changed or is new (MCP server, table reader glue, the whole vision native layer) have no automated test and have never run from a packaged, bytecode-compiled build.
3. Nothing changed since 2.7.1 has been exercised at a real Stake table.

## 1. What changed in source since the 2.7.1 build

Cut-off: `release\Krypt-Poker-Plus-Setup-2.7.1.exe`, LastWriteTime 2026-09-30 21:08:37. **VERIFIED** (directory listing).

Note: memory `release-2.7.1.md` quotes 18:24 / 18:54 / 19:06 for the 2.7.0 and 2.7.1 builds. The files on disk read 20:54:57 (2.7.0) and 21:08:37 (2.7.1). Same builds, memory's clock is two hours behind the filesystem. **VERIFIED** (listing) / **INFERRED** (that it is a timezone slip).

39 source files changed (plus `tests/.build/*`, which is generated). Three bursts: 2026-11-19, 2026-11-21, 2026-11-28. Nothing changed between 2026-09-30 21:08 and 2026-11-19. **VERIFIED** (mtime scan of shared/, electron/, src/, tests/, scripts/).

### A. MCP bot-report fixes (2026-11-21, 10:08-10:20)

| File | Date | Role |
|---|---|---|
| shared/stake/handState.ts | 11-21 10:09 | `HandMemory`: hand identity, held dealer, frozen positions, sticky folds, hero through name blackout |
| shared/stake/extractor.ts | 11-21 10:08 | `boardRows`, `timerCandidates`, reserved seats |
| shared/stake/actions.ts | 11-21 10:10 | clamp `adjustment` reporting |
| shared/stake/injected.generated.ts | 11-21 10:18 | re-bake of the two files above |
| shared/poker/sizing.ts | 11-21 10:10 | `describeSizing` 8th arg `maxDrift` (default 0.2 = old behaviour, sizing.ts:170) |
| shared/types.ts | 11-21 10:08 | `DomHandState` and friends |
| shared/mcp/guide.ts, protocol.ts, units.ts | 11-21 | error codes, annotations, output schemas, guide text |
| electron/system/mcp.ts | 11-21 10:20 | 2,688 lines; 40 tools, 15 of them absent from the 2.7.1 binary (7 live-play + 8 `vision_*`) |
| electron/system/stakeTable.ts | 11-21 10:20 | wires `HandMemory` into `read()` |
| tests/mcp-report-2026-11-18.test.mjs, tests/mcp.test.mjs | 11-21 | 15 + 7 tests |
| scripts/build-tests.mjs | 11-21 | bundles handState, vision |

### B. Vision "Any Site" screen reader (2026-11-19, extended 2026-11-28)

| File | Date |
|---|---|
| shared/vision/assemble.ts, image.ts, reader.ts | 11-19 |
| shared/vision/answers.ts, autodetect.ts, index.ts, ocr.ts, patterns.ts, profile.ts, types.ts | 11-28 |
| electron/system/vision/native.ts, nativeSource.ts | 11-19 |
| electron/system/vision/index.ts, autosetup.ts, winocr.ts | 11-28 |
| electron/ipc.ts, electron/preload.ts, src/global.d.ts | 11-28 14:30 (20 `vision:*` channels) |
| electron/main.ts | 11-19 (`vision.init()` main.ts:172, shutdown main.ts:361) |
| electron/system/opponents.ts | 11-19 (skips `vision:` tables, opponents.ts:369) |
| src/App.tsx, src/components/Sidebar.tsx | 11-19 (route `vision`, label "Any Site") |
| src/pages/Vision.tsx, VisionQuickSetup.tsx | 11-28 17:21 / 17:04 |
| tests/vision.test.mjs, tests/vision-selfteach.test.mjs | 11-19 / 11-28 (25 + 24 tests) |

### C. Not changed since 2.7.1 (relevant to cohorting)

`shared/poker/decision.ts`, `charts.ts`, `strength.ts`, `profiles.ts`, all of `shared/sim/`, `electron/system/autopilot.ts` (09-28 04:28), `engine.ts`, `recorder.ts`, `license.ts`, `hardening.ts`, `shared/mcp/live.ts` (09-30 20:30). **VERIFIED** (mtimes). The strategy engine itself is byte-identical to what 2.7.1 shipped; the table reader feeding it is not (see risk R2).

### Binary cross-check

I extracted `release\win-unpacked\resources\app.asar` to the scratchpad and searched `main.jsc`, `simWorker.jsc`, `preload.js` and the renderer bundle for marker strings in both latin1 and utf16le (script: `eng-binary-markers.mjs`). **VERIFIED**:

- Present in 2.7.1: `wait_for_turn`, `get_table`, `session_summary`, `configure_play`, `askMinPotBB`, `autoPlayed`, `madeWithHoleCards`, `on a paired board`, `villainActed`, `fundedBB`, `matchedPotBB`, `top-up during the hand`, `startEffBB`, `preflopRaises`, `streetRaises`, `sinceLastMs`, `fieldSense`, `blindsCarried`, `size not dialable`.
- Absent from 2.7.1 (22 of 22 MCP markers, 10 of 10 vision markers): `wait_for_change`, `open_cards`, `set_seat_state`, `stop_all`, `cancel_wait`, `inspect_table_markup`, `expectHandId`, `STALE_TURN`, `idempotencyKey`, `failOnClamp`, `foldDialog`, `timerCandidates`, `boardRows`, `positionSource`, `heroTurnSince`, `presetOptions`, `schemaVersion`, `leaseToken`, `vision_status`, `vision_play`, `vision:autoDetect`, `KryptVision`, `Windows.Media.Ocr`, `Any Site`, and the rest.

The main bundle is minified, so function and class names (`pricedToStack`, `DealtRingLock`, `markFoldedByMissingCards`, `passiveInstead`) do not survive; for those I rely on a sibling string from the same change or on the file date.

## 2. Typecheck and tests

Commands from package.json:21-22. Run on Node v24.18.0, npm 11.16.0. **VERIFIED** (ran them; logs in this folder).

| Step | Command | Result |
|---|---|---|
| Typecheck, main process | `tsc -p tsconfig.node.json --noEmit` | exit 0, no output, 7 s |
| Typecheck, renderer + shared | `tsc -p tsconfig.json --noEmit` | exit 0, no output, 6 s |
| Test bundles | `node scripts/build-tests.mjs` | exit 0 |
| Tests | `node scripts/run-tests.mjs` | **684 pass, 0 fail, 0 skipped, 0 cancelled, 0 todo**, 42 files, 2.05 s |
| Production bundle | `npx vite build` (no bake step) | exit 0, 7 s; main.js 536 kB, preload 5.8 kB, simWorker 226 kB, renderer 449 kB + 144 kB |

No failure output to paste. Test count history: 620 at 2.7.1, 660 on 11-21 (memory), 684 now.

Caveats:

- **CI pins Node 20** (`.github/workflows/release.yml`, `node-version: 20`); I ran Node 24 only. **VERIFIED** (the pin) / **INFERRED** (that Node 20 also passes).
- **`tests/` is not type-checked** (neither tsconfig includes it). **VERIFIED** (tsconfig.json, tsconfig.node.json `include`).
- **The tests cover `shared/` plus two small electron modules** (blocklist, runHistory). `scripts/build-tests.mjs` bundles nothing from `electron/system/mcp.ts` (2,688 lines), `stakeTable.ts` (1,161), `autopilot.ts` (3,358), `ipc.ts` (923) or `electron/system/vision/*` (2,046). Those are typecheck-only. **VERIFIED** (build-tests.mjs:14-259).
- I ran `npx vite build`, so `dist/` and `dist-electron/` now hold an unhardened production build of current source (16:38). Before that, `dist-electron/` held a dev build from 16:28 today. Stale `*.map` files (16:28) and the 2.7.1 `main.jsc` / `simWorker.jsc` (09-30) are still in `dist-electron/`. `npm run dist` handles both (harden.mjs rewrites the `.jsc` and sweeps maps; package.json:65-67 excludes maps).

## 3. Baked injected script

**In sync. VERIFIED two ways, nothing overwritten.**

1. `tests/injected.test.mjs` "the committed bake matches the current source" passes (eng-run-tests.log:360). It compares each live function's `toString()` with `BAKED_SOURCES`.
2. `eng-bake-check.mjs` replays `scripts/bake-injected.mjs` into the scratchpad and compares the file the baker would write with the committed one: 42,299 bytes, sha256 prefix `55d6aa387a147c5f` on both sides, identical. Five functions, 40,224 chars (extractor 18,578; act 18,827; idle 1,790; nearestSeat 552; assignRadius 477).

`injected.generated.ts` mtime is unchanged by my runs (11-21 10:18, eight minutes after the last edit to actions.ts). `npm run dist` re-bakes anyway via `prebuild` (package.json:18).

No new page-injected function was added: the only `Runtime.evaluate` call sites still go through `injectedSource` for the same five keys (extractor.ts:1116-1117, actions.ts:1021, 1040). `inspect_table_markup` reuses the extractor's `timerCandidates` output (mcp.ts:1720-1730), so the "works in dev, dies in bytecode" trap is not re-armed. **VERIFIED**.

## 4. Inventory: fixes memory marks field-unverified, unbuilt or still open

"In 2.7.1" = present in the shipped binary. By marker string where one survives minification, otherwise by file date (marked "date").

### Fixed in source and in the 2.7.1 binary, never confirmed in a field export

| # | Item (memory note) | In source | In 2.7.1 | What would verify it |
|---|---|---|---|---|
| 1 | Blind carry on the grace path (blind-carry-fix-is-inert) | autopilot.ts:2814-2818 | yes (date; in since 1.8.0) | Next round: UTG fold-only mean 0.00, BB -1.00 (`scripts/fleet-round/stackoffs.mjs` section 1) |
| 2 | Folded blinds counted as live villains | liveness.ts:41, stakeTable.ts:829; allin.ts:53 | yes (`size not dialable`) | `decision.villains` vs the act stream on re-raise decisions; `skip` rows with that `why` |
| 3 | Failed blind read books chips as bb | price.ts:221, stakeTable.ts:560, 1091 | yes (`blindsCarried`) | A play-money session: `stake` stays in band, no four-digit `stackBB`, `blindsCarried` appears |
| 4 | Limits live-bound, `commitsStack` gate | limits.ts:24-65; allin.ts:142; autopilot.ts:2204 | yes (date 09-13) | Edit stop-loss mid-run: a `limits` event after 3 s, no halt at 1 bb |
| 5 | Over-covering all-in price | decision.ts:599-608 | yes (date 09-14) | No decision with `toCallBB > stackBB` in an export |
| 6 | `decision.position` recorded raw | autopilot.ts:1845 | yes (date) | `decision.position` equals the hand-start roster seat |
| 7 | 2026-09-18 fixes (3-bet read cap, flop commit floor, multiway jam, gate reporting) | decision.ts:874, 943; charts.ts:939 | yes (date) | Paired sim was +0.3 +/-0.6; field: no jam escalation with `villains > 1` |
| 8 | `act.sinceLastMs` (2.6.1) | handHistory.ts:94, 436, 487 | yes (marker) | Non-null `sinceLastMs` on acts in any 2.6.1+ export |
| 9 | Positions rotate when seats fold | dealtRing.ts:26, 65; stakeTable.ts:132-133 | yes (date 09-28) | Per hand in frames.jsonl, a non-empty seat's position never changes |
| 10 | Preset raise priced as a bet | sizing.ts:164; autopilot.ts:2002, 2117, 2177, 3236; mcp.ts:1325 | yes (date) | One live 75% raise: `act.toBB` equals `toCall + 0.75 x (pot + toCall)` |
| 11 | Board pair labelled top pair | strength.ts:154; decision.ts:710, 1594, 1984 | yes (marker) | Replay the three handoff hands; label reads "K high on a paired board" |
| 12 | "Checked river" and villain-vs-villain raise | charts.ts:1059; decision.ts:1384; autopilot.ts:3099 | yes (`villainActed`) | River decisions OOP: `villainActed` false produces no "Checked river" label |
| 13 | In-hand top-ups booked as results | autopilot.ts:354-361; handHistory.ts:356, 697, 714 | yes (markers) | Export with auto top-up on: `rebuy` events land; no hero stack rise with pot > 0 without one. Re-run the 38-session replay for the award fallback |
| 14 | MCP live play: open cards, sit-back, routine mode | live.ts:63, 87 | yes (`askMinPotBB`, `autoPlayed`) | Partly done: the second play-money session on 2.7.1 (about 265 decisions) had zero missed Opens and zero sit-outs (memory mcp-ai-access) |

Items 9-13 are tagged "unshipped" in memory `astra6ultra-handoff-2026-09-28`. That is stale: they are in the 2.7.0 and 2.7.1 installers built two days later. Whether any user installed those builds I cannot tell from here. **VERIFIED** (binary) / **INFERRED** (distribution).

### Fixed in source only: not in any binary

| # | Item | In source | In 2.7.1 | What would verify it |
|---|---|---|---|---|
| 15 | MCP bot report B1-B27 fixes: `HandMemory`, schemaVersion 2, act guards and confirmation, error codes, lease, 7 new tools | handState.ts:61; stakeTable.ts:601, 621, 690, 814, 882; mcp.ts:318, 1238, 1625-1740 | **no** (22/22 markers absent) | Build, then a play-money MCP session: positions constant per `handId`; `expectTurnId` mismatch returns STALE_TURN; `result` confirmed on a real click |
| 16 | Vision screen reader, auto-setup, quick setup UI | section 1B | **no** (10/10 markers absent) | Packaged-build run (not dev) on Windows: helper DLL compiles, Detect works, advisor reads a table. Then autopilot through vision on play money |

### Still open

| # | Item | State in source |
|---|---|---|
| 17 | Villain range carry across streets (ASK-03) | Not implemented. No carry in `estimateVillainRange`; charts.ts:1059 still rebuilds from the preflop base. Needs the same carry in shared/sim and a paired measurement first |
| 18 | Turn clock unreadable (B1) | mcp.ts:340-355 returns `deadlineAt`, `remainingMs`, `timeBank` as null with a note. Diagnostics added (extractor.ts:985-1065, `inspect_table_markup`). Needs one live session to find the markup |
| 19 | Dealer from markup (B6), site game id / playerId (B8, B25), push subscriptions (B19), raw-chip fields | Not done (no code found) |
| 20 | Routine mode auto-folds preflop whatever the pot size | Open. live.ts:94 returns true for any preflop chart fold with hero's bet <= 1 bb; pot size is only consulted on line 95. File untouched since before the 2.7.1 build |
| 21 | `allowAllIn: false` strands the stack | Open. Default false (types.ts:559); the halt ends the session (autopilot.ts:2217-2228); `decide()` is never told (no `allowAllIn` in shared/poker) |
| 22 | Typed sizes landing 5-15% under the request | Mitigated, not root-caused: clamps are now reported (`adjustment`, actions.ts:721-793) and `failOnClamp` refuses them (mcp.ts:1365). Source only |
| 23 | Vision: autopilot through it, any site but one, macOS, re-align during play, `findMarker` dealer fix | Untested / not built. `supported()` is win32-only (native.ts:57-59) |
| 24 | Fleet scripts cohort on `appVersion` | Open. `scripts/fleet-round/*.mjs` filter on `s.start.appVersion === ROUND_VERSION`, default `'1.7.0'` (classes.mjs:5 and seven others) |
| 25 | MCP clients other than Claude Code CLI | Unverified (memory); nothing to check in code |

## 5. What would make shipping 2.8.0 unsafe

### R1. Version not bumped: a rebuild overwrites 2.7.1 and shares its cohort key. VERIFIED

- package.json:4 is `2.7.1`; the installer name is built from it (package.json:118), so `npm run dist` writes over `release\Krypt-Poker-Plus-Setup-2.7.1.exe`.
- `strategyHash` = sha256(app version + chart fingerprint + bluff + tuning + reads) (autopilot.ts:845-852). Charts and tuning code are unchanged since 2.7.1, so a rebuild at the same version produces **the same hash** as the shipped 2.7.1 for the same settings.
- This is the "two binaries called 2.7.0" problem again, and this time the hash would not separate them either.
- The version lives in one place plus the lockfile (grep found no other literal). `npm version 2.8.0 --no-git-tag-version` covers both.

### R2. The reader change is decision-affecting and the hash cannot see it. VERIFIED (code) / INFERRED (size of effect)

`HandMemory` sits inside `stakeTable.read()`, which the autopilot uses too (stakeTable.ts:135, 601-882). Sticky folds change the live-villain count; frozen positions and the held dealer change which chart is consulted. None of that is an input to `strategyHash`. The version bump is the only thing that keeps post-11-21 hands out of the 2.7.1 cohort, and a 2.8.0 round cannot pool with 2.7.1.

### R3. About 5,900 lines of new or changed main-process code (mcp.ts 2,688 + stakeTable.ts 1,161 + vision/* 2,046) with no automated test and no packaged run. VERIFIED

- Untested by construction: `electron/system/mcp.ts`, `stakeTable.ts`, `electron/system/vision/*` (section 2).
- Vision was verified in the dev app only (`npx electron .`, memory). The packaged build is bytecode-compiled, has `RunAsNode` off and loads from asar. The vision helper does not depend on `fn.toString()` (its payloads are string literals), so I expect it to work. **INFERRED**; nobody has run it.
- The MCP `act` rewrite (guards, confirmation by re-read, idempotency, lease) has never pressed a real button.

### R4. Vision helper breaks for Windows accounts with non-ASCII names. VERIFIED (code) / INFERRED (failure)

`native.ts:67-72` writes the userData DLL path into `krypt-vision.ps1`; `native.ts:93` writes that file as UTF-8 without a BOM; `native.ts:96-97` runs it with `powershell.exe` (Windows PowerShell 5.1), which decodes BOM-less scripts in the system ANSI code page. A profile path such as `C:\Users\José\AppData\Roaming\...` would be mangled, so `Test-Path` fails and `Add-Type -OutputAssembly` targets a path that does not exist. The script bodies themselves are pure ASCII (`eng-ps1-ascii-check.mjs`; the five `§` in winocr.ts are replaced with backticks at winocr.ts:106), so ASCII-named accounts are unaffected. Fix: write the file with a BOM, or pass the path as an argument.

### R5. MCP now exposes screen capture of any window with no permission gate. VERIFIED

`vision_windows` lists every open window title (mcp.ts:649-653). `vision_profile` saves a profile and `vision_target` accepts any `hwnd` (mcp.ts:655-689; vision/index.ts:195-215). `vision_screenshot` returns a PNG of that window (mcp.ts:691-721). None of them calls `needActions()` or `needStrategyEdits()`; `vision_screenshot` is listed as read-only (mcp.ts:2466-2470). Only `vision_play` is gated (mcp.ts:781). Until 2.7.1 an MCP client could see table data in big blinds and nothing else. A client holding the token can now read any window on the desktop. The server is off by default and bound to loopback with a bearer token (types.ts:889-895), which limits who can reach it; it does not limit what a connected client can do. `vision_teach` and `vision_profile` also write without the strategy-edit gate.

### R6. Vision sessions enter the dataset looking like Stake sessions. VERIFIED

A vision session records `site: 'unknown'` (venue.ts:54-62), `pageUrl: vision://<profile name>`, `frameUrl: <window title>` (vision/index.ts:262-268), `playMoney: null`, and the same `strategyHash` as a Stake session with the same settings. `scripts/fleet-round/*.mjs` contain no filter on `site`, `playMoney` or `pageUrl` (grep: zero matches). Play-money hands from a free site would pool into a Stake cohort. The window title also lands in exports users send in.

### R7. Hardening and licensing: intact, with two things to watch. VERIFIED unless noted

- Unchanged since 2.7.1: `license.ts` (09-01), `hardening.ts` (08-13), `harden.mjs` (09-28), `build/afterPack.cjs`. Tokens are Ed25519-verified (license.ts:50, 206), so the `KRYPT_LICENSE_SERVER` override (license.ts:125) cannot mint a licence.
- No new `BrowserWindow`; the two that exist pass `devTools: devToolsAllowed()` (main.ts:93, hudWindow.ts:147).
- Every click path stays licence-gated: `act` (mcp.ts:1955), routine and deadline play (mcp.ts:1189), autopilot start (ipc.ts:550, mcp.ts:1999, autopilot.ts:607). Vision clicks go through `stakeTable.act` (stakeTable.ts:493), so the same callers and gates apply. The advisor through vision needs no licence, consistent with the existing "reading is free" rule.
- Watch 1: an unsigned app that spawns `powershell.exe -ExecutionPolicy Bypass`, compiles a DLL into AppData and calls SendInput and screen capture (native.ts:96-97, winocr.ts:148) is the shape antivirus heuristics flag. **INFERRED**; check the installed build against Defender before sending it to users.
- Watch 2: always `npm run dist`. `dist-electron/` currently holds a readable `main.js` plus stale maps; `electron-builder` alone would package the readable file.

### R8. Dead and half-wired surface. VERIFIED

- IPC: 90 channels handled, 90 invoked from preload, 6 push events each with a listener; no orphan in either direction (`eng-ipc-audit.mjs`).
- Seven preload methods have a handler and no renderer caller: `vision.table`, `vision.forget`, `vision.books`, `vision.dryRun`, `browser.raw`, `browser.latestTable`, `opponents.atTable` (`eng-api-unused.mjs`). The two that matter: there is **no way in the UI (or over MCP) to un-teach a wrong glyph or card** (`vision.forget` exists at ipc.ts:514, nothing calls it), and no "press test" button (`vision.dryRun`, ipc.ts:528). In a reader whose safety rests on taught shapes being right, a mis-taught character can only be removed by deleting the profile.
- `src/pages/Terms.tsx` is imported nowhere (Onboarding has its own `TermsStep`, Onboarding.tsx:316). Dead file, harmless.
- `VisionQuickSetup` is mounted (Vision.tsx:455). The earlier "never mounted" bug is fixed.
- AI Access page lists 10 tools; the server has 40 (`eng-mcp-tools-*.txt`). `research/mcp.md` (built 09-28) mentions none of the 15 newer ones. The MCP guide text does (guide.ts:43-50, 98-102).
- `vite.config.ts:10-12` still describes `koffi` and `tesseract.js` as externals listed in `asarUnpack`; neither is a dependency and `asarUnpack` is empty (package.json:83). Stale comment only.

### R9. TODO / FIXME hot spots. VERIFIED

None. Grep for `TODO|FIXME|XXX|HACK|@ts-ignore|@ts-expect-error` across shared/, electron/, src/, scripts/ returns only a licence-key placeholder (`Settings.tsx:112`). Open work is tracked in memory and comments, not markers.

### R10. Smaller items

- No VCS: this folder is not a git repo, so there is no record of the 2.7.1 source beyond the binary and mtimes. `.github/workflows/release.yml` (which also builds the macOS installers) cannot run from here. **VERIFIED** (not a repo) / **INFERRED** (how mac builds are produced).
- macOS: the "Any Site" entry shows in the sidebar on every platform; the page disables itself when `status.supported` is false (Vision.tsx:391, 445). **VERIFIED** by reading, not run.
- `vision:target` onto a different window clears `active` (vision/index.ts:205) with no check that the autopilot is running; the next read falls through to the browser path. `vision:activate` is guarded both ways (ipc.ts:521-522); `target` is not. **VERIFIED** (code) / **INFERRED** (effect mid-run).
- Electron 30.5.1 is the installed runtime (well past end of support). **VERIFIED** (version) / **INFERRED** (support status).

## Before shipping 2.8.0, in order

1. `npm version 2.8.0 --no-git-tag-version` before anything else. Copy the 2.7.1 installer somewhere safe first.
2. Decide the MCP screen-capture question (R5): gate `vision_windows` / `vision_target` / `vision_screenshot` / `vision_profile` / `vision_teach` behind a switch, or restrict targeting to windows the user picked in the app.
3. Fix the BOM-less `.ps1` path (R4). One line.
4. Give vision sessions an explicit source field, or make the fleet scripts drop `site: 'unknown'` (R6). Move the fleet scripts to `strategyHash` (item 24).
5. Wire `vision.forget` into the Any Site page (R8).
6. `npm run typecheck`, `npm test`, `npm run dist`. Re-run the 2.7.1 release checks: asar reads 2.8.0, zero maps, `main.js` is the loader, fuses read off the exe.
7. Install the packaged build and run, on play money: (a) Stake autopilot for 50+ hands, checking positions hold per hand and blinds read; (b) an MCP session calling `inspect_table_markup` on hero's and a villain's turn, and one `act` with `expectTurnId`; (c) Any Site Detect and advisor from the installed build; (d) a Defender scan.
8. Treat 2.8.0 as a fresh cohort. Do not pool with 2.7.1.

Deliberately not on the list: routine-fold pot cap (20), `allowAllIn` stranding (21), range carry (17). They are open and none is new in this release. The first two are small; the third needs the sim.

## Scratch files (this folder)

`eng-typecheck-node.log`, `eng-typecheck-web.log` (both empty = clean), `eng-build-tests.log`, `eng-run-tests.log`, `eng-vite-build.log`, `eng-ipc-audit.mjs`, `eng-api-unused.mjs`, `eng-renderer-api-usage.txt`, `eng-bake-check.mjs`, `eng-binary-markers.mjs`, `eng-binary-markers.input.txt`, `eng-ps1-ascii-check.mjs`, `eng-mcp-tools-source.txt`, `eng-mcp-tools-ui.txt`.

Side effects of this audit: `tests/.build/*` regenerated by the test run; `dist/` and `dist-electron/` rebuilt by `npx vite build`. Nothing under shared/, electron/, src/, tests/*.test.mjs, scripts/ or package.json was modified. `npm run dist`, the bake, the app and Chrome were not run.
