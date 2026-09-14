// Risk of ruin and hands-to-verdict for the fleet's measured per-hand sd.
const sd = 11; // bb/hand (measured 10.96; pooled cohort prints its own)
const f = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '∞');
console.log('Brownian-motion RoR: B = -sd^2 ln(RoR) / (2 mu)   (mu, sd per hand; bb)');
console.log('hands for CI95 to exclude 0: n = (1.96 sd / mu)^2 ;  80%-power two-sided test: n = ((1.96+0.84) sd / mu)^2');
console.log('wr bb/100 | RoR5% bankroll bb (buy-ins@100) | RoR20% bb (BI) | n CI-excludes-0 | n 80% power | hands to make 1 buy-in');
for (const wr of [-5, 0, 5, 10, 20]) {
  const mu = wr / 100;
  const b5 = mu > 0 ? -(sd ** 2) * Math.log(0.05) / (2 * mu) : Infinity;
  const b20 = mu > 0 ? -(sd ** 2) * Math.log(0.20) / (2 * mu) : Infinity;
  const n0 = mu !== 0 ? (1.96 * sd / mu) ** 2 : Infinity;
  const n80 = mu !== 0 ? (2.8 * sd / mu) ** 2 : Infinity;
  console.log(`${String(wr).padStart(4)}       | ${f(b5).padStart(6)} (${f(b5 / 100, 1)}) | ${f(b20).padStart(6)} (${f(b20 / 100, 1)}) | ${f(n0).padStart(8)} | ${f(n80).padStart(8)} | ${mu > 0 ? f(100 / mu) : '∞'}`);
}
console.log('\nBankroll in $ at 100bb buy-ins, RoR 5% / 20%, per stake (bb in $):');
const stakes = [['0.01/0.02', 0.02], ['0.02/0.05', 0.05], ['0.05/0.1', 0.1], ['0.1/0.2', 0.2], ['0.25/0.5', 0.5], ['0.5/1', 1]];
for (const wr of [5, 10, 20]) {
  const mu = wr / 100;
  const b5 = -(sd ** 2) * Math.log(0.05) / (2 * mu), b20 = -(sd ** 2) * Math.log(0.20) / (2 * mu);
  console.log(`  wr +${wr}: ` + stakes.map(([s, bb]) => `${s} $${f(b5 * bb, 0)}/$${f(b20 * bb, 0)}`).join(' | '));
}
console.log('\n$/hour at 60 hands/hour/table (single table) by stake and winrate:');
for (const wr of [5, 10, 20]) console.log(`  +${wr} bb/100: ` + stakes.map(([s, bb]) => `${s} $${(wr / 100 * 60 * bb).toFixed(2)}`).join(' | '));
console.log('\nRake share of pot at 7% uncapped vs a 5% capped room: the rake burden in bb/100 is (rake/pot) x (pots won per 100) x mean pot');
