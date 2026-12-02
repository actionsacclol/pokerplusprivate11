import fs from 'node:fs';
const f = process.argv[2];
const j = JSON.parse(fs.readFileSync(f, 'utf8'));
console.log(Object.keys(j));
for (const k of Object.keys(j)) { const v = j[k]; if (k==='opponents'||k==='settings') continue; console.log(k, Array.isArray(v) ? `[${v.length}]` : typeof v === 'object' && v ? Object.keys(v).slice(0,12) : v); }
console.log('run0', JSON.stringify(j.runs.runs[0]));
const s = j.sessions; 
if (s) { const arr = Array.isArray(s) ? s : (s.sessions ?? Object.values(s)); console.log('sessions n', arr.length, Object.keys(arr[0])); const s0 = arr[arr.length-1]; for (const k of Object.keys(s0)) { const v=s0[k]; console.log(' ', k, Array.isArray(v)? `[${v.length}] ${JSON.stringify(v[0]).slice(0,700)}` : JSON.stringify(v).slice(0,300)); }
  const ev = s0.events ?? s0.records ?? []; const kinds = {}; for (const e of ev) kinds[e.kind ?? e.k] = (kinds[e.kind ?? e.k]||0)+1; console.log(kinds);
  const stop = ev.filter(e => (e.kind??e.k)==='stop' || (e.kind??e.k)==='session-end'); console.log(JSON.stringify(stop).slice(0,800));
}
