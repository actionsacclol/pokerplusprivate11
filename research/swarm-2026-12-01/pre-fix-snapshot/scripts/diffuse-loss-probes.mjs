// Follow-up probes for the diffuse-loss dossier (research/swarm-2026-08-15/dossier-diffuse-loss.md).
// Sections A-FF, in the order the dossier cites them. Run the main script first:
//   node scripts/diffuse-loss.mjs --json hands.json
//   node scripts/diffuse-loss-probes.mjs hands.json
// It writes one row per reconstructed hand; probes 9-11 also re-read the raw
// exports directly, because skip and action events are not carried on those rows.

import fs from 'node:fs';
const HANDS = process.argv[2] ?? 'hands.json';

// ─────────────────────────────────────────────── probe 3 ───
{
  const H=JSON.parse(fs.readFileSync(HANDS,'utf8'));
  const ns=H.filter(h=>!h.stackoff);
  const sum=a=>a.reduce((n,x)=>n+x,0);
  const f=(x,w=8,d=1)=>(Number.isFinite(x)?x.toFixed(d):'n/a').padStart(w);

  console.log('=== A. preflop-only FOLD hands: what do they cost, by position? ===');
  const pf=ns.filter(h=>h.reached==='preflop'&&h.preFolded);
  console.log('n=',pf.length,'total',sum(pf.map(h=>h.resultBB)).toFixed(1));
  const byPos={};
  for(const h of pf){ (byPos[h.position]??=[]).push(h.resultBB); }
  for(const [p,xs] of Object.entries(byPos).sort((a,b)=>sum(a[1])-sum(b[1]))){
    const zero=xs.filter(x=>x===0).length, big=xs.filter(x=>Math.abs(x)>1.5).length;
    console.log(`  ${p.padEnd(5)} n=${String(xs.length).padStart(5)} total ${f(sum(xs))} avg ${f(sum(xs)/xs.length,7,3)}  exactly0 ${String(zero).padStart(4)}  |r|>1.5bb ${big}`);
  }
  console.log('  result histogram of preflop-fold hands:');
  const hist={};
  for(const h of pf){ const k=(Math.round(h.resultBB*2)/2).toFixed(1); hist[k]=(hist[k]??0)+1; }
  console.log('   ',Object.entries(hist).sort((a,b)=>+a[0]-+b[0]).map(([k,v])=>`${k}:${v}`).join('  '));

  console.log('\n=== B. hands with heroCommittedBB == 0 ===');
  const c0=ns.filter(h=>h.committedBB===0);
  console.log('n=',c0.length,'total',sum(c0.map(h=>h.resultBB)).toFixed(1),'nonzero results:',c0.filter(h=>h.resultBB!==0).length);
  const h2={};
  for(const h of c0){ const k=(Math.round(h.resultBB*2)/2).toFixed(1); h2[k]=(h2[k]??0)+1; }
  console.log('   ',Object.entries(h2).sort((a,b)=>+a[0]-+b[0]).map(([k,v])=>`${k}:${v}`).join('  '));
  console.log('  of committed==0 with |result|>1.5:',c0.filter(h=>Math.abs(h.resultBB)>1.5).map(h=>`${h.who}/${h.sid}#${h.n}=${h.resultBB}`).slice(0,20).join(' '));

  console.log('\n=== C. near-stack-offs: committed>=10bb but frac<0.4 ===');
  const near=ns.filter(h=>h.committedBB>=10);
  const stat=a=>{const n=a.length,t=sum(a.map(h=>h.resultBB));const m=t/n;const sd=n>1?Math.sqrt(sum(a.map(h=>(h.resultBB-m)**2))/(n-1)):0;return{n,t,m,sd,ci:1.96*sd/Math.sqrt(n)}};
  const s=stat(near);
  console.log(`  n=${s.n} total ${f(s.t)}bb avg ${f(s.m,7,2)} (${(s.n/ns.length*100).toFixed(1)}% of non-stackoff hands, ${(s.t/sum(ns.map(h=>h.resultBB))*100).toFixed(0)}% of its loss)`);
  console.log('  won',near.filter(h=>h.resultBB>0).length,'avg',f(sum(near.filter(h=>h.resultBB>0).map(h=>h.resultBB))/Math.max(1,near.filter(h=>h.resultBB>0).length),6,2),
              ' lost',near.filter(h=>h.resultBB<0).length,'avg',f(sum(near.filter(h=>h.resultBB<0).map(h=>h.resultBB))/Math.max(1,near.filter(h=>h.resultBB<0).length),6,2));
  const rest=ns.filter(h=>h.committedBB<10); const sr=stat(rest);
  console.log(`  REST (committed<10bb): n=${sr.n} total ${f(sr.t)}bb ${f(sr.m*100)} bb/100 ±${(sr.ci*100).toFixed(0)}  sd ${sr.sd.toFixed(2)}`);
  for(const b of [[10,15],[15,20],[20,30],[30,999]]){
    const g=ns.filter(h=>h.committedBB>=b[0]&&h.committedBB<b[1]); if(!g.length) continue;
    const st=stat(g); console.log(`    committed ${b[0]}-${b[1]}bb: n=${st.n} total ${f(st.t)} avg ${f(st.m,7,2)} won ${g.filter(h=>h.resultBB>0).length}/${g.length}`);
  }

  console.log('\n=== D. hero-showdown (hero saw river AND showdown observed AND did not fold) ===');
  const heroSD=ns.filter(h=>h.showdown&&h.reached==='river'&&h.lastAction!=='FOLD');
  const noSDplayed=ns.filter(h=>h.reached!=='preflop'&&!(h.showdown&&h.reached==='river'&&h.lastAction!=='FOLD'));
  const a=stat(heroSD),b=stat(noSDplayed);
  console.log(`  hero showdown: n=${a.n} total ${f(a.t)} avg ${f(a.m,7,2)}  won ${heroSD.filter(h=>h.resultBB>0).length} lost ${heroSD.filter(h=>h.resultBB<0).length}`);
  console.log(`  played-no-hero-SD: n=${b.n} total ${f(b.t)} avg ${f(b.m,7,2)}  won ${noSDplayed.filter(h=>h.resultBB>0).length} lost ${noSDplayed.filter(h=>h.resultBB<0).length}`);
  console.log('  NOTE showdown observations also fire on hands hero folded:',ns.filter(h=>h.showdown&&h.reached==='preflop').length,'of',ns.filter(h=>h.showdown).length);

  console.log('\n=== E. postflop-played hands (reached >= flop), by street reached x last action ===');
  const post=ns.filter(h=>h.reached!=='preflop'&&h.reached!=='none');
  console.log('  n=',post.length,'total',sum(post.map(h=>h.resultBB)).toFixed(1));
  const m2={};
  for(const h of post){ const k=`${h.reached}/${h.lastAction}`; (m2[k]??=[]).push(h.resultBB); }
  for(const [k,xs] of Object.entries(m2).sort((x,y)=>sum(x[1])-sum(y[1]))) console.log(`  ${k.padEnd(16)} n=${String(xs.length).padStart(4)} total ${f(sum(xs))} avg ${f(sum(xs)/xs.length,7,2)}`);

  console.log('\n=== F. per-user preflop-fold cost sanity ===');
  for(const u of ['Alnsolis','Caba73','eranfuh','tnofasho']){
    const g=pf.filter(h=>h.who===u); if(!g.length) continue;
    const bad=g.filter(h=>Math.abs(h.resultBB)>1.5);
    console.log(`  ${u.padEnd(10)} pf-fold n=${String(g.length).padStart(5)} total ${f(sum(g.map(h=>h.resultBB)))} avg ${f(sum(g.map(h=>h.resultBB))/g.length,7,3)}  |r|>1.5: ${bad.length} (${(bad.length/g.length*100).toFixed(1)}%) worth ${f(sum(bad.map(h=>h.resultBB)))}`);
  }

}

