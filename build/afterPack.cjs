/**
 * Two things once the app directory exists, in this order: blow the Electron
 * fuses, then ad-hoc sign the macOS bundle.
 *
 * ## Why the fuses are flipped here and not in package.json
 *
 * They used to be declared in `build.electronFuses`, which let electron-builder
 * 26 flip them natively. On macOS that path also triggers electron-builder's
 * own re-sign of the app *after* flipping — and with no certificate that resign
 * dies ("empty password will be used for code signing" → "not a file"), taking
 * the whole mac build down in CI. Flipping the fuses by hand here, before the
 * ad-hoc signature, sidesteps that resign entirely and keeps the order correct:
 * flipping a fuse rewrites the binary and invalidates any signature over it, so
 * the signing has to come second.
 *
 * ## The fuses
 *
 * Fuses are bytes in the Electron binary that switch off capabilities the
 * runtime would otherwise always have. They are the only part of the hardening
 * layer application code cannot be talked out of, because the check happens
 * inside Electron before `main.js` (the bytecode loader) is read. The big one is
 * `RunAsNode`: without it, `ELECTRON_RUN_AS_NODE=1 "Krypt Poker+.exe" any.js` is
 * a Node REPL with our name on it and full access to everything in the asar —
 * every runtime guard bypassed by never running the code that contains them.
 *
 * `enableEmbeddedAsarIntegrityValidation` is the odd one out and stays OFF
 * unless a real certificate is present, for two independent reasons: on Windows
 * the runtime would demand an integrity hash resource that only a signed build
 * writes (turning it on unsigned makes the app die on launch with
 * `FindResource failed`), and on macOS an ad-hoc signature is not enough to make
 * a validation failure a warning rather than a bundle that refuses to start. So
 * the other fuses carry the load; when a certificate is configured later, this
 * one turns on for free.
 *
 * ## macOS ad-hoc signing
 *
 * On Apple Silicon an unsigned binary is refused by the kernel outright — the
 * download is reported as "damaged", with no right-click-Open past it. An ad-hoc
 * signature (`codesign --sign -`) needs no certificate and turns that into the
 * ordinary dismissable Gatekeeper prompt. Skipped when a real certificate is
 * configured, since electron-builder's own signing is then doing it properly.
 */

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function afterPack(context) {
  await blowFuses(context);
  await adHocSignMac(context);
};

/** Where the Electron executable ended up, per platform. */
function electronBinary(context) {
  const name = context.packager.appInfo.productFilename;
  switch (context.electronPlatformName) {
    case 'darwin':
      return path.join(context.appOutDir, `${name}.app`, 'Contents', 'MacOS', name);
    case 'win32':
      return path.join(context.appOutDir, `${name}.exe`);
    default:
      return path.join(context.appOutDir, context.packager.executableName);
  }
}

async function blowFuses(context) {
  // Lazily required so a build that never reaches this hook cannot fail on a
  // missing dev dependency.
  const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

  const binary = electronBinary(context);
  if (!fs.existsSync(binary)) {
    // Loud, not fatal: an installer with default fuses still works; one that
    // failed to build helps nobody. But this must never pass unnoticed.
    console.warn(`  • no Electron binary at ${binary} — fuses NOT set`);
    return;
  }

  const canValidateAsar =
    context.electronPlatformName === 'darwin' && !!(process.env.CSC_LINK || process.env.CSC_NAME);

  try {
    await flipFuses(binary, {
      version: FuseVersion.V1,
      resetAdHocDarwinSignature: context.electronPlatformName === 'darwin',
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
      [FuseV1Options.EnableCookieEncryption]: true,
      ...(canValidateAsar ? { [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true } : {}),
    });
    console.log(
      `  • fuses set on ${path.basename(binary)}: run-as-node off, inspect off, NODE_OPTIONS off, ` +
        `asar-only on${canValidateAsar ? ', asar integrity on' : ''}`,
    );
  } catch (err) {
    console.warn(`  • could not set the Electron fuses: ${err.message}`);
    console.warn('  • this build will ship with Electron’s defaults — run-as-node and --inspect work');
  }
}

async function adHocSignMac(context) {
  if (context.electronPlatformName !== 'darwin') return;

  if (process.env.CSC_LINK || process.env.CSC_NAME) {
    console.log('  • a signing certificate is configured — leaving the signature to electron-builder');
    return;
  }

  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  if (!fs.existsSync(appPath)) {
    console.warn(`  • no bundle at ${appPath} — nothing to sign`);
    return;
  }

  try {
    // --deep reaches the nested Electron Framework and helper apps in one pass,
    // which is all an ad-hoc signature needs. --force replaces the signature the
    // fuse flip just invalidated.
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
    console.log(`  • ad-hoc signed ${path.basename(appPath)} (no certificate — Gatekeeper will still prompt)`);
  } catch (err) {
    console.warn(`  • could not ad-hoc sign: ${err.message}`);
    console.warn('  • the arm64 build will be refused by macOS as "damaged" — see the release notes');
  }
}
