// Live camera picture for kc2 (NEEO Revived, Dec 23; the protocol from upstream danieledge/neeo's live.js and
// docs/FIRMWARE-V15.md / V16.md).
//
// kc2 keeps a picture thread on a picture whose address ends in "live": it downloads the same address again and again
// and copies each new frame over the stored picture (same byte size), redrawing only that button, until we answer 204.
//   - each time a camera screen is opened, room.js asks for a session (liveUrl): one address, neeo/live/<n>/<id>.live,
//     for as long as the remote stays on that camera;
//   - the frames (Dec 23, second try): straight from UniFi Protect, as upstream does. With the add-on's protect_host,
//     protect_user and protect_password set (a local View Only user), the add-on signs in, finds the Protect camera of
//     the Home Assistant camera entity by name, and ffmpeg reads that camera's RTSPS stream (Low, else Medium, else
//     High) through a TLS tunnel to the console whose certificate is pinned: protect_fingerprint if set, else the one
//     the console showed the first time (saved in data/brain/protect-pin, logged once; trust on first use). The
//     stream's address works without a login (its alias is the key), so it is never logged.
//     Without Protect (or for a camera Protect does not have), Home Assistant's camera stream through the Supervisor,
//     which did not deliver frames on Dec 23 (the stills stay then);
//   - each request on the session's address gets the newest frame not yet sent (held up to HOLD_MS for one), cut and
//     scaled to the picture's size (live.js LIVE_SIZES: by build), the corners in the page's colours, as "livez" (Dec 26: full detail; was half: each 2 x 2 block
//     one colour), 2 bytes a pixel, a 4ZL of RGB565 (format 2). Every frame of a session in that form, the first too:
//     the remote copies a frame over the stored one only when the byte sizes match;
//   - 204 (the remote's loop ends, its last frame stays on the screen) once the session is over: the remote left the
//     screen, went quiet (no poll for KEEP_MS), no key for IDLE_MS, or the stream failed or stalled.
// Only the remote whose fw_remote entry names kc2 (remotes.js hasLive) gets a live address or frames; session ids are
// random 128-bit. Any other picture request, or any other remote, is unaffected.
import { randomBytes } from 'node:crypto';
import https from 'node:https';
import tls from 'node:tls';
import net from 'node:net';
import { spawn as nodeSpawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { lz4Block } from './fourzl.js';
import { ha } from './ha.js';
import { hasLive, liveMode } from './remotes.js';

export const LIVE_W = 448, LIVE_H = 252;
// Dec 26, after upstream's device tests (23-24 Dec): on a build that copies each frame over the stored picture (kc2:
// v15/v16), a frame above 288 x 216 makes the whole screen wobble (texts doubled, tear bands); one that fits the
// remote's 128 kB picture slot is steady. So kc2 gets 320 x 180 (16:9, 115 kB), kc3 (v20, the frame swapped in, the
// address ends in .swap) the whole 448 x 252. Full detail both (half detail was for the bytes, not the wobble), at
// most MAX_FPS frames a second (the remote's own pace is about that).
export const LIVE_SIZES = { copy: [320, 180], swap: [448, 252] };
export const LIVE_STEADY = 288 * 216;
const MAX_FPS = 3;
export const liveSize = (ip) => { const m = liveMode(ip); return m ? { mode: m, w: LIVE_SIZES[m][0], h: LIVE_SIZES[m][1] } : null; };
export const LIVE_RE = /^\/neeo\/live\/(\d+)\/([0-9a-f]{32})\.(?:live|swap)$/;
const HOLD_MS = 1500;    // a request waits this long for a frame newer than the last one sent
const FIRST_MS = 12_000;   // the session's first request waits this long for the stream's first frame
const STALL_MS = 6000;   // no new frame for this long while the remote waits: the stream is broken, the session ends
const KEEP_MS = 10_000;  // no poll for this long (asleep, out of range): the session ends
const IDLE_MS = 120_000; // no key for this long: the session ends (the remote shows the last frame)
const LINGER_MS = 8000;  // the stream stays open this long after a session ends, for a quick return to the screen
const FAIL_MS = 30_000;  // after a failed start or a broken stream: stills for this long before the next try
const MAX_JPEG = 4_000_000;

let log = (l) => console.log('[live]', l);
export const setLiveLog = (f) => { log = f; };
const norm = (ip) => String(ip ?? '').replace(/^::ffff:/, '');

// ── UniFi Protect (from upstream's live.js, Dec 22 security review: credentials only to a pinned console) ─────────────
const OUT_FPS = 8, CAMS_TTL = 600_000, PIN_FILE = new URL('../data/brain/protect-pin', import.meta.url);
const penv = () => ({ host: (process.env.NEEO_PROTECT_HOST ?? '').trim(), user: process.env.NEEO_PROTECT_USER ?? '', pass: process.env.NEEO_PROTECT_PASSWORD ?? '' });
export const protectConfigured = () => { const e = penv(); return !!(e.host && e.user && e.pass); };
const hex64 = (s) => String(s ?? '').replace(/[^0-9a-f]/gi, '').toUpperCase();
/** The certificate pin: protect_fingerprint, else the saved first-seen one, else '' (the next connection sets it). */
function pinWant() {
  const opt = hex64(process.env.NEEO_PROTECT_FINGERPRINT);
  if (opt) return opt;
  try { return hex64(readFileSync(PIN_FILE, 'utf8')); } catch { return ''; }
}
/** Check a TLS socket's certificate against the pin; with no pin yet, save this one (trust on first use). */
function pinCheck(sock) {
  const got = hex64(sock.getPeerCertificate()?.fingerprint256);
  const want = pinWant();
  if (!got) return 'no certificate';
  if (!want) { try { writeFileSync(PIN_FILE, got + '\n'); } catch { /* data dir */ } log(`live: Protect console certificate pinned on first use: SHA-256 ${got.match(/../g).join(':')}`); return null; }
  if (want.length !== 64) return 'protect_fingerprint is not a SHA-256';
  return got === want ? null : 'not the pinned certificate (nothing sent)';
}
function request(method, url, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const r = https.request({ method, hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, headers, rejectUnauthorized: false, agent: false, timeout: 8000 }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    });
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', reject);
    // headers and body go out only after the handshake, and only to the pinned certificate
    r.on('socket', (sock) => sock.once('secureConnect', () => {
      const bad = pinCheck(sock);
      if (bad) return r.destroy(new Error(`Protect: ${bad}`));
      if (body) r.end(body); else r.end();
    }));
  });
}
let cams = { at: 0, list: null };
/** Protect's cameras: [{ name, alias (Low, else Medium, else High, RTSP on), quality }] (cached CAMS_TTL). */
async function protectCameras() {
  if (cams.list && Date.now() - cams.at < CAMS_TTL) return cams.list;
  const e = penv(), base = `https://${e.host}`;
  const body = JSON.stringify({ username: e.user, password: e.pass, rememberMe: false });
  const li = await request('POST', `${base}/api/auth/login`, { body, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } });
  if (li.status !== 200) throw new Error(`Protect login ${li.status}${li.status === 401 || li.status === 403 ? ' (user name or password)' : ''}`);
  const cookie = (li.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  const csrf = li.headers['x-csrf-token'];
  const r = await request('GET', `${base}/proxy/protect/api/cameras`, { headers: { Cookie: cookie, ...(csrf ? { 'X-CSRF-Token': csrf } : {}) } });
  if (r.status !== 200) throw new Error(`Protect cameras ${r.status}`);
  const list = JSON.parse(r.body.toString('utf8')).map((c) => {
    const ch = (q) => (c.channels ?? []).find((x) => new RegExp(`^${q}$`, 'i').test(x.name ?? '') && x.isRtspEnabled && x.rtspAlias);
    const pick = ch('low') ?? ch('medium') ?? ch('high') ?? null;
    return { name: String(c.name ?? ''), alias: pick ? String(pick.rtspAlias) : null, quality: pick?.name ?? null };
  });
  cams = { at: Date.now(), list };
  log(`live: Protect has ${list.length} cameras (${list.map((c) => `${c.name}${c.alias ? ` ${c.quality}` : ' no RTSP'}`).join(', ')})`);
  return list;
}
const slugc = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
/** The Protect camera of a Home Assistant camera entity: by the entity's name (camera.doorbell_lite_high_resolution_channel
 *  -> doorbell_lite), else by the add-on's own label for it. */
