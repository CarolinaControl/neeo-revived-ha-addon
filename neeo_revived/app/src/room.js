// The house's rooms on one NEEO remote, served in mode `ours` in place of src/ui.js (the Dockerfile points brain.js
// here). It exports the names brain.js takes from ui.js, and draws only with what the stock 0.53.8 firmware has: the
// brain's own fonts (small 16, normal 23, large 32, xlargelight 54) and icon font (symbol 58), native buttons, text
// and progress bars. No pictures, no patched firmware.
//
// Screens (all in gui_xml once; ids start with z): zhome = the Rooms list (the remote's start screen), and per room
// z<room> (its home), z<room>_tv<i>, z<room>_lights, z<room>_blinds, z<room>_climate. Each is static in gui_xml (keys, a
// 70 px header, one empty live area `<id>_live`); what it shows is sent in guidata as <screenContent id="<id>_live">,
// for the screen the remote is on, when it changed (or every 30 s). The remote says where it is with each screen's
// onLoad TriggerAction('zzon.<id>').
// Keys everywhere: HOME = back one screen, HOME held = the Rooms list, CH+ / CH- = next / previous room, MENU held (Rooms and room homes) = the remote's Settings.
// Firmware rules kept (docs/KNOWLEDGE.md 8e/8g): ASCII text only, no [[variables]], every ChangeScreen target exists.

import { readFileSync, writeFileSync } from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import http from 'node:http';
import dgram from 'node:dgram';
import { createRequire } from 'node:module';
import path from 'node:path';
import { ha } from './ha.js';
import { card, prewarm } from './cards.js';
import { MUSIC_SPEAKER, MUSIC_CATS, musicList, musicPlay, musicQueue, setMusicLog } from './music.js';
import { CAMERAS } from './config.js';
import { ICONS } from './icons.js';
import { MATRIX, CLIMATES, ROOMS, SECURITY, POWER_MENU, REMOTE_ROOM, REMOTE_LABEL, SENSORS, TESLA, SERVERS } from './room-config.js';
import { hasDock, hasLive, buildOf, buildFeatures, fwEntries } from './remotes.js';
import { liveUrl, liveKeep, liveIdleMs, liveSize } from './live.js';
import { dockAttrs, dockKey, dockHeld, dockHold, dockUnhold, dockHoldWhy } from './dock.js';
import { feedFor, runningFirmware } from './hasensors.js';
import { buildVersion } from './fwpatch.js';

export const GUI_LAYOUT = 285; // a different number marks a new layout for brain.js
export const DOOR_SCREEN = '9001'; // only used by brain.js's doorbell radio jump, which this interface never triggers

const W = 480, H = 700, P = 16, G = 16;
const COL2 = (W - 2 * P - G) / 2; // 216

// ── options and logging ───────────────────────────────────────────────
const optFile = (name) => { try { return new Set(readFileSync(new URL(`../data/brain/${name}`, import.meta.url), 'utf8').split(/\s+/).filter(Boolean)); } catch { return new Set(); } };
export const uiOptions = () => { const o = optFile('ui-options'); for (const w of (process.env.NEEO_UI_OPTIONS ?? '').split(/\s+/).filter(Boolean)) o.add(w); return o; };
let logger = (l) => console.log(`[room] ${l}`);
export const setUiLog = (f) => { logger = f; };
const log = (l) => logger(l);
const isDry = () => process.env.NEEO_DRYRUN === '1' || uiOptions().has('dryrun');

// ── theme (fixed for a remote when its gui_xml is built; brain.js reads gradTop / gradBottom) ─
// Dec 26 (after upstream's day and night, 25 Dec): the add-on option `theme`: dark (the default, as before), light, or
// auto (light while sun.sun is above the horizon). Each remote keeps the theme its gui_xml was built with (S.theme);
// on auto, when the sun flips and the remote has been left alone 45 s, it gets ReloadGUI() and the other theme.
const THEMES = {
  dark: {
    name: 'room', gradTop: '#1d1d1d', gradBottom: '#000000',
    surface: '#2b2b2e', surface2: '#2b2b2e', lit: '#45454a', line: '#3a3a3e', track: '#3a3a3e',
    ink0: '#ffffff', ink1: '#c9c9cc', ink2: '#8e8e93', amber: '#f5a524', amberInk: '#1a1405', bad: '#ff5f57'
  },
  light: {
    name: 'day', gradTop: '#f4f4f6', gradBottom: '#dcdce2',
    // Dec 28: the remote's own top bar (Wi-Fi, battery) draws white pictures, so its strip stays dark in the light theme
    head: '#2b2b2e',
    surface: '#ffffff', surface2: '#ffffff', lit: '#d4d4da', line: '#c9c9cf', track: '#c9c9cf',
    ink0: '#111114', ink1: '#3a3a40', ink2: '#6e6e76', amber: '#e08f00', amberInk: '#1a1405', bad: '#d93025'
  }
};
// Dec 27: each remote's own choices from its Settings screen (data/brain/remote-prefs.json: { ip: { theme, weather } }),
// over the add-on's options
const PREFS = new URL('../data/brain/remote-prefs.json', import.meta.url);
let prefs = {};
try { prefs = JSON.parse(readFileSync(PREFS, 'utf8')); } catch { /* none yet */ }
const prefOf = (ip) => prefs[String(ip ?? '').replace(/^::ffff:/, '')] ?? {};
function prefSet(ip, k, v) {
  const key = String(ip ?? '').replace(/^::ffff:/, '');
  prefs[key] = { ...prefOf(key), [k]: v };
  try { writeFileSync(PREFS, JSON.stringify(prefs)); } catch { /* kept in memory */ }
}
const themeMode = () => {
  let m = process.env.NEEO_THEME;
  try { m = prefOf(ctx.getStore()?.who).theme ?? m; } catch { /* at load */ }
  return ['light', 'auto'].includes(m) ? m : 'dark';
};
const themeWanted = () => { const m = themeMode(); return THEMES[m === 'auto' ? (ha.states.get?.('sun.sun')?.state ?? 'above_horizon') === 'above_horizon' ? 'light' : 'dark' : m]; };
const themeNow = () => { try { return REMOTES.get(addr(ctx.getStore()?.who))?.theme ?? themeWanted(); } catch { return themeWanted(); } }; // (before the remotes' state exists: at load)
export const uiTheme = () => themeNow();
const c = new Proxy({}, { get: (_, k) => themeNow()[k] });

// ── xml helpers ───────────────────────────────────────────────────────
const A = (hex) => '#FF' + hex.replace('#', '').slice(0, 6).toUpperCase();
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// the remote's fonts hold 0x20..0x7E only: anything else is folded or dropped
const asc = (s, max = 60) => {
  const t = String(s ?? '').normalize('NFKD').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u00B0/g, ' ').replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '.' : t;
};
const TA = (id) => `TriggerAction('${id}')`;
const GO = (id, dir = 1) => `ChangeScreen('${id}',${dir})`;
const mix = (hex, to, f) => '#' + [0, 2, 4].map((i) => Math.round(parseInt(hex.slice(1 + i, 3 + i), 16) * (1 - f) + parseInt(to.slice(1 + i, 3 + i), 16) * f).toString(16).padStart(2, '0')).join('');

const text = (x, y, w, h, s, { font = 'small', color = c.ink1, align = 'Left' } = {}) =>
  `<textView x="${x}" y="${y}" height="${h}" width="${w}" alignment="${align}" font="${font}" textColor="${A(color)}" text="${esc(asc(s))}"/>`;
/** A native text button. on = amber fill (selected / on). */
function btn(x, y, w, h, label, click, { on = false, font = 'normal', r = 14, dim = false, align = 'Center', pad = 0 } = {}) {
  const bg = on ? c.amber : c.surface, fg = on ? c.amberInk : dim ? c.ink2 : c.ink0;
  return `<button x="${x}" y="${y}" height="${h}" width="${w}" alignment="${align}" edgeRadius="${r}" onClick="${esc(click)}" backgroundColor="${A(bg)}" activeBackgroundColor="${A(on ? mix(c.amber, '#000000', 0.15) : c.lit)}" font="${font}" text="${esc(' '.repeat(pad) + asc(label, 24))}" textColor="${A(fg)}" activeTextColor="${A(fg)}"/>`;
}
// glyphs of the stock icon font `symbol` (docs/REMOTE-ASSETS.md 4)
const SYMBOL = { tv: 'e00d', light: 'e071', thermostat: 'e032', open: 'e08a', power: 'e028', scenario: 'e01d', bed: 'e016', refresh: 'e069', script: 'e00c', movie: 'e07a', lamp: 'e073', home: 'e088', sofa: 'e04e', kitchen: 'e059', flower: 'e05e', room: 'e057', garage: 'e04f' };
/** A square native button holding only a 58 px glyph. */
function iconBtn(x, y, s, icon, click) {
  return `<button x="${x}" y="${y}" height="${s}" width="${s}" onClick="${esc(click)}" backgroundColor="${A(c.surface)}" activeBackgroundColor="${A(c.lit)}" edgeRadius="18"`
    + ` icoFont="symbol" icoChar="#${SYMBOL[icon] ?? SYMBOL.room}" icoColor="${A(c.amber)}" activeIcoColor="${A(c.amber)}" alignment="Center" text=""/>`;
}
/** A row: the icon on the left, the name to its right (two buttons, the same target; nothing is layered). */
const iconRow = (y, h, icon, name, click) => iconBtn(P, y, h, icon, click) + btn(P + h + 8, y, W - 2 * P - h - 8, h, name, click, { font: 'large', align: 'Left', pad: 2, r: 18 });

// Pictures (cards.js draws them, brain.js serves them at neeo/c/<hash>): icon and text in one button, which the
// firmware's own button cannot do (its icon always sits above its text). Lucide icons the upstream set lacks:
const PIC_ICONS = { bed: 'bed-double', sofa: 'sofa', kitchen: 'cooking-pot', door: 'door-open', thermometer: 'thermometer', cctv: 'cctv', blinds: 'blinds',
  stairs: 'stairs-arrow-up-right', purifier: 'air-vent', laundry: 'washing-machine', printer: 'printer-3d', music: 'music', speaker: 'speaker', wled: 'sparkles', sun: 'sun',
  warehouse: 'warehouse', bulb: 'lightbulb', apps: 'layout-grid', prev: 'skip-back', next: 'skip-forward', pause: 'pause', play: 'play', shuffle: 'shuffle', repeat: 'repeat', library: 'library', settings: 'settings', reload: 'refresh-cw', dockr: 'house', theme: 'sun-moon', cloud: 'cloud', fw: 'cpu', bell: 'bell-ring', info: 'info', chev: 'chevron-right', car: 'car', tlock: 'lock', tunlock: 'lock-open', fan: 'fan', shield: 'shield-check', zap: 'zap', frunk: 'package-open', tonneau: 'panel-top-open', plug: 'plug-zap', flash: 'flashlight', honk: 'megaphone', snow: 'snowflake', minus: 'minus', plus: 'plus', seat: 'armchair', flame: 'flame', sensors: 'activity', temps: 'thermometer', doors: 'door-closed', motion: 'footprints', occupancy: 'footprints', leaks: 'droplets', humidity: 'droplet', air: 'wind', server: 'server', nas: 'hard-drive', closet: 'thermometer' };
{
  const dir = path.join(path.dirname(createRequire(import.meta.url).resolve('lucide-static/package.json')), 'icons');
  for (const [ours, lucide] of Object.entries(PIC_ICONS)) {
    if (ICONS[ours]) continue;
    try { const svg = readFileSync(path.join(dir, `${lucide}.svg`), 'utf8'); ICONS[ours] = { inner: svg.slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.lastIndexOf('</svg>')).trim(), filled: false }; } catch { /* drawn without */ }
  }
}
/** One picture button: a white icon on the left, the name in white beside it, on the firmware's own dark background
 *  (so the pressed colour still works). The placeholder shows the name until the picture has arrived. */
function picRow(x, y, w, h, icon, name, click) {
  const z = Math.min(40, Math.round(h * 0.45));
  const url = card({ w, h, ops: [
    { o: 'i', n: icon, x: 26, y: Math.round((h - z) / 2), z, c: c.ink0 },
    { o: 't', x: 26 + z + 22, y: Math.round(h / 2 + 10), w: w - (26 + z + 22) - 16, s: name, z: 28, wt: 600, c: c.ink0 }
  ] });
  return `<button image="${url}" placeholderText="${esc(asc(name) || '.')}" placeholderTextColor="${A(c.ink2)}" onClick="${esc(click)}" x="${x}" y="${y}" width="${w}" height="${h}"`
    + ` backgroundColor="${A(c.surface)}" activeBackgroundColor="${A(c.lit)}" edgeRadius="18"/>`;
}
const ROOM_PIC = { bed: 'bed', sofa: 'sofa', kitchen: 'kitchen', home: 'door', stairs: 'stairs', sun: 'sun', garage: 'warehouse' };
/** A tile drawn as a picture (an icon the remote's own font lacks): the icon above its label, centred, like tile(). */
function picTile(x, y, w, h, icon, name, click, { on = false, hold = false } = {}) {
  const z = Math.min(38, Math.round(h * 0.3)), fg = on ? c.amberInk : c.ink0;
  const url = card({ w, h, ops: [
    { o: 'i', n: icon, x: Math.round((w - z) / 2), y: Math.round(h * 0.26), z, c: fg },
    { o: 't', x: Math.round(w / 2), y: Math.round(h * 0.73), w: w - 16, s: name, z: 17, wt: 400, c: fg, a: 'middle' }
  ] });
  // lit (Dec 22): the same picture in the dark ink on the amber the native lit tiles use
  return `<button image="${url}" placeholderText="${esc(asc(name) || '.')}" placeholderTextColor="${A(on ? c.amberInk : c.ink2)}" ${hold ? 'onLongPress' : 'onClick'}="${esc(click)}" x="${x}" y="${y}" width="${w}" height="${h}"`
    + ` backgroundColor="${A(on ? c.amber : c.surface)}" activeBackgroundColor="${A(on ? mix(c.amber, '#000000', 0.15) : c.lit)}" edgeRadius="18"/>`;
}
const PIC_TILES = new Set(['blinds', 'purifier', 'laundry', 'printer', 'music', 'speaker', 'wled', 'warehouse', 'bulb']);
/** A native button with a 58 px glyph and a label under it. */
// hold: the tile acts on a long press only (a tap does nothing): the garage door
function tile(x, y, w, h, icon, label, click, { on = false, hold = false } = {}) {
  if (PIC_TILES.has(icon)) return picTile(x, y, w, h, icon, label, click, { on, hold });
  const bg = on ? c.amber : c.surface, fg = on ? c.amberInk : c.ink0;
  return `<button x="${x}" y="${y}" height="${h}" width="${w}" ${hold ? 'onLongPress' : 'onClick'}="${esc(click)}" backgroundColor="${A(bg)}" activeBackgroundColor="${A(on ? mix(c.amber, '#000000', 0.15) : c.lit)}" edgeRadius="18"`
    + ` icoFont="symbol" icoChar="#${SYMBOL[icon] ?? SYMBOL.room}" icoColor="${A(fg)}" activeIcoColor="${A(fg)}"`
    + ` alignment="Center" font="small" text="${esc(asc(label, 24))}" textColor="${A(fg)}" activeTextColor="${A(fg)}"/>`;
}
// ── light colour ──────────────────────────────────────────────────────
const modes = (id) => at(id, 'supported_color_modes') ?? [];
const hasCt = (id) => modes(id).includes('color_temp');
const hasColor = (id) => modes(id).some((m) => ['hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(m));
const hasTone = (id) => hasCt(id) || hasColor(id);
const kRange = (id) => [Number(at(id, 'min_color_temp_kelvin') ?? 2000), Number(at(id, 'max_color_temp_kelvin') ?? 6500)];
// where the white-tone knob sits: 0 = warmest, 100 = coolest (the middle when the light shows a colour)
const tonePos = (id) => {
  const o = setLevels.get(`${id}#ct`);
  if (o && Date.now() < o.until) return o.v;
  const k = Number(at(id, 'color_temp_kelvin')), [lo, hi] = kRange(id);
  return isFinite(k) && at(id, 'color_mode') === 'color_temp' ? Math.round(((k - lo) / Math.max(1, hi - lo)) * 100) : 50;
};
const SWATCHES = [
  ['Red', 0, 100], ['Orange', 25, 100], ['Yellow', 50, 100], ['Green', 120, 100],
  ['Cyan', 185, 100], ['Blue', 230, 100], ['Purple', 275, 100], ['Pink', 320, 65]
];
const WHITES = [['Warm', 2700], ['Neutral', 4000], ['Daylight', 6000]];
const hsvHex = (h, s, v = 1) => {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * (s / 100) * Math.max(0, Math.min(k, 4 - k, 1)); };
  return '#' + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
};
/** A colour swatch: the button is the colour; a white frame marks the light's current colour. */
const swatch = (x, y, w, h, hex, name, click, sel) =>
  `<button x="${x}" y="${y}" height="${h}" width="${w}" alignment="Center" edgeRadius="14" onClick="${esc(click)}" backgroundColor="${A(hex)}" activeBackgroundColor="${A(mix(hex, '#000000', 0.25))}"`
  + ` frameColor="${sel ? '#FFFFFFFF' : '#00000000'}" font="normal" text="${esc(asc(name))}" textColor="${A(hsvLight(hex) ? '#1a1a1a' : '#ffffff')}" activeTextColor="${A(hsvLight(hex) ? '#1a1a1a' : '#ffffff')}"/>`;
const hsvLight = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140; };
/** A light's name as a link to its own screen (a frameless native button, text on the left). */
const nameLink = (x, y, w, h, label, click) =>
  `<button x="${x}" y="${y}" height="${h}" width="${w}" alignment="Left" onClick="${esc(click)}" frameColor="#00000000" activeBackgroundColor="${A(c.lit)}" edgeRadius="10" font="normal" text="${esc(asc(label, 30))}" textColor="${A(c.ink0)}" activeTextColor="${A(c.ink0)}"/>`;

/** The firmware's own slider (element `scrollBar`, as the stock brain writes it; knob = the remote's slider.png).
 *  onValueChange sends the action; how the remote reports the value is read from the raw request (see slider capture). */
// The position goes through a variable, as the stock brain does it (a plain number is not kept: the knob sat at 0):
// value="[[k.sl.<room>.<i>]]" here, and <element key="k.sl.<room>.<i>">57</element> in guidata (sliderVars).
const MAX_LIGHTS = 6; // rows on a Lights screen (each light's own screen too)
// Dec 22: a quick drag to the end sent no value, or one short of it (3 of 0, 97 of 100): the firmware reports the value
// while the knob moves, not where it is let go. onRelease (a slider attribute the firmware reads, REMOTE-ASSETS) sends
// the same action with .r added, to see whether it carries the final value; sliderRaw also takes 1 or less as 0 and
// 99 or more as 100.
const slider = (x, y, w, key, change) => `<scrollBar value="[[${key}]]" minValue="0" maxValue="100" image="slider.png" onValueChange="${esc(change)}" onRelease="${esc(change.replace(/'\)$/, ".r')"))}" x="${x}" y="${y}" width="${w}" height="4" barColor="${A(c.amber)}" inactiveBarColor="${A(c.track)}"/>`;
const label = (y, s) => text(P, y, W - 2 * P, 22, s.toUpperCase(), { color: c.ink2 });
const bar = (x, y, w, h, pct) => `<progressBar progressBarColor="${A(c.amber)}" backgroundColor="${A(c.track)}" frameColor="${A(c.track)}" x="${x}" y="${y}" height="${h}" width="${w}" value="${Math.max(0, Math.min(100, Math.round(pct)))}"/>`;
/** n buttons in a row across the page (or from x0, w0). */
const row = (y, h, items, gap = 10, x0 = P, w0 = W - 2 * P) => {
  const w = Math.floor((w0 - gap * (items.length - 1)) / items.length);
  return items.map((it, i) => btn(x0 + i * (w + gap), y, w, h, it.label, it.click, it)).join('');
};
/** Buttons in rows of `per`, all the same width (a short last row stays left-aligned); returns [xml, the y after them]. */
function grid(y, h, items, per, gap = 8) {
  const w = Math.floor((W - 2 * P - gap * (per - 1)) / per);
  const xml = items.map((it, i) => btn(P + (i % per) * (w + gap), y + Math.floor(i / per) * (h + gap), w, h, it.label, it.click, it)).join('');
  return [xml, y + Math.ceil(items.length / per) * (h + gap)];
}

// ── state from Home Assistant ─────────────────────────────────────────
// A light's id may be a list (several lights as one row): it is on when any is on, and reads the first one that is on.
const lead = (ids) => ids.find((e) => ha.state(e) === 'on') ?? ids[0];
const st = (id) => (Array.isArray(id) ? (id.some((e) => ha.state(e) === 'on') ? 'on' : ha.state(id[0], 'unavailable')) : ha.state(id, 'unavailable'));
const at = (id, k) => ha.attr(Array.isArray(id) ? lead(id) : id, k);
const isOn = (id) => st(id) === 'on';
// a level just set from a slider stands for 4 s, so the knob does not jump back while Home Assistant catches up
const setLevels = new Map(); // light -> { v, until }
const posOf = (id) => { const p = at(id, 'current_position'); return p != null ? Number(p) : st(id) === 'open' ? 100 : 0; };
const shadeLevelOf = (id) => {
  const o = setLevels.get(id), p = posOf(id);
  if (o && Date.now() < o.until && Math.abs(p - o.v) > 2) return o.v;
  return p;
};
const levelOf = (id) => { const o = setLevels.get(id); return o && Date.now() < o.until ? o.v : pctOf(id); };
// A light row may also be a fan (fan.*): its level is the fan's speed percentage.
const isFan = (id) => String(Array.isArray(id) ? id[0] : id).startsWith('fan.');
const pctOf = (id) => (!isOn(id) ? 0 : isFan(id) ? Math.round(Number(at(id, 'percentage') ?? 100)) || 100 : Math.round(((at(id, 'brightness') ?? 255) / 255) * 100));
const setLevel = (id, v) => (isFan(id)
  ? (v === 0 ? call('fan', 'turn_off', {}, ent(id)) : call('fan', 'set_percentage', { percentage: v }, ent(id)))
  : (v === 0 ? call('light', 'turn_off', {}, ent(id)) : call('light', 'turn_on', { brightness_pct: v }, ent(id))));
const deg = (v) => (v == null || v === '' || isNaN(Number(v)) ? '--' : String(Math.round(Number(v))));
// the matrix input an output shows: the integration's input_id, or a sensor whose state is input_1 to input_8
const routed = (id) => Number(at(id, 'input_id') ?? /^input_(\d+)$/.exec(st(id))?.[1]) || null;
const matrixIn = (tv) => (tv.matrix ? routed(tv.matrix.sensor) : null);
// where the remote's TV keys go now: the TV's own keys, or with keys: 'matrix' the keys of the matrix source it shows
// ({ style, remote } or { press: { key: entity } }); null: none (volume still goes to the TV)
// keysMatrix: the TV keeps its own keys, but while it shows its matrix input the arrows, OK, BACK and MENU follow
// the matrix source like keys: 'matrix' (VOL and MUTE stay on the TV)
const onMatrix = (tv) => !!(tv?.keysMatrix && tv.matrix && awake(tv.media) && at(tv.inputsOn ?? tv.media, 'source') === tv.matrix.input);
// a matrix source button is lit when that source shows: routed on the matrix input, or (matrix.self) its own input picked
const srcLit = (tv, n) => {
  const src = at(tv.inputsOn ?? tv.media, 'source'), self = tv.matrix?.self ?? {};
  if (self[n]) return src === self[n];
  return Number(n) === matrixIn(tv) && (!Object.keys(self).length || src === tv.matrix.input);
};
const keysNow = (tv) => (tv?.keys === 'matrix' || onMatrix(tv) ? MATRIX.keys?.[matrixIn(tv)] ?? null : tv?.keys ?? null);
const keysHint = (tv) => {
  const k = keysNow(tv), vol = tv.volume || tv.keysMatrix ? 'VOL, MUTE: this TV' : null;
  if (tv.keys !== 'matrix' && !onMatrix(tv)) return 'Arrows, OK, BACK, MENU, VOL: this TV';
  const name = MATRIX.sources[matrixIn(tv)] ?? 'the matrix source';
  if (k?.press) return [`${Object.keys(k.press).map((x) => x.toUpperCase()).join(', ')}: ${k.label ?? name}`, vol].filter(Boolean).join('. ');
  if (k) return [`Arrows, OK, BACK, MENU: ${name}`, vol].filter(Boolean).join('. ');
  return vol ?? `${name}: no remote keys`;
};
// a TV and what is switched with it (power, offAlso): on when any of them is; off turns them all off
const awake = (e) => !['off', 'standby', 'unavailable', 'unknown', undefined, null, ''].includes(st(e));
const tvGroupOn = (tv) => [tv.media, ...(tv.power ?? [])].some(awake);
const offIds = (tv) => [tv.media, ...(tv.power ?? []), ...(tv.offAlso ?? [])];
// TVs being woken from here: media -> { at, label } (shown as "Turning on" until Home Assistant reports it on)
const waking = new Map();
const wakingNow = (tv) => Date.now() - (waking.get(tv.media)?.at ?? 0) < 30_000; // woken from here in the last 30 s
function tvSummary(tv) {
  const s = st(tv.media), w = waking.get(tv.media);
  if (w && s !== 'on' && Date.now() - w.at < (tv.slowWake ? 45_000 : 25_000)) return w.label;
  if (s === 'unavailable' || s === 'unknown') return tv.art && isOn(tv.art) ? 'Art mode' : 'Off or asleep';
  if (s === 'off' || s === 'standby') return tv.art && isOn(tv.art) ? 'Art mode' : 'Off';
  const src = at(tv.inputsOn ?? tv.media, 'source');
  const named = tv.inputs?.find(([k]) => k === src)?.[1];
  const m = tv.matrix && at(tv.media, 'source') === tv.matrix.input ? MATRIX.sources[matrixIn(tv)] : null;
  return ['On', src ? (named && named !== src ? `${src} (${named})` : src) : null, m].filter(Boolean).join(' - ');
}
const shadeText = (id) => {
  const s = st(id), p = at(id, 'current_position');
  if (s === 'unavailable') return 'offline';
  if (s === 'opening' || s === 'closing') return s;
  return p != null ? (p >= 99 ? 'open' : p <= 1 ? 'closed' : `${p}% open`) : s;
};

