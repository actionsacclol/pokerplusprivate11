import { loadAll, hands } from '../../scripts/fleet-round/lib.mjs';
const { sessions } = loadAll();
const REL190 = Date.parse('2026-09-13T20:00:00Z');
const vOf = (s) => { const v = s.start?.appVersion ?? '?'; return v === '1.8.0' ? ((s.start.at ?? 0) < REL190 ? '1.8.0 <=09-13' : '1.8.0 >=09-14') : v; };
const o = {};
let printed = 0;
for (const s of sessions.values()) {
  const v = vOf(s); const g = (o[v] ??= { sessWithHands: 0, hands: 0, allInOff: 0, allInOffHands: 0, stops: {}, mis: {}, misHands: 0, styles: {}, reads: { on: 0, off: 0 }, tuningKeys: new Set(), exploit0: 0, trap: 0, autoTopSignals: 0, medHands: [] });
  const hs = hands(s); if (!hs.length) continue;
  g.sessWithHands++; g.hands += hs.length; g.medHands.push(hs.length);
  if (s.start?.limits?.allowAllIn === false) { g.allInOff++; g.allInOffHands += hs.length; }
  g.styles[s.start?.style] = (g.styles[s.start?.style] ?? 0) + hs.length;
  if (s.start?.useOpponentReads) g.reads.on += hs.length; else g.reads.off += hs.length;
  const t = s.start?.tuning ?? {}; for (const k of Object.keys(t)) g.tuningKeys.add(k);
  if (t.exploit === 0) g.exploit0 += hs.length; if ((t.trapAwareness ?? 0) > 0) g.trap += hs.length;
  const stop = s.events.find((e) => e.kind === 'stop');
  const key = !stop ? '(no stop event)' : /Stopped by you|Application closing|Panic/.test(stop.message) ? 'manual' : /read the blinds/.test(stop.message) ? 'blinds unreadable' : /sitting you out/.test(stop.message) ? 'sit-out / no chips' : /No seat named/.test(stop.message) ? 'hero seat lost' : /table changed/.test(stop.message) ? 'table changed' : /browser connection/.test(stop.message) ? 'browser connection' : /stop-loss/.test(stop.message) ? 'stop-loss' : /all in|Max/.test(stop.message) ? 'all-in blocked / Max' : 'other';
  g.stops[key] = (g.stops[key] ?? 0) + 1;
  if (stop && /read the blinds/.test(stop.message) && printed++ < 1) console.log('FULL blinds-stop message:', stop.message);
  for (const h of hs) for (const x of h.decisions) {
    if (x.street === 'preflop' || !(x.board?.length >= 3) || x.hero?.length !== 2) continue;
    const br = x.board.map((c) => c[0]), hr = x.hero.map((c) => c[0]);
    if (hr[0] === hr[1] || hr.some((r) => br.includes(r))) continue;
    if (/\b(top pair|second pair|middle pair|bottom pair|weak pair|third pair|overpair|two pair|trips|set)\b/i.test(x.handLabel ?? '') && !/board/i.test(x.handLabel ?? '')) g.mis[x.action] = (g.mis[x.action] ?? 0) + 1;
  }
}
const med = (a) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
for (const [v, g] of Object.entries(o).sort()) console.log(`${v}: sessions with hands ${g.sessWithHands}, hands ${g.hands}, median session ${med(g.medHands)} hands | allowAllIn=false: ${g.allInOff} sessions/${g.allInOffHands} hands | stops ${JSON.stringify(g.stops)} | styles(hands) ${JSON.stringify(g.styles)} reads on/off hands ${g.reads.on}/${g.reads.off} | exploit=0 hands ${g.exploit0}, trapAwareness>0 hands ${g.trap} | acted decisions with a phantom pair label, by action: ${JSON.stringify(g.mis)} | tuning keys: ${[...g.tuningKeys].join(',')}`);
