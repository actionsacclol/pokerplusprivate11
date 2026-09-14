// v4: rebuild the true raked pot from the act stream (sum of contributions, minus the uncalled excess of the final aggressor).
import fs from 'node:fs';
const f=(x,d=2)=>Number.isFinite(x)?x.toFixed(d):'n/a';
const q=(xs,p)=>{const s=[...xs].sort((a,b)=>a-b);return s.length?s[Math.min(s.length-1,Math.floor(p*s.length))]:NaN;};
const j=JSON.parse(fs.readFileSync('C:/Users/Krypt/Desktop/krypt-poker-AnteUp7899-2026-09-13T06-29-26.json','utf8'));
const R=[];
for(const evmap of Object.values(j.sessions)){
  const evs=Object.values(evmap).sort((a,b)=>(a.seq??0)-(b.seq??0));
  const st=evs.find(e=>e.kind==='session-start')??{}; if(st.blinds==='25/50')continue;
  const acts=new Map(), starts=new Map();
  for(const e of evs){ if(e.kind==='act'){ if(!acts.has(e.hand))acts.set(e.hand,[]); acts.get(e.hand).push(e);} if(e.kind==='hand-start')starts.set(e.hand,e); }
  for(const e of evs) if(e.kind==='hand-end'&&e.rakeBB!=null){
    const A=acts.get(e.hand)??[]; if(!A.length)continue;
    // per-street: contribution = max toBB per seat per street (toBB is the cumulative to-amount on that street)
    const byStreet={}; for(const a of A){ (byStreet[a.street] ??= {}); const k=a.seat; byStreet[a.street][k]=Math.max(byStreet[a.street][k]??0, a.toBB??0); }
    let total=0, uncalled=0;
    for(const s of Object.keys(byStreet)){
      const v=Object.values(byStreet[s]).sort((x,y)=>y-x);
      total+=v.reduce((a,b)=>a+b,0);
      if(v.length>=2) uncalled+=v[0]-v[1]; // top bettor's excess over the next highest is returned
    }
    const raked=total-uncalled;
    const loss=(e.results??[]).filter(r=>r.deltaBB<0).reduce((s,r)=>s-r.deltaBB,0);
    R.push({blinds:st.blinds,raked,total,potBB:e.potBB??0,contested:loss,rake:e.rakeBB,players:starts.get(e.hand)?.seats?.length??null,flop:(e.board?.length??0)>=3});
  }
}
console.log('hands reconstructed',R.length);
const ok=R.filter(r=>r.raked>0&&r.rake>=0&&r.rake/r.raked<=0.12);
console.log('usable',ok.length,' dropped',R.length-ok.length);
console.log('\nsanity ratios (flop hands): rakedPot/contested',f(ok.filter(r=>r.flop).reduce((s,r)=>s+r.raked,0)/ok.filter(r=>r.flop).reduce((s,r)=>s+r.contested,0),2),' rakedPot/potBB',f(ok.filter(r=>r.flop).reduce((s,r)=>s+r.raked,0)/ok.filter(r=>r.flop).reduce((s,r)=>s+r.potBB,0),2));
console.log('\nrake / RECONSTRUCTED raked pot, flop hands, pooled:');
console.log('  pot band     n   rake/pot%  p25   p50   p75   p90   mean rake bb  mean pot bb');
for(const [lo,hi] of [[0,5],[5,10],[10,20],[20,40],[40,80],[80,150],[150,1e9]]){
  const S=ok.filter(r=>r.flop&&r.raked>=lo&&r.raked<hi); if(!S.length)continue;
  const per=S.map(r=>r.rake/r.raked);
  console.log(`  ${`${lo}-${hi===1e9?'+':hi}`.padEnd(10)} ${String(S.length).padStart(4)}  ${f(100*S.reduce((s,r)=>s+r.rake,0)/S.reduce((s,r)=>s+r.raked,0),1).padStart(6)}  ${f(100*q(per,.25),1).padStart(5)} ${f(100*q(per,.5),1).padStart(5)} ${f(100*q(per,.75),1).padStart(5)} ${f(100*q(per,.9),1).padStart(5)}  ${f(S.reduce((s,r)=>s+r.rake,0)/S.length,2).padStart(10)}  ${f(S.reduce((s,r)=>s+r.raked,0)/S.length,1).padStart(10)}`);
}
console.log('\nper stake:');
for(const st of ['0.01/0.02','0.05/0.1','0.1/0.2']){
  const S=ok.filter(r=>r.blinds===st), F=S.filter(r=>r.flop); if(!S.length)continue;
  const tr=S.reduce((s,r)=>s+r.rake,0), pl=S.map(r=>r.players).filter(Boolean), mp=pl.reduce((a,b)=>a+b,0)/pl.length;
  console.log(`  ${st.padEnd(10)} n ${String(S.length).padStart(4)} rake/rakedpot ${f(100*F.reduce((s,r)=>s+r.rake,0)/F.reduce((s,r)=>s+r.raked,0),1)}% | mean raked pot(flop) ${f(F.reduce((s,r)=>s+r.raked,0)/F.length,1)}bb | table rake ${f(100*tr/S.length,1)} bb/100 / ${f(mp,1)} seats = ${f(100*tr/S.length/mp,1)} bb/100 per seat`);
}
// biggest pots: does a cap bind?
const big=ok.filter(r=>r.flop&&r.raked>=60).sort((a,b)=>b.raked-a.raked).slice(0,20);
console.log('\n20 biggest raked pots (bb): pot / rake / pct / stake / players');
for(const r of big) console.log(`  ${f(r.raked,1).padStart(7)} ${f(r.rake,2).padStart(6)} ${f(100*r.rake/r.raked,1).padStart(5)}%  ${r.blinds} ${r.players}p`);
