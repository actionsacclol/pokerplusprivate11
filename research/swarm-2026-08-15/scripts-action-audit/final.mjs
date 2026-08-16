import fs from 'node:fs';
const decs=JSON.parse(fs.readFileSync('./aa_decs.json','utf8'));
const hands=JSON.parse(fs.readFileSync('./aa_hands.json','utf8'));
const D=i=>decs[i];const pc=(a,b)=>b>0?(100*a/b).toFixed(1)+'%':'n/a';
console.log('== VPIP/PFR by position (all table sizes) ==');
const byPos={};
for(const h of hands){const ds=h.decIdx.map(D);const pf=ds.filter(d=>d.street==='preflop');if(!pf.length)continue;
 const p=pf[0].position||'?';(byPos[p]??={n:0,v:0,r:0}); byPos[p].n++;
 if(pf.some(d=>['CALL','RAISE','ALL-IN'].includes(d.action)))byPos[p].v++;
 if(pf.some(d=>['RAISE','ALL-IN'].includes(d.action)))byPos[p].r++;}
for(const [p,s] of Object.entries(byPos).sort((a,b)=>b[1].n-a[1].n))
 console.log(`  ${p.padEnd(6)} n=${String(s.n).padStart(4)}  VPIP ${pc(s.v,s.n).padStart(6)}  PFR ${pc(s.r,s.n).padStart(6)}`);

console.log('\n== does preflop OPEN SIZE leak hand strength? ==');
{
 const opens=decs.filter(d=>d.street==='preflop'&&d.action==='RAISE'&&!d.facingPreflopRaise&&d.sizeBB>0&&Number.isFinite(d.equity));
 const by={};for(const d of opens)(by[d.sizeBB.toFixed(1)]??=[]).push(d);
 for(const k of Object.keys(by).sort((a,b)=>parseFloat(a)-parseFloat(b))){
  const v=by[k];
  // normalise for villain count: use equity^(1/villains) as a per-opponent proxy
  const per=v.map(d=>Math.pow(d.equity,1/Math.max(1,d.villains)));
  console.log(`  open ${k}bb  n=${String(v.length).padStart(3)}  mean per-opponent equity ${(100*per.reduce((a,b)=>a+b,0)/per.length).toFixed(1)}%  mean villains ${(v.reduce((a,d)=>a+d.villains,0)/v.length).toFixed(1)}`);
 }
}
console.log('\n== postflop BET size vs per-opponent equity (the tell, villain-normalised) ==');
{
 const b=decs.filter(d=>d.action==='BET'&&d.preset&&d.street!=='preflop'&&Number.isFinite(d.equity)&&d.equity>0);
 const by={};for(const d of b)(by[d.preset]??=[]).push(d);
 for(const k of Object.keys(by)){
  const v=by[k];const per=v.map(d=>Math.pow(d.equity,1/Math.max(1,d.villains)));
  per.sort((a,b)=>a-b);
  const med=per[Math.floor(per.length/2)];
  console.log(`  preset ${k.padEnd(5)} n=${String(v.length).padStart(3)}  median per-opp equity ${(100*med).toFixed(1)}%  raw median equity ${(100*v.map(d=>d.equity).sort((a,b)=>a-b)[Math.floor(v.length/2)]).toFixed(1)}%`);
 }
}
console.log('\n== overlap test: P(equity>60%) by preset, and P(preset=75%) given strong ==');
{
 const b=decs.filter(d=>d.action==='BET'&&d.preset&&d.street!=='preflop'&&Number.isFinite(d.equity));
 for(const k of ['33%','50%','75%']){
   const v=b.filter(d=>d.preset===k);
   console.log(`  ${k}: n=${v.length}  eq>60% in ${pc(v.filter(d=>d.equity>0.6).length,v.length)}  eq<40% in ${pc(v.filter(d=>d.equity<0.4).length,v.length)}`);
 }
 const strong=b.filter(d=>d.equity>0.7), weak=b.filter(d=>d.equity<0.4);
 console.log(`  given equity>70% (n=${strong.length}): 75% used ${pc(strong.filter(d=>d.preset==='75%').length,strong.length)}, 33% used ${pc(strong.filter(d=>d.preset==='33%').length,strong.length)}`);
 console.log(`  given equity<40% (n=${weak.length}): 33% used ${pc(weak.filter(d=>d.preset==='33%').length,weak.length)}, 75% used ${pc(weak.filter(d=>d.preset==='75%').length,weak.length)}`);
}
console.log('\n== full detail: the 11 sub-40% jams ==');
const isJam=d=>d.action==='ALL-IN'||d.preset==='Max'||(d.sizeBB>0&&d.stackBB>0&&d.sizeBB>=d.stackBB-0.01);
const jams=decs.filter(d=>['BET','RAISE','ALL-IN'].includes(d.action)&&isJam(d)&&(d.equity??1)<0.40).sort((a,b)=>a.equity-b.equity);
for(const d of jams){
 console.log(`\n ${d.who} h#${d.handN} sid=${d.sid}`);
 console.log(`   ${d.street} ${d.seats}-handed, ${d.villains} villains, hero ${d.position} vs ${d.villainPosition}`);
 console.log(`   hero ${d.hero.join(' ')}  stack ${d.stackBB}bb eff ${d.effectiveBB}bb  pot ${d.potBB} toCall ${d.toCallBB}`);
 console.log(`   claimed eq ${(100*d.equity).toFixed(1)}%  required ${(100*d.requiredEquity).toFixed(1)}%  ev ${d.ev}  action ${d.action} ${d.sizeBB}bb (${d.preset})`);
 console.log(`   facingPFR ${d.facingPreflopRaise} facing3B ${d.facingThreeBet}  vRange "${d.villainRange}" ${d.villainRangePct}  result ${d.resultBB}bb`);
 console.log(`   reason: ${(d.reasons||[]).join(' | ')}`);
}
