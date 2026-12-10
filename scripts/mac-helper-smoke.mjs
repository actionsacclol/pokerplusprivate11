// Runs the macOS screen helper (electron/system/vision/macSource.ts) on a real
// Mac — a CI runner, or a developer's machine — and reports what works.
//
// The helper was written on Windows and every ObjC bridge call in it was
// argued from documentation; this is where that stops being an argument.
//
//   node scripts/build-tests.mjs && node scripts/mac-helper-smoke.mjs
//
// What it checks, in order (hard failures exit 1; the rest are reported):
//   1. the script parses under osascript and says `ready` (hard)
//   2. ping, info: which bridge paths this macOS has (cg, ImageIO, raw CF refs)
//   3. OCR on real table screenshots (tests/fixtures/detect), through the same
//      ocrWindow passes the app runs, scored by detectLayout against the
//      hand-measured layout, next to Windows OCR's score on the same frames
//      (hard: Vision must find words at all)
//   4. windows / grab / hit / png — need Screen Recording, which a hosted
//      runner may not grant: reported, not failed
//   5. soak: 200 grabs (or window lists, when grab is refused) and 40 OCR
//      calls, resident size before and after, and the helper must still
//      answer (hard: a crash here is a CF over-release)
//
// No Electron: the helper is spawned exactly as native.ts spawns it.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-mac-smoke-'));
const report = { ok: true, failures: [], notes: {} };
const fail = (msg) => {
  report.ok = false;
  report.failures.push(msg);
  console.log(`FAIL  ${msg}`);
};
const note = (k, v) => {
  report.notes[k] = v;
  console.log(`  ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
};

if (process.platform !== 'darwin') {
  console.log('mac-helper-smoke: not macOS, nothing to do');
  process.exit(0);
}

// ── The script, as native.ts writes it ──────────────────────────────────────
await build({
  entryPoints: [path.join(root, 'electron/system/vision/macSource.ts')],
  outfile: path.join(out, 'macSource.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  logLevel: 'warning',
});
const { MAC_JXA } = await import(path.join(out, 'macSource.mjs'));
const V = await import(path.join(root, 'tests/.build/vision.mjs'));
const { score, loadFrames } = await import(path.join(root, 'tests/fixtures/detect/score.mjs'));
const scriptFile = path.join(out, 'krypt-vision-mac.js');
fs.writeFileSync(scriptFile, MAC_JXA.replace('__OWN_PID__', String(process.pid)), 'utf8');

// A crash's useful part: an ObjC exception's reason line (at the top of a long
// stack dump), then the last trace marks.
function lastWords(err) {
  const t = err.trim();
  const reason = t.split('\n').filter((l) => /reason:|Terminating app|\*\*\*/.test(l)).slice(-3).join(' | ');
  const marks = t.split('\n').filter((l) => l.startsWith('@')).slice(-8).join(' ');
  return [reason && `reason: ${reason}`, marks && `last steps: ${marks}`, !reason && !marks ? t.slice(-500) : ''].filter(Boolean).join(' || ');
}
function startHelper() {
  const child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', scriptFile]);
  const pending = new Map();
  let nextId = 1;
  let stderr = '';
  let readyResolve;
  const ready = new Promise((r) => (readyResolve = r));
  child.stdout.setEncoding('ascii');
  child.stdout.on(
    'data',
    V.lineReader((line) => {
      if (line.startsWith('ready')) return readyResolve(line);
      const sp1 = line.indexOf(' ');
      const sp2 = line.indexOf(' ', sp1 + 1);
      const p = pending.get(Number(line.slice(0, sp1)));
      if (!p) return;
      pending.delete(Number(line.slice(0, sp1)));
      const status = sp2 < 0 ? line.slice(sp1 + 1) : line.slice(sp1 + 1, sp2);
      const payload = sp2 < 0 ? '' : line.slice(sp2 + 1);
      status === 'ok' ? p.resolve(payload) : p.reject(new Error(payload));
    }),
  );
  child.stderr.on('data', (c) => (stderr = (stderr + c).slice(-20000)));
  child.stdin.on('error', () => undefined);
  let exited = null;
  child.on('exit', (code, sig) => {
    exited = sig ?? `code ${code}`;
    for (const [, p] of pending) p.reject(new Error(`helper exited (${exited}): ${lastWords(stderr)}`));
    pending.clear();
  });
  const call = (line, timeoutMs = 60_000) =>
    new Promise((resolve, reject) => {
      if (exited) return reject(new Error(`helper exited (${exited}): ${lastWords(stderr)}`));
      const id = nextId++;
      const t = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${line.split(' ')[0]} timed out`));
      }, timeoutMs);
      pending.set(id, { resolve: (v) => (clearTimeout(t), resolve(v)), reject: (e) => (clearTimeout(t), reject(e)) });
      child.stdin.write(`${id} ${line}\n`);
    });
  const rss = () => {
    try {
      return Number(execFileSync('/bin/ps', ['-o', 'rss=', '-p', String(child.pid)]).toString().trim());
    } catch {
      return null;
    }
  };
  return { child, ready, call, rss, stderr: () => stderr, exited: () => exited };
}

