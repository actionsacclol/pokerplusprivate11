// Running hands: the hero against a sampled table, hand after hand, and the
// two things built on top of that — duplicate deals and the bankroll bootstrap.
//
// Duplicate deals are the point of the whole exercise. Card luck is most of
// the variance in a poker result, and the only way to compare two strategies
// in fewer than tens of thousands of hands is to hand them the same cards. So
// for every deal, strategy A plays it, the table is reset, and strategy B
// plays the identical deal against identical opponents whose coin flips come
// from the same seed. The difference between the two results is what the
// strategies did, not what the deck did.

import { fullDeck } from '../poker/cards';
import type { Street } from '../poker/decision';
import { makeHeroActor, type HeroConfig, type HeroDecisionLog } from './hero';
import { poolSize, samplePopulation, sampleSeats, sampleStackBB, type PoolFilter, type VillainProfile } from './population';
import { hashSeed, makeRng, shuffle } from './rng';
import { MEASURED_RAKE, type RakeRule } from '../poker/rake';
import { playHand, type Actor, type ActionLog } from './table';
import { DEFAULT_CALIBRATION, makeVillainActor, type VillainCalibration } from './villain';

export interface SimConfig {
  hands: number;
  /** Players dealt in, hero included: a fixed 2–9, or 'pool' to draw each hand from the measured table-size mix. */
  seats: number | 'pool';
  stake: string;
  hero: HeroConfig;
  /** When set, every deal is played twice — once by each — and the paired difference is reported. */
  heroB?: HeroConfig;
  /**
   * The house's cut at the simulated table. Defaults to the measured
   * structure; pass `NO_RAKE` to reproduce the pre-2026-09-13 simulator.
   *
   * This is what the TABLE takes. Whether a hero prices it is that hero's own
   * `rakeAware` (default off, as the app plays).
   */
  rake?: RakeRule;
  /** Hero's stack at the start of every hand (auto top-up), in big blinds. */
  buyInBB: number;
  /** Villain stacks: sampled from the pool's depth distribution, or matched to the hero's buy-in. */
  villainStacks?: 'pool' | 'match';
  /** Hands between one seat being replaced by a fresh sample from the pool. */
  tableChurn?: number;
  /** Seat only villains inside a VPIP window — "what if every table were loose". */
  poolFilter?: PoolFilter;
  seed: number;
  calibration?: VillainCalibration;
  /** Progress callback, every `progressEvery` hands. */
  onProgress?: (done: number, total: number) => void;
  progressEvery?: number;
}

export interface HandSummary {
  hand: number;
  /** Hero's result in big blinds. */
  result: number;
  startStack: number;
  committed: number;
  showdown: boolean;
  streetReached: Street;
  potMax: number;
  villainsDealt: number;
  trail: HeroDecisionLog[];
  /** Villain preflop voluntary actions and raises, for validating the pool. */
  villainVpip: number;
  villainPfr: number;
  /** Hero bets heads-up on flop/turn and whether the villain folded to them. */
  heroBets: Array<{ street: Street; folded: boolean }>;
}

export interface Stat {
  n: number;
  net: number;
  bb100: number;
  ci95: number;
}

export interface SimStats {
  hands: number;
  netBB: number;
  bb100: number;
  sd: number;
  ci95: number;
  vpip: number;
  pfr: number;
  showdownRate: number;
  postflopMix: Record<string, number>;
  postflopDecisions: number;
  classes: Record<string, Stat>;
  stackoffs: Stat & { won: number };
  nonStackoff: Stat;
  giveUp: Stat;
  villainVpip: number;
  villainPfr: number;
  foldToHeroBet: Record<string, { n: number; folded: number }>;
  /** Opponents still in when hero first acts on the flop, averaged over hero's flops. */
  meanVillainsOnFlop: number;
  /** Share of hero's flops that were heads-up. */
  huFlopShare: number;
  decisions: number;
  ms: number;
}

