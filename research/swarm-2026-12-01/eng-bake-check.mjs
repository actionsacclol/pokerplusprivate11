// Read-only replica of scripts/bake-injected.mjs: builds what the baker WOULD write and compares it,
// byte for byte, with the committed shared/stake/injected.generated.ts. Writes only to the scratch dir given.
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
const root = process.argv[2]; const scratch = process.argv[3];
const tmpFile = path.join(scratch, 'eng-bake-entry.mjs');
await build({
  stdin: { contents: "export { injectedFns as extractorFns } from './shared/stake/extractor';\nexport { injectedFns as actionFns } from './shared/stake/actions';\n", resolveDir: root, loader: 'ts', sourcefile: 'injected-bake-entry.ts' },
  outfile: tmpFile, bundle: true, format: 'esm', platform: 'neutral', target: 'es2021', logLevel: 'warning',
});
const { extractorFns, actionFns } = await import(pathToFileURL(tmpFile).href);
const sources = { extractor: extractorFns.extractor.toString(), assignRadius: extractorFns.assignRadius.toString(), nearestSeat: extractorFns.nearestSeat.toString(), act: actionFns.act.toString(), idle: actionFns.idle.toString() };
const entries = Object.entries(sources).map(([k, s]) => `  ${k}: ${JSON.stringify(s)},`).join('\n');
const committed = fs.readFileSync(path.join(root, 'shared', 'stake', 'injected.generated.ts'), 'utf8');
const bannerEnd = committed.indexOf('export const BAKED_SOURCES');
const would = committed.slice(0, bannerEnd) + `export const BAKED_SOURCES = {\n${entries}\n} as const;\n`;
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
console.log('committed bytes', Buffer.byteLength(committed), 'sha', sha(committed));
console.log('would-bake bytes', Buffer.byteLength(would), 'sha', sha(would));
console.log('IDENTICAL (body, banner taken from committed file):', committed === would);
for (const [k, s] of Object.entries(sources)) console.log(`  ${k}: ${s.length} chars`);
console.log('total chars', Object.values(sources).reduce((n, s) => n + s.length, 0));
