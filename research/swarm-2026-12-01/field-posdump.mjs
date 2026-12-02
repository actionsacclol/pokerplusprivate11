import fs from 'node:fs';
const dir = process.argv[2], want = new Set(process.argv.slice(3).map(Number));
const ev = fs.readFileSync(dir + '/session.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const fr = fs.readFileSync(dir + '/frames.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const hs = ev.filter((e) => e.kind === 'hand-start'), he = new Map(ev.filter((e) => e.kind === 'hand-end').map((e) => [e.hand, e]));
for (const h of hs) {
  if (!want.has(h.hand)) continue;
  const end = he.get(h.hand);
  console.log(`\n=== H${h.hand} start seq ${h.seq} at ${h.at}, end seq ${end?.seq}; hand-start roster: ${h.seats.map((s) => `${s.seat}:${s.name.slice(0, 6)}=${s.position}${s.dealer ? '(D)' : ''}`).join(' ')}`);
  let prev = '';
  for (const f of fr) {
    if (f.at < h.at - 3000 || f.at > (end?.at ?? h.at) + 2500) continue;
    const line = f.s.map((q, i) => `${i}:${q[6] ?? '-'}${q[5].includes('D') ? '*' : ''}${q[5].includes('f') ? 'f' : ''}${q[5].includes('d') ? '' : '~'}${q[7] !== 0 ? 'c' : ''}`).join(' ');
    const key = line + f.st + f.b.length;
    if (key !== prev) console.log(`  seq ${String(f.seq).padStart(5)} dt=${String(f.at - h.at).padStart(6)} st=${f.st.padEnd(8)} b=${f.b.length} p=${String(f.p).padStart(5)} | ${line}`);
    prev = key;
  }
}
