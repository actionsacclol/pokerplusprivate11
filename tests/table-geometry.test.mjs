// The bet-chip geometry.
//
// Bet chips are not children of the seat that owns them — the client draws them
// in a table-level layer and animates them to the pot — so ownership is decided
// by position, exactly as the dealer button already is. That makes this the one
// piece of the read where a plausible-looking number can be attributed to the
// wrong player, and where the main pot, sitting in the middle and nearest to
// somebody, can be booked as a bet on every single pass.
//
// The stakes are worth stating: every opponent statistic in the app is derived
// from these numbers, and a wrong one is far worse than a missing one. A missing
// bet is visible — `betSource` comes back null and the miss counter complains. A
// bet on the wrong player is invisible and corrupts the profile it lands in.

import test from 'node:test';
import assert from 'node:assert/strict';
import { assignRadius, nearestSeat, extractorSource } from './.build/stake-extractor.mjs';

/** Nine seats evenly spaced around an ellipse, as the client lays them out. */
function ring(n, cx = 500, cy = 300, rx = 400, ry = 220) {
  const seats = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    seats.push({ x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) });
  }
  return seats;
}

/** A chip drawn between a seat and the middle, which is where they sit. */
function chipFor(seat, cx = 500, cy = 300, howFar = 0.25) {
  return { x: seat.x + (cx - seat.x) * howFar, y: seat.y + (cy - seat.y) * howFar };
}

test('a chip drawn beside its seat is booked to that seat', () => {
  const seats = ring(9);
  const cal = assignRadius(seats);
  for (let i = 0; i < seats.length; i++) {
    assert.equal(nearestSeat(chipFor(seats[i]), seats, cal), i, `seat ${i + 1}`);
  }
});

test('a chip drawn well in toward the pot still belongs to its seat', () => {
  // The regression that cost a session's raises. The client draws a bet part of
  // the way toward the middle, and how far appears to depend on the size of the
  // stack: blinds stayed home and were read, raises travelled further and were
  // thrown away, so every villain in the book looked like they only ever
  // limped. Anything short of the pot zone has to remain claimable.
  //
  // The upper bound here is a third of the way in rather than further, and that
  // is a real limit rather than a shy test: seats sit on an ellipse, so chips
  // converge as they travel, and past roughly this point a chip is genuinely
  // closer to a neighbouring seat than to its owner. Beyond it, position cannot
  // decide ownership and no threshold rescues it.
  const seats = ring(9);
  const cal = assignRadius(seats);
  for (const howFar of [0.1, 0.2, 0.3]) {
    for (let i = 0; i < seats.length; i++) {
      assert.equal(
        nearestSeat(chipFor(seats[i], 500, 300, howFar), seats, cal),
        i,
        `seat ${i + 1} at ${howFar * 100}% of the way in`,
      );
    }
  }
});

test('the main pot in the middle of the table belongs to nobody', () => {
  // The failure this guard exists for: the centre is nearest to *some* seat, so
  // without a distance test the pot is that player's bet on every read.
  for (const n of [2, 6, 9]) {
    const seats = ring(n);
    assert.equal(nearestSeat({ x: 500, y: 300 }, seats, assignRadius(seats)), null, `${n}-handed`);
  }
});

test('a side pot drawn off-centre is still not a bet', () => {
  const seats = ring(9);
  assert.equal(nearestSeat({ x: 560, y: 340 }, seats, assignRadius(seats)), null);
});

test('the radius calibrates to the table rather than to a pixel constant', () => {
  // The same layout at half the window size must behave identically — a fixed
  // radius would be right at one size and wrong at the other.
  const big = ring(9, 500, 300, 400, 220);
  const small = ring(9, 250, 150, 200, 110);
  assert.ok(assignRadius(big).radius > assignRadius(small).radius);
  for (const howFar of [0.15, 0.3]) {
    for (let i = 0; i < 9; i++) {
      assert.equal(nearestSeat(chipFor(big[i], 500, 300, howFar), big, assignRadius(big)), i);
      assert.equal(nearestSeat(chipFor(small[i], 250, 150, howFar), small, assignRadius(small)), i);
    }
  }
});

