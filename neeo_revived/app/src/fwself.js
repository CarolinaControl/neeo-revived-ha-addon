// Firmware that installs itself on the dock (NEEO Revived, Dec 26; after upstream danieledge/neeo's fwauto.js, 21-24 Dec,
// cut down to its automatic dock path and made for several remotes).
//
// The remote takes NEEO's own update path when the version it is offered differs from the one compiled into its app:
// download, a flag, a restart, the bootloader installs the app (stock recovery and bootloader, never touched). This
// module decides WHEN that happens, per remote:
//  - Its running version is the `appversion` of its last start (gui_xml with ?serial). Its running BUILD is kept in
//    data/brain/fw-self.json: recorded when a start reports the version of the build it was offered (kc1 and kc2 both
//    say 0.53.8: the build its fw_remote entry named then), or the build an install here just finished.
//  - Its target build is its fw_remote entry's word. A build with its own version (FW_VERSIONS: kc3 on) can install by
//    itself, from a running build that carries upstream's v14 (the whole-image download: kc2 on).
//  - Every guidata's <version tr2version> says the RUNNING version, and every manifest the running build's version and
//    crc (else the remote's start-up check downloads the app at every start: upstream, 21 Dec 21:15)...
//  - ...except in one guidata answer, when an install is due: the remote sits on its dock (polls going on for 2 minutes,
//    none more than 45 s apart, no key for 150 s), nothing heavy (a layout, a picture) went to it for a minute, the
//    versions differ, the target's files pass the checks, and no limit is hit. That answer carries the target version;
//    for the next 10 minutes (the window) the manifest and image files are the target's.
//  - At most one try per 30 minutes and 3 a day per build; a failure (a second whole app download in one window, or no
//    start with the target version within 30 minutes) holds that build back for 24 h and asks the remote to reload.
//  - Builds with version 0.53.8 (kc1, kc2) keep the hand install: their files are served as before (the remote's start
//    downloads them; POWER + MUTE, OK installs).
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { FW_VERSIONS, buildVersion, goodVersion } from './fwpatch.js';

export const DOCK_SPAN = 120_000, DOCK_GAP = 45_000, QUIET = 150_000, BUSY_MS = 60_000;
export const SETTLE = 3 * 60_000; // Dec 28: a 0.53.8 start without a new app fetch for this long: it runs its entry's build
export const WINDOW = 10 * 60_000, GRACE = 20 * 60_000, RETRY = 30 * 60_000, PER_DAY = 3, FAIL_HOLD = 24 * 3600_000;
const STOCK_V = '0.53.8';
/** Builds whose running copy can take a whole-image update (upstream's v14: P29-P31). */
const V14 = new Set(['kc2', 'kc3']);

