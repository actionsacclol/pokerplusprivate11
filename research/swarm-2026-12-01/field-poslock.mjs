// Read-only. Position-lock regression on raw frames: inside a hand (hand-start..hand-end, st != 'no-hand'),
// does any occupied seat carry more than one position label?  node field-poslock.mjs <stage dir>
import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2];
const out = {};
for (const f of fs.readdirSync(dir)) {
  const sp = path.join(dir, f, 'session.jsonl'), fp = path.join(dir, f, 'frames.jsonl');
  if (!fs.existsSync(sp) || !fs.existsSync(fp) || fs.statSync(fp).size === 0) continue;
  const ev = fs.readFileSync(sp, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const frames = fs.readFileSync(fp, 'utf8').trim().split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const start = ev.find((e) => e.kind === 'session-start');
  const v = `${start.appVersion} ${start.hero}`;
  const g = (out[v] ??= { sessions: 0, hands: 0, frames: 0, rotated: 0, grew: 0, shrank: 0, sameSize: 0, liveRot: 0, heroRot: 0, pairs: 0, pairsRot: 0, dealerMoved: 0, reserved: 0, rosterMismatch: 0, ex: [], vposHands: 0, vposChanged: 0, decHands: 0, decPosChanged: 0 });
  g.sessions++;
  const ends = new Map(ev.filter((e) => e.kind === 'hand-end').map((e) => [e.hand, e]));
  let fi = 0;
  const starts = ev.filter((e) => e.kind === 'hand-start');
  // seq windows: a hand owns the frames from the one that triggered its hand-start up to (not including) the one that triggered the next.
  const trig = (seq) => { let lo = 0, hi = frames.length - 1, best = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (frames[m].seq < seq) { best = m; lo = m + 1; } else hi = m - 1; } return best; };
  for (let si = 0; si < starts.length; si++) {
    const h = starts[si]; const nextTrig = si + 1 < starts.length ? trig(starts[si + 1].seq) : frames.length;
    const end = ends.get(h.hand); if (!end) continue;
    fi = Math.max(0, trig(h.seq));
    const seen = new Map(), dealers = new Set(); let n = 0, first = null, mn = 99, mx = 0;
    for (let j = fi; j < frames.length && j < nextTrig && frames[j].seq <= end.seq; j++) {
      const fr = frames[j]; if (fr.st === 'no-hand') continue;
      n++; let lab = 0;
      fr.s.forEach((q, i) => {
        if (!q[0] || q[5].includes('e')) return;
        if (/RESERVED/.test(q[0]) && q[6]) g.reserved++;
        if (q[5].includes('D')) dealers.add(i);
        if (!q[6]) return;
        lab++;
        const k = `${i}|${q[0]}`; const st = seen.get(k) ?? { all: [], live: new Set(), hero: q[5].includes('h') };
        if (st.all[st.all.length - 1] !== q[6]) st.all.push(q[6]);
        if (!q[5].includes('f')) st.live.add(q[6]);
        seen.set(k, st);
      });
      if (first === null) first = lab; mn = Math.min(mn, lab); mx = Math.max(mx, lab);
    }
    if (n < 3) continue;
    g.hands++; g.frames += n;
    let rot = false, live = false, hero = false;
    for (const [k, st] of seen) {
      g.pairs++;
      if (new Set(st.all).size > 1) { g.pairsRot++; rot = true; if (st.live.size > 1) live = true; if (st.hero) hero = true; if (g.ex.length < 5) g.ex.push(`${f} H${h.hand} seat ${k}: ${st.all.join(' -> ')}  (labelled seats: first ${first}, min ${mn}, max ${mx})`); }
    }
    if (rot) { g.rotated++; if (mx > first) g.grew++; if (mn < first) g.shrank++; if (mx === first && mn === first) g.sameSize++; }
    if (live) g.liveRot++; if (hero) g.heroRot++; if (dealers.size > 1) g.dealerMoved++;
    // hand-start roster vs the first in-hand frame labels for hero
  }
  // decisions: hero position and villainPosition inside an engine hand
  const byHand = new Map();
  for (const e of ev) if (e.kind === 'decision' && e.handId != null) { const q = byHand.get(e.handId) ?? { pos: new Set(), vp: new Map() }; if (e.position) q.pos.add(e.position); byHand.set(e.handId, q); }
  for (const q of byHand.values()) { g.decHands++; if (q.pos.size > 1) g.decPosChanged++; }
}
const pct = (a, b) => (b ? ((a / b) * 100).toFixed(1) + '%' : 'n/a');
for (const [v, g] of Object.entries(out)) {
  console.log(`${v}: sessions ${g.sessions}, hands ${g.hands}, in-hand frames ${g.frames}`);
  console.log(`   hands where a seat's label changed in-hand: ${g.rotated} (${pct(g.rotated, g.hands)})  — ring shrank in ${g.shrank}, grew in ${g.grew}, same size ${g.sameSize}`);
  console.log(`   hands where a seat changed label while NOT yet folded: ${g.liveRot} (${pct(g.liveRot, g.hands)});  hero's own label changed: ${g.heroRot} (${pct(g.heroRot, g.hands)})`);
  console.log(`   seat-hand pairs ${g.pairs}, changed ${g.pairsRot} (${pct(g.pairsRot, g.pairs)});  dealer flag seen on >1 seat: ${g.dealerMoved} hands (${pct(g.dealerMoved, g.hands)});  *RESERVED* rows given a position: ${g.reserved}`);
  console.log(`   decision.position changed inside an engine hand: ${g.decPosChanged}/${g.decHands}`);
  for (const e of g.ex) console.log('      ' + e);
}
