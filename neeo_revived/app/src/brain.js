// Brain emulation for the real NEEO remote. The remote is pointed here with the real brain's overrideBrainHost.
// Every request it makes on :3000 (HTTP) and every datagram on :3201 (UDP, TriggerAction short URLs) is logged to
// data/brain/remote.log. data/brain/mode (read on every request, no restart needed) decides what it gets:
//   relay  everything passed through to the real brain, byte for byte (the default)
//   test   the brain's own screens plus a NOW PLAYING button and screen (src/nowplaying.js)
//   ours   our own interface (src/ui.js): gui_xml, guidata_xml, images and zz… actions answered here; anything else
//          (firmware manifest, checkAirkey, the remote's log uploads) still relayed
import http from 'node:http';
import dgram from 'node:dgram';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { NP_BUTTON, npScreen, npContent, npAction, npReset, npArt, npVisible } from './nowplaying.js';
import { to4zl, picKind } from './fourzl.js';
import { render, setCardLog } from './cards.js';
import { nativeFonts, uiPopups, uiGuiXml, uiGuidata, uiAction, uiReset, uiTheme, uiCurrent, uiOptions, setUiLog, uiFetchStart, uiFetched, uiWarm, uiStale, uiLost, GUI_LAYOUT, DOOR_SCREEN } from './ui.js';
import { bus, door } from './controller.js';
import { DOORBELL } from './config.js';
import { fwPatchWhich, fwGate, fwBody, loadPatched, FW_PATH, FW_BUILDS, FwRefused, CODE_PATCHES, ROM_CODE, parseManifest, checkStockFile, manifestWithVersion, buildVersion } from './fwpatch.js';
import { spawn } from 'node:child_process';
import { fwFontStyles, fwTestScreen } from './fwfont.js';
import { fwEntries, buildOf, hasDock } from './remotes.js';
import { dockAttrs, withDockAttrs } from './dock.js';
import { liveFrame, LIVE_RE } from './live.js';
import { feedFor } from './hasensors.js';
import { createPollStall } from './pollstall.js';
import { createFwSelf, withTr2version } from './fwself.js';
import { setFirmwareOf } from './hasensors.js';
import { dockHold } from './dock.js';
import { dockWokeAt } from './room.js';

// Dec 26 (upstream's pollstall.js): keys without polls = the remote's poll loop has stopped. After a wake from the docked
// screen (within 10 minutes) that holds the docked screen off for that remote (dock.js dockHold).
export const DOCK_STALL_WINDOW_MS = 10 * 60_000;
const stalls = new Map();
function stallFor(ip) {
  ip = String(ip ?? '').replace(/^::ffff:/, '');
  if (!stalls.has(ip)) stalls.set(ip, createPollStall({
    log: (l) => log(`${ip}: ${l}`),
    onStall: (st) => {
      feedFor(ip)?.stall(true);
      const woke = dockWokeAt(ip);
      if (!woke || st.lastPoll < woke || st.lastPoll - woke > DOCK_STALL_WINDOW_MS || !hasDock(ip)) return;
      try { dockHold(ip, `poll stall ${Math.round((st.lastPoll - woke) / 1000)} s after a wake from the docked screen (build ${buildOf(ip)})`); } catch (e) { log(`dock screen ${ip}: hold not written (${e.message})`); return; }
      log(`dock screen ${ip}: HELD OFF after that stall: its next gui_xml carries the stock dark dock and it is no longer sent to the docked screen. To have it back: delete data/brain/dock-screen-hold-${ip} and restart the remote`);
    },
    onBack: () => feedFor(ip)?.stall(false)
  }));
  return stalls.get(ip);
}

// Dec 26: firmware that installs itself on the dock (src/fwself.js), for a remote whose fw_remote entry names a build
// with its own version (kc3); its target is that word. Off with the add-on option fw_self_install false.
const fwSelf = createFwSelf({
  file: new URL('../data/brain/fw-self.json', import.meta.url),
  log: (l) => log(l),
  enabled: () => process.env.NEEO_FW_SELF !== 'off',
  servable: (b) => { try { const v = loadPatched(FW_BUILDS[b] ?? b).verify; return v?.passed ? null : `${b}'s build has not passed its checks`; } catch (e) { return `${b} is not built (${e.message})`; } }
});
const fwTarget = (ip) => (fwPinned(String(ip ?? '').replace(/^::ffff:/, '')) ? buildOf(ip) ?? fwPatchWhich() : null);
setFirmwareOf((ip) => fwSelf.running(ip));
export const fwSelfState = (ip) => fwSelf.state(ip);
export { lz4Block, to4zl } from './fourzl.js';

export const REAL_BRAIN = process.env.NEEO_BRAIN_IP ?? '172.24.20.103';
const LOG = new URL('../data/brain/remote.log', import.meta.url);
mkdirSync(new URL('../data/brain/', import.meta.url), { recursive: true });

// the airkey proves the remote belongs to this brain: keep it out of the log
const redact = (s) => s.replace(/(airkey=)[0-9a-fA-F]+/g, '$1…');
// NEEO Revived (Dec 22, from upstream b3f3349): size-based rotation, so the log files cannot fill the disk. A file over
// its limit becomes <name>.1 (the one before that is dropped): remote.log at 20 MB, guilogger.log at 5 MB.
const logSizes = new Map();
function appendRotating(file, text, max = 20 * 1024 * 1024) {
  let size = logSizes.get(file.href);
  if (size == null) { try { size = statSync(file).size; } catch { size = 0; } }
  if (size + text.length > max && size > 0) { try { renameSync(file, new URL(file.href + '.1')); } catch { /* not there */ } size = 0; }
  appendFileSync(file, text);
  logSizes.set(file.href, size + Buffer.byteLength(text));
}
export function log(line) {
  const l = `${new Date().toISOString()} ${redact(line)}`;
  console.log('[brain]', l.slice(25));
  try { appendRotating(LOG, l + '\n'); } catch { /* logging must never break the relay */ }
}

