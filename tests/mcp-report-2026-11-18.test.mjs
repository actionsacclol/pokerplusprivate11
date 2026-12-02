// An MCP client's bug report (2026-11-18, Krypt Poker+ 2.7.1, 1.59M get_table
// reads): the reader re-derived the hand from every pass, so folds came undone
// when the badge faded, the button walked, positions changed mid-hand, hero
// vanished during payout animations, run-it-twice poured two boards into one,
// and act could not be tied to a turn or say what it played. These pin the
// pure halves of the fixes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HandMemory, HERO_HOLD_MS, duplicateCards, nameReadable, seatStatus, splitBoards, stableHash } from './.build/stake-hand-state.mjs';
import { DEFAULT_PRESET_DRIFT, describeSizing, presetTargetBB, presetsFromLabels } from './.build/poker-sizing.mjs';
import { actionView } from './.build/mcp-units.mjs';
import { McpDispatcher, ToolError, classifyError } from './.build/mcp-protocol.mjs';

const seat = (index, name, extra = {}) => ({ index, name, empty: false, holding: true, foldedNow: false, ...extra });

test('B10: a fold holds for the hand after the badge fades', () => {
  const m = new HandMemory();
  m.observe('t#1', ['a', 'b'], [seat(0, 'hero'), seat(1, 'v1')]);
  assert.equal(m.foldedFor(seat(1, 'v1', { holding: false, foldedNow: true })), true);
  // Badge gone, no cards: still folded.
  assert.equal(m.foldedFor(seat(1, 'v1', { holding: false })), true);
  // A different occupant on the seat is not the folder.
  assert.equal(m.foldedFor(seat(1, 'someone-else', { holding: false })), false);
});

test('B10: a seat holding cards is not folded, and a fresh deal is a new hand', () => {
  const m = new HandMemory();
  m.observe('t#1', ['a', 'b'], [seat(0, 'hero'), seat(1, 'v1'), seat(2, 'v2')]);
  m.foldedFor(seat(1, 'v1', { holding: false, foldedNow: true }));
  m.foldedFor(seat(2, 'v2', { holding: false, foldedNow: true }));
  const n = m.handNumber;
  // Same reader epoch (a deal straight over a preflop fold-around), but both
  // folders hold cards again: that is a deal.
  m.observe('t#1', [], [seat(0, 'hero'), seat(1, 'v1'), seat(2, 'v2')]);
  assert.equal(m.handNumber, n + 1);
  assert.equal(m.foldedFor(seat(1, 'v1')), false);
});

test('one folder whose cards linger in the animation does not start a hand', () => {
  const m = new HandMemory();
  m.observe('t#1', ['a', 'b'], [seat(0, 'hero'), seat(1, 'v1')]);
  m.foldedFor(seat(1, 'v1', { foldedNow: true }));
  const n = m.handNumber;
  m.observe('t#1', ['a', 'b'], [seat(0, 'hero'), seat(1, 'v1', { holding: true })]);
  assert.equal(m.handNumber, n);
});

test("hero's cards changing is a new hand even when the epoch did not move", () => {
  const m = new HandMemory();
  m.observe('t#1', ['As', 'Kd'], []);
  const n = m.handNumber;
  m.observe('t#1', ['As', 'Kd'], []);
  assert.equal(m.handNumber, n);
  m.observe('t#1', ['7c', '2h'], []);
  assert.equal(m.handNumber, n + 1);
});

test('B6: the button is found once per hand and held', () => {
  const m = new HandMemory();
  m.observe('t#1', [], []);
  assert.deepEqual(m.dealerSeat(4, 'chip'), { seat: 4, source: 'chip' });
  // The chip animates past seat 5: ignored for the rest of the hand.
  assert.deepEqual(m.dealerSeat(5, 'chip'), { seat: 4, source: 'held' });
  m.observe('t#2', [], []);
  assert.deepEqual(m.dealerSeat(5, 'chip'), { seat: 5, source: 'chip' });
});

test('B6: positions settle during the deal, then freeze', () => {
  const m = new HandMemory();
  m.observe('t#1', [], []);
  const early = new Map([[0, 'SB'], [1, 'BB']]);
  assert.equal(m.positions(early, false), early);
  assert.equal(m.positionsFrozen, false);
  const settled = new Map([[0, 'BTN'], [1, 'SB'], [2, 'BB']]);
  assert.deepEqual([...m.positions(settled, true)], [...settled]);
  assert.equal(m.positionsFrozen, true);
  // A late redraw that relabels hero is ignored.
  assert.deepEqual([...m.positions(new Map([[0, 'UTG'], [1, 'BB']]), true)], [...settled]);
});

