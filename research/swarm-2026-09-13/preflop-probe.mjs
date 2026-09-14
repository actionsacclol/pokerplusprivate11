import { loadAll, hands, bb100, f1, pad, padE } from '../../scripts/fleet-round/lib.mjs';
const DEF = '{"openShift":0,"valueGate":0.61,"betMargin":0.03,"villainTightness":1}';
const H = [];
for (const [dir, ver] of [['C:/Users/Krypt/Desktop/datapok', '1.6.0'], ['C:/Users/Krypt/Desktop/1.7data', '1.7.0']]) {
  const { sessions } = loadAll(dir);
  for (const s of sessions.values()) {
    if (s.start?.appVersion !== ver || JSON.stringify(s.start.tuning) !== DEF) continue;
    for (const h of hands(s)) H.push({ ...h, ver, r: h.hand.resultBB ?? 0 });
  }
}
const line = (k, xs, w = 50) => { const b = bb100(xs); console.log(padE(k, w) + pad(b.n, 6) + pad(f1(xs.reduce((a, c) => a + c, 0)), 9) + pad(f1(b.rate), 8) + ' +-' + f1(b.ci).padStart(7)); };
const hdr = (t, w = 50) => { console.log('\n' + t); console.log(padE('cut', w) + pad('hands', 6) + pad('netBB', 9) + pad('bb/100', 8) + pad('ci95', 9)); };
const POS = ['UTG','UTG1','UTG2','MP','HJ','LJ','CO','BTN','SB','BB'];
hdr('A. COLD CALL OF A RAISE, BY POSITION');
const cc = new Map();
for (const h of H) {
  const d = (h.decisions ?? []).find((x) => x.street === 'preflop' && x.facingPreflopRaise && x.action === 'CALL');
  if (!d) continue;
  const k = d.position ?? '?';
  const a = cc.get(k) ?? []; a.push(h.r); cc.set(k, a);
}
for (const [k, xs] of [...cc].sort((a,b)=>POS.indexOf(a[0])-POS.indexOf(b[0]))) line(`cold-call from ${k}`, xs);
line('   TOTAL non-blind cold calls', [...cc].filter(([k])=>k!=='BB'&&k!=='SB').flatMap(([,xs])=>xs));
line('   TOTAL blind defends (call)', [...cc].filter(([k])=>k==='BB'||k==='SB').flatMap(([,xs])=>xs));

hdr('B. BB DEFEND ROUTE');
const bbf = H.filter((h)=> (h.decisions??[]).some((x)=>x.street==='preflop'&&x.position==='BB'&&x.facingPreflopRaise));
const route=(h)=>{const d=(h.decisions??[]).find((x)=>x.street==='preflop'&&x.position==='BB'&&x.facingPreflopRaise);return ['RAISE','ALL-IN'].includes(d.action)?'3-bet':d.action;};
const br=new Map(); for(const h of bbf){const k=route(h);const a=br.get(k)??[];a.push(h.r);br.set(k,a);}
for(const [k,xs] of [...br].sort()) line(`BB facing raise: ${k}`, xs);

hdr('C. OPEN BY POSITION (hero raises first in)');
const op=new Map();
for(const h of H){const d=(h.decisions??[]).find((x)=>x.street==='preflop'&&!x.facingPreflopRaise&&['RAISE','ALL-IN'].includes(x.action));if(!d)continue;const a=op.get(d.position??'?')??[];a.push(h.r);op.set(d.position??'?',a);}
for(const [k,xs] of [...op].sort((a,b)=>POS.indexOf(a[0])-POS.indexOf(b[0]))) line(`open from ${k}`, xs);

hdr('D. HERO BY LIVE TABLE SIZE AT FIRST DECISION');
const ts=new Map();
for(const h of H){const d=(h.decisions??[])[0];if(!d||!Number.isFinite(d.villains))continue;const k=Math.min(8,d.villains+1);const a=ts.get(k)??[];a.push(h.r);ts.set(k,a);}
for(const [k,xs] of [...ts].sort((a,b)=>a[0]-b[0])) line(`${k} players dealt in`, xs);

hdr('E. BY STAKE');
const st=new Map();
for(const h of H){const k=h.hand?.stake??'?';const a=st.get(k)??[];a.push(h.r);st.set(k,a);}
for(const [k,xs] of [...st].sort((a,b)=>b[1].length-a[1].length)) if(xs.length>100) line(`stake ${k}`, xs);