// ── keys ──────────────────────────────────────────────────────────────
// logical key -> the command each remote style takes
const KEYMAP = {
  samsung: { up: 'KEY_UP', down: 'KEY_DOWN', left: 'KEY_LEFT', right: 'KEY_RIGHT', ok: 'KEY_ENTER', back: 'KEY_RETURN', home: 'KEY_HOME', chup: 'KEY_CHUP', chdown: 'KEY_CHDOWN', volup: 'KEY_VOLUP', voldown: 'KEY_VOLDOWN', mute: 'KEY_MUTE' },
  // the Denon's on-screen menu, through denon_marantz_avr.get_command (MENU opens its setup menu)
  denon: { up: 'MNCUP', down: 'MNCDN', left: 'MNCLT', right: 'MNCRT', ok: 'MNENT', back: 'MNRTN', home: 'MNMEN ON' },
  androidtv: { up: 'DPAD_UP', down: 'DPAD_DOWN', left: 'DPAD_LEFT', right: 'DPAD_RIGHT', ok: 'DPAD_CENTER', back: 'BACK', home: 'HOME', chup: 'CHANNEL_UP', chdown: 'CHANNEL_DOWN', volup: 'VOLUME_UP', voldown: 'VOLUME_DOWN', mute: 'MUTE' }
};
const K = (ref, k) => TA(`zzk.${ref}.${k}`);
const hasVol = (tv) => !!(tv?.volume || tv?.keys);
const volKeys = (ref, tv) => (hasVol(tv) ? {
  VOLUP: { p: K(ref, 'volup'), lr: K(ref, 'volup') }, VOLDOWN: { p: K(ref, 'voldown'), lr: K(ref, 'voldown') }, MUTE: { p: K(ref, 'mute') }
} : {});
const tvKeys = (ref, tv) => ({
  ...volKeys(ref, tv),
  ...(tv.keys ? {
    UP: { p: K(ref, 'up'), lr: K(ref, 'up') }, DOWN: { p: K(ref, 'down'), lr: K(ref, 'down') },
    LEFT: { p: K(ref, 'left'), lr: K(ref, 'left') }, RIGHT: { p: K(ref, 'right'), lr: K(ref, 'right') },
    OK: { p: K(ref, 'ok') }, BACK: { p: K(ref, 'back') }, MENU: { p: K(ref, 'home') }
  } : {})
});
// a TV's device screen (tv.subs): arrows, OK, BACK, MENU go to that device; VOL / MUTE as on the TV screen
const KS = (ref, sub, k) => TA(`zzk.${ref}.${sub}.${k}`);
const subKeys = (ref, tv, sub) => ({
  ...volKeys(ref, tv),
  UP: { p: KS(ref, sub, 'up'), lr: KS(ref, sub, 'up') }, DOWN: { p: KS(ref, sub, 'down'), lr: KS(ref, sub, 'down') },
  LEFT: { p: KS(ref, sub, 'left'), lr: KS(ref, sub, 'left') }, RIGHT: { p: KS(ref, sub, 'right'), lr: KS(ref, sub, 'right') },
  OK: { p: KS(ref, sub, 'ok') }, BACK: { p: KS(ref, sub, 'back') }, MENU: { p: KS(ref, sub, 'home') }
});
const subOfMode = (tv, k) => (tv.subs ?? []).findIndex((s) => (s.modes ?? []).includes(k));
const SETTINGS = { MENU: { lp: GO('settings', 1) } }; // while developing: the remote's own Settings (Reload)

// ── POWER held: a menu (Dec 26, after upstream's configurable POWER-hold menu, 23 Dec) ──
// Every room's "All Off" / "Goodnight" activity, then room-config's POWER_MENU entries ({ name, id }: a script, scene,
// switch or button turned on / pressed), then the remote's own "Turn off the remote". BACK goes where you were.
const POWER_LP = "ChangeScreen('zpower',1)";
const powerItems = () => [
  ...ROOMS.flatMap((r) => (r.activities ?? []).map((a, i) => [r, a, i]).filter(([, a]) => /all off|good ?night|bed ?time|lights off/i.test(a.name))
    .map(([r, a, i]) => ({ name: ROOMS.length > 1 ? `${r.name}: ${a.name}` : a.name, click: TA(`zzs.${r.key}.${i}`), on: a.id }))),
  ...(POWER_MENU ?? []).slice(0, 6).map((m, i) => ({ name: m.name, click: TA(`zzpm.${i}`), on: m.id }))
];

// ── screen definitions ────────────────────────────────────────────────
// each: { id, title, parent (screen id) | null, room (key) | null, keys, body() }
const SCREENS = {};
const def = (id, d) => { SCREENS[id] = { id, ...d }; };
const roomById = Object.fromEntries(ROOMS.map((r) => [r.key, r]));
const tvRef = (r, i) => `${r.key}-${i}`;
const tvOf = (ref) => { const [k, i] = String(ref).split('-'); return roomById[k]?.tvs?.[Number(i)]; };

// Battery (Dec 22): the remote shows its battery from its own variables ([[tr2.battery_percentage]] in its top bar)
// but sends it nowhere. Tried and given up, each on the Rooms screen: the variables in an action (0.8.14), in a
// picture's address (0.8.15) and as a hidden slider's value (0.8.16, its knob showed): none came back filled in.

// the weather entity (add-on option weather, else the first weather.*) and its sky in words
const weatherId = () => process.env.NEEO_WEATHER || [...ha.states.keys()].find((k) => k.startsWith('weather.'));
const COND = { 'clear-night': 'Clear', cloudy: 'Cloudy', exceptional: 'Exceptional', fog: 'Fog', hail: 'Hail', lightning: 'Storms', 'lightning-rainy': 'Storms', partlycloudy: 'Partly cloudy', pouring: 'Heavy rain', rainy: 'Rain', snowy: 'Snow', 'snowy-rainy': 'Sleet', sunny: 'Sunny', windy: 'Windy', 'windy-variant': 'Windy' };
def('zhome', {
  title: 'Rooms', parent: null, room: null, keys: { ...SETTINGS },
  body() {
    const out = [];
    // 448 x 76 = 136 192 B decoded: the 139 000 B image slots (forty of them). Taller rows fall in the sixteen 300 000 B
    // slots, and five of those at once made the remote drop and re-fetch them in a loop (flicker; KNOWLEDGE round 9).
    // the gaps shrink as rooms are added (Dec 22: seven rooms and Security), the rows stay 76 px for the reason above
    // Dec 26 (upstream's weather on Home, 25 Dec): one line on top, the weather entity's temperature and sky
    // (add-on option home_weather false: none; weather: which entity, else the first weather.*)
    const wx = process.env.NEEO_HOME_WEATHER === 'off' || prefOf(who()).weather === false ? null : weatherId(), wxOk = wx && st(wx) !== 'unavailable' && st(wx) !== 'unknown';
    // Dec 26: the remote's own room (room-config REMOTE_ROOM) on the left of that line, the weather then on the right
    const room0 = roomById[REMOTE_ROOM[addr(who())]]?.name, mine = REMOTE_LABEL[addr(who())] ?? (room0 && `${room0} Remote`); // "Kevin's Remote"
    const top = wxOk || mine ? 40 : 0;
    if (mine) out.push(text(P, 4, W - 2 * P, 30, mine, { font: 'normal', color: c.ink0, align: 'Left' }));
    if (wxOk) {
      const tmp = at(wx, 'temperature'), u = String(at(wx, 'temperature_unit') ?? '').replace(/^°/, '');
      const words = `${tmp != null ? `${Math.round(Number(tmp))}${u ? ` ${u}` : ''}  ` : ''}${COND[st(wx)] ?? st(wx)}`;
      // beside "Kevin's Room Remote" the line holds about 40 letters: past that, the temperature alone
      const short = tmp != null ? `${Math.round(Number(tmp))}${u ? ` ${u}` : ''}` : words;
      const say = mine && mine.length + words.length > 40 ? short : words;
      out.push(mine ? text(P + 200, 4, W - 2 * P - 200, 30, say, { font: 'normal', color: c.ink1, align: 'Right' })
        : text(P, 4, W - 2 * P, 30, words, { font: 'normal', color: c.ink1, align: 'Left' }));
    }
    const n = ROOMS.length + (APPS().length ? 1 : 0), h = 76, extra = n > 7 ? 0 : 10;
    const gap = Math.max(4, Math.min(14, Math.floor((H - 16 - top - extra - n * h) / Math.max(1, n - 1))));
    ROOMS.forEach((r, i) => out.push(picRow(P, 8 + top + i * (h + gap), W - 2 * P, h, ROOM_PIC[r.icon] ?? 'home', r.name, GO(`z${r.key}`, 1))));
    if (APPS().length) out.push(picRow(P, 8 + top + ROOMS.length * (h + gap) + extra, W - 2 * P, h, 'apps', 'Apps / Settings', GO('zapps', 1)));
    return out.join('');
  }
});

// Dec 26: Apps, below the rooms: what is not a room (Security now; music, movies and the like later), one row each
const APPS = () => [CAMS.length && { pic: 'cctv', name: SECURITY.name, go: 'zsecurity' },
  ha.states.has(MUSIC_SPEAKER()) && { pic: 'music', name: 'Music Assistant', go: 'zmusic' },
  SEN_GROUPS().length && { pic: 'sensors', name: SENSORS?.name ?? 'Sensors', go: 'zsensors' },
  TESLA?.ids?.battery && ha.states.has(TESLA.ids.battery) && { pic: 'car', name: 'Tesla', go: 'ztesla' },
  SRV_HOSTS().length && { pic: 'server', name: SERVERS?.name ?? 'Servers', go: 'zservers' }].filter(Boolean);
// Dec 28: Settings is the gear at the top right of Apps (d.gear), not a row; Rooms has none
def('zapps', {
  title: 'Apps / Settings', parent: 'zhome', room: null, keys: { ...SETTINGS }, gear: 'zsettings',
  body() {
    const h = 76;
    return APPS().map((a, i) => picRow(P, 8 + i * (h + 14), W - 2 * P, h, a.pic, a.name, GO(a.go, 1))).join('');
  }
});

// ── Sensors (Dec 27): room-config SENSORS, four groups; a summary of each, then each sensor with how long ago it changed
// A line is one sensor (id) or, for occupancy, a place with several (ids): occupied while any is on.
const AIR_KEYS = ['pm25', 'co2', 'co', 'voc', 'word'];
const senIds = (it) => it.ids ?? (it.id ? [it.id] : AIR_KEYS.map((k) => it[k]).filter(Boolean));
const senHas = (it) => senIds(it).some((e) => ha.states.has(e));
const SEN_GROUPS = () => (SENSORS?.groups ?? []).filter((g) => g.items?.some(senHas));
const ago = (it) => {
  const t = Math.max(...senIds(it).map((e) => Date.parse(ha.states.get(e)?.last_changed ?? '')).filter(Number.isFinite)), m = (Date.now() - t) / 60_000;
  if (!Number.isFinite(m) || m < 0) return '';
  return m < 1 ? 'just now' : m < 60 ? `${Math.floor(m)} min ago` : m < 48 * 60 ? `${Math.floor(m / 60)} hours ago`.replace(/^1 hours/, '1 hour') : `${Math.floor(m / 1440)} days ago`;
};
const tempOf = (id) => { const v = Number(id.startsWith('climate.') ? at(id, 'current_temperature') : st(id)); return Number.isFinite(v) ? v : null; };
const dead = (e) => ['unavailable', 'unknown'].includes(st(e));
/** One line's value in words, and whether it wants attention (open, occupied, wet). */
function senValue(kind, it) {
  const ids = senIds(it).filter((e) => ha.states.has(e));
  if (!ids.length || ids.every(dead)) return { v: 'Offline', tone: 'off' };
  if (kind === 'occupancy') { const on = ids.some((e) => st(e) === 'on'); return { v: on ? 'Occupied' : 'Empty', tone: on ? 'warn' : '' }; }
  if (kind === 'air') return airOf(it);
  if (kind === 'humidity') { const h = Number(st(ids[0])); return Number.isFinite(h) ? { v: `${Math.round(h)}%`, tone: '' } : { v: 'Offline', tone: 'off' }; }
  const id = ids[0], s = st(id);
  if (kind === 'temp') {
    const t = tempOf(id); if (t == null) return { v: 'Offline', tone: 'off' };
    const mode = id.startsWith('climate.') && s !== 'off' ? ` (${words(s)})` : '';
    return { v: `${Math.round(t)} F${mode}`, tone: '' };
  }
  const on = s === 'on';
  if (kind === 'door') return { v: on ? 'Open' : 'Closed', tone: on ? 'warn' : '' };
  if (kind === 'motion') return { v: on ? 'Motion' : 'Clear', tone: on ? 'warn' : '' };
  if (kind === 'leak') return { v: on ? 'WET' : 'Dry', tone: on ? 'bad' : '' };
  return { v: words(s), tone: '' };
}
// Air quality: each reading graded, the place takes the worst (PM2.5 ug/m3 12 / 35, CO2 ppm 1000 / 1500, CO ppm 5 / 9,
// a purifier's own word: excellent / good fine, moderate so-so, the rest poor)
const GRADES = ['Good', 'Moderate', 'Poor'];
function airOf(it) {
  const num = (k) => { const v = it[k] && ha.states.has(it[k]) ? Number(st(it[k])) : NaN; return Number.isFinite(v) ? v : null; };
  const pm = num('pm25'), co2 = num('co2'), co = num('co'), voc = num('voc'), word = it.word && ha.states.has(it.word) ? String(st(it.word)).toLowerCase() : null;
  const g = [];
  if (pm != null) g.push(pm <= 12 ? 0 : pm <= 35 ? 1 : 2);
  if (co2 != null) g.push(co2 <= 1000 ? 0 : co2 <= 1500 ? 1 : 2);
  if (co != null) g.push(co < 5 ? 0 : co < 9 ? 1 : 2);
  if (word && !['unavailable', 'unknown'].includes(word)) g.push(['excellent', 'good'].includes(word) ? 0 : word === 'moderate' ? 1 : 2);
  if (!g.length) return { v: 'Offline', tone: 'off', detail: '' };
  const worst = Math.max(...g);
  const detail = [pm != null ? `PM2.5 ${Math.round(pm)}` : null, co2 != null ? `CO2 ${Math.round(co2)} ppm` : null, co != null ? `CO ${Math.round(co)} ppm` : null, voc != null ? `VOC ${Math.round(voc)}` : null].filter(Boolean).join(' - ');
  return { v: GRADES[worst], tone: worst === 2 ? 'bad' : worst === 1 ? 'warn' : '', detail };
}
/** A group in one line: "2 open", "All dry", "64 - 79 F", "Occupied: Living Room" (and how many are offline). */
function senSummary(g) {
  const items = g.items.filter(senHas), vals = items.map((it) => ({ it, ...senValue(g.kind, it) }));
  const off = vals.filter((x) => x.tone === 'off').length, offTxt = off ? ` - ${off} offline` : '';
  if (g.kind === 'temp') {
    const ts = items.map((it) => tempOf(senIds(it)[0])).filter((t) => t != null);
    return { s: (ts.length ? `${Math.round(Math.min(...ts))} - ${Math.round(Math.max(...ts))} F` : 'No readings') + offTxt, tone: '' };
  }
  if (g.kind === 'humidity') {
    const hs = items.map((it) => Number(st(senIds(it)[0]))).filter(Number.isFinite);
    return { s: (hs.length ? `${Math.round(Math.min(...hs))} - ${Math.round(Math.max(...hs))}%` : 'No readings') + offTxt, tone: '' };
  }
  const hot = vals.filter((x) => x.tone === 'warn' || x.tone === 'bad'), names = hot.map((x) => x.it.name).join(', ');
  if (g.kind === 'air') return { s: (hot.length ? hot.map((x) => `${x.v}: ${x.it.name}`).join(', ') : 'All good') + offTxt, tone: hot.some((x) => x.tone === 'bad') ? 'bad' : hot.length ? 'warn' : '' };
  if (g.kind === 'door') return { s: (hot.length ? `${hot.length} open: ${names}` : 'All closed') + offTxt, tone: hot.length ? 'warn' : '' };
  if (g.kind === 'occupancy') return { s: (hot.length ? `Occupied: ${names}` : 'All empty') + offTxt, tone: hot.length ? 'warn' : '' };
  if (g.kind === 'motion') return { s: (hot.length ? `Motion: ${names}` : 'No motion') + offTxt, tone: hot.length ? 'warn' : '' };
  if (g.kind === 'leak') return { s: (hot.length ? `LEAK: ${names}` : 'All dry') + offTxt, tone: hot.length ? 'bad' : '' };
  return { s: '', tone: '' };
}
/** Whether a room of the remote's (ROOMS key) is occupied, from SENSORS' occupancy places (null: no sensor there). */
export function roomOccupied(key) {
  const its = (SENSORS?.groups ?? []).filter((g) => g.kind === 'occupancy').flatMap((g) => g.items).filter((it) => it.room === key && senHas(it));
  return its.length ? its.some((it) => senValue('occupancy', it).v === 'Occupied') : null;
}
const toneColor = (tone) => (tone === 'bad' ? c.bad : tone === 'warn' ? c.amber : tone === 'off' ? c.ink2 : c.ink1);
/** A group's row: its icon, its name, and the summary under it, as one picture. */
function senRow(x, y, w, h, g, click) {
  const sm = senSummary(g), z = 36;
  const url = card({ w, h, ops: [
    { o: 'i', n: g.key in PIC_ICONS ? g.key : 'sensors', x: 24, y: Math.round((h - z) / 2), z, c: c.ink0 },
    { o: 't', x: 24 + z + 20, y: 32, w: w - (24 + z + 20) - 16, s: g.name, z: 25, wt: 600, c: c.ink0 },
    { o: 't', x: 24 + z + 20, y: 58, w: w - (24 + z + 20) - 16, s: sm.s, z: 17, wt: 500, c: toneColor(sm.tone) }] });
  return `<button image="${url}" placeholderText="${esc(asc(g.name) || '.')}" placeholderTextColor="${A(c.ink2)}" onClick="${esc(click)}" x="${x}" y="${y}" width="${w}" height="${h}"`
    + ` backgroundColor="${A(c.surface)}" activeBackgroundColor="${A(c.lit)}" edgeRadius="18"/>`;
}
def('zsensors', {
  title: SENSORS?.name ?? 'Sensors', parent: 'zapps', room: null, keys: { ...SETTINGS },
  body() {
    const h = 76, gap = 14; // 448 x 76: the 139 000 B picture slots (taller ones flicker, see Rooms)
    return SEN_GROUPS().map((g, i) => senRow(P, 8 + i * (h + gap), W - 2 * P, h, g, GO(`zsensors_${g.key}`, 1))).join('');
  }
});
for (const g of SENSORS?.groups ?? []) {
  def(`zsensors_${g.key}`, {
    title: g.name, parent: 'zsensors', room: null, keys: { ...SETTINGS },
    body() {
      // 8 to a page, with Prev / Next once there are more (occupancy will grow, Dec 27)
      const out = [], rh = 72, all = g.items.filter(senHas), S = R(), per = all.length > 9 ? 8 : 9;
      const pages = Math.max(1, Math.ceil(all.length / per)), page = Math.min(S.spage?.[g.key] ?? 0, pages - 1);
      if (pages > 1) out.push(row(8 + per * rh + 4, 52, [{ label: '< Prev', click: TA(`zzsen.prev.${g.key}`), dim: page === 0 }, { label: `${page + 1} / ${pages}`, click: TA('zzpoke'), dim: true }, { label: 'Next >', click: TA(`zzsen.next.${g.key}`), dim: page >= pages - 1 }]));
      all.slice(page * per, page * per + per).forEach((it, i) => {
        const y = 8 + i * rh, v = senValue(g.kind, it);
        out.push(text(P, y + 4, W - 2 * P - 150, 32, it.name, { font: 'normal', color: c.ink0 }));
        out.push(text(W - P - 150, y + 4, 150, 32, v.v, { font: 'normal', color: v.tone ? toneColor(v.tone) : c.ink1, align: 'Right' }));
        const n = senIds(it).filter((e) => ha.states.has(e)).length;
        out.push(text(P, y + 36, W - 2 * P, 22, [v.detail, ago(it), g.kind === 'occupancy' && n > 1 ? `${n} sensors` : null].filter(Boolean).join(' - '), { color: c.ink2 }));
        out.push(bar(P, y + rh - 6, W - 2 * P, 1, 0));
      });
      return out.join('');
    }
  });
}

// ── Servers (Dec 28): room-config SERVERS. A row per machine with a one-line summary, and the server closets; each
// opens a screen of its stats (a bar under each percentage).
const sNum = (id) => { if (!id || !ha.states.has(id)) return null; const v = Number(st(id)); return Number.isFinite(v) ? v : null; };
const SRV_HOSTS = () => (SERVERS?.hosts ?? []).filter((h) => h.rows.some((r) => [r.id, ...(r.ids ?? [])].some((e) => e && ha.states.has(e))));
const SRV_CLOSETS = () => (SERVERS?.closets ?? []).filter((x) => ha.states.has(x.temp));
const sinceWords = (iso) => {
  const t = Date.parse(iso ?? ''); if (!Number.isFinite(t)) return null;
  const m = (Date.now() - t) / 60_000;
  return m < 60 ? `${Math.max(1, Math.round(m))} min` : m < 48 * 60 ? `${Math.round(m / 60)} hours` : `${Math.floor(m / 1440)} days`;
};
const durWords = (sec) => (sec == null ? null : sec >= 2 * 86400 ? `${(sec / 86400).toFixed(1)} days` : sec >= 3600 ? `${Math.round(sec / 3600)} hours` : `${Math.round(sec / 60)} min`);
const rateWords = (kb) => (kb == null ? '-' : kb >= 1000 ? `${(kb / 1000).toFixed(1)} MB/s` : `${Math.round(kb)} kB/s`);
const sizeWords = (id) => { const v = sNum(id), u = at(id, 'unit_of_measurement'); return v == null ? null : `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${u ?? ''}`.trim(); };
/** One stat in words: { v, tone, pct (for a bar), detail }. */
function srvValue(r) {
  const off = { v: 'Offline', tone: 'off' };
  if (r.kind === 'drives') {
    const have = r.ids.filter((e) => ha.states.has(e)); if (!have.length || have.every(dead)) return off;
    const ok = have.filter((e) => (e.startsWith('binary_sensor.') ? st(e) === 'off' : String(st(e)).toLowerCase() === 'normal')).length;
    const ts = (r.temps ?? []).map(sNum).filter((t) => t != null), hot = ts.length ? Math.max(...ts) : null;
    return { v: ok === have.length ? `${ok} OK` : `${have.length - ok} of ${have.length} bad`, tone: ok === have.length ? '' : 'bad', detail: hot != null ? `Hottest ${Math.round(hot)} F` : '' };
  }
  if (!ha.states.has(r.id) || dead(r.id)) return off;
  if (r.kind === 'since') { const w = sinceWords(st(r.id)); return w ? { v: w, tone: '' } : off; }
  if (r.kind === 'text') return { v: words(st(r.id)), tone: '' };
  const n = sNum(r.id); if (n == null) return { v: words(st(r.id)), tone: '' };
  if (r.kind === 'pct') {
    const tone = n >= (r.bad ?? 90) ? 'bad' : n >= (r.warn ?? 80) ? 'warn' : '';
    const status = r.status && ha.states.has(r.status) ? words(st(r.status)) : null;
    const used = r.size ? sizeWords(r.size) : null, free = r.free ? sizeWords(r.free) : null;
    return { v: `${Math.round(n)}%`, tone, pct: n, detail: [used && `${used} used`, free && `${free} free`, status].filter(Boolean).join(' - ') };
  }
  if (r.kind === 'temp') return { v: `${Math.round(n)} F`, tone: n >= (r.bad ?? 999) ? 'bad' : n >= (r.warn ?? 999) ? 'warn' : '' };
  if (r.kind === 'rate') return { v: rateWords(n), tone: '', detail: r.up ? `Down ${rateWords(n)} - up ${rateWords(sNum(r.up))}` : '' };
  if (r.kind === 'dur') return { v: durWords(n) ?? '-', tone: '', detail: 'of recordings it can keep' };
  return { v: n >= 10 ? String(Math.round(n)) : n.toFixed(2), tone: '' };
}
const closetTone = (x) => { const t = sNum(x.temp), h = sNum(x.humidity); return t == null ? 'off' : t >= (x.bad ?? 95) ? 'bad' : t >= (x.warn ?? 85) || (h != null && h > 60) ? 'warn' : ''; };
/** A machine's summary line: its percentages, worst first in tone. */
function srvSummary(h) {
  const vals = h.rows.map((r) => ({ r, ...srvValue(r) })), live = vals.filter((x) => x.tone !== 'off');
  if (!live.length) return { s: 'Offline', tone: 'off' };
  const s = live.filter((x) => x.r.kind === 'pct' || x.r.kind === 'drives').slice(0, 3).map((x) => `${x.r.name} ${x.v}`).join(' - ');
  return { s, tone: vals.some((x) => x.tone === 'bad') ? 'bad' : vals.some((x) => x.tone === 'warn') ? 'warn' : '' };
}
function srvRow(x, y, w, h, icon, name, sm, click) {
  const z = 36, url = card({ w, h, ops: [
    { o: 'i', n: icon in PIC_ICONS || ICONS[icon] ? icon : 'server', x: 24, y: Math.round((h - z) / 2), z, c: c.ink0 },
    { o: 't', x: 24 + z + 20, y: 32, w: w - (24 + z + 20) - 16, s: name, z: 25, wt: 600, c: c.ink0 },
    { o: 't', x: 24 + z + 20, y: 58, w: w - (24 + z + 20) - 16, s: sm.s, z: 17, wt: 500, c: toneColor(sm.tone) }] });
  return `<button image="${url}" placeholderText="${esc(asc(name) || '.')}" placeholderTextColor="${A(c.ink2)}" onClick="${esc(click)}" x="${x}" y="${y}" width="${w}" height="${h}"`
    + ` backgroundColor="${A(c.surface)}" activeBackgroundColor="${A(c.lit)}" edgeRadius="18"/>`;
}
def('zservers', {
  title: SERVERS?.name ?? 'Servers', parent: 'zapps', room: null, keys: { ...SETTINGS },
  body() {
    const h = 76, gap = 14, out = [], hosts = SRV_HOSTS();
    hosts.forEach((m, i) => out.push(srvRow(P, 8 + i * (h + gap), W - 2 * P, h, m.icon ?? 'server', m.name, srvSummary(m), GO(`zservers_${m.key}`, 1))));
    const cl = SRV_CLOSETS();
    if (cl.length) {
      const hot = cl.filter((x) => ['warn', 'bad'].includes(closetTone(x)));
      // the ones to look at first (hot, warm, damp), else the range
      const word = (x) => { const t = sNum(x.temp); return closetTone(x) === 'bad' ? `${x.name} hot (${Math.round(t)} F)` : t >= (x.warn ?? 85) ? `${x.name} warm (${Math.round(t)} F)` : `${x.name} damp`; };
      const ts = cl.filter((x) => !x.note).map((x) => sNum(x.temp)).filter((t) => t != null);
      const sm = { s: hot.length ? hot.map(word).join(' - ') : `All fine: ${Math.round(Math.min(...ts))} - ${Math.round(Math.max(...ts))} F`, tone: hot.some((x) => closetTone(x) === 'bad') ? 'bad' : hot.length ? 'warn' : '' };
      out.push(srvRow(P, 8 + hosts.length * (h + gap), W - 2 * P, h, 'closet', 'Server closets', sm, GO('zservers_closets', 1)));
    }
    return out.join('');
  }
});
for (const m of SERVERS?.hosts ?? []) {
  def(`zservers_${m.key}`, {
    title: m.name, parent: 'zservers', room: null, keys: { ...SETTINGS },
    body() {
      const out = [], rh = 80;
      if (m.sub) out.push(text(P, 0, W - 2 * P, 24, m.sub, { color: c.ink2 }));
      const y0 = m.sub ? 30 : 8;
      m.rows.slice(0, 8).forEach((r, i) => {
        const y = y0 + i * rh, v = srvValue(r);
        out.push(text(P, y + 4, W - 2 * P - 190, 32, r.name, { font: 'normal', color: c.ink0 }));
        out.push(text(W - P - 190, y + 4, 190, 32, v.v, { font: 'normal', color: v.tone ? toneColor(v.tone) : c.ink1, align: 'Right' }));
        if (v.pct != null) out.push(bar(P, y + 42, W - 2 * P, 6, v.pct));
        if (v.detail) out.push(text(P, y + (v.pct != null ? 50 : 38), W - 2 * P, 22, v.detail, { color: c.ink2 }));
        if (v.pct == null) out.push(bar(P, y + rh - 8, W - 2 * P, 1, 0));
      });
      return out.join('');
    }
  });
}
def('zservers_closets', {
  title: 'Server closets', parent: 'zservers', room: null, keys: { ...SETTINGS },
  body() {
    const out = [], rh = 100;
    SRV_CLOSETS().forEach((x, i) => {
      const y = 8 + i * rh, t = sNum(x.temp), h = sNum(x.humidity), b = sNum(x.battery), tone = closetTone(x);
      out.push(text(P, y + 4, W - 2 * P - 150, 32, x.name, { font: 'normal', color: c.ink0 }));
      out.push(text(W - P - 150, y + 4, 150, 32, t == null ? 'Offline' : `${Math.round(t)} F`, { font: 'normal', color: tone ? toneColor(tone) : c.ink1, align: 'Right' }));
      out.push(text(P, y + 40, W - 2 * P, 24, [x.note, h != null ? `Humidity ${Math.round(h)}%` : null, b != null ? `Battery ${Math.round(b)}%` : null, tone === 'bad' ? 'Hot' : tone === 'warn' ? (t >= (x.warn ?? 85) ? 'Warm' : 'Damp') : null].filter(Boolean).join(' - '), { color: tone && tone !== 'off' ? toneColor(tone) : c.ink2 }));
      out.push(bar(P, y + rh - 14, W - 2 * P, 1, 0));
    });
    return out.join('');
  }
});