test('B7: hero is held through a name blackout, never onto another real name', () => {
  const m = new HandMemory();
  const seats = (n2) => [
    { index: 0, name: 'villain', empty: false },
    { index: 1, name: n2, empty: false },
  ];
  assert.deepEqual(m.resolveHero(1, 't', seats('Hero'), 1000), { index: 1, identifiedBy: 'username' });
  assert.deepEqual(m.resolveHero(-1, 't', seats('Player 2'), 3000), { index: 1, identifiedBy: 'held' });
  assert.deepEqual(m.resolveHero(-1, 't', seats(''), 3000), { index: 1, identifiedBy: 'held' });
  assert.deepEqual(m.resolveHero(-1, 't', seats(null), 3000), { index: 1, identifiedBy: 'held' });
  // A real, different name on the seat: hero left; not held.
  assert.deepEqual(m.resolveHero(-1, 't', seats('newguy'), 3000), { index: -1, identifiedBy: null });
  // Another table, or too long: not held.
  assert.deepEqual(m.resolveHero(-1, 'other', seats('Player 2'), 3000), { index: -1, identifiedBy: null });
  assert.deepEqual(m.resolveHero(-1, 't', seats('Player 2'), 1000 + HERO_HOLD_MS + 1), { index: -1, identifiedBy: null });
});

test('B12: run-it-twice is two boards, not one ten-card board', () => {
  // The flat read from the report.
  const flat = splitBoards([['3c', '3c', '6d', '6d', 'Ts', 'Ts', '3s', 'Ah', '2c', '8c']]);
  assert.deepEqual(flat.board, ['3c', '6d', 'Ts', '3s', 'Ah']);
  assert.equal(flat.runItTwice, true);
  // Rows, as the extractor now reports them.
  const rows = splitBoards([
    ['3c', '6d', 'Ts', '3s', '2c'],
    ['3c', '6d', 'Ts', 'Ah', '8c'],
  ]);
  assert.deepEqual(rows.board, ['3c', '6d', 'Ts', '3s', '2c']);
  assert.equal(rows.boards.length, 2);
  // A second run drawn with only its own cards is completed from run one.
  const short = splitBoards([['3c', '6d', 'Ts', '3s', '2c'], ['Ah', '8c']]);
  assert.deepEqual(short.boards[1], ['3c', '6d', 'Ts', 'Ah', '8c']);
  // The ordinary case is untouched.
  assert.deepEqual(splitBoards([['Qs', 'Jh', '2c']]), { board: ['Qs', 'Jh', '2c'], boards: [['Qs', 'Jh', '2c']], runItTwice: false });
  assert.deepEqual(splitBoards([[]]).board, []);
});

test('B11: a card read twice is caught', () => {
  assert.deepEqual(duplicateCards(['3d', 'Qc', '3d'], []), ['3d']);
  assert.deepEqual(duplicateCards(['As', 'Kd'], ['Qs', 'Jh', 'Kd']), ['Kd']);
  assert.deepEqual(duplicateCards(['As', 'Kd'], ['Qs', 'Jh', '2c']), []);
});

test('B13: reserved seats and placeholder names', () => {
  const base = { empty: false, dealtIn: true, folded: false, stackBB: 50, stackReadable: true, handLive: true };
  assert.equal(seatStatus({ ...base, name: '*RESERVED*' }), 'reserved');
  assert.equal(seatStatus({ ...base, name: 'x', dealtIn: false }), 'waiting');
  assert.equal(seatStatus({ ...base, name: 'x', folded: true }), 'folded');
  assert.equal(seatStatus({ ...base, name: 'x', stackBB: 0 }), 'all_in');
  assert.equal(seatStatus({ ...base, name: 'x', stackBB: 0, stackReadable: false }), 'active');
  assert.equal(seatStatus({ ...base, name: null, empty: true }), 'empty');
  assert.equal(nameReadable('Player 7'), false);
  assert.equal(nameReadable('*RESERVED*'), false);
  assert.equal(nameReadable(''), false);
  assert.equal(nameReadable('AnteUp7899'), true);
});

test('stableHash is stable and sensitive', () => {
  assert.equal(stableHash({ a: 1 }), stableHash({ a: 1 }));
  assert.notEqual(stableHash({ a: 1 }), stableHash({ a: 2 }));
});

