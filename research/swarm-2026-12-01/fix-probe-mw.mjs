import { decide, parseCards } from '../../tests/.build/poker.mjs';
const c = (s) => parseCards(s);
const TUNING = { openShift: 0, valueGate: 0.61, betMargin: 0.03, villainTightness: 1 };
const base = { potBB: 29, toCallBB: 0, heroStackBB: 100, effectiveStackBB: 100, position: 'BTN', seats: 6, villainPosition: 'BB', villainWasAggressor: false, villainCalledPreflop: false, villainAggression: 0, facingPreflopRaise: false, facingThreeBet: false, heroWasAggressor: true, villainBarrels: 0, committedBB: 0, style: 'balanced', tuning: TUNING, readConfidence: 1, simIterations: 8000, seed: 42 };
const boards = ['Qd 9d 8s 4s 2c', 'Qd 9d 8s 4s', 'Kd 9c 5s 4h 2c', 'Ah Tc 7d 3s 3c', 'Jd 8d 5s 2s Kc'];
const hands = ['Qc Ac', 'Qc Kc', 'Qc Jc', 'Qh Th', 'Kh Qh', 'Kc Jc', 'Ac Kc', 'As Js', 'Ts Tc', 'Jc Th', 'Kh Th', 'Ad 9s'];
for (const b of boards) for (const h of hands) {
  const hero = c(h), board = c(b);
  const key = (x) => JSON.stringify(x);
  if (board.some((x) => hero.some((y) => key(x) === key(y)))) continue;
  for (const v of [1, 2, 3]) {
    let d; try { d = decide({ ...base, hero, board, villains: v }); } catch (e) { continue; }
    console.log(b.padEnd(15), h, 'v' + v, d.action.padEnd(6), (d.sizeBB||0).toFixed(1).padStart(5), 'eq', (d.equity*100).toFixed(0), '|', d.reasons[0]?.slice(0, 110), '| alt', (d.alternatives||[]).map(a => `${a.action}@${a.ev?.toFixed?.(2)}`).join(' '));
  }
}
