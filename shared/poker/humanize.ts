/**
 * Making the loop's timing and sizing look like a person's.
 *
 * The autopilot's tell is not that it plays well — plenty of people do. It is
 * that it plays *identically*: the same 700ms between the turn arriving and the
 * button going down, whether the spot is a trash-hand fold or a river shove for
 * stacks; the same 2.5BB open every single time; a poll that ticks like a
 * metronome. Any one of those is a fingerprint, and together they are a
 * signature.
 *
 * So this file models the two things a human's timing actually tracks:
 *
 *  - **How hard the decision is.** Folding 72o is instant. A river call for a
 *    third of a stack, at 51% against a range that has you beaten half the
 *    time, is not. Think time here scales with how close the spot is to
 *    indifferent, how big the pot is relative to the stack, and which street it
 *    is on — not with a constant.
 *
 *  - **How long they have been sitting there.** Sessions slow down. The ramp is
 *    gentle and bounded, but it is there.
 *
 * On top of that sits noise of the right *shape*. Human latency is not normally
 * distributed — it is right-skewed, a floor you cannot beat with a long tail of
 * distraction — so the noise is log-normal, plus two explicit outliers: the
 * snap (pre-decided before the action arrived) and the tank (genuinely stuck).
 *
 * Everything is driven by an injectable seeded generator rather than
 * `Math.random`, for the ordinary reason that a timing model you cannot replay
 * is a timing model you cannot test.
 *
 * Nothing here decides *what* to do. It only decides how long to sit there
 * first and, within a bounded margin, how round the number is. The strategy is
 * still whatever `decide()` returned.
 */

import type { ActionKind, Street } from './decision';

// ── Random source ─────────────────────────────────────────────────────────

/** A `Math.random`-shaped source: uniform in [0, 1). */
export type Rng = () => number;

/**
 * mulberry32 — small, fast, and good enough that timing drawn from it does not
 * itself become a pattern. Seeded so a session can be replayed exactly.
 */
