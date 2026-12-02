// shared/hardening.ts
var REFUSED_SWITCHES = [
  "inspect",
  "inspect-brk",
  "inspect-port",
  "inspect-publish-uid",
  "debug",
  "debug-brk",
  "debug-port",
  "remote-debugging-port",
  "remote-debugging-pipe",
  "remote-debugging-address",
  "remote-allow-origins",
  "js-flags",
  "gpu-launcher",
  "renderer-cmd-prefix",
  "utility-cmd-prefix",
  "browser-subprocess-path",
  "disable-web-security",
  "load-extension",
  "inspect-resources"
];
var REFUSED = new Set(REFUSED_SWITCHES);
function refusedSwitches(argv) {
  const found = [];
  for (const raw of argv.slice(1)) {
    if (!raw.startsWith("-")) continue;
    const name = raw.replace(/^--?/, "").split("=")[0].trim().toLowerCase();
    if (REFUSED.has(name)) found.push(name);
  }
  return found;
}
var VM_MARKERS = [
  /vmware/i,
  /virtualbox|innotek/i,
  /qemu/i,
  /\bkvm\b/i,
  /\bxen\b/i,
  /parallels/i,
  /bochs/i,
  /virtual machine/i
  // Hyper-V product string; Microsoft manufacturer handled below
];
function virtualMachineMarker(manufacturer, product, bios) {
  const hay = `${manufacturer} | ${product} | ${bios}`;
  for (const re of VM_MARKERS) {
    if (re.test(hay)) return `${re.source} in "${hay.trim()}"`.slice(0, 200);
  }
  if (/microsoft corporation/i.test(manufacturer) && /virtual/i.test(product)) {
    return `hyper-v guest ("${manufacturer} / ${product}")`.slice(0, 200);
  }
  return null;
}
function isDevToolsChord(input) {
  if (input.type !== "keyDown") return false;
  const key = input.key?.toLowerCase?.() ?? "";
  if (key === "f12" && !input.control && !input.meta && !input.shift && !input.alt) return true;
  const primary = input.control || input.meta;
  if (!primary) return false;
  if ((input.shift || input.alt) && (key === "i" || key === "j" || key === "c")) return true;
  if (input.control && !input.shift && !input.alt && key === "u") return true;
  return false;
}
export {
  REFUSED_SWITCHES,
  isDevToolsChord,
  refusedSwitches,
  virtualMachineMarker
};
