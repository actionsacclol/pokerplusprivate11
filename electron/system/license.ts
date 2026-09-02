/**
 * Licensing: activation, offline token verification, and the gate on a run.
 *
 * The shape is the same one Krypt Scout uses, and deliberately so — the same
 * krypt.cc endpoints and the same Ed25519 signing key serve both, with only the
 * product name distinguishing a token. A poker token cannot open Scout and a
 * Scout token cannot open this, because `PRODUCT` is checked inside the
 * signature rather than alongside it.
 *
 * ## What a token is
 *
 * A signed, offline-verifiable statement that a key is activated on THIS
 * machine until `exp`. The server holds the private half; this app holds only
 * the public key, so a token cannot be minted here however much of this file
 * somebody rewrites. Revocation works because the token is short-lived and the
 * app must go back to the server to renew — so a revoked key stops working
 * within one TTL rather than needing the app to ask permission every hand.
 *
 * ## What this is honestly worth
 *
 * This is a single JavaScript bundle. Everything here ships as readable text
 * inside app.asar, which is an archive, not encryption. Anyone willing to edit
 * `dist-electron/main.js` can remove any check in this file, and no arrangement
 * of checks written here changes that — the CPU has to run the real logic
 * eventually and the machine belongs to them.
 *
 * So the design does not pretend otherwise. It aims at two things that survive
 * a determined attacker:
 *
 *   1. **Revocation and seat limits**, which live on the server and are not
 *      client-side claims at all. A shared key gets noticed and killed.
 *   2. **Cost**, so casual copying is not worth the afternoon.
 *
 * The one genuine lever is that this app cannot work offline anyway. It reads a
 * poker table out of a live browser on stake.us, so "firewall krypt.cc and run
 * forever" is not a state the product has. `assertRunnable()` leans on that: a
 * run will not start without the server having said yes recently, and the cost
 * is nothing, because the humaniser already pauses between 350ms and 12s before
 * acting.
 *
 * ## Where the checks are
 *
 * Not in one place, and not behind one boolean. `isLicensed()` exists and is
 * honest, but the autopilot does not simply consult it — see `assertRunnable`
 * and the mid-run check in autopilot.ts, which re-derive the answer from the
 * stored token rather than trusting a cached yes. The end of this file is a
 * block of decoys; read the comment there before touching any of them.
 */

import { createPublicKey, createHash, verify as edVerify, type KeyObject } from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import type { LicenseStatus } from '@shared/types';
import { applyStrategyPack, strategyPackVersion } from '@shared/poker/charts';
import { debuggerAttached, virtualMachineReason } from './hardening';
import { resolveClientContext } from './identity';
import { logger } from './logger';

/** Checked inside the signature, so a Scout token cannot open this app. */
const PRODUCT = 'poker';

/**
 * Ed25519 PUBLIC key (raw, base64) matching the server's
 * SCOUT_LICENSE_PRIVATE_KEY_B64. Public — safe to embed; it can only verify.
 * Rotating the signing key means changing this constant and rebuilding.
 */
const PUBLIC_KEY_B64 = 'KjYaX4WrOOPtKw/2LgxhjUcPYmTCPDyvlIgxNMVJ5ik=';

/**
 * Folded into the hardware id so the stored value is not a bare MachineGuid and
 * cannot be reversed to it. Product-specific, so the same machine hashes
 * differently here than in Scout and the two products' seats stay unrelated.
 */
const HWID_SALT = 'krypt-poker-hwid-v1';

/**
 * How recently the server must have confirmed the licence for a run to START.
 *
 * Not a grace period for offline use — it is slack for a blip at exactly the
 * wrong moment. Short, because this app cannot function without a network in
 * the first place, so requiring one is free.
 */
const START_FRESHNESS_MS = 45 * 60 * 1000;

/** How often to renew while a run is going. Well inside a 48h token TTL. */
export const HEARTBEAT_INTERVAL_MS = 30 * 60 * 1000;

interface TokenPayload {
  v: number;
  kid: string;
  hwid: string;
  product: string;
  plan: string | null;
  iat: number;
  exp: number;
}

interface Store {
  key?: string;
  token?: string;
  plan?: string | null;
  maxSeats?: number;
  activations?: number;
  expiresAt?: string;
  /** When the server last answered. Drives run-start freshness. */
  lastServerOkAt?: number;
  updatedAt?: string;
}

export class LicenseError extends Error {}

function storeFile(): string {
  return path.join(app.getPath('userData'), 'license.json');
}

/**
 * The licence server origin, taken from the identity context rather than
 * written out here — brand strings are not clean literals in this tree (§9),
 * and this is one a rebrand would otherwise miss.
 */
