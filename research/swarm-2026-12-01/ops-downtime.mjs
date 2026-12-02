import fs from 'node:fs';
const A = JSON.parse(fs.readFileSync('ops-auto.json', 'utf8'));
const byUser = {}; for (const s of A) (byUser[s.user] = byUser[s.user] || []).push(s);
const lost = {}; let runMin = 0, gapMin = 0;
for (const [u, list] of Object.entries(byUser)) {
  list.sort((a, b) => a.startAt - b.startAt);
  for (let i = 0; i < list.length; i++) {
    const s = list[i], n = list[i + 1]; runMin += s.durMs / 60000;
    if (!n) continue; const gap = (n.startAt - s.endAt) / 60000; if (gap < 0 || gap > 60) continue; // >60 min = the user was done for now
    const k = s.cls.split(':')[0]; lost[k] = lost[k] || { n: 0, min: 0 }; lost[k].n++; lost[k].min += gap; gapMin += gap;
  }
}
console.log('total in-run minutes', runMin.toFixed(0), '| between-run gaps <=60min total', gapMin.toFixed(0), `(${(100 * gapMin / (runMin + gapMin)).toFixed(1)}% of an attended day)`);
for (const [k, v] of Object.entries(lost).sort((a, b) => b[1].min - a[1].min)) console.log(`  ${k.padEnd(14)} restarts<=60m ${String(v.n).padStart(4)}  lost ${v.min.toFixed(0).padStart(5)} min  mean ${(v.min / v.n).toFixed(1)}  share of in-run time ${(100 * v.min / runMin).toFixed(2)}%`);
// unattended stops: stop with no restart in 60 min, non-manual, non-limit => the run could have continued had it not stopped
const unatt = A.filter(s => !/^(manual|time-limit|hand-limit|stop-win|stop-loss|none)/.test(s.cls));
console.log('involuntary stops', unatt.length, 'of', A.length, `(${(100 * unatt.length / A.length).toFixed(1)}%)`);
// era B+C only (>=08-16)
for (const era of ['A', 'B', 'C']) { const l = A.filter(s => s.era.startsWith(era)); const inv = l.filter(s => !/^(manual|time-limit|hand-limit|stop-win|stop-loss|none)/.test(s.cls)); const hands = l.reduce((a, s) => a + s.hands, 0); console.log(`era ${era}: runs ${l.length}, involuntary ${inv.length} (${(100 * inv.length / l.length).toFixed(0)}%), involuntary per 1000 hands ${(1000 * inv.length / hands).toFixed(1)}, all stops per 1000 hands ${(1000 * l.length / hands).toFixed(1)}`); }
// Alnsolis within-user by era
for (const u of ['Alnsolis', 'AnteUp7899', 'harrytides', 'Caba73']) for (const era of ['A', 'B', 'C']) { const l = A.filter(s => s.user === u && s.era.startsWith(era)); if (!l.length) continue; const h = l.map(s => s.hands).sort((a, b) => a - b); console.log(`  ${u} era ${era}: runs ${l.length} median hands ${h[Math.floor(h.length / 2)]} mean ${(h.reduce((a, b) => a + b, 0) / h.length).toFixed(0)}`); }
