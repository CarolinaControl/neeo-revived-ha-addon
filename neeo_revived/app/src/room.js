// Kevin's Bedroom: a compact interface for one NEEO remote, served in mode `ours` in place of src/ui.js.
// It exports the same names brain.js takes from ui.js, and draws only with what the stock 0.53.8 firmware has: the
// brain's own fonts (small 16, normal 23, large 32, xlargelight 54) and icon fonts (symbol 58, smallsymbol 30), native
// buttons, text and progress bars. No pictures, no patched firmware.
//
// Each screen is static in gui_xml (keys, a 70 px header, one empty live area `z<name>_live`); what it shows is sent
// in guidata as <screenContent id="z<name>_live">, for the screen the remote is on, when it changed (or every 30 s).
// The remote says where it is with each screen's onLoad TriggerAction('zzon.<name>').
// Firmware rules kept (docs/KNOWLEDGE.md 8e/8g): ASCII text only, no [[variables]] (none sort before tr2 here),
// every ChangeScreen target exists, ids are unique.

import { readFileSync } from 'node:fs';
import { ha } from './ha.js';
import { ROOM, MATRIX, TVS, MAIN_TV, ACTIVITIES, LIGHTS, LIGHT_LEVELS, ALL_OFF, SCENES, BLINDS, CLIMATE, PURIFIER } from './room-config.js';

export const GUI_LAYOUT = 101; // room layout 1 (ui.js counts its own from 1; a different number marks a new layout)
export const DOOR_SCREEN = '9001'; // only used by brain.js's doorbell radio jump, which this room never triggers

const W = 480, H = 700, P = 16, G = 16;
const COL2 = (W - 2 * P - G) / 2; // 216

// ── options and logging ───────────────────────────────────────────────
const optFile = (name) => { try { return new Set(readFileSync(new URL(`../data/brain/${name}`, import.meta.url), 'utf8').split(/\s+/).filter(Boolean)); } catch { return new Set(); } };
export const uiOptions = () => { const o = optFile('ui-options'); for (const w of (process.env.NEEO_UI_OPTIONS ?? '').split(/\s+/).filter(Boolean)) o.add(w); return o; };
let logger = (l) => console.log(`[room] ${l}`);
export const setUiLog = (f) => { logger = f; };
const log = (l) => logger(l);
const isDry = () => process.env.NEEO_DRYRUN === '1' || uiOptions().has('dryrun');

// ── theme (fixed when gui_xml is built; brain.js reads gradTop / gradBottom) ─
const THEME = {
  name: 'room', gradTop: '#1d1d1d', gradBottom: '#000000',
  surface: '#2b2b2e', surface2: '#2b2b2e', lit: '#45454a', line: '#3a3a3e', track: '#3a3a3e',
  ink0: '#ffffff', ink1: '#c9c9cc', ink2: '#8e8e93', amber: '#f5a524', amberInk: '#1a1405', bad: '#ff5f57'
};
export const uiTheme = () => THEME;
const c = THEME;

