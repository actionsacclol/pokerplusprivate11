// Action-bar label parsing.
//
// These cases are taken from a real Stake table, not invented: the client
// writes "Call0.38" and "Raise0.76" with no separator between verb and amount.
// Matching on the first word dropped both, which left the read with no price,
// which made the solver treat a bet as a free card. Every assertion here exists
// because getting it wrong is silent.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ACTION_RE,
  CALL_RE,
  CALL_ZERO_RE,
  ALL_IN_RE,
  CHECK_RE,
  DEAL_ACCEPT_RE,
  DEAL_DECLINE_RE,
  FOLD_RE,
  OPEN_RE,
  PRESET_RE,
  RAISE_RE,
  SIT_BACK_RE,
  SIT_OUT_TOGGLE_RE,
  TABLE_URL_SIGNATURE,
  amountOf,
} from './.build/stake-labels.mjs';

// Exactly what the dry run reported from a live table.
const LIVE = ['Raise0.76', 'Call0.38', 'Fold'];
const LIVE_PRESETS = ['33%', '50%', '75%', 'Pot'];

test('the concatenated labels this client actually renders are all matched', () => {
  for (const label of LIVE) {
    assert.ok(ACTION_RE.test(label), `${label} should be recognised as an action button`);
  }
  assert.ok(CALL_RE.test('Call0.38'));
  assert.ok(RAISE_RE.test('Raise0.76'));
  assert.ok(FOLD_RE.test('Fold'));
});

test('the amount comes off a concatenated label', () => {
  assert.equal(amountOf('Call0.38'), 0.38);
  assert.equal(amountOf('Raise0.76'), 0.76);
  assert.equal(amountOf('Call 1,234.50'), 1234.5);
  assert.equal(amountOf('Bet $2.50'), 2.5);
  // A decimal comma is a decimal, not a thousands separator: "Call 2,50" was
  // read as 250 until 2026-12-01.
  assert.equal(amountOf('Call 2,50'), 2.5);
  assert.equal(amountOf('Call 0,500'), 0.5);
  assert.equal(amountOf('Raise 12,5'), 12.5);
  assert.equal(amountOf('Call 1.234,50'), 1234.5);
  assert.equal(amountOf('Call 2,500'), 2500);
  assert.equal(amountOf('Call 1,234,567'), 1234567);
});

test('a button with no amount reports null, not zero', () => {
  // The distinction is the whole bug: "no price on this button" must never be
  // read as "this call is free".
  assert.equal(amountOf('Fold'), null);
  assert.equal(amountOf('Check'), null);
});

test('spaced and unspaced labels are both accepted', () => {
  for (const l of ['Call 0.38', 'Call0.38', 'CALL 0.38', 'call0.38']) {
    assert.ok(CALL_RE.test(l), `${l} should match`);
  }
});

test('standing-instruction checkboxes are not mistaken for action buttons', () => {
  // These start with the same verbs. Clicking one sets a policy for future
  // streets instead of acting now — the failure the end anchor prevents.
  for (const l of ['Fold to any bet', 'Fold Any Bet', 'Check/Fold', 'Call any', 'Auto straddle', 'Sit out next hand']) {
    assert.ok(!ACTION_RE.test(l), `"${l}" must not be treated as an action button`);
  }
});

test('a call priced at zero is recognised as a check', () => {
  for (const l of ['Call0', 'Call 0', 'Call0.00', 'Call 0.00']) {
    assert.ok(CALL_ZERO_RE.test(l), `${l} should read as a free call`);
  }
  assert.ok(!CALL_ZERO_RE.test('Call0.38'));
  assert.ok(!CALL_ZERO_RE.test('Call 10'));

  // A button with no amount on it at all is an unread call, not a free one.
  // Reading it as free is silent in the one direction that costs money: it
  // suppresses the guard whose whole job is to notice a price that went
  // missing, and the solver goes on to play the street as though it were free.
  for (const l of ['Call', 'call', 'CALL']) {
    assert.ok(!CALL_ZERO_RE.test(l), `"${l}" carries no price and must not read as free`);
  }
});

