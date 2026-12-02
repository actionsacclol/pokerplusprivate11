import fs from 'node:fs';
const S = JSON.parse(fs.readFileSync('ops-sessions.json', 'utf8'));
const R = JSON.parse(fs.readFileSync('ops-runs.json', 'utf8'));
const runById = new Map(); for (const r of R) runById.set(r.id, r);
const classify = (m) => {
  if (!m) return 'none';
  if (/Stopped by you|Panic hotkey|Application closing|AI client|stop_all/i.test(m)) return /Application closing/.test(m) ? 'manual:app-close' : /Panic/.test(m) ? 'manual:panic' : 'manual';
  if (/stop-loss/.test(m)) return 'stop-loss';
  if (/stop-win/.test(m)) return 'stop-win';
  if (/hand limit|-hand limit/.test(m)) return 'hand-limit';
  if (/minutes, at this session/.test(m)) return 'time-limit';
  if (/table changed mid-session/.test(m)) return 'table-change:tableId';
  if (/stake changed mid-session/.test(m)) return 'table-change:stake';
  if (/Could not read the blinds/.test(m)) return 'table-change:blinds-unread';
  if (/No seat named/.test(m)) return 'seat-lost:hero-missing';
  if (/Your seat is empty but the pot/.test(m)) return 'seat-lost:unexplained-bench';
  if (/Your stack is empty/.test(m)) return 'busted';
  if (/sitting you out and there are no chips/.test(m)) return 'busted:bench';
  if (/back in the sit-out/.test(m)) return 'action-failed:sit-back';
  if (/blocked|Blocked/.test(m)) return 'blocked-player';
  if (/Licence/.test(m)) return 'error:licence';
  if (/browser connection failed \d+ passes/.test(m)) return 'error:transport-gave-up';
  if (/Read or action failed/.test(m)) return 'error:' + (/(not connected|session with given id|context|target closed|websocket|frame)/i.test(m) ? 'transport-unclassified' : 'other');
  if (/get it all in|stack-off however|Allow all-ins/.test(m)) return 'all-in';
  if (/face down/.test(m)) return 'bad-read:face-down';
  if (/no action buttons/.test(m)) return 'bad-read:no-buttons';
  if (/card face\(s\) not in the card book/.test(m)) return 'unknown-card';
  if (/Could not work out your position/.test(m)) return 'bad-read:position';
  if (/same card twice/.test(m)) return 'bad-read:dup-card';
  if (/hole cards/.test(m)) return 'bad-read:hole-cards';
  if (/pot reads as zero/.test(m)) return 'bad-read:pot-zero';
  if (/Tried \d+ times|Could not find an enabled|click/i.test(m)) return 'action-failed:click';
  if (/tables are mounted|seats were read|multi-tabl/i.test(m)) return 'bad-read:multi-table';
  return 'other';
};
const vnum = (v) => { if (!v) return 0; const [a, b, c] = v.split('.').map(Number); return a * 10000 + b * 100 + (c || 0); };
const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
// autopilot sessions only
const auto = S.filter(s => s.mode !== 'assistant' && (s.stopRaw || s.hands > 0 || s.actions > 0));
for (const s of auto) {
  const run = runById.get(s.id);
  s.msg = s.stopRaw?.message ?? s.endRaw?.reason ?? run?.stopMessage ?? null;
  s.cls = classify(s.msg);
  s.runKind = run?.stopKind ?? null;
  s.day = s.id.slice(0, 10);
  s.era = s.day < '2026-08-16' ? 'A <=08-15 (pre transport fix)' : s.day < '2026-09-13' ? 'B 08-16..09-12 (1.5-1.8)' : 'C >=09-13 (1.8.0-late/1.9/2.x)';
}
console.log('autopilot sessions', auto.length, 'hands', auto.reduce((a, s) => a + s.hands, 0));
const others = auto.filter(s => s.cls === 'other' || s.cls === 'error:other'); 
console.log('UNCLASSIFIED samples:'); const seen = new Set(); for (const s of others) { const k = (s.msg || '').slice(0, 90); if (!seen.has(k)) { seen.add(k); console.log('  ', s.cls, '|', (s.msg || '').slice(0, 220)); } }
const byVer = {}; for (const s of auto) { byVer[s.appVersion] = byVer[s.appVersion] || { n: 0, h: 0 }; byVer[s.appVersion].n++; byVer[s.appVersion].h += s.hands; } console.log('by appVersion', JSON.stringify(byVer));
const table = (list, label) => {
  const g = {}; for (const s of list) (g[s.cls] = g[s.cls] || []).push(s);
  const tot = list.length; const hands = list.reduce((a, s) => a + s.hands, 0);
  console.log(`\n== ${label}: ${tot} runs, ${hands} hands, median ${med(list.map(s => s.hands))} hands, mean ${(hands / tot).toFixed(1)}, median dur ${(med(list.map(s => s.durMs)) / 60000).toFixed(1)} min, mean dur ${(mean(list.map(s => s.durMs)) / 60000).toFixed(1)} min`);
  const rowsOut = Object.entries(g).sort((a, b) => b[1].length - a[1].length);
  for (const [k, v] of rowsOut) console.log(`  ${k.padEnd(32)} ${String(v.length).padStart(4)} ${(100 * v.length / tot).toFixed(1).padStart(5)}%  med hands ${String(med(v.map(s => s.hands))).padStart(4)}  med min ${(med(v.map(s => s.durMs)) / 60000).toFixed(1)}`);
};
table(auto, 'ALL');
for (const era of [...new Set(auto.map(s => s.era))].sort()) table(auto.filter(s => s.era === era), era);
table(auto.filter(s => vnum(s.appVersion) >= 20000), 'appVersion >= 2.0.0');
// coarse kinds
const coarse = (c) => c.split(':')[0];
for (const era of [...new Set(auto.map(s => s.era))].sort()) { const l = auto.filter(s => s.era === era); const g = {}; for (const s of l) g[coarse(s.cls)] = (g[coarse(s.cls)] || 0) + 1; console.log(era, Object.entries(g).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${(100 * n / l.length).toFixed(1)}%`).join(', ')); }
// restart latency: per user, time from this stop to next session start
const byUser = {}; for (const s of S) (byUser[s.user] = byUser[s.user] || []).push(s);
const gaps = {};
for (const [u, list] of Object.entries(byUser)) {
  list.sort((a, b) => (a.startAt ?? 0) - (b.startAt ?? 0));
  for (let i = 0; i < list.length - 1; i++) { const s = list[i], n = list[i + 1]; if (!s.cls || !s.endAt || !n.startAt) continue; const gap = (n.startAt - s.endAt) / 60000; if (gap < 0) continue; (gaps[coarse(s.cls)] = gaps[coarse(s.cls)] || []).push(gap); }
}
console.log('\n== restart latency after a stop (minutes to the same user\'s next session start)');
for (const [k, v] of Object.entries(gaps).sort((a, b) => b[1].length - a[1].length)) { const s = [...v].sort((a, b) => a - b); const q = (p) => s[Math.floor(p * (s.length - 1))]; console.log(`  ${k.padEnd(16)} n=${String(v.length).padStart(4)}  p25 ${q(.25).toFixed(1)}  med ${q(.5).toFixed(1)}  p75 ${q(.75).toFixed(1)}  share<=2min ${(100 * v.filter(x => x <= 2).length / v.length).toFixed(0)}%  share<=10min ${(100 * v.filter(x => x <= 10).length / v.length).toFixed(0)}%  share>60min ${(100 * v.filter(x => x > 60).length / v.length).toFixed(0)}%`); }
// hands per hour by dealt-in table size
console.log('\n== hands/hour (sessions >= 20 hands, pace measured first hand -> last hand)');
const pace = auto.filter(s => s.hands >= 20 && s.lastHandT > s.firstHandT).map(s => ({ ...s, hph: (s.hands - 1) / ((s.lastHandT - s.firstHandT) / 3600000), size: s.dealtMean ?? (s.villMean != null ? null : null) }));
console.log('  all: n', pace.length, 'median hph', med(pace.map(p => p.hph)).toFixed(1), 'p25', [...pace.map(p => p.hph)].sort((a, b) => a - b)[Math.floor(pace.length * .25)].toFixed(1), 'p75', [...pace.map(p => p.hph)].sort((a, b) => a - b)[Math.floor(pace.length * .75)].toFixed(1));
const withSize = pace.filter(p => p.dealtMean != null);
for (const [lo, hi] of [[2, 3.5], [3.5, 5.5], [5.5, 7.5], [7.5, 10]]) { const l = withSize.filter(p => p.dealtMean >= lo && p.dealtMean < hi); if (l.length) console.log(`  dealt-in ${lo}-${hi}: n ${l.length} sessions, ${l.reduce((a, s) => a + s.hands, 0)} hands, median hph ${med(l.map(p => p.hph)).toFixed(1)}, hands-weighted ${(l.reduce((a, s) => a + s.hands - 1, 0) / l.reduce((a, s) => a + (s.lastHandT - s.firstHandT) / 3600000, 0)).toFixed(1)}`); }
const bySite = {}; for (const p of pace) { const k = `${p.site ?? '?'} ${p.blinds ?? '?'}`; (bySite[k] = bySite[k] || []).push(p); }
for (const [k, l] of Object.entries(bySite).sort((a, b) => b[1].length - a[1].length).slice(0, 12)) console.log(`  ${k.padEnd(24)} n ${String(l.length).padStart(3)}  hands ${String(l.reduce((a, s) => a + s.hands, 0)).padStart(6)}  hph ${(l.reduce((a, s) => a + s.hands - 1, 0) / l.reduce((a, s) => a + (s.lastHandT - s.firstHandT) / 3600000, 0)).toFixed(1)}  dealt ${mean(l.filter(x => x.dealtMean).map(x => x.dealtMean))?.toFixed(1)}`);
// uptime: per user-day, share of wall-clock between first start and last end actually spent in a run
fs.writeFileSync('ops-auto.json', JSON.stringify(auto.map(({ stopRaw, limits, obs, ...r }) => r)));
// agreement of classifier with runs.json stopKind
const agree = {}; for (const s of auto) if (s.runKind) { const k = `${s.runKind} -> ${coarse(s.cls)}`; agree[k] = (agree[k] || 0) + 1; } console.log('\nrunKind vs classifier', JSON.stringify(agree));
// runs lacking sessions (older exports): stopKind table from runs.json alone, by date
const runOnly = R.filter(r => r.stopKind); const g2 = {}; for (const r of runOnly) { const era = r.id.slice(0, 10) < '2026-08-16' ? 'A' : r.id.slice(0, 10) < '2026-09-13' ? 'B' : 'C'; g2[era] = g2[era] || {}; g2[era][r.stopKind] = (g2[era][r.stopKind] || 0) + 1; }
for (const [era, g] of Object.entries(g2).sort()) { const n = Object.values(g).reduce((a, b) => a + b, 0); console.log(`runs.json era ${era} n=${n}: ` + Object.entries(g).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v} (${(100 * v / n).toFixed(1)}%)`).join(', ')); const hs = runOnly.filter(r => (r.id.slice(0, 10) < '2026-08-16' ? 'A' : r.id.slice(0, 10) < '2026-09-13' ? 'B' : 'C') === era).map(r => r.hands); console.log(`   median hands ${med(hs)}, mean ${mean(hs).toFixed(1)}`); }
