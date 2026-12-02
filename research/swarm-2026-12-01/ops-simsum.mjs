import fs from 'node:fs';
for (const f of fs.readdirSync('.').filter(f => /^ops-sim-.*\.txt$/.test(f))) {
  const t = fs.readFileSync(f, 'utf8'); if (!t.trim()) continue;
  const so = /stack-offs (\d+) \(([\d.]+)%\) won (\d+) net\s+(-?[\d.]+)bb \| non-stack-off (-?[\d.]+) ±([\d.]+)/.exec(t);
  const classes = [...t.matchAll(/^\s{2}(\S.*?)\s{2,}(\d+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s*$/gm)].map(m => ({ c: m[1], n: +m[2], net: +m[3] }));
  const nonSoHands = classes.reduce((a, c) => a + c.n, 0), nonSoNet = classes.reduce((a, c) => a + c.net, 0);
  const hands = nonSoHands + (+so[1]); const total = nonSoNet + (+so[4]);
  const vil = /villains: VPIP ([\d.]+)% PFR ([\d.]+)% \| on hero's flops: mean ([\d.]+) villains, ([\d.]+)% heads-up/.exec(t);
  const hv = /VPIP ([\d.]+)%  PFR ([\d.]+)%/.exec(t);
  console.log(`${f.replace('ops-sim-', '').replace('.txt', '').padEnd(10)} hands ${hands}  total ${(100 * total / hands).toFixed(1).padStart(6)} bb/100 (±~12.5)  stack-offs ${so[2]}% won ${(100 * so[3] / so[1]).toFixed(0)}% = ${(100 * so[4] / hands).toFixed(1)} bb/100  non-SO ${so[5]} ±${so[6]}  hero ${hv[1]}/${hv[2]}  villains ${vil[1]}/${vil[2]}, ${vil[3]} per flop, HU ${vil[4]}%`);
}