// The remote's HTTP client is minimal: each reply is buffered and sent with the brain's own headers and framing.
const seenHeaders = new Set();
// NEEO Revived (Dec 2026): the brain's last good answer to each GET (checkAirkey per airkey, the firmware manifest,
// ...) is kept in data/brain/relay-cache/, and given to the remote when the brain is away (restarting, unplugged,
// cable out, wrong address). Without it the remote's wake-up check fails, it falls back to the brain itself by name
// and stays on the brain's own screens until paired again. Log uploads are answered 200 when the brain is away.
const CACHE_DIR = new URL('../data/brain/relay-cache/', import.meta.url);
mkdirSync(CACHE_DIR, { recursive: true });
const cacheFile = (path) => new URL(createHash('sha1').update(path).digest('hex') + '.json', CACHE_DIR);
function cacheGet(path) {
  try { const o = JSON.parse(readFileSync(cacheFile(path), 'utf8')); return { ...o, body: Buffer.from(o.body, 'base64') }; } catch { return null; }
}
function cachePut(path, r, buf) {
  try { writeFileSync(cacheFile(path), JSON.stringify({ at: Date.now(), status: r.statusCode, statusMessage: r.statusMessage, rawHeaders: r.rawHeaders, body: buf.toString('base64') })); } catch {}
}
function answerAway(req, res, why) {
  const c = req.method === 'GET' ? cacheGet(req.url) : null;
  if (c) {
    const raw = [];
    for (let i = 0; i < c.rawHeaders.length; i += 2) { const lk = c.rawHeaders[i].toLowerCase(); if (lk !== 'keep-alive' && lk !== 'transfer-encoding' && lk !== 'content-length') raw.push(c.rawHeaders[i], c.rawHeaders[i + 1]); }
    raw.push('Content-Length', String(c.body.length));
    res.writeHead(c.status, c.statusMessage, raw); res.end(c.body);
    log(`http ${req.socket.remoteAddress} ${req.method} ${req.url} -> brain away (${why}): answered from the copy of ${new Date(c.at).toISOString()}`);
    return true;
  }
  if (req.method === 'POST' && req.url.startsWith('/guilogger/')) { res.writeHead(200, { 'Content-Length': '0' }).end(); log(`http ${req.socket.remoteAddress} POST ${req.url} -> brain away (${why}): log upload kept, 200`); return true; }
  return false;
}
function relayHttp(req, res, transform) {
  const t0 = Date.now();
  const cached = !transform && req.method === 'GET' && !!cacheGet(req.url);
  // keep a copy of the remote's own log uploads (POST /guilogger/...): they explain crashes and reboots
  if (req.method === 'POST' && req.url.startsWith('/guilogger/')) {
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', () => {
      const body = Buffer.concat(parts).toString('utf8');
      try { appendRotating(new URL('../data/brain/guilogger.log', import.meta.url), `--- ${new Date().toISOString()} ${req.url}\n${body}\n`, 5 * 1024 * 1024); } catch {}
      // NEEO Revived (Dec 2026): show what the remotes report (looking for battery level), one line, cut at 600 characters
      log(`guilog ${req.socket.remoteAddress} ${req.url}: ${body.replace(/\s+/g, ' ').slice(0, 600)}`);
    });
  }
  const sig = `${req.httpVersion} ${JSON.stringify(req.headers)}`;
  if (!seenHeaders.has(sig)) { seenHeaders.add(sig); log(`req headers ${req.socket.remoteAddress} HTTP/${sig}`); }
  // with a copy to fall back on, the remote is not kept waiting long for a brain that is away
  const up = http.request({ host: REAL_BRAIN, port: 3000, method: req.method, path: req.url, headers: { ...req.headers, host: `${REAL_BRAIN}:3000` }, timeout: cached ? 5000 : 20_000 }, (r) => {
    const parts = [];
    r.on('data', (c) => parts.push(c));
    r.on('end', () => {
      let buf = Buffer.concat(parts);
      if (!transform && r.statusCode >= 500 && answerAway(req, res, `brain answered ${r.statusCode}`)) return;
      if (!transform && req.method === 'GET' && r.statusCode >= 200 && r.statusCode < 300) cachePut(req.url, r, buf);
      // firmware patch only (transform is never set otherwise): the body may be swapped for one of the same length,
      // or the answer refused; the brain's headers are sent as they came
      if (transform) {
        try { buf = transform(buf, r); }
        catch (e) { log(`FW-PATCH REFUSED ${req.url}: ${e.message}. Answering 502, nothing was sent.`); if (!res.headersSent) res.writeHead(502).end(); else res.destroy(); return; }
      }
      // Repeat the brain's headers verbatim: same case, same order, same framing (chunked stays chunked, sent as one
      // chunk like nginx does). Node lowercases r.headers, and the remote's eCos HTTP parser appears to match header
      // names case-sensitively (it looped on gui_xml when it got "content-encoding: gzip").
      const raw = [];
      let chunked = false;
      for (let i = 0; i < r.rawHeaders.length; i += 2) {
        const k = r.rawHeaders[i], v = r.rawHeaders[i + 1], lk = k.toLowerCase();
        if (lk === 'keep-alive') continue;
        if (lk === 'transfer-encoding') { chunked = /chunked/i.test(v); }
        raw.push(k, v);
      }
      if (!chunked && !r.rawHeaders.some((k) => k.toLowerCase() === 'content-length')) raw.push('Content-Length', String(buf.length));
      res.writeHead(r.statusCode, r.statusMessage, raw);
      res.end(buf);
      log(`http ${req.socket.remoteAddress} ${req.method} ${req.url} -> ${r.statusCode} ${r.headers['content-type'] ?? ''} ${r.headers['content-encoding'] ?? ''} ${r.headers['transfer-encoding'] ?? ''} ${buf.length}B ${Date.now() - t0}ms`);
    });
  });
  up.on('timeout', () => up.destroy(new Error('timeout')));
  up.on('error', (e) => {
    if (!res.headersSent && !transform && answerAway(req, res, e.message)) return;
    log(`http ${req.socket.remoteAddress} ${req.method} ${req.url} -> relay error ${e.message}`);
    if (!res.headersSent) res.writeHead(502).end(); else res.destroy();
  });
  req.pipe(up);
}

// ── our own screens ─────────────────────────────────────────────────────────────────────────────────────────
const MODE = new URL('../data/brain/mode', import.meta.url);
const mode = () => { try { return readFileSync(MODE, 'utf8').trim(); } catch { return 'relay'; } };
const local = (req) => /^(::ffff:)?127\.|^::1$/.test(req.socket.remoteAddress ?? '');
setUiLog((l) => log(`ui ${l}`));
setCardLog((l) => log(`card ${l}`)); // round 12: the bytes `jpeg` and `rgb3` save, per picture

// Headers spelled exactly like the brain's nginx (the remote matches names case-sensitively)
const BASE_HEADERS = ['Server', 'nginx', 'Connection', 'keep-alive', 'Access-Control-Allow-Methods', 'POST, GET, PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers', 'Content-Type,Accept,X-Requested-With,Origin', 'Access-Control-Allow-Credentials', 'true'];
function send(res, type, body, extra = []) {
  res.writeHead(200, 'OK', ['Date', new Date().toUTCString(), 'Content-Type', type, 'Content-Length', String(body.length), ...extra, ...BASE_HEADERS]);
  res.end(body);
}
const notFound = (res) => res.writeHead(404, 'Not Found', ['Date', new Date().toUTCString(), 'Content-Type', 'text/html; charset=utf-8', 'Content-Length', '0', ...BASE_HEADERS]).end();

function fetchBrain(path, timeout = 20_000) {
  return new Promise((ok, fail) => {
    const r = http.get({ host: REAL_BRAIN, port: 3000, path, headers: { 'accept-encoding': 'gzip' }, timeout }, (u) => {
      const parts = [];
      u.on('data', (c) => parts.push(c));
      u.on('end', () => {
        const b = Buffer.concat(parts);
        if (u.statusCode !== 200) return fail(new Error(`brain ${u.statusCode}`));
        try { ok(/gzip/i.test(u.headers['content-encoding'] ?? '') ? gunzipSync(b) : b); } catch (e) { fail(e); }
      });
    });
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', fail);
  });
}

const argb = (hex) => '#FF' + hex.replace('#', '').slice(0, 6).toUpperCase();
const HOME_SCREEN = '6751176150464069632'; // the brain's Living Room screen (test mode's HOME and BACK)

// ── gui_xml in mode "ours" ───────────────────────────────────────────
/** The children of <doc>, as { name, id, xml }, without parsing anything inside them. */
export function topLevel(xml) {
  const open = xml.indexOf('<doc>');
  const close = xml.lastIndexOf('</doc>');
  if (open < 0 || close < 0) throw new Error('no <doc>');
  const items = [];
  let i = open + 5;
  while (i < close) {
    if (/\s/.test(xml[i])) { i++; continue; }
    if (xml.startsWith('<!--', i)) { i = xml.indexOf('-->', i) + 3; if (i < 3) throw new Error('open comment'); continue; }
    if (xml[i] !== '<') throw new Error(`text at top level (${i})`);
    const start = i, name = /^<([A-Za-z][\w-]*)/.exec(xml.slice(i, i + 40))?.[1];
    if (!name) throw new Error(`bad tag at ${i}`);
    let depth = 0;
    for (;;) {
      // one tag: skip to its '>' outside quotes
      if (xml.startsWith('<!--', i)) { i = xml.indexOf('-->', i) + 3; continue; }
      const closing = xml[i + 1] === '/';
      let j = i + 1, q = null;
      for (; j < close; j++) { const ch = xml[j]; if (q) { if (ch === q) q = null; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '>') break; }
      if (j >= close) throw new Error(`unclosed <${name}>`);
      const selfClosing = xml[j - 1] === '/';
      if (closing) depth--; else if (!selfClosing) depth++;
      i = j + 1;
      if (depth === 0) break;
      const next = xml.indexOf('<', i);
      if (next < 0 || next >= close) throw new Error(`unclosed <${name}>`);
      i = next;
    }
    const el = xml.slice(start, i);
    items.push({ name, id: /^<[\w-]+[^>]*?\sid=["']([^"']*)["']/.exec(el.slice(0, el.indexOf('>') + 1))?.[1], xml: el });
  }
  return items;
}

