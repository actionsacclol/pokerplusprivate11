/**
 * One session's log, summarised the way the fleet reports read it.
 *
 * Two questions get asked of poker data and they need very different sample
 * sizes. "Is the strategy profitable" is a mean buried in enormous variance —
 * the per-hand standard deviation on this engine is about 8.5 bb, so a
 * ±25 bb/100 verdict needs some 4,400 hands. "Is the machine doing what it
 * was told" is a question about proportions and it answers almost at once.
 * The report carries both and labels which is which, so a hot streak is not
 * read as evidence.
 *
 * Pure: takes the parsed lines of session.jsonl in order. Joins use the same
 * rules the analysis scripts use — decisions between two `hand` boundaries
 * belong to the hand that closes them, and a villain ledger is only trusted
 * on hands where the award was seen and every seat was readable.
 */

type Ev = Record<string, unknown>;

export interface SessionReport {
  session: {
    id: string | null;
    startedAt: number | null;
    appVersion: string | null;
    strategyHash: string | null;
    strategyPack: string | null;
    profile: unknown;
    tuning: unknown;
    useOpponentReads: boolean | null;
    stake: unknown;
    stop: { kind: string | null; message: string | null } | null;
  };
  hero: {
    hands: number;
    netBB: number;
    bb100: number | null;
    /** Per-hand standard deviation and the 95% interval on the bb/100 figure. */
    sdPerHand: number | null;
    ci95: number | null;
    wonHands: number;
    lostHands: number;
    rebuysBB: number;
    rebuys: number;
    stackoffs: { hands: number; netBB: number };
    biggest: Array<{ hand: number; resultBB: number; committedBB: number }>;
    accountingDrift: number | null;
  };
  decisions: {
    total: number;
    byStreet: Record<string, Record<string, number>>;
    preflop: { hands: number; vpip: number | null; pfr: number | null; foldToRaise: number | null };
    byPosition: Record<string, { hands: number; netBB: number; bb100: number }>;
    byHandClass: Record<string, { hands: number; netBB: number }>;
    meanEquityOnCalls: number | null;
    mixedActions: number;
    skipped: number;
  };
  table: {
    handsSeen: number;
    rakeBB: number;
    rakeHands: number;
    rakeBB100: number | null;
    showdownsSeen: number;
    ledger: Array<{ name: string; hands: number; netBB: number; showdowns: number }>;
    meanDealtIn: number | null;
  };
  notes: string[];
}

