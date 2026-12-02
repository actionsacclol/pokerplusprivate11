import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, FlaskConical, Play, Square } from 'lucide-react';
import type { BankrollStats, HeroConfig, SimStats, DuplicateStats } from '@shared/sim';
import { Simulation, bankroll as runBankroll } from '@shared/sim';
import type { RiskStyle } from '@shared/types';
import { Badge, Card, GhostButton, NumberInput, Page, PrimaryButton, Section, SegButton, Select, Stat } from '../components/common';
import { useAppState } from '../state/AppStateProvider';
import { useToast } from '../state/ToastProvider';
import { cls } from '../utils/format';
import type { RunSummary, WorkerReply, WorkerRequest } from '../workers/sim.worker';

type Seats = 'pool' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
const STAKES = ['0.01/0.02', '0.05/0.1', '0.1/0.2', '0.25/0.5', '0.5/1'] as const;
const STYLES: Array<{ value: RiskStyle; label: string }> = [
  { value: 'conservative', label: 'Tight' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'aggressive', label: 'Aggressive' },
];

interface HeroForm {
  style: RiskStyle;
  bluff: number;
}

const f1 = (x: number): string => (Number.isFinite(x) ? x.toFixed(1) : '—');
const pct = (x: number): string => `${(x * 100).toFixed(1)}%`;
const heroConfig = (h: HeroForm, label: string): HeroConfig => ({
  label,
  style: h.style,
  bluff: { enabled: h.bluff > 0, level: Math.max(1, Math.min(10, h.bluff || 1)) },
  simIterations: 3000,
});

/**
 * The in-house table: the shipping engine plays whole hands against opponents
 * sampled from the fleet's measured population, with the same cards dealt to
 * two strategies when a comparison is asked for. Runs in a worker so the app
 * stays usable; falls back to stepping on this thread if a worker cannot be
 * made.
 */
