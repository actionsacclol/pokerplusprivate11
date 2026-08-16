import fs from 'node:fs';
const R='23456789TJQKA',SU='cdhs';const deck=[];for(const r of R)for(const s of SU)deck.push(r+s);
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
function mw(hero,n,iters){let w=0,t=0;const l0=deck.filter(c=>!hero.includes(c));
 for(let it=0;it<iters;it++){const l=l0.slice();
  for(let i=l.length-1;i>0;i--){const j=(Math.random()*(i+1))|0;[l[i],l[j]]=[l[j],l[i]];}
  const bd=l.slice(0,5);let p=5;const a=best7(hero.concat(bd));let bo=-1;
  for(let o=0;o<n;o++){const s=best7([l[p++],l[p++]].concat(bd));if(s>bo)bo=s;}
  if(a>bo)w++;else if(a===bo)t++;}
 return (w+t/2)/iters;}
const canon=h=>{const a=rv(h[0]),b=rv(h[1]);const hi=Math.max(a,b),lo=Math.min(a,b);
 return R[hi]+R[lo]+(a===b?'p':(h[0][1]===h[1][1]?'s':'o'));};
const hu=JSON.parse(fs.readFileSync('./aa_hu_cache.json','utf8'));
const decs=JSON.parse(fs.readFileSync('./aa_decs.json','utf8'));
const pre=decs.filter(d=>d.street==='preflop'&&Number.isFinite(d.equity)&&d.equity>0.001&&Number.isFinite(d.villains)&&d.hero?.length===2&&hu[canon(d.hero)]);
// --- effective exponent k such that claimed = huEquity^k ---
console.log('== effective exponent k = ln(claimed)/ln(headsUpVsRandom), by villain count ==');
const by={};
for(const d of pre){const e1=hu[canon(d.hero)];const k=Math.log(d.equity)/Math.log(e1);(by[d.villains]??=[]).push(k);}
for(const v of Object.keys(by).sort((a,b)=>a-b)){
  const a=by[v].slice().sort((x,y)=>x-y);const med=a[Math.floor(a.length/2)];
  console.log(`  villains=${v}  n=${String(a.length).padStart(4)}  median k=${med.toFixed(2)}  mean k=${(a.reduce((s,x)=>s+x,0)/a.length).toFixed(2)}`);
}
// --- claimed vs TRUE simultaneous multiway equity, random sample ---
console.log('\n== claimed equity vs TRUE multiway equity (MC, 2500 sims each, 240 sampled spots) ==');
const cache={};
const samp=[];for(let i=0;i<pre.length&&samp.length<240;i+=Math.max(1,Math.floor(pre.length/240)))samp.push(pre[i]);
const rows=[];
for(const d of samp){
  const key=canon(d.hero)+'|'+d.villains;
  if(cache[key]===undefined)cache[key]=mw(d.hero,d.villains,2500);
  rows.push({v:d.villains,claimed:d.equity,truth:cache[key]});
}
const g={};for(const r of rows)(g[r.v]??=[]).push(r);
let tb=0,tn=0;
for(const v of Object.keys(g).sort((a,b)=>a-b)){
  const s=g[v];const c=s.reduce((a,r)=>a+r.claimed,0)/s.length,t=s.reduce((a,r)=>a+r.truth,0)/s.length;
  tb+=s.reduce((a,r)=>a+(r.claimed-r.truth),0);tn+=s.length;
  console.log(`  v=${v} n=${String(s.length).padStart(3)}  claimed ${(100*c).toFixed(1)}%  TRUE ${(100*t).toFixed(1)}%  bias ${(100*(c-t)).toFixed(1)} pts`);
}
console.log(`  OVERALL mean bias ${(100*tb/tn).toFixed(1)} pts (negative = bot understates its equity)`);
