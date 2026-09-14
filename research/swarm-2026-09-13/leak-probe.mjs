// 2026-09-13 strategy dossier: anatomy of the two surviving loss classes, pooled 1.6.0+1.7.0.
import { loadAll, hands, bb100, f1, pad, padE } from '../../scripts/fleet-round/lib.mjs';
const DEF = '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1}';
const H = [];
for (const [dir, ver] of [['C:/Users/Krypt/Desktop/datapok', '1.6.0'], ['C:/Users/Krypt/Desktop/1.7data', '1.7.0']]) {
  const { sessions } = loadAll(dir);
  for (const s of sessions.values()) {
    if (s.start?.appVersion !== ver || JSON.stringify(s.start.tuning) !== DEF) continue;
    for (const h of hands(s)) H.push({ ...h, ver, user: s.user.replace('folder:', ''), r: h.hand.resultBB ?? 0 });
  }
}
const line = (k, xs, w = 52) => { const b = bb100(xs); console.log(padE(k, w) + pad(b.n, 6) + pad(f1(xs.reduce((a, c) => a + c, 0)), 9) + pad(f1(b.rate), 8) + ' +-' + f1(b.ci).padStart(7)); };
const hdr = (t, w = 52) => { console.log('\n' + t); console.log(padE('cut', w) + pad('hands', 6) + pad('netBB', 9) + pad('bb/100', 8) + pad('ci95', 9)); };
console.log(`pooled 1.6.0+1.7.0 default tuning: ${H.length} hands, net ${f1(H.reduce((a, h) => a + h.r, 0))}bb`);

// ── 1. hero's first postflop decision when he was the preflop raiser and nobody had bet
hdr('1. PFR, FIRST FLOP DECISION, CHECKED TO HERO  (villains = live opponents at that node)');
const rows = new Map();
for (const h of H) {
  const d = h.decisions ?? [];
  const f = d.find((x) => x.street === 'flop');
  if (!f || !d.some((x) => x.street === 'preflop' && ['RAISE', 'ALL-IN'].includes(x.action))) continue;
  if ((f.toCallBB ?? 0) > 0) continue; // someone bet
  const v = f.villains === 1 ? 'HU' : f.villains === 2 ? '2 opp' : '3+ opp';
  const act = ['BET', 'ALL-IN'].includes(f.action) ? 'BET' : f.action;
  const k = `${v}  flop ${act}`;
  const a = rows.get(k) ?? []; a.push(h.r); rows.set(k, a);
}
for (const [k, xs] of [...rows].sort()) line(k, xs);

// ── 2. same, split by hero equity band (is the check a weak-hand check?)
hdr('2. SAME, HU ONLY, BY HERO FLOP EQUITY');
const eqRows = new Map();
for (const h of H) {
  const f = (h.decisions ?? []).find((x) => x.street === 'flop');
  if (!f || !(h.decisions ?? []).some((x) => x.street === 'preflop' && ['RAISE', 'ALL-IN'].includes(x.action))) continue;
  if ((f.toCallBB ?? 0) > 0 || f.villains !== 1 || !Number.isFinite(f.equity)) continue;
  const b = f.equity < 0.3 ? 'eq <30' : f.equity < 0.45 ? 'eq 30-45' : f.equity < 0.6 ? 'eq 45-60' : 'eq 60+';
  const act = ['BET', 'ALL-IN'].includes(f.action) ? 'BET' : f.action;
  const k = `${b}  ${act}`;
  const a = eqRows.get(k) ?? []; a.push(h.r); eqRows.set(k, a);
}
for (const [k, xs] of [...eqRows].sort()) line(k, xs);

// ── 3. multiway version (the multiwayAir guard's territory)
hdr('3. SAME, 2+ OPPONENTS, BY HERO FLOP EQUITY');
const mRows = new Map();
for (const h of H) {
  const f = (h.decisions ?? []).find((x) => x.street === 'flop');
  if (!f || !(h.decisions ?? []).some((x) => x.street === 'preflop' && ['RAISE', 'ALL-IN'].includes(x.action))) continue;
  if ((f.toCallBB ?? 0) > 0 || (f.villains ?? 0) < 2 || !Number.isFinite(f.equity)) continue;
  const b = f.equity < 0.35 ? 'eq <35' : f.equity < 0.55 ? 'eq 35-55' : 'eq 55+';
  const act = ['BET', 'ALL-IN'].includes(f.action) ? 'BET' : f.action;
  const k = `${b}  ${act}`;
  const a = mRows.get(k) ?? []; a.push(h.r); mRows.set(k, a);
}
for (const [k, xs] of [...mRows].sort()) line(k, xs);

// ── 4. calldowns: hero check-calls N streets (the 08-17 leak class) on 1.6.0+
hdr('4. CALLDOWN CLASS — hero CHECK then CALL, count of streets');
const cc = new Map();
for (const h of H) {
  const d = (h.decisions ?? []).filter((x) => x.street !== 'preflop');
  let n = 0;
  for (const st of ['flop', 'turn', 'river']) {
    const ss = d.filter((x) => x.street === st);
    if (ss.some((x) => x.action === 'CHECK') && ss.some((x) => x.action === 'CALL')) n++;
  }
  const a = cc.get(n) ?? []; a.push(h.r); cc.set(n, a);
}
for (const [k, xs] of [...cc].sort()) line(`check-call streets = ${k}`, xs);

// ── 5. facing a bet postflop: what does hero do and how does it pay, by bet/pot
hdr('5. HERO FACING A POSTFLOP BET, BY BET/POT AND ACTION (per-decision net of the hand)');
const fb = new Map();
for (const h of H) for (const d of h.decisions ?? []) {
  if (d.street === 'preflop' || !(d.toCallBB > 0) || !(d.potBB > 0)) continue;
  const r = d.toCallBB / d.potBB;
  const b = r < 0.4 ? 'small <40%' : r < 0.75 ? 'mid 40-75%' : 'big 75%+';
  const act = ['RAISE', 'ALL-IN'].includes(d.action) ? 'RAISE' : d.action;
  const k = `${b}  ${act}`;
  const a = fb.get(k) ?? []; a.push(h.r); fb.set(k, a);
}
for (const [k, xs] of [...fb].sort()) line(k, xs);

// ── 6. the open-and-abandon tax
hdr('6. PREFLOP OPEN OUTCOMES');
const op = H.filter((h) => (h.decisions ?? []).some((x) => x.street === 'preflop' && ['RAISE', 'ALL-IN'].includes(x.action) && !x.facingPreflopRaise));
line('hero opened the pot (any outcome)', op.map((h) => h.r));
line('  ... and folded before the flop', op.filter((h) => !(h.decisions ?? []).some((x) => x.street !== 'preflop') && (h.decisions ?? []).at(-1)?.action === 'FOLD').map((h) => h.r));
line('  ... saw a flop', op.filter((h) => (h.decisions ?? []).some((x) => x.street !== 'preflop')).map((h) => h.r));
const iso = H.filter((h) => (h.decisions ?? []).some((x) => x.street === 'preflop' && x.facingPreflopRaise && ['RAISE', 'ALL-IN'].includes(x.action)));
line('hero 3-bet/4-bet preflop', iso.map((h) => h.r));
line('hero cold-called a raise', H.filter((h) => (h.decisions ?? []).some((x) => x.street === 'preflop' && x.facingPreflopRaise && x.action === 'CALL')).map((h) => h.r));
