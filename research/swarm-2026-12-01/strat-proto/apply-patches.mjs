// Applies the prototype switches to the COPY of shared/ in this folder.
// Every switch reads globalThis.__PROTO at call time and is off by default, so
// the patched bundle with no flags must play byte-identically to the shipping
// engine (verified by a paired run: 0 differing deals).
//
//   node research/swarm-2026-12-01/strat-proto/apply-patches.mjs
//
// Idempotence: re-copy shared/ first; each anchor must match exactly once.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, 'shared');
// Always start from a fresh copy of the shipping source, so the script is idempotent.
fs.rmSync(root, { recursive: true, force: true });
fs.cpSync(path.join(here, '..', '..', '..', 'shared'), root, { recursive: true });
function patch(rel, edits) {
  const file = path.join(root, rel);
  let src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  for (const [name, from, to] of edits) {
    const n = src.split(from).length - 1;
    if (n !== 1) throw new Error(`${rel} :: ${name} :: anchor matched ${n} times`);
    src = src.replace(from, () => to);
  }
  fs.writeFileSync(file, src);
  console.log('patched', rel, edits.length, 'edits');
}

// ── decision.ts ──────────────────────────────────────────────────────────────
patch('poker/decision.ts', [
  [
    'proto accessor + Spot field',
    `export interface DecisionOption {`,
    `/** Prototype switches (research/swarm-2026-12-01). All off = shipping behaviour. */
function PROTO(): Record<string, any> {
  return ((globalThis as any).__PROTO ?? {}) as Record<string, any>;
}

export interface DecisionOption {`,
  ],
  [
    'Spot.heroPriorBets',
    `  /** How much the vision layer trusts its own read, 0..1. */
  readConfidence: number;`,
    `  /**
   * PROTOTYPE (range carry): hero's bets/raises on EARLIER postflop streets of
   * this hand that were called, oldest first. \`boardLen\` is the board the bet
   * was made on (3 flop, 4 turn), \`betToPot\` its size against the pot before it.
   */
  heroPriorBets?: Array<{ boardLen: number; betToPot: number }>;
  /** How much the vision layer trusts its own read, 0..1. */
  readConfidence: number;`,
  ],
  [
    'BB big-raise veto switch',
    `    toCall > 2.5 &&
    toCall <= 4.5 &&
    eq.equity * 0.8 < required - 0.02
  ) {`,
    `    toCall > 2.5 &&
    toCall <= 4.5 &&
    !PROTO().noBBVeto &&
    eq.equity * 0.8 < required - 0.02
  ) {`,
  ],
  [
    'carry: arrival range through the calls villain made',
    `  const bettingExpansion = bettingInput ? bettingRange(bettingInput) : null;`,
    `  // PROTOTYPE — range carry. Heads-up only: the range that reaches this street
  // after calling hero's earlier bet(s) is the continuing slice of the range it
  // had then, on the board it had then, at the price it was offered. The
  // shipping engine restarts from the preflop base on every street.
  let carried: ExpandedRange | null = null;
  if (PROTO().carry && villains === 1 && spot.board.length >= 4 && spot.heroPriorBets && spot.heroPriorBets.length) {
    const arrival = estimateVillainRange({
      position: spot.villainPosition ?? null,
      seats: spot.seats,
      wasPreflopAggressor: spot.villainWasAggressor,
      calledPreflop: spot.villainCalledPreflop,
      calledThreeBet: spot.villainCalledThreeBet ?? false,
      streetAggression: spot.villainAggression,
      observed: spot.villainObserved ?? null,
      betToPot,
      street,
      ignoreStreetAction: true,
    });
    let cur = expandRange(arrival, [...spot.hero, ...spot.board]);
    const floorW = cur.totalWeight * (Number(PROTO().carryFloor) || 0.05);
    for (const b of spot.heroPriorBets) {
      if (b.boardLen >= spot.board.length) continue;
      const then = spot.board.slice(0, b.boardLen);
      const bar = continueBar(b.betToPot);
      const combos: typeof cur.combos = [];
      const weights: number[] = [];
      let total = 0;
      for (let i = 0; i < cur.combos.length; i++) {
        const [x, y] = cur.combos[i];
        if (continueValue(x, y, then, 5 - then.length) < bar - 1e-9) continue;
        combos.push(cur.combos[i]);
        weights.push(cur.weights[i]);
        total += cur.weights[i];
      }
      // Same fallback idea as \`narrow\` in the range model: a cut that leaves
      // almost nothing is a model failure, not a read.
      if (combos.length < 6 || total < floorW) continue;
      const cumulative = new Float64Array(weights.length);
      let run = 0;
      for (let i = 0; i < weights.length; i++) { run += weights[i]; cumulative[i] = run; }
      cur = { combos, weights, cumulative, totalWeight: run };
    }
    carried = cur.combos.length ? cur : null;
  }
  const bettingExpansion = bettingInput
    ? bettingRange(carried ? { ...bettingInput, expanded: carried } : bettingInput)
    : null;`,
  ],
  [
    'main equity: expansions + multiway others',
    `  const expansions = bettingExpansion
    ? Array.from({ length: villains }, (_, i) => (i === 0 ? bettingExpansion : null))
    : undefined;

  const eqResult = handEquity(spot.hero, spot.board, villains, {
    iterations: spot.simIterations ?? 15000,
    seed: spot.seed,
    // The read belongs to the player it is about, exactly as the betting
    // expansion above belongs to the player who bet. See \`readRanges\`.
    villainRanges: readRanges(villainRange, villains, spot, {
      position: spot.villainPosition ?? null,
      seats: spot.seats,
      wasPreflopAggressor: spot.villainWasAggressor,
      calledPreflop: spot.villainCalledPreflop,
      calledThreeBet: spot.villainCalledThreeBet ?? false,
      streetAggression: spot.villainAggression,
      betToPot,
      street,
    }),
    villainExpansions: expansions,
    timeBudgetMs: 350,
  });`,
    `  const expansions = bettingExpansion
    ? Array.from({ length: villains }, (_, i) => (i === 0 ? bettingExpansion : null))
    : carried
      ? [carried]
      : undefined;

  let mainRanges = readRanges(villainRange, villains, spot, {
    position: spot.villainPosition ?? null,
    seats: spot.seats,
    wasPreflopAggressor: spot.villainWasAggressor,
    calledPreflop: spot.villainCalledPreflop,
    calledThreeBet: spot.villainCalledThreeBet ?? false,
    streetAggression: spot.villainAggression,
    betToPot,
    street,
  });
  // PROTOTYPE — multiway, the players who did NOT bet. \`villainRange\` is
  // narrowed by this street's bet, and \`readRanges\` fills it across every
  // opponent: one player bets pot and the two others are priced as holding
  // TT+/AQs+ as well. The bettor's slot is overridden by \`bettingExpansion\`;
  // this gives everybody else the range they arrived with.
  if (PROTO().mwOthers && villains >= 2 && bettingInput) {
    mainRanges = mainRanges.map((r, i) => (i === 0 ? r : bettingInput.villain));
  }
  const eqResult = handEquity(spot.hero, spot.board, villains, {
    iterations: spot.simIterations ?? 15000,
    seed: spot.seed,
    // The read belongs to the player it is about, exactly as the betting
    // expansion above belongs to the player who bet. See \`readRanges\`.
    villainRanges: mainRanges,
    villainExpansions: expansions,
    timeBudgetMs: 350,
  });`,
  ],
  [
    'equityWhenCalled: caller-count mixture',
    `  const equityWhenCalled = (model: ContinueModel): number => {
    if (!model.continuing) return eq;`,
    `  const equityWhenCalled = (model: ContinueModel): number => {
    if (!model.continuing) return eq;
    // PROTOTYPE — tier2-roadmap R7. The shipping line below prices "called" as
    // called by EVERY opponent at once, each holding the continuing slice. A
    // bet into two players is usually called by one of them. Mix over the
    // number of callers, binomial in the per-player continue fraction and
    // conditioned on at least one.
    if (PROTO().mwCalled && villains >= 2) {
      const c = Math.max(0.02, Math.min(0.98, model.continueFraction));
      let num = 0;
      let den = 0;
      let comb = 1;
      for (let k = 1; k <= villains; k++) {
        comb = (comb * (villains - k + 1)) / k;
        const p = comb * Math.pow(c, k) * Math.pow(1 - c, villains - k);
        if (p < 0.02 && k > 1) continue;
        const r = handEquity(spot.hero, spot.board, k, {
          iterations: Math.max(1500, Math.round((spot.simIterations ?? 15000) / 5)),
          seed: spot.seed,
          villainExpansions: new Array(k).fill(model.continuing),
          timeBudgetMs: 80,
        });
        if (r.samples <= 0) continue;
        num += p * r.equity;
        den += p;
      }
      if (den > 0) return num / den;
    }`,
  ],
  [
    'plan(): split the carried range',
    `    const model = modelResponse({
      villain: villainRange,
      hero: spot.hero,
      board: spot.board,
      betToPot: ratio,
      villains,`,
    `    const model = modelResponse({
      villain: villainRange,
      ...(carried && toCall <= 0 ? { expanded: carried } : {}),
      hero: spot.hero,
      board: spot.board,
      betToPot: ratio,
      villains,`,
  ],
  [
    'implied odds allowance',
    `      const impliedRescue =
        strongDraw && streetsToCome >= 1 && spr >= 2.5 && betToPot <= 1.2 && evC > -Math.min(toCall * 0.35, 2);`,
    `      // PROTOTYPE — implied odds that scale with what is behind. The shipping
      // allowance is a flat two blinds. Here: chance of hitting on the next
      // card x a further bet of \`implied\` x the pot that can still be won.
      const ioFrac = Number(PROTO().implied) || 0;
      const ioAllowance =
        ioFrac > 0
          ? Math.max(
              Math.min(toCall * 0.35, 2),
              Math.min(1, (strength.outs * 2) / 100) * ioFrac * Math.max(0, Math.min(eff - toCall, pot + toCall)),
            )
          : Math.min(toCall * 0.35, 2);
      const impliedRescue = strongDraw && streetsToCome >= 1 && spr >= 2.5 && betToPot <= 1.2 && evC > -ioAllowance;`,
  ],
]);

