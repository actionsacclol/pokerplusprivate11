// Q2/Q3/Q5 follow-up: the fish-presence contrast with session-clustered
// inference, the knowledge ramp (how fast the bot knows a table), and the
// census-weighted persistence answer.
import fs from 'node:fs';
const C = JSON.parse(fs.readFileSync(new URL('./ts-corpus.json', import.meta.url), 'utf8'));
const CENSUS = JSON.parse(fs.readFileSync(new URL('./op-villain-census.json', import.meta.url), 'utf8'));
const CORRUPT = new Set(['krypt-poker-CrapsCruz713-2026-08-15T05-01-24.json']);
const clean = C.hands.filter((h) => !h.excluded && !CORRUPT.has(h.source)
  && !(h.foldOnly && Math.abs(h.result) > 3)
  && !(h.result >= 20 && h.committed <= 1 && !h.allIn && h.nDec > 0)
  && h.villains != null && h.villains >= 1);
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');
function stat(xs) { const n = xs.length; if (n < 2) return { n, rate: NaN, ci: NaN }; const m = xs.reduce((a, b) => a + b, 0) / n; const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)); return { n, rate: m * 100, ci: 1.96 * sd / Math.sqrt(n) * 100 }; }

for (const h of clean) {
  const k = h.snap.filter((o) => o.hands >= 25 && o.vpip != null);
  h.K = k;
  h.nKnown25 = k.length;
  h.fish = k.filter((o) => o.vpip >= 0.40).length;
  h.fishGap = k.filter((o) => o.vpip >= 0.40 && o.vpip - o.pfr >= 0.25).length;
  h.maxV = k.length ? Math.max(...k.map((o) => o.vpip)) : null;
  h.avgV = k.length ? k.reduce((a, o) => a + o.vpip, 0) / k.length : null;
  h.modern = /^1\.[678]\./.test(h.version);
}

// ── session-clustered bootstrap on a contrast ──────────────────────────────
const sessOf = new Map();
for (const h of clean) { if (!sessOf.has(h.sid)) sessOf.set(h.sid, []); sessOf.get(h.sid).push(h); }
const sessions = [...sessOf.values()];
function contrast(hands, selA, selB, B = 600) {
  const sids = [...new Set(hands.map((h) => h.sid))];
  const bySid = new Map(sids.map((s) => [s, []]));
  for (const h of hands) bySid.get(h.sid).push(h);
  const A = hands.filter(selA).map((h) => h.result), Bb = hands.filter(selB).map((h) => h.result);
  const sa = stat(A), sb = stat(Bb);
  const diffs = [];
  for (let b = 0; b < B; b++) {
    let na = 0, sA = 0, nb = 0, sB = 0;
    for (let i = 0; i < sids.length; i++) {
      const hs = bySid.get(sids[Math.floor(Math.random() * sids.length)]);
      for (const h of hs) { if (selA(h)) { na++; sA += h.result; } else if (selB(h)) { nb++; sB += h.result; } }
    }
    if (na > 100 && nb > 100) diffs.push(100 * (sA / na - sB / nb));
  }
  diffs.sort((x, y) => x - y);
  const lo = diffs.length ? diffs[Math.floor(0.025 * diffs.length)] : NaN, hi = diffs.length ? diffs[Math.floor(0.975 * diffs.length)] : NaN;
  return { sa, sb, diff: sa.rate - sb.rate, lo, hi };
}
function line(label, hands, selA, selB) {
  const r = contrast(hands, selA, selB);
  console.log(`| ${label} | ${r.sa.n} | ${f1(r.sa.rate)} ±${f1(r.sa.ci)} | ${r.sb.n} | ${f1(r.sb.rate)} ±${f1(r.sb.ci)} | ${f1(r.diff)} | [${f1(r.lo)}, ${f1(r.hi)}] |`);
}
const HDR = '| cut | n(A) | A bb/100 | n(B) | B bb/100 | A−B | session-boot CI95 |\n|---|---|---|---|---|---|---|';
const k1 = clean.filter((h) => h.nKnown25 >= 1 || h.villains <= 1);
const hasFish = (h) => h.fish >= 1, noFish = (h) => h.fish === 0 && h.nKnown25 >= 2;
console.log('## Fish presence (a villain with VPIP>=40 over >=25 hands in the bot’s own read book)');
console.log(HDR);
line('all clean hands', clean, hasFish, noFish);
line('1.6.0+ only', clean.filter((h) => h.modern), hasFish, noFish);
line('0.01/0.02', clean.filter((h) => h.stake === '0.01/0.02'), hasFish, noFish);
line('0.05/0.1 + 0.1/0.2', clean.filter((h) => h.stake === '0.05/0.1' || h.stake === '0.1/0.2'), hasFish, noFish);
line('fish w/ gap>=25pt vs none', clean, (h) => h.fishGap >= 1, noFish);
line('2+ fish vs none', clean, (h) => h.fish >= 2, noFish);
console.log('\n### per user (all rounds)');
console.log(HDR);
for (const u of [...new Set(clean.map((h) => h.user))]) {
  const hs = clean.filter((h) => h.user === u);
  if (hs.filter(hasFish).length < 150 || hs.filter(noFish).length < 150) continue;
  line(u, hs, hasFish, noFish);
}

