import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import rendererPlugin from 'vite-plugin-electron-renderer';
import path from 'node:path';

// Krypt Poker+ renders three HTML entries: the main window (index.html), the
// click-through HUD (overlay.html) and the thought console (thoughts.html).
//
// `koffi`, `tesseract.js` and `discord-rpc` stay external so Rollup never tries
// to inline their native/WASM payloads into the main bundle — they are also
// listed in electron-builder's `asarUnpack` (kryptguidelines §6).
//
// `bufferutil` and `utf-8-validate` are `ws`'s optional native accelerators.
// They are `require`d inside a try/catch precisely so they can be absent, but a
// bundler resolves eagerly and fails the build over a dependency that is meant
// to be missing. Marking them external restores the intended behaviour: the
// require throws at runtime, ws falls back to its pure-JS mask and UTF-8 paths,
// and nothing needs a C++ toolchain at install (§4.1). Installing them to
// silence this would be the wrong fix.
const WS_OPTIONAL_NATIVE = ['bufferutil', 'utf-8-validate'];

/**
 * Relax the renderers' CSP while the dev server is running.
 *
 * All three HTML entries carry a strict `Content-Security-Policy` meta tag,
 * which is what a packaged build should ship. Vite's dev server does not fit
 * inside it: the React Fast Refresh preamble is an *inline* module script, and
 * HMR opens a WebSocket back to the dev origin. Today the preamble happens to be
 * injected above the meta tag and therefore escapes it, which is luck rather
 * than design and would break silently the moment the injection order changed.
 *
 * So the tag is rewritten for `serve` only — `'unsafe-inline'` for scripts and
 * the dev origin for connections — and left exactly as authored for `build`.
 * Nothing here can loosen a shipped build: `apply: 'serve'` means the plugin
 * does not run during `vite build` at all.
 */
function relaxCspInDev(): import('vite').Plugin {
  return {
    name: 'krypt-relax-csp-in-dev',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(
        /(content="[^"]*?)script-src 'self'([^"]*?connect-src )'self'/,
        "$1script-src 'self' 'unsafe-inline'$2'self' ws: http://localhost:*",
      );
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    relaxCspInDev(),
    electron([
      {
        entry: 'electron/main.ts',
        vite: {
          resolve: { alias: { '@shared': path.resolve(__dirname, 'shared') } },
          build: {
            outDir: 'dist-electron',
            // Maps for `dev`, none for a packaged `build`. `main.js.map` is the
            // entire main process — the equity engine, the DOM read path and the
            // licence check — in original form with names intact, sitting next to
            // the bytecode blob whose whole point is that the source is gone.
            // `scripts/harden.mjs` sweeps any that slip through; this is the first
            // line of that defence, and `build.files` excluding `*.map` is the
            // last.
            sourcemap: command === 'serve',
            rollupOptions: {
              external: ['koffi', 'tesseract.js', 'discord-rpc', '@anthropic-ai/sdk', ...WS_OPTIONAL_NATIVE],
            },
          },
        },
      },
      {
        entry: 'electron/preload.ts',
        onstart(options) {
          options.reload();
        },
        vite: {
          resolve: { alias: { '@shared': path.resolve(__dirname, 'shared') } },
          build: { outDir: 'dist-electron', sourcemap: command === 'serve' },
        },
      },
      {
        // The simulator worker the MCP `simulate` tool spawns. Its own entry
        // because a worker thread needs a file to start from; it carries the
        // engine, so scripts/harden.mjs bytecodes it beside main.js.
        entry: 'electron/simWorker.ts',
        onstart() {
          /* a worker entry never starts Electron */
        },
        vite: {
          resolve: { alias: { '@shared': path.resolve(__dirname, 'shared') } },
          build: {
            outDir: 'dist-electron',
            sourcemap: command === 'serve',
            rollupOptions: { external: [...WS_OPTIONAL_NATIVE] },
          },
        },
      },
    ]),
    rendererPlugin(),
  ],
  resolve: {
    alias: { '@shared': path.resolve(__dirname, 'shared') },
  },
  build: {
    rollupOptions: {
      input: {
        index: path.resolve(__dirname, 'index.html'),
        overlay: path.resolve(__dirname, 'overlay.html'),
        thoughts: path.resolve(__dirname, 'thoughts.html'),
      },
    },
  },
  server: {
    port: 5283,
    strictPort: true,
    watch: { ignored: ['**/release/**', '**/dist-electron/**', '**/legacy-python/**'] },
  },
  clearScreen: false,
}));
