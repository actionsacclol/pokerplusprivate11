// How much of the fleet's play happened on ANONYMISED tables, and did the
// opponent-read machinery run there?
//
// On an anonymous table the site labels seats "Player 1".."Player N" and the
// label is reassigned every time somebody sits down. The client's opponent book
// is keyed by that label, so a "Player 5" entry is a running average over every
// human who has ever occupied seat 5 — useful as a pool-average estimator,
// worthless as a per-villain read.
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'C:/Users/Krypt/Desktop/data';
const CLEAN = ['Alnsolis', 'Caba73', 'eranfuh', 'tnofasho'];
const ANON = /^Player \d+$/;

let anonHands = 0, namedHands = 0, unknownHands = 0;
let anonHandsWithReads = 0, namedHandsWithReads = 0;
const rows = [];

for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.json')).filter((x) => CLEAN.some((u) => x.includes(`-${u}-`)))) {
  const user = path.basename(f).replace(/^krypt-poker-/, '').replace(/-\d{4}-\d{2}.*$/, '');
  const o = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  for (const [sid, evmap] of Object.entries(o.sessions || {})) {
    const evs = Object.values(evmap).sort((a, b) => (a.seq || 0) - (b.seq || 0));
    let reads = false, table = null, blinds = null;
    let anonSeen = 0, namedSeen = 0, hands = 0;
    for (const e of evs) {
      if (e.kind === 'session-start') { reads = !!e.useOpponentReads; table = e.table; blinds = e.blinds; }
      if (e.kind === 'hand') hands++;
      if (e.kind === 'decision' && Array.isArray(e.opponents)) {
        for (const op of e.opponents) { if (ANON.test(op.name)) anonSeen++; else namedSeen++; }
      }
    }
    if (!hands) continue;
    const kind = anonSeen === 0 && namedSeen === 0 ? 'unknown' : anonSeen > namedSeen ? 'anon' : 'named';
    if (kind === 'anon') { anonHands += hands; if (reads) anonHandsWithReads += hands; }
    else if (kind === 'named') { namedHands += hands; if (reads) namedHandsWithReads += hands; }
    else unknownHands += hands;
    rows.push({ user, sid, table, blinds, hands, kind, reads, anonSeen, namedSeen });
  }
}

const tot = anonHands + namedHands + unknownHands;
console.log(`hands on ANONYMISED tables : ${anonHands} (${((100 * anonHands) / tot).toFixed(1)}%)`);
console.log(`hands on NAMED tables      : ${namedHands} (${((100 * namedHands) / tot).toFixed(1)}%)`);
console.log(`hands with no opponent data: ${unknownHands} (${((100 * unknownHands) / tot).toFixed(1)}%)`);
console.log(`\nopponent reads ON while on an anonymised table: ${anonHandsWithReads} hands (${((100 * anonHandsWithReads) / (anonHands || 1)).toFixed(1)}% of anon hands)`);
console.log(`opponent reads ON while on a named table      : ${namedHandsWithReads} hands`);

console.log('\nsessions, largest first:');
for (const r of rows.sort((a, b) => b.hands - a.hands).slice(0, 20))
  console.log(`  ${r.user.padEnd(10)} ${r.sid}  table ${String(r.table).padEnd(8)} ${String(r.blinds).padEnd(9)} ${String(r.hands).padStart(4)}h  ${r.kind.padEnd(7)} reads=${r.reads}  (anon obs ${r.anonSeen} / named ${r.namedSeen})`);