function num(v: unknown, d = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
}
function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}
function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function summariseSession(events: Ev[]): SessionReport {
  const start = events.find((e) => e.kind === 'session-start') ?? null;
  const stop = events.find((e) => e.kind === 'stop') ?? null;
  const end = events.find((e) => e.kind === 'session-end') ?? null;

  // ── Hero hands, with the decisions that led to each ─────────────────────
  const hands: Array<{ n: number; resultBB: number; committedBB: number; stackBB: number; decisions: Ev[] }> = [];
  let pending: Ev[] = [];
  let rebuysBB = 0;
  let rebuys = 0;
  let mixed = 0;
  let skipped = 0;
  let netBB = 0;
  let drift: number | null = null;
  for (const e of events) {
    switch (e.kind) {
      case 'decision':
        pending.push(e);
        break;
      case 'action':
        if (e.mixed === true) mixed++;
        break;
      case 'skip':
        skipped++;
        break;
      case 'rebuy':
        rebuysBB += num(e.addedBB);
        rebuys++;
        break;
      case 'observation':
        if (e.what === 'accounting-drift') drift = num(e.driftBB);
        break;
      case 'hand':
        hands.push({ n: num(e.n), resultBB: num(e.resultBB), committedBB: num(e.heroCommittedBB), stackBB: num(e.stackBB), decisions: pending });
        netBB = num(e.netBB, netBB);
        pending = [];
        break;
      default:
        break;
    }
  }

  const n = hands.length;
  const results = hands.map((h) => h.resultBB);
  const sum = results.reduce((a, b) => a + b, 0);
  const mean = n ? sum / n : 0;
  const variance = n > 1 ? results.reduce((a, r) => a + (r - mean) ** 2, 0) / (n - 1) : 0;
  const sd = n > 1 ? Math.sqrt(variance) : null;
  const bb100 = n ? r2((sum / n) * 100) : null;
  const ci95 = sd !== null && n ? r2((1.96 * sd * 100) / Math.sqrt(n)) : null;

  // A stack-off is the hand's commitment reaching the gate's own trigger:
  // 40% of the starting stack and at least 25bb, the numbers in decision.ts.
  let stackoffHands = 0;
  let stackoffNet = 0;
  for (const h of hands) {
    const start = h.stackBB - h.resultBB;
    if (h.committedBB >= 25 && start > 0 && h.committedBB >= 0.4 * start) {
      stackoffHands++;
      stackoffNet += h.resultBB;
    }
  }
  const biggest = [...hands]
    .sort((a, b) => Math.abs(b.resultBB) - Math.abs(a.resultBB))
    .slice(0, 6)
    .map((h) => ({ hand: h.n, resultBB: r2(h.resultBB), committedBB: r2(h.committedBB) }));

  // ── Decisions ───────────────────────────────────────────────────────────
  const byStreet: Record<string, Record<string, number>> = {};
  let total = 0;
  let pfHands = 0;
  let vpipHands = 0;
  let pfrHands = 0;
  let facedRaise = 0;
  let foldedToRaise = 0;
  const byPosition: Record<string, { hands: number; netBB: number; bb100: number }> = {};
  const byHandClass: Record<string, { hands: number; netBB: number }> = {};
  let callEq = 0;
  let calls = 0;
  for (const h of hands) {
    let firstPf: Ev | null = null;
    for (const d of h.decisions) {
      total++;
      const street = str(d.street) ?? 'preflop';
      const action = str(d.action) ?? '?';
      byStreet[street] = byStreet[street] ?? {};
      byStreet[street][action] = (byStreet[street][action] ?? 0) + 1;
      if (street === 'preflop' && !firstPf) firstPf = d;
      if (action === 'CALL' && typeof d.equity === 'number') {
        callEq += d.equity;
        calls++;
      }
    }
    if (firstPf) {
      pfHands++;
      const a = str(firstPf.action);
      const facing = firstPf.facingPreflopRaise === true;
      if (a === 'RAISE' || a === 'ALL-IN') {
        vpipHands++;
        pfrHands++;
      } else if (a === 'CALL') vpipHands++;
      if (facing) {
        facedRaise++;
        if (a === 'FOLD') foldedToRaise++;
      }
      const pos = str(firstPf.position) ?? '?';
      byPosition[pos] = byPosition[pos] ?? { hands: 0, netBB: 0, bb100: 0 };
      byPosition[pos].hands++;
      byPosition[pos].netBB = r2(byPosition[pos].netBB + h.resultBB);
    }
    const last = h.decisions[h.decisions.length - 1];
    const label = last ? str(last.handLabel) : null;
    if (label) {
      const cls = label.split(/[,+(]/)[0].trim();
      byHandClass[cls] = byHandClass[cls] ?? { hands: 0, netBB: 0 };
      byHandClass[cls].hands++;
      byHandClass[cls].netBB = r2(byHandClass[cls].netBB + h.resultBB);
    }
  }
  for (const p of Object.values(byPosition)) p.bb100 = p.hands ? r2((p.netBB / p.hands) * 100) : 0;

  // ── Everybody's hand history ────────────────────────────────────────────
  let handsSeen = 0;
  let rakeBB = 0;
  let rakeHands = 0;
  let showdowns = 0;
  let dealtSum = 0;
  let dealtN = 0;
  const ledger = new Map<string, { hands: number; netBB: number; showdowns: number }>();
  for (const e of events) {
    if (e.kind === 'cards') {
      showdowns++;
      const name = str(e.name);
      if (name) {
        const l = ledger.get(name) ?? { hands: 0, netBB: 0, showdowns: 0 };
        l.showdowns++;
        ledger.set(name, l);
      }
    }
    if (e.kind === 'hand-start' && Array.isArray(e.seats)) {
      dealtSum += (e.seats as unknown[]).length;
      dealtN++;
    }
    if (e.kind !== 'hand-end') continue;
    handsSeen++;
    const rake = e.rakeBB;
    // Only hands where the award was seen and every seat read both ends give
    // a ledger that sums to minus the rake; anything else is a partial read.
    if (typeof rake !== 'number') continue;
    rakeBB += rake;
    rakeHands++;
    for (const r of (e.results as Array<{ name?: unknown; deltaBB?: unknown }>) ?? []) {
      const name = str(r.name);
      if (!name || typeof r.deltaBB !== 'number') continue;
      const l = ledger.get(name) ?? { hands: 0, netBB: 0, showdowns: 0 };
      l.hands++;
      l.netBB = r2(l.netBB + r.deltaBB);
      ledger.set(name, l);
    }
  }

  const notes: string[] = [];
  if (n && n < 500) notes.push(`${n} hands: the win rate is not a measurement at this size (95% interval ±${ci95 ?? '?'} bb/100). The proportions are.`);
  if (rebuys) notes.push(`${rebuys} rebuy/top-up event(s) totalling ${r2(rebuysBB)}bb were kept out of the results.`);
  if (drift !== null && Math.abs(drift) > 1) notes.push(`Accounting drift of ${drift}bb was recorded — do not trust this session's totals.`);
  if (stackoffHands) notes.push(`${stackoffHands} stack-off hand(s) net ${r2(stackoffNet)}bb of the ${r2(sum)}bb total.`);
  if (rakeHands) notes.push(`Rake is measured on ${rakeHands} of ${handsSeen} table hands; the ledger only counts those.`);

  const startRaw = start as Ev | null;
  return {
    session: {
      id: str(startRaw?.sessionId) ?? str(startRaw?.id) ?? null,
      startedAt: startRaw ? num(startRaw.at, 0) || null : null,
      appVersion: str(startRaw?.appVersion),
      strategyHash: str(startRaw?.strategyHash),
      strategyPack: str(startRaw?.strategyPack),
      profile: startRaw?.profile ?? startRaw?.activeProfileId ?? null,
      tuning: startRaw?.tuning ?? null,
      useOpponentReads: typeof startRaw?.useOpponentReads === 'boolean' ? startRaw.useOpponentReads : null,
      stake: startRaw?.stake ?? startRaw?.blinds ?? null,
      stop: stop || end ? { kind: str((stop ?? end)?.kind === 'stop' ? (stop as Ev).stopKind ?? (stop as Ev).reason : (end as Ev)?.reason), message: str((stop as Ev)?.message) } : null,
    },
    hero: {
      hands: n,
      netBB: r2(netBB || sum),
      bb100,
      sdPerHand: sd === null ? null : r2(sd),
      ci95,
      wonHands: results.filter((r) => r > 0.005).length,
      lostHands: results.filter((r) => r < -0.005).length,
      rebuysBB: r2(rebuysBB),
      rebuys,
      stackoffs: { hands: stackoffHands, netBB: r2(stackoffNet) },
      biggest,
      accountingDrift: drift,
    },
    decisions: {
      total,
      byStreet,
      preflop: {
        hands: pfHands,
        vpip: pfHands ? r2(vpipHands / pfHands) : null,
        pfr: pfHands ? r2(pfrHands / pfHands) : null,
        foldToRaise: facedRaise ? r2(foldedToRaise / facedRaise) : null,
      },
      byPosition,
      byHandClass,
      meanEquityOnCalls: calls ? r2(callEq / calls) : null,
      mixedActions: mixed,
      skipped,
    },
    table: {
      handsSeen,
      rakeBB: r2(rakeBB),
      rakeHands,
      rakeBB100: rakeHands ? r2((rakeBB / rakeHands) * 100) : null,
      showdownsSeen: showdowns,
      ledger: [...ledger.entries()]
        .map(([name, l]) => ({ name, ...l }))
        .sort((a, b) => b.netBB - a.netBB)
        .slice(0, 30),
      meanDealtIn: dealtN ? r2(dealtSum / dealtN) : null,
    },
    notes,
  };
}