const timed = async (f) => {
  const t0 = performance.now();
  const v = await f();
  return [v, Math.round(performance.now() - t0)];
};
const pct = (xs, q) => (xs.length ? xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))] : null);

// ── 1-2. Start, ping, info ──────────────────────────────────────────────────
console.log(`macOS ${execFileSync('/usr/bin/sw_vers', ['-productVersion']).toString().trim()} ${process.arch}`);
let h = startHelper();
const readyLine = await Promise.race([h.ready, new Promise((r) => setTimeout(() => r(null), 30_000))]);
// A crash is a hard failure, but it must not hide the checks after it: the
// first real-Mac run died on 'windows' and so never tested grab, png, hit or
// the soak. Report the crash, start a fresh helper, carry on.
async function revive(where) {
  if (!h.exited()) return true;
  fail(`helper crashed during ${where} (${h.exited()}): ${lastWords(h.stderr())}`);
  h = startHelper();
  const ok = await Promise.race([h.ready, new Promise((r) => setTimeout(() => r(null), 30_000))]);
  if (!ok) fail(`helper did not restart after the crash in ${where}`);
  else {
    await h.call('trace 1').catch(() => undefined);
    // After a cg crash every fresh helper runs on sc, as the app's would.
    if (cgCrashed) await h.call('mode sc').catch(() => undefined);
  }
  return !!ok;
}
let cgCrashed = false;
if (!readyLine) {
  fail(`no "ready" within 30 s (exit: ${h.exited()}). stderr: ${h.stderr().trim().slice(-1500)}`);
  finish();
}
note('ready', readyLine);
// Step marks on stderr: a crash message then ends with the bridge call that died.
await h.call('trace 1').catch(() => undefined);
try {
  if ((await h.call('ping')) !== 'pong') fail('ping did not answer pong');
} catch (e) {
  fail(`ping: ${e.message}`);
  finish();
}
const info = async () => {
  const o = {};
  for (const kv of (await h.call('info')).split(' ')) {
    const i = kv.indexOf('=');
    if (i > 0) o[kv.slice(0, i)] = kv.slice(i + 1);
  }
  if (o.os) o.os = Buffer.from(o.os, 'base64').toString('utf8');
  return o;
};
note('info', await info());
note('perm', await h.call('perm check').catch((e) => `err ${e.message}`));

