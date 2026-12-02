/**
 * Compile one CommonJS file to a V8 code cache, and prove the result loads.
 *
 * ## Why this file is CommonJS and takes its paths on argv
 *
 * It does not run under the Node that runs the rest of the build. A V8 code
 * cache is only accepted by the V8 that produced it — same version, same flags —
 * so this has to execute inside Electron's own Node, which `scripts/harden.mjs`
 * arranges with `ELECTRON_RUN_AS_NODE=1`. That runtime resolves `require` from
 * *this file's* directory, and it is a plain CJS entry point, hence both.
 *
 * ## Why the validation at the bottom is not optional
 *
 * A rejected code cache is not a build error. It is a shipped installer that
 * launches to nothing: `main.js` requires a `main.jsc` that V8 declines, the main
 * process throws before it can create a window or open the log, and the user sees
 * an app that does not start with no way at all to find out why. That is the one
 * failure this whole layer could plausibly introduce, so it is checked here,
 * while a build is still something that can fail.
 *
 * The check works because V8 validates cached data against the source *length*
 * (plus its own version and flag hash), never the source text — which is exactly
 * why bytenode can hand it a string of zero-width spaces at load time and why the
 * original source does not have to ship. We know the length, because we did the
 * wrapping, so we can reconstruct the same dummy and see whether V8 takes it.
 */

'use strict';

const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const vm = require('node:vm');

const [, , projectRoot, input, output] = process.argv;

if (!projectRoot || !input || !output) {
  console.error('[harden] usage: bytecode.cjs <projectRoot> <input.js> <output.jsc>');
  process.exit(2);
}

// By absolute path, not by name. Under ELECTRON_RUN_AS_NODE the resolution root
// is this file, and `scripts/lib` has no node_modules of its own.
const bytenode = require(path.join(projectRoot, 'node_modules', 'bytenode'));

const source = fs.readFileSync(input, 'utf8');

// The same wrapper Node puts around every CommonJS module, and the same one
// bytenode's `.jsc` loader expects to find when it applies the compiled function
// to `(exports, require, module, __filename, __dirname, process, global)`. A
// cache compiled without it would load and then do nothing.
const wrapped = Module.wrap(source);

const buffer = bytenode.compileCode(wrapped);
fs.writeFileSync(output, buffer);

// Reconstruct what the loader will hand V8, and check V8 accepts it. The literal
// is `"` + (length - 2) zero-width spaces + `"`, which is a valid string
// expression of exactly the original length. Escaped rather than written out,
// because an invisible character in a source file is a trap for the next reader.
const dummy = wrapped.length > 1 ? `"${'\u200b'.repeat(wrapped.length - 2)}"` : '';
const probe = new vm.Script(dummy, { cachedData: fs.readFileSync(output) });

if (probe.cachedDataRejected) {
  console.error(`[harden] V8 rejected the bytecode it had just written for ${path.basename(input)}`);
  console.error('[harden] refusing to continue — a build that shipped this would not start');
  process.exit(1);
}

console.log(
  `[harden] ${path.basename(input)} -> ${path.basename(output)} ` +
    `(${(fs.statSync(input).size / 1024).toFixed(0)} kB source -> ${(buffer.length / 1024).toFixed(0)} kB bytecode, ` +
    `electron ${process.versions.electron}, v8 ${process.versions.v8})`,
);
