// The in-house table, from the command line.
//
//   node scripts/sim.mjs                                   # 2,000 hands, 6-max, 0.01/0.02, balanced
//   node scripts/sim.mjs --hands 5000 --stake 0.05/0.1 --seats 6 --style balanced
//   node scripts/sim.mjs --vs-style aggressive              # duplicate deals: balanced vs aggressive
//   node scripts/sim.mjs --bluff 0 --vs-bluff 5             # duplicate deals: dial off vs level 5
//   node scripts/sim.mjs --validate --hands 5000            # side by side with the fleet's measured table
//   node scripts/sim.mjs --bankroll --bankroll-bb 2000 --sessions 100 --session-hands 300 --stoploss 100 --stopwin 200
//
// Every run is deterministic in --seed. Hands are played by the shipping
// engine (shared/poker) against opponents sampled from the fleet's measured
// population for that stake (shared/sim/population.data.ts). What this can and
// cannot tell you is in research/simulator.md — in one line: the villains are
// their recorded frequencies and nothing more, so treat a number here as a
// comparison between strategies, never as a promised winrate.

import fs from 'node:fs';
import path from 'node:path';

const ENGINE = path.join(process.cwd(), 'tests', '.build', 'sim.mjs');
if (!fs.existsSync(ENGINE)) {
  console.error('Simulator bundle missing — run `node scripts/build-tests.mjs` first.');
  process.exit(1);
}
const sim = await import(`file://${ENGINE.replace(/\\/g, '/')}`);

const argv = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return dflt;
  const v = argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};
const num = (name, dflt) => Number(flag(name, dflt));

const hands = num('hands', 2000);
const seatsFlag = flag('seats', 'pool');
const seats = seatsFlag === 'pool' || seatsFlag === true ? 'pool' : Number(seatsFlag);
const stake = String(flag('stake', '0.01/0.02'));
const seed = num('seed', 1);
const iters = num('iters', 3000);
const buyIn = num('buyin', 100);
const stacks = String(flag('stacks', 'pool'));
const hero = heroConfig(String(flag('style', 'balanced')), flag('bluff', null), flag('iso', null), 'A');
const vsStyle = flag('vs-style', null);
const vsBluff = flag('vs-bluff', null);
const vsIso = flag('vs-iso', null);
const heroB =
  vsStyle !== null || vsBluff !== null || vsIso !== null
    ? heroConfig(String(vsStyle ?? flag('style', 'balanced')), vsBluff ?? flag('bluff', null), vsIso ?? flag('iso', null), 'B')
    : undefined;

function heroConfig(style, bluff, iso, label) {
  const cfg = { label, style, simIterations: iters };
  if (bluff !== null && bluff !== undefined && bluff !== true) {
    const level = Number(bluff);
    cfg.bluff = { enabled: level > 0, level: Math.max(1, Math.min(10, level || 1)) };
  }
  // The isolation base: what a raise over limpers is raised to before adding
  // one per limper. Defaults to the style's own value, so omitting the flag
  // reproduces the shipping strategy exactly.
  if (iso !== null && iso !== undefined && iso !== true) {
    cfg.tuning = { ...sim.tuningForStyle(style), isoBase: Number(iso) };
    cfg.label = `${label} iso ${Number(iso)}`;
  }
  return cfg;
}

const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const pad = (s, w) => String(s).padStart(w);
const padE = (s, w) => String(s).padEnd(w);

let lastTick = 0;
const cfg = {
  hands,
  seats,
  stake,
  hero,
  heroB,
  buyInBB: buyIn,
  villainStacks: stacks === 'match' ? 'match' : 'pool',
  seed,
  onProgress: (done, total) => {
    const now = Date.now();
    if (now - lastTick > 2000 || done === total) {
      process.stderr.write(`\r  ${done}/${total} hands`);
      lastTick = now;
    }
    if (done === total) process.stderr.write('\n');
  },
};