export function matchCamera(entity, name, list) {
  const base = slugc(String(entity).replace(/^camera\./, '')).replace(/_(high|medium|low)(_resolution)?(_channel)?$/, '').replace(/_(insecure|package_camera)$/, '');
  return list.find((c) => slugc(c.name) === base) ?? list.find((c) => name && slugc(c.name) === slugc(name))
    ?? list.find((c) => base.startsWith(slugc(c.name)) || slugc(c.name).startsWith(base)) ?? null;
}
/** A TLS connection to the console's RTSPS port with the pinned certificate, offered to ffmpeg as plain TCP on
 *  127.0.0.1:<random port> for one connection. Nothing is read or written before the certificate has been checked. */
function pinnedTunnel(host, port, { acceptMs = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    const up = tls.connect({ host, port, rejectUnauthorized: false, ...(net.isIP(host) ? {} : { servername: host }) });
    up.pause();
    let srv = null, down = null, tm = null;
    const close = () => { clearTimeout(tm); try { srv?.close(); } catch { /* closed */ } up.destroy(); down?.destroy(); };
    up.once('error', (e) => { close(); reject(new Error(`stream TLS: ${e.message}`)); });
    up.once('secureConnect', () => {
      const bad = pinCheck(up);
      if (bad) { close(); return reject(new Error(`stream: ${bad}`)); }
      srv = net.createServer({ pauseOnConnect: true }, (c) => {
        srv.close(); clearTimeout(tm);
        if (down || !['127.0.0.1', '::ffff:127.0.0.1'].includes(c.remoteAddress)) { c.destroy(); return; }
        down = c;
        c.pipe(up); up.pipe(c);
        c.on('error', close); up.on('error', close); c.on('close', close); up.on('close', close);
        c.resume(); up.resume();
      });
      srv.maxConnections = 1;
      srv.on('error', (e) => { close(); reject(e); });
      srv.listen(0, '127.0.0.1', () => { tm = setTimeout(close, acceptMs); tm.unref?.(); resolve({ port: srv.address().port, close }); });
    });
  });
}
// the top 5 % holds the camera's own date and time: cut, then cover the picture, at OUT_FPS
const filter = (W, H) => `crop=iw:ih*0.95:0:ih*0.05,scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${OUT_FPS}`;
const ffmpegArgs = (url, W, H) => ['-hide_banner', '-nostats', '-loglevel', 'error', '-rtsp_transport', 'tcp', '-i', url, '-an', '-vf', filter(W, H), '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'];
let spawn = nodeSpawn;
export const setLiveSpawn = (f) => { spawn = f ?? nodeSpawn; };

