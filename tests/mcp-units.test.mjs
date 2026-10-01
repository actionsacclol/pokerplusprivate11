// Everything the MCP server sends is in big blinds. The client writes its
// buttons in table currency ("Call0.38"), so these pin the conversion.
import assert from 'node:assert/strict';
import test from 'node:test';
import { actionView, bbText, stripChips } from './.build/mcp-units.mjs';

test('action buttons become { action, amountBB }', () => {
  assert.deepEqual(actionView('Call0.38', 0.04), { action: 'CALL', amountBB: 9.5 });
  assert.deepEqual(actionView('Raise 0.76', 0.04), { action: 'RAISE', amountBB: 19 });
  assert.deepEqual(actionView('Bet $2.50', 0.5), { action: 'BET', amountBB: 5 });
  assert.deepEqual(actionView('All-in 12.34', 0.02), { action: 'ALL-IN', amountBB: 617 });
  assert.deepEqual(actionView('Fold', 0.04), { action: 'FOLD', amountBB: null });
  assert.deepEqual(actionView('Check', 0.04), { action: 'CHECK', amountBB: null });
  // Play money: whole chips.
  assert.deepEqual(actionView('Call100', 50), { action: 'CALL', amountBB: 2 });
});

test('standing-instruction checkboxes are not actions', () => {
  assert.equal(actionView('Fold to any bet', 0.04), null);
  assert.equal(actionView('Check/Fold', 0.04), null);
});

test('an unread stake gives no amount rather than a chip count', () => {
  assert.deepEqual(actionView('Call0.38', 0), { action: 'CALL', amountBB: null });
});

test('click-script text is rewritten in bb, counts left alone', () => {
  assert.equal(bbText('Clicked: ½ Pot → Raise0.76', 0.04), 'Clicked: ½ Pot → Raise 19bb');
  assert.equal(bbText('Would click: 0.76 → Raise', 0.04), 'Would click: 19bb → Raise');
  assert.equal(bbText('Could not find an enabled "0.76" button. Nothing was clicked.', 0.04), 'Could not find an enabled "19bb" button. Nothing was clicked.');
  assert.equal(
    bbText("The table's minimum raise is 0.40, but 0.12 was chosen — too far apart", 0.04),
    "The table's minimum raise is 10bb, but 3bb was chosen — too far apart",
  );
  assert.equal(bbText('Fold, Call0.38, Raise0.76', 0.04), 'Fold, Call 9.5bb, Raise 19bb');
  assert.equal(bbText('3 of 5 community cards', 0.04), '3 of 5 community cards');
  assert.equal(bbText('Click 2.5BB, then Raise', 0.04), 'Click 2.5BB, then Raise');
});

test('table-currency fields are removed at any depth', () => {
  const out = stripChips({
    netBB: 4,
    chipsPerBB: 0.04,
    blinds: '0.02/0.04',
    runs: [{ id: 'a', chipsPerBB: 0.04, stake: '0.02/0.04', resultBB: -3 }],
  });
  assert.deepEqual(out, { netBB: 4, runs: [{ id: 'a', resultBB: -3 }] });
});