// ── 3. OCR on real tables ───────────────────────────────────────────────────
const ocrMs = [];
async function recognize(b, { scale = 1, pad = 0 } = {}) {
  const prep = V.prepareForOcr(b, scale, pad);
  const file = path.join(out, `ocr-${Math.random().toString(36).slice(2)}.bmp`);
  fs.writeFileSync(file, V.encodeBmp(prep.bitmap));
  const [payload, ms] = await timed(() => h.call(`ocrf ${Buffer.from(file).toString('base64')}`, 120_000));
  fs.rmSync(file, { force: true });
  ocrMs.push({ px: prep.bitmap.w * prep.bitmap.h, ms });
  return V.parseVisionLines(payload, prep.bitmap.w, prep.bitmap.h, prep.scale, prep.pad, (t) => V.latinize(Buffer.from(t, 'base64').toString('utf8')));
}
// The app's ocrWindow (electron/system/vision/autosetup.ts), pass for pass.
async function ocrWindow(b) {
  const flat = (lines) => lines.flatMap((l) => l.words);
  const twice = flat(await recognize(b, { scale: 2 }));
  const once = flat(await recognize(b, { scale: 1 }));
  const anchor = V.mergeWords([twice, once]);
  const tileScale = b.h > 1100 ? 1.8 : 2.4;
  const tiles = [];
  for (const t of V.ocrTiles(b.w, b.h)) {
    const lines = await recognize(V.crop(b, t.x, t.y, t.w, t.h), { scale: tileScale });
    tiles.push(...V.registerTile(lines.flatMap((l) => l.words.map((w) => ({ ...w, x: w.x + t.x, y: w.y + t.y }))), anchor));
  }
  return V.mergeWords([anchor, tiles]);
}
const fx = path.join(root, 'tests/fixtures/detect');
const CASES = [
  { dir: 'pokerth', title: 'PokerTH 2.1.9.4 - The Open-Source Texas Holdem Engine', heroName: 'Human Player' },
  { dir: '247', title: 'Free Poker Games - Google Chrome', heroName: '' },
];
const norm = (t) => t.toLowerCase().replace(/[^a-z0-9.,$]/g, '');
for (const c of CASES) {
  const [frame] = loadFrames(path.join(fx, c.dir, 'single.frames'));
  const winWords = JSON.parse(fs.readFileSync(path.join(fx, c.dir, 'single.words.json'), 'utf8'))[0];
  const truth = JSON.parse(fs.readFileSync(path.join(fx, c.dir, 'truth.json'), 'utf8'));
  let words;
  try {
    words = await ocrWindow(frame);
  } catch (e) {
    fail(`${c.dir}: OCR threw: ${e.message}`);
    continue;
  }
  if (!words.length) fail(`${c.dir}: Vision found no words on a real table`);
  const mac = score(V.detectLayout({ bitmap: frame, words, title: c.title, heroName: c.heroName }).layout, truth);
  const win = score(V.detectLayout({ bitmap: frame, words: winWords, title: c.title, heroName: c.heroName }).layout, truth);
  const macSet = new Set(words.map((w) => norm(w.text)).filter(Boolean));
  const winSet = new Set(winWords.map((w) => norm(w.text)).filter(Boolean));
  const both = [...winSet].filter((t) => macSet.has(t)).length;
  note(`ocr.${c.dir}`, {
    visionWords: words.length,
    windowsWords: winWords.length,
    windowsTextsAlsoReadByVision: `${both}/${winSet.size}`,
    detectScore: `${mac.hit}/${mac.total} (Windows OCR: ${win.hit}/${win.total})`,
    ghosts: mac.ghosts,
    wrongButtons: mac.wrongButtons,
    onlyWindows: [...winSet].filter((t) => !macSet.has(t)).slice(0, 25),
  });
}
note('ocrMs', { calls: ocrMs.length, p50: pct(ocrMs.map((o) => o.ms), 0.5), p95: pct(ocrMs.map((o) => o.ms), 0.95), maxPx: Math.max(...ocrMs.map((o) => o.px)) });
note('info.afterOcr', await info());