// ── Tesla (Dec 27): room-config TESLA, one car. The main screen: battery and charging, the state in two lines, nine
// controls, then Charging and Climate. Unlock, frunk, tonneau, charge port and vents need a second press within 6 s.
const T = () => TESLA?.ids ?? {};
const ARM_MS = 6000, ARMED = new Set(['unlock', 'frunk', 'tonneau', 'port', 'vents']);
const tNum = (id) => { const v = Number(st(id)); return Number.isFinite(v) ? v : null; };
const hhmm = (iso) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) && t > Date.now() ? new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : null; };
const armedFor = (k) => { const a = R().tArm; return a && a.k === k && Date.now() - a.at < ARM_MS; };
function tHead(out, y) { // the battery, big, and the charge beside it
  const t = T(), b = tNum(t.battery), ch = String(st(t.charging)), pw = tNum(t.power), lim = tNum(t.limit), full = hhmm(st(t.full));
  out.push(text(P, y, 190, 70, b != null ? `${Math.round(b)}%` : '--', { font: 'xlargelight', color: c.ink0 }));
  const charging = ch === 'charging';
  out.push(text(P + 190, y + 4, W - 2 * P - 190, 30, charging ? `Charging${pw ? ` ${pw} kW` : ''}` : ch === 'complete' ? 'Charge complete' : st(t.cable) === 'on' ? 'Plugged in' : words(ch === 'disconnected' ? 'not plugged in' : ch), { font: 'normal', color: charging ? c.amber : c.ink1, align: 'Right' }));
  out.push(text(P + 190, y + 38, W - 2 * P - 190, 26, [charging && full ? `Full at ${full}` : null, lim != null ? `Limit ${Math.round(lim)}%` : null].filter(Boolean).join(' - '), { color: c.ink2, align: 'Right' }));
  out.push(bar(P, y + 76, W - 2 * P, 12, b ?? 0));
}
function tTile(x, y, w, h, k, icon, label, { on = false } = {}) {
  const armed = armedFor(k);
  return iconTile(x, y, w, h, icon, armed ? 'Press again' : label, TA(`zztz.${k}`), { on: on || armed });
}
def('ztesla', {
  title: TESLA?.name ?? 'Tesla', parent: 'zapps', room: null, keys: { ...SETTINGS },
  body() {
    const t = T(), out = [];
    tHead(out, 6);
    const locked = st(t.lock) === 'locked', inT = tNum(t.inside), outT = tNum(t.outside), sentry = st(t.sentry) === 'on';
    const online = st(t.online) !== 'off';
    out.push(text(P, 104, W - 2 * P, 26, [online ? null : 'Asleep', locked ? 'Locked' : 'UNLOCKED', sentry ? 'Sentry on' : null, inT != null ? `Inside ${Math.round(inT)} F` : null, outT != null ? `Outside ${Math.round(outT)} F` : null, st(t.home) === 'on' ? 'Home' : null].filter(Boolean).join(' - '), { color: locked ? c.ink1 : c.amber }));
    const open = [...(t.doors ?? []).filter((e) => st(e) === 'on').map((e) => words(String(at(e, 'friendly_name') ?? e).replace(/^CyberTruck /, ''))),
      ...(t.windows ?? []).filter((e) => st(e) === 'on').map((e) => words(String(at(e, 'friendly_name') ?? e).replace(/^CyberTruck /, ''))),
      st(t.frunk) === 'open' ? 'Frunk' : null, st(t.tonneau) === 'open' ? 'Tonneau' : null, st(t.vents) === 'open' ? 'Vents' : null].filter(Boolean);
    out.push(text(P, 132, W - 2 * P, 26, open.length ? `Open: ${open.join(', ')}` : 'Doors, windows, frunk and tonneau closed', { color: open.length ? c.amber : c.ink2 }));
    const w3 = Math.floor((W - 2 * P - 20) / 3), th = 84, y0 = 170, gy = 94, X = (i) => P + i * (w3 + 10);
    const clOn = st(t.climate) !== 'off' && st(t.climate) !== 'unavailable', tonneau = st(t.tonneau), port = st(t.port), vents = st(t.vents);
    out.push(tTile(X(0), y0, w3, th, locked ? 'unlock' : 'lock', locked ? 'tlock' : 'tunlock', locked ? 'Locked' : 'Unlocked', { on: !locked }));
    out.push(tTile(X(1), y0, w3, th, 'climate', 'fan', clOn ? 'Climate on' : 'Climate', { on: clOn }));
    out.push(tTile(X(2), y0, w3, th, 'sentry', 'shield', sentry ? 'Sentry on' : 'Sentry', { on: sentry }));
    out.push(tTile(X(0), y0 + gy, w3, th, 'frunk', 'frunk', st(t.frunk) === 'open' ? 'Frunk open' : 'Frunk', { on: st(t.frunk) === 'open' }));
    out.push(tTile(X(1), y0 + gy, w3, th, 'tonneau', 'tonneau', tonneau === 'open' ? 'Close tonneau' : 'Tonneau', { on: tonneau === 'open' }));
    out.push(tTile(X(2), y0 + gy, w3, th, 'port', 'plug', port === 'open' ? 'Close port' : 'Charge port', { on: port === 'open' }));
    out.push(tTile(X(0), y0 + 2 * gy, w3, th, 'flash', 'flash', 'Flash'));
    out.push(tTile(X(1), y0 + 2 * gy, w3, th, 'honk', 'honk', 'Honk'));
    out.push(tTile(X(2), y0 + 2 * gy, w3, th, 'vents', 'snow', vents === 'open' ? 'Close vents' : 'Vent windows', { on: vents === 'open' }));
    const yb = y0 + 3 * gy + 8, w2 = Math.floor((W - 2 * P - 10) / 2);
    out.push(btn(P, yb, w2, 68, 'Charging  >', GO('ztesla_charge', 1)), btn(P + w2 + 10, yb, w2, 68, 'Climate  >', GO('ztesla_climate', 1)));
    const a = R().tArm, hint = a && Date.now() - a.at < ARM_MS ? `Press ${words(a.k)} again to confirm` : 'Unlock, frunk, tonneau, port and vents: press twice';
    out.push(text(P, H - 40, W - 2 * P, 24, hint, { color: a && Date.now() - a.at < ARM_MS ? c.amber : c.ink2, align: 'Center' }));
    return out.join('');
  }
});
/** A value with a minus and a plus beside it (the charge limit, the amps, the climate's temperature). */
function stepRow(y, label, value, dn, up) {
  return text(P, y + 14, 170, 34, label, { font: 'normal', color: c.ink1 })
    + iconBtnPic(P + 170, y, 64, 'minus', dn) + text(P + 240, y + 12, W - 2 * P - 240 - 70, 40, value, { font: 'large', color: c.ink0, align: 'Center' })
    + iconBtnPic(W - P - 64, y, 64, 'plus', up);
}
function iconBtnPic(x, y, d, icon, click) {
  const z = 28, url = card({ w: d, h: d, ops: [{ o: 'i', n: icon, x: Math.round((d - z) / 2), y: Math.round((d - z) / 2), z, c: c.ink0 }] });
  return `<button image="${url}" placeholderText="${esc(icon)}" placeholderTextColor="${A(c.ink2)}" onClick="${esc(click)}" x="${x}" y="${y}" width="${d}" height="${d}"`
    + ` backgroundColor="${A(c.surface)}" activeBackgroundColor="${A(c.lit)}" edgeRadius="16"/>`;
}
def('ztesla_charge', {
  title: 'Charging', parent: 'ztesla', room: null, keys: { ...SETTINGS },
  body() {
    const t = T(), out = [];
    tHead(out, 6);
    const on = st(t.charge) === 'on', lim = tNum(t.limit), cur = tNum(t.current), added = tNum(t.added), v = tNum(t.volts), a = tNum(t.amps);
    out.push(btn(P, 110, W - 2 * P, 68, on ? 'Stop charging' : 'Start charging', TA('zztz.charge'), { on }));
    out.push(stepRow(196, 'Limit', lim != null ? `${Math.round(lim)}%` : '-', TA('zztz.limit.dn'), TA('zztz.limit.up')));
    out.push(stepRow(276, 'Current', cur != null ? `${Math.round(cur)} A` : '-', TA('zztz.amps.dn'), TA('zztz.amps.up')));
    out.push(text(P, 360, W - 2 * P, 26, [added != null ? `Added ${added} kWh` : null, v ? `${Math.round(v)} V` : null, a ? `${Math.round(a)} A` : null].filter(Boolean).join(' - '), { color: c.ink2 }));
    const port = st(t.port);
    out.push(tTile(P, 400, W - 2 * P, 84, 'port', 'plug', port === 'open' ? 'Close the charge port' : 'Open the charge port', { on: port === 'open' }));
    out.push(text(P, H - 40, W - 2 * P, 24, 'Limit: 5% a press - Current: 2 A a press', { color: c.ink2, align: 'Center' }));
    return out.join('');
  }
});
const SEAT_W = { off: 'Off', low: 'Low', medium: 'Med', high: 'High' };
def('ztesla_climate', {
  title: 'Climate', parent: 'ztesla', room: null, keys: { ...SETTINGS },
  body() {
    const t = T(), out = [], cl = st(t.climate), on = cl !== 'off' && cl !== 'unavailable', set = Number(at(t.climate, 'temperature'));
    const inT = tNum(t.inside), outT = tNum(t.outside), preset = String(at(t.climate, 'preset_mode') ?? 'off');
    out.push(text(P, 8, W - 2 * P, 30, [inT != null ? `Inside ${Math.round(inT)} F` : null, outT != null ? `Outside ${Math.round(outT)} F` : null].filter(Boolean).join(' - '), { font: 'normal', color: c.ink1 }));
    out.push(btn(P, 48, W - 2 * P, 68, on ? 'Turn climate off' : 'Turn climate on', TA('zztz.climate'), { on }));
    out.push(stepRow(132, 'Set to', Number.isFinite(set) ? `${Math.round(set)} F` : '-', TA('zztz.temp.dn'), TA('zztz.temp.up')));
    const [g] = grid(214, 64, [
      { label: `Defrost ${st(t.defrost) === 'on' ? 'on' : 'off'}`, click: TA('zztz.defrost'), on: st(t.defrost) === 'on' },
      { label: `Mode: ${preset === 'off' ? 'Normal' : words(preset)}`, click: TA('zztz.preset'), on: preset !== 'off' },
      { label: `Seat L heat ${SEAT_W[st(t.seatL)] ?? '-'}`, click: TA('zztz.sel.seatL'), on: !['off', 'unavailable'].includes(st(t.seatL)), font: 'small' },
      { label: `Seat R heat ${SEAT_W[st(t.seatR)] ?? '-'}`, click: TA('zztz.sel.seatR'), on: !['off', 'unavailable'].includes(st(t.seatR)), font: 'small' },
      { label: `Seat L cool ${SEAT_W[st(t.coolL)] ?? '-'}`, click: TA('zztz.sel.coolL'), on: !['off', 'unavailable'].includes(st(t.coolL)), font: 'small' },
      { label: `Seat R cool ${SEAT_W[st(t.coolR)] ?? '-'}`, click: TA('zztz.sel.coolR'), on: !['off', 'unavailable'].includes(st(t.coolR)), font: 'small' },
      { label: `Wheel heat ${SEAT_W[st(t.wheel)] ?? '-'}`, click: TA('zztz.sel.wheel'), on: !['off', 'unavailable'].includes(st(t.wheel)), font: 'small' }], 2, 10);
    out.push(g);
    out.push(text(P, H - 40, W - 2 * P, 24, 'Seats and wheel: each press steps Off, Low, Med, High', { color: c.ink2, align: 'Center' }));
    return out.join('');
  }
});

// ── Settings (Dec 27, after upstream's): this remote's own settings, one row each: icon, name, its state at the right
const THEME_NEXT = { dark: 'light', light: 'auto', auto: 'dark' }, cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
function setRow(x, y, w, h, icon, name, state, click, { on = false, dim = false } = {}) {
  const z = 28, url = card({ w, h, ops: [
    { o: 'i', n: icon, x: 20, y: Math.round((h - z) / 2), z, c: dim ? c.ink2 : c.ink0 },
    { o: 't', x: 20 + z + 18, y: Math.round(h / 2 + 9), w: 190, s: name, z: 24, wt: 600, c: dim ? c.ink2 : c.ink0 },
    { o: 't', x: w - 46, y: Math.round(h / 2 + 7), w: w - 46 - (20 + z + 18 + 190), s: state, z: 17, wt: 500, c: on ? c.amber : c.ink2, a: 'end' },
    ...(dim ? [] : [{ o: 'i', n: 'chev', x: w - 38, y: Math.round((h - 22) / 2), z: 22, c: c.ink2 }])] });
  return `<button image="${url}" placeholderText="${esc(asc(name) || '.')}" placeholderTextColor="${A(c.ink2)}" onClick="${esc(click)}" x="${x}" y="${y}" width="${w}" height="${h}"`
    + ` backgroundColor="${A(c.surface)}" activeBackgroundColor="${A(c.lit)}" edgeRadius="16"/>`;
}
function fwText(ip) {
  const run = runningFirmware(ip), want = buildOf(ip) ?? (process.env.NEEO_FW_BUILD && process.env.NEEO_FW_BUILD !== 'off' ? process.env.NEEO_FW_BUILD : null);
  if (!run && !want) return { s: 'Stock', on: false };
  if (!run) return { s: `${want} (not seen yet)`, on: false };
  if (!want || run === want) return { s: `${run} (${buildVersion(run)}), up to date`, on: false };
  return { s: buildFeatures(want).selfInstall && process.env.NEEO_FW_SELF !== 'off' ? `${want} installs on the dock` : `${want} ready`, on: true };
}
def('zsettings', {
  title: 'Settings', parent: 'zapps', room: null, keys: { ...SETTINGS },
  body() {
    const ip = who(), S = R(), out = [], h = 64, gap = 10;
    const mode = (() => { const m = prefOf(ip).theme ?? process.env.NEEO_THEME; return ['light', 'auto'].includes(m) ? m : 'dark'; })();
    const themePend = !!S.theme && S.theme !== themeWanted();
    const dockable = !!buildFeatures(buildOf(ip)).dock, why = dockHoldWhy(ip), stalled = !!why && /stall|freeze/i.test(why);
    const fw = fwText(ip), wxOn = process.env.NEEO_HOME_WEATHER !== 'off' && prefOf(ip).weather !== false;
    const rows = [
      ['reload', 'Reload', themePend ? '1 change waiting' : '', 'ReloadGUI()', { on: themePend }],
      ['dockr', 'Dock', dockable ? (dockHeld(ip) ? 'Off' : 'Screen') : 'Needs kc2 firmware', dockable ? TA('zzset.dock') : TA('zzpoke'), { dim: !dockable }],
      ['theme', 'Theme', `${cap(mode)}${themePend ? ', on reload' : ''}`, TA('zzset.theme')],
      ['cloud', 'Weather', wxOn ? 'On' : 'Off', TA('zzset.weather')],
      ['fw', 'Firmware', fw.s, TA('zzpoke'), { on: fw.on }],
      ['bell', 'Problems', stalled ? 'Froze on the dock' : 'None', stalled ? TA('zzset.problems') : TA('zzpoke'), { on: stalled }],
      ['info', 'About', '', GO('zabout', 1)]];
    rows.forEach(([icon, name, state, click, o], i) => out.push(setRow(P, 8 + i * (h + gap), W - 2 * P, h, icon, name, state, click, o ?? {})));
    const hint = themePend ? 'Reload applies the new theme' : stalled ? 'Problems, OK: the docked screen again' : 'OK on Dock, Theme or Weather changes it';
    out.push(text(P, H - 40, W - 2 * P, 24, hint, { color: c.ink2, align: 'Center' }));
    return out.join('');
  }
});
def('zabout', {
  title: 'About', parent: 'zsettings', room: null, keys: { ...SETTINGS },
  body() {
    const ip = who(), e = fwEntries().find((x) => x.ip === ip), run = runningFirmware(ip), out = [];
    const room0 = roomById[REMOTE_ROOM[ip]]?.name;
    const lines = [['Remote', REMOTE_LABEL[ip] ?? (room0 ? `${room0} Remote` : 'Remote')], ['Address', ip], ['Serial', e?.serial ?? '-'],
      ['Firmware', run ? `${run} (${buildVersion(run)})` : 'Stock or not seen yet'], ['Brain', process.env.NEEO_BRAIN_IP || '-'],
      ['Home Assistant', process.env.NEEO_PUBLIC_HOST || '-'], ['Layout', String(GUI_LAYOUT)]];
    lines.forEach(([k, v], i) => {
      out.push(text(P, 12 + i * 60, 190, 30, k, { font: 'normal', color: c.ink2 }));
      out.push(text(P + 190, 12 + i * 60, W - 2 * P - 190, 30, v, { font: 'normal', color: c.ink0, align: 'Right' }));
      out.push(bar(P, 12 + i * 60 + 44, W - 2 * P, 1, 0));
    });
    return out.join('');
  }
});

// ── Music (Dec 26, music.js): now playing on one speaker, and four lists from the Music Assistant library ──
setMusicLog(log);
const MU_KEYS = () => ({ ...SETTINGS, VOLUP: { p: TA('zzmu.vol.up'), lr: TA('zzmu.vol.up') }, VOLDOWN: { p: TA('zzmu.vol.down'), lr: TA('zzmu.vol.down') }, MUTE: { p: TA('zzmu.mute') } });
const MU_ROWS = 7;
/** A picture button: a cover (an outside picture), rounded. */
function artPic(x, y, w, h, u, name, click) {
  const url = card({ w, h, q: 'j', p: true, ops: [{ o: 'r', x: 0, y: 0, w, h, r: 14, c: c.surface }, { o: 'im', u, x: 0, y: 0, w, h, r: 14 }] });
  prewarm(url);
  return `<button image="${url}" placeholderText="${esc(asc(name) || '.')}" placeholderTextColor="${A(c.ink2)}" onClick="${esc(click)}" x="${x}" y="${y}" width="${w}" height="${h}"`
    + ` backgroundColor="${A(c.surface)}" activeBackgroundColor="${A(c.lit)}" edgeRadius="14"/>`;
}
/** One library item: its cover on the left, the name and its artists beside it, as one picture. */
function itemRow(x, y, w, h, it, click) {
  const z = h - 12, tx = z + 22;
  const ops = [{ o: 'r', x: 0, y: 0, w, h, r: 14, c: c.surface }];
  if (it.image) ops.push({ o: 'im', u: it.image, x: 6, y: 6, w: z, h: z, r: 10 });
  else ops.push({ o: 'i', n: 'music', x: 6 + Math.round((z - 30) / 2), y: Math.round((h - 30) / 2), z: 30, c: c.ink2 });
  ops.push({ o: 't', x: tx, y: it.sub ? 30 : Math.round(h / 2 + 8), w: w - tx - 14, s: it.name, z: 22, wt: 600, c: c.ink0 });
  if (it.sub) ops.push({ o: 't', x: tx, y: 55, w: w - tx - 14, s: it.sub, z: 17, wt: 400, c: c.ink1 });
  const url = card({ w, h, q: 'j', p: true, ops });
  prewarm(url);
  return `<button image="${url}" placeholderText="${esc(asc(it.name) || '.')}" placeholderTextColor="${A(c.ink2)}" onClick="${esc(click)}" x="${x}" y="${y}" width="${w}" height="${h}"`
    + ` backgroundColor="${A(c.surface)}" activeBackgroundColor="${A(c.lit)}" edgeRadius="14"/>`;
}
/** A round native button holding a picture of one icon (transparent around it, so the press colour shows). */
function roundIcon(x, y, d, icon, click, { on = false } = {}) {
  const z = Math.round(d * 0.42), url = card({ w: d, h: d, ops: [{ o: 'i', n: icon, x: Math.round((d - z) / 2), y: Math.round((d - z) / 2), z, c: on ? c.amberInk : c.ink0 }] });
  return `<button image="${url}" placeholderText="${esc(icon)}" placeholderTextColor="${A(c.ink2)}" onClick="${esc(click)}" x="${x}" y="${y}" width="${d}" height="${d}"`
    + ` backgroundColor="${A(on ? c.amber : c.surface)}" activeBackgroundColor="${A(on ? mix(c.amber, '#000000', 0.15) : c.lit)}" edgeRadius="${Math.floor(d / 2)}"/>`;
}
/** A tile with an icon above its label (upstream's Queue / Library / Speakers row). */
function iconTile(x, y, w, h, icon, label, click, { on = false } = {}) {
  const z = 26, fg = on ? c.amberInk : c.ink0, url = card({ w, h, ops: [
    { o: 'i', n: icon, x: Math.round((w - z) / 2), y: 12, z, c: fg },
    { o: 't', x: Math.round(w / 2), y: h - 14, w: w - 12, s: label, z: 18, wt: 600, c: fg, a: 'middle' }] });
  return `<button image="${url}" placeholderText="${esc(asc(label) || '.')}" placeholderTextColor="${A(c.ink2)}" onClick="${esc(click)}" x="${x}" y="${y}" width="${w}" height="${h}"`
    + ` backgroundColor="${A(on ? c.amber : c.surface)}" activeBackgroundColor="${A(on ? mix(c.amber, '#000000', 0.15) : c.lit)}" edgeRadius="14"/>`;
}
const mmss = (t) => (Number.isFinite(t) && t >= 0 ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '');
// Dec 26 (Kevin, after upstream's Now playing): a big cover in the middle, the title under it, a progress bar, round
// previous / play-pause / next, then Shuffle / Library / Repeat and what comes next. LEFT / RIGHT change the song, OK
// plays or pauses (the lists keep the D-pad for moving).
def('zmusic', {
  title: 'Now playing', parent: 'zapps', room: null,
  keys: { ...MU_KEYS(), LEFT: { p: TA('zzmu.tp.media_previous_track') }, RIGHT: { p: TA('zzmu.tp.media_next_track') }, OK: { p: TA('zzmu.tp.media_play_pause') } },
  body() {
    const sp = MUSIC_SPEAKER(), s = st(sp), out = [];
    // the cover through Home Assistant: a Music Assistant player's entity_picture is MA's own address, its
    // entity_picture_local the /api/media_player_proxy/ copy (seen 26 Dec on the Frame)
    const title = at(sp, 'media_title'), artist = at(sp, 'media_artist'), album = at(sp, 'media_album_name');
    const pic = [at(sp, 'entity_picture_local'), at(sp, 'entity_picture')].find((u) => typeof u === 'string' && u.startsWith('/api/media_player_proxy/'));
    // idle with a title: Music Assistant keeps the last song (cover and all) after it ends: shown as well
    const playing = s === 'playing', has = !!title && ['playing', 'paused', 'buffering', 'idle', 'on'].includes(s);
    const q = has ? musicQueue(sp, String(title)) : null;
    const ART = 300, ax = Math.round((W - ART) / 2); // 300 x 300: one of the remote's large picture slots
    if (has && pic) out.push(artPic(ax, 4, ART, ART, `hapic:${pic}`, title, TA('zzmu.tp.media_play_pause')));
    else out.push(btn(ax, 4, ART, ART, has ? '' : s === 'unavailable' ? 'Speaker unavailable' : 'Nothing playing', GO('zmusic_lib', 1), { dim: true }));
    out.push(text(P, 318, W - 2 * P, 34, has ? title : asc(at(sp, 'friendly_name') ?? 'Speaker', 40), { font: 'normal', color: c.ink0, align: 'Center' }));
    out.push(text(P, 354, W - 2 * P, 24, has ? asc([artist, album].filter(Boolean).join(' - '), 46) : 'Pick something in the Library', { color: c.ink1, align: 'Center' }));
    // the progress from the player (its position as of media_position_updated_at), to the 5 s
    const dur = Number(at(sp, 'media_duration')), pos0 = Number(at(sp, 'media_position')), upd = Date.parse(at(sp, 'media_position_updated_at') ?? '');
    if (has && dur > 0 && Number.isFinite(pos0)) {
      const pos = Math.min(dur, pos0 + (playing && Number.isFinite(upd) ? (Date.now() - upd) / 1000 : 0)), p5 = Math.floor(pos / 5) * 5;
      out.push(`<progressBar progressBarColor="${A(c.amber)}" backgroundColor="${A(c.track)}" frameColor="${A(c.track)}" x="${P + 24}" y="392" height="6" width="${W - 2 * P - 48}" value="${Math.max(0, Math.min(100, Math.round((p5 / dur) * 100)))}"/>`);
      out.push(text(P + 24, 404, 120, 22, mmss(p5), { color: c.ink2 }), text(W - P - 24 - 120, 404, 120, 22, mmss(dur), { color: c.ink2, align: 'Right' }));
    }
    const big = 104, sm = 72, cy = 438;
    out.push(roundIcon(W / 2 - big / 2 - 32 - sm, cy + (big - sm) / 2, sm, 'prev', TA('zzmu.tp.media_previous_track')));
    out.push(roundIcon(W / 2 - big / 2, cy, big, playing ? 'pause' : 'play', TA('zzmu.tp.media_play_pause'), { on: true }));
    out.push(roundIcon(W / 2 + big / 2 + 32, cy + (big - sm) / 2, sm, 'next', TA('zzmu.tp.media_next_track')));
    const tw = Math.floor((W - 2 * P - 2 * 10) / 3), ty = 562;
    out.push(iconTile(P, ty, tw, 72, 'shuffle', 'Shuffle', TA('zzmu.shuffle'), { on: !!q?.shuffle }));
    out.push(iconTile(P + tw + 10, ty, tw, 72, 'library', 'Library', GO('zmusic_lib', 1)));
    out.push(iconTile(P + 2 * (tw + 10), ty, tw, 72, 'repeat', q?.repeat === 'one' ? 'Repeat 1' : 'Repeat', TA('zzmu.repeat'), { on: q?.repeat === 'all' || q?.repeat === 'one' }));
    const vol = at(sp, 'volume_level'), muted = at(sp, 'is_volume_muted');
    if (q?.next?.name) out.push(text(P, 646, W - 2 * P, 22, asc(`Up next: ${q.next.name}${q.next.sub ? ` - ${q.next.sub}` : ''}`, 58), { color: c.ink1, align: 'Center' }));
    // Dec 27 (Kevin): the speaker it plays on, where the key hints were
    out.push(text(P, 670, W - 2 * P, 22, `Playing on ${asc(at(sp, 'friendly_name') ?? 'the speaker', 34)} - VOL ${vol != null ? Math.round(Number(vol) * 100) : '-'}${muted ? ' (muted)' : ''}`, { color: c.ink2, align: 'Center' }));
    return out.join('');
  }
});
/** A library tile: up to four covers from the list as a square (one cover fills it), its name and count below. */
function libTile(x, y, w, h, m, click) {
  const L = musicList(m.key), imgs = L.items.map((it) => it.image).filter(Boolean).slice(0, 4), A1 = 86, ax = Math.round((w - A1) / 2);
  const ops = [];
  if (imgs.length >= 4) imgs.forEach((u, k) => ops.push({ o: 'im', u, x: ax + (k % 2) * (A1 / 2 + 2), y: 12 + Math.floor(k / 2) * (A1 / 2 + 2), w: A1 / 2 - 2, h: A1 / 2 - 2, r: 6 }));
  else if (imgs.length) ops.push({ o: 'im', u: imgs[0], x: ax, y: 12, w: A1, h: A1, r: 10 });
  else ops.push({ o: 'i', n: 'music', x: Math.round((w - 40) / 2), y: 34, z: 40, c: c.ink2 });
  ops.push({ o: 't', x: Math.round(w / 2), y: 12 + A1 + 26, w: w - 12, s: m.name, z: 19, wt: 600, c: c.ink0, a: 'middle' });
  const n = L.items.length;
  ops.push({ o: 't', x: Math.round(w / 2), y: 12 + A1 + 48, w: w - 12, s: L.loading && !n ? 'Loading' : `${n >= 70 ? '70+' : n} items`, z: 15, wt: 400, c: c.ink2, a: 'middle' });
  const url = card({ w, h, q: 'j', p: true, ops: [{ o: 'r', x: 0, y: 0, w, h, r: 14, c: c.surface }, ...ops] });
  prewarm(url);
  return `<button image="${url}" placeholderText="${esc(asc(m.name) || '.')}" placeholderTextColor="${A(c.ink2)}" onClick="${esc(click)}" x="${x}" y="${y}" width="${w}" height="${h}"`
    + ` backgroundColor="${A(c.surface)}" activeBackgroundColor="${A(c.lit)}" edgeRadius="14"/>`;
}
def('zmusic_lib', {
  title: 'Library', parent: 'zmusic', room: null, keys: MU_KEYS(),
  body() {
    const tw = Math.floor((W - 2 * P - 12) / 2), th = 168;
    return MUSIC_CATS.map((m, i) => libTile(P + (i % 2) * (tw + 12), 8 + Math.floor(i / 2) * (th + 12), tw, th, m, GO(`zmusic_${m.key}`, 1))).join('')
      + text(P, H - 40, W - 2 * P, 24, 'VOL / MUTE: the speaker', { color: c.ink2, align: 'Center' });
  }
});
for (const m of MUSIC_CATS) {
  def(`zmusic_${m.key}`, {
    title: m.name, parent: 'zmusic_lib', room: null, keys: MU_KEYS(),
    body() {
      const S = R(), L = musicList(m.key), n = L.items.length;
      const pages = Math.max(1, Math.ceil(n / MU_ROWS)), page = Math.min(S.mpage?.[m.key] ?? 0, pages - 1);
      if (!n) return text(P, 40, W - 2 * P, 60, L.loading ? 'Loading...' : L.err ? `Music Assistant did not answer (${L.err})` : 'Nothing here yet', { font: 'normal', color: c.ink1 });
      const h = 68, gap = 8, out = [];
      L.items.slice(page * MU_ROWS, page * MU_ROWS + MU_ROWS).forEach((it, j) => out.push(itemRow(P, 8 + j * (h + gap), W - 2 * P, h, it, TA(`zzmu.play.${m.key}.${page * MU_ROWS + j}`))));
      if (pages > 1) out.push(row(8 + MU_ROWS * (h + gap), 52, [{ label: '< Prev', click: TA(`zzmu.prev.${m.key}`), dim: page === 0 }, { label: `${page + 1} / ${pages}`, click: TA('zzpoke'), dim: true }, { label: 'Next >', click: TA(`zzmu.next.${m.key}`), dim: page >= pages - 1 }]));
      return out.join('');
    }
  });
}