test('sizing presets are kept separate from actions', () => {
  for (const p of LIVE_PRESETS) {
    assert.ok(PRESET_RE.test(p), `${p} should be a preset`);
    assert.ok(!ACTION_RE.test(p), `${p} is a size, not an action`);
  }
  for (const p of ['2BB', '2.5BB', '3BB', 'Max', '33%', 'Pot', '2x']) {
    assert.ok(PRESET_RE.test(p), `${p} should be a preset`);
  }
  // "All in" is both a size and an action depending on the client; it must at
  // least never be swallowed as an ordinary raise with no amount.
  assert.ok(PRESET_RE.test('All in'));
});

test('Check and Fold do not match each other', () => {
  assert.ok(CHECK_RE.test('Check'));
  assert.ok(!CHECK_RE.test('Fold'));
  assert.ok(!FOLD_RE.test('Check'));
  assert.ok(!CALL_RE.test('Check'));
});

test('the reveal prompt is distinguished from an action', () => {
  assert.ok(OPEN_RE.test('Open'));
  assert.ok(OPEN_RE.test('Show cards'));
  assert.ok(!ACTION_RE.test('Open'));
});

// The sit-out prompt, from the button probe of the 2026-08-16 run: the client
// renders it "I’m Back", with a curly apostrophe, alongside the buy-in panel.
// Nothing in the app could see it, so a busted run sat benched for eleven
// minutes and lost the seat.
test('the sit-out prompt is matched as this client actually writes it', () => {
  assert.ok(SIT_BACK_RE.test('I’m Back'), 'the curly apostrophe is what the live client renders');
  assert.ok(SIT_BACK_RE.test("I'm Back"), 'a straight apostrophe must work too');
  assert.ok(SIT_BACK_RE.test('I am back'));
});

test('the inactivity prompt is not the player\'s own sit-out control', () => {
  // The distinction the whole feature turns on. "Sit out" is a decision the
  // player made; the inactivity prompt is something the client did to them.
  // An earlier pattern matched the toggle's wording too, which would have had
  // the loop un-tick a sit-out the player had just chosen.
  for (const label of ['Sit In', 'Rejoin', 'Return to table', 'Sit out', 'Sit Out Next Hand']) {
    assert.ok(!SIT_BACK_RE.test(label), `${label} must not read as the inactivity prompt`);
  }

  assert.ok(SIT_OUT_TOGGLE_RE.test('Sit out'));
  assert.ok(SIT_OUT_TOGGLE_RE.test('Sit Out Next Hand'));
  // And the toggle pattern must not catch the way back in, or a ticked box and
  // the prompt would cancel each other out.
  assert.ok(!SIT_OUT_TOGGLE_RE.test('I’m Back'));
  assert.ok(!SIT_OUT_TOGGLE_RE.test('Sit In'));
});

test('the sit-out prompt is neither an action nor a navigation button', () => {
  // Clicking it moves no chips, so it must never be counted as a move.
  assert.ok(!ACTION_RE.test('I’m Back'));
  assert.ok(!PRESET_RE.test('I’m Back'));

  // And the pattern must stay narrow. A bare "Back" is on every dialog the
  // client draws; matching it would navigate out of the table instead of
  // rejoining it, which is a worse failure than the one this fixes.
  assert.ok(!SIT_BACK_RE.test('Back'));
  assert.ok(!SIT_BACK_RE.test('Go Back'));
  assert.ok(!SIT_BACK_RE.test('Back to Lobby'));

  // Nor may it catch anything on the buy-in panel that sat beside it. Those put
  // money on the table, and the app deliberately does not.
  for (const label of ['Auto Buy-In', 'Min', '60BB', '80BB', 'Max', 'Ok', 'Sit Out']) {
    assert.ok(!SIT_BACK_RE.test(label), `${label} must not read as the sit-out prompt`);
  }
});

