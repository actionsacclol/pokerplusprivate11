/**
 * The macOS half of the screen helper: one JavaScript-for-Automation script,
 * run by /usr/bin/osascript, that speaks the same line protocol as the Windows
 * C# helper (`<id> <op> <args...>` → `<id> ok <payload>` / `<id> err <msg>`).
 *
 * Why JXA: the constraint that shaped the Windows helper holds here too — npm
 * blocks install scripts and every native addon needs one or a prebuilt binary
 * per Electron ABI. Swift and clang are not on a stock Mac (they come with the
 * Command Line Tools); osascript is on every Mac, and its ObjC bridge reaches
 * CoreGraphics (windows, screen copy, mouse), AppKit and Vision (OCR). Nothing
 * to install, nothing to approve.
 *
 * Coordinate space: CoreGraphics global points (top-left of the main display,
 * y down) for everything — window rects, capture and the cursor — and every
 * picture is returned at one pixel per point, converted to sRGB. On a Retina
 * screen that halves the pixels, but it keeps capture, rects and clicks in one
 * space, which is what the Windows side's DPI awareness exists to guarantee;
 * sRGB makes the same table give the same bytes on every display, which the
 * pixel-matched glyph book depends on.
 *
 * Differences from Windows a caller can see (native.ts absorbs them):
 *   - `grab` returns the union picture (`uw uh stride mode ms base64`), cut up
 *     by the caller; `png` and `grab` are written straight from NSData to
 *     stdout, never through a JS string.
 *   - capture has two paths, latched by `mode`: `cg` (CGWindowListCreateImage,
 *     fast, obsoleted in the macOS 15 SDK) and `sc` (/usr/sbin/screencapture,
 *     slow, durable). They give slightly different pixels on Retina, so one is
 *     used for a whole run, never mixed per call.
 *   - a window's rect is its whole frame, title bar included: macOS has no
 *     client rect to ask for.
 *   - keys go through System Events (layout aware: a raw key code for "a" is
 *     "q" on AZERTY, and Cmd+Q quits the browser). "ctrl" arrives here as "cmd".
 *   - OCR (`ocrf`) takes an image file path and returns Vision's normalised,
 *     bottom-left boxes; the caller maps them back.
 *
 * Memory: CF objects reached through the bridge come back as raw pointers on
 * current macOS. They are NOT released by hand: the first real-Mac runs showed
 * every CFRelease on them crashing the process (see release()), so the bridge
 * owns them. On Catalina-era JXA, which hands back managed objects instead
 * (castRefToObject throws on them), nothing is released by hand. The host also
 * recycles the process on resident size, so a leak costs a respawn, not the Mac.
 *
 * __OWN_PID__ is replaced with the app's pid when the script is written.
 */