// ── 4. Screen ops (need Screen Recording) ───────────────────────────────────
let canGrab = false;
try {
  const wins = (await h.call('windows')).split(';').filter(Boolean);
  note('windows', `${wins.length} listed`);
  const [hwnd, x, y] = (wins[0] ?? '').split(',');
  if (hwnd) note('rect', await h.call(`rect ${hwnd}`).catch((e) => `err ${e.message}`));
  if (hwnd) note('hit', await h.call(`hit ${hwnd} 2 ${Number(x) + 20} ${Number(y) + 20} -99999 -99999`).catch((e) => `err ${e.message}`));
  note('fg', await h.call('fg').catch((e) => `err ${e.message}`));
} catch (e) {
  note('windows', `err ${e.message}`);
}
await revive('windows / rect / hit / fg');
try {
  const [reply, ms] = await timed(() => h.call('grab 3 0 0 400 300 100 100 50 50 300 200 80 40'));
  const [uw, uh, stride, mode, cms, b64] = reply.split(' ');
  const data = Buffer.from(b64, 'base64');
  const blank = V.looksBlank(new Uint8Array(data.buffer, data.byteOffset, data.length), +uw, +uh, +stride);
  note('grab', { uw: +uw, uh: +uh, stride: +stride, mode, captureMs: +cms, totalMs: ms, bytes: data.length, blank });
  canGrab = data.length >= +stride * (+uh - 1) + +uw * 4;
  // The direct path (context buffer, no copy) must give the old path's bytes:
  // glyph books are pixel-matched. Same rect, both paths, compared row by row.
  try {
    await h.call('opts direct=0');
    const old = (await h.call('grab 3 0 0 400 300 100 100 50 50 300 200 80 40')).split(' ');
    await h.call('opts direct=1');
    const od = Buffer.from(old[5], 'base64');
    let same = 0;
    let total = 0;
    for (let y = 0; y < +uh; y++) {
      for (let x = 0; x < +uw * 4; x++) {
        total++;
        if (data[y * +stride + x] === od[y * +old[2] + x]) same++;
      }
    }
    note('grab.directMatchesOld', { sameBytes: `${same}/${total}`, strides: [+stride, +old[2]] });
    if (same < total * 0.99) fail(`direct grab differs from the copying path: ${same}/${total} bytes equal`);
  } catch (e) {
    note('grab.directMatchesOld', `err ${e.message}`);
  }
  const png = Buffer.from(await h.call('png 0 0 200 100'), 'base64');
  note('png', { bytes: png.length, signature: png.subarray(1, 4).toString('ascii') });
  fs.writeFileSync(path.join(out, 'grab.png'), png);
} catch (e) {
  note('grab', `err ${e.message}`);
}
const grabCrashed = !!h.exited();
// Mouse: cursor and glide build CGEvents (they used to CFRelease them, which
// crashes on a real Mac). Moving the pointer on a CI runner is harmless; no
// click is sent.
if (!grabCrashed) {
  try {
    note('cursor', await h.call('cursor'));
    await h.call('glide 200 200 120');
    note('cursor.afterGlide', await h.call('cursor'));
  } catch (e) {
    note('mouse', `err ${e.message}`);
  }
  await revive('cursor / glide');
}
if ((await revive('grab / png')) && grabCrashed) {
  cgCrashed = true;
  // The fast path (cg) crashed: does the screencapture path (sc) work? The app
  // falls back to it after a cg crash, so this is what a Mac user would get.
  try {
    note('mode', await h.call('mode sc'));
    const [reply, ms] = await timed(() => h.call('grab 3 0 0 400 300 100 100 50 50 300 200 80 40'));
    const [uw, uh, stride, mode, cms, b64] = reply.split(' ');
    const data = Buffer.from(b64, 'base64');
    const blank = V.looksBlank(new Uint8Array(data.buffer, data.byteOffset, data.length), +uw, +uh, +stride);
    note('grab.sc', { uw: +uw, uh: +uh, stride: +stride, mode, captureMs: +cms, totalMs: ms, bytes: data.length, blank });
    canGrab = data.length >= +stride * (+uh - 1) + +uw * 4;
    const png = Buffer.from(await h.call('png 0 0 200 100'), 'base64');
    note('png.sc', { bytes: png.length, signature: png.subarray(1, 4).toString('ascii') });
  } catch (e) {
    note('grab.sc', `err ${e.message}`);
  }
  await revive('grab / png via screencapture');
}

