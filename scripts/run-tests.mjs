/**
 * Run the test files, on any Node that has `--test`.
 *
 * This exists because there is no single spelling of "run tests/*.test.mjs" that
 * works across Node versions:
 *
 *   - `node --test "tests/*.test.mjs"` needs the glob support added in Node 22.
 *     On Node 20 the quoted pattern reaches Node as a literal path and it exits 1
 *     with "Could not find". CI pinned Node 20, so every job failed at the test
 *     step and never reached packaging — a green run with an empty release.
 *   - `node --test tests/` searches the directory on Node 20 but on Node 22+ is
 *     treated as a module to load, and fails with MODULE_NOT_FOUND.
 *   - Leaving the glob unquoted relies on the shell, and npm runs scripts through
 *     cmd.exe on Windows, which does not expand globs at all.
 *
 * So the file list is resolved here and passed explicitly, which every version
 * has always accepted. It also means adding a test file needs no change anywhere.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'tests');

const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.test.mjs'))
  .sort()
  .map((f) => path.join('tests', f));

// Loudly, not quietly. A test runner that finds nothing and exits 0 is worse than
// one that fails: it makes an untested commit look verified.
if (files.length === 0) {
  console.error(`[tests] no *.test.mjs files found in ${dir}`);
  process.exit(1);
}

console.log(`[tests] running ${files.length} file(s) on node ${process.version}`);
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit', cwd: root });
process.exit(result.status ?? 1);
