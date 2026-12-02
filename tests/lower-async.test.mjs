// The bytecode build crashes (exit 127, no log) when an error that quotes its
// call site is raised directly inside an async arrow function: V8 re-parses
// the function from a source that is not shipped. scripts/harden.mjs lowers
// every async function to a generator first; these pin that it does, and that
// the lowered code still behaves.

import assert from 'node:assert/strict';
import test from 'node:test';
import { asyncArrows, lowerAsync } from '../scripts/lib/lowerAsync.mjs';

const SAMPLE = `
'use strict';
const out = [];
const f = async (id) => { try { return Number(/^seat(\\d+)\\./.exec(id)[1]); } catch (e) { out.push(e.constructor.name); return -1; } };
class A { m = async () => { await null; return this.k; }; k = 7; }
async function g() { const r = []; for await (const x of [Promise.resolve(1), 2]) r.push(x); return r; }
module.exports = { f, A, g, out };
`;

test('async arrows are found, strings are not', () => {
  assert.equal(asyncArrows('const a = async () => 1; const b = () => 2; const s = "async () => 3";').length, 1);
});

test('lowering leaves no async arrow and keeps behaviour', async () => {
  assert.equal(asyncArrows(SAMPLE).length, 2);
  const code = await lowerAsync(SAMPLE, 'sample');
  assert.equal(asyncArrows(code).length, 0);
  const mod = { exports: {} };
  new Function('module', 'exports', code)(mod, mod.exports);
  const { f, A, g, out } = mod.exports;
  assert.equal(await f('seat3.dealer'), 3);
  assert.equal(await f('board1'), -1);
  assert.deepEqual(out, ['TypeError']);
  assert.equal(await new A().m(), 7, 'this inside a lowered class-field arrow');
  assert.deepEqual(await g(), [1, 2], 'for await still works');
});
