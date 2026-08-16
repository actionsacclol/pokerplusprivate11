import fs from 'node:fs';
const decs=JSON.parse(fs.readFileSync('./aa_decs.json','utf8'));
const pre=decs.filter(d=>d.street==='preflop'&&Number.isFinite(d.equity)&&Number.isFinite(d.villains));
console.log('preflop acted decisions with equity+villains:',pre.length);
console.log('\n== mean claimed equity by villain count (preflop, all hands) ==');
const g={};
for(const d of pre)(g[d.villains]??=[]).push(d.equity);
for(const k of Object.keys(g).sort((a,b)=>a-b)){
  const v=g[k];console.log(`  ${k} villains: n=${String(v.length).padStart(4)}  mean equity ${(100*v.reduce((a,b)=>a+b,0)/v.length).toFixed(1)}%`);
}
console.log('\n== same, but holding the HAND CLASS fixed ==');
for(const lbl of ['Pocket AA','Pocket KK','Pocket QQ','Pocket JJ','Pocket TT','AK suited','AK offsuit','AQ offsuit','AQ suited','AJ suited']){
  const s=pre.filter(d=>d.handLabel===lbl);
  if(s.length<4)continue;
  const by={};for(const d of s)(by[d.villains]??=[]).push(d.equity);
  const parts=Object.keys(by).sort((a,b)=>a-b).map(k=>`${k}v:${(100*by[k].reduce((a,b)=>a+b,0)/by[k].length).toFixed(0)}%(n${by[k].length})`);
  console.log(`  ${lbl.padEnd(12)} n=${String(s.length).padStart(3)}  ${parts.join('  ')}`);
}
// distinct labels
console.log('\n== top preflop handLabels ==');
const c={};for(const d of pre)c[d.handLabel]=(c[d.handLabel]||0)+1;
console.log(Object.entries(c).sort((a,b)=>b[1]-a[1]).slice(0,12).map(([k,v])=>k+':'+v).join(', '));
// fit: is equity ~ f(villains) consistent with independent-opponent model equity_1^villains?
console.log('\n== test: does equity behave like (heads-up equity)^villains ? ==');
for(const lbl of ['Pocket AA','AK offsuit','AQ offsuit','Pocket TT']){
  const s=pre.filter(d=>d.handLabel===lbl);
  if(s.length<6)continue;
  const by={};for(const d of s)(by[d.villains]??=[]).push(d.equity);
  const ks=Object.keys(by).sort((a,b)=>a-b);
  console.log(` ${lbl}:`);
  for(const k of ks){
    const m=by[k].reduce((a,b)=>a+b,0)/by[k].length;
    console.log(`   v=${k} mean=${(100*m).toFixed(1)}%  implied per-opponent = m^(1/v) = ${(100*Math.pow(m,1/k)).toFixed(1)}%`);
  }
}
