// The two hardening predicates, pinned.
//
// Both fail silently in one direction and catastrophically in the other, which is
// why they are tested at all:
//
//   - `refusedSwitches` missing a switch means a packaged build quietly starts
//     under a debugger and every other guard in the app is decoration.
//   - `refusedSwitches` matching something it should not means the installer
//     ships and then refuses to launch for somebody whose launcher passes an
//     extra argument — a fault with no error message the user can act on.
//   - `isDevToolsChord` swallowing too much means a keystroke the user pressed
//     for an ordinary reason does nothing, in a build with no console to say why.
//
// The false-positive cases below are the point of this file, more than the
// true-positive ones.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { REFUSED_SWITCHES, isDevToolsChord, refusedSwitches, virtualMachineMarker } from './.build/hardening.mjs';

// The VM marker, and its false positives especially — a real PC read as virtual
// is a paying customer who cannot start a run.
test('the common hypervisors are recognised from their SMBIOS strings', () => {
  assert.ok(virtualMachineMarker('VMware, Inc.', 'VMware Virtual Platform', 'Phoenix'));
  assert.ok(virtualMachineMarker('innotek GmbH', 'VirtualBox', 'innotek GmbH'));
  assert.ok(virtualMachineMarker('QEMU', 'Standard PC (Q35 + ICH9)', 'SeaBIOS'));
  assert.ok(virtualMachineMarker('Xen', 'HVM domU', 'Xen'));
  assert.ok(virtualMachineMarker('Parallels', 'Parallels Virtual Platform', 'Parallels'));
});

test('a Hyper-V guest trips, but a Surface (also Microsoft) does not', () => {
  assert.ok(virtualMachineMarker('Microsoft Corporation', 'Virtual Machine', 'Hyper-V UEFI'));
  assert.equal(virtualMachineMarker('Microsoft Corporation', 'Surface Pro 9', 'Microsoft UEFI'), null);
});

test('ordinary desktops and laptops are never read as virtual', () => {
  assert.equal(virtualMachineMarker('Dell Inc.', 'XPS 15 9520', 'Dell Inc.'), null);
  assert.equal(virtualMachineMarker('ASUSTeK COMPUTER INC.', 'ROG STRIX', 'American Megatrends'), null);
  assert.equal(virtualMachineMarker('LENOVO', '20XW', 'LENOVO'), null);
  assert.equal(virtualMachineMarker('Gigabyte Technology Co., Ltd.', 'B550 AORUS', 'American Megatrends'), null);
  // A real PC with Hyper-V / WSL2 installed still reports its own maker.
  assert.equal(virtualMachineMarker('Micro-Star International Co., Ltd.', 'MS-7C56', 'American Megatrends'), null);
});

/** argv as the main process sees it: the executable, then the arguments. */
const argv = (...args) => ['C:\\Program Files\\Krypt Poker Lite\\Krypt Poker Lite.exe', ...args];

test('the debugger switches are refused, in every spelling they arrive in', () => {
  assert.deepEqual(refusedSwitches(argv('--inspect')), ['inspect']);
  assert.deepEqual(refusedSwitches(argv('--inspect=9229')), ['inspect']);
  assert.deepEqual(refusedSwitches(argv('--inspect-brk=0.0.0.0:9229')), ['inspect-brk']);
  // One dash. Chromium accepts it and so does Node, so refusing only the two-dash
  // form would be a check that looks right and does nothing.
  assert.deepEqual(refusedSwitches(argv('-inspect')), ['inspect']);
  // Case. Windows command lines are not case-sensitive about much.
  assert.deepEqual(refusedSwitches(argv('--INSPECT')), ['inspect']);
});

test('remote debugging is refused — it is a DevTools window by another name', () => {
  assert.deepEqual(refusedSwitches(argv('--remote-debugging-port=9222')), ['remote-debugging-port']);
  assert.deepEqual(refusedSwitches(argv('--remote-debugging-pipe')), ['remote-debugging-pipe']);
  assert.deepEqual(refusedSwitches(argv('--remote-allow-origins=*')), ['remote-allow-origins']);
});

test("Chromium's code-injection switches are refused", () => {
  // Each of these is arbitrary code execution wearing the app's own signature.
  for (const name of ['gpu-launcher', 'renderer-cmd-prefix', 'utility-cmd-prefix', 'browser-subprocess-path']) {
    assert.deepEqual(refusedSwitches(argv(`--${name}=calc.exe`)), [name], `--${name} should be refused`);
  }
  assert.deepEqual(refusedSwitches(argv('--js-flags=--allow-natives-syntax')), ['js-flags']);
});

