// Shared loader for the 1.7 round: reads single-file exports AND raw session
// folders, normalises to one session per id, dedups across sources.
import fs from 'node:fs';
import path from 'node:path';

export const DIR = process.env.ROUND_DIR ?? 'C:/Users/Krypt/Desktop/1.7data';

export function loadAll(dir = DIR) {
  const sessions = new Map(); // id -> {id, user, source, events, start, runs}
  const dupes = [];
  const runs = new Map();
  const add = (id, user, source, events) => {
    events = [...events].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    const start = events.find((e) => e.kind === 'session-start') ?? null;
    const rec = { id, user, source, events, start };
    const prev = sessions.get(id);
    if (prev) {
      dupes.push({ id, a: prev.source, b: source, aEv: prev.events.length, bEv: events.length });
      if (events.length <= prev.events.length) return;
    }
    sessions.set(id, rec);
  };
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    if (/^krypt-poker-.*\.json$/.test(f)) {
      const o = JSON.parse(fs.readFileSync(full, 'utf8'));
      const who = /krypt-poker-(.+?)-\d{4}-/.exec(f)?.[1] ?? f;
      for (const sid of Object.keys(o.sessions ?? {})) add(sid, who, `export:${who}`, Object.values(o.sessions[sid]));
      for (const r of o.runs?.runs ?? []) runs.set(r.id, { ...r, user: who });
    } else if (fs.statSync(full).isDirectory() && fs.existsSync(path.join(full, 'session.jsonl'))) {
      const lines = fs.readFileSync(path.join(full, 'session.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
      const start = lines.find((e) => e.kind === 'session-start');
      add(f, `folder:${start?.hero ?? '?'}`, `folder:${f}`, lines);
    }
  }
  return { sessions, dupes, runs };
}

export const isActed = (e) => e.kind === 'decision' && e.mode !== 'assistant';

/** Split a session's events into hands: everything up to and including each `hand` event. */
export function hands(sess) {
  const out = [];
  let cur = [];
  let maxPot = 0;
  for (const e of sess.events) {
    if ((e.kind === 'decision' || e.kind === 'action') && Number.isFinite(e.potBB)) {
      maxPot = Math.max(maxPot, e.potBB + (e.toCallBB ?? 0) + (e.sizeBB ?? 0));
    }
    cur.push(e);
    if (e.kind === 'hand') {
      const decisions = cur.filter(isActed);
      const actions = cur.filter((x) => x.kind === 'action');
      const obs = cur.filter((x) => x.kind === 'observation');
      out.push({ sess, hand: e, events: cur, decisions, actions, obs, maxPot });
      cur = [];
      maxPot = 0;
    }
  }
  return out;
}

export function spread(xs) {
  const n = xs.length;
  if (n < 2) return { n, mean: n ? xs[0] : 0, sd: 0, half: Infinity };
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  return { n, mean, sd, half: (1.96 * sd) / Math.sqrt(n) };
}
export const bb100 = (xs) => { const s = spread(xs); return { ...s, rate: s.mean * 100, ci: s.half * 100 }; };
export const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : 'n/a');
export const pad = (s, w) => String(s).padStart(w);
export const padE = (s, w) => String(s).padEnd(w);
