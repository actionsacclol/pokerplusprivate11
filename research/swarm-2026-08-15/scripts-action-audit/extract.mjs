// Extract acted decisions (mode !== 'assistant') from the clean fleet subset
// into a compact normalized JSONL, with hand grouping and paired action events.
import fs from 'node:fs';
const CLEAN=['Alnsolis','Caba73','eranfuh','tnofasho'];
const dir='C:/Users/Krypt/Desktop/data/';
const OUT='C:/Users/Krypt/AppData/Local/Temp/claude/C--Users-Krypt-Desktop-pokerai/dd1be13d-479d-4661-bc99-15b58f7378ae/scratchpad/';
const hands=[];   // one record per reconstructed hand
const decs=[];    // one record per acted decision
for(const f of fs.readdirSync(dir).filter(f=>/^krypt-poker-/.test(f))){
  const who=/krypt-poker-(.+?)-\d{4}-/.exec(f)[1];
  if(!CLEAN.includes(who))continue;
  const o=JSON.parse(fs.readFileSync(dir+f,'utf8'));
  for(const sid of Object.keys(o.sessions??{})){
    const evs=Object.values(o.sessions[sid]).sort((a,b)=>(a.seq??0)-(b.seq??0));
    const st=evs.find(e=>e.kind==='session-start')||{};
    let cur=[];           // acted decisions in the current hand
    let pendingAction=null;
    const flush=(he)=>{
      if(cur.length===0){cur=[];return;}
      const rec={who,sid,style:st.style,n:he?.n??null,
        resultBB:he?.resultBB??null,committedBB:he?.heroCommittedBB??null,
        seats:cur[0].seats,pos:cur[0].position,decIdx:[]};
      for(const d of cur){rec.decIdx.push(decs.length);decs.push({...d,who,sid,style:st.style,handN:he?.n??null,resultBB:he?.resultBB??null,handCommittedBB:he?.heroCommittedBB??null});}
      hands.push(rec);cur=[];
    };
    for(const e of evs){
      if(e.kind==='decision'){
        if(e.mode==='assistant')continue;   // preview, nobody played it
        cur.push({street:e.street,hero:e.hero,board:e.board,position:e.position,
          seats:e.seats,villains:e.villains,potBB:e.potBB,toCallBB:e.toCallBB,
          stackBB:e.stackBB,effectiveBB:e.effectiveBB,spr:e.spr,
          villainWasAggressor:e.villainWasAggressor,villainCalledPreflop:e.villainCalledPreflop,
          facingPreflopRaise:e.facingPreflopRaise,committedBB:e.committedBB,
          action:e.action,sizeBB:e.sizeBB,equity:e.equity,requiredEquity:e.requiredEquity,
          ev:e.ev,confidence:e.confidence,handLabel:e.handLabel,
          villainRange:e.villainRange,villainRangePct:e.villainRangePct,chartWeight:e.chartWeight,
          heroWasAggressor:e.heroWasAggressor,facingThreeBet:e.facingThreeBet,
          villainPosition:e.villainPosition,reasons:e.reasons,seq:e.seq,at:e.at,
          played:null,preset:null,clicked:null,mixed:null});
      } else if(e.kind==='action'){
        // pair with the most recent acted decision on the same street
        for(let i=cur.length-1;i>=0;i--){
          if(cur[i].street===e.street&&cur[i].played===null){
            cur[i].played=e.played;cur[i].preset=e.preset;cur[i].clicked=e.clicked;
            cur[i].mixed=e.mixed;cur[i].solvedEv=e.solved;break;
          }
        }
      } else if(e.kind==='hand'){ flush(e); }
    }
    flush(null);
  }
}
fs.writeFileSync(OUT+'aa_decs.json',JSON.stringify(decs));
fs.writeFileSync(OUT+'aa_hands.json',JSON.stringify(hands));
console.log('acted decisions',decs.length,'reconstructed hands',hands.length);
const withHandEv=hands.filter(h=>h.n!==null).length;
console.log('hands paired to a hand event',withHandEv);
const paired=decs.filter(d=>d.played).length;
console.log('decisions paired to an action event',paired);