// ── knowledge ramp ─────────────────────────────────────────────────────────
console.log('\n## Knowledge ramp: villains at the table with >= N hands of read history, by hero hand index');
console.log('| hero hand idx | hands | mean villains | mean known>=15 | mean known>=25 | mean known>=40 | % with >=1 fish identified |\n|---|---|---|---|---|---|---|');
const bins = [[1, 1], [2, 5], [6, 10], [11, 20], [21, 40], [41, 80], [81, 200], [201, 9999]];
for (const [lo, hi] of bins) {
  const hs = clean.filter((h) => h.idx >= lo && h.idx <= hi);
  if (!hs.length) continue;
  const m = (f) => hs.reduce((a, h) => a + f(h), 0) / hs.length;
  console.log(`| ${lo}-${hi} | ${hs.length} | ${f1(m((h) => h.villains))} | ${f1(m((h) => h.snap.filter((o) => o.hands >= 15).length))} | ${f1(m((h) => h.nKnown25))} | ${f1(m((h) => h.snap.filter((o) => o.hands >= 40).length))} | ${f1(100 * hs.filter((h) => h.fish >= 1).length / hs.length)}% |`);
}
console.log('\n### at the first hand of a session, how much history does the bot already hold?');
{
  const first = clean.filter((h) => h.idx === 1);
  const all = first.flatMap((h) => h.snap.map((o) => o.hands));
  const q = (p) => { const s = [...all].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; };
  console.log(`first-hand villain read depths (n=${all.length} villain-slots across ${first.length} sessions): p25=${q(0.25)} p50=${q(0.5)} p75=${q(0.75)} p90=${q(0.9)}; share with >=25 hands ${f1(100 * all.filter((x) => x >= 25).length / all.length)}%, >=40 ${f1(100 * all.filter((x) => x >= 40).length / all.length)}%`);
}

