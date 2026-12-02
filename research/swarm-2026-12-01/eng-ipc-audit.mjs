// Read-only audit: IPC channels handled in main vs invoked in preload vs used by the renderer.
import fs from 'node:fs'; import path from 'node:path';
const root = process.argv[2];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const read = (f) => fs.readFileSync(f, 'utf8');
const electronFiles = walk(path.join(root, 'electron')).filter((f) => /\.ts$/.test(f));
const srcFiles = walk(path.join(root, 'src')).filter((f) => /\.tsx?$/.test(f));
const handled = new Map(), onMain = new Map(), invoked = new Map(), sentFromRenderer = new Map(), sentToRenderer = new Map(), listened = new Map();
const add = (m, k, f) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(path.relative(root, f)); };
for (const f of electronFiles) {
  const s = read(f);
  for (const m of s.matchAll(/ipcMain\.handle\(\s*['"`]([^'"`]+)['"`]/g)) add(handled, m[1], f);
  for (const m of s.matchAll(/ipcMain\.(?:on|once)\(\s*['"`]([^'"`]+)['"`]/g)) add(onMain, m[1], f);
  for (const m of s.matchAll(/ipcRenderer\.invoke\(\s*['"`]([^'"`]+)['"`]/g)) add(invoked, m[1], f);
  for (const m of s.matchAll(/ipcRenderer\.send\(\s*['"`]([^'"`]+)['"`]/g)) add(sentFromRenderer, m[1], f);
  for (const m of s.matchAll(/ipcRenderer\.(?:on|once|removeListener|off)\(\s*['"`]([^'"`]+)['"`]/g)) add(listened, m[1], f);
  for (const m of s.matchAll(/\.send\(\s*['"`]([a-zA-Z]+:[^'"`]+)['"`]/g)) if (!/ipcRenderer\.send/.test(s.slice(Math.max(0, m.index - 12), m.index + 5))) add(sentToRenderer, m[1], f);
}
const show = (title, arr) => { console.log(`\n## ${title} (${arr.length})`); for (const x of arr) console.log('  ' + x); };
console.log(`handled=${handled.size} ipcMain.on=${onMain.size} invoked(preload)=${invoked.size} renderer->main send=${sentFromRenderer.size} main->renderer send=${sentToRenderer.size} preload listeners=${listened.size}`);
show('invoked in preload but NO ipcMain.handle', [...invoked.keys()].filter((k) => !handled.has(k)));
show('handled in main but never invoked from preload', [...handled.keys()].filter((k) => !invoked.has(k)));
show('ipcRenderer.send with no ipcMain.on', [...sentFromRenderer.keys()].filter((k) => !onMain.has(k)));
show('ipcMain.on with no ipcRenderer.send', [...onMain.keys()].filter((k) => !sentFromRenderer.has(k)));
show('main->renderer events with no preload listener', [...sentToRenderer.keys()].filter((k) => !listened.has(k)));
show('preload listeners with no main sender (literal)', [...listened.keys()].filter((k) => !sentToRenderer.has(k)));
// preload API surface vs renderer usage
const pre = read(path.join(root, 'electron', 'preload.ts'));
const srcAll = srcFiles.map(read).join('\n');
const groups = [...pre.matchAll(/^\s{2}(\w+):\s*\{/gm)].map((m) => m[1]);
console.log('\npreload groups:', groups.join(', '));
const members = [...pre.matchAll(/^\s{4}(\w+):\s*\(/gm)].map((m) => m[1]);
const unused = [...new Set(members)].filter((n) => !new RegExp(`\.${n}\b`).test(srcAll));
show('preload methods never referenced by name in src/', unused);