// ── xml helpers ───────────────────────────────────────────────────────
const A = (hex) => '#FF' + hex.replace('#', '').slice(0, 6).toUpperCase();
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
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
function btn(x, y, w, h, label, click, { on = false, font = 'normal', r = 14, dim = false } = {}) {
  const bg = on ? c.amber : c.surface, fg = on ? c.amberInk : dim ? c.ink2 : c.ink0;
  return `<button x="${x}" y="${y}" height="${h}" width="${w}" alignment="Center" edgeRadius="${r}" onClick="${esc(click)}" backgroundColor="${A(bg)}" activeBackgroundColor="${A(on ? mix(c.amber, '#000000', 0.15) : c.lit)}" font="${font}" text="${esc(asc(label, 24))}" textColor="${A(fg)}" activeTextColor="${A(fg)}"/>`;
}
// glyphs of the stock icon fonts (docs/REMOTE-ASSETS.md 4)
const SYMBOL = { tv: 'e00d', light: 'e071', thermostat: 'e032', open: 'e08a', power: 'e028', scenario: 'e01d', bed: 'e016', refresh: 'e069', script: 'e00c', movie: 'e07a', lamp: 'e073', mute: 'e077', home: 'e088', back: 'e049', up: 'e01a', down: 'e019', source: 'e084' };
/** A native button with a 58 px glyph and a label under it. */
function tile(x, y, w, h, icon, label, click, { on = false } = {}) {
  const bg = on ? c.amber : c.surface, fg = on ? c.amberInk : c.ink0;
  return `<button x="${x}" y="${y}" height="${h}" width="${w}" onClick="${esc(click)}" backgroundColor="${A(bg)}" activeBackgroundColor="${A(on ? mix(c.amber, '#000000', 0.15) : c.lit)}" edgeRadius="18"`
    + ` icoFont="symbol" icoChar="#${SYMBOL[icon]}" icoColor="${A(fg)}" activeIcoColor="${A(fg)}"`
    + ` alignment="Center" font="small" text="${esc(asc(label, 24))}" textColor="${A(fg)}" activeTextColor="${A(fg)}"/>`;
}
const label = (y, s) => text(P, y, W - 2 * P, 22, s.toUpperCase(), { color: c.ink2 });
const bar = (x, y, w, h, pct) => `<progressBar progressBarColor="${A(c.amber)}" backgroundColor="${A(c.track)}" frameColor="${A(c.track)}" x="${x}" y="${y}" height="${h}" width="${w}" value="${Math.max(0, Math.min(100, Math.round(pct)))}"/>`;
/** n buttons in a row across the page. */
const row = (y, h, items, gap = 10) => {
  const w = Math.floor((W - 2 * P - gap * (items.length - 1)) / items.length);
  return items.map((it, i) => btn(P + i * (w + gap), y, w, h, it.label, it.click, it)).join('');
};

// ── state from Home Assistant ─────────────────────────────────────────
const st = (id) => ha.state(id, 'unavailable');
const at = (id, k) => ha.attr(id, k);
const isOn = (id) => st(id) === 'on';
const pctOf = (id) => (isOn(id) ? Math.round(((at(id, 'brightness') ?? 255) / 255) * 100) : 0);
const matrixIn = (tv) => Number(/(\d+)/.exec(st(tv.matrixSensor))?.[1]) || null;
const deg = (v) => (v == null || v === '' || isNaN(Number(v)) ? '--' : String(Math.round(Number(v))));
function tvSummary(tv) {
  const s = st(tv.media);
  if (s === 'unavailable' || s === 'unknown') return isOn(tv.art) ? 'Art mode' : 'Off or asleep';
  if (s === 'off') return isOn(tv.art) ? 'Art mode' : 'Off';
  const src = at(tv.media, 'source');
  const named = tv.inputs.find(([k]) => k === src)?.[1];
  const m = src === tv.matrixInput ? MATRIX.sources[matrixIn(tv)] : null;
  return ['On', named ? `${src} (${named})` : src, m].filter(Boolean).join(' - ');
}
function climateLine() {
  const id = CLIMATE.id, mode = st(id);
  const cur = deg(at(id, 'current_temperature'));
  if (mode === 'off') return `${cur} ${CLIMATE.unit}, heating and cooling off`;
  if (mode === 'heat_cool') return `${cur} ${CLIMATE.unit}, keep ${deg(at(id, 'target_temp_low'))}-${deg(at(id, 'target_temp_high'))}`;
  if (mode === 'unavailable') return 'Thermostat offline';
  return `${cur} ${CLIMATE.unit}, ${mode} to ${deg(at(id, 'temperature'))}`;
}
const shadeText = (id) => {
  const s = st(id), p = at(id, 'current_position');
  if (s === 'unavailable') return 'offline';
  return p != null ? (p >= 99 ? 'open' : p <= 1 ? 'closed' : `${p}% open`) : s;
};