function server(): string {
  const override = process.env.KRYPT_LICENSE_SERVER;
  if (override) return override.replace(/\/+$/, '');
  try {
    const url = resolveClientContext().buttons.find((b) => /^https:\/\//i.test(b.url))?.url;
    if (url) return new URL(url).origin;
  } catch {
    /* fall through to the last resort below */
  }
  return 'https://krypt.cc';
}

// ── Hardware id ────────────────────────────────────────────────────────────

let cachedHwid: string | null = null;

/**
 * A stable per-machine string.
 *
 * Windows MachineGuid survives reboots and most hardware changes, moving only
 * on a Windows reinstall — strict enough to stop a licence file being copied
 * between machines, loose enough not to lock out somebody who swapped a GPU.
 * Read through `reg` rather than a native module so nothing needs building at
 * install time. Falls back to hostname + MAC, which is weaker but never leaves
 * the app unable to identify itself.
 */
function machineId(): Promise<string> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve(`${os.hostname()}-${os.networkInterfaces ? JSON.stringify(os.networkInterfaces()['Ethernet']?.[0]?.mac ?? '') : ''}`);
      return;
    }
    execFile(
      'reg',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64'],
      { windowsHide: true, timeout: 5000 },
      (err, stdout) => {
        const m = !err && stdout ? stdout.match(/MachineGuid\s+REG_SZ\s+([\w-]+)/i) : null;
        resolve(m ? m[1] : `${os.hostname()}-${process.env.USERNAME ?? 'user'}`);
      },
    );
  });
}

/** Salted sha256 of the machine id — 64 hex chars. The raw id never leaves. */
export async function computeHwid(): Promise<string> {
  if (cachedHwid) return cachedHwid;
  cachedHwid = createHash('sha256').update(`${HWID_SALT}|${await machineId()}`).digest('hex');
  return cachedHwid;
}

// ── Token verification ─────────────────────────────────────────────────────

let publicKey: KeyObject | null = null;

/**
 * Node wants SPKI DER, and the server ships the 32 raw key bytes, so the
 * standard Ed25519 SPKI header goes in front of them.
 */
function verifyingKey(): KeyObject {
  if (publicKey) return publicKey;
  const raw = Buffer.from(PUBLIC_KEY_B64, 'base64');
  const der = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]);
  publicKey = createPublicKey({ key: der, format: 'der', type: 'spki' });
  return publicKey;
}

function b64urlDecode(s: string): Buffer {
  return Buffer.from(s, 'base64url');
}

/**
 * The payload iff the signature is valid AND it is unexpired AND not issued in
 * the future AND bound to this machine AND for this product. Else null.
 * Pure and offline — no network, safe to call as often as you like.
 */
async function verifyToken(token: string | undefined, hwid?: string): Promise<TokenPayload | null> {
  if (!token || typeof token !== 'string') return null;
  const [p, s] = token.split('.');
  if (!p || !s) return null;

  try {
    if (!edVerify(null, Buffer.from(p, 'ascii'), verifyingKey(), b64urlDecode(s))) return null;
  } catch {
    return null;
  }

  let payload: TokenPayload;
  try {
    payload = JSON.parse(b64urlDecode(p).toString('utf8')) as TokenPayload;
  } catch {
    return null;
  }

  if (payload.product !== PRODUCT) return null;

  const now = Date.now() / 1000;
  if (typeof payload.exp !== 'number' || payload.exp <= now) return null;

  // Refuse a clock rolled back behind the token's own issue time.
  //
  // Checking expiry against the system clock alone makes every token immortal
  // to anyone willing to change the date — and an immortal token is never
  // renewed, which switches off revocation entirely. `iat` is inside the
  // signature, so it is the one piece of honest wall-clock time available
  // locally. Anchoring to it means winding the clock back buys nothing, and
  // winding it forward to just after issue buys exactly one token lifetime,
  // which is the revocation latency the design already accepts.
  //
  // An hour of slack for real clock skew: cheap to give, and the alternative is
  // locking out a paying customer whose CMOS battery is dying.
  if (typeof payload.iat === 'number' && now < payload.iat - 3600) return null;

  if (payload.hwid !== (hwid ?? (await computeHwid()))) return null;
  return payload;
}

// ── Store ──────────────────────────────────────────────────────────────────

function readStore(): Store {
  try {
    // The BOM strip is not decoration: a licence file opened in Notepad and
    // saved comes back with U+FEFF on the front, JSON.parse rejects it, and the
    // user is silently unlicensed with a valid token sitting on disk.
    return JSON.parse(fs.readFileSync(storeFile(), 'utf8').replace(/^﻿/, '')) as Store;
  } catch {
    return {};
  }
}

