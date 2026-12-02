import * as after from '../../tests/.build/poker.mjs';
import * as before from './strat-build/poker-before.mjs';
const TUNING = { openShift: 0, valueGate: 0.61, betMargin: 0.03, villainTightness: 1 };
const base = { potBB: 29, toCallBB: 0, heroStackBB: 100, effectiveStackBB: 100, position: 'BTN', seats: 6, villainPosition: 'BB', villainWasAggressor: false, villainCalledPreflop: false, villainAggression: 0, facingPreflopRaise: false, facingThreeBet: false, heroWasAggressor: true, villainBarrels: 0, committedBB: 0, style: 'balanced', tuning: TUNING, readConfidence: 1, simIterations: 15000 };
const spots = [['Qc Ac', 'Qd 9d 8s'], ['Qc Ac', 'Qd 9d 8s 4s'], ['Qc Ac', 'Qd 9d 8s 4s 2c'], ['8c 8d', '2h 7c 2d'], ['Jc Th', 'Qd 9d 8s'], ['As Js', 'Qd 9d 8s 4s'], ['Kh Qh', 'Kd 9c 5s'], ['7h 6h', 'Ah Kd 5h']];
for (const v of [1, 2, 3, 4]) {
  for (const [name, eng] of [['before', before], ['after', after]]) {
    const times = [];
    for (let rep = 0; rep < 3; rep++) for (const [h, b] of spots) {
      const t0 = performance.now();
      eng.decide({ ...base, hero: eng.parseCards(h), board: eng.parseCards(b), villains: v, seed: 100 + rep });
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    console.log(`villains ${v} ${name.padEnd(6)} median ${times[times.length >> 1].toFixed(0)}ms  p90 ${times[Math.floor(times.length * 0.9)].toFixed(0)}ms  max ${times[times.length - 1].toFixed(0)}ms`);
  }
}