// ── screens ───────────────────────────────────────────────────────────
// keys: { KEY: { p: onPress, r: onRelease, lp: onLongPress, lr: onLongPressRepeat } }
const volKeys = (tvKey) => ({
  VOLUP: { p: TA(`zzk.${tvKey}.KEY_VOLUP`), lr: TA(`zzk.${tvKey}.KEY_VOLUP`) },
  VOLDOWN: { p: TA(`zzk.${tvKey}.KEY_VOLDOWN`), lr: TA(`zzk.${tvKey}.KEY_VOLDOWN`) },
  MUTE: { p: TA(`zzk.${tvKey}.KEY_MUTE`) }
});
const tvKeys = (k) => ({
  ...volKeys(k),
  UP: { p: TA(`zzk.${k}.KEY_UP`), lr: TA(`zzk.${k}.KEY_UP`) },
  DOWN: { p: TA(`zzk.${k}.KEY_DOWN`), lr: TA(`zzk.${k}.KEY_DOWN`) },
  LEFT: { p: TA(`zzk.${k}.KEY_LEFT`), lr: TA(`zzk.${k}.KEY_LEFT`) },
  RIGHT: { p: TA(`zzk.${k}.KEY_RIGHT`), lr: TA(`zzk.${k}.KEY_RIGHT`) },
  OK: { p: TA(`zzk.${k}.KEY_ENTER`) },
  MENU: { p: TA(`zzk.${k}.KEY_HOME`) },
  CHUP: { p: TA(`zzk.${k}.KEY_CHUP`) },
  CHDOWN: { p: TA(`zzk.${k}.KEY_CHDOWN`) }
});

