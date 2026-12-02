// Settings persistence — kryptguidelines §5.8/§5.9: userData only, atomic
// writes, and ALWAYS merge loaded JSON over the defaults. Old saves lack newer
// fields, and a settings file that came back missing `overlayEnabled` would
// leave the HUD permanently off with nothing in the UI to explain why.

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import {
  BLUFF_MAX_LEVEL,
  BLUFF_MIN_LEVEL,
  DEFAULT_AUTOPILOT,
  DEFAULT_BLUFF,
  DEFAULT_HUMANIZE,
  DEFAULT_MCP,
  DEFAULT_SETTINGS,
  DEFAULT_MIX,
  DEFAULT_THOUGHT_HUD,
  PROFILE_LIMITS,
  type AppSettings,
  type BluffSettings,
  type McpSettings,
  type StrategyProfile,
  type AutopilotSettings,
  type HudSettings,
  type HumanizeSettings,
  type MixSettings,
} from '@shared/types';
import { DEFAULT_ISO_BASE } from '@shared/poker/decision';
import { applyProfileCharts, validateChartOverrides } from '@shared/poker/charts';
import { activeProfile } from '@shared/poker/profiles';
import { resolveClientContext } from './identity';
import { logger } from './logger';

let cached: AppSettings | null = null;

function file(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function num(v: unknown, fallback: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function str(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/**
 * A HUD window's placement, clamped rather than trusted.
 *
 * The minimums matter more than they look: a window sized 0x0 is invisible and
 * has no edge to grab, so a bad settings file would leave a HUD that cannot be
 * seen *or* recovered without editing JSON. The position deliberately has no
 * bounds — a second monitor legitimately lives at negative coordinates, and
 * clamping to the primary display would drag the HUD back across the desktop
 * every time the app started (§6).
 */
function mergeHud(loaded: Partial<HudSettings> | undefined, d: HudSettings): HudSettings {
  if (!loaded || typeof loaded !== 'object') return { ...d };
  return {
    enabled: bool(loaded.enabled, d.enabled),
    x: Number.isFinite(loaded.x) ? Number(loaded.x) : d.x,
    y: Number.isFinite(loaded.y) ? Number(loaded.y) : d.y,
    width: num(loaded.width, d.width, 260, 2000),
    height: num(loaded.height, d.height, 140, 2000),
    opacity: num(loaded.opacity, d.opacity, 0.3, 1),
    scale: num(loaded.scale, d.scale, 0.7, 2),
    locked: bool(loaded.locked, d.locked),
    contentProtection: bool(loaded.contentProtection, d.contentProtection),
  };
}

/**
 * The humanisation model, clamped the same way as the limits below.
 *
 * Two of these ranges are load-bearing rather than cosmetic. `maxThinkMs` is
 * capped below any client's action clock, because a "human" pause that runs
 * past the timer folds the hand rather than disguising it. And `sizeJitterPct`
 * is capped at 25%: past that the jitter is not noise on a size, it is a
 * different bet than the one the solver chose.
 */
function mergeHumanize(loaded: Partial<HumanizeSettings> | undefined): HumanizeSettings {
  const d = DEFAULT_HUMANIZE;
  if (!loaded || typeof loaded !== 'object') return { ...d };

  const minThinkMs = num(loaded.minThinkMs, d.minThinkMs, 0, 10_000);
  const tankMinMs = num(loaded.tankMinMs, d.tankMinMs, 0, 60_000);
  const pressMinMs = num(loaded.pressMinMs, d.pressMinMs, 0, 2000);
  const stepGapMinMs = num(loaded.stepGapMinMs, d.stepGapMinMs, 0, 10_000);
  const typeKeyMinMs = num(loaded.typeKeyMinMs, d.typeKeyMinMs, 0, 2000);
  const breakMinMs = num(loaded.breakMinMs, d.breakMinMs, 0, 3_600_000);

  return {
    enabled: bool(loaded.enabled, d.enabled),
    seed: num(loaded.seed, d.seed, 0, 0xffffffff),

    baseThinkMs: num(loaded.baseThinkMs, d.baseThinkMs, 0, 30_000),
    minThinkMs,
    // Every max is floored at its own min, so a hand-edited file cannot produce
    // an inverted range that `uniform()` would silently collapse to a constant.
    maxThinkMs: num(loaded.maxThinkMs, d.maxThinkMs, minThinkMs, 25_000),
    thinkSpread: num(loaded.thinkSpread, d.thinkSpread, 0, 1.5),
    marginalityWeight: num(loaded.marginalityWeight, d.marginalityWeight, 0, 5),
    potWeight: num(loaded.potWeight, d.potWeight, 0, 5),
    snapChance: num(loaded.snapChance, d.snapChance, 0, 0.6),
    tankChance: num(loaded.tankChance, d.tankChance, 0, 0.5),
    tankMinMs,
    tankMaxMs: num(loaded.tankMaxMs, d.tankMaxMs, tankMinMs, 60_000),
    fatiguePct: num(loaded.fatiguePct, d.fatiguePct, 0, 3),
    fatigueHorizonMin: num(loaded.fatigueHorizonMin, d.fatigueHorizonMin, 1, 10_000),

    pollJitterPct: num(loaded.pollJitterPct, d.pollJitterPct, 0, 0.9),

    sizeJitterPct: num(loaded.sizeJitterPct, d.sizeJitterPct, 0, 0.25),
    presetDodgeChance: num(loaded.presetDodgeChance, d.presetDodgeChance, 0, 1),

    breakEveryHands: num(loaded.breakEveryHands, d.breakEveryHands, 0, 100_000),
    breakHandsJitter: num(loaded.breakHandsJitter, d.breakHandsJitter, 0, 100_000),
    breakMinMs,
    breakMaxMs: num(loaded.breakMaxMs, d.breakMaxMs, breakMinMs, 3_600_000),

    mouseEvents: bool(loaded.mouseEvents, d.mouseEvents),
    pressMinMs,
    pressMaxMs: num(loaded.pressMaxMs, d.pressMaxMs, pressMinMs, 2000),
    stepGapMinMs,
    stepGapMaxMs: num(loaded.stepGapMaxMs, d.stepGapMaxMs, stepGapMinMs, 10_000),
    typeKeyMinMs,
    typeKeyMaxMs: num(loaded.typeKeyMaxMs, d.typeKeyMaxMs, typeKeyMinMs, 2000),
    feintChance: num(loaded.feintChance, d.feintChance, 0, 1),

    idleChance: num(loaded.idleChance, d.idleChance, 0, 1),
    idleMoves: num(loaded.idleMoves, d.idleMoves, 0, 40),
    foldTimeoutChance: num(loaded.foldTimeoutChance, d.foldTimeoutChance, 0, 0.5),

    sessionShapePct: num(loaded.sessionShapePct, d.sessionShapePct, 0, 0.5),
    warmupHands: num(loaded.warmupHands, d.warmupHands, 0, 500),
    warmupPct: num(loaded.warmupPct, d.warmupPct, 0, 3),
    tiltThresholdBB: num(loaded.tiltThresholdBB, d.tiltThresholdBB, 0, 100_000),
    tiltHands: num(loaded.tiltHands, d.tiltHands, 0, 500),
    // Signed: a big pot lost sends some people into the tank and others into a
    // hurry, so the floor is negative. Bounded above -1 so it cannot invert the
    // multiplier into a negative think time.
    tiltPct: num(loaded.tiltPct, d.tiltPct, -0.9, 3),
  };
}

/**
 * Frequency play, clamped harder than the rest.
 *
 * This is the only block in the file that can change which action gets taken,
 * so the ceilings are the ones that keep a mix a mix. `maxFrequency` past a
 * half would mean the "alternative" is the line being played most of the time,
 * and `maxCostBB` is what stops a deviation from being a mistake with a
 * frequency attached.
 */
function mergeMix(loaded: Partial<MixSettings> | undefined): MixSettings {
  const d = DEFAULT_MIX;
  if (!loaded || typeof loaded !== 'object') return { ...d };
  return {
    enabled: bool(loaded.enabled, d.enabled),
    maxFrequency: num(loaded.maxFrequency, d.maxFrequency, 0, 0.5),
    maxCostBB: num(loaded.maxCostBB, d.maxCostBB, 0, 5),
    maxPotBB: num(loaded.maxPotBB, d.maxPotBB, 0, 100_000),
    allowFold: bool(loaded.allowFold, d.allowFold),
    allowAggression: bool(loaded.allowAggression, d.allowAggression),
  };
}

/**
 * The autopilot limits, clamped rather than trusted.
 *
 * A hand-edited settings file with `stopLossBB: 0` or `minConfidence: 0` would
 * arm an unattended loop with its brakes removed, and nothing in the UI would
 * say so. Ranges here are the ones the loop is willing to run under.
 *
 * The floor on `minConfidence` used to be 0.5 on the reasoning that anything
 * lower was reckless. It was the opposite: confidence could not fall below 0.86
 * under the old formula, so the floor guarded a threshold no decision could
 * reach, and the clamp made the setting look meaningful while doing nothing.
 * Now that confidence tracks the margin between equity held and equity needed,
 * the useful settings are genuinely small — 0.10 rejects the spots inside two
 * points of equity, which is about one decision in twelve — so the floor is
 * lowered to match. Zero is still refused; that is brakes-off.
 */
function mergeAutopilot(loaded: Partial<AutopilotSettings> | undefined): AutopilotSettings {
  const d = DEFAULT_AUTOPILOT;
  if (!loaded || typeof loaded !== 'object') return { ...d };
  return {
    intervalMs: num(loaded.intervalMs, d.intervalMs, 400, 10_000),
    actionDelayMs: num(loaded.actionDelayMs, d.actionDelayMs, 0, 10_000),
    minConfidence: num(loaded.minConfidence, d.minConfidence, 0.01, 1),
    stopLossBB: num(loaded.stopLossBB, d.stopLossBB, 0, 100_000),
    stopWinBB: num(loaded.stopWinBB, d.stopWinBB, 0, 100_000),
    maxHands: num(loaded.maxHands, d.maxHands, 0, 100_000),
    maxMinutes: num(loaded.maxMinutes, d.maxMinutes, 0, 10_000),
    allowAllIn: bool(loaded.allowAllIn, d.allowAllIn),
    dealOption:
      loaded.dealOption === 'decline' ||
      loaded.dealOption === 'leave' ||
      loaded.dealOption === 'accept' ||
      loaded.dealOption === 'mixed'
        ? loaded.dealOption
        : d.dealOption,
    humanize: mergeHumanize(loaded.humanize),
    mix: mergeMix(loaded.mix),
    bluff: mergeBluff(loaded.bluff),
    blockedPlayers: cleanBlockedPlayers(loaded.blockedPlayers),
  };
}

/**
 * The bluff dial, clamped to its own range.
 *
 * An install that predates the dial has no `bluff` key at all, and the default
 * is off — so upgrading never turns aggression on under somebody who did not
 * ask for it. The level is clamped rather than trusted for the usual reason: a
 * hand-edited 500 would ask the engine for relief worth five pots.
 */
function mergeBluff(loaded: Partial<BluffSettings> | undefined): BluffSettings {
  const d = DEFAULT_BLUFF;
  if (!loaded || typeof loaded !== 'object') return { ...d };
  return {
    enabled: bool(loaded.enabled, d.enabled),
    level: Math.round(num(loaded.level, d.level, BLUFF_MIN_LEVEL, BLUFF_MAX_LEVEL)),
  };
}

/**
 * A hand-editable list, so it is cleaned rather than trusted: trimmed, empties
 * dropped, de-duplicated case-insensitively, and capped so a pasted wall of text
 * cannot turn every table read into a thousand string compares.
 */
function cleanBlockedPlayers(loaded: unknown): string[] {
  if (!Array.isArray(loaded)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of loaded) {
    if (typeof raw !== 'string') continue;
    const name = raw.trim().slice(0, 40);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= 200) break;
  }
  return out;
}

/**
 * User-made strategy profiles, clamped to the same bounds the sliders offer.
 *
 * Every number here reaches the decision engine, so a hand-edited settings.json
 * is a way to make the app play a strategy no UI would let you pick — a
 * `preflopGate` of 0 plays every hand dealt. Clamped rather than rejected: a
 * value out of range is almost always someone experimenting, and silently
 * pulling it back to the edge is kinder than discarding the profile.
 *
 * Built-ins are dropped on the way in. They are defined in code, so a copy
 * saved into a user's settings would freeze whatever they were on the day it
 * was written and quietly diverge from every later build.
 */
function mergeProfiles(loaded: unknown): StrategyProfile[] {
  if (!Array.isArray(loaded)) return [];
  const out: StrategyProfile[] = [];
  for (const raw of loaded) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as Partial<StrategyProfile>;
    if (typeof p.id !== 'string' || !p.id || p.builtIn) continue;
    const L = PROFILE_LIMITS;
    // Range overrides: only known slots that parse survive, and a profile with
    // none of those has no `charts` at all rather than an empty object.
    const charts = p.charts ? validateChartOverrides(p.charts).accepted : {};
    out.push({
      ...(Object.keys(charts).length ? { charts } : {}),
      id: p.id,
      name: str(p.name, 'Custom').slice(0, 40),
      openShift: Math.round(num(p.openShift, 0, L.openShift.min, L.openShift.max)),
      valueGate: num(p.valueGate, 0.61, L.valueGate.min, L.valueGate.max),
      betMargin: num(p.betMargin, 0.03, L.betMargin.min, L.betMargin.max),
      villainTightness: num(p.villainTightness, 1, L.villainTightness.min, L.villainTightness.max),
      // `isoBase` was added as a knob and never added here, so a user profile
      // that set it lost the setting on the next load and silently reverted to
      // 2.5. The behavioural knobs go in at the same time so they cannot
      // repeat it.
      isoBase: num(p.isoBase, DEFAULT_ISO_BASE, L.isoBase.min, L.isoBase.max),
      blindDefence: Math.round(num(p.blindDefence, 0, L.blindDefence.min, L.blindDefence.max)),
      raiseSizeSense: num(p.raiseSizeSense, 0, L.raiseSizeSense.min, L.raiseSizeSense.max),
      slowplay: num(p.slowplay, 0, L.slowplay.min, L.slowplay.max),
      trapAwareness: num(p.trapAwareness, 0, L.trapAwareness.min, L.trapAwareness.max),
      exploit: num(p.exploit, 0, L.exploit.min, L.exploit.max),
    });
    if (out.length >= 50) break;
  }
  return out;
}

/** The MCP server's settings, clamped. The token is kept as written; blank means "issue one". */
function mergeMcp(loaded: unknown): McpSettings {
  const d = DEFAULT_MCP;
  const m = (loaded && typeof loaded === 'object' ? loaded : {}) as Partial<McpSettings>;
  return {
    enabled: bool(m.enabled, d.enabled),
    port: Math.round(num(m.port, d.port, 1024, 65535)),
    token: str(m.token, d.token).slice(0, 128),
    allowActions: bool(m.allowActions, d.allowActions),
    allowStrategyEdits: bool(m.allowStrategyEdits, d.allowStrategyEdits),
    allowScreenCapture: bool(m.allowScreenCapture, d.allowScreenCapture),
  };
}

/**
 * Lay the live profile's ranges over the charts. Called on every load and
 * every update, so the engine, the fingerprint and the Strategy page never
 * disagree about which ranges are in force.
 */
function syncProfileCharts(s: AppSettings): void {
  applyProfileCharts(activeProfile(s)?.charts ?? null);
}

function mergeState(loaded: Partial<AppSettings> | null): AppSettings {
  const d = DEFAULT_SETTINGS;
  if (!loaded || typeof loaded !== 'object') return { ...d, mcp: { ...DEFAULT_MCP } };
  return {
    analyseHotkey: str(loaded.analyseHotkey, d.analyseHotkey),
    overlayHotkey: str(loaded.overlayHotkey, d.overlayHotkey),
    autoWatch: bool(loaded.autoWatch, d.autoWatch),
    autoWatchIntervalMs: num(loaded.autoWatchIntervalMs, d.autoWatchIntervalMs, 400, 10_000),
    style: loaded.style === 'conservative' || loaded.style === 'aggressive' ? loaded.style : d.style,
    seats: num(loaded.seats, d.seats, 2, 9),
    heroPosition: str(loaded.heroPosition, d.heroPosition),
    simIterations: num(loaded.simIterations, d.simIterations, 2000, 120_000),

    overlayEnabled: bool(loaded.overlayEnabled, d.overlayEnabled),
    overlayOpacity: num(loaded.overlayOpacity, d.overlayOpacity, 0.3, 1),
    overlayScale: num(loaded.overlayScale, d.overlayScale, 0.7, 2),
    // -1/-1 is the "never placed" sentinel. It cannot be `< 0` because
    // secondary monitors live at negative coordinates on Windows
    // (kryptguidelines §6) — the old Python build stored -1467 as a real X.
    overlayX: Number.isFinite(loaded.overlayX) ? Number(loaded.overlayX) : d.overlayX,
    overlayY: Number.isFinite(loaded.overlayY) ? Number(loaded.overlayY) : d.overlayY,
    overlayContentProtection: bool(loaded.overlayContentProtection, d.overlayContentProtection),
    // Floors rather than ranges: a HUD narrower than this cannot show a bet
    // size, and a settings file that came back with 0x0 would open a window
    // with nothing in it and no way to grab an edge to fix it.
    overlayWidth: num(loaded.overlayWidth, d.overlayWidth, 280, 2000),
    overlayHeight: num(loaded.overlayHeight, d.overlayHeight, 140, 2000),
    overlayLocked: bool(loaded.overlayLocked, d.overlayLocked),

    thoughtHud: mergeHud(loaded.thoughtHud, DEFAULT_THOUGHT_HUD),

    autoOpenCards: bool(loaded.autoOpenCards, d.autoOpenCards),
    diagnosticScreenshots: bool(loaded.diagnosticScreenshots, d.diagnosticScreenshots),
    adviseOnlyOnTurn: bool(loaded.adviseOnlyOnTurn, d.adviseOnlyOnTurn),

    autopilot: mergeAutopilot(loaded.autopilot),
    panicHotkey: str(loaded.panicHotkey, d.panicHotkey),

    tableUsername: str(loaded.tableUsername, d.tableUsername),
    browserPort: num(loaded.browserPort, d.browserPort, 1024, 65535),
    browserPath: str(loaded.browserPath, d.browserPath),
    tableUrl: str(loaded.tableUrl, d.tableUrl),
    pokerOrigin: str(loaded.pokerOrigin, d.pokerOrigin),
    useOpponentReads: bool(loaded.useOpponentReads, d.useOpponentReads),

    aiProvider:
      loaded.aiProvider === 'openai' || loaded.aiProvider === 'none' || loaded.aiProvider === 'anthropic'
        ? loaded.aiProvider
        : d.aiProvider,
    anthropicApiKey: str(loaded.anthropicApiKey, d.anthropicApiKey),
    openaiApiKey: str(loaded.openaiApiKey, d.openaiApiKey),

    strategyProfiles: mergeProfiles(loaded.strategyProfiles),
    activeProfileId: str(loaded.activeProfileId, d.activeProfileId),

    mcp: mergeMcp(loaded.mcp),

    launchAtStartup: bool(loaded.launchAtStartup, d.launchAtStartup),
    responsibleUseAccepted: bool(loaded.responsibleUseAccepted, d.responsibleUseAccepted),
    onboardingComplete: bool(loaded.onboardingComplete, d.onboardingComplete),
  };
}

/**
 * One-time coercion of `useOpponentReads` back to false, 2026-08-12.
 *
 * The default was true for a stretch of builds, which quietly violated the
 * record-only rule every measured session depends on — and flipping the
 * default alone fixes nothing for an install whose settings.json already
 * stores `true`, because the stored value wins the merge. So the stored value
 * is coerced once, marked by a file rather than a schema field: the marker
 * says "the migration ran", and a user who re-enables the setting afterwards
 * is making a choice this must not keep overriding.
 */
function migrateOpponentReads(raw: Partial<AppSettings>): void {
  const marker = path.join(app.getPath('userData'), 'opponent-reads-migrated');
  try {
    if (fs.existsSync(marker)) return;
    if (raw.useOpponentReads === true) {
      raw.useOpponentReads = false;
      logger.info(
        '[settings] one-time migration: useOpponentReads true → false (record-only dataset rule). ' +
          'Re-enable it in Settings if you genuinely want per-villain reads driving decisions.',
      );
    }
    fs.writeFileSync(marker, new Date().toISOString(), 'utf8');
  } catch (err) {
    // A failed marker write means this runs again next boot, which is harmless:
    // coercing false to false is a no-op.
    logger.warn(`[settings] opponent-reads migration marker: ${(err as Error)?.message ?? err}`);
  }
}

export function load(): AppSettings {
  if (cached) return cached;
  try {
    // The BOM is stripped before parsing, and that is not a nicety. `JSON.parse`
    // rejects a leading U+FEFF outright, and this whole read is inside a catch
    // that falls back to defaults — so a settings.json saved by Notepad, by
    // PowerShell's Set-Content, or by any Windows editor defaulting to
    // "UTF-8 with BOM" silently reset every setting the user had, with no error
    // anywhere.
    const text = fs.readFileSync(file(), 'utf8').replace(/^﻿/, '');
    const raw = JSON.parse(text) as Partial<AppSettings>;
    const readsWereOn = raw.useOpponentReads === true;
    migrateOpponentReads(raw);
    cached = mergeState(raw);
    // Persist the coercion immediately. Left unwritten, settings.json keeps
    // saying `true` until the next unrelated save, and anything reading the
    // file directly — the check script, a diagnostics bundle — reports a
    // setting the app is not actually running under.
    if (readsWereOn && !cached.useOpponentReads) update({});
  } catch (err) {
    // Say so. A corrupt or unreadable settings file means the user is about to
    // see factory defaults and wonder why, and the next `update()` overwrites
    // whatever was there — so this is the one chance to record what happened.
    if (fs.existsSync(file())) {
      logger.error(
        `[settings] could not read settings.json, falling back to defaults: ${(err as Error)?.message ?? err}`,
      );
    }
    cached = mergeState(null);
  }
  syncProfileCharts(cached);
  return cached;
}

export function update(patch: Partial<AppSettings>): AppSettings {
  const cur = load();
  const next = mergeState({ ...cur, ...patch });
  cached = next;
  syncProfileCharts(next);
  try {
    const f = file();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = `${f}.tmp`;
    // The schema version is derived from the identity watermark (§9.6), so a
    // stripped-branding fork writes a file this build will not hydrate.
    fs.writeFileSync(tmp, JSON.stringify({ schema: resolveClientContext().watermark, ...next }, null, 2), 'utf8');
    fs.renameSync(tmp, f);
  } catch (err) {
    // The in-memory copy stays authoritative, so the app keeps working — but it
    // used to keep working *silently*, and the user was told "Saved" for a
    // setting that would be gone at the next launch. At least make it
    // diagnosable: this reaches the log file and the diagnostics bundle.
    logger.error(
      `[settings] could not write settings.json — changes will not survive a restart: ${(err as Error)?.message ?? err}`,
    );
  }
  return next;
}