export function Lab() {
  const { settings } = useAppState();
  const toast = useToast();
  const [stake, setStake] = useState<(typeof STAKES)[number]>('0.05/0.1');
  const [seats, setSeats] = useState<Seats>('pool');
  const [hands, setHands] = useState(2000);
  const [buyIn, setBuyIn] = useState(100);
  const [seed, setSeed] = useState(1);
  const [heroA, setHeroA] = useState<HeroForm>({ style: settings.style, bluff: settings.autopilot.bluff.enabled ? settings.autopilot.bluff.level : 0 });
  const [compare, setCompare] = useState(false);
  const [heroB, setHeroB] = useState<HeroForm>({ style: 'aggressive', bluff: 0 });
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [bank, setBank] = useState({ bankrollBB: 2000, sessions: 100, handsPerSession: 300, stopLossBB: 100, stopWinBB: 200 });
  const [bankStats, setBankStats] = useState<BankrollStats | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestId = useRef(0);
  const inlineCancel = useRef(false);

  useEffect(() => () => workerRef.current?.terminate(), []);

  const worker = useCallback((): Worker | null => {
    if (workerRef.current) return workerRef.current;
    try {
      const w = new Worker(new URL('../workers/sim.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = w;
      return w;
    } catch {
      return null;
    }
  }, []);

  const cfgFor = () => ({
    hands,
    seats: seats === 'pool' ? ('pool' as const) : Number(seats),
    stake,
    hero: heroConfig(heroA, 'A'),
    heroB: compare ? heroConfig(heroB, 'B') : undefined,
    buyInBB: buyIn,
    villainStacks: 'pool' as const,
    seed,
  });

  const run = async (): Promise<void> => {
    if (running) return;
    setRunning(true);
    setSummary(null);
    setBankStats(null);
    setProgress({ done: 0, total: hands });
    const id = ++requestId.current;
    const cfg = cfgFor();
    const w = worker();
    if (w) {
      const onMessage = (ev: MessageEvent<WorkerReply>): void => {
        const m = ev.data;
        if ('id' in m && m.id !== id) return;
        if (m.type === 'progress') setProgress({ done: m.done, total: m.total });
        else if (m.type === 'result') {
          setSummary(m.summary);
          setRunning(false);
          w.removeEventListener('message', onMessage);
        } else if (m.type === 'cancelled' || m.type === 'error') {
          if (m.type === 'error') toast.error(m.message);
          setRunning(false);
          w.removeEventListener('message', onMessage);
        }
      };
      w.addEventListener('message', onMessage);
      const req: WorkerRequest = { type: 'run', id, cfg };
      w.postMessage(req);
      return;
    }
    // No worker: step on this thread, yielding between batches.
    inlineCancel.current = false;
    const sim = new Simulation(cfg);
    const tick = (): void => {
      if (inlineCancel.current) {
        setRunning(false);
        return;
      }
      const done = sim.step(10);
      setProgress({ done: sim.done, total: sim.total });
      if (done) {
        const r = sim.result();
        setSummary({ stats: r.stats, statsB: r.statsB, duplicate: r.duplicate, results: r.hands.map((h) => h.result), resultsB: r.handsB?.map((h) => h.result), poolSize: r.poolSize });
        setRunning(false);
      } else setTimeout(tick, 0);
    };
    setTimeout(tick, 0);
  };

  const stop = (): void => {
    inlineCancel.current = true;
    const req: WorkerRequest = { type: 'cancel' };
    workerRef.current?.postMessage(req);
  };

  const runBank = (): void => {
    if (!summary) return;
    const cfg = { results: summary.results, buyInBB: buyIn, paths: 2000, seed, ...bank };
    const w = worker();
    if (w) {
      const id = ++requestId.current;
      const onMessage = (ev: MessageEvent<WorkerReply>): void => {
        const m = ev.data;
        if (m.type === 'bankroll' && m.id === id) {
          setBankStats(m.stats);
          w.removeEventListener('message', onMessage);
        }
      };
      w.addEventListener('message', onMessage);
      const req: WorkerRequest = { type: 'bankroll', id, cfg };
      w.postMessage(req);
    } else setBankStats(runBankroll(cfg));
  };

  const heroForm = (h: HeroForm, set: (next: HeroForm) => void, label: string) => (
    <Card>
      <div className="mb-2 text-xs font-semibold text-white">Strategy {label}</div>
      <div className="flex flex-wrap items-center gap-3">
        <SegButton options={STYLES} value={h.style} onChange={(style) => set({ ...h, style })} />
        <div className="flex items-center gap-2 text-sm text-krypt-muted">
          Bluff dial
          <NumberInput value={h.bluff} min={0} max={10} step={1} onChange={(bluff) => set({ ...h, bluff })} className="w-20" />
          <span className="text-[11px]">0 = off</span>
        </div>
      </div>
    </Card>
  );

  const statsBlock = (label: string, s: SimStats) => {
    // Never green. A winrate here is not something to feel good about — see
    // the banner at the top — so a losing run is flagged and a winning one is
    // shown plain, with the caveat attached to the number itself.
    const tone = s.bb100 + s.ci95 < 0 ? 'danger' : 'warn';
    const mix = Object.entries(s.postflopMix)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${((v / Math.max(1, s.postflopDecisions)) * 100).toFixed(0)}%`)
      .join(' · ');
    return (
      <div>
        <div className="mb-2 text-xs font-semibold text-white">{label}</div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Simulated winrate"
            value={`${f1(s.bb100)} bb/100`}
            hint={`±${f1(s.ci95)} over ${s.hands} hands — reads high, see the warning above`}
            tone={tone}
          />
          <Stat label="Net" value={`${f1(s.netBB)}bb`} hint={`sd ${f1(s.sd)} bb/hand`} />
          <Stat label="VPIP / PFR" value={`${pct(s.vpip)} / ${pct(s.pfr)}`} hint={`showdown ${pct(s.showdownRate)}`} />
          <Stat
            label="Stack-offs"
            value={`${s.stackoffs.n} · won ${s.stackoffs.won}`}
            hint={`${f1(s.stackoffs.net)}bb; the rest ran ${f1(s.nonStackoff.bb100)} bb/100`}
            tone={s.stackoffs.net >= 0 ? 'success' : 'danger'}
          />
        </div>
        <p className="mt-2 text-[11px] text-krypt-muted">
          Postflop: {mix}. Villains folded to a heads-up bet{' '}
          {Object.entries(s.foldToHeroBet)
            .map(([k, g]) => `${k} ${g.n ? ((g.folded / g.n) * 100).toFixed(0) : '—'}%`)
            .join(', ') || 'never tested'}
          . Gave up after seeing a flop {s.giveUp.n} times for {f1(s.giveUp.net)}bb.
        </p>
      </div>
    );
  };

  const duplicateBlock = (d: DuplicateStats) => {
    const resolved = d.diffCI95 < Math.abs(d.diffBB100);
    const bBetter = d.diffBB100 > 0;
    return (
      <Card className={cls('border', resolved ? (bBetter ? 'border-emerald-400/30' : 'border-rose-400/30') : 'border-white/10')}>
        <div className="flex items-center gap-2">
          <Badge tone={resolved ? (bBetter ? 'success' : 'danger') : 'neutral'}>{resolved ? 'resolved' : 'not resolved'}</Badge>
          <span className="text-sm text-white">
            B − A = {f1(d.diffBB100)} ±{f1(d.diffCI95)} bb/100 over {d.n} duplicate deals
          </span>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-krypt-muted">
          Same cards, same opponents, same coin flips, played by each strategy in turn: B did better on {d.bWins} deals, A on {d.aWins}, the
          rest were identical.{' '}
          {resolved
            ? 'The difference clears its own error bar — this many deals were enough to tell them apart.'
            : 'The error bar still covers zero. More deals, or a bigger difference between the two, is needed before either is preferred.'}
        </p>
      </Card>
    );
  };

  return (
    <Page title="Lab" subtitle="The in-house table: play the engine against the pool it actually faces, without the pool.">
      {/* The one thing a user must not take away from this page is a number.
          Measured against the fleet, the simulated pool pays off big hands
          more than the real one — the bot wins about 72% of simulated
          stack-offs against 58% at real tables — so single-strategy winrates
          read tens of bb/100 high. Loud, amber, and first. */}
      <Card className="mb-6 border-amber-400/40 bg-amber-400/10">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
          <div>
            <div className="text-sm font-semibold text-amber-200">The winrate on this page is not a prediction of what you will win.</div>
            <p className="mt-1 text-[12px] leading-relaxed text-amber-100/80">
              The simulated opponents pay off big hands more than real players do, so a single strategy reads tens of bb/100 higher here than
              it runs at the tables.
            </p>
          </div>
        </div>
      </Card>

      <Section title="What this is" description="A simulator built from the fleet's own numbers. Read this before believing one of its numbers.">
        <Card>
          <p className="text-[11px] leading-relaxed text-krypt-muted">
            Every hand is played by the same engine that plays for you, against opponents sampled from the real players the fleet has
            recorded at that stake — their VPIP, PFR, 3-bet, c-bet and fold-to-c-bet frequencies, applied literally. Calibrated against the
            2026-09-01 fleet round, it reproduces the small-pot game closely: how often villains fold to a bet, what it costs to open and
            miss, how often a flop is given up. It pays off big hands more generously than the real pool does, so absolute winrates read
            high.
          </p>
          <p className="mt-2 text-[11px] leading-relaxed text-krypt-muted">
            Use it to compare two settings on duplicate deals — the same cards to both — where the deck's luck cancels and a few thousand
            deals say what tens of thousands of live hands would. Do not bank the winrate it prints for a single strategy.
          </p>
        </Card>
      </Section>

      <Section title="Table">
        <Card className="flex flex-wrap items-end gap-4">
          <label className="text-sm text-krypt-muted">
            Stake
            <div className="mt-1">
              <Select value={stake} onChange={setStake} options={STAKES.map((s) => ({ value: s, label: s }))} />
            </div>
          </label>
          <label className="text-sm text-krypt-muted">
            Players
            <div className="mt-1">
              <Select
                value={seats}
                onChange={setSeats}
                options={[{ value: 'pool', label: 'As the fleet finds them' }, ...(['2', '3', '4', '5', '6', '7', '8', '9'] as Seats[]).map((s) => ({ value: s, label: `${s}-handed` }))]}
              />
            </div>
          </label>
          <label className="text-sm text-krypt-muted">
            Hands
            <div className="mt-1">
              <NumberInput value={hands} min={100} max={20000} step={100} onChange={setHands} className="w-28" />
            </div>
          </label>
          <label className="text-sm text-krypt-muted">
            Buy-in
            <div className="mt-1">
              <NumberInput value={buyIn} min={10} max={300} step={5} suffix="bb" onChange={setBuyIn} className="w-28" />
            </div>
          </label>
          <label className="text-sm text-krypt-muted">
            Seed
            <div className="mt-1">
              <NumberInput value={seed} min={1} max={999999} step={1} onChange={setSeed} className="w-28" />
            </div>
          </label>
        </Card>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {heroForm(heroA, setHeroA, 'A')}
          <div>
            {compare ? (
              heroForm(heroB, setHeroB, 'B')
            ) : (
              <Card className="flex h-full items-center justify-between">
                <span className="text-sm text-krypt-muted">Compare against a second strategy on the same deals.</span>
                <GhostButton onClick={() => setCompare(true)}>Add strategy B</GhostButton>
              </Card>
            )}
            {compare && (
              <div className="mt-2">
                <GhostButton onClick={() => setCompare(false)}>Remove B</GhostButton>
              </div>
            )}
          </div>
        </div>
        <div className="mt-3 flex items-center gap-3">
          {running ? (
            <GhostButton onClick={stop}>
              <Square className="h-4 w-4" />
              Stop
            </GhostButton>
          ) : (
            <PrimaryButton onClick={() => void run()}>
              <Play className="h-4 w-4" />
              Run {compare ? `${hands} duplicate deals` : `${hands} hands`}
            </PrimaryButton>
          )}
          {progress && (
            <div className="flex-1">
              <div className="h-2 overflow-hidden rounded-full bg-black/40">
                <div className="h-2 bg-krypt-gradient transition-all" style={{ width: `${(100 * progress.done) / Math.max(1, progress.total)}%` }} />
              </div>
              <div className="mt-1 text-[11px] text-krypt-muted">
                {progress.done}/{progress.total} hands{running ? '' : ' — done'}
              </div>
            </div>
          )}
        </div>
      </Section>

      {summary && (
        <Section title="Result" description={`${summary.poolSize} measured players in the ${stake} pool.`}>
          <Card className="space-y-5">
            {statsBlock(compare ? 'Strategy A' : 'Strategy', summary.stats)}
            {summary.statsB && statsBlock('Strategy B', summary.statsB)}
          </Card>
          {summary.duplicate && <div className="mt-3">{duplicateBlock(summary.duplicate)}</div>}
          <Card className="mt-3">
            <div className="mb-2 text-xs font-semibold text-white">Where the money went (strategy {compare ? 'A' : ''}, hands that were not stack-offs)</div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead className="text-krypt-muted">
                  <tr>
                    <th className="py-1 text-left font-normal">hand class</th>
                    <th className="py-1 text-right font-normal">hands</th>
                    <th className="py-1 text-right font-normal">net bb</th>
                    <th className="py-1 text-right font-normal">bb/100</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(summary.stats.classes)
                    .sort((a, b) => a[1].net - b[1].net)
                    .map(([k, s]) => (
                      <tr key={k} className="border-t border-white/5 text-white/85">
                        <td className="py-1">{k}</td>
                        <td className="py-1 text-right">{s.n}</td>
                        <td className={cls('py-1 text-right', s.net < 0 ? 'text-rose-300' : 'text-emerald-300')}>{f1(s.net)}</td>
                        <td className="py-1 text-right">{f1(s.bb100)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Card>
        </Section>
      )}

      {summary && (
        <Section title="Bankroll" description="Bootstrapped from this run's per-hand results: sessions with your stops, many times over.">
          <Card className="flex flex-wrap items-end gap-4">
            {(
              [
                ['Bankroll', 'bankrollBB', 100, 100000, 100, 'bb'],
                ['Sessions', 'sessions', 1, 1000, 10, ''],
                ['Hands / session', 'handsPerSession', 20, 2000, 20, ''],
                ['Stop-loss', 'stopLossBB', 0, 1000, 10, 'bb'],
                ['Stop-win', 'stopWinBB', 0, 2000, 10, 'bb'],
              ] as const
            ).map(([label, key, min, max, step, suffix]) => (
              <label key={key} className="text-sm text-krypt-muted">
                {label}
                <div className="mt-1">
                  <NumberInput value={bank[key]} min={min} max={max} step={step} suffix={suffix || undefined} onChange={(v) => setBank({ ...bank, [key]: v })} className="w-28" />
                </div>
              </label>
            ))}
            <GhostButton onClick={runBank}>
              <FlaskConical className="h-4 w-4" />
              Run 2,000 bankroll paths
            </GhostButton>
          </Card>
          {bankStats && (
            <Card className="mt-3">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="Risk of ruin" value={pct(bankStats.ruin)} hint="paths that could not afford the next buy-in" tone={bankStats.ruin > 0.05 ? 'danger' : 'success'} />
                <Stat label="Final bankroll" value={`${f1(bankStats.p50)}bb`} hint={`p5 ${f1(bankStats.p5)} · p95 ${f1(bankStats.p95)} · mean ${f1(bankStats.meanFinal)}`} />
                <Stat label="Worst drawdown" value={`${f1(bankStats.meanMaxDrawdown)}bb`} hint={`p95 ${f1(bankStats.p95MaxDrawdown)}bb`} />
                <Stat label="Per session" value={`${f1(bankStats.meanSessionNet)}bb`} hint={`${f1(bankStats.meanSessionHands)} hands played; ${f1(bankStats.bb100)} bb/100`} />
              </div>
            </Card>
          )}
        </Section>
      )}
    </Page>
  );
}