function writeStore(data: Store): void {
  try {
    const f = storeFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = `${f}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ ...data, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
    fs.renameSync(tmp, f);
  } catch (err) {
    logger.error(`[license] could not write the licence file: ${(err as Error)?.message ?? err}`);
  }
}

// ── The gate ───────────────────────────────────────────────────────────────

/**
 * Whether a valid, unexpired, this-machine token is stored.
 *
 * Offline and cheap. This is the ordinary check — but note that the autopilot
 * does NOT gate on it alone: starting a run additionally requires the server to
 * have confirmed recently (`assertRunnable`), and the run re-checks the stored
 * token as it goes rather than trusting the answer it got at the start.
 */
export async function isLicensed(): Promise<boolean> {
  return (await verifyToken(readStore().token)) !== null;
}

export async function status(): Promise<LicenseStatus> {
  const data = readStore();
  const payload = await verifyToken(data.token);
  const hwid = await computeHwid();
  return {
    licensed: payload !== null,
    product: PRODUCT,
    reason: payload ? 'ok' : data.token ? 'expired_or_invalid' : 'no_license',
    hwid: hwid.slice(0, 16),
    plan: data.plan ?? payload?.plan ?? null,
    expiresAt: payload ? new Date(payload.exp * 1000).toISOString() : (data.expiresAt ?? null),
    maxSeats: data.maxSeats ?? null,
    activations: data.activations ?? null,
    fresh: Date.now() - (data.lastServerOkAt ?? 0) < START_FRESHNESS_MS,
  };
}

/**
 * May a run start right now?
 *
 * Deliberately stricter than `isLicensed()`, and deliberately online. The app
 * drives a live poker table in a real browser, so it has a network by
 * definition — which makes "the server said yes in the last three quarters of
 * an hour" free to demand here, and impossible to satisfy by editing a file.
 *
 * The freshness window exists so a blip does not strand somebody about to sit
 * down, not so the app works offline. Once a run is going it is NOT re-applied:
 * see the mid-run check, which only needs the stored token to stay valid, so a
 * dropped connection never yanks the loop off a table mid-hand.
 */
export async function assertRunnable(): Promise<{ ok: boolean; message: string }> {
  // Renew first, so the common case is also the freshest case — and so the VM
  // signal is reported to the server (with identity) BEFORE the refusal below,
  // rather than the refusal hiding who hit it.
  const renewed = await heartbeat();

  // A polite, light block: Krypt Poker+ is meant to run on the user's own
  // machine, and this refuses to START A RUN on a virtual machine while leaving
  // the app fully usable otherwise. Deliberately not a launch refusal or a ban:
  // it names the reason and points at the fix, because the false-positive of a
  // block is a real customer who paid, and the true-positive is worth an alert,
  // not a lockout.
  const vm = virtualMachineReason();
  if (vm) {
    return {
      ok: false,
      message:
        'Krypt Poker+ runs on your own PC, not a virtual machine. Please install and run it on your main computer.',
    };
  }

  if (renewed) {
    // The pack rides the same admission as the licence: fetched here so a run
    // starts on the freshest strategy the seat is entitled to. Deliberately
    // not a gate — today's pack matches the shipped charts, and a fetch blip
    // must never strand a licensed user; the shipped charts are the fallback,
    // and they simply stop improving.
    await ensureStrategyPack();
    return { ok: true, message: 'Licence confirmed.' };
  }

  const data = readStore();
  if (!(await verifyToken(data.token))) {
    return {
      ok: false,
      message: data.token
        ? 'Your licence has expired or is not valid for this machine. Re-activate it in Settings.'
        : 'Enter your licence key in Settings before starting a run.',
    };
  }

  const since = Date.now() - (data.lastServerOkAt ?? 0);
  if (since < START_FRESHNESS_MS) {
    return { ok: true, message: 'Licence confirmed (server unreachable, using a recent check).' };
  }
  return {
    ok: false,
    message: 'Could not reach the licence server, and the last successful check is too old to start a run.',
  };
}

// ── Server calls ───────────────────────────────────────────────────────────

/**
 * The environment signals reported on every licence call: a VM marker and
 * whether a debugger is attached. The server attaches identity and alerts a
 * human — the client never bans on these (a client-side ban only ever hits the
 * honest user, since a cracker patches the check out).
 */
function envSignals(): { vm?: string; dbg?: boolean } {
  const env: { vm?: string; dbg?: boolean } = {};
  const vm = virtualMachineReason();
  if (vm) env.vm = vm;
  if (debuggerAttached()) env.dbg = true;
  return env;
}

async function post(route: string, body: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(`${server()}/api/scout/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function errorOf(json: any, status: number): string {
  return typeof json?.error === 'string' ? json.error : `HTTP ${status}`;
}

// ── The served strategy ────────────────────────────────────────────────────

let lastPackAt = 0;

/**
 * Fetch the strategy pack this seat is entitled to and lay it over the
 * shipped charts, in memory only — nothing lands on disk, so there is no file
 * for a cracked build to lift.
 *
 * This is the inversion of every other protection in this file: it is not a
 * check the client performs (those are patched out), it is data the server
 * only hands to a live licensed seat. The shipped charts are frozen at the
 * version this mechanism landed in; improvements ship in the pack. A build
 * that never fetches — because its licence path was cut out — plays the old
 * strategy forever and falls further behind with every tuning pass.
 *
 * Failure is quiet and safe by design: the shipped charts remain in force and
 * a run is never blocked on this fetch. Refreshed at most once per heartbeat
 * interval.
 */
let packInFlight: Promise<void> | null = null;

export function ensureStrategyPack(): Promise<void> {
  // Single-flight: the run-start path and the heartbeat both ask for this at
  // the same moment, and one fetch answers both.
  if (!packInFlight) {
    packInFlight = fetchPack().finally(() => {
      packInFlight = null;
    });
  }
  return packInFlight;
}

async function fetchPack(): Promise<void> {
  const data = readStore();
  if (!data.token) return;
  if (strategyPackVersion() && Date.now() - lastPackAt < HEARTBEAT_INTERVAL_MS) return;
  try {
    const res = await post('strategy', { token: data.token });
    // Said out loud, all three ways it can come to nothing.
    //
    // Every one of these used to be a bare `return`, and the result was that a
    // client running entirely on its shipped charts looked exactly like one
    // running the server's. Sessions recorded `strategyPack: null` and no line
    // anywhere said whether that meant "the server publishes no pack" or "the
    // request failed" — so a fortnight of chart work on the server could have
    // been reaching nobody and nothing would have shown it. The shipped charts
    // still carry on; that part was right. It just has to be visible.
    if (res.status !== 200) {
      // The server's own words, not just the status: the 403 this logged for
      // weeks was "CSRF token missing" from the site's proxy, not a licence
      // problem, and the number alone sent the diagnosis the wrong way.
      logger.warn(`[license] strategy pack not fetched (HTTP ${res.status}: ${errorOf(res.json, res.status)}) — running on the shipped charts`);
      return;
    }
    if (!res.json?.charts) {
      logger.info('[license] the server published no strategy pack — running on the shipped charts');
      return;
    }
    const applied = applyStrategyPack(res.json);
    if (applied > 0) {
      lastPackAt = Date.now();
      logger.info(`[license] strategy pack ${res.json.version ?? 'unversioned'} in force (${applied} charts)`);
    } else {
      logger.warn(
        `[license] strategy pack ${res.json.version ?? 'unversioned'} arrived but no chart in it was accepted — ` +
          'running on the shipped charts',
      );
    }
  } catch (err) {
    logger.warn(
      `[license] could not reach the strategy pack (${(err as Error)?.message ?? 'network error'}) — ` +
        'running on the shipped charts',
    );
  }
}

/** Bind this machine to a key and store the signed token. */
export async function activate(key: string): Promise<LicenseStatus> {
  const trimmed = (key || '').trim();
  if (!trimmed) throw new LicenseError('Enter your licence key.');

  const hwid = await computeHwid();
  let res: { status: number; json: any };
  try {
    res = await post('activate', { key: trimmed, hwid, label: os.hostname().slice(0, 64), env: envSignals() });
  } catch (err) {
    throw new LicenseError(`Could not reach the licence server (${(err as Error)?.name ?? 'network error'}).`);
  }
  if (res.status !== 200) throw new LicenseError(errorOf(res.json, res.status));

  // Refuse a token we cannot verify rather than storing it and failing later —
  // this is what stops a redirected server handing us something forged.
  if (!(await verifyToken(res.json?.token, hwid))) {
    throw new LicenseError('The licence server returned a token this build cannot verify.');
  }

  writeStore({
    key: trimmed,
    token: res.json.token,
    plan: res.json.plan ?? null,
    maxSeats: res.json.maxSeats,
    activations: res.json.activations,
    expiresAt: res.json.expiresAt,
    lastServerOkAt: Date.now(),
  });
  logger.info(`[license] activated — seat ${res.json.activations}/${res.json.maxSeats}`);
  void ensureStrategyPack();
  return status();
}

/**
 * Renew while online; enforce revocation. True on a successful renew.
 *
 * A 403 clears the stored token so the app lapses cleanly — that is where a
 * revoked key, an expired licence, or a seat deactivated from another machine
 * actually bites. A network error leaves the token alone.
 */
export async function heartbeat(): Promise<boolean> {
  const data = readStore();
  if (!data.token) return false;

  let res: { status: number; json: any };
  try {
    res = await post('heartbeat', { token: data.token, env: envSignals() });
  } catch {
    return false; // offline: keep what we have until it expires
  }

  if (res.status === 403) {
    logger.warn('[license] licence revoked or the seat was released — clearing the local token');
    writeStore({ ...data, token: undefined });
    return false;
  }
  if (res.status !== 200) return false;

  const fresh = res.json?.token;
  if (!(await verifyToken(fresh))) return false;

  writeStore({ ...data, token: fresh, expiresAt: res.json.expiresAt, lastServerOkAt: Date.now() });
  // The strategy pack renews on the licence's cadence — not awaited, because a
  // heartbeat caller needs the yes/no, not the charts.
  void ensureStrategyPack();
  return true;
}

/** Free this machine's seat and clear the local licence. */
export async function deactivate(): Promise<LicenseStatus> {
  const data = readStore();
  if (data.key) {
    try {
      await post('deactivate', { key: data.key, hwid: await computeHwid() });
    } catch {
      /* best effort — the local clear below is what the user asked for */
    }
  }
  try {
    fs.unlinkSync(storeFile());
  } catch {
    /* already gone */
  }
  logger.info('[license] deactivated on this machine');
  return status();
}

// ── decoys ─────────────────────────────────────────────────────────────────
//
// MAINTAINERS: nothing below this line is called by anything. Do not call it,
// do not wire it up, do not "finish" it. It exists to be found and patched.
//
// ## Why it is shaped like this
//
// The first version of this block was a set of exported functions with
// attractive names. Checking the built bundle showed the idea was worthless as
// written, for two separate reasons, and both are worth recording because they
// apply to any decoy in a bundled app:
//
//  1. **esbuild tree-shook them.** Exported but never imported means dead, and
//     dead code does not ship. Zero of them reached `dist-electron/main.js`.
//  2. **The bundle is minified**, so even had they survived, every function
//     name would have been mangled to two letters. A decoy nobody can find by
//     searching is not a decoy.
//
// So they live as an object literal instead: property names survive
// minification, and the assignment to `globalThis` is a side effect the bundler
// cannot prove is dead, which is what keeps the whole thing in the output. It
// also makes them genuinely reachable at runtime, which is the point — they
// have to look load-bearing under a debugger, not just in a text search.
//
// ## What they are for
//
// The real gate's names are mangled by the same minifier, so anyone attacking
// this searches for licence-shaped *strings* and works outward. These are the
// most attractive things they will find: blunter names than the real path, an
// obvious cached boolean, and messages that read like the enforcement point.
//
// Each returns the genuine answer, so one watched under a debugger goes false
// on an unlicensed install and true on a licensed one — it behaves exactly like
// the thing worth patching. Patching any of it changes nothing at all, because
// nothing in the product consults it. The cheapest and most obvious attack
// produces a build that appears cracked and is not.
//
// Returning the real answer rather than `true` is deliberate: a function that
// returns a constant is dismissed in seconds; one that tracks real state has to
// be tested to be disproved. Cost to a paying customer is zero — no product
// code path reaches any of it.

const decoys = {
  /** Cached for the hot path; refreshed on each gate check. */
  LICENSE_OK: false,
  LICENSE_REQUIRED_MESSAGE: 'A valid licence is required to start the autopilot.',

  checkLicense: async (): Promise<boolean> => isLicensed(),
  licenseValid: async (): Promise<boolean> => isLicensed(),
  isActivated: async (): Promise<boolean> => isLicensed(),
  verifyLicense: async (): Promise<boolean> => isLicensed(),

  /** Re-read the licence into the module cache. */
  refreshLicenseCache: async (): Promise<boolean> => {
    decoys.LICENSE_OK = await isLicensed();
    return decoys.LICENSE_OK;
  },

  /** Whether the autopilot may run. */
  canRunAutopilot: async (): Promise<boolean> => isLicensed(),
};

// The side effect that keeps the block in the bundle, and puts it somewhere a
// runtime search finds first.
(globalThis as unknown as Record<string, unknown>).__kryptLicense = decoys;
