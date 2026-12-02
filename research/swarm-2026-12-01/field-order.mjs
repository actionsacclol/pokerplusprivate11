// Read-only. For each acted decision: was a frame showing the same turn written BEFORE the decision (same pass), or only after the click?
import fs from 'node:fs';
import path from 'node:path';
for (const dir of process.argv.slice(2)) for (const f of fs.readdirSync(dir)) {
  const sp = path.join(dir, f, 'session.jsonl'), fp = path.join(dir, f, 'frames.jsonl');
  if (!fs.existsSync(fp) || fs.statSync(fp).size === 0) continue;
  const ev = fs.readFileSync(sp, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const fr = fs.readFileSync(fp, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const bySeq = new Map(fr.map((x) => [x.seq, x]));
  let n = 0, prevOurs = 0, prevOther = 0, noPrev = 0, firstOfHand = 0, firstPrevOurs = 0;
  const seenHand = new Set();
  for (const e of ev) {
    if (e.kind !== 'decision' || e.mode === 'assistant') continue;
    n++;
    const p = bySeq.get(e.seq - 1);
    const isFirst = !seenHand.has(e.handId); seenHand.add(e.handId);
    if (isFirst) firstOfHand++;
    if (!p) noPrev++; else if (p.st === 'ours') { prevOurs++; if (isFirst) firstPrevOurs++; } else prevOther++;
  }
  console.log(`${f} v=${ev[0].appVersion}: decisions ${n}; frame just before the decision shows st=ours: ${prevOurs} (${((prevOurs / n) * 100).toFixed(1)}%), shows another state: ${prevOther}, no frame at seq-1: ${noPrev}; first decision of a hand: ${firstOfHand}, of which preceded by an 'ours' frame: ${firstPrevOurs}`);
}
