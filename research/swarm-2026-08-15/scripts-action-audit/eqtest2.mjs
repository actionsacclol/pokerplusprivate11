import fs from 'node:fs';
const decs=JSON.parse(fs.readFileSync('./aa_decs.json','utf8'));
const pc=(a,b)=>b>0?(100*a/b).toFixed(1)+'%':'n/a';
console.log('== POSTFLOP: mean equity by villain count ==');
for(const st of ['flop','turn','river']){
  const s=decs.filter(d=>d.street===st&&Number.isFinite(d.equity)&&Number.isFinite(d.villains));
  const by={};for(const d of s)(by[d.villains]??=[]).push(d.equity);
  console.log(` ${st}: `+Object.keys(by).sort((a,b)=>a-b).map(k=>`${k}v n=${by[k].length} ${(100*by[k].reduce((a,b)=>a+b,0)/by[k].length).toFixed(1)}%`).join('  '));
}
console.log('\n== how many postflop spots are multiway? ==');
for(const st of ['flop','turn','river']){
  const s=decs.filter(d=>d.street===st);
  const mw=s.filter(d=>d.villains>1).length;
  console.log(` ${st}: n=${s.length} multiway ${mw} (${pc(mw,s.length)})`);
}
console.log('\n== BEHAVIOURAL COST: preflop VPIP-ish action rate by villain count ==');
{
 const s=decs.filter(d=>d.street==='preflop');
 const by={};for(const d of s)(by[d.villains]??=[]).push(d);
 for(const k of Object.keys(by).sort((a,b)=>a-b)){
   const v=by[k];const play=v.filter(d=>['CALL','RAISE','ALL-IN'].includes(d.action)).length;
   console.log(`  ${k} villains: n=${String(v.length).padStart(4)}  play ${pc(play,v.length)}  fold ${pc(v.filter(d=>d.action==='FOLD').length,v.length)}`);
 }
}
console.log('\n== fold rate FACING A BET postflop, by villain count (over-folding test) ==');
{
 const s=decs.filter(d=>d.street!=='preflop'&&d.toCallBB>0);
 const by={};for(const d of s)(by[d.villains]??=[]).push(d);
 for(const k of Object.keys(by).sort((a,b)=>a-b)){
   const v=by[k];
   console.log(`  ${k} villains: n=${String(v.length).padStart(4)}  fold ${pc(v.filter(d=>d.action==='FOLD').length,v.length)}  mean eq ${(100*v.reduce((a,d)=>a+(d.equity??0),0)/v.length).toFixed(1)}%  mean reqEq ${(100*v.reduce((a,d)=>a+(d.requiredEquity??0),0)/v.length).toFixed(1)}%`);
 }
}
console.log('\n== is requiredEquity a HEADS-UP pot-odds number? (toCall/(pot+toCall)) ==');
{
 const s=decs.filter(d=>d.toCallBB>0&&Number.isFinite(d.requiredEquity)&&d.potBB>0);
 let ok=0;for(const d of s){const x=d.toCallBB/(d.potBB+d.toCallBB);if(Math.abs(x-d.requiredEquity)<0.02)ok++;}
 console.log(` ${ok}/${s.length} match heads-up pot odds exactly (${pc(ok,s.length)}) -- no multiway adjustment`);
}