/** A Protect camera as a frame source (raw RGB frames in src.frame), or null when Protect does not have this camera. */
async function protectSource(src, name) {
  const c = matchCamera(src.entity, name, await protectCameras());
  if (!c) return false;
  if (!c.alias) throw new Error(`Protect camera "${c.name}" has no RTSP stream on (Protect: the camera, Settings, Advanced, RTSP)`);
  const t = await pinnedTunnel(new URL(`https://${penv().host}`).hostname, Number(process.env.NEEO_PROTECT_RTSPS_PORT || 7441));
  src.close = t.close;
  if (src.dead) { t.close(); return true; }
  const url = `rtsp://127.0.0.1:${t.port}/${c.alias}?enableSrtp`;
  const p = spawn('ffmpeg', ffmpegArgs(url, src.w, src.h), { stdio: ['ignore', 'pipe', 'pipe'] });
  const FRAME = src.w * src.h * 3;
  src.proc = p;
  let buf = Buffer.alloc(0), err = '';
  p.stdout.on('data', (d) => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    while (buf.length >= FRAME) { src.frame = Buffer.from(buf.subarray(0, FRAME)); src.seq++; src.at = Date.now(); buf = buf.subarray(FRAME); src.wake(); }
  });
  // ffmpeg's errors may quote the stream's address: cut out before anything is logged
  p.stderr.on('data', (d) => { err = (err + d.toString('utf8')).slice(-600); });
  p.on('error', (e) => src.die(`ffmpeg: ${e.message}`));
  p.on('close', (code) => src.die(`ffmpeg ended (${code})${err ? `: ${err.replaceAll(url, '<stream>').replace(/rtsps?:\/\/\S+/g, '<stream>').trim().split('\n').pop()}` : ''}`));
  log(`live ${src.entity}: ffmpeg on Protect "${c.name}" ${c.quality} (pinned TLS)`);
  return true;
}