export interface DuplicateStats {
  n: number;
  /** Mean of (B − A) per deal, bb/100. */
  diffBB100: number;
  diffCI95: number;
  aWins: number;
  bWins: number;
  ties: number;
}

export interface SimResult {
  config: SimConfig;
  hands: HandSummary[];
  stats: SimStats;
  handsB?: HandSummary[];
  statsB?: SimStats;
  duplicate?: DuplicateStats;
  poolSize: number;
}

/** The same classification the fleet reports use, so simulated and recorded tables line up. */
export function classify(trail: HeroDecisionLog[]): string {
  if (!trail.length) return 'no acted decision';
  const pf = trail.filter((d) => d.street === 'preflop');
  const post = trail.filter((d) => d.street !== 'preflop');
  const pfVpip = pf.some((d) => !['FOLD', 'CHECK'].includes(d.action));
  const pfAggr = pf.some((d) => ['RAISE', 'ALL-IN'].includes(d.action));
  const last = trail[trail.length - 1];
  if (!post.length) {
    if (!pfVpip) return 'pf: fold only / BB check';
    if (last.action === 'FOLD') return pfAggr ? 'pf: raised then folded' : 'pf: called then folded';
    return pfAggr ? 'pf: raised, took it down' : 'pf: called, no postflop decision';
  }
  const postAggr = post.some((d) => ['RAISE', 'BET', 'ALL-IN'].includes(d.action));
  const who = pfAggr ? 'PFR' : 'caller';
  if (!postAggr) return last.action === 'FOLD' ? `${who}: postflop passive, folded` : `${who}: postflop passive, not folded`;
  return last.action === 'FOLD' ? `${who}: postflop aggressed then folded` : `${who}: postflop aggressed, not folded`;
}

function stat(xs: number[]): Stat {
  const n = xs.length;
  const net = xs.reduce((a, b) => a + b, 0);
  if (n < 2) return { n, net, bb100: n ? net * 100 : 0, ci95: Infinity };
  const mean = net / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  return { n, net, bb100: mean * 100, ci95: (1.96 * sd * 100) / Math.sqrt(n) };
}

export function summarise(hands: HandSummary[], decisions: number, ms: number): SimStats {
  const results = hands.map((h) => h.result);
  const all = stat(results);
  const mean = all.n ? all.net / all.n : 0;
  const sd = all.n > 1 ? Math.sqrt(results.reduce((a, b) => a + (b - mean) ** 2, 0) / (all.n - 1)) : 0;
  const vpip = hands.filter((h) => h.trail.some((d) => d.street === 'preflop' && !['FOLD', 'CHECK'].includes(d.action))).length;
  const pfr = hands.filter((h) => h.trail.some((d) => d.street === 'preflop' && ['RAISE', 'ALL-IN'].includes(d.action))).length;
  const mix: Record<string, number> = {};
  let postN = 0;
  for (const h of hands) for (const d of h.trail) if (d.street !== 'preflop') { postN++; mix[d.action] = (mix[d.action] ?? 0) + 1; }
  const stackoff = (h: HandSummary): boolean => h.startStack > 1 && h.committed / h.startStack >= 0.4 && h.committed >= 10;
  const so = hands.filter(stackoff);
  const classes: Record<string, Stat> = {};
  const byClass = new Map<string, number[]>();
  for (const h of hands) {
    if (stackoff(h)) continue;
    const k = classify(h.trail);
    const a = byClass.get(k) ?? [];
    a.push(h.result);
    byClass.set(k, a);
  }
  for (const [k, xs] of byClass) classes[k] = stat(xs);
  const giveUp = hands.filter((h) => h.trail.some((d) => d.street !== 'preflop') && !h.trail.some((d) => d.street !== 'preflop' && ['BET', 'RAISE', 'CALL', 'ALL-IN'].includes(d.action)));
  const villainsDealt = hands.reduce((a, h) => a + h.villainsDealt, 0);
  const foldToHeroBet: Record<string, { n: number; folded: number }> = {};
  for (const h of hands) for (const b of h.heroBets) {
    const g = (foldToHeroBet[b.street] ??= { n: 0, folded: 0 });
    g.n++;
    if (b.folded) g.folded++;
  }
  const flops = hands.map((h) => h.trail.find((d) => d.street === 'flop')).filter((d): d is HeroDecisionLog => !!d);
  const meanVillainsOnFlop = flops.length ? flops.reduce((a, d) => a + d.villains, 0) / flops.length : 0;
  const huFlopShare = flops.length ? flops.filter((d) => d.villains === 1).length / flops.length : 0;
  return {
    meanVillainsOnFlop,
    huFlopShare,
    hands: all.n,
    netBB: all.net,
    bb100: all.bb100,
    sd,
    ci95: all.ci95,
    vpip: all.n ? vpip / all.n : 0,
    pfr: all.n ? pfr / all.n : 0,
    showdownRate: all.n ? hands.filter((h) => h.showdown).length / all.n : 0,
    postflopMix: mix,
    postflopDecisions: postN,
    classes,
    stackoffs: { ...stat(so.map((h) => h.result)), won: so.filter((h) => h.result > 0).length },
    nonStackoff: stat(hands.filter((h) => !stackoff(h)).map((h) => h.result)),
    giveUp: stat(giveUp.map((h) => h.result)),
    villainVpip: villainsDealt ? hands.reduce((a, h) => a + h.villainVpip, 0) / villainsDealt : 0,
    villainPfr: villainsDealt ? hands.reduce((a, h) => a + h.villainPfr, 0) / villainsDealt : 0,
    foldToHeroBet,
    decisions,
    ms,
  };
}

