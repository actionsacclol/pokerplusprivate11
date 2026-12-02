// Bundle the pure poker engine to plain ESM so `node --test` can import it.
//
// The engine source uses extensionless imports (what every bundler expects),
// which Node's own TypeScript stripping will not resolve. esbuild is already
// present as a Vite dependency, so one bundle step is cheaper than adding a
// test-runner toolchain.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

await build({
  entryPoints: [path.join(root, 'shared', 'poker', 'index.ts')],
  outfile: path.join(root, 'tests', '.build', 'poker.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2021',
  logLevel: 'warning',
});

console.log('[tests] engine bundled to tests/.build/poker.mjs');

await build({
  entryPoints: [path.join(root, 'shared', 'vision', 'index.ts')],
  outfile: path.join(root, 'tests', '.build', 'vision.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2021',
  logLevel: 'warning',
});

console.log('[tests] screen reader bundled to tests/.build/vision.mjs');

// The card fingerprinter is the one part of the browser read path with real
// logic in it, and getting the rank/suit split wrong would mean cards silently
// resolving to the wrong thing. It has no Electron dependency, so it bundles
// the same way.
await build({
  entryPoints: [path.join(root, 'shared', 'stake', 'cards.ts')],
  outfile: path.join(root, 'tests', '.build', 'stake-cards.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2021',
  logLevel: 'warning',
});

console.log('[tests] card fingerprinter bundled to tests/.build/stake-cards.mjs');

// The action-bar label patterns. These are pure regexes with no DOM in them,
// but they decide whether a call is priced or looks free, so they get pinned.
await build({
  entryPoints: [path.join(root, 'shared', 'stake', 'labels.ts')],
  outfile: path.join(root, 'tests', '.build', 'stake-labels.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2021',
  logLevel: 'warning',
});

console.log('[tests] action-bar labels bundled to tests/.build/stake-labels.mjs');

// The price rule: which of the action bar and the chips on the felt decides
// what a call costs. Pure, and the single highest-consequence arithmetic in the
// read path — a phantom price stops a run, and a missed one plays a bet as a
// free card.
await build({
  entryPoints: [path.join(root, 'shared', 'stake', 'price.ts')],
  outfile: path.join(root, 'tests', '.build', 'stake-price.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2021',
  logLevel: 'warning',
});

console.log('[tests] price rule bundled to tests/.build/stake-price.mjs');

// The hardening predicates: the refused-switch list and the DevTools-chord
// matcher. Both are pure and away from Electron precisely so they can be pinned
// — a false positive on either turns "annoying to crack" into "does not start".
await build({
  entryPoints: [path.join(root, 'shared', 'hardening.ts')],
  outfile: path.join(root, 'tests', '.build', 'hardening.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2021',
  logLevel: 'warning',
});

console.log('[tests] hardening predicates bundled to tests/.build/hardening.mjs');

// The block-list matcher. Pure and free of Electron, and the one rule worth
// pinning is that it never matches hero — so blocking the owner's own table
// name cannot stop the owner's own run.
await build({
  entryPoints: [path.join(root, 'electron', 'system', 'blocklist.ts')],
  outfile: path.join(root, 'tests', '.build', 'blocklist.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2021',
  logLevel: 'warning',
});

console.log('[tests] block-list matcher bundled to tests/.build/blocklist.mjs');

// The stack-read guard. Pure and load-bearing — every result total and the
// stop-win/stop-loss depend on it rejecting the misread that once turned a bust
// into a phantom win.
await build({
  entryPoints: [path.join(root, 'shared', 'accounting.ts')],
  outfile: path.join(root, 'tests', '.build', 'accounting.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2021',
  logLevel: 'warning',
});

console.log('[tests] stack guard bundled to tests/.build/accounting.mjs');

// The session-ownership rule. Pure and away from Electron for the same reason
// as the stack guard: it decides which of two recorders may take the file, and
// getting it wrong loses whole runs' worth of metadata silently.
await build({
  entryPoints: [path.join(root, 'shared', 'recording.ts')],
  outfile: path.join(root, 'tests', '.build', 'recording.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2021',
  logLevel: 'warning',
});

console.log('[tests] session-ownership rule bundled to tests/.build/recording.mjs');

// The two page-side scripts. Their bodies need a browser to run, but building
// the source string does not — and that string is where the injected patterns
// either survive or silently do not.
for (const name of ['extractor', 'actions']) {
  await build({
    entryPoints: [path.join(root, 'shared', 'stake', `${name}.ts`)],
    outfile: path.join(root, 'tests', '.build', `stake-${name}.mjs`),
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2021',
    logLevel: 'warning',
  });
}

console.log('[tests] page-side scripts bundled to tests/.build/stake-{extractor,actions}.mjs');

// The baked-source module, so the sync test can compare the baked strings
// against the live function sources and fail if someone edited a page-injected
// function without re-running `npm run bake`.
await build({
  entryPoints: [path.join(root, 'shared', 'stake', 'injected.ts')],
  outfile: path.join(root, 'tests', '.build', 'stake-injected.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2021',
  logLevel: 'warning',
});

console.log('[tests] baked injected sources bundled to tests/.build/stake-injected.mjs');

// The run history. Unlike everything above it is a main-process module and does
// touch Electron — but only for `app.getPath('userData')`, so a four-line stub
// is enough to get the part worth testing under test: which row a stop closes,
// and what happens to a run the app never got to close.
//
// KRYPT_TEST_USERDATA points it at a scratch directory so a test run cannot
// touch the real runs.json.
await build({
  entryPoints: [path.join(root, 'electron', 'system', 'runHistory.ts')],
  outfile: path.join(root, 'tests', '.build', 'run-history.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'es2021',
  logLevel: 'warning',
  alias: { electron: path.join(root, 'tests', 'stubs', 'electron.mjs') },
});

console.log('[tests] run history bundled to tests/.build/run-history.mjs');

// The simulator: the engine playing whole hands against the fitted pool. Same
// reason as the engine bundle — extensionless imports, no Electron — and the
// CLI (scripts/sim.mjs) imports this file rather than carrying a second copy.
await build({
  entryPoints: [path.join(root, 'shared', 'sim', 'index.ts')],
  outfile: path.join(root, 'tests', '.build', 'sim.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  logLevel: 'silent',
});
console.log('[tests] simulator bundled to tests/.build/sim.mjs');

// The hand-history builder: table reads in, everybody's actions out. Pure, so
// it replays a session's frames.jsonl offline — that is how it is validated.
await build({
  entryPoints: [path.join(root, 'shared', 'handHistory.ts')],
  outfile: path.join(root, 'tests', '.build', 'hand-history.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2021',
  logLevel: 'silent',
});
console.log('[tests] hand history bundled to tests/.build/hand-history.mjs');

// The three rules that decided a fold of pocket kings, a play-money session
// booked in chips and a stop-loss that fired on a half-typed number. Each is
// pure so the export that exposed it can be pinned as a test.
for (const [entry, out] of [
  [['shared', 'stake', 'allin.ts'], 'stake-allin.mjs'],
  [['shared', 'stake', 'venue.ts'], 'stake-venue.mjs'],
  [['shared', 'stake', 'clock.ts'], 'stake-clock.mjs'],
  [['shared', 'stake', 'alone.ts'], 'stake-alone.mjs'],
  [['shared', 'poker', 'rake.ts'], 'sim-rake.mjs'],
  [['shared', 'stake', 'liveness.ts'], 'stake-liveness.mjs'],
  [['shared', 'limits.ts'], 'limits.mjs'],
  // The dealt-ring lock: which seats positions are counted over, held for the
  // hand rather than re-derived from whoever still shows cards.
  [['shared', 'stake', 'dealtRing.ts'], 'stake-dealt-ring.mjs'],
  // What the reader holds for the length of a hand: identity, button, frozen
  // positions, sticky folds, hero through a name blackout, run-it-twice boards.
  [['shared', 'stake', 'handState.ts'], 'stake-hand-state.mjs'],
  [['shared', 'poker', 'sizing.ts'], 'poker-sizing.mjs'],
  // The MCP protocol dispatcher and the text an AI client is handed. Pure, so
  // a test can run the whole handshake-list-call conversation in memory.
  [['shared', 'mcp', 'protocol.ts'], 'mcp-protocol.mjs'],
  [['shared', 'mcp', 'guide.ts'], 'mcp-guide.mjs'],
  [['shared', 'mcp', 'units.ts'], 'mcp-units.mjs'],
  [['shared', 'mcp', 'live.ts'], 'mcp-live.mjs'],
  // What the MCP tools compute for an AI that wants to learn from a session
  // and test a strategy on it: the session summary and the decision replay.
  [['shared', 'analysis', 'summary.ts'], 'analysis-summary.mjs'],
  [['shared', 'analysis', 'replay.ts'], 'analysis-replay.mjs'],
]) {
  await build({
    entryPoints: [path.join(root, ...entry)],
    outfile: path.join(root, 'tests', '.build', out),
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2021',
    logLevel: 'warning',
  });
}
console.log('[tests] commitment, liveness and limit rules bundled to tests/.build/{stake-allin,stake-liveness,limits}.mjs');

// The problem report: what is stripped from it, which sessions go in, how the
// reader's journal is kept from repeating itself — and the zip writer, which
// is plain Node (fs + zlib) and so bundles for the node platform.
await build({
  entryPoints: [path.join(root, 'shared', 'diagnostics', 'redact.ts')],
  outfile: path.join(root, 'tests', '.build', 'diagnostics-redact.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2021',
  logLevel: 'warning',
});
await build({
  entryPoints: [path.join(root, 'electron', 'system', 'zip.ts')],
  outfile: path.join(root, 'tests', '.build', 'zip.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node18',
  logLevel: 'warning',
});
console.log('[tests] problem-report rules and the zip writer bundled to tests/.build/{diagnostics-redact,zip}.mjs');
