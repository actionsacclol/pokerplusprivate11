// The baked page-injected sources, pinned to the live functions.
//
// The extractor, geometry helpers and action clickers are sent into the poker
// page as source text. A bytecode build strips `Function.prototype.toString`, so
// the source is baked to string literals at build time (scripts/bake-injected.mjs
// → shared/stake/injected.generated.ts) and used as a fallback. If someone edits
// one of those functions and does not re-bake, the packaged build would inject a
// stale body — the exact failure that shipped once. This test is the tripwire:
// the committed bake must match the current source, or `npm run bake`.

import assert from 'node:assert/strict';
import test from 'node:test';
import { injectedFns as extractorFns } from './.build/stake-extractor.mjs';
import { injectedFns as actionFns } from './.build/stake-actions.mjs';
import { BAKED_SOURCES, injectedSource } from './.build/stake-injected.mjs';

const LIVE = {
  extractor: extractorFns.extractor,
  assignRadius: extractorFns.assignRadius,
  nearestSeat: extractorFns.nearestSeat,
  act: actionFns.act,
  idle: actionFns.idle,
};

test('every injected function has a baked source', () => {
  for (const key of Object.keys(LIVE)) {
    assert.ok(key in BAKED_SOURCES, `${key} is missing from BAKED_SOURCES — add it and re-bake`);
  }
  assert.equal(Object.keys(BAKED_SOURCES).length, Object.keys(LIVE).length, 'BAKED_SOURCES has an extra or missing key');
});

test('the baked source is a real function body, never hollowed filler', () => {
  for (const [key, src] of Object.entries(BAKED_SOURCES)) {
    assert.match(src, /function|=>/, `baked '${key}' has no function body`);
    assert.ok(src.length > 20, `baked '${key}' is suspiciously short`);
  }
});

test('the committed bake matches the current source — run `npm run bake` if this fails', () => {
  for (const [key, fn] of Object.entries(LIVE)) {
    assert.equal(
      fn.toString(),
      BAKED_SOURCES[key],
      `'${key}' drifted from its baked copy. Edit shared/stake/${key === 'act' || key === 'idle' ? 'actions' : 'extractor'}.ts then run \`npm run bake\` and commit shared/stake/injected.generated.ts.`,
    );
  }
});

test('injectedSource prefers the live body when it is present', () => {
  // In a normal (non-bytecode) build the live source is intact, so this must
  // never fall through to the bake — the bake is a last resort, not the default.
  const live = injectedSource(extractorFns.extractor, 'extractor');
  assert.equal(live, extractorFns.extractor.toString());
});

test('injectedSource falls back to the bake when the live body is stripped', () => {
  // Simulate a bytecode build, where toString() returns filler with no body.
  const stripped = () => '';
  Object.defineProperty(stripped, 'toString', { value: () => '​​​' });
  const src = injectedSource(stripped, 'extractor');
  assert.equal(src, BAKED_SOURCES.extractor, 'a hollowed function must fall back to the baked source');
});