/** Whether the villain folded to hero's heads-up flop/turn bets, read off the action log. */
function heroBetsFrom(log: ActionLog[], heroSeat: number, trail: HeroDecisionLog[]): Array<{ street: Street; folded: boolean }> {
  const out: Array<{ street: Street; folded: boolean }> = [];
  for (let i = 0; i < log.length; i++) {
    const l = log[i];
    if (l.seat !== heroSeat || l.street === 'preflop' || l.street === 'river' || (l.kind !== 'BET' && l.kind !== 'RAISE')) continue;
    const d = trail.find((t) => t.street === l.street && (t.action === 'BET' || t.action === 'RAISE'));
    if (!d || d.villains !== 1) continue;
    let folded = false;
    for (let j = i + 1; j < log.length; j++) {
      if (log[j].street !== l.street) break;
      if (log[j].seat !== heroSeat) {
        folded = log[j].kind === 'FOLD';
        break;
      }
    }
    out.push({ street: l.street, folded });
  }
  return out;
}

interface DealSetup {
  deck: number[];
  profiles: VillainProfile[];
  stacks: number[];
  villainSeed: number;
}

/**
 * Everything about deal `i` that is not the hero: the deck, who is seated,
 * how deep, and the villains' coin flips. A pure function of (seed, i) and the
 * churning table, so it can be handed to two heroes in turn.
 */
function setupDeal(cfg: SimConfig, i: number, table: VillainProfile[], n: number): DealSetup {
  const deck = shuffle(fullDeck(), makeRng(hashSeed(cfg.seed, i, 1)));
  const stackRng = makeRng(hashSeed(cfg.seed, i, 3));
  const stacks: number[] = [cfg.buyInBB];
  for (let k = 1; k < n; k++) stacks.push(cfg.villainStacks === 'match' ? cfg.buyInBB : Math.round(sampleStackBB(cfg.stake, stackRng) * 2) / 2);
  return { deck, profiles: table.slice(0, n - 1), stacks, villainSeed: hashSeed(cfg.seed, i, 4) };
}

