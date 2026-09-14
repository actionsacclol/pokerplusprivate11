// v3: rake vs the FULL pot (potBB / pot), both sources: AnteUp 1.8.0 hand-end.rakeBB and ts-hh replayed 0.01/0.02 hands.
import fs from 'node:fs';
const f=(x,d=2)=>Number.isFinite(x)?x.toFixed(d):'n/a';
const q=(xs,p)=>{const s=[...xs].sort((a,b)=>a-b);return s.length?s[Math.min(s.length-1,Math.floor(p*s.length))]:NaN;};
const band=(rows,label)=>{
  console.log(`\n${label}`);
  console.log('  pot band     n   rake/pot%  p25   p50   p75   mean rake bb  mean pot bb');
  for(const [lo,hi] of [[0,5],[5,10],[10,20],[20,40],[40,80],[80,150],[150,1e9]]){
    const S=rows.filter(r=>r.pot>=lo&&r.pot<hi); if(!S.length)continue;
    const per=S.map(r=>r.rake/r.pot);
    console.log(`  ${`${lo}-${hi===1e9?'+':hi}`.padEnd(10)} ${String(S.length).padStart(4)}  ${f(100*S.reduce((s,r)=>s+r.rake,0)/S.reduce((s,r)=>s+r.pot,0),1).padStart(6)}  ${f(100*q(per,.25),1).padStart(5)} ${f(100*q(per,.5),1).padStart(5)} ${f(100*q(per,.75),1).padStart(5)}  ${f(S.reduce((s,r)=>s+r.rake,0)/S.length,2).padStart(10)}  ${f(S.reduce((s,r)=>s+r.pot,0)/S.length,1).padStart(10)}`);
  }
};
// ---- source 1: AnteUp 1.8.0
const j=JSON.parse(fs.readFileSync('C:/Users/Krypt/Desktop/krypt-poker-AnteUp7899-2026-09-13T06-29-26.json','utf8'));
const A=[];
for(const evmap of Object.values(j.sessions)){
  const evs=Object.values(evmap).sort((a,b)=>(a.seq??0)-(b.seq??0));
  const st=evs.find(e=>e.kind==='session-start')??{}; if(st.blinds==='25/50')continue;
  const starts=new Map(); for(const e of evs) if(e.kind==='hand-start') starts.set(e.hand,e);
  for(const e of evs) if(e.kind==='hand-end'&&e.rakeBB!=null){
    const hs=starts.get(e.hand);
    const loss=(e.results??[]).filter(r=>r.deltaBB<0).reduce((s,r)=>s-r.deltaBB,0);
    A.push({blinds:st.blinds,pot:e.potBB??0,contested:loss,rake:e.rakeBB,players:hs?.seats?.length??null,flop:(e.board?.length??0)>=3,hero:e.results?.find(r=>r.name===st.hero)?.deltaBB??0});
  }
}
const Aok=A.filter(r=>r.pot>0&&r.rake>=0&&r.rake/r.pot<=0.15);
console.log(`AnteUp 1.8.0: hand-end events with rakeBB ${A.length}; pot>0 & rake/pot<=15% ${Aok.length}`);
console.log(`  rakeBB null on ${Object.values(j.sessions).flatMap(m=>Object.values(m)).filter(e=>e.kind==='hand-end').length - A.length} of ${Object.values(j.sessions).flatMap(m=>Object.values(m)).filter(e=>e.kind==='hand-end').length} hand-end events`);
band(Aok.filter(r=>r.flop),'A1. AnteUp, rake vs FULL pot (potBB), flop hands, all stakes pooled');
console.log('\nA2. AnteUp per stake, rake vs FULL pot (flop hands) and table rake bb/100 (all hands with a reading)');
for(const st of ['0.01/0.02','0.05/0.1','0.1/0.2']){
  const S=Aok.filter(r=>r.blinds===st), F=S.filter(r=>r.flop);
  if(!S.length)continue;
  const tr=S.reduce((s,r)=>s+r.rake,0), mp=S.map(r=>r.players).filter(Boolean).reduce((a,b)=>a+b,0)/S.filter(r=>r.players).length;
  console.log(`  ${st.padEnd(10)} n ${String(S.length).padStart(4)} flop ${f(100*F.length/S.length,0)}%  rake/fullpot ${f(100*F.reduce((s,r)=>s+r.rake,0)/F.reduce((s,r)=>s+r.pot,0),1)}%  | table rake ${f(100*tr/S.length,1)} bb/100 over ${f(mp,1)} seats = ${f(100*tr/S.length/mp,1)} bb/100 per seat | mean full pot (flop) ${f(F.reduce((s,r)=>s+r.pot,0)/F.length,1)}bb`);
}
// ---- source 2: ts-hh (1.7data frames replay, 0.01/0.02)
const T=JSON.parse(fs.readFileSync('ts-hh.json','utf8')).filter(h=>h.rake!=null&&h.pot>0);
console.log(`\n\nts-hh replay (1.7data, 0.01/0.02, one user): hands with rake ${T.length} of 2878`);
const Tr=T.map(h=>({pot:h.pot,rake:h.rake,players:h.seats.length,flop:(h.board?.length??0)>=3}));
const Tok=Tr.filter(r=>r.rake/r.pot<=0.2);
band(Tok.filter(r=>r.flop),'B1. ts-hh 0.01/0.02, rake vs full pot, flop hands');
console.log('\nB2. ts-hh no-flop hands: n',Tok.filter(r=>!r.flop).length,'with rake>0:',Tok.filter(r=>!r.flop&&r.rake>0).length);
const trT=Tok.reduce((s,r)=>s+r.rake,0), mpT=Tok.reduce((s,r)=>s+r.players,0)/Tok.length;
console.log(`B3. table rake ${f(100*trT/Tok.length,1)} bb/100 over ${f(mpT,1)} seats = ${f(100*trT/Tok.length/mpT,1)} bb/100 per seat; flop% ${f(100*Tok.filter(r=>r.flop).length/Tok.length,0)}; mean full pot (flop) ${f(Tok.filter(r=>r.flop).reduce((s,r)=>s+r.pot,0)/Tok.filter(r=>r.flop).length,1)}bb`);
// rake granularity: is rake quantised?
const vals={}; for(const r of Tok) vals[r.rake]=(vals[r.rake]??0)+1;
console.log('B4. distinct rake values (bb) at 0.01/0.02, top 12:',Object.entries(vals).sort((a,b)=>b[1]-a[1]).slice(0,12).map(([k,v])=>`${k}:${v}`).join(' '));
console.log('   max rake seen', Math.max(...Tok.map(r=>r.rake)), 'bb; pots >= 100bb n', Tok.filter(r=>r.pot>=100).length, 'their rake/pot', f(100*Tok.filter(r=>r.pot>=100).reduce((s,r)=>s+r.rake,0)/Tok.filter(r=>r.pot>=100).reduce((s,r)=>s+r.pot,0),1)+'%');
