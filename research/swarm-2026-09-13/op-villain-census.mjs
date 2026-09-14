// Opponent-profiling dossier, scratch 1: hands-per-villain distribution and
// cross-user / cross-week recurrence from every export's `opponents` block.
// Usage: node research/swarm-2026-09-13/op-villain-census.mjs
import fs from 'node:fs';
import path from 'node:path';

const D = 'C:/Users/Krypt/Desktop';
const files = [
  'krypt-poker-AnteUp7899-2026-09-13T06-29-26.json',
  'krypt-poker-eranfuh-2026-08-17T00-20-26.json',
  'krypt-poker-harrytides-2026-08-24T07-10-27.json',
  ...fs.readdirSync(path.join(D, 'datapok')).map((f) => 'datapok/' + f),
  ...fs.readdirSync(path.join(D, 'data')).filter((f) => f.endsWith('.json')).map((f) => 'data/' + f),
  ...fs.readdirSync(path.join(D, '1.7data')).filter((f) => f.endsWith('.json')).map((f) => '1.7data/' + f),
];

const userOf = (f) => {
  const m = /krypt-poker-(.+?)-\d{4}-/.exec(path.basename(f))[1];
  return m === 'CrapsCrus713' ? 'CrapsCruz713' : m;
};

// user -> villain -> best snapshot (max hands) across that user's exports.
const byUser = new Map();
const placeholder = /^Player \d+$/;
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(path.join(D, f), 'utf8'));
  const u = userOf(f);
  const m = byUser.get(u) ?? new Map();
  byUser.set(u, m);
  for (const [name, s] of Object.entries(j.opponents ?? {})) {
    if (placeholder.test(name) || !name.trim()) continue;
    const prev = m.get(name);
    if (!prev || (s.hands ?? 0) > prev.hands) m.set(name, { ...s, user: u, src: f });
  }
}

const users = [...byUser.keys()];
console.log('users', users.length, users.join(', '));

// Per-user distribution.
const th = [1, 20, 40, 100, 300, 1000];
console.log('\nPer-user villains by hands-with-that-user (counts of villains; and share of that user\'s villain-hands)');
console.log('user'.padEnd(14), 'villains', 'vHands'.padStart(8), ...th.map((t) => ('>=' + t).padStart(7)), '| share of vHands', ...th.map((t) => ('>=' + t).padStart(6)));
const all = [];
for (const u of users) {
  const vs = [...byUser.get(u).values()];
  all.push(...vs);
  const tot = vs.reduce((a, v) => a + v.hands, 0);
  const counts = th.map((t) => vs.filter((v) => v.hands >= t).length);
  const share = th.map((t) => vs.filter((v) => v.hands >= t).reduce((a, v) => a + v.hands, 0) / Math.max(1, tot));
  console.log(u.padEnd(14), String(vs.length).padStart(8), String(tot).padStart(8), ...counts.map((c) => String(c).padStart(7)), '|', ' '.repeat(15), ...share.map((s) => (s * 100).toFixed(0).padStart(5) + '%'));
}
const totAll = all.reduce((a, v) => a + v.hands, 0);
console.log('ALL pairs'.padEnd(14), String(all.length).padStart(8), String(totAll).padStart(8), ...th.map((t) => String(all.filter((v) => v.hands >= t).length).padStart(7)), '|', ' '.repeat(15), ...th.map((t) => ((all.filter((v) => v.hands >= t).reduce((a, v) => a + v.hands, 0) / totAll) * 100).toFixed(0).padStart(5) + '%'));

// Fleet-wide per villain: union across users (sum hands; users seen by; span).
const fleet = new Map();
for (const v of all) {
  const e = fleet.get(v.name) ?? { name: v.name, hands: 0, users: new Set(), first: Infinity, last: 0, showdowns: 0, perUser: [] };
  e.hands += v.hands;
  e.users.add(v.user);
  e.showdowns += v.showdowns ?? 0;
  e.first = Math.min(e.first, v.firstSeen ?? Infinity);
  e.last = Math.max(e.last, v.lastSeen ?? 0);
  e.perUser.push(v.hands);
  fleet.set(v.name, e);
}
const fv = [...fleet.values()];
console.log('\nFleet-wide distinct villains', fv.length, 'villain-hands', totAll);
console.log('villains seen by k users:', [1, 2, 3, 4, 5, 6, 7, 8].map((k) => `${k}:${fv.filter((v) => v.users.size === k).length}`).join('  '));
const multi = fv.filter((v) => v.users.size >= 2);
console.log('multi-user villains', multi.length, 'carry', multi.reduce((a, v) => a + v.hands, 0), 'villain-hands =', ((multi.reduce((a, v) => a + v.hands, 0) / totAll) * 100).toFixed(1) + '% of all villain-hands');
console.log('fleet-pooled villains by pooled hands:', th.map((t) => `>=${t}:${fv.filter((v) => v.hands >= t).length}`).join('  '));
console.log('share of villain-hands vs villains with pooled >=N:', th.map((t) => `>=${t}:${((fv.filter((v) => v.hands >= t).reduce((a, v) => a + v.hands, 0) / totAll) * 100).toFixed(0)}%`).join('  '));

