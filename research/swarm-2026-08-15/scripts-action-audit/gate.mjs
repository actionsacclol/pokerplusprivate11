import fs from 'node:fs';
const R='23456789TJQKA';const rv=c=>R.indexOf(c[0]);
const decs=JSON.parse(fs.readFileSync('./aa_decs.json','utf8'));
const hands=JSON.parse(fs.readFileSync('./aa_hands.json','utf8'));
const pc=(a,b)=>b>0?(100*a/b).toFixed(1)+'%':'n/a';
// hero contributes to the pair?  (false top pair = board pair, hero has no pair)
function falsePair(hero,board){
  if(!hero||hero.length!==2||!board||board.length<3)return false;
  const hr=hero.map(rv), br=board.map(rv);
  if(hr[0]===hr[1])return false;                 // pocket pair: real
  if(hr.some(r=>br.includes(r)))return false;    // hero paired the board: real
  const cnt={};for(const r of br)cnt[r]=(cnt[r]||0)+1;
  return Object.values(cnt).some(v=>v>=2);       // board is paired, hero has nothing
}
const post=decs.filter(d=>d.street!=='preflop'&&d.hero?.length===2&&d.board?.length>=3&&d.handLabel);
const fp=post.filter(d=>falsePair(d.hero,d.board));
console.log('postflop acted decisions w/ cards+board:',post.length);
console.log('board paired & hero contributed nothing:',fp.length,pc(fp.length,post.length));
const gateHit=fp.filter(d=>/^(Overpair|Top pair)/.test(d.handLabel));
console.log('  ...of which the label starts "Top pair"/"Overpair" (the regex the gate tests):',gateHit.length,pc(gateHit.length,post.length));
const anyPair=fp.filter(d=>/^(Top pair|Second pair|Third pair|Weak pair|Overpair)/.test(d.handLabel));
console.log('  ...of which labelled as some made pair at all:',anyPair.length);
console.log('\n--- the gate-unlocking mislabels (hero has NO pair, label says Top pair/Overpair) ---');
for(const d of gateHit.slice(0,18))
  console.log(` ${d.who} h#${d.handN} ${d.street} ${(d.hero).join(' ')} | ${(d.board).join(' ')} | "${d.handLabel}" eq ${(100*(d.equity??0)).toFixed(0)}% act ${d.action} ${d.sizeBB??''} stack ${d.stackBB} result ${d.resultBB}`);

// link to stack-offs
console.log('\n=== stack-offs (committed >= 40% of starting stack, >=10bb) ===');
const D=i=>decs[i];
let so=0,soFalse=0,lossFalse=0,lossTrue=0,nF=0,nT=0;
const rows=[];
for(const h of hands){
  if(h.n===null||h.committedBB===null)continue;
  const ds=h.decIdx.map(D);
  if(!ds.length)continue;
  const start=Math.max(...ds.map(d=>d.stackBB||0),0)+ (0);
  const startEff=ds[0].stackBB??0;
  if(!(h.committedBB>=10&&startEff>0&&h.committedBB>=0.4*startEff))continue;
  so++;
  const hasFalse=ds.some(d=>d.street!=='preflop'&&falsePair(d.hero,d.board)&&/^(Overpair|Top pair)/.test(d.handLabel||''));
  rows.push({h,hasFalse,res:h.resultBB});
  if(hasFalse){soFalse++;nF++;lossFalse+=h.resultBB;}else{nT++;lossTrue+=h.resultBB;}
}
console.log('stack-offs found:',so,' with a false top-pair label in them:',soFalse,pc(soFalse,so));
console.log(` net of stack-offs WITH the false label : ${lossFalse.toFixed(1)}bb over ${nF}  (mean ${(lossFalse/Math.max(1,nF)).toFixed(1)}bb)`);
console.log(` net of stack-offs WITHOUT             : ${lossTrue.toFixed(1)}bb over ${nT}  (mean ${(lossTrue/Math.max(1,nT)).toFixed(1)}bb)`);
console.log('\n--- stack-offs containing the false label ---');
for(const r of rows.filter(r=>r.hasFalse))
  console.log(` ${r.h.who} h#${r.h.n} committed ${r.h.committedBB}bb result ${r.res}bb`);
