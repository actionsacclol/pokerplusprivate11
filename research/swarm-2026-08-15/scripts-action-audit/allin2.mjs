import fs from 'node:fs';
const decs=JSON.parse(fs.readFileSync('./aa_decs.json','utf8'));
const pc=(a,b)=>b>0?(100*a/b).toFixed(1)+'%':'n/a';
const isJam=d=>d.action==='ALL-IN'||d.preset==='Max'||(d.sizeBB>0&&d.stackBB>0&&d.sizeBB>=d.stackBB-0.01);
const jams=decs.filter(d=>['BET','RAISE','ALL-IN'].includes(d.action)&&isJam(d));
console.log('all committing/jam actions (ALL-IN | preset Max | size>=stack):',jams.length);
const byAction={};for(const d of jams)byAction[d.action]=(byAction[d.action]||0)+1;
console.log(byAction);
const sub=jams.filter(d=>(d.equity??1)<0.40);
console.log('of those, equity<40%:',sub.length,pc(sub.length,jams.length));
console.log('street split:',JSON.stringify(jams.reduce((a,d)=>(a[d.street]=(a[d.street]||0)+1,a),{})));
// also count CALL all-ins (calling off stack)
const callOff=decs.filter(d=>d.action==='CALL'&&d.toCallBB>0&&d.stackBB>0&&d.toCallBB>=d.stackBB-0.01);
console.log('CALL for stack (toCall>=stack):',callOff.length,' of which equity<40%:',callOff.filter(d=>(d.equity??1)<0.4).length);
fs.writeFileSync('./aa_jams.json',JSON.stringify(sub.concat(callOff.filter(d=>(d.equity??1)<0.4))));
console.log('\n--- sub-40% jams incl Max-preset raises ---');
for(const d of sub.sort((a,b)=>a.equity-b.equity))
  console.log(`${d.who} h#${d.handN} ${d.street} ${d.seats}h ${d.position} ${(d.hero||[]).join('')} bd[${(d.board||[]).join(' ')}] eq ${(100*d.equity).toFixed(1)}% req ${(100*d.requiredEquity).toFixed(1)}% ev ${d.ev} stack ${d.stackBB} vRange "${d.villainRange}" ${d.villainRangePct} res ${d.resultBB}`);
