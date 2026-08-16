// Independent Monte-Carlo equity: hero vs N random opponents, 5-card board.
const R='23456789TJQKA', S='cdhs';
const deck=[];for(const r of R)for(const s of S)deck.push(r+s);
const rv=c=>R.indexOf(c[0]);
function best5(cards){ // returns comparable score for 7 cards
  let best=-1;
  const idx=[0,1,2,3,4,5,6];
  for(let a=0;a<3;a++)for(let b=a+1;b<4;b++){ }
  // enumerate all 21 5-card subsets
  for(let i=0;i<7;i++)for(let j=i+1;j<7;j++){
    const five=cards.filter((_,k)=>k!==i&&k!==j);
    const s=score5(five); if(s>best)best=s;
  }
  return best;
}
function score5(cs){
  const rs=cs.map(rv).sort((a,b)=>b-a);
  const ss=cs.map(c=>c[1]);
  const flush=ss.every(s=>s===ss[0]);
  const cnt={};for(const r of rs)cnt[r]=(cnt[r]||0)+1;
  const groups=Object.entries(cnt).map(([r,c])=>[c,+r]).sort((a,b)=>b[0]-a[0]||b[1]-a[1]);
  const uniq=[...new Set(rs)].sort((a,b)=>b-a);
  let straight=-1;
  if(uniq.length===5){
    if(uniq[0]-uniq[4]===4)straight=uniq[0];
    else if(uniq[0]===12&&uniq[1]===3&&uniq[4]===0)straight=3; // wheel
  }
  let cat,kick;
  if(straight>=0&&flush)      {cat=8;kick=[straight];}
  else if(groups[0][0]===4)   {cat=7;kick=[groups[0][1],groups[1][1]];}
  else if(groups[0][0]===3&&groups[1][0]===2){cat=6;kick=[groups[0][1],groups[1][1]];}
  else if(flush)              {cat=5;kick=rs;}
  else if(straight>=0)        {cat=4;kick=[straight];}
  else if(groups[0][0]===3)   {cat=3;kick=[groups[0][1],...groups.slice(1).map(g=>g[1])];}
  else if(groups[0][0]===2&&groups[1][0]===2){cat=2;kick=[groups[0][1],groups[1][1],groups[2][1]];}
  else if(groups[0][0]===2)   {cat=1;kick=groups.map(g=>g[1]);}
  else                        {cat=0;kick=rs;}
  let v=cat;for(let i=0;i<5;i++)v=v*16+(kick[i]??0);
  return v;
}
function equity(hero,nOpp,iters=20000){
  let win=0,tie=0;
  const live0=deck.filter(c=>!hero.includes(c));
  for(let it=0;it<iters;it++){
    const live=live0.slice();
    for(let i=live.length-1;i>0;i--){const j=(Math.random()*(i+1))|0;[live[i],live[j]]=[live[j],live[i]];}
    let p=0;const board=live.slice(p,p+5);p+=5;
    const opps=[];for(let o=0;o<nOpp;o++){opps.push([live[p++],live[p++]]);}
    const h=best5(hero.concat(board));
    let bestO=-1;for(const o of opps){const s=best5(o.concat(board));if(s>bestO)bestO=s;}
    if(h>bestO)win++;else if(h===bestO)tie++;
  }
  return (win+tie/2)/iters;
}
console.log('True P(hero hand is best) vs N RANDOM opponents, 20k sims each');
console.log('hand    | ' + [1,2,3,4,5,6,7,8].map(n=>('v'+n).padStart(6)).join(''));
for(const [name,h] of [['AA',['As','Ah']],['KK',['Ks','Kh']],['TT',['Ts','Th']],['AKo',['As','Kh']],['AQo',['As','Qh']],['AKs',['As','Ks']]]){
  const row=[1,2,3,4,5,6,7,8].map(n=>(100*equity(h,n,12000)).toFixed(1).padStart(6));
  console.log(name.padEnd(8)+'| '+row.join(''));
}
