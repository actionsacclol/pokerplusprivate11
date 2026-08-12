export function cls(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** "62.4%" — the standard way equity and confidence are printed. */
/**
 * A big-blind figure back in the table's own money.
 *
 * The engine reasons in big blinds and has to — a chart threshold in dollars
 * means something different at every stake. But a *session* is not a decision,
 * and nobody thinks about their own results in blinds, so the conversion
 * happens here, at the last possible moment before it is read.
 *
 * Returns null rather than a zero when the blinds are unknown. Printing a
 * confident "$0.00" for "I have not read the stake yet" is the kind of wrong
 * that gets believed.
 */
export function money(bb: number, chipsPerBB: number, signed = false): string | null {
  if (!(chipsPerBB > 0) || !Number.isFinite(bb)) return null;
  const value = bb * chipsPerBB;
  // Two decimals below ten, so a 1c/2c session reads as $0.22 rather than $0.2;
  // whole units above it, where the cents are noise.
  const body = Math.abs(value) < 10 ? Math.abs(value).toFixed(2) : Math.abs(value).toFixed(0);
  const sign = value < 0 ? '-' : signed ? '+' : '';
  return `${sign}$${body}`;
}

export function pct(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(digits)}%`;
}

/** "+3.14bb" / "-0.80bb" — EV always carries its sign. */
export function bb(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return '—';
  return `${value >= 0 ? '+' : ''}${value.toFixed(digits)}bb`;
}

export function amount(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}bb`;
}

export function fmtClock(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString();
  } catch {
    return '—';
  }
}

/** "8 Aug, 15:53" — the day matters once runs span more than one. */
export function fmtDayTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

/**
 * "6h 17m" — how long something lasted.
 *
 * Two units at most. A run that went six hours does not need its seconds, and a
 * run that lasted forty seconds does not need a leading "0h".
 */
export function fmtDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function fmtAgo(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

/** Colour for an action chip — the same mapping everywhere. */
export function actionTone(action: string): 'success' | 'warn' | 'danger' | 'neutral' | 'gradient' {
  switch (action) {
    case 'RAISE':
    case 'BET':
    case 'ALL-IN':
      return 'success';
    case 'CALL':
      return 'gradient';
    case 'CHECK':
      return 'neutral';
    case 'FOLD':
      return 'danger';
    default:
      return 'warn';
  }
}

const SUIT_GLYPH: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };

/** "As" → { rank: "A", suit: "♠", red: false } for the card chips. */
export function splitCard(card: string): { rank: string; suit: string; colour: string } {
  const rank = card[0] ?? '?';
  const suitChar = (card[1] ?? '').toLowerCase();
  const colours: Record<string, string> = {
    s: 'text-white',
    h: 'text-rose-400',
    d: 'text-sky-400',
    c: 'text-emerald-400',
  };
  return {
    rank: rank === 'T' ? '10' : rank,
    suit: SUIT_GLYPH[suitChar] ?? '?',
    colour: colours[suitChar] ?? 'text-krypt-muted',
  };
}
