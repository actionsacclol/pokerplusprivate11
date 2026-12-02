// Read-only. Rebuilds a per-hand table (hero result, roster, causal villain stats) from 1.8.0+ hand-history events.
import fs from 'node:fs';
import path from 'node:path';
const H = 'C:/Users/Krypt';
const files = fs.readdirSync(`${H}/Downloads`).filter(f => /^krypt-poker-(Alnsolis-2026-09|AnteUp)/.test(f) && f.endsWith('.json') && !f.includes('(1)')).map(f => `${H}/Downloads/${f}`);
const sessions = new Map(); // id -> {user, events}
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(f, 'utf8')); const user = j.settings?.tableUsername;
  for (const [id, ev] of Object.entries(j.sessions ?? {})) { if (!ev.some(e => e.kind === 'hand-start')) continue; const k = `${user}|${id}`; const p = sessions.get(k); if (!p || p.events.length < ev.length) sessions.set(k, { user, id, events: ev }); }
  console.error('read', path.basename(f));
}
const generic = (n) => !n || /^Player \d+$/.test(n) || /RESERVED/i.test(n);
const book = new Map(); // user|name -> {h, v, r}
const hands = []; const sessMeta = [];
const list = [...sessions.values()].sort((a, b) => a.id < b.id ? -1 : 1);
for (const s of list) {
  const start = s.events.find(e => e.kind === 'session-start') ?? {};
  if (start.mode === 'assistant' || start.playMoney) continue;
  const open = new Map(); let nH = 0; const rosterLog = [];
  const local = new Map(); // in-session stats
  for (const e of s.events) {
    if (e.kind === 'hand-start') {
      const vill = (e.seats ?? []).filter(x => !x.hero && x.name !== s.user);
      const known = vill.filter(x => !generic(x.name)).map(x => { const b = book.get(`${s.user}|${x.name}`); return b ? { name: x.name, h: b.h, vpip: b.h ? b.v / b.h : null, pfr: b.h ? b.r / b.h : null } : { name: x.name, h: 0, vpip: null, pfr: null }; });
      open.set(e.hand, { dealt: (e.seats ?? []).length, vill: vill.length, names: vill.map(x => x.name), known, vp: new Set(), pr: new Set(), flop: false, heroStack: (e.seats ?? []).find(x => x.hero || x.name === s.user)?.stackBB ?? null, stacks: vill.map(x => x.stackBB) });
      rosterLog.push({ t: e.t, names: vill.map(x => x.name).filter(n => !generic(n)), dealt: (e.seats ?? []).length });
    } else if (e.kind === 'act') {
      const h = open.get(e.hand); if (!h) continue;
      if (e.street !== 'preflop') h.flop = true;
      if (e.street === 'preflop' && e.name !== s.user) { if (e.action === 'CALL' || e.action === 'RAISE' || e.action === 'BET' || e.action === 'ALL-IN') h.vp.add(e.name); if (e.action === 'RAISE' || e.action === 'ALL-IN' || e.action === 'BET') h.pr.add(e.name); }
    } else if (e.kind === 'hand-end') {
      const h = open.get(e.hand); if (!h) continue; open.delete(e.hand);
      const heroRow = (e.results ?? []).find(r => r.name === s.user);
      const sum = (e.results ?? []).reduce((a, r) => a + (r.deltaBB ?? 0), 0);
      const heroSeat = heroRow?.seat; const heroWon = heroRow && (e.winners ?? []).includes(heroSeat);
      // update book AFTER snapshot (causal)
      for (const n of h.names) { if (generic(n)) continue; const k = `${s.user}|${n}`; const b = book.get(k) ?? { h: 0, v: 0, r: 0 }; b.h++; if (h.vp.has(n)) b.v++; if (h.pr.has(n)) b.r++; book.set(k, b); }
      if (!heroRow) continue;
      const kn = h.known.filter(k => k.h >= 20);
      const loose = kn.filter(k => k.vpip >= 0.40); const fish = kn.filter(k => k.vpip >= 0.40 && k.vpip - k.pfr >= 0.25);
      nH++;
      hands.push({ sid: s.id, user: s.user, ver: start.appVersion, blinds: start.blinds, site: start.site, n: nH, dealt: h.dealt, nKnown: kn.length, nVill: h.vill, nLoose: loose.length, nFish: fish.length, avgVpip: kn.length ? kn.reduce((a, k) => a + k.vpip, 0) / kn.length : null, maxVpip: kn.length ? Math.max(...kn.map(k => k.vpip)) : null, res: heroRow.deltaBB, rake: e.rakeBB, clean: e.rakeBB != null && Math.abs(sum + e.rakeBB) < 0.6, heroWon, pot: e.potBB, flop: h.flop, heroStack: h.heroStack, closedBy: e.closedBy, t: e.t });
    }
  }
  const stop = [...s.events].reverse().find(e => e.kind === 'stop');
  sessMeta.push({ id: s.id, user: s.user, hands: nH, lastDealt: rosterLog.slice(-3).map(r => r.dealt), meanDealt: rosterLog.length ? rosterLog.reduce((a, r) => a + r.dealt, 0) / rosterLog.length : null, msg: stop?.message?.slice(0, 60) ?? null, roster: rosterLog });
}
fs.writeFileSync('ops-hh-hands.json', JSON.stringify(hands));
fs.writeFileSync('ops-hh-sess.json', JSON.stringify(sessMeta));
console.log('sessions', sessMeta.length, 'hands', hands.length, 'book', book.size);