const SCREENS = {
  home: {
    title: ROOM.name,
    keys: { ...volKeys(MAIN_TV), MENU: { p: GO('zlights', 1) } },
    body() {
      const out = [];
      out.push(text(P, 6, W - 2 * P, 24, `${TVS.tv65.name}: ${tvSummary(TVS.tv65)}`));
      out.push(text(P, 30, W - 2 * P, 24, `${TVS.tv43.name}: ${tvSummary(TVS.tv43)}`));
      const lit = LIGHTS.filter((l) => isOn(l.id)).length;
      out.push(text(P, 54, W - 2 * P, 24, `${lit ? `${lit} light${lit > 1 ? 's' : ''} on` : 'Lights off'} - shade ${shadeText(BLINDS[0].id)} - ${climateLine()}`));
      out.push(label(92, 'Activities'));
      ACTIVITIES.forEach((a, i) => out.push(btn(P + (i % 2) * (COL2 + G), 118 + Math.floor(i / 2) * 82, COL2, 72, a.name, TA(`zzs.${i}`), { on: isOn(a.id) })));
      out.push(label(290, 'Room'));
      const tiles = [
        ['tv', TVS.tv65.name, GO('ztv65', 1), st(TVS.tv65.media) === 'on'],
        ['tv', TVS.tv43.name, GO('ztv43', 1), st(TVS.tv43.media) === 'on'],
        ['light', 'Lights', GO('zlights', 1), lit > 0],
        ['open', 'Blinds', GO('zblinds', 1), false],
        ['thermostat', 'Climate', GO('zclimate', 1), false],
        ['refresh', `${PURIFIER.name} ${isOn(PURIFIER.id) ? 'on' : 'off'}`, TA('zzpur'), isOn(PURIFIER.id)]
      ];
      tiles.forEach(([icon, name, click, on], i) => out.push(tile(P + (i % 2) * (COL2 + G), 316 + Math.floor(i / 2) * 108, COL2, 100, icon, name, click, { on })));
      out.push(btn(P, 640, W - 2 * P, 52, 'All lights off', TA('zzlt.alloff'), { font: 'small' }));
      return out.join('');
    }
  },
  tv65: { title: TVS.tv65.name, parent: 'home', keys: tvKeys('tv65'), body: () => tvBody('tv65') },
  tv43: { title: TVS.tv43.name, parent: 'home', keys: tvKeys('tv43'), body: () => tvBody('tv43') },
  lights: {
    title: 'Lights', parent: 'home', keys: volKeys(MAIN_TV),
    body() {
      const out = [label(6, 'Scenes')];
      const items = [...SCENES.map((s, i) => ({ label: s.name, click: TA(`zzsc.${i}`) })), { label: 'All off', click: TA('zzlt.alloff') }];
      const w3 = Math.floor((W - 2 * P - 2 * 10) / 3);
      items.forEach((it, i) => out.push(btn(P + (i % 3) * (w3 + 10), 32 + Math.floor(i / 3) * 64, w3, 56, it.label, it.click, { font: 'small' })));
      let y = 232;
      out.push(label(y, 'Lights')); y += 28;
      LIGHTS.forEach((l, i) => {
        const p = pctOf(l.id), off = st(l.id) === 'unavailable';
        out.push(text(P, y, 300, 30, l.name, { font: 'normal', color: c.ink0 }));
        out.push(text(W - P - 140, y, 140, 30, off ? 'offline' : p ? `${p}%` : 'off', { font: 'normal', color: p ? c.amber : c.ink2, align: 'Right' }));
        out.push(bar(P, y + 34, W - 2 * P, 4, p));
        out.push(row(y + 46, 48, LIGHT_LEVELS.map((lv) => ({ label: lv ? `${lv}%` : 'Off', click: TA(`zzlt.${i}.${lv}`), on: lv ? Math.abs(p - lv) <= 3 : p === 0, font: 'small' }))));
        y += 106;
      });
      return out.join('');
    }
  },
  blinds: {
    title: 'Blinds', parent: 'home',
    keys: { ...volKeys(MAIN_TV), UP: { p: TA('zzb.0.open') }, DOWN: { p: TA('zzb.0.close') }, OK: { p: TA('zzb.0.stop') } },
    body() {
      const out = [];
      let y = 6;
      BLINDS.forEach((b, i) => {
        const p = at(b.id, 'current_position');
        out.push(text(P, y, 300, 30, b.name, { font: 'normal', color: c.ink0 }));
        out.push(text(W - P - 160, y, 160, 30, shadeText(b.id), { font: 'normal', color: c.ink2, align: 'Right' }));
        out.push(bar(P, y + 34, W - 2 * P, 4, p ?? (st(b.id) === 'open' ? 100 : 0)));
        out.push(row(y + 48, 60, [
          { label: 'Open', click: TA(`zzb.${i}.open`) }, { label: '50%', click: TA(`zzb.${i}.half`) },
          { label: 'Close', click: TA(`zzb.${i}.close`) }, { label: 'Stop', click: TA(`zzb.${i}.stop`) }
        ].map((x) => ({ ...x, font: 'small' }))));
        y += 136;
      });
      out.push(label(y + 4, 'Both'));
      out.push(row(y + 30, 60, [{ label: 'Open both', click: TA('zzb.all.open') }, { label: 'Close both', click: TA('zzb.all.close') }]));
      out.push(text(P, y + 110, W - 2 * P, 24, 'Keys: up opens, down closes, OK stops the bedroom shade', { color: c.ink2 }));
      return out.join('');
    }
  },
  climate: {
    title: 'Climate', parent: 'home',
    keys: { ...volKeys(MAIN_TV), UP: { p: TA('zzc.up') }, DOWN: { p: TA('zzc.down') }, CHUP: { p: TA('zzc.up') }, CHDOWN: { p: TA('zzc.down') } },
    body() {
      const id = CLIMATE.id, mode = st(id), hum = st(CLIMATE.humidity);
      const out = [];
      out.push(text(P, 10, W - 2 * P, 70, `${deg(at(id, 'current_temperature'))} ${CLIMATE.unit}`, { font: 'xlargelight', color: c.ink0, align: 'Center' }));
      out.push(text(P, 84, W - 2 * P, 24, `Inside${/^\d/.test(hum) ? `, humidity ${Math.round(Number(hum))}%` : ''}`, { color: c.ink2, align: 'Center' }));
      const target = mode === 'off' ? 'Off' : mode === 'heat_cool' ? `${deg(at(id, 'target_temp_low'))} - ${deg(at(id, 'target_temp_high'))}` : deg(at(id, 'temperature'));
      const action = at(id, 'hvac_action');
      out.push(label(130, 'Set to'));
      out.push(btn(P, 158, 110, 96, '-', TA('zzc.down'), { font: 'large', dim: mode === 'off' }));
      out.push(text(P + 120, 170, W - 2 * P - 240, 50, target, { font: 'large', color: mode === 'off' ? c.ink2 : c.amber, align: 'Center' }));
      out.push(text(P + 120, 220, W - 2 * P - 240, 24, action ? String(action).replace(/_/g, ' ') : '', { color: c.ink2, align: 'Center' }));
      out.push(btn(W - P - 110, 158, 110, 96, '+', TA('zzc.up'), { font: 'large', dim: mode === 'off' }));
      out.push(label(282, 'Mode'));
      const modes = (at(id, 'hvac_modes') ?? ['off', 'heat', 'cool', 'heat_cool']).slice(0, 4);
      const names = { off: 'Off', heat: 'Heat', cool: 'Cool', heat_cool: 'Auto', auto: 'Auto', dry: 'Dry', fan_only: 'Fan' };
      out.push(row(308, 64, modes.map((m) => ({ label: names[m] ?? m, click: TA(`zzc.mode.${m}`), on: m === mode, font: 'small' }))));
      out.push(text(P, 392, W - 2 * P, 24, 'Keys: up and down change the temperature', { color: c.ink2 }));
      return out.join('');
    }
  }
};
function tvBody(key) {
  const tv = TVS[key], s = st(tv.media), on = s === 'on', src = at(tv.media, 'source'), mi = matrixIn(tv);
  const out = [];
  out.push(text(P, 6, W - 2 * P, 26, tvSummary(tv), { font: 'normal', color: on ? c.ink0 : c.ink2 }));
  out.push(row(40, 64, [
    { label: on ? 'Turn off' : 'Turn on', click: TA(`zzt.${key}.power`), on },
    { label: 'Art mode', click: TA(`zzt.${key}.art`), on: isOn(tv.art) }
  ], G));
  out.push(label(120, 'TV input'));
  out.push(row(146, 56, tv.inputs.map(([k, name], i) => ({ label: name, click: TA(`zzt.${key}.in.${i}`), on: on && src === k, font: 'small' }))));
  out.push(label(218, `Matrix source (output ${tv.matrixOutput})`));
  Object.entries(MATRIX.sources).forEach(([n, name], i) =>
    out.push(btn(P + (i % 2) * (COL2 + 10), 244 + Math.floor(i / 2) * 64, COL2 + (i % 2 ? 6 : 0), 56, name, TA(`zzm.${key}.${n}`), { on: Number(n) === mi, font: 'small' })));
  out.push(label(508, 'Remote'));
  out.push(row(534, 56, [
    { label: 'Home', click: TA(`zzk.${key}.KEY_HOME`), font: 'small' },
    { label: 'Back', click: TA(`zzk.${key}.KEY_RETURN`), font: 'small' },
    { label: 'Mute', click: TA(`zzk.${key}.KEY_MUTE`), font: 'small' }
  ]));
  out.push(text(P, 604, W - 2 * P, 24, 'Arrows, OK, VOL, CH and MENU control this TV', { color: c.ink2 }));
  return out.join('');
}
export const screenNames = () => Object.keys(SCREENS);

