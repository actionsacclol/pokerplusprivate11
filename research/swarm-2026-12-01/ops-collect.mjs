// Read-only: collects one row per recorded session from every export + raw session folder on this machine.
import fs from 'node:fs';
import path from 'node:path';
const H = 'C:/Users/Krypt';
const exportDirs = [`${H}/Downloads`, `${H}/Desktop`, `${H}/Desktop/data`, `${H}/Desktop/datapok`, `${H}/Desktop/1.7data`];
const rawDirs = [[`${H}/Desktop/1.7data`, '1.7data-raw'], [`${H}/Desktop/data/sessions`, 'data-raw'], [`${H}/AppData/Roaming/Krypt Poker+/sessions`, 'local']];
const rows = new Map();
function summarise(id, events, user, src, exportVersion) {
  if (!events?.length) return;
  const start = events.find(e => e.kind === 'session-start') ?? events[0];
  const stop = [...events].reverse().find(e => e.kind === 'stop');
  const end = [...events].reverse().find(e => e.kind === 'session-end');
  const hands = events.filter(e => e.kind === 'hand');
  const hs = events.filter(e => e.kind === 'hand-start');
  const acts = events.filter(e => e.kind === 'action');
  const decisions = events.filter(e => e.kind === 'decision');
  const lastT = events.reduce((m, e) => Math.max(m, e.t ?? 0), 0);
  const firstAt = start.at ?? events.find(e => e.at)?.at ?? null;
  const lastAt = events.reduce((m, e) => Math.max(m, e.at ?? 0), 0) || null;
  const dealt = hs.map(h => (h.seats ?? []).length).filter(Boolean);
  const vill = decisions.map(d => d.villains).filter(v => v != null);
  const obs = {}; for (const e of events) if (e.kind === 'observation') obs[e.what] = (obs[e.what] || 0) + 1;
  const skips = events.filter(e => e.kind === 'skip').length;
  const rebuys = events.filter(e => e.kind === 'rebuy').length;
  const row = {
    id, user, src, appVersion: start.appVersion ?? exportVersion ?? null, mode: start.mode ?? null,
    strategyHash: start.strategyHash ?? null, site: start.site ?? null, currency: start.currency ?? null, playMoney: start.playMoney ?? null,
    table: start.table ?? null, blinds: start.blinds ?? null, chipsPerBB: start.chipsPerBB ?? null, seatsSetting: start.seats ?? null,
    allowAllIn: start.limits?.allowAllIn ?? start.allowAllIn ?? null, limits: start.limits ?? null,
    startAt: firstAt, endAt: lastAt, durMs: lastT || (firstAt && lastAt ? lastAt - firstAt : 0),
    hands: hands.length, handStarts: hs.length, actions: acts.length, decisions: decisions.length,
    stopKind: stop?.kind_ ?? stop?.stopKind ?? stop?.reason ?? null, stopRaw: stop ? Object.fromEntries(Object.entries(stop).filter(([k]) => !['seq'].includes(k))) : null,
    endRaw: end ? { reason: end.reason, kind: end.kind_ } : null,
    netBB: hands.length ? hands[hands.length - 1].netBB : (stop?.netBB ?? null),
    dealtMean: dealt.length ? dealt.reduce((a, b) => a + b, 0) / dealt.length : null,
    villMean: vill.length ? vill.reduce((a, b) => a + b, 0) / vill.length : null,
    obs, skips, rebuys, nEvents: events.length,
    firstHandT: hands[0]?.t ?? null, lastHandT: hands.length ? hands[hands.length - 1].t : null,
  };
  const key = `${id}|${row.table ?? ''}`;
  const prev = rows.get(key);
  if (!prev || prev.nEvents < row.nEvents) rows.set(key, row);
}
const runsAll = new Map();
for (const d of exportDirs) {
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d)) {
    if (!/^krypt-poker-.*\.json$/.test(f)) continue;
    let j; try { j = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); } catch (e) { console.error('skip', f, e.message); continue; }
    const user = j.settings?.tableUsername ?? f.split('-')[2];
    for (const r of j.runs?.runs ?? []) { const k = `${user}|${r.id}`; const p = runsAll.get(k); if (!p || (p.endedAt == null && r.endedAt != null)) runsAll.set(k, { ...r, user, exportApp: j.appVersion }); }
    const s = j.sessions ?? {};
    for (const [id, events] of Object.entries(s)) summarise(id, events, user, f, j.appVersion);
    console.error('read', f, Object.keys(s).length, 'sessions', (j.runs?.runs ?? []).length, 'runs');
  }
}
for (const [d, label] of rawDirs) {
  if (!fs.existsSync(d)) continue;
  for (const id of fs.readdirSync(d)) {
    const p = path.join(d, id, 'session.jsonl');
    if (!fs.existsSync(p)) continue;
    const events = fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    summarise(id, events, label, label, null);
  }
}
fs.writeFileSync('ops-sessions.json', JSON.stringify([...rows.values()]));
fs.writeFileSync('ops-runs.json', JSON.stringify([...runsAll.values()]));
console.log('sessions', rows.size, 'runs', runsAll.size);
const sample = [...rows.values()].filter(r => r.stopRaw).slice(-2); console.log(JSON.stringify(sample, null, 1).slice(0, 3000));
