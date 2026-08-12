import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cls, splitCard } from '../utils/format';

// The Krypt component kit (kryptguidelines §3.6). Canonical class strings —
// same tokens, same radii, same glows as every other tool in the suite.

export function Page({
  title,
  subtitle,
  actions,
  children,
  noScroll,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  noScroll?: boolean;
}) {
  return (
    <div className="flex flex-col h-full">
      <div className="px-8 pt-7 pb-5 flex items-end justify-between gap-4 flex-shrink-0">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm text-krypt-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      <div className={cls('flex-1 min-h-0 px-8 pb-8', noScroll ? 'overflow-hidden' : 'overflow-auto')}>{children}</div>
    </div>
  );
}

export function Section({
  title,
  description,
  actions,
  children,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mb-8">
      {(title || actions) && (
        <div className="flex items-end justify-between gap-4 mb-3">
          <div className="min-w-0 flex-1">
            {title && <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">{title}</h2>}
            {description && <p className="text-xs text-krypt-muted/80 mt-1">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2 flex-shrink-0">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Card({
  className,
  children,
  hoverable,
  padded = true,
  onClick,
}: {
  className?: string;
  children: ReactNode;
  hoverable?: boolean;
  padded?: boolean;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={cls(
        'rounded-2xl border border-white/10 bg-krypt-panel/80 backdrop-blur-sm shadow-krypt-card',
        padded && 'p-5',
        hoverable && 'transition hover:border-white/20 hover:shadow-krypt-glow',
        onClick && 'cursor-pointer',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PrimaryButton({
  onClick,
  disabled,
  children,
  className,
  type = 'button',
}: {
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
  type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cls(
        'inline-flex items-center justify-center gap-2 rounded-xl border border-krypt-purple/50 px-4 py-2.5 text-sm font-semibold text-white shadow-krypt-glow bg-krypt-gradient transition',
        'hover:brightness-110 active:scale-[0.98]',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none disabled:brightness-75',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function GhostButton({
  onClick,
  disabled,
  children,
  className,
  destructive,
  title,
}: {
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
  destructive?: boolean;
  title?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cls(
        'inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition',
        destructive
          ? 'border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
          : 'border-white/10 bg-white/5 text-white/90 hover:bg-white/10 hover:border-white/20',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function IconButton({
  onClick,
  title,
  children,
  active,
  destructive,
  disabled,
}: {
  onClick?: () => void;
  title?: string;
  children: ReactNode;
  active?: boolean;
  destructive?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      disabled={disabled}
      className={cls(
        'h-9 w-9 rounded-lg border flex items-center justify-center transition flex-shrink-0',
        active
          ? 'border-krypt-purple/50 bg-krypt-purple/15 text-white shadow-krypt-glow'
          : destructive
            ? 'border-rose-500/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20 hover:text-rose-100'
            : 'border-white/10 bg-white/5 text-krypt-muted hover:bg-white/10 hover:text-white hover:border-white/20',
        'disabled:cursor-not-allowed disabled:opacity-40',
      )}
    >
      {children}
    </button>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={cls(
        'flex items-start justify-between gap-4 rounded-xl border border-white/10 bg-black/20 px-4 py-3 transition',
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-white/5 hover:border-white/20',
      )}
    >
      <div>
        <div className="text-sm font-semibold text-white">{label}</div>
        {description && <div className="text-xs text-krypt-muted mt-1">{description}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        className={cls(
          'relative h-6 w-11 rounded-full transition flex-shrink-0 mt-0.5',
          checked ? 'bg-krypt-gradient shadow-[0_0_10px_rgba(168,85,247,0.5)]' : 'bg-white/10',
        )}
      >
        <span className={cls('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
    </label>
  );
}

/**
 * Numeric input with a local editing buffer (kryptguidelines §3.6): a
 * controlled value that clamps on every keystroke cannot be cleared — deleting
 * the digits snaps it to `min` and you can never type a fresh number. Keep a
 * string buffer while focused, emit the parsed number live, clamp on blur.
 */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
  className,
  disabled,
}: {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  className?: string;
  disabled?: boolean;
}) {
  const fmt = (v: number): string => (Number.isFinite(v) ? String(v) : '');
  const [text, setText] = useState<string>(() => fmt(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(fmt(value));
  }, [value]);

  const commit = (): void => {
    focused.current = false;
    const raw = text.trim();
    let n = Number(raw);
    if (raw === '' || !Number.isFinite(n)) {
      setText(fmt(value));
      return;
    }
    if (typeof min === 'number') n = Math.max(min, n);
    if (typeof max === 'number') n = Math.min(max, n);
    setText(fmt(n));
    onChange(n);
  };

  return (
    <div className={cls('inline-flex items-center rounded-lg border border-white/10 bg-black/40 overflow-hidden', className)}>
      <input
        type="number"
        value={text}
        disabled={disabled}
        onFocus={() => { focused.current = true; }}
        onBlur={commit}
        onChange={(e) => {
          const raw = e.target.value;
          setText(raw);
          if (raw === '' || raw === '-' || raw === '.' || raw === '-.') return;
          const n = Number(raw);
          if (Number.isFinite(n)) onChange(n);
        }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        min={min}
        max={max}
        step={step}
        className="w-24 bg-transparent px-3 py-2 text-sm font-mono text-white outline-none disabled:opacity-50"
      />
      {suffix && <div className="px-2 text-xs uppercase text-krypt-muted">{suffix}</div>}
    </div>
  );
}

export function TextInput({
  value,
  onChange,
  placeholder,
  className,
  onEnter,
  password,
  disabled,
  mono,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  onEnter?: () => void;
  password?: boolean;
  disabled?: boolean;
  mono?: boolean;
}) {
  return (
    <input
      value={value}
      type={password ? 'password' : 'text'}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) onEnter(); }}
      placeholder={placeholder}
      className={cls(
        'rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white placeholder-krypt-muted/60 outline-none focus:border-krypt-purple/60 transition disabled:opacity-50',
        mono && 'font-mono',
        className,
      )}
    />
  );
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  className,
  disabled,
}: {
  value: T;
  onChange: (next: T) => void;
  options: Array<{ value: T; label: string }>;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as T)}
      className={cls(
        'rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-krypt-purple/60 transition disabled:opacity-50',
        className,
      )}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value} className="bg-krypt-panel text-white">
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Empty({ title, message, action }: { title: string; message?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-6 rounded-2xl border border-dashed border-white/10 bg-black/20">
      <div className="text-sm font-semibold text-white">{title}</div>
      {message && <div className="text-sm text-krypt-muted mt-2 max-w-md">{message}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export type Tone = 'neutral' | 'success' | 'warn' | 'danger' | 'gradient';

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: Tone }) {
  const styles: Record<Tone, string> = {
    neutral: 'border-white/10 bg-white/5 text-krypt-muted',
    success: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300',
    warn: 'border-amber-400/30 bg-amber-500/10 text-amber-300',
    danger: 'border-rose-400/30 bg-rose-500/10 text-rose-300',
    gradient: 'border-krypt-purple/40 bg-krypt-purple/10 text-krypt-pink',
  };
  return (
    <span className={cls('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider', styles[tone])}>
      {children}
    </span>
  );
}

export function SegButton<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: Array<{ value: T; label: string; icon?: ReactNode }>;
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cls('inline-flex rounded-xl border border-white/10 bg-black/30 p-1 gap-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cls(
            'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition',
            value === o.value ? 'bg-krypt-gradient text-white shadow-krypt-glow' : 'text-krypt-muted hover:text-white hover:bg-white/5',
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded bg-black/40 px-1.5 py-0.5 text-[10px] font-mono text-krypt-muted border border-white/10">
      {children}
    </kbd>
  );
}

// ── Poker-specific pieces ────────────────────────────────────────────────

/** A playing card, rendered as a face rather than as text. */
export function CardChip({ card, size = 'md' }: { card: string; size?: 'sm' | 'md' | 'lg' }) {
  const { rank, suit, colour } = splitCard(card);
  const dims = {
    sm: 'h-9 w-7 text-[11px]',
    md: 'h-12 w-9 text-sm',
    lg: 'h-16 w-12 text-lg',
  }[size];
  return (
    <div
      className={cls(
        'inline-flex flex-col items-center justify-center rounded-lg border border-white/15 bg-gradient-to-b from-white/12 to-white/[0.04] font-bold leading-none shadow-krypt-card',
        dims,
        colour,
      )}
    >
      <span>{rank}</span>
      <span className={size === 'sm' ? 'text-[10px]' : 'text-base'}>{suit}</span>
    </div>
  );
}

export function CardRow({ cards, size = 'md', empty }: { cards: string[]; size?: 'sm' | 'md' | 'lg'; empty?: string }) {
  if (cards.length === 0) {
    return <span className="text-xs text-krypt-muted">{empty ?? '—'}</span>;
  }
  return (
    <div className="flex items-center gap-1.5">
      {cards.map((c, i) => (
        <CardChip key={`${c}-${i}`} card={c} size={size} />
      ))}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = 'neutral',
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: Tone;
}) {
  const toneClass: Record<Tone, string> = {
    neutral: 'text-white',
    success: 'text-emerald-300',
    warn: 'text-amber-300',
    danger: 'text-rose-300',
    gradient: 'text-krypt-gradient',
  };
  return (
    <div className="rounded-xl border border-white/10 bg-black/20 px-4 py-3">
      <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-krypt-muted">{label}</div>
      <div className={cls('mt-1 text-xl font-bold font-mono tabular-nums', toneClass[tone])}>{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-krypt-muted">{hint}</div>}
    </div>
  );
}

/** A 0..1 meter. Used for confidence and equity-vs-required. */
export function Meter({ value, tone = 'gradient', marker }: { value: number; tone?: Tone; marker?: number }) {
  const width = `${Math.max(0, Math.min(1, value)) * 100}%`;
  const fill: Record<Tone, string> = {
    neutral: 'bg-white/30',
    success: 'bg-emerald-400',
    warn: 'bg-amber-400',
    danger: 'bg-rose-400',
    gradient: 'bg-krypt-gradient',
  };
  return (
    <div className="relative h-1.5 w-full rounded-full bg-white/10 overflow-visible">
      <div className={cls('h-full rounded-full transition-all duration-300', fill[tone])} style={{ width }} />
      {marker !== undefined && (
        <div
          title="Equity you need to continue"
          className="absolute -top-1 h-3.5 w-0.5 rounded-full bg-white/70"
          style={{ left: `${Math.max(0, Math.min(1, marker)) * 100}%` }}
        />
      )}
    </div>
  );
}
