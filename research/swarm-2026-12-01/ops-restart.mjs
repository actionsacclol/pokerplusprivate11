import fs from 'node:fs';
const A = JSON.parse(fs.readFileSync('ops-auto.json', 'utf8'));
const coarse = (c) => c.split(':')[0];
const byUser = {}; for (const s of A) (byUser[s.user] = byUser[s.user] || []).push(s);
const out = {};
const add = (k, f, v) => { out[k] = out[k] || { n: 0, sameTable: 0, sameTable10: 0, diffTable10: 0, sameStake: 0, none60: 0, gapsSame: [], lostMin: [] }; out[k][f] += v; };
let userDays = {};
for (const [u, list] of Object.entries(byUser)) {
  list.sort((a, b) => a.startAt - b.startAt);
  for (let i = 0; i < list.length; i++) {
    const s = list[i], n = list[i + 1];
    const k = s.cls;
    add(k, 'n', 1);
    if (n && n.startAt >= s.endAt) {
      const gap = (n.startAt - s.endAt) / 60000;
      if (s.table && n.table && s.table === n.table) { add(k, 'sameTable', 1); if (gap <= 10) { add(k, 'sameTable10', 1); out[k].gapsSame.push(gap); } }
      else if (gap <= 10) add(k, 'diffTable10', 1);
      if (gap > 60) add(k, 'none60', 1);
      out[k].lostMin.push(Math.min(gap, 60));
    } else add(k, 'none60', 1);
    const d = `${u}|${s.day}`; userDays[d] = userDays[d] || { run: 0, first: s.startAt, last: s.endAt, hands: 0, n: 0 }; userDays[d].run += s.durMs; userDays[d].last = Math.max(userDays[d].last, s.endAt); userDays[d].hands += s.hands; userDays[d].n++;
  }
}
const med = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
console.log('class'.padEnd(32), 'n', 'next=sameTable', 'same<=10min', 'diff<=10min', 'no restart 60m', 'median gap(same)');
for (const [k, v] of Object.entries(out).sort((a, b) => b[1].n - a[1].n)) console.log(k.padEnd(32), String(v.n).padStart(4), String(v.sameTable).padStart(5), `${String(v.sameTable10).padStart(5)} (${(100 * v.sameTable10 / v.n).toFixed(0)}%)`, `${String(v.diffTable10).padStart(5)} (${(100 * v.diffTable10 / v.n).toFixed(0)}%)`, `${String(v.none60).padStart(5)} (${(100 * v.none60 / v.n).toFixed(0)}%)`, med(v.gapsSame).toFixed(1));
// eras
for (const era of ['A', 'B', 'C']) {
  const l = A.filter(s => s.era.startsWith(era)); const users = new Set(l.map(s => s.user));
  console.log(`\nera ${era}: users ${[...users].join(',')}`);
}
// user-day uptime
const ud = Object.values(userDays).filter(d => d.n >= 2 && d.last - d.first > 30 * 60000);
const up = ud.map(d => d.run / (d.last - d.first));
console.log('\nuser-days with >=2 runs:', ud.length, 'median in-run share of first-start..last-end', med(up).toFixed(2), 'mean', (up.reduce((a, b) => a + b, 0) / up.length).toFixed(2), 'median runs/day', med(ud.map(d => d.n)), 'median hands/day', med(ud.map(d => d.hands)));
// blinds-unread detail
for (const s of A.filter(s => s.cls === 'table-change:blinds-unread' || (s.era.startsWith('C') && s.cls.startsWith('table-change')))) console.log(s.id, s.user, s.appVersion, s.cls, 'hands', s.hands, 'dur', (s.durMs / 60000).toFixed(0), 'lastHand->stop s', ((s.durMs - s.lastHandT) / 1000).toFixed(0), 'table', s.table, s.blinds, s.site, '|', (s.msg || '').slice(0, 80));
// era C list
console.log('\nERA C sessions'); for (const s of A.filter(s => s.era.startsWith('C')).sort((a, b) => a.startAt - b.startAt)) console.log(s.id, s.user.padEnd(11), (s.appVersion || '').padEnd(6), s.cls.padEnd(28), String(s.hands).padStart(4), (s.durMs / 60000).toFixed(0).padStart(4) + 'm', s.blinds, 'allIn', s.allowAllIn, 'maxH', s.limits?.maxHands);