// ── Q3 counterfactual, tighter ─────────────────────────────────────────────
console.log('\n## Q3 leave rule: decide at hand N on FEATURES ONLY, count hands N+1.. ; sessions with >= N+40 hands');
console.log('| rule | N | stay n | stay bb/100 | leave n | leave bb/100 | stay−leave | session-boot CI95 | % hands cut |\n|---|---|---|---|---|---|---|---|---|');
function policy(N, keepFn, hands = sessions, B = 600) {
  const groups = [];
  for (const hs0 of hands) {
    const hs = [...hs0].sort((a, b) => a.idx - b.idx);
    if (hs.length < N + 40) continue;
    const at = hs.filter((h) => h.idx <= N).pop();
    if (!at) continue;
    const keep = keepFn(at);
    if (keep == null) continue;
    groups.push({ keep, after: hs.filter((h) => h.idx > N) });
  }
  const A = groups.filter((g) => g.keep).flatMap((g) => g.after.map((h) => h.result));
  const Bb = groups.filter((g) => !g.keep).flatMap((g) => g.after.map((h) => h.result));
  const diffs = [];
  for (let b = 0; b < B; b++) {
    let na = 0, sA = 0, nb = 0, sB = 0;
    for (let i = 0; i < groups.length; i++) {
      const g = groups[Math.floor(Math.random() * groups.length)];
      for (const h of g.after) { if (g.keep) { na++; sA += h.result; } else { nb++; sB += h.result; } }
    }
    if (na > 100 && nb > 100) diffs.push(100 * (sA / na - sB / nb));
  }
  diffs.sort((x, y) => x - y);
  return { A: stat(A), B: stat(Bb), lo: diffs.length ? diffs[Math.floor(0.025 * diffs.length)] : NaN, hi: diffs.length ? diffs[Math.floor(0.975 * diffs.length)] : NaN };
}
const rules = {
  'fish>=1 (VPIP40, >=25h)': (h) => (h.nKnown25 >= 1 || h.villains >= 1 ? h.fish >= 1 : null),
  'fish>=1 or avgVPIP>=30%': (h) => (h.nKnown25 >= 2 ? (h.fish >= 1 || h.avgV >= 0.30) : null),
  'maxVPIP>=45%': (h) => (h.nKnown25 >= 1 ? h.maxV >= 0.45 : null),
  'avgVPIP>=25%': (h) => (h.nKnown25 >= 2 ? h.avgV >= 0.25 : null),
  'score>=0.5 (composite)': (h) => {
    if (h.nKnown25 < 1) return null;
    const s = 0.5 + 0.20 * Math.min(h.fish, 2) + 0.15 * ((h.avgV ?? 0.22) - 0.22) / 0.08 - 0.10 * Math.max(0, 3 - h.nKnown25);
    return s >= 0.5;
  },
};
for (const [name, fn] of Object.entries(rules)) for (const N of [20, 40]) {
  const r = policy(N, fn);
  if (!Number.isFinite(r.A.rate) || !Number.isFinite(r.B.rate)) continue;
  console.log(`| ${name} | ${N} | ${r.A.n} | ${f1(r.A.rate)} ±${f1(r.A.ci)} | ${r.B.n} | ${f1(r.B.rate)} ±${f1(r.B.ci)} | ${f1(r.A.rate - r.B.rate)} | [${f1(r.lo)}, ${f1(r.hi)}] | ${f1(100 * r.B.n / (r.A.n + r.B.n))}% |`);
}
console.log('\n### 1.6.0+ sessions only');
console.log('| rule | N | stay n | stay bb/100 | leave n | leave bb/100 | stay−leave | session-boot CI95 | % hands cut |\n|---|---|---|---|---|---|---|---|---|');
const modernSess = sessions.filter((hs) => hs[0].modern);
for (const [name, fn] of Object.entries(rules)) for (const N of [20, 40]) {
  const r = policy(N, fn, modernSess);
  if (!Number.isFinite(r.A.rate) || !Number.isFinite(r.B.rate)) continue;
  console.log(`| ${name} | ${N} | ${r.A.n} | ${f1(r.A.rate)} ±${f1(r.A.ci)} | ${r.B.n} | ${f1(r.B.rate)} ±${f1(r.B.ci)} | ${f1(r.A.rate - r.B.rate)} | [${f1(r.lo)}, ${f1(r.hi)}] | ${f1(100 * r.B.n / (r.A.n + r.B.n))}% |`);
}

