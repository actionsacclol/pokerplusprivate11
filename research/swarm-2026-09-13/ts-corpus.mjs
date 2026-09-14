// Table-selection dossier — corpus builder.
// One record per hero hand across every export and raw session folder on disk,
// with the villain snapshot the bot held at hero's first decision of the hand.
// Output: ts-corpus.json next to this file.
import fs from 'node:fs';
import path from 'node:path';

const DESK = 'C:/Users/Krypt/Desktop';
const SOURCES = [
  { dir: `${DESK}`, round: 'root' },
  { dir: `${DESK}/data`, round: '08-15' },
  { dir: `${DESK}/datapok`, round: '08-21' },
  { dir: `${DESK}/1.7data`, round: '09-01' },
];
const EXCLUDE_SESSIONS = new Set(['2026-08-16T18-47-28', '2026-09-13T01-00-23']);
const PLACEHOLDER = /^Player \d+$/;

const sessions = new Map(); // id -> rec
const books = []; // {user, file, round, exportedAt, opponents}
function add(id, user, source, round, events) {
  events = [...events].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const start = events.find((e) => e.kind === 'session-start') ?? null;
  const prev = sessions.get(id);
  if (prev && events.length <= prev.events.length) return;
  sessions.set(id, { id, user, source, round, events, start });
}
for (const { dir, round } of SOURCES) {
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    if (/^krypt-poker-.*\.json$/.test(f)) {
      const o = JSON.parse(fs.readFileSync(full, 'utf8'));
      const who = /krypt-poker-(.+?)-\d{4}-/.exec(f)?.[1] ?? f;
      for (const sid of Object.keys(o.sessions ?? {})) add(sid, who, f, round, Object.values(o.sessions[sid]));
      books.push({ user: who, file: f, round, exportedAt: o.exportedAt, appVersion: o.appVersion, opponents: o.opponents ?? {} });
    } else if (round === '09-01' && fs.statSync(full).isDirectory() && fs.existsSync(path.join(full, 'session.jsonl'))) {
      const lines = fs.readFileSync(path.join(full, 'session.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
      const start = lines.find((e) => e.kind === 'session-start');
      add(f, start?.hero ?? 'folder', `folder:${f}`, round, lines);
    }
  }
}

const isActed = (e) => e.kind === 'decision' && e.mode !== 'assistant';
const VPIP_ACTIONS = new Set(['CALL', 'RAISE', 'ALL-IN', 'BET']);
const labelOf = (vpip, pfr) => {
  if (vpip == null || pfr == null) return null;
  const passive = vpip - pfr;
  if (vpip > 0.45) return passive > 0.3 ? 'calling station' : 'maniac';
  if (vpip > 0.28) return passive > 0.18 ? 'loose passive' : 'loose aggressive';
  if (vpip > 0.16) return passive > 0.1 ? 'solid' : 'tight aggressive';
  return 'rock';
};

const hands = [];
const fileStats = new Map(); // source -> {hands, foldOnly, foldOnlyBad}
for (const s of sessions.values()) {
  const st = s.start ?? {};
  const version = st.appVersion ?? '?';
  const stake = st.blinds ?? '?';
  let cur = [];
  let idx = 0;
  let maxPot = 0;
  for (const e of s.events) {
    if ((e.kind === 'decision' || e.kind === 'action') && Number.isFinite(e.potBB)) {
      maxPot = Math.max(maxPot, e.potBB + (e.toCallBB ?? 0) + (e.sizeBB ?? 0));
    }
    cur.push(e);
    if (e.kind !== 'hand') continue;
    idx++;
    const decisions = cur.filter(isActed);
    const pre = decisions.filter((d) => d.street === 'preflop');
    const first = pre[0] ?? decisions[0] ?? null;
    const heroVpip = pre.some((d) => VPIP_ACTIONS.has(d.action));
    const foldOnly = decisions.length > 0 && decisions.every((d) => d.street === 'preflop' && d.action === 'FOLD');
    const allIn = decisions.some((d) => d.action === 'ALL-IN' || (d.sizeBB != null && d.stackBB && d.sizeBB >= 0.9 * d.stackBB));
    const committed = Math.max(e.heroCommittedBB ?? 0, -(e.resultBB ?? 0), ...decisions.map((d) => (d.committedBB ?? 0) + (d.sizeBB ?? 0)));
    const snap = (first?.opponents ?? []).filter((o) => o.name && !PLACEHOLDER.test(o.name)).map((o) => ({
      name: o.name, hands: o.hands ?? 0,
      vpip: o.vpip ?? null, pfr: o.pfr ?? null,
      label: o.label ?? labelOf(o.vpip ?? null, o.pfr ?? null),
      showdowns: o.showdowns ?? 0, maxBetBB: o.maxBetBB ?? null,
    }));
    const placeholders = (first?.opponents ?? []).filter((o) => o.name && PLACEHOLDER.test(o.name)).length;
    const fs0 = fileStats.get(s.source) ?? { user: s.user, hands: 0, foldOnly: 0, foldOnlyBad: 0, version: new Set() };
    fs0.hands++;
    fs0.version.add(version);
    if (foldOnly) { fs0.foldOnly++; if (Math.abs(e.resultBB ?? 0) > 3) fs0.foldOnlyBad++; }
    fileStats.set(s.source, fs0);
    // preflop first-decision context
    const unraised = first && first.street === 'preflop' && (first.toCallBB ?? 0) <= 1.0001 && !first.facingPreflopRaise;
    const limpers = unraised ? Math.max(0, Math.round((first.potBB - 1.5 - (first.committedBB ?? 0)) / 1)) : null;
    hands.push({
      user: s.user, sid: s.id, source: s.source, round: s.round, version, stake, cpb: st.chipsPerBB ?? null,
      table: st.table ?? null, tuning: st.tuning ? JSON.stringify(st.tuning) : null, reads: st.useOpponentReads ?? null,
      idx, n: e.n, at: e.at,
      result: e.resultBB ?? 0, net: e.netBB ?? null, stackEnd: e.stackBB ?? null,
      committed, heroAgg: !!e.heroWasAggressor, heroVpip, foldOnly, allIn, nDec: decisions.length,
      street: decisions.length ? decisions[decisions.length - 1].street : null,
      maxPot,
      villains: first?.villains ?? null, seatsCfg: first?.seats ?? null, position: first?.position ?? null,
      stackBB: first?.stackBB ?? null, effBB: first?.effectiveBB ?? null,
      potFirst: first?.potBB ?? null, toCallFirst: first?.toCallBB ?? null, facingRaise: first?.facingPreflopRaise ?? null,
      unraised: !!unraised, limpers,
      snap, placeholders,
      excluded: EXCLUDE_SESSIONS.has(s.id),
    });
    cur = [];
    maxPot = 0;
  }
}

const out = { built: new Date().toISOString(), sessions: sessions.size, hands, fileStats: [...fileStats].map(([k, v]) => ({ source: k, ...v, version: [...v.version] })), books: books.map((b) => ({ ...b, nOpp: Object.keys(b.opponents).length })) };
fs.writeFileSync(new URL('./ts-corpus.json', import.meta.url), JSON.stringify(out));
console.log('sessions', sessions.size, 'hands', hands.length);
for (const f of out.fileStats) console.log(f.source.padEnd(60), f.user.padEnd(14), String(f.hands).padStart(6), 'fold-only', String(f.foldOnly).padStart(5), 'bad', String(f.foldOnlyBad).padStart(4), (100 * f.foldOnlyBad / Math.max(1, f.foldOnly)).toFixed(1) + '%', f.version.join(','));
