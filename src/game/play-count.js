"use strict";

// Counts an actual Liquid Reversi match start without changing game/ranking state.
// Do not enable this after a DB rollback; first switch this flag off, keep the
// batch receiver and previously journaled matches available until they drain.
const LabPlayCount = (() => {
  const slug = "liquid_reversi";
  const prefix = "liquid-reversi:pending-start:";
  const batchPrefix = "liquid-reversi:batch-start:v2:";
  const batchDbName = "chameleonjp-lab-play-start-batch-v2";
  const batchUsedKey = "liquid-reversi:batch-start-used:v2";
  const legacyRetryKey = "liquid-reversi:pending-start-retry:v2";
  const legacyLock = "liquid-reversi:pending-start-lock:v2";
  const endpoint = "https://mlpnjgezrnhdxsxolyzj.supabase.co/rest/v1/rpc/lab_record_play_start_v1";
  const batchEndpoint = endpoint.replace(/_v1$/, "_batch_v1");
  const apiKey = "sb_publishable_drzcy0v97knU6FgjqSgBHw_0A9XPdFM";
  const enabled = location.origin === "https://chameleonjp-lab.github.io";
  // Separate activation PR only after receiver, readers and isolated pilot pass.
  const batchLocalStartsEnabled = false;
  const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const minute = 60_000;
  const pilotModes = new Set(["cpu", "pvp"]);
  let warnedAboutUnknownMode = false;
  const pending = new Map();
  const ingress = new Map();
  const visibleOnDisk = new Set();
  let retryState = { attempts: 0, due: 0 };
  let timer;
  let inFlight = false;
  let batchPromise;
  let batchImportAttempt = 0;
  let batchPump;
  let batchProbe;
  let batchProbeAgain = false;
  let batchRetryAt = 0;
  let batchRetryCount = 0;
  let hasUsedBatch = batchLocalStartsEnabled;

  function report(code) {
    // Make inadequate storage or deployment observable without blocking play.
    window.dispatchEvent(new CustomEvent("lab-play-count-warning", { detail: { code, slug } }));
  }

  function recover() {
    try {
      if (localStorage.getItem(batchUsedKey) === "1") hasUsedBatch = true;
      const observed = new Set();
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key === null) continue;
        const map = key.startsWith(prefix) ? pending : key.startsWith(batchPrefix) ? ingress : null;
        if (!map) continue;
        const id = key.slice(map === pending ? prefix.length : batchPrefix.length);
        const stored = localStorage.getItem(key);
        if (!uuidV4.test(id) || stored === null || !stored.trim()) continue;
        if (map === pending) {
          const time = Number(stored);
          if (Number.isSafeInteger(time) && time >= 0) {
            map.set(id, time);
            observed.add(key);
          }
        } else {
          let play;
          try { play = JSON.parse(stored); } catch {}
          if (Number.isSafeInteger(play?.time) && play.time >= 0 && pilotModes.has(play.mode)) {
            map.set(id, play);
            observed.add(key);
          } else if (!warnedAboutUnknownMode) {
            // An experimental ingress record with a timestamp alone lacks
            // its mode. Preserve it on disk without using either transport.
            warnedAboutUnknownMode = true;
            report("batch_ingress_mode_unknown");
          }
        }
      }
      for (const previous of visibleOnDisk) {
        if (observed.has(previous)) continue;
        const batch = previous.startsWith(batchPrefix);
        (batch ? ingress : pending).delete(previous.slice(batch ? batchPrefix.length : prefix.length));
      }
      visibleOnDisk.clear();
      for (const key of observed) visibleOnDisk.add(key);
      const s = JSON.parse(localStorage.getItem(legacyRetryKey) || "null");
      if (Number.isSafeInteger(s?.attempts) && Number.isSafeInteger(s?.due) &&
          (s.due > retryState.due || (s.due === retryState.due && retryState.initial === true && s.initial !== true))) {
        retryState = s;
      }
    } catch {
      report("storage_read_failed");
    }
  }

  function remember(id, time, mode) {
    const batch = mode !== undefined;
    const play = batch ? {time, mode} : time;
    (batch ? ingress : pending).set(id, play);
    try {
      const key = (batch ? batchPrefix : prefix) + id;
      localStorage.setItem(key, batch ? JSON.stringify(play) : String(time));
      visibleOnDisk.add(key);
      if (batch) localStorage.setItem(batchUsedKey, "1");
    } catch {
      report("storage_write_failed");
    }
  }

  function forget(id, batch) {
    (batch ? ingress : pending).delete(id);
    const key = (batch ? batchPrefix : prefix) + id;
    try { localStorage.removeItem(key); visibleOnDisk.delete(key); } catch {}
  }

  function deferLegacy(next) {
    retryState = next;
    try { localStorage.setItem(legacyRetryKey, JSON.stringify(next)); } catch {}
  }

  function canSendLegacy(now, closing) {
    return now >= retryState.due || (closing && retryState.initial === true && retryState.attempts === 0);
  }

  async function sendOneLegacy(closing) {
    // Other tabs may already have acknowledged the stored entry. The native
    // v1 endpoint also deduplicates requests that race or lose their response.
    recover();
    const now = Date.now();
    if (navigator.onLine === false || !canSendLegacy(now, closing)) return;
    const next = [...pending].sort((a, b) => a[1] - b[1])[0];
    if (!next) return;
    const [id] = next;
    let acknowledged = false;
    let retrySeconds = 0;
    // Only the never-attempted initial wait can be shortened on pagehide.
    // Clear the marker synchronously before fetch so no close/reload can
    // bypass either this reservation, the successful cooldown, or backoff.
    const reserved = { attempts: retryState.attempts, due: now + minute };
    deferLegacy(reserved);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {apikey: apiKey, "Content-Type": "application/json"},
        body: JSON.stringify({p_play_id: id, p_game_slug: slug}),
        credentials: "omit",
        redirect: "error",
        keepalive: true,
        signal: globalThis.AbortSignal?.timeout?.(8000)
      });
      if (response.ok && await response.json() === true) acknowledged = true;
      const header = response.headers?.get("retry-after") ?? "";
      if (/^\d+$/.test(header)) retrySeconds = Number(header);
      else if (header) retrySeconds = Math.max(0, (Date.parse(header) - Date.now()) / 1000) || 0;
    } catch {
      // Network/timeout and the v1 boolean false are both ambiguous; keep it.
    }
    if (acknowledged) {
      forget(id, false);
      deferLegacy({ attempts: 0, due: Math.max(reserved.due, Date.now() + minute) });
    } else {
      const attempts = Math.min(8, reserved.attempts + 1);
      const backoff = Math.min(15 * minute, minute * 2 ** (attempts - 1));
      const wait = Math.max(backoff + Math.floor(Math.random() * 10_000), Math.min(3600, retrySeconds) * 1000);
      deferLegacy({ attempts, due: Date.now() + wait });
    }
  }

  async function drainLegacy(closing) {
    if (inFlight || !pending.size || navigator.onLine === false || !canSendLegacy(Date.now(), closing)) return;
    inFlight = true;
    try {
      if (navigator.locks?.request) {
        await navigator.locks.request(legacyLock, { ifAvailable: true }, lock => lock ? sendOneLegacy(closing) : undefined);
      } else {
        // Older browsers may issue two identical v1 attempts; never count twice.
        await sendOneLegacy(closing);
      }
    } finally {
      inFlight = false;
    }
  }

  function loadBatch() {
    if (!batchPromise) {
      batchPromise = (batchImportAttempt === 0
        ? import("/chameleonjp_lab/play-start-batch.mjs")
        : import("/chameleonjp_lab/play-start-batch.mjs?retry=" + batchImportAttempt))
        .then(m => m.startPlayBatchInBrowser({window, endpoint: batchEndpoint, publishableKey: apiKey, report: ({code}) => report(code)}))
        .catch(err => { batchPromise = undefined; batchImportAttempt++; throw err; });
    }
    return batchPromise;
  }

  async function hasDurableLocalBatch() {
    const storage = window.indexedDB;
    // Avoid creating an empty database merely because someone opened the home screen.
    if (typeof storage?.open !== "function" || !window.IDBKeyRange) return false;
    if (typeof storage.databases === "function") {
      try {
        if (!(await storage.databases()).some(info => info.name === batchDbName)) return false;
      } catch {
        // A failed listing is inconclusive; inspect the known name below.
      }
    }
    return new Promise((resolve, reject) => {
      const open = storage.open(batchDbName);
      let absent = false, blocked = false;
      open.onblocked = () => {
        blocked = true;
        reject(new Error("batch discovery blocked"));
      };
      open.onupgradeneeded = event => {
        // Without databases(), a versionless open discovers a missing DB
        // through this event. Abort creation and treat it as an empty home.
        absent = event.oldVersion === 0;
        open.transaction.abort();
      };
      open.onerror = () => {
        if (absent && open.error?.name === "AbortError") resolve(false);
        else reject(open.error);
      };
      open.onsuccess = () => {
        const db = open.result;
        if (blocked) { db.close(); return; }
        try {
          if (!db.objectStoreNames.contains("buckets")) { db.close(); resolve(false); return; }
          const tx = db.transaction("buckets");
          const lower = JSON.stringify([slug]).slice(0, -1) + ",";
          const cursor = tx.objectStore("buckets").openCursor(window.IDBKeyRange.bound(lower, lower + "\uffff"));
          tx.onabort = () => { db.close(); reject(tx.error); };
          cursor.onsuccess = () => {
            const row = cursor.result?.value;
            if (!row) { db.close(); resolve(false); }
            else if (row.slug === slug && pilotModes.has(row.mode) && !row.terminal &&
                Number.isSafeInteger(row.total) && Number.isSafeInteger(row.ack) && row.ack >= 0 && row.total > row.ack) {
              db.close(); resolve(true);
            } else cursor.result.continue();
          };
        } catch (error) { db.close(); reject(error); }
      };
    });
  }

  function discoverDurableBatch() {
    if (hasUsedBatch || ingress.size) return;
    if (batchProbe) { batchProbeAgain = true; return; }
    batchProbe = hasDurableLocalBatch().then(found => {
      if (found) { hasUsedBatch = true; void drainIngress(); }
    }).catch(() => {
      report("batch_discovery_deferred");
    }).finally(() => {
      // An empty result is only a snapshot; another tab can persist a start later.
      batchProbe = undefined;
      if (batchProbeAgain) { batchProbeAgain = false; discoverDurableBatch(); }
    });
  }

  let ingressClosePending = false;
  async function drainIngress(closing = false) {
    if (batchPump) {
      if (closing) ingressClosePending = true;
      return batchPump;
    }
    if ((!hasUsedBatch && !ingress.size) || Date.now() < batchRetryAt) return;
    ingressClosePending ||= closing;
    batchPump = (async () => {
      const batch = await loadBatch();
      let attemptedClose = false;
      do {
        let moved = false;
        // IDB awaits yield to another start. Drain it before the close-time send:
        // the journal is only a backup and localStorage may be unavailable.
        while (ingress.size) {
          for (const [id, {time, mode}] of [...ingress]) {
            // Both new and existing IDs are durable after record resolves.
            await batch.record(slug, id, time, mode);
            const key = batchPrefix + id;
            if (visibleOnDisk.has(key)) localStorage.setItem(batchUsedKey, "1");
            forget(id, true);
            moved = true;
          }
        }
        const closeRequested = ingressClosePending || attemptedClose;
        ingressClosePending = false;
        // Coalesce duplicate close events. If a new start arrived during
        // an early send, save it too; the shared sender enforces pacing.
        if (closeRequested && (!attemptedClose || moved)) {
          attemptedClose = true;
          await batch.flush(true);
        }
      } while (ingress.size || ingressClosePending);
      batchRetryCount = 0;
      batchRetryAt = 0;
    })().catch(() => {
      batchRetryCount = Math.min(8, batchRetryCount + 1);
      batchRetryAt = Date.now() + Math.min(15 * minute, 15_000 * 2 ** batchRetryCount);
      report("batch_ingress_deferred");
      // A rediscovered outbox may have no legacy record or localStorage journal
      // to keep the ordinary page timer alive after the module fails to load.
      if (timer === undefined) timer = setTimeout(pump, Math.max(0, batchRetryAt - Date.now()));
    }).finally(() => { ingressClosePending = false; batchPump = undefined; });
    return batchPump;
  }

  function pump(closing = false) {
    clearTimeout(timer);
    timer = undefined;
    recover();
    void drainLegacy(closing).catch(() => report("legacy_send_deferred"));
    void drainIngress(closing);
    if (!closing) discoverDurableBatch();
    if (!closing && (pending.size || ingress.size || batchRetryAt > Date.now())) {
      const delay = pending.size || ingress.size ? 10_000 : Math.max(0, batchRetryAt - Date.now());
      timer = setTimeout(pump, delay);
    }
  }

  function queueStart(id, mode) {
    if (typeof id !== "string" || !uuidV4.test(id)) {
      report("start_identity_invalid");
      return;
    }
    const now = Date.now();
    const batch = mode !== undefined;
    if (batch) hasUsedBatch = true;
    const startedAt = batch ? ingress.get(id)?.time ?? now : pending.get(id) ?? now;
    remember(id, startedAt, mode);
    // V1 false can mean temporarily rejected by admission; preserve all valid
    // old IDs and don't import them as new cumulative counts.
    if (!batch && retryState.due === 0) deferLegacy({ attempts: 0, due: now + minute, initial: true });
    pump();
  }

  // OnlineRoom owns this v1 UUID and its existing true-start transition.
  function record(id) {
    if (!enabled) return;
    queueStart(id);
  }

  // Only Match.resetGame reaches this for an actual CPU or same-device start.
  function recordLocal(mode) {
    if (!enabled) return;
    if (!pilotModes.has(mode)) {
      report("local_start_mode_invalid");
      return;
    }
    queueStart(globalThis.crypto?.randomUUID?.(), batchLocalStartsEnabled ? mode : undefined);
  }

  if (enabled) {
    window.addEventListener("online", () => pump());
    // A history restore can happen without a new online notification or reload.
    window.addEventListener("pageshow", event => { if (event.persisted) pump(); });
    window.addEventListener("pagehide", () => pump(true));
    document.addEventListener("visibilitychange", () => pump(document.visibilityState === "hidden"));
    pump();
  }
  return {record,recordLocal};
})();