const KEEP_SCREENS = ['loading', '0', 'settings', 'systeminfo', 'regulatory'];
/** Our gui_xml: what the firmware needs from the brain's file, verbatim, plus our screens. Throws if anything is off. */
export function buildOursGui(brainXml, ip = null) {
  const items = topLevel(brainXml);
  const one = (name) => { const x = items.filter((it) => it.name === name); if (x.length !== 1) throw new Error(`brain gui_xml: ${x.length} <${name}>`); return x[0]; };
  for (const n of ['keypadMapping', 'header', 'guiConfig', 'appConfig', 'font-styles']) one(n);
  for (const id of ['loading', '0', 'settings']) if (!items.some((it) => it.name === 'screen' && it.id === id)) throw new Error(`brain gui_xml: no screen ${id}`);
  for (const p of ['PowerOffConfirm', 'charging_screen']) if (!items.some((it) => it.name === 'popupStyle' && it.id === p)) throw new Error(`brain gui_xml: no popup ${p}`);
  const startId = /startScreenId="([^"]+)"/.exec(one('guiConfig').xml)?.[1];
  if (!startId || !/^\d+$/.test(startId)) throw new Error('brain gui_xml: no startScreenId');
  const ours = uiGuiXml(); // locks the theme
  const t = uiTheme();
  const kept = items.filter((it) => it.name !== 'screen' || KEEP_SCREENS.includes(it.id)).map((it) => {
    // the brain's rooms and recipes are gone: whatever pointed at its start screen (HOME on the settings screens,
    // LIVING ROOM on the root screen) goes to our Home instead
    let x = it.xml.split(`'${startId}'`).join(`'zhome'`);
    if (it.name === 'guiConfig') {
      x = x.replace(/startScreenId="[^"]*"/, 'startScreenId="zhome"')
        .replace(/backgroundGradientColorTop="[^"]*"/, `backgroundGradientColorTop="${argb(t.gradTop)}"`)
        .replace(/backgroundGradientColorBottom="[^"]*"/, `backgroundGradientColorBottom="${argb(t.gradBottom)}"`);
      // NEEO Revived (Dec 22, from upstream 7327331): slides between screens take 150 ms (firmware default 350 when
      // absent, as in the brain's file); the firmware keeps each slide within 4/7 to 10/7 of it
      x = /\sscrollingDuration="[^"]*"/.test(x) ? x.replace(/\sscrollingDuration="[^"]*"/, ' scrollingDuration="150"')
        : x.replace(/^<guiConfig\b/, '<guiConfig scrollingDuration="150"');
    }
    // kc2 (Dec 23): the docked screen's settings for a remote fw_remote lists; dockLcdOff "1" (the stock dark dock) for
    // the others it lists, so a remote taken back from kc2 also gets key 11 back before it leaves (dock.js)
    if (it.name === 'appConfig' && ip && fwEntries().some((e) => e.ip === String(ip).replace(/^::ffff:/, ''))) x = withDockAttrs(x, dockAttrs(hasDock(ip)));
    if (it.name === 'header') x = x.replace(/^<header ([^>]*?)backgroundColor="[^"]*"/, `<header $1backgroundColor="${argb(t.head ?? t.gradTop)}"`); // the top bar (t.head: the light theme's dark strip)
    if (it.name === 'screen' && it.id === 'settings') {
      // Settings is reached from Home's gear: its back goes there, not to the brain's Welcome screen. It tells us
      // when it opens, so nothing of ours is sent while the remote sits in the brain's own screens.
      x = x.split(`ChangeScreen('0',-1)`).join(`ChangeScreen('zhome',-1)`);
      if (!/^<screen[^>]*onLoad=/.test(x)) x = x.replace(/^<screen /, `<screen onLoad="TriggerAction('zzon.sys')" `);
    }
    return x;
  });
  // option word `fwfont` (patched firmware only, REMOTE-ASSETS §10): declare the added fonts and add the test screen
  // option word `native` (round 15, patched firmware only): our screens use those fonts, so the ones they use are
  // declared (nativeFonts: only those, each font loaded stays in the remote's memory); `fwfont` declares all seven
  const fw2 = uiOptions().has('fwfont2'), fw = fw2 || uiOptions().has('fwfont'), nat = nativeFonts();   // fwfont2: the v2 firmware's fonts and test screen
  const keptX = fw || nat.length ? kept.map((x) => (x.startsWith('<font-styles>') ? x.replace('</font-styles>', `${fwFontStyles(fw ? (fw2 ? 'all' : undefined) : nat)}</font-styles>`) : x)) : kept;
  if ((fw || nat.length) && !keptX.some((x) => x.includes('name="geist22"'))) throw new Error('fwfont: could not add the font styles');
  // round 16 (`smartkeys`): our own popup goes right after the brain's last popupStyle, where the firmware is used to them
  const pops = uiPopups();
  if (pops) { const i = keptX.findLastIndex((x) => x.startsWith('<popupStyle')); if (i < 0) throw new Error('no popupStyle to put ours after'); keptX.splice(i + 1, 0, pops); }
  const xml = `<doc>${keptX.join('')}\n${ours}${fw ? fwTestScreen(t, fw2) : ''}</doc>`;
  // the firmware's rules, checked on what we are about to send (KNOWLEDGE 8e)
  const ids = [...xml.matchAll(/<screen\b[^>]*?\sid="([^"]+)"/g)].map((m) => m[1]);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) throw new Error(`duplicate screen id ${dup}`);
  for (const m of xml.matchAll(/<button\b[^>]*\simage=[^>]*>/g)) if (!/\splaceholderText="[^"]+"/.test(m[0]) || !/\splaceholderTextColor="/.test(m[0])) throw new Error('image button without placeholderText');
  for (const m of xml.matchAll(/ChangeScreen\('([^']+)'/g)) if (!ids.includes(m[1])) throw new Error(`ChangeScreen to unknown screen ${m[1]}`);
  for (const m of xml.matchAll(/source="([^"]+)"/g)) if (!ids.includes(m[1]) || xml.indexOf(`id="${m[1]}"`) > m.index) throw new Error(`Clone before its source ${m[1]}`);
  return xml;
}
/** The same rules for a guidata answer. */
function checkGuidata(xml) {
  for (const m of xml.matchAll(/<button\b[^>]*\simage=[^>]*>/g)) if (!/\splaceholderText="[^"]+"/.test(m[0]) || !/\splaceholderTextColor="/.test(m[0])) throw new Error('image button without placeholderText');
  return xml;
}

