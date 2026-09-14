// Everybody's hands: replay 1.7data frames.jsonl through the built hand-history
// module, and read AnteUp's native 1.8.0 hand-start/act/cards/hand-end events.
// Output: ts-hh.json — one record per table hand with every seat's result,
// the inferred actions, and the villain snapshot the bot held during the hand.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = 'C:/Users/Krypt/Desktop/pokerai';
const { HandHistoryBuilder } = await import(pathToFileURL(path.join(REPO, 'tests/.build/hand-history.mjs')).href);
const DESK = 'C:/Users/Krypt/Desktop';
const PLACEHOLDER = /^Player \d+$/;
const EXCLUDE = new Set(['2026-08-16T18-47-28', '2026-09-13T01-00-23']);

const out = [];

function groupEvents(hh, sessionMeta, heroEvents) {
  // hh: list of HHEvents in order. heroEvents: session events (decision/hand).
  const byHand = new Map();
  for (const ev of hh) {
    if (!byHand.has(ev.hand)) byHand.set(ev.hand, { start: null, acts: [], cards: [], end: null });
    const h = byHand.get(ev.hand);
    if (ev.kind === 'hand-start') h.start = ev;
    else if (ev.kind === 'act') h.acts.push(ev);
    else if (ev.kind === 'cards') h.cards.push(ev);
    else if (ev.kind === 'hand-end') h.end = ev;
  }
  const decisions = heroEvents.filter((e) => e.kind === 'decision' && e.mode !== 'assistant').sort((a, b) => a.at - b.at);
  const heroHands = heroEvents.filter((e) => e.kind === 'hand').sort((a, b) => a.at - b.at);
  for (const [no, h] of byHand) {
    if (!h.start || !h.end) continue;
    const t0 = h.start.at, t1 = h.end.at;
    const decs = decisions.filter((d) => d.at >= t0 - 500 && d.at <= t1 + 500);
    const snapDec = decs.find((d) => d.opponents && d.opponents.length) ?? null;
    const snap = (snapDec?.opponents ?? []).filter((o) => o.name && !PLACEHOLDER.test(o.name)).map((o) => ({ name: o.name, hands: o.hands ?? 0, vpip: o.vpip ?? null, pfr: o.pfr ?? null, label: o.label ?? null }));
    // hero's own hand event: the first `hand` event stamped after the hand-end (settle grace) but before the next hand-end
    const heroHand = heroHands.find((x) => x.at >= t1 - 1000 && x.at <= t1 + 8000) ?? null;
    out.push({
      ...sessionMeta,
      hand: no, at: t0, button: h.start.button,
      seats: h.start.seats.map((s) => ({ seat: s.seat, name: s.name, pos: s.position, stack: s.stackBB, hero: !!s.hero })),
      acts: h.acts.map((a) => [a.street, a.seat, a.action, a.amountBB, a.toBB, a.potBB, a.via]),
      shown: h.cards.map((c) => ({ seat: c.seat, cards: c.cards })),
      results: h.end.results.map((r) => ({ seat: r.seat, name: r.name, d: r.deltaBB })),
      rake: h.end.rakeBB ?? null, pot: h.end.potBB, board: h.end.board, closedBy: h.end.closedBy,
      heroResult: heroHand?.resultBB ?? null, heroCommitted: heroHand?.heroCommittedBB ?? null, heroN: heroHand?.n ?? null,
      heroDecisions: decs.map((d) => [d.street, d.action, d.sizeBB ?? 0, d.villains ?? null, d.position ?? null]),
      snap,
    });
  }
}

// ── 1.7data raw folders ─────────────────────────────────────────────────────
for (const d of fs.readdirSync(`${DESK}/1.7data`)) {
  const dir = path.join(`${DESK}/1.7data`, d);
  if (!fs.existsSync(path.join(dir, 'frames.jsonl'))) continue;
  if (EXCLUDE.has(d)) continue;
  const sess = fs.readFileSync(path.join(dir, 'session.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const st = sess.find((e) => e.kind === 'session-start') ?? {};
  const b = new HandHistoryBuilder();
  b.reset();
  const hh = [];
  const lines = fs.readFileSync(path.join(dir, 'frames.jsonl'), 'utf8').split('\n');
  let last = null;
  for (const line of lines) {
    if (!line) continue;
    let f;
    try { f = JSON.parse(line); } catch { continue; }
    if (f.tb) continue; // second table mounted — extractor assumptions broken
    const seats = f.s.map((s, i) => {
      const flags = s[5] ?? '';
      return {
        index: i, name: s[0] ?? '', stackBB: s[1] ?? 0, betBB: s[2] ?? 0, betSource: s[3] ?? null, lastAction: s[4] ?? null,
        empty: flags.includes('e'), folded: flags.includes('f'), dealtIn: flags.includes('d'), active: flags.includes('a'),
        dealer: flags.includes('D'), hero: flags.includes('h'), position: s[6] ?? null, cards: Array.isArray(s[7]) ? s[7] : [],
      };
    });
    const heroIndex = seats.findIndex((s) => s.hero);
    const t = { at: f.at, seats, board: f.b ?? [], potBB: f.p ?? 0, turn: f.st ?? 'unknown', heroIndex, smallBlind: 0.5, bigBlind: 1 };
    for (const ev of b.feed(t)) hh.push(ev);
    last = f.at;
  }
  if (last) for (const ev of b.flush(last)) hh.push(ev);
  groupEvents(hh, { user: st.hero ?? 'iyainaja44', sid: d, version: st.appVersion ?? '1.7.0', stake: st.blinds ?? '?', table: st.table ?? null, source: 'frames' }, sess);
  console.error(d, 'hands', hh.filter((e) => e.kind === 'hand-end').length);
}

// ── AnteUp 1.8.0 native events ──────────────────────────────────────────────
{
  const o = JSON.parse(fs.readFileSync(`${DESK}/krypt-poker-AnteUp7899-2026-09-13T06-29-26.json`, 'utf8'));
  for (const sid of Object.keys(o.sessions)) {
    if (EXCLUDE.has(sid)) continue;
    const evs = Object.values(o.sessions[sid]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    const st = evs.find((e) => e.kind === 'session-start') ?? {};
    const hh = evs.filter((e) => ['hand-start', 'act', 'cards', 'hand-end'].includes(e.kind));
    groupEvents(hh, { user: 'AnteUp7899', sid, version: st.appVersion ?? '1.8.0', stake: st.blinds ?? '?', table: st.table ?? null, source: 'native' }, evs);
  }
}

fs.writeFileSync(new URL('./ts-hh.json', import.meta.url), JSON.stringify(out));
console.log('table hands', out.length, 'with hero result', out.filter((h) => h.heroResult != null).length);
