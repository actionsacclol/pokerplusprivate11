import fs from 'node:fs';
const S='C:/Users/Krypt/AppData/Local/Temp/claude/C--Users-Krypt-Desktop-pokerai/dd1be13d-479d-4661-bc99-15b58f7378ae/scratchpad/';
const decs=JSON.parse(fs.readFileSync(S+'aa_decs.json','utf8'));
const hands=JSON.parse(fs.readFileSync(S+'aa_hands.json','utf8'));
const D=i=>decs[i];
const pc=(a,b)=>b>0?(100*a/b).toFixed(1)+'%':'n/a';

// ---- refined check-raise: hero CHECKED, then FACED A BET on the same street ----
let xr=0,xrOpp=0,xrCall=0,xrFold=0;
for(const h of hands){
  const ds=h.decIdx.map(D);
  for(const st of ['flop','turn','river']){
    const sd=ds.filter(d=>d.street===st);
    const ci=sd.findIndex(d=>d.action==='CHECK');
    if(ci<0)continue;
    const after=sd.slice(ci+1).filter(d=>d.toCallBB>0);
    if(!after.length)continue;          // checked through: no opportunity
    xrOpp++;
    const a=after[0].action;
    if(a==='RAISE'||a==='ALL-IN')xr++; else if(a==='CALL')xrCall++; else if(a==='FOLD')xrFold++;
  }
}
console.log('== check-raise, true denominator (hero checked THEN faced a bet) ==');
console.log(` opportunities ${xrOpp}  raise ${xr} (${pc(xr,xrOpp)})  call ${xrCall} (${pc(xrCall,xrOpp)})  fold ${xrFold} (${pc(xrFold,xrOpp)})`);

// ---- sizing ----
const bets=decs.filter(d=>d.action==='BET'&&d.potBB>0&&d.sizeBB>0);
const raises=decs.filter(d=>d.action==='RAISE'&&d.potBB>0&&d.sizeBB>0);
console.log(`\n== BET sizing (n=${bets.length}), size / pot ==`);
function hist(arr,fn,label,edges){
  const b={};let n=0;
  for(const d of arr){const r=fn(d);if(!Number.isFinite(r))continue;n++;
    let k=edges.find(e=>r<=e); k=(k===undefined?'>'+edges[edges.length-1]:'<='+k);
    b[k]=(b[k]||0)+1;}
  console.log(` ${label} n=${n}`);
  const order=[...edges.map(e=>'<='+e),'>'+edges[edges.length-1]];
  for(const k of order)if(b[k])console.log(`   ${k.padStart(7)} pot : ${String(b[k]).padStart(4)} (${pc(b[k],n)})`);
  return n;
}
const edges=[0.20,0.30,0.34,0.40,0.50,0.60,0.75,1.00,1.50,2.00];
hist(bets,d=>d.sizeBB/d.potBB,'all bets',edges);
for(const st of ['flop','turn','river'])
  hist(bets.filter(d=>d.street===st),d=>d.sizeBB/d.potBB,st,edges);

// the button the bot actually clicked -- the cleanest sizing tell
console.log('\n== preset button used on BET/RAISE (from action events) ==');
const presetBy={};
for(const d of decs){
  if(!['BET','RAISE','ALL-IN'].includes(d.action))continue;
  if(!d.preset)continue;
  const k=d.street+' | '+d.preset;
  presetBy[k]=(presetBy[k]||0)+1;
}
const rows=Object.entries(presetBy).sort((a,b)=>b[1]-a[1]);
for(const [k,v] of rows)console.log(`  ${k.padEnd(24)} ${v}`);

// preset by street summary
console.log('\n== distinct presets per street ==');
for(const st of ['preflop','flop','turn','river']){
  const sub=decs.filter(d=>['BET','RAISE','ALL-IN'].includes(d.action)&&d.street===st&&d.preset);
  const c={};for(const d of sub)c[d.preset]=(c[d.preset]||0)+1;
  const t=sub.length;
  console.log(` ${st}: n=${t} -> `+Object.entries(c).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k} ${pc(v,t)}`).join('  '));
}

// ---- is sizing correlated with hand strength? (a sizing tell) ----
console.log('\n== sizing tell: mean equity by bet-size bucket (BET only, flop+turn+river) ==');
const buckets=[[0,0.34],[0.34,0.45],[0.45,0.55],[0.55,0.70],[0.70,1.01],[1.01,99]];
for(const [lo,hi] of buckets){
  const sub=bets.filter(d=>{const r=d.sizeBB/d.potBB;return r>lo&&r<=hi;});
  if(!sub.length)continue;
  const eq=sub.reduce((a,d)=>a+(d.equity??0),0)/sub.length;
  console.log(`  ${lo}-${hi} pot : n=${String(sub.length).padStart(4)}  mean equity ${(eq*100).toFixed(1)}%`);
}
console.log('\n== sizing tell: mean equity by preset (BET only) ==');
{
 const c={};
 for(const d of bets){if(!d.preset)continue;(c[d.preset] ||= []).push(d.equity??0);}
 for(const [k,v] of Object.entries(c).sort((a,b)=>b[1].length-a[1].length))
   console.log(`  ${k.padEnd(8)} n=${String(v.length).padStart(4)}  mean equity ${(100*v.reduce((a,b)=>a+b,0)/v.length).toFixed(1)}%`);
}
// ---- raise sizing preflop in bb ----
console.log('\n== preflop RAISE size in bb (open raises: not facing a raise) ==');
{
 const opens=decs.filter(d=>d.street==='preflop'&&d.action==='RAISE'&&!d.facingPreflopRaise&&d.sizeBB>0);
 const c={};for(const d of opens)c[d.sizeBB.toFixed(1)]=(c[d.sizeBB.toFixed(1)]||0)+1;
 console.log(' n='+opens.length);
 for(const [k,v] of Object.entries(c).sort((a,b)=>parseFloat(a[0])-parseFloat(b[0])))console.log(`   ${k}bb : ${v} (${pc(v,opens.length)})`);
}
console.log('\n== preflop 3-bet size in bb ==');
{
 const tb=decs.filter(d=>d.street==='preflop'&&d.action==='RAISE'&&d.facingPreflopRaise&&d.sizeBB>0);
 const c={};for(const d of tb)c[d.sizeBB.toFixed(1)]=(c[d.sizeBB.toFixed(1)]||0)+1;
 console.log(' n='+tb.length);
 for(const [k,v] of Object.entries(c).sort((a,b)=>parseFloat(a[0])-parseFloat(b[0])))console.log(`   ${k}bb : ${v} (${pc(v,tb.length)})`);
}
// mixing
const mixed=decs.filter(d=>d.mixed===true).length;
console.log(`\n== mixing: ${mixed}/${decs.filter(d=>d.mixed!==null).length} acted decisions were mixed off the solved line ==`);