// Crash guard: the remote fetches gui_xml without a query only when it boots (Settings > Reload adds ?serial=…).
// Two boots within two minutes while our interface is being served means it is probably crashing on it: switch the
// mode file to relay, so the next boot gets the brain's own interface, and say so in the log.
// NEEO Revived (Dec 2026): counted PER REMOTE, and three boots within three minutes. With several remotes, two of
// them pairing or starting within two minutes (normal) tripped the guard and sent every remote to the brain's screens.
const bootsBy = new Map();
/** Note a boot of the remote at `who`; true when it is that remote's third within three minutes. */
let lastBoot = 0;
export function bootLoop(now = Date.now(), who = 'default') {
  const boots = bootsBy.get(who) ?? [];
  bootsBy.set(who, boots);
  boots.push(now); lastBoot = now;
  while (boots.length && now - boots[0] > 180_000) boots.shift();
  if (boots.length < 3) return false;
  boots.length = 0;
  return true;
}
const STARTED = Date.now();
// Auto-recovery (17 Dec, Daniel: "can we have it auto recover"): after the guard has switched to relay, a remote that
// then stays up for 3 minutes (no further boot) was not crash-looping. The server goes back to ours and, in the next
// guidata answer, sends a pushAction ReloadGUI() so the remote fetches our interface by itself (a reload carries
// ?serial, so it is not counted as a boot). At most 3 recoveries an hour; after that relay stays until a person looks.
let guardTrip = 0;
// NEEO Revived (Dec 22): the guard sends only THE LOOPING REMOTE to the brain's screens (relayed: address -> when),
// the others stay on ours (before, the mode file went to relay and every remote fell to the brain's screens, as when
// a new remote restarted several times while pairing). After 3 quiet minutes it comes back with a ReloadGUI().
const relayed = new Map(), reloadFor = new Set(), recoveries = [];
const lastBootOf = (ip) => (bootsBy.get(ip) ?? []).at(-1) ?? 0;
setInterval(() => {
  for (const [ip, at] of relayed) {
    if (Date.now() - Math.max(at, lastBootOf(ip)) < 180_000) continue; // 3 quiet minutes since the trip or its last boot
    while (recoveries.length && Date.now() - recoveries[0] > 3_600_000) recoveries.shift();
    if (recoveries.length >= 3) { if (relayed.get(ip) !== Infinity) log(`CRASH GUARD: 3 recoveries in the last hour; remote ${ip} stays on the brain's screens until a restart`); relayed.set(ip, Infinity); continue; }
    recoveries.push(Date.now()); relayed.delete(ip); reloadFor.add(ip);
    log(`CRASH GUARD recovery: remote ${ip} had no boot for 3 minutes, back to ours; asking it to reload our interface`);
  }
  if (!relayed.size) guardTrip = 0;
}, 30_000).unref();
function crashGuard(req, url) {
  if (local(req) || url.search) return;
  // After a restart of THIS server the remote's open connections break and it checks in again with the same
  // query-less fetch without having booted (seen 2026-12-13 22:43:10): that one is not a boot.
  // 17 Dec: 45 s was too short (a reconnect came 46 s after a restart and counted), now 120 s
  if (Date.now() - STARTED < 120_000) { log('gui_xml without a query just after our own restart: a reconnect, not counted as a boot'); return; }
  // 17 Dec 20:48: POWER held, Cancel in our question, and 2.6 s after the hold the remote fetched gui_xml without a
  // query (no boot: it kept reporting focus at once). A fetch within 30 s of a POWER hold is not counted as a boot.
  if (Date.now() - (globalThis.__neeoPwLong ?? 0) < 30_000) { log('gui_xml without a query just after POWER was held: not counted as a boot'); return; }
  if (bootLoop(Date.now(), req.socket.remoteAddress)) {
    relayed.set(req.socket.remoteAddress, Date.now()); guardTrip = Date.now();
    log(`CRASH GUARD: remote ${req.socket.remoteAddress} booted 3 times within 3 minutes on our interface: it gets the brain's screens for 3 quiet minutes (the other remotes stay on ours)`);
    throw new Error('crash guard');
  }
}

// Is our interface the one the remote has loaded? Our screenContent and pushActions name screens only our gui_xml
// has, so they are only sent once the remote has fetched it (or sends an action only our screens have). Kept in a
// file, so a server restart does not leave a remote that is on our screens without content.
const LOADED = new URL('../data/brain/ours-loaded', import.meta.url);
let oursLoaded = existsSync(LOADED), lastPoll = 0, loadedAt = 0;
const uiStaleNow = () => loadedLayout !== GUI_LAYOUT || !loadedAt;
// which layout of our screens the remote has (ui.js GUI_LAYOUT): after a restart with a newer one, its focus stops
// are the old ones until Settings > Reload, and Home says so
let loadedLayout = (() => { try { return Number(/layout (\d+)/.exec(readFileSync(LOADED, 'utf8'))?.[1] ?? 1); } catch { return 0; } })();
uiStale(oursLoaded && loadedLayout !== GUI_LAYOUT);
// NEEO Revived (Dec 22): also per remote (loadedBy: address -> true/false). The single flag above, shared by all
// remotes, let one remote on the brain's screens stop the screen contents of all the others.
const loadedBy = new Map();
const isLoaded = (ip) => loadedBy.get(ip) ?? oursLoaded;
function setLoaded(v, why, ip) {
  if (ip) loadedBy.set(ip, v);
  if (v && why === 'fetched gui_xml') {
    loadedLayout = GUI_LAYOUT; uiStale(false); loadedAt = Date.now();
    try { writeFileSync(LOADED, `${new Date().toISOString()} layout ${GUI_LAYOUT}\n`); } catch { /* only a hint */ }
  }
  if (v === oursLoaded) return;
  oursLoaded = v;
  try { if (!v) rmSync(LOADED, { force: true }); else if (why !== 'fetched gui_xml') writeFileSync(LOADED, `${new Date().toISOString()} layout ${loadedLayout}\n`); } catch { /* only a hint */ }
  log(`remote ${v ? 'has' : 'no longer has'} our interface (${why})`);
}
const TEST_IDS = /^zz(npon|npoff|play|prev|next|volup|voldn|mute|press|ok|menu|img)$/; // ids the test screens also send
function oursAction(id, ip) {
  if (!TEST_IDS.test(id)) setLoaded(true, `action ${id}`, ip);
  return uiAction(id);
}

// The brain's guidata (its <version> must be passed on live: a wrong projectId makes the remote reload). Kept for
// 3 s so a remote polling every second costs the brain little; if the brain is slow or away, the last good answer.
// The brain's last good answers are also kept in files, so that we can still serve the remote after a restart of this
// server while the brain is away. (Not the captured stock files: their projectId may be an older one.)
const LAST_GUI = new URL('../data/brain/last-brain-gui.xml', import.meta.url), LAST_DATA = new URL('../data/brain/last-brain-guidata.xml', import.meta.url);
const readLast = (f) => { try { return readFileSync(f, 'utf8') || null; } catch { return null; } };
const writeLast = (f, x) => { try { writeFileSync(f, x, { mode: 0o600 }); } catch { /* only a fallback */ } };
let brainData = readLast(LAST_DATA), brainDataAt = 0, brainDataPending = null;
async function brainGuidata(path) {
  if (brainData && Date.now() - brainDataAt < 3000) return brainData;
  // Round 9: an answer under a minute old is served at once and renewed behind it (the remote's poll no longer waits
  // ~30 ms, sometimes 100, for the brain every third second). Only the brain's <version> matters in it, and a change
  // there is passed on one poll later.
  const stale = brainData && Date.now() - brainDataAt < 60_000 ? brainData : null;
  brainDataPending ??= fetchBrain(path, 1500).then((b) => {
    const x = b.toString('utf8'), first = x.indexOf('<screenContent');
    if (!/^<update>[\s\S]*<\/update>\s*$/.test(x) || first < 0 || !x.startsWith('<screenContent id="active"', first)) throw new Error('brain guidata_xml not as expected');
    if (x !== brainData) writeLast(LAST_DATA, x);
    brainData = x; brainDataAt = Date.now();
    return x;
  }).finally(() => { brainDataPending = null; });
  if (!brainData) return brainDataPending;
  if (stale) { brainDataPending?.catch(() => {}); return stale; }
  // the brain is away: its last answer, and it is not asked again for 15 s, so the remote's polls stay fast
  return brainDataPending.catch((e) => { log(`brain guidata failed (${e.message}); using its last answer for 15 s`); brainDataAt = Date.now() + 12_000; return brainData; });
}

