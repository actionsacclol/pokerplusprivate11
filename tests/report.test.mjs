// The problem report.
//
// A beta on tables nobody here has seen only works if what comes back can be
// read: one file, openable anywhere, with no credential in it. These pin the
// three parts with logic in them — what is stripped, which sessions are
// packed, and how a per-pass warning becomes a readable journal — and the zip
// writer the report is made with.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { ChangeGate, REMOVED, isSecretName, pickSessions, redactSettings } from './.build/diagnostics-redact.mjs';
import { ZipWriter, crc32 } from './.build/zip.mjs';

// ── Credentials ──────────────────────────────────────────────────────────────

test('every credential in the settings is replaced, at any depth', () => {
  const s = {
    anthropicApiKey: 'sk-ant-xxxx',
    openaiApiKey: '',
    tableUsername: 'hero',
    panicHotkey: 'Ctrl+Shift+X',
    analyseHotkey: 'Alt+Space',
    mcp: { enabled: true, port: 47331, token: 'abc123', allowActions: false },
    future: { nested: [{ clientSecret: 'zzz', password: 'pw', label: 'ok' }] },
  };
  const r = redactSettings(s);
  assert.equal(r.anthropicApiKey, REMOVED);
  assert.equal(r.openaiApiKey, '', 'an empty key stays empty, so "was one set" survives');
  assert.equal(r.mcp.token, REMOVED, 'the AI Access token is a credential: it presses buttons');
  assert.equal(r.mcp.port, 47331);
  assert.equal(r.future.nested[0].clientSecret, REMOVED);
  assert.equal(r.future.nested[0].password, REMOVED);
  assert.equal(r.future.nested[0].label, 'ok');
  // Hotkeys end in "key" and are not secrets.
  assert.equal(r.panicHotkey, 'Ctrl+Shift+X');
  assert.equal(r.analyseHotkey, 'Alt+Space');
  assert.equal(r.tableUsername, 'hero');
  // The original is untouched.
  assert.equal(s.mcp.token, 'abc123');
  assert.ok(!JSON.stringify(r).includes('abc123') && !JSON.stringify(r).includes('sk-ant'));
});

test('a secret is recognised by the end of its name', () => {
  for (const n of ['token', 'mcpToken', 'anthropicApiKey', 'licenseKey', 'clientSecret', 'password']) assert.ok(isSecretName(n), n);
  for (const n of ['panicHotkey', 'overlayHotkey', 'tokenCount', 'keyboard', 'tableUsername']) assert.ok(!isSecretName(n), n);
});

// ── Which sessions ───────────────────────────────────────────────────────────

test('the newest sessions are packed, within a count and a size', () => {
  const s = [
    { id: '2026-12-01T10-00-00', bytes: 50 },
    { id: '2026-12-01T22-00-00', bytes: 40 },
    { id: '2026-11-30T09-00-00', bytes: 10 },
    { id: '2026-12-01T12-00-00', bytes: 30 },
  ];
  assert.deepEqual(pickSessions(s, 2, 1000), ['2026-12-01T22-00-00', '2026-12-01T12-00-00']);
  // The budget stops it before the count does.
  assert.deepEqual(pickSessions(s, 6, 75), ['2026-12-01T22-00-00', '2026-12-01T12-00-00']);
  // The newest always goes, even alone over budget: it is what the report is about.
  assert.deepEqual(pickSessions(s, 6, 5), ['2026-12-01T22-00-00']);
  assert.deepEqual(pickSessions([], 6, 100), []);
});

// ── The journal's gate ───────────────────────────────────────────────────────

test('a standing warning is one line, restated on a timer with its count', () => {
  const g = new ChangeGate(300_000);
  assert.equal(g.pass('read', 'A', 0), 0);
  for (let t = 100; t < 300_000; t += 100) assert.equal(g.pass('read', 'A', t), null);
  // Five minutes on, it is said again, with how many passes it stood for.
  assert.equal(g.pass('read', 'A', 300_000), 2999);
  // A change is written at once.
  assert.equal(g.pass('read', 'B', 300_100), 0);
  // Channels do not share state.
  assert.equal(g.pass('press', 'B', 300_100), 0);
});