// ── gui_xml ───────────────────────────────────────────────────────────
const keyXml = (id, k) => `<key id="${id}"${[['onPress', k.p], ['onRelease', k.r], ['onLongPress', k.lp], ['onLongPressRepeat', k.lr]].filter(([, v]) => v != null).map(([n, v]) => ` ${n}="${esc(v)}"`).join('')} />`;
export function uiGuiXml() {
  const out = [];
  for (const [name, d] of Object.entries(SCREENS)) {
    const back = d.parent ? GO(`z${d.parent}`, -1) : null;
    const keys = {
      HOME: { p: GO('zhome', name === 'home' ? 0 : -1) },
      POWER: { r: TA(`zzt.${MAIN_TV}.power`), lp: "ShowPopup('PowerOffConfirm')" },
      ...(back ? { BACK: { p: back } } : {}),
      ...d.keys
    };
    const head = '<header height="70">'
      + `<textView x="100" y="0" height="70" width="280" alignment="Center" font="normal" textColor="${A(c.ink0)}" text="${esc(asc(d.title))}"/>`
      + (back ? `<button x="0" y="0" height="70" width="100" onClick="${esc(back)}" frameColor="#00000000" icoFont="smallsymbol" icoChar="#e034" icoColor="${A(c.ink0)}" activeIcoColor="${A(c.ink2)}" />` : '')
      + '</header>';
    out.push(`<screen type="Custom" id="z${name}" onLoad="${TA(`zzon.${name}`)}">\n${Object.entries(keys).map(([i, v]) => keyXml(i, v)).join('\n')}\n${head}`
      + `<screen id="z${name}_live" type="Custom" x="0" y="0" width="${W}" height="${H}" layer="1"></screen></screen>\n`);
  }
  return out.join('');
}
export const uiPopups = () => '';
export const nativeFonts = () => [];

