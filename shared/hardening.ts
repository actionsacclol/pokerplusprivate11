// Which command-line switches a packaged build refuses to start with
// (kryptguidelines §9, lightweight protection).
//
// Turning DevTools off in `webPreferences` closes the front door. It does not
// close the side one: every switch below hands the same access back from
// outside the process, where no application code gets a vote.
//
//   --inspect / --inspect-brk / --inspect-port
//       attaches a Node debugger to the main process. From there the whole app
//       is a REPL — read any module, rewrite any function, call `act()`.
//   --remote-debugging-port / --remote-debugging-pipe / --remote-allow-origins
//       opens CDP on *our own* renderers. That is a DevTools window by another
//       name, reachable from any browser tab, and it does not care what
//       `devTools: false` says.
//   --js-flags
//       passes flags straight to V8. `--allow-natives-syntax` alone is enough
//       to walk the heap.
//   --gpu-launcher / --renderer-cmd-prefix / --utility-cmd-prefix / --browser-subprocess-path
//       Chromium runs these as commands when it spawns a child process. They
//       are arbitrary code execution with the app's own signature on it, and
//       they are the documented way to get it.
//   --disable-web-security / --load-extension / --user-data-dir on its own
//       are not debuggers, but they exist to make a renderer do what the page
//       was written not to. Only the first two are refused; a relocated
//       user-data dir is a legitimate thing to want.
//
// This is friction, deliberately: the switches are how a curious person gets a
// foothold in twenty seconds, and refusing them costs a determined one an
// afternoon with a hex editor. Both outcomes are the intended ones — see the
// hardening notes in AGENTS.md for what this is and is not for.
//
// Kept here, away from Electron, because the interesting part is the pattern
// list and a pattern list is worth a test (§8).

/**
 * Switch names, matched case-insensitively against the part before any `=`.
 *
 * Whole-name matches only. `--inspect-port` is in the list on its own rather
 * than as a prefix of `--inspect`, because prefix matching would also refuse
 * `--inspector-of-nothing` — and, worse, is the kind of rule that grows a false
 * positive on an Electron upgrade and turns "annoying to crack" into "does not
 * start".
 */
export const REFUSED_SWITCHES: readonly string[] = [
  'inspect',
  'inspect-brk',
  'inspect-port',
  'inspect-publish-uid',
  'debug',
  'debug-brk',
  'debug-port',
  'remote-debugging-port',
  'remote-debugging-pipe',
  'remote-debugging-address',
  'remote-allow-origins',
  'js-flags',
  'gpu-launcher',
  'renderer-cmd-prefix',
  'utility-cmd-prefix',
  'browser-subprocess-path',
  'disable-web-security',
  'load-extension',
  'inspect-resources',
];

const REFUSED = new Set(REFUSED_SWITCHES);

/**
 * The refused switches present in an argv, in the order they appear.
 *
 * Returns names without their leading dashes or `=value`, which is what a log
 * line wants to say and keeps the caller from re-parsing.
 *
 * `argv[0]` is skipped: it is the executable path, and on Windows that path can
 * contain anything at all — a user whose install lives under a folder called
 * "--inspect" is doing something odd, not something hostile.
 */
export function refusedSwitches(argv: readonly string[]): string[] {
  const found: string[] = [];
  for (const raw of argv.slice(1)) {
    // Everything after a bare `--` is positional by convention, but Chromium
    // does not honour that and neither does Node, so there is nothing to stop
    // scanning for.
    if (!raw.startsWith('-')) continue;
    const name = raw
      .replace(/^--?/, '')
      .split('=')[0]
      .trim()
      .toLowerCase();
    if (REFUSED.has(name)) found.push(name);
  }
  return found;
}

/**
 * Keystrokes that open DevTools, as an `input` event from
 * `webContents.on('before-input-event')` describes them.
 *
 * Chromium binds these below the page, so a renderer cannot refuse them and
 * neither can a missing menu item. With `devTools: false` they are already
 * inert — this is the belt to that braces, and the reason it is worth having is
 * that the two settings fail independently: a window created somewhere new with
 * default `webPreferences` still lands here, because the guard is wired to
 * `app.on('web-contents-created')` rather than to a window.
 *
 * Reload (Ctrl/Cmd+R) and zoom are deliberately absent. They are not
 * inspection, users press them, and a build that swallowed them would be a
 * worse build for no gain.
 */
/**
 * Definite virtual-machine markers, matched against the machine's SMBIOS
 * manufacturer / product / BIOS strings.
 *
 * Deliberately conservative — this is the "light" in "light VM detection". Only
 * vendor strings that a real desktop or laptop never carries are here. In
 * particular it does NOT look at the CPU hypervisor bit or whether Hyper-V is
 * installed: a normal Windows 11 machine running WSL2, Docker or
 * virtualization-based security has all of those, and a real PC still reports
 * its own manufacturer (Dell, ASUS, Lenovo…). A VM reports its hypervisor's.
 *
 * The one pair-match is Hyper-V guests, which report manufacturer "Microsoft
 * Corporation" — but so do Surface devices, whose PRODUCT is "Surface Pro 9",
 * not "Virtual Machine". So that vendor only counts alongside the product
 * string, and a Surface never trips.
 */
const VM_MARKERS: ReadonlyArray<RegExp> = [
  /vmware/i,
  /virtualbox|innotek/i,
  /qemu/i,
  /\bkvm\b/i,
  /\bxen\b/i,
  /parallels/i,
  /bochs/i,
  /virtual machine/i, // Hyper-V product string; Microsoft manufacturer handled below
];

/**
 * Whether the SMBIOS strings name a virtual machine. Pure, so the matcher is
 * testable without a hypervisor to hand; the Electron side reads the registry
 * and passes the three strings in.
 *
 * Returns the marker that matched (for the log/alert line), or null.
 */
export function virtualMachineMarker(manufacturer: string, product: string, bios: string): string | null {
  const hay = `${manufacturer} | ${product} | ${bios}`;
  for (const re of VM_MARKERS) {
    if (re.test(hay)) return `${re.source} in "${hay.trim()}"`.slice(0, 200);
  }
  // Hyper-V: Microsoft as manufacturer only counts with the VM product string,
  // which the "virtual machine" marker above already catches — so this is just
  // the belt to that braces and never fires on a Surface.
  if (/microsoft corporation/i.test(manufacturer) && /virtual/i.test(product)) {
    return `hyper-v guest ("${manufacturer} / ${product}")`.slice(0, 200);
  }
  return null;
}

export function isDevToolsChord(input: {
  type: string;
  key: string;
  control: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
}): boolean {
  if (input.type !== 'keyDown') return false;
  const key = input.key?.toLowerCase?.() ?? '';

  // F12, on its own. With a modifier it is somebody else's shortcut.
  if (key === 'f12' && !input.control && !input.meta && !input.shift && !input.alt) return true;

  // Ctrl+Shift+I/J/C on Windows and Linux, Cmd+Alt+I/J/C on macOS. Cmd+Shift+C
  // is a copy shortcut in enough apps to leave alone, and Electron does not
  // bind it.
  const primary = input.control || input.meta;
  if (!primary) return false;
  if ((input.shift || input.alt) && (key === 'i' || key === 'j' || key === 'c')) return true;

  // Ctrl+U — view source. Not DevTools, same intent, and nothing in this UI
  // needs it.
  if (input.control && !input.shift && !input.alt && key === 'u') return true;

  return false;
}
