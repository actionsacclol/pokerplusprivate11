// Source text for the functions this app evaluates inside the poker page.
//
// The extractor, the geometry helpers and the action clicker are authored as
// ordinary typed functions and shipped to the page as *source*:
// `(${fn.toString()})(args)` is built in extractor.ts / actions.ts and handed to
// `Runtime.evaluate` over CDP. That has always relied on
// `Function.prototype.toString()` returning the real body.
//
// A bytecode-compiled build breaks that assumption. `scripts/harden.mjs`
// compiles the main process to a V8 code cache and throws the source away, so at
// runtime `fn.toString()` returns filler with no function body in it. Injecting
// *that* into the page produces `()()`-shaped nonsense and the read dies with
// "Invalid or unexpected token" — which is exactly what shipped once the
// bytecode step was added without this.
//
// So the source is also baked to a string *literal* at build time
// (`scripts/bake-injected.mjs` → `injected.generated.ts`), because string
// literals survive bytecode intact where function bodies do not. At runtime we
// prefer the live `toString()` — it is always right in development and in a plain
// build, so the baked copy is never load-bearing there — and fall back to the
// baked text only when the live one has been hollowed out.

import { BAKED_SOURCES } from './injected.generated';

export type InjectedKey = keyof typeof BAKED_SOURCES;

/**
 * The source of a page-injected function, correct whether or not the main
 * process was bytecode-compiled.
 *
 * The test for "has the source been stripped" is about *shape*, not the specific
 * filler: real source — even minified to `function o(n,t){…}` — always contains
 * the `function` keyword or an arrow, and the filler contains neither. That keeps
 * this working if a future Electron changes what the placeholder is made of.
 */
export function injectedSource(fn: (...args: never[]) => unknown, key: InjectedKey): string {
  const live = fn.toString();
  if (/function|=>/.test(live)) return live;
  return BAKED_SOURCES[key];
}

export { BAKED_SOURCES } from './injected.generated';