// ── guidata ───────────────────────────────────────────────────────────
const S = { cur: 'home', sent: new Map(), lastUser: Date.now() };
export const uiCurrent = () => S.cur;
export function uiReset() { S.cur = 'home'; S.sent.clear(); }
export const uiLost = () => S.sent.clear();
export const uiStale = () => {};
export const uiWarm = () => {};
export const uiFetchStart = () => {};
export const uiFetched = () => {};
const RESEND_MS = 30_000;
/** This screen's live area as a screenContent (always). */
export function screenContent(name) {
  const d = SCREENS[name];
  if (!d) return '';
  return `<screenContent id="z${name}_live">${d.body()}</screenContent>`;
}
export function uiGuidata({ peek } = {}) {
  if (peek) return screenContent(peek);
  const name = S.cur;
  if (!SCREENS[name]) return '';
  let x;
  try { x = screenContent(name); } catch (e) { log(`build ${name} failed: ${e.message}`); return ''; }
  const last = S.sent.get(name);
  if (last && last.x === x && Date.now() - last.at < RESEND_MS) return '';
  S.sent.set(name, { x, at: Date.now() });
  return x;
}

// ── actions ───────────────────────────────────────────────────────────
const lastAt = new Map();
const throttle = (k, ms) => { const now = Date.now(); if (now - (lastAt.get(k) ?? 0) < ms) return false; lastAt.set(k, now); return true; };
function call(domain, service, data = {}, target) {
  const what = `${domain}.${service} ${JSON.stringify({ ...data, ...(target ?? {}) })}`;
  if (isDry()) { log(`dryrun ${what}`); return Promise.resolve(); }
  return ha.call(domain, service, data, target).catch((e) => log(`${what} failed: ${e.message}`));
}
const ent = (entity_id) => ({ entity_id });
const forget = () => S.sent.delete(S.cur); // the next poll sends the current screen again