test('the injected patterns reach the page-side scripts intact', async () => {
  // Both scripts are stringified and evaluated inside the poker frame, so they
  // cannot import — the patterns are passed in as strings instead. That is the
  // fix for the two-copies problem, and it only works if the strings actually
  // arrive and still parse as the same regex on the far side.
  const { extractorSource } = await import('./.build/stake-extractor.mjs');
  const { actionSource } = await import('./.build/stake-actions.mjs');

  const ex = extractorSource('flippedpro');
  const ac = actionSource({ action: 'CALL', preset: null, amount: null, dryRun: true });

  for (const [label, src] of [
    ['extractor', ex],
    ['actions', ac],
  ]) {
    // Valid JavaScript, not merely a string that looks like it.
    assert.doesNotThrow(() => new Function(`return ${src}`), `${label} source should parse`);
    // JSON-encoded, so the backslashes in the pattern arrive doubled. Compare
    // against the encoded form rather than the raw one.
    assert.ok(src.includes(JSON.stringify(ACTION_RE.source)), `${label} should carry the action pattern`);
    assert.ok(src.includes(JSON.stringify(PRESET_RE.source)), `${label} should carry the preset pattern`);
  }

  assert.ok(ex.includes('"flippedpro"'), 'the hero name should be injected as a JSON literal');

  // A rebuilt regex must behave identically to the original, including on the
  // concatenated label that started all this.
  const rebuilt = new RegExp(ACTION_RE.source, 'i');
  assert.equal(rebuilt.test('Call0.38'), true);
  assert.equal(rebuilt.test('Fold to any bet'), false);
});

test('a screen name with quotes in it cannot break the injected source', async () => {
  const { extractorSource } = await import('./.build/stake-extractor.mjs');
  // Injected with JSON.stringify rather than concatenated, so a name like this
  // stays a name instead of terminating the string and running as code.
  const nasty = `a"); alert(1); ("`;
  const src = extractorSource(nasty);
  assert.doesNotThrow(() => new Function(`return ${src}`), 'source should still parse');
  // The quotes must arrive escaped — unescaped they would close the string
  // literal and everything after would run as code.
  assert.ok(src.includes(JSON.stringify(nasty)), 'the name should be JSON-encoded');
  assert.ok(!src.includes(`("${nasty}"`), 'the raw payload must not be concatenated in');
});

test('an all-in button is recognisable on its own, not just as a raise', () => {
  // A call that costs more than is left is labelled "All in", so a hand whose
  // only continuation is to commit the stack has no Call button at all. Telling
  // that button apart from an ordinary raise is what makes the fallback safe.
  for (const label of ['All in', 'All-in', 'ALLIN', 'All in0.65', 'All In 1.02']) {
    assert.equal(ALL_IN_RE.test(label), true, `"${label}" should be an all-in`);
    assert.equal(RAISE_RE.test(label), true, 'a shove is still a raise');
  }
  for (const label of ['Raise0.76', 'Bet', 'Call0.38', 'Fold', 'Check']) {
    assert.equal(ALL_IN_RE.test(label), false, `"${label}" is not an all-in`);
  }
});

test('the deal prompt is recognised without answering unrelated dialogs', () => {
  for (const label of ['Run it twice', 'RUN IT TWICE', 'Run twice', 'Run it 3 times', 'Accept', 'Accept deal', 'Agree']) {
    assert.equal(DEAL_ACCEPT_RE.test(label), true, `"${label}" should accept the deal`);
  }
  for (const label of ['Decline', 'Decline deal', 'Reject', 'Run it once', 'No deal']) {
    assert.equal(DEAL_DECLINE_RE.test(label), true, `"${label}" should decline the deal`);
  }

  // A bare Yes/No appears on confirmation dialogs all over a page, and a
  // pattern loose enough to catch them answers questions nobody asked.
  for (const label of ['Yes', 'No', 'OK', 'Cancel', 'Confirm', 'Sit out', 'Auto Straddle']) {
    assert.equal(DEAL_ACCEPT_RE.test(label), false, `"${label}" must not accept a deal`);
    assert.equal(DEAL_DECLINE_RE.test(label), false, `"${label}" must not decline a deal`);
  }

  // And the deal answers are not moves.
  for (const label of ['Run it twice', 'Decline']) {
    assert.equal(ACTION_RE.test(label), false, `"${label}" must not read as an action`);
    assert.equal(PRESET_RE.test(label), false, `"${label}" must not read as a preset`);
  }
});

