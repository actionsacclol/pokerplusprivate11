// shared/analysis/summary.ts
function num(v, d = 0) {
  return typeof v === "number" && Number.isFinite(v) ? v : d;
}
function str(v) {
  return typeof v === "string" ? v : null;
}
function r2(n) {
  return Math.round(n * 100) / 100;
}
function summariseSession(events) {
  const start = events.find((e) => e.kind === "session-start") ?? null;
  const stop = events.find((e) => e.kind === "stop") ?? null;
  const end = events.find((e) => e.kind === "session-end") ?? null;
  const hands = [];
  let pending = [];
  let rebuysBB = 0;
  let rebuys = 0;
  let mixed = 0;
  let skipped = 0;
  let netBB = 0;
  let drift = null;
  for (const e of events) {
    switch (e.kind) {
      case "decision":
        pending.push(e);
        break;
      case "action":
        if (e.mixed === true) mixed++;
        break;
      case "skip":
        skipped++;
        break;
      case "rebuy":
        rebuysBB += num(e.addedBB);
        rebuys++;
        break;
      case "observation":
        if (e.what === "accounting-drift") drift = num(e.driftBB);
        break;
      case "hand":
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
  const bb100 = n ? r2(sum / n * 100) : null;
  const ci95 = sd !== null && n ? r2(1.96 * sd * 100 / Math.sqrt(n)) : null;
  let stackoffHands = 0;
  let stackoffNet = 0;
  for (const h of hands) {
    const start2 = h.stackBB - h.resultBB;
    if (h.committedBB >= 25 && start2 > 0 && h.committedBB >= 0.4 * start2) {
      stackoffHands++;
      stackoffNet += h.resultBB;
    }
  }
  const biggest = [...hands].sort((a, b) => Math.abs(b.resultBB) - Math.abs(a.resultBB)).slice(0, 6).map((h) => ({ hand: h.n, resultBB: r2(h.resultBB), committedBB: r2(h.committedBB) }));
  const byStreet = {};
  let total = 0;
  let pfHands = 0;
  let vpipHands = 0;
  let pfrHands = 0;
  let facedRaise = 0;
  let foldedToRaise = 0;
  const byPosition = {};
  const byHandClass = {};
  let callEq = 0;
  let calls = 0;
  for (const h of hands) {
    let firstPf = null;
    for (const d of h.decisions) {
      total++;
      const street = str(d.street) ?? "preflop";
      const action = str(d.action) ?? "?";
      byStreet[street] = byStreet[street] ?? {};
      byStreet[street][action] = (byStreet[street][action] ?? 0) + 1;
      if (street === "preflop" && !firstPf) firstPf = d;
      if (action === "CALL" && typeof d.equity === "number") {
        callEq += d.equity;
        calls++;
      }
    }
    if (firstPf) {
      pfHands++;
      const a = str(firstPf.action);
      const facing = firstPf.facingPreflopRaise === true;
      if (a === "RAISE" || a === "ALL-IN") {
        vpipHands++;
        pfrHands++;
      } else if (a === "CALL") vpipHands++;
      if (facing) {
        facedRaise++;
        if (a === "FOLD") foldedToRaise++;
      }
      const pos = str(firstPf.position) ?? "?";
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
  for (const p of Object.values(byPosition)) p.bb100 = p.hands ? r2(p.netBB / p.hands * 100) : 0;
  let handsSeen = 0;
  let rakeBB = 0;
  let rakeHands = 0;
  let showdowns = 0;
  let dealtSum = 0;
  let dealtN = 0;
  const ledger = /* @__PURE__ */ new Map();
  for (const e of events) {
    if (e.kind === "cards") {
      showdowns++;
      const name = str(e.name);
      if (name) {
        const l = ledger.get(name) ?? { hands: 0, netBB: 0, showdowns: 0 };
        l.showdowns++;
        ledger.set(name, l);
      }
    }
    if (e.kind === "hand-start" && Array.isArray(e.seats)) {
      dealtSum += e.seats.length;
      dealtN++;
    }
    if (e.kind !== "hand-end") continue;
    handsSeen++;
    const rake = e.rakeBB;
    if (typeof rake !== "number") continue;
    rakeBB += rake;
    rakeHands++;
    for (const r of e.results ?? []) {
      const name = str(r.name);
      if (!name || typeof r.deltaBB !== "number") continue;
      const l = ledger.get(name) ?? { hands: 0, netBB: 0, showdowns: 0 };
      l.hands++;
      l.netBB = r2(l.netBB + r.deltaBB);
      ledger.set(name, l);
    }
  }
  const notes = [];
  if (n && n < 500) notes.push(`${n} hands: the win rate is not a measurement at this size (95% interval \xB1${ci95 ?? "?"} bb/100). The proportions are.`);
  if (rebuys) notes.push(`${rebuys} rebuy/top-up event(s) totalling ${r2(rebuysBB)}bb were kept out of the results.`);
  if (drift !== null && Math.abs(drift) > 1) notes.push(`Accounting drift of ${drift}bb was recorded \u2014 do not trust this session's totals.`);
  if (stackoffHands) notes.push(`${stackoffHands} stack-off hand(s) net ${r2(stackoffNet)}bb of the ${r2(sum)}bb total.`);
  if (rakeHands) notes.push(`Rake is measured on ${rakeHands} of ${handsSeen} table hands; the ledger only counts those.`);
  const startRaw = start;
  return {
    session: {
      id: str(startRaw?.sessionId) ?? str(startRaw?.id) ?? null,
      startedAt: startRaw ? num(startRaw.at, 0) || null : null,
      appVersion: str(startRaw?.appVersion),
      strategyHash: str(startRaw?.strategyHash),
      strategyPack: str(startRaw?.strategyPack),
      profile: startRaw?.profile ?? startRaw?.activeProfileId ?? null,
      tuning: startRaw?.tuning ?? null,
      useOpponentReads: typeof startRaw?.useOpponentReads === "boolean" ? startRaw.useOpponentReads : null,
      stake: startRaw?.stake ?? startRaw?.blinds ?? null,
      stop: stop || end ? { kind: str((stop ?? end)?.kind === "stop" ? stop.stopKind ?? stop.reason : end?.reason), message: str(stop?.message) } : null
    },
    hero: {
      hands: n,
      netBB: r2(netBB || sum),
      bb100,
      sdPerHand: sd === null ? null : r2(sd),
      ci95,
      wonHands: results.filter((r) => r > 5e-3).length,
      lostHands: results.filter((r) => r < -5e-3).length,
      rebuysBB: r2(rebuysBB),
      rebuys,
      stackoffs: { hands: stackoffHands, netBB: r2(stackoffNet) },
      biggest,
      accountingDrift: drift
    },
    decisions: {
      total,
      byStreet,
      preflop: {
        hands: pfHands,
        vpip: pfHands ? r2(vpipHands / pfHands) : null,
        pfr: pfHands ? r2(pfrHands / pfHands) : null,
        foldToRaise: facedRaise ? r2(foldedToRaise / facedRaise) : null
      },
      byPosition,
      byHandClass,
      meanEquityOnCalls: calls ? r2(callEq / calls) : null,
      mixedActions: mixed,
      skipped
    },
    table: {
      handsSeen,
      rakeBB: r2(rakeBB),
      rakeHands,
      rakeBB100: rakeHands ? r2(rakeBB / rakeHands * 100) : null,
      showdownsSeen: showdowns,
      ledger: [...ledger.entries()].map(([name, l]) => ({ name, ...l })).sort((a, b) => b.netBB - a.netBB).slice(0, 30),
      meanDealtIn: dealtN ? r2(dealtSum / dealtN) : null
    },
    notes
  };
}
export {
  summariseSession
};
