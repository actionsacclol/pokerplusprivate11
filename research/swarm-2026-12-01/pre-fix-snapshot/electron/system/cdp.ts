// A minimal Chrome DevTools Protocol client.
//
// This is the read path that replaces screen capture. The poker client is a
// hybrid — a canvas for the felt, but every value we need (names, stacks, bets,
// pot, blinds, card faces) is real DOM text layered on top. Reading it over CDP
// gives exact values instead of OCR's best guess, and does it in ~5ms instead
// of ~600ms, with no ambiguity to calibrate away.
//
// Only four domains are needed, so a full CDP library would be dead weight and
// another native-dependency risk (kryptguidelines §4.1). `ws` is pure JS.

import WebSocket from 'ws';
import { logger } from './logger';

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

export interface TargetInfo {
  id: string;
  type: string;
  title: string;
  url: string;
  webSocketDebuggerUrl?: string;
}

export interface FrameInfo {
  id: string;
  url: string;
  parentId?: string;
}

const CALL_TIMEOUT_MS = 8000;

/** Ask the browser what pages are open. Also the liveness check. */
export async function listTargets(port: number): Promise<TargetInfo[]> {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new Error(`DevTools endpoint returned ${res.status}`);
  const list = (await res.json()) as TargetInfo[];
  return Array.isArray(list) ? list : [];
}

export async function isRunning(port: number): Promise<boolean> {
  try {
    await listTargets(port);
    return true;
  } catch {
    return false;
  }
}

/** Where an expression is evaluated: which target, and which JS world in it. */
export interface EvalTarget {
  /** Child-target session. Absent means the page target itself. */
  sessionId?: string;
  contextId?: number;
}

export interface AttachedTarget {
  sessionId: string;
  targetId: string;
  type: string;
  url: string;
}

export interface ContextInfo {
  contextId: number;
  sessionId?: string;
  origin: string;
  name: string;
  frameId?: string;
}

/**
 * One CDP session against one page target, plus its child targets.
 *
 * The subtlety that decides whether any of this works is process isolation.
 * The poker table is a cross-origin iframe (`sk-play.poker-server.com` inside
 * `stake.us`), and Chrome puts a cross-origin iframe in its own renderer
 * process — which makes it a separate CDP *target*, not merely a separate
 * JavaScript world. `Runtime.enable` on the page target reports Stake's own
 * contexts and nothing else, so the table's DOM is invisible from there no
 * matter which context id you address.
 *
 * The fix is `Target.setAutoAttach` with `flatten: true`: child targets attach
 * over this same socket, each with a session id that rides on every message.
 * Auto-attach is re-armed on each child, because the table frame can itself be
 * nested one level deeper than the page.
 */
export class CdpSession {
  private ws: WebSocket | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  /** "sessionId:contextId" → context, kept current by Runtime events. */
  private readonly contexts = new Map<string, ContextInfo>();
  /** sessionId → child target, from Target.attachedToTarget. */
  private readonly targets = new Map<string, AttachedTarget>();
  private closedHandlers = new Set<() => void>();

  constructor(private readonly wsUrl: string) {}

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  onClose(fn: () => void): void {
    this.closedHandlers.add(fn);
  }

  async connect(): Promise<void> {
    if (this.connected) return;
    await new Promise<void>((resolve, reject) => {
      // maxPayload default is 100MB; a table read is a few hundred KB at most,
      // but card SVGs are verbose so the default headroom matters.
      const ws = new WebSocket(this.wsUrl, { perMessageDeflate: false });
      const fail = (e: Error): void => {
        ws.removeAllListeners();
        reject(e);
      };
      ws.once('error', fail);
      ws.once('open', () => {
        ws.removeListener('error', fail);
        this.ws = ws;
        ws.on('message', (data) => this.onMessage(String(data)));
        ws.on('close', () => this.onClosed());
        ws.on('error', (e) => logger.warn(`CDP socket error: ${e.message}`));
        resolve();
      });
    });

    await this.arm();
  }