// ─────────────────────────────────────────────── probe 4 ───
{
  const H=JSON.parse(fs.readFileSync(HANDS,'utf8'));
  const ns=H.filter(h=>!h.stackoff);
  const sum=a=>a.reduce((n,x)=>n+x,0);
  const f=(x,w=8,d=1)=>(Number.isFinite(x)?x.toFixed(d):'n/a').padStart(w);
  const stat=a=>{const n=a.length;if(!n)return{n:0,t:0,m:NaN,ci:NaN};const t=sum(a.map(h=>h.resultBB));const m=t/n;const sd=n>1?Math.sqrt(sum(a.map(h=>(h.resultBB-m)**2))/(n-1)):0;return{n,t,m,sd,ci:1.96*sd/Math.sqrt(n)*100}};

  console.log('=== G. the fold-everything baseline ===');
  // expected blinds posted = 1.5bb per orbit / seats, per hand
  let E=0,En=0;
  for(const h of ns){ const s=h.seats; if(Number.isFinite(s)&&s>=2){E+=1.5/s;En++;} }
  console.log(`  hands with a seat count: ${En}/${ns.length}`);
  console.log(`  expected blinds posted (SUM 1.5/seats)  = ${(-E).toFixed(1)}bb  = ${(-E/En*100).toFixed(1)} bb/100 -- the cost of folding every hand`);
  const t=sum(ns.map(h=>h.resultBB));
  console.log(`  observed non-stack-off net              = ${t.toFixed(1)}bb  = ${(t/ns.length*100).toFixed(1)} bb/100`);
  console.log(`  net recovered above the fold baseline   = ${(t+E).toFixed(1)}bb  = ${((t+E)/ns.length*100).toFixed(1)} bb/100`);
  // same for autopilot-only
  const ap=ns.filter(h=>h.sessionMode!=='assistant');
  let E2=0; for(const h of ap) if(Number.isFinite(h.seats)&&h.seats>=2) E2+=1.5/h.seats;
  const t2=sum(ap.map(h=>h.resultBB));
  console.log(`  AUTOPILOT ONLY n=${ap.length}: baseline ${(-E2).toFixed(1)}bb, observed ${t2.toFixed(1)}bb, recovered ${(t2+E2).toFixed(1)}bb (${((t2+E2)/ap.length*100).toFixed(1)} bb/100, CI95 ±${stat(ap).ci.toFixed(0)})`);

  console.log('\n=== H. chips-in / money-back decomposition (non-stack-off) ===');
  const groups={
   '1 preflop fold only':h=>h.reached==='preflop'&&h.preFolded,
   '2 preflop only, played':h=>h.reached==='preflop'&&!h.preFolded,
   '3 postflop, ended in FOLD':h=>['flop','turn','river'].includes(h.reached)&&h.lastAction==='FOLD',
   '4 postflop, not folded':h=>['flop','turn','river'].includes(h.reached)&&h.lastAction!=='FOLD',
   '5 no acted spot':h=>h.reached==='none',
  };
  let chk=0;
  for(const [k,fn] of Object.entries(groups)){
    const g=ns.filter(fn); const s=stat(g); chk+=s.t;
    const cin=sum(g.map(h=>h.committedBB)); const back=cin+s.t;
    console.log(`  ${k.padEnd(28)} n=${String(s.n).padStart(5)}  chips in ${f(cin,9)}  back ${f(back,9)}  net ${f(s.t,9)}  ${f(s.m*100,8)} bb/100 ±${Number.isFinite(s.ci)?s.ci.toFixed(0):'?'}`);
  }
  console.log(`  (sum check ${chk.toFixed(1)} vs ${sum(ns.map(h=>h.resultBB)).toFixed(1)})`);

  console.log('\n=== I. -EV FOLDS: folding when equity beat the price ===');
  for(const st of ['flop','turn','river']){
    const ds=ns.flatMap(h=>h.decisions.filter(d=>d.street===st&&d.action==='FOLD'&&Number.isFinite(d.equity)&&Number.isFinite(d.requiredEquity)&&(d.toCallBB??0)>0));
    const bad=ds.filter(d=>d.equity>d.requiredEquity+0.02);
    const evLost=sum(bad.map(d=>{const pot=d.potBB??0,c=d.toCallBB??0;return d.equity*(pot+c)-(1-d.equity)*c;}));
    console.log(`  ${st.padEnd(6)} folds-facing-a-bet ${String(ds.length).padStart(4)}  +EV folds (should have called) ${String(bad.length).padStart(3)} (${ds.length?(bad.length/ds.length*100).toFixed(1):'n/a'}%)  EV left on table ${f(evLost)}bb`);
    const q=ds.map(d=>d.equity).sort((a,b)=>a-b);
    if(q.length) console.log(`         equity when folding: median ${(q[Math.floor(q.length/2)]*100).toFixed(1)}%  p90 ${(q[Math.floor(q.length*0.9)]*100).toFixed(1)}%   median price ${(ds.map(d=>d.requiredEquity).sort((a,b)=>a-b)[Math.floor(ds.length/2)]*100).toFixed(1)}%`);
  }

  console.log('\n=== J. postflop folds: how much had hero already put in, and what was he facing ===');
  for(const st of ['flop','turn','river']){
    const g=ns.filter(h=>h.reached===st&&h.lastAction==='FOLD');
    const last=g.map(h=>h.decisions[h.decisions.length-1]);
    const toCall=last.map(d=>d.toCallBB??0), pot=last.map(d=>d.potBB??0);
    const s=stat(g);
    console.log(`  ${st.padEnd(6)} n=${String(s.n).padStart(3)} net ${f(s.t)} avg committed ${f(sum(g.map(h=>h.committedBB))/Math.max(1,g.length),6,2)}bb  median toCall ${f(toCall.sort((a,b)=>a-b)[Math.floor(toCall.length/2)],6,2)}  median pot ${f(pot.sort((a,b)=>a-b)[Math.floor(pot.length/2)],6,1)}  facing-a-bet ${last.filter(d=>(d.toCallBB??0)>0).length}/${g.length}`);
  }

  console.log('\n=== K. assistant-mode sessions: does the bot act in them? ===');
  for(const m of ['assistant','autopilot']){
    const g=ns.filter(h=>h.sessionMode===m);
    console.log(`  ${m.padEnd(10)} n=${g.length} hands with >=1 acted decision ${g.filter(h=>h.nActed>0).length} (${(g.filter(h=>h.nActed>0).length/Math.max(1,g.length)*100).toFixed(0)}%)  avg acted/hand ${(sum(g.map(h=>h.nActed))/Math.max(1,g.length)).toFixed(2)}  net ${f(sum(g.map(h=>h.resultBB)))}`);
    console.log(`     users: ${[...new Set(g.map(h=>h.who))].join(',')}  sessions ${new Set(g.map(h=>h.sid)).size}`);
  }

  console.log('\n=== L. style, within user, autopilot only ===');
  for(const u of ['Alnsolis','Caba73','eranfuh','tnofasho']){
    const g=ap.filter(h=>h.who===u);
    const byS={}; for(const h of g)(byS[h.style]??=[]).push(h);
    const parts=Object.entries(byS).map(([k,v])=>{const s=stat(v);return `${k} n=${s.n} ${s.m*100>=0?'+':''}${(s.m*100).toFixed(0)}±${s.ci.toFixed(0)} vpip ${(v.filter(h=>h.vpip).length/v.length*100).toFixed(1)}% pfr ${(v.filter(h=>h.pfr).length/v.length*100).toFixed(1)}%`;});
    console.log(`  ${u.padEnd(10)} ${parts.join(' | ')}`);
  }

  console.log('\n=== M. position labels vs table size (are the labels sane?) ===');
  const pos2seats={};
  for(const h of ns){ if(!h.position||!h.seats) continue; (pos2seats[h.position]??={})[h.seats]=((pos2seats[h.position]??{})[h.seats]??0)+1; }
  for(const [p,m] of Object.entries(pos2seats)) console.log(`  ${p.padEnd(5)} ${Object.entries(m).sort((a,b)=>+a[0]-+b[0]).map(([s,c])=>`${s}h:${c}`).join(' ')}`);

  console.log('\n=== N. VPIP/PFR and preflop aggression, autopilot only, by table size ===');
  const bySeat={}; for(const h of ap){ if(h.seats) (bySeat[h.seats]??=[]).push(h); }
  for(const [s,g] of Object.entries(bySeat).sort((a,b)=>+a[0]-+b[0])){
    const st=stat(g);
    console.log(`  ${s}-handed n=${String(g.length).padStart(4)} vpip ${(g.filter(h=>h.vpip).length/g.length*100).toFixed(1)}% pfr ${(g.filter(h=>h.pfr).length/g.length*100).toFixed(1)}% postflop% ${(g.filter(h=>h.reached!=='preflop'&&h.reached!=='none').length/g.length*100).toFixed(1)}%  ${f(st.m*100)} bb/100 ±${st.ci.toFixed(0)}`);
  }

}

