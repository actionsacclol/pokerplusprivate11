// Who is still in the hand, pinned to the re-raise pots that miscounted.
//
// AnteUp7899 2026-09-13T09-55-39, hand 5: hero 3-bet KcKh from the hijack,
// five players folded including both blinds, the opener 4-bet. At hero's
// decision the table read four live villains; two were in the hand. The
// blinds' "Fold" badges had cleared and their posted blinds kept the seats
// dealt in. Pocket kings priced at 27% against four opponents.

import assert from 'node:assert/strict';
import test from 'node:test';
import { liveVillains, markFoldedByMissingCards } from './.build/stake-liveness.mjs';

function seat(over) {
  return {
    index: 0,
    name: 'p',
    stackBB: 100,
    betBB: 0,
    betSource: null,
    lastAction: null,
    empty: false,
    folded: false,
    dealtIn: true,
    active: false,
    dealer: false,
    hero: false,
    position: null,
    cards: [],
    faceDown: 2,
    ...over,
  };
}

test('a folded blind with its post still in front stops being a live villain', () => {
  const seats = [
    seat({ index: 0, name: 'silverwee', position: 'SB', betBB: 0.5, faceDown: 0 }), // folded, badge gone
    seat({ index: 1, name: 'Lampochka97', position: 'BB', betBB: 1, faceDown: 0 }), // folded, badge gone
    seat({ index: 2, name: 'tinialtin', position: 'UTG', betBB: 30 }), // the 4-bettor, backs showing
    seat({ index: 3, name: 'AnteUp7899', position: 'HJ', hero: true, betBB: 8, cards: ['Kc', 'Kh'], faceDown: 0 }),
    seat({ index: 4, name: 'Turkifai', position: 'BTN', betBB: 8 }), // called the 3-bet, backs showing
    seat({ index: 5, name: 'kaa5200313', position: 'CO', dealtIn: false, faceDown: 0 }), // folded with nothing in front
  ];
  assert.equal(liveVillains(seats).length, 4, 'before: the two blinds are counted');
  assert.equal(markFoldedByMissingCards(seats), 2);
  assert.deepEqual(
    liveVillains(seats).map((s) => s.name),
    ['tinialtin', 'Turkifai'],
  );
});

test('a badge that still reads Fold is left as it was', () => {
  const seats = [
    seat({ index: 0, hero: true, cards: ['As', 'Ad'], faceDown: 0 }),
    seat({ index: 1, folded: true, betBB: 1, faceDown: 0 }),
    seat({ index: 2 }),
  ];
  assert.equal(markFoldedByMissingCards(seats), 0);
  assert.equal(liveVillains(seats).length, 1);
});

test('a player all in for their blind keeps their card backs and stays live', () => {
  const seats = [
    seat({ index: 0, hero: true, cards: ['As', 'Ad'], faceDown: 0 }),
    seat({ index: 1, betBB: 1, stackBB: 0, faceDown: 2 }),
  ];
  assert.equal(markFoldedByMissingCards(seats), 0);
  assert.equal(liveVillains(seats).length, 1);
});

test('nothing is inferred until hero holds two known cards', () => {
  // Between hands: the next hand's blinds are posted in front of cardless seats.
  const between = [
    seat({ index: 0, hero: true, cards: [], faceDown: 0 }),
    seat({ index: 1, betBB: 0.5, faceDown: 0 }),
    seat({ index: 2, betBB: 1, faceDown: 0 }),
  ];
  assert.equal(markFoldedByMissingCards(between), 0);
  // Mid-flip: one hero card readable, the other still a back.
  const flipping = [
    seat({ index: 0, hero: true, cards: ['As'], faceDown: 1 }),
    seat({ index: 1, betBB: 0.5, faceDown: 0 }),
  ];
  assert.equal(markFoldedByMissingCards(flipping), 0);
});

test('hero is never marked by this rule, and neither is an empty seat', () => {
  const seats = [
    seat({ index: 0, hero: true, cards: ['As', 'Ad'], faceDown: 0, betBB: 3 }),
    seat({ index: 1, empty: true, dealtIn: false, faceDown: 0 }),
    seat({ index: 2, betBB: 1, faceDown: 0 }),
  ];
  assert.equal(markFoldedByMissingCards(seats), 1);
  assert.equal(seats[0].folded, false);
  assert.equal(seats[1].folded, false);
  assert.equal(seats[2].folded, true);
});

test('a villain showing cards at showdown is live', () => {
  const seats = [
    seat({ index: 0, hero: true, cards: ['As', 'Ad'], faceDown: 0 }),
    seat({ index: 1, cards: ['Kc', 'Kh'], faceDown: 0 }),
    seat({ index: 2, betBB: 0, faceDown: 0 }), // mucked
  ];
  assert.equal(markFoldedByMissingCards(seats), 1);
  assert.deepEqual(liveVillains(seats).map((s) => s.index), [1]);
});