// imports the patch needs
patch('poker/decision.ts', [
  [
    'imports',
    `import { analyseStrength, type HandStrength } from './strength';`,
    `import { analyseStrength, type HandStrength } from './strength';
import { expandRange, type ExpandedRange } from './ranges';
import { continueBar, continueValue } from './response';`,
  ],
]);

// ── response.ts ──────────────────────────────────────────────────────────────
patch('poker/response.ts', [
  [
    'ResponseInput.expanded',
    `export interface ResponseInput {
  villain: Range;`,
    `export interface ResponseInput {
  /** PROTOTYPE: a pre-narrowed, board-blocked range to split instead of \`villain\`. */
  expanded?: ExpandedRange | null;
  villain: Range;`,
  ],
  [
    'BettingRangeInput.expanded',
    `export interface BettingRangeInput {
  villain: Range;`,
    `export interface BettingRangeInput {
  /** PROTOTYPE: a pre-narrowed, board-blocked range to rank instead of \`villain\`. */
  expanded?: ExpandedRange | null;
  villain: Range;`,
  ],
  [
    'bettingRange uses expanded',
    `  const dead: Card[] = [...hero, ...board];
  let expanded = expandRange(villain, dead);
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) {
    expanded = expandRange(anyTwoCards(), dead);
  }
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) return null;`,
    `  const dead: Card[] = [...hero, ...board];
  let expanded = input.expanded && input.expanded.combos.length ? input.expanded : expandRange(villain, dead);
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) {
    expanded = expandRange(anyTwoCards(), dead);
  }
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) return null;`,
  ],
  [
    'modelResponse uses expanded',
    `  let expanded = expandRange(villain, dead);
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) {
    expanded = expandRange(anyTwoCards(), dead);
  }
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) {
    return { foldEquityOne: 0, foldEquity: 0, continueFraction: 1, continuing: null, samples: 0 };
  }`,
    `  let expanded = input.expanded && input.expanded.combos.length ? input.expanded : expandRange(villain, dead);
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) {
    expanded = expandRange(anyTwoCards(), dead);
  }
  if (expanded.combos.length === 0 || expanded.totalWeight <= 0) {
    return { foldEquityOne: 0, foldEquity: 0, continueFraction: 1, continuing: null, samples: 0 };
  }`,
  ],
]);