function playOne(cfg: SimConfig, i: number, deal: DealSetup, hero: ReturnType<typeof makeHeroActor>): HandSummary {
  const n = deal.stacks.length;
  const cal = cfg.calibration ?? DEFAULT_CALIBRATION;
  const vrng = makeRng(deal.villainSeed);
  const actors: Actor[] = [hero.actor];
  for (let k = 1; k < n; k++) actors.push(makeVillainActor(deal.profiles[k - 1], vrng, cal));
  hero.begin(i);
  const out = playHand({
    stacks: [...deal.stacks],
    names: ['hero', ...deal.profiles.map((p) => p.name)],
    button: i % n,
    deck: [...deal.deck],
    actors,
    heroSeat: 0,
    rake: cfg.rake,
  });
  let villainVpip = 0;
  let villainPfr = 0;
  const seen = new Set<number>();
  const raised = new Set<number>();
  for (const l of out.log) {
    if (l.street !== 'preflop' || l.seat === 0) continue;
    if ((l.kind === 'CALL' && l.amount > 0) || l.kind === 'RAISE' || l.kind === 'BET') seen.add(l.seat);
    if (l.kind === 'RAISE' || l.kind === 'BET') raised.add(l.seat);
  }
  villainVpip = seen.size;
  villainPfr = raised.size;
  const trail = [...hero.trail];
  return {
    hand: i,
    result: out.results[0],
    startStack: deal.stacks[0],
    committed: out.committed[0],
    // Hero's showdown, not the table's: a hand hero folded out of does not count.
    showdown: out.showdown && !out.folded[0],
    streetReached: out.streetReached,
    potMax: out.potMax,
    villainsDealt: n - 1,
    trail,
    villainVpip,
    villainPfr,
    heroBets: heroBetsFrom(out.log, 0, trail),
  };
}

/**
 * A run that can be advanced a few hands at a time, so a worker can report
 * progress and a UI thread can yield between batches. `simulate` below is the
 * one-shot form.
 */
export class Simulation {
  readonly cfg: SimConfig;
  private readonly fixedSeats: number | null;
  private readonly churn: number;
  /**
   * What hero has seen of each seat so far, keyed by name and accumulated as
   * the session runs — so a read only exists once enough hands have gone by,
   * and a churned-in replacement starts from nothing exactly as it would at a
   * real table. The frequencies are villain's true ones; see `HeroConfig.reads`
   * for why that is optimistic and by how much.
   */
  private readonly reads = new Map<string, { hands: number; vpip: number | null; pfr: number | null; foldToCbet: number | null }>();
  private readonly tableRng: ReturnType<typeof makeRng>;
  private readonly seatRng: ReturnType<typeof makeRng>;
  private table: VillainProfile[];
  private readonly heroA: ReturnType<typeof makeHeroActor>;
  private readonly heroB: ReturnType<typeof makeHeroActor> | null;
  readonly hands: HandSummary[] = [];
  readonly handsB: HandSummary[] = [];
  private decisions = 0;
  private i = 0;
  private readonly started = Date.now();
  private ms = 0;

