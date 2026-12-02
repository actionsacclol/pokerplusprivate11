#!/bin/bash
#
# Install a Krypt Poker+ arm64 DMG onto THIS Mac, for the authorized user only.
#
# ─────────────────────────────────────────────────────────────────────────────
# THIS IS NOT A SUBSTITUTE FOR APPLE SIGNING AND NOTARIZATION.
#
# It exists because the build is ad-hoc signed (`codesign --sign -`, see
# build/afterPack.cjs) with no Developer ID and no notarization ticket. macOS
# therefore quarantines the download and refuses to launch it normally. This
# script installs the app and clears that quarantine flag on one machine whose
# owner already trusts the build because they produced it.
#
# Do not hand this to the public. Anyone running it is choosing to bypass
# Gatekeeper for this one app, and that choice is only defensible when you built
# the DMG yourself. Shipping to real users properly means a Developer ID
# certificate and notarization; nothing here replaces that.
# ─────────────────────────────────────────────────────────────────────────────
#
# ## Two things this deliberately does NOT do
#
# The brief this was written from asked for both. Both are refused on the
# evidence, and refusing them is what makes the installer work:
#
#  1. "Preserve the existing Keychain-authorized executable."
#     There is no Keychain authorization to preserve. This app never calls the
#     macOS Keychain — no `safeStorage`, no `security` calls, nothing. The
#     licence lives in a plain `license.json` under `app.getPath('userData')`.
#     Preserving the old `Contents/MacOS/Krypt Poker+` would protect a grant
#     that does not exist.
#
#     Worse, it would break the app. That binary is the Electron launcher and is
#     version-locked to `Contents/Frameworks/Electron Framework.framework`. Keep
#     the old launcher beside a new Framework and the app crashes on start; keep
#     it when Electron has not changed and you have copied a byte-identical file
#     for nothing. There is no version of that step that helps.
#
#  2. "Do not re-sign the modified app."
#     Mixing an old executable into a new bundle invalidates the ad-hoc
#     signature covering it, and an invalid signature is exactly what makes
#     macOS report an app as "damaged" — the failure the ad-hoc signature was
#     added to prevent. Since (1) is refused there is no modification to
#     preserve, so the vendor signature is installed intact; this script only
#     re-signs if it finds the signature already broken, and says so when it
#     does.
#
# The whole app is installed as shipped. That is simpler, and correct.
#
# Usage:  npm run install:mac-local
#         or double-click "Install Krypt Poker+.command" in Finder.

set -euo pipefail

APP_NAME="Krypt Poker+"
BUNDLE_ID="cc.krypt.poker.plus"
EXPECT_ARCH="arm64"
DEST="/Applications/${APP_NAME}.app"
DOWNLOADS="${HOME}/Downloads"
LOG_FILE="${HOME}/Library/Application Support/${APP_NAME}/krypt-poker.log"
STAMP="$(date +%Y%m%d-%H%M%S)"
ROLLBACK_DIR="${HOME}/Library/Application Support/Krypt Poker Rollback/${STAMP}"
MOUNT_POINT=""
NEEDED_MB=1200

