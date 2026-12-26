// NEEO Revived (Dec 23): the remotes named in the add-on's fw_remote option, and which firmware build each is offered.
// data/brain/fw-remote holds "<address> <serial> [<build>]" entries separated by commas. The build word is optional:
// without it a remote gets the build of fw_build (kc1). brain.js serves firmware by these entries (and checks the
// serial each address last reported); room.js turns on the docked screen and the live camera for a remote whose entry
// names a build that has them (kc2).
import { readFileSync } from 'node:fs';
import { dockHeld } from './dock.js';

const FILE = new URL('../data/brain/fw-remote', import.meta.url);
const BUILD = /^kc\d+$/;
let cache = { at: 0, list: [] };

/** [{ ip, serial, build|null }], read again every 5 s. */
export function fwEntries(t = Date.now()) {
  if (t - cache.at < 5000) return cache.list;
  let s = '';
  try { s = readFileSync(FILE, 'utf8'); } catch { /* none */ }
  const list = s.split(/[,;\n]/).map((e) => e.trim().split(/\s+/))
    .filter((e) => (e.length === 2 || e.length === 3) && /^\d+\.\d+\.\d+\.\d+$/.test(e[0]) && /^\d{6,20}$/.test(e[1]) && (e.length === 2 || BUILD.test(e[2])))
    .map(([ip, serial, build]) => ({ ip, serial, build: build ?? null }));
  cache = { at: t, list };
  return list;
}
/** Tests: read the file again at the next call. */
export const remotesReload = () => { cache.at = 0; };
const norm = (ip) => String(ip ?? '').replace(/^::ffff:/, '');
/** The build word an address's entry names, or null (none named, or not listed). */
export const buildOf = (ip) => fwEntries().find((e) => e.ip === norm(ip))?.build ?? null;
/** Builds with the docked screen (v18's P40-P42) and the live picture (v15 / v16's P32-P35). */
// live: 'copy' (v15 to v19: each frame copied over the stored picture; above 288 x 216 the whole screen wobbles,
// upstream's device tests 23 Dec) or 'swap' (v20: the frame swapped in, full size is steady)
const FEATURES = { kc2: { dock: true, live: 'copy' }, kc3: { dock: true, live: 'swap', selfInstall: true } };
export const hasDock = (ip) => !!FEATURES[buildOf(ip)]?.dock && !dockHeld(norm(ip));
export const hasLive = (ip) => !!FEATURES[buildOf(ip)]?.live;
export const liveMode = (ip) => FEATURES[buildOf(ip)]?.live ?? null;
export const buildFeatures = (b) => FEATURES[b] ?? {};