// ─────────────────────────────────────────────── probe 5 ───
{
  const H=JSON.parse(fs.readFileSync(HANDS,'utf8'));
  const ns=H.filter(h=>!h.stackoff);
  const ap=ns.filter(h=>h.sessionMode!=='assistant');
  const sum=a=>a.reduce((n,x)=>n+x,0);
  const f=(x,w=8,d=1)=>(Number.isFinite(x)?x.toFixed(d):'n/a').padStart(w);

  console.log('=== O. recovery above the fold-everything baseline, by table size (autopilot) ===');
  console.log('  seats    n   blinds owed   observed   recovered  recov/100    CI95   recovery%');
  const bySeat={}; for(const h of ap){ if(h.seats>=2)(bySeat[h.seats]??=[]).push(h); }
  let tb=0,to=0;
  for(const [s,g] of Object.entries(bySeat).sort((a,b)=>+a[0]-+b[0])){
    const base=g.length*1.5/(+s); const obs=sum(g.map(h=>h.resultBB)); const rec=obs+base;
    const m=obs/g.length; const sd=Math.sqrt(sum(g.map(h=>(h.resultBB-m)**2))/(g.length-1)); const ci=1.96*sd/Math.sqrt(g.length)*100;
    tb+=base; to+=obs;
    console.log(`  ${s}h ${String(g.length).padStart(5)} ${f(-base,12)} ${f(obs,11)} ${f(rec,11)} ${f(rec/g.length*100,10)}  ±${ci.toFixed(0).padStart(5)}   ${(rec/base*100).toFixed(0)}%`);
  }
  console.log(`  TOTAL ${String(ap.length).padStart(4)} ${f(-tb,12)} ${f(to,11)} ${f(to+tb,11)} ${f((to+tb)/ap.length*100,10)}          ${((to+tb)/tb*100).toFixed(0)}%`);
  const big=ap.filter(h=>h.seats>=5), sml=ap.filter(h=>h.seats>=2&&h.seats<=4);
  for(const [lbl,g] of [['seats>=5',big],['seats 2-4',sml]]){
    const base=sum(g.map(h=>1.5/h.seats)); const obs=sum(g.map(h=>h.resultBB));
    const m=obs/g.length; const sd=Math.sqrt(sum(g.map(h=>(h.resultBB-m)**2))/(g.length-1));
    console.log(`  ${lbl}: n=${g.length} blinds ${f(-base)} observed ${f(obs)} recovered ${f(obs+base)} (${((obs+base)/base*100).toFixed(0)}% of blinds) obs ${f(m*100)} bb/100 ±${(1.96*sd/Math.sqrt(g.length)*100).toFixed(0)}`);
  }

  console.log('\n=== P. postflop rates vs 6-max benchmarks (autopilot) ===');
  const post=ap.filter(h=>['flop','turn','river'].includes(h.reached));
  console.log(`  saw-flop hands (hero acted postflop) ${post.length} = ${(post.length/ap.length*100).toFixed(1)}% of hands`);
  console.log(`  WWSF (won when saw flop) ${post.filter(h=>h.resultBB>0).length}/${post.length} = ${(post.filter(h=>h.resultBB>0).length/post.length*100).toFixed(1)}%   [6-max benchmark 45-48%]`);
  const cb=ap.filter(h=>h.cbetSpot);
  console.log(`  flop c-bet ${cb.filter(h=>h.cbet).length}/${cb.length} = ${(cb.filter(h=>h.cbet).length/Math.max(1,cb.length)*100).toFixed(1)}%   [benchmark 55-70%]`);
  for(const st of ['flop','turn','river']){
    const ds=ap.flatMap(h=>h.decisions.filter(d=>d.street===st&&(d.toCallBB??0)>0));
    const fo=ds.filter(d=>d.action==='FOLD');
    console.log(`  fold to a ${st} bet ${fo.length}/${ds.length} = ${ds.length?(fo.length/ds.length*100).toFixed(1):'n/a'}%   [benchmark ~${st==='flop'?'45-50':st==='turn'?'42-48':'45-55'}%]`);
    const agg=ap.flatMap(h=>h.decisions.filter(d=>d.street===st));
    const bets=agg.filter(d=>['BET','RAISE','ALL-IN'].includes(d.action)).length, calls=agg.filter(d=>d.action==='CALL').length;
    console.log(`     ${st} AFq (bet+raise)/(bet+raise+call+fold) = ${(bets/Math.max(1,agg.filter(d=>d.action!=='CHECK').length)*100).toFixed(1)}%  bets ${bets} calls ${calls} folds ${agg.filter(d=>d.action==='FOLD').length} checks ${agg.filter(d=>d.action==='CHECK').length}`);
  }
  console.log(`  VPIP ${(ap.filter(h=>h.vpip).length/ap.length*100).toFixed(1)}%  PFR ${(ap.filter(h=>h.pfr).length/ap.length*100).toFixed(1)}%  [6-max benchmark VPIP 22-26 / PFR 18-21]`);

  console.log('\n=== Q. position-label integrity: does the label predict who paid a blind? ===');
  const pf=ns.filter(h=>h.reached==='preflop'&&h.preFolded);
  let expBlindHands=0, expBlindBB=0;
  for(const h of pf){ if(h.seats>=2){ expBlindHands+=2/h.seats; expBlindBB+=1.5/h.seats; } }
  const paid=pf.filter(h=>h.resultBB<-0.01);
  console.log(`  preflop-fold hands ${pf.length}: expected to have posted a blind on ${expBlindHands.toFixed(0)} (${(expBlindHands/pf.length*100).toFixed(1)}%), observed ${paid.length} (${(paid.length/pf.length*100).toFixed(1)}%)`);
  console.log(`  expected blind cost ${(-expBlindBB).toFixed(1)}bb, observed ${sum(pf.map(h=>h.resultBB)).toFixed(1)}bb`);
  console.log('  cost profile per LABEL (a correct label makes BB always -1.0 and SB always -0.5):');
  const byP={}; for(const h of pf)(byP[h.position]??=[]).push(h.resultBB);
  for(const [p,xs] of Object.entries(byP)){
    const c1=xs.filter(x=>Math.abs(x+1)<0.01).length, c05=xs.filter(x=>Math.abs(x+0.5)<0.01).length, z=xs.filter(x=>x===0).length;
    console.log(`    ${p.padEnd(5)} n=${String(xs.length).padStart(4)}  cost -1.0bb: ${String(c1).padStart(4)} (${(c1/xs.length*100).toFixed(0)}%)   cost -0.5bb: ${String(c05).padStart(4)} (${(c05/xs.length*100).toFixed(0)}%)   cost 0: ${String(z).padStart(4)} (${(z/xs.length*100).toFixed(0)}%)`);
  }

  console.log('\n=== R. why is VPIP ~2% at 7-9 handed? sample the fold reasons ===');
  const raw={};
  for(const fn of fs.readdirSync('C:/Users/Krypt/Desktop/data').filter(x=>/^krypt-poker-/.test(x)&&!/CrapsCruz/.test(x))){
    const o=JSON.parse(fs.readFileSync('C:/Users/Krypt/Desktop/data/'+fn,'utf8'));
    for(const sid of Object.keys(o.sessions??{})){
      for(const e of Object.values(o.sessions[sid])){
        if(e.kind!=='decision'||e.mode==='assistant'||e.street!=='preflop') continue;
        const k=`${e.seats}`;
        (raw[k]??=[]).push(e);
      }
    }
  }
  for(const s of ['2','5','6','7','8','9']){
    const g=raw[s]??[]; if(!g.length) continue;
    const folds=g.filter(e=>e.action==='FOLD');
    const reasons={}; for(const e of folds) for(const r of (e.reasons??[]).slice(0,1)) reasons[r]=(reasons[r]??0)+1;
    const top=Object.entries(reasons).sort((a,b)=>b[1]-a[1]).slice(0,4);
    const posn={}; for(const e of g) posn[e.position]=(posn[e.position]??0)+1;
    console.log(`  ${s}-handed preflop spots ${g.length} folds ${folds.length} (${(folds.length/g.length*100).toFixed(1)}%)`);
    console.log(`     positions: ${Object.entries(posn).sort((a,b)=>b[1]-a[1]).map(([k,v])=>k+':'+v).join(' ')}`);
    console.log(`     top fold reasons: ${top.map(([k,v])=>`"${k.slice(0,70)}" x${v}`).join(' | ')}`);
    const cw=g.map(e=>e.chartWeight).filter(Number.isFinite);
    console.log(`     chartWeight mean ${cw.length?(sum(cw)/cw.length).toFixed(3):'n/a'}  facingPreflopRaise ${(g.filter(e=>e.facingPreflopRaise).length/g.length*100).toFixed(0)}%  villains median ${g.map(e=>e.villains).filter(Number.isFinite).sort((a,b)=>a-b)[Math.floor(g.length/2)]}`);
  }

}

