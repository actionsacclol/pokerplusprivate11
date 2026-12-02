import fs from 'node:fs'; import path from 'node:path';
const H = 'C:/Users/Krypt'; const dirs = [`${H}/Downloads`, `${H}/Desktop`, `${H}/Desktop/data`, `${H}/Desktop/datapok`, `${H}/Desktop/1.7data`];
const seen = new Set(); const rows = []; let handsFalse = 0, handsTrue = 0, sessFalse = 0, sessTrue = 0, handsUnk = 0; const counted = new Set();
for (const d of dirs) for (const f of fs.existsSync(d) ? fs.readdirSync(d) : []) {
  if (!/^krypt-poker-.*\.json$/.test(f) || f.includes('(1)')) continue;
  let j; try { j = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); } catch { continue; }
  const user = j.settings?.tableUsername;
  for (const [id, ev] of Object.entries(j.sessions ?? {})) {
    const k = `${user}|${id}`; const start = ev.find(e => e.kind === 'session-start') ?? {}; if (start.mode === 'assistant') continue;
    const stop = [...ev].reverse().find(e => e.kind === 'stop'); const nh = ev.filter(e => e.kind === 'hand').length;
    if (!counted.has(k) && stop) { counted.add(k); const a = start.limits?.allowAllIn; if (a === false) { handsFalse += nh; sessFalse++; } else if (a === true) { handsTrue += nh; sessTrue++; } else handsUnk += nh; }
    if (!stop || !/get it all in|stack-off however/.test(stop.message || '') || seen.has(k)) continue; seen.add(k);
    const dec = [...ev].reverse().find(e => e.kind === 'decision');
    rows.push({ id, user, ver: start.appVersion, street: dec?.street, hero: dec?.hero?.join(''), board: dec?.board?.join(''), pot: dec?.potBB, toCall: dec?.toCallBB, stack: dec?.stackBB, committed: dec?.committedBB, eq: dec?.equity, action: dec?.action, size: dec?.sizeBB, ev: dec?.ev, label: dec?.handLabel });
  }
}
console.log('sessions allowAllIn=false', sessFalse, 'hands', handsFalse, '| true', sessTrue, 'hands', handsTrue, '| unknown hands', handsUnk);
console.log('all-in halts', rows.length);
let sumPotEq = 0, n = 0, sumCommitted = 0;
for (const r of rows) { console.log(`${r.id} ${String(r.user).padEnd(12)} ${String(r.ver).padEnd(6)} ${String(r.street).padEnd(8)} ${String(r.hero).padEnd(5)} ${String(r.board || '-').padEnd(11)} pot ${String(r.pot).padStart(6)} toCall ${String(r.toCall).padStart(5)} stack ${String(r.stack).padStart(6)} committed ${String(r.committed ?? '?').padStart(5)} eq ${r.eq != null ? (100 * r.eq).toFixed(0) + '%' : '?'} ${r.action} ${r.size ?? ''} ev ${r.ev ?? '?'}`); if (r.eq != null && r.pot != null) { sumPotEq += r.eq * r.pot; n++; sumCommitted += r.committed ?? 0; } }
console.log(`mean equity share of the pot already out there at the halt: ${(sumPotEq / n).toFixed(1)}bb over ${n} halts; mean hero committed ${(sumCommitted / n).toFixed(1)}bb`);
console.log(`=> if abandoned: ${(1000 * rows.length / handsFalse).toFixed(2)} halts per 1000 allowAllIn=false hands x ${(sumPotEq / n).toFixed(1)}bb = ${(100 * rows.length / handsFalse * sumPotEq / n).toFixed(2)} bb/100`);
