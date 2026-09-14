// Project the published cap tables onto the MEASURED raked-pot distribution (AnteUp 0.05/0.1 + ts-hh 0.01/0.02),
// to show at which stake the cap starts to bite and what rake bb/100 per seat looks like across the ladder.
import fs from 'node:fs';
const f=(x,d=1)=>Number.isFinite(x)?x.toFixed(d):'n/a';
const recon=(acts,get)=>{const bs={};for(const a of acts){const {street,seat,to}=get(a);(bs[street] ??= {});bs[street][seat]=Math.max(bs[street][seat]??0,to??0);}let t=0,u=0;for(const s of Object.keys(bs)){const v=Object.values(bs[s]).sort((x,y)=>y-x);t+=v.reduce((a,b)=>a+b,0);if(v.length>=2)u+=v[0]-v[1];}return t-u;};
// pot distribution in bb, with flop flag and player count, from ts-hh (n large, 0.01/0.02)
const H=JSON.parse(fs.readFileSync('ts-hh.json','utf8'));
const pots=[];
for(const h of H){ const raked=recon(h.acts??[],a=>({street:a[0],seat:a[1],to:a[4]})); if(raked<=0)continue; pots.push({pot:raked,flop:(h.board?.length??0)>=3,p:h.seats.length}); }
console.log('pot distribution sample n',pots.length,'flop%',f(100*pots.filter(x=>x.flop).length/pots.length,0),'mean raked pot (flop)',f(pots.filter(x=>x.flop).reduce((s,x)=>s+x.pot,0)/pots.filter(x=>x.flop).length,1),'bb, mean seats',f(pots.reduce((s,x)=>s+x.p,0)/pots.length,1));
const capUSD={'0.01/0.02':[0.16,0.26,0.32,0.02],'0.02/0.04':[0.32,0.45,0.60,0.04],'0.05/0.1':[0.75,1.20,1.50,0.1],'0.1/0.2':[1.25,1.90,2.50,0.2],'0.25/0.5':[2.50,4.00,5.00,0.5],'0.5/1':[4.00,6.00,8.00,1],'1/2':[5.00,7.00,9.00,2],'2.5/5':[5.00,8.00,10.00,5]};
const capSC={'0.01/0.02':[0.25,0.5,0.75,0.02],'0.05/0.1':[0.75,1,1.5,0.1],'0.1/0.2':[0.75,1.25,2,0.2],'0.25/0.5':[1,2.5,3,0.5],'0.5/1':[1,2.5,3.5,1],'1/2':[1,2.5,3.5,2]};
const capbb=(T,st,p)=>{const [c2,c3,c5,bb]=T[st];return (p>=5?c5:p>=3?c3:c2)/bb;};
const run=(T,st)=>{let r=0,binds=0,nf=0;for(const x of pots){if(!x.flop)continue;nf++;const raw=0.07*x.pot,c=capbb(T,st,x.p);if(raw>c)binds++;r+=Math.min(raw,c);}const mp=pots.reduce((s,x)=>s+x.p,0)/pots.length;return {tab:100*r/pots.length,seat:100*r/pots.length/mp,binds:100*binds/nf,cap:capbb(T,st,6)};};
console.log('\nIF the measured 0.01/0.02 pot distribution were played at each stake (7%, no-flop-no-drop, published caps):');
console.log('stake       | stake.com cap(bb,5+p)  rake bb/100 per seat  cap binds% | stake.us(SC) cap(bb)  rake bb/100 per seat  cap binds%');
for(const st of Object.keys(capUSD)){
  const a=run(capUSD,st); const b=capSC[st]?run(capSC,st):null;
  console.log(`${st.padEnd(11)} | ${f(a.cap).padStart(7)}bb  ${f(a.seat).padStart(20)}  ${f(a.binds,0).padStart(8)}% | ${b?`${f(b.cap).padStart(7)}bb  ${f(b.seat).padStart(18)}  ${f(b.binds,0).padStart(8)}%`:'n/a'}`);
}
console.log('\nSame, but with the TIGHTER measured pot distribution from 0.05/0.1 (AnteUp) — pool looseness matters more than the cap:');
const j=JSON.parse(fs.readFileSync('C:/Users/Krypt/Desktop/krypt-poker-AnteUp7899-2026-09-13T06-29-26.json','utf8'));
const pots2=[];
for(const m of Object.values(j.sessions)){const evs=Object.values(m).sort((a,b)=>(a.seq??0)-(b.seq??0));const st=evs.find(e=>e.kind==='session-start')||{};if(st.blinds!=='0.05/0.1')continue;const A=new Map(),S=new Map();for(const e of evs){if(e.kind==='act'){if(!A.has(e.hand))A.set(e.hand,[]);A.get(e.hand).push(e);}if(e.kind==='hand-start')S.set(e.hand,e);}
 for(const e of evs) if(e.kind==='hand-end'&&A.get(e.hand)){const raked=recon(A.get(e.hand),a=>({street:a.street,seat:a.seat,to:a.toBB}));if(raked<=0)continue;pots2.push({pot:raked,flop:(e.board?.length??0)>=3,p:S.get(e.hand)?.seats?.length??6});}}
console.log('n',pots2.length,'flop%',f(100*pots2.filter(x=>x.flop).length/pots2.length,0),'mean raked pot (flop)',f(pots2.filter(x=>x.flop).reduce((s,x)=>s+x.pot,0)/pots2.filter(x=>x.flop).length,1),'bb');
const P=pots; pots.length=0; pots.push(...pots2);
for(const st of Object.keys(capUSD)){const a=run(capUSD,st);const b=capSC[st]?run(capSC,st):null;console.log(`${st.padEnd(11)} | ${f(a.cap).padStart(7)}bb  ${f(a.seat).padStart(20)}  ${f(a.binds,0).padStart(8)}% | ${b?`${f(b.cap).padStart(7)}bb  ${f(b.seat).padStart(18)}  ${f(b.binds,0).padStart(8)}%`:'n/a'}`);}
