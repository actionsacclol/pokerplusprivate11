// prior-art-coverage.mjs — measures how much of the fleet's real decision load a
// precomputed heads-up solver table could actually cover, and what the runtime
// budget really looks like. Clean subset only (CrapsCruz713 excluded per data rules).
// Usage: node research/swarm-2026-08-15/prior-art-coverage.mjs
import fs from 'fs';
import path from 'path';

const DIR = 'C:/Users/Krypt/Desktop/data';
const CLEAN = ['Alnsolis', 'Caba73', 'eranfuh', 'tnofasho']; // CrapsCruz713 excluded: corrupt stack reads

const files = fs.readdirSync(DIR).filter(f => f.endsWith('.json') && CLEAN.some(u => f.includes(`-${u}-`)));

const dec = [];      // live decisions only
let assistantCount = 0, totalDecisions = 0;
const handsByUser = {};

for (const f of files) {
  const user = CLEAN.find(u => f.includes(`-${u}-`));
  const o = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  for (const [sid, evmap] of Object.entries(o.sessions || {})) {
    const evs = Object.values(evmap).sort((a, b) => (a.seq || 0) - (b.seq || 0));
    for (const ev of evs) {
      if (ev.kind === 'hand') handsByUser[user] = (handsByUser[user] || 0) + 1;
      if (ev.kind !== 'decision') continue;
      totalDecisions++;
      if (ev.mode === 'assistant') { assistantCount++; continue; }  // rule 2: previews, nobody played them
      dec.push({ user, sid, ...ev });
    }
  }
}

const pct = (n, d) => d ? (100 * n / d).toFixed(1) + '%' : 'n/a';
const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };

console.log('=== CORPUS ===');
console.log('files:', files.join(', '));
console.log('hands by user:', handsByUser, 'total hands:', Object.values(handsByUser).reduce((a, b) => a + b, 0));
console.log('decision events total:', totalDecisions, '| assistant previews:', assistantCount, pct(assistantCount, totalDecisions), '| LIVE:', dec.length);

// --- 1. Heads-up vs multiway: what fraction a HU solver table could even address
console.log('\n=== 1. TABLE-ADDRESSABILITY: villains at decision time ===');
const byVill = {};
for (const d of dec) byVill[d.villains ?? 'undef'] = (byVill[d.villains ?? 'undef'] || 0) + 1;
for (const k of Object.keys(byVill).sort()) console.log(`  villains=${k}: ${byVill[k]} (${pct(byVill[k], dec.length)})`);
const hu = dec.filter(d => d.villains === 1);
console.log(`  HEADS-UP (villains==1): ${hu.length} / ${dec.length} = ${pct(hu.length, dec.length)}`);
const bySeats = {};
for (const d of dec) bySeats[d.seats ?? 'undef'] = (bySeats[d.seats ?? 'undef'] || 0) + 1;
console.log('  seats at table:', bySeats);

// --- 2. Street distribution: where to spend the table budget
console.log('\n=== 2. STREET MIX (live decisions) ===');
const byStreet = {};
for (const d of dec) byStreet[d.street] = (byStreet[d.street] || 0) + 1;
for (const s of ['preflop', 'flop', 'turn', 'river']) console.log(`  ${s}: ${byStreet[s] || 0} (${pct(byStreet[s] || 0, dec.length)})`);
const postflop = dec.filter(d => d.street !== 'preflop');
const postflopHU = postflop.filter(d => d.villains === 1);
console.log(`  postflop total ${postflop.length}; of those heads-up ${postflopHU.length} (${pct(postflopHU.length, postflop.length)})`);

// --- 3. Runtime budget: what the engine already spends
console.log('\n=== 3. RUNTIME BUDGET (solveMs on live decisions) ===');
const ms = dec.map(d => d.solveMs).filter(x => typeof x === 'number');
console.log(`  n=${ms.length} mean=${(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(1)}ms p50=${q(ms, .5)} p90=${q(ms, .9)} p99=${q(ms, .99)} max=${Math.max(...ms)}`);
const think = [];
for (const f of files) { /* thinkMs lives on action events */ }
const over350 = ms.filter(x => x > 350).length, over1000 = ms.filter(x => x > 1000).length;
console.log(`  >350ms: ${over350} (${pct(over350, ms.length)})  >1000ms: ${over1000} (${pct(over1000, ms.length)})`);

// --- 4. Stack-depth buckets: how many effective-stack configs a table set needs
console.log('\n=== 4. EFFECTIVE STACK / SPR SPREAD ===');
const eff = dec.map(d => d.effectiveBB).filter(x => typeof x === 'number');
console.log(`  effectiveBB p10=${q(eff, .1)} p25=${q(eff, .25)} p50=${q(eff, .5)} p75=${q(eff, .75)} p90=${q(eff, .9)} max=${Math.max(...eff)}`);
const effBuckets = { '<15': 0, '15-25': 0, '25-40': 0, '40-60': 0, '60-100': 0, '100-150': 0, '>=150': 0 };
for (const e of eff) {
  if (e < 15) effBuckets['<15']++; else if (e < 25) effBuckets['15-25']++; else if (e < 40) effBuckets['25-40']++;
  else if (e < 60) effBuckets['40-60']++; else if (e < 100) effBuckets['60-100']++; else if (e < 150) effBuckets['100-150']++;
  else effBuckets['>=150']++;
}
for (const k of Object.keys(effBuckets)) console.log(`  eff ${k}bb: ${effBuckets[k]} (${pct(effBuckets[k], eff.length)})`);
const sprs = postflop.map(d => d.spr).filter(x => typeof x === 'number' && isFinite(x));
console.log(`  postflop SPR p10=${q(sprs, .1)?.toFixed(2)} p50=${q(sprs, .5)?.toFixed(2)} p90=${q(sprs, .9)?.toFixed(2)}`);