// ─────────────────────────────────────────────── probe 6 ───
{
  const sum=a=>a.reduce((n,x)=>n+x,0);
  const f=(x,w=8,d=1)=>(Number.isFinite(x)?x.toFixed(d):'n/a').padStart(w);
  const D='C:/Users/Krypt/Desktop/data/';
  const fl=fs.readdirSync(D).filter(x=>/^krypt-poker-/.test(x)&&!/CrapsCruz/.test(x));

  console.log('=== S. is decision.seats the TABLE SIZE or the LIVE-PLAYER COUNT? ===');
  let sessRows=[];
  let withinHandDrops=0, withinHandTotal=0, streetDrops=0, streetTotal=0;
  for(const fn of fl){
    const o=JSON.parse(fs.readFileSync(D+fn,'utf8'));
    const who=/krypt-poker-(.+?)-\d{4}-/.exec(fn)[1];
    for(const sid of Object.keys(o.sessions??{})){
      const evs=Object.values(o.sessions[sid]).sort((a,b)=>(a.seq??0)-(b.seq??0));
      const st=evs.find(e=>e.kind==='session-start'); if(!st) continue;
      const pre=evs.filter(e=>e.kind==='decision'&&e.mode!=='assistant'&&e.street==='preflop'&&Number.isFinite(e.seats));
      if(pre.length<5) continue;
      const seats=pre.map(e=>e.seats);
      sessRows.push({who,sid,start:st.seats,min:Math.min(...seats),max:Math.max(...seats),n:seats.length,uniq:new Set(seats).size});
      // within a hand: does seats fall from preflop to later streets?
      let cur=null;
      for(const e of evs){
        if(e.kind==='hand'){cur=null;continue;}
        if(e.kind!=='decision'||e.mode==='assistant'||!Number.isFinite(e.seats))continue;
        if(cur!==null){streetTotal++;if(e.seats<cur)streetDrops++;}
        cur=e.seats;
      }
    }
  }
  console.log(`  sessions inspected ${sessRows.length}`);
  console.log(`  sessions where preflop seats VARIES hand-to-hand: ${sessRows.filter(r=>r.uniq>1).length} (distinct values median ${sessRows.map(r=>r.uniq).sort((a,b)=>a-b)[Math.floor(sessRows.length/2)]})`);
  console.log(`  sessions where max(preflop seats) > session-start seats: ${sessRows.filter(r=>r.max>r.start).length}`);
  console.log(`  consecutive decisions inside a hand where seats DROPPED: ${streetDrops}/${streetTotal} (${(streetDrops/streetTotal*100).toFixed(1)}%)`);
  console.log('  sample sessions (start | min-max observed | distinct):');
  for(const r of sessRows.slice(0,12)) console.log(`    ${r.who.padEnd(10)} ${r.sid}  start=${String(r.start).padStart(2)}  obs ${r.min}-${r.max}  distinct ${r.uniq}  n=${r.n}`);

  console.log('\n=== T. position label vs seats: is position derived from the live count? ===');
  // If position is derived from live players, then at seats=k only the k labels of a k-handed table appear.
  const posSeat={};
  for(const fn of fl){
    const o=JSON.parse(fs.readFileSync(D+fn,'utf8'));
    for(const sid of Object.keys(o.sessions??{})) for(const e of Object.values(o.sessions[sid])){
      if(e.kind!=='decision'||e.mode==='assistant'||e.street!=='preflop')continue;
      (posSeat[e.seats]??={})[e.position]=((posSeat[e.seats]??{})[e.position]??0)+1;
    }
  }
  for(const s of Object.keys(posSeat).sort((a,b)=>+a-+b)) console.log(`  seats=${String(s).padStart(2)}: ${Object.entries(posSeat[s]).sort((a,b)=>b[1]-a[1]).map(([k,v])=>k+':'+v).join(' ')}`);

  console.log('\n=== U. baseline recomputed on session-start seats (table size) ===');
  const H=JSON.parse(fs.readFileSync(HANDS,'utf8'));
  const ns=H.filter(h=>!h.stackoff), ap=ns.filter(h=>h.sessionMode!=='assistant');
  for(const [lbl,g] of [['all non-stack-off',ns],['autopilot only',ap]]){
    const base=sum(g.filter(h=>h.seatsStart>=2).map(h=>1.5/h.seatsStart));
    const obs=sum(g.map(h=>h.resultBB));
    console.log(`  ${lbl}: n=${g.length} table-size baseline ${f(-base)}bb (${f(-base/g.length*100)} bb/100) observed ${f(obs)}bb  recovered ${f(obs+base)}bb (${((obs+base)/base*100).toFixed(0)}% of blinds)`);
  }
  console.log('  --- purely empirical blind measurement (hands where hero committed 0 voluntary chips) ---');
  const c0=ns.filter(h=>h.committedBB===0);
  const bb=c0.filter(h=>Math.abs(h.resultBB+1)<0.01).length, sb=c0.filter(h=>Math.abs(h.resultBB+0.5)<0.01).length, z=c0.filter(h=>h.resultBB===0).length;
  console.log(`  committed==0 hands ${c0.length}: booked -1.0bb ${bb} (${(bb/c0.length*100).toFixed(1)}%)  -0.5bb ${sb} (${(sb/c0.length*100).toFixed(1)}%)  0 ${z} (${(z/c0.length*100).toFixed(1)}%)`);
  const blindFreq=(bb+sb)/c0.length;
  console.log(`  => hero posts a blind on ${(blindFreq*100).toFixed(1)}% of hands he folds cold  => effective table size ~${(2/blindFreq).toFixed(1)} seats`);
  console.log(`  => fold-everything baseline ~${(-1.5/(2/blindFreq)*100).toFixed(1)} bb/100 ; observed non-stack-off ${(sum(ns.map(h=>h.resultBB))/ns.length*100).toFixed(1)} bb/100`);
  console.log(`  session-start seat distribution (hands): ${Object.entries(ns.reduce((m,h)=>{m[h.seatsStart]=(m[h.seatsStart]??0)+1;return m},{})).sort((a,b)=>+a[0]-+b[0]).map(([k,v])=>k+'h:'+v).join(' ')}`);

  console.log('\n=== V. the 24 non-stack-off hands losing >=15bb ===');
  const big=ns.filter(h=>h.resultBB<=-15).sort((a,b)=>a.resultBB-b.resultBB);
  console.log(`  n=${big.length} total ${f(sum(big.map(h=>h.resultBB)))}bb; committed frac range ${Math.min(...big.map(h=>h.frac)).toFixed(2)}-${Math.max(...big.map(h=>h.frac)).toFixed(2)}`);
  for(const h of big) console.log(`    ${h.who.padEnd(9)} ${h.sid} #${String(h.n).padStart(3)} ${f(h.resultBB,7)}bb committed ${f(h.committedBB,6,1)} (${(h.frac*100).toFixed(0)}% of ${h.startStack.toFixed(0)}bb stack) ${h.reached.padEnd(7)} last=${String(h.lastAction).padEnd(5)} potmax ${f(h.potMax,6,1)}`);
  const bigWin=ns.filter(h=>h.resultBB>=15);
  console.log(`  mirror: non-stack-off hands WINNING >=15bb: n=${bigWin.length} total ${f(sum(bigWin.map(h=>h.resultBB)))}bb`);
  console.log(`  net of the >=15bb tail (both sides): ${f(sum(big.map(h=>h.resultBB))+sum(bigWin.map(h=>h.resultBB)))}bb over ${big.length+bigWin.length} hands`);
  const core=ns.filter(h=>Math.abs(h.resultBB)<15);
  const m=sum(core.map(h=>h.resultBB))/core.length, sd=Math.sqrt(sum(core.map(h=>(h.resultBB-m)**2))/(core.length-1));
  console.log(`  the remaining ${core.length} hands (|result|<15bb): ${f(sum(core.map(h=>h.resultBB)))}bb = ${f(m*100)} bb/100 ±${(1.96*sd/Math.sqrt(core.length)*100).toFixed(0)}`);

}

