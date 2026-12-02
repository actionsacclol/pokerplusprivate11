// Read-only: which marker strings exist in the extracted 2.7.1 app.asar (bytecode main + renderer bundle)?
// V8 keeps identifier names and string literals in the constant pool; one-byte strings are latin1, two-byte are utf16le.
import fs from 'node:fs'; import path from 'node:path';
const dir = process.argv[2];
const blobs = {
  main: fs.readFileSync(path.join(dir, 'dist-electron', 'main.jsc')),
  simWorker: fs.readFileSync(path.join(dir, 'dist-electron', 'simWorker.jsc')),
  preload: fs.readFileSync(path.join(dir, 'dist-electron', 'preload.js')),
  renderer: Buffer.concat(fs.readdirSync(path.join(dir, 'dist', 'assets')).map((f) => fs.readFileSync(path.join(dir, 'dist', 'assets', f)))),
};
const has = (buf, s) => buf.includes(Buffer.from(s, 'latin1')) || buf.includes(Buffer.from(s, 'utf16le'));
const groups = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
for (const [group, markers] of Object.entries(groups)) {
  console.log(`\n## ${group}`);
  for (const m of markers) {
    const where = Object.entries(blobs).filter(([, b]) => has(b, m)).map(([k]) => k);
    console.log(`  ${where.length ? 'PRESENT' : 'ABSENT '}  ${m}${where.length ? '  [' + where.join(',') + ']' : ''}`);
  }
}