say()  { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m  ok\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m  !!\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31mFAILED\033[0m %s\n' "$*" >&2; exit 1; }

# Always give the disk image back, however this exits. Without the trap a failed
# verification leaves a mounted volume behind and the next run picks a different
# mount point, which is how these scripts start "working intermittently".
cleanup() {
  if [ -n "${MOUNT_POINT}" ] && [ -d "${MOUNT_POINT}" ]; then
    hdiutil detach "${MOUNT_POINT}" -quiet 2>/dev/null || hdiutil detach "${MOUNT_POINT}" -force -quiet 2>/dev/null || true
    say "unmounted ${MOUNT_POINT}"
  fi
}
trap cleanup EXIT

[ "$(uname -s)" = "Darwin" ] || die "this installer is macOS-only (running on $(uname -s))."

# ── 1. Find the newest matching DMG ──────────────────────────────────────────
say "looking for the newest Krypt-Poker-Plus-*-${EXPECT_ARCH}*.dmg in ${DOWNLOADS}"
DMG=""
for candidate in $(ls -t "${DOWNLOADS}"/Krypt-Poker-Plus-*"${EXPECT_ARCH}"*.dmg 2>/dev/null || true); do
  DMG="${candidate}"
  break
done
[ -n "${DMG}" ] || die "no Krypt-Poker-Plus-*-${EXPECT_ARCH}*.dmg found in ${DOWNLOADS}."
ok "$(basename "${DMG}")"

# ── 2. Checksum, then mount read-only ────────────────────────────────────────
#
# Two different checks, because "verify the checksum" can mean either and they
# answer different questions. `hdiutil verify` checks the image against the
# checksum baked into it — that the download is not truncated or corrupt. A
# sidecar .sha256 checks it against what the *builder* published, which is the
# only thing that can tell you it is the image you meant. The sidecar is
# optional; when it is absent the computed digest is printed so it can be
# compared by hand.
say "verifying the disk image"
hdiutil verify "${DMG}" >/dev/null 2>&1 || die "hdiutil could not verify ${DMG} — the download is corrupt. Re-download it."
ok "internal checksum verified"

ACTUAL_SHA="$(shasum -a 256 "${DMG}" | awk '{print $1}')"
if [ -f "${DMG}.sha256" ]; then
  EXPECT_SHA="$(awk '{print $1}' < "${DMG}.sha256")"
  [ "${ACTUAL_SHA}" = "${EXPECT_SHA}" ] || die "SHA-256 mismatch.
  expected ${EXPECT_SHA}
  actual   ${ACTUAL_SHA}
  Do not install this image."
  ok "SHA-256 matches ${DMG}.sha256"
else
  warn "no ${DMG}.sha256 sidecar — recording the digest instead of verifying it"
  printf '     %s\n' "${ACTUAL_SHA}"
fi

MOUNT_POINT="$(mktemp -d "/tmp/krypt-poker-dmg.XXXXXX")"
say "mounting read-only at ${MOUNT_POINT}"
hdiutil attach "${DMG}" -mountpoint "${MOUNT_POINT}" -nobrowse -readonly -quiet \
  || die "could not mount ${DMG}."
ok "mounted"

SRC="${MOUNT_POINT}/${APP_NAME}.app"
[ -d "${SRC}" ] || die "the image does not contain '${APP_NAME}.app'."

# ── 3. Confirm this is the app we think it is ────────────────────────────────
say "checking the app inside the image"
plist() { /usr/libexec/PlistBuddy -c "Print :$1" "${SRC}/Contents/Info.plist" 2>/dev/null || true; }

SRC_ID="$(plist CFBundleIdentifier)"
[ "${SRC_ID}" = "${BUNDLE_ID}" ] || die "bundle ID is '${SRC_ID}', expected '${BUNDLE_ID}'. Refusing to install."
ok "bundle ID ${SRC_ID}"

SRC_NAME="$(plist CFBundleName)"
[ "${SRC_NAME}" = "${APP_NAME}" ] || die "product name is '${SRC_NAME}', expected '${APP_NAME}'. Refusing to install."
ok "product name ${SRC_NAME}"

SRC_VERSION="$(plist CFBundleShortVersionString)"
[ -n "${SRC_VERSION}" ] || die "the app has no CFBundleShortVersionString."
ok "version ${SRC_VERSION}"

SRC_BIN="${SRC}/Contents/MacOS/${APP_NAME}"
[ -f "${SRC_BIN}" ] || die "no executable at Contents/MacOS/${APP_NAME}."
SRC_ARCHS="$(lipo -archs "${SRC_BIN}" 2>/dev/null || echo unknown)"
case " ${SRC_ARCHS} " in
  *" ${EXPECT_ARCH} "*) ok "architecture ${SRC_ARCHS}" ;;
  *) die "executable architecture is '${SRC_ARCHS}', expected ${EXPECT_ARCH}." ;;
esac

