"use strict";

// The lab counts one distinct UUID per match, including retries from another tab.
const LabPlayCount = (() => {
  const slug = "liquid_reversi";
  const prefix = "liquid-reversi:pending-start:";
  const endpoint = "https://mlpnjgezrnhdxsxolyzj.supabase.co/rest/v1/rpc/lab_record_play_start_v1";
  const apiKey = "sb_publishable_drzcy0v97knU6FgjqSgBHw_0A9XPdFM";
  const enabled = location.origin === "https://chameleonjp-lab.github.io";
  const pending = new Map();
  const inFlight = new Set();
  const week = 7 * 24 * 60 * 60 * 1000;
  let retryTimer;

  function forget(id) {
    pending.delete(id);
    try { localStorage.removeItem(prefix + id); } catch {}
  }

  async function send(id) {
    if (inFlight.has(id)) return;
    inFlight.add(id);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {apikey: apiKey, "Content-Type": "application/json"},
        body: JSON.stringify({p_play_id: id, p_game_slug: slug}),
        credentials: "omit",
        redirect: "error",
        keepalive: true,
        signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(8000) : undefined
      });
      if (response.ok && await response.json() === true) forget(id);
    } catch {
      // Keep the same match ID until the lab can accept it.
    } finally {
      inFlight.delete(id);
    }
  }

  function flush() {
    clearTimeout(retryTimer);
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(prefix)) pending.set(key.slice(prefix.length), Number(localStorage.getItem(key)));
      }
    } catch {}
    const oldest = [...pending].sort((a, b) => a[1] - b[1]);
    for (const [i, [id, time]] of oldest.entries()) {
      if (!Number.isFinite(time) || Date.now() - time > week || i < oldest.length - 60) forget(id);
    }
    for (const id of [...pending.keys()].slice(0, 6)) void send(id);
    if (pending.size) retryTimer = setTimeout(flush, 30000);
  }

  function record(id) {
    if (!enabled) return;
    id ??= globalThis.crypto?.randomUUID?.();
    if (!id) return;
    const now = Date.now();
    try { localStorage.setItem(prefix + id, String(now)); } catch {}
    pending.set(id, now);
    flush();
  }

  if (enabled) {
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") flush();
    });
    flush();
  }
  return {record};
})();
