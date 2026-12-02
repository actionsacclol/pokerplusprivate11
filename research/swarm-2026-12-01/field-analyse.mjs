// Read-only. Winrate with SESSION-CLUSTERED CIs, three-bucket split, fold-to-3-bet, per build.
// Usage: ROUND_DIR=<stage dir> node field-analyse.mjs
import { loadAll, hands, isActed } from '../../scripts/fleet-round/lib.mjs';
const { sessions } = loadAll();
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');
const padE = (s, w) => String(s).padEnd(w), pad = (s, w) => String(s).padStart(w);
const AGG = new Set(['RAISE', 'BET', 'ALL-IN']);

// rows: one per hand
const rows = [];
for (const s of sessions.values()) {
  const st = s.start ?? {};
  const hs = hands(s);
  if (!hs.length) continue;
  for (const h of hs) {
    const d = h.decisions;
    const post = d.some((x) => x.street !== 'preflop');
    const pfActs = d.filter((x) => x.street === 'preflop');
    const chipsIn = pfActs.some((x) => x.action === 'CALL' || AGG.has(x.action));
    const bucket = post ? 'postflop' : chipsIn ? 'pf-chips-in' : 'pf-folded';
    // open then faced a re-raise: first preflop action is an aggressive one with no raise in front, a later preflop decision exists
    const first = pfActs[0];
    const opened = first && AGG.has(first.action) && !first.facingPreflopRaise;
    const later = pfActs.slice(1);
    const faced3 = opened && later.length > 0;
    const foldTo3 = faced3 && later[0].action === 'FOLD';
    rows.push({
      sid: s.id, user: s.user.replace('folder:', ''), v: st.appVersion ?? '?', hash: st.strategyHash ?? '?', style: st.style ?? '?',
      blinds: st.blinds ?? '?', site: st.site ?? '?', cur: st.currency ?? '?', play: st.playMoney ?? null, r: h.hand.resultBB ?? 0, bucket, opened, faced3, foldTo3,
      nDec: d.length,
    });
  }
}
// cluster-robust CI for a ratio (mean per hand), clusters = sessions. `den` rows define the denominator hands.
function clustered(sel, denSel = sel) {
  const num = new Map(), den = new Map();
  for (const x of rows) {
    if (denSel(x)) den.set(x.sid, (den.get(x.sid) ?? 0) + 1);
    if (sel(x) && denSel(x)) num.set(x.sid, (num.get(x.sid) ?? 0) + x.r);
  }
  const G = den.size; let N = 0, S = 0;
  for (const [k, n] of den) { N += n; S += num.get(k) ?? 0; }
  if (!N) return null;
  const m = S / N;
  let ss = 0; for (const [k, n] of den) ss += ((num.get(k) ?? 0) - m * n) ** 2;
  const se = G > 1 ? Math.sqrt((G / (G - 1)) * ss) / N : Infinity;
  // naive per-hand
  const xs = rows.filter(denSel).map((x) => (sel(x) ? x.r : 0));
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1));
  const naive = (1.96 * sd) / Math.sqrt(N);
  return { N, G, net: S, rate: m * 100, ciC: 1.96 * se * 100, ciN: naive * 100, sd, deff: (se / (sd / Math.sqrt(N))) ** 2 };
}
const show = (label, c) => { if (!c) return; console.log(padE(label, 54) + pad(c.N, 6) + pad(c.G, 5) + pad(f1(c.net), 9) + pad(f1(c.rate), 8) + '  ±' + pad(f1(c.ciC), 6) + '  ±' + pad(f1(c.ciN), 6) + pad(c.sd.toFixed(2), 7) + pad(c.deff.toFixed(2), 6) + (Math.abs(c.rate) <= c.ciC ? '  unresolved' : '  RESOLVED')); };
const hdr = () => console.log(padE('cohort', 54) + pad('hands', 6) + pad('sess', 5) + pad('netBB', 9) + pad('bb/100', 8) + pad('clustCI', 9) + pad('naiveCI', 9) + pad('sd/h', 7) + pad('deff', 6));
const builds = [...new Set(rows.map((x) => x.v))].sort();
console.log(`hands ${rows.length}, sessions ${new Set(rows.map((x) => x.sid)).size}, builds ${builds.join(', ')}`);
console.log('\n== WINRATE by build (session-start appVersion), resultBB per hand ==');
hdr();
for (const v of builds) show(`build ${v}`, clustered((x) => x.v === v));
show('ALL', clustered(() => true));
for (const v of builds) for (const u of [...new Set(rows.filter((x) => x.v === v).map((x) => x.user))]) show(`  ${v} user ${u}`, clustered((x) => x.v === v && x.user === u));
console.log('\n== by build x stake x currency x playMoney ==');
hdr();
for (const k of [...new Set(rows.map((x) => `${x.v} | ${x.blinds} | ${x.site} | ${x.cur} | play=${x.play}`))].sort()) show(k, clustered((x) => `${x.v} | ${x.blinds} | ${x.site} | ${x.cur} | play=${x.play}` === k));
console.log('\n== by strategyHash (>= 150 hands only; the rest are listed in the inventory) ==');
hdr();
for (const k of [...new Set(rows.map((x) => `${x.v} ${x.hash.slice(0, 8)} ${x.style}`))].sort()) { const c = clustered((x) => `${x.v} ${x.hash.slice(0, 8)} ${x.style}` === k); if (c.N >= 150) show(k, c); }
console.log(`distinct strategyHashes: ${new Set(rows.map((x) => x.hash)).size}`);