  constructor(cfg: SimConfig) {
    this.cfg = cfg;
    this.fixedSeats = typeof cfg.seats === 'number' ? Math.max(2, Math.min(9, cfg.seats)) : null;
    this.churn = Math.max(1, cfg.tableChurn ?? 40);
    this.tableRng = makeRng(hashSeed(cfg.seed, 0, 2));
    this.seatRng = makeRng(hashSeed(cfg.seed, 0, 5));
    // Eight villains are kept seated; a hand deals the first n−1 of them.
    this.table = samplePopulation(cfg.stake, 8, this.tableRng, cfg.poolFilter);
    // The default hero is the one the app ships: it prices no rake at a table
    // that charges it, and it has no opponent reads. Until 2026-12-01 the
    // default was the opposite on both counts (rake-aware, perfect reads),
    // which is a different bot — measured at −7.4 ±5.1 bb/100 from the shipped
    // one on paired deals — so every comparison was between two strategies
    // nobody runs.
    //
    // Each is an explicit opt-in per hero, and that is the point rather than a
    // footgun: "does pricing for the rake help at a table that charges it" and
    // "what is a read worth" are real questions, and answering them needs one
    // hero with and one without, both sat at the same table.
    const tableRake = cfg.rake ?? MEASURED_RAKE;
    // Heroes that do use reads share one map: they play the same deals against
    // the same table, so giving them different histories of it would make the
    // duplicate comparison a comparison of two different opponents.
    const seat = (h: HeroConfig) =>
      makeHeroActor(
        {
          ...h,
          rake: h.rake ?? (h.rakeAware ? tableRake : undefined),
          reads: h.reads !== undefined ? h.reads : h.useReads ? this.reads : null,
        },
        // Both heroes get the same engine seeds: equity sampling noise must not
        // be the thing that separates two strategies on a duplicate deal.
        hashSeed(cfg.seed, 11),
      );
    this.heroA = seat(cfg.hero);
    this.heroB = cfg.heroB ? seat(cfg.heroB) : null;
  }

  get done(): number {
    return this.i;
  }

  get total(): number {
    return this.cfg.hands;
  }

  /** Play up to `count` more hands. Returns true when the run is complete. */
  step(count: number): boolean {
    const cfg = this.cfg;
    const end = Math.min(cfg.hands, this.i + Math.max(1, count));
    for (; this.i < end; this.i++) {
      const i = this.i;
      if (i > 0 && i % this.churn === 0) {
        const seat = Math.floor(this.tableRng() * this.table.length);
        // Forget the player who is leaving. Names repeat across the pool, and a
        // replacement inheriting the last occupant's sample would hand hero a
        // solid read on somebody it has never seen.
        this.reads.delete(this.table[seat].name);
        this.table = this.table.map((p, k) => (k === seat ? samplePopulation(cfg.stake, 1, this.tableRng, cfg.poolFilter)[0] : p));
      }
      const n = this.fixedSeats ?? sampleSeats(this.seatRng);
      const deal = setupDeal(cfg, i, this.table, n);
      // One more hand of history on every seat that was dealt in. Counted
      // before the hand is played, so the read in force is the read hero had
      // when the cards came out.
      for (const p of deal.profiles) {
        const prev = this.reads.get(p.name);
        this.reads.set(p.name, {
          hands: (prev?.hands ?? 0) + 1,
          vpip: p.vpip,
          pfr: p.pfr,
          foldToCbet: p.foldToCbet,
        });
      }
      const a = playOne(cfg, i, deal, this.heroA);
      this.decisions += a.trail.length;
      this.hands.push(a);
      if (this.heroB) {
        const b = playOne(cfg, i, deal, this.heroB);
        this.decisions += b.trail.length;
        this.handsB.push(b);
      }
    }
    this.ms = Date.now() - this.started;
    return this.i >= cfg.hands;
  }

  /** Statistics over the hands played so far. */
  result(): SimResult {
    const cfg = this.cfg;
    const hands = this.hands;
    const result: SimResult = { config: cfg, hands, stats: summarise(hands, this.decisions, this.ms), poolSize: poolSize(cfg.stake) };
    if (this.heroB) {
      const handsB = this.handsB;
      result.handsB = handsB;
      result.statsB = summarise(handsB, this.decisions, this.ms);
      const diffs = hands.map((h, i) => handsB[i].result - h.result);
      const s = stat(diffs);
      result.duplicate = {
        n: diffs.length,
        diffBB100: s.bb100,
        diffCI95: s.ci95,
        aWins: diffs.filter((d) => d < -1e-9).length,
        bWins: diffs.filter((d) => d > 1e-9).length,
        ties: diffs.filter((d) => Math.abs(d) <= 1e-9).length,
      };
    }
    return result;
  }
}

