// Pooled per-stake winrate with CI95, by site (from each export's settings.tableUrl), across all data folders,
// plus hero wager per hand (for VIP conversion) and live seats by UTC hour (traffic proxy).
import fs from 'node:fs';
import path from 'node:path';
import { loadAll, hands, bb100, f1, pad, padE } from '../../scripts/fleet-round/lib.mjs';
const DIRS = ['C:/Users/Krypt/Desktop/datapok', 'C:/Users/Krypt/Desktop/1.7data', 'C:/Users/Krypt/Desktop/data', 'C:/Users/Krypt/Desktop'];
const DEF = '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1}';
const put = (d) => (['RAISE', 'BET', 'ALL-IN'].includes(d.action) ? d.sizeBB : d.action === 'CALL' ? d.toCallBB : 0) ?? 0;
// site per user from settings.tableUrl of the exports
const site = {};
for (const dir of DIRS) for (const f of fs.readdirSync(dir)) if (/^krypt-poker-.*\.json$/.test(f)) {
  const who = /krypt-poker-(.+?)-\d{4}-/.exec(f)[1];
  const txt = fs.readFileSync(path.join(dir, f), 'utf8');
  const m = /"tableUrl":"https:\/\/(stake\.(?:us|com))/.exec(txt.slice(0, 20000));
  site[who] = m ? m[1] : site[who] ?? '?';
}
const all = new Map();
for (const dir of DIRS) { const { sessions } = loadAll(dir); for (const [id, s] of sessions) { const prev = all.get(id); if (!prev || s.events.length > prev.events.length) all.set(id, s); } }
console.log('sessions', all.size, 'site map', JSON.stringify(site));
const H = [];
for (const s of all.values()) {
  const st = s.start; if (!st) continue;
  const user = s.user.replace(/^folder:|^export:/, '');
  const ver = st.appVersion ?? '<1.5';
  const cohort = ['1.6.0', '1.7.0', '1.8.0'].includes(ver) && JSON.stringify(st.tuning) === DEF && !st.useOpponentReads && !(st.bluff?.enabled);
  for (const h of hands(s)) {
    const r = h.hand.resultBB ?? 0;
    let fromDec = 0; for (const d of h.decisions) fromDec = Math.max(fromDec, (d.committedBB ?? 0) + put(d));
    const committed = Math.max(h.hand.heroCommittedBB ?? 0, -r, fromDec);
    const seats = Math.max(0, ...h.decisions.map((d) => d.seats ?? 0));
    const hs = h.events.find((e) => e.kind === 'hand-start');
    H.push({ user, site: site[user] ?? '?', ver, cohort, blinds: st.blinds, r, committed, seats: hs ? hs.seats.length : seats, at: h.hand.at, hour: new Date(h.hand.at).getUTCHours() });
  }
}
const stat = (xs) => { const b = bb100(xs); return `n=${pad(b.n, 5)} ${pad(f1(b.rate), 7)} ±${f1(b.ci).padStart(5)}`; };
const C = H.filter((h) => h.cohort && h.blinds && h.blinds !== '25/50');
console.log(`\ncohort 1.6.0+1.7.0+1.8.0 default tuning reads off: ${C.length} hands; all versions ${H.length}`);
console.log('\n1. bb/100 by stake (cohort)');
for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2', '0.25/0.5']) console.log(`   ${padE(st, 10)} ${stat(C.filter((h) => h.blinds === st).map((h) => h.r))}`);
console.log('\n2. bb/100 by stake x site (cohort)');
for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2', '0.25/0.5']) for (const si of ['stake.us', 'stake.com', '?']) { const xs = C.filter((h) => h.blinds === st && h.site === si).map((h) => h.r); if (xs.length) console.log(`   ${padE(st, 10)} ${padE(si, 9)} ${stat(xs)}`); }
console.log('\n3. bb/100 by stake x user (cohort, n>=150)');
for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2', '0.25/0.5']) for (const u of [...new Set(C.map((h) => h.user))]) { const xs = C.filter((h) => h.blinds === st && h.user === u).map((h) => h.r); if (xs.length >= 150) console.log(`   ${padE(st, 10)} ${padE(u, 14)} ${padE(site[u] ?? '?', 9)} ${stat(xs)}`); }
console.log('\n4. by version x stake (cohort)');
for (const v of ['1.6.0', '1.7.0', '1.8.0']) for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2']) { const xs = C.filter((h) => h.ver === v && h.blinds === st).map((h) => h.r); if (xs.length) console.log(`   ${v} ${padE(st, 10)} ${stat(xs)}`); }
console.log('\n5. pooled cohort total', stat(C.map((h) => h.r)), '| sd/hand', f1(bb100(C.map((h) => h.r)).sd));
console.log('   by site:', ['stake.us', 'stake.com', '?'].map((si) => `${si} ${stat(C.filter((h) => h.site === si).map((h) => h.r))}`).join(' | '));
console.log('\n6. hero wager per hand (committed, bb) by stake — for VIP "wagered" conversion');
for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2', '0.25/0.5']) { const xs = C.filter((h) => h.blinds === st).map((h) => h.committed); if (xs.length) console.log(`   ${padE(st, 10)} n=${xs.length} mean ${f1(xs.reduce((a, b) => a + b, 0) / xs.length)} bb/hand; p50 ${f1([...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)])}`); }
console.log('\n7. live seats by UTC hour x stake (cohort; seats = max decision.seats in hand, or hand-start roster on 1.8.0)');
for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2']) {
  const line = [];
  for (let hr = 0; hr < 24; hr++) { const xs = C.filter((h) => h.blinds === st && h.hour === hr && h.seats > 0); line.push(xs.length ? `${String(hr).padStart(2)}h:${(xs.reduce((a, h) => a + h.seats, 0) / xs.length).toFixed(1)}(${xs.length})` : `${String(hr).padStart(2)}h:-`); }
  console.log(`   ${st}: ` + line.join(' '));
}
console.log('\n8. share of hands by live seats (cohort)');
for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2']) { const xs = C.filter((h) => h.blinds === st && h.seats > 0); const d = {}; for (const h of xs) d[h.seats] = (d[h.seats] ?? 0) + 1; console.log(`   ${st}: ` + Object.entries(d).sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}p ${(100 * v / xs.length).toFixed(0)}%`).join(' ')); }
console.log('\n9. all-version reference: 1.4.1 (eranfuh, Caba73) by stake');
for (const st of ['0.01/0.02', '0.05/0.1', '0.1/0.2', '0.25/0.5', '0.5/1']) { const xs = H.filter((h) => h.ver === '1.4.1' && h.blinds === st).map((h) => h.r); if (xs.length > 50) console.log(`   ${padE(st, 10)} ${stat(xs)}`); }
