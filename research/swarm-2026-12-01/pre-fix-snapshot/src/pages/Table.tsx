import { useState } from 'react';
import { AlertTriangle, Loader2, Minus, Plus, RotateCcw, Sparkles } from 'lucide-react';
import {
  Badge,
  Card,
  CardRow,
  Empty,
  GhostButton,
  Meter,
  Page,
  PrimaryButton,
  Section,
  Stat,
  Switch,
} from '../components/common';
import { RunLog } from '../components/RunLog';
import { useAppState } from '../state/AppStateProvider';
import { useToast } from '../state/ToastProvider';
import { actionTone, amount, bb, cls, fmtAgo, pct } from '../utils/format';

export function Table({ onConnect }: { onConnect: () => void }) {
  const { status, advice, context, setContext, analyse, settings } = useAppState();
  const toast = useToast();
  const [explaining, setExplaining] = useState(false);
  const [explanation, setExplanation] = useState<{ id: string; text: string } | null>(null);

  const explain = async (): Promise<void> => {
    if (!advice) return;
    setExplaining(true);
    try {
      const res = await window.krypt.ai.explain(advice.id);
      if (res.ok && res.data) {
        setExplanation({ id: advice.id, text: res.data });
        toast.success('Explanation ready.');
      } else {
        toast.error(res.message);
      }
    } finally {
      setExplaining(false);
    }
  };

  if (!status.connected) {
    return (
      <Page title="Table" subtitle="Read the table, solve the spot, act.">
        <Empty
          title="Not connected to a table yet"
          message="The app reads the poker client's own values over the browser, so there is nothing to calibrate and nothing to teach it about your screen. Launch the browser, sign in, sit at a table and connect."
          action={<PrimaryButton onClick={onConnect}>Go to Browser</PrimaryButton>}
        />
      </Page>
    );
  }

  const d = advice?.decision;
  const read = advice?.read;
  const tone = d ? actionTone(d.action) : 'neutral';
  const currentExplanation = explanation && advice && explanation.id === advice.id ? explanation.text : null;

  return (
    <Page
      title="Table"
      subtitle={
        status.listening
          ? `Listening — press ${settings.analyseHotkey} at the table${settings.autoWatch ? ', or let auto-watch do it' : ''}.`
          : 'Press Start listening, then use the hotkey while the poker client has focus.'
      }
      actions={
        <PrimaryButton onClick={() => void analyse()} disabled={status.analysing}>
          {status.analysing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Analyse now
        </PrimaryButton>
      }
    >
      {!d && (
        <Empty
          title="No hand read yet"
          message={`Bring the poker table up and press ${settings.analyseHotkey}. The recommendation appears here and on the HUD overlay.`}
        />
      )}

      {d && read && (
        <>
          {/* ── The call ───────────────────────────────────────────────── */}
          <Card className="mb-6 relative overflow-hidden">
            <div className="pointer-events-none absolute inset-0 bg-krypt-radial opacity-60" />
            <div className="relative flex items-start gap-6 flex-wrap">
              <div className="min-w-[190px]">
                <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-krypt-muted">
                  {d.street}
                </div>
                <div
                  className={cls(
                    'mt-1 text-5xl font-bold tracking-tight leading-none',
                    tone === 'success' && 'text-emerald-300',
                    tone === 'danger' && 'text-rose-300',
                    tone === 'gradient' && 'text-krypt-gradient',
                    tone === 'neutral' && 'text-white',
                    tone === 'warn' && 'text-amber-300',
                  )}
                >
                  {d.action}
                </div>
                {d.sizeBB > 0 && d.action !== 'CALL' && (
                  <div className="mt-1 text-xl font-mono text-white/80">{d.sizeBB}bb</div>
                )}
                {d.action === 'CALL' && d.toCallBB > 0 && (
                  <div className="mt-1 text-xl font-mono text-white/80">{d.toCallBB.toFixed(1)}bb</div>
                )}
                <div
                  className={cls(
                    'mt-3 rounded-lg border px-3 py-2 text-sm font-semibold',
                    d.sizing.preset
                      ? 'border-amber-400/40 bg-amber-500/10 text-amber-200'
                      : 'border-white/10 bg-black/25 text-white/80',
                  )}
                >
                  {d.sizing.instruction}
                </div>
              </div>

              <div className="flex-1 min-w-[260px]">
                <div className="flex items-center gap-4 flex-wrap">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-krypt-muted mb-1.5">
                      Your hand
                    </div>
                    <CardRow cards={d.heroCards} size="lg" />
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-krypt-muted mb-1.5">
                      Board
                    </div>
                    <CardRow cards={d.boardCards} size="lg" empty="Preflop" />
                  </div>
                </div>
                <div className="mt-3 text-sm font-semibold text-white">{d.handLabel}</div>
              </div>

              <div className="w-[210px]">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.18em] text-krypt-muted">
                  <span>Confidence</span>
                  <span className="font-mono">{pct(d.confidence, 0)}</span>
                </div>
                <Meter
                  value={d.confidence}
                  tone={d.confidence > 0.8 ? 'success' : d.confidence > 0.6 ? 'warn' : 'danger'}
                />
                <div className="mt-3 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.18em] text-krypt-muted">
                  <span>Equity vs required</span>
                  <span className="font-mono">{pct(d.equity, 1)}</span>
                </div>
                <Meter
                  value={d.equity}
                  marker={d.requiredEquity > 0 ? d.requiredEquity : undefined}
                  tone={d.equity >= d.requiredEquity ? 'success' : 'danger'}
                />
                <div className="mt-1.5 text-[11px] text-krypt-muted">
                  {d.requiredEquity > 0 ? `Need ${pct(d.requiredEquity, 0)} to continue` : 'No bet to face'}
                </div>
              </div>
            </div>

            <div className="relative mt-5 flex items-center gap-2 flex-wrap">
              {read.heroPosition && <Badge tone="gradient">{read.heroPosition}</Badge>}
              {read.turn === 'ours' && <Badge tone="success">Your turn</Badge>}
              {read.turn === 'theirs' && <Badge tone="warn">Not your turn</Badge>}
              {read.liveVillains !== null && <Badge tone="neutral">{read.liveVillains} opponent{read.liveVillains === 1 ? '' : 's'}</Badge>}
              <Badge tone={d.exact ? 'success' : 'neutral'}>{d.exact ? 'Exact' : `${d.ms}ms sim`}</Badge>
              <Badge tone="neutral">vs {pct(d.villainRangePercent, 0)} range</Badge>
              {d.outs > 0 && <Badge tone="gradient">{d.outs} outs</Badge>}
              <Badge tone={d.ev >= 0 ? 'success' : 'danger'}>EV {bb(d.ev)}</Badge>
              <span className="text-[11px] text-krypt-muted ml-auto">{fmtAgo(advice.at)}</span>
            </div>
          </Card>

          {/* ── Why ────────────────────────────────────────────────────── */}
          <Section
            title="Why"
            actions={
              <GhostButton onClick={() => void explain()} disabled={explaining}>
                {explaining ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                Explain in plain English
              </GhostButton>
            }
          >
            <Card>
              <ul className="space-y-2">
                {d.reasons.map((r, i) => (
                  <li key={i} className="flex gap-2.5 text-sm text-white/85 leading-relaxed">
                    <span className="mt-1.5 h-1 w-1 rounded-full bg-krypt-purple flex-shrink-0" />
                    {r}
                  </li>
                ))}
              </ul>
              {currentExplanation && (
                <div className="mt-4 rounded-xl border border-krypt-purple/30 bg-krypt-purple/[0.07] px-4 py-3 text-sm text-white/90 leading-relaxed animate-fade-in">
                  {currentExplanation}
                </div>
              )}
              {d.alternatives.length > 0 && (
                <div className="mt-4 pt-4 border-t border-white/5">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-krypt-muted mb-2">
                    Alternatives
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {d.alternatives.map((a, i) => (
                      <div
                        key={i}
                        className="rounded-lg border border-white/10 bg-black/25 px-3 py-1.5 text-xs text-krypt-muted"
                      >
                        <span className="font-semibold text-white/85">{a.action}</span>
                        {a.sizeBB > 0 && <span className="font-mono"> {a.sizeBB}bb</span>}
                        <span className="font-mono"> · {bb(a.ev)}</span>
                        {a.note && <span> — {a.note}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </Section>

          {/* ── The numbers ────────────────────────────────────────────── */}
          <Section title="The spot">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Stat label="Pot" value={amount(d.potBB)} />
              <Stat label="To call" value={amount(d.toCallBB)} />
              <Stat label="Your stack" value={amount(d.stackBB)} />
              <Stat label="SPR" value={d.spr >= 999 ? '∞' : d.spr.toFixed(1)} hint="Stack to pot" />
            </div>
          </Section>

          {read.warnings.length > 0 && (
            <Section title="Read warnings">
              <Card className="border-amber-400/25 bg-amber-500/[0.06]">
                <ul className="space-y-1.5">
                  {read.warnings.map((w, i) => (
                    <li key={i} className="flex gap-2.5 text-sm text-amber-200/90">
                      <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                      {w}
                    </li>
                  ))}
                </ul>
              </Card>
            </Section>
          )}
        </>
      )}

      <RunLog />

      {/* ── Hand context ─────────────────────────────────────────────── */}
      <Section
        title="Hand context"
        description="Your seat, the opponent count, who raised and whether it was a 3-bet all come off the table itself. These are overrides, for the rare read that comes back wrong — they reset when you press Reset, not between hands."

        actions={
          <GhostButton
            onClick={() => {
              void window.krypt.engine.resetContext().then(() => void setContext({}));
            }}
          >
            <RotateCcw className="h-4 w-4" />
            Reset
          </GhostButton>
        }
      >
        <div className="grid gap-3 md:grid-cols-2">
          <Card className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-white">Opponents in the hand</div>
              <div className="text-xs text-krypt-muted mt-1">
                Overridden automatically when you calibrate per-seat stacks.
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => void setContext({ villains: Math.max(1, context.villains - 1) })}
                className="h-8 w-8 rounded-lg border border-white/10 bg-white/5 flex items-center justify-center hover:bg-white/10 transition"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-8 text-center text-lg font-bold font-mono">{context.villains}</span>
              <button
                onClick={() => void setContext({ villains: Math.min(8, context.villains + 1) })}
                className="h-8 w-8 rounded-lg border border-white/10 bg-white/5 flex items-center justify-center hover:bg-white/10 transition"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </Card>

          <div className="grid gap-3">
            <Switch
              label="Facing a 3-bet"
              description="Preflop only — switches to the 4-bet/call chart."
              checked={context.facingThreeBet}
              onChange={(v) => void setContext({ facingThreeBet: v })}
            />
            <Switch
              label="They raised, not just bet"
              description="Narrows the range the equity is solved against."
              checked={context.villainRaised}
              onChange={(v) => void setContext({ villainRaised: v })}
            />
          </div>
        </div>
      </Section>
    </Page>
  );
}
