// One hero, one seed, per-hand results to JSON — so any two runs on the same
// (seed, hands, stake, seats, buyin, pool) pair up deal for deal afterwards.
//
// Deals, the churning table, villain coin flips and the hero's own equity
// seeds are all pure functions of (seed, hand index) and do not depend on what
// the hero does (shared/sim/session.ts setupDeal / Simulation ctor), so a
// single-hero run is one arm of a duplicate-deal comparison. N variants cost
// N+1 runs instead of 2N.
//
//   node strat-run.mjs --engine base --out x.json --hands 20000 --seed 3 \
//        --cfg '{"id":"aggressive","tuning":{"villainTightness":0.6},"charts":{"vs3b:call":"..."},"rake":"blind","reads":true}'
//
// cfg.rake: "aware" = hero prices the table's rake (the sim CLI default);
//           "blind" = hero prices no rake at a raked table (what the app plays, autopilot.ts:3119).
// cfg.reads: false = villainObserved/behindRead null (the app default, useOpponentReads:false).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
const here = path.dirname(process.argv[1]);
const engine = String(flag('engine', 'base'));
const sim = await import(pathToFileURL(path.join(here, 'strat-build', `${engine}.mjs`)).href);

const hands = Number(flag('hands', 2000));
const seed = Number(flag('seed', 3));
const stake = String(flag('stake', '0.01/0.02'));
const seatsFlag = flag('seats', 'pool');
const seats = seatsFlag === 'pool' ? 'pool' : Number(seatsFlag);
const buyIn = Number(flag('buyin', 100));
const iters = Number(flag('iters', 3000));
const c = JSON.parse(String(flag('cfg', '{}')));
const vmin = flag('pool-vpip-min', null), vmax = flag('pool-vpip-max', null);
const poolFilter = vmin !== null || vmax !== null ? { ...(vmin !== null ? { vpipMin: Number(vmin) } : {}), ...(vmax !== null ? { vpipMax: Number(vmax) } : {}) } : undefined;

const p = sim.BUILT_IN_PROFILES.find((x) => x.id === (c.id ?? 'aggressive'));
if (!p) throw new Error(`unknown profile ${c.id}`);
const tuning = {
  openShift: p.openShift, valueGate: p.valueGate, betMargin: p.betMargin, villainTightness: p.villainTightness,
  isoBase: p.isoBase ?? sim.DEFAULT_ISO_BASE, blindDefence: p.blindDefence ?? 0, raiseSizeSense: p.raiseSizeSense ?? 0,
  slowplay: p.slowplay ?? 0, trapAwareness: p.trapAwareness ?? 0, exploit: p.exploit ?? 0, fieldSense: p.fieldSense ?? 0,
  ...(c.tuning ?? {}),
};
const hero = { label: c.label ?? engine, style: 'balanced', simIterations: iters, tuning };
if (c.charts) hero.charts = c.charts;
if (c.bluff != null) hero.bluff = { enabled: c.bluff > 0, level: Math.max(1, Math.min(10, c.bluff || 1)) };
// Own-property override: Simulation spreads `{ rake, reads, ...cfg.hero }`.
if ((c.rake ?? 'blind') === 'blind') hero.rake = sim.NO_RAKE;
if (c.reads === false) hero.reads = null;
if (c.behind === false) hero.behindRead = false;
if (c.env) for (const [k, v] of Object.entries(c.env)) globalThis[k] = v; // prototype switches

const t0 = Date.now();
const res = sim.simulate({ hands, seats, stake, hero, buyInBB: buyIn, villainStacks: 'pool', poolFilter, seed });
const rows = res.hands.map((h) => {
  const pf = h.trail.filter((d) => d.street === 'preflop');
  const tags = [];
  for (const d of pf) {
    if (d.facingThreeBet) tags.push(`f3b:${d.action}`);
    else if (d.facingPreflopRaise && d.action === 'CALL') tags.push(d.position === 'BB' ? `bbdef:${d.toCallBB > 2.5 ? 'big' : 'std'}` : d.position === 'SB' ? 'sbflat' : 'coldcall');
    else if (d.facingPreflopRaise && d.action === 'RAISE') tags.push('3bet');
    else if (d.facingPreflopRaise && d.action === 'FOLD' && d.position === 'BB') tags.push('bbfold');
    else if (!d.facingPreflopRaise && (d.action === 'RAISE' || d.action === 'ALL-IN')) tags.push('open');
  }
  const flop = h.trail.find((d) => d.street === 'flop');
  return {
    r: Math.round(h.result * 1000) / 1000,
    c: Math.round(h.committed * 100) / 100,
    s: h.startStack,
    k: sim.classify(h.trail),
    t: tags,
    v: flop ? flop.villains : 0,
    a: h.trail.map((d) => `${d.street[0]}${d.action[0]}${d.action === 'ALL-IN' ? 'A' : ''}`).join(''),
  };
});
const s = res.stats;
const out = {
  meta: { engine, cfg: c, tuning, hands, seed, stake, seats, buyIn, iters, poolFilter, ms: Date.now() - t0 },
  stats: { bb100: s.bb100, ci95: s.ci95, sd: s.sd, vpip: s.vpip, pfr: s.pfr, stackoffs: s.stackoffs, nonStackoff: s.nonStackoff, giveUp: s.giveUp, mix: s.postflopMix, postN: s.postflopDecisions, villainsOnFlop: s.meanVillainsOnFlop, hu: s.huFlopShare, fold: s.foldToHeroBet, classes: s.classes },
  rows,
};
const outPath = String(flag('out'));
fs.writeFileSync(outPath, JSON.stringify(out));
console.log(`${path.basename(outPath)}: ${hands} hands seed ${seed} ${s.bb100.toFixed(1)} ±${s.ci95.toFixed(1)} bb/100 vpip ${(s.vpip * 100).toFixed(1)} pfr ${(s.pfr * 100).toFixed(1)} so ${s.stackoffs.n} (won ${s.stackoffs.won}) nonSO ${s.nonStackoff.bb100.toFixed(1)} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
