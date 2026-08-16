import fs from 'node:fs';
const CLEAN=['Alnsolis','Caba73','eranfuh','tnofasho'];
const dir='C:/Users/Krypt/Desktop/data/';
const pc=(a,b)=>b>0?(100*a/b).toFixed(1)+'%':'n/a';
let handsWithPre=0, wtsd=0, wsd=0, sawFlop=0, wwsf=0, foldedSomewhere=0;
for(const f of fs.readdirSync(dir).filter(f=>/^krypt-poker-/.test(f))){
  const who=/krypt-poker-(.+?)-\d{4}-/.exec(f)[1];
  if(!CLEAN.includes(who))continue;
  const o=JSON.parse(fs.readFileSync(dir+f,'utf8'));
  for(const sid of Object.keys(o.sessions??{})){
    const evs=Object.values(o.sessions[sid]).sort((a,b)=>(a.seq??0)-(b.seq??0));
    let acted=[],sd=false;
    for(const e of evs){
      if(e.kind==='decision'&&e.mode!=='assistant')acted.push(e);
      else if(e.kind==='observation'&&e.what==='showdown')sd=true;
      else if(e.kind==='hand'){
        const pre=acted.filter(d=>d.street==='preflop');
        if(pre.length){
          handsWithPre++;
          const folded=acted.some(d=>d.action==='FOLD');
          const flop=acted.some(d=>d.street!=='preflop');
          if(flop)sawFlop++;
          if(flop&&(e.resultBB??0)>0)wwsf++;
          if(!folded&&sd){wtsd++; if((e.resultBB??0)>0)wsd++;}
          if(folded)foldedSomewhere++;
        }
        acted=[];sd=false;
      }
    }
  }
}
console.log('hands with a preflop acted decision:',handsWithPre);
console.log('saw flop (any postflop acted decision):',sawFlop,pc(sawFlop,handsWithPre));
console.log('WTSD (never folded AND a showdown was observed):',wtsd,pc(wtsd,handsWithPre));
console.log('  as a share of hands that saw a flop:',pc(wtsd,sawFlop));
console.log('W$SD (won at those showdowns):',wsd,pc(wsd,wtsd));
console.log('WWSF (won when saw flop):',wwsf,pc(wwsf,sawFlop));
