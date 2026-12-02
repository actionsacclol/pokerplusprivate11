import { decide, parseCards } from '../../tests/.build/poker.mjs';
const TUNING = { openShift: 0, valueGate: 0.61, betMargin: 0.03, villainTightness: 1 };
const base = { potBB: 29, toCallBB: 0, heroStackBB: 100, effectiveStackBB: 100, position: 'BTN', seats: 6, villainPosition: 'BB', villainWasAggressor: false, villainCalledPreflop: false, villainAggression: 0, facingPreflopRaise: false, facingThreeBet: false, heroWasAggressor: true, villainBarrels: 0, committedBB: 0, style: 'balanced', tuning: TUNING, readConfidence: 1, simIterations: 8000, seed: 42 };
const R = '23456789TJQKA', S = 'cdhs';
let s = 12345; const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
let found = 0;
for (let t = 0; t < 4000 && found < 8; t++) {
  const deck = []; for (const r of R) for (const u of S) deck.push(r + u);
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const n = rnd() < 0.5 ? 5 : 4;
  const hero = deck.slice(0, 2).join(' '), board = deck.slice(2, 2 + n).join(' ');
  let d; try { d = decide({ ...base, hero: parseCards(hero), board: parseCards(board), villains: 2 }); } catch { continue; }
  if (d.action !== 'CHECK' || d.equity < 0.61) continue;
  const bet = (d.alternatives || []).filter((a) => a.action === 'BET').sort((a, b) => b.ev - a.ev)[0];
  if (!bet) continue;
  const gap = d.ev - bet.ev;
  if (gap > 0.05 * 29 || gap < -0.03*29) continue;
  // Same spot heads-up should BET for value (so the tolerance or plain EV applies there)
  const hu = decide({ ...base, hero: parseCards(hero), board: parseCards(board), villains: 1, seats: 2, villainCalledPreflop: true });
  found++;
  console.log(hero, '|', board, '| eq', (d.equity * 100).toFixed(1), 'check', d.ev.toFixed(2), 'bet', bet.ev.toFixed(2), '| HU:', hu.action, '|', d.reasons[0]);
}
console.log('found', found);