// ── 5. Soak ─────────────────────────────────────────────────────────────────
// Each soak runs on a FRESH helper, so its memory is its own. The grab soak
// runs once per memory setting (see POOL / DIRECT in macSource.ts): the
// shipped default must hold; the others are measured for comparison only.
// rss is sampled every 25 calls: a leak climbs steadily, collector lag saws.
async function fresh(opts, mode) {
  try {
    h.child.stdin.end();
    h.child.kill();
  } catch {
    /* gone */
  }
  h = startHelper();
  const ok = await Promise.race([h.ready, new Promise((r) => setTimeout(() => r(null), 30_000))]);
  if (!ok) return false;
  await h.call('trace 1').catch(() => undefined);
  if (cgCrashed) await h.call('mode sc').catch(() => undefined);
  if (opts) await h.call(`opts ${opts}`);
  if (mode) await h.call(`mode ${mode}`);
  return true;
}
const ocrTile = (() => {
  const [frame] = loadFrames(path.join(fx, 'pokerth', 'single.frames'));
  return V.crop(frame, 0, 0, 400, 300);
})();
const GRAB = 'grab 2 0 0 800 600 820 0 300 200'; // a 1120 x 600 union: 2.7 MB a picture
const SOAKS = [
  { name: 'windows', n: 200, hard: true, run: () => h.call('windows') },
  ...(canGrab
    ? [
        // Shipped default: own=1 direct=1 nudge=1. The rest are for comparison.
        { name: 'grab', n: 300, hard: true, run: () => h.call(GRAB) },
        { name: 'grab.noOwn', n: 150, opts: 'own=0', run: () => h.call(GRAB) },          // run 7's leak, for scale
        { name: 'grab.ownNoNudge', n: 200, opts: 'nudge=0', run: () => h.call(GRAB) },
        { name: 'grab.copyPathOwn', n: 200, opts: 'direct=0', run: () => h.call(GRAB) }, // the fallback if direct fails
        { name: 'grab.screencaptureOwn', n: 50, mode: 'sc', run: () => h.call(GRAB) },   // the app's crash fallback
        // A grab and a png every time, as Detect does: png draws a CGImage out
        // of the shared context, which the next grab must not scribble over.
        { name: 'grab+png', n: 100, hard: true, run: async () => { await h.call(GRAB); await h.call('png 0 0 200 100'); } },
      ]
    : []),
  { name: 'ocrf', n: 40, hard: true, run: () => recognize(ocrTile, { scale: 2 }) },
];
for (const s of SOAKS) {
  if (!(await fresh(s.opts, s.mode))) {
    fail(`soak ${s.name}: helper did not start`);
    continue;
  }
  const series = [h.rss()];
  const ms = [];
  let crashed = null;
  try {
    for (let i = 0; i < s.n; i++) {
      ms.push((await timed(s.run))[1]);
      if ((i + 1) % 25 === 0) series.push(h.rss());
    }
    if ((await h.call('ping')) !== 'pong') crashed = 'stopped answering';
  } catch (e) {
    crashed = e.message;
  }
  // A variant that crashes is a finding, not a failure: only the shipped
  // default (hard) decides PASS.
  if (crashed) (s.hard ? fail : (m) => note(`soak.${s.name}.crashed`, m))(`soak ${s.name}: ${crashed}`);
  const warmAt = Math.min(series.length - 1, 1);
  const last = series[series.length - 1];
  const growthMb = series[0] && last ? Math.round((last - series[0]) / 1024) : null;
  const callsAfterWarm = ms.length - 25 * warmAt;
  const perCallKbAfterWarmup = series[warmAt] && last && callsAfterWarm > 0 ? Math.round((last - series[warmAt]) / callsAfterWarm) : null;
  const info1 = await info().catch(() => null);
  note(`soak.${s.name}`, {
    calls: ms.length,
    p50: pct(ms, 0.5),
    p95: pct(ms, 0.95),
    growthMb,
    perCallKbAfterWarmup,
    rssMbEvery25: series.map((k) => (k ? Math.round(k / 1024) : null)),
    ...(info1 ? { own: info1.own, castRetains: info1.castRetains, probeRc: info1.probeRc, direct: info1.direct, nudge: info1.nudge, mode: info1.mode, directFails: info1.directFails } : {}),
  });
  // The shipped default must not leak like the first soak (4.5 MB a grab).
  if (s.hard && growthMb !== null && growthMb > 300) fail(`soak ${s.name}: resident size grew ${growthMb} MB`);
  // A plateau, not a slope: over the second half of the run (well past any
  // warm-up), memory may rise at most 500 KB a call on average. The old path
  // sawed; the first direct path climbed 2.9 MB a call.
  if (s.hard && series.length >= 5) {
    const mid = Math.floor((series.length - 1) / 2);
    const kbPerCall = (series[series.length - 1] - series[mid]) / (25 * (series.length - 1 - mid));
    if (kbPerCall > 500) fail(`soak ${s.name}: still climbing in its second half, ${Math.round(kbPerCall)} KB a call`);
  }
  if (s.hard && info1 && info1.directFails && info1.directFails !== '0') note(`soak.${s.name}.warning`, 'direct path failed, fell back to copying');
}
await revive('soak');
note('info.final', await info().catch((e) => `err ${e.message}`));
finish();

function finish() {
  try {
    h?.child.stdin.end();
    h?.child.kill();
  } catch {
    /* gone */
  }
  const file = process.env.SMOKE_REPORT ?? path.join(out, 'report.json');
  fs.writeFileSync(file, JSON.stringify(report, null, 1));
  console.log(`\n${report.ok ? 'PASS' : 'FAIL'} — report: ${file}`);
  process.exit(report.ok ? 0 : 1);
}
