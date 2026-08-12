/**
 * Ad-hoc sign the macOS bundle once electron-builder has laid it down.
 *
 * The fuses are NOT set here — electron-builder 26 does that itself from the
 * `build.electronFuses` block in package.json, and it also injects the asar
 * header hash into the executable as a Windows resource. That injection is the
 * whole reason the integrity fuse works now: the previous hook flipped the fuse
 * by hand on electron-builder 24, which never wrote the resource, so a packaged
 * build died on launch with `FindResource failed` before it could log a line.
 *
 * What is left is the macOS problem, which is not a warning but a refusal.
 *
 * An unsigned arm64 binary is not "from an unidentified developer" — Apple
 * Silicon requires a signature to load at all, so macOS reports the download as
 * *damaged* and offers only Move to Bin. There is no right-click-Open past it.
 * An ad-hoc signature (`codesign --sign -`) needs no certificate and no Apple
 * account, and turns that into the ordinary dismissable Gatekeeper prompt.
 *
 * Order matters and is handled for us: electron-builder applies fuses before
 * calling this hook, and its own signing step runs after it returns — so a
 * build that ever gets a real certificate signs a binary whose fuses are
 * already set, rather than invalidating the signature by flipping them after.
 *
 * Skipped when a real certificate is configured: signing ad-hoc over a proper
 * identity would throw away the thing worth having.
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;

  if (process.env.CSC_LINK || process.env.CSC_NAME) {
    console.log('  • real signing identity present — leaving the bundle for electron-builder');
    return;
  }

  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  try {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
    console.log(`  • ad-hoc signed ${path.basename(appPath)} (no certificate — Gatekeeper will still prompt)`);
  } catch (err) {
    // Not fatal. A build that ships unsigned is worse on arm64 than one that
    // does not, but failing the whole release over it would be worse still —
    // and on a Windows or Linux runner `codesign` does not exist at all.
    console.warn(`  • could not ad-hoc sign: ${err.message}`);
  }
};