// ─────────────────────────────────────────────── probe 7 ───
{
  const H=JSON.parse(fs.readFileSync(HANDS,'utf8'));
  const ns=H.filter(h=>!h.stackoff);
  const core=ns.filter(h=>Math.abs(h.resultBB)<15);
  const sum=a=>a.reduce((n,x)=>n+x,0);
  const f=(x,w=8,d=1)=>(Number.isFinite(x)?x.toFixed(d):'n/a').padStart(w);
  const stat=a=>{const n=a.length;if(!n)return{n:0,t:0,m:NaN,ci:NaN};const t=sum(a.map(h=>h.resultBB));const m=t/n;const sd=n>1?Math.sqrt(sum(a.map(h=>(h.resultBB-m)**2))/(n-1)):0;return{n,t,m,ci:1.96*sd/Math.sqrt(n)*100,sd}};

  console.log('=== W. the CORE (|result|<15bb, n='+core.length+', '+f(sum(core.map(h=>h.resultBB)))+'bb) decomposed ===');
  const groups={
   'A preflop fold, cold (no chips)':h=>h.reached==='preflop'&&h.preFolded&&h.committedBB===0,
   'B preflop fold after chips in':h=>h.reached==='preflop'&&h.preFolded&&h.committedBB>0,
   'C preflop, played, no flop':h=>h.reached==='preflop'&&!h.preFolded,
   'D flop reached, gave up (FOLD)':h=>h.reached==='flop'&&h.lastAction==='FOLD',
   'E turn reached, gave up (FOLD)':h=>h.reached==='turn'&&h.lastAction==='FOLD',
   'F river reached, gave up (FOLD)':h=>h.reached==='river'&&h.lastAction==='FOLD',
   'G postflop, did not fold':h=>['flop','turn','river'].includes(h.reached)&&h.lastAction!=='FOLD',
   'H no acted spot':h=>h.reached==='none',
  };
  let tot=0;
  for(const [k,fn] of Object.entries(groups)){
    const g=core.filter(fn), s=stat(g); tot+=s.t;
    console.log(`  ${k.padEnd(34)} n=${String(s.n).padStart(5)} net ${f(s.t,9)}  ${f(s.m*100,9)} bb/100 ±${Number.isFinite(s.ci)?s.ci.toFixed(0).padStart(4):'   ?'}  voluntary chips in ${f(sum(g.map(h=>h.committedBB)),8)}  ${Math.abs(s.m*100)>s.ci?'SIGNAL':'noise'}`);
  }
  console.log(`  (check ${tot.toFixed(1)})`);
  console.log('  same on the FULL non-stack-off set for comparison:');
  for(const [k,fn] of Object.entries(groups)){ const s=stat(ns.filter(fn)); console.log(`    ${k.padEnd(34)} n=${String(s.n).padStart(5)} net ${f(s.t,9)}`); }

  console.log('\n=== X. preflop raise then give up (the raise-fold line) ===');
  const pfr=ns.filter(h=>h.heroPfAggr);
  const s0=stat(pfr);
  console.log(`  hero raised preflop: n=${s0.n} net ${f(s0.t)} ${f(s0.m*100)} bb/100 ±${s0.ci.toFixed(0)}`);
  for(const [k,fn] of [['won preflop (no flop)',h=>h.reached==='preflop'],['flop, folded',h=>h.reached==='flop'&&h.lastAction==='FOLD'],['turn, folded',h=>h.reached==='turn'&&h.lastAction==='FOLD'],['river, folded',h=>h.reached==='river'&&h.lastAction==='FOLD'],['postflop, no fold',h=>h.reached!=='preflop'&&h.lastAction!=='FOLD']]){
    const s=stat(pfr.filter(fn)); console.log(`    ${k.padEnd(22)} n=${String(s.n).padStart(4)} net ${f(s.t,9)} avg ${f(s.n?s.t/s.n:NaN,7,2)}`);
  }
  const clld=ns.filter(h=>h.vpip&&!h.heroPfAggr);
  const s1=stat(clld);
  console.log(`  hero called/limped preflop (never raised): n=${s1.n} net ${f(s1.t)} ${f(s1.m*100)} bb/100 ±${s1.ci.toFixed(0)}  ${Math.abs(s1.m*100)>s1.ci?'SIGNAL':'noise'}`);
  for(const [k,fn] of [['no flop',h=>h.reached==='preflop'],['flop folded',h=>h.reached==='flop'&&h.lastAction==='FOLD'],['turn folded',h=>h.reached==='turn'&&h.lastAction==='FOLD'],['river folded',h=>h.reached==='river'&&h.lastAction==='FOLD'],['postflop no fold',h=>h.reached!=='preflop'&&h.lastAction!=='FOLD']]){
    const s=stat(clld.filter(fn)); console.log(`    ${k.padEnd(22)} n=${String(s.n).padStart(4)} net ${f(s.t,9)} avg ${f(s.n?s.t/s.n:NaN,7,2)}`);
  }

  console.log('\n=== Y. facing a 3-bet ===');
  const t3=ns.filter(h=>h.facingThreeBet), s3=stat(t3);
  console.log(`  hands facing a 3-bet: n=${s3.n} net ${f(s3.t)} ${f(s3.m*100)} bb/100 ±${s3.ci.toFixed(0)}`);
  const d3=ns.flatMap(h=>h.decisions.filter(d=>d.street==='preflop')).length;
  const raw3={fold:0,call:0,raise:0};
  for(const h of ns) for(const d of h.decisions) if(d.street==='preflop'&&h.facingThreeBet){ if(d.action==='FOLD')raw3.fold++; else if(d.action==='CALL')raw3.call++; else if(d.action==='RAISE'||d.action==='ALL-IN')raw3.raise++; }
  console.log(`  preflop actions in 3-bet hands: fold ${raw3.fold} call ${raw3.call} raise ${raw3.raise}  [fold-to-3bet benchmark 50-60%]`);

  console.log('\n=== Z. per-user core rate + fleet core rate with CI ===');
  for(const u of ['Alnsolis','Caba73','eranfuh','tnofasho']){
    const g=core.filter(h=>h.who===u&&h.sessionMode!=='assistant'); const s=stat(g);
    console.log(`  ${u.padEnd(10)} n=${String(s.n).padStart(5)} ${f(s.m*100)} bb/100 ±${s.ci.toFixed(0)} ${Math.abs(s.m*100)>s.ci?'SIGNAL':'noise'}`);
  }
  const capCore=core.filter(h=>h.sessionMode!=='assistant'); const sc=stat(capCore);
  console.log(`  AUTOPILOT CORE n=${sc.n} net ${f(sc.t)} ${f(sc.m*100)} bb/100 ±${sc.ci.toFixed(0)}  sd ${sc.sd.toFixed(2)}`);
  const ass=core.filter(h=>h.sessionMode==='assistant'); const sa=stat(ass);
  console.log(`  ASSISTANT CORE n=${sa.n} net ${f(sa.t)} ${f(sa.m*100)} bb/100 ±${sa.ci.toFixed(0)}`);

  console.log('\n=== AA. how often does the pot even get contested? ===');
  console.log(`  hands where hero put in >0 voluntary chips: ${ns.filter(h=>h.committedBB>0).length}/${ns.length} (${(ns.filter(h=>h.committedBB>0).length/ns.length*100).toFixed(1)}%)`);
  console.log(`  hands reaching a flop for hero: ${ns.filter(h=>['flop','turn','river'].includes(h.reached)).length} (${(ns.filter(h=>['flop','turn','river'].includes(h.reached)).length/ns.length*100).toFixed(1)}%)`);
  console.log(`  of those, hero folded at some point: ${ns.filter(h=>['flop','turn','river'].includes(h.reached)&&h.lastAction==='FOLD').length} (${(ns.filter(h=>['flop','turn','river'].includes(h.reached)&&h.lastAction==='FOLD').length/Math.max(1,ns.filter(h=>['flop','turn','river'].includes(h.reached)).length)*100).toFixed(1)}%)`);
  console.log(`  total voluntary chips wagered ${f(sum(ns.map(h=>h.committedBB)))}bb over ${ns.length} hands; net ${f(sum(ns.map(h=>h.resultBB)))}bb => ${(sum(ns.map(h=>h.resultBB))/sum(ns.map(h=>h.committedBB))*100).toFixed(1)}% of every voluntary chip is lost`);

}

