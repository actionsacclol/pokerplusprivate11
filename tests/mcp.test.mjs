// AI access: the MCP dispatcher, driven in memory, and the profile chart
// overlay it lets an AI write. No sockets — the HTTP glue in electron/ is a
// few dozen lines of auth and framing around exactly these calls.
import assert from 'node:assert/strict';
import test from 'node:test';
import { McpDispatcher, PROTOCOL_VERSIONS, validateArgs } from './.build/mcp-protocol.mjs';
import { BRIDGE_SOURCE, SERVER_INSTRUCTIONS, strategyGuide, toolsGuide } from './.build/mcp-guide.mjs';
import {
  applyProfileCharts,
  chartFingerprint,
  CHART_KEYS,
  openRange,
  parseRange,
  profileChartCount,
  rangePercent,
  shippedCharts,
  validateChartOverrides,
} from './.build/poker.mjs';

function dispatcher(extra = {}) {
  const calls = [];
  const d = new McpDispatcher({
    serverInfo: { name: 'test', version: '0.0.0' },
    instructions: 'be nice',
    tools: [
      {
        name: 'add',
        description: 'adds',
        inputSchema: { type: 'object', required: ['a', 'b'], properties: { a: { type: 'number' }, b: { type: 'number' }, mode: { type: 'string', enum: ['int', 'float'] } }, additionalProperties: false },
        handler: (args) => ({ sum: args.a + args.b }),
      },
      {
        name: 'boom',
        description: 'throws',
        inputSchema: { type: 'object', properties: {} },
        handler: () => {
          throw new Error('kaboom');
        },
      },
      {
        name: 'text',
        description: 'returns a string',
        inputSchema: { type: 'object', properties: {} },
        handler: () => 'plain',
      },
    ],
    resources: [{ uri: 'test://doc', name: 'Doc', description: 'a doc', mimeType: 'text/plain', read: () => 'hello' }],
    onCall: (tool, ok, client) => calls.push([tool, ok, client]),
    ...extra,
  });
  return { d, calls };
}

const req = (id, method, params) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });

test('the handshake agrees to a known protocol version and falls back to the newest', async () => {
  const { d } = dispatcher();
  const r = await d.handle(req(1, 'initialize', { protocolVersion: '2025-03-26', clientInfo: { name: 'cursor', version: '1.2' }, capabilities: {} }));
  assert.equal(r.result.protocolVersion, '2025-03-26');
  assert.equal(r.result.serverInfo.name, 'test');
  assert.equal(r.result.instructions, 'be nice');
  assert.ok(r.result.capabilities.tools);
  assert.equal(d.clientName, 'cursor 1.2');
  const odd = await d.handle(req(2, 'initialize', { protocolVersion: '1999-01-01' }));
  assert.equal(odd.result.protocolVersion, PROTOCOL_VERSIONS[0]);
});