test('pot fractions written as fractions are presets, not actions', () => {
  // A preset that does not match lands in the action bucket, where it is
  // neither clickable as a size nor meaningful as a move — so the raise fails
  // and the label never appears in the diagnostics as a preset either.
  for (const label of ['1/2', '3/4', '1/3', '2/3', '1 / 2', 'Pot', '75%', '2.5BB', '2.5x', 'Max', 'All in']) {
    assert.equal(PRESET_RE.test(label), true, `"${label}" should be a preset`);
  }
  // And the actions stay actions.
  for (const label of ['Fold', 'Call0.38', 'Raise0.76', 'Check', 'Bet']) {
    assert.equal(PRESET_RE.test(label), false, `"${label}" should not be a preset`);
  }
});

test('a real action bar partitions cleanly', () => {
  // The whole bar, sorted the way the extractor sorts it. Losing any of these
  // to the wrong bucket is what produced the wrong answer.
  const all = [...LIVE, ...LIVE_PRESETS, 'Fold to any bet'];
  const actions = all.filter((l) => !PRESET_RE.test(l) && ACTION_RE.test(l));
  const presets = all.filter((l) => PRESET_RE.test(l));
  assert.deepEqual(actions.sort(), ['Call0.38', 'Fold', 'Raise0.76']);
  assert.deepEqual(presets.sort(), ['33%', '50%', '75%', 'Pot']);
});

test('the poker frame is recognised across the provider rotating its domain', () => {
  // Both are real table URLs seen in the field: the provider serves the same
  // client from a different host from time to time, and the frame detection must
  // find it by the stable path, not the host.
  const tables = [
    'https://sk-play.poker-server.com/stakepokersc/d/?lang=en&tableId=806001',
    'https://skp223817.org/d/?lang=en&tableId=1294054',
    'https://skp999.org/d/?tableId=5&lang=en',
  ];
  for (const url of tables) {
    assert.equal(TABLE_URL_SIGNATURE.test(url), true, `${url} is a poker table and must match`);
  }
});

test('the table signature never latches onto the lobby or an unrelated page', () => {
  for (const url of [
    'https://stake.com/casino/games/poker',
    'https://stake.us/casino/games/poker',
    'https://stake.com/',
    'about:blank',
  ]) {
    assert.equal(TABLE_URL_SIGNATURE.test(url), false, `${url} is not a table and must not match`);
  }
});

// ── Abbreviated amounts ──────────────────────────────────────────────────────
//
// Captured off the live client on 2026-12-01: from 1,000 chips up a button
// reads `Call2K`, `Call2.40K`, `Raise4.20K`. The digits-only pattern did not
// see those as buttons, so above five big blinds at a 100/200 table there was
// no Call to press: three "could not find an enabled Call button" in a row, a
// clock fold, and the seat sat out.

test('a button with an abbreviated amount is still that button', () => {
  for (const l of ['Call2K', 'Call2.40K', 'Call 2.40K', 'Call 2.4 k', 'Call1.25M']) assert.ok(CALL_RE.test(l), l);
  for (const l of ['Raise4.20K', 'Bet1K', 'All-In 8.74K']) assert.ok(RAISE_RE.test(l), l);
  assert.ok(ACTION_RE.test('Call2K'));
  // The letter only counts straight after a digit.
  assert.ok(!CALL_RE.test('Callback'));
  assert.ok(!CALL_RE.test('Call K'));
  assert.ok(!FOLD_RE.test('Fold to any bet'), 'a standing instruction is still not an action');
  assert.ok(!CHECK_RE.test('Check/Fold'));
  assert.ok(RAISE_RE.test('Bet'), 'a bare verb reads as before');
});

test('an abbreviated amount is multiplied out, to a whole chip', () => {
  assert.equal(amountOf('Call2K'), 2000);
  assert.equal(amountOf('Call2.40K'), 2400);
  assert.equal(amountOf('Raise4.20K'), 4200);
  assert.equal(amountOf('All-In 1.25M'), 1250000);
  assert.equal(amountOf('Call 2.4 k'), 2400);
  // Not a magnitude: a letter that starts another word, and the preset labels.
  assert.equal(amountOf('Call 600'), 600);
  assert.equal(amountOf('3BB'), 3);
  assert.equal(amountOf('75% Pot'), 75);
});