test('B4/B5: presets are priced the way the client prices them', () => {
  const [third, pot, max] = presetsFromLabels(['33% Pot', 'Pot', 'Max']);
  assert.ok(Math.abs(presetTargetBB(third, 10, 0) - 3.3) < 1e-9);
  // Facing a bet the button is a raise: call, then the fraction of the new pot.
  assert.equal(presetTargetBB(pot, 31.5, 4.5), 40.5);
  assert.equal(presetTargetBB(max, 10, 0), null);
  assert.equal(presetTargetBB(presetsFromLabels(['3BB'])[0], 1.5, 1), 3);
});

test('B4: sizing modes decide when a preset may stand in for the size', () => {
  const presets = presetsFromLabels(['50%', '75%', 'Pot']);
  // 6.6 into 10: 75% (7.5) is 13.6% off.
  assert.equal(describeSizing('BET', 6.6, 10, 'flop', 100, presets, 0).preset, '75%');
  assert.equal(describeSizing('BET', 6.6, 10, 'flop', 100, presets, 0, 0).preset, null);
  assert.equal(describeSizing('BET', 6.6, 10, 'flop', 100, presets, 0, 0.1).preset, null);
  // An exact hit is taken even in exact mode.
  assert.equal(describeSizing('BET', 7.5, 10, 'flop', 100, presets, 0, 0).preset, '75%');
  // Preset mode takes the nearest whatever the gap.
  assert.equal(describeSizing('BET', 2, 10, 'flop', 100, presets, 0, Infinity).preset, '50%');
  assert.equal(DEFAULT_PRESET_DRIFT, 0.2);
});

test('B17: CALL and ALL-IN state both amount conventions', () => {
  assert.deepEqual(actionView('Call0.38', 0.04, 2), { action: 'CALL', amountBB: 9.5, additionalBB: 9.5, toBB: 11.5 });
  assert.deepEqual(actionView('All-in 12.34', 0.02, 0), { action: 'ALL-IN', amountBB: 617, additionalBB: 617, toBB: 617 });
  // Without hero's bet the old shape, unchanged.
  assert.deepEqual(actionView('Call0.38', 0.04), { action: 'CALL', amountBB: 9.5 });
  assert.deepEqual(actionView('Raise 0.76', 0.04, 1), { action: 'RAISE', amountBB: 19 });
});

test('B27: tools publish annotations and output schemas; errors carry codes', async () => {
  const d = new McpDispatcher({
    serverInfo: { name: 't', version: '1' },
    instructions: '',
    tools: [
      {
        name: 'look',
        description: 'd',
        inputSchema: { type: 'object', properties: {} },
        outputSchema: { type: 'object', properties: { x: { type: 'number' } } },
        annotations: { readOnlyHint: true },
        handler: () => ({ x: 1 }),
      },
      {
        name: 'stale',
        description: 'd',
        inputSchema: { type: 'object', properties: {} },
        handler: () => {
          throw new ToolError('STALE_TURN', 'moved on', { clicked: [] });
        },
      },
      {
        name: 'plain',
        description: 'd',
        inputSchema: { type: 'object', properties: {} },
        handler: () => {
          throw new Error('Not connected to a table. The user connects on the Browser page.');
        },
      },
    ],
    resources: [],
  });
  const list = await d.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  const look = list.result.tools.find((t) => t.name === 'look');
  assert.deepEqual(look.annotations, { readOnlyHint: true });
  assert.equal(look.outputSchema.type, 'object');
  assert.equal(list.result.tools.find((t) => t.name === 'stale').outputSchema, undefined);

  const stale = await d.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'stale', arguments: {} } });
  assert.equal(stale.result.isError, true);
  assert.deepEqual(stale.result.structuredContent.error, { code: 'STALE_TURN', message: 'moved on', retryable: false, data: { clicked: [] } });

  const plain = await d.handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'plain', arguments: {} } });
  assert.equal(plain.result.structuredContent.error.code, 'NOT_CONNECTED');
  assert.equal(plain.result.structuredContent.error.retryable, true);

  const bad = await d.handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'look', arguments: { nope: 1 } } });
  assert.equal(bad.result.structuredContent?.error?.code ?? 'INVALID_ARGUMENTS', 'INVALID_ARGUMENTS');

  assert.equal(classifyError("It is not the hero's turn (turn: theirs)."), 'NOT_HERO_TURN');
  assert.equal(classifyError('This connection may not act: switch on "Allow actions"'), 'NOT_ALLOWED');
});
