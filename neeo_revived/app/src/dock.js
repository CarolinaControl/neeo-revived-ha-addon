// The docked screen's firmware settings (kc2, from upstream danieledge/neeo's dock.js and docs/FIRMWARE-V18.md): what a
// remote's gui_xml appConfig says about the dock.
//   dockLcdOff  "0" keeps the LCD on in DOCKED (config key 11, stock meaning: POWER_LCD_OFF_DOCK); "1" = stock (dark)
//   dockMin / dockMax  the brightness on the dock, 0..100: min in a dark room, max in a bright one (the remote's own
//               light sensors, eight steps); dockMax "0" = dark (the night window).
// The remote reads appConfig only with a gui_xml, so the night starting or ending needs a reload (room.js sends one
// while the remote sits docked). Key 11 is saved in the remote's flash: before a remote goes back to stock or kc1,
// serve it dockLcdOff "1" once (fw_remote without kc2 does that), or its stock dock keeps the screen on.
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';

// Dec 26 (upstream 23 Dec): a poll stall that follows a wake from the docked screen holds the docked screen off for that
// remote: data/brain/dock-screen-hold-<address> (the reason inside). Its next gui_xml carries the stock dark dock and
// room.js no longer moves it to the docked screen. Delete the file (or turn the remote's build back on) to have it back.
const holdFile = (ip) => new URL(`../data/brain/dock-screen-hold-${String(ip ?? '').replace(/^::ffff:/, '').replace(/[^0-9.]/g, '')}`, import.meta.url);
const held = new Map(); // ip -> { at, held }
export function dockHeld(ip, now = Date.now()) {
  const h = held.get(ip);
  if (h && now - h.at < 1000) return h.held;
  const v = existsSync(holdFile(ip)); held.set(ip, { at: now, held: v });
  return v;
}
export function dockHold(ip, why) { writeFileSync(holdFile(ip), `${new Date().toISOString()} ${why}\n`); held.set(ip, { at: Date.now(), held: true }); }
/** Why the docked screen is held for `ip` (the hold file's words after its time), or null. */
export function dockHoldWhy(ip) { try { return readFileSync(holdFile(ip), 'utf8').trim().split(/\s+/).slice(1).join(' ') || 'held'; } catch { return null; } }
export function dockUnhold(ip) { rmSync(holdFile(ip), { force: true }); held.delete(ip); }

const HM = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** The add-on's dock options (NEEO_DOCK_BRIGHTNESS "min-max", NEEO_DOCK_NIGHT "HH:MM-HH:MM" or empty). */
export function dockSettings(env = process.env) {
  const b = /^(\d{1,3})\s*-\s*(\d{1,3})$/.exec(env.NEEO_DOCK_BRIGHTNESS ?? '') ?? [null, '15', '60'];
  const lo = Math.min(100, Number(b[1])), hi = Math.min(100, Math.max(lo, Number(b[2])));
  const n = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(env.NEEO_DOCK_NIGHT ?? '23:00-06:30');
  return { min: lo, max: hi, night: n && HM(n[1]) != null && HM(n[2]) != null ? [n[1], n[2]] : null };
}

/** Is `t` (a Date) inside the night [start, end), local time? Spans midnight. */
export function inNight(t, start, end) {
  const now = t.getHours() * 60 + t.getMinutes(), a = HM(start), b = HM(end);
  if (a == null || b == null || a === b) return false;
  return a < b ? now >= a && now < b : now >= a || now < b;
}

/** The appConfig attributes for a remote: with the docked screen (dock true), else the stock dark dock. */
export function dockAttrs(dock, { t = new Date(), cfg = dockSettings() } = {}) {
  if (!dock) return { dockLcdOff: '1', dockMin: '', dockMax: '' };
  if (cfg.night && inNight(t, cfg.night[0], cfg.night[1])) return { dockLcdOff: '0', dockMin: '0', dockMax: '0' };
  return { dockLcdOff: '0', dockMin: String(cfg.min), dockMax: String(cfg.max) };
}
export const dockKey = (a) => `${a.dockLcdOff}/${a.dockMin}/${a.dockMax}`;

/** <appConfig ...> with the attributes set (replaced where present, else added after the element name). */
export function withDockAttrs(appConfigXml, attrs) {
  let x = appConfigXml;
  for (const [k, v] of Object.entries(attrs)) {
    const re = new RegExp(`\\s${k}="[^"]*"`);
    x = re.test(x) ? x.replace(re, ` ${k}="${v}"`) : x.replace(/^<appConfig\b/, `<appConfig ${k}="${v}"`);
  }
  if (!/^<appConfig\b/.test(x)) throw new Error('appConfig: not an <appConfig> element');
  return x;
}
