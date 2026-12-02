// Where does the NON-stack-off money go?
//
// The clean fleet subset (Alnsolis, Caba73, eranfuh, tnofasho — CrapsCruz713 is
// excluded, its stack reader is broken) loses 51.7 bb/100 over 2,762 hands, and
// only half of that is in the 57 stack-offs. This script localises the other
// half: it rebuilds every hand from its event bundle and cuts the non-stack-off
// hands by street reached, position, aggressor, pot size, showdown, table size,
// style, session mode, and blind seat.
//
// The four data rules from the corrected read are enforced here:
//   1. CrapsCruz713 is never loaded.
//   2. decision events with mode === 'assistant' are previews of spots nobody
//      played and are ignored when reconstructing what hero did.
//   3. resultBB >= 20 with heroCommittedBB <= 1 is a rebuy booked as a win.
//   4. rebuy events are deposits and are never added to a net.
//
// Per-hand cuts use R-1 sessions only (hand events carrying heroCommittedBB).
// Pre-R-1 hands miss late pot awards on the per-hand line, so they are counted
// and reported but never binned.
//
//   node scripts/diffuse-loss.mjs [--dir C:/Users/Krypt/Desktop/data] [--json out.json]

import fs from 'node:fs';
import path from 'node:path';

const STACKOFF_FRAC = 0.4;
const STACKOFF_MIN_BB = 10;
const PHANTOM_WIN_BB = 20;
const STREETS = ['preflop', 'flop', 'turn', 'river'];

const argv = process.argv.slice(2);
const DIR = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1] : 'C:/Users/Krypt/Desktop/data';
const JSON_OUT = argv.includes('--json') ? argv[argv.indexOf('--json') + 1] : null;

const files = fs
  .readdirSync(DIR)
  .filter((f) => /^krypt-poker-.*\.json$/.test(f) && !/CrapsCruz713/.test(f))
  .map((f) => path.join(DIR, f));

/** Every reconstructed hand, one row each. */
const hands = [];
const skipped = { phantom: 0, phantomBB: 0, preR1: 0, preR1Sessions: 0 };

