// Ground truth from raw frames (iyainaja44's folder sessions): what did the seat bet reader see?
import fs from 'node:fs';
import path from 'node:path';
const DIR = process.env.ROUND_DIR ?? 'C:/Users/Krypt/Desktop/1.7data';
const dirs = fs.readdirSync(DIR).filter((f) => fs.existsSync(path.join(DIR, f, 'frames.jsonl')));
const agg = { frames: 0, pre: 0, heroBB: 0, heroBBbet: {}, heroBBsrc: {}, srcAll: {}, potEqSum: 0, potGtSum: 0, potLtSum: 0, bcFrames: 0, bcTexts: {}, sbBet: {}, bbBet: {}, raisePresent: 0, raiserSrc: {}, priceWhenRaise: {}, heroCallSpots: 0, heroCallSpotsPot: {} };
for (const d of dirs) {
  const lines = fs.readFileSync(path.join(DIR, d, 'frames.jsonl'), 'utf8').trim().split('\n');
  for (const l of lines) {
    let f; try { f = JSON.parse(l); } catch { continue; }
    agg.frames++;
    if (!Array.isArray(f.s) || (f.b && f.b.length)) continue; // preflop only (empty board)
    if (f.st === 'no-hand' || f.st === 'unknown') continue;
    agg.pre++;
    const seats = f.s.map((s) => ({ name: s[0], stack: s[1], bet: s[2], src: s[3], flags: s[5] || '', pos: s[6] }));
    const hero = seats.find((s) => s.flags.includes('h'));
    const dealt = seats.filter((s) => s.flags.includes('d') && !s.flags.includes('e'));
    for (const s of dealt) agg.srcAll[String(s.src)] = (agg.srcAll[String(s.src)] || 0) + 1;
    const sum = seats.reduce((a, s) => a + (s.bet || 0), 0);
    if (Math.abs(f.p - sum) < 0.01) agg.potEqSum++; else if (f.p > sum) agg.potGtSum++; else agg.potLtSum++;
    if (f.bc) { agg.bcFrames++; for (const c of f.bc) { const k = `${c.classes}|${c.text}`.slice(0, 60); agg.bcTexts[k] = (agg.bcTexts[k] || 0) + 1; } }
    for (const s of dealt) {
      if (s.pos === 'SB') agg.sbBet[String(s.bet)] = (agg.sbBet[String(s.bet)] || 0) + 1;
      if (s.pos === 'BB') agg.bbBet[String(s.bet)] = (agg.bbBet[String(s.bet)] || 0) + 1;
    }
    if (hero && hero.pos === 'BB') {
      agg.heroBB++;
      agg.heroBBbet[String(hero.bet)] = (agg.heroBBbet[String(hero.bet)] || 0) + 1;
      agg.heroBBsrc[String(hero.src)] = (agg.heroBBsrc[String(hero.src)] || 0) + 1;
    }
    const maxBet = Math.max(...seats.map((s) => s.bet || 0));
    if (maxBet > 1.01) {
      agg.raisePresent++;
      const raiser = seats.find((s) => s.bet === maxBet);
      agg.raiserSrc[String(raiser?.src)] = (agg.raiserSrc[String(raiser?.src)] || 0) + 1;
    }
    if (f.st === 'ours' && hero && hero.pos === 'BB' && f.c > 0) {
      agg.heroCallSpots++;
      const k = `p${f.p}/c${f.c}/heroBet${hero.bet}/max${maxBet}`;
      agg.heroCallSpotsPot[k] = (agg.heroCallSpotsPot[k] || 0) + 1;
    }
  }
}
const top = (o, n = 10) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k}=${v}`).join('  ');
console.log(`sessions=${dirs.length} frames=${agg.frames} preflop-live frames=${agg.pre}`);
console.log(`betSource over dealt seats: ${top(agg.srcAll)}`);
console.log(`pot vs sum(seat bets): equal=${agg.potEqSum} pot>sum=${agg.potGtSum} pot<sum=${agg.potLtSum}`);
console.log(`SB seat bet values: ${top(agg.sbBet, 6)}`);
console.log(`BB seat bet values: ${top(agg.bbBet, 6)}`);
console.log(`hero in BB: frames=${agg.heroBB} bet=${top(agg.heroBBbet, 6)} src=${top(agg.heroBBsrc)}`);
console.log(`frames with a raise present (maxBet>1bb): ${agg.raisePresent}; raiser betSource: ${top(agg.raiserSrc)}`);
console.log(`hero BB on the clock facing a price: ${agg.heroCallSpots}; top (pot/toCall/heroBet/maxBet): ${top(agg.heroCallSpotsPot, 12)}`);
console.log(`frames with unclaimed bet candidates: ${agg.bcFrames}; top: ${top(agg.bcTexts, 8)}`);
