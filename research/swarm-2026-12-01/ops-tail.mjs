import fs from 'node:fs';
const j = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
for (const id of process.argv.slice(3)) {
  const ev = j.sessions[id]; if (!ev) { console.log('no', id); continue; }
  console.log('=====', id, ev.length, 'events');
  const brief = (e) => { const { kind, t, seq, at, ...r } = e; let s = JSON.stringify(r); if (kind === 'hand-start') s = `hand ${r.hand} seats ${r.seats?.length} [${r.seats?.map(x => x.name + ':' + x.stackBB).join(', ')}] sb ${r.smallBlind} bb ${r.bigBlind}`; return `${(t / 1000).toFixed(0).padStart(6)}s ${kind.padEnd(12)} ${s.slice(0, 260)}`; };
  for (const e of ev.slice(-28)) console.log(brief(e));
}