def('zpower', {
  title: 'Power', parent: null, room: null,
  keys: { BACK: { p: TA('zzpback') }, HOME: { p: TA('zzpback'), lp: GO('zhome', -1) }, POWER: { p: TA('zzpback'), lp: "ShowPopup('PowerOffConfirm')" } },
  body() {
    const out = [], items = powerItems().slice(0, 7);
    let y = 8;
    for (const it of items) { out.push(btn(P, y, W - 2 * P, 72, it.name, it.click, { on: false })); y += 82; }
    out.push(btn(P, y + 8, W - 2 * P, 72, 'Turn off the remote', "ShowPopup('PowerOffConfirm')", { dim: true }));
    return out.join('');
  }
});

// ── the docked screen (kc2, Dec 23) ───────────────────────────────────
// A remote whose build keeps its screen on in the dock (remotes.js hasDock) is moved here when it sits docked: two poll
// gaps in a row of 20 to 50 s (an awake remote on the dock re-arms every 30 s; in the hand it sleeps and stops polling)
// and no key for 90 s. A key, a touch, or a quick poll (a lift) takes it back to where it was. The firmware sets the
// brightness from the room's light within the add-on's dock_brightness, and dark in its dock_night window (dock.js).
const DOCK_IDLE = 90_000;
def('zdock', {
  title: '', parent: null, room: null, bare: true, // a bedside clock: no header (upstream's redesign, 23 Dec)
  keys: Object.fromEntries(['OK', 'BACK', 'HOME', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'MENU'].map((k) => [k, { p: TA('zzundock') }])),
  body() {
    const now = new Date(), out = [];
    out.push(`<button x="0" y="0" width="${W}" height="${H}" onClick="${esc(TA('zzundock'))}" backgroundColor="#00000000" activeBackgroundColor="#00000000" text=" " />`);
    out.push(text(0, 210, W, 70, now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), { font: 'xlargelight', color: c.ink0, align: 'Center' }));
    out.push(text(0, 292, W, 34, now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }), { font: 'normal', color: c.ink2, align: 'Center' }));
    const wx = weatherId();
    if (wx && st(wx) !== 'unavailable') {
      const tmp = at(wx, 'temperature'), u = at(wx, 'temperature_unit') ?? '';
      out.push(text(0, 400, W, 44, `${tmp != null ? `${Math.round(Number(tmp))}${u.replace(/^°/, '')}` : ''}`, { font: 'large', color: c.amber, align: 'Center' }));
      out.push(text(0, 448, W, 30, COND[st(wx)] ?? st(wx), { font: 'normal', color: c.ink1, align: 'Center' }));
    }
    // what is playing in a room, if anything (the rooms' TVs and their media players)
    const playing = ROOMS.flatMap((r) => (r.tvs ?? []).map((tv) => [r, tv])).find(([, tv]) => tv.media && st(tv.media) === 'playing' && at(tv.media, 'media_title'));
    if (playing) {
      const [r, tv] = playing;
      out.push(text(P, 580, W - 2 * P, 26, r.name, { font: 'small', color: c.ink2, align: 'Center' }));
      out.push(text(P, 608, W - 2 * P, 34, at(tv.media, 'media_title'), { font: 'normal', color: c.ink0, align: 'Center' }));
    }
    return out.join('');
  }
});
/** Every poll of a remote with the docked screen: move it there, back from it, or reload it when the night changes. */
function dockStep(S, t) {
  const gap = S.pollAt ? t - S.pollAt : 0; S.pollAt = t;
  if (gap) S.gaps = [...(S.gaps ?? []).slice(-1), gap];
  const key = dockKey(dockAttrs(true));
  if (S.cur === 'zdock') {
    if (S.dockGot && S.dockGot !== key && !S.push) { S.dockGot = key; log(`dock ${who()}: dock settings now ${key}: ReloadGUI()`); return '<pushAction actionID="' + Date.now() + '" callback="ReloadGUI()" />'; }
    if (gap > 0 && gap < 15_000 && t - (S.dockAt ?? 0) > 20_000 && !S.push) { S.push = GO(S.dockFrom ?? 'zhome', -1); S.dockWokeAt = t; log(`dock ${who()}: picked up (a poll after ${Math.round(gap / 1000)} s): back to ${S.dockFrom}`); }
    return '';
  }
  const dockLike = (S.gaps ?? []).length === 2 && S.gaps.every((g) => g >= 20_000 && g <= 50_000);
  if (dockLike && t - (S.lastKey ?? 0) >= DOCK_IDLE && SCREENS[S.cur] && !S.push) {
    S.dockFrom = S.cur; S.dockAt = t; S.push = GO('zdock', 1);
    log(`dock ${who()}: docked (polls ${S.gaps.map((g) => Math.round(g / 1000)).join(', ')} s apart, no key for ${Math.round((t - (S.lastKey ?? 0)) / 1000)} s): to the docked screen from ${S.cur}`);
  }
  return '';
}

// ── keep the Brain sending remotes here ───────────────────────────────
// The Brain forgets overrideBrainHost when it restarts, and a remote paired after that goes to the Brain itself (seen
// Dec 2026: the spare Brain restarted an hour after the override and new pairings landed on its stock screens). Every
// 5 minutes: read the Brain's uptime; on the first check and whenever it went down (a restart), send the override again.
const OV_BRAIN = process.env.NEEO_BRAIN_IP, OV_HOST = process.env.NEEO_PUBLIC_HOST;
let brainUp = null;
async function keepOverride() {
  try {
    const s = await (await fetch(`http://${OV_BRAIN}:3000/systeminfo`, { signal: AbortSignal.timeout(5000) })).json();
    const up = Number(s.uptime);
    if (brainUp === null || up < brainUp) {
      const t = await (await fetch(`http://${OV_BRAIN}:3000/projects/home/tr2/overrideBrainHost/${OV_HOST}`, { signal: AbortSignal.timeout(5000) })).text();
      log(`brain ${OV_BRAIN} ${brainUp === null ? 'up' : 'RESTARTED'} ${Math.round(up / 60)} min: overrideBrainHost ${OV_HOST} sent (${t.slice(0, 40)})`);
    }
    brainUp = up;
  } catch (e) { log(`brain ${OV_BRAIN}: override check failed (${e.message})`); }
}
if (OV_BRAIN && OV_HOST && process.env.SUPERVISOR_TOKEN && !isDry()) {
  setTimeout(keepOverride, 15_000).unref?.();
  setInterval(keepOverride, 300_000).unref?.();
}

// ── security: camera stills ───────────────────────────────────────────
// Stills, not video (upstream measured it: near-live frames kept the remote's Wi-Fi busy and keys went unanswered). Each
// picture is a card holding a Home Assistant snapshot, sent as a baseline JPEG (15 to 40 kB; the remote decodes it to
// 3 bytes a pixel: 216 x 150 lands in the 139 kB slots, 448 x 252 in a 720 kB one). A picture's source carries a time
// bucket, so a new bucket is a new card URL and the remote fetches it; only the screen a remote is on is built, so
// nothing is fetched for a remote that is elsewhere or asleep. The grid turns over one camera about every 2.5 s
// (each camera every 20 s); an open camera every 5 s, and OK / Refresh at once.
const CAMS = (SECURITY?.cameras ?? []).slice(0, 8);
for (const cm of CAMS) if (!CAMERAS.some((x) => x.id === cm.id)) CAMERAS.push(cm); // cards.js only fetches listed cameras
const GRID_MS = 20_000, VIEW_MS = 5000;
const camBump = new Map(); // camera index -> time of its last Refresh
const gridKey = (i) => `g${Math.floor((Date.now() + i * (GRID_MS / Math.max(1, CAMS.length))) / GRID_MS)}`;
const viewKey = (i) => `v${Math.floor(Date.now() / VIEW_MS)}.${camBump.get(i) ?? 0}`;
// the page behind the live area (header 70 px, gradient over the 800 px screen): JPEG is opaque, so the corners get it
const pageAt = (y) => mix(c.gradTop, c.gradBottom, Math.max(0, Math.min(1, (70 + y) / 800)));
function camPic(x, y, w, h, i, key, name, click, live = null) {
  const cm = CAMS[i];
  const url = live ?? card({ w, h, q: 'j', p: true, ops: [
    { o: 'g', x: 0, y: 0, w, h, c0: pageAt(y), c1: pageAt(y + h) },
    { o: 'r', x: 0, y: 0, w, h, r: 14, c: c.surface },
    { o: 'im', u: `cam:${cm.id}|${key}`, x: 0, y: 0, w, h, r: 14 },
    ...(name ? [{ o: 'r', x: 0, y: h - 32, w, h: 32, r: 14, c: '#000000', op: 0.55, bo: true },
      { o: 't', x: 12, y: h - 10, w: w - 24, s: name, z: 18, wt: 600, c: '#ffffff' }] : [])
  ] });
  if (!live) prewarm(url); // fetch and encode now, before the remote asks
  return `<button image="${url}" placeholderText="${esc(asc(cm.name) || '.')}" placeholderTextColor="${A(c.ink2)}" onClick="${esc(click)}" x="${x}" y="${y}" width="${w}" height="${h}"`
    + ` backgroundColor="${A(c.surface)}" activeBackgroundColor="${A(c.lit)}" edgeRadius="14"/>`;
}
const clock = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
if (CAMS.length) {
  def('zsecurity', {
    title: SECURITY.name, parent: 'zapps', room: null, keys: { ...SETTINGS },
    body() {
      const ph = 150, gap = 10;
      return CAMS.map((cm, i) => camPic(P + (i % 2) * (COL2 + G), 6 + Math.floor(i / 2) * (ph + gap), COL2, ph, i, gridKey(i), cm.name, GO(`zsecurity_cam${i}`, 1))).join('');
    }
  });
  CAMS.forEach((cm, i) => {
    const n = CAMS.length, prev = (i - 1 + n) % n, next = (i + 1) % n;
    def(`zsecurity_cam${i}`, {
      title: cm.name, parent: 'zsecurity', room: null,
      keys: { LEFT: { p: GO(`zsecurity_cam${prev}`, -1) }, RIGHT: { p: GO(`zsecurity_cam${next}`, 1) }, OK: { p: TA(`zzcam.${i}`) } },
      body() {
        const out = [];
        let y = 6;
        // kc2 (Dec 23): the live picture for a remote that has it (live.js), else stills; the same 448 x 252
        // kc3 (v20): the whole 448 x 252; kc2 (copied frames): 320 x 180 in the middle, the largest that stays steady
        const S = R(), lz = liveSize(who()), lw = lz?.w ?? W - 2 * P, lh = lz?.h ?? 252, lx = P + ((W - 2 * P) - lw) / 2, ly = y + (252 - lh) / 2;
        const live = liveUrl(who(), cm.id, { r: lw < 400 ? 10 : 14, c0: pageAt(ly), c1: pageAt(ly + lh - 1), name: cm.name }, { awake: Date.now() - Math.max(S.lastKey ?? 0, S.onAt ?? 0) < liveIdleMs });
        const key = live ? null : viewKey(i);
        if (live) out.push(camPic(lx, ly, lw, lh, i, key, null, TA(`zzcam.${i}`), live));
        else out.push(camPic(P, y, W - 2 * P, 252, i, key, null, TA(`zzcam.${i}`)));
        y += 252 + 8;
        const at = Math.max(Math.floor(Date.now() / VIEW_MS) * VIEW_MS, camBump.get(i) ?? 0);
        out.push(text(P, y, W - 2 * P, 24, live ? 'Live' : `Updated ${clock(at)}`, { color: live ? c.amber : c.ink2 })); y += 34;
        out.push(row(y, 56, [{ label: '< Prev', click: GO(`zsecurity_cam${prev}`, -1) }, { label: 'Refresh', click: TA(`zzcam.${i}`) }, { label: 'Next >', click: GO(`zsecurity_cam${next}`, 1) }])); y += 56 + 16;
        out.push(label(y, 'Cameras')); y += 26;
        const [g] = grid(y, 50, CAMS.map((o, j) => ({ label: o.name, click: GO(`zsecurity_cam${j}`, j < i ? -1 : 1), on: j === i, font: 'small' })), 2, 8);
        out.push(g);
        return out.join('');
      }
    });
  });
}

for (const r of ROOMS) {
  const main = r.tvs?.[0], mainRef = tvRef(r, 0);
  const roomKeys = { ...(main ? volKeys(mainRef, main) : {}), ...(main ? { POWER: { r: TA(`zzt.${mainRef}.power`), lp: POWER_LP } } : {}) };
  // keysTv: every screen of the room sends the remote's TV keys (arrows, OK, BACK, MENU, VOL, MUTE) to this TV;
  // HOME, HOME held and CH still move around the screens
  const kt = r.keysTv != null ? r.tvs?.[r.keysTv] : null;
  const tvAll = kt ? tvKeys(tvRef(r, r.keysTv), kt) : {};
  const withSettings = (k) => ({ ...k, MENU: { ...(k.MENU ?? {}), ...SETTINGS.MENU } }); // MENU held = Settings
  def(`z${r.key}`, {
    title: r.name, parent: 'zhome', room: r.key, keys: withSettings({ ...roomKeys, ...tvAll }),
    body() {
      const out = [];
      let y = 6;
      const acts = r.activities ?? [];
      if (acts.length) {
        out.push(label(y, 'Activities')); y += 26;
        acts.forEach((a, i) => out.push(btn(P + (i % 2) * (COL2 + G), y + Math.floor(i / 2) * 84, COL2, 76, a.name, TA(`zzs.${r.key}.${i}`), { on: a.on ? routed(a.on[0]) === a.on[1] : isOn(a.id) })));
        y += Math.ceil(acts.length / 2) * 84 + 8;
      }
      const lit = (r.lights ?? []).some((l) => isOn(l.id));
      const tiles = [
        ...(r.tvs ?? []).map((t, i) => [ 'tv', t.name, GO(`z${r.key}_tv${i}`, 1), st(t.media) === 'on' ]),
        ...(r.lights?.length && r.lightsTile !== false ? [['light', 'Lights', GO(`z${r.key}_lights`, 1), lit]] : []),
        ...(r.blinds?.length ? [['blinds', r.blinds.length > 4 ? 'All blinds' : 'Blinds', GO(`z${r.key}_blinds`, 1), false]] : []),
        ...(r.climateLast || r.climate === false ? [] : [['thermostat', 'Climate', GO(`z${r.key}_climate`, 1), false]]),
        ...(r.toggles ?? []).map((t, i) => t.press
          ? [t.icon ?? 'room', `${t.name} ${t.state ? doorWord(st(t.state)) : ''}`.trim(), TA(`zzg.${r.key}.${i}`), t.state ? ['open', 'opening', 'closing'].includes(st(t.state)) : false, true] // a button (a garage door opener): a long press only; lit while its state entity is open
          : [t.icon ?? 'room', `${t.name} ${isOn(t.id) ? 'on' : 'off'}`, TA(`zzg.${r.key}.${i}`), isOn(t.id)]),
        ...(r.panels ?? []).map((pn, j) => [pn.icon ?? 'room', panelLabel(pn), GO(`z${r.key}_p${j}`, 1), panelLit(pn)]),
        ...(r.climateLast ? [['thermostat', 'Climate', GO(`z${r.key}_climate`, 1), false]] : []) // climateLast: Climate after the panels
      ];
      out.push(label(y, 'Room')); y += 26;
      const allOffH = r.allOff?.length ? 68 : 0;
      const rows = Math.ceil(tiles.length / 2), th = Math.max(80, Math.min(124, Math.floor((H - y - allOffH) / rows) - 8));
      tiles.forEach(([icon, name, click, on, hold], i) => out.push(tile(P + (i % 2) * (COL2 + G), y + Math.floor(i / 2) * (th + 8), COL2, th, icon, name, click, { on, hold })));
      y += rows * (th + 8);
      const held = (r.toggles ?? []).filter((t) => t.press).map((t) => t.name);
      if (held.length) { out.push(text(P, y + (r.allOff?.length ? 68 : 4), W - 2 * P, 24, `Hold ${held.join(' or ')} to open or close it`, { color: c.ink2 })); }
      if (r.allOff?.length) out.push(btn(P, Math.min(y + 4, H - 64), W - 2 * P, 60, 'All lights off', TA(`zzlt.${r.key}.alloff`), { font: 'small' }));
      return out.join('');
    }
  });
  (r.tvs ?? []).forEach((tv, i) => def(`z${r.key}_tv${i}`, {
    title: tv.name, parent: `z${r.key}`, room: r.key, body: () => (tv.layout === 'big' ? tvBigBody(r, i) : tv.layout === 'av' ? (tv.subs?.length ? tvAvSubsBody(r, i) : tvAvBody(r, i)) : tvBody(r, i)),
    // a 'big' TV screen has no power button: POWER on the remote turns this TV off
    keys: { ...tvKeys(tvRef(r, i), tv), ...(tv.layout === 'big' ? { POWER: { r: TA(`zzt.${tvRef(r, i)}.off`), lp: POWER_LP } } : tv.layout === 'av' ? { POWER: { r: TA(`zzt.${tvRef(r, i)}.power`), lp: POWER_LP } } : {}) }
  }));
  // a TV's mode lists (sound mode, picture mode): one screen each, reached from the TV screen
  (r.tvs ?? []).forEach((tv, i) => (tv.modes ?? []).forEach((m, k) => def(`z${r.key}_tv${i}_m${k}`, {
    title: `${tv.name} ${m.name.toLowerCase()}`, parent: subOfMode(tv, k) >= 0 ? `z${r.key}_tv${i}_s${subOfMode(tv, k)}` : `z${r.key}_tv${i}`, room: r.key, body: () => modeBody(r, i, k),
    keys: { ...tvKeys(tvRef(r, i), tv), POWER: { r: TA(`zzt.${tvRef(r, i)}.off`), lp: POWER_LP } }
  })));
  // Dec 30: a TV's device screens (tv.subs): the Samsung, the Denon; the keys work that device
  (r.tvs ?? []).forEach((tv, i) => (tv.subs ?? []).forEach((sb, j) => def(`z${r.key}_tv${i}_s${j}`, {
    title: sb.label ?? sb.name, parent: `z${r.key}_tv${i}`, room: r.key, body: () => subBody(r, i, j),
    keys: { ...subKeys(tvRef(r, i), tv, sb.key), POWER: { r: TA(`zzt.${tvRef(r, i)}.power`), lp: POWER_LP } }
  })));
  // Dec 27: a mode screen's zone (m.toggle.zone, the Denon's zone 2): its own screen, and its sound modes under it.
  // VOL / MUTE there drive the zone.
  (r.tvs ?? []).forEach((tv, i) => (tv.modes ?? []).forEach((m, k) => {
    if (!m.toggle?.zone) return;
    const ref = tvRef(r, i), zk = { ...tvKeys(ref, tv), VOLUP: { p: TA(`zzt.${ref}.zvol.${k}.up`), lr: TA(`zzt.${ref}.zvol.${k}.up`) },
      VOLDOWN: { p: TA(`zzt.${ref}.zvol.${k}.dn`), lr: TA(`zzt.${ref}.zvol.${k}.dn`) }, MUTE: { p: TA(`zzt.${ref}.zmute.${k}`) }, POWER: { r: TA(`zzt.${ref}.off`), lp: POWER_LP } };
    def(`z${r.key}_tv${i}_m${k}_z`, { title: m.toggle.name, parent: `z${r.key}_tv${i}_m${k}`, room: r.key, body: () => zoneBody(r, i, k), keys: zk });
    def(`z${r.key}_tv${i}_m${k}_zs`, { title: `${m.toggle.name} sound mode`, parent: `z${r.key}_tv${i}_m${k}_z`, room: r.key, body: () => zoneSoundBody(r, i, k), keys: zk });
  }));
  if (r.lights?.length) def(`z${r.key}_lights`, { title: `${r.name} lights`, parent: `z${r.key}`, room: r.key, keys: { ...roomKeys, ...tvAll }, body: () => lightsBody(r) });
  // every light (of the first four) gets its own screen; the Lights list links to it when the light has white tones or colour
  (r.lights ?? []).slice(0, MAX_LIGHTS).forEach((l, i) => def(`z${r.key}_light${i}`, { title: l.name, parent: `z${r.key}_lights`, room: r.key, keys: { ...roomKeys, ...tvAll }, body: () => lightBody(r, i) }));
  (r.panels ?? []).forEach((pn, j) => def(`z${r.key}_p${j}`, {
    title: pn.name, parent: `z${r.key}`, room: r.key, body: () => panelBody(r, j),
    // a speakers panel: VOL / MUTE drive its speakers
    keys: pn.speakers ? { ...roomKeys, ...tvAll, VOLUP: { p: TA(`zzspk.${r.key}.${j}.up`), lr: TA(`zzspk.${r.key}.${j}.up`) }, VOLDOWN: { p: TA(`zzspk.${r.key}.${j}.dn`), lr: TA(`zzspk.${r.key}.${j}.dn`) }, MUTE: { p: TA(`zzspk.${r.key}.${j}.mute`) } } : { ...roomKeys, ...tvAll }
  }));
  // a links row's option lists (e.g. a WLED's presets): one screen each, the select's options as buttons
  (r.panels ?? []).forEach((pn, j) => (pn.rows ?? []).forEach((row, k) => (row.links ?? []).forEach((ln, q) => {
    if (ln.options) def(`z${r.key}_p${j}_o${k}${q}`, { title: `${pn.name} ${ln.label.toLowerCase()}`, parent: `z${r.key}_p${j}`, room: r.key, keys: { ...roomKeys, ...tvAll }, body: () => optionsBody(r, j * 10 + k, q) });
  })));
  if (r.blinds?.length) def(`z${r.key}_blinds`, { title: r.blinds.length > 4 ? 'All blinds' : `${r.name} blinds`, parent: `z${r.key}`, room: r.key, keys: { ...roomKeys, ...tvAll }, body: () => blindsBody(r) });
  def(`z${r.key}_climate`, { title: 'Climate', parent: `z${r.key}`, room: r.key, keys: { ...roomKeys, ...tvAll, ...climateKeys() }, body: () => climateBody(r) }); // UP / DOWN: the thermostat, as the screen says, even with keysTv
}