// ── the frame source: Protect (above), else HA's multipart JPEG stream ────────────────────────────────────────────────
function startSource(entity, name = null, W = LIVE_W, H = LIVE_H) {
  const ac = new AbortController();
  const src = { entity, w: W, h: H, jpeg: null, frame: null, seq: 0, at: 0, dead: false, why: '', waiters: new Set(), killT: null, started: Date.now(), proc: null, close: null };
  const wake = () => { for (const w of src.waiters) w(); src.waiters.clear(); };
  const die = (why) => { if (src.dead) return; src.dead = true; src.why = why; wake(); try { ac.abort(); } catch { /* gone */ } try { src.close?.(); } catch { /* closed */ } try { src.proc?.kill('SIGKILL'); } catch { /* gone */ } };
  src.wake = wake; src.die = die; src.stop = () => { clearTimeout(src.killT); die('stopped'); };
  (async () => {
    if (protectConfigured() && (await protectSource(src, name))) return;
    const r = await ha.openStream(`/api/camera_proxy_stream/${entity}`, ac.signal);
    log(`live ${entity}: stream open (${r.headers.get('content-type')})`);
    let buf = Buffer.alloc(0);
    for await (const chunk of r.body) {
      buf = buf.length ? Buffer.concat([buf, chunk]) : Buffer.from(chunk);
      // each part is a whole JPEG: from its SOI (FF D8) to its EOI (FF D9)
      for (;;) {
        const a = buf.indexOf(Buffer.from([0xff, 0xd8]));
        if (a < 0) { if (buf.length > 64) buf = buf.subarray(-1); break; }
        const b = buf.indexOf(Buffer.from([0xff, 0xd9]), a + 2);
        if (b < 0) { if (a > 0) buf = buf.subarray(a); if (buf.length > MAX_JPEG) throw new Error('a frame over 4 MB'); break; }
        src.jpeg = Buffer.from(buf.subarray(a, b + 2)); src.seq++; src.at = Date.now();
        buf = buf.subarray(b + 2);
        wake();
      }
    }
    throw new Error('stream ended');
  })().catch((e) => die(ac.signal.aborted && src.dead ? src.why : `stream: ${e.message}`));
  return src;
}

// ── sessions (one: one live remote) ───────────────────────────────────────────────────────────────────────────────
const L = { sess: null, n: 0, src: null, keepAt: 0, failAt: 0, why: '' };
export const liveState = () => ({ sess: L.sess && { ...L.sess, overlay: undefined }, src: L.src && { entity: L.src.entity, seq: L.src.seq, dead: L.src.dead, why: L.src.why }, failAt: L.failAt, why: L.why });
export function liveReset() { L.src?.stop(); L.sess = null; L.src = null; L.failAt = 0; L.why = ''; L.keepAt = 0; cams = { at: 0, list: null }; }

function endSession(why) {
  const s = L.sess;
  if (!s || s.over) return;
  s.over = why;
  const st = s.frames ? ` after ${s.frames} frames in ${((s.lastAt - s.firstAt) / 1000).toFixed(1)} s` : '';
  log(`live ${s.entity} #${s.n}: over (${why})${st}`);
  const src = L.src;
  src?.wake();
  if (src && !src.dead) { clearTimeout(src.killT); src.killT = setTimeout(() => { if (L.src === src && (!L.sess || L.sess.over)) { src.stop(); L.src = null; } }, LINGER_MS); src.killT.unref?.(); }
}
/** May remote `ip` show the live picture now (kc2, no failure in the last FAIL_MS)? */
export const liveReady = (ip, t = Date.now()) => hasLive(ip) && !(L.failAt && t - L.failAt < FAIL_MS);
/**
 * The address of the live picture of `entity` for the screen being built for remote `ip`, or null (stills).
 * overlay = { r, c0, c1 }: the rounded corners' radius and the page's colours behind them (top, bottom).
 * awake false (no key for IDLE_MS): no new session; the one that ended keeps its address (the remote shows its last frame).
 */
