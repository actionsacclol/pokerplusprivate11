// v5: same pot reconstruction on ts-hh (1.7data replay, 0.01/0.02, 1933 raked hands)
import fs from 'node:fs';
const f=(x,d=2)=>Number.isFinite(x)?x.toFixed(d):'n/a';
const q=(xs,p)=>{const s=[...xs].sort((a,b)=>a-b);return s.length?s[Math.min(s.length-1,Math.floor(p*s.length))]:NaN;};
const H=JSON.parse(fs.readFileSync('ts-hh.json','utf8'));
const R=[];
for(const h of H){
  if(h.rake==null) continue;
  const byStreet={};
  for(const a of (h.acts??[])){ const [street,seat,act,amt,to]=a; (byStreet[street] ??= {}); byStreet[street][seat]=Math.max(byStreet[street][seat]??0, to??0); }
  let total=0,uncalled=0;
  for(const s of Object.keys(byStreet)){ const v=Object.values(byStreet[s]).sort((x,y)=>y-x); total+=v.reduce((a,b)=>a+b,0); if(v.length>=2) uncalled+=v[0]-v[1]; }
  const raked=total-uncalled;
  R.push({raked,pot:h.pot,rake:h.rake,players:h.seats.length,flop:(h.board?.length??0)>=3});
}
console.log('ts-hh hands with rake',R.length);
const ok=R.filter(r=>r.raked>0&&r.rake>=0&&r.rake/r.raked<=0.14);
console.log('usable',ok.length,'dropped',R.length-ok.length,' rakedPot/potBB',f(ok.reduce((s,r)=>s+r.raked,0)/ok.reduce((s,r)=>s+r.pot,0),2));
console.log('\n0.01/0.02 rake / reconstructed raked pot, flop hands:');
console.log('  pot band     n   rake/pot%  p25   p50   p75   mean rake bb  mean pot bb');
for(const [lo,hi] of [[0,5],[5,10],[10,20],[20,40],[40,80],[80,150],[150,1e9]]){
  const S=ok.filter(r=>r.flop&&r.raked>=lo&&r.raked<hi); if(!S.length)continue;
  const per=S.map(r=>r.rake/r.raked);
  console.log(`  ${`${lo}-${hi===1e9?'+':hi}`.padEnd(10)} ${String(S.length).padStart(4)}  ${f(100*S.reduce((s,r)=>s+r.rake,0)/S.reduce((s,r)=>s+r.raked,0),1).padStart(6)}  ${f(100*q(per,.25),1).padStart(5)} ${f(100*q(per,.5),1).padStart(5)} ${f(100*q(per,.75),1).padStart(5)}  ${f(S.reduce((s,r)=>s+r.rake,0)/S.length,2).padStart(10)}  ${f(S.reduce((s,r)=>s+r.raked,0)/S.length,1).padStart(10)}`);
}
const tr=ok.reduce((s,r)=>s+r.rake,0), mp=ok.reduce((s,r)=>s+r.players,0)/ok.length;
console.log(`\nTABLE rake ${f(100*tr/ok.length,1)} bb/100 over ${f(mp,1)} seats = ${f(100*tr/ok.length/mp,1)} bb/100 PER SEAT  (flop% ${f(100*ok.filter(r=>r.flop).length/ok.length,0)}, mean raked pot on flop hands ${f(ok.filter(r=>r.flop).reduce((s,r)=>s+r.raked,0)/ok.filter(r=>r.flop).length,1)}bb)`);
console.log('rake/pot overall (flop hands):',f(100*ok.filter(r=>r.flop).reduce((s,r)=>s+r.rake,0)/ok.filter(r=>r.flop).reduce((s,r)=>s+r.raked,0),1)+'%');
console.log('by table size (flop):'); for(const [lo,hi] of [[2,2],[3,4],[5,6],[7,9]]){const S=ok.filter(r=>r.flop&&r.players>=lo&&r.players<=hi); if(S.length) console.log(`  ${lo}-${hi}p n ${S.length} rake/pot ${f(100*S.reduce((s,r)=>s+r.rake,0)/S.reduce((s,r)=>s+r.raked,0),1)}% | table rake/hand ${f(S.reduce((s,r)=>s+r.rake,0)/S.length,2)}bb -> per seat ${f(100*S.reduce((s,r)=>s+r.rake,0)/S.length/((lo+hi)/2),1)} bb/100`);}
// cap check: max rake at 0.01/0.02 and what the cent grid does
console.log('\nquantisation: min non-zero rake', Math.min(...ok.filter(r=>r.rake>0).map(r=>r.rake)),'bb; max',Math.max(...ok.map(r=>r.rake)),'bb (published .com cap 5+p = 0.32/0.02 = 16bb; .us = 0.75/0.02 = 37.5bb)');
const capped=ok.filter(r=>r.rake>=15.5); console.log('hands at/above 15.5bb rake:',capped.length,'their pots:',capped.map(r=>f(r.raked,0)).join(','));