test('a flickering read is held to one line per gap, and the settled state is still written', () => {
  const g = new ChangeGate(300_000);
  let written = 0;
  let last = null;
  // "?" on odd passes, fine on even ones, four passes a second for a minute.
  for (let i = 0; i < 240; i++) {
    const sig = i % 2 ? 'bad' : 'ok';
    if (g.pass('read', sig, i * 250, 15_000) !== null) {
      written++;
      last = sig;
    }
  }
  assert.ok(written <= 5, `wrote ${written}`);
  // Then it settles on "bad": that must reach the journal once the gap passes.
  for (let t = 60_000; t < 80_000; t += 250) if (g.pass('read', 'bad', t, 15_000) !== null) last = 'bad';
  assert.equal(last, 'bad');
});

// ── The zip ──────────────────────────────────────────────────────────────────

/** A deliberately independent reader: walk the central directory, inflate, check the CRC. */
function unzip(file) {
  const b = fs.readFileSync(file);
  const eocd = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocd >= 0, 'end-of-central-directory record present');
  const count = b.readUInt16LE(eocd + 10);
  let p = b.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(b.readUInt32LE(p), 0x02014b50);
    const method = b.readUInt16LE(p + 10);
    const crc = b.readUInt32LE(p + 16);
    const packed = b.readUInt32LE(p + 20);
    const size = b.readUInt32LE(p + 24);
    const nameLen = b.readUInt16LE(p + 28);
    const local = b.readUInt32LE(p + 42);
    const name = b.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    assert.equal(b.readUInt32LE(local), 0x04034b50);
    const dataAt = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const body = b.subarray(dataAt, dataAt + packed);
    const data = method === 8 ? zlib.inflateRawSync(body) : Buffer.from(body);
    assert.equal(data.length, size, name);
    assert.equal(crc32(data), crc, name);
    out.set(name, data);
    p += 46 + nameLen;
  }
  return out;
}

test('crc32 matches the published check value', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(crc32(Buffer.alloc(0)), 0);
});

test('a written archive reads back byte for byte', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-zip-'));
  const file = path.join(dir, 'report.zip');
  try {
    const big = Buffer.from(Array.from({ length: 20000 }, (_, i) => JSON.stringify({ seq: i, p: 1.5, s: [[0, 100, 0, 0, 0, 'a']] })).join('\n'));
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const z = new ZipWriter(file);
    z.add('manifest.json', '{"note":"café — Ünïcode"}');
    z.add('sessions/2026-12-01T22-17-53/frames.jsonl', big);
    z.add('diagnostics/shots/a.png', png);
    z.add('empty.txt', '');
    z.add('sessions\\win\\path.txt', 'x');
    const done = z.close();
    assert.equal(done.files, 5);
    assert.equal(fs.statSync(file).size, done.bytes);
    assert.ok(done.bytes < big.length / 4, 'frames compress');

    const back = unzip(file);
    assert.equal(back.get('manifest.json').toString('utf8'), '{"note":"café — Ünïcode"}');
    assert.ok(back.get('sessions/2026-12-01T22-17-53/frames.jsonl').equals(big));
    assert.ok(back.get('diagnostics/shots/a.png').equals(png));
    assert.equal(back.get('empty.txt').length, 0);
    assert.ok(back.has('sessions/win/path.txt'), 'backslashes become forward slashes');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a path that climbs out of the archive is refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-zip-'));
  try {
    const z = new ZipWriter(path.join(dir, 'x.zip'));
    assert.throws(() => z.add('../outside.txt', 'x'));
    assert.throws(() => z.add('a/../../b.txt', 'x'));
    z.close();
    assert.throws(() => z.add('late.txt', 'x'), /closed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a file from disk can be added whole or as its tail, on a line boundary', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-zip-'));
  try {
    const src = path.join(dir, 'app.log');
    const lines = Array.from({ length: 1000 }, (_, i) => `line ${String(i).padStart(4, '0')} of the log`);
    fs.writeFileSync(src, lines.join('\n') + '\n');
    const z = new ZipWriter(path.join(dir, 'x.zip'));
    assert.equal(z.addFile('logs/whole.log', src), true);
    assert.equal(z.addFile('logs/tail.log', src, 500), true);
    assert.equal(z.addFile('logs/missing.log', path.join(dir, 'nope.log')), false);
    z.close();
    const back = unzip(path.join(dir, 'x.zip'));
    assert.equal(back.get('logs/whole.log').toString(), lines.join('\n') + '\n');
    const tail = back.get('logs/tail.log').toString();
    assert.ok(tail.length <= 500);
    assert.ok(tail.startsWith('line 09'), 'starts on a whole line');
    assert.ok(tail.endsWith('line 0999 of the log\n'));
    assert.equal(back.has('logs/missing.log'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