  /**
   * Turn on everything needed to see a session's JavaScript worlds.
   *
   * Enabling Runtime replays the contexts that already exist, so a table that
   * loaded before we connected is not missed. Auto-attach is what reaches the
   * cross-origin iframe at all; `flatten` keeps it on this one socket rather
   * than opening a second connection per frame.
   */
  private async arm(sessionId?: string): Promise<void> {
    await this.send('Runtime.enable', {}, sessionId).catch(() => {});
    await this.send('Page.enable', {}, sessionId).catch(() => {});
    await this
      .send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId)
      // Not every target type supports auto-attach; failing here must not stop
      // the ones that do.
      .catch(() => {});
  }

  private onClosed(): void {
    this.ws = null;
    this.contexts.clear();
    this.targets.clear();
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error('CDP connection closed'));
    }
    this.pending.clear();
    for (const fn of this.closedHandlers) {
      try {
        fn();
      } catch {
        /* a handler must not take the session down with it */
      }
    }
  }

  private key(sessionId: string | undefined, contextId: number): string {
    return `${sessionId ?? ''}:${contextId}`;
  }

  private onMessage(raw: string): void {
    let msg: {
      id?: number;
      method?: string;
      sessionId?: string;
      params?: Record<string, unknown>;
      result?: unknown;
      error?: { message: string };
    };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (typeof msg.id === 'number') {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
      return;
    }

    // In flatten mode every child-target event carries the session it came
    // from. Without keying on it, two frames' context ids would overwrite each
    // other — they are only unique within a target.
    const sid = msg.sessionId;

    if (msg.method === 'Target.attachedToTarget') {
      const p = msg.params as { sessionId?: string; targetInfo?: { targetId: string; type: string; url: string } };
      if (p.sessionId && p.targetInfo) {
        this.targets.set(p.sessionId, {
          sessionId: p.sessionId,
          targetId: p.targetInfo.targetId,
          type: p.targetInfo.type,
          url: p.targetInfo.url ?? '',
        });
        // Re-arm on the child: the table frame can be nested deeper than the
        // page, and each hop is its own target.
        void this.arm(p.sessionId);
      }
      return;
    }

    if (msg.method === 'Target.detachedFromTarget') {
      const id = (msg.params as { sessionId?: string }).sessionId;
      if (id) {
        this.targets.delete(id);
        for (const k of [...this.contexts.keys()]) {
          if (k.startsWith(`${id}:`)) this.contexts.delete(k);
        }
      }
      return;
    }

    if (msg.method === 'Target.targetInfoChanged') {
      const info = (msg.params as { targetInfo?: { targetId: string; url: string } }).targetInfo;
      if (info) {
        for (const t of this.targets.values()) {
          if (t.targetId === info.targetId) t.url = info.url ?? t.url;
        }
      }
      return;
    }

    if (msg.method === 'Runtime.executionContextCreated') {
      const ctx = (msg.params?.context ?? {}) as {
        id: number;
        origin: string;
        name: string;
        auxData?: { frameId?: string };
      };
      if (typeof ctx.id === 'number') {
        this.contexts.set(this.key(sid, ctx.id), {
          contextId: ctx.id,
          sessionId: sid,
          origin: ctx.origin ?? '',
          name: ctx.name ?? '',
          frameId: ctx.auxData?.frameId,
        });
      }
    } else if (msg.method === 'Runtime.executionContextDestroyed') {
      const id = msg.params?.executionContextId;
      if (typeof id === 'number') this.contexts.delete(this.key(sid, id));
    } else if (msg.method === 'Runtime.executionContextsCleared') {
      for (const [k, c] of [...this.contexts]) {
        if (c.sessionId === sid) this.contexts.delete(k);
      }
    }
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<unknown> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP not connected'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out`));
      }, CALL_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.ws!.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    });
  }

  /**
   * Every frame in the page and in every attached child target.
   *
   * The page target's own frame tree stops at the cross-origin boundary — an
   * out-of-process iframe appears there as a stub with a URL and no children —
   * so each child session is asked for its own tree as well.
   */
  async frames(): Promise<FrameInfo[]> {
    const out: FrameInfo[] = [];
    const walk = (node: { frame?: FrameInfo; childFrames?: unknown[] }): void => {
      if (node.frame) out.push({ id: node.frame.id, url: node.frame.url, parentId: node.frame.parentId });
      for (const child of node.childFrames ?? []) walk(child as { frame?: FrameInfo; childFrames?: unknown[] });
    };

    const sessions: Array<string | undefined> = [undefined, ...this.targets.keys()];
    for (const sid of sessions) {
      const res = (await this.send('Page.getFrameTree', {}, sid).catch(() => null)) as { frameTree?: unknown } | null;
      if (res?.frameTree) walk(res.frameTree as { frame?: FrameInfo; childFrames?: unknown[] });
    }
    return out;
  }

  /** All known contexts, for diagnostics and for picking the poker one. */
  contextList(): ContextInfo[] {
    return [...this.contexts.values()];
  }

  /** All attached child targets, for diagnostics. */
  targetList(): AttachedTarget[] {
    return [...this.targets.values()];
  }

  /** The context whose origin matches, or null if that frame is not loaded. */
  contextFor(match: (origin: string, name: string) => boolean): EvalTarget | null {
    for (const c of this.contexts.values()) {
      if (match(c.origin, c.name)) return { sessionId: c.sessionId, contextId: c.contextId };
    }
    return null;
  }

  /**
   * A child target whose URL matches — the fallback when the context list has
   * not caught up but the target is plainly there.
   */
  targetFor(match: (url: string, type: string) => boolean): EvalTarget | null {
    for (const t of this.targets.values()) {
      if (match(t.url, t.type)) return { sessionId: t.sessionId };
    }
    return null;
  }

  /**
   * Evaluate an expression and return its value.
   *
   * `returnByValue` is what makes this usable: without it CDP hands back an
   * object handle that would need a second round trip per property. With it the
   * whole table arrives as JSON in one call.
   */
  async evaluate<T>(expression: string, target: EvalTarget = {}): Promise<T> {
    const params: Record<string, unknown> = {
      expression,
      returnByValue: true,
      awaitPromise: true,
      // The table is someone else's page; a throw inside our extractor must
      // come back as a value, never as an uncaught error in their console.
      silent: true,
    };
    // Omitted contextId means the session's default world, which is what we
    // want when addressing a child target: it has exactly one page context.
    if (typeof target.contextId === 'number') params.contextId = target.contextId;

    const res = (await this.send('Runtime.evaluate', params, target.sessionId)) as {
      result?: { value?: T };
      exceptionDetails?: { text?: string; exception?: { description?: string } };
    };
    if (res.exceptionDetails) {
      const detail = res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'evaluation failed';
      throw new Error(detail);
    }
    return res.result?.value as T;
  }

  close(): void {
    try {
      this.ws?.close();
    } catch {
      /* already gone */
    }
    this.ws = null;
  }
}

/** Connect to the first page target whose URL matches. */
export async function attachToPage(port: number, match: (url: string, title: string) => boolean): Promise<CdpSession | null> {
  const targets = await listTargets(port);
  const target = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl && match(t.url ?? '', t.title ?? ''));
  if (!target?.webSocketDebuggerUrl) return null;
  const session = new CdpSession(target.webSocketDebuggerUrl);
  await session.connect();
  return session;
}