console.log(`Simulating ${hands} hands, ${seats === 'pool' ? 'table sizes drawn from the measured mix' : `${seats}-handed`} at ${stake}, hero ${hero.style}${hero.bluff?.enabled ? ` bluff ${hero.bluff.level}` : ''}, buy-in ${buyIn}bb, villain stacks ${cfg.villainStacks}, seed ${seed}${heroB ? ` — duplicate deals against ${heroB.style}${heroB.bluff?.enabled ? ` bluff ${heroB.bluff.level}` : ''}` : ''}`);
const res = sim.simulate(cfg);
console.log(`  pool: ${res.poolSize} measured players at ${stake}; ${res.stats.decisions} engine decisions in ${(res.stats.ms / 1000).toFixed(1)}s (${(res.stats.ms / hands).toFixed(0)}ms/hand)\n`);

function report(label, s) {
  console.log(`${label}: ${pad(s.hands, 6)} hands  net ${pad(f1(s.netBB), 8)}bb   ${pad(f1(s.bb100), 7)} bb/100 ±${f1(s.ci95)}   sd ${f1(s.sd)} bb/hand`);
  console.log(`  VPIP ${pct(s.vpip)}  PFR ${pct(s.pfr)}  showdown ${pct(s.showdownRate)}  | postflop mix ${Object.entries(s.postflopMix).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${((v / s.postflopDecisions) * 100).toFixed(0)}%`).join(' ')} (n=${s.postflopDecisions})`);
  console.log(`  stack-offs ${s.stackoffs.n} (${pct(s.stackoffs.n / Math.max(1, s.hands))}) won ${s.stackoffs.won} net ${f1(s.stackoffs.net)}bb | non-stack-off ${f1(s.nonStackoff.bb100)} ±${f1(s.nonStackoff.ci95)} bb/100 | give-up ${s.giveUp.n} hands ${f1(s.giveUp.bb100)} bb/100`);
  console.log(`  villains: VPIP ${pct(s.villainVpip)} PFR ${pct(s.villainPfr)} | on hero's flops: mean ${f1(s.meanVillainsOnFlop)} villains, ${pct(s.huFlopShare)} heads-up | folded to hero's HU bet: ${Object.entries(s.foldToHeroBet).map(([k, g]) => `${k} ${g.n ? ((g.folded / g.n) * 100).toFixed(0) : '-'}% (${g.n})`).join(', ') || 'none'}`);
}
report(`hero ${hero.label}`, res.stats);
if (res.statsB) {
  report(`hero ${heroB.label}`, res.statsB);
  const d = res.duplicate;
  console.log(`\nDUPLICATE: B − A = ${f1(d.diffBB100)} ±${f1(d.diffCI95)} bb/100 over ${d.n} paired deals (B better on ${d.bWins}, A on ${d.aWins}, same ${d.ties})`);
  console.log(d.diffCI95 < Math.abs(d.diffBB100) ? '  Resolved: the difference clears its own error bar.' : '  Not resolved at this sample — the paired error bar still covers zero.');
}

console.log('\nnon-stack-off hands by class:');
console.log(padE('  class', 46) + pad('hands', 6) + pad('netBB', 9) + pad('bb/100', 9) + pad('ci95', 8));
for (const [k, s] of Object.entries(res.stats.classes).sort((a, b) => a[1].net - b[1].net)) console.log(padE('  ' + k, 46) + pad(s.n, 6) + pad(f1(s.net), 9) + pad(f1(s.bb100), 9) + pad(f1(s.ci95), 8));

if (flag('validate', false)) {
  // Measured on the fleet's 1.7.0 default cohort (research/fleet-2026-09-01.md), 0.01/0.02 mostly.
  const M = {
    vpip: 0.181, pfr: 0.149, showdown: 0.124,
    mix: { CHECK: 0.45, FOLD: 0.23, BET: 0.19, CALL: 0.11 },
    foldOnly: 3916 / 5077, giveUp: 405 / 5077, giveUpBB: -173.7, stackoffs: 186 / 5077, stackoffWon: 108 / 186,
    nonStackoff: -35.8, foldFlop: 0.40, foldTurn: 0.34, villainVpip: 0.313, villainPfr: 0.135, villainsOnFlop: 2.54, huFlop: 0.354,
    classes: { 'PFR: postflop passive, folded': -496, 'caller: postflop passive, folded': -179, 'pf: raised then folded': -398, 'PFR: postflop aggressed, not folded': 570, 'pf: raised, took it down': 206, 'PFR: postflop aggressed then folded': -1059 },
  };
  const s = res.stats;
  const foldOnly = (s.classes['pf: fold only / BB check']?.n ?? 0) / s.hands;
  const row = (k, simv, meas) => console.log(padE('  ' + k, 40) + pad(simv, 12) + pad(meas, 12));
  console.log('\nVALIDATION — simulated vs measured (1.7.0 fleet cohort, 5,077 hands):');
  console.log(padE('  measure', 40) + pad('simulated', 12) + pad('measured', 12));
  row('hero VPIP', pct(s.vpip), pct(M.vpip));
  row('hero PFR', pct(s.pfr), pct(M.pfr));
  row('showdown rate', pct(s.showdownRate), pct(M.showdown));
  for (const k of ['CHECK', 'FOLD', 'BET', 'CALL']) row(`postflop ${k}`, pct((s.postflopMix[k] ?? 0) / Math.max(1, s.postflopDecisions)), pct(M.mix[k]));
  row('preflop fold-only share', pct(foldOnly), pct(M.foldOnly));
  row('give-up share of hands', pct(s.giveUp.n / s.hands), pct(M.giveUp));
  row('give-up bb/100', f1(s.giveUp.bb100), f1(M.giveUpBB));
  row('stack-off share', pct(s.stackoffs.n / s.hands), pct(M.stackoffs));
  row('stack-offs won', pct(s.stackoffs.won / Math.max(1, s.stackoffs.n)), pct(M.stackoffWon));
  row('non-stack-off bb/100', f1(s.nonStackoff.bb100), f1(M.nonStackoff));
  row('villain fold to HU flop bet', s.foldToHeroBet.flop ? pct(s.foldToHeroBet.flop.folded / s.foldToHeroBet.flop.n) : '-', pct(M.foldFlop));
  row('villain fold to HU turn bet', s.foldToHeroBet.turn ? pct(s.foldToHeroBet.turn.folded / s.foldToHeroBet.turn.n) : '-', pct(M.foldTurn));
  row('villain VPIP', pct(s.villainVpip), pct(M.villainVpip));
  row('villain PFR', pct(s.villainPfr), pct(M.villainPfr));
  row('villains on hero flops (mean)', f1(s.meanVillainsOnFlop), f1(M.villainsOnFlop));
  row('hero flops heads-up', pct(s.huFlopShare), pct(M.huFlop));
  for (const [k, v] of Object.entries(M.classes)) row(k + ' bb/100', f1(s.classes[k]?.bb100 ?? NaN), f1(v));
}

if (flag('bankroll', false)) {
  const b = sim.bankroll({
    results: res.hands.map((h) => h.result),
    bankrollBB: num('bankroll-bb', 2000),
    sessions: num('sessions', 100),
    handsPerSession: num('session-hands', 300),
    buyInBB: buyIn,
    stopLossBB: num('stoploss', 0),
    stopWinBB: num('stopwin', 0),
    paths: num('paths', 2000),
    seed,
  });
  console.log(`\nBANKROLL: ${b.paths} paths of ${num('sessions', 100)} sessions × up to ${num('session-hands', 300)} hands, buy-in ${buyIn}bb, start ${num('bankroll-bb', 2000)}bb, stop-loss ${num('stoploss', 0) || 'off'}, stop-win ${num('stopwin', 0) || 'off'}`);
  console.log(`  final bankroll: mean ${f1(b.meanFinal)}bb  p5 ${f1(b.p5)}  p50 ${f1(b.p50)}  p95 ${f1(b.p95)}   risk of ruin ${pct(b.ruin)}`);
  console.log(`  max drawdown: mean ${f1(b.meanMaxDrawdown)}bb  p95 ${f1(b.p95MaxDrawdown)}bb   | ${f1(b.bb100)} bb/100 played, ${f1(b.meanSessionHands)} hands and ${f1(b.meanSessionNet)}bb per session`);
}

const out = flag('json', null);
if (out && out !== true) {
  fs.writeFileSync(String(out), JSON.stringify({ config: { ...cfg, onProgress: undefined }, stats: res.stats, statsB: res.statsB, duplicate: res.duplicate, results: res.hands.map((h) => h.result) }, null, 1));
  console.log(`\nwrote ${out}`);
}
