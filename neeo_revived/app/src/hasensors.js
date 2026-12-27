// The remotes as devices in Home Assistant (NEEO Revived, Dec 23; from upstream danieledge/neeo's hasensors.js, made for
// several remotes): MQTT discovery on the house broker. The add-on's ha_remotes option names the remotes,
// "<address> <name>" separated by commas (e.g. "10.0.1.103 Black remote"). Each becomes a device with:
//   Awake (polls arriving), Last seen, Last key press, Last action, Screen (the screen it is on), Picked up (a poll after
//   50 s without one), Docked (inferred: polls 20 to 50 s apart and no key for 90 s), Poll stall (keys arrive but the
//   remote no longer asks for screen updates: restart it), Firmware build,
// and one device trigger, "action": every key or touch's action id as the payload, so an automation can start on any
// press of this remote ("NEEO <name> action" in the automation editor; trigger.payload is the id, e.g. zzt.kitchen-0.in.0).
//
// Never in the remote's way: brain.js only calls feedFor(ip).poll / action / boot, which note the value and return;
// publishing runs on a timer (at most one round a second, last seen once a minute), QoS 0, nothing queued while the
// broker is away, everything published again on every connect. The broker and its login come from the Supervisor
// (the add-on's `services: mqtt:want`, i.e. the Mosquitto add-on); off, with one line in the log, without them.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildOf } from './remotes.js';

const AWAKE_GAP_MS = 60_000;   // no poll for this long: asleep or gone (an idle awake remote polls every ~30 s)
const WAKE_GAP_MS = 50_000;    // a poll after a gap this long is a wake-up: picked up
const DOCK_IDLE_MS = 90_000;   // docked: two gaps of 20-50 s in a row and no key for this long
const PREFIX = 'neeo', DISCOVERY = 'homeassistant';
let log = (l) => console.log(`[ha-sensors] ${l}`);

const ts = (v) => (v ? new Date(v).toISOString() : 'None');
const onOff = (v) => (v == null ? 'None' : v ? 'ON' : 'OFF');
const ENTITIES = {
  awake: { c: 'binary_sensor', name: 'Awake', icon: 'mdi:remote-tv', fmt: onOff },
  last_seen: { c: 'sensor', name: 'Last seen', dc: 'timestamp', fmt: ts, every: 60_000 },
  last_key: { c: 'sensor', name: 'Last key press', dc: 'timestamp', icon: 'mdi:gesture-tap-button', fmt: ts, every: 10_000 },
  last_action: { c: 'sensor', name: 'Last action', icon: 'mdi:gesture-tap', fmt: (v) => v ?? 'None' },
  screen: { c: 'sensor', name: 'Screen', icon: 'mdi:monitor', fmt: (v) => v ?? 'None', remote: true },
  picked_up: { c: 'binary_sensor', name: 'Picked up', icon: 'mdi:hand-back-left', fmt: onOff, event: true, extra: { off_delay: 30 } },
  docked: { c: 'binary_sensor', name: 'Docked', dc: 'plug', icon: 'mdi:dock-bottom', fmt: onOff },
  stall: { c: 'binary_sensor', name: 'Poll stall', dc: 'problem', icon: 'mdi:sync-alert', fmt: onOff },
  firmware: { c: 'sensor', name: 'Firmware build', icon: 'mdi:chip', cat: 'diagnostic', fmt: (v) => v ?? 'None' }
};

/** The remotes ha_remotes names: [{ ip, name }]. */
export function haRemotes(env = process.env) {
  return String(env.NEEO_HA_REMOTES ?? '').split(/[,;\n]/).map((e) => e.trim()).filter(Boolean)
    .map((e) => /^(\d+\.\d+\.\d+\.\d+)\s+(.+)$/.exec(e)).filter(Boolean).map((m) => ({ ip: m[1], name: m[2].trim().slice(0, 40) }));
}
const norm = (ip) => String(ip ?? '').replace(/^::ffff:/, '');
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'remote';