export function makeRng(seed: number): Rng {
  let a = (seed >>> 0) || 0x9e3779b9;
  return function next(): number {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal, Box–Muller. The building block for the log-normal noise. */
export function gauss(rng: Rng): number {
  let u = 0;
  while (u === 0) u = rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function uniform(rng: Rng, lo: number, hi: number): number {
  return hi <= lo ? lo : lo + rng() * (hi - lo);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? clamp(v, 0, 1) : 0;
}

/** `value` ± `pct`, clamped. Used for the poll interval and bet sizes alike. */
export function jitterAround(value: number, pct: number, rng: Rng, lo: number, hi: number): number {
  if (!(pct > 0)) return clamp(value, lo, hi);
  const factor = 1 + (rng() * 2 - 1) * pct;
  return clamp(value * factor, lo, hi);
}

// ── Settings ──────────────────────────────────────────────────────────────

export interface HumanizeSettings {
  /** Master switch. Off means the old fixed-delay behaviour, exactly. */
  enabled: boolean;
  /**
   * 0 draws a fresh stream every session. Any other value replays the same one,
   * which is the only way to reproduce a run that went wrong.
   */
  seed: number;

  // Think time ------------------------------------------------------------
  /** The centre of the distribution, before any of the multipliers. */
  baseThinkMs: number;
  /** Nobody acts faster than this, not even on a snap. */
  minThinkMs: number;
  /** Nobody sits longer than this, not even in a tank. */
  maxThinkMs: number;
  /** Width of the log-normal spread. 0 removes the noise entirely. */
  thinkSpread: number;
  /** How much a close, low-confidence spot lengthens the think. */
  marginalityWeight: number;
  /** How much a big pot relative to the stack lengthens it. */
  potWeight: number;
  /** Chance of an instant, obviously pre-decided action. */
  snapChance: number;
  /** Chance of a genuine tank, and the range it adds on top. */
  tankChance: number;
  tankMinMs: number;
  tankMaxMs: number;
  /** Think times drift this much slower by the end of the horizon. */
  fatiguePct: number;
  /** Minutes of play the fatigue ramp is measured against. */
  fatigueHorizonMin: number;

  // Polling ---------------------------------------------------------------
  /** ± this fraction on every poll interval, so the scan is not a metronome. */
  pollJitterPct: number;

  // Sizing ----------------------------------------------------------------
  /** ± this fraction on a typed bet size. Bounded, and never past the stack. */
  sizeJitterPct: number;
  /**
   * Chance of skipping the preset button and typing a nearby number instead.
   * Off by default: it only works where the client offers an amount box, and
   * the loop halts rather than improvising if it does not.
   */
  presetDodgeChance: number;

  // Breaks ----------------------------------------------------------------
  /** Take a break roughly every this many hands. 0 disables breaks. */
  breakEveryHands: number;
  /** ± this many hands on that count, so breaks are not on a schedule. */
  breakHandsJitter: number;
  breakMinMs: number;
  breakMaxMs: number;

  // Input realism ---------------------------------------------------------
  /** Move-and-press around the click, at a random point inside the button. */
  mouseEvents: boolean;
  /** How long the button stays held down. */
  pressMinMs: number;
  pressMaxMs: number;
  /** Gap between picking a size and confirming it. */
  stepGapMinMs: number;
  stepGapMaxMs: number;
  /** Per-character delay when typing an amount. 0 pastes it in one go. */
  typeKeyMinMs: number;
  typeKeyMaxMs: number;
  /**
   * Chance of resting the cursor on a button it is not going to press before
   * pressing the one it is. Costs nothing — a hover is not an activation — and
   * a player who never once considers the other option is not a player.
   */
  feintChance: number;

  // Between hands ---------------------------------------------------------
  /**
   * Chance, on a pass where it is not our turn, of drifting the cursor across
   * the page. Without this the table sees no pointer at all until the exact
   * instant a button is clicked, which no human session looks like.
   */
  idleChance: number;
  /** How many move events one drift is made of. */
  idleMoves: number;
  /**
   * Chance of simply not acting on a fold and letting the clock take it.
   *
   * Free by construction — the hand was being folded anyway — but only where
   * there is a bet to fold to, since a timeout with nothing to call checks
   * rather than folds and would throw away a free card. Off by default all the
   * same: some clients sit you out after enough timeouts, and being removed
   * from the table ends the session.
   */
  foldTimeoutChance: number;

  // Session shape ---------------------------------------------------------
  /**
   * Trims the hand and time limits by up to this fraction at the start of each
   * session. Only ever downwards, so a shaped limit can never overrun the one
   * that was actually asked for — but it stops every session ending on the
   * same round number, which across sessions is a louder signature than
   * anything inside one.
   */
  sessionShapePct: number;
  /** Hands over which the first-of-the-session slowness wears off. */
  warmupHands: number;
  /** How much slower the very first hand is. */
  warmupPct: number;
  /** A pot lost that costs at least this much rattles the next few hands. */
  tiltThresholdBB: number;
  /** How many hands it takes to settle down again. */
  tiltHands: number;
  /** How the tempo shifts while rattled. Negative speeds up, positive slows. */
  tiltPct: number;
}

export const DEFAULT_HUMANIZE: HumanizeSettings = {
  enabled: true,
  seed: 0,

  baseThinkMs: 1400,
  minThinkMs: 350,
  maxThinkMs: 12_000,
  thinkSpread: 0.4,
  marginalityWeight: 1.1,
  potWeight: 0.5,
  snapChance: 0.12,
  tankChance: 0.04,
  tankMinMs: 2500,
  tankMaxMs: 9000,
  fatiguePct: 0.3,
  fatigueHorizonMin: 90,

  pollJitterPct: 0.35,

  sizeJitterPct: 0.06,
  presetDodgeChance: 0,

  breakEveryHands: 0,
  breakHandsJitter: 10,
  breakMinMs: 20_000,
  breakMaxMs: 90_000,

  mouseEvents: true,
  pressMinMs: 45,
  pressMaxMs: 130,
  stepGapMinMs: 180,
  stepGapMaxMs: 650,
  typeKeyMinMs: 55,
  typeKeyMaxMs: 190,
  feintChance: 0.18,

  idleChance: 0.12,
  idleMoves: 6,
  foldTimeoutChance: 0,

  sessionShapePct: 0.12,
  warmupHands: 8,
  warmupPct: 0.35,
  tiltThresholdBB: 25,
  tiltHands: 6,
  tiltPct: 0.25,
};

export type HumanizePresetName = 'off' | 'subtle' | 'human' | 'distracted';

/**
 * Four points on the same dial, because twenty numbers is not a setting anyone
 * tunes — it is a setting they leave alone. Pick a preset, then adjust.
 */
export const HUMANIZE_PRESETS: Record<HumanizePresetName, HumanizeSettings> = {
  off: { ...DEFAULT_HUMANIZE, enabled: false },
  subtle: {
    ...DEFAULT_HUMANIZE,
    baseThinkMs: 900,
    thinkSpread: 0.25,
    marginalityWeight: 0.6,
    potWeight: 0.3,
    snapChance: 0.08,
    tankChance: 0.02,
    tankMaxMs: 5000,
    fatiguePct: 0.12,
    pollJitterPct: 0.2,
    sizeJitterPct: 0.03,
    breakEveryHands: 0,
    stepGapMaxMs: 400,
    feintChance: 0.08,
    idleChance: 0.05,
    idleMoves: 4,
    sessionShapePct: 0.05,
    warmupHands: 4,
    warmupPct: 0.15,
    tiltPct: 0.1,
  },
  human: { ...DEFAULT_HUMANIZE },
  distracted: {
    ...DEFAULT_HUMANIZE,
    baseThinkMs: 2200,
    thinkSpread: 0.55,
    marginalityWeight: 1.4,
    potWeight: 0.7,
    snapChance: 0.16,
    tankChance: 0.09,
    tankMinMs: 4000,
    tankMaxMs: 15_000,
    maxThinkMs: 20_000,
    fatiguePct: 0.5,
    fatigueHorizonMin: 60,
    pollJitterPct: 0.45,
    sizeJitterPct: 0.09,
    breakEveryHands: 40,
    breakHandsJitter: 15,
    breakMinMs: 30_000,
    breakMaxMs: 150_000,
    stepGapMaxMs: 1100,
    feintChance: 0.3,
    idleChance: 0.25,
    idleMoves: 9,
    foldTimeoutChance: 0.05,
    sessionShapePct: 0.2,
    warmupHands: 12,
    warmupPct: 0.5,
    tiltThresholdBB: 18,
    tiltHands: 10,
    tiltPct: 0.45,
  },
};

// ── Think time ────────────────────────────────────────────────────────────

/**
 * How much longer each action takes to commit to.
 *
 * Ordered the way a session actually feels: releasing a hand is the cheapest
 * decision at the table and the fastest, and putting the stack in is the most
 * expensive and the slowest.
 */
export const ACTION_THINK_FACTOR: Record<ActionKind, number> = {
  FOLD: 0.55,
  CHECK: 0.7,
  CALL: 1,
  BET: 1.25,
  RAISE: 1.45,
  'ALL-IN': 1.75,
};

/** Later streets are slower: the pot is bigger and there is less left to learn. */
export const STREET_THINK_FACTOR: Record<Street, number> = {
  preflop: 0.75,
  flop: 1,
  turn: 1.15,
  river: 1.35,
};

/** A snap is far likelier on a release than on a raise. */
function snapBias(action: ActionKind): number {
  if (action === 'FOLD' || action === 'CHECK') return 1.7;
  if (action === 'CALL') return 0.9;
  return 0.35;
}

export interface ThinkInput {
  action: ActionKind;
  street: Street;
  /** The engine's own confidence, 0–1. */
  confidence: number;
  /** Hero equity and the equity the price demands, 0–1. */
  equity: number;
  requiredEquity: number;
  potBB: number;
  effectiveStackBB: number;
  /** Minutes into the session, for the fatigue ramp. */
  elapsedMin: number;
  /** Hands into the session, for the warm-up ramp. */
  handsPlayed: number;
  /** Hands left of the wobble after a big pot went the wrong way. */
  tiltHandsLeft: number;
}

export interface ThinkResult {
  ms: number;
  kind: 'snap' | 'normal' | 'tank';
  /** 0–1, how close to indifferent the spot was. Surfaced for the run log. */
  marginality: number;
}

/**
 * How close this spot is to a coin-flip decision, 0–1.
 *
 * Two signals, because either alone misreads a spot. Confidence is the engine's
 * own view and covers cases where the read or the range is shaky; the gap
 * between equity and the price covers the ones where the engine is perfectly
 * confident that the spot is *almost exactly* break-even, which is precisely
 * where a person stares at the screen.
 */
export function marginalityOf(input: Pick<ThinkInput, 'confidence' | 'equity' | 'requiredEquity'>): number {
  const conf = clamp01(input.confidence);
  const gap = Math.abs(clamp01(input.equity) - clamp01(input.requiredEquity));
  // Within 15 equity points of indifferent counts as fully marginal; past that
  // it falls off linearly and stops mattering.
  const closeness = clamp01(1 - gap / 0.15);
  return clamp01(0.6 * closeness + 0.4 * (1 - conf));
}

/**
 * How much of the stack is on the line, 0–1. A 4bb pot 100bb deep is a shrug; a
 * pot that is most of the stack is the hand.
 */
export function potPressureOf(potBB: number, effectiveStackBB: number): number {
  if (!(potBB > 0)) return 0;
  if (!(effectiveStackBB > 0)) return 1;
  return clamp01(potBB / effectiveStackBB);
}

/** The whole model, in one call. Deterministic given the same `rng` stream. */
export function thinkTime(input: ThinkInput, h: HumanizeSettings, rng: Rng): ThinkResult {
  const marginality = marginalityOf(input);

  if (!h.enabled) {
    return { ms: Math.max(0, h.baseThinkMs), kind: 'normal', marginality };
  }

  const lo = Math.max(0, h.minThinkMs);
  const hi = Math.max(lo, h.maxThinkMs);

  // A snap short-circuits everything: the decision was made before the action
  // arrived, so none of the difficulty terms apply.
  if (rng() < clamp01(h.snapChance) * snapBias(input.action)) {
    return { ms: Math.round(clamp(uniform(rng, lo, lo + 260), lo, hi)), kind: 'snap', marginality };
  }

  const action = ACTION_THINK_FACTOR[input.action] ?? 1;
  const street = STREET_THINK_FACTOR[input.street] ?? 1;
  const difficulty = 1 + Math.max(0, h.marginalityWeight) * marginality;
  const pressure = 1 + Math.max(0, h.potWeight) * potPressureOf(input.potBB, input.effectiveStackBB);

  const horizon = Math.max(1, h.fatigueHorizonMin);
  const fatigue = 1 + Math.max(0, h.fatiguePct) * clamp01(Math.max(0, input.elapsedMin) / horizon);

  // The mirror image of fatigue at the other end of the session: the first
  // hands after sitting down are slower, because nothing about the table is
  // familiar yet. Decays to nothing over `warmupHands`.
  const warmup =
    h.warmupHands > 0 && input.handsPlayed < h.warmupHands
      ? 1 + Math.max(0, h.warmupPct) * (1 - Math.max(0, input.handsPlayed) / h.warmupHands)
      : 1;

  // And a wobble after a pot that hurt. Signed, because losing a big one sends
  // some people into the tank and others into a hurry.
  const tilt = input.tiltHandsLeft > 0 ? Math.max(0.1, 1 + h.tiltPct) : 1;

  let ms = Math.max(0, h.baseThinkMs) * action * street * difficulty * pressure * fatigue * warmup * tilt;

  // Log-normal, not normal: there is a floor on reaction time and no ceiling on
  // being distracted, so the tail has to be on one side only.
  if (h.thinkSpread > 0) ms *= Math.exp(h.thinkSpread * gauss(rng) - (h.thinkSpread * h.thinkSpread) / 2);

  if (rng() < clamp01(h.tankChance)) {
    const extra = uniform(rng, Math.max(0, h.tankMinMs), Math.max(h.tankMinMs, h.tankMaxMs));
    return { ms: Math.round(clamp(ms + extra, lo, hi)), kind: 'tank', marginality };
  }

  return { ms: Math.round(clamp(ms, lo, hi)), kind: 'normal', marginality };
}

// ── Polling ───────────────────────────────────────────────────────────────

/** The next gap between reads. Bounded by the same floor `start()` enforces. */
export function pollDelay(baseMs: number, h: HumanizeSettings, rng: Rng): number {
  const base = Math.max(400, baseMs);
  if (!h.enabled) return base;
  return Math.round(jitterAround(base, clamp01(h.pollJitterPct), rng, 400, 30_000));
}

// ── Sizing ────────────────────────────────────────────────────────────────

export interface SizeBounds {
  /** Below this the client rejects the raise, so the jitter must not go under. */
  minBB: number;
  /** Above this it is a different action — usually a stack-off nobody allowed. */
  maxBB: number;
}

/**
 * Nudge a bet size off the round number.
 *
 * Only ever applied to a size that is being *typed*. A preset button is a fixed
 * label — there is no such thing as a jittered "75%" — so the way to vary those
 * is `presetDodgeChance`, which drops to the amount box entirely.
 *
 * The bounds matter more than the jitter. Sizing below the minimum raise gets
 * the action rejected, and sizing up into the stack turns a bet into the
 * all-in that `allowAllIn` exists to prevent. Both are clamped, so the worst
 * case is that the jitter does nothing.
 */
export function jitterSizeBB(sizeBB: number, h: HumanizeSettings, rng: Rng, bounds: SizeBounds): number {
  if (!h.enabled || !(h.sizeJitterPct > 0) || !(sizeBB > 0)) return sizeBB;
  const pct = clamp01(h.sizeJitterPct);

  // Start from the jitter's own band, then narrow it by whatever the table
  // makes illegal. Narrowing only ever removes room — a bound that sits on the
  // wrong side of the solver's number pins that end of the band to the number
  // itself, so a stray bound can stop the jitter but never move the bet.
  let lo = sizeBB * (1 - pct);
  let hi = sizeBB * (1 + pct);
  if (bounds.minBB > 0) lo = Math.max(lo, Math.min(bounds.minBB, sizeBB));
  if (bounds.maxBB > 0) hi = Math.min(hi, Math.max(bounds.maxBB, sizeBB));

  return Number(clamp(sizeBB * (1 + (rng() * 2 - 1) * pct), Math.max(0.01, lo), hi).toFixed(2));
}

/**
 * Whether to type a number instead of clicking the offered preset.
 *
 * Never for an all-in: preflop that is the Max button, and reproducing it by
 * hand is exactly the guesswork the loop refuses to do.
 */
export function shouldDodgePreset(action: ActionKind, h: HumanizeSettings, rng: Rng): boolean {
  if (!h.enabled || !(h.presetDodgeChance > 0)) return false;
  if (action === 'ALL-IN' || action === 'FOLD' || action === 'CHECK' || action === 'CALL') return false;
  return rng() < clamp01(h.presetDodgeChance);
}

// ── Breaks ────────────────────────────────────────────────────────────────

/** How many hands until the next break. `Infinity` when breaks are off. */
export function nextBreakAfter(h: HumanizeSettings, rng: Rng): number {
  if (!h.enabled || !(h.breakEveryHands > 0)) return Infinity;
  const jitter = Math.max(0, h.breakHandsJitter);
  return Math.max(1, Math.round(h.breakEveryHands + uniform(rng, -jitter, jitter)));
}

/** How long that break lasts. */
export function breakDurationMs(h: HumanizeSettings, rng: Rng): number {
  const lo = Math.max(0, h.breakMinMs);
  const hi = Math.max(lo, h.breakMaxMs);
  return Math.round(uniform(rng, lo, hi));
}

// ── Session shape ─────────────────────────────────────────────────────────

/**
 * Trim a session limit by a random amount, once, at the start.
 *
 * Downwards only, and that direction is the entire point. A limit of 200 hands
 * that sometimes becomes 214 is a limit the operator did not agree to; one that
 * becomes 187 is the same session, ended a little early. The bias is worth it:
 * the alternative is every session in the log stopping on the same round
 * number, which is a stronger signature across sessions than anything inside
 * one of them.
 *
 * A disabled limit (0) stays disabled — shaping "no limit" would invent one.
 */
export function shapeLimit(value: number, h: HumanizeSettings, rng: Rng): number {
  if (!h.enabled || !(value > 0) || !(h.sessionShapePct > 0)) return value;
  return Math.max(1, Math.round(value * (1 - rng() * clamp01(h.sessionShapePct))));
}

// ── Mixing ────────────────────────────────────────────────────────────────

/**
 * Playing the same spot the same way every time.
 *
 * This is the one part of the loop that timing cannot disguise. Everything
 * above changes how the action *arrives*; none of it changes the fact that the
 * strategy is a pure function — identical cards, identical board, identical
 * pot, identical answer, for as long as the account exists. That is a thing an
 * observer can compute, and it is also, separately, bad poker: the engine's own
 * reasoning already says "a 62% frequency hand — mix in a call sometimes" and
 * then does no such thing.
 *
 * So this is the only setting in this file that changes what gets played, and
 * it is fenced accordingly. It picks exclusively from the alternatives the
 * engine itself offered — never an invented line — it is bounded by what the
 * concession costs, and by default it will not fold a hand the solver wanted to
 * play or put in money the solver did not choose to.
 */
export interface MixSettings {
  enabled: boolean;
  /** Ceiling on how often an eligible spot takes the alternative. */
  maxFrequency: number;
  /** Postflop: the largest EV concession, in big blinds, a mix may cost. */
  maxCostBB: number;
  /** Above this pot, the best line is always taken. Big pots are not the place. */
  maxPotBB: number;
  /** Let a mix fold a hand the solver wanted to continue with. */
  allowFold: boolean;
  /** Let a mix put in more money than the solver chose. */
  allowAggression: boolean;
}

export const DEFAULT_MIX: MixSettings = {
  enabled: true,
  maxFrequency: 0.3,
  maxCostBB: 0.4,
  maxPotBB: 40,
  // Both off: folding a hand the solver wanted to play, and raising when it did
  // not, are the two mixes that can actually cost a stack rather than a sliver
  // of EV. What is left — flatting instead of 3-betting, checking instead of
  // betting — is exactly the set the engine annotates as mixes itself.
  allowFold: false,
  allowAggression: false,
};

/** How much money each action commits, for comparing two lines. */
export const AGGRESSION_RANK: Record<ActionKind, number> = {
  FOLD: 0,
  CHECK: 1,
  CALL: 2,
  BET: 3,
  RAISE: 4,
  'ALL-IN': 5,
};

export interface MixCandidate {
  action: ActionKind;
  sizeBB: number;
  ev: number;
  note?: string;
}

export interface MixInput {
  action: ActionKind;
  sizeBB: number;
  ev: number;
  street: Street;
  potBB: number;
  /** The preflop chart frequency for the chosen line. 1 postflop. */
  chartWeight: number;
  alternatives: MixCandidate[];
}

export interface MixResult {
  action: ActionKind;
  sizeBB: number;
  /** True when the alternative was taken. */
  mixed: boolean;
  /** What happened, for the log. Populated whether it mixed or not. */
  note: string;
}

/**
 * How often this spot should take the alternative, before the user's ceiling.
 *
 * The two streets know different things, so they answer differently:
 *
 *  - **Preflop** the chart weight *is* a frequency. A hand carrying 0.62 of the
 *    raising range is one the chart raises 62% of the time, so the alternative
 *    is due the other 38%. That number is already correct; it does not need a
 *    knob to invent it.
 *
 *  - **Postflop** there is no chart, only EV. A free alternative mixes at the
 *    full rate and one that costs the whole allowance mixes never, tapering
 *    linearly in between — so the cheapest deviations are the common ones.
 */
export function mixFrequency(input: MixInput, alt: MixCandidate, m: MixSettings): number {
  if (input.street === 'preflop') return clamp01(1 - clamp01(input.chartWeight));
  if (!(m.maxCostBB > 0)) return 0;
  const cost = Math.max(0, input.ev - alt.ev);
  return clamp01(1 - cost / m.maxCostBB);
}

export function pickMixed(input: MixInput, m: MixSettings, rng: Rng): MixResult {
  const keep = (note: string): MixResult => ({ action: input.action, sizeBB: input.sizeBB, mixed: false, note });

  if (!m.enabled) return keep('mixing off');
  if (m.maxPotBB > 0 && input.potBB > m.maxPotBB) return keep(`pot ${input.potBB.toFixed(1)}bb is past the mixing limit`);
  if (!input.alternatives.length) return keep('no alternative offered');

  const rank = AGGRESSION_RANK[input.action] ?? 0;
  const eligible = input.alternatives.filter((a) => {
    if (a.action === input.action) return false;
    if (!m.allowFold && a.action === 'FOLD' && input.action !== 'FOLD') return false;
    if (!m.allowAggression && (AGGRESSION_RANK[a.action] ?? 0) > rank) return false;
    // Postflop, an alternative that gives up more than the allowance is not a
    // mix, it is a mistake with a frequency attached.
    if (input.street !== 'preflop' && input.ev - a.ev > m.maxCostBB) return false;
    return true;
  });

  if (!eligible.length) return keep('no alternative passed the guards');

  // One draw decides, so the frequency means what it says even with several
  // candidates: they share the budget rather than each getting their own roll.
  const alt = eligible[Math.floor(rng() * eligible.length)];
  const freq = Math.min(clamp01(m.maxFrequency), mixFrequency(input, alt, m));
  if (freq <= 0) return keep('this spot is not close enough to mix');

  if (rng() >= freq) return keep(`stayed with the best line (${(freq * 100).toFixed(0)}% mix spot)`);

  return {
    action: alt.action,
    sizeBB: alt.sizeBB,
    mixed: true,
    note: `${(freq * 100).toFixed(0)}% mix into ${alt.action}${alt.note ? ` — ${alt.note}` : ''}`,
  };
}

// ── Input realism ─────────────────────────────────────────────────────────

/**
 * The page-side half of the model: what the click itself looks like.
 *
 * Resolved here and passed into the injected action script, so the page-side
 * code stays free of settings plumbing and there is one place where the numbers
 * are decided.
 */
export interface ActionHumanize {
  mouseEvents: boolean;
  pressMinMs: number;
  pressMaxMs: number;
  stepGapMinMs: number;
  stepGapMaxMs: number;
  typeKeyMinMs: number;
  typeKeyMaxMs: number;
  /** Chance of resting on a button it will not press, first. */
  feintChance: number;
  /** Its own seed, so the page-side stream is replayable too. */
  seed: number;
}

export function actionHumanize(h: HumanizeSettings, rng: Rng): ActionHumanize | null {
  if (!h.enabled) return null;
  return {
    mouseEvents: h.mouseEvents,
    pressMinMs: Math.max(0, h.pressMinMs),
    pressMaxMs: Math.max(h.pressMinMs, h.pressMaxMs),
    stepGapMinMs: Math.max(0, h.stepGapMinMs),
    stepGapMaxMs: Math.max(h.stepGapMinMs, h.stepGapMaxMs),
    typeKeyMinMs: Math.max(0, h.typeKeyMinMs),
    typeKeyMaxMs: Math.max(h.typeKeyMinMs, h.typeKeyMaxMs),
    feintChance: clamp01(h.feintChance),
    // Drawn from the session stream rather than fixed, so two clicks in the
    // same session do not replay the same offsets and press durations.
    seed: Math.floor(rng() * 0xffffffff) >>> 0,
  };
}

/** The page-side idle drift, or null when there is nothing to do this pass. */
export interface IdleProfile {
  moves: number;
  minMs: number;
  maxMs: number;
  seed: number;
}

export function idleProfile(h: HumanizeSettings, rng: Rng): IdleProfile | null {
  if (!h.enabled || !(h.idleChance > 0) || !(h.idleMoves > 0)) return null;
  if (rng() >= clamp01(h.idleChance)) return null;
  return {
    moves: Math.max(1, Math.round(h.idleMoves)),
    minMs: 25,
    maxMs: 140,
    seed: Math.floor(rng() * 0xffffffff) >>> 0,
  };
}

/** Whether to walk away from a fold and let the clock take it. */
export function shouldTimeOutFold(action: ActionKind, toCallBB: number, h: HumanizeSettings, rng: Rng): boolean {
  if (!h.enabled || !(h.foldTimeoutChance > 0)) return false;
  // Only a fold, and only facing a bet. A timeout with nothing to call checks
  // rather than folds, which throws away a free card for no realism at all.
  if (action !== 'FOLD' || !(toCallBB > 0)) return false;
  return rng() < clamp01(h.foldTimeoutChance);
}
