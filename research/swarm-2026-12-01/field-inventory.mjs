// Read-only inventory of every session on this machine (exports + raw folders), one row per session id+source.
import fs from 'node:fs';
import path from 'node:path';
const H = 'C:/Users/Krypt';
const exportDirs = [`${H}/Downloads`, `${H}/Desktop`, `${H}/Desktop/data`, `${H}/Desktop/datapok`, `${H}/Desktop/1.7data`];
const rawDirs = [`${H}/Desktop/1.7data`, `${H}/Desktop/data/sessions`, `${H}/AppData/Roaming/Krypt Poker+/sessions`, `${H}/Desktop`, `${H}/Downloads`];
const extra = process.argv.slice(2);
const rows = [];
function row(id, events, user, src, hdr) {
  const start = events.find((e) => e.kind === 'session-start') ?? {};
  const hands = events.filter((e) => e.kind === 'hand');
  const at = start.at ?? events.find((e) => e.at)?.at ?? null;
  const lastAt = events.reduce((m, e) => Math.max(m, e.at ?? 0), 0) || null;
  rows.push({
    id, user, src, hdrVersion: hdr?.appVersion ?? null, appVersion: start.appVersion ?? null, hash: start.strategyHash ?? null,
    mode: start.mode ?? 'autopilot?', style: start.style ?? null, tuning: start.tuning ?? null, reads: start.useOpponentReads ?? null,
    bluff: start.bluff ?? null, site: start.site ?? null, currency: start.currency ?? null, playMoney: start.playMoney ?? null,
    blinds: start.blinds ?? null, hero: start.hero ?? null, at, lastAt, hands: hands.length,
    decisions: events.filter((e) => e.kind === 'decision').length, actions: events.filter((e) => e.kind === 'action').length,
    handStarts: events.filter((e) => e.kind === 'hand-start').length, rebuys: events.filter((e) => e.kind === 'rebuy').length,
    netBB: hands.length ? hands[hands.length - 1].netBB : null, n: events.length,
  });
}
const seenFiles = new Set();
for (const d of [...exportDirs, ...extra]) {
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d)) {
    if (!/^krypt-poker-.*\.json$/.test(f)) continue;
    const full = path.join(d, f);
    const key = f + '|' + fs.statSync(full).size;
    if (seenFiles.has(key)) continue; seenFiles.add(key);
    let o; try { o = JSON.parse(fs.readFileSync(full, 'utf8')); } catch (e) { console.error('UNREADABLE', full, e.message); continue; }
    const who = /krypt-poker-(.+?)-\d{4}-/.exec(f)?.[1] ?? f;
    const hdr = { appVersion: o.appVersion, exportedAt: o.exportedAt, keys: Object.keys(o) };
    console.error(`export ${full}  header=${JSON.stringify({ v: o.appVersion, exportedAt: o.exportedAt, keys: Object.keys(o) })} sessions=${Object.keys(o.sessions ?? {}).length}`);
    for (const sid of Object.keys(o.sessions ?? {})) row(sid, Object.values(o.sessions[sid]), who, 'export:' + f, hdr);
  }
}
for (const d of [...rawDirs, ...extra]) {
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f, 'session.jsonl');
    if (!fs.existsSync(p)) continue;
    const lines = fs.readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const st = lines.find((e) => e.kind === 'session-start');
    row(f, lines, 'folder:' + (st?.hero ?? '?'), 'raw:' + d.replace(H, '~'), null);
  }
}
fs.writeFileSync(new URL('./field-inventory.json', import.meta.url), JSON.stringify(rows));
const iso = (t) => (t ? new Date(t).toISOString().slice(0, 16) : '?');
const CUT = Date.parse('2026-09-18T12:00:00Z');
console.log(`total rows ${rows.length}; distinct ids ${new Set(rows.map((r) => r.id)).size}`);
const byV = {};
for (const r of rows) { const k = r.appVersion ?? '(none)'; (byV[k] ??= { s: new Set(), h: 0, ids: new Map() }); if (!byV[k].ids.has(r.id) || byV[k].ids.get(r.id) < r.hands) byV[k].ids.set(r.id, r.hands); }
console.log('\nby session-start appVersion (deduped on id, max hands):');
for (const [k, v] of Object.entries(byV).sort()) console.log(`  ${k.padEnd(8)} sessions ${String(v.ids.size).padStart(4)} hands ${[...v.ids.values()].reduce((a, b) => a + b, 0)}`);
const maxAt = rows.reduce((m, r) => Math.max(m, r.at ?? 0), 0);
console.log('\nlatest session start anywhere:', iso(maxAt));
console.log('\nsessions starting after 2026-09-18T12:00Z, or on appVersion >= 2.6:');
for (const r of rows.filter((r) => (r.at ?? 0) >= CUT || /^2\.[6-9]/.test(r.appVersion ?? '')).sort((a, b) => a.at - b.at))
  console.log(`  ${r.id} ${iso(r.at)}..${iso(r.lastAt)} v=${r.appVersion} hash=${r.hash} mode=${r.mode} user=${r.user} hero=${r.hero} site=${r.site} cur=${r.currency} play=${r.playMoney} blinds=${r.blinds} hands=${r.hands} dec=${r.decisions} act=${r.actions} hs=${r.handStarts} rebuy=${r.rebuys} net=${r.netBB} src=${r.src}`);
console.log('\nlatest 12 session starts per source file:');
const bySrc = {};
for (const r of rows) (bySrc[r.src] ??= []).push(r);
for (const [s, rs] of Object.entries(bySrc)) { const mx = rs.reduce((m, r) => Math.max(m, r.at ?? 0), 0); const mn = rs.reduce((m, r) => Math.min(m, r.at ?? Infinity), Infinity); console.log(`  ${s}: ${rs.length} sessions, ${rs.reduce((a, r) => a + r.hands, 0)} hands, ${iso(mn)} .. ${iso(mx)}, versions ${[...new Set(rs.map((r) => r.appVersion))].join(',')}`); }