// The brain keeps its last pushAction in every guidata answer for good (after a doorbell radio jump, testpushaction:
// ChangeScreen('9001',1)). The remote runs a pushAction once per new actionID, but a freshly booted remote has seen
// none, so it took that old one as new and opened the Doorbell screen by itself a second after landing on Home
// (2026-12-15 20:07 and 20:17). The brain's pushAction is passed on only for 90 s after it first appears; the one
// already there when this server starts counts as old.
const PUSH_RE = /<pushAction\b[^>]*\/>/g;
let brainPush = (brainData ?? '').match(PUSH_RE)?.join('') ?? '', brainPushAt = 0;
export function dropStalePush(x, now = Date.now()) {
  const cur = x.match(PUSH_RE)?.join('') ?? '';
  if (cur !== brainPush) { brainPush = cur; brainPushAt = now; }
  return cur && now - brainPushAt >= 90_000 ? x.replace(PUSH_RE, '') : x;
}

let lastBrainGui = readLast(LAST_GUI), pokes = 0;
async function serveOurs(req, res, url) {
  const t0 = Date.now(), who = req.socket.remoteAddress;
  if (url.pathname === '/projects/home/tr2/gui_xml') {
    // the brain's file is fetched live (its projectId changes when it re-pairs); if the brain is away, its last one
    let away = false;
    const brainXml = await fetchBrain(url.pathname + url.search, 8000).then((b) => {
      const x = b.toString('utf8');
      if (x !== lastBrainGui) writeLast(LAST_GUI, x);
      return (lastBrainGui = x);
    }, (e) => {
      if (!lastBrainGui) throw e;
      log(`brain gui_xml failed (${e.message}); building from its last one`);
      away = true;
      return lastBrainGui;
    });
    // Not counted while the brain is away: the remote's next boot step (checkAirkey, relayed to the brain) then fails
    // and it asks for gui_xml again every few seconds, which is not a crash (seen 2026-12-13 22:06).
    if (!away) crashGuard(req, url);
    const xml = buildOursGui(brainXml, local(req) ? null : who);
    if (!local(req)) { uiReset(url.search ? 'reload' : 'boot or reconnect'); setLoaded(true, 'fetched gui_xml', who); } // the remote's fresh GUI starts on Home with empty live areas
    send(res, 'text/xml; charset=utf-8', gzipSync(Buffer.from(xml)), ['Vary', 'Accept-Encoding', 'Content-Encoding', 'gzip']);
    log(`ours ${who} ${req.method} ${req.url} -> our gui_xml ${xml.length}B ${Date.now() - t0}ms`);
    return true;
  }
  if (url.pathname === '/projects/home/tr2/guidata_xml') {
    // sent plain (no gzip) with Content-Length, as the brain does; ours goes after its screenContent id="active"
    if (!local(req)) lastPoll = Date.now();
    let brain = dropStalePush(await brainGuidata(url.pathname));
    // from this machine: a look at one screen's content (?zzpeek=<name>) that leaves the remote's state alone
    const ours = local(req) ? uiGuidata({ peek: url.searchParams.get('zzpeek') ?? (uiCurrent() === 'sys' ? 'home' : uiCurrent()) }) : isLoaded(who) ? uiGuidata() : '';
    // auto-recovery: once, a reload of the whole interface (the remote then fetches our gui_xml)
    let reload = !local(req) && reloadFor.has(who) && !isLoaded(who) ? `<pushAction actionID="${Date.now()}" callback="ReloadGUI()" />` : '';
    if (!local(req) && !reload && fwSelf.takeReload(who)) { reload = `<pushAction actionID="${Date.now()}" callback="ReloadGUI()" />`; log(`firmware ${who}: ReloadGUI() after a failed install`); }
    // Dec 26 (fwself.js): tr2version = the version the remote runs, or once, on its dock, the target's (the trigger)
    if (!local(req) && fwPinned(String(who).replace(/^::ffff:/, ''))) { const tv = fwSelf.tr2version(who, fwTarget(who)); if (tv) brain = withTr2version(brain, tv); }
    if (!local(req)) brain = withBrainHostname(brain);
    if (reload) { reloadFor.delete(who); log(`CRASH GUARD recovery: ReloadGUI() sent to remote ${who}`); }
    const body = Buffer.from(checkGuidata(brain.replace(PUSH_RE, reload ? '' : '$&').replace(/<\/update>\s*$/, reload + ours + '</update>')));
    // round 9: a screen's layout is sent once, so an answer that never left must not count as sent
    if (!local(req) && ours) res.once('close', () => { if (!res.writableFinished) { try { uiLost(); } catch { /* only a resend */ } } });
    send(res, 'text/xml; charset=utf-8', body);
    log(`ours ${who} ${req.method} ${req.url} -> guidata ${body.length}B [${uiCurrent()}]${/<screenContent id="z/.test(ours) ? ' +content' : ''} ${Date.now() - t0}ms`);
    return true;
  }
  const c = url.pathname.match(/^\/neeo\/c\/([0-9a-f]{16})$/);
  if (c) {
    const cardUrl = `neeo/c/${c[1]}`;
    if (!local(req)) uiFetchStart(cardUrl);
    const out = await render(c[1]).catch((e) => { log(`ours card ${c[1]} failed ${e.message}`); return null; });
    if (out && !local(req)) {
      // When does the remote have the picture? When it closes the connection, or, if it keeps it open, an estimate
      // from the size (the kernel takes the bytes at once). ui.js switches a picture in only after this.
      let done = false;
      const fin = (why) => { if (done) return; done = true; uiFetched(cardUrl, Date.now() - t0); if (out.z.length > 40_000) log(`ours card ${c[1]} ${out.z.length}B delivered after ${Date.now() - t0}ms (${why})`); };
      res.once('finish', () => {
        if (req.socket.destroyed) return fin('closed');
        const sock = req.socket, onClose = () => { clearTimeout(tm); fin('closed'); };
        const tm = setTimeout(() => { sock.off('close', onClose); fin('estimate'); }, 100 + out.z.length / 400);
        sock.once('close', onClose);
      });
    }
    if (!out) notFound(res);
    else if (local(req) && url.searchParams.has('png')) res.writeHead(200, { 'Content-Type': 'image/png' }).end(out.png);
    // Round 12: with `jpeg` in ui-options a card may be a baseline JPEG. The remote tells JPEG, PNG and 4ZL apart by
    // their first bytes (IdentifyAndCreateImageContent), so the Content-Type stays the one it has always had from the
    // brain and from us.
    else send(res, 'application/x-lzip', out.z);
    // c<port>#<n>: which connection, and its how-manyeth request (shows whether the remote reuses connections)
    const sk = req.socket; sk.zzn = (sk.zzn ?? 0) + 1;
    log(`ours ${who} ${req.method} ${req.url} -> ${out ? `${picKind(out.z) === 'jpeg' ? 'jpeg' : out.z[13] === 1 ? '4zl3' : '4zl'} ${out.z.length}B` : '404'} ${Date.now() - t0}ms c${sk.remotePort}#${sk.zzn}`);
    return true;
  }
  const su = url.pathname.match(/^\/shorturl\/(zz.*)$/);
  if (su) {
    oursAction(su[1], req.socket.remoteAddress);
    send(res, 'text/html; charset=utf-8', Buffer.from('OK'));
    log(`ours ${who} action ${su[1]} via http`);
    return true;
  }
  return false;
}

