import fs from 'node:fs';
const R='23456789TJQKA', SU='cdhs';
const deck=[];for(const r of R)for(const s of SU)deck.push(r+s);
const rv=c=>R.indexOf(c[0]);
function score5(cs){const rs=cs.map(rv).sort((a,b)=>b-a);const ss=cs.map(c=>c[1]);
 const flush=ss.every(s=>s===ss[0]);const cnt={};for(const r of rs)cnt[r]=(cnt[r]||0)+1;
 const groups=Object.entries(cnt).map(([r,c])=>[c,+r]).sort((a,b)=>b[0]-a[0]||b[1]-a[1]);
 const uniq=[...new Set(rs)].sort((a,b)=>b-a);let straight=-1;
 if(uniq.length===5){if(uniq[0]-uniq[4]===4)straight=uniq[0];else if(uniq[0]===12&&uniq[1]===3&&uniq[4]===0)straight=3;}
 let cat,kick;
 if(straight>=0&&flush){cat=8;kick=[straight];}else if(groups[0][0]===4){cat=7;kick=[groups[0][1],groups[1][1]];}
 else if(groups[0][0]===3&&groups[1][0]===2){cat=6;kick=[groups[0][1],groups[1][1]];}
 else if(flush){cat=5;kick=rs;}else if(straight>=0){cat=4;kick=[straight];}
 else if(groups[0][0]===3){cat=3;kick=[groups[0][1],...groups.slice(1).map(g=>g[1])];}
 else if(groups[0][0]===2&&groups[1][0]===2){cat=2;kick=[groups[0][1],groups[1][1],groups[2][1]];}
 else if(groups[0][0]===2){cat=1;kick=groups.map(g=>g[1]);}else{cat=0;kick=rs;}
 let v=cat;for(let i=0;i<5;i++)v=v*16+(kick[i]??0);return v;}
function best7(c){let b=-1;for(let i=0;i<7;i++)for(let j=i+1;j<7;j++){const f=c.filter((_,k)=>k!==i&&k!==j);const s=score5(f);if(s>b)b=s;}return b;}
function hu(hero,iters=6000){let w=0,t=0;const l0=deck.filter(c=>!hero.includes(c));
 for(let it=0;it<iters;it++){const l=l0.slice();
  for(let i=l.length-1;i>0;i--){const j=(Math.random()*(i+1))|0;[l[i],l[j]]=[l[j],l[i]];}
  const bd=l.slice(0,5);const o=[l[5],l[6]];
  const a=best7(hero.concat(bd)),b=best7(o.concat(bd));
  if(a>b)w++;else if(a===b)t++;}
 return (w+t/2)/iters;}
const canon=h=>{const a=rv(h[0]),b=rv(h[1]);const hi=Math.max(a,b),lo=Math.min(a,b);
 return R[hi]+R[lo]+(a===b?'p':(h[0][1]===h[1][1]?'s':'o'));};
const cache={};
function huCached(hero){const k=canon(hero);if(cache[k]!==undefined)return cache[k];return cache[k]=hu(hero);}

const decs=JSON.parse(fs.readFileSync('./aa_decs.json','utf8'));
const pre=decs.filter(d=>d.street==='preflop'&&Number.isFinite(d.equity)&&Number.isFinite(d.villains)&&d.hero&&d.hero.length===2);
console.log('preflop acted decisions with hole cards:',pre.length);
// sample for speed
const samp=pre.filter((_,i)=>i%3===0);
console.log('sampling',samp.length);
const rows=[];
for(const d of samp){
  const e1=huCached(d.hero);
  const pred=Math.pow(e1,d.villains);
  rows.push({d,e1,pred,err:d.equity-pred});
}
const mae=rows.reduce((a,r)=>a+Math.abs(r.err),0)/rows.length;
const bias=rows.reduce((a,r)=>a+r.err,0)/rows.length;
console.log(`\nMODEL TEST: claimed equity  vs  (MC heads-up-vs-random)^villains`);
console.log(`  mean abs error ${(100*mae).toFixed(2)} pts   mean signed bias ${(100*bias).toFixed(2)} pts`);
// correlation
const mx=rows.reduce((a,r)=>a+r.pred,0)/rows.length, my=rows.reduce((a,r)=>a+r.d.equity,0)/rows.length;
let sxy=0,sxx=0,syy=0;for(const r of rows){sxy+=(r.pred-mx)*(r.d.equity-my);sxx+=(r.pred-mx)**2;syy+=(r.d.equity-my)**2;}
console.log(`  correlation r = ${(sxy/Math.sqrt(sxx*syy)).toFixed(4)}   (r^2 = ${((sxy/Math.sqrt(sxx*syy))**2).toFixed(4)})`);
console.log(`\n  by villain count:`);
const by={};for(const r of rows)(by[r.d.villains]??=[]).push(r);
for(const k of Object.keys(by).sort((a,b)=>a-b)){
  const v=by[k];
  console.log(`   v=${k} n=${String(v.length).padStart(4)}  claimed ${(100*v.reduce((a,r)=>a+r.d.equity,0)/v.length).toFixed(1)}%  predicted-by-model ${(100*v.reduce((a,r)=>a+r.pred,0)/v.length).toFixed(1)}%  TRUE-multiway-would-be higher`);
}
// Compare claimed to the CORRECT multiway equity for a few hand classes
console.log('\n  Now: claimed vs TRUE simultaneous multiway (from mc.mjs table):');
console.log('   AKo v5 claimed 18.7%  true 27.9%   AKo v8 claimed 9.6%  true 18.9%');
console.log('   TT  v5 claimed 21.4%  true 29.7%   AQo v5 claimed 16.2% true 25.6%');
fs.writeFileSync('./aa_hu_cache.json',JSON.stringify(cache));
