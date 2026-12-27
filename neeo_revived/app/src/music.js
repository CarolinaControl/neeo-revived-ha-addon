// Dec 26: Music under Apps, through Home Assistant's own music_assistant integration: the library comes from its
// get_library action (return_response), playing from play_media, the player's state from its media_player entity.
// No Music Assistant token needed (the add-on already has Home Assistant's). One speaker for now (NEEO_MUSIC_SPEAKER).
import { ha } from './ha.js';

export const MUSIC_SPEAKER = () => process.env.NEEO_MUSIC_SPEAKER || 'media_player.65_samsung_frame_kevin';

// what the Music screen offers (Kevin's library on 26 Dec: no favourites and no radio yet, so those are left out)
export const MUSIC_CATS = [
  { key: 'recent', name: 'Recently played', q: { media_type: 'track', order_by: 'last_played_desc' } },
  { key: 'playlists', name: 'Playlists', q: { media_type: 'playlist', order_by: 'name' } },
  { key: 'albums', name: 'Albums', q: { media_type: 'album', order_by: 'last_played_desc' } },
  { key: 'artists', name: 'Artists', q: { media_type: 'artist', order_by: 'name' } }
];
const LIMIT = 70, FRESH = 5 * 60_000, RETRY = 30_000;

// Pictures the library named (Spotify's CDN, Music Assistant's own image proxy): cards.js fetches only these
export const musicImages = new Set();

let entryId = null;
async function entry() {
  if (entryId) return entryId;
  const list = await ha.send({ type: 'config_entries/get', domain: 'music_assistant' });
  entryId = (list ?? []).find((e) => e.state === 'loaded')?.entry_id ?? null;
  if (!entryId) throw new Error('the Music Assistant integration is not loaded');
  return entryId;
}

const cache = new Map(); // cat key -> { at, items, err, loading }
let log = () => {};
export function setMusicLog(f) { log = f; }

/** One list for `key`, as far as it is known now; a fetch starts in the background when it is missing or old. */
export function musicList(key, t = Date.now()) {
  const cat = MUSIC_CATS.find((c) => c.key === key);
  if (!cat) return { items: [], err: 'unknown list' };
  const hit = cache.get(key);
  if (!hit?.loading && (!hit || t - hit.at > (hit.err ? RETRY : FRESH))) {
    const next = { at: hit?.at ?? 0, items: hit?.items ?? [], err: null, loading: true };
    cache.set(key, next);
    fetchList(cat).then((items) => cache.set(key, { at: Date.now(), items, err: null, loading: false }),
      (e) => { log(`music ${key}: ${e.message}`); cache.set(key, { at: Date.now(), items: next.items, err: e.message, loading: false }); });
  }
  return cache.get(key);
}

async function fetchList(cat) {
  const r = await ha.send({ type: 'call_service', domain: 'music_assistant', service: 'get_library',
    service_data: { config_entry_id: await entry(), limit: LIMIT, ...cat.q }, return_response: true });
  const items = (r?.response?.items ?? []).filter((it) => it?.uri && String(it.name ?? '').trim()).map((it) => ({
    uri: it.uri, type: it.media_type, name: String(it.name).trim(),
    sub: (it.artists ?? []).map((a) => a?.name).filter(Boolean).join(', '),
    image: typeof it.image === 'string' && /^https?:\/\//.test(it.image) ? it.image : null
  }));
  for (const it of items) if (it.image) musicImages.add(it.image);
  return items;
}

/** The speaker's queue as far as known (shuffle, repeat, what comes next); refreshed in the background when the
 *  song changes or it is 20 s old. */
const queues = new Map(); // speaker -> { at, key, q, loading }
export function musicQueue(speaker = MUSIC_SPEAKER(), key = '', t = Date.now()) {
  const hit = queues.get(speaker);
  if (!hit?.loading && (!hit || hit.key !== key || t - hit.at > 20_000)) {
    queues.set(speaker, { at: hit?.at ?? 0, key, q: hit?.q ?? null, loading: true });
    ha.send({ type: 'call_service', domain: 'music_assistant', service: 'get_queue', target: { entity_id: speaker }, return_response: true })
      .then((r) => {
        const q = r?.response?.[speaker] ?? null, nx = q?.next_item?.media_item;
        for (const u of [q?.current_item?.media_item?.image, nx?.image]) if (typeof u === 'string' && /^https?:\/\//.test(u)) musicImages.add(u);
        queues.set(speaker, { at: Date.now(), key, loading: false, q: q && {
          shuffle: !!q.shuffle_enabled, repeat: q.repeat_mode ?? 'off', count: q.items ?? 0,
          image: q.current_item?.media_item?.image ?? null,
          next: nx ? { name: String(nx.name ?? ''), sub: (nx.artists ?? []).map((x) => x?.name).filter(Boolean).join(', ') } : null } });
      }, (e) => { log(`music queue: ${e.message}`); queues.set(speaker, { at: Date.now(), key, q: hit?.q ?? null, loading: false }); });
  }
  return queues.get(speaker)?.q ?? null;
}

/** Play one item on the speaker (replacing what plays). */
export function musicPlay(item, speaker = MUSIC_SPEAKER()) {
  return ha.call('music_assistant', 'play_media', { media_id: item.uri, media_type: item.type, enqueue: 'replace' }, { entity_id: speaker });
}

/** For tests. */
export function musicReset() { cache.clear(); queues.clear(); entryId = null; musicImages.clear(); }
