// Block until a log file has at least N lines (or a deadline passes), then print it.
import fs from 'node:fs';
const [file, n, maxSec] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4] ?? 560)];
const t0 = Date.now();
const lines = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
const tick = () => {
  const l = lines();
  if (l.length >= n || (Date.now() - t0) / 1000 > maxSec) { console.log(l.slice(-Math.max(8, n)).join('\n')); console.log(`[${l.length}/${n} lines after ${((Date.now() - t0) / 1000).toFixed(0)}s]`); process.exit(0); }
  setTimeout(tick, 3000);
};
tick();