// ── one device a remote ───────────────────────────────────────────────────────────────────────────────────────────
function device(ip, name, pub) {
  const id = `neeo_${createHash('sha256').update(`neeo-revived ${ip}`).digest('hex').slice(0, 10)}`, obj = `neeo_${slug(name)}`;
  const base = `${PREFIX}/${id}`, avail = `${base}/availability`, bridge = `${PREFIX}/bridge`;
  const values = {}, sent = new Map(), announced = new Set();
  let trig = false, availSent = null, lastPoll = 0, lastKey = 0, gaps = [];
  const dev = () => ({ identifiers: [id], name: `NEEO ${name}`, manufacturer: 'NEEO', model: 'Remote (TR2)', ...(values.firmware ? { sw_version: values.firmware } : {}) });
  const cfg = (k) => {
    const e = ENTITIES[k];
    return JSON.stringify({
      name: e.name, unique_id: `${id}_${k}`, default_entity_id: `${e.c}.${obj}_${k}`, state_topic: `${base}/${k}`,
      ...(e.dc ? { device_class: e.dc } : {}), ...(e.icon ? { icon: e.icon } : {}), ...(e.cat ? { entity_category: e.cat } : {}),
      ...(e.c === 'binary_sensor' ? { payload_on: 'ON', payload_off: 'OFF' } : {}),
      availability: e.remote ? [{ topic: bridge }, { topic: avail }] : [{ topic: bridge }], ...(e.remote ? { availability_mode: 'all' } : {}),
      ...(e.extra ?? {}), device: dev()
    });
  };
  const d = {
    ip, name,
    reset() { sent.clear(); announced.clear(); trig = false; availSent = null; },
    feed(v) { Object.assign(values, v); if ('firmware' in v) announced.clear(); pub.schedule(); },
    flush(t, up) {
      if (!up) return Infinity;
      if (!trig) { pub.send(`${DISCOVERY}/device_automation/${id}/action/config`, JSON.stringify({ automation_type: 'trigger', type: 'action', subtype: 'any', topic: `${base}/action`, device: dev() })); trig = true; }
      for (const k of Object.keys(ENTITIES)) if (!announced.has(k)) { pub.send(`${DISCOVERY}/${ENTITIES[k].c}/${id}/${k}/config`, cfg(k)); announced.add(k); }
      let wait = Infinity;
      for (const [k, v] of Object.entries(values)) {
        const e = ENTITIES[k]; if (!e) continue;
        const payload = e.fmt(v), last = sent.get(k);
        if (e.event) { if (v) { pub.send(`${base}/${k}`, payload, false); delete values[k]; } continue; }
        if (last?.payload === payload) continue;
        const left = last && e.every ? last.at + e.every - t : 0;
        if (left > 0) { wait = Math.min(wait, left); continue; }
        pub.send(`${base}/${k}`, payload); sent.set(k, { payload, at: t });
      }
      const a = values.awake ? 'online' : 'offline';
      if ('awake' in values && availSent !== a) { pub.send(avail, a); availSent = a; }
      return wait;
    },
    tick(t = Date.now()) {
      const awake = !!lastPoll && t - lastPoll < AWAKE_GAP_MS;
      const docked = awake && gaps.length === 2 && gaps.every((g) => g >= 20_000 && g <= 50_000) && t - lastKey >= DOCK_IDLE_MS;
      d.feed({ awake, last_seen: lastPoll || null, docked, firmware: firmwareOf(ip) ?? buildOf(ip) ?? fwDefault(), ...('stall' in values ? {} : { stall: false }) });
    },
    // what brain.js and room.js see
    poll() {
      const t = Date.now(), gap = lastPoll ? t - lastPoll : 0;
      lastPoll = t; if (gap) gaps = [...gaps.slice(-1), gap];
      if (gap > WAKE_GAP_MS) d.feed({ picked_up: true });
      if (gap > WAKE_GAP_MS || gap === 0) d.tick(t);
    },
    action(aid) {
      if (!aid || aid === 'zzpoke') return;
      const s = String(aid).slice(0, 80);
      if (/^zz(on|leave)\./.test(s)) return; // screen reports: the Screen sensor has them
      lastKey = Date.now(); d.feed({ last_key: lastKey, last_action: s });
      pub.fire(`${base}/action`, s);
    },
    boot() { d.tick(); },
    screen(title) { if (title) d.feed({ screen: String(title).slice(0, 60) }); },
    stall(on) { d.feed({ stall: !!on }); }
  };
  return d;
}
/** Dec 26: the build a remote runs (brain.js: fwself.js's record), else its fw_remote word, else fw_build. */
let firmwareOf = () => null;
export const setFirmwareOf = (f) => { firmwareOf = f ?? (() => null); };
/** The build a remote runs, as brain.js knows it (fwself.js), or null. */
export const runningFirmware = (ip) => firmwareOf(ip);
const fwDefault = () => { try { const w = readFileSync(new URL('../data/brain/fw-build', import.meta.url), 'utf8').trim(); return w && w !== 'off' ? w : 'stock'; } catch { return 'stock'; } };