console.log('\n== THREE BUCKETS: (a) per-hand rate inside the bucket, (b) contribution to the build\'s bb/100 ==');
for (const v of [...builds, 'POOL']) {
  const inV = (x) => v === 'POOL' || x.v === v;
  console.log(`-- ${v}`); hdr();
  for (const b of ['postflop', 'pf-chips-in', 'pf-folded']) {
    show(`  ${b} (rate inside bucket)`, clustered((x) => inV(x) && x.bucket === b));
    show(`  ${b} (contribution per 100 dealt)`, clustered((x) => x.bucket === b, inV));
  }
}
console.log('\n== FOLD TO 3-BET (hero opened, a later preflop decision arrived) ==');
for (const v of [...builds, 'POOL']) {
  const R = rows.filter((x) => v === 'POOL' || x.v === v);
  const opens = R.filter((x) => x.opened), f3 = R.filter((x) => x.faced3), fo = R.filter((x) => x.foldTo3);
  const p = f3.length ? fo.length / f3.length : NaN;
  const lo = f3.length ? wilson(fo.length, f3.length) : [NaN, NaN];
  console.log(`${padE(v, 6)} hands ${pad(R.length, 5)}  opens ${pad(opens.length, 4)} (${f1((opens.length / R.length) * 100)}%)  re-raised ${pad(f3.length, 4)} (${f1((f3.length / Math.max(1, opens.length)) * 100)}% of opens)  folded ${pad(fo.length, 4)} = ${f1(p * 100)}%  Wilson95 [${f1(lo[0] * 100)}, ${f1(lo[1] * 100)}]   net on re-raised opens ${f1(f3.reduce((a, x) => a + x.r, 0))}bb, on all opens ${f1(opens.reduce((a, x) => a + x.r, 0))}bb`);
}
function wilson(k, n, z = 1.96) { const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), w = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)); return [(c - w) / d, (c + w) / d]; }

console.log('\n== HANDS NEEDED (from this data) ==');
for (const v of [...builds, 'POOL']) {
  const c = clustered((x) => v === 'POOL' || x.v === v); if (!c || c.N < 500) continue;
  const need = (half) => Math.round(((1.96 * c.sd * 100) / half) ** 2);
  console.log(`${padE(v, 6)} sd ${c.sd.toFixed(2)} bb/hand, design effect ${c.deff.toFixed(2)} (mean session ${f1(c.N / c.G)} hands): ±25 → ${need(25)} hands naive, ${Math.round(need(25) * c.deff)} clustered;  ±10 → ${need(10)} naive, ${Math.round(need(10) * c.deff)} clustered;  ±5 → ${need(5)} naive, ${Math.round(need(5) * c.deff)} clustered`);
}
