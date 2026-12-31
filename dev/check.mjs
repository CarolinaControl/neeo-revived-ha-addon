// Local check of the Kevin's Bedroom interface (not part of the add-on image).
// Builds gui_xml through brain.js (patched to room.js, as the Dockerfile does) on a minimal brain file, renders every
// screen's live content from a state snapshot, checks the firmware rules, dry-runs every action, and writes
// dev/preview.html. Usage: node dev/check.mjs <app dir with node_modules>
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '../neeo_revived/app');
const nm = process.argv[2] ? join(process.argv[2], 'node_modules') : join(app, 'node_modules');
const tmp = '/tmp/neeo-room-check';
rmSync(tmp, { recursive: true, force: true });
mkdirSync(join(tmp, 'data/brain'), { recursive: true });
for (const d of ['src', 'tools']) cpSync(join(app, d), join(tmp, d), { recursive: true });
cpSync(join(app, 'package.json'), join(tmp, 'package.json'));
if (!existsSync(nm)) throw new Error(`no node_modules at ${nm}`);
symlinkSync(nm, join(tmp, 'node_modules'));
// the same patch as the Dockerfile
const bp = join(tmp, 'src/brain.js');
const b = readFileSync(bp, 'utf8');
if (!b.includes("from './ui.js'")) throw new Error('brain.js no longer imports ui.js');
writeFileSync(bp, b.replace("from './ui.js'", "from './room.js'"));
process.env.NEEO_DRYRUN = '1';