/** Run one TriggerAction id. Returns at once; HA calls run in the background. */
export function uiAction(id) {
  S.lastUser = Date.now();
  const p = id.replace(/^zz/, '').split('.');
  try {
    switch (p[0]) {
      case 'on': if (SCREENS[p[1]]) { S.cur = p[1]; S.sent.delete(p[1]); } else if (p[1] === 'sys') S.cur = 'sys'; return;
      case 'poke': return;
      case 's': { const a = ACTIVITIES[Number(p[1])]; if (a) call('script', 'turn_on', {}, ent(a.id)); break; }
      case 'sc': { const s = SCENES[Number(p[1])]; if (s) call('scene', 'turn_on', {}, ent(s.id)); break; }
      case 'pur': call('fan', 'toggle', {}, ent(PURIFIER.id)); break;
      case 'lt': {
        if (p[1] === 'alloff') { const on = ALL_OFF.filter(isOn); if (on.length) call('light', 'turn_off', {}, ent(on)); break; }
        const l = LIGHTS[Number(p[1])], lv = Number(p[2]);
        if (!l || !LIGHT_LEVELS.includes(lv)) break;
        if (lv === 0) call('light', 'turn_off', {}, ent(l.id)); else call('light', 'turn_on', { brightness_pct: lv }, ent(l.id));
        break;
      }
      case 'b': {
        const ids = p[1] === 'all' ? BLINDS.map((b) => b.id) : [BLINDS[Number(p[1])]?.id].filter(Boolean);
        if (!ids.length) break;
        if (p[2] === 'open') call('cover', 'open_cover', {}, ent(ids));
        else if (p[2] === 'close') call('cover', 'close_cover', {}, ent(ids));
        else if (p[2] === 'stop') call('cover', 'stop_cover', {}, ent(ids));
        else if (p[2] === 'half') call('cover', 'set_cover_position', { position: 50 }, ent(ids));
        break;
      }
      case 'c': climate(p.slice(1)); break;
      case 't': tvAction(p[1], p.slice(2)); break;
      case 'm': {
        const tv = TVS[p[1]], n = Number(p[2]);
        if (!tv || !MATRIX.sources[n]) break;
        call(MATRIX.service[0], MATRIX.service[1], { input_id: n, output_id: tv.matrixOutput });
        // the TV may be on another input: switch it to the one the matrix feeds
        if (st(tv.media) === 'on' && at(tv.media, 'source') !== tv.matrixInput) call('media_player', 'select_source', { source: tv.matrixInput }, ent(tv.media));
        break;
      }
      case 'k': {
        const tv = TVS[p[1]], key = p[2];
        if (!tv || !/^KEY_[A-Z0-9_]+$/.test(key ?? '')) break;
        if (!throttle(`k.${p[1]}`, 120)) return;
        call('remote', 'send_command', { command: key }, ent(tv.remote));
        return; // keys change nothing on screen
      }
      default: log(`unknown action ${id}`); return;
    }
  } catch (e) { log(`action ${id} failed: ${e.message}`); }
  forget();
}
function tvAction(key, p) {
  const tv = TVS[key];
  if (!tv) return;
  if (p[0] === 'power') {
    if (!throttle(`power.${key}`, 3000)) return;
    call('media_player', st(tv.media) === 'on' ? 'turn_off' : 'turn_on', {}, ent(tv.media));
  } else if (p[0] === 'art') call('switch', 'toggle', {}, ent(tv.art));
  else if (p[0] === 'in') { const i = tv.inputs[Number(p[1])]; if (i) call('media_player', 'select_source', { source: i[0] }, ent(tv.media)); }
}
function climate(p) {
  const id = CLIMATE.id, mode = st(id);
  if (p[0] === 'mode') { if ((at(id, 'hvac_modes') ?? []).includes(p[1])) call('climate', 'set_hvac_mode', { hvac_mode: p[1] }, ent(id)); return; }
  if (mode === 'off' || mode === 'unavailable') return;
  const d = p[0] === 'up' ? CLIMATE.step : -CLIMATE.step;
  if (mode === 'heat_cool') {
    const lo = Number(at(id, 'target_temp_low')), hi = Number(at(id, 'target_temp_high'));
    if (isFinite(lo) && isFinite(hi)) call('climate', 'set_temperature', { target_temp_low: lo + d, target_temp_high: hi + d }, ent(id));
  } else {
    const t = Number(at(id, 'temperature'));
    if (isFinite(t)) call('climate', 'set_temperature', { temperature: t + d }, ent(id));
  }
}

// every entity this room reads (the local check uses it to take a snapshot)
export const WATCH = [
  ...Object.values(TVS).flatMap((t) => [t.media, t.art, t.matrixSensor, t.remote]), ...ACTIVITIES.map((a) => a.id),
  ...LIGHTS.map((l) => l.id), ...ALL_OFF, ...BLINDS.map((b) => b.id), CLIMATE.id, CLIMATE.humidity, PURIFIER.id
];
