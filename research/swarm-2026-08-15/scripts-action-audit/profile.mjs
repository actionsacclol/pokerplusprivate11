import fs from 'node:fs';
const S='C:/Users/Krypt/AppData/Local/Temp/claude/C--Users-Krypt-Desktop-pokerai/dd1be13d-479d-4661-bc99-15b58f7378ae/scratchpad/';
const decs=JSON.parse(fs.readFileSync(S+'aa_decs.json','utf8'));
const hands=JSON.parse(fs.readFileSync(S+'aa_hands.json','utf8'));
const D=i=>decs[i];
const pc=(a,b)=>b>0?(100*a/b).toFixed(1)+'%':'n/a';
const AGG=new Set(['BET','RAISE','ALL-IN']);

// ---- seat-count distribution over HANDS (not decisions) ----
const seatBuckets={};
for(const h of hands){const s=h.seats??'?';seatBuckets[s]=(seatBuckets[s]||0)+1;}
console.log('== hands by seat count ==');
let tot=0;for(const k of Object.keys(seatBuckets))tot+=seatBuckets[k];
for(const k of Object.keys(seatBuckets).sort())console.log(` ${k} seats: ${seatBuckets[k]} (${pc(seatBuckets[k],tot)})`);
const hu=(seatBuckets[2]||0), threeh=(seatBuckets[3]||0);
console.log(` 2-3 handed: ${pc(hu+threeh,tot)}   >=6 handed: ${pc(Object.keys(seatBuckets).filter(k=>+k>=6).reduce((a,k)=>a+seatBuckets[k],0),tot)}`);

function profile(filterFn,label){
  const hs=hands.filter(filterFn);
  let vpip=0,pfr=0,pfSpots=0, tb=0,tbOpp=0, f3=0,f3Opp=0, limp=0;
  let cb={flop:[0,0],turn:[0,0],river:[0,0]};
  let xr=0,xrOpp=0;
  const af={preflop:[0,0],flop:[0,0],turn:[0,0],river:[0,0]}; // [aggr, calls]
  let sawFlop=0, sawRiver=0, reachedSD=0, wonSD=0;
  for(const h of hs){
    const ds=h.decIdx.map(D);
    const pf=ds.filter(d=>d.street==='preflop');
    if(pf.length){
      pfSpots++;
      if(pf.some(d=>d.action==='CALL'||d.action==='RAISE'||d.action==='ALL-IN'))vpip++;
      if(pf.some(d=>d.action==='RAISE'||d.action==='ALL-IN'))pfr++;
      // limp = called with toCall<=1 and not facing a raise
      if(pf.some(d=>d.action==='CALL'&&!d.facingPreflopRaise))limp++;
      for(const d of pf){
        if(d.facingPreflopRaise&&!d.facingThreeBet){tbOpp++;if(d.action==='RAISE'||d.action==='ALL-IN')tb++;}
        if(d.facingThreeBet){f3Opp++;if(d.action==='FOLD')f3++;}
      }
    }
    for(const st of ['flop','turn','river']){
      const sd=ds.filter(d=>d.street===st);
      if(!sd.length)continue;
      if(st==='flop')sawFlop++;
      if(st==='river')sawRiver++;
      // c-bet: hero was the aggressor and action is unopened on this street
      const first=sd[0];
      if(first.heroWasAggressor&&first.toCallBB===0){
        cb[st][1]++; if(first.action==='BET'||first.action==='ALL-IN')cb[st][0]++;
      }
      // check-raise: a CHECK earlier on the street then a RAISE later
      const ci=sd.findIndex(d=>d.action==='CHECK');
      if(ci>=0){ xrOpp++; if(sd.slice(ci+1).some(d=>d.action==='RAISE'||d.action==='ALL-IN'))xr++; }
    }
    for(const d of ds){
      const a=af[d.street]; if(!a)continue;
      if(AGG.has(d.action))a[0]++; else if(d.action==='CALL')a[1]++;
    }
    // showdown proxy: hero never folded and reached the river with action
    const folded=ds.some(d=>d.action==='FOLD');
    const riv=ds.filter(d=>d.street==='river');
    if(riv.length&&!folded){reachedSD++; if((h.resultBB??0)>0)wonSD++;}
  }
  console.log(`\n== ${label}  (hands=${hs.length}) ==`);
  console.log(` VPIP            ${pc(vpip,pfSpots)}   (${vpip}/${pfSpots})`);
  console.log(` PFR             ${pc(pfr,pfSpots)}   (${pfr}/${pfSpots})`);
  console.log(` VPIP-PFR gap    ${(100*vpip/pfSpots-100*pfr/pfSpots).toFixed(1)} pts`);
  console.log(` limp            ${pc(limp,pfSpots)}`);
  console.log(` 3-bet           ${pc(tb,tbOpp)}   (${tb}/${tbOpp})`);
  console.log(` fold-to-3bet    ${pc(f3,f3Opp)}   (${f3}/${f3Opp})`);
  for(const st of ['flop','turn','river'])
    console.log(` c-bet ${st.padEnd(6)}    ${pc(cb[st][0],cb[st][1])}   (${cb[st][0]}/${cb[st][1]})`);
  console.log(` check-raise     ${pc(xr,xrOpp)}   (${xr}/${xrOpp})`);
  for(const st of ['preflop','flop','turn','river'])
    console.log(` AF ${st.padEnd(8)}     ${af[st][1]>0?(af[st][0]/af[st][1]).toFixed(2):'inf'}   (${af[st][0]} aggr / ${af[st][1]} calls)`);
  console.log(` saw flop        ${pc(sawFlop,pfSpots)}`);
  console.log(` reached river unfolded (WTSD proxy) ${pc(reachedSD,pfSpots)}   W$SD-proxy ${pc(wonSD,reachedSD)}`);
  return {hands:hs.length,vpip:100*vpip/pfSpots,pfr:100*pfr/pfSpots};
}

profile(()=>true,'ALL clean hands');
profile(h=>h.seats===2,'HEADS-UP (2 seats)');
profile(h=>h.seats===3,'3-handed');
profile(h=>h.seats>=4&&h.seats<=6,'4-6 handed');
profile(h=>h.seats>=7,'7-9 handed');
console.log('\n---- per user ----');
for(const u of ['Alnsolis','Caba73','eranfuh','tnofasho'])profile(h=>h.who===u,u);