// Span in days per villain, weighted by hands.
const dayMs = 86400e3;
const spans = fv.filter((v) => Number.isFinite(v.first) && v.last > 0).map((v) => ({ span: (v.last - v.first) / dayMs, hands: v.hands }));
const wspan = (lo, hi) => spans.filter((s) => s.span >= lo && s.span < hi).reduce((a, s) => a + s.hands, 0) / totAll;
console.log('\nhand-weighted share of villain-hands by villain span (first..last seen, days): <1:', (wspan(0, 1) * 100).toFixed(0) + '%', ' 1-7:', (wspan(1, 7) * 100).toFixed(0) + '%', ' 7-14:', (wspan(7, 14) * 100).toFixed(0) + '%', ' 14+:', (wspan(14, 1e9) * 100).toFixed(0) + '%');

// Cold-start value: for each (user, villain) pair, how many hands did OTHER users already hold?
// "coverage" = share of a user's villain-hands where the villain had >=N hands from someone (self or others).
console.log('\nCold-start: share of each user\'s villain-hands vs villains that OTHER users hold >=40 / >=100 hands on');
for (const u of users) {
  const vs = [...byUser.get(u).values()];
  const tot = vs.reduce((a, v) => a + v.hands, 0);
  let o40 = 0, o100 = 0, self40 = 0, either40 = 0;
  for (const v of vs) {
    const f = fleet.get(v.name);
    const others = f.hands - v.hands;
    if (others >= 40) o40 += v.hands;
    if (others >= 100) o100 += v.hands;
    if (v.hands >= 40) self40 += v.hands;
    if (v.hands >= 40 || others >= 40) either40 += v.hands;
  }
  console.log(u.padEnd(14), 'self>=40:', ((self40 / tot) * 100).toFixed(0).padStart(3) + '%', ' others>=40:', ((o40 / tot) * 100).toFixed(0).padStart(3) + '%', ' others>=100:', ((o100 / tot) * 100).toFixed(0).padStart(3) + '%', ' self|others>=40:', ((either40 / tot) * 100).toFixed(0).padStart(3) + '%');
}

// Top pooled villains.
fv.sort((a, b) => b.hands - a.hands);
console.log('\nTop 15 pooled villains: name hands users showdowns span(d)');
for (const v of fv.slice(0, 15)) console.log(v.name.padEnd(18), String(v.hands).padStart(6), String(v.users.size).padStart(3), String(v.showdowns).padStart(5), ((v.last - v.first) / dayMs).toFixed(0).padStart(5));

// Per-villain expected reliability: hands per villain per session-hour? Use mean hands per (user,villain) pair.
const pairHands = all.map((v) => v.hands).sort((a, b) => a - b);
const q = (p) => pairHands[Math.floor(p * (pairHands.length - 1))];
console.log('\n(user,villain) pair hands: n', pairHands.length, 'p50', q(0.5), 'p75', q(0.75), 'p90', q(0.9), 'p99', q(0.99), 'max', q(1));

// Stat denominators: how many pairs have enough for f3b / fcb reads
const fcb8 = all.filter((v) => (v.facedCbetHands ?? 0) >= 8).length;
const f3b5 = all.filter((v) => (v.facedThreeBetHands ?? 0) >= 5).length;
const sd10 = all.filter((v) => (v.showdowns ?? 0) >= 10).length;
console.log('pairs with facedCbet>=8:', fcb8, ' facedThreeBet>=5:', f3b5, ' showdowns>=10:', sd10);
// Fleet pooled
const fcb8f = 0;
let pooledFcb = 0, pooledF3b = 0, pooledSd = 0;
{
  const agg = new Map();
  for (const v of all) {
    const e = agg.get(v.name) ?? { fcb: 0, f3b: 0, sd: 0 };
    e.fcb += v.facedCbetHands ?? 0; e.f3b += v.facedThreeBetHands ?? 0; e.sd += v.showdowns ?? 0;
    agg.set(v.name, e);
  }
  for (const e of agg.values()) { if (e.fcb >= 8) pooledFcb++; if (e.f3b >= 5) pooledF3b++; if (e.sd >= 10) pooledSd++; }
}
console.log('fleet-pooled villains with facedCbet>=8:', pooledFcb, ' facedThreeBet>=5:', pooledF3b, ' showdowns>=10:', pooledSd);

fs.writeFileSync(path.join('C:/Users/Krypt/Desktop/pokerai/research/swarm-2026-09-13', 'op-villain-census.json'), JSON.stringify({ users, pairs: all.map((v) => ({ user: v.user, name: v.name, hands: v.hands })), fleet: fv.map((v) => ({ name: v.name, hands: v.hands, users: [...v.users], first: v.first, last: v.last })) }));