test('every switch in the list is actually matched by the matcher', () => {
  // Guards against a name being added to REFUSED_SWITCHES in a form the parser
  // cannot produce — a leading dash, say — which would read as covered and not be.
  for (const name of REFUSED_SWITCHES) {
    assert.deepEqual(refusedSwitches(argv(`--${name}`)), [name], `${name} is in the list but does not match`);
  }
});

test('all of them are reported, not just the first', () => {
  assert.deepEqual(refusedSwitches(argv('--inspect', '--js-flags=x')), ['inspect', 'js-flags']);
});

test('an ordinary launch is left alone', () => {
  assert.deepEqual(refusedSwitches(argv()), []);
  assert.deepEqual(refusedSwitches(argv('--hidden')), []);
  // What Windows and the autostart entry actually pass.
  assert.deepEqual(refusedSwitches(argv('--processStart', '--hidden')), []);
  // A relocated user-data directory is a legitimate thing to want, and is not a
  // debugger. Refusing it would break portable installs for no gain.
  assert.deepEqual(refusedSwitches(argv('--user-data-dir=D:\\portable')), []);
  // Squirrel/NSIS update arguments, and a file association double-click.
  assert.deepEqual(refusedSwitches(argv('--squirrel-firstrun', 'C:\\hands\\session.json')), []);
});

test('a switch that merely starts like a refused one is not refused', () => {
  // The failure this prevents: prefix matching. `--inspector-of-nothing` is not
  // `--inspect`, and a rule that cannot tell them apart is a rule that will
  // eventually refuse to start on an Electron upgrade nobody connected to it.
  assert.deepEqual(refusedSwitches(argv('--inspector-of-nothing')), []);
  assert.deepEqual(refusedSwitches(argv('--js-flags-are-nice')), []);
  assert.deepEqual(refusedSwitches(argv('--load-extensions-please')), []);
});

test('the executable path is never scanned', () => {
  // Somebody who installs into a folder called "--inspect" is being odd, not
  // hostile, and their app should still open.
  assert.deepEqual(refusedSwitches(['C:\\--inspect\\Krypt Poker Lite.exe']), []);
});

/** An input event as `before-input-event` delivers it. */
const chord = (key, mods = {}) => ({
  type: 'keyDown',
  key,
  control: false,
  meta: false,
  shift: false,
  alt: false,
  ...mods,
});

test('the DevTools chords are caught', () => {
  assert.ok(isDevToolsChord(chord('F12')));
  for (const key of ['I', 'J', 'C']) {
    assert.ok(isDevToolsChord(chord(key, { control: true, shift: true })), `Ctrl+Shift+${key}`);
    assert.ok(isDevToolsChord(chord(key, { meta: true, alt: true })), `Cmd+Alt+${key}`);
  }
  assert.ok(isDevToolsChord(chord('u', { control: true })));
});

test('keys the user presses on purpose are not caught', () => {
  // Reload and zoom especially: they are not inspection, people use them, and a
  // build that ate them would be a worse build for nothing.
  assert.ok(!isDevToolsChord(chord('r', { control: true })));
  assert.ok(!isDevToolsChord(chord('R', { control: true, shift: true })));
  assert.ok(!isDevToolsChord(chord('=', { control: true })));
  assert.ok(!isDevToolsChord(chord('-', { control: true })));
  // Copy, paste, cut, select-all, and find.
  for (const key of ['c', 'v', 'x', 'a', 'f']) {
    assert.ok(!isDevToolsChord(chord(key, { control: true })), `Ctrl+${key} must still work`);
    assert.ok(!isDevToolsChord(chord(key, { meta: true })), `Cmd+${key} must still work`);
  }
  // Plain typing, including a bare "i" in a text field.
  assert.ok(!isDevToolsChord(chord('i')));
  assert.ok(!isDevToolsChord(chord('c')));
  // F12 with a modifier belongs to somebody else.
  assert.ok(!isDevToolsChord(chord('F12', { shift: true })));
});

test('key-up and repeats are ignored', () => {
  // Only keyDown is acted on. Preventing the keyUp of a chord already swallowed
  // achieves nothing and risks leaving a modifier stuck in the renderer.
  assert.ok(!isDevToolsChord({ ...chord('F12'), type: 'keyUp' }));
  assert.ok(!isDevToolsChord({ ...chord('I', { control: true, shift: true }), type: 'char' }));
});
