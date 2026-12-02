import fs from 'node:fs';
const dir = process.argv[2];
const ev = fs.readFileSync(dir + '/session.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const hero = ev[0].hero;
const hs = ev.filter((e) => e.kind === 'hand-start'), he = ev.filter((e) => e.kind === 'hand-end'), hands = ev.filter((e) => e.kind === 'hand');
console.log('hand-history: per hand hero delta, posts, acts by hero; then autopilot ledger');
let sumHH = 0;
for (const h of hs) {
  const end = he.find((e) => e.hand === h.hand);
  const acts = ev.filter((e) => e.kind === 'act' && e.hand === h.hand && e.name === hero).map((a) => `${a.street[0]}:${a.action}${a.toBB ? '@' + a.toBB : ''}`).join(' ');
  const d = end?.results?.find((r) => r.name === hero);
  sumHH += d?.deltaBB ?? 0;
  const hp = h.seats.find((s) => s.hero);
  console.log(`H${String(h.hand).padStart(2)} seq ${h.seq}-${end?.seq} heroPos=${(hp?.position ?? '?').padEnd(4)} start=${hp?.stackBB} delta=${String(d?.deltaBB).padStart(6)} funded=${d?.fundedBB ?? '-'} pot=${end?.potBB} matched=${end?.matchedPotBB} rake=${end?.rakeBB} closedBy=${end?.closedBy} | ${acts}`);
}
console.log('sum hero delta (history):', sumHH.toFixed(2));
let s = 0;
for (const h of hands) { s += h.resultBB; console.log(`hand n=${h.n} seq ${h.seq} result=${h.resultBB} net=${h.netBB?.toFixed(2)} stack=${h.stackBB} committed=${h.heroCommittedBB}`); }
console.log('sum resultBB:', s.toFixed(2));
for (const e of ev) if (e.kind === 'action' && e.preset) console.log(`action seq ${e.seq} ${e.street} ${e.played.action} preset=${e.preset} exactBB=${e.played.exactBB} solved=${e.solved.sizeBB} pot=${e.potBB}`);
for (const e of ev) if (e.kind === 'act' && e.name === hero && ['BET', 'RAISE', 'ALL-IN'].includes(e.action)) console.log(`  observed act seq ${e.seq} H${e.hand} ${e.street} ${e.action} amount=${e.amountBB} toBB=${e.toBB} pot=${e.potBB} via=${e.via}`);