test('notifications get no reply; ping and unknown methods are answered as the spec says', async () => {
  const { d } = dispatcher();
  assert.equal(await d.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.deepEqual((await d.handle(req(3, 'ping'))).result, {});
  const unknown = await d.handle(req(4, 'nope/never'));
  assert.equal(unknown.error.code, -32601);
  const bad = await d.handle({ hello: 'world' });
  assert.equal(bad.error.code, -32600);
  const parse = await d.handleText('{not json');
  assert.equal(parse.error.code, -32700);
});

test('tools are listed with their schemas and called with validated arguments', async () => {
  const { d, calls } = dispatcher();
  const list = await d.handle(req(5, 'tools/list'));
  assert.deepEqual(list.result.tools.map((t) => t.name), ['add', 'boom', 'text']);
  assert.equal(list.result.tools[0].inputSchema.required[0], 'a');

  const ok = await d.handle(req(6, 'tools/call', { name: 'add', arguments: { a: 2, b: 3 } }));
  assert.equal(ok.result.isError, false);
  assert.deepEqual(ok.result.structuredContent, { sum: 5 });
  assert.equal(JSON.parse(ok.result.content[0].text).sum, 5);

  const missing = await d.handle(req(7, 'tools/call', { name: 'add', arguments: { a: 2 } }));
  assert.equal(missing.result.isError, true);
  assert.match(missing.result.content[0].text, /"b" is required/);

  const wrongType = await d.handle(req(8, 'tools/call', { name: 'add', arguments: { a: 2, b: 'x' } }));
  assert.match(wrongType.result.content[0].text, /should be number/);

  const badEnum = await d.handle(req(9, 'tools/call', { name: 'add', arguments: { a: 1, b: 1, mode: 'hex' } }));
  assert.match(badEnum.result.content[0].text, /must be one of/);

  const extra = await d.handle(req(10, 'tools/call', { name: 'add', arguments: { a: 1, b: 1, c: 1 } }));
  assert.match(extra.result.content[0].text, /not a known field/);

  const thrown = await d.handle(req(11, 'tools/call', { name: 'boom', arguments: {} }));
  assert.equal(thrown.result.isError, true);
  // A code a program can branch on, in the text and as structured content.
  assert.equal(thrown.result.content[0].text, '[INTERNAL] kaboom');
  assert.equal(thrown.result.structuredContent.error.code, 'INTERNAL');
  assert.equal(thrown.result.structuredContent.error.message, 'kaboom');
  assert.equal(thrown.result.structuredContent.error.retryable, false);

  const text = await d.handle(req(12, 'tools/call', { name: 'text', arguments: {} }));
  assert.equal(text.result.content[0].text, 'plain');
  assert.equal(text.result.structuredContent, undefined);

  const unknownTool = await d.handle(req(13, 'tools/call', { name: 'nope' }));
  assert.equal(unknownTool.error.code, -32602);

  assert.deepEqual(
    calls.map(([tool, ok]) => `${tool}:${ok}`),
    ['add:true', 'add:false', 'add:false', 'add:false', 'add:false', 'boom:false', 'text:true'],
  );
});

test('resources list and read; batches reply with a batch', async () => {
  const { d } = dispatcher();
  const list = await d.handle(req(14, 'resources/list'));
  assert.equal(list.result.resources[0].uri, 'test://doc');
  const read = await d.handle(req(15, 'resources/read', { uri: 'test://doc' }));
  assert.equal(read.result.contents[0].text, 'hello');
  assert.equal(read.result.contents[0].mimeType, 'text/plain');
  const missing = await d.handle(req(16, 'resources/read', { uri: 'test://nope' }));
  assert.equal(missing.error.code, -32602);

  const batch = await d.handle([req(17, 'ping'), { jsonrpc: '2.0', method: 'notifications/x' }, req(18, 'prompts/list')]);
  assert.equal(batch.length, 2);
  assert.deepEqual(batch[1].result, { prompts: [] });
  assert.equal(await d.handle([{ jsonrpc: '2.0', method: 'notifications/x' }]), null);
});

test('validateArgs handles nesting, arrays and ranges', () => {
  const schema = {
    type: 'object',
    properties: {
      n: { type: 'integer', minimum: 1, maximum: 5 },
      list: { type: 'array', items: { type: 'string' } },
      inner: { type: 'object', required: ['x'], properties: { x: { type: 'boolean' } } },
    },
  };
  assert.equal(validateArgs(schema, { n: 3, list: ['a'], inner: { x: true } }), null);
  assert.match(validateArgs(schema, { n: 9 }), /at most 5/);
  assert.match(validateArgs(schema, { n: 1.5 }), /should be integer/);
  assert.match(validateArgs(schema, { list: ['a', 2] }), /list\[1\]/);
  assert.match(validateArgs(schema, { inner: {} }), /"inner\.x" is required/);
});

test('the guides name every knob and chart slot, and the bridge speaks bearer auth', () => {
  const guide = strategyGuide({
    limits: { openShift: { min: -2, max: 2, step: 1 }, valueGate: { min: 0.45, max: 0.85, step: 0.01 } },
    chartKeys: CHART_KEYS,
    shipped: shippedCharts(),
    builtIns: [{ id: 'balanced', name: 'Balanced', builtIn: true, openShift: 0, valueGate: 0.61, betMargin: 0.03, villainTightness: 1 }],
    recommendedId: 'aggressive',
  });
  for (const k of ['openShift', 'valueGate', 'betMargin', 'villainTightness', 'trapAwareness', 'exploit']) assert.match(guide, new RegExp(k));
  for (const c of CHART_KEYS) assert.ok(guide.includes(`\`${c.key}\``), `guide mentions ${c.key}`);
  assert.match(guide, /22\+, A2s\+/);
  assert.match(toolsGuide(), /get_table/);
  assert.match(SERVER_INSTRUCTIONS, /get_status/);
  assert.match(BRIDGE_SOURCE, /authorization: 'Bearer ' \+ token/);
  assert.match(BRIDGE_SOURCE, /res\.status === 202/);
});

test('profile chart overrides sit above the shipped charts and move the fingerprint', () => {
  applyProfileCharts(null);
  const before = chartFingerprint();
  const stock = rangePercent(openRange('BTN', 6));

  const check = validateChartOverrides({ 'rfi:0': '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+', 'nope:1': 'AA', 'rfi:1': 'ZZ+' });
  assert.deepEqual(Object.keys(check.accepted), ['rfi:0']);
  assert.deepEqual(check.rejected.map((r) => r.key), ['nope:1', 'rfi:1']);

  assert.equal(applyProfileCharts(check.accepted), 1);
  assert.equal(profileChartCount(), 1);
  assert.ok(rangePercent(openRange('BTN', 6)) > stock, 'the override is what the button now opens');
  assert.notEqual(chartFingerprint(), before, 'a different range is a different strategy');

  assert.equal(applyProfileCharts({ 'vsr:IP+2:call': '' }), 1, 'an empty range is a valid override');
  assert.equal(parseRange('').weights.size, 0);

  applyProfileCharts(null);
  assert.equal(chartFingerprint(), before);
  assert.equal(rangePercent(openRange('BTN', 6)), stock);
});