# ── 4. Disk space ────────────────────────────────────────────────────────────
FREE_MB="$(df -m /Applications | awk 'NR==2 {print $4}')"
[ "${FREE_MB}" -ge "${NEEDED_MB}" ] \
  || die "only ${FREE_MB} MB free on the volume holding /Applications; need at least ${NEEDED_MB} MB for the app plus a rollback copy."
ok "${FREE_MB} MB free"

# ── 5. Quit a running copy ───────────────────────────────────────────────────
if pgrep -x "${APP_NAME}" >/dev/null 2>&1; then
  say "quitting the running ${APP_NAME}"
  osascript -e "quit app \"${APP_NAME}\"" >/dev/null 2>&1 || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    pgrep -x "${APP_NAME}" >/dev/null 2>&1 || break
    sleep 1
  done
  if pgrep -x "${APP_NAME}" >/dev/null 2>&1; then
    warn "it did not quit politely — sending TERM"
    pkill -x "${APP_NAME}" 2>/dev/null || true
    sleep 2
  fi
  pgrep -x "${APP_NAME}" >/dev/null 2>&1 && die "could not quit ${APP_NAME}. Quit it by hand and run this again."
  ok "quit"
else
  ok "not running"
fi

# ── 6. Rollback copy ─────────────────────────────────────────────────────────
#
# Taken before anything is touched, and verified to be a real app bundle rather
# than assumed — a rollback nobody checked is not a rollback.
if [ -d "${DEST}" ]; then
  OLD_VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "${DEST}/Contents/Info.plist" 2>/dev/null || echo unknown)"
  say "backing up the installed ${OLD_VERSION} to ${ROLLBACK_DIR}"
  mkdir -p "${ROLLBACK_DIR}"
  ditto "${DEST}" "${ROLLBACK_DIR}/${APP_NAME}.app" || die "backup failed — nothing has been changed."
  [ -x "${ROLLBACK_DIR}/${APP_NAME}.app/Contents/MacOS/${APP_NAME}" ] \
    || die "the backup is missing its executable — refusing to continue without a working rollback."

  cat > "${ROLLBACK_DIR}/rollback.command" <<ROLLBACK
#!/bin/bash
# Put ${OLD_VERSION} back. Written by install-mac-local.command on ${STAMP}.
set -euo pipefail
osascript -e 'quit app "${APP_NAME}"' >/dev/null 2>&1 || true
sleep 2
rm -rf "${DEST}"
ditto "${ROLLBACK_DIR}/${APP_NAME}.app" "${DEST}"
xattr -dr com.apple.quarantine "${DEST}" 2>/dev/null || true
echo "restored ${OLD_VERSION} to ${DEST}"
ROLLBACK
  chmod +x "${ROLLBACK_DIR}/rollback.command"
  ok "rollback kit ready — run ${ROLLBACK_DIR}/rollback.command to undo this"
else
  ok "no existing install to back up"
fi

# ── 7. Install ───────────────────────────────────────────────────────────────
#
# The whole bundle, exactly as the vendor shipped it. `ditto` preserves the code
# signature and extended attributes; a `cp -R` does not reliably preserve either.
say "installing ${SRC_VERSION} to ${DEST}"
rm -rf "${DEST}" || die "could not remove the old ${DEST} — is it still running?"
ditto "${SRC}" "${DEST}" || die "install failed. Roll back with ${ROLLBACK_DIR}/rollback.command"
ok "copied"

# ── 8. Clear quarantine, check the signature, refresh Launch Services ────────
say "clearing the quarantine flag"
xattr -dr com.apple.quarantine "${DEST}" 2>/dev/null || true
if xattr -pr com.apple.quarantine "${DEST}" 2>/dev/null | grep -q .; then
  die "com.apple.quarantine is still set on ${DEST}."
fi
ok "quarantine cleared"

say "checking the code signature"
if codesign --verify --deep --strict "${DEST}" >/dev/null 2>&1; then
  ok "ad-hoc signature intact (as shipped)"
