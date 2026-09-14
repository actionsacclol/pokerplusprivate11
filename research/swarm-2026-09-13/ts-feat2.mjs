// Deal-observable table features measured from the real table state (ts-hh.json):
// players dealt in, short stacks, average depth, real limp rate, fish-gap cut.
import fs from 'node:fs';
const H = JSON.parse(fs.readFileSync(new URL('./ts-hh.json', import.meta.url), 'utf8'));
const C = JSON.parse(fs.readFileSync(new URL('./ts-corpus.json', import.meta.url), 'utf8'));
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');
const stat = (xs) => { const n = xs.length; if (n < 2) return { n, rate: NaN, ci: NaN }; const m = xs.reduce((a, b) => a + b, 0) / n; const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)); return { n, rate: m * 100, ci: 1.96 * sd / Math.sqrt(n) * 100 }; };
const row = (l, xs) => { const s = stat(xs); return `| ${l} | ${s.n} | ${f1(s.rate)} | ±${f1(s.ci)} |`; };
const HDR = (n) => `| ${n} | hands | bb/100 | CI95 |\n|---|---|---|---|`;
const VP = new Set(['CALL', 'RAISE', 'BET', 'ALL-IN']);

const hero = H.filter((h) => h.heroResult != null && h.seats.some((s) => s.hero));
// real limp rate per table-session, running (ex-ante)
const bySess = new Map();
for (const h of H) { const k = `${h.user}|${h.sid}|${h.table}`; if (!bySess.has(k)) bySess.set(k, []); bySess.get(k).push(h); }
for (const hs of bySess.values()) {
  hs.sort((a, b) => a.hand - b.hand);
  let opp = 0, limped = 0;
  for (const h of hs) {
    h._limpPrior = opp >= 8 ? limped / opp : null;
    const pre = h.acts.filter((a) => a[0] === 'preflop');
    const firstRaise = pre.findIndex((a) => a[2] === 'RAISE');
    const limps = pre.filter((a, i) => a[2] === 'CALL' && (firstRaise < 0 || i < firstRaise) && a[3] <= 1.01).length;
    opp++; if (limps >= 1) limped++;
  }
}
for (const h of hero) {
  const v = h.seats.filter((s) => !s.hero);
  h._dealt = h.seats.length;
  h._short = v.filter((s) => s.stack < 40).length;
  h._avgDepth = v.length ? v.reduce((a, s) => a + s.stack, 0) / v.length : null;
  h._deep = v.filter((s) => s.stack >= 100).length;
}
console.log('# Deal-observable features measured from the real table state (n=' + hero.length + ' hero hands, iyainaja44 1.7.0 + AnteUp 1.8.0)');
console.log('\n' + HDR('players dealt in'));
for (const k of [2, 3, 4, 5, 6, 7, 8, 9]) { const s = hero.filter((h) => h._dealt === k); if (s.length > 30) console.log(row(String(k), s.map((h) => h.heroResult))); }
console.log('\n' + HDR('players dealt in (binned)'));
for (const [l, lo, hi] of [['2-4', 2, 4], ['5-6', 5, 6], ['7-9', 7, 9]]) console.log(row(l, hero.filter((h) => h._dealt >= lo && h._dealt <= hi).map((h) => h.heroResult)));
console.log('\n' + HDR('villains with < 40bb'));
for (const k of [0, 1, 2, 3, 4]) { const s = hero.filter((h) => Math.min(h._short, 4) === k); if (s.length > 30) console.log(row(String(k), s.map((h) => h.heroResult))); }
console.log('\n' + HDR('average villain depth (bb)'));
for (const [l, lo, hi] of [['<50', 0, 50], ['50-80', 50, 80], ['80-120', 80, 120], ['120+', 120, 1e9]]) console.log(row(l, hero.filter((h) => h._avgDepth >= lo && h._avgDepth < hi).map((h) => h.heroResult)));
console.log('\n' + HDR('running table limp rate (ex-ante, >=8 prior hands)'));
for (const [l, lo, hi] of [['<20%', 0, 0.2], ['20-35%', 0.2, 0.35], ['35-50%', 0.35, 0.5], ['50%+', 0.5, 1.01]]) console.log(row(l, hero.filter((h) => h._limpPrior != null && h._limpPrior >= lo && h._limpPrior < hi).map((h) => h.heroResult)));

// ── fish-gap cut on the big corpus, split by era and stake ─────────────────
const CORRUPT = new Set(['krypt-poker-CrapsCruz713-2026-08-15T05-01-24.json']);
const clean = C.hands.filter((h) => !h.excluded && !CORRUPT.has(h.source) && !(h.foldOnly && Math.abs(h.result) > 3) && !(h.result >= 20 && h.committed <= 1 && !h.allIn && h.nDec > 0) && h.villains >= 1);
for (const h of clean) { const k = h.snap.filter((o) => o.hands >= 25 && o.vpip != null); h.nK = k.length; h.fishGap = k.filter((o) => o.vpip >= 0.40 && o.vpip - o.pfr >= 0.25).length; h.modern = /^1\.[678]\./.test(h.version); }
function boot(hands, A, B, n = 600) {
  const sids = [...new Set(hands.map((h) => h.sid))]; const m = new Map(sids.map((s) => [s, []])); for (const h of hands) m.get(h.sid).push(h);
  const d = [];
  for (let b = 0; b < n; b++) { let na = 0, sa = 0, nb = 0, sb = 0; for (let i = 0; i < sids.length; i++) { for (const h of m.get(sids[Math.floor(Math.random() * sids.length)])) { if (A(h)) { na++; sa += h.result; } else if (B(h)) { nb++; sb += h.result; } } } if (na > 80 && nb > 80) d.push(100 * (sa / na - sb / nb)); }
  d.sort((x, y) => x - y); return d.length ? [d[Math.floor(0.025 * d.length)], d[Math.floor(0.975 * d.length)]] : [NaN, NaN];
}
const A = (h) => h.fishGap >= 1, B = (h) => h.fishGap === 0 && h.nK >= 2;
console.log('\n## "Passive fish present" (VPIP>=40 AND VPIP-PFR>=25pt, >=25 read hands) vs "known table, no fish"');
console.log('| subset | n(A) | A bb/100 | n(B) | B bb/100 | A-B | session-boot CI95 |\n|---|---|---|---|---|---|---|');
for (const [lab, sel] of [
  ['all clean', () => true],
  ['1.6.0+', (h) => h.modern],
  ['pre-1.6.0', (h) => !h.modern],
  ['0.01/0.02', (h) => h.stake === '0.01/0.02'],
  ['0.05/0.1+', (h) => h.stake === '0.05/0.1' || h.stake === '0.1/0.2' || h.stake === '0.25/0.5'],
]) {
  const hs = clean.filter(sel); const a = stat(hs.filter(A).map((h) => h.result)), b = stat(hs.filter(B).map((h) => h.result)); const ci = boot(hs, A, B);
  console.log(`| ${lab} | ${a.n} | ${f1(a.rate)} ±${f1(a.ci)} | ${b.n} | ${f1(b.rate)} ±${f1(b.ci)} | ${f1(a.rate - b.rate)} | [${f1(ci[0])}, ${f1(ci[1])}] |`);
}
// how much of hero's volume is on a "good" table today?
const withK = clean.filter((h) => h.nK >= 2);
console.log(`\nvolume share: ${f1(100 * withK.filter(A).length / withK.length)}% of hands (where >=2 villains are known) already have a passive fish at the table; ${f1(100 * clean.filter((h) => h.nK < 2).length / clean.length)}% of all hands have fewer than 2 known villains.`);