// ─────────────────────────────────────────────── probe 8 ───
{
  const H=JSON.parse(fs.readFileSync(HANDS,'utf8'));
  const ns=H.filter(h=>!h.stackoff);
  const sum=a=>a.reduce((n,x)=>n+x,0);
  const f=(x,w=8,d=1)=>(Number.isFinite(x)?x.toFixed(d):'n/a').padStart(w);
  console.log('=== BB. open-then-fold-preflop ===');
  const raised=ns.filter(h=>h.decisions.some(d=>d.street==='preflop'&&(d.action==='RAISE'||d.action==='ALL-IN')));
  const rf=raised.filter(h=>{const p=h.decisions.filter(d=>d.street==='preflop');return p[p.length-1].action==='FOLD';});
  console.log(`  hands hero raised preflop: ${raised.length} (${(raised.length/ns.length*100).toFixed(1)}% of hands)`);
  console.log(`  of those, hero then FOLDED preflop: ${rf.length} (${(rf.length/raised.length*100).toFixed(1)}%)  net ${f(sum(rf.map(h=>h.resultBB)))}bb  chips burned ${f(sum(rf.map(h=>h.committedBB)))}bb  avg ${f(sum(rf.map(h=>h.resultBB))/rf.length,6,2)}bb`);
  const cf=ns.filter(h=>{const p=h.decisions.filter(d=>d.street==='preflop');if(!p.length)return false;return p[p.length-1].action==='FOLD'&&h.committedBB>0&&!p.some(d=>d.action==='RAISE'||d.action==='ALL-IN');});
  console.log(`  called-then-folded preflop (no raise): ${cf.length} net ${f(sum(cf.map(h=>h.resultBB)))}bb`);
  console.log('=== CC. fold to 3-bet, properly ===');
  let faced=0,folded=0,called=0,fourbet=0;
  for(const h of ns){ const p=h.decisions.filter(d=>d.street==='preflop'); const i=p.findIndex(d=>d.action==='RAISE'||d.action==='ALL-IN'); if(i<0||i>=p.length-1) continue; faced++; const nx=p[i+1]; if(nx.action==='FOLD')folded++; else if(nx.action==='CALL')called++; else fourbet++; }
  console.log(`  hero opened/raised and then faced further action: ${faced}  fold ${folded} (${(folded/Math.max(1,faced)*100).toFixed(1)}%) call ${called} 4bet ${fourbet}   [fold-to-3bet benchmark 50-60%]`);
  console.log('=== DD. showdown-observation bias check ===');
  const sd=ns.filter(h=>h.showdown);
  console.log(`  hands with a showdown observation: ${sd.length}; of those hero folded preflop: ${sd.filter(h=>h.reached==='preflop'&&h.preFolded).length} (${(sd.filter(h=>h.reached==='preflop'&&h.preFolded).length/sd.length*100).toFixed(1)}%)`);
  console.log(`  hero reached river AND showdown observed AND did not fold: ${ns.filter(h=>h.showdown&&h.reached==='river'&&h.lastAction!=='FOLD').length}`);
  console.log(`  hero reached river and did not fold (regardless of observation): ${ns.filter(h=>h.reached==='river'&&h.lastAction!=='FOLD').length}`);
  console.log('=== EE. postflop passivity summary (all non-stack-off) ===');
  for(const st of ['flop','turn','river']){
    const ds=ns.flatMap(h=>h.decisions.filter(d=>d.street===st));
    const c=a=>ds.filter(d=>d.action===a).length;
    console.log(`  ${st.padEnd(6)} n=${String(ds.length).padStart(4)} CHECK ${String(c('CHECK')).padStart(4)} BET ${String(c('BET')).padStart(4)} RAISE ${String(c('RAISE')).padStart(3)} CALL ${String(c('CALL')).padStart(4)} FOLD ${String(c('FOLD')).padStart(4)}  | when free to act: bet ${(c('BET')/(c('BET')+c('CHECK'))*100).toFixed(1)}%`);
  }
  console.log('=== FF. sanity: totals reconciled against fleet-report ===');
  console.log(`  all binned hands ${H.length} net ${f(sum(H.map(h=>h.resultBB)))}  stack-offs ${H.filter(h=>h.stackoff).length} net ${f(sum(H.filter(h=>h.stackoff).map(h=>h.resultBB)))}`);

}

