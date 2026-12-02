import fs from 'node:fs';
const S = 'research/swarm-2026-12-01/pre-fix-snapshot/package.json';
const snap = fs.readFileSync(S, 'utf8');
const want = snap.replace('"version": "2.7.1"', '"version": "2.8.0"');
fs.writeFileSync('package.json', want);
const now = fs.readFileSync('package.json', 'utf8');
console.log('bytes', now.length, 'snapshot', snap.length, '| differs only in version:', now.replace('"version": "2.8.0"', '"version": "2.7.1"') === snap, '| CRLF in snapshot:', snap.includes('\r\n'));