// ── score stability within a session ───────────────────────────────────────
console.log('\n## Score stability and roster churn');
{
  let agree = 0, tot = 0, churn = [], fishLost = 0, fishSess = 0;
  for (const hs0 of sessions) {
    const hs = [...hs0].sort((a, b) => a.idx - b.idx);
    if (hs.length < 80) continue;
    const a = hs.filter((h) => h.idx <= 20).pop(), b = hs.filter((h) => h.idx <= 60).pop();
    if (!a || !b || a.nKnown25 < 1 || b.nKnown25 < 1) continue;
    tot++; if ((a.fish >= 1) === (b.fish >= 1)) agree++;
    const na = new Set(a.snap.map((o) => o.name)), nb = new Set(b.snap.map((o) => o.name));
    churn.push([...na].filter((x) => !nb.has(x)).length / Math.max(1, na.size));
    if (a.fish >= 1) { fishSess++; const fa = a.snap.filter((o) => o.hands >= 25 && o.vpip >= 0.40).map((o) => o.name); if (!fa.some((n) => nb.has(n))) fishLost++; }
  }
  console.log(`fish-present verdict at hand 20 agrees with hand 60 in ${agree}/${tot} sessions (${f1(100 * agree / Math.max(1, tot))}%)`);
  console.log(`roster churn hand 20 -> 60: mean ${f1(100 * churn.reduce((a, b) => a + b, 0) / Math.max(1, churn.length))}% of the named villains are gone`);
  console.log(`of sessions with a fish at hand 20, the fish had left by hand 60 in ${fishLost}/${fishSess} (${f1(100 * fishLost / Math.max(1, fishSess))}%)`);
}

// ── Q5 persistence from the census ─────────────────────────────────────────
console.log('\n## Q5 Persistence: how much history does the fleet hold on the villains hero actually meets?');
{
  const fleet = new Map(CENSUS.fleet.map((f) => [f.name, f]));
  // encounter-weighted: each (user, villain) pair weighted by hands met
  const pairs = CENSUS.pairs;
  const totalMet = pairs.reduce((a, p) => a + p.hands, 0);
  const w = (pred) => pairs.filter(pred).reduce((a, p) => a + p.hands, 0);
  console.log(`pairs (user x villain) ${pairs.length}; distinct villains ${CENSUS.fleet.length}; total villain-hands met ${totalMet}`);
  console.log('\n### weighted by how often hero meets them:');
  console.log('| history held | own user’s book | whole fleet’s book |\n|---|---|---|');
  for (const [lab, th] of [['>=15 hands', 15], ['>=25 hands', 25], ['>=40 hands', 40], ['>=100 hands', 100], ['>=500 hands', 500]]) {
    const own = w((p) => p.hands >= th) / totalMet;
    const fl = w((p) => (fleet.get(p.name)?.hands ?? 0) >= th) / totalMet;
    console.log(`| ${lab} | ${f1(100 * own)}% | ${f1(100 * fl)}% |`);
  }
  const multi = pairs.filter((p) => (fleet.get(p.name)?.users?.length ?? 1) > 1);
  console.log(`\nshare of villain-hands met against a villain also seen by another fleet user: ${f1(100 * multi.reduce((a, p) => a + p.hands, 0) / totalMet)}%`);
  const gain = pairs.map((p) => ({ own: p.hands, fleet: fleet.get(p.name)?.hands ?? p.hands, w: p.hands }));
  const med = (arr) => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(0.5 * (s.length - 1))]; };
  console.log(`median own-book depth at encounter (hand-weighted) ${med(gain.flatMap((g) => Array(Math.min(50, Math.ceil(g.w / 10))).fill(g.own)))}; fleet-book ${med(gain.flatMap((g) => Array(Math.min(50, Math.ceil(g.w / 10))).fill(g.fleet)))}`);
  // top recurring villains
  const top = [...CENSUS.fleet].sort((a, b) => b.hands - a.hands).slice(0, 10);
  console.log('\n| most-met villain | fleet hands | users |\n|---|---|---|');
  for (const t of top) console.log(`| ${t.name} | ${t.hands} | ${t.users.length} |`);
  const cum = [...CENSUS.fleet].sort((a, b) => b.hands - a.hands);
  const tot = cum.reduce((a, f) => a + f.hands, 0);
  let acc = 0, i = 0; for (; i < cum.length && acc < 0.5 * tot; i++) acc += cum[i].hands;
  console.log(`\nhalf of all villain-hands come from the top ${i} of ${cum.length} villains (${f1(100 * i / cum.length)}%)`);
}
