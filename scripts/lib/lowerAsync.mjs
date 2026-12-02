/**
 * Rewrite every async function in a built bundle as a generator, before it is
 * compiled to V8 bytecode.
 *
 * ## Why
 *
 * The bytecode build ships no source; V8 gets a string of zero-width spaces the
 * same length as the original. Most of the time it never looks at the source
 * again. One case it does: an error whose message quotes the call site ("Cannot
 * read properties of null (reading '1')", "f is not a function") raised directly
 * in the body of an ASYNC ARROW function. V8 re-parses that function to render
 * the message, finds no function in the dummy source, and the process dies on
 * the spot: exit 127, no exception, no log line, try/catch or not.
 *
 * Found live on 2026-12-02: a null regex match inside `void (async () => {...})()`
 * took the whole app down a second after the autopilot started, in the packaged
 * build only. Reproduced in isolation (electron 30.5.1, V8 12.4): async arrows
 * crash; plain arrows, `async function` expressions, generator functions, errors
 * raised in a callee, JSON.parse and ReferenceErrors do not. `--no-lazy` and
 * `--no-flush-bytecode` at load time do not help.
 *
 * esbuild with `async-await` unsupported turns each async function into a
 * generator driven by a small helper, so the body that raises is a generator
 * function, which V8 handles. The dev build (`npm run dev`) is untouched; it
 * has its source and never had the problem.
 */

import { transform } from 'esbuild';
import { parseAst } from 'rollup/parseAst';

/** Async arrow functions left in `code`, as [line, column] positions. */
export function asyncArrows(code) {
  const found = [];
  const ast = parseAst(code);
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const n of node) walk(n);
      return;
    }
    if (node.type === 'ArrowFunctionExpression' && node.async) found.push(node.start);
    for (const k in node) {
      if (k === 'type' || k === 'start' || k === 'end') continue;
      const v = node[k];
      if (v && typeof v === 'object') walk(v);
    }
  };
  walk(ast);
  return found;
}

/** The bundle with async functions lowered; throws if an async arrow survives. */
export async function lowerAsync(code, name = 'bundle') {
  const out = await transform(code, {
    loader: 'js',
    platform: 'node',
    supported: { 'async-await': false, 'async-generator': false, 'for-await': false },
    // Keep the bundle readable to the next step and nothing else: no minify,
    // no format change (it is already CommonJS from vite).
    minify: false,
    legalComments: 'none',
  });
  const left = asyncArrows(out.code);
  if (left.length) {
    throw new Error(`${name}: ${left.length} async arrow function(s) survived lowering — they crash the bytecode build`);
  }
  return out.code;
}