export function simulate(cfg: SimConfig): SimResult {
  const run = new Simulation(cfg);
  const every = Math.max(1, cfg.progressEvery ?? 50);
  while (!run.step(every)) cfg.onProgress?.(run.done, run.total);
  cfg.onProgress?.(run.done, run.total);
  return run.result();
}

// ── Bankroll ────────────────────────────────────────────────────────────────

export interface BankrollConfig {
  /** Per-hand results to draw from, in big blinds — a simulate() run's hands. */
  results: number[];
  /** Starting bankroll in big blinds. */
  bankrollBB: number;
  sessions: number;
  handsPerSession: number;
  buyInBB: number;
  /** Stop the session when down this many blinds (0 = never). */
  stopLossBB: number;
  /** Stop the session when up this many blinds (0 = never). */
  stopWinBB: number;
  /** Number of bankroll paths to simulate. */
  paths: number;
  seed: number;
}

export interface BankrollStats {
  paths: number;
  meanFinal: number;
  p5: number;
  p50: number;
  p95: number;
  /** Share of paths that could not afford a buy-in at some point. */
  ruin: number;
  /** Mean of the worst peak-to-trough drop, in big blinds. */
  meanMaxDrawdown: number;
  p95MaxDrawdown: number;
  bb100: number;
  /** Mean hands actually played per session (stops cut sessions short). */
  meanSessionHands: number;
  meanSessionNet: number;
}

/**
 * Bootstrap bankroll paths from a simulated result distribution. Each session
 * draws hands with replacement and honours the stop-loss / stop-win the way
 * the autopilot does; a path is ruined when the bankroll cannot cover the
 * next buy-in.
 */
export function bankroll(cfg: BankrollConfig): BankrollStats {
  const rng = makeRng(hashSeed(cfg.seed, 0xb4));
  const R = cfg.results;
  if (!R.length) throw new Error('no results to bootstrap from');
  const finals: number[] = [];
  const drawdowns: number[] = [];
  let ruined = 0;
  let totalHands = 0;
  let totalNet = 0;
  let totalSessions = 0;
  for (let p = 0; p < cfg.paths; p++) {
    let bank = cfg.bankrollBB;
    let peak = bank;
    let maxDd = 0;
    let dead = false;
    for (let s = 0; s < cfg.sessions; s++) {
      if (bank < cfg.buyInBB) {
        dead = true;
        break;
      }
      let net = 0;
      let played = 0;
      for (let h = 0; h < cfg.handsPerSession; h++) {
        net += R[Math.floor(rng() * R.length)];
        played++;
        if (cfg.stopLossBB > 0 && net <= -cfg.stopLossBB) break;
        if (cfg.stopWinBB > 0 && net >= cfg.stopWinBB) break;
        // Busting the buy-in ends the session too.
        if (net <= -cfg.buyInBB) break;
      }
      net = Math.max(net, -cfg.buyInBB);
      bank += net;
      totalHands += played;
      totalNet += net;
      totalSessions++;
      peak = Math.max(peak, bank);
      maxDd = Math.max(maxDd, peak - bank);
    }
    if (dead) ruined++;
    finals.push(bank);
    drawdowns.push(maxDd);
  }
  finals.sort((a, b) => a - b);
  drawdowns.sort((a, b) => a - b);
  const q = (xs: number[], p: number): number => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  return {
    paths: cfg.paths,
    meanFinal: finals.reduce((a, b) => a + b, 0) / finals.length,
    p5: q(finals, 0.05),
    p50: q(finals, 0.5),
    p95: q(finals, 0.95),
    ruin: ruined / cfg.paths,
    meanMaxDrawdown: drawdowns.reduce((a, b) => a + b, 0) / drawdowns.length,
    p95MaxDrawdown: q(drawdowns, 0.95),
    bb100: totalHands ? (totalNet / totalHands) * 100 : 0,
    meanSessionHands: totalSessions ? totalHands / totalSessions : 0,
    meanSessionNet: totalSessions ? totalNet / totalSessions : 0,
  };
}