export function liveUrl(ip, entity, overlay, { awake = true, t = Date.now() } = {}) {
  if (!entity || !hasLive(ip)) return null;
  const sz = liveSize(ip);
  const s = L.sess, failed = L.failAt && t - L.failAt < FAIL_MS;
  if (!awake) return s && s.entity === entity && s.ip === norm(ip) && !failed ? s.url : null;
  if (failed) return null;
  if (s && !s.over && s.entity === entity && s.ip === norm(ip) && s.mode === sz.mode) return s.url;
  if (s && !s.over) endSession('another camera');
  if (!L.src || L.src.dead || L.src.entity !== entity || L.src.w !== sz.w) { L.src?.stop(); L.src = startSource(entity, overlay?.name ?? null, sz.w, sz.h); }
  else clearTimeout(L.src.killT);
  const n = ++L.n, id = randomBytes(16).toString('hex');
  L.sess = { id, n, ip: norm(ip), entity, mode: sz.mode, w: sz.w, h: sz.h, url: `neeo/live/${n % 1000}/${id}.${sz.mode === 'swap' ? 'swap' : 'live'}`, overlay, at: t, frames: 0, lastSeq: 0, firstAt: 0, lastAt: 0, sentAt: 0, bytes: 0, gaps: [], over: null, stats: t };
  L.keepAt = t;
  log(`live ${entity} #${n}: session started for ${norm(ip)} (${sz.w} x ${sz.h} full detail, 4ZL RGB565, ${sz.mode === 'swap' ? 'swapped in: v20' : 'copied over the stored picture'}, ${MAX_FPS} fps at most)`);
  return L.sess.url;
}
/** Every poll of remote `ip`: the camera on its screen (null: not a camera screen), and its last key. */
export function liveKeep(ip, entity, lastKey, t = Date.now()) {
  const s = L.sess;
  if (!s || s.over || s.ip !== norm(ip)) return;
  if (entity !== s.entity) return endSession('left the screen');
  if (t - lastKey >= IDLE_MS) return endSession('no key for 2 min');
  L.keepAt = t;
}
export const liveIdleMs = IDLE_MS;
const tick = setInterval(() => { const s = L.sess; if (s && !s.over && Date.now() - L.keepAt > KEEP_MS) endSession('no poll: asleep or out of range'); }, 2000);
tick.unref?.();

// ── the picture ────────────────────────────────────────────────────────────────────────────────────────────────────
const hex = (s) => { const m = /^#?([0-9a-f]{6})/i.exec(String(s ?? '')); const v = m ? parseInt(m[1], 16) : 0; return [v >> 16, (v >> 8) & 255, v & 255]; };
/** Outside the rounded rectangle (radius r): the page colour, top to bottom c0 -> c1 (raw RGB, in place). */
export function corners(out, ov, W = LIVE_W, H = LIVE_H) {
  const r = ov?.r ?? 0, c0 = hex(ov?.c0), c1 = hex(ov?.c1);
  if (r <= 0) return out;
  for (let y = 0; y < H; y++) {
    const dy = y < r ? r - y - 0.5 : y >= H - r ? y - (H - r) + 0.5 : -1;
    if (dy < 0) continue;
    const tt = y / (H - 1), col = [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * tt));
    for (let x = 0; x < r; x++) {
      const dx = r - x - 0.5, d = Math.hypot(dx, dy) - r;
      if (d <= -0.5) continue;
      const a = Math.min(1, d + 0.5);
      for (const xx of [x, W - 1 - x]) { const j = (y * W + xx) * 3; for (let k = 0; k < 3; k++) out[j + k] = Math.round(col[k] * a + out[j + k] * (1 - a)); }
    }
  }
  return out;
}
/** livez: half the detail, each 2 x 2 block one colour (their average); LZ4 then finds every odd row in the row above. */
export function halfDetail(frame, W = LIVE_W, H = LIVE_H) {
  const out = Buffer.allocUnsafe(W * H * 3), row = W * 3;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    const a = (y * W + x) * 3;
    for (let k = 0; k < 3; k++) {
      const v = (frame[a + k] + frame[a + 3 + k] + frame[a + row + k] + frame[a + row + 3 + k] + 2) >> 2;
      out[a + k] = out[a + 3 + k] = out[a + row + k] = out[a + row + 3 + k] = v;
    }
  }
  return out;
}
/** Raw RGB -> a 4ZL of RGB565 (format 2), as upstream's pack4zl(…, 2). */
export function pack565(rgb, W = LIVE_W, H = LIVE_H) {
  const px = Buffer.alloc(W * H * 2);
  for (let i = 0, o = 0; o < px.length; i += 3, o += 2) px.writeUInt16LE(((rgb[i] >> 3) << 11) | ((rgb[i + 1] >> 2) << 5) | (rgb[i + 2] >> 3), o);
  const head = Buffer.alloc(16);
  head.write('4ZL\0', 0, 'latin1'); head.writeUInt16LE(W, 4); head.writeUInt16LE(H, 6); head.writeUInt32LE(px.length, 8);
  head[12] = 1; head[13] = 2;
  return Buffer.concat([head, lz4Block(px, W * 2)]);
}
// the top 5 % holds the camera's own date and time: cut, then cover the picture
export async function frameOf(jpeg, ov, W = LIVE_W, H = LIVE_H) {
  const CUT = Math.round(H / 0.95) - H;
  const { data } = await sharp(jpeg).resize(W, H + CUT, { fit: 'cover' }).extract({ left: 0, top: CUT, width: W, height: H })
    .toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return pack565(corners(data, ov, W, H), W, H);
}
const waitFrame = (src, after, ms) => new Promise((resolve) => {
  if (src.dead || src.seq > after) return resolve();
  const done = () => { clearTimeout(tm); src.waiters.delete(done); resolve(); };
  const tm = setTimeout(done, ms);
  src.waiters.add(done);
});

