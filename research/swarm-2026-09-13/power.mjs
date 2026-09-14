// Measurement-lens power maths over the normalised corpus.
import fs from 'node:fs';
const c = JSON.parse(fs.readFileSync('C:/Users/Krypt/Desktop/pokerai/research/swarm-2026-09-13/ts-corpus.json', 'utf8'));
const H = c.hands.filter((h) => !h.excluded && Number.isFinite(h.result));

const sd = (xs) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)); };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const wins = (xs, p) => { const s = [...xs].sort((a, b) => a - b); const lo = s[Math.floor(s.length * p)], hi = s[Math.ceil(s.length * (1 - p)) - 1]; return xs.map((x) => Math.min(hi, Math.max(lo, x))); };

// exclude the known-corrupt sessions
const BAD = new Set(['2026-09-13T01-00-23', '2026-08-16']);
const clean = H.filter((h) => !BAD.has(h.sid) && Math.abs(h.stackBB ?? 0) < 400);
console.log(`corpus hands ${c.hands.length}, usable ${H.length}, clean ${clean.length}`);
const r = clean.map((h) => h.result);
console.log(`ALL  n=${r.length} mean=${mean(r).toFixed(3)} sd=${sd(r).toFixed(2)}  winsor1%=${sd(wins(r, 0.01)).toFixed(2)}  winsor0.5%=${sd(wins(r, 0.005)).toFixed(2)}`);

// by version
const by = (key) => { const m = new Map(); for (const h of clean) { const k = key(h); if (k == null) continue; (m.get(k) ?? m.set(k, []).get(k)).push(h.result); } return m; };
for (const [label, key] of [['version', (h) => h.version], ['stake', (h) => h.stake], ['user', (h) => h.user]]) {
  console.log(`\n-- sd by ${label} --`);
  for (const [k, xs] of [...by(key)].sort((a, b) => b[1].length - a[1].length).slice(0, 10))
    console.log(`  ${String(k).padEnd(14)} n=${String(xs.length).padStart(6)} bb/100=${(mean(xs) * 100).toFixed(1)} sd=${sd(xs).toFixed(2)} winsor1%=${sd(wins(xs, 0.01)).toFixed(2)}`);
}

// subset sds: the levers act on subsets, so power depends on the subset's sd and its share of hands
console.log('\n-- lever subsets --');
const subsets = {
  'all hands': () => true,
  'preflop-fold-only': (h) => h.foldOnly,
  'hero VPIP': (h) => h.heroVpip,
  'saw flop (nDec>1 or street!=preflop)': (h) => h.street !== 'preflop' || h.nDec > 1,
  'all-in hands': (h) => h.allIn,
  'facing raise preflop': (h) => h.facingRaise,
  '4+ villains': (h) => (h.villains ?? 0) >= 4,
  'HU (1 villain)': (h) => h.villains === 1,
};
for (const [k, f] of Object.entries(subsets)) {
  const xs = clean.filter(f).map((h) => h.result);
  if (!xs.length) continue;
  console.log(`  ${k.padEnd(38)} n=${String(xs.length).padStart(6)} share=${((xs.length / clean.length) * 100).toFixed(1)}% sd=${sd(xs).toFixed(2)} bb/100=${(mean(xs) * 100).toFixed(1)}`);
}

// variance concentration
const m = mean(r);
const byVar = [...r].sort((a, b) => Math.abs(b - m) - Math.abs(a - m));
const tot = r.reduce((a, x) => a + (x - m) ** 2, 0);
for (const k of [10, 50, 100, 500]) console.log(`  top ${k} |r| carry ${((byVar.slice(0, k).reduce((a, x) => a + (x - m) ** 2, 0) / tot) * 100).toFixed(1)}% of variance`);

// volume: hands per calendar day, per user
console.log('\n-- volume --');
const days = new Map(); const userDays = new Map();
for (const h of clean) { const d = new Date(h.at).toISOString().slice(0, 10); days.set(d, (days.get(d) || 0) + 1); userDays.set(h.user + '|' + d, (userDays.get(h.user + '|' + d) || 0) + 1); }
const dv = [...days.values()].sort((a, b) => a - b);
const ud = [...userDays.values()].sort((a, b) => a - b);
console.log(`active fleet-days ${dv.length}: median ${dv[Math.floor(dv.length / 2)]} hands, p90 ${dv[Math.floor(dv.length * 0.9)]}`);
console.log(`user-days ${ud.length}: median ${ud[Math.floor(ud.length / 2)]} hands, mean ${(ud.reduce((a, b) => a + b, 0) / ud.length).toFixed(0)}, p90 ${ud[Math.floor(ud.length * 0.9)]}`);
const usersPerRound = new Map();
for (const h of clean) { const k = h.round; (usersPerRound.get(k) ?? usersPerRound.set(k, new Set()).get(k)).add(h.user); }
for (const [k, v] of usersPerRound) console.log(`  round ${k}: users ${v.size} hands ${clean.filter((h) => h.round === k).length}`);

// power table
console.log('\n-- power: n per ARM for 80% power, alpha .05 two-sided (unpaired, per-hand sd) --');
const nFor = (delta, s) => Math.ceil(2 * ((1.96 + 0.8416) ** 2) * (s ** 2) / ((delta / 100) ** 2));
const nFor1 = (delta, s) => Math.ceil(((1.96 + 0.8416) ** 2) * (s ** 2) / ((delta / 100) ** 2)); // one-sample vs known baseline
const S = sd(r), SW = sd(wins(r, 0.01));
console.log(`  using sd=${S.toFixed(2)} (winsorised ${SW.toFixed(2)})`);
console.log('  delta bb/100 | 2-arm n/arm | 2-arm total | winsor total | 1-sample n');
for (const d of [5, 10, 15, 20, 25, 30, 40, 50, 75, 100]) {
  console.log(`  ${String(d).padStart(12)} | ${String(nFor(d, S)).padStart(11)} | ${String(nFor(d, S) * 2).padStart(11)} | ${String(nFor(d, SW) * 2).padStart(12)} | ${String(nFor1(d, S)).padStart(10)}`);
}
