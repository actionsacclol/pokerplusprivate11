// How much rake does this bot actually pay, in bb/100?
//
// Stake.us takes 7% of the pot, capped. The pot is raked once and paid out of
// the winner's stack, so hero's rake cost = 7% * (pot) on the pots hero wins,
// capped. `resultBB` on the hand event is already NET of rake (it is a stack
// delta), so this figure is what the bot is ALREADY paying, not an extra cost.
// It is computed to size the hurdle, not to add it to the loss.
//
// Pot size per hand: the largest potBB seen on any decision in that hand, plus
// the last toCallBB (money that went in after hero's last look is invisible, so
// this UNDERSTATES the final pot -> the rake estimate is a lower bound).
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'C:/Users/Krypt/Desktop/data';
const CLEAN = ['Alnsolis', 'Caba73', 'eranfuh', 'tnofasho'];
const RAKE_PCT = 0.07;
// cap in bb. Stake.us publishes caps by table size; at the micro SC levels the
// cap works out at roughly 2.5bb (heads-up) to 4.5bb (5+ handed).
const CAPS = { hu: 2.5, three: 3.5, full: 4.5 };

const hands = [];
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.json')).filter((x) => CLEAN.some((u) => x.includes(`-${u}-`)))) {
  const user = path.basename(f).replace(/^krypt-poker-/, '').replace(/-\d{4}-\d{2}.*$/, '');
  const o = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  for (const [sid, evmap] of Object.entries(o.sessions || {})) {
    const evs = Object.values(evmap).sort((a, b) => (a.seq || 0) - (b.seq || 0));
    let maxPot = 0, lastCall = 0, seats = 0, live = false, nDec = 0;
    for (const e of evs) {
      if (e.kind === 'decision') {
        nDec++;
        if (e.mode !== 'assistant') live = true;
        const p = (e.potBB || 0);
        if (p > maxPot) { maxPot = p; lastCall = e.toCallBB || 0; }
        if (e.seats) seats = e.seats;
      } else if (e.kind === 'hand') {
        hands.push({ user, sid, n: e.n, resultBB: e.resultBB, committed: e.heroCommittedBB, potBB: maxPot, lastCall, seats, live, nDec });
        maxPot = 0; lastCall = 0; live = false; nDec = 0;
      }
    }
  }
}

// data rule 3: a rebuy booked as a win
const good = hands.filter((h) => !(h.resultBB >= 20 && (h.heroCommittedBB ?? h.committed ?? 0) <= 1));
console.log(`hands: ${hands.length}, after rebuy-as-win filter: ${good.length}`);
const net = good.reduce((s, h) => s + h.resultBB, 0);
console.log(`net: ${net.toFixed(1)}bb = ${((100 * net) / good.length).toFixed(1)} bb/100`);

const won = good.filter((h) => h.resultBB > 0.01);
const lost = good.filter((h) => h.resultBB < -0.01);
const flat = good.length - won.length - lost.length;
console.log(`\nhands won ${won.length} (${((100 * won.length) / good.length).toFixed(1)}%), lost ${lost.length} (${((100 * lost.length) / good.length).toFixed(1)}%), flat ${flat} (${((100 * flat) / good.length).toFixed(1)}%)`);

function capFor(seats) { return seats >= 5 ? CAPS.full : seats >= 3 ? CAPS.three : CAPS.hu; }

let rakeTotal = 0, rakedPots = 0, capped = 0;
const potsWon = [];
for (const h of won) {
  // final pot: what hero could see, plus the call that closed the action
  const pot = Math.max(h.potBB, h.resultBB + h.potBB * 0);
  const finalPot = h.potBB + h.lastCall;
  if (finalPot < 2.2) continue; // no-flop / blinds-only pots are typically not raked ("no flop no drop")
  rakedPots++;
  potsWon.push(finalPot);
  const r = Math.min(RAKE_PCT * finalPot, capFor(h.seats));
  if (RAKE_PCT * finalPot > capFor(h.seats)) capped++;
  rakeTotal += r;
}
potsWon.sort((a, b) => a - b);
const q = (p) => potsWon[Math.floor(p * potsWon.length)];
console.log(`\nraked pots hero won (final pot >= 2.2bb): ${rakedPots}  (${((100 * rakedPots) / good.length).toFixed(1)} per 100 hands)`);
console.log(`pot sizes hero won: mean ${(potsWon.reduce((a, b) => a + b, 0) / potsWon.length).toFixed(1)}bb  p25=${q(0.25).toFixed(1)} med=${q(0.5).toFixed(1)} p75=${q(0.75).toFixed(1)} p90=${q(0.9).toFixed(1)}`);
console.log(`cap binds on ${capped}/${rakedPots} = ${((100 * capped) / rakedPots).toFixed(1)}% of raked pots`);
console.log(`\n>>> estimated rake hero pays: ${rakeTotal.toFixed(1)}bb over ${good.length} hands = ${((100 * rakeTotal) / good.length).toFixed(2)} bb/100`);
console.log(`    (lower bound: pot is measured at hero's last look, so late streets are missing)`);

// sensitivity: what if the true final pots are 20% / 50% larger than measured
for (const mult of [1.2, 1.5, 2.0]) {
  let r = 0;
  for (const h of won) {
    const fp = (h.potBB + h.lastCall) * mult;
    if (fp < 2.2) continue;
    r += Math.min(RAKE_PCT * fp, capFor(h.seats));
  }
  console.log(`    if true pots are ${mult}x measured: ${((100 * r) / good.length).toFixed(2)} bb/100`);
}
