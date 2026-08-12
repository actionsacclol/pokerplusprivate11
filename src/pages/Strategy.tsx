import { useEffect, useState } from 'react';
import { Card, Page, Section, Select, Badge } from '../components/common';
import { StrategyPanel } from '../components/StrategyPanel';
import { useAppState } from '../state/AppStateProvider';
import { cls, pct } from '../utils/format';

interface RangeView {
  label: string;
  percent: number;
  grid: Array<Array<{ cls: string; weight: number }>>;
  seatOrder: string[];
}

/**
 * The opening charts the engine actually uses, drawn as the 13x13 grid every
 * poker player already reads: pairs on the diagonal, suited above it, offsuit
 * below. Showing the chart rather than hiding it means a recommendation can be
 * checked against the range it came from.
 */
export function Strategy() {
  const { settings, saveSettings } = useAppState();
  const [view, setView] = useState<RangeView | null>(null);
  const [position, setPosition] = useState(settings.heroPosition);

  useEffect(() => {
    let cancelled = false;
    void window.krypt.strategy.openRange(position, settings.seats).then((res) => {
      if (!cancelled && res.ok && res.data) setView(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, [position, settings.seats]);

  const cellTone = (weight: number): string => {
    if (weight >= 0.95) return 'bg-krypt-gradient text-white border-transparent';
    if (weight >= 0.5) return 'bg-krypt-purple/45 text-white border-krypt-purple/30';
    if (weight > 0) return 'bg-krypt-purple/20 text-white/80 border-krypt-purple/20';
    return 'bg-black/30 text-krypt-muted/45 border-white/5';
  };

  return (
    <Page
      title="Strategy"
      subtitle="How it plays, and the preflop charts behind every recommendation."
    >
      <StrategyPanel />

      <Section title="Opening range">
        <Card>
          <div className="flex flex-wrap items-end gap-4 mb-5">
            <div>
              <div className="text-xs text-krypt-muted mb-1.5">Your seat</div>
              <Select
                value={position}
                onChange={(v) => {
                  setPosition(v);
                  void saveSettings({ heroPosition: v });
                }}
                options={(view?.seatOrder ?? ['BTN']).map((p) => ({ value: p, label: p }))}
                className="w-40"
              />
            </div>
            <div className="flex items-center gap-2 pb-2">
              <Badge tone="gradient">{view ? pct(view.percent, 1) : '—'} of hands</Badge>
              {view && <span className="text-xs text-krypt-muted">{view.label}</span>}
            </div>
            <div className="flex-1 min-w-[240px] text-xs text-krypt-muted leading-relaxed pb-1">
              Solid cells are always opened, faded cells are mixes — open them some of the time and fold the rest. The
              engine follows the mix according to your risk setting: Tight only plays the solid cells, Aggro plays most
              of the faded ones.
            </div>
          </div>

          {view && (
            <div className="overflow-auto">
              <div
                className="inline-grid gap-[3px] min-w-max"
                style={{ gridTemplateColumns: 'repeat(13, minmax(0, 1fr))' }}
              >
                {view.grid.map((row, r) =>
                  row.map((cell, c) => (
                    <div
                      key={`${r}-${c}`}
                      title={`${cell.cls} · ${cell.weight > 0 ? pct(cell.weight, 0) : 'fold'}`}
                      className={cls(
                        'h-9 w-9 rounded-md border flex items-center justify-center text-[10px] font-mono font-semibold transition',
                        cellTone(cell.weight),
                      )}
                    >
                      {cell.cls}
                    </div>
                  )),
                )}
              </div>
            </div>
          )}
        </Card>
      </Section>

      <Section title="How the engine decides">
        <div className="grid gap-3 md:grid-cols-2">
          <Card>
            <div className="text-sm font-semibold text-white mb-2">Preflop</div>
            <p className="text-sm text-krypt-muted leading-relaxed">
              Chart lookup by seat and by what has happened in front of you: open, 3-bet, call or fold. Under about
              15 big blinds effective it switches to a jam-or-fold chart instead, because at that depth a 2.5x open
              commits the stack anyway.
            </p>
          </Card>
          <Card>
            <div className="text-sm font-semibold text-white mb-2">Postflop</div>
            <p className="text-sm text-krypt-muted leading-relaxed">
              Your equity is simulated against an estimated opponent range — narrowed by their position, whether they
              took the lead preflop, and how big their bet is. That equity is compared to the price you are being
              offered, then stack depth, outs and implied odds move the line from there.
            </p>
          </Card>
        </div>
      </Section>
    </Page>
  );
}