test('a chip near the seat boundary goes to the closer seat, not the further one', () => {
  const seats = ring(9);
  const cal = assignRadius(seats);
  // 40% of the way from seat 0 to seat 1: still seat 0's.
  const drift = { x: seats[0].x + (seats[1].x - seats[0].x) * 0.4, y: seats[0].y + (seats[1].y - seats[0].y) * 0.4 };
  assert.equal(nearestSeat(drift, seats, cal), 0);
});

test('one seat on screen claims nothing at all', () => {
  // A degenerate read: with a single seat there is no table geometry to reason
  // from, and an unguarded radius would make that lone seat the owner of the
  // pot, the blinds display and anything else numeric on the table.
  assert.equal(assignRadius([{ x: 10, y: 10 }]).radius, 0);
  assert.equal(assignRadius([]).radius, 0);
  assert.equal(nearestSeat({ x: 10, y: 10 }, [{ x: 10, y: 10 }], assignRadius([{ x: 10, y: 10 }])), null);
  assert.equal(nearestSeat({ x: 40, y: 40 }, [{ x: 10, y: 10 }], assignRadius([{ x: 10, y: 10 }])), null);
});

test('a collapsed seat element does not drag the threshold for the rest', () => {
  // The realistic version of a stray seat: a `.r-seat` with no layout reports a
  // zero-sized rect at the origin. The radius is a median so that one wild
  // distance cannot widen it until the pot starts qualifying as somebody's bet.
  const seats = ring(9);
  const withStray = [...seats, { x: 0, y: 0 }];
  assert.ok(Math.abs(assignRadius(seats).radius - assignRadius(withStray).radius) < assignRadius(seats).radius * 0.2);
  assert.equal(nearestSeat({ x: 500, y: 300 }, withStray, assignRadius(withStray)), null);
});

test('the geometry survives the trip into the page as working code', () => {
  // These two functions are stringified into the extractor rather than copied
  // into it, for the reason the label patterns are — one definition, in a file
  // with tests. That only holds if `.toString()` produces something that still
  // works on the far side, where there is no module scope to fall back on. A
  // reference to a bundler-introduced helper would parse cleanly here and throw
  // inside the page, which is the failure worth catching before a session does.
  const src = extractorSource('flippedpro');
  assert.doesNotThrow(() => new Function(`return ${src}`), 'extractor source should parse');

  const m = /\{assignRadius:(function[\s\S]*?),nearestSeat:(function[\s\S]*?)\}\)$/.exec(src);
  assert.ok(m, 'the geometry helpers should be injected as source');

  // Rebuilt in a scope with nothing in it but the globals a browser has.
  const rebuilt = new Function(`return {assignRadius:${m[1]},nearestSeat:${m[2]}}`)();

  const seats = ring(9);
  assert.deepEqual(rebuilt.assignRadius(seats), assignRadius(seats));
  for (let i = 0; i < seats.length; i++) {
    const chip = chipFor(seats[i]);
    assert.equal(rebuilt.nearestSeat(chip, seats, rebuilt.assignRadius(seats)), i);
  }
  assert.equal(rebuilt.nearestSeat({ x: 500, y: 300 }, seats, rebuilt.assignRadius(seats)), null);
});

test('a heads-up table still separates the two players from the pot', () => {
  const seats = [
    { x: 500, y: 80 },
    { x: 500, y: 520 },
  ];
  const cal = assignRadius(seats);
  assert.equal(nearestSeat({ x: 500, y: 160 }, seats, cal), 0);
  assert.equal(nearestSeat({ x: 500, y: 440 }, seats, cal), 1);
  assert.equal(nearestSeat({ x: 500, y: 300 }, seats, cal), null);
});
