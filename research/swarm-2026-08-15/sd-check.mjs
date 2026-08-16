// The roadmap's sd = 39.2 bb/hand is a hard-coded constant in
// scripts/fleet-report.mjs:260-263, not a measurement. Measure it.
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'C:/Users/Krypt/Desktop/data';
const CLEAN = ['Alnsolis', 'Caba73', 'eranfuh', 'tnofasho'];

function load(users) {
  const out = [];
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.json')).filter((x) => users.some((u) => x.includes(`-${u}-`)))) {
    const user = path.basename(f).replace(/^krypt-poker-/, '').replace(/-\d{4}-\d{2}.*$/, '');
    const o = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
    for (const evmap of Object.values(o.sessions || {}))
      for (const e of Object.values(evmap)) if (e.kind === 'hand') out.push({ user, r: e.resultBB, c: e.heroCommittedBB ?? null });
  }
  return out;
}
function stat(name, xs) {
  const n = xs.length;
  if (n < 2) return console.log(`${name}: n=${n}`);
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
  const s = [...xs].sort((a, b) => a - b);
  const se100 = (100 * sd) / Math.sqrt(n);
  console.log(`${name.padEnd(46)} n=${String(n).padStart(5)}  mean=${(100 * m).toFixed(1).padStart(7)} bb/100  sd=${sd.toFixed(2).padStart(6)} bb/hand (${(100 * sd).toFixed(0)} bb/100)  SE=${se100.toFixed(1)}  CI95=±${(1.96 * se100).toFixed(0)}  min=${s[0].toFixed(0)} max=${s[n - 1].toFixed(0)}`);
}

const cleanAll = load(CLEAN);
const withCorrupt = load([...CLEAN, 'CrapsCruz713']);
const noPhantom = (a) => a.filter((h) => !(h.r >= 20 && (h.c ?? 0) <= 1));

stat('clean 4 users, all hand events', cleanAll.map((h) => h.r));
stat('clean 4 users, phantom-win hands removed', noPhantom(cleanAll).map((h) => h.r));
stat('ALL 5 users incl. CrapsCruz713', withCorrupt.map((h) => h.r));
stat('ALL 5, phantom-win hands removed', noPhantom(withCorrupt).map((h) => h.r));
for (const u of CLEAN) stat(`  ${u} only (phantom-win removed)`, noPhantom(cleanAll.filter((h) => h.user === u)).map((h) => h.r));

// where does sd=39.2 come from? try the corrupt file alone
stat('CrapsCruz713 alone (raw)', withCorrupt.filter((h) => h.user === 'CrapsCruz713').map((h) => h.r));