// ── test mode: the brain's screens plus Now Playing ──────────────────
async function serveTest(req, res, url) {
  const t0 = Date.now(), who = req.socket.remoteAddress;
  if (url.pathname === '/projects/home/tr2/gui_xml') {
    let xml = (await fetchBrain(url.pathname + url.search)).toString('utf8');
    const appleTv = /(<button [^>]*ActivateScenario\('6751179528971747328'[^>]*\/>)/;
    if (!appleTv.test(xml) || !/<\/doc>\s*$/.test(xml)) throw new Error('brain gui_xml not as expected');
    xml = xml.replace(appleTv, `$1\n${NP_BUTTON}`).replace(/<\/doc>\s*$/, npScreen(HOME_SCREEN) + '</doc>');
    if (!local(req)) { npReset(); setLoaded(false, 'gui_xml in mode test'); } // the remote's fresh GUI starts on the brain's screens with an empty live area
    send(res, 'text/xml; charset=utf-8', gzipSync(Buffer.from(xml)), ['Vary', 'Accept-Encoding', 'Content-Encoding', 'gzip']);
    log(`ours ${who} ${req.method} ${req.url} -> test gui_xml ${xml.length}B ${Date.now() - t0}ms`);
    return true;
  }
  if (url.pathname === '/projects/home/tr2/guidata_xml') {
    // Live data (KNOWLEDGE 8e): ours goes after the brain's own screenContent id="active", never before it
    const brainXml = (await fetchBrain(url.pathname + url.search)).toString('utf8');
    const first = brainXml.indexOf('<screenContent');
    if (!/^<update>[\s\S]*<\/update>\s*$/.test(brainXml) || first < 0 || !brainXml.startsWith('<screenContent id="active"', first)) throw new Error('brain guidata_xml not as expected');
    const body = Buffer.from(brainXml.replace(/<\/update>\s*$/, npContent() + '</update>'));
    send(res, 'text/xml; charset=utf-8', body);
    log(`ours ${who} ${req.method} ${req.url} -> test guidata ${body.length}B${npVisible() ? ' np' : ''} ${Date.now() - t0}ms`);
    return true;
  }
  const art = url.pathname.match(/^\/neeo\/art\/([0-9a-f]{12})\/(\d+)$/);
  if (art) {
    // album art for the Now Playing screen; the hash names a picture we offered in guidata
    const body = await npArt(art[1], +art[2], to4zl).catch((e) => { log(`ours art ${art[1]} failed ${e.message}`); return null; });
    if (body) send(res, 'application/x-lzip', body); else notFound(res);
    log(`ours ${who} ${req.method} ${req.url} -> ${body ? `4zl ${body.length}B` : '404'} ${Date.now() - t0}ms`);
    return true;
  }
  const su = url.pathname.match(/^\/shorturl\/(zz.*)$/);
  if (su) {
    npAction(su[1]);
    send(res, 'text/html; charset=utf-8', Buffer.from('OK'));
    log(`ours ${who} action ${su[1]} via http`);
    return true;
  }
  return false;
}

// ── firmware patch (docs/REMOTE-ASSETS.md §10): OFF unless data/brain/fw-patch holds the word `on` ─────────
// With the switch off nothing below runs and the four firmware paths are relayed as always. With it on, the remote is
// offered the brain's manifest with only <crc> changed and the patched app image, but only after src/fwpatch.js has
// checked, against the brain, right now: version, rcrc, bcrc, both paths, the recovery and bootloader bytes (stock,
// by size, cksum and sha256) and the patched image (stock outside its ROMFS bar the code patches pinned in fwpatch.js, verified offline). Any doubt: the
// brain's own manifest and files, untouched, and a loud line in the log. Recovery and bootloader are never read from
// our disk: they are relayed from the brain and compared with the bytes just checked.
// From this machine only, ?zzfwpatch=1 on one of the four paths shows what the remote would get with the switch on.
const fwCache = new Map(); // build -> { folder, at, gate } (Dec 23: kc1 and kc2 side by side)
async function fwState(folder, build) {
  const c = fwCache.get(build);
  if (c && c.folder === folder && Date.now() - c.at < 30_000) return c.gate;
  fwCache.delete(build);
  const gate = await fwGate({ get: (p) => fetchBrain(p), manifestPath: `${folder}/neeo.xml`, ...loadPatched(build) });
  fwCache.set(build, { folder, at: Date.now(), gate });
  return gate;
}
// ── NEEO Revived (Dec 22): one test remote ────────────────────────────
// A patched app is offered to ONE remote only: data/brain/fw-remote holds "<address> <serial>" (from the add-on's
// fw_remote option). Its address must be the one asking, and the serial that address last reported (gui_xml
// ?serial=, kept in data/brain/serials.json) must be the one named. Anything else, any doubt: the brain's stock files,
// untouched, as with the switch off. Every other remote never sees a patched manifest.
const SERIALS = new URL('../data/brain/serials.json', import.meta.url), FW_REMOTE = new URL('../data/brain/fw-remote', import.meta.url);
let serials = (() => { try { return JSON.parse(readFileSync(SERIALS, 'utf8')); } catch { return {}; } })();
function noteSerial(ip, serial) {
  if (!/^\d{6,20}$/.test(serial ?? '') || serials[ip] === serial) return;
  serials = { ...serials, [ip]: serial };
  try { writeFileSync(SERIALS, JSON.stringify(serials)); } catch { /* only a record */ }
  log(`remote ${ip}: serial ${serial}`);
}
// fw_remote: one or more "<address> <serial> [<build>]" entries, separated by commas (Dec 22: a second test remote;
// Dec 23: a build word per remote, src/remotes.js)
const fwTestRemotes = () => fwEntries().map((e) => [e.ip, e.serial, e.build]);
export function fwPinned(ip) {
  return fwTestRemotes().some(([a, sn]) => a === ip && serials[ip] === sn);
}
const isFwTestIp = (ip) => fwTestRemotes().some(([a]) => a === ip);

/** The stock files from the brain (checked against the pinned stock bytes) and the build of `build`
 *  (tools/fw/build_kc.py), when the build is missing or stale. Logs what it did; serves and installs nothing. */
export async function prepareFw(build) {
  if (!build || !CODE_PATCHES[build] || !build.startsWith('kc')) return;
  const dir = new URL('../data/firmware/', import.meta.url), stockDir = new URL('stock/', dir), outDir = new URL(`${build}/`, dir);
  try {
    mkdirSync(stockDir, { recursive: true }); mkdirSync(outDir, { recursive: true });
    const stockApp = new URL('neeo_release.bin', stockDir);
    let have = null;
    try { have = readFileSync(stockApp); checkStockFile('app', have); } catch { have = null; }
    if (!have) {
      const m = parseManifest((await fetchBrain('/1c5e991f04ecf55708298be91907df8894a0c38c/neeo.xml', 15_000)).toString('latin1'));
      const buf = await fetchBrain(m.f, 60_000);
      checkStockFile('app', buf);
      writeFileSync(stockApp, buf);
      log(`firmware: the brain's stock app image kept (${buf.length} B, checked against the pinned stock bytes)`);
    }
    const patches = CODE_PATCHES[build].map((p) => ({ at: p.at, old: p.old, new: p.new, what: p.what }));
    const pj = JSON.stringify(patches);
    const rc = JSON.stringify((ROM_CODE[build] ?? []).map((p) => ({ at: p.at, old: p.old, new: p.new, what: p.what })));
    let fresh = false;
    try {
      const v = JSON.parse(readFileSync(new URL('verify.json', outDir), 'utf8'));
      const b = JSON.parse(readFileSync(new URL('build.json', outDir), 'utf8'));
      const logo = createHash('sha256').update(readFileSync(new URL('../assets/carolina-control.png', import.meta.url))).digest('hex');
      const rcHave = (() => { try { return readFileSync(new URL('romcode.json', outDir), 'utf8'); } catch { return '[]'; } })();
      fresh = v.passed === true && readFileSync(new URL('patches.json', outDir), 'utf8') === pj && rcHave === rc && b.logo?.src_sha256 === logo;
    } catch { fresh = false; }
    if (fresh) { log(`firmware ${build}: built and verified already`); scanBeep(); return; }
    writeFileSync(new URL('patches.json', outDir), pj);
    if (rc !== '[]') writeFileSync(new URL('romcode.json', outDir), rc); else rmSync(new URL('romcode.json', outDir), { force: true });
    log(`firmware ${build}: building from the stock image (${patches.length} pinned code patches, the start-up logo)`);
    const out = await new Promise((ok) => {
      const p = spawn('python3', ['tools/fw/build_kc.py', build], { cwd: new URL('..', import.meta.url).pathname });
      let o = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (o += d));
      p.on('close', (code) => ok(`exit ${code}: ${o.trim().slice(-1500)}`)); p.on('error', (e) => ok(`could not run: ${e.message}`));
    });
    log(`firmware ${build}: ${out}`);
    scanBeep();
  } catch (e) { log(`firmware ${build}: not prepared: ${e.message}`); }
}
// Dec 22, "find my remote": where the stock image plays its dock beep (tools/fw/scan_beep.py; reads only, once a version)
let scanned = false;
function scanBeep() {
  if (scanned) return; scanned = true;
  const p = spawn('python3', ['tools/fw/scan_beep.py'], { cwd: new URL('..', import.meta.url).pathname });
  let o = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (o += d));
  p.on('close', () => o.trim().split('\n').slice(0, 120).forEach((l) => log(`fwscan ${l.slice(0, 300)}`)));
  p.on('error', (e) => log(`fwscan: could not run: ${e.message}`));
}