for (const file of files) {
  const o = JSON.parse(fs.readFileSync(file, 'utf8'));
  const who = /krypt-poker-(.+?)-\d{4}-/.exec(path.basename(file))?.[1] ?? path.basename(file);

  for (const sid of Object.keys(o.sessions ?? {})) {
    const evs = Object.values(o.sessions[sid]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    const handEvents = evs.filter((e) => e.kind === 'hand');
    if (!handEvents.length) continue;
    const start = evs.find((e) => e.kind === 'session-start');
    const isR1 = handEvents.some((e) => Number.isFinite(e.heroCommittedBB));
    if (!isR1) {
      skipped.preR1 += handEvents.length;
      skipped.preR1Sessions++;
      continue;
    }

    // Walk the session, accumulating a bundle per hand.
    let acted = []; // decisions the loop actually played (mode !== 'assistant')
    let showdown = false;
    let showdownCards = 0;
    let skips = 0;
    let seatsSeen = null;

    for (const e of evs) {
      if (e.kind === 'decision' && e.mode !== 'assistant') {
        acted.push(e);
        if (Number.isFinite(e.seats)) seatsSeen = e.seats;
      } else if (e.kind === 'observation' && e.what === 'showdown') {
        showdown = true;
        showdownCards++;
      } else if (e.kind === 'skip') {
        skips++;
      } else if (e.kind === 'hand') {
        const result = e.resultBB ?? 0;
        const committed = e.heroCommittedBB;
        const phantom = Number.isFinite(committed) && result >= PHANTOM_WIN_BB && (committed ?? 0) <= 1;
        if (phantom) {
          skipped.phantom++;
          skipped.phantomBB += result;
        } else {
          const startStack = (e.stackBB ?? 0) - result;
          const frac = startStack > 1 && Number.isFinite(committed) ? committed / startStack : 0;
          const stackoff = frac >= STACKOFF_FRAC && (committed ?? 0) >= STACKOFF_MIN_BB;

          const pre = acted.filter((d) => d.street === 'preflop');
          const flop = acted.filter((d) => d.street === 'flop');
          const turn = acted.filter((d) => d.street === 'turn');
          const river = acted.filter((d) => d.street === 'river');
          let reached = 'none';
          for (const s of STREETS) if (acted.some((d) => d.street === s)) reached = s;

          const potMax = acted.reduce((m, d) => Math.max(m, d.potBB ?? 0), 0);
          const lastAct = acted.length ? acted[acted.length - 1] : null;
          const preFolded = pre.length > 0 && pre[pre.length - 1].action === 'FOLD';
          const vpip = pre.some((d) => d.action && d.action !== 'FOLD' && d.action !== 'CHECK');
          const pfr = pre.some((d) => d.action === 'RAISE' || d.action === 'ALL-IN');

          // preflop aggressor: hero's last preflop action was a raise and it
          // was not called-and-reraised (best available proxy from the events).
          const heroPfAggr = pre.length > 0 && ['RAISE', 'ALL-IN'].includes(pre[pre.length - 1].action);
          // c-bet: hero was the preflop raiser and got to act first on the flop
          // with nothing to call.
          const cbetSpot = heroPfAggr && flop.length > 0 && (flop[0].toCallBB ?? 0) === 0;
          const cbet = cbetSpot && ['BET', 'RAISE', 'ALL-IN'].includes(flop[0].action);
          // facing a c-bet: hero was not the preflop raiser and faces a flop bet.
          const faceCbetSpot = !heroPfAggr && vpip && flop.length > 0 && (flop[0].toCallBB ?? 0) > 0;
          const foldToCbet = faceCbetSpot && flop[0].action === 'FOLD';

          hands.push({
            who,
            sid,
            n: e.n,
            at: e.at,
            resultBB: result,
            committedBB: committed ?? 0,
            stackBB: e.stackBB ?? 0,
            startStack,
            frac,
            stackoff,
            heroWasAggressor: e.heroWasAggressor === true,
            style: start?.style ?? 'unknown',
            sessionMode: start?.mode ?? 'autopilot',
            seatsStart: start?.seats ?? null,
            seats: seatsSeen ?? start?.seats ?? null,
            useOpponentReads: start?.useOpponentReads === true,
            position: pre.length ? pre[0].position ?? null : acted.length ? acted[0].position ?? null : null,
            villains: pre.length ? pre[0].villains ?? null : null,
            facingPreflopRaise: pre.length ? pre[0].facingPreflopRaise === true : null,
            facingThreeBet: pre.some((d) => d.facingThreeBet === true),
            reached,
            nActed: acted.length,
            nPre: pre.length,
            nFlop: flop.length,
            nTurn: turn.length,
            nRiver: river.length,
            potMax,
            lastAction: lastAct?.action ?? null,
            preFolded,
            vpip,
            pfr,
            heroPfAggr,
            cbetSpot,
            cbet,
            faceCbetSpot,
            foldToCbet,
            showdown,
            showdownCards,
            skips,
            // every acted decision, kept for street-level cuts
            decisions: acted.map((d) => ({
              street: d.street,
              action: d.action,
              sizeBB: d.sizeBB ?? null,
              toCallBB: d.toCallBB ?? null,
              potBB: d.potBB ?? null,
              equity: d.equity ?? null,
              requiredEquity: d.requiredEquity ?? null,
              position: d.position ?? null,
              villains: d.villains ?? null,
              spr: d.spr ?? null,
              heroWasAggressor: d.heroWasAggressor === true,
              villainWasAggressor: d.villainWasAggressor === true,
            })),
          });
        }
        acted = [];
        showdown = false;
        showdownCards = 0;
        skips = 0;
      }
    }
  }
}

// ─────────────────────────────────────────────────────────── stats helpers ──
const sum = (a) => a.reduce((n, x) => n + x, 0);
function stat(rows) {
  const n = rows.length;
  if (!n) return { n: 0, total: 0, per100: NaN, ci: NaN, sd: NaN };
  const xs = rows.map((r) => r.resultBB);
  const total = sum(xs);
  const mean = total / n;
  const sd = n > 1 ? Math.sqrt(sum(xs.map((x) => (x - mean) ** 2)) / (n - 1)) : 0;
  return { n, total, per100: mean * 100, ci: n > 1 ? (1.96 * sd) / Math.sqrt(n) * 100 : NaN, sd };
}
const f = (x, w = 8, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a').padStart(w);
function table(title, groups, denomTotal) {
  console.log(`\n### ${title}`);
  console.log('  ' + 'group'.padEnd(22) + 'hands'.padStart(7) + 'total bb'.padStart(11) + '  share'.padStart(8) + 'bb/100'.padStart(10) + '   CI95'.padStart(10) + '  verdict');
  const rows = [...groups.entries()].map(([k, v]) => [k, stat(v)]);
  rows.sort((a, b) => a[1].total - b[1].total);
  for (const [k, s] of rows) {
    const share = denomTotal ? `${((s.total / denomTotal) * 100).toFixed(0)}%` : '';
    const verdict = !Number.isFinite(s.ci) ? 'n<2' : Math.abs(s.per100) > s.ci ? 'signal' : 'noise';
    console.log(
      '  ' + String(k).padEnd(22) + String(s.n).padStart(7) + f(s.total, 11) + share.padStart(8) +
      f(s.per100, 10) + ('±' + (Number.isFinite(s.ci) ? s.ci.toFixed(0) : '?')).padStart(10) + '  ' + verdict,
    );
  }
  return rows;
}
function by(rows, keyFn) {
  const m = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    if (k === null || k === undefined) continue;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
}

// ────────────────────────────────────────────────────────────────── report ──
const all = hands;
const so = all.filter((h) => h.stackoff);
const ns = all.filter((h) => !h.stackoff);
const nsTotal = sum(ns.map((h) => h.resultBB));

console.log('CLEAN FLEET — R-1 hands only');
console.log(`  files: ${files.map((x) => path.basename(x)).join(', ')}`);
console.log(`  hands binned ${all.length}   pre-R-1 hands excluded from bins ${skipped.preR1} (${skipped.preR1Sessions} sessions)`);
console.log(`  phantom (rebuy-as-win) hands held out: ${skipped.phantom} worth ${skipped.phantomBB.toFixed(1)}bb`);
const sAll = stat(all), sSo = stat(so), sNs = stat(ns);
console.log(`  ALL          n=${sAll.n} total ${f(sAll.total)}bb  ${f(sAll.per100)} bb/100 ±${sAll.ci.toFixed(0)}  sd/hand ${sAll.sd.toFixed(1)}`);
console.log(`  STACK-OFFS   n=${sSo.n} total ${f(sSo.total)}bb  ${f(sSo.per100)} bb/100 ±${sSo.ci.toFixed(0)}  sd/hand ${sSo.sd.toFixed(1)}`);
console.log(`  NON-STACKOFF n=${sNs.n} total ${f(sNs.total)}bb  ${f(sNs.per100)} bb/100 ±${sNs.ci.toFixed(0)}  sd/hand ${sNs.sd.toFixed(1)}`);

table('non-stack-off by street reached', by(ns, (h) => h.reached), nsTotal);
table('non-stack-off by position (preflop seat)', by(ns, (h) => h.position ?? 'none'), nsTotal);
table('non-stack-off by heroWasAggressor', by(ns, (h) => (h.heroWasAggressor ? 'aggressor' : 'passive')), nsTotal);
table('non-stack-off by max pot bucket (bb)', by(ns, (h) => {
  const p = h.potMax;
  if (p === 0) return 'a: no acted spot';
  if (p < 3) return 'b: <3';
  if (p < 6) return 'c: 3-6';
  if (p < 12) return 'd: 6-12';
  if (p < 25) return 'e: 12-25';
  if (p < 50) return 'f: 25-50';
  return 'g: 50+';
}), nsTotal);
table('non-stack-off by committed bucket (bb)', by(ns, (h) => {
  const c = h.committedBB;
  if (c <= 0.001) return 'a: 0';
  if (c <= 1) return 'b: <=1 (blind)';
  if (c <= 3) return 'c: 1-3';
  if (c <= 8) return 'd: 3-8';
  if (c <= 20) return 'e: 8-20';
  return 'f: 20+';
}), nsTotal);
table('non-stack-off by showdown', by(ns, (h) => (h.showdown ? 'showdown' : 'no showdown')), nsTotal);
table('non-stack-off by table size (live seats at first acted spot)', by(ns, (h) => `${h.seats ?? '?'}-handed`), nsTotal);
table('non-stack-off by style', by(ns, (h) => h.style), nsTotal);
table('non-stack-off by session mode', by(ns, (h) => h.sessionMode), nsTotal);
table('non-stack-off by user', by(ns, (h) => h.who), nsTotal);
table('non-stack-off by preflop entry', by(ns, (h) => (h.nPre === 0 ? 'no preflop spot' : h.preFolded ? 'folded pf' : h.pfr ? 'raised pf' : 'called pf')), nsTotal);
table('non-stack-off blinds vs rest', by(ns, (h) => (h.position === 'SB' || h.position === 'BB' ? `blind:${h.position}` : h.position ? 'non-blind' : 'unknown')), nsTotal);

// won / lost frequency and average size
console.log('\n### non-stack-off won vs lost');
for (const [label, rows] of [
  ['won  (>0)', ns.filter((h) => h.resultBB > 0)],
  ['lost (<0)', ns.filter((h) => h.resultBB < 0)],
  ['flat (=0)', ns.filter((h) => h.resultBB === 0)],
]) {
  const s = stat(rows);
  console.log(`  ${label}  n=${String(s.n).padStart(5)} (${((s.n / ns.length) * 100).toFixed(1)}%)  total ${f(s.total)}bb  avg ${f(s.n ? s.total / s.n : NaN, 7, 2)}bb`);
}
// same split within showdown / no showdown
for (const sdLabel of [true, false]) {
  const grp = ns.filter((h) => h.showdown === sdLabel);
  const w = grp.filter((h) => h.resultBB > 0), l = grp.filter((h) => h.resultBB < 0);
  console.log(`  ${sdLabel ? 'showdown   ' : 'no showdown'}: n=${grp.length} won ${w.length} (avg ${f(w.length ? sum(w.map((x) => x.resultBB)) / w.length : NaN, 6, 2)}) lost ${l.length} (avg ${f(l.length ? sum(l.map((x) => x.resultBB)) / l.length : NaN, 6, 2)})`);
}

// biggest single non-stack-off losses
console.log('\n### 15 worst single non-stack-off hands');
for (const h of [...ns].sort((a, b) => a.resultBB - b.resultBB).slice(0, 15)) {
  console.log(`  ${h.who.padEnd(10)} ${h.sid} #${String(h.n).padStart(4)}  ${f(h.resultBB, 8)}bb  committed ${f(h.committedBB, 6)}  ${String(h.position).padEnd(4)} ${h.reached.padEnd(7)} pot ${f(h.potMax, 6)} ${h.showdown ? 'SD' : '--'} ${h.seats}-h  last=${h.lastAction}`);
}
// concentration: how much of the non-stack-off loss is in the worst k hands
const sorted = [...ns].sort((a, b) => a.resultBB - b.resultBB);
console.log('\n### loss concentration inside non-stack-off hands');
for (const k of [10, 25, 50, 100, 200]) {
  const t = sum(sorted.slice(0, k).map((h) => h.resultBB));
  console.log(`  worst ${String(k).padStart(4)} hands (${((k / ns.length) * 100).toFixed(1)}% of hands): ${f(t)}bb = ${((t / nsTotal) * 100).toFixed(0)}% of the non-stack-off loss`);
}
// hands losing >= 15bb without meeting the stack-off bar
const near = ns.filter((h) => h.resultBB <= -15);
const nearS = stat(near);
console.log(`  hands losing >=15bb but under the stack-off bar: n=${nearS.n} total ${f(nearS.total)}bb (${((nearS.total / nsTotal) * 100).toFixed(0)}% of the non-stack-off loss)`);

// ── blind bleed: what folding preflop in the blinds actually costs ──
console.log('\n### blind economics (non-stack-off)');
for (const pos of ['SB', 'BB']) {
  const g = ns.filter((h) => h.position === pos);
  const folded = g.filter((h) => h.preFolded);
  const played = g.filter((h) => !h.preFolded && h.nPre > 0);
  const sg = stat(g), sf = stat(folded), sp = stat(played);
  console.log(`  ${pos}: n=${sg.n} total ${f(sg.total)}bb ${f(sg.per100)} bb/100 ±${sg.ci.toFixed(0)}`);
  console.log(`      folded pf  n=${String(sf.n).padStart(4)} (${((sf.n / Math.max(1, sg.n)) * 100).toFixed(0)}%) total ${f(sf.total)}bb avg ${f(sf.n ? sf.total / sf.n : NaN, 6, 2)}`);
  console.log(`      played pf  n=${String(sp.n).padStart(4)} (${((sp.n / Math.max(1, sg.n)) * 100).toFixed(0)}%) total ${f(sp.total)}bb avg ${f(sp.n ? sp.total / sp.n : NaN, 6, 2)} ${f(sp.per100)} bb/100 ±${sp.ci.toFixed(0)}`);
}

// ── c-bet / fold-to-c-bet ──
console.log('\n### flop aggression (non-stack-off)');
const cbetSpots = ns.filter((h) => h.cbetSpot);
const cbets = cbetSpots.filter((h) => h.cbet);
const checks = cbetSpots.filter((h) => !h.cbet);
console.log(`  c-bet spots (hero pf raiser, first in on flop): ${cbetSpots.length}`);
console.log(`    bet   ${cbets.length} (${((cbets.length / Math.max(1, cbetSpots.length)) * 100).toFixed(1)}%)  ${f(stat(cbets).total)}bb  ${f(stat(cbets).per100)} bb/100 ±${stat(cbets).ci.toFixed(0)}`);
console.log(`    check ${checks.length} (${((checks.length / Math.max(1, cbetSpots.length)) * 100).toFixed(1)}%)  ${f(stat(checks).total)}bb  ${f(stat(checks).per100)} bb/100 ±${stat(checks).ci.toFixed(0)}`);
const faceSpots = ns.filter((h) => h.faceCbetSpot);
const folds = faceSpots.filter((h) => h.foldToCbet);
const continues = faceSpots.filter((h) => !h.foldToCbet);
console.log(`  facing a flop bet (hero not pf raiser): ${faceSpots.length}`);
console.log(`    fold     ${folds.length} (${((folds.length / Math.max(1, faceSpots.length)) * 100).toFixed(1)}%)  ${f(stat(folds).total)}bb  ${f(stat(folds).per100)} bb/100 ±${stat(folds).ci.toFixed(0)}`);
console.log(`    continue ${continues.length} (${((continues.length / Math.max(1, faceSpots.length)) * 100).toFixed(1)}%)  ${f(stat(continues).total)}bb  ${f(stat(continues).per100)} bb/100 ±${stat(continues).ci.toFixed(0)}`);

// ── street-level action mix and per-street realised money on acted decisions ──
console.log('\n### acted decision counts by street × action (non-stack-off hands)');
const mix = new Map();
for (const h of ns) for (const d of h.decisions) {
  const k = `${d.street}/${d.action}`;
  mix.set(k, (mix.get(k) ?? 0) + 1);
}
const mixRows = [...mix.entries()].sort((a, b) => b[1] - a[1]);
for (const [k, v] of mixRows) console.log(`  ${k.padEnd(20)} ${String(v).padStart(6)}`);

// ── -EV calls by street inside non-stack-off hands ──
console.log('\n### calls vs required equity (non-stack-off hands, acted only)');
for (const s of STREETS) {
  const calls = ns.flatMap((h) => h.decisions.filter((d) => d.street === s && d.action === 'CALL' && Number.isFinite(d.equity) && Number.isFinite(d.requiredEquity)));
  const bad = calls.filter((d) => d.equity < d.requiredEquity - 0.02);
  const badBB = sum(bad.map((d) => d.toCallBB ?? 0));
  console.log(`  ${s.padEnd(8)} calls ${String(calls.length).padStart(5)}  -EV ${String(bad.length).padStart(4)} (${calls.length ? ((bad.length / calls.length) * 100).toFixed(1) : 'n/a'}%)  chips into -EV calls ${f(badBB)}bb`);
}

// ── how deep do hands go, and what does each depth cost ──
console.log('\n### streets seen × showdown (non-stack-off)');
for (const s of ['none', ...STREETS]) {
  const g = ns.filter((h) => h.reached === s);
  if (!g.length) continue;
  const sd = g.filter((h) => h.showdown);
  const st = stat(g), sdst = stat(sd), nsd = stat(g.filter((h) => !h.showdown));
  console.log(`  ${s.padEnd(8)} n=${String(st.n).padStart(5)} ${f(st.total)}bb | SD n=${String(sdst.n).padStart(4)} ${f(sdst.total, 8)}bb avg ${f(sdst.n ? sdst.total / sdst.n : NaN, 6, 2)} | noSD n=${String(nsd.n).padStart(4)} ${f(nsd.total, 8)}bb avg ${f(nsd.n ? nsd.total / nsd.n : NaN, 6, 2)}`);
}

if (JSON_OUT) {
  fs.writeFileSync(JSON_OUT, JSON.stringify(hands));
  console.log(`\nwrote ${hands.length} hand rows to ${JSON_OUT}`);
}