// --- 5. Bet-size rounding: how far live bets sit from a solver tree's rungs
console.log('\n=== 5. OFF-TREE BET SIZING (postflop facing a bet) ===');
const RUNGS = [0.25, 0.33, 0.5, 0.66, 0.75, 1.0, 1.5]; // typical solved menu, as pot fractions
const facing = postflop.filter(d => d.toCallBB > 0 && d.potBB > 0);
const fracs = facing.map(d => d.toCallBB / (d.potBB - d.toCallBB > 0 ? d.potBB - d.toCallBB : d.potBB)); // bet / pot-before-bet
let near = 0, far = 0; const relErrs = [];
for (const fr of fracs) {
  const best = RUNGS.reduce((a, b) => Math.abs(Math.log(b / fr)) < Math.abs(Math.log(a / fr)) ? b : a);
  const relErr = Math.abs(Math.log(best / fr));
  relErrs.push(relErr);
  if (relErr < Math.log(1.25)) near++; else far++;   // within 25% geometric of a rung
}
console.log(`  facing-bet postflop decisions: ${facing.length}`);
console.log(`  bet/pot p10=${q(fracs, .1)?.toFixed(2)} p50=${q(fracs, .5)?.toFixed(2)} p90=${q(fracs, .9)?.toFixed(2)}`);
console.log(`  within 25% (geometric) of a solved rung: ${near} (${pct(near, fracs.length)}); OFF-TREE: ${far} (${pct(far, fracs.length)})`);

// --- 6. Node count: how many distinct lookup keys the real traffic touches
console.log('\n=== 6. DISTINCT NODE KEYS TOUCHED ===');
const keys = new Set(), pfKeys = new Set();
for (const d of dec) {
  const k = [d.street, d.position, d.villains, d.facingPreflopRaise ? 'vsR' : '-', d.facingThreeBet ? 'vs3b' : '-', d.villainWasAggressor ? 'vAgg' : '-'].join('|');
  keys.add(k);
  if (d.street === 'preflop') pfKeys.add(k);
}
console.log(`  distinct (street,position,villains,context) keys: ${keys.size}  (preflop: ${pfKeys.size})`);
const posCount = {};
for (const d of dec) posCount[d.position] = (posCount[d.position] || 0) + 1;
console.log('  positions seen:', posCount);

// --- 7. All-in / stack-off spots: where the loss lives (does a table even reach them?)
console.log('\n=== 7. LOW-SPR SPOTS (where raw equity is nearly true) ===');
const lowSpr = postflop.filter(d => typeof d.spr === 'number' && d.spr <= 2);
console.log(`  postflop decisions at SPR<=2: ${lowSpr.length} (${pct(lowSpr.length, postflop.length)} of postflop)`);
const bigCall = dec.filter(d => d.toCallBB >= 20);
console.log(`  decisions facing >=20bb to call: ${bigCall.length} (${pct(bigCall.length, dec.length)})`);

// --- 8. Preflop context mix: what a shippable chart pack must actually cover
console.log('\n=== 8. PREFLOP CONTEXT MIX (the 67.5% of decisions the pack channel can reach) ===');
const pf = dec.filter(d => d.street === 'preflop');
const ctx = {};
for (const d of pf) {
  const k = d.facingThreeBet ? 'vs 3bet' : d.facingPreflopRaise ? 'vs open/raise' : d.villainWasAggressor ? 'villain-agg (limp/other)' : 'unopened (RFI spot)';
  const way = d.villains === 1 ? 'HU' : d.villains === 2 ? '3-way' : '4+way';
  ctx[`${k} | ${way}`] = (ctx[`${k} | ${way}`] || 0) + 1;
}
for (const k of Object.keys(ctx).sort((a, b) => ctx[b] - ctx[a])) console.log(`  ${k}: ${ctx[k]} (${pct(ctx[k], pf.length)})`);
const pfMulti = pf.filter(d => d.villains >= 2).length;
console.log(`  preflop decisions with >=2 villains live: ${pfMulti} (${pct(pfMulti, pf.length)} of preflop)`);
const villainRanges = {};
for (const d of pf) villainRanges[d.villainRange || 'none'] = (villainRanges[d.villainRange || 'none'] || 0) + 1;
const topR = Object.entries(villainRanges).sort((a, b) => b[1] - a[1]).slice(0, 12);
console.log('  top villainRange labels used:', topR.map(([k, v]) => `${k}=${v}`).join(', '));
