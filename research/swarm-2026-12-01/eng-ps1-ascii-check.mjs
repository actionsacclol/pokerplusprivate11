// Read-only: do the PowerShell/C# payloads written to disk without a BOM contain non-ASCII bytes?
import fs from 'node:fs';
const root = process.argv[2];
for (const [file, startRe, endRe] of [
  ['electron/system/vision/nativeSource.ts', /export const NATIVE_CS\s*=\s*(String\.raw)?`/, /^`;/m],
  ['electron/system/vision/winocr.ts', /const SCRIPT = String\.raw`/, /^`/m],
]) {
  const src = fs.readFileSync(`${root}/${file}`, 'utf8');
  const m = startRe.exec(src);
  if (!m) { console.log(file, 'template start NOT FOUND'); continue; }
  const rest = src.slice(m.index + m[0].length);
  const end = endRe.exec(rest);
  const body = end ? rest.slice(0, end.index) : rest;
  const bad = [...body.matchAll(/[^\x00-\x7F]/g)];
  console.log(`${file}: payload ${body.length} chars, non-ASCII chars: ${bad.length}`);
  for (const b of bad.slice(0, 8)) {
    const line = body.slice(0, b.index).split('\n').length;
    console.log(`   payload line ${line}: U+${b[0].codePointAt(0).toString(16)} ${JSON.stringify(body.slice(Math.max(0, b.index - 30), b.index + 20))}`);
  }
}