/** A request for a live address from `from`: { status: 200, body } or { status: 204, why }. */
export async function liveFrame(pathname, { from = null } = {}) {
  const m = LIVE_RE.exec(pathname);
  if (!m) return null;
  const id = m[2], t0 = Date.now();
  let s = L.sess;
  if (!s || s.id !== id || s.over) return { status: 204, why: s?.id === id ? s.over : 'not the current session' };
  if (norm(from) !== s.ip) return { status: 204, why: 'not the remote of this session' };
  const src = L.src;
  if (!src) return { status: 204, why: 'no source' };
  if (s.sentAt) { s.gaps.push(t0 - s.sentAt); if (s.gaps.length > 10) s.gaps.shift(); }
  // at most MAX_FPS: an early request waits out the rest of its turn
  const early = s.sentAt ? s.sentAt + 1000 / MAX_FPS - t0 : 0;
  if (early > 0) await new Promise((r) => setTimeout(r, early));
  await waitFrame(src, s.lastSeq, s.frames ? HOLD_MS : FIRST_MS);
  if (!src.dead && src.seq <= s.lastSeq && s.frames) await waitFrame(src, s.lastSeq, STALL_MS - HOLD_MS);
  s = L.sess;
  if (!s || s.id !== id || s.over) return { status: 204, why: s?.id === id ? s.over : 'session replaced' };
  if (src.dead || !(src.jpeg || src.frame) || src.seq <= s.lastSeq) {
    const why = src.dead ? src.why : !(src.jpeg || src.frame) ? 'no first frame' : 'stream stalled';
    L.failAt = Date.now(); L.why = why;
    endSession(why);
    return { status: 204, why };
  }
  const seq = src.seq, body = src.frame ? pack565(corners(Buffer.from(src.frame), s.overlay, s.w, s.h), s.w, s.h) : await frameOf(src.jpeg, s.overlay, s.w, s.h);
  const t = Date.now();
  if (!s.frames) { s.firstAt = t; log(`live ${s.entity} #${s.n}: first frame ${body.length} B after ${t - s.at} ms`); }
  s.frames++; s.lastSeq = seq; s.lastAt = t; s.bytes += body.length; s.sentAt = t;
  if (s.frames % 20 === 0) {
    const fps = (20 * 1000) / Math.max(1, t - s.stats), gap = s.gaps.length ? Math.round(s.gaps.reduce((a, b) => a + b, 0) / s.gaps.length) : 0;
    log(`live ${s.entity} #${s.n}: ${s.frames} frames, ${fps.toFixed(2)} fps over the last 20, ${Math.round(s.bytes / s.frames)} B a frame, remote ${gap} ms from an answer to its next request`);
    s.stats = t;
  }
  return { status: 200, body, ms: t - t0 };
}