function tvBody(r, i) {
  const tv = r.tvs[i], ref = tvRef(r, i), s = st(tv.media), on = s === 'on';
  const src = at(tv.inputsOn ?? tv.media, 'source'), mi = matrixIn(tv);
  const out = [];
  let y = 6;
  out.push(text(P, y, W - 2 * P, 26, tvSummary(tv), { font: 'normal', color: on ? c.ink0 : c.ink2 })); y += 34;
  if (tv.topRow === 'inputs') {
    // one line: each input (wakes the TV first), Art Mode, Off
    out.push(label(y, 'Input')); y += 26;
    out.push(row(y, 64, [
      ...(tv.inputs ?? []).map(([k, name], j) => ({ label: name, click: TA(`zzt.${ref}.in.${j}`), on: on && src === k, font: 'small' })),
      ...(tv.art ? [{ label: 'Art Mode', click: TA(`zzt.${ref}.art`), on: isOn(tv.art), font: 'small' }] : []),
      { label: 'Off', click: TA(`zzt.${ref}.off`), font: 'small' }
    ], 8)); y += 76;
  } else out.push(row(y, 64, [{ label: tvGroupOn(tv) ? 'Turn off' : 'Turn on', click: TA(`zzt.${ref}.power`), on: tvGroupOn(tv) }, ...(tv.art ? [{ label: 'Art mode', click: TA(`zzt.${ref}.art`), on: isOn(tv.art) }] : [])], G)), y += 76;
  if (tv.inputs?.length && tv.topRow !== 'inputs') {
    out.push(label(y, 'Input')); y += 26;
    const [x, ny] = grid(y, 52, tv.inputs.map(([k, name], j) => ({ label: name, click: TA(`zzt.${ref}.in.${j}`), on: on && src === k, font: 'small' })), 3);
    out.push(x); y = ny + 4;
  }
  if (tv.muteAll?.length) {
    // with one extra button (e.g. Zone 2) it shares the row
    const one = tv.buttons?.length === 1 ? [{ label: tv.buttons[0].label, click: TA(`zzt.${ref}.b.0`), on: lit(tv.buttons[0]), font: 'normal' }] : [];
    out.push(row(y, one.length ? 64 : 80, [{ label: tv.muteAll.every(mutedNow) ? 'Unmute All' : 'Mute All', click: TA(`zzt.${ref}.muteall`), on: tv.muteAll.every(mutedNow), font: one.length ? 'normal' : 'large' }, ...one], G)); y += one.length ? 72 : 88;
  }
  if (tv.buttons?.length && !(tv.muteAll?.length && tv.buttons.length === 1)) {
    const [x, ny] = grid(y, 56, tv.buttons.map((b, j) => ({ label: b.label, click: TA(`zzt.${ref}.b.${j}`), on: lit(b), font: 'normal' })), Math.min(3, tv.buttons.length));
    out.push(x); y = ny + 4;
  }
  if (tv.matrix) {
    out.push(label(y, `Matrix source (output ${tv.matrix.output})`)); y += 26;
    const [x, ny] = grid(y, 50, Object.entries(MATRIX.sources).map(([n, name]) => ({ label: name, click: TA(`zzm.${ref}.${n}`), on: srcLit(tv, n), font: 'small' })), 2);
    out.push(x); y = ny + 4;
  }
  const kn = keysNow(tv);
  if (kn?.remote && y + 108 <= H) {
    out.push(row(y, 52, [{ label: 'Home', click: K(ref, 'home'), font: 'small' }, { label: 'Back', click: K(ref, 'back'), font: 'small' },
      ...(tv.muteAll ? [] : [{ label: 'Mute', click: K(ref, 'mute'), font: 'small' }])])); y += 60;
    out.push(text(P, y, W - 2 * P, 24, tv.keys === 'matrix' ? keysHint(tv) : 'Arrows, OK, BACK, MENU, VOL: this TV. HOME: back', { color: c.ink2 }));
  } else if (tv.keys) out.push(text(P, Math.min(y, H - 26), W - 2 * P, 24, keysHint(tv), { color: c.ink2 }));
  return out.join('');
}
/** The big TV screen: status, the inputs and Art as large buttons (two a row), then the matrix sources. */
// ── the 'av' layout (Living Room): the TV (On, Off, its input), the receiver's inputs, Sound / Picture mode, the matrix ─
// Dec 30 (Kevin): with device screens (tv.subs): the matrix sources first, then Sound mode (zones 1 and 2 inside),
// then a row for each device's own screen
function tvAvSubsBody(r, i) {
  const tv = r.tvs[i], ref = tvRef(r, i), on = st(tv.media) === 'on', out = [];
  let y = 6;
  out.push(text(P, y, W - 2 * P, 26, tvSummary(tv), { font: 'normal', color: on ? c.ink0 : c.ink2 })); y += 34;
  if (tv.matrix) {
    out.push(label(y, 'Sources')); y += 26;
    const list = Object.entries(MATRIX.sources).filter(([n]) => !(tv.matrix.hide ?? []).includes(Number(n)));
    const [m, ny] = grid(y, 64, list.map(([n, name]) => ({ label: name, click: TA(`zzm.${ref}.${n}`), on: srcLit(tv, n), font: 'normal' })), 2, 8);
    out.push(m); y = ny + 12;
  }
  const main = (tv.modes ?? []).map((m, k) => [m, k]).filter(([, k]) => subOfMode(tv, k) < 0)
    .sort(([, a], [, b]) => (tv.modesOrder ?? []).indexOf(a) - (tv.modesOrder ?? []).indexOf(b)); // modesOrder: their order on the TV screen
  if (main.length) { out.push(row(y, 60, main.map(([m, k]) => ({ label: `${m.name}  >`, click: GO(`z${r.key}_tv${i}_m${k}`, 1), font: 'normal' })), G)); y += 70; }
  // the device screens side by side (Kevin, Dec 30), then Zone 1 (tap: mute) and Zone 2 (tap: on / off) with their volumes
  if (tv.subs?.length) {
    out.push(row(y, 60, tv.subs.map((sb, j) => ({ label: `${sb.name}  >`, click: GO(`z${r.key}_tv${i}_s${j}`, 1), font: 'normal' })), G)); y += 70;
  }
  if (tv.volume?.media || tv.buttons?.length) {
    const vol = (id) => { const v = Number(at(id, 'volume_level')); return isOn(id) && isFinite(v) ? `  ${mutedNow(id) ? 'muted' : `vol ${Math.round(v * 100)}`}` : '  off'; };
    const z1 = tv.volume?.media;
    out.push(row(y, 56, [
      ...(z1 ? [{ label: `${tv.volume.name ?? 'Zone 1'}${vol(z1)}`, click: TA(`zzt.${ref}.vmute`), on: isOn(z1) && !mutedNow(z1), font: 'normal' }] : []),
      ...(tv.buttons ?? []).map((b, j) => ({ label: `${b.label}${/toggle$/.test(b.service) ? vol(b.id) : ''}`, click: TA(`zzt.${ref}.b.${j}`), on: lit(b), font: 'normal' }))
    ], G)); y += 64;
  }
  out.push(text(P, Math.min(y, H - 26), W - 2 * P, 24, `VOL: zone 1 - CH: zone 2${tv.muteKey === 'all' ? ' - MUTE: all' : ''} - keys: ${onMatrix(tv) ? 'matrix' : 'Google TV'}`, { color: c.ink2 }));
  return out.join('');
}
// a device screen: its power, its inputs or the TV's input, its modes (Picture mode), its commands; the keys are its
const subSources = (sb) => { const l = at(sb.media, 'source_list'); return Array.isArray(l) ? l.filter((o) => !(sb.sources?.hide ?? []).includes(o)).slice(0, 18) : []; };
function subBody(r, i, j) {
  const tv = r.tvs[i], sb = tv.subs[j], ref = tvRef(r, i), s = st(sb.media), on = s === 'on', out = [];
  let y = 6;
  const src = at(sb.media, 'source'), srcName = sb.sources?.rename?.[src] ?? ((sb.inputs && tv.inputs?.find(([k]) => k === src)?.[1]) || src);
  out.push(text(P, y, W - 2 * P, 26, s === 'unavailable' ? `${sb.name} is offline` : on ? `${sb.name} on${srcName ? ` - ${srcName}` : ''}` : `${sb.name} is off`, { font: 'normal', color: on ? c.ink0 : c.ink2 })); y += 40;
  out.push(row(y, 60, [
    { label: 'On', click: TA(`zzt.${ref}.spw.${j}.on`), on, font: 'normal' },
    { label: 'Off', click: TA(`zzt.${ref}.spw.${j}.off`), on: !on && s !== 'unavailable', font: 'normal' },
    ...(sb.tvInput && tv.tvInput ? [{ label: tv.tvInput[1], click: TA(`zzt.${ref}.tvin`), on: on && src === tv.tvInput[0], font: 'normal' }] : [])
  ], G)); y += 70;
  if (sb.sources) { // every input it lists, three a row
    const list = subSources(sb);
    out.push(label(y, 'Inputs')); y += 26;
    const [g, ny] = grid(y, 56, list.map((o, q) => ({ label: sb.sources.rename?.[o] ?? o, click: TA(`zzt.${ref}.ssrc.${j}.${q}`), on: on && src === o, font: 'small' })), 3, 8);
    out.push(g); y = ny + 10;
  }
  if (sb.inputs && tv.inputs?.length) {
    out.push(label(y, 'Input')); y += 26;
    out.push(row(y, 60, tv.inputs.map(([k, name], q) => ({ label: name, click: TA(`zzt.${ref}.in.${q}`), on: on && src === k, font: 'normal' })), G)); y += 70;
  }
  (sb.modes ?? []).forEach((k) => { const m = tv.modes?.[k]; if (m) { out.push(row(y, 60, [{ label: `${m.name}  >`, click: GO(`z${r.key}_tv${i}_m${k}`, 1), font: 'normal' }], G)); y += 70; } });
  if (sb.commands?.length) { out.push(row(y, 60, sb.commands.map((cm, q) => ({ label: cm.label, click: TA(`zzt.${ref}.scmd.${j}.${q}`), font: 'small' })), 10)); y += 70; }
  const hy = Math.min(y + 6, H - 52);
  out.push(text(P, hy, W - 2 * P, 24, `Arrows, OK, BACK, MENU: the ${sb.name}${sb.keys?.style === 'denon' ? `'s on-screen menu` : ''}`, { color: c.ink2 }));
  out.push(text(P, hy + 26, W - 2 * P, 24, 'VOL: zone 1 - POWER: everything', { color: c.ink2 }));
  return out.join('');
}
function tvAvBody(r, i) {
  const tv = r.tvs[i], ref = tvRef(r, i), on = st(tv.media) === 'on', rx = tv.inputsOn ?? tv.media, src = at(rx, 'source');
  const out = [];
  let y = 6;
  out.push(text(P, y, W - 2 * P, 26, tvSummary(tv), { font: 'normal', color: on ? c.ink0 : c.ink2 })); y += 34;
  out.push(label(y, tv.tvLabel ?? tv.name)); y += 26;
  const tvSrc = at(tv.media, 'source');
  out.push(row(y, 60, [
    { label: 'On', click: TA(`zzt.${ref}.on`), on, font: 'normal' },
    { label: 'Off', click: TA(`zzt.${ref}.off`), on: !on && st(tv.media) !== 'unavailable', font: 'normal' },
    ...(tv.tvInput ? [{ label: tv.tvInput[1], click: TA(`zzt.${ref}.tvin`), on: on && tvSrc === tv.tvInput[0], font: 'normal' }] : [])
  ], G)); y += 68;
  out.push(label(y, tv.avrLabel ?? 'Receiver')); y += 26;
  const rxOn = st(rx) === 'on';
  out.push(row(y, 60, (tv.inputs ?? []).map(([k, name], j) => ({ label: name, click: TA(`zzt.${ref}.in.${j}`), on: rxOn && src === k, font: 'normal' })), G)); y += 68;
  if (tv.modes?.length) {
    out.push(label(y, 'Sound / picture')); y += 26;
    out.push(row(y, 60, tv.modes.map((m, k) => ({ label: `${m.name}  >`, click: GO(`z${r.key}_tv${i}_m${k}`, 1), font: 'normal' })), G)); y += 68;
  }
  if (tv.matrix) {
    out.push(label(y, `Matrix source (output ${tv.matrix.output})`)); y += 26;
    const list = Object.entries(MATRIX.sources).filter(([n]) => !(tv.matrix.hide ?? []).includes(Number(n)));
    const [m, ny] = grid(y, 72, list.map(([n, name]) => ({ label: name, click: TA(`zzm.${ref}.${n}`), on: srcLit(tv, n), font: 'normal' })), 2, 8);
    out.push(m); y = ny + 4;
  }
  if ((tv.volume?.media || tv.buttons?.length) && y + 60 <= H - 26) { // Zone 1 (tap: mute) and the extra buttons (Zone 2), each with its volume
    const vol = (id) => { const v = Number(at(id, 'volume_level')); return isOn(id) && isFinite(v) ? `  ${mutedNow(id) ? 'muted' : `vol ${Math.round(v * 100)}`}` : ''; };
    const z1 = tv.volume?.media;
    out.push(row(y, 56, [
      // lit while it plays (on and not muted), like Zone 2 while on
      ...(z1 ? [{ label: `${tv.volume.name ?? 'Zone 1'}${isOn(z1) ? vol(z1) : '  off'}`, click: TA(`zzt.${ref}.vmute`), on: isOn(z1) && !mutedNow(z1), font: 'normal' }] : []),
      ...(tv.buttons ?? []).map((b, j) => ({ label: `${b.label}${/toggle$/.test(b.service) ? vol(b.id) : ''}`, click: TA(`zzt.${ref}.b.${j}`), on: lit(b), font: 'normal' }))
    ], G)); y += 64;
  }
  out.push(text(P, Math.min(y, H - 26), W - 2 * P, 24, r.chVolume ? `VOL: zone 1 - CH: zone 2${tv.muteKey === 'all' ? ' - MUTE: all' : ''} - keys: ${onMatrix(tv) ? 'matrix' : 'Google TV'}` : keysHint(tv), { color: c.ink2 }));
  return out.join('');
}
// a TV's extra button is lit while it would change nothing: turn_on and on, turn_off and off; a toggle while on
const lit = (b) => !!b.id && ((/(turn_on|toggle)$/.test(b.service) && st(b.id) === 'on') || (/turn_off$/.test(b.service) && st(b.id) === 'off'));
function tvBigBody(r, i) {
  const tv = r.tvs[i], ref = tvRef(r, i), on = st(tv.media) === 'on', src = at(tv.media, 'source'), mi = matrixIn(tv);
  const out = [];
  let y = 6;
  out.push(text(P, y, W - 2 * P, 26, tvSummary(tv), { font: 'normal', color: on ? c.ink0 : c.ink2 })); y += 36;
  const big = [
    ...(tv.inputs ?? []).map(([k, name], j) => ({ label: name, click: TA(`zzt.${ref}.in.${j}`), on: on && src === k })),
    ...(tv.art ? [{ label: tv.artLabel ?? 'Art', click: TA(`zzt.${ref}.art`), on: isOn(tv.art) }] : []),
    ...(tv.buttons ?? []).map((b, j) => ({ label: b.label, click: TA(`zzt.${ref}.b.${j}`), on: lit(b) }))
  ];
  const modes = (tv.modes ?? []).map((m, k) => ({ label: `${m.name}  >`, click: GO(`z${r.key}_tv${i}_m${k}`, 1) }));
  const pw = tv.powerButton ? [{ label: on ? 'Power  on' : 'Power', click: TA(`zzt.${ref}.power`), on: tvGroupOn(tv) }] : []; // a full-width Power above the inputs
  const srcs = tv.matrix ? Object.entries(MATRIX.sources).map(([n, name]) => ({ label: name, click: TA(`zzm.${ref}.${n}`), on: srcLit(tv, n) })) : [];
  // with modes: every button the same size, two a row, as tall as the screen allows (inputs and Art keep 104 px without)
  const gap = 10, rows = pw.length + Math.ceil(big.length / 2) + Math.ceil(modes.length / 2) + Math.ceil(srcs.length / 2);
  const same = modes.length > 0, bh = same ? Math.min(104, Math.floor((H - y - 8 - 8 * (modes.length ? 2 : 1) - (modes.length ? 26 : 0) - (srcs.length ? 26 : 0)) / rows) - gap) : 0;
  const font = same ? 'normal' : 'large';
  if (pw.length) { const [pr, py] = grid(y, same ? bh : 104, pw.map((b) => ({ ...b, font })), 1, same ? gap : G); out.push(pr); y = py; }
  const [x, ny] = grid(y, same ? bh : 104, big.map((b) => ({ ...b, font })), 2, same ? gap : G);
  out.push(x); y = ny + 8;
  if (modes.length) {
    out.push(label(y, tv.modesLabel ?? 'Sound / picture mode')); y += 26;
    const [mm, my] = grid(y, bh, modes.map((b) => ({ ...b, font })), modes.length === 1 ? 1 : 2, gap); out.push(mm); y = my + 8;
  }
  if (tv.matrix) {
    out.push(label(y, `Matrix source (output ${tv.matrix.output})`)); y += 26;
    const [m] = grid(y, same ? bh : 62, srcs.map((b) => ({ ...b, font: 'normal' })), 2, same ? gap : 10);
    out.push(m);
  }
  return out.join('');
}
// option values (select entities) as people read them; anything else: words with capitals
const MODE_NAMES = {
  amplify: 'Amplify', externalstandard: 'External Standard', external3dsurround: 'External 3D Surround',
  externaldtsvirtualx: 'External DTS Virtual:X', externalbassboost: 'External Bass Boost', externalgame: 'External Game',
  externaladaptive: 'External Adaptive', filmmaker_mode: 'Filmmaker Mode',
  Internal: 'TV speakers', 'AudioOut/Optical': 'Optical (Denon)',
  // the Denon's sound modes (upper case in Home Assistant)
  'MCH STEREO': 'Multi Ch Stereo', 'DTS SURROUND': 'DTS Surround', 'ALL ZONE STEREO': 'All Zone Stereo', AURO3D: 'Auro-3D', AURO2DSURR: 'Auro 2D Surround'
};
const fname = (id) => String(at(id, 'friendly_name') ?? id);
const modeName = (o) => {
  if (MODE_NAMES[o]) return MODE_NAMES[o];
  const s = String(o ?? '').replace(/_/g, ' ');
  return (s === s.toUpperCase() ? s.toLowerCase() : s).replace(/\b\w/g, (ch) => ch.toUpperCase());
};
// a mode list: a select entity's options (m.id), or a media player's sound modes (m.sound, only those in m.show)
const modeOptions = (m) => {
  if (m.sound) { const all = at(m.sound, 'sound_mode_list'); return Array.isArray(all) ? (m.show ? m.show.filter((o) => all.includes(o)) : all).slice(0, 12) : []; }
  return Array.isArray(at(m.id, 'options')) ? at(m.id, 'options').filter((o) => !(m.hide ?? []).includes(o)).slice(0, 12) : [];
};
// a preset in the number's own units, kept inside its range (backlight 0 -> its minimum, 1)
const presetValue = (id, p) => { const lo = Number(at(id, 'min')), hi = Number(at(id, 'max')); return Math.min(isFinite(hi) ? hi : p, Math.max(isFinite(lo) ? lo : p, p)); };
const modeCur = (m) => (m.sound ? (st(m.sound) === 'on' ? at(m.sound, 'sound_mode') : 'unavailable') : st(m.id));
/** A TV's mode list (e.g. sound mode): the current one lit, a tap selects another. */
// a mode screen's slider (m.number) goes through the panel sliders' zzsn action with row number 900 + tv * 10 + mode
const MODE_SN = 900, MODE_NUMS_SN = 2000;
const modeSn = (i, k) => MODE_SN + i * 10 + k;
// a mode screen's numbers (m.numbers, e.g. backlight and colour temperature): row 2000 + tv * 100 + mode * 10 + j
const modeNumSn = (i, k, j) => MODE_NUMS_SN + i * 100 + k * 10 + j;
// a number's value as its own units show it: a signed half step for a level such as a sub's (-1.5 dB, +2 dB)
const numText = (id) => {
  const v = Number(st(id)), unit = at(id, 'unit_of_measurement') ?? '';
  if (st(id) === 'unavailable' || !isFinite(v)) return 'offline';
  const signed = Number(at(id, 'min')) < 0, half = Number(at(id, 'step')) < 1;
  const t = half ? String(Math.round(v * 2) / 2) : String(Math.round(v));
  return `${signed && v > 0 ? '+' : ''}${t}${unit ? (unit.length > 1 ? ' ' : '') + unit : ''}`;
};
// a mode screen's category row (m.category: a select such as the Denon's Movie / Music / Game / Pure)
const catOptions = (m) => (m?.category && Array.isArray(at(m.category, 'options')) ? at(m.category, 'options').slice(0, 5) : []);
const modeNums = (m) => [...(m?.number ? [m.number] : []), ...(m?.numbers ?? [])];
function modeBody(r, i, k) {
  const tv = r.tvs[i], m = tv.modes[k], ref = tvRef(r, i), cur = modeCur(m), opts = modeOptions(m);
  const out = [];
  let y = 6;
  const listless = !m.id && !m.sound; // only numbers (a display's backlight, colour temperature)
  const off = listless ? st(tv.media) !== 'on' : !opts.length || ['unavailable', 'unknown'].includes(cur) || (!m.sound && st(tv.media) !== 'on');
  out.push(text(P, y, W - 2 * P, 26, off ? `${m.sound ? fname(m.sound) : tv.name} is off` : listless ? tv.name : `Now: ${modeName(cur)}`, { font: 'normal', color: off ? c.ink2 : c.ink0 })); y += 40;
  const numH = (m.number ? 120 : 0) + (m.toggle ? 96 : 0) + (m.zone1 ? 50 : 0) + (m.sound && roomById[r.key]?.chVolume ? 30 : 0); // the slider's and the toggle's room at the bottom
  const cats = catOptions(m);
  if (cats.length) { // the category first (Movie / Music / Game / Pure): picking one changes the modes under it
    const cur = st(m.category);
    out.push(row(y, 56, cats.map((o, j) => ({ label: modeName(o), click: TA(`zzt.${ref}.mcat.${k}.${j}`), on: o === cur, font: 'small' })), 8));
    y += 70;
  }
  if (opts.length) {
    // two a row, as tall as the screen allows (up to 150 px); large type when every name is short
    const gap = cats.length ? 10 : 14, rows = Math.ceil(opts.length / 2), bh = Math.max(cats.length ? 50 : 72, Math.min(150, Math.floor((H - y - 8 - numH + gap) / rows) - gap));
    const font = bh < 72 ? 'small' : opts.every((o) => modeName(o).length <= 12) ? 'large' : 'normal';
    const [g, ny] = grid(y, bh, opts.map((o, j) => ({ label: modeName(o), click: TA(`zzt.${ref}.mode.${k}.${j}`), on: o === cur, font })), 2, gap);
    out.push(g); y = ny;
  }
  if (m.number) {
    const id = m.number.id, n = modeSn(i, k);
    y += 30;
    out.push(text(P, y, 300, 30, m.number.name, { font: 'normal', color: c.ink0 }));
    out.push(text(W - P - 120, y, 120, 30, numText(id), { font: 'normal', color: c.ink2, align: 'Right' }));
    out.push(slider(40, y + 60, W - 80, `k.sn.${r.key}.${n}`, TA(`zzsn.${r.key}.${n}`)));
    y += 100;
  }
  (m.numbers ?? []).forEach((nm, j) => { // a slider each, with preset buttons when given (e.g. backlight 0 / 25 / 50 / 75 / 100)
    const id = nm.id, v = Number(st(id)), unit = at(id, 'unit_of_measurement') ?? '', n = modeNumSn(i, k, j);
    if (j || opts.length) y += 20;
    out.push(text(P, y, 300, 30, nm.name, { font: 'normal', color: c.ink0 }));
    out.push(text(W - P - 120, y, 120, 30, st(id) === 'unavailable' || !isFinite(v) ? 'offline' : `${Math.round(v)}${unit}`, { font: 'normal', color: c.ink2, align: 'Right' }));
    y += 40;
    if (nm.presets?.length) {
      out.push(row(y, 56, nm.presets.map((p, q) => ({ label: String(p), click: TA(`zzt.${ref}.mnum.${k}.${j}.${q}`), on: isFinite(v) && Math.round(v) === Math.round(presetValue(id, p)), font: 'normal' })), 10));
      y += 66;
    }
    out.push(slider(40, y + 20, W - 80, `k.sn.${r.key}.${n}`, TA(`zzsn.${r.key}.${n}`)));
    y += 70;
  });
  if (m.zone1 && tv.volume?.media) { // Dec 30: Zone 1 (the TV screen's old Zone 1 button): its volume, Mute
    const z = tv.volume.media, zon = isOn(z), muted = mutedNow(z), vl = Number(at(z, 'volume_level'));
    y += 24;
    out.push(text(P, y + 4, 130, 30, 'Zone 1', { font: 'normal', color: c.ink0 }));
    out.push(text(P + 130, y + 4, 206, 30, st(z) === 'unavailable' ? 'offline' : zon ? (muted ? 'muted' : isFinite(vl) ? `vol ${Math.round(vl * 100)}` : 'on') : 'off', { font: 'normal', color: zon && !muted ? c.amber : c.ink2, align: 'Right' }));
    out.push(btn(W - P - 100, y, 100, 40, muted ? 'Muted' : 'Mute', TA(`zzt.${ref}.vmute`), { on: muted, font: 'small' }));
    y += 26;
  }
  if (m.toggle) { // e.g. the Denon's zone 2: On / Off (with a zone: its name opens the zone's own screen)
    const id = m.toggle.id, on = isOn(id);
    y += 24;
    if (m.toggle.zone) out.push(btn(P, y, 150, 40, `${m.toggle.name}  >`, GO(`z${r.key}_tv${i}_m${k}_z`, 1), { font: 'small' }));
    else out.push(text(P, y + 4, 130, 30, m.toggle.name, { font: 'normal', color: c.ink0 }));
    // its volume as the Denon shows it (0 to 98: volume_level x 100), muted shown as such
    const vl = Number(at(id, 'volume_level')), vol = on && isFinite(vl) ? (at(id, 'is_volume_muted') ? 'muted' : `vol ${Math.round(vl * 100)}`) : null;
    out.push(text(P + 130, y + 4, 206, 30, st(id) === 'unavailable' ? 'offline' : on ? vol ?? 'on' : 'off', { font: 'normal', color: on ? c.amber : c.ink2, align: 'Right' }));
    out.push(btn(W - P - 100, y, 100, 40, on ? 'On' : 'Off', TA(`zzt.${ref}.mtog.${k}`), { on, font: 'small' }));
    y += 50;
  }
  if (m.sound && r.chVolume) out.push(text(P, Math.min(y + 4, H - 28), W - 2 * P, 24, 'VOL: zone 1 - CH + / -: zone 2 volume', { color: c.ink2 }));
  return out.join('');
}
// a zone (m.toggle.zone): its sources as the zone lists them, renamed, minus hide; its sound modes (zone.sounds)
const zoneSources = (z) => { const l = at(z.id, 'source_list'); return Array.isArray(l) ? l.filter((o) => !(z.zone.hide ?? []).includes(o)).slice(0, 15) : []; };
const zoneSounds = (z) => { const all = at(z.id, 'sound_mode_list'); return Array.isArray(all) ? (z.zone.sounds ? z.zone.sounds.filter((o) => all.includes(o)) : all).slice(0, 12) : []; };
const zoneName = (z, o) => z.zone.rename?.[o] ?? o;
function zoneBody(r, i, k) {
  const z = r.tvs[i].modes[k].toggle, id = z.id, on = isOn(id), ref = tvRef(r, i), out = [], cur = at(id, 'source'), muted = !!at(id, 'is_volume_muted');
  const vl = Number(at(id, 'volume_level')), off = st(id) === 'unavailable';
  let y = 6;
  out.push(text(P, y, W - 2 * P, 30, off ? `${z.name} is offline` : on ? `${z.name}: ${cur ? zoneName(z, cur) : 'on'}` : `${z.name} is off`, { font: 'normal', color: on ? c.ink0 : c.ink2 }));
  y += 40;
  out.push(row(y, 56, [{ label: on ? 'On' : 'Off', click: TA(`zzt.${ref}.mtog.${k}`), on }, { label: muted ? 'Muted' : 'Mute', click: TA(`zzt.${ref}.zmute.${k}`), on: muted },
    { label: 'Sound mode  >', click: GO(`z${r.key}_tv${i}_m${k}_zs`, 1), font: 'small' }], 10));
  y += 70;
  out.push(stepRow(y, 'Volume', on && isFinite(vl) ? String(Math.round(vl * 100)) : '-', TA(`zzt.${ref}.zvol.${k}.dn`), TA(`zzt.${ref}.zvol.${k}.up`)));
  y += 80;
  out.push(text(P, y, W - 2 * P, 30, 'Source', { font: 'normal', color: c.ink1 }));
  y += 38;
  const srcs = zoneSources(z);
  if (srcs.length) { const [g] = grid(y, 56, srcs.map((o, j) => ({ label: zoneName(z, o), click: TA(`zzt.${ref}.zsrc.${k}.${j}`), on: on && o === cur, font: 'small' })), 3, 8); out.push(g); }
  out.push(text(P, H - 40, W - 2 * P, 24, `VOL / MUTE: ${z.name}`, { color: c.ink2, align: 'Center' }));
  return out.join('');
}
function zoneSoundBody(r, i, k) {
  const z = r.tvs[i].modes[k].toggle, id = z.id, ref = tvRef(r, i), cur = at(id, 'sound_mode'), opts = zoneSounds(z), out = [];
  out.push(text(P, 6, W - 2 * P, 30, isOn(id) && cur ? `Now: ${modeName(cur)}` : `${z.name} is off`, { font: 'normal', color: isOn(id) ? c.ink0 : c.ink2 }));
  const [g] = grid(46, 64, opts.map((o, j) => ({ label: modeName(o), click: TA(`zzt.${ref}.zsm.${k}.${j}`), on: o === cur, font: modeName(o).length > 14 ? 'small' : 'normal' })), 2, 10);
  out.push(g);
  out.push(text(P, H - 40, W - 2 * P, 24, 'The Denon has one sound mode for both zones', { color: c.ink2, align: 'Center' }));
  return out.join('');
}
function lightsBody(r) {
  const out = [];
  let y = 6;
  const items = [...(r.scenes ?? []).map((s, i) => ({ label: s.name, click: TA(`zzsc.${r.key}.${i}`), font: 'small' })), ...(r.scenesAllOff === false ? [] : [{ label: 'All off', click: TA(`zzlt.${r.key}.alloff`), font: 'small' }])];
  out.push(label(y, (r.scenes ?? []).length ? 'Scenes' : 'All')); y += 26;
  const many = (r.lights ?? []).length > 4;
  const [x, ny] = grid(y, many ? 46 : 54, items, 3);
  out.push(x); y = ny + 8;
  out.push(label(y, 'Lights')); y += 28;
  // rows tighten for 5 or 6 lights, down to 96 px (name and On/Off, then the slider clear of them); fewer if it won't fit
  let list = (r.lights ?? []).slice(0, MAX_LIGHTS);
  while (list.length > 1 && (H - 24 - y) / list.length < 96) list = list.slice(0, -1);
  const step = Math.min(104, Math.floor((H - 24 - y) / Math.max(1, list.length)));
  list.forEach((l, i) => {
    const p = levelOf(l.id), off = st(l.id) === 'unavailable';
    if (hasTone(l.id)) out.push(nameLink(P, y, 230, 40, `${l.name}  >`, GO(`z${r.key}_light${i}`, 1)));
    else out.push(text(P, y + 4, 230, 30, l.name, { font: 'normal', color: c.ink0 }));
    out.push(text(P + 230, y + 4, 106, 30, off ? 'offline' : p ? `${p}%` : 'off', { font: 'normal', color: p ? c.amber : c.ink2, align: 'Right' }));
    out.push(btn(W - P - 100, y, 100, 40, p ? 'On' : 'Off', TA(`zzlt.${r.key}.${i}.toggle`), { on: p > 0, font: 'small' }));
    out.push(slider(40, y + step - 40, W - 80, `k.sl.${r.key}.${i}`, TA(`zzsl.${r.key}.${i}`)));
    y += step;
  });
  return out.join('');
}
// ── panels: a screen of switches, number sliders and lights (e.g. a TV's ambient light) ─────────
// A row's slider id is zzsn.<room>.<panel * 10 + row>; its knob variable k.sn.<room>.<same>.
const FAN_SN = 950; // a Climate screen's fans: row 950 + i, an On / Off and a speed slider like a panel's light row
const panelRow = (r, n) => (n >= MODE_NUMS_SN ? { number: r?.tvs?.[Math.floor((n - MODE_NUMS_SN) / 100)]?.modes?.[Math.floor(n / 10) % 10]?.numbers?.[n % 10]?.id } : n >= FAN_SN ? (r?.fans?.[n - FAN_SN] ? { light: r.fans[n - FAN_SN].id } : undefined) : n >= 900 ? { number: r?.tvs?.[Math.floor((n - 900) / 10)]?.modes?.[n % 10]?.number?.id } : r?.panels?.[Math.floor(n / 10)]?.rows?.[n % 10]);
const numRange = (id) => { const lo = Number(at(id, 'min') ?? 0), hi = Number(at(id, 'max') ?? 100); return hi > lo ? [lo, hi] : [0, 100]; };
const numKnob = (id) => {
  const o = setLevels.get(id);
  if (o && Date.now() < o.until) return o.v;
  const [lo, hi] = numRange(id), v = Number(st(id));
  return isFinite(v) ? Math.max(0, Math.min(100, Math.round(((v - lo) / (hi - lo)) * 100))) : 0;
};
const rowKnob = (row) => (row.number ? numKnob(row.number) : row.light ? levelOf(row.light) : null);
// a panel's tile: lit while its state entity is on, or while any `active` entity is in one of its states
const doorWord = (s) => ({ open: 'open', closed: 'closed', opening: 'opening', closing: 'closing', unavailable: 'offline' }[s] ?? '');
const panelLit = (pn) => (pn.active ? pn.active.some(([id, sts]) => sts.includes(st(id))) : pn.state ? isOn(pn.state) : false);
const panelLabel = (pn) => (pn.active ? (panelLit(pn) ? `${pn.name} ${pn.activeText ?? 'on'}`.trim() : pn.name) : pn.state ? `${pn.name} ${isOn(pn.state) ? 'on' : 'off'}` : pn.name);
// ── status rows: a machine's state, progress and time left, read only (laundry, 3D printers) ─────────
const STATE_WORDS = { run: 'Running', running: 'Printing', pause: 'Paused', stop: 'Stopped', idle: 'Idle', finish: 'Finished', failed: 'Failed', prepare: 'Preparing', slicing: 'Slicing', unavailable: 'Offline', unknown: '--', none: '--' };
const words = (v) => STATE_WORDS[v] ?? String(v ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^\w/, (ch) => ch.toUpperCase());
const minutesOf = (id) => {
  const v = Number(st(id)), u = String(at(id, 'unit_of_measurement') ?? 'min');
  if (!isFinite(v) || v <= 0) return 0;
  return Math.round(u === 'h' ? v * 60 : u === 's' ? v / 60 : u === 'd' ? v * 1440 : v);
};
const duration = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
const fact = (f) => {
  const v = Number(st(f.id));
  if (!isFinite(v)) return null;
  if (f.of) { const t = Number(st(f.of)); return `${f.label} ${Math.round(v)}${isFinite(t) && t > 0 ? ` / ${Math.round(t)}` : ''}`; }
  const u = String(at(f.id, 'unit_of_measurement') ?? '');
  return `${f.label} ${Math.round(v)}${u.startsWith('°') ? '°' : u ? ` ${u}` : ''}`;
};
export const STATUS_H = 150;
function statusRow(y, row) {
  const s = row.status, out = [], state = st(s.state), busy = (s.active ?? []).includes(state);
  const detail = s.detail ? st(s.detail) : null;
  const showDetail = busy && detail && !['idle', 'none', 'unknown', 'unavailable', ''].includes(detail) && words(detail) !== words(state);
  out.push(text(P, y + 2, 200, 30, row.name, { font: 'normal', color: c.ink0 }));
  out.push(text(P + 200, y + 2, W - 2 * P - 200, 30, showDetail ? `${words(state)} - ${words(detail)}` : words(state), { font: 'normal', color: busy ? c.amber : c.ink2, align: 'Right' }));
  const pct = s.pct ? Number(st(s.pct)) : NaN, live = !['idle', 'unavailable', 'unknown', 'none', 'stop'].includes(state);
  out.push(bar(P, y + 44, W - 2 * P, 12, live && isFinite(pct) ? pct : 0));
  const left = busy && s.left ? minutesOf(s.left) : 0, task = s.task ? st(s.task) : null;
  const line1 = [live && isFinite(pct) ? `${Math.round(pct)}%` : null, left ? `${duration(left)} left` : null,
    task && !['unknown', 'unavailable', ''].includes(task) ? asc(task, 34) : null].filter(Boolean).join('  -  ');
  if (line1) out.push(text(P, y + 66, W - 2 * P, 24, line1, { color: c.ink1 }));
  let ly = y + 66 + (line1 ? 26 : 0);
  const line2 = (s.facts ?? []).map(fact).filter(Boolean).join('  -  ');
  if (line2) { out.push(text(P, ly, W - 2 * P, 24, line2, { color: c.ink2 })); ly += 26; }
  const alerts = (s.alerts ?? []).filter((a) => { const v = st(a.id); return a.not != null ? !['unknown', 'unavailable', '', a.not].includes(v) : v === 'on'; })
    .map((a) => (a.not != null ? `${a.label} ${st(a.id)}` : a.label));
  if (alerts.length) out.push(text(P, ly, W - 2 * P, 24, alerts.join('  -  '), { color: c.amber }));
  return out.join('');
}
// ── stats rows: read-only values, three a row (an air purifier's air quality, PM2.5, filter) ─────────
const UNITS = [[/^[\u00B5\u03BC]g\/m(\u00B3|3)$/, ' ug/m3'], [/^%$/, '%'], [/^\u00B0/, ' deg']];
const statValue = (id) => {
  const s = st(id);
  if (['unavailable', 'unknown', ''].includes(s)) return '--';
  const v = Number(s);
  if (!isFinite(v)) return words(s);
  const u = String(at(id, 'unit_of_measurement') ?? '');
  const um = UNITS.find(([re]) => re.test(u));
  return `${Math.round(v * 10) / 10}${um ? um[1] : u ? ` ${u}` : ''}`;
};
const STAT_H = 62;
const statsHeight = (row) => 28 + Math.ceil(Math.min(9, row.stats.length) / 3) * STAT_H;
function statsRow(y, row) {
  const out = [label(y, row.name)], cw = Math.floor((W - 2 * P - 2 * 10) / 3);
  row.stats.slice(0, 9).forEach((s, i) => {
    const x = P + (i % 3) * (cw + 10), yy = y + 28 + Math.floor(i / 3) * STAT_H;
    out.push(`<button x="${x}" y="${yy}" width="${cw}" height="${STAT_H - 8}" backgroundColor="${A(c.surface)}" activeBackgroundColor="${A(c.surface)}" edgeRadius="12" text=" " font="small" textColor="${A(c.ink2)}"/>`);
    out.push(text(x + 10, yy + 4, cw - 20, 20, s.label, { color: c.ink2 }));
    out.push(text(x + 10, yy + 24, cw - 20, 26, statValue(s.id), { font: 'normal', color: c.ink0 }));
  });
  return out.join('');
}
// ── preset rows: On / Off and a fan's preset modes as buttons ─────────
const presetsOf = (id) => (Array.isArray(at(id, 'preset_modes')) ? at(id, 'preset_modes').slice(0, 6) : []);
const PRESET_WORDS = { windfree: 'WindFree', smart: 'Smart', max: 'Max', sleep: 'Sleep', pet: 'Pet', auto: 'Auto' };
const presetWord = (p) => PRESET_WORDS[String(p).toLowerCase()] ?? words(p);
const presetsHeight = (row) => 50 + Math.ceil(Math.max(1, presetsOf(row.fan).length) / 3) * 54;
function presetsRow(y, row, act) {
  const id = row.fan, on = isOn(id), cur = at(id, 'preset_mode'), off = st(id) === 'unavailable', out = [];
  out.push(text(P, y + 4, 230, 30, row.name, { font: 'normal', color: c.ink0 }));
  out.push(text(P + 230, y + 4, 106, 30, off ? 'offline' : on ? presetWord(cur ?? 'on') : 'off', { font: 'normal', color: on ? c.amber : c.ink2, align: 'Right' }));
  out.push(btn(W - P - 100, y, 100, 40, on ? 'On' : 'Off', TA(`zzpt.${act}`), { on, font: 'small' }));
  const [g] = grid(y + 50, 46, presetsOf(id).map((p, i) => ({ label: presetWord(p), click: TA(`zzpp.${act}.${i}`), on: on && p === cur, font: 'small' })), 3);
  out.push(g);
  return out.join('');
}
// a cycle row's list: a light's effects, or a select's options; and where it is now
const cycleList = (id) => (Array.isArray(at(id, id.startsWith('light.') ? 'effect_list' : 'options')) ? at(id, id.startsWith('light.') ? 'effect_list' : 'options') : []);
const cycleCur = (id) => (id.startsWith('light.') ? at(id, 'effect') : st(id));
const row2 = (y, h, items) => row(y, h, items, 10);
// an option list screen (a links row's `options`): the select's options as buttons, two a row
function optionsBody(r, n, q) {
  const row = panelRow(r, n), ln = row?.links?.[q], id = ln?.options, out = [];
  if (!id) return '';
  const opts = (at(id, 'options') ?? []).slice(0, 16), cur = st(id);
  let y = 6;
  out.push(text(P, y, W - 2 * P, 26, cur === 'unavailable' ? 'Offline' : `Now: ${asc(cur, 30)}`, { font: 'normal', color: c.ink0 })); y += 40;
  const gap = 10, rows = Math.max(1, Math.ceil(opts.length / 2)), bh = Math.max(50, Math.min(90, Math.floor((H - y - 8 + gap) / rows) - gap));
  const [g] = grid(y, bh, opts.map((o, i) => ({ label: asc(o, 26), click: TA(`zzpo.${r.key}.${n}.${q}.${i}`), on: o === cur, font: 'small' })), 2, gap);
  out.push(g);
  return out.join('');
}
// a speakers panel (pn.speakers: the zone amp's two zones for one area): On / Off, Mute, Volume (the area's number),
// the source for both zones, and each zone on its own
const spkSources = (sp) => { const l = at(sp.zones[0], 'source_list'); return Array.isArray(l) ? l.slice(0, 9) : []; };
const spkName = (sp, o) => sp.sources?.[o] ?? o;
function speakersBody(r, j) {
  const pn = r.panels[j], sp = pn.speakers, out = [], ons = sp.zones.map(isOn), any = ons.some(Boolean), off = sp.zones.every((z) => st(z) === 'unavailable');
  const muted = isOn(sp.mute), v = Number(st(sp.volume)), cur = at(sp.zones.find(isOn) ?? sp.zones[0], 'source');
  let y = 6;
  out.push(text(P, y, W - 2 * P, 30, off ? 'The amp is offline' : any ? `On: ${cur ? spkName(sp, cur) : '--'}` : 'Off', { font: 'normal', color: any ? c.ink0 : c.ink2 }));
  y += 40;
  out.push(row(y, 56, [{ label: 'On', click: TA(`zzspk.${r.key}.${j}.on`), on: ons.every(Boolean) }, { label: 'Off', click: TA(`zzspk.${r.key}.${j}.off`), on: !any },
    { label: muted ? 'Muted' : 'Mute', click: TA(`zzspk.${r.key}.${j}.mute`), on: muted }], 10));
  y += 70;
  out.push(stepRow(y, 'Volume', isFinite(v) ? String(Math.round(v)) : '-', TA(`zzspk.${r.key}.${j}.dn`), TA(`zzspk.${r.key}.${j}.up`)));
  y += 80;
  out.push(text(P, y, W - 2 * P, 30, 'Source', { font: 'normal', color: c.ink1 }));
  y += 38;
  const srcs = spkSources(sp);
  if (srcs.length) { const [g, ny] = grid(y, 56, srcs.map((o, k) => ({ label: spkName(sp, o), click: TA(`zzspk.${r.key}.${j}.src.${k}`), on: any && sp.zones.every((z) => !isOn(z) || at(z, 'source') === o), font: 'small' })), 3, 8); out.push(g); y = ny + 14; }
  out.push(text(P, y, W - 2 * P, 30, 'Zones', { font: 'normal', color: c.ink1 }));
  y += 38;
  out.push(row(y, 56, sp.zones.map((z, k) => { const vl = Number(at(z, 'volume_level')); return { label: `Zone ${k + 1}: ${ons[k] ? (isFinite(vl) ? Math.round(vl * 100) : 'on') : 'off'}`, click: TA(`zzspk.${r.key}.${j}.z.${k}`), on: ons[k], font: 'small' }; }), 10));
  out.push(text(P, H - 40, W - 2 * P, 24, 'VOL / MUTE: these speakers', { color: c.ink2, align: 'Center' }));
  return out.join('');
}
function speakersAction(r, p) {
  const sp = r?.panels?.[Number(p[2])]?.speakers;
  if (!sp) return;
  const op = p[3];
  if (op === 'on' || op === 'off') { if (throttle(`spk.${sp.volume}.pw`, 800)) call('media_player', op === 'on' ? 'turn_on' : 'turn_off', {}, ent(sp.zones)); }
  else if (op === 'mute') { if (throttle(`spk.${sp.mute}`, 500)) call('switch', isOn(sp.mute) ? 'turn_off' : 'turn_on', {}, ent(sp.mute)); }
  else if (op === 'up' || op === 'dn') { const v = Number(st(sp.volume)); if (isFinite(v) && throttle(`spk.${sp.volume}`, 150)) call('number', 'set_value', { value: Math.max(0, Math.min(100, v + (op === 'up' ? 1 : -1) * (sp.step ?? 3))) }, ent(sp.volume)); }
  else if (op === 'src') { const o = spkSources(sp)[Number(p[4])]; if (o && throttle(`spk.${sp.volume}.src`, 600)) call('media_player', 'select_source', { source: o }, ent(sp.zones)); }
  else if (op === 'z') { const z = sp.zones[Number(p[4])]; if (z && throttle(`spk.${z}`, 800)) call('media_player', isOn(z) ? 'turn_off' : 'turn_on', {}, ent(z)); }
}
function panelBody(r, j) {
  const pn = r.panels[j], out = [];
  if (pn.speakers) return speakersBody(r, j);
  let y = 6;
  (pn.rows ?? []).slice(0, 6).forEach((row, k) => {
    const n = j * 10 + k, id = row.switch ?? row.light ?? row.number ?? row.fan ?? row.cycle, off = st(id) === 'unavailable';
    if (row.stats) { out.push(statsRow(y, row)); y += statsHeight(row) + 10; return; }
    if (row.fan && row.presets) { out.push(presetsRow(y, row, `${r.key}.${n}`)); y += presetsHeight(row) + 10; return; }
    if (row.switch || row.light) {
      const p = row.light ? levelOf(id) : null, on = isOn(id);
      out.push(text(P, y + 4, 230, 30, row.name, { font: 'normal', color: c.ink0 }));
      out.push(text(P + 230, y + 4, 106, 30, off ? 'offline' : row.light ? (p ? `${p}%` : 'off') : on ? 'on' : 'off', { font: 'normal', color: on ? c.amber : c.ink2, align: 'Right' }));
      out.push(btn(W - P - 100, y, 100, 40, on ? 'On' : 'Off', TA(`zzpt.${r.key}.${n}`), { on, font: 'small' }));
      if (row.light) { out.push(slider(40, y + 64, W - 80, `k.sn.${r.key}.${n}`, TA(`zzsn.${r.key}.${n}`))); y += 104; } else y += 64;
    } else if (row.number) {
      const v = Number(st(id)), unit = at(id, 'unit_of_measurement') ?? '';
      out.push(text(P, y + 4, 300, 30, row.name, { font: 'normal', color: c.ink0 }));
      out.push(text(W - P - 120, y + 4, 120, 30, off || !isFinite(v) ? 'offline' : `${Math.round(v)}${unit}`, { font: 'normal', color: c.ink2, align: 'Right' }));
      // compact: the slider right under the name (80 px a row in place of 104)
      out.push(slider(40, y + (row.compact ? 48 : 64), W - 80, `k.sn.${r.key}.${n}`, TA(`zzsn.${r.key}.${n}`)));
      y += row.compact ? 80 : 104;
    } else if (row.status) {
      out.push(statusRow(y, row));
      y += STATUS_H + 10;
    } else if (row.cycle) { // one of many (a WLED's effect, a select's options): < name >
      const all = cycleList(row.cycle), cur = cycleCur(row.cycle);
      out.push(text(P, y + 10, 120, 30, row.name, { font: 'normal', color: c.ink0 }));
      out.push(btn(P + 124, y, 64, 52, '<', TA(`zzpc.${r.key}.${n}.prev`), { font: 'large', dim: !all.length }));
      out.push(text(P + 196, y + 10, W - 2 * P - 268, 30, off ? 'offline' : asc(String(cur ?? '--'), 22), { font: 'normal', color: c.amber, align: 'Center' }));
      out.push(btn(W - P - 64, y, 64, 52, '>', TA(`zzpc.${r.key}.${n}.next`), { font: 'large', dim: !all.length }));
      y += 62;
    } else if (row.links) { // buttons: a colour screen, an option list, a switch (lit while on)
      out.push(row2(y, 56, row.links.map((ln, q) => ({
        label: ln.toggle ? `${ln.label} ${isOn(ln.toggle) ? 'on' : 'off'}` : `${ln.label}  >`, font: 'small',
        click: ln.light != null ? GO(`z${r.key}_light${ln.light}`, 1) : ln.options ? GO(`z${r.key}_p${j}_o${k}${q}`, 1) : TA(`zzpl.${r.key}.${n}.${q}`),
        on: ln.toggle ? isOn(ln.toggle) : false
      }))));
      y += 66;
    }
  });
  if (pn.note) out.push(text(P, y + 4, W - 2 * P, 24, pn.note, { color: c.ink2 }));
  return out.join('');
}
function lightBody(r, i) {
  const l = r.lights[i], id = l.id, p = levelOf(id), off = st(id) === 'unavailable';
  const mode = at(id, 'color_mode'), hs = at(id, 'hs_color');
  const out = [];
  let y = 6;
  const what = off ? 'Offline' : !p ? 'Off' : mode === 'color_temp' ? `${p}%, white ${Math.round(Number(at(id, 'color_temp_kelvin')) / 100) * 100} K` : hs ? `${p}%, colour` : `${p}%`;
  out.push(text(P, y + 8, 320, 30, what, { font: 'normal', color: p ? c.amber : c.ink2 }));
  out.push(btn(W - P - 100, y, 100, 44, p ? 'On' : 'Off', TA(`zzlt.${r.key}.${i}.toggle`), { on: p > 0, font: 'small' }));
  y += 64;
  out.push(label(y, 'Brightness')); y += 40;
  out.push(slider(40, y, W - 80, `k.sl.${r.key}.${i}`, TA(`zzsl.${r.key}.${i}`))); y += 44;
  if (hasCt(id)) {
    out.push(label(y, 'White: warm to cool')); y += 40;
    out.push(slider(40, y, W - 80, `k.st.${r.key}.${i}`, TA(`zzst.${r.key}.${i}`))); y += 30;
    const k = Number(at(id, 'color_temp_kelvin'));
    out.push(row(y, 50, WHITES.map(([n, kv], j) => ({ label: n, click: TA(`zzlw.${r.key}.${i}.${j}`), on: p > 0 && mode === 'color_temp' && Math.abs(k - kv) < 250, font: 'small' })))); y += 68;
  }
  if (hasColor(id)) {
    out.push(label(y, 'Colour')); y += 26;
    // two a row, as tall as the rest of the screen allows (up to 100 px)
    const gap = 12, rows = Math.ceil(SWATCHES.length / 2);
    const sh = Math.max(58, Math.min(100, Math.floor((H - y - 8 + gap) / rows) - gap));
    SWATCHES.forEach(([n, h, sat], j) => {
      const sel = p > 0 && mode !== 'color_temp' && hs && Math.min(Math.abs(hs[0] - h), 360 - Math.abs(hs[0] - h)) < 15 && hs[1] > 45;
      out.push(swatch(P + (j % 2) * (COL2 + G), y + Math.floor(j / 2) * (sh + gap), COL2, sh, hsvHex(h, sat), n, TA(`zzlc.${r.key}.${i}.${j}`), sel));
    });
  }
  return out.join('');
}
function blindsBody(r) {
  const out = [], list = r.blinds.slice(0, 8);
  const compact = list.length > 4, step = list.length === 4 ? 148 : 156;
  let y = 6;
  list.forEach((b, i) => {
    const k = `k.sh.${r.key}.${i}`, act = TA(`zzsh.${r.key}.${i}`);
    if (compact) {
      // name and state on the left, the slider on the right
      out.push(text(P, y + 2, 168, 26, b.name, { font: 'small', color: c.ink0 }));
      out.push(text(P, y + 26, 168, 22, shadeText(b.id), { font: 'small', color: c.ink2 }));
      out.push(slider(P + 196, y + 26, W - 2 * P - 196 - 20, k, act));
      y += 64;
    } else {
      out.push(text(P, y, 300, 30, b.name, { font: 'normal', color: c.ink0 }));
      out.push(text(W - P - 160, y, 160, 30, shadeText(b.id), { font: 'normal', color: c.ink2, align: 'Right' }));
      out.push(slider(40, y + 58, W - 80, k, act));
      out.push(row(y + 88, 52, [{ label: 'Open', click: TA(`zzb.${r.key}.${i}.open`) }, { label: 'Close', click: TA(`zzb.${r.key}.${i}.close`) }, { label: 'Stop', click: TA(`zzb.${r.key}.${i}.stop`) }].map((x) => ({ ...x, font: 'small' }))));
      y += step;
    }
  });
  if (list.length > 1) {
    const all = (w) => (list.length > 2 ? `${w} all` : `${w} both`);
    out.push(row(Math.min(y + 6, H - 62), 56, [{ label: all('Open'), click: TA(`zzb.${r.key}.all.open`) }, { label: all('Stop'), click: TA(`zzb.${r.key}.all.stop`) }, { label: all('Close'), click: TA(`zzb.${r.key}.all.close`) }].map((x) => ({ ...x, font: 'small' }))));
  }
  out.push(text(P, H - 2 - 22 + 0, W - 2 * P, 20, compact ? '' : 'Slider: left open, right closed', { color: c.ink2 }));
  return out.join('');
}
function climateKeys() {
  return { UP: { p: TA('zzc.0.up') }, DOWN: { p: TA('zzc.0.down') } };
}
function climateBody(r) {
  const out = [];
  CLIMATES.slice(0, 2).forEach((cl, i) => {
    const y = 6 + i * 226, id = cl.id, mode = st(id), off = mode === 'off' || mode === 'unavailable';
    const hum = cl.humidity ? st(cl.humidity) : null;
    out.push(text(P, y, 300, 30, cl.name, { font: 'normal', color: c.ink0 }));
    out.push(text(W - P - 160, y, 160, 30, mode === 'unavailable' ? 'offline' : `now ${deg(at(id, 'current_temperature'))} ${cl.unit}`, { font: 'normal', color: c.ink2, align: 'Right' }));
    const sub = [at(id, 'hvac_action') ? String(at(id, 'hvac_action')).replace(/_/g, ' ') : '', hum && /^\d/.test(hum) ? `humidity ${Math.round(Number(hum))}%` : ''].filter(Boolean).join(', ');
    out.push(text(P, y + 32, W - 2 * P, 22, sub, { color: c.ink2 }));
    const target = mode === 'off' ? 'Off' : mode === 'unavailable' ? '--' : mode === 'heat_cool' ? `${deg(at(id, 'target_temp_low'))} - ${deg(at(id, 'target_temp_high'))}` : deg(at(id, 'temperature'));
    out.push(btn(P, y + 60, 110, 76, '-', TA(`zzc.${i}.down`), { font: 'large', dim: off }));
    out.push(text(P + 120, y + 78, W - 2 * P - 240, 44, target, { font: 'large', color: off ? c.ink2 : c.amber, align: 'Center' }));
    out.push(btn(W - P - 110, y + 60, 110, 76, '+', TA(`zzc.${i}.up`), { font: 'large', dim: off }));
    const modes = (at(id, 'hvac_modes') ?? ['off', 'heat']).slice(0, 4);
    const names = { off: 'Off', heat: 'Heat', cool: 'Cool', heat_cool: 'Auto', auto: 'Auto', dry: 'Dry', fan_only: 'Fan' };
    out.push(row(y + 146, 56, modes.map((m) => ({ label: names[m] ?? m, click: TA(`zzc.${i}.mode.${m}`), on: m === mode, font: 'small' }))));
  });
  // the room's ceiling fans: On / Off and a speed slider
  let y = 452;
  (r?.fans ?? []).slice(0, 2).forEach((f, i) => {
    const n = FAN_SN + i, p = levelOf(f.id), on = isOn(f.id), off = st(f.id) === 'unavailable';
    out.push(text(P, y + 4, 230, 30, f.name, { font: 'normal', color: c.ink0 }));
    out.push(text(P + 230, y + 4, 106, 30, off ? 'offline' : p ? `${p}%` : 'off', { font: 'normal', color: on ? c.amber : c.ink2, align: 'Right' }));
    out.push(btn(W - P - 100, y, 100, 40, on ? 'On' : 'Off', TA(`zzpt.${r.key}.${n}`), { on, font: 'small' }));
    out.push(slider(40, y + 64, W - 80, `k.sn.${r.key}.${n}`, TA(`zzsn.${r.key}.${n}`)));
    y += 104;
  });
  out.push(text(P, (r?.fans ?? []).length ? Math.min(y + 4, H - 28) : 466, W - 2 * P, 24, `Keys: up and down for ${CLIMATES[0].name}, CH changes room`, { color: c.ink2 }));
  return out.join('');
}
export const screenNames = () => Object.keys(SCREENS);
/** A screen as Home Assistant shows it (hasensors.js): its title, with its room's name for a room's own screens. */
function screenTitle(id) {
  if (id === 'sys') return 'Settings';
  if (id === 'zdock') return 'Docked';
  const d = SCREENS[id];
  if (!d) return id;
  const room = d.room && roomById[d.room]?.name;
  return room && d.title && d.title !== room ? `${room}: ${d.title}` : (d.title || room || id);
}

// ── gui_xml ───────────────────────────────────────────────────────────
const keyXml = (id, k) => `<key id="${id}"${[['onPress', k.p], ['onRelease', k.r], ['onLongPress', k.lp], ['onLongPressRepeat', k.lr]].filter(([, v]) => v != null).map(([n, v]) => ` ${n}="${esc(v)}"`).join('')} />`;
// CH+ / CH-: the next / previous room's home, in ROOMS order, wrapping round (from Rooms: the first / the last)
function roomKeysFor(room, screen = '') {
  const i = ROOMS.findIndex((r) => r.key === room), n = ROOMS.length;
  if (ROOMS[i]?.chVolume && screen.startsWith(`z${room}_tv`)) { // on the room's TV screens (and their mode screens) only: CH + / - = a second zone's volume (held: repeats)
    const v = (d) => TA(`zzcv.${room}.${d}`);
    return { CHUP: { p: v('up'), lr: v('up') }, CHDOWN: { p: v('down'), lr: v('down') } };
  }
  const next = ROOMS[i < 0 ? 0 : (i + 1) % n], prev = ROOMS[i < 0 ? n - 1 : (i - 1 + n) % n];
  return { CHUP: { p: GO(`z${next.key}`, 1) }, CHDOWN: { p: GO(`z${prev.key}`, -1) } };
}
export function uiGuiXml() {
  R().theme = themeWanted(); // this remote's theme until its next gui_xml
  const out = [];
  for (const [id, d] of Object.entries(SCREENS)) {
    const back = d.parent ? GO(d.parent, -1) : null;
    const keys = {
      // HOME = back one screen (as the header arrow); held = the Rooms list from anywhere
      HOME: { ...(back ? { p: back } : {}), ...(id === 'zhome' ? {} : { lp: GO('zhome', -1) }) },
      POWER: { lp: POWER_LP },
      ...(back ? { BACK: { p: back } } : {}),
      ...d.keys,
      ...roomKeysFor(d.room, id)
    };
    // a bare screen (the docked screen) has no header: no title, no back arrow
    const head = d.bare ? '' : '<header height="70">'
      + `<textView x="100" y="0" height="70" width="280" alignment="Center" font="normal" textColor="${A(c.ink0)}" text="${esc(asc(d.title))}"/>`
      + (back ? `<button x="0" y="0" height="70" width="100" onClick="${esc(back)}" frameColor="#00000000" icoFont="smallsymbol" icoChar="#e034" icoColor="${A(c.ink0)}" activeIcoColor="${A(c.ink2)}" />` : '')
      // d.gear: a screen to open from a gear at the top right (the stock smallsymbol cog #e06d)
      + (d.gear ? `<button x="${W - 100}" y="0" height="70" width="100" onClick="${esc(GO(d.gear, 1))}" frameColor="#00000000" icoFont="smallsymbol" icoChar="#e06d" icoColor="${A(c.ink0)}" activeIcoColor="${A(c.ink2)}" />` : '')
      + '</header>';
    out.push(`<screen type="Custom" id="${id}" onLoad="${TA(`zzon.${id}`)}">\n${Object.entries(keys).map(([i, v]) => keyXml(i, v)).join('\n')}\n${head}`
      + `<screen id="${id}_live" type="Custom" x="0" y="0" width="${W}" height="${H}" layer="1"></screen></screen>\n`);
  }
  return out.join('');
}
export const uiPopups = () => '';
export const nativeFonts = () => [];

// ── guidata ───────────────────────────────────────────────────────────
// ── one state per remote ──────────────────────────────────────────────
// brain.js calls this module without saying which remote a request came from, so every HTTP request and every UDP
// datagram the process receives is run inside a context that holds the sender's address (AsyncLocalStorage follows
// it through brain.js's awaits). A remote is known by its address: reserve one per remote in the router.
const ctx = new AsyncLocalStorage();
const addr = (a) => String(a ?? '').replace(/^::ffff:/, '') || 'default';
const httpEmit = http.Server.prototype.emit;
http.Server.prototype.emit = function (ev, req, ...rest) {
  return ev === 'request' && req?.socket ? ctx.run({ who: addr(req.socket.remoteAddress), raw: req.url }, () => httpEmit.call(this, ev, req, ...rest)) : httpEmit.call(this, ev, req, ...rest);
};
const udpEmit = dgram.Socket.prototype.emit;
dgram.Socket.prototype.emit = function (ev, msg, rinfo, ...rest) {
  if (ev !== 'message' || !rinfo) return udpEmit.call(this, ev, msg, rinfo, ...rest);
  const raw = Buffer.isBuffer(msg) ? msg.toString('utf8') : String(msg);
  return ctx.run({ who: addr(rinfo.address), raw }, () => {
    // a slider's datagram may carry its value after the id: handle it here, whatever its shape
    if (/zzs[lhtn]\.[a-z0-9]+\.\d+/.test(raw)) { sliderRaw(raw, 'udp'); return true; }
    return udpEmit.call(this, ev, msg, rinfo, ...rest);
  });
};
const REMOTES = new Map(); // address -> { cur, sent, lastRoom, push, seen }
// Dec 24: the screen each remote is on, kept in a file. A remote reports a screen only when it opens one, so after a
// restart of the add-on a remote left on a TV's screen counted as being on Rooms, and its buttons stopped lighting up.
const CURRENT = new URL('../data/brain/room-current.json', import.meta.url);
let current = {};
try { current = JSON.parse(readFileSync(CURRENT, 'utf8')) ?? {}; } catch { /* none yet */ }
function setCur(S, id) {
  S.cur = id;
  const w = who();
  if (!SCREENS[id] || /^default$|^127\.|^::1$/.test(w) || current[w] === id) return;
  current[w] = id;
  try { writeFileSync(CURRENT, JSON.stringify(current)); } catch { /* only a hint */ }
}
const who = () => ctx.getStore()?.who ?? 'default';
/** This request's remote (created on first sight). */
function R() {
  const w = who();
  let s = REMOTES.get(w);
  if (!s) { const cur = SCREENS[current[w]] ? current[w] : 'zhome'; s = { cur, sent: new Map(), lastRoom: SCREENS[cur].room ?? null, push: null, seen: 0 }; REMOTES.set(w, s); if (!/^127\.|^::1$/.test(w)) log(`remote ${w}: first seen`); }
  s.seen = Date.now();
  return s;
}
/** When remote `ip` was last woken from the docked screen (0: never), for the poll stall guard (brain.js). */
export const dockWokeAt = (ip) => REMOTES.get(String(ip ?? '').replace(/^::ffff:/, ''))?.dockWokeAt ?? 0;
export const remotes = () => [...REMOTES.entries()].map(([w, s]) => ({ who: w, cur: s.cur, lastRoom: s.lastRoom, seen: s.seen }));
/** Run fn as if it came from remote `w` (for the local check). */
export const asRemote = (w, fn) => ctx.run({ who: w }, fn);
export const uiCurrent = () => R().cur;
// ── keeping each remote on the current layout ─────────────────────────
// brain.js calls uiReset when a remote fetches gui_xml, and uiStale(true) when the layout it last saw a remote load
// is older than GUI_LAYOUT. Each remote's layout is kept in a file, so after an update every remote that is behind gets
// one ReloadGUI() (pushAction in guidata, as brain.js's own crash recovery sends it) and loads the new screens by itself.
const LAYOUTS = new URL('../data/brain/room-layouts.json', import.meta.url);
let layouts = {};
try { layouts = JSON.parse(readFileSync(LAYOUTS, 'utf8')); } catch { /* none yet */ }
let staleAll = false;
const saveLayouts = () => { try { writeFileSync(LAYOUTS, JSON.stringify(layouts)); } catch { /* only a hint */ } };
export const uiStale = (v) => { staleAll = !!v; };
function reloadIfBehind(S) {
  const w = who();
  if (/^default$/.test(w)) return '';
  const have = layouts[w] ?? (staleAll ? 0 : GUI_LAYOUT);
  if (have === GUI_LAYOUT || Date.now() - (S.reloadAt ?? 0) < 60_000) return '';
  S.reloadAt = Date.now();
  log(`remote ${w}: has layout ${have || 'unknown'}, current ${GUI_LAYOUT}: ReloadGUI() sent`);
  return `<pushAction actionID="${Date.now()}" callback="ReloadGUI()" />`;
}
export function uiReset(why = 'reload') {
  const S = R(); setCur(S, 'zhome'); S.sent.clear(); S.push = null; S.vars?.clear(); S.gaps = []; S.themeAsked = false;
  if (hasDock(who())) S.dockGot = dockKey(dockAttrs(true)); // what this gui_xml told it (brain.js builds it the same way)
  const w = who();
  // Dec 26: only a real load (gui_xml?serial=…, a boot or a Reload) takes the new layout. A reconnect after our own
  // restart fetches gui_xml without a query and keeps the screens it had (.103 kept layout 270 and its Library button
  // led to a screen it did not have, the remote's own NEEO screen); its layout stays as it was, so it gets ReloadGUI.
  if (why === 'reload' && !/^default$/.test(w) && layouts[w] !== GUI_LAYOUT) { layouts[w] = GUI_LAYOUT; saveLayouts(); }
}
// an answer that never reached its remote: send again (a closed connection may no longer know whose it was: all)
export const uiLost = () => { const w = ctx.getStore()?.who; if (w && REMOTES.has(w)) REMOTES.get(w).sent.clear(); else for (const s of REMOTES.values()) s.sent.clear(); };
export const uiWarm = () => {};
export const uiFetchStart = () => {};
export const uiFetched = () => {};
// The whole screen again at most every 5 minutes when nothing in its layout changed (in case the remote lost it); the
// values on it (texts and sliders) only when they change. Values alone do not make the remote redraw the screen.
const RESEND_MS = 300_000;
/**
 * Split a screen's content into a template and its texts: every textView's text becomes [[k.<screen>.t<n>]] (as
 * upstream does for its screens), so a changed number (a level, a temperature, a state) travels as a value in guidata
 * and the remote does not redraw the whole screen. Only a change to the layout itself (a button lit, a row added)
 * sends the screen again. Button labels stay in the template.
 */
function templatize(id, x) {
  const vals = []; let n = 0;
  const t = x.replace(/(<textView [^>]*? text=")([^"]*)(")/g, (m, a, v, b) => { const k = `k.${id}.t${n++}`; vals.push([k, v]); return `${a}[[${k}]]${b}`; });
  return [t, vals];
}
/** A screen's live area as a screenContent (always). */
export function screenContent(id) {
  const d = SCREENS[id];
  return d ? `<screenContent id="${id}_live">${d.body()}</screenContent>` : '';
}
/** [[key, value]] of the sliders on a screen. */
function sliderVars(id) {
  const one = /^z([a-z0-9]+)_light(\d+)$/.exec(id);
  if (one) {
    const r = roomById[one[1]], l = r?.lights?.[Number(one[2])];
    return l ? [[`k.sl.${r.key}.${one[2]}`, levelOf(l.id)], ...(hasCt(l.id) ? [[`k.st.${r.key}.${one[2]}`, tonePos(l.id)]] : [])] : [];
  }
  const cm = /^z([a-z0-9]+)_climate$/.exec(id);
  if (cm) { const r = roomById[cm[1]]; return (r?.fans ?? []).slice(0, 2).map((f, i) => [`k.sn.${r.key}.${FAN_SN + i}`, levelOf(f.id)]); }
  const mm = /^z([a-z0-9]+)_tv(\d+)_m(\d+)$/.exec(id);
  if (mm) {
    const r = roomById[mm[1]], i = Number(mm[2]), k = Number(mm[3]), m = r?.tvs?.[i]?.modes?.[k];
    return [...(m?.number ? [[`k.sn.${r.key}.${modeSn(i, k)}`, numKnob(m.number.id)]] : []), ...(m?.numbers ?? []).map((nm, j) => [`k.sn.${r.key}.${modeNumSn(i, k, j)}`, numKnob(nm.id)])];
  }
  const pm = /^z([a-z0-9]+)_p(\d+)$/.exec(id);
  if (pm) {
    const r = roomById[pm[1]], j = Number(pm[2]);
    return (r?.panels?.[j]?.rows ?? []).slice(0, 6).flatMap((row, k) => (row.number || row.light ? [[`k.sn.${r.key}.${j * 10 + k}`, rowKnob(row)]] : []));
  }
  const m = /^z([a-z0-9]+)_(lights|blinds)$/.exec(id), r = m && roomById[m[1]];
  if (!r) return [];
  return m[2] === 'lights'
    ? (r.lights ?? []).slice(0, MAX_LIGHTS).map((l, i) => [`k.sl.${r.key}.${i}`, levelOf(l.id)])
    // shade sliders run open (left) to closed (right): the knob is at 100 - position
    : (r.blinds ?? []).slice(0, 8).map((b, i) => [`k.sh.${r.key}.${i}`, 100 - Math.round(shadeLevelOf(b.id))]);
}
export function uiGuidata({ peek } = {}) {
  if (peek) return screenContent(SCREENS[peek] ? peek : `z${peek}`);
  const S = R();
  const reload = reloadIfBehind(S);
  if (reload) return reload;
  let push = '';
  const ip = who(), now0 = Date.now();
  if (hasDock(ip)) { const rl = dockStep(S, now0); if (rl) return rl; }
  // theme auto: the sun flipped and the remote has been left alone 45 s: reload it with the other theme
  if (themeMode() === 'auto' && S.theme && S.theme !== themeWanted() && now0 - Math.max(S.lastKey ?? 0, S.onAt ?? 0) >= 45_000 && !S.push && !S.themeAsked) {
    S.themeAsked = true; log(`theme ${ip}: ${themeWanted().name === 'day' ? 'day' : 'night'}: ReloadGUI()`);
    return `<pushAction actionID="${now0}" callback="ReloadGUI()" />`;
  }
  if (hasLive(ip)) { const cm = /^zsecurity_cam(\d+)$/.exec(S.cur); liveKeep(ip, cm ? CAMS[Number(cm[1])]?.id ?? null : null, Math.max(S.lastKey ?? 0, S.onAt ?? 0), now0); }
  if (S.push) { push = `<pushAction actionID="${Date.now()}" callback="${esc(S.push)}" />`; S.push = null; }
  // an action's result is still to come: a new poke id, so the remote asks again at once (upstream's `waiting`)
  else if (uiActing()) { S.pokeId = Math.max((S.pokeId ?? 0) + 1, Date.now()); push = `<pushAction actionID="${S.pokeId}" callback="TriggerAction('zzpoke')" />`; }
  const id = S.cur;
  if (!SCREENS[id]) return push;
  let x, texts;
  try { [x, texts] = templatize(id, screenContent(id)); } catch (e) { log(`build ${id} failed: ${e.message}`); return push; }
  const vars = [...texts, ...sliderVars(id)], now = Date.now();
  const last = S.sent.get(id);
  S.vars ??= new Map();
  if (last && last.x === x && now - last.at < RESEND_MS) {
    // the layout is unchanged: send only the values that changed (Dec 22, from upstream 46218a4: no longer all of them
    // again every 30 s; a lost answer still clears what was sent, see uiLost)
    const moved = vars.filter(([k, v]) => S.vars.get(k) !== v);
    for (const [k, v] of moved) S.vars.set(k, v);
    return moved.map(([k, v]) => `<element key="${k}">${v}</element>`).join('') + push;
  }
  S.sent.set(id, { x, at: now, vals: now });
  for (const [k, v] of vars) S.vars.set(k, v);
  return x + vars.map(([k, v]) => `<element key="${k}">${v}</element>`).join('') + push;
}

// ── actions ───────────────────────────────────────────────────────────
const lastAt = new Map();
const throttle = (k, ms) => { const now = Date.now(); if (now - (lastAt.get(k) ?? 0) < ms) return false; lastAt.set(k, now); return true; };
function call(domain, service, data = {}, target) {
  const what = `${domain}.${service} ${JSON.stringify({ ...data, ...(target ?? {}) })}`;
  if (isDry()) { log(`dryrun ${what}`); return settle(Promise.resolve()); }
  return settle(ha.call(domain, service, data, target).catch((e) => log(`${what} failed: ${e.message}`)));
}
// Dec 22 (from upstream 6ad5fea): while a Home Assistant call is under way, and for ACT_SETTLE_MS after the last one
// ends, every guidata answer asks the remote back at once (a new poke, see uiGuidata), so a light, a scene or a TV
// shows its new state within a poll of Home Assistant reporting it. A call still running after ACT_MAX_MS no longer
// counts (a stuck call must not keep the remote awake).
// Per remote: only the remote whose button it was polls fast.
const ACT_SETTLE_MS = 1000, ACT_MAX_MS = 15_000;
const ACTS = new Map(); // remote -> { busy: Map(id -> started), endAt }
let actSeq = 0;
function settle(p) {
  const w = who(), a = ACTS.get(w) ?? { busy: new Map(), endAt: 0 }, id = ++actSeq;
  ACTS.set(w, a); a.busy.set(id, Date.now());
  const end = () => { a.busy.delete(id); a.endAt = Date.now(); };
  p.then(end, end);
  return p;
}
export function uiActing(w = who(), t = Date.now()) {
  const a = ACTS.get(w);
  if (!a) return false;
  for (const [id, at] of a.busy) if (t - at >= ACT_MAX_MS) a.busy.delete(id);
  return a.busy.size > 0 || t - a.endAt < ACT_SETTLE_MS;
}
const ent = (entity_id) => ({ entity_id });
const wait = (ms) => new Promise((r) => setTimeout(r, isDry() ? 0 : ms));
// A Wi-Fi TV (slowWake) can miss a wake-up: on 12/23 the Kitchen Frame ignored one, and a second press 39 s later
// woke it in 8 s. After the first turn_on, send it again every 12 s (longer than Home Assistant takes to report a
// waking Samsung on) until it is reported on, 3 tries in all; true once it is on.
// a press while a Wi-Fi TV is still being woken (and retried) does nothing
const stillWaking = (tv) => !!tv.slowWake && Date.now() - (waking.get(tv.media)?.at ?? 0) < 40_000;
// Dec 30: tv.wakeBy: what wakes the TV over HDMI-CEC (the Living Room's Google TV), in place of the TV's own
// turn_on (the Samsung's would at times turn it back off as CEC woke it). Not on 25 s later: the TV's own, once.
// the group on with the TV woken through tv.wakeBy: the rest first (the Denon), then the Google TV, which wakes the TV
function groupOn(tv) {
  const rest = [tv.media, ...(tv.power ?? [])].filter((e) => e !== tv.media && !tv.wakeBy.includes(e) && !isOn(e));
  if (rest.length) call('media_player', 'turn_on', {}, ent(rest));
  return wakeTv(tv);
}
async function wakeTv(tv) {
  if (!tv.wakeBy?.length) return call('media_player', 'turn_on', {}, ent(tv.media));
  // already awake (no turn_on to send): HOME on it asks the TV over CEC to switch to it, which wakes it too
  if (tv.wakeBy.every(isOn) && tv.keys?.remote) await call('remote', 'send_command', { command: 'HOME' }, ent(tv.keys.remote));
  else await call('media_player', 'turn_on', {}, ent(tv.wakeBy));
  (async () => {
    for (let t = 0; t < 50 && st(tv.media) !== 'on' && !isDry(); t++) await wait(500);
    if (st(tv.media) === 'on' || isDry()) { waking.delete(tv.media); return; } // on (or a dry run): no longer "turning on"
    log(`${tv.name} not on 25 s after waking it by ${tv.wakeBy.join(', ')}: its own turn_on`);
    await call('media_player', 'turn_on', {}, ent(tv.media));
  })().catch((e) => log(`wake of ${tv.name} failed: ${e.message}`));
}
async function wakeRetry(tv, label) {
  for (let n = 1; ; n++) {
    for (let t = 0; t < 24 && st(tv.media) !== 'on' && !isDry(); t++) await wait(500);
    if (st(tv.media) === 'on' || isDry()) return true;
    if (n === 3) { log(`${tv.name} still not on after 3 wake-ups`); return false; }
    log(`${tv.name} not on ${n * 12} s after waking it, sending turn_on again`);
    if (label) waking.set(tv.media, { at: waking.get(tv.media)?.at ?? Date.now(), label: `${label} (try ${n + 1})` });
    await call('media_player', 'turn_on', {}, ent(tv.media));
  }
}

// ── sliders ───────────────────────────────────────────────────────────
// The value's place in the remote's message is not documented: take the first number after the id (path, query or
// datagram), and log the raw message the first times so its real shape is on record.
let sliderLogs = 0;
const pendingLevel = new Map();
function sliderRaw(raw, via) {
  const m = /(zz(sl|sh|st|sn)\.([a-z0-9]+)\.(\d+))/.exec(raw);
  if (!m) return;
  const after = raw.slice(m.index + m[1].length);
  const vm = /-?\d+(?:\.\d+)?/.exec(after);
  const release = /^\.r\b/.test(after);
  if (release || sliderLogs++ < 40) log(`slider ${via} raw ${JSON.stringify(raw.slice(0, 200))} -> ${m[1]}${release ? ' (release)' : ''} value ${vm ? vm[0] : 'none'}`);
  if (!vm) return;
  const r = roomById[m[3]], shade = m[2] === 'sh';
  let knob = Math.max(0, Math.min(100, Math.round(Number(vm[0]))));
  if (knob <= 1) knob = 0; else if (knob >= 99) knob = 100; // a drag to the end often stops just short of it
  if (m[2] === 'sn') { // a panel row: a number over its range, or a light's brightness
    const row = panelRow(r, Number(m[4])), id = row?.number ?? row?.light;
    if (!id) return;
    setLevels.set(id, { v: knob, until: Date.now() + 4000 });
    clearTimeout(pendingLevel.get(id));
    pendingLevel.set(id, setTimeout(() => {
      pendingLevel.delete(id);
      if (row.number) {
        const [lo, hi] = numRange(id), step = Number(at(id, 'step') ?? 1) || 1;
        call('number', 'set_value', { value: Math.max(lo, Math.min(hi, Math.round((lo + (knob / 100) * (hi - lo)) / step) * step)) }, ent(id));
      } else setLevel(id, knob);
    }, isDry() ? 0 : 250));
    R().vars?.set(`k.sn.${r.key}.${m[4]}`, knob);
    return;
  }
  const e = shade ? r?.blinds?.[Number(m[4])] : r?.lights?.[Number(m[4])];
  if (!e) return;
  if (m[2] === 'st') {
    // white tone: 0 = warmest, 100 = coolest of what the light can do
    const [lo, hi] = kRange(e.id), kelvin = Math.round(lo + (knob / 100) * (hi - lo));
    setLevels.set(`${e.id}#ct`, { v: knob, until: Date.now() + 4000 });
    clearTimeout(pendingLevel.get(`${e.id}#ct`));
    pendingLevel.set(`${e.id}#ct`, setTimeout(() => { pendingLevel.delete(`${e.id}#ct`); call('light', 'turn_on', { color_temp_kelvin: kelvin }, ent(e.id)); }, isDry() ? 0 : 250));
    R().vars?.set(`k.st.${r.key}.${m[4]}`, knob);
    return;
  }
  const v = shade ? 100 - knob : knob; // shade sliders: left open, right closed
  // a light's level stands 4 s; a shade's until it gets there (at most 30 s: shades are slow)
  setLevels.set(e.id, { v, until: Date.now() + (shade ? 30_000 : 4000) });
  // a drag may send several values: the last one within 250 ms wins
  clearTimeout(pendingLevel.get(e.id));
  pendingLevel.set(e.id, setTimeout(() => {
    pendingLevel.delete(e.id);
    if (shade) call('cover', 'set_cover_position', { position: v }, ent(e.id));
    else setLevel(e.id, v);
  }, isDry() ? 0 : 250));
  const S = R(); S.vars?.set(`k.${m[2]}.${r.key}.${m[4]}`, knob); // the remote already shows it there
}

/** Run one TriggerAction id. Returns at once; HA calls run in the background. */
export function uiAction(id) {
  const S = R();
  const p = id.replace(/^zz/, '').split('.');
  const r = roomById[p[1]];
  if (!['on', 'poke', 'leave'].includes(p[0])) S.lastKey = Date.now(); // a key or a touch (screen reports are not)
  try {
    switch (p[0]) {
      case 'on': {
        if (SCREENS[p[1]]) { setCur(S, p[1]); S.sent.delete(p[1]); const room = SCREENS[p[1]].room; if (room) S.lastRoom = room; }
        else if (p[1] === 'sys') S.cur = 'sys';
        if (p[1] !== 'zdock') S.onAt = Date.now(); // opening a screen is use (the live camera's idle clock), not a key
        if (p[1] !== 'zpower' && SCREENS[p[1]]) S.beforePower = p[1];
        feedFor(who())?.screen(screenTitle(S.cur));
        return;
      }
      case 'pback': S.push = GO(S.beforePower && S.beforePower !== 'zpower' ? S.beforePower : 'zhome', -1); return;
      case 'pm': { const m = (POWER_MENU ?? [])[Number(p[1])]; if (m) { const d = m.id.split('.')[0]; call(d, d === 'button' || d === 'input_button' ? 'press' : 'turn_on', {}, ent(m.id)); S.push = GO(S.beforePower ?? 'zhome', -1); } return; }
      case 'undock': if (S.cur === 'zdock') { S.push = GO(S.dockFrom && S.dockFrom !== 'zdock' ? S.dockFrom : 'zhome', -1); S.dockWokeAt = Date.now(); } return;
      case 'poke': return;
      case 'tz': { // Tesla (room-config TESLA)
        const t = T(), k = p[1];
        if (ARMED.has(k) && !armedFor(k)) { S.tArm = { k, at: Date.now() }; return; } // the first press arms it
        S.tArm = null;
        const cov = (id) => call('cover', st(id) === 'open' ? 'close_cover' : 'open_cover', {}, ent(id));
        const num = (id, d) => { const v = tNum(id); if (v == null) return; const lo = Number(at(id, 'min') ?? 0), hi = Number(at(id, 'max') ?? 100); call('number', 'set_value', { value: Math.max(lo, Math.min(hi, v + d)) }, ent(id)); };
        if (k === 'lock') call('lock', 'lock', {}, ent(t.lock));
        else if (k === 'unlock') call('lock', 'unlock', {}, ent(t.lock));
        else if (k === 'climate') call('climate', st(t.climate) === 'off' ? 'turn_on' : 'turn_off', {}, ent(t.climate));
        else if (k === 'sentry' || k === 'defrost' || k === 'charge') call('switch', 'toggle', {}, ent(t[k]));
        else if (k === 'frunk') call('cover', 'open_cover', {}, ent(t.frunk)); // the frunk does not close by itself
        else if (k === 'tonneau' || k === 'port' || k === 'vents') cov(t[k]);
        else if (k === 'flash' || k === 'honk') { if (throttle(`t.${k}`, 3000)) call('button', 'press', {}, ent(t[k])); }
        else if (k === 'limit') num(t.limit, p[2] === 'up' ? 5 : -5);
        else if (k === 'amps') num(t.current, p[2] === 'up' ? 2 : -2);
        else if (k === 'temp') { const v = Number(at(t.climate, 'temperature')); if (Number.isFinite(v)) call('climate', 'set_temperature', { temperature: Math.round(v) + (p[2] === 'up' ? 1 : -1) }, ent(t.climate)); }
        else if (k === 'preset') { const opts = at(t.climate, 'preset_modes') ?? ['off', 'keep', 'dog', 'camp'], cur = String(at(t.climate, 'preset_mode') ?? 'off'); call('climate', 'set_preset_mode', { preset_mode: opts[(opts.indexOf(cur) + 1) % opts.length] }, ent(t.climate)); }
        else if (k === 'sel' && t[p[2]]) call('select', 'select_next', { cycle: true }, ent(t[p[2]]));
        return;
      }
      case 'set': { // Settings (this remote's own)
        const ip = who();
        if (p[1] === 'dock' && buildFeatures(buildOf(ip)).dock) { if (dockHeld(ip)) dockUnhold(ip); else dockHold(ip, 'settings: off'); log(`settings ${ip}: dock ${dockHeld(ip) ? 'off' : 'screen'}`); }
        else if (p[1] === 'theme') { const m = prefOf(ip).theme ?? (['light', 'auto'].includes(process.env.NEEO_THEME) ? process.env.NEEO_THEME : 'dark'); prefSet(ip, 'theme', THEME_NEXT[m] ?? 'dark'); log(`settings ${ip}: theme ${prefOf(ip).theme} (on reload)`); }
        else if (p[1] === 'weather') { const on = process.env.NEEO_HOME_WEATHER !== 'off' && prefOf(ip).weather !== false; prefSet(ip, 'weather', !on); log(`settings ${ip}: weather ${!on ? 'on' : 'off'}`); }
        else if (p[1] === 'problems') { dockUnhold(ip); log(`settings ${ip}: the docked screen's hold cleared`); }
        return;
      }
      case 'sen': { if (p[1] === 'next' || p[1] === 'prev') { S.spage ??= {}; S.spage[p[2]] = Math.max(0, (S.spage[p[2]] ?? 0) + (p[1] === 'next' ? 1 : -1)); } return; } // Sensors pages
      case 'mu': { // Music (music.js)
        const sp = MUSIC_SPEAKER();
        if (p[1] === 'tp' && ['media_previous_track', 'media_play_pause', 'media_next_track'].includes(p[2])) call('media_player', p[2], {}, ent(sp));
        else if (p[1] === 'vol') call('media_player', p[2] === 'up' ? 'volume_up' : 'volume_down', {}, ent(sp));
        else if (p[1] === 'mute') call('media_player', 'volume_mute', { is_volume_muted: !at(sp, 'is_volume_muted') }, ent(sp));
        else if (p[1] === 'shuffle') call('media_player', 'shuffle_set', { shuffle: !musicQueue(sp, String(at(sp, 'media_title') ?? ''))?.shuffle }, ent(sp));
        else if (p[1] === 'repeat') { const r0 = musicQueue(sp, String(at(sp, 'media_title') ?? ''))?.repeat ?? 'off'; call('media_player', 'repeat_set', { repeat: r0 === 'off' ? 'all' : r0 === 'all' ? 'one' : 'off' }, ent(sp)); }
        else if (p[1] === 'next' || p[1] === 'prev') { S.mpage ??= {}; S.mpage[p[2]] = Math.max(0, (S.mpage[p[2]] ?? 0) + (p[1] === 'next' ? 1 : -1)); }
        else if (p[1] === 'play') {
          const it = musicList(p[2]).items[Number(p[3])];
          if (it) {
            if (isDry()) log(`dryrun music_assistant.play_media ${it.uri} on ${sp}`);
            else settle(musicPlay(it, sp).catch((e) => log(`music play ${it.uri} failed: ${e.message}`)));
            S.push = GO('zmusic', -1);
          }
        }
        return;
      }
      case 'last': if (S.lastRoom && S.cur !== `z${S.lastRoom}`) S.push = GO(`z${S.lastRoom}`, 1); return;
      case 's': { const a = r?.activities?.[Number(p[2])]; if (a) call(a.id.split('.')[0], 'turn_on', {}, ent(a.id)); break; }
      case 'sc': { const s = r?.scenes?.[Number(p[2])]; if (s) call('scene', 'turn_on', {}, ent(s.id)); break; }
      case 'g': {
        const t = r?.toggles?.[Number(p[2])];
        if (t?.press) { if (throttle(`g.${t.press}`, 3000)) call('button', 'press', {}, ent(t.press)); break; } // a door opener: one press per 3 s
        if (t) call('homeassistant', 'toggle', {}, ent(t.id));
        break;
      }
      case 'lt': {
        if (!r) break;
        if (p[2] === 'alloff') { const on = (r.allOff ?? []).filter(isOn); if (on.length) call('homeassistant', 'turn_off', {}, ent(on)); break; } // lights and switches alike
        const l = r.lights?.[Number(p[2])];
        if (l && p[3] === 'toggle') { call(isFan(l.id) ? 'fan' : 'light', isOn(l.id) ? 'turn_off' : 'turn_on', {}, ent(l.id)); break; }
        const lv = Number(p[3]);
        if (!l || ![0, 25, 50, 100].includes(lv)) break;
        setLevel(l.id, lv);
        break;
      }
      case 'b': {
        if (!r) break;
        const ids = p[2] === 'all' ? r.blinds.map((b) => b.id) : [r.blinds[Number(p[2])]?.id].filter(Boolean);
        if (!ids.length) break;
        const svc = { open: 'open_cover', close: 'close_cover', stop: 'stop_cover' }[p[3]];
        if (svc) call('cover', svc, {}, ent(ids));
        else if (p[3] === 'half') call('cover', 'set_cover_position', { position: 50 }, ent(ids));
        break;
      }
      case 'c': climate(p.slice(1)); break;
      case 'cv': { // CH + / - in a room with chVolume: that zone's volume
        const cv = r?.chVolume, m = cv?.media;
        if (!m || !throttle(`cv.${m}`, 120)) return;
        const v = Number(at(m, 'volume_level'));
        if (cv.step && isFinite(v)) call('media_player', 'volume_set', { volume_level: Math.max(0, Math.min(1, Math.round((v + (p[2] === 'up' ? 1 : -1) * cv.step) * 100) / 100)) }, ent(m));
        else call('media_player', p[2] === 'up' ? 'volume_up' : 'volume_down', {}, ent(m));
        return;
      }
      case 't': tvAction(p[1], p.slice(2)); break;
      case 'm': {
        const tv = tvOf(p[1]), n = Number(p[2]);
        if (!tv?.matrix || !MATRIX.sources[n]) break;
        const sel = tv.inputsOn ?? tv.media, self = tv.matrix.self?.[n];
        checkSource(sel, self ?? tv.matrix.input);
        // Dec 30: a source picked while the TV is off (wakeBy): everything on first (the Google TV wakes the TV), then the
        // receiver's input once it is on. A plain select_source only woke the Denon.
        if (tv.wakeBy?.length && st(tv.media) !== 'on' && !wakingNow(tv)) {
          if (!throttle(`power.${p[1]}`, 3000)) break;
          waking.set(tv.media, { at: Date.now(), label: 'Turning on...' });
          groupOn(tv);
          if (!self) call(MATRIX.service[0], MATRIX.service[1], { input_id: n, output_id: tv.matrix.output });
          const want = self ?? tv.matrix.input;
          (async () => {
            for (let t = 0; t < 30 && st(sel) !== 'on' && !isDry(); t++) await wait(500);
            if (!isDry()) await wait(2000);
            if (at(sel, 'source') !== want) await call('media_player', 'select_source', { source: want }, ent(sel));
          })().catch((e) => log(`source after waking ${tv.name} failed: ${e.message}`));
          break;
        }
        if (self) { call('media_player', 'select_source', { source: self }, ent(sel)); break; } // never route it: it would loop
        call(MATRIX.service[0], MATRIX.service[1], { input_id: n, output_id: tv.matrix.output });
        // the TV (or its receiver) may be on another input: switch it to the one the matrix feeds
        if ((st(tv.media) === 'on' || tv.inputsOn) && at(sel, 'source') !== tv.matrix.input) call('media_player', 'select_source', { source: tv.matrix.input }, ent(sel));
        break;
      }
      case 'k': if (p.length > 3) keyAction(p[1], p[3], p[2]); else keyAction(p[1], p[2]); return; // keys change nothing on screen (zzk.<ref>.<sub>.<key>: a device screen's)
      case 'cam': { const i = Number(p[1]); if (CAMS[i] && throttle(`cam${i}`, 1000)) camBump.set(i, Date.now()); break; }
      case 'sl': case 'sh': case 'st': case 'sn': sliderRaw(ctx.getStore()?.raw && /zzs[lhtn]/.test(ctx.getStore().raw) ? ctx.getStore().raw : id, 'http'); return;
      case 'spk': speakersAction(r, p); break; // a speakers panel (the zone amp)
      case 'pt': {
        const row = panelRow(r, Number(p[2])), id = row?.switch ?? row?.light ?? row?.fan;
        if (!id || !throttle(`pt.${id}`, 400)) break;
        if (isOn(id)) call('homeassistant', 'turn_off', {}, ent(id));
        else if (row.light && !isFan(id)) call('light', 'turn_on', { ...(row.onData ?? {}) }, ent(id)); // onData: e.g. which colour 'on' means
        else call('homeassistant', 'turn_on', {}, ent(id));
        break;
      }
      case 'pc': { // a cycle row: the previous / next effect or option (wraps)
        const row = panelRow(r, Number(p[2])), id = row?.cycle, all = id ? cycleList(id) : [];
        if (!all.length || !throttle(`pc.${id}`, 250)) break;
        const i = all.indexOf(cycleCur(id)), next = all[((i < 0 ? 0 : i) + (p[3] === 'prev' ? -1 : 1) + all.length) % all.length];
        if (id.startsWith('light.')) call('light', 'turn_on', { effect: next }, ent(id));
        else call('select', 'select_option', { option: next }, ent(id));
        break;
      }
      case 'pl': { // a links row's switch
        const ln = panelRow(r, Number(p[2]))?.links?.[Number(p[3])];
        if (ln?.toggle && throttle(`pl.${ln.toggle}`, 400)) call('homeassistant', isOn(ln.toggle) ? 'turn_off' : 'turn_on', {}, ent(ln.toggle));
        break;
      }
      case 'po': { // an option list's button
        const ln = panelRow(r, Number(p[2]))?.links?.[Number(p[3])], o = ln?.options && (at(ln.options, 'options') ?? [])[Number(p[4])];
        if (o && throttle(`po.${ln.options}`, 400)) call('select', 'select_option', { option: o }, ent(ln.options));
        break;
      }
      case 'pp': { // a preset row's mode button: turns the fan on in that mode
        const row = panelRow(r, Number(p[2])), preset = row?.fan && presetsOf(row.fan)[Number(p[3])];
        if (preset && throttle(`pp.${row.fan}`, 400)) call('fan', 'set_preset_mode', { preset_mode: preset }, ent(row.fan));
        break;
      }
      case 'lc': { const l = r?.lights?.[Number(p[2])], sw = SWATCHES[Number(p[3])]; if (l && sw) call('light', 'turn_on', { hs_color: [sw[1], sw[2]] }, ent(l.id)); break; }
      case 'lw': { const l = r?.lights?.[Number(p[2])], wv = WHITES[Number(p[3])]; if (l && wv) call('light', 'turn_on', { color_temp_kelvin: wv[1] }, ent(l.id)); break; }
      default: log(`unknown action ${id}`); return;
    }
  } catch (e) { log(`action ${id} failed: ${e.message}`); }
  S.sent.delete(S.cur); // the next poll sends the current screen again
}
// Mute state as last set from here, for 10 s: the receiver reports a change a second or more late, so a quick
// MUTE, VOL-, MUTE read from Home Assistant would toggle the wrong way.
const muteMem = new Map();
const mutedNow = (e) => { const m = muteMem.get(e); return m && Date.now() - m.at < 10_000 ? m.v : at(e, 'is_volume_muted') === true; };
const setMuted = (e, v) => muteMem.set(e, { v, at: Date.now() });
function keyAction(ref, key, sub = null) {
  const tv = tvOf(ref);
  if (!tv || !/^[a-z]+$/.test(key ?? '')) return;
  if (tv.volume && ['volup', 'voldown', 'mute'].includes(key)) {
    if (!throttle(`v.${ref}`, 150)) return;
    const m = tv.volume.media;
    if (key === 'mute' && tv.muteKey === 'all' && tv.muteAll?.length) { tvAction(ref, ['muteall']); return; } // MUTE: every zone
    if (key === 'mute') { const v = !mutedNow(m); setMuted(m, v); call('media_player', 'volume_mute', { is_volume_muted: v }, ent(m)); return; }
    setMuted(m, false); // a receiver unmutes when its volume changes
    if (tv.volume.step) {
      const v = Number(at(m, 'volume_level'));
      if (isFinite(v)) call('media_player', 'volume_set', { volume_level: Math.max(0, Math.min(1, v + (key === 'volup' ? 1 : -1) * tv.volume.step)) }, ent(m));
      else call('media_player', key === 'volup' ? 'volume_up' : 'volume_down', {}, ent(m));
    } else call('media_player', key === 'volup' ? 'volume_up' : 'volume_down', {}, ent(m));
    return;
  }
  if (tv.keysMatrix && tv.keys?.remote && ['volup', 'voldown', 'mute'].includes(key)) { // volume stays on the TV
    const cmd = KEYMAP[tv.keys.style]?.[key];
    if (cmd && throttle(`k.${ref}`, 120)) call('remote', 'send_command', { command: cmd }, ent(tv.keys.remote));
    return;
  }
  const k = sub ? (tv.subs ?? []).find((s) => s.key === sub)?.keys : keysNow(tv);
  if (k?.style === 'denon') { // the Denon's menu keys: HTTP commands
    const cmd = KEYMAP.denon[key];
    if (cmd && throttle(`k.${ref}`, 150)) call('denon_marantz_avr', 'get_command', { command: `/goform/formiPhoneAppDirect.xml?${cmd.replace(/ /g, '%20')}` }, ent(k.media));
    return;
  }
  if (k?.press) { // e.g. Magic Mirror: UP / OK restart it
    const id = k.press[key];
    if (!id || !throttle(`press.${id}`, 2000)) return; // one press of each button per 2 s
    const d = id.split('.')[0];
    call(d, d === 'button' ? 'press' : 'turn_on', {}, ent(id));
    return;
  }
  const cmd = k && KEYMAP[k.style]?.[key];
  if (!cmd || !throttle(`k.${ref}`, 120)) return;
  call('remote', 'send_command', { command: cmd }, ent(k.remote));
}
// a source the device does not list (e.g. a receiver input renamed on the receiver): logged, so a dead button shows why
const checkSource = (id, source) => {
  const list = at(id, 'source_list');
  if (Array.isArray(list) && !list.includes(source)) log(`${id} has no source "${source}" (it lists ${list.join(', ')}): renamed on the device? fix room-config.js`);
};
function tvAction(ref, p) {
  const tv = tvOf(ref);
  if (!tv) return;
  if (p[0] === 'mode') { // mode.<list>.<option>
    const m = tv.modes?.[Number(p[1])], o = m && modeOptions(m)[Number(p[2])];
    if (!o || !throttle(`mode.${m.id ?? m.sound}`, 500)) return;
    if (m.sound) call('media_player', 'select_sound_mode', { sound_mode: o }, ent(m.sound));
    else call('select', 'select_option', { option: o }, ent(m.id));
    return;
  }
  if (p[0] === 'mcat') { // a mode screen's category (the Denon's Movie / Music / Game / Pure)
    const m = tv.modes?.[Number(p[1])], o = catOptions(m)[Number(p[2])];
    if (o && throttle(`mcat.${m.category}`, 500)) call('select', 'select_option', { option: o }, ent(m.category));
    return;
  }
  if (p[0] === 'mnum') { // a mode screen's number preset
    const nm = tv.modes?.[Number(p[1])]?.numbers?.[Number(p[2])], pv = nm?.presets?.[Number(p[3])];
    if (nm && pv != null && throttle(`mnum.${nm.id}`, 400)) call('number', 'set_value', { value: presetValue(nm.id, pv) }, ent(nm.id));
    return;
  }
  if (['zvol', 'zmute', 'zsrc', 'zsm'].includes(p[0])) { // a zone's screen (m.toggle.zone)
    const z = tv.modes?.[Number(p[1])]?.toggle;
    if (!z?.zone) return;
    if (p[0] === 'zvol' && throttle(`zvol.${z.id}`, 150)) { const v = Number(at(z.id, 'volume_level')); if (isFinite(v)) call('media_player', 'volume_set', { volume_level: Math.max(0, Math.min(1, Math.round((v + (p[2] === 'up' ? 1 : -1) * (z.zone.step ?? 0.02)) * 100) / 100)) }, ent(z.id)); }
    else if (p[0] === 'zmute' && throttle(`zmute.${z.id}`, 500)) call('media_player', 'volume_mute', { is_volume_muted: !at(z.id, 'is_volume_muted') }, ent(z.id));
    else if (p[0] === 'zsrc') { const o = zoneSources(z)[Number(p[2])]; if (o && throttle(`zsrc.${z.id}`, 600)) { checkSource(z.id, o); call('media_player', 'select_source', { source: o }, ent(z.id)); } }
    else if (p[0] === 'zsm') { const o = zoneSounds(z)[Number(p[2])]; if (o && throttle(`zsm.${z.id}`, 500)) call('media_player', 'select_sound_mode', { sound_mode: o }, ent(z.id)); }
    return;
  }
  if (p[0] === 'spw') { // a device screen's On / Off: that device alone (the Samsung's On wakes it the CEC way, wakeTv)
    const sb = tv.subs?.[Number(p[1])];
    if (!sb || !throttle(`spw.${sb.media}`, 2000)) return;
    if (p[2] === 'on') { if (sb.media === tv.media) wakeTv(tv); else call('media_player', 'turn_on', {}, ent(sb.media)); }
    else call('media_player', 'turn_off', {}, ent(sb.media));
    return;
  }
  if (p[0] === 'ssrc') { // a device screen's input: woken first when off (the Samsung the CEC way)
    const sb = tv.subs?.[Number(p[1])], o = sb && subSources(sb)[Number(p[2])];
    if (!o || !throttle(`ssrc.${sb.media}`, 800)) return;
    const pick = () => call('media_player', 'select_source', { source: o }, ent(sb.media));
    if (st(sb.media) === 'on') { pick(); return; }
    (async () => {
      if (sb.media === tv.media) await wakeTv(tv); else await call('media_player', 'turn_on', {}, ent(sb.media));
      for (let t = 0; t < 40 && st(sb.media) !== 'on' && !isDry(); t++) await wait(500);
      if (!isDry()) await wait(1500);
      await pick();
    })().catch((e) => log(`input for ${sb.name} failed: ${e.message}`));
    return;
  }
  if (p[0] === 'scmd') { // a device screen's command button (the Denon: Setup menu, Option, Info)
    const sb = tv.subs?.[Number(p[1])], cm = sb?.commands?.[Number(p[2])];
    if (cm && sb.keys?.style === 'denon' && throttle(`scmd.${sb.media}`, 400)) call('denon_marantz_avr', 'get_command', { command: `/goform/formiPhoneAppDirect.xml?${cm.cmd.replace(/ /g, '%20')}` }, ent(sb.keys.media));
    return;
  }
  if (p[0] === 'mtog') { // a mode screen's toggle (e.g. zone 2)
    const m = tv.modes?.[Number(p[1])];
    if (m?.toggle && throttle(`mtog.${m.toggle.id}`, 1000)) call('media_player', isOn(m.toggle.id) ? 'turn_off' : 'turn_on', {}, ent(m.toggle.id));
    return;
  }
  if (p[0] === 'tvin' && tv.tvInput) { // the 'av' layout's TV input (HDMI 1): wakes the TV first
    const pick = () => call('media_player', 'select_source', { source: tv.tvInput[0] }, ent(tv.media));
    if (st(tv.media) === 'on') { pick(); return; }
    if (!throttle(`wake.${ref}`, 8000) || stillWaking(tv)) return;
    waking.set(tv.media, { at: Date.now(), label: `Turning on, then ${tv.tvInput[1]}...` });
    (async () => {
      await wakeTv(tv);
      if (tv.slowWake) await wakeRetry(tv, `Turning on, then ${tv.tvInput[1]}...`);
      else for (let t = 0; t < 50 && st(tv.media) !== 'on' && !isDry(); t++) await wait(500);
      if (!isDry()) await wait(1000);
      await pick();
    })().catch((e) => log(`TV input for ${tv.name} failed: ${e.message}`)).finally(() => waking.delete(tv.media));
    return;
  }
  if (p[0] === 'power' || p[0] === 'on') { // on: the 'av' layout's On, only ever turns the group on
    if (p[0] === 'on' && st(tv.media) === 'on') return;
    if (!throttle(`power.${ref}`, 3000)) return;
    const ids = [tv.media, ...(tv.power ?? [])];
    // Dec 30: with wakeBy, POWER goes by the TV itself: only the Denon awake (an input picked while all was off) is
    // still "off", so POWER turns the rest on rather than everything off
    const isOnNow = tv.wakeBy?.length ? st(tv.media) === 'on' || wakingNow(tv) : tvGroupOn(tv);
    if (p[0] === 'power' && isOnNow) { waking.delete(tv.media); call('media_player', 'turn_off', {}, ent(offIds(tv))); return; }
    if (tv.wakeBy?.length) groupOn(tv); else call('media_player', 'turn_on', {}, ent(ids));
    waking.set(tv.media, { at: Date.now(), label: 'Turning on...' });
    if (tv.powerOnSteps?.length || tv.slowWake) (async () => {
      if (tv.slowWake && !(await wakeRetry(tv, 'Turning on...'))) return;
      for (const s of tv.powerOnSteps ?? []) {
        if (s.wait) await wait(s.wait);
        else if (s.source) await call('media_player', 'select_source', { source: s.source }, ent(tv.media));
        else if (s.route && tv.matrix) await call(MATRIX.service[0], MATRIX.service[1], { input_id: s.route, output_id: tv.matrix.output });
      }
    })().catch((e) => log(`power-on steps for ${tv.name} failed: ${e.message}`));
  } else if (p[0] === 'art' && tv.art) call('switch', 'toggle', {}, ent(tv.art));
  else if (p[0] === 'vmute' && tv.volume?.media) { // the 'av' layout's Zone 1 button: its mute on / off
    if (!throttle(`vmute.${ref}`, 300)) return;
    const m = tv.volume.media, v = !mutedNow(m);
    setMuted(m, v); call('media_player', 'volume_mute', { is_volume_muted: v }, ent(m));
  }
  else if (p[0] === 'muteall' && tv.muteAll?.length) { // mute every one; when all are muted, unmute them all
    if (!throttle(`muteall.${ref}`, 300)) return;
    const v = !tv.muteAll.every(mutedNow);
    for (const e of tv.muteAll) setMuted(e, v);
    call('media_player', 'volume_mute', { is_volume_muted: v }, ent(tv.muteAll));
  }
  else if (p[0] === 'off') { if (tvGroupOn(tv) && throttle(`power.${ref}`, 3000)) call('media_player', 'turn_off', {}, ent(offIds(tv))); }
  else if (p[0] === 'in') {
    const i = tv.inputs?.[Number(p[1])];
    if (!i) return;
    checkSource(tv.inputsOn ?? tv.media, i[0]);
    const pick = () => call('media_player', 'select_source', { source: i[0] }, ent(tv.inputsOn ?? tv.media));
    if (st(tv.media) === 'on' || tv.inputsOn) { pick(); return; }
    // off or in Art Mode: wake it, then pick the input. Home Assistant reports a Samsung on only at its next poll
    // (seen: 10 s after the TV was up), so the input is sent 4 s after waking whatever it reports, and once more
    // as soon as it reports on (1 s later, in case the TV was still starting).
    if (!throttle(`wake.${ref}`, 8000) || stillWaking(tv)) return; // a second press while it wakes does nothing
    waking.set(tv.media, { at: Date.now(), label: `Turning on, then ${i[1]}...` });
    (async () => {
      const t0 = Date.now();
      await wakeTv(tv);
      if (tv.slowWake) { // a Wi-Fi TV: wake it (again if it missed it), then 2 s once it is reported on
        await wakeRetry(tv, `Turning on, then ${i[1]}...`);
        if (!isDry()) await wait(2000);
        await pick();
        return;
      }
      let early = false;
      while (Date.now() - t0 < 25_000 && !isDry()) {
        if (st(tv.media) === 'on') { await wait(1000); await pick(); break; }
        if (!early && Date.now() - t0 > 4000) { early = true; await pick(); }
        await wait(250);
      }
      if (isDry()) await pick();
    })().catch((e) => log(`input for ${tv.name} failed: ${e.message}`)).finally(() => waking.delete(tv.media));
  }
  else if (p[0] === 'b') { const b = tv.buttons?.[Number(p[1])]; if (b) { const [d, s] = b.service.split('.'); call(d, s, {}, ent(b.id)); } }
}
function climate(p) {
  const cl = CLIMATES[Number(p[0])];
  if (!cl) return;
  const id = cl.id, mode = st(id);
  if (p[1] === 'mode') { if ((at(id, 'hvac_modes') ?? []).includes(p[2])) call('climate', 'set_hvac_mode', { hvac_mode: p[2] }, ent(id)); return; }
  if (mode === 'off' || mode === 'unavailable') return;
  const d = p[1] === 'up' ? cl.step : -cl.step;
  const lim = (v) => Math.max(at(id, 'min_temp') ?? -Infinity, Math.min(at(id, 'max_temp') ?? Infinity, v));
  if (mode === 'heat_cool') {
    const lo = Number(at(id, 'target_temp_low')), hi = Number(at(id, 'target_temp_high'));
    if (isFinite(lo) && isFinite(hi)) call('climate', 'set_temperature', { target_temp_low: lim(lo + d), target_temp_high: lim(hi + d) }, ent(id));
  } else {
    const t = Number(at(id, 'temperature'));
    if (isFinite(t)) call('climate', 'set_temperature', { temperature: lim(t + d) }, ent(id));
  }
}

// every entity the screens read (the local check uses it to take a snapshot)
export const WATCH = [...new Set([
  ...ROOMS.flatMap((r) => [
    ...(r.activities ?? []).map((a) => a.id), ...(r.lights ?? []).flatMap((l) => [].concat(l.id)), ...(r.allOff ?? []), ...(r.scenes ?? []).map((s) => s.id),
    ...(r.blinds ?? []).map((b) => b.id), ...(r.toggles ?? []).flatMap((t) => [t.id ?? t.press, t.state].filter(Boolean)),
    ...(r.panels ?? []).flatMap((pn) => [pn.state, ...(pn.rows ?? []).map((x) => x.switch ?? x.number ?? x.light), ...(pn.speakers ? [...pn.speakers.zones, pn.speakers.volume, pn.speakers.mute] : [])].filter(Boolean)),
    ...(r.tvs ?? []).flatMap((t) => [t.media, ...(t.power ?? []), ...(t.keys === 'matrix' ? Object.values(MATRIX.keys ?? {}).map((k) => k.remote) : [t.keys?.remote]), t.volume?.media, t.inputsOn, t.art, t.matrix?.sensor, ...(t.modes ?? []).flatMap((m) => [m.id, m.sound, m.category, m.toggle?.id, ...modeNums(m).map((x) => x.id)])].filter(Boolean))
  ]),
  ...CLIMATES.flatMap((x) => [x.id, x.humidity].filter(Boolean))
])];
