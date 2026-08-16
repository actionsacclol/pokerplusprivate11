import fs from 'node:fs';
const S='./';
const decs=JSON.parse(fs.readFileSync(S+'aa_decs.json','utf8'));
const hands=JSON.parse(fs.readFileSync(S+'aa_hands.json','utf8'));
const pc=(a,b)=>b>0?(100*a/b).toFixed(1)+'%':'n/a';
const ai=decs.filter(d=>d.action==='ALL-IN');
console.log('acted ALL-IN decisions:',ai.length);
const sub=ai.filter(d=>(d.equity??1)<0.40);
console.log('with equity < 40%:',sub.length, `(${pc(sub.length,ai.length)})`);
console.log('\n=== EVERY sub-40% all-in ===');
sub.sort((a,b)=>(a.equity??0)-(b.equity??0));
for(const d of sub){
  console.log(`\n--- ${d.who} / ${d.sid} / hand #${d.handN} / seq ${d.seq}`);
  console.log(`  ${d.street} ${d.seats}-handed  pos ${d.position} vs ${d.villains}  villainPos ${d.villainPosition}`);
  console.log(`  hero ${(d.hero||[]).join(' ')}  board ${(d.board||[]).join(' ')||'-'}`);
  console.log(`  pot ${d.potBB}bb  toCall ${d.toCallBB}bb  stack ${d.stackBB}bb  eff ${d.effectiveBB}bb  spr ${d.spr}`);
  console.log(`  equity ${(100*(d.equity??0)).toFixed(1)}%  required ${(100*(d.requiredEquity??0)).toFixed(1)}%  ev ${d.ev}  conf ${d.confidence}`);
  console.log(`  label "${d.handLabel}"  vRange "${d.villainRange}" ${d.villainRangePct}  facingPFR ${d.facingPreflopRaise} facing3B ${d.facingThreeBet} heroAggr ${d.heroWasAggressor} vAggr ${d.villainWasAggressor}`);
  console.log(`  size ${d.sizeBB}bb  preset ${d.preset}  handResult ${d.resultBB}bb committed ${d.handCommittedBB}bb`);
  console.log(`  reasons: ${(d.reasons||[]).join(' | ')}`);
}
// calibration
console.log('\n\n=== EQUITY CALIBRATION on all-in hands ===');
const withRes=ai.filter(d=>d.resultBB!==null&&d.resultBB!==undefined);
const meanEq=withRes.reduce((a,d)=>a+(d.equity??0),0)/withRes.length;
const won=withRes.filter(d=>d.resultBB>0).length;
console.log(`n=${withRes.length}  bot mean equity ${(100*meanEq).toFixed(1)}%  actually won ${won} (${pc(won,withRes.length)})`);
console.log('\nby equity bucket (all-in decisions):');
for(const [lo,hi] of [[0,0.3],[0.3,0.4],[0.4,0.5],[0.5,0.6],[0.6,0.7],[0.7,0.85],[0.85,1.01]]){
  const s=withRes.filter(d=>(d.equity??0)>=lo&&(d.equity??0)<hi);
  if(!s.length)continue;
  const w=s.filter(d=>d.resultBB>0).length;
  const me=s.reduce((a,d)=>a+d.equity,0)/s.length;
  console.log(`  claimed ${(100*lo).toFixed(0)}-${(100*hi).toFixed(0)}%: n=${String(s.length).padStart(3)} claimed-mean ${(100*me).toFixed(1)}%  realized-win ${pc(w,s.length)}  meanResult ${(s.reduce((a,d)=>a+d.resultBB,0)/s.length).toFixed(1)}bb`);
}
// calibration across ALL decisions that got to showdown-ish: use last acted decision per hand where hero didn't fold
console.log('\n=== EQUITY CALIBRATION, all hands where hero never folded (last decision equity vs won) ===');
const D=i=>decs[i];
const rows=[];
for(const h of hands){
  const ds=h.decIdx.map(D);
  if(!ds.length||h.resultBB===null)continue;
  if(ds.some(d=>d.action==='FOLD'))continue;
  const last=ds[ds.length-1];
  if(last.equity===undefined||last.equity===null)continue;
  rows.push({eq:last.equity,res:h.resultBB,street:last.street,who:h.who,n:h.n});
}
console.log('n hands =',rows.length);
for(const [lo,hi] of [[0,0.3],[0.3,0.4],[0.4,0.5],[0.5,0.6],[0.6,0.7],[0.7,0.8],[0.8,0.9],[0.9,1.01]]){
  const s=rows.filter(r=>r.eq>=lo&&r.eq<hi);
  if(!s.length)continue;
  const w=s.filter(r=>r.res>0).length;
  const me=s.reduce((a,r)=>a+r.eq,0)/s.length;
  console.log(`  claimed ${(100*lo).toFixed(0)}-${(100*hi).toFixed(0)}%: n=${String(s.length).padStart(4)} claimed-mean ${(100*me).toFixed(1)}%  realized-win ${pc(w,s.length)}  meanResult ${(s.reduce((a,r)=>a+r.res,0)/s.length).toFixed(2)}bb`);
}