async function serveFw(req, res, url, build, v = null) {
  const kind = FW_PATH.exec(url.pathname)[1], who = req.socket.remoteAddress;
  let gate;
  try { gate = await fwState(url.pathname.slice(0, 41), build); }
  catch (e) {
    log(`FW-PATCH REFUSED (${kind}, asked by ${who}): ${e instanceof FwRefused ? e.message : `check failed: ${e.message}`}. RELAYING THE BRAIN'S STOCK FIRMWARE UNTOUCHED. Set data/brain/fw-patch to off until this is understood.`);
    return false;
  }
  // Dec 26: a build with its own version (kc3): the manifest's <v> says it (only <v> changes; fwpatch.js manifestWithVersion)
  if (v && v !== gate.paths.v) {
    try { gate = { ...gate, manifest: Buffer.from(manifestWithVersion(gate.manifest.toString('latin1'), v), 'latin1') }; }
    catch (e) { log(`FW-PATCH REFUSED (${kind}, asked by ${who}): ${e.message}. RELAYING THE BRAIN'S STOCK FIRMWARE UNTOUCHED.`); return false; }
  }
  log(`FW-PATCH ${kind} for ${who} [build ${build}${v && v !== gate.paths.v ? `, version ${v}` : ''}]: checks passed (version ${gate.paths.v}, rcrc ${gate.paths.rcrc} and bcrc ${gate.paths.bcrc} stock, recovery and bootloader bytes stock) -> ${kind === 'neeo.xml' ? `manifest with crc ${gate.crc} (the brain's has ${gate.paths.crc})` : kind === 'neeo_release.bin' ? `PATCHED app image, crc ${gate.crc}` : 'the brain\'s stock file, compared byte for byte'}`);
  // 17 Dec, the Firmware screen (ui.js `fwinfo`): which build the remote last fetched the app image of, and when
  if (kind === 'neeo_release.bin') try { writeFileSync(new URL('../data/brain/fw-served.json', import.meta.url), JSON.stringify({ build, crc: gate.crc, who, at: Date.now() })); } catch {}
  relayHttp(req, res, (buf, r) => {
    if (r.headers['content-encoding']) throw new FwRefused(`${kind}: the brain sent it ${r.headers['content-encoding']}-encoded`);
    return fwBody(kind, gate, r.statusCode, r.headers['content-range'], buf);
  });
  return true;
}

// Dec 26 (0.8.56): the brain's name in guidata. When a remote cannot reach its stored address (this add-on restarting
// or updating), the firmware's TryRecoverConnection asks the brain's radio, then looks the brain's name up by mDNS
// ("New brain IP found") and keeps the address it finds. With the real brain's NEEO-xxxxxxxx that is the real brain:
// the remote falls to NEEO's own screens for good (10.0.1.106, 26 Dec, after a night in a drawer). Our guidata names
// Home Assistant's host instead (NEEO_REMOTE_HOSTNAME, default homeassistant), so the lookup finds this machine or
// nothing, and the remote tries its address again until the add-on is back. The firmware stores the name when it changes
// ("New Brain hostname detected, will update the AppConfig": one write). Relay mode passes the brain's own name on.
export const REMOTE_HOSTNAME = () => (/^[A-Za-z0-9-]{1,63}$/.test(process.env.NEEO_REMOTE_HOSTNAME ?? '') ? process.env.NEEO_REMOTE_HOSTNAME : 'homeassistant');
export const withBrainHostname = (xml, name = REMOTE_HOSTNAME()) => xml.replace(/(<version\b[^>]*\bbrainHostname=")[^"]*(")/, `$1${name}$2`);

async function handle(req, res) {
  // NEEO Revived (Dec 22, from upstream 747f07b): a request target such as `//[` made new URL() throw outside any try
  // and took the whole server down; it is answered 400
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400, 'Bad Request', ['Content-Length', '0']).end(); return; }
  if (!local(req) && url.pathname === '/projects/home/tr2/gui_xml' && url.searchParams.has('serial')) {
    noteSerial(req.socket.remoteAddress, url.searchParams.get('serial'));
    if (fwPinned(req.socket.remoteAddress.replace(/^::ffff:/, ''))) fwSelf.start(req.socket.remoteAddress, url.searchParams.get('appversion'), url.searchParams.get('serial'), fwTarget(req.socket.remoteAddress));
  }
  if (!local(req) && (url.pathname === '/projects/home/tr2/gui_xml' || url.pathname.startsWith('/neeo/c/'))) fwSelf.heavy(req.socket.remoteAddress);
  if (!local(req) && url.pathname.startsWith('/shorturl/zz') && url.pathname !== '/shorturl/zzpoke') fwSelf.action(req.socket.remoteAddress);
  // Dec 23: what Home Assistant hears of a remote (src/hasensors.js; only the remotes ha_remotes names), before anything else
  if (!local(req) && url.pathname === '/projects/home/tr2/guidata_xml') { stallFor(req.socket.remoteAddress).poll(); fwSelf.poll(req.socket.remoteAddress); }
  if (!local(req)) {
    const f = feedFor(req.socket.remoteAddress);
    if (f) {
      if (url.pathname === '/projects/home/tr2/guidata_xml') f.poll();
      else if (url.pathname.startsWith('/shorturl/zz')) f.action(url.pathname.slice(10));
      else if (url.pathname === '/projects/home/tr2/gui_xml' && url.searchParams.has('serial')) f.boot(url.searchParams.get('serial'));
    }
  }
  // Dec 23 (kc2, from upstream's live.js): a live camera picture: held until a new frame, or 204 (the remote's loop ends)
  if (req.method === 'GET' && LIVE_RE.test(url.pathname)) {
    const t0 = Date.now(), r = await liveFrame(url.pathname, { from: req.socket.remoteAddress }).catch((e) => ({ status: 204, why: e.message }));
    if (r.status === 200) send(res, 'application/x-lzip', r.body);
    else { res.writeHead(204, 'No Content', ['Content-Length', '0']).end(); log(`live ${req.socket.remoteAddress} ${url.pathname.slice(0, 22)}...: 204 (${r.why}) ${Date.now() - t0}ms`); }
    return;
  }
  if (req.method === 'GET' && FW_PATH.test(url.pathname)) {
    // from this machine only: ?zzfwpatch=1 previews the first build (poc), ?zzfwpatch=v2 the v2 build, whatever the switch says
    const pv = local(req) ? url.searchParams.get('zzfwpatch') : null;
    const preview = pv === '1' ? 'poc' : pv && Object.hasOwn(FW_BUILDS, pv) ? FW_BUILDS[pv] : null;
    if (preview) { url.searchParams.delete('zzfwpatch'); req.url = url.pathname + url.search; }
    let build = preview ?? fwPatchWhich();
    // NEEO Revived: only the one test remote (fwPinned) is offered a patched build; the others get the brain's files
    if (build && !preview && !fwPinned(req.socket.remoteAddress)) {
      if (isFwTestIp(req.socket.remoteAddress)) log(`firmware: ${req.socket.remoteAddress} is not the test remote (or its serial is not known yet): stock ${url.pathname.split('/').pop()}`);
      build = null;
    }
    // Dec 23: a remote whose fw_remote entry names a build gets that build (kc2 for one remote, kc1 for the others)
    if (build && !preview) { const own = buildOf(req.socket.remoteAddress); if (own && Object.hasOwn(FW_BUILDS, own)) build = FW_BUILDS[own]; }
    // Dec 26 (fwself.js): the files of the build the remote RUNS, and its version, except in an install window (the
    // target's); a 0.53.8 target on a 0.53.8 remote as before (the hand install); not known: the brain's own files
    let v = null;
    if (build && !preview) {
      const plan = fwSelf.plan(req.socket.remoteAddress, buildOf(req.socket.remoteAddress) ?? build);
      if (!plan.build) { log(`firmware ${req.socket.remoteAddress}: the build it runs is not known yet: the brain's own ${url.pathname.split('/').pop()}`); build = null; }
      else { build = FW_BUILDS[plan.build] ?? build; v = plan.v; }
      if (build && url.pathname.endsWith('/neeo_release.bin') && !req.headers.range) fwSelf.appFetched(req.socket.remoteAddress);
    }
    if (build && await serveFw(req, res, url, build, v)) return;
  }
  let m = mode();
  // a remote the crash guard sent to the brain's screens: relayed, while the others get ours
  if (m === 'ours' && !local(req) && relayed.has(req.socket.remoteAddress)) {
    m = 'relay';
    // auto-recovery: a boot while relaying after a trip restarts its 3 quiet minutes
    if (req.method === 'GET' && url.pathname === '/projects/home/tr2/gui_xml' && !url.search) bootLoop(Date.now(), req.socket.remoteAddress);
  }
  // from this machine only: ?zzmode=relay|test|ours answers one request in that mode, to check a mode before the
  // remote is switched to it
  if (local(req) && url.searchParams.has('zzmode')) {
    m = url.searchParams.get('zzmode');
    url.searchParams.delete('zzmode');
    req.url = url.pathname + url.search;
  }
  if (m === 'ours' || m === 'test') {
    // anything that goes wrong building our answer: the brain's own, so the remote always gets a working interface
    try { if (await (m === 'ours' ? serveOurs : serveTest)(req, res, url)) return; }
    catch (e) { log(`ours ${req.url} failed ${e.message}; relaying instead`); }
    if (res.headersSent) return;
  }
  // the remote is being given a gui_xml that is not ours (relay, test, or ours failed and fell back)
  if (!local(req) && url.pathname === '/projects/home/tr2/gui_xml' && m !== 'test') setLoaded(false, `gui_xml in mode ${m}`, req.socket.remoteAddress);
  relayHttp(req, res);
}

