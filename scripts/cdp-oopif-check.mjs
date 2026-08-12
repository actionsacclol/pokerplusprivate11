// Prove the CDP client can reach inside a cross-origin, out-of-process iframe.
//
// This is the exact shape of the Stake table: a page on one origin embedding a
// client on another. Chrome puts that iframe in its own renderer process, which
// makes it a separate CDP *target* — `Runtime.enable` on the page target never
// reports its execution context, so evaluating there finds an empty document
// and reports "no table" while the table is plainly on screen.
//
// Two local servers on different ports give two different origins, and
// `--site-per-process` forces the isolation that Stake gets for free by being
// genuinely cross-site. Headless, no network, ~2 seconds.
//
//   node scripts/cdp-oopif-check.mjs

import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function serve(html) {
  return new Promise((resolve) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(html);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function findChrome() {
  const roots = [process.env['PROGRAMFILES'], process.env['PROGRAMFILES(X86)'], process.env['LOCALAPPDATA']].filter(Boolean);
  for (const r of roots) {
    for (const rel of [
      ['Google', 'Chrome', 'Application', 'chrome.exe'],
      ['Microsoft', 'Edge', 'Application', 'msedge.exe'],
      ['BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'],
    ]) {
      const p = path.join(r, ...rel);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

// The child pretends to be the poker client: the markup the extractor looks
// for, on an origin the parent cannot reach into.
const CHILD = `<!doctype html><meta charset="utf-8"><body>
<div class="r-seat"><div class="player-name">flippedpro</div><div class="player-cash">$12.34</div></div>
<div class="r-seat"><div class="player-name">villain</div><div class="player-cash">$8.00</div></div>
<script>window.__marker = 'poker-frame';</script>
</body>`;

const exe = findChrome();
if (!exe) {
  console.error('No Chrome/Edge/Brave found — skipping.');
  process.exit(0);
}

const child = await serve(CHILD);
// 127.0.0.1 and localhost resolve to the same host but are different origins,
// which is all the isolation flag needs.
const parent = await serve(
  `<!doctype html><meta charset="utf-8"><body><h1>host page</h1>
   <iframe src="http://localhost:${child.port}/" width="600" height="400"></iframe></body>`,
);

// Written to a real file rather than imported as a data: URL. `ws` is CommonJS,
// so esbuild's ESM output reaches for `require` — which needs both the
// createRequire banner and a location on disk from which node's resolver works.
const bundlePath = path.join(root, 'tests', '.build', 'cdp-check.mjs');
await build({
  entryPoints: [path.join(root, 'electron', 'system', 'cdp.ts')],
  bundle: true,
  outfile: bundlePath,
  format: 'esm',
  platform: 'node',
  target: 'es2021',
  banner: { js: "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);" },
  external: ['electron', 'bufferutil', 'utf-8-validate'],
  // The logger reaches for Electron's app paths; a console stub keeps this a
  // test of the protocol layer and nothing else.
  plugins: [
    {
      name: 'stub-logger',
      setup(b) {
        b.onResolve({ filter: /\/logger$/ }, () => ({ path: 'logger-stub', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
          contents: 'export const logger = { info(){}, warn(){}, error(){} };',
          loader: 'js',
        }));
      },
    },
  ],
  logLevel: 'warning',
});

const { attachToPage } = await import(`file://${bundlePath.replace(/\\/g, '/')}`);

const port = 9411;
const profile = path.join(os.tmpdir(), `krypt-cdp-check-${process.pid}`);
const chrome = spawn(
  exe,
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--site-per-process', // force the isolation Stake gets by being cross-site
    '--no-first-run',
    '--no-default-browser-check',
    `http://127.0.0.1:${parent.port}/`,
  ],
  { stdio: 'ignore' },
);

const cleanup = () => {
  try { chrome.kill(); } catch { /* already gone */ }
  parent.server.close();
  child.server.close();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* best effort */ }
};

let failed = false;
try {
  // Wait for the port, the same way the launcher does.
  const deadline = Date.now() + 20_000;
  let session = null;
  while (Date.now() < deadline && !session) {
    session = await attachToPage(port, (url) => url.includes(`:${parent.port}`)).catch(() => null);
    if (!session) await new Promise((r) => setTimeout(r, 300));
  }
  if (!session) throw new Error('never attached to the parent page');

  // Contexts and targets arrive asynchronously as the iframe boots.
  let frame = null;
  const until = Date.now() + 10_000;
  while (Date.now() < until && !frame) {
    frame = session.contextFor((origin) => origin.includes(`:${child.port}`)) ?? session.targetFor((u) => u.includes(`:${child.port}`));
    if (!frame) await new Promise((r) => setTimeout(r, 200));
  }

  console.log('child targets :', session.targetList().map((t) => `${t.type} ${t.url}`));
  console.log('contexts      :', session.contextList().map((c) => c.origin || '(none)'));

  if (!frame) throw new Error('the cross-origin frame was never found — auto-attach is not working');
  console.log('resolved      :', JSON.stringify(frame));

  // The real test: the page target must NOT see the iframe's DOM, and the
  // resolved target must. If both saw it, the test would pass for the wrong
  // reason and tell us nothing about OOPIF.
  const fromPage = await session.evaluate('document.querySelectorAll(".r-seat").length', {});
  const fromFrame = await session.evaluate('document.querySelectorAll(".r-seat").length', frame);
  const marker = await session.evaluate('window.__marker || null', frame);

  console.log(`seats from page target : ${fromPage}`);
  console.log(`seats from frame target: ${fromFrame}`);
  console.log(`marker from frame      : ${marker}`);

  if (fromPage !== 0) throw new Error(`expected the page target to see 0 seats, saw ${fromPage} — the iframe is not isolated, so this run proves nothing`);
  if (fromFrame !== 2) throw new Error(`expected 2 seats inside the frame, got ${fromFrame}`);
  if (marker !== 'poker-frame') throw new Error(`wrong world: marker was ${marker}`);

  const name = await session.evaluate('document.querySelector(".player-name").textContent', frame);
  if (name !== 'flippedpro') throw new Error(`expected to read "flippedpro", got ${name}`);

  console.log('\nPASS — the client reaches into an out-of-process cross-origin iframe.');
  session.close();
} catch (err) {
  failed = true;
  console.error(`\nFAIL — ${err.message}`);
} finally {
  cleanup();
}

process.exit(failed ? 1 : 0);
