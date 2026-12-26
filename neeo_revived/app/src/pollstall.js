// Poll stall (from upstream danieledge/neeo's pollstall.js, 23 Dec; NEEO Revived Dec 26: one watcher a remote).
//
// Upstream saw it on firmware v18, a minute after the remote was woken from the docked screen: the remote stopped asking
// for guidata altogether while its keys kept arriving (UDP). Without polls nothing of ours reaches it: no layout, no
// pictures, no button states, no jumps; nothing the server sends can restart it (the only way to the remote is an
// answer to its own poll). Ten minutes later it rebooted ("SuspendThreads ... [STATEMANAGER] not sleeping").
//
// Every key on our builds (kc1 and later carry upstream's P3) is followed by a poll 0.2 s later, so keys without a
// poll are a sure sign: STALL_KEYS of them, the first STALL_MS ago, and no poll since. Then one line in the log says so
// and what to do on the remote; onStall runs once a stall, onBack when the polls return.
export const STALL_KEYS = 3, STALL_MS = 8000;

export function createPollStall({ now = () => Date.now(), log = () => {}, onStall = () => {}, onBack = () => {} } = {}) {
  let lastPoll = 0, keys = [], stalled = null;
  return {
    /** A guidata poll from the remote. */
    poll(t = now()) {
      if (stalled) {
        const s = stalled; stalled = null;
        log(`poll stall over: the remote polls again, ${Math.round((t - s.lastPoll) / 1000)} s after its last poll (${s.keys} keys meanwhile)`);
        try { onBack(s); } catch { /* only a note */ }
      }
      lastPoll = t; keys = [];
    },
    /** A key or touch from the remote (its TriggerAction ids; the poke is not one: it comes from a poll's answer). */
    action(id, t = now()) {
      if (id === 'zzpoke' || !lastPoll) return;
      if (stalled) { stalled.keys++; return; }
      keys.push(t);
      if (keys.length >= STALL_KEYS && t - keys[0] >= STALL_MS) {
        stalled = { at: t, lastPoll, keys: keys.length, first: keys[0] };
        log(`POLL STALL: ${keys.length} keys in ${Math.round((t - keys[0]) / 1000)} s and no guidata poll for ${Math.round((t - lastPoll) / 1000)} s (each key brings one 0.2 s later): the remote's poll loop has stopped, so none of our screens can change on it. On the remote: hold POWER to restart it`);
        try { onStall(stalled); } catch { /* only a note */ }
      }
    },
    state: () => stalled
  };
}