// ─────────────────────────────────────────────── probe 9 ───
{
  const D='C:/Users/Krypt/Desktop/data/';
  const why={},bySt={};
  for(const fn of fs.readdirSync(D).filter(x=>/^krypt-poker-/.test(x)&&!/CrapsCruz/.test(x))){
    const o=JSON.parse(fs.readFileSync(D+fn,'utf8'));
    for(const sid of Object.keys(o.sessions??{})) for(const e of Object.values(o.sessions[sid])){
      if(e.kind!=='skip')continue;
      why[e.why]=(why[e.why]??0)+1;
      const k=`${e.street}|${e.solved}->${e.played}`; bySt[k]=(bySt[k]??0)+1;
    }
  }
  console.log('skip events by why:',JSON.stringify(why,null,1));
  console.log('skip street|solved->played:',Object.entries(bySt).sort((a,b)=>b[1]-a[1]).slice(0,15).map(([k,v])=>k+' x'+v).join('\n  '));

}

// ─────────────────────────────────────────────── probe 10 ───
{
  const D='C:/Users/Krypt/Desktop/data/';
  let tot=0,diff=0,mixed=0; const pairs={};
  for(const fn of fs.readdirSync(D).filter(x=>/^krypt-poker-/.test(x)&&!/CrapsCruz/.test(x))){
    const o=JSON.parse(fs.readFileSync(D+fn,'utf8'));
    for(const sid of Object.keys(o.sessions??{})) for(const e of Object.values(o.sessions[sid])){
      if(e.kind!=='action')continue; tot++;
      if(e.mixed)mixed++;
      const s=e.solved?.action,p=e.played?.action;
      if(s&&p&&s!==p){diff++;pairs[`${s}->${p}`]=(pairs[`${s}->${p}`]??0)+1;}
    }
  }
  console.log(`action events ${tot}; solved!==played ${diff} (${(diff/tot*100).toFixed(1)}%); flagged mixed ${mixed} (${(mixed/tot*100).toFixed(1)}%)`);
  console.log('  ',Object.entries(pairs).sort((a,b)=>b[1]-a[1]).map(([k,v])=>k+' x'+v).join('  '));

}

