/**
 * Turn the built main process into V8 bytecode, and take the source map out of
 * the tree (kryptguidelines §9).
 *
 * Runs between `vite build` and `electron-builder`, so what gets packed is a
 * four-line loader next to a `.jsc` blob instead of 160 kB of readable
 * JavaScript. See `electron/system/hardening.ts` for what this layer is and is
 * not for; the short version is that it turns a ten-minute rebrand-and-resell
 * into an afternoon's work, and makes no claim beyond that.
 *
 * ## Why the main process and not the renderer
 *
 * Everything worth taking is in the main process: the equity engine and the
 * solver out of `shared/poker`, the DOM read path out of `shared/stake`, the CDP
 * plumbing, and the identity table. The renderer is a React UI that draws what it
 * is told — already minified, and worth nothing without the process behind it.
 *
 * `preload.js` is deliberately left alone. It is three kilobytes of
 * `contextBridge` declarations with no logic in them, and it is loaded by Electron
 * rather than by `require`, so bytecoding it would buy nothing and add a failure
 * mode in the one file whose failure means every window comes up dead.
 *
 * ## What survives this
 *
 * String literals and identifier names — V8 keeps them in the constant pool, so
 * `strings` on the blob still shows URLs and channel names. The program *text* is
 * gone: no control flow, no comments, nothing to paste into an editor and edit.
 * That is the honest description of the protection, and it is why the branding in
 * `identity.ts` is masked separately rather than trusting this step.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { lowerAsync } from './lib/lowerAsync.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'dist-electron');
const entry = path.join(outDir, 'main.js');
const compiled = path.join(outDir, 'main.jsc');
/**
 * The simulator worker (electron/simWorker.ts) carries the whole engine too,
 * so it gets the same treatment when it was built. Optional: an older tree
 * without it still hardens.
 */
const workerEntry = path.join(outDir, 'simWorker.js');
const workerCompiled = path.join(outDir, 'simWorker.jsc');

/**
 * The marker that says `main.js` is already a loader.
 *
 * Without it, a second run compiles the loader into `main.jsc` and then writes a
 * loader that requires it — a `.jsc` whose only instruction is to require itself.
 * Node's module cache turns that into a main process that starts, does nothing,
 * and exits zero: no window, no log, no error. Cheap to prevent, so it is.
 */
const MARKER = 'krypt:bytecode-loader';

const LOADER = `// ${MARKER}
//
// The main process of this build is compiled to V8 bytecode; this file is the
// four lines that load it. Built by scripts/harden.mjs.
//
// Krypt Poker+ is a licensed build — https://krypt.cc/tools/poker.
require('bytenode');
module.exports = require('./main.jsc');
`;

function die(message) {
  console.error(`[harden] ${message}`);
  process.exit(1);
}

if (!fs.existsSync(entry)) {
  die(`no ${path.relative(root, entry)} — run \`npm run build\` first`);
}

if (fs.readFileSync(entry, 'utf8').includes(MARKER)) {
  console.log('[harden] main.js is already a bytecode loader — nothing to do');
  process.exit(0);
}

// Electron's own Node, because the code cache has to come from the V8 that will
// run it. `require('electron')` in a Node context resolves to the executable
// path, which is the same binary electron-builder is about to package.
const electronPath = createRequire(import.meta.url)('electron');
if (typeof electronPath !== 'string' || !fs.existsSync(electronPath)) {
  die('cannot find the Electron executable — is `npm install` complete?');
}

// Async arrows crash a bytecode build when they raise certain errors (see
// lib/lowerAsync.mjs). Lowered in place: this file becomes the loader below
// either way.
try {
  fs.writeFileSync(entry, await lowerAsync(fs.readFileSync(entry, 'utf8'), 'main.js'), 'utf8');
  if (fs.existsSync(workerEntry) && !fs.readFileSync(workerEntry, 'utf8').includes(MARKER)) {
    fs.writeFileSync(workerEntry, await lowerAsync(fs.readFileSync(workerEntry, 'utf8'), 'simWorker.js'), 'utf8');
  }
  console.log('[harden] async functions lowered to generators');
} catch (e) {
  die(`could not lower async functions: ${e.message}`);
}

const result = spawnSync(electronPath, [path.join(root, 'scripts', 'lib', 'bytecode.cjs'), root, entry, compiled], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
});

if (result.error) die(`could not run Electron as Node: ${result.error.message}`);
if (result.status !== 0) die(`bytecode compilation failed (exit ${result.status})`);
if (!fs.existsSync(compiled)) die('the compiler reported success but wrote no .jsc');

fs.writeFileSync(entry, LOADER, 'utf8');

if (fs.existsSync(workerEntry) && !fs.readFileSync(workerEntry, 'utf8').includes(MARKER)) {
  const w = spawnSync(electronPath, [path.join(root, 'scripts', 'lib', 'bytecode.cjs'), root, workerEntry, workerCompiled], {
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  if (w.error) die(`could not compile the simulator worker: ${w.error.message}`);
  if (w.status !== 0) die(`simulator worker bytecode compilation failed (exit ${w.status})`);
  if (!fs.existsSync(workerCompiled)) die('the compiler reported success but wrote no simWorker.jsc');
  fs.writeFileSync(workerEntry, LOADER.replace('./main.jsc', './simWorker.jsc'), 'utf8');
  console.log('[harden] simWorker.js is now a bytecode loader');
}

// The maps go, and not only because electron-builder filters them out of the
// package. `main.js.map` is the *entire original source* with the names intact,
// sitting next to the blob whose point is that the source is not there. One
// loosened glob in `files` and the whole layer is undone by a file nobody
// remembered was in the folder.
let mapsRemoved = 0;
for (const name of fs.readdirSync(outDir)) {
  if (!name.endsWith('.map')) continue;
  fs.rmSync(path.join(outDir, name), { force: true });
  mapsRemoved += 1;
}

console.log(
  `[harden] main.js is now a ${LOADER.length} B loader` +
    (mapsRemoved ? `, and ${mapsRemoved} source map(s) are out of the tree` : ''),
);