// ── doorbell: jump the remote to the doorbell screen over the brain's radio ─
// The stock brain sends a radio pushAction for GET …/testpushaction?callback=ChangeScreen('<digits>',1) (KNOWLEDGE
// 8f). Only for a real ring (the HA doorbell event, fresh), once per ring, at most once a minute, and only while our
// interface is the one on the remote. `noradio` in data/brain/ui-options switches it off; `dryrun` only logs it.
let radioAt = 0, radioRing = 0;
export async function radioJump(screenId) {
  if (!/^\d+$/.test(String(screenId))) throw new Error('radio jump needs a numeric screen id');
  const path = `/projects/home/tr2/testpushaction?callback=${encodeURIComponent(`ChangeScreen('${screenId}',1)`)}`;
  if (process.env.NEEO_DRYRUN === '1' || uiOptions().has('dryrun')) { log(`radio jump dry-run: GET ${path}`); return 'dry-run'; }
  const answer = (await fetchBrain(path, 5000)).toString('utf8').slice(0, 120);
  log(`radio jump to ${screenId}: brain answered ${answer}`);
  return answer;
}
export function onDoorbell(p) {
  if (p?.id !== 'doorbell') return;
  // a real ring sets door.ringAt just before the popup event; the simulator's door.test does not
  const real = Number.isFinite(door.ringAt) && Date.now() - door.ringAt < DOORBELL.freshMs && door.ringAt !== radioRing;
  if (!real) { log('doorbell popup without a fresh ring (test): no radio jump'); return; }
  if (mode() !== 'ours' || !oursLoaded || uiOptions().has('noradio')) return;
  if (Date.now() - radioAt < 60_000) { log('doorbell: radio jump skipped (cooldown)'); return; }
  radioRing = door.ringAt; radioAt = Date.now();
  radioJump(DOOR_SCREEN).catch((e) => log(`radio jump failed: ${e.message}`));
}

export function startBrain() {
  const srv = http.createServer(handle);
  // as the brain's nginx: an idle connection stays open 75 s (Node's 5 s would drop it between the remote's polls)
  srv.keepAliveTimeout = 75_000; srv.headersTimeout = 80_000;
  // our cards for every screen are rendered ahead, so the remote never waits for a render (only while it is about)
  setInterval(() => { if (mode() === 'ours' && oursLoaded && Date.now() - lastPoll < 600_000) uiWarm(); }, 20_000).unref();
  // One-step revert: once the remote has run this build's interface for 3 minutes (loaded it and kept polling, no
  // crash guard), keep a copy of the source that produced it in data/brain/good-src/. To go back to it:
  //   cp data/brain/good-src/*.js src/   and restart.
  const snap = setInterval(() => {
    if (mode() !== 'ours' || !oursLoaded || uiStaleNow() || Date.now() - loadedAt < 180_000 || Date.now() - lastPoll > 30_000) return;
    try {
      const dir = new URL('../data/brain/good-src/', import.meta.url); mkdirSync(dir, { recursive: true });
      for (const f of readdirSync(new URL('.', import.meta.url))) if (f.endsWith('.js')) copyFileSync(new URL(f, import.meta.url), new URL(f, dir));
      writeFileSync(new URL('PROVEN', dir), `layout ${GUI_LAYOUT}, proven on the remote ${new Date().toISOString()}\n`);
      log(`this build ran on the remote for 3 minutes: source kept in data/brain/good-src/ (layout ${GUI_LAYOUT})`);
    } catch (e) { log(`good-src copy failed: ${e.message}`); }
    clearInterval(snap);
  }, 30_000); snap.unref();
  srv.on('error', (e) => console.warn('[brain] :3000', e.message));
  srv.listen(3000, '0.0.0.0', () => console.log(`[brain] :3000 -> ${REAL_BRAIN}:3000 (mode ${mode()})`));
  bus.on('popup', onDoorbell);

  const udp = dgram.createSocket('udp4');
  const out = dgram.createSocket('udp4');
  // NEEO Revived (Dec 22, from upstream 8528f2c): a failed send or a throwing action is a line in the log, not a crash
  out.on('error', (e) => log(`udp send failed: ${e.message}`));
  udp.on('message', (msg, from) => { try {
    const text = msg.toString('utf8');
    const id = text.trim().split('/').pop();
    const m = mode() === 'ours' && relayed.has(from.address) ? 'relay' : mode();
    // the poke (KNOWLEDGE 8f) arrives every ~2 s while the remote is awake: log the first and then every 20th
    if (id !== 'zzpoke') { log(`udp ${from.address}:${from.port} ${JSON.stringify(text.slice(0, 300))}`); feedFor(from.address)?.action(id); stallFor(from.address).action(id); fwSelf.action(from.address); }
    else if (pokes++ % 20 === 0) log(`udp ${from.address} zzpoke (#${pokes}, logged every 20th)`);
    // TriggerAction ids starting zz are ours and never reach the brain
    if (/^zz/.test(id) && (m === 'ours' || m === 'test')) { if (m === 'ours') oursAction(id, from.address); else npAction(id); return; }
    out.send(msg, 3201, REAL_BRAIN, (e) => { if (e) log(`udp to ${REAL_BRAIN}:3201 failed: ${e.message}`); });
  } catch (e) { log(`udp ${from?.address} failed: ${e.message}`); } });
  udp.on('error', (e) => console.warn('[brain] :3201', e.message));
  udp.bind(3201, '0.0.0.0', () => console.log(`[brain] relay udp :3201 -> ${REAL_BRAIN}:3201`));
}