export function createFwSelf({ file = null, now = () => Date.now(), log = () => {}, servable = () => null, enabled = () => true } = {}) {
  // Dec 26 (0.8.55): brain.js passes a URL; `${file}.tmp` made that a file:// string, so nothing was ever saved
  if (file instanceof URL) file = fileURLToPath(file);
  let st = {};
  if (file) try { st = JSON.parse(readFileSync(file, 'utf8')); } catch { /* none yet */ }
  const save = () => { if (!file) return; try { writeFileSync(`${file}.tmp`, JSON.stringify(st)); renameSync(`${file}.tmp`, file); } catch { /* read-only */ } };
  const live = new Map(); // ip -> { polls: [], lastAction, heavyAt }
  const norm = (ip) => String(ip ?? '').replace(/^::ffff:/, '') || null;
  const R = (ip) => (st[ip] ??= { running: null, v: null, serial: null, armed: null, tries: [], failed: [], done: null, reloadDue: false });
  const L = (ip) => { if (!live.has(ip)) live.set(ip, { polls: [], lastAction: 0, heavyAt: 0 }); return live.get(ip); };
  const hash = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 16);
  const armed = (r, t) => !!r.armed && t - r.armed.at < WINDOW;

  function docked(ip, t = now()) {
    const l = L(ip), since = Math.max(l.lastAction, t - 10 * 60_000), p = l.polls.filter((x) => x >= since);
    if (p.length < 3 || t - p[p.length - 1] > DOCK_GAP || t - l.lastAction < QUIET) return false;
    let first = 0;
    for (let i = 1; i < p.length; i++) if (p[i] - p[i - 1] > DOCK_GAP) first = i;
    return p.length - first >= 3 && p[p.length - 1] - p[first] >= DOCK_SPAN;
  }
  /** Why `target` would not install by itself on `ip` now, or null. */
  function blocked(ip, target, t = now()) {
    const r = R(ip), want = buildVersion(target);
    if (!enabled()) return 'switched off (fw_self_install)';
    if (!target || !Object.hasOwn(FW_VERSIONS, target)) return `${target ?? 'no build'} has no version of its own: install it by hand`;
    if (!r.running) return 'the build it runs is not known yet (it is recorded at its next start)';
    if (r.running === target) return 'it runs this build';
    if (!V14.has(r.running)) return `it runs ${r.running}, which cannot take a whole-image update: install ${target} by hand`;
    if (want === r.v) return 'it already reports this version';
    if (armed(r, t)) return 'an install is under way';
    r.tries = r.tries.filter((x) => t - x.at < 86_400_000);
    const mine = r.tries.filter((x) => x.build === target);
    if (mine.length >= PER_DAY) return `tried ${PER_DAY} times today`;
    if (mine.length && t - mine[mine.length - 1].at < RETRY) return 'tried less than 30 minutes ago';
    const bad = r.failed.find((x) => x.build === target && t - x.at < FAIL_HOLD);
    if (bad) return `its last install failed (${bad.why}): not again before ${new Date(bad.at + FAIL_HOLD).toISOString()}`;
    if (!docked(ip, t)) return 'waiting for it to sit on its dock';
    if (t - L(ip).heavyAt < BUSY_MS) return 'a layout or picture went to it in the last minute';
    const no = servable(target); if (no) return no;
    return null;
  }
  function fail(ip, why, t = now()) {
    const r = R(ip);
    if (!r.armed) return;
    log(`FIRMWARE INSTALL FAILED on ${ip}: ${r.armed.build} (${r.armed.v}): ${why}. Window closed (the manifest says its running ${r.running} again); ${r.armed.build} is not offered by itself again for 24 h.`);
    r.failed = [...r.failed.filter((x) => t - x.at < FAIL_HOLD), { build: r.armed.build, v: r.armed.v, why, at: t }];
    r.armed = null; r.reloadDue = true; save();
  }
  let said = new Map();
  const sayOnce = (ip, l) => { if (said.get(ip) !== l) { said.set(ip, l); log(l); } };

  return {
    docked, blocked,
    running: (ip) => R(norm(ip)).running,
    state: (ip) => ({ ...R(norm(ip)), docked: docked(norm(ip)), armedNow: armed(R(norm(ip)), now()) }),
    poll(ip, t = now()) {
      ip = norm(ip); const l = L(ip); l.polls.push(t); while (l.polls.length && t - l.polls[0] > 10 * 60_000) l.polls.shift();
      const r = st[ip]; if (r?.armed && t - r.armed.at > WINDOW + GRACE) fail(ip, `no start with ${r.armed.v} within ${(WINDOW + GRACE) / 60_000} minutes`, t);
      if (r?.pending && t - r.pending.at >= SETTLE) {
        const was = r.running; r.running = r.pending.build; r.pending = null; save();
        log(`firmware ${ip}: runs ${r.running} (started with 0.53.8 and did not fetch ${r.running}'s app image again; was ${was})`);
      }
    },
    action(ip, t = now()) { L(norm(ip)).lastAction = t; },
    heavy(ip, t = now()) { L(norm(ip)).heavyAt = t; },
    /** A start: gui_xml with ?serial and ?appversion. `offered`: the build its entry names. Returns the build it now
     *  runs when an install here just finished, else null. */
    start(ip, v, serial, offered, t = now()) {
      ip = norm(ip);
      if (!ip || !goodVersion(v) || !serial) return null;
      const r = R(ip);
      if (r.serial && r.serial !== hash(serial)) { log(`firmware ${ip}: another remote (serial) now starts from this address: its record starts again`); st[ip] = null; return this.start(ip, v, serial, offered, t); }
      r.serial ??= hash(serial);
      const was = r.running; r.v = v;
      let finished = null;
      if (r.armed && v === r.armed.v) {
        finished = r.armed.build; r.running = finished; r.done = { build: finished, v, at: t }; r.armed = null;
        log(`firmware ${ip}: INSTALLED ${finished} by itself (the remote starts with ${v})`);
      } else if (r.running && buildVersion(r.running) === v) {
        // Dec 28: kc1 and kc2 both say 0.53.8. A start while its entry names another 0.53.8 build may follow a hand
        // install: if the remote then does not fetch the app image again (its start-up check would, on the old build),
        // it runs the entry's build (settled in poll())
        if (offered && offered !== r.running && v === STOCK_V && buildVersion(offered) === STOCK_V) {
          r.pending = { build: offered, at: t };
          log(`firmware ${ip}: starts with ${v}, recorded ${r.running}, offered ${offered}: ${offered} if it does not fetch the app image in ${SETTLE / 60_000} minutes`);
        }
      }
      else if (offered && buildVersion(offered) === v) { r.running = offered; }
      else if (v === STOCK_V && r.running && buildVersion(r.running) !== STOCK_V) r.running = null; // back on a 0.53.8 build we cannot tell
      else if (!r.running || buildVersion(r.running) !== v) r.running = Object.keys(FW_VERSIONS).find((b) => FW_VERSIONS[b] === v) ?? null;
      if (was !== r.running) log(`firmware ${ip}: runs ${r.running ?? `an unknown ${v} build`} (app version ${v}${was ? `, was ${was}` : ''})`);
      save();
      return finished;
    },
    /** guidata's tr2version for `ip`, or null to leave the brain's: the running version, or once, the target's (the trigger). */
    tr2version(ip, target, t = now()) {
      ip = norm(ip); const r = R(ip);
      if (armed(r, t)) return r.v;
      const why = blocked(ip, target, t);
      if (why) {
        if (target && Object.hasOwn(FW_VERSIONS, target) && r.running !== target) sayOnce(ip, `firmware ${ip}: ${target} not installing by itself yet: ${why}`);
        return goodVersion(r.v) && r.v !== STOCK_V ? r.v : null;
      }
      const want = buildVersion(target);
      r.armed = { build: target, v: want, at: t, appGets: 0 }; r.tries.push({ build: target, at: t }); save();
      log(`firmware ${ip}: on its dock, runs ${r.running} (${r.v}): offering ${target} (${want}) to install by itself; the manifest offers it for ${WINDOW / 60_000} minutes`);
      return want;
    },
    /** Which build's files a firmware request from `ip` gets, and the manifest's <v>: { build|null (the brain's stock), v }. */
    plan(ip, target, t = now()) {
      ip = norm(ip); const r = st[ip];
      if (r && armed(r, t)) return { build: r.armed.build, v: r.armed.v };
      // 0.53.8 targets on a 0.53.8 remote: the hand install, served as before (the entry's build)
      if (buildVersion(target) === STOCK_V && (!r?.running || buildVersion(r.running) === STOCK_V)) return { build: target, v: STOCK_V };
      if (r?.running) return { build: r.running, v: buildVersion(r.running) };
      return { build: null, v: STOCK_V };
    },
    /** The whole app image went to `ip`; a second one in a window means the first did not install. */
    appFetched(ip, t = now()) {
      ip = norm(ip); const r = st[ip];
      if (r?.pending) { log(`firmware ${ip}: fetched the app image again: still ${r.running} (${r.pending.build} not installed yet)`); r.pending = null; save(); }
      if (!r || !armed(r, t)) return;
      r.armed.appGets++; save();
      if (r.armed.appGets >= 2) fail(ip, `the app image was fetched ${r.armed.appGets} times in one window (the first did not install)`, t);
    },
    /** Once after a failure: push ReloadGUI() (the remote may sit on NEEO's update screens). */
    takeReload(ip) { ip = norm(ip); const r = st[ip]; if (!r?.reloadDue) return false; r.reloadDue = false; save(); return true; }
  };
}

/** guidata with its <version tr2version="…"> set to `v` (nothing else touched). */
export function withTr2version(xml, v) {
  if (!goodVersion(v)) return xml;
  return xml.replace(/(<version\b[^>]*\btr2version=")[^"]*(")/, `$1${v}$2`);
}
