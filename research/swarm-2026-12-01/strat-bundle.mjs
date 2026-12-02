// Bundle a copy of the simulator (shipping source or a prototype tree) into
// research/swarm-2026-12-01/strat-build/<name>.mjs. Never touches tests/.build.
//   node research/swarm-2026-12-01/strat-bundle.mjs <sharedDir> <name>
import path from 'node:path';
import { build } from 'esbuild';
const [sharedDir, name] = process.argv.slice(2);
const out = path.join(process.cwd(), 'research', 'swarm-2026-12-01', 'strat-build', `${name}.mjs`);
await build({
  entryPoints: [path.join(path.resolve(sharedDir), 'sim', 'index.ts')],
  outfile: out, bundle: true, format: 'esm', platform: 'neutral', target: 'es2021', logLevel: 'warning',
});
console.log('bundled', out);
