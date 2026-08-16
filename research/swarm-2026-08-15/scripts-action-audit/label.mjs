import fs from 'node:fs';
const R='23456789TJQKA';const rv=c=>R.indexOf(c[0]);
const decs=JSON.parse(fs.readFileSync('./aa_decs.json','utf8'));
const post=decs.filter(d=>d.street!=='preflop'&&d.hero?.length===2&&d.board?.length>=3&&d.handLabel);
console.log('postflop acted decisions with cards+board+label:',post.length);
// classify the TRUE made hand using hero+board
function trueClass(hero,board){
  const all=hero.concat(board);
  const rs=all.map(rv);const cnt={};for(const r of rs)cnt[r]=(cnt[r]||0)+1;
  const sc={};for(const c of all)sc[c[1]]=(sc[c[1]]||0)+1;
  const flush=Object.values(sc).some(v=>v>=5);
  const uniq=[...new Set(rs)].sort((a,b)=>a-b);
  let straight=false;
  for(let i=0;i<=uniq.length-5;i++)if(uniq[i+4]-uniq[i]===4)straight=true;
  if(uniq.includes(12)&&[0,1,2,3].every(x=>uniq.includes(x)))straight=true;
  const counts=Object.values(cnt).sort((a,b)=>b-a);
  const heroR=hero.map(rv);const boardR=board.map(rv);
  if(counts[0]>=4)return 'quads';
  if(counts[0]===3&&counts[1]>=2)return 'fullhouse';
  if(flush)return 'flush';
  if(straight)return 'straight';
  if(counts[0]===3){
    // trips/set: does hero contribute?
    const tripR=+Object.keys(cnt).find(r=>cnt[r]===3);
    if(heroR.filter(r=>r===tripR).length===2)return 'set';
    if(heroR.includes(tripR))return 'trips';
    return 'board-trips';
  }
  const pairs=Object.keys(cnt).filter(r=>cnt[r]===2).map(Number).sort((a,b)=>b-a);
  if(pairs.length>=2){
    const heroInPairs=pairs.filter(p=>heroR.includes(p)).length;
    if(heroInPairs>=1)return 'twopair';
    return 'board-twopair';
  }
  if(pairs.length===1){
    const p=pairs[0];
    if(heroR[0]===heroR[1]&&heroR[0]===p){
      const top=Math.max(...boardR);
      return heroR[0]>top?'overpair':'underpair';
    }
    if(heroR.includes(p)){
      const sorted=[...new Set(boardR)].sort((a,b)=>b-a);
      if(p===sorted[0])return 'toppair';
      if(p===sorted[1])return 'secondpair';
      return 'lowpair';
    }
    // hero has a pocket pair not matching board? or board pair
    if(heroR[0]===heroR[1]){const top=Math.max(...boardR);return heroR[0]>top?'overpair':'underpair';}
    return 'boardpair-highcard';
  }
  if(heroR[0]===heroR[1]){const top=Math.max(...boardR);return heroR[0]>top?'overpair':'underpair';}
  return 'highcard';
}
// what the label CLAIMS
function labelClass(l){
  const s=l.toLowerCase().split('+')[0];
  if(/quad|four of a kind/.test(s))return 'quads';
  if(/full house|boat/.test(s))return 'fullhouse';
  if(/\bflush\b/.test(s)&&!/draw|backdoor/.test(s.split('+')[0]))return 'flush';
  if(/straight/.test(s)&&!/draw/.test(s))return 'straight';
  if(/\bset\b/.test(s))return 'set';
  if(/trips|three of a kind/.test(s))return 'trips';
  if(/two pair/.test(s))return 'twopair';
  if(/overpair/.test(s))return 'overpair';
  if(/top pair/.test(s))return 'toppair';
  if(/second pair|middle pair/.test(s))return 'secondpair';
  if(/underpair/.test(s))return 'underpair';
  if(/weak pair|bottom pair|low pair|pair/.test(s))return 'lowpair';
  if(/high card|ace high|king high|nothing|no pair/.test(s))return 'highcard';
  return null;
}
const EQUIV={set:'trips'};
const rank={highcard:0,lowpair:1,secondpair:2,underpair:2,toppair:3,overpair:4,twopair:5,trips:6,set:7,straight:8,flush:9,fullhouse:10,quads:11};
let checked=0,agree=0,over=0,under=0;
const examples=[];
for(const d of post){
  const lc=labelClass(d.handLabel);if(!lc)continue;
  const tc=trueClass(d.hero,d.board);

  checked++;
  const L=EQUIV[lc]||lc, T=EQUIV[tc]||tc;
  if(L===T)agree++;
  else{
    const a=rank[L]??-1,b=rank[T]??-1;
    if(a>b){over++;if(examples.length<25)examples.push({d,lc,tc,dir:'OVERSTATES'});}
    else {under++;if(examples.length<25)examples.push({d,lc,tc,dir:'understates'});}
  }
}
console.log(`\nlabel vs true made hand: checked ${checked}  agree ${agree} (${(100*agree/checked).toFixed(1)}%)  label OVERSTATES ${over} (${(100*over/checked).toFixed(1)}%)  understates ${under} (${(100*under/checked).toFixed(1)}%)`);
console.log('\n--- examples of disagreement ---');
for(const e of examples.slice(0,20))
  console.log(` ${e.dir.padEnd(11)} ${e.d.who} h#${e.d.handN} ${e.d.street} hero ${e.d.hero.join(' ')} board ${e.d.board.join(' ')} | label "${e.d.handLabel}" -> ${e.lc} | TRUE ${e.tc} | eq ${(100*(e.d.equity??0)).toFixed(0)}% act ${e.d.action}`);
