import RPC from 'discord-rpc';
import { resolveClientContext } from './identity';
import { logger } from './logger';

/**
 * Discord Rich Presence — always on, best-effort, never blocking
 * (kryptguidelines §8). Shows "Using Krypt Poker+" with the current state.
 * Never throws out of this module; every setActivity is `.catch()`ed. Brand
 * strings come from the protected identity context (§9), not clean literals.
 *
 * syncRuntimeState() is called from the presence tick rather than once at boot
 * — Discord is frequently started after us, and a single failed attempt would
 * mean no presence for the whole session. It self-throttles so the tick stays
 * cheap.
 *
 * Note: what is shared is the *tool name*, never the table, the cards or the
 * stakes. Presence text is fixed strings plus a hand counter.
 */

const ctx = resolveClientContext();

/** Backoff between connection attempts while Discord isn't answering. */
const RETRY_MS = 30_000;

let client: RPC.Client | null = null;
let connected = false;
let connecting = false;
let desired = false;
let nextAttempt = 0;
let last: { state: string; details: string } | null = null;
let startedAt = Date.now();
/** Said once per session — the retry runs all session on a 30s backoff. */
let warnedNotConnected = false;

export async function syncRuntimeState(): Promise<void> {
  desired = true;
  if (connected || connecting) return;
  if (Date.now() < nextAttempt) return;
  nextAttempt = Date.now() + RETRY_MS;
  connecting = true;

  try {
    const c = new RPC.Client({ transport: 'ipc' });
    c.on('ready', () => {
      connected = true;
      startedAt = Date.now();
      // Logged, because "is presence actually working" is otherwise
      // unanswerable from outside: a handshake that silently never completes
      // looks exactly like one that succeeded.
      logger.info('[discord] rich presence connected');
      warnedNotConnected = false;
      pushActivity();
    });
    c.on('disconnected', () => {
      connected = false;
      client = null;
      logger.info('[discord] rich presence disconnected — will retry');
    });
    client = c;
    await c.login({ clientId: ctx.clientId });
  } catch (err) {
    // Discord may simply not be running. Not an error — but the half-built
    // client owns a socket, so drop it rather than leaking one per attempt.
    try {
      client?.destroy();
    } catch {
      /* ignore */
    }
    client = null;
    connected = false;
    // Through the logger, not console.warn: a packaged app has no console, and
    // this is exactly the line somebody debugging "why no presence" wants.
    // Once, not every retry. The reconnect runs on a 30s backoff for the whole
    // session, so an unattended overnight run without Discord installed would
    // otherwise collect a thousand identical lines.
    if (!warnedNotConnected) {
      warnedNotConnected = true;
      logger.info(`[discord] not connected (Discord may not be running): ${(err as Error)?.message}`);
    }
  } finally {
    connecting = false;
  }
}

export function stopRuntimeState(): void {
  desired = false;
  try {
    client?.destroy();
  } catch {
    /* ignore */
  }
  client = null;
  connected = false;
  connecting = false;
  nextAttempt = 0;
  last = null;
}

export function setActivity(details: string, state: string): void {
  last = { details, state };
  pushActivity();
}

function pushActivity(): void {
  if (!connected || !client || !desired) return;
  const payload = last ?? { details: 'Idle', state: 'Poker hand analyser' };
  client
    .setActivity({
      details: payload.details,
      state: payload.state,
      largeImageKey: ctx.assetKey,
      largeImageText: ctx.product,
      startTimestamp: startedAt,
      instance: false,
      buttons: ctx.buttons,
    })
    .catch(() => {
      /* best-effort */
    });
}
