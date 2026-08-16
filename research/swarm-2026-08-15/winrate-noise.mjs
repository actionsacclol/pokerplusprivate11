// Is -51.7 bb/100 over 2,762 hands catastrophic, or noise around a modest edge?
// Also: how many hands are needed to tell a +5bb/100 bot from a -5bb/100 bot?
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'C:/Users/Krypt/Desktop/data';
const CLEAN = ['Alnsolis', 'Caba73', 'eranfuh', 'tnofasho'];

const res = [];
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.json')).filter((x) => CLEAN.some((u) => x.includes(`-${u}-`)))) {
  const o = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  for (const evmap of Object.values(o.sessions || {})) {
    for (const e of Object.values(evmap)) {
      if (e.kind !== 'hand') continue;
      if (e.resultBB >= 20 && (e.heroCommittedBB ?? 0) <= 1) continue; // rebuy booked as a win
      res.push(e.resultBB);
    }
  }
}
const n = res.length;
const mean = res.reduce((a, b) => a + b, 0) / n;
const sd = Math.sqrt(res.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
console.log(`hands ${n}   mean ${mean.toFixed(3)} bb/hand (${(100 * mean).toFixed(1)} bb/100)   sd ${sd.toFixed(2)} bb/hand (${(100 * sd).toFixed(0)} bb/100)`);

// The canonical corrected winrate from scripts/fleet-report.mjs is -51.7 bb/100
// (it reads session netBB and holds out phantom wins; a naive sum of resultBB
// is more negative). Use the canonical point estimate with this sd.
const OBS = -51.7;
const se100 = (100 * sd) / Math.sqrt(n);
console.log(`\nSE of the winrate at n=${n}: ${se100.toFixed(1)} bb/100   -> CI95 +/-${(1.96 * se100).toFixed(0)}`);

function phi(z) { // standard normal CDF
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  let p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}
console.log('\nIf the bot\'s TRUE winrate were X, how often would 2,762 hands come out at or below -51.7 bb/100?');
for (const x of [-30, -20, -10, -5, 0, 5, 10, 15]) {
  const z = (OBS - x) / se100;
  console.log(`  true ${String(x).padStart(4)} bb/100 -> P(observe <= -51.7) = ${(100 * phi(z)).toFixed(1)}%`);
}

console.log('\nHands needed for a CI95 half-width of:');
for (const w of [20, 10, 5]) console.log(`  +/-${w} bb/100 : ${Math.round(((1.96 * 100 * sd) / w) ** 2).toLocaleString()} hands`);

console.log('\nHands needed to separate a true +5 from a true -5 (80% power, 5% two-sided):');
const need = Math.round((2 * (1.96 + 0.842) ** 2 * (100 * sd) ** 2) / 10 ** 2 / 2);
console.log(`  ~${need.toLocaleString()} hands (one-sample, detecting a 10 bb/100 shift)`);

// what a 12 bb/100 rake means for the required gross edge
console.log('\nRake arithmetic (rake is already inside resultBB):');
for (const target of [0, 5, 10, 15]) console.log(`  to net ${String(target).padStart(2)} bb/100 the bot must beat the pool by ~${(target + 11.6).toFixed(1)} bb/100 gross`);