// ── the publisher (one broker connection for every remote) ────────────────────────────────────────────────────────
const devices = new Map(); // ip -> device
const safe = (f) => (...a) => { try { return f(...a); } catch { /* never in the remote's way */ } };
const quiet = { poll() {}, action() {}, boot() {}, screen() {}, stall() {} };
/** The feed of remote `ip` (null when ha_remotes does not name it): poll(), action(id), boot(serial), screen(title). */
export function feedFor(ip) {
  const d = devices.get(norm(ip));
  return d ? { poll: safe(d.poll), action: safe(d.action), boot: safe(d.boot), screen: safe(d.screen), stall: safe(d.stall) } : null;
}
export const _quiet = quiet;

let state = { on: false, why: 'not started' };
export const haSensorsStatus = () => ({ ...state });

/** The broker from the Supervisor (the Mosquitto add-on): { host, port, username, password } or throws. */
async function supervisorMqtt(env) {
  if (!env.SUPERVISOR_TOKEN) throw new Error('no Supervisor token');
  const r = await fetch('http://supervisor/services/mqtt', { headers: { Authorization: `Bearer ${env.SUPERVISOR_TOKEN}` }, signal: AbortSignal.timeout(8000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.result !== 'ok' || !j.data?.host) throw new Error(`Supervisor has no MQTT service (${r.status}${j.message ? `: ${j.message}` : ''})`);
  return { host: j.data.host, port: Number(j.data.port || 1883), username: j.data.username, password: j.data.password, ssl: !!j.data.ssl };
}

export async function startHaSensors({ env = process.env, mqttConnect = null, broker = null } = {}) {
  const list = haRemotes(env);
  if (!list.length) { state = { on: false, why: 'ha_remotes names no remote' }; log(`off: ${state.why}`); return null; }
  let b = broker;
  if (!b) {
    try { b = await supervisorMqtt(env); }
    catch (e) { state = { on: false, why: e.message }; log(`off: ${e.message}`); return null; }
  }
  const connect = mqttConnect ?? (await import('mqtt')).default.connect;
  let client = null, up = false, timer = null, lastFlush = 0;
  const pub = {
    send(topic, payload, retain = true) { try { client.publish(topic, payload, { qos: 0, retain }); } catch (e) { log(`publish ${topic} failed: ${e.message}`); } },
    fire(topic, payload) { if (up) pub.send(topic, payload, false); },
    schedule(ms = 0) {
      if (timer || !up) return;
      timer = setTimeout(flush, Math.max(ms, lastFlush + 1000 - Date.now(), 0)); timer.unref?.();
    }
  };
  function flush() {
    timer = null;
    if (!up) return;
    const t = Date.now(); lastFlush = t;
    let wait = Infinity;
    for (const d of devices.values()) wait = Math.min(wait, d.flush(t, up));
    if (wait < Infinity) pub.schedule(wait);
  }
  for (const r of list) devices.set(r.ip, device(r.ip, r.name, pub));
  client = connect(`${b.ssl ? 'mqtts' : 'mqtt'}://${b.host}:${b.port}`, {
    ...(b.username ? { username: b.username, password: b.password } : {}), clientId: `neeo-revived-${Math.floor(Date.now() / 1000)}`,
    will: { topic: `${PREFIX}/bridge`, payload: 'offline', retain: true, qos: 0 }, reconnectPeriod: 10_000, connectTimeout: 10_000, queueQoSZero: false
  });
  client.on('connect', () => {
    up = true; log(`connected to ${b.host}:${b.port}`);
    for (const d of devices.values()) d.reset();
    pub.send(`${PREFIX}/bridge`, 'online');
    for (const d of devices.values()) d.tick();
    flush();
  });
  client.on('close', () => { if (up) log('disconnected'); up = false; if (timer) { clearTimeout(timer); timer = null; } });
  client.on('error', (e) => log(`broker: ${e.message}`));
  setInterval(() => { for (const d of devices.values()) safe(d.tick)(); }, 5000).unref();
  state = { on: true, why: `publishing to ${b.host}:${b.port}` };
  log(`publishing ${list.map((r) => `${r.name} (${r.ip})`).join(', ')} to ${b.host}:${b.port}`);
  return pub;
}