const { ha } = await import(pathToFileURL(join(tmp, 'src/ha.js')));
const snap = JSON.parse(readFileSync(join(here, 'states.json'), 'utf8'));
for (const [id, s] of Object.entries(snap)) if (!id.startsWith('_')) ha.states.set(id, { entity_id: id, ...s });
// camera snapshots: a drawn stand-in (sky, horizon, ground; a different light per camera), never real footage
{
  const sharp = (await import('node:module')).createRequire(join(tmp, 'src/room.js'))('sharp');
  ha.fetchBuffer = async (path) => {
    if (/media_player_proxy\//.test(path)) return cover(path);
    const m = /camera_proxy\/(.+)$/.exec(path);
    if (!m) throw new Error('no Home Assistant here');
    let h = 0; for (const ch of m[1]) h = (h * 31 + ch.charCodeAt(0)) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><defs>
      <linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${h},35%,38%)"/><stop offset="1" stop-color="hsl(${(h + 30) % 360},30%,68%)"/></linearGradient>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${(h + 90) % 360},18%,30%)"/><stop offset="1" stop-color="hsl(${(h + 90) % 360},14%,16%)"/></linearGradient></defs>
      <rect width="640" height="360" fill="url(#s)"/><path d="M0 220 L140 170 L260 205 L420 150 L640 210 V360 H0Z" fill="url(#g)"/>
      <rect x="${60 + (h % 300)}" y="235" width="120" height="70" rx="6" fill="hsl(${h},10%,22%)"/></svg>`;
    return sharp(Buffer.from(svg)).jpeg().toBuffer();
  };
}
// album covers: a drawn stand-in (a gradient with two soft circles, a hue per title), for the player's picture and for
// the library's pictures (Spotify's CDN is not reachable here)
async function cover(key) {
  const sharp = (await import('node:module')).createRequire(join(tmp, 'src/room.js'))('sharp');
  const h = parseInt(createHash('md5').update(String(key)).digest('hex').slice(0, 6), 16) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="hsl(${h},70%,62%)"/><stop offset="1" stop-color="hsl(${(h + 40) % 360},65%,45%)"/></linearGradient></defs>
    <rect width="300" height="300" fill="url(#a)"/><circle cx="90" cy="210" r="70" fill="#ffffff" fill-opacity="0.16"/>
    <circle cx="215" cy="230" r="85" fill="#ffffff" fill-opacity="0.12"/><rect x="40" y="200" width="110" height="6" rx="3" fill="#ffffff" fill-opacity="0.5"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}
{
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => (/^https:\/\/i\.scdn\.co\//.test(String(u)) ? new Response(await cover(u), { status: 200, headers: { 'content-type': 'image/jpeg' } }) : realFetch(u, o));
}
const room = await import(pathToFileURL(join(tmp, 'src/room.js')));
const { ROOMS } = await import(pathToFileURL(join(tmp, 'src/room-config.js')));
const cardsMod = await import(pathToFileURL(join(tmp, 'src/cards.js')));
const logs = [];
room.setUiLog((l) => logs.push(l));
const missing = room.WATCH.filter((id) => !ha.states.has(id));
const brain = await import(pathToFileURL(join(tmp, 'src/brain.js')));
room.setUiLog((l) => logs.push(l));

const problems = [];
const fail = (s) => problems.push(s);

// ── gui_xml through brain.js on a minimal brain file ──
const FAKE = `<doc><keypadMapping longPressDelay="2000"></keypadMapping><header height="30"></header>
<guiConfig dotYPos="780" startScreenId="6232364723518570496" backgroundGradientColorTop="#FF1d1d1d" backgroundGradientColorBottom="#FF000000"/>
<appConfig projectId="1"/><font-styles><font-style name="small" file="fontlight.ttf" size="16"/></font-styles>
<popupStyle id="PowerOffConfirm"></popupStyle><popupStyle id="charging_screen"></popupStyle>
<screen id="loading" type="Custom"></screen><screen id="0" type="Custom"><button onClick="ChangeScreen('6232364723518570496',1)"/></screen>
<screen id="settings" type="Custom"><button onClick="ChangeScreen('0',-1)"/></screen><screen id="6232364723518570496" type="Custom"></screen></doc>`;
let gui = '';
try { gui = brain.buildOursGui(FAKE); } catch (e) { fail(`buildOursGui: ${e.message}`); }

// ── well-formedness: tags balance, attributes quoted ──
function wellFormed(xml, what) {
  const stack = [];
  for (const m of xml.matchAll(/<(\/?)([A-Za-z][\w-]*)((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>/g)) {
    if (m[1]) { const top = stack.pop(); if (top !== m[2]) fail(`${what}: </${m[2]}> closes <${top}>`); }
    else if (!m[4]) stack.push(m[2]);
  }
  if (stack.length) fail(`${what}: unclosed ${stack.join(',')}`);
  const stripped = xml.replace(/<(\/?)([A-Za-z][\w-]*)((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  if (/[<>]/.test(stripped)) fail(`${what}: stray < or > (bad tag): ${stripped.match(/.{0,40}[<>].{0,40}/)?.[0]}`);
}
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
wellFormed(gui, 'gui_xml');
for (const m of gui.matchAll(/\stext="([^"]*)"/g)) if (/[^\x20-\x7E]/.test(m[1])) fail(`gui_xml non-ASCII text ${m[1]}`);

// ── every screen's live content ──
const contents = {}, varsOf = {};
for (const name of room.screenNames()) {
  const x = room.screenContent(name);
  contents[name] = x;
  room.uiReset(); room.uiAction(`zzon.${name}`);
  const g = room.uiGuidata();
  varsOf[name] = Object.fromEntries([...g.matchAll(/<element key="([^"]+)">([^<]*)<\/element>/g)].map((m) => [m[1], m[2]]));
  for (const m of x.matchAll(/value="\[\[([^\]]+)\]\]"/g)) if (!m[1].startsWith('tr2.') && !(m[1] in varsOf[name])) fail(`${name}: variable ${m[1]} not sent in guidata`); // tr2.*: the firmware's own
  wellFormed(x, name);
  if (x.length > 12_000) fail(`${name}: ${x.length} B (over 12 kB)`);
  let big = 0, huge = 0;
  for (const m of x.matchAll(/<(button|textView|progressBar|scrollBar)\b[^>]*>/g)) {
    const a = attrs(m[0]), xx = +a.x, y = +a.y, w = +a.width, h = +a.height;
    if (![xx, y, w, h].every(Number.isFinite)) fail(`${name}: element without geometry ${m[0].slice(0, 80)}`);
    if (xx < 0 || y < 0 || xx + w > 480 || y + h > 700) fail(`${name}: out of bounds ${xx},${y} ${w}x${h} ${a.text ?? ''}`);
    if (a.text && /[^\x20-\x7E]/.test(a.text)) fail(`${name}: non-ASCII text ${a.text}`);
    if (m[1] === 'button' && /image=/.test(m[0]) && !/placeholderText="[^"]+"/.test(m[0])) fail(`${name}: image button without placeholderText`);
    if (m[1] === 'button' && /image=/.test(m[0])) {
      // decoded size: 3 bytes a pixel for a card sent as JPEG or 3-byte 4ZL (q), else 4 (cards.js specBpp)
      const spec = cardsMod.cardSpec(String(a.image).split('/').pop());
      const bytes = w * h * (spec?.q ? 3 : 4);
      if (bytes > 720_000) fail(`${name}: picture ${w}x${h} too big for any image slot`);
      if (bytes > 300_000) huge++;
      if (bytes > 139_000) big++;
    }
  }
  // the remote has 16 slots of 300 000 B; more than 2 such pictures on a screen made it re-fetch them in a loop
  if (huge > 1) fail(`${name}: ${huge} pictures over 300 000 B decoded (one 720 kB slot each)`);
  if (big > 2) fail(`${name}: ${big} pictures over 139 000 B decoded (the 300 000 B slots): they will flicker`);
  for (const m of x.matchAll(/ChangeScreen\('([^']+)'/g)) if (!gui.includes(`id="${m[1]}"`)) fail(`${name}: ChangeScreen to unknown ${m[1]}`);
}

// ── actions, dry ──
const ids = new Set();
for (const x of [gui, ...Object.values(contents)]) for (const m of x.matchAll(/TriggerAction\('([^']+)'\)/g)) ids.add(m[1]);
logs.length = 0;
for (const id of ids) room.uiAction(id);
await new Promise((r) => setTimeout(r, 50));
const unknown = logs.filter((l) => /unknown action|failed/.test(l));
for (const l of unknown) fail(`action: ${l}`);

// ── guidata send policy ──
room.uiReset();
room.uiAction('zzon.zkevin_lights');
const g1 = room.uiGuidata(), g2 = room.uiGuidata();
if (!g1.includes('zkevin_lights_live')) fail('guidata: lights not sent after zzon.zkevin_lights');
if (g2.replace(/<pushAction[^>]*zzpoke[^>]*\/>/g, '')) fail('guidata: unchanged content sent twice');
// after a Home Assistant call the remote is poked back at once for a second, then no longer
{ room.uiAction('zzlt.kevin.0.toggle'); await new Promise((r) => setTimeout(r, 30)); const p1 = room.uiGuidata(); if (!/zzpoke/.test(p1)) fail('guidata: no quick re-poll after an action'); await new Promise((r) => setTimeout(r, 1100)); const p2 = room.uiGuidata(); if (/zzpoke/.test(p2)) fail('guidata: still re-polling 1 s after the action'); }
room.uiAction('zzon.zhome'); room.uiAction('zzlast');
if (!/<pushAction [^>]*ChangeScreen\('zkevin',1\)/.test(room.uiGuidata())) fail('guidata: HOME held did not jump to the last room');

// ── two remotes: state kept apart, through real HTTP and UDP (two loopback addresses stand in for two remotes) ──
{
  const http = await import('node:http'), dgram = await import('node:dgram');
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/act') room.uiAction(u.searchParams.get('id'));
    setTimeout(() => res.end(JSON.stringify({ cur: room.uiCurrent(), g: room.uiGuidata() })), 5); // after a tick, as brain.js awaits
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const get = (from, path) => new Promise((ok, no) => http.get({ host: '127.0.0.1', port, path, localAddress: from }, (r) => { let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => ok(JSON.parse(b))); }).on('error', no));
  const udp = dgram.createSocket('udp4');
  udp.on('message', (m) => room.uiAction(m.toString()));
  await new Promise((r) => udp.bind(0, '127.0.0.1', r));
  const send = (from, id) => new Promise((ok) => { const c = dgram.createSocket('udp4'); c.bind(0, from, () => c.send(id, udp.address().port, '127.0.0.1', () => { c.close(); setTimeout(ok, 30); })); });
  const a = await get('127.0.0.2', '/act?id=zzon.zkevin_lights');
  await send('127.0.0.3', 'zzon.zliving');
  const b = await get('127.0.0.3', '/');
  if (a.cur !== 'zkevin_lights' || !a.g.includes('zkevin_lights_live')) fail(`two remotes: A is on ${a.cur}`);
  if (b.cur !== 'zliving' || !b.g.includes('zliving_live')) fail(`two remotes: B is on ${b.cur}`);
  await send('127.0.0.3', 'zzon.zhome'); await send('127.0.0.3', 'zzlast');
  const b2 = await get('127.0.0.3', '/'), a2 = await get('127.0.0.2', '/');
  if (!/ChangeScreen\('zliving',1\)/.test(b2.g)) fail('two remotes: B HOME held did not go to its own last room');
  if (/pushAction(?![^>]*zzpoke)/.test(a2.g) || a2.cur !== 'zkevin_lights') fail('two remotes: A was moved by B');
  const seen = room.remotes().map((x) => x.who);
  if (!seen.includes('127.0.0.2') || !seen.includes('127.0.0.3')) fail(`two remotes: seen ${seen.join(', ')}`);
  // a slider's value after its id, however the remote sends it
  for (const [from, raw] of [['127.0.0.2', 'zzsl.kevin.1/42'], ['127.0.0.2', 'zzsl.kevin.2?value=63']]) await send(from, raw);
  await get('127.0.0.2', '/act?id=zzsn.kevin.950/7'); // the ceiling fan on Kevin's Climate screen
  await send('127.0.0.2', 'zzsh.front.4?value=33.6');
  await send('127.0.0.2', 'zzst.kevin.0?value=100');
  await new Promise((r) => setTimeout(r, 30));
  for (const want of ['brightness_pct":42,"entity_id":"light.hue_color_lamp_1', 'percentage":7,"entity_id":"fan.kevin_ceiling_fan', 'brightness_pct":63,"entity_id":"light.hue_color_downlight_1_8', 'position":66,"entity_id":"cover.shade_driveway_cover', 'color_temp_kelvin":6535,"entity_id":"light.kevin_bedroom'])
    if (!logs.some((l) => l.includes(want))) fail(`slider: no call with ${want}`);
  // a remote whose layout is behind gets ReloadGUI() once; after it fetches gui_xml (uiReset), no more
  room.uiStale(true);
  const r1 = await get('127.0.0.4', '/'), r2 = await get('127.0.0.4', '/');
  if (!/ReloadGUI\(\)/.test(r1.g)) fail('reload: a remote behind got no ReloadGUI()');
  if (/ReloadGUI/.test(r2.g)) fail('reload: ReloadGUI() sent twice within a minute');
  room.asRemote('127.0.0.4', () => room.uiReset());
  room.uiStale(false);
  room.asRemote('127.0.0.4', () => { if (/ReloadGUI/.test(room.uiGuidata())) fail('reload: sent after the remote loaded the layout'); });
  srv.close(); udp.close();
  console.log(`two remotes: ${room.remotes().filter((x) => /^127\.0\.0\.[23]$/.test(x.who)).map((x) => `${x.who} on ${x.cur} (last room ${x.lastRoom})`).join('; ')}`);
}

// ── kc2 (Dec 23): the docked screen, the live camera, the dock settings in gui_xml, the MQTT devices ──
{
  const B = '10.0.1.103', O = '10.0.1.104';
  writeFileSync(join(tmp, 'data/brain/fw-remote'), `${B} 63360202173500113 kc2, ${O} 63360201173100113`);
  const remotesMod = await import(pathToFileURL(join(tmp, 'src/remotes.js')));
  remotesMod.remotesReload();
  // gui_xml: dock settings for the kc2 remote, the stock dark dock for the other listed one, nothing for an unlisted one
  const gB = brain.buildOursGui(FAKE, B), gO = brain.buildOursGui(FAKE, O), gX = brain.buildOursGui(FAKE, '10.0.1.200');
  const ac = (g) => /<appConfig[^>]*>/.exec(g)?.[0] ?? '';
  if (!/dockLcdOff="0"/.test(ac(gB)) || !/dockMax="\d+"/.test(ac(gB))) fail(`kc2: appConfig for ${B}: ${ac(gB)}`);
  if (!/dockLcdOff="1"/.test(ac(gO))) fail(`kc2: appConfig for ${O}: ${ac(gO)}`);
  if (/dock/.test(ac(gX)) || !/projectId="1"/.test(ac(gX))) fail(`kc2: appConfig for an unlisted remote: ${ac(gX)}`);
  if (!gB.includes('id="zdock"')) fail('kc2: no zdock screen in gui_xml');
  // the dock jump, on a clock we move
  const realNow = Date.now; let T = realNow();
  Date.now = () => T;
  try {
    const at = (fn) => room.asRemote(B, fn);
    at(() => room.uiReset());
    at(() => { room.uiAction('zzon.zkitchen'); room.uiAction('zzcam.0'); });
    const poll = (dt) => { T += dt; return at(() => room.uiGuidata()); };
    poll(100_000); poll(30_000);
    const g3 = poll(30_000);
    if (!/ChangeScreen\('zdock',1\)/.test(g3)) fail(`kc2 dock: not moved after two 30 s gaps and no key: ${g3.slice(0, 120)}`);
    at(() => room.uiAction('zzon.zdock'));
    const g4 = poll(4000);
    if (/ChangeScreen/.test(g4)) fail('kc2 dock: moved back by the poll right after the jump');
    if (!/zdock_live/.test(g4 + poll(1000)) && !/zdock_live/.test(at(() => room.screenContent('zdock')))) fail('kc2 dock: no docked screen content');
    poll(30_000);
    at(() => room.uiAction('zzundock'));
    const g6 = poll(500);
    if (!/ChangeScreen\('zkitchen',-1\)/.test(g6)) fail(`kc2 dock: a key on the docked screen did not go back: ${g6.slice(0, 160)}`);
    // the night starting while docked: one ReloadGUI
    const d = new Date(T), hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const nowM = d.getHours() * 60 + d.getMinutes(), was = process.env.NEEO_DOCK_NIGHT;
    // day first (the default window 23:00-06:30 is already night after 23:00, so it would never "begin")
    process.env.NEEO_DOCK_NIGHT = `${hm(nowM + 120)}-${hm(nowM + 180)}`;
    poll(30_000);
    at(() => room.uiAction('zzon.zdock'));
    process.env.NEEO_DOCK_NIGHT = `${hm(nowM + 1440 - 5)}-${hm(nowM + 30)}`;
    const g7 = poll(30_000);
    process.env.NEEO_DOCK_NIGHT = was ?? '';
    if (!/ReloadGUI\(\)/.test(g7)) fail('kc2 dock: no ReloadGUI when the night began while docked');
    // another remote is never moved
    room.asRemote(O, () => room.uiReset());
    for (const dt of [100_000, 30_000, 30_000]) { T += dt; if (/zdock/.test(room.asRemote(O, () => room.uiGuidata()))) fail('kc2 dock: a kc1 remote was moved to the docked screen'); }
  } finally { Date.now = realNow; }
  // live: a live address on the open camera for the kc2 remote only, frames only to it
  const live = await import(pathToFileURL(join(tmp, 'src/live.js')));
  live.setLiveLog((l) => logs.push(l));
  const sharpL = (await import('node:module')).createRequire(join(tmp, 'src/room.js'))('sharp');
  const jpg = await sharpL({ create: { width: 640, height: 360, channels: 3, background: '#336699' } }).jpeg().toBuffer();
  ha.openStream = async () => ({ headers: new Map([['content-type', 'multipart/x-mixed-replace;boundary=frame']]), body: (async function* () {
    for (let n = 0; n < 50; n++) { yield Buffer.concat([Buffer.from(`--frame\r\nContent-Type: image/jpeg\r\n\r\n`), jpg, Buffer.from('\r\n')]); await new Promise((r) => setTimeout(r, 100)); }
  })() });
  // a fresh add-on (no key seen yet): opening the camera alone starts the live picture
  const realNow2 = Date.now, T2 = realNow2() + 400_000; // the last key long ago
  Date.now = () => T2;
  let cB, cO;
  try {
    room.asRemote(B, () => { room.uiReset(); room.uiAction('zzon.zsecurity_cam0'); });
    cB = room.asRemote(B, () => room.screenContent('zsecurity_cam0')); cO = room.asRemote(O, () => room.screenContent('zsecurity_cam0'));
  } finally { Date.now = realNow2; }
  const url = /image="(neeo\/live\/\d+\/[0-9a-f]{32}\.live)"/.exec(cB)?.[1];
  if (!url) fail('kc2 live: no live address on the open camera for the kc2 remote');
  if (/\.live"/.test(cO)) fail('kc2 live: a live address for a kc1 remote');
  if (url) {
    const tf = Date.now(), r1 = await live.liveFrame('/' + url, { from: B }), r2 = await live.liveFrame('/' + url, { from: B }), rX = await live.liveFrame('/' + url, { from: O });
    if (r1?.status === 200 && r2?.status === 200 && Date.now() - tf < 300) fail('kc2 live: two frames in less than a third of a second');
    // kc2 copies frames: 320 x 180 (steady), full detail, no more than 3 a second
    const ok = (r) => r?.status === 200 && r.body.toString('latin1', 0, 4) === '4ZL\0' && r.body.readUInt16LE(4) === 320 && r.body.readUInt16LE(6) === 180 && r.body.readUInt32LE(8) === 320 * 180 * 2 && r.body[13] === 2;
    if (!/\.live$/.test(url)) fail(`kc2 live: a copying build's address must end in .live: ${url}`);
    if (!/width="320" height="180"/.test(cB) && !/height="180"[^>]*width="320"/.test(cB)) fail('kc2 live: the live picture is not 320 x 180 on the screen');
    if (!ok(r1) || !ok(r2)) fail(`kc2 live: frames ${r1?.status} ${r1?.why ?? ''} / ${r2?.status} ${r2?.why ?? ''}`);
    if (rX?.status !== 204) fail('kc2 live: another remote got a frame');
    room.asRemote(B, () => { room.uiAction('zzon.zsecurity'); room.uiGuidata(); });
    const r3 = await live.liveFrame('/' + url, { from: B });
    if (r3?.status !== 204) fail('kc2 live: the session did not end when the remote left the camera');
    console.log(`kc2 live: ${r1.body.length} B and ${r2.body.length} B frames (320 x 180, full detail, 3 fps at most), 204 for another remote and after leaving`);
  }
  live.liveReset();
  // kc3 (v20) swaps frames in: the whole 448 x 252, an address ending in .swap
  writeFileSync(join(tmp, 'data/brain/fw-remote'), `${B} 63360202173500113 kc3, ${O} 63360201173100113`); remotesMod.remotesReload();
  {
    const u3 = live.liveUrl(B, 'camera.x', { r: 14, c0: '#000000', c1: '#000000' });
    const r3 = u3 && await live.liveFrame('/' + u3, { from: B });
    if (!/\.swap$/.test(u3 ?? '') || r3?.status !== 200 || r3.body.readUInt16LE(4) !== 448 || r3.body.readUInt16LE(6) !== 252) fail(`kc3 live: ${u3} ${r3?.status} ${r3?.body?.readUInt16LE(4)}`);
    live.liveReset();
    // the manifest's <v> for kc3, and nothing else changed
    const fp = await import(pathToFileURL(join(tmp, 'src/fwpatch.js')));
    const m0 = `<fw xv="1"><v>0.53.8</v><f>/${'a'.repeat(40)}/neeo_release.bin</f><crc>0x12345678</crc><r>/${'a'.repeat(40)}/recovery_release.bin</r><rcrc>${fp.STOCK.recovery.crc}</rcrc><b>/${'a'.repeat(40)}/bootloader_release.bin</b><bcrc>${fp.STOCK.bootloader.crc}</bcrc><rec></rec><git></git></fw>`;
    const m1 = fp.manifestWithVersion(m0, '0.55.3');
    if (m1 !== m0.replace('<v>0.53.8</v>', '<v>0.55.3</v>') || fp.buildVersion('kc3') !== '0.55.3' || fp.buildVersion('kc2') !== '0.53.8') fail('kc3: manifest version');
    let refused = false; try { fp.manifestWithVersion(m0, '0.55.300'); } catch { refused = true; }
    if (!refused) fail('kc3: a version the remote cannot read was accepted');
    console.log('kc3 live: 448 x 252 swapped in (.swap); manifest <v> 0.55.3 with nothing else changed');
  }
  writeFileSync(join(tmp, 'data/brain/fw-remote'), `${B} 63360202173500113 kc2, ${O} 63360201173100113`); remotesMod.remotesReload();
  // live from UniFi Protect: a stand-in console (self-signed TLS: login, cameras, an RTSPS port) and a stand-in ffmpeg
  {
    const { execFileSync } = await import('node:child_process');
    const https = await import('node:https'), tlsM = await import('node:tls'), { EventEmitter } = await import('node:events'), { PassThrough } = await import('node:stream');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=protect', '-days', '1', '-keyout', join(tmp, 'p.key'), '-out', join(tmp, 'p.crt')], { stdio: 'ignore' });
    const key = readFileSync(join(tmp, 'p.key')), cert = readFileSync(join(tmp, 'p.crt'));
    let logins = 0, rtsps = 0;
    const web = https.createServer({ key, cert }, (req, res) => {
      let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
        if (req.url === '/api/auth/login') { logins++; const ok = JSON.parse(b).password === 'test-only'; res.writeHead(ok ? 200 : 401, ok ? { 'Set-Cookie': 'TOKEN=t; Path=/', 'X-CSRF-Token': 'c' } : {}).end(); return; }
        if (req.url === '/proxy/protect/api/cameras' && req.headers.cookie === 'TOKEN=t') {
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify([
            { name: 'Doorbell Lite', channels: [{ name: 'High', isRtspEnabled: true, rtspAlias: 'HIGHALIAS' }, { name: 'Low', isRtspEnabled: true, rtspAlias: 'LOWALIAS' }] },
            { name: 'Garage', channels: [{ name: 'High', isRtspEnabled: false }] }]));
          return;
        }
        res.writeHead(404).end();
      });
    });
    const rtsp = tlsM.createServer({ key, cert }, (c) => { rtsps++; c.on('data', () => {}); });
    await new Promise((r) => web.listen(0, '127.0.0.1', r)); await new Promise((r) => rtsp.listen(0, '127.0.0.1', r));
    Object.assign(process.env, { NEEO_PROTECT_HOST: `127.0.0.1:${web.address().port}`, NEEO_PROTECT_USER: 'remote', NEEO_PROTECT_PASSWORD: 'test-only', NEEO_PROTECT_RTSPS_PORT: String(rtsp.address().port), NEEO_PROTECT_FINGERPRINT: '' });
    let args = null;
    live.setLiveSpawn((cmd, a) => {
      args = a; const p = new EventEmitter(); p.stdout = new PassThrough(); p.stderr = new PassThrough(); p.kill = () => p.emit('close', null);
      const [, fw, fh] = /scale=(\d+):(\d+)/.exec(a.join(' ')).map(Number);
      let n = 0; const t = setInterval(() => { p.stdout.write(Buffer.alloc(fw * fh * 3, 40 + n++)); }, 120);
      p.on('close', () => clearInterval(t));
      return p;
    });
    const camIdx = room.CAMS ? null : null; // the doorbell: find its camera screen
    const cams = room.asRemote(B, () => room.screenNames().filter((n) => /^zsecurity_cam\d+$/.test(n)));
    const ent = 'camera.doorbell_lite_high_resolution_channel';
    const u1 = live.liveUrl(B, ent, { r: 14, c0: '#101010', c1: '#000000', name: 'Front door' });
    const f1 = await live.liveFrame('/' + u1, { from: B }), f2 = await live.liveFrame('/' + u1, { from: B });
    const pinned = existsSync(join(tmp, 'data/brain/protect-pin'));
    if (f1?.status !== 200 || f2?.status !== 200) fail(`kc2 protect: frames ${f1?.status} ${f1?.why ?? ''} / ${f2?.status} ${f2?.why ?? ''}`);
    if (!args || !args.some((x) => /^rtsp:\/\/127\.0\.0\.1:\d+\/LOWALIAS\?enableSrtp$/.test(x))) fail(`kc2 protect: ffmpeg not on the Low stream through the tunnel: ${args}`);
    if (!pinned || rtsps !== 1) fail(`kc2 protect: pin saved ${pinned}, RTSPS connections ${rtsps}`);
    if (logs.some((l) => /LOWALIAS|HIGHALIAS|test-only/.test(l))) fail('kc2 protect: a stream alias or the password in the log');
    live.liveReset();
    // a console with another certificate: nothing sent (no login)
    writeFileSync(join(tmp, 'data/brain/protect-pin'), 'AB'.repeat(32) + '\n');
    const before = logins;
    const u2 = live.liveUrl(B, ent, { r: 14, c0: '#101010', c1: '#000000' });
    const f3 = await live.liveFrame('/' + u2, { from: B });
    if (f3?.status !== 204 || logins !== before) fail(`kc2 protect: another certificate got a login (${logins - before}) or a frame (${f3?.status})`);
    live.liveReset(); live.setLiveSpawn(null);
    for (const k of ['NEEO_PROTECT_HOST', 'NEEO_PROTECT_USER', 'NEEO_PROTECT_PASSWORD', 'NEEO_PROTECT_RTSPS_PORT']) delete process.env[k];
    web.close(); rtsp.close();
    console.log(`kc2 protect: login, cameras, Low stream through a pinned tunnel (first-use pin saved), ${f1.body.length} B frames; another certificate: no login`);
  }
  // the poll stall guard: keys without polls; a hold turns the docked screen off for that remote only
  {
    const ps = await import(pathToFileURL(join(tmp, 'src/pollstall.js')));
    let T = 1000, stalled = null, back = false;
    const w = ps.createPollStall({ now: () => T, onStall: (x) => { stalled = x; }, onBack: () => { back = true; } });
    w.poll(); T += 500; w.action('zzk.a'); T += 300; w.poll(); // a key, then its poll: fine
    T += 1000; w.action('zzk.b'); T += 4000; w.action('zzk.c'); T += 4500; w.action('zzk.d');
    if (!stalled || stalled.keys !== 3) fail('kc2 stall: three keys over 8 s without a poll not seen as a stall');
    T += 1000; w.poll();
    if (!back || w.state()) fail('kc2 stall: the poll after a stall did not end it');
    const dk = await import(pathToFileURL(join(tmp, 'src/dock.js')));
    if (!remotesMod.hasDock(B)) fail('kc2 stall: the kc2 remote has no docked screen before a hold');
    dk.dockHold(B, 'test');
    await new Promise((r) => setTimeout(r, 1100));
    if (remotesMod.hasDock(B)) fail('kc2 stall: a held remote still gets the docked screen');
    if (!/dockLcdOff="1"/.test(/<appConfig[^>]*>/.exec(brain.buildOursGui(FAKE, B))?.[0] ?? '')) fail('kc2 stall: a held remote is not served the stock dark dock');
    dk.dockUnhold(B);
    await new Promise((r) => setTimeout(r, 1100));
    if (!remotesMod.hasDock(B)) fail('kc2 stall: the docked screen did not come back after the hold was removed');
    console.log('kc2 stall: keys without polls seen and ended by a poll; a hold gives that remote the stock dark dock until removed');
  }
  // Dec 28: kc1 -> kc2 by hand: both say 0.53.8; recorded kc2 once a start brings no new app fetch for 3 minutes
  {
    const fs2 = await import(pathToFileURL(join(tmp, 'src/fwself.js')));
    let T = 5_000_000; const f = fs2.createFwSelf({ now: () => T });
    const ip = '10.0.1.104', SN = '63360201173100113';
    f.start(ip, '0.53.8', SN, 'kc1');
    if (f.running(ip) !== 'kc1') fail(`kc2 by hand: not recorded as kc1 first: ${f.running(ip)}`);
    f.start(ip, '0.53.8', SN, 'kc2'); T += 5_000; f.appFetched(ip); // the start that downloads kc2 (still kc1)
    T += 4 * 60_000; f.poll(ip);
    if (f.running(ip) !== 'kc1') fail('kc2 by hand: a start that fetched the image was taken for an install');
    f.start(ip, '0.53.8', SN, 'kc2'); T += 60_000; f.poll(ip); // after POWER + MUTE, OK: no fetch
    if (f.running(ip) !== 'kc1') fail('kc2 by hand: settled before 3 minutes');
    T += 2.5 * 60_000; f.poll(ip);
    if (f.running(ip) !== 'kc2') fail(`kc2 by hand: not recorded as kc2 after a start without a fetch: ${f.running(ip)}`);
    console.log('kc2 by hand: a 0.53.8 start offered kc2 counts as kc2 once 3 minutes pass without an app fetch; a fetch keeps kc1');
  }
  // firmware that installs itself on the dock (fwself.js), on a moving clock
  {
    const fs2 = await import(pathToFileURL(join(tmp, 'src/fwself.js')));
    let T = 1_000_000; const lines = [];
    const f = fs2.createFwSelf({ now: () => T, log: (l) => lines.push(l) });
    const ip = '10.0.1.103', SN = '63360202173500113';
    f.start(ip, '0.53.8', SN, 'kc2');
    if (f.running(ip) !== 'kc2') fail(`kc3 self: a 0.53.8 start offered kc2 not recorded as kc2: ${f.running(ip)}`);
    let p0 = f.plan(ip, 'kc3');
    if (p0.build !== 'kc2' || p0.v !== '0.53.8') fail(`kc3 self: before the window the files must be the running kc2's: ${JSON.stringify(p0)}`);
    if (f.tr2version(ip, 'kc3') !== null) fail('kc3 self: offered off the dock');
    f.action(ip); // a key, then the dock: polls 30 s apart for 3 minutes, no key
    for (let i = 0; i < 4; i++) { T += 30_000; f.poll(ip); }
    if (f.tr2version(ip, 'kc3') !== null) fail('kc3 self: offered less than 150 s after a key');
    f.heavy(ip);
    T += 30_000; f.poll(ip);
    if (f.tr2version(ip, 'kc3') !== null) fail('kc3 self: offered right after a picture went');
    T += 31_000; f.poll(ip);
    const tv = f.tr2version(ip, 'kc3');
    if (tv !== '0.55.3') fail(`kc3 self: no trigger on the dock: ${tv} (${lines.slice(-1)})`);
    const p1 = f.plan(ip, 'kc3');
    if (p1.build !== 'kc3' || p1.v !== '0.55.3') fail(`kc3 self: the window's files are not kc3's: ${JSON.stringify(p1)}`);
    f.appFetched(ip); T += 90_000;
    const done = f.start(ip, '0.55.3', SN, 'kc3');
    if (done !== 'kc3' || f.running(ip) !== 'kc3') fail('kc3 self: a start with 0.55.3 did not finish the install');
    const p2 = f.plan(ip, 'kc3');
    if (p2.build !== 'kc3' || p2.v !== '0.55.3' || f.tr2version(ip, 'kc3') !== '0.55.3') fail('kc3 self: after the install the manifest and guidata must say kc3 / 0.55.3');
    // a hand-installed 0.53.8 build stays as before; a failed window holds back and reloads
    { // the record survives a restart, with the file given as a URL (as brain.js does)
      const dir = mkdtempSync(join(tmpdir(), 'fwself-')), u = pathToFileURL(join(dir, 'fw-self.json'));
      const a1 = fs2.createFwSelf({ file: u, now: () => T, log: () => {} });
      a1.start('10.0.1.103', '0.53.8', '63360202173500113', 'kc2');
      const a2 = fs2.createFwSelf({ file: u, now: () => T, log: () => {} });
      if (a2.running('10.0.1.103') !== 'kc2') fail('kc3 self: the record (runs kc2) was not saved, or not read back after a restart');
      rmSync(dir, { recursive: true, force: true });
      console.log('kc3 self: the record is saved and read back after a restart');
    }
    const g = fs2.createFwSelf({ now: () => T, log: () => {} });
    g.start('10.0.1.104', '0.53.8', '1234567', 'kc1');
    const q = g.plan('10.0.1.104', 'kc2');
    if (q.build !== 'kc2' || q.v !== '0.53.8' || g.tr2version('10.0.1.104', 'kc2') !== null) fail(`kc3 self: a kc1 -> kc2 hand install must be served as before: ${JSON.stringify(q)}`);
    const h = fs2.createFwSelf({ now: () => T, log: () => {} });
    h.start(ip, '0.53.8', SN, 'kc2'); h.action(ip);
    for (let i = 0; i < 12; i++) { T += 30_000; h.poll(ip); }
    if (h.tr2version(ip, 'kc3') !== '0.55.3') fail('kc3 self: second instance not triggered');
    h.appFetched(ip); h.appFetched(ip);
    if (h.plan(ip, 'kc3').build !== 'kc2' || !h.takeReload(ip) || h.takeReload(ip)) fail('kc3 self: two downloads in a window did not fail it (running kc2 again, one ReloadGUI)');
    for (let i = 0; i < 12; i++) { T += 30_000; h.poll(ip); }
    T += 31 * 60_000; for (let i = 0; i < 12; i++) { T += 30_000; h.poll(ip); }
    if (h.tr2version(ip, 'kc3') !== null || !/failed/.test(h.blocked(ip, 'kc3') ?? '')) fail(`kc3 self: offered again within 24 h of a failure (${h.blocked(ip, 'kc3')})`);
    console.log('kc3 self: recorded kc2, waited for the dock (2 min of polls, 150 s without a key, a minute without pictures), one trigger, kc3 files in the window, installed on the 0.55.3 start; a failure holds it back 24 h and reloads');
  }
  // UI extras: theme per remote (auto follows the sun with a ReloadGUI when left alone), the POWER menu, weather on Rooms
  {
    const realNow3 = Date.now; let T = realNow3() + 900_000; Date.now = () => T;
    const was = process.env.NEEO_THEME, sun = ha.states.get('sun.sun');
    try {
      process.env.NEEO_THEME = 'auto';
      ha.states.set('sun.sun', { entity_id: 'sun.sun', state: 'below_horizon', attributes: {} });
      const gx = room.asRemote(B, () => brain.buildOursGui(FAKE, B));
      room.asRemote(B, () => room.uiReset());
      const dark = room.asRemote(B, () => room.uiTheme().name);
      ha.states.set('sun.sun', { entity_id: 'sun.sun', state: 'above_horizon', attributes: {} });
      if (dark !== 'room' || room.asRemote(B, () => room.uiTheme().name) !== 'room') fail('theme: a remote changed theme before its reload');
      T += 50_000;
      const g1 = room.asRemote(B, () => room.uiGuidata());
      if (!/ReloadGUI\(\)/.test(g1)) fail('theme auto: no ReloadGUI after the sun rose and 45 s alone');
      if (/ReloadGUI\(\)/.test(room.asRemote(B, () => room.uiGuidata()))) fail('theme auto: ReloadGUI asked twice');
      room.asRemote(B, () => brain.buildOursGui(FAKE, B)); room.asRemote(B, () => room.uiReset());
      if (room.asRemote(B, () => room.uiTheme().name) !== 'day') fail('theme auto: the reload did not bring the day theme');
      if (!/#FFF4F4F6|f4f4f6/i.test(room.asRemote(B, () => brain.buildOursGui(FAKE, B)))) fail('theme: the day gradient is not in gui_xml');
      if (!gx.includes('id="zpower"') || !/ChangeScreen\('zpower',1\)/.test(gx)) fail('power menu: no zpower screen or POWER-hold to it');
      const pc = room.asRemote(B, () => room.screenContent('zpower'));
      if (!/Turn off the remote/.test(pc) || !/All Off/.test(pc)) fail('power menu: the menu lacks the rooms\' All Off or the remote\'s own off');
      const homeOf = (ip) => room.asRemote(ip, () => room.screenContent('zhome'));
      if (!/text="Kevin&apos;s Remote"|text="Kevin's Remote"/.test(homeOf('10.0.1.103')) || !/text="Rooftop Remote"[^>]*\/>[\s\S]*Partly cloudy/.test(homeOf('10.0.1.106'))) fail('rooms screen: a remote\'s own room is not on top beside the weather');
      const topLine = (ip) => (homeOf(ip).match(/<textView x="\d+" y="4" /g) ?? []).length;
      if (topLine('10.0.1.250') !== 1 || topLine('10.0.1.104') !== 2) fail('rooms screen: an unlisted remote shows a room name, or a listed one lacks it');
      if (!/onClick="ChangeScreen\(&apos;zapps&apos;|ChangeScreen\('zapps'/.test(homeOf('10.0.1.103')) || /zsecurity/.test(homeOf('10.0.1.103'))) fail('rooms screen: Security should be inside Apps, with an Apps row on Rooms');
      const apps = room.asRemote('10.0.1.103', () => room.screenContent('zapps'));
      if (!/zsecurity/.test(apps)) fail('apps screen: no Security row');
      if (!/zmusic/.test(apps)) fail('apps screen: no Music row');
      if (!/zsensors/.test(apps)) fail('apps screen: no Sensors row');
      if (/zsettings/.test(apps)) fail('apps screen: Settings should be the header gear, not a row');
      { const gx = room.uiGuiXml(), ap = gx.slice(gx.indexOf('id="zapps"'), gx.indexOf('id="zapps_live"')), hm = gx.slice(gx.indexOf('id="zhome"'), gx.indexOf('id="zhome_live"'));
        if (!/icoChar="#e06d"/.test(ap) || !/ChangeScreen\('zsettings'/.test(ap)) fail('apps screen: no gear to Settings in its header');
        if (/#e06d/.test(hm)) fail('rooms screen: should have no gear');
        console.log('Apps: Settings is the gear at the top right; Rooms has none'); }
      { const zs = room.asRemote('10.0.1.104', () => room.screenContent('zliving_tv0_m0'));
        if (!/zliving_tv0_m0_z/.test(zs)) fail('zone 2: the Living Room sound mode screen does not open Zone 2');
        if (!/zkitchen_tv0_m0_z/.test(room.asRemote('10.0.1.105', () => room.screenContent('zkitchen_tv0_m0')))) fail('zone 2: the Kitchen TV sound output screen does not open Zone 2');
        const z2 = room.asRemote('10.0.1.104', () => room.screenContent('zliving_tv0_m0_z'));
        if (!/Same as Zone 1/.test(z2) || !/text="Matrix"|Matrix/.test(z2) || !/zzt\.living-0\.zsrc\.0\.0/.test(z2) || !/text="38"/.test(z2) || !/zliving_tv0_m0_zs/.test(z2)) fail(`zone 2: its screen is wrong: ${z2.slice(0, 300)}`);
        const z2s = room.asRemote('10.0.1.104', () => room.screenContent('zliving_tv0_m0_zs'));
        if (!/All Zone Stereo/.test(z2s) || !/zzt\.living-0\.zsm\.0\.0/.test(z2s)) fail('zone 2: its sound modes are wrong');
        console.log('Zone 2: opened from Living Room sound mode and Kitchen TV sound output; On / Off, mute, volume, 13 sources, 12 sound modes'); }
      { const gar = room.screenContent('zgarage'), roof = room.screenContent('zrooftop');
        if (!/zgarage_p1/.test(gar) || !/zgarage_p2/.test(gar) || !/zrooftop_p0/.test(roof)) fail('speakers: Garage needs Backyard and Garage speaker tiles, Rooftop a Speakers tile');
        const by = room.screenContent('zgarage_p1'), rf = room.screenContent('zrooftop_p0'), gs = room.screenContent('zgarage_p2');
        if (!/zzspk\.garage\.1\.src\.5/.test(by) || !/text="37"/.test(by) || !/Zone 1: 37/.test(by)) fail(`speakers: the Backyard screen is wrong: ${by.slice(0, 300)}`);
        if (!/On: Source 2/.test(rf) || !/text="53"/.test(rf)) fail('speakers: the Rooftop screen is wrong');
        if (!/>?Off|text="Off"/.test(gs) || !/Zone 2: off/.test(gs)) fail('speakers: the Garage screen should show off');
        console.log('Speakers: Backyard and Garage under Garage, Rooftop under Rooftop; On / Off, Mute, Volume, 6 sources, 2 zones each'); }
      { const sv = room.screenContent('zservers'), ap = room.screenContent('zapps');
        if (!/zservers'/.test(ap)) fail('servers: no Servers row on Apps');
        for (const k of ['ha', 'nas', 'nvr', 'closets']) if (!new RegExp(`zservers_${k}'`).test(sv)) fail(`servers: no ${k} row`);
        const nas = room.screenContent('zservers_nas'), cl = room.screenContent('zservers_closets'), hum = room.screenContent('zsensors_humidity');
        if (!/text="63%"/.test(nas) || !/8 OK/.test(nas) || !/Hottest 117 F/.test(nas) || !/61\.6 TB used/.test(nas)) fail(`servers: the Synology screen is wrong: ${nas.slice(0, 400)}`);
        if (!/text="97 F"/.test(cl) || !/Hot/.test(cl) || !/Damp/.test(cl)) fail('servers: the closets screen is wrong');
        if (/Server Closet/.test(hum)) fail('servers: the closets are still in Humidity');
        console.log('Servers: on Apps; Home Assistant, Synology, UniFi NVR and the server closets (hot attic, damp garage); closets gone from Humidity'); }
      if (!(apps.indexOf('ztesla') > 0 && apps.indexOf('ztesla') < apps.indexOf('zservers'))) fail('apps screen: Tesla should be just above Servers');
      { const BT = '10.0.9.22', tz = () => room.asRemote(BT, () => room.screenContent('ztesla'));
        room.asRemote(BT, () => { brain.buildOursGui(FAKE, BT); room.uiReset(); });
        const t0 = tz();
        if (!/text="60%"/.test(t0) || !/Charging 11.5 kW/.test(t0) || !/Limit 80%/.test(t0) || !/zztz\.unlock/.test(t0) || !/ztesla_charge/.test(t0)) fail(`tesla: the main screen is wrong: ${t0.slice(0, 300)}`);
        room.asRemote(BT, () => room.uiAction('zztz.unlock'));
        if (!/Press unlock again/i.test(tz()) || !/text="Press again"|Press again/.test(tz())) fail('tesla: one press on Unlock should only arm it');
        const ch = room.asRemote(BT, () => room.screenContent('ztesla_charge')), cl = room.asRemote(BT, () => room.screenContent('ztesla_climate'));
        if (!/Stop charging/.test(ch) || !/text="80%"/.test(ch) || !/zztz\.limit\.up/.test(ch)) fail('tesla: the charging screen is wrong');
        if (!/Turn climate on/.test(cl) || !/text="71 F"/.test(cl) || !/zztz\.sel\.seatL/.test(cl)) fail(`tesla: the climate screen is wrong: ${cl.slice(0, 300)}`);
        console.log('Tesla: above Settings; battery, charging and state; nine controls, unlock / frunk / tonneau / port / vents take two presses; Charging and Climate screens'); }
      { const B9 = '10.0.9.21', setc = () => room.asRemote(B9, () => room.screenContent('zsettings'));
        room.asRemote(B9, () => { brain.buildOursGui(FAKE, B9); room.uiReset(); });
        const s0 = setc();
        if (!/ReloadGUI\(\)/.test(s0) || !/zzset\.theme/.test(s0) || !/zabout/.test(s0)) fail(`settings: rows missing: ${s0.slice(0, 200)}`);
        room.asRemote(B9, () => room.uiAction('zzset.theme'));
        const pics = (x) => [...x.matchAll(/image="neeo\/c\/([0-9a-f]{16})"/g)].map((m) => m[1]).join();
        if (pics(setc()) === pics(s0)) fail('settings: Theme did not change its row');
        room.asRemote(B9, () => room.uiAction('zzset.weather'));
        if (/Partly cloudy/.test(room.asRemote(B9, () => room.screenContent('zhome')))) fail('settings: Weather off still shows the weather on Rooms');
        room.asRemote(B9, () => { room.uiAction('zzset.weather'); room.uiAction('zzset.theme'); room.uiAction('zzset.theme'); }); // back to dark, weather on
        const ab = room.asRemote(B9, () => room.screenContent('zabout'));
        if (!/text="10.0.9.21"/.test(ab)) fail('settings: About lacks the address');
        console.log('Settings: Apps / Settings has Settings; Reload, Dock, Theme (on reload), Weather (at once), Firmware, Problems, About'); }
      { const sen = room.asRemote('10.0.1.103', () => room.screenContent('zsensors')); if (!/zsensors_doors/.test(sen) || !/zsensors_leaks/.test(sen)) fail('sensors: the groups are missing');
        const doors = room.asRemote('10.0.1.103', () => room.screenContent('zsensors_doors'));
        if (!/text="Back Door"/.test(doors) || !/text="Open"/.test(doors) || !/text="Offline"/.test(doors) || !/ago|just now/.test(doors)) fail(`sensors: the doors page is wrong: ${doors.slice(0, 300)}`);
        const temps = room.asRemote('10.0.1.103', () => room.screenContent('zsensors_temps'));
        if (/Thermostat/.test(temps) || /zzsen\.next\.temps/.test(temps) || !/text="79 F"/.test(temps)) fail(`sensors: the temperatures page is wrong: ${temps.slice(0, 400)}`);
        const occ = room.asRemote('10.0.1.103', () => room.screenContent('zsensors_occupancy'));
        if (!/text="Living Room"/.test(occ) || !/text="Occupied"/.test(occ) || !/text="Empty"/.test(occ) || !/2 sensors/.test(occ) || !/text="Driveway"/.test(occ)) fail(`sensors: the occupancy page is wrong: ${occ.slice(0, 300)}`);
        if (room.roomOccupied('living') !== true || room.roomOccupied('kevin') !== false || room.roomOccupied('garage') !== null) fail('sensors: roomOccupied is wrong');
        const hum = room.asRemote('10.0.1.103', () => room.screenContent('zsensors_humidity'));
        if (!/text="Living Room"/.test(hum) || /Server Closet/.test(hum)) fail(`sensors: the humidity page is wrong: ${hum.slice(0, 300)}`);
        if (!/25 - 60%/.test(JSON.stringify(room.asRemote('10.0.1.103', () => room.screenContent('zsensors'))))) { /* the summary is inside a picture: checked through the card list below */ }
        const air = room.asRemote('10.0.1.103', () => room.screenContent('zsensors_air'));
        if (!/text="Upstairs"/.test(air) || !/text="Moderate"/.test(air) || !/CO2 1051 ppm/.test(air) || !/text="Good"/.test(air)) fail(`sensors: the air quality page is wrong: ${air.slice(0, 400)}`);
        console.log('Sensors: Apps has Sensors; four groups with a summary; each sensor with its value and how long ago it changed'); }
      { // Music: the library through Home Assistant's music_assistant actions (faked here), one speaker
        const mus = await import(pathToFileURL(join(tmp, 'src/music.js')));
        const realSend = ha.send.bind(ha), asked = [];
        ha.send = async (m) => {
          if (m.type === 'config_entries/get') return [{ entry_id: 'E1', state: 'loaded', domain: 'music_assistant' }];
          if (m.type === 'call_service' && m.service === 'get_library') { asked.push(m.service_data); return { response: { items: [
            { media_type: 'playlist', uri: 'library://playlist/1', name: 'Road trip', image: 'https://i.scdn.co/image/a' },
            { media_type: 'playlist', uri: 'library://playlist/2', name: '', image: null },
            ...['Sunday Morning', 'Night Drive', 'Focus', 'Throwbacks', 'Rooftop Evenings', 'Workout', 'Dinner Party', 'Rainy Day', 'Fresh Finds'].map((n, k) => ({ media_type: 'playlist', uri: `library://playlist/${10 + k}`, name: n, artists: [{ name: 'Spotify' }], image: `https://i.scdn.co/image/p${k}` }))] } }; }
          return realSend(m);
        };
        try {
          mus.musicReset();
          const B3 = '10.0.1.103';
          const first = room.asRemote(B3, () => room.screenContent('zmusic_playlists'));
          if (!/Loading/.test(first)) fail('music: the first look at a list should say Loading');
          await new Promise((r) => setTimeout(r, 20));
          const list = room.asRemote(B3, () => room.screenContent('zmusic_playlists'));
          if (asked[0]?.config_entry_id !== 'E1' || asked[0]?.media_type !== 'playlist') fail(`music: get_library asked ${JSON.stringify(asked[0])}`);
          if (!/Road trip/.test(list) || /library:\/\/playlist\/2/.test(list) || !/zzmu\.play\.playlists\.0/.test(list) || !/1 \/ 2/.test(list)) fail(`music: the playlist page is wrong: ${list.slice(0, 300)}`);
          if (!mus.musicImages.has('https://i.scdn.co/image/a')) fail('music: a library picture was not allowed');
          room.asRemote(B3, () => room.uiAction('zzmu.next.playlists'));
          if (!/2 \/ 2/.test(room.asRemote(B3, () => room.screenContent('zmusic_playlists')))) fail('music: Next did not page');
          const np = room.asRemote(B3, () => room.screenContent('zmusic'));
          if (!/<button image="neeo\/c\//.test(np)) fail('music: no cover on now playing (entity_picture_local)');
          { const g2 = room.asRemote(B3, () => { brain.buildOursGui(FAKE, B3); return brain.buildOursGui(FAKE, B3); }); const scr = /<screen[^>]*id="zmusic"[\s\S]*?<\/screen>/.exec(g2)?.[0] ?? '';
            if (!/zzmu\.tp\.media_next_track/.test(scr) || !/zzmu\.tp\.media_play_pause/.test(scr)) fail('music: LEFT / RIGHT / OK keys missing on zmusic'); }
          if (!/See Her On The Weekend/.test(np) || !/Playing on Samsung The Frame 65 - VOL 35/.test(np) || !/zmusic_lib/.test(np) || !/width="300" height="300"/.test(np) || !/placeholderText="(pause|play)"/.test(np)) fail(`music: now playing is wrong: ${np.slice(0, 300)}`);
          const lib = room.asRemote(B3, () => room.screenContent('zmusic_lib'));
          if (!/zmusic_playlists/.test(lib) || !/zmusic_artists/.test(lib)) fail('music: the Library screen lacks its tiles');
          console.log('Music: Apps has Music; now playing on the speaker; library lists from Home Assistant (unnamed items left out, 7 a page); covers allowed');
        } finally { ha.send = realSend; }
      }
      console.log('Rooms screen: each listed remote shows its own room beside the weather (.103 Kevin\'s Room, .106 Rooftop)');
      console.log('UI extras: theme kept per remote until its reload, auto reloads once when the sun flips (45 s alone); POWER held opens the menu (rooms\' All Off, remote off)');
    } finally { Date.now = realNow3; process.env.NEEO_THEME = was ?? ''; if (sun) ha.states.set('sun.sun', sun); else ha.states.delete('sun.sun'); room.asRemote(B, () => { brain.buildOursGui(FAKE, B); room.uiReset(); }); }
  }
  { // the brain's name in guidata: Home Assistant's host, so a remote that loses the add-on does not settle on the real brain
    const g = '<update><version tr2version="0.53.8" projectId="p" brainHostname="NEEO-a3e5a2d7"></version><screenContent id="active"/></update>';
    const out = brain.withBrainHostname(g);
    if (!/brainHostname="homeassistant"/.test(out) || !/tr2version="0.53.8" projectId="p"/.test(out)) fail(`brain name: ${out}`);
    const was = process.env.NEEO_REMOTE_HOSTNAME; process.env.NEEO_REMOTE_HOSTNAME = 'bad name!';
    if (!/brainHostname="homeassistant"/.test(brain.withBrainHostname(g))) fail('brain name: a bad NEEO_REMOTE_HOSTNAME was used');
    process.env.NEEO_REMOTE_HOSTNAME = was ?? '';
    if (brain.withBrainHostname('<update></update>') !== '<update></update>') fail('brain name: changed a guidata without <version>');
    console.log('brain name: guidata names homeassistant, not the real brain (a lost add-on does not send the remote to NEEO\'s screens)');
  }
  // MQTT: discovery, states, the action trigger; only the named remote
  const hs = await import(pathToFileURL(join(tmp, 'src/hasensors.js')));
  const pubs = [];
  const fake = { handlers: {}, on(e, f) { this.handlers[e] = f; return this; }, publish(t, p, o) { pubs.push([t, String(p), !!o?.retain]); } };
  await hs.startHaSensors({ env: { NEEO_HA_REMOTES: `${B} Black remote` }, broker: { host: 'broker', port: 1883 }, mqttConnect: () => fake });
  fake.handlers.connect();
  await new Promise((r) => setTimeout(r, 1100));
  hs.feedFor(B).poll(); hs.feedFor(B).action('zzt.kitchen-0.in.0'); hs.feedFor(B).screen('Kitchen: Frame TV');
  await new Promise((r) => setTimeout(r, 1100));
  const topics = pubs.map((p) => p[0]);
  const trig = pubs.find((p) => /device_automation\/neeo_[0-9a-f]{10}\/action\/config$/.test(p[0]));
  const act = pubs.find((p) => /^neeo\/neeo_[0-9a-f]{10}\/action$/.test(p[0]));
  if (!trig || !/"type":"action"/.test(trig[1])) fail('kc2 mqtt: no action device trigger');
  if (!act || act[1] !== 'zzt.kitchen-0.in.0' || act[2]) fail(`kc2 mqtt: action not published (or retained): ${act}`);
  for (const k of ['awake', 'last_key', 'last_action', 'screen', 'docked', 'firmware']) if (!topics.some((t) => new RegExp(`/${k}/config$`).test(t))) fail(`kc2 mqtt: no discovery for ${k}`);
  if (!pubs.some((p) => /\/screen$/.test(p[0]) && p[1] === 'Kitchen: Frame TV')) fail('kc2 mqtt: screen not published');
  if (!pubs.some((p) => /\/firmware$/.test(p[0]) && p[1] === 'kc2')) fail('kc2 mqtt: firmware build not kc2');
  if (hs.feedFor(O)) fail('kc2 mqtt: a remote ha_remotes does not name has a feed');
  console.log(`kc2 mqtt: ${pubs.length} messages (${pubs.filter((p) => p[0].startsWith('homeassistant/')).length} discovery), action trigger and states for ${B} only`);
  console.log('kc2: dock settings in gui_xml per remote; docked screen after two 30 s gaps and 90 s without a key, back on a key; ReloadGUI when the night begins');
}

// ── Front Door keys follow the matrix source on output 3; volume always the Samsung ──
{
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const setSrc = (n) => ha.states.set('select.orei_hdmi_matrix_output_3', { entity_id: 'select.orei_hdmi_matrix_output_3', state: `TV ${9 - n}`, attributes: { input_id: n } });
  const want = [
    [1, 'up', 'DPAD_UP","entity_id":"remote.living_room_google_stream'],
    [2, 'up', 'DPAD_UP","entity_id":"remote.google_tv_streamer'],
    [3, 'ok', 'button.press {"entity_id":"button.magicmirror_restart'],
    [4, 'ok', 'button.press {"entity_id":"button.server_closet_homepage_kiosk_reload_page'],
  ];
  for (const [n, key, w] of want) {
    setSrc(n); logs.length = 0; room.uiAction(`zzk.front-0.${key}`); await pause(150);
    if (!logs.some((l) => l.includes(w))) fail(`front keys: source ${n} ${key} gave ${logs.join(' | ') || 'nothing'}`);
  }
  for (const n of [5, 6, 8]) {
    setSrc(n); logs.length = 0; room.uiAction('zzk.front-0.up'); room.uiAction('zzk.front-0.ok'); await pause(150);
    if (logs.some((l) => l.startsWith('dryrun'))) fail(`front keys: source ${n} sent ${logs.join(' | ')}`);
    logs.length = 0; room.uiAction('zzk.front-0.volup'); await pause(200);
    if (!logs.some((l) => l.includes('samsung50_display'))) fail(`front keys: source ${n} volume gave ${logs.join(' | ') || 'nothing'}`);
  }
  setSrc(5);
  console.log('front keys: follow the matrix source; volume the Samsung');
}

// ── Living Room POWER (Dec 30): goes by the TV. TV on: everything off. TV off (even with the Denon on): the Denon and
// the Google TV on (the Google TV wakes the Samsung over CEC), never the Samsung's own turn_on. A source picked with the
// TV off wakes everything too ──
{
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const put = (id, state) => ha.states.set(id, { ...(ha.states.get(id) ?? { entity_id: id, attributes: {} }), state });
  const tvOn = () => put('media_player.85_qled_tv', 'on');
  put('media_player.85_qled_tv', 'on'); put('media_player.living_room_denon_avr_s970h', 'on'); put('media_player.living_room_google_stream', 'on');
  await pause(3100); // past the power throttle from the dry run
  logs.length = 0; room.uiAction('zzt.living-0.power'); await pause(100);
  const off = logs.find((l) => l.includes('media_player.turn_off'));
  if (!off || !off.includes('85_qled_tv') || !off.includes('living_room_denon_avr_s970h"') || !off.includes('living_room_google_stream')) fail(`living power with the TV on: everything off: ${logs.join(' | ') || 'nothing'}`);
  put('media_player.85_qled_tv', 'off'); put('media_player.living_room_google_stream', 'off'); put('media_player.living_room_denon_avr_s970h', 'off');
  await pause(3100); logs.length = 0; room.uiAction('zzt.living-0.power'); await pause(100);
  const ons = logs.filter((l) => l.includes('media_player.turn_on'));
  if (!ons.some((l) => l.includes('living_room_google_stream')) || !ons.some((l) => l.includes('living_room_denon_avr_s970h"')) || ons.some((l) => l.includes('85_qled_tv'))) fail(`living power with all off: the Google TV and the Denon, not the Samsung: ${logs.join(' | ') || 'nothing'}`);
  tvOn(); room.screenContent('zliving_tv0'); put('media_player.85_qled_tv', 'off'); put('media_player.living_room_denon_avr_s970h', 'on');
  await pause(3100); logs.length = 0; room.uiAction('zzt.living-0.power'); await pause(100);
  if (logs.some((l) => l.includes('media_player.turn_off')) || !logs.some((l) => l.includes('turn_on') && l.includes('living_room_google_stream'))) fail(`living power with only the Denon on: should turn the rest on: ${logs.join(' | ') || 'nothing'}`);
  tvOn(); room.screenContent('zliving_tv0'); put('media_player.85_qled_tv', 'off'); put('media_player.living_room_denon_avr_s970h', 'off');
  await pause(3100); logs.length = 0; room.uiAction('zzm.living-0.1'); await pause(100);
  if (!logs.some((l) => l.includes('turn_on') && l.includes('living_room_google_stream')) || logs.some((l) => l.includes('set_route'))) fail(`Google TV 1 with all off: should wake everything, no route: ${logs.join(' | ') || 'nothing'}`);
  console.log('living power: by the TV (on: all off; off, even with the Denon on: the Denon and the Google TV on); a source with all off wakes everything');
  tvOn(); room.screenContent('zliving_tv0'); put('media_player.living_room_denon_avr_s970h', 'on');
  { // Dec 30: sources first (Google TV 1 and Wall Plate 3 too), Sound mode, the Samsung's and the Denon's screens
    const tvs = room.screenContent('zliving_tv0'), sm = room.screenContent('zliving_tv0_m0');
    if (!/Google TV 1/.test(tvs) || !/Wall Plate 3/.test(tvs) || !/zliving_tv0_s0/.test(tvs) || !/zliving_tv0_s1/.test(tvs) || !/zliving_tv0_m0/.test(tvs) || !/zliving_tv0_m1/.test(tvs)) fail(`living TV screen: ${tvs.slice(0, 300)}`);
    if (!(tvs.indexOf('zliving_tv0_m1') < tvs.indexOf('zliving_tv0_m0'))) fail('living TV screen: Picture mode should come before Sound mode');
    if (!/zzt\.living-0\.vmute/.test(tvs) || !/zzt\.living-0\.b\.0/.test(tvs) || !(tvs.indexOf('zliving_tv0_s1') < tvs.indexOf('zzt.living-0.vmute'))) fail('living TV screen: Zone 1 and Zone 2 buttons should be at the bottom');
    if (!/text="Zone 1"/.test(sm) || !/zzt\.living-0\.vmute/.test(sm)) fail('living sound mode: no Zone 1 row');
    const sam = room.screenContent('zliving_tv0_s0'), den = room.screenContent('zliving_tv0_s1');
    if (!/Denon \(HDMI 1\)/.test(sam) || !/Netflix/.test(sam)) fail('living Samsung screen: not every input');
    if (!/XLR Input/.test(den) || !/Blu-ray/.test(den) || /text="Source"/.test(den)) fail('living Denon screen: not every input (or Source shown)');
    await pause(400); logs.length = 0; room.uiAction('zzk.living-0.denon.up'); await pause(50);
    if (!logs.some((l) => l.includes('denon_marantz_avr.get_command') && l.includes('MNCUP'))) fail(`denon screen UP: ${logs.join(' | ') || 'nothing'}`);
    await pause(200); logs.length = 0; room.uiAction('zzk.living-0.samsung.ok'); await pause(50);
    if (!logs.some((l) => l.includes('remote.send_command') && l.includes('KEY_ENTER') && l.includes('remote.85_qled_tv'))) fail(`samsung screen OK: ${logs.join(' | ') || 'nothing'}`);
    await pause(3100); logs.length = 0; room.uiAction('zzm.living-0.1'); await pause(50);
    if (logs.some((l) => l.includes('set_route')) || !logs.some((l) => l.includes('select_source') && l.includes('Living Room TV'))) fail(`Google TV 1 should pick the Denon's input, not route: ${logs.join(' | ')}`);
    logs.length = 0; room.uiAction('zzm.living-0.8'); await pause(50);
    if (!logs.some((l) => l.includes('set_route') && l.includes('"input_id":8'))) fail(`Wall Plate 3 should route the matrix: ${logs.join(' | ')}`);
    console.log('living TV: sources first (Google TV 1 picks the Denon input, the rest route the matrix), Sound mode with zones 1 and 2, Samsung and Denon screens with every input and their own keys');
  }
}

// ── Frames 65 and 43: on their matrix input (HDMI 1) the keys follow the matrix; VOL stays on the TV ──
{
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const put = (id, state, attributes = {}) => ha.states.set(id, { entity_id: id, state, attributes: { ...(ha.states.get(id)?.attributes ?? {}), ...attributes } });
  const press = async (ref, key) => { logs.length = 0; room.uiAction(`zzk.${ref}.${key}`); await pause(150); return logs.join(' | '); };
  const cases = [
    // [tv ref, media, sensor, TV source, matrix input, key, expected text in the call ('' = no call)]
    ['kevin-0', 'media_player.65_frame_tv', 'select.orei_hdmi_matrix_output_5', 'HDMI 1', 1, 'up', 'DPAD_UP","entity_id":"remote.living_room_google_stream'],
    ['kevin-0', 'media_player.65_frame_tv', 'select.orei_hdmi_matrix_output_5', 'HDMI 1', 2, 'up', 'DPAD_UP","entity_id":"remote.google_tv_streamer'],
    ['kevin-0', 'media_player.65_frame_tv', 'select.orei_hdmi_matrix_output_5', 'HDMI 1', 3, 'ok', 'button.magicmirror_restart'],
    ['kevin-0', 'media_player.65_frame_tv', 'select.orei_hdmi_matrix_output_5', 'HDMI 1', 5, 'up', ''],
    ['kevin-0', 'media_player.65_frame_tv', 'select.orei_hdmi_matrix_output_5', 'HDMI 1', 5, 'volup', 'KEY_VOLUP","entity_id":"remote.65_frame_tv'],
    ['kevin-0', 'media_player.65_frame_tv', 'select.orei_hdmi_matrix_output_5', 'HDMI 2', 1, 'up', 'KEY_UP","entity_id":"remote.65_frame_tv'],
    ['kevin-1', 'media_player.43_frame_tv', 'select.orei_hdmi_matrix_output_6', 'HDMI 1', 2, 'up', 'DPAD_UP","entity_id":"remote.google_tv_streamer'],
    ['kevin-1', 'media_player.43_frame_tv', 'select.orei_hdmi_matrix_output_6', 'HDMI 1', 1, 'volup', 'KEY_VOLUP","entity_id":"remote.43_frame_tv'],
    ['kevin-1', 'media_player.43_frame_tv', 'select.orei_hdmi_matrix_output_6', 'HDMI 2', 2, 'up', 'KEY_UP","entity_id":"remote.43_frame_tv']
  ];
  for (const [ref, media, sensor, src, mi, key, want] of cases) {
    put(media, 'on', { source: src }); put(sensor, `TV ${9 - mi}`, { input_id: mi });
    await pause(130);
    const got = await press(ref, key);
    if (want ? !got.includes(want) : got.includes('dryrun')) fail(`${ref} on ${src}, matrix ${mi}, ${key}: ${got || 'nothing'}`);
  }
  console.log('frames: keys follow the matrix on HDMI 1; VOL stays on the TV');
  // the Living Room TV: matrix output 1 on the Denon's Media Player input; Google TV 1 is the Denon's own input
  // (it feeds matrix input 1 through the Denon's second HDMI out, so the matrix must never route 1 to output 1)
  const DEN = 'media_player.living_room_denon_avr_s970h';
  put('media_player.85_qled_tv', 'on', { source: 'HDMI 1' });
  for (const [den, mi, act, want, not] of [
    ['Videocore', 4, 'zzk.living-0.ok', 'button.server_closet_homepage_kiosk_reload_page', ''],
    ['Videocore', 2, 'zzk.living-0.up', 'DPAD_UP","entity_id":"remote.google_tv_streamer', ''],
    ['Living Room TV', 4, 'zzk.living-0.up', 'DPAD_UP","entity_id":"remote.living_room_google_stream', ''],
    ['Videocore', 4, 'zzk.living-0.volup', DEN, 'remote.'],
    ['Videocore', 4, 'zzm.living-0.1', '"source":"Living Room TV"', 'set_route'],
    ['Living Room TV', 2, 'zzm.living-0.4', '"output_id":1', ''],
    ['Living Room TV', 2, 'zzm.living-0.4', '"source":"Videocore"', ''],
    ['Videocore', 4, 'zzt.living-0.mode.0.1', '"sound_mode":"Dolby Surround","entity_id":"media_player.living_room_denon_avr_s970h', ''],
    ['Videocore', 4, 'zzt.living-0.mcat.0.1', '"option":"Music","entity_id":"select.living_room_denon_avr_s970h_sound_category', ''],
    ['Videocore', 4, 'zzsn.living.900/75', '"value":6,"entity_id":"number.living_room_denon_avr_s970h_subwoofer_volume', ''],
    ['Videocore', 4, 'zzt.living-0.mode.1.3', '"option":"movie","entity_id":"select.living_room_85_samsung_qled_picture_mode', ''],
    ['Videocore', 4, 'zzt.living-0.mtog.0', 'turn_off {"entity_id":"media_player.living_room_denon_avr_s970h_2"', ''],
    ['Videocore', 4, 'zzcv.living.up', '"volume_level":0.32,"entity_id":"media_player.living_room_denon_avr_s970h_2"', ''],
    ['Videocore', 4, 'zzt.living-0.tvin', '"source":"External device with AVR-S970H"', ''],
    ['Videocore', 4, 'zzt.living-0.on', '', 'turn_off'],
    ['Videocore', 4, 'zzk.living-0.mute', '"entity_id":["media_player.living_room_denon_avr_s970h","media_player.living_room_denon_avr_s970h_2"]', ''],
    ['Videocore', 4, 'zzt.living-0.vmute', 'living_room_denon_avr_s970h"}', '"media_player.living_room_denon_avr_s970h_2"]']
  ]) {
    put(DEN, 'on', { source: den }); put('select.orei_hdmi_matrix_output_1', `TV ${9 - mi}`, { input_id: mi }); put('media_player.living_room_denon_avr_s970h_2', 'on', { volume_level: 0.3 }); put('media_player.85_qled_tv', 'on', { source: 'HDMI 1' });
    await pause(130); logs.length = 0; room.uiAction(act); await pause(3100);
    const got = logs.join(' | ');
    if ((want && !got.includes(want)) || (not && got.includes(not))) fail(`living room on ${den}, matrix ${mi}, ${act}: ${got || 'nothing'}`);
  }
  console.log('living room: matrix via the Denon, keys follow it, Google TV 1 never routed; sound category and modes, sub level, picture modes, zone 2, CH volume, On, HDMI 1');
  // the Rooftop WLEDs: effect / palette < >, presets, audio reactive, speed
  for (const [act, want] of [
    ['zzpc.rooftop.21.next', '"effect":"Plasma","entity_id":"light.rooftop_wled_rooftop_outside"'],
    ['zzpc.rooftop.11.prev', '"effect":"Plasma","entity_id":"light.rooftop_wled_rooftop"'], // no effect yet: from the first, back wraps to the last
    ['zzpc.rooftop.22.next', '"option":"Fire","entity_id":"select.rooftop_wled_rooftop_outside_color_palette"'],
    ['zzpo.rooftop.25.1.7', '"option":"merica","entity_id":"select.rooftop_wled_rooftop_outside_preset"'],
    ['zzpl.rooftop.25.2', 'turn_off {"entity_id":"switch.rooftop_wled_rooftop_outside_audio_reactive"}'],
    ['zzsn.rooftop.23/50', '"entity_id":"number.rooftop_wled_rooftop_outside_speed"']
  ]) {
    await pause(300); logs.length = 0; room.uiAction(act); await pause(600);
    const got = logs.join(' | ');
    if (!got.includes(want)) fail(`rooftop ${act}: ${got || 'nothing'}`);
  }
  console.log('rooftop: WLED effect, palette, presets, audio reactive, speed');
  // the Garage: the door opener presses its button; All lights off turns off lights and switches alike
  for (const [act, want] of [
    ['zzg.garage.0', 'button.press {"entity_id":"button.ratgdo1_toggle_door"}'],
    ['zzlt.garage.alloff', 'homeassistant.turn_off {"entity_id":["switch.scene_controller_front_door","switch.scene_controller_backyard","switch.outlet_under_stairs_light"]}'],
    ['zzpt.garage.3', 'homeassistant.turn_on {"entity_id":"light.ratgdo1_light"}']
  ]) {
    await pause(300); logs.length = 0; room.uiAction(act); await pause(600);
    const got = logs.join(' | ');
    if (!got.includes(want)) fail(`garage ${act}: ${got || 'nothing'}`);
  }
  console.log('garage: door button, all off, garage door light');
}

// ── Frame 65 sound / picture mode: a tap selects that option ──
{
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  logs.length = 0; room.uiAction('zzt.kevin-0.mode.0.0'); room.uiAction('zzt.kevin-0.mode.1.3'); await pause(100);
  const got = logs.join(' | ');
  if (!got.includes('select.select_option {"option":"externalstandard","entity_id":"select.kevin_bedroom_65_frame_tv_sound_mode_ip_control"') ||
      !got.includes('select.select_option {"option":"filmmaker_mode","entity_id":"select.kevin_bedroom_65_frame_tv_picture_mode"')) fail(`frame 65 modes: ${got || 'nothing'}`);
  console.log('frame 65 modes: select the option tapped');
}

// the Rooms screen as the black remote sees it (its room on top), and a Music list as filled by the Music check
contents.zhome = room.asRemote('10.0.1.103', () => room.screenContent('zhome'));
contents.zsettings = room.asRemote('10.0.1.103', () => room.screenContent('zsettings')); contents.zabout = room.asRemote('10.0.1.103', () => room.screenContent('zabout')); contents.zapps = room.asRemote('10.0.1.103', () => room.screenContent('zapps')); for (const n of ['ztesla', 'ztesla_charge', 'ztesla_climate', 'zliving_tv0_m0', 'zliving_tv0_m0_z', 'zliving_tv0_m0_zs', 'zkitchen_tv0_m0', 'zgarage', 'zgarage_p1', 'zgarage_p2', 'zrooftop', 'zrooftop_p0', 'zservers', 'zservers_ha', 'zservers_nas', 'zservers_nvr', 'zservers_closets', 'zliving_tv0', 'zliving_tv0_s0', 'zliving_tv0_s1']) contents[n] = room.asRemote('10.0.1.103', () => room.screenContent(n));
room.asRemote('10.0.1.103', () => { room.uiAction('zzmu.prev.playlists'); contents.zmusic_playlists = room.screenContent('zmusic_playlists'); contents.zmusic_lib = room.screenContent('zmusic_lib'); contents.zmusic = room.screenContent('zmusic'); });
// ── preview ──
const cards = await import(pathToFileURL(join(tmp, 'src/cards.js')));
const pics = {};
for (const x of Object.values(contents)) for (const m of x.matchAll(/image="neeo\/c\/([0-9a-f]{16})"/g)) {
  if (pics[m[1]]) continue;
  try { const r = await cards.render(m[1]); pics[m[1]] = 'data:image/png;base64,' + r.png.toString('base64'); if (!r.z?.length) fail(`picture ${m[1]}: no 4ZL`); } catch (e) { fail(`picture ${m[1]}: ${e.message}`); }
}
const fontPx = { small: 16, normal: 23, normallight: 23, large: 32, largelight: 32, xlargelight: 54, symbol: 58, smallsymbol: 30 };
const col = (v) => (v && v.length === 9 ? '#' + v.slice(3) : v);
const ICON = { e00d: 'TV', e071: 'LIGHT', e032: 'TEMP', e08a: 'OPEN', e069: 'FAN', e034: '<', e06d: '\u2699', e016: 'BED', e04e: 'SOFA', e059: 'KITCHEN', e088: 'HOUSE', e05e: 'TREE', e073: 'LAMP', e057: 'ROOM' };
// stand-ins for the remote's own icon font in the preview: the nearest Lucide icon
const LUCIDE = { e00d: 'tv', e071: 'lightbulb', e032: 'thermometer', e08a: 'blinds', e069: 'fan', e016: 'bed-double', e04e: 'sofa', e059: 'cooking-pot', e088: 'house', e05e: 'tree-pine', e028: 'power', e073: 'lamp', e057: 'house' };
const lucideSvg = (code, color) => {
  try {
    const f = join(nm, 'lucide-static/icons', `${LUCIDE[code]}.svg`);
    return readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/width="24"/, 'width="40"').replace(/height="24"/, 'height="40"').replace(/stroke="currentColor"/, `stroke="${color}"`);
  } catch { return null; }
};
let cur = '';
function draw(x) {
  return [...x.matchAll(/<(button|textView|progressBar|scrollBar)\b[^>]*>/g)].map((m) => {
    const a = attrs(m[0]);
    if (/^\[\[/.test(a.value ?? '')) a.value = (varsOf[cur] ?? {})[a.value.slice(2, -2)] ?? 0;
    const box = `left:${a.x}px;top:${a.y}px;width:${a.width}px;height:${a.height}px;`;
    const t = (a.text ?? '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const fs = `font-size:${fontPx[a.font] ?? 16}px;font-weight:${/light/.test(a.font ?? '') || a.font === 'small' ? 300 : 600};`;
    const al = a.alignment === 'Center' ? 'center' : a.alignment === 'Right' ? 'right' : 'left';
    if (m[1] === 'scrollBar') return `<div class="e" style="${box}background:${col(a.inactiveBarColor)}"><div style="height:100%;width:${a.value}%;background:${col(a.barColor)}"></div><div style="position:absolute;left:calc(${a.value}% - 17px);top:-16px;width:35px;height:35px;border-radius:50%;background:#e8e8e8;box-shadow:0 1px 4px #000"></div></div>`;
    if (m[1] === 'progressBar') return `<div class="e" style="${box}background:${col(a.backgroundColor)}"><div style="height:100%;width:${a.value}%;background:${col(a.progressBarColor)}"></div></div>`;
    if (m[1] === 'textView') return `<div class="e t" style="${box}${fs}color:${col(a.textColor)};text-align:${al}">${t}</div>`;
    const pic = a.image && pics[a.image.split('/').pop()];
    if (pic) return `<div class="e" style="${box}background:${col(a.backgroundColor)};border-radius:${a.edgeRadius ?? 0}px"><img src="${pic}" style="display:block;width:100%;height:100%"></div>`;
    const svg = a.icoChar && lucideSvg(a.icoChar.slice(1), col(a.icoColor));
    const ico = a.icoChar ? (svg ? `<div class="ico">${svg}</div>` : `<div class="ico" style="color:${col(a.icoColor)}">${ICON[a.icoChar.slice(1)] ?? a.icoChar}</div>`) : '';
    return `<div class="e b" title="${(a.onClick ?? '').replace(/"/g, '')}" style="${box}${fs}background:${col(a.backgroundColor) ?? 'transparent'};border-radius:${a.edgeRadius ?? 0}px;color:${col(a.textColor)};flex-direction:column;${a.alignment === 'Left' ? 'align-items:flex-start;padding-left:14px;white-space:pre' : ''}">${ico}<span>${t}</span></div>`;
  }).join('');
}
const PT = room.uiTheme(); // the page follows the theme (NEEO_THEME), as the gui_xml's gradient and header do
const titles = Object.fromEntries([...gui.matchAll(/<screen type="Custom" id="(z\w+)"(?:(?!<screen type="Custom")[\s\S])*?<header height="70"><textView[^>]*text="([^"]*)"/g)].map((m) => [m[1], m[2].replace(/&apos;|&#39;/g, "'")]));
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Kevin's Room on the NEEO remote</title><style>
body{background:#111;color:#ddd;font-family:system-ui,sans-serif;margin:24px}h1{font-weight:500;font-size:20px}p{color:#999;max-width:900px}
.wrap{display:flex;flex-wrap:wrap;gap:28px}.rem{width:480px;height:800px;position:relative;border-radius:28px;overflow:hidden;background:linear-gradient(${PT.gradTop},${PT.gradBottom});box-shadow:0 0 0 10px #333}
.sb{height:30px;background:${PT.gradTop}}.hd{height:70px;display:flex;align-items:center;justify-content:center;font-weight:600;font-size:23px;color:${PT.ink0};position:relative}.hd .bk{position:absolute;left:30px;font-size:26px}.hd .gr{position:absolute;right:34px;font-size:28px}
.live{position:absolute;top:100px;left:0;width:480px;height:700px}.e{position:absolute;box-sizing:border-box;overflow:visible}.t{white-space:nowrap;line-height:1.1}
.b{display:flex;align-items:center;justify-content:center;text-align:center}.ico{font-size:13px;letter-spacing:1px;opacity:.85;margin-bottom:4px;font-weight:700}
.cap{font-size:13px;color:#888;margin-top:14px;text-align:center}</style></head><body>
<h1>The remote's screens, rendered from the add-on's own output</h1>
<p>Each panel is 480x800, the remote's screen. Fonts and icons are stand-ins for the remote's built-in ones; the room buttons on Rooms are the add-on's own pictures. Live state is a Home Assistant snapshot from 18 Dec, 17:50.</p>
<div class="wrap">${room.screenNames().map((n) => `<div><div class="rem"><div class="sb"></div><div class="hd">${n === 'zdock' ? '' : n === 'zhome' || n === 'zpower' ? titles[n] ?? n : `<span class="bk">&lsaquo;</span>${titles[n] ?? n}${new RegExp(`id="${n}"[^]*?icoChar="#e06d"[^]*?</header>`).test(gui.slice(gui.indexOf(`id="${n}"`), gui.indexOf(`id="${n}_live"`))) ? '<span class="gr">&#9881;</span>' : ''}`}</div><div class="live">${(cur = n, draw(contents[n]))}</div></div><div class="cap">${n}</div></div>`).join('')}</div></body></html>`;
writeFileSync(join(here, 'preview.html'), html);

console.log(`gui_xml ${gui.length} B; screens ${room.screenNames().join(', ')}; content sizes ${Object.entries(contents).map(([n, x]) => `${n} ${x.length}`).join(', ')}`);
console.log(`actions ${ids.size}; entities missing from snapshot: ${missing.join(', ') || 'none'}`);
console.log(`dry-run calls:\n  ${logs.filter((l) => l.startsWith('dryrun')).map((l) => l.slice(7)).join('\n  ')}`);
// in-place updates: a changed level travels as values, not as the whole screen again
{
  // a light that is already on (a level change, not on / off), in whichever room has one first
  const r0 = ROOMS.find((r) => typeof r.lights?.[0]?.id === 'string' && ha.states.get(r.lights[0].id)?.state === 'on');
  const l0 = r0?.lights[0].id;
  if (l0 && ha.states.get(l0)) {
    await room.uiAction(`zzon.z${r0.key}_lights`);
    room.uiGuidata(); room.uiGuidata();
    const was = ha.states.get(l0); ha.states.set(l0, { ...was, state: 'on', attributes: { ...was.attributes, brightness: 77 } });
    const g = room.uiGuidata();
    if (g.includes('<screenContent')) fail('in-place: a level change re-sent the whole screen');
    if (!/<element key="k\.z[a-z0-9]+_lights\.t\d+">30%<\/element>/.test(g)) fail(`in-place: no text value for the new level: ${g.slice(0, 200)}`);
    ha.states.set(l0, was);
  }
}
// after a restart of the add-on a remote is still on the screen it had open: its matrix buttons light up there
{
  const w = '10.9.9.9', file = join(tmp, 'data/brain/room-current.json');
  room.asRemote(w, () => room.uiAction('zzon.zkevin_tv0'));
  if (JSON.parse(readFileSync(file, 'utf8'))[w] !== 'zkevin_tv0') fail('restart: the open screen is not kept');
  const again = await import(`${pathToFileURL(join(tmp, 'src/room.js'))}?restart`);
  const lit = (n) => {
    ha.states.set('select.orei_hdmi_matrix_output_5', { entity_id: 'select.orei_hdmi_matrix_output_5', state: `TV ${9 - n}`, attributes: { input_id: n } });
    return again.asRemote(w, () => again.uiGuidata());
  };
  const a = lit(4), b = lit(5);
  if (!a.includes('id="zkevin_tv0_live"') || !b.includes('id="zkevin_tv0_live"') || a === b) fail('restart: the matrix buttons do not follow the source on the open screen');
  again.asRemote(w, () => again.uiReset());
  if (JSON.parse(readFileSync(file, 'utf8'))[w] !== 'zhome') fail('restart: a remote that reloads is not back on Rooms');
  console.log('restart: a remote stays on its open screen and its matrix buttons light up');
}
console.log(problems.length ? `PROBLEMS:\n  ${problems.join('\n  ')}` : 'all checks passed');
process.exit(problems.length ? 1 : 0);
