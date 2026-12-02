/**
 * What must not leave the machine in an export or a problem report.
 *
 * Both files are made to be sent to somebody else. The settings object carries
 * three things that are credentials rather than settings: the two AI provider
 * keys, and the AI Access token — and that last one lets whoever holds it press
 * buttons at the user's table for as long as the app is open. The old export
 * removed the two keys and shipped the token.
 *
 * Removal is by shape as well as by name, so a credential added to the settings
 * later is covered without anybody remembering this file exists: any field
 * whose name ends in key, token, secret or password, at any depth. The hotkeys
 * end in "key" too and are not secrets, so they are named as exceptions.
 */

const SECRET_NAME = /(key|token|secret|password)$/i;
const NOT_SECRET = /hotkey$/i;

export const REMOVED = '[removed]';

export function isSecretName(name: string): boolean {
  return SECRET_NAME.test(name) && !NOT_SECRET.test(name);
}

/** A deep copy with every credential replaced. Empty ones stay empty, so "was a key set" survives. */
export function redactSettings<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => redactSettings(v)) as unknown as T;
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isSecretName(k) && (typeof v === 'string' || typeof v === 'number')) out[k] = v === '' ? '' : REMOVED;
    else out[k] = redactSettings(v);
  }
  return out as T;
}

/**
 * Which recorded sessions go in a report: the newest first, until the count or
 * the size budget runs out. The newest is always taken, whatever it weighs —
 * it is the one the report is about.
 */
export function pickSessions(
  sessions: { id: string; bytes: number }[],
  maxCount: number,
  maxBytes: number,
): string[] {
  const newest = [...sessions].sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  const out: string[] = [];
  let used = 0;
  for (const s of newest) {
    if (out.length >= maxCount) break;
    if (out.length > 0 && used + s.bytes > maxBytes) break;
    out.push(s.id);
    used += s.bytes;
  }
  return out;
}

/**
 * Whether a reader event is worth writing down again.
 *
 * The reader produces the same warning on every pass — several a second — and
 * a journal of those is a journal nobody can read. An event is recorded when
 * what it says changes, and otherwise at most once per `everyMs`, with a count
 * of the passes it stood for.
 */
export class ChangeGate {
  private last = new Map<string, { sig: string; at: number; repeats: number }>();

  constructor(private readonly everyMs: number) {}

  /**
   * Returns the number of passes skipped since the last record, or null to
   * skip this one.
   *
   * `minGapMs` holds back a *changed* signature too. A box that reads on one
   * pass and "?" on the next is a change every pass; with a gap, the flicker
   * is one line per gap, and because the comparison is against the last
   * signature RECORDED, whatever state it settles in is still written.
   */
  pass(channel: string, signature: string, at: number, minGapMs = 0): number | null {
    const prev = this.last.get(channel);
    if (prev && ((prev.sig === signature && at - prev.at < this.everyMs) || at - prev.at < minGapMs)) {
      prev.repeats++;
      return null;
    }
    const repeats = prev ? prev.repeats : 0;
    this.last.set(channel, { sig: signature, at, repeats: 0 });
    return repeats;
  }

  reset(): void {
    this.last.clear();
  }
}