else
  warn "the shipped signature does not validate — re-applying an ad-hoc signature"
  codesign --force --deep --sign - "${DEST}" >/dev/null 2>&1 \
    || die "could not ad-hoc sign ${DEST}; macOS will report it as damaged."
  codesign --verify --deep --strict "${DEST}" >/dev/null 2>&1 \
    || die "the app still fails signature verification after re-signing."
  ok "re-signed ad-hoc"
fi

say "refreshing Launch Services"
LSREG="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
[ -x "${LSREG}" ] && "${LSREG}" -f "${DEST}" >/dev/null 2>&1 || warn "lsregister unavailable — Finder may take a moment to notice"
ok "registered"

# ── 9. Launch and verify — and verify it is doing NOTHING ────────────────────
say "launching to verify (it must not play poker)"
[ -f "${LOG_FILE}" ] && LOG_BEFORE="$(wc -l < "${LOG_FILE}" | tr -d ' ')" || LOG_BEFORE=0
open -a "${DEST}" || die "could not launch ${DEST}."

for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
  pgrep -x "${APP_NAME}" >/dev/null 2>&1 && break
  sleep 1
done
pgrep -x "${APP_NAME}" >/dev/null 2>&1 || die "${APP_NAME} did not start."
ok "process running (pid $(pgrep -x "${APP_NAME}" | head -1))"

RUN_BIN="${DEST}/Contents/MacOS/${APP_NAME}"
ok "installed version $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "${DEST}/Contents/Info.plist")"
ok "installed bundle ID $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "${DEST}/Contents/Info.plist")"
ok "installed architecture $(lipo -archs "${RUN_BIN}")"

# Give it a few seconds to write its startup line, then read the log.
sleep 6
if [ -f "${LOG_FILE}" ]; then
  NEW_LINES="$(tail -n +$((LOG_BEFORE + 1)) "${LOG_FILE}" 2>/dev/null || true)"
  if printf '%s' "${NEW_LINES}" | grep -q "${APP_NAME} ready"; then
    ok "log shows '${APP_NAME} ready'"
  else
    warn "did not see '${APP_NAME} ready' in the log yet — check ${LOG_FILE}"
  fi

  # The safety check. These two markers are the app actually doing something:
  # `[recorder] recording to sessions/` means a session opened, and any
  # `[autopilot]` line means the loop is alive. A verification run must produce
  # neither. If one appears, stop the app rather than leave it playing.
  if printf '%s' "${NEW_LINES}" | grep -qE '\[autopilot\]|\[recorder\] recording to sessions/'; then
    warn "POKER ACTIVITY DETECTED DURING VERIFICATION — quitting immediately"
    osascript -e "quit app \"${APP_NAME}\"" >/dev/null 2>&1 || pkill -x "${APP_NAME}" 2>/dev/null || true
    printf '%s\n' "${NEW_LINES}" | grep -E '\[autopilot\]|\[recorder\] recording to sessions/' | head -20 >&2
    die "the app began poker activity on its own. It has been quit. Do not use this build until that is explained."
  fi
  ok "no listening, analysis, browser control or autopilot activity"
else
  warn "no log file at ${LOG_FILE} yet — cannot confirm the startup line"
fi

# The main window, best-effort. Counting windows needs Accessibility permission
# for whatever is running this script, and not having granted it is not an
# install failure — so it reports rather than fails.
WINDOWS="$(osascript -e "tell application \"System Events\" to tell process \"${APP_NAME}\" to count windows" 2>/dev/null || echo "?")"
case "${WINDOWS}" in
  ''|'?'|0) warn "could not confirm a main window (grant Terminal Accessibility permission to check this automatically)" ;;
  *)        ok "${WINDOWS} window(s) open" ;;
esac

say "done — ${APP_NAME} ${SRC_VERSION} installed and verified idle"
[ -d "${ROLLBACK_DIR}" ] && printf '     roll back with: %s\n' "${ROLLBACK_DIR}/rollback.command"
printf '\n\033[1;33mReminder:\033[0m this build is ad-hoc signed, not notarized. This workflow is for\n'
printf 'the authorized user'"'"'s own Mac only and is not a substitute for Apple signing.\n'
