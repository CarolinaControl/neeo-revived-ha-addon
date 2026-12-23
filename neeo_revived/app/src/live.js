// Live camera picture for kc2 (NEEO Revived, Dec 23; the protocol from upstream danieledge/neeo's live.js and
// docs/FIRMWARE-V15.md / V16.md).
//
// kc2 keeps a picture thread on a picture whose address ends in "live": it downloads the same address again and again
// and copies each new frame over the stored picture (same byte size), redrawing only that button, until we answer 204.
//   - each time a camera screen is opened, room.js asks for a session (liveUrl): one address, neeo/live/<n>/<id>.live,
//     for as long as the remote stays on that camera;
//   - the frames: Home Assistant's own camera stream (/api/camera_proxy_stream/<entity>, multipart JPEG, at the rate
//     HA gives it), not upstream's UniFi Protect login and ffmpeg: no new credentials, nothing but HA's token;
//   - each request on the session's address gets the newest frame not yet sent (held up to HOLD_MS for one), cut and
//     scaled to the picture's size, the corners in the page's colours, as "livez": half the detail (each 2 x 2 block
//     one colour), 2 bytes a pixel, a 4ZL of RGB565 (format 2). Every frame of a session in that form, the first too:
//     the remote copies a frame over the stored one only when the byte sizes match;
//   - 204 (the remote's loop ends, its last frame stays on the screen) once the session is over: the remote left the
//     screen, went quiet (no poll for KEEP_MS), no key for IDLE_MS, or the stream failed or stalled.
// Only the remote whose fw_remote entry names kc2 (remotes.js hasLive) gets a live address or frames; session ids are
// random 128-bit. Any other picture request, or any other remote, is unaffected.
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { lz4Block } from './fourzl.js';
import { ha } from './ha.js';
import { hasLive } from './remotes.js';

export const LIVE_W = 448, LIVE_H = 252;
export const LIVE_RE = /^\/neeo\/live\/(\d+)\/([0-9a-f]{32})\.live$/;
const HOLD_MS = 1500;    // a request waits this long for a frame newer than the last one sent
const FIRST_MS = 8000;   // the session's first request waits this long for the stream's first frame
const STALL_MS = 6000;   // no new frame for this long while the remote waits: the stream is broken, the session ends
const KEEP_MS = 10_000;  // no poll for this long (asleep, out of range): the session ends
const IDLE_MS = 120_000; // no key for this long: the session ends (the remote shows the last frame)
const LINGER_MS = 8000;  // the stream stays open this long after a session ends, for a quick return to the screen
const FAIL_MS = 30_000;  // after a failed start or a broken stream: stills for this long before the next try
const MAX_JPEG = 4_000_000;

let log = (l) => console.log('[live]', l);
export const setLiveLog = (f) => { log = f; };
const norm = (ip) => String(ip ?? '').replace(/^::ffff:/, '');

// ── the frame source: HA's multipart JPEG stream ─────────────────────────────────────────────────────────────────────
function startSource(entity) {
  const ac = new AbortController();
  const src = { entity, jpeg: null, seq: 0, at: 0, dead: false, why: '', waiters: new Set(), killT: null, started: Date.now() };
  const wake = () => { for (const w of src.waiters) w(); src.waiters.clear(); };
  const die = (why) => { if (src.dead) return; src.dead = true; src.why = why; wake(); try { ac.abort(); } catch { /* gone */ } };
  src.wake = wake; src.die = die; src.stop = () => { clearTimeout(src.killT); die('stopped'); };
  (async () => {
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
export function liveReset() { L.src?.stop(); L.sess = null; L.src = null; L.failAt = 0; L.why = ''; L.keepAt = 0; }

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
  const s = L.sess, failed = L.failAt && t - L.failAt < FAIL_MS;
  if (!awake) return s && s.entity === entity && s.ip === norm(ip) && !failed ? s.url : null;
  if (failed) return null;
  if (s && !s.over && s.entity === entity && s.ip === norm(ip)) return s.url;
  if (s && !s.over) endSession('another camera');
  if (!L.src || L.src.dead || L.src.entity !== entity) { L.src?.stop(); L.src = startSource(entity); }
  else clearTimeout(L.src.killT);
  const n = ++L.n, id = randomBytes(16).toString('hex');
  L.sess = { id, n, ip: norm(ip), entity, url: `neeo/live/${n % 1000}/${id}.live`, overlay, at: t, frames: 0, lastSeq: 0, firstAt: 0, lastAt: 0, sentAt: 0, bytes: 0, gaps: [], over: null, stats: t };
  L.keepAt = t;
  log(`live ${entity} #${n}: session started for ${norm(ip)} (livez ${LIVE_W} x ${LIVE_H}, 4ZL RGB565)`);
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
const CUT = Math.round(LIVE_H / 0.95) - LIVE_H;
export async function frameOf(jpeg, ov) {
  const { data } = await sharp(jpeg).resize(LIVE_W, LIVE_H + CUT, { fit: 'cover' }).extract({ left: 0, top: CUT, width: LIVE_W, height: LIVE_H })
    .toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return pack565(corners(halfDetail(data), ov));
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
  await waitFrame(src, s.lastSeq, s.frames ? HOLD_MS : FIRST_MS);
  if (!src.dead && src.seq <= s.lastSeq && s.frames) await waitFrame(src, s.lastSeq, STALL_MS - HOLD_MS);
  s = L.sess;
  if (!s || s.id !== id || s.over) return { status: 204, why: s?.id === id ? s.over : 'session replaced' };
  if (src.dead || !src.jpeg || src.seq <= s.lastSeq) {
    const why = src.dead ? src.why : !src.jpeg ? 'no first frame' : 'stream stalled';
    L.failAt = Date.now(); L.why = why;
    endSession(why);
    return { status: 204, why };
  }
  const seq = src.seq, body = await frameOf(src.jpeg, s.overlay);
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
