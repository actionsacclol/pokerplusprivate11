/**
 * Carrying a user's data across the rename.
 *
 * Electron derives `userData` from the product name, so "Krypt Poker" became
 * "Krypt Poker+" and every file the app has ever written moved out from under
 * it: settings, the card book, the hand history. Nothing is lost — it is
 * sitting in the old folder — but an app that comes up with an empty username,
 * a default autopilot config and no history looks broken, and the user has no
 * way to know why.
 *
 * So it is copied once, on the first boot that finds a new folder with no
 * settings in it and an old folder that has them. Copied rather than moved: if
 * anything here is wrong, the original is still there to go back to, and the
 * old build still runs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { logger } from './logger';

/** Files worth carrying over. Caches and browser profiles are not. */
const CARRY = ['settings.json', 'card-book.json', 'card-book-seed-rejected', 'hands.json'];

/** Product names this app has shipped under, newest last. */
const FORMER_NAMES = ['Krypt Poker'];

export function migrateUserData(): void {
  const target = app.getPath('userData');

  // Already set up here. Never touch a folder that has been used — a second
  // copy over a live install is how you lose the settings you meant to save.
  if (fs.existsSync(path.join(target, 'settings.json'))) return;

  const parent = path.dirname(target);
  for (const name of FORMER_NAMES) {
    const source = path.join(parent, name);
    if (source === target || !fs.existsSync(path.join(source, 'settings.json'))) continue;

    let carried = 0;
    for (const file of CARRY) {
      const from = path.join(source, file);
      const to = path.join(target, file);
      try {
        if (!fs.existsSync(from) || fs.existsSync(to)) continue;
        fs.mkdirSync(target, { recursive: true });
        fs.copyFileSync(from, to);
        carried++;
      } catch (err) {
        logger.warn(`[migrate] could not carry ${file}: ${(err as Error).message}`);
      }
    }

    if (carried > 0) {
      logger.info(`[migrate] carried ${carried} file(s) over from "${name}" — the original folder is untouched`);
    }
    return;
  }
}