// ─────────────────────────────────────────────── probe 11 ───
{
  const D='C:/Users/Krypt/Desktop/data/';
  const sum=a=>a.reduce((n,x)=>n+x,0);
  const rows=[];
  for(const fn of fs.readdirSync(D).filter(x=>/^krypt-poker-/.test(x)&&!/CrapsCruz/.test(x))){
    const o=JSON.parse(fs.readFileSync(D+fn,'utf8'));
    const who=/krypt-poker-(.+?)-\d{4}-/.exec(fn)[1];
    for(const sid of Object.keys(o.sessions??{})){
      const evs=Object.values(o.sessions[sid]).sort((a,b)=>(a.seq??0)-(b.seq??0));
      let lastDec=null;
      for(const e of evs){
        if(e.kind==='decision'&&e.mode!=='assistant') lastDec=e;
        if(e.kind==='skip'&&e.why==='inside the edge floor'&&e.solved==='CALL'&&e.played==='FOLD'){
          const d=lastDec&&lastDec.street===e.street?lastDec:null;
          const pot=d?.potBB??null, call=d?.toCallBB??null, eq=e.equity??d?.equity;
          const ev=(pot!=null&&call!=null&&Number.isFinite(eq))?eq*(pot+call)-(1-eq)*call:null;
          rows.push({who,sid,street:e.street,conf:e.confidence,floor:e.floor,eq,req:e.requiredEquity,pot,call,ev});
        }
      }
    }
  }
  console.log(`edge-floor CALL->FOLD conversions: ${rows.length}`);
  const byS={}; for(const r of rows)(byS[r.street]??=[]).push(r);
  for(const [s,g] of Object.entries(byS)){
    const priced=g.filter(r=>r.ev!=null);
    console.log(`  ${s.padEnd(8)} n=${String(g.length).padStart(3)}  priced ${priced.length}  forgone EV ${sum(priced.map(r=>r.ev)).toFixed(1)}bb  median toCall ${priced.length?priced.map(r=>r.call).sort((a,b)=>a-b)[Math.floor(priced.length/2)].toFixed(1):'-'}  median equity ${(g.map(r=>r.eq).filter(Number.isFinite).sort((a,b)=>a-b)[Math.floor(g.length/2)]*100).toFixed(1)}%  median required ${(g.map(r=>r.req).filter(Number.isFinite).sort((a,b)=>a-b)[Math.floor(g.length/2)]*100).toFixed(1)}%`);
  }
  const priced=rows.filter(r=>r.ev!=null);
  console.log(`  TOTAL priced ${priced.length}/${rows.length}  forgone EV ${sum(priced.map(r=>r.ev)).toFixed(1)}bb  (+EV ones: ${priced.filter(r=>r.ev>0).length}, worth ${sum(priced.filter(r=>r.ev>0).map(r=>r.ev)).toFixed(1)}bb)`);
  console.log('  worst 8:');
  for(const r of priced.sort((a,b)=>b.ev-a.ev).slice(0,8)) console.log(`    ${r.who.padEnd(9)} ${r.sid} ${r.street.padEnd(6)} eq ${(r.eq*100).toFixed(1)}% req ${(r.req*100).toFixed(1)}% pot ${r.pot} call ${r.call} conf ${r.conf} floor ${r.floor} -> forgone ${r.ev.toFixed(2)}bb`);

}