// ── sim/hero.ts: feed the carry what the app's hand history would ───────────
patch('sim/hero.ts', [
  [
    'heroPriorBets',
    `    readConfidence: 1,
    simIterations: cfg.simIterations ?? 3000,`,
    `    heroPriorBets: (() => {
      if (street === 'preflop' || street === 'flop') return undefined;
      const out: Array<{ boardLen: number; betToPot: number }> = [];
      for (const st of ['flop', 'turn'] as const) {
        if (st === street) break;
        let last: (typeof heroLog)[number] | null = null;
        for (const l of heroLog) if (l.street === st && (l.kind === 'BET' || l.kind === 'RAISE')) last = l;
        if (!last) continue;
        // A bet is its size over the pot it went into; a raise is the increment
        // villain was asked for over the pot once hero has matched the bet.
        const inc = Math.max(0, last.amount - last.toCall);
        const base = Math.max(0.01, last.pot + last.toCall);
        out.push({ boardLen: st === 'flop' ? 3 : 4, betToPot: inc / base });
      }
      return out.length ? out : undefined;
    })(),
    readConfidence: 1,
    simIterations: cfg.simIterations ?? 3000,`,
  ],
]);

// ── second round of switches (proto2) ────────────────────────────────────────
patch('poker/decision.ts', [
  [
    'open size',
    `      const base = limpers > 0 ? tuningOf(spot).isoBase : 2.5;`,
    `      // PROTOTYPE — the open size, which is a constant in the shipping engine.
      const base = limpers > 0 ? tuningOf(spot).isoBase : Number(PROTO().openSize) || 2.5;`,
  ],
  [
    'BB veto floor',
    `    toCall > 2.5 &&
    toCall <= 4.5 &&
    !PROTO().noBBVeto &&`,
    `    toCall > (Number(PROTO().bbVetoFloor) || 2.5) &&
    toCall <= 4.5 &&
    !PROTO().noBBVeto &&`,
  ],
  [
    'BB price defend switch',
    `    required <= 0.3 &&
    eq.equity * 0.8 >= required + 0.02
  ) {`,
    `    required <= 0.3 &&
    !PROTO().noBBPriceDefend &&
    eq.equity * 0.8 >= required + 0.02
  ) {`,
  ],
  [
    'mwCalled "ev": k callers put k bets in',
    `    return {
      total,
      ev: evBet(
        total,
        potIfFolded,
        model.foldEquity,
        eqCalled,
        rakeFractionOf(spot, potIfFolded + total * 2),
        rakeIfUncontestedOf(spot, potIfFolded, street),
      ),`,
    `    // PROTOTYPE — the full form of R7. The mixture above fixes the equity; the
    // payoff is also wrong multiway, because \`evBet\` wins "pot + one bet" however
    // many players called. With k callers hero wins the pot plus k bets and still
    // risks one. Bets only (a raise's callers owe different amounts).
    let evMulti: number | null = null;
    if (PROTO().mwCalled === 'ev' && villains >= 2 && toCall <= 0 && model.continuing) {
      const c = Math.max(0.02, Math.min(0.98, model.continueFraction));
      let acc = 0;
      let den = 0;
      let comb = 1;
      for (let k = 1; k <= villains; k++) {
        comb = (comb * (villains - k + 1)) / k;
        const p = comb * Math.pow(c, k) * Math.pow(1 - c, villains - k);
        if (p < 0.02 && k > 1) continue;
        const r = handEquity(spot.hero, spot.board, k, {
          iterations: Math.max(1500, Math.round((spot.simIterations ?? 15000) / 5)),
          seed: spot.seed,
          villainExpansions: new Array(k).fill(model.continuing),
          timeBudgetMs: 80,
        });
        if (r.samples <= 0) continue;
        const e = realiseEquity(r.equity, aheadOfCallersFactor(r.equity, calledRealisation));
        const rk = rakeFractionOf(spot, potIfFolded + total * (k + 1));
        acc += p * (e * (potIfFolded + k * total) * (1 - rk) - (1 - e) * total);
        den += p;
      }
      if (den > 0) {
        evMulti =
          model.foldEquity * potIfFolded * (1 - rakeIfUncontestedOf(spot, potIfFolded, street)) +
          (1 - model.foldEquity) * (acc / den);
      }
    }
    return {
      total,
      ev: evMulti ?? evBet(
        total,
        potIfFolded,
        model.foldEquity,
        eqCalled,
        rakeFractionOf(spot, potIfFolded + total * 2),
        rakeIfUncontestedOf(spot, potIfFolded, street),
      ),`,
  ],
  [
    'carry: equity only',
    `      ...(carried && toCall <= 0 ? { expanded: carried } : {}),`,
    `      // \`carry: "eq"\` keeps the shipping fold-equity split and only prices
      // hero's own equity (and what is faced) against the carried range.
      ...(carried && toCall <= 0 && PROTO().carry !== 'eq' ? { expanded: carried } : {}),`,
  ],
]);
console.log('done');
