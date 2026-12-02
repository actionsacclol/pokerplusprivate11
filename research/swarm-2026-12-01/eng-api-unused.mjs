import fs from 'node:fs';
const root = process.argv[2];
const pre = fs.readFileSync(root + '/electron/preload.ts', 'utf8');
const used = new Set(fs.readFileSync(root + '/research/swarm-2026-12-01/eng-renderer-api-usage.txt', 'utf8').split(/\r?\n/).map((l) => l.trim().split(/\s+/)[1]).filter(Boolean).map((s) => s.replace(/^krypt\./, '')));
let group = null; const all = [];
for (const line of pre.split(/\r?\n/)) {
  let m;
  if ((m = line.match(/^  (\w+): \{/))) group = m[1];
  else if (group && (m = line.match(/^    (\w+):/))) all.push(`${group}.${m[1]}`);
  else if (/^  \},/.test(line)) group = null;
}
console.log('preload methods:', all.length, 'distinct used in src:', used.size);
console.log('NOT called from src/:', all.filter((k) => !used.has(k)).join(', ') || '(none)');
console.log('called in src/ but NOT in preload:', [...used].filter((k) => !all.includes(k)).join(', ') || '(none)');