export const MAC_JXA = String.raw`
ObjC.import('Foundation');
ObjC.import('AppKit');
ObjC.import('CoreGraphics');
try { ObjC.import('ImageIO'); } catch (e) {}
try { ObjC.import('Carbon'); } catch (e) {}
var visionOk = false;
try { ObjC.import('Vision'); visionOk = typeof $.VNRecognizeTextRequest !== 'undefined'; } catch (e) { visionOk = false; }

var OWN_PID = __OWN_PID__;
var stdin = $.NSFileHandle.fileHandleWithStandardInput;
var stdout = $.NSFileHandle.fileHandleWithStandardOutput;
var UTF8 = 4;

function has(f) { return f !== undefined && f !== null; }
function num(v) { return Number(v); }
function bytes(s) { return $(s).dataUsingEncoding(UTF8); }
function send(s) { stdout.writeData(bytes(s + '\n')); }
// Step marks on stderr, off unless asked ('trace 1'). A SIGSEGV inside a
// bridge call leaves no JS error, only the process's last words: the host
// shows the stderr tail, so the last mark names the call that died.
var TRACE = false;
var stderrH = $.NSFileHandle.fileHandleWithStandardError;
function mark(s) { if (TRACE) { try { stderrH.writeData(bytes('@' + s + '\n')); } catch (e) {} } }
function sleepMs(ms) { if (ms > 0) $.NSThread.sleepForTimeInterval(ms / 1000); }
function b64(s) { return $(String(s)).dataUsingEncoding(UTF8).base64EncodedStringWithOptions(0).js; }
function unb64(s) { return $.NSString.alloc.initWithDataEncoding($.NSData.alloc.initWithBase64EncodedStringOptions($(s), 0), UTF8).js; }
function cgRect(x, y, w, h) { return { origin: { x: x, y: y }, size: { width: w, height: h } }; }
function cgPoint(x, y) { return { x: x, y: y }; }
function bindOnce(name, sig) {
  if (!has($[name])) { try { ObjC.bindFunction(name, sig); } catch (e) {} }
  return has($[name]);
}

// Raw CF pointers (current JXA) or managed objects (Catalina-era JXA)?
var RAW_REFS = (function () {
  try { ObjC.castRefToObject($.CGColorSpaceCreateDeviceRGB()); return true; } catch (e) { return false; }
})();
function toObj(r) { try { return ObjC.castRefToObject(r); } catch (e) { return r; } }

// ── Ownership of Create/Copy results ─────────────────────────────────────────
// Run 7 (CI, macOS 26.7 arm64, 2026-12-10) settled what the bridge does with
// a raw CF ref from a Create/Copy function: NOTHING. It is never freed — the
// direct grab leaked exactly one capture (2.67 MB) per call, and a collector
// nudge changed nothing, so it was a leak, not collector lag. And $.CFRelease
// on a raw ref crashed at once (not later, as a double free would), so the
// bridge hands CFRelease something other than the object.
//
// The fix speaks to the object only through messages, which have no such
// ambiguity: castRefToObject gives an ObjC wrapper; the wrapper's own retain
// is released when the collector finalizes it (that is how alloc/init objects
// are freed — OCR's 40-call soak gained nothing after warm-up). If the cast
// RETAINED (count 2: our +1 from Create, its +1), one -release message hands
// our +1 over, and the wrapper's finalize frees the object. Probed once, here,
// on a throwaway 1x1 context, never assumed.
var OWN = true;                 // 'opts own=0' turns it off, for the smoke comparison
var CAST_RETAINS = false, PROBE_RC = -1;
(function () {
  if (!RAW_REFS) return;
  try {
    var c = $.CGBitmapContextCreate(null, 1, 1, 8, 4, $.CGColorSpaceCreateDeviceRGB(), 8194);
    var o = ObjC.castRefToObject(c);
    PROBE_RC = num(o.retainCount);
    if (PROBE_RC >= 2) { o.release; CAST_RETAINS = true; }
  } catch (e) { CAST_RETAINS = false; }
})();
// The wrapper, with our +1 handed over: drop it and the object goes.
function adopt(ref) {
  if (!ref || !RAW_REFS) return ref;
  try {
    var o = ObjC.castRefToObject(ref);
    if (OWN && CAST_RETAINS) o.release;
    return o;
  } catch (e) { return ref; }
}
// Adopt, and keep the wrapper alive until the current request has replied,
// so the raw ref stays valid for the CG calls that use it meanwhile.
var KEEP = [];
function own(ref) {
  if (!ref || !OWN) return ref;
  KEEP.push(adopt(ref));
  return ref;
}
// Deliberately does nothing. On a real Mac (CI, macOS 26.7 arm64, 2026-12-10)
// $.CFRelease on a bridge-returned ref killed the process with SIGSEGV every
// time it was tried: the window list, the bitmap context in normalise() (the
// trace stopped at norm:release-ctx) and the image source in the screencapture
// path (stopped right after sc:image). The bridge owns these refs; freeing
// them by hand is a double free. A real leak, if there is one, is bounded by
// the host's resident-size recycle (native.ts). Do not restore the CFRelease
// without a green mac-helper smoke run.
function release(ref) {}
function imgW(i) { try { return i ? num($.CGImageGetWidth(i)) : 0; } catch (e) { return 0; } }
function imgH(i) { try { return i ? num($.CGImageGetHeight(i)) : 0; } catch (e) { return 0; } }

// What the first Mac runs need to report: which paths actually worked.
var stats = { wnapHits: 0, wnapMiss: 0, wordBoxes: 0, wordFallbacks: 0, flipped: 0, modeSwitches: 0, directFails: 0 };

// ── Windows ──────────────────────────────────────────────────────────────────
var ON_SCREEN = 1, INCLUDING = 8, NO_DESKTOP = 16;

// The list is handed to castRefToObject, whose wrapper owns it from then on and
// releases it when the wrapper is collected: a CFRelease here as well freed it
// twice, and the first CI run on a real Mac (macOS 26, 2026-12-09) died with
// SIGSEGV on the very first 'windows' call. Worst case if the wrapper does not
// own it after all: a leak, which the host's resident-size recycle absorbs.
function windowList(opts, rel) {
  var ref = $.CGWindowListCopyWindowInfo(opts, rel || 0);
  var arr = null;
  try { arr = ObjC.deepUnwrap(OWN ? adopt(ref) : toObj(ref)); } catch (e) { arr = null; }
  return Array.isArray(arr) ? arr : [];
}
function boundsOf(w) {
  var b = w.kCGWindowBounds || {};
  return { x: Math.round(num(b.X) || 0), y: Math.round(num(b.Y) || 0), w: Math.round(num(b.Width) || 0), h: Math.round(num(b.Height) || 0) };
}
function titleOf(w) {
  var name = w.kCGWindowName || '';
  var owner = w.kCGWindowOwnerName || '';
  if (name && owner && name !== owner) return name + ' - ' + owner;
  return name || owner;
}
function layerOf(w) { return num(w.kCGWindowLayer) || 0; }

function opWindows() {
  var rows = [];
  windowList(ON_SCREEN | NO_DESKTOP, 0).forEach(function (w) {
    if (layerOf(w) !== 0) return;
    if (num(w.kCGWindowAlpha) === 0) return;
    var b = boundsOf(w);
    if (b.w < 200 || b.h < 150) return;
    var t = titleOf(w);
    if (!t) return;
    rows.push([w.kCGWindowNumber, b.x, b.y, b.w, b.h, b64(t)].join(','));
  });
  return rows.join(';');
}

function infoFor(id) {
  var l = windowList(INCLUDING, num(id));
  for (var i = 0; i < l.length; i++) if (String(l[i].kCGWindowNumber) === String(id)) return l[i];
  return null;
}

function opRect(id) {
  var w = infoFor(id);
  if (!w) throw new Error('window is gone');
  if (!w.kCGWindowIsOnscreen) throw new Error('window is minimised or on another Space');
  var b = boundsOf(w);
  return [b.x, b.y, b.w, b.h].join(',');
}

// ── Displays ─────────────────────────────────────────────────────────────────
// The main display's height, for flipping into Cocoa coordinates. Asked of the
// window server each time: NSScreen's list is only refreshed by a run loop,
// which this process never spins, so it goes stale when a monitor changes.
function mainHeight() {
  try { var h = num($.CGDisplayBounds($.CGMainDisplayID()).size.height); if (h > 0) return h; } catch (e) {}
  var s = $.NSScreen.screens;
  return s && num(s.count) > 0 ? num(s.objectAtIndex(0).frame.size.height) : 0;
}
function onDisplay(x, y, H) {
  var s = $.NSScreen.screens;
  var n = s ? num(s.count) : 0;
  if (n === 0) return true;
  var cy = H - y;
  for (var i = 0; i < n; i++) {
    var f = s.objectAtIndex(i).frame;
    if (x >= f.origin.x && x < f.origin.x + f.size.width && cy > f.origin.y && cy <= f.origin.y + f.size.height) return true;
  }
  return false;
}

// Is window id the one a click at this point would land on? NSWindow's
// windowNumberAtPoint answers as a mouse-down would. The app's own
// capture-protected windows (the HUD) are stepped past either way — they are
// not in a screen copy, and a locked HUD lets clicks through. When it gives
// no usable answer, walk the on-screen list front to back.
function windowAt(list, x, y) {
  for (var i = 0; i < list.length; i++) {
    var w = list[i];
    if (num(w.kCGWindowAlpha) === 0) continue;
    var owner = w.kCGWindowOwnerName || '';
    if (owner === 'Window Server') continue;
    if (owner === 'Dock' && layerOf(w) === 20) continue;
    if (num(w.kCGWindowOwnerPID) === OWN_PID && num(w.kCGWindowSharingState) === 0) continue;
    var b = boundsOf(w);
    if (x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h) return String(w.kCGWindowNumber);
  }
  return '0';
}
function opHit(p) {
  var want = String(p[2]);
  var n = num(p[3]);
  var H = mainHeight();
  var list = windowList(ON_SCREEN | NO_DESKTOP, 0);
  var known = {}, hud = {};
  list.forEach(function (w) {
    known[String(w.kCGWindowNumber)] = true;
    if (num(w.kCGWindowOwnerPID) === OWN_PID && num(w.kCGWindowSharingState) === 0) hud[String(w.kCGWindowNumber)] = true;
  });
  var out = '';
  for (var i = 0; i < n; i++) {
    var x = num(p[4 + i * 2]), y = num(p[5 + i * 2]);
    if (!onDisplay(x, y, H)) { out += '0'; continue; }
    var pt = { x: x, y: H - y - 0.5 };
    var at = 0;
    try {
      at = num($.NSWindow.windowNumberAtPointBelowWindowWithWindowNumber(pt, 0));
      for (var g = 0; at > 0 && hud[String(at)] && g < 8; g++) at = num($.NSWindow.windowNumberAtPointBelowWindowWithWindowNumber(pt, at));
    } catch (e) { at = 0; }
    var top;
    if (at > 0 && known[String(at)]) { top = String(at); stats.wnapHits++; }
    else { top = windowAt(list, x, y); stats.wnapMiss++; }
    out += top === want ? '1' : '0';
  }
  return out;
}

// ── Screen copy ──────────────────────────────────────────────────────────────
var NOMINAL = 16;
var TMP = $.NSTemporaryDirectory().js;
var MODE = has($.CGWindowListCreateImage) ? 'cg' : 'sc';

// One copy via the screencapture tool, as a +1 CGImage (every path out of
// shot() is +1: its callers release it). -r drops the dpi metadata.
function viaScreencapture(x, y, w, h) {
  var file = TMP + 'krypt-shot-' + $.NSProcessInfo.processInfo.processIdentifier + '-' + Date.now() + '.png';
  var t = $.NSTask.alloc.init;
  t.setLaunchPath('/usr/sbin/screencapture');
  t.setArguments($(['-x', '-r', '-t', 'png', '-R', [x, y, w, h].join(','), file]));
  t.launch;
  t.waitUntilExit;
  mark('sc:taken');
  var img = null;
  if (has($.CGImageSourceCreateWithURL)) {
    var src = own($.CGImageSourceCreateWithURL($.NSURL.fileURLWithPath(file), null));
    mark('sc:source');
    if (src) img = own($.CGImageSourceCreateImageAtIndex(src, 0, null));
    mark('sc:image');
    release(src);
    mark('sc:released-source');
  }
  if (!imgW(img)) {
    mark('sc:bitmaprep');
    var rep = $.NSBitmapImageRep.imageRepWithContentsOfFile(file);
    img = rep && !rep.isNil() ? own($.CGImageCreateCopy(rep.CGImage)) : null;
  }
  $.NSFileManager.defaultManager.removeItemAtPathError(file, null);
  if (!imgW(img)) throw new Error('screen copy failed - is Screen Recording allowed for Krypt Poker+?');
  return img;
}

function shot(x, y, w, h) {
  if (MODE === 'cg') {
    var img = null;
    mark('shot:cg');
    try { img = own($.CGWindowListCreateImage(cgRect(x, y, w, h), ON_SCREEN, 0, NOMINAL)); } catch (e) { img = null; }
    mark('shot:cg-done');
    if (imgW(img)) return img;
    // The fast path is gone on this Mac (obsoleted API, or no longer bridged):
    // switch for good, so pixels never mix between the two paths mid-run.
    MODE = 'sc';
    stats.modeSwitches++;
  }
  mark('shot:sc');
  return viaScreencapture(x, y, w, h);
}

var SRGB = null;
function srgb() {
  if (SRGB) return SRGB;
  try { SRGB = $.CGColorSpaceCreateWithName($('kCGColorSpaceSRGB')); } catch (e) { SRGB = null; }
  if (!SRGB) SRGB = $.CGColorSpaceCreateDeviceRGB();
  return SRGB;
}

// Redraw into a w x h sRGB BGRA context: fixes the pixel format (B,G,R,A in
// memory, as the Windows helper returns), the scale (a Retina copy at two
// pixels per point comes down to one) and the colours (display profile →
// sRGB, so a table reads the same on every monitor). Refuses a copy whose
// shape is not the rect's — a clipped copy stretched over the rect would put
// every box on the wrong pixels without a word.
// Memory. A grab makes picture-sized native objects (the capture, the
// context's image, the base64 reply) that the bridge frees only when the JS
// collector finalizes their wrappers, and the collector cannot see their size:
// it runs on JS allocation, so pictures piled up (run 4: 4.5 MB a grab).
// What was tried on a real Mac (macOS 26.7 arm64, CI, 2026-12-10):
//   - CFRelease by hand: SIGSEGV on every call. Never.
//   - an autorelease pool, as an NSAutoreleasePool object (SIGABRT before the
//     first ping: a pool refuses the bridge's retain) or through
//     objc_autoreleasePoolPush/Pop (SIGABRT after the first reply). Never.
//   - DIRECT: one bitmap context, reused while the size stays the same, its
//     bytes sent from its own buffer. Byte-identical to the copying path and
//     twice as fast — but with fewer JS allocations the collector ran even
//     less, and it grew a steady 2.9 MB a grab (old path: a 400-630 MB saw).
//   - NUDGE: after each picture, a throwaway ArrayBuffer of its size. The
//     collector does count ArrayBuffer memory, so it now runs in step with
//     the pictures and finalizes their wrappers.
// Both set by 'opts direct=0|1 nudge=0|1' (the smoke run measures each).
var DIRECT = true, NUDGE = true;
var NUDGE_BUF = null;
function nudge(bytes) {
  // Kept in a global so the allocation cannot be optimised away; the previous
  // one becomes garbage, which is the point.
  if (NUDGE && bytes > 0) { try { NUDGE_BUF = new ArrayBuffer(Math.min(bytes, 64 * 1024 * 1024)); } catch (e) {} }
}
var CTX = null, CTX_W = 0, CTX_H = 0, CTX_OBJ = null;
function drawNormalised(img, w, h) {
  var iw = imgW(img), ih = imgH(img);
  var kx = iw / w, ky = ih / h;
  if (!(kx > 0) || Math.abs(kx - ky) > 0.02 || Math.abs(kx - Math.round(kx * 2) / 2) > 0.02) {
    throw new Error('screen copy came back ' + iw + 'x' + ih + ' for ' + w + 'x' + h + ' - is the table partly off-screen?');
  }
  var ctx;
  if (DIRECT && CTX && CTX_W === w && CTX_H === h) ctx = CTX;
  else {
    mark('norm:ctx');
    ctx = $.CGBitmapContextCreate(null, w, h, 8, w * 4, srgb(), 8194);
    $.CGContextSetBlendMode(ctx, 17);   // copy: every pixel is overwritten, no clear needed
    $.CGContextSetInterpolationQuality(ctx, 3);
    // The cached context's wrapper lives in a global, so it outlives requests;
    // replacing it (new size) lets the old one go. A one-off context is kept
    // only for this request.
    if (DIRECT) { CTX = ctx; CTX_W = w; CTX_H = h; CTX_OBJ = OWN ? adopt(ctx) : null; }
    else own(ctx);
  }
  mark('norm:draw');
  $.CGContextDrawImage(ctx, cgRect(0, 0, w, h), img);
  return ctx;
}
function normalise(img, w, h) {
  var ctx = drawNormalised(img, w, h);
  mark('norm:image');
  var out = own($.CGBitmapContextCreateImage(ctx));
  mark('norm:done');
  if (!imgW(out)) throw new Error('could not convert the screen copy');
  return out;
}

function grabRect(x, y, w, h) {
  return normalise(shot(x, y, w, h), w, h);
}

// grab <n> x y w h ... → 'uw uh stride mode ms ' + base64 BGRA, streamed.
function opGrab(p) {
  var t0 = Date.now();
  var n = num(p[2]);
  var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (var i = 0; i < n; i++) {
    var x = num(p[3 + i * 4]), y = num(p[4 + i * 4]), w = Math.max(1, num(p[5 + i * 4])), h = Math.max(1, num(p[6 + i * 4]));
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h);
  }
  var uw = x1 - x0, uh = y1 - y0;
  if (DIRECT) {
    // The context's own buffer, wrapped without a copy. Sent before the next
    // request can draw into it again: the loop is single-threaded.
    var data = null, stride = 0;
    var raw = shot(x0, y0, uw, uh);
    // The capture (Retina: 4x the points) plus the base64 reply (4/3 of uw*uh*4).
    nudge(imgW(raw) * imgH(raw) * 4 + Math.ceil(uw * uh * 4 * 4 / 3));
    var ctx = drawNormalised(raw, uw, uh);
    try {
      mark('grab:direct');
      stride = num($.CGBitmapContextGetBytesPerRow(ctx));
      var ptr = $.CGBitmapContextGetData(ctx);
      if (ptr && stride >= uw * 4) data = $.NSData.dataWithBytesNoCopyLengthFreeWhenDone(ptr, stride * uh, false);
    } catch (e) { data = null; }
    if (data && !data.isNil() && num(data.length) === stride * uh) {
      return { head: uw + ' ' + uh + ' ' + stride + ' ' + MODE + ' ' + (Date.now() - t0) + ' ', data: data, ref: null };
    }
    // The bridge would not hand over the buffer: copy it out, for good.
    DIRECT = false;
    stats.directFails++;
    CTX = null;
  }
  var img = grabRect(x0, y0, uw, uh);
  nudge(uw * uh * 4 * 4);   // capture, image, CopyData, base64: about four pictures
  var stride = num($.CGImageGetBytesPerRow(img));
  mark('grab:copydata');
  var dref = $.CGDataProviderCopyData($.CGImageGetDataProvider(img));
  mark('grab:release-img');
  release(img);
  mark('grab:wrap');
  // dref goes to castRefToObject, which owns it from here (see windowList):
  // releasing it as well is the same double free.
  return { head: uw + ' ' + uh + ' ' + stride + ' ' + MODE + ' ' + (Date.now() - t0) + ' ', data: OWN ? adopt(dref) : toObj(dref), ref: null };
}

// png x y w h → base64 PNG at one pixel per point, streamed.
function opPng(x, y, w, h) {
  var img = grabRect(x, y, w, h);
  nudge(w * h * 4 * 4);     // capture, image, bitmap rep, PNG
  var rep = $.NSBitmapImageRep.alloc.initWithCGImage(img);
  var png = rep.representationUsingTypeProperties(4, $({}));
  release(img);
  return { head: '', data: png, ref: null };
}

// ── Permissions ──────────────────────────────────────────────────────────────
function flag(name) {
  if (!bindOnce(name, ['bool', []])) return '?';
  try { return $[name]() ? '1' : '0'; } catch (e) { return '?'; }
}
function secureInput() { return flag('IsSecureEventInputEnabled') === '1'; }
// perm ask|check → screen=1|0|? post=1|0|? secure=1|0|?
function opPerm(p) {
  var screen = flag('CGPreflightScreenCaptureAccess');
  if (screen === '0' && p[2] === 'ask') {
    var asked = flag('CGRequestScreenCaptureAccess');
    if (asked !== '?') screen = asked;
  }
  return 'screen=' + screen + ' post=' + flag('CGPreflightPostEventAccess') + ' secure=' + flag('IsSecureEventInputEnabled');
}

// ── Mouse ────────────────────────────────────────────────────────────────────
var MOVED = 5, LDOWN = 1, LUP = 2, HID = 0, CLICK_STATE = 1;

function cursor() {
  var e = own($.CGEventCreate(null));
  var p = $.CGEventGetLocation(e);
  release(e);
  return { x: num(p.x), y: num(p.y) };
}
function mouse(type, x, y) {
  var e = own($.CGEventCreateMouseEvent(null, type, cgPoint(x, y), 0));
  if (type !== MOVED) $.CGEventSetIntegerValueField(e, CLICK_STATE, 1);
  $.CGEventPost(HID, e);
  release(e);
}
// Eased travel along a slightly bowed path, a step every ~8ms, as on Windows.
function glide(x, y, ms) {
  var c = cursor();
  if (ms <= 0) { mouse(MOVED, x, y); return; }
  var steps = Math.max(2, Math.floor(ms / 8));
  var dx = x - c.x, dy = y - c.y;
  var bow = (Math.random() - 0.5) * 0.25;
  for (var i = 1; i <= steps; i++) {
    var t = i / steps;
    var e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    var arc = Math.sin(Math.PI * t) * bow;
    mouse(MOVED, Math.round(c.x + dx * e - dy * arc), Math.round(c.y + dy * e + dx * arc));
    sleepMs(Math.max(1, Math.floor(ms / steps)));
  }
  mouse(MOVED, x, y);
}
function click(x, y, holdMs) {
  mouse(MOVED, x, y);
  sleepMs(5);
  mouse(LDOWN, x, y);
  sleepMs(Math.max(10, holdMs));
  mouse(LUP, x, y);
}

// ── Keys ─────────────────────────────────────────────────────────────────────
// Secure input (any focused password field, anywhere) makes macOS drop
// synthetic keys without a word; refuse up front instead.
var se = null;
function events() { if (!se) se = Application('System Events'); return se; }
var KEYCODES = { backspace: 51, enter: 36, tab: 48, escape: 53, 'delete': 117 };
var MODS = { cmd: 'command down', ctrl: 'control down', shift: 'shift down', alt: 'option down' };

function noSecure() {
  if (secureInput()) throw new Error('macOS secure input is on (a password field has focus somewhere), so typed keys would be dropped');
}
function key(combo) {
  noSecure();
  var parts = String(combo).toLowerCase().split('+');
  var name = parts.pop();
  var using = [];
  parts.forEach(function (m) {
    if (!MODS[m]) throw new Error('unknown modifier ' + m);
    using.push(MODS[m]);
  });
  if (KEYCODES[name] !== undefined) {
    if (using.length) events().keyCode(KEYCODES[name], { using: using }); else events().keyCode(KEYCODES[name]);
  } else if (name.length === 1) {
    if (using.length) events().keystroke(name, { using: using }); else events().keystroke(name);
  } else throw new Error('unknown key ' + name);
}
function typeText(delayMs, text) {
  noSecure();
  for (var i = 0; i < text.length; i++) {
    events().keystroke(text[i]);
    sleepMs(8 + Math.floor(Math.random() * 12) + Math.max(0, delayMs));
  }
}

// ── Focus ────────────────────────────────────────────────────────────────────
// The front window, from the window server's front-to-back order. Not
// NSWorkspace.frontmostApplication: that is refreshed by a run loop this
// process never spins, so it would keep naming whatever was in front first.
function foreground() {
  var l = windowList(ON_SCREEN | NO_DESKTOP, 0);
  for (var i = 0; i < l.length; i++) {
    var b = boundsOf(l[i]);
    if (layerOf(l[i]) === 0 && num(l[i].kCGWindowAlpha) !== 0 && b.w >= 50 && b.h >= 50) return String(l[i].kCGWindowNumber);
  }
  return '0';
}
// focus <wid> <ae 0|1> → 1 when asked successfully. Activation first (no
// extra permission); System Events only when the host says Automation is
// allowed, since its first use otherwise blocks on a consent prompt.
function focus(id, aeOk) {
  var w = infoFor(id);
  if (!w) throw new Error('window is gone');
  var pid = num(w.kCGWindowOwnerPID);
  var done = false;
  try {
    var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
    if (app && !app.isNil()) done = !!app.activateWithOptions(0) || !!app.activateWithOptions(2);
  } catch (e) { done = false; }
  if (aeOk) {
    try {
      var procs = events().processes.whose({ unixId: pid });
      if (procs.length > 0) {
        procs[0].frontmost = true;
        var b = boundsOf(w);
        var wins = procs[0].windows();
        for (var i = 0; i < wins.length; i++) {
          var pos = wins[i].position(), size = wins[i].size();
          if (Math.abs(pos[0] - b.x) <= 2 && Math.abs(pos[1] - b.y) <= 2 && Math.abs(size[0] - b.w) <= 2 && Math.abs(size[1] - b.h) <= 2) {
            wins[i].actions.byName('AXRaise').perform();
            break;
          }
        }
        done = true;
      }
    } catch (e) {}
  }
  return done ? '1' : '0';
}

// ── OCR (macOS Vision) ───────────────────────────────────────────────────────
// ocrf <base64 path> → lines ';', words ' ', each base64(text),nx,ny,nw,nh in
// Vision's normalised, bottom-left coordinates. The caller maps them back.
// One request, reused: Vision builds its recogniser while performing, so a
// fresh request per image rebuilds it every time.
var REQ = null;
function textRequest() {
  if (REQ) return REQ;
  var r = $.VNRecognizeTextRequest.alloc.init;
  r.setRecognitionLevel(0);              // accurate
  r.setUsesLanguageCorrection(false);    // correction rewrites amounts and codes
  try { r.setRecognitionLanguages($(['en-US'])); } catch (e) {}
  try { r.setMinimumTextHeight(0.005); } catch (e) {}  // default skips small text in a whole-window read
  REQ = r;
  return r;
}
function wordsOf(s) {
  var out = [], re = /\S+/g, m;
  while ((m = re.exec(s))) out.push({ text: m[0], at: m.index });
  return out;
}
function boxStr(b) { return [b.origin.x, b.origin.y, b.size.width, b.size.height].map(function (v) { return num(v).toFixed(5); }).join(','); }
function recognizeWith(handler) {
  if (!visionOk) throw new Error('macOS text recognition is not available (macOS 10.15 or later is needed)');
  var req = textRequest();
  var err = Ref();
  if (!handler.performRequestsError($.NSArray.arrayWithObject(req), err)) {
    var why = '';
    try { why = err[0].localizedDescription.js; } catch (e) {}
    throw new Error('Vision could not read the image' + (why ? ': ' + why : ''));
  }
  var results = req.results;
  var lines = [];
  var n = results && !results.isNil() ? num(results.count) : 0;
  for (var i = 0; i < n; i++) {
    var obs = results.objectAtIndex(i);
    // Table text is level: skip lines read upside down ("$96" as "96$") or
    // sideways. Degenerate corners (all equal) are kept.
    try {
      var tl = obs.topLeft, bl = obs.bottomLeft;
      var rise = num(tl.y) - num(bl.y), run = Math.abs(num(tl.x) - num(bl.x));
      if (rise < 0 || (run > 0 && run > rise)) { stats.flipped++; continue; }
    } catch (e) {}
    var cands = obs.topCandidates(1);
    if (!cands || num(cands.count) === 0) continue;
    var cand = cands.objectAtIndex(0);
    var text = cand.string.js;
    var lb = obs.boundingBox;
    var ws = wordsOf(text);
    var parts = [];
    for (var k = 0; k < ws.length; k++) {
      var wb = null;
      try {
        var r = cand.boundingBoxForRangeError({ location: ws[k].at, length: ws[k].text.length }, null);
        if (r && !r.isNil()) wb = r.boundingBox;
      } catch (e) { wb = null; }
      // Trust a word box only if it is a word box: inside the line, and for a
      // multi-word line narrower than it (some setups return the line's box
      // for every range, which would stack every word on the first).
      var bad = !wb || !(num(wb.size.width) > 0) ||
        num(wb.origin.x) < num(lb.origin.x) - 0.02 ||
        num(wb.origin.x) + num(wb.size.width) > num(lb.origin.x) + num(lb.size.width) + 0.02 ||
        (ws.length > 1 && num(wb.size.width) >= num(lb.size.width) * 0.95);
      if (bad) {
        // Share the line's width out by character position.
        var L = Math.max(1, text.length);
        wb = { origin: { x: num(lb.origin.x) + num(lb.size.width) * ws[k].at / L, y: num(lb.origin.y) }, size: { width: num(lb.size.width) * ws[k].text.length / L, height: num(lb.size.height) } };
        stats.wordFallbacks++;
      } else stats.wordBoxes++;
      parts.push(b64(ws[k].text) + ',' + boxStr(wb));
    }
    if (parts.length) lines.push(parts.join(' '));
  }
  return lines.join(';');
}
function opOcrFile(pathB64) {
  if (!visionOk) throw new Error('macOS text recognition is not available (macOS 10.15 or later is needed)');
  var url = $.NSURL.fileURLWithPath($(unb64(pathB64)));
  return recognizeWith($.VNImageRequestHandler.alloc.initWithURLOptions(url, $({})));
}

function opInfo() {
  var rev = '?';
  try { if (visionOk) rev = String(textRequest().revision); } catch (e) {}
  var os = '';
  try { os = $.NSProcessInfo.processInfo.operatingSystemVersionString.js; } catch (e) {}
  return [
    'mode=' + MODE,
    'cg=' + (has($.CGWindowListCreateImage) ? 1 : 0),
    'vision=' + (visionOk ? 1 : 0),
    'rev=' + rev,
    'rawrefs=' + (RAW_REFS ? 1 : 0),
    'own=' + (OWN ? 1 : 0),
    'castRetains=' + (CAST_RETAINS ? 1 : 0),
    'probeRc=' + PROBE_RC,
    'cfrelease=' + (has($.CFRelease) ? 1 : 0),
    'imageio=' + (has($.CGImageSourceCreateWithURL) ? 1 : 0),
    'wnap=' + stats.wnapHits + '/' + (stats.wnapHits + stats.wnapMiss),
    'words=' + stats.wordBoxes + '/' + (stats.wordBoxes + stats.wordFallbacks),
    'flipped=' + stats.flipped,
    'switches=' + stats.modeSwitches,
    'direct=' + (DIRECT ? 1 : 0),
    'nudge=' + (NUDGE ? 1 : 0),
    'directFails=' + stats.directFails,
    'os=' + b64(os),
  ].join(' ');
}

// ── Loop ─────────────────────────────────────────────────────────────────────
function handle(p) {
  var op = p[1] || '';
  mark('op:' + op);
  switch (op) {
    case 'ping': return 'pong';
    case 'trace': TRACE = p[2] === '1'; return TRACE ? '1' : '0';
    case 'opts':
      p.slice(2).forEach(function (kv) {
        if (kv === 'nudge=0' || kv === 'nudge=1') NUDGE = kv === 'nudge=1';
        if (kv === 'own=0' || kv === 'own=1') OWN = kv === 'own=1';
        if (kv === 'direct=0' || kv === 'direct=1') { DIRECT = kv === 'direct=1'; CTX = null; }
      });
      return 'direct=' + (DIRECT ? 1 : 0) + ' nudge=' + (NUDGE ? 1 : 0) + ' own=' + (OWN ? 1 : 0);
    case 'info': return opInfo();
    case 'windows': return opWindows();
    case 'rect': return opRect(p[2]);
    case 'grab': return opGrab(p);
    case 'png': return opPng(num(p[2]), num(p[3]), num(p[4]), num(p[5]));
    case 'mode': if (p[2] === 'sc' || (p[2] === 'cg' && has($.CGWindowListCreateImage))) MODE = p[2]; return MODE;
    case 'perm': return opPerm(p);
    case 'glide': glide(num(p[2]), num(p[3]), num(p[4])); return '';
    case 'click': click(num(p[2]), num(p[3]), num(p[4])); return '';
    case 'type': typeText(num(p[2]), unb64(p[3])); return '';
    case 'key': key(p[2]); return '';
    case 'focus': return focus(p[2], p[3] === '1');
    case 'fg': return foreground();
    case 'hit': return opHit(p);
    case 'cursor': { var c = cursor(); return Math.round(c.x) + ',' + Math.round(c.y); }
    case 'ocrf': return opOcrFile(p[2]);
    default: throw new Error('unknown op ' + op);
  }
}

function dispatch(line) {
  var p = line.split(' ');
  var r;
  try { r = handle(p); }
  catch (e) { KEEP = []; send(p[0] + ' err ' + String(e && e.message ? e.message : e).replace(/[\r\n]+/g, ' ')); return; }
  if (r && typeof r === 'object') {
    // Everything that can fail has run; the picture goes out as bytes.
    mark('send:head');
    stdout.writeData(bytes(p[0] + ' ok ' + r.head));
    mark('send:base64');
    stdout.writeData(r.data.base64EncodedDataWithOptions(0));
    stdout.writeData(bytes('\n'));
    mark('send:done');
    if (r.ref) release(r.ref);
  } else send(p[0] + ' ok ' + r);
  // The reply is out: this request's objects may go.
  KEEP = [];
}

send('ready ' + (visionOk ? 'en-US' : ''));
// Only the new chunk is searched for a line end: a multi-megabyte line arrives
// in hundreds of pipe reads, and rescanning it from the start each time made
// one long line cost quadratic time.
var pending = [];
while (true) {
  var chunk = stdin.availableData;
  if (!chunk || num(chunk.length) === 0) break;
  var ns = $.NSString.alloc.initWithDataEncoding(chunk, UTF8);
  var s = ns.isNil() ? '' : ns.js;
  var from = 0, nl;
  while ((nl = s.indexOf('\n', from)) >= 0) {
    pending.push(s.slice(from, nl));
    var line = pending.join('').trim();
    pending = [];
    from = nl + 1;
    if (line) dispatch(line);
  }
  if (from < s.length) pending.push(s.slice(from));
}
`;
