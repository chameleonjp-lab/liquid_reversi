"use strict";

function createPlayStartBackup(host) {
  if(!('indexedDB' in host))return undefined;
  function open(create){
    return new Promise((resolve,reject)=>{
      const factory=host.indexedDB;
      if(!factory){reject(Error('start backup unavailable'));return;}
      const request=factory.open('chameleonjp-lab:pre-client-start-backup:v1:liquid_reversi');
      let missing=false,blocked=false;
      request.onupgradeneeded=()=>{
        if(!create){missing=true;request.transaction.abort();return;}
        request.result.createObjectStore('receipts');
      };
      request.onblocked=()=>{blocked=true;reject(Error('start backup blocked'));};
      request.onerror=()=>missing?resolve(null):reject(request.error);
      request.onsuccess=()=>{
        if(blocked){request.result.close();return;}
        resolve(request.result);
      };
    });
  }
  async function run(mode,create,apply){
    const db=await open(create);
    if(!db)return undefined;
    try {
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('receipts',mode);
        let value;
        tx.onabort=()=>reject(tx.error??Error('start backup aborted'));
        tx.oncomplete=()=>resolve(value);
        apply(tx.objectStore('receipts'),v=>{value=v;});
      });
    } finally {db.close();}
  }
  return {
    put(id,raw){
      return run('readwrite',true,store=>{
        const old=store.get(id);
        old.onsuccess=()=>{
          if(old.result===undefined)store.add(raw,id);
          else if(old.result!==raw)store.transaction.abort();
        };
      });
    },
    list(){
      return run('readonly',false,(store,result)=>{
        const rows=[],req=store.openCursor();
        req.onsuccess=()=>{
          const c=req.result;
          if(!c){result(rows);return;}
          rows.push([c.key,c.value]);c.continue();
        };
      }).then(rows=>rows??[]);
    },
    read(id){
      return run('readonly',false,(store,result)=>{
        const req=store.get(id);
        req.onsuccess=()=>result(req.result);
      });
    },
    removeIfEqual(id,raw){
      return run('readwrite',false,store=>{
        const old=store.get(id);
        old.onsuccess=()=>{if(old.result===raw)store.delete(id);};
      });
    },
  };
}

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
  const enabled = (location.origin === "https://chameleonjp-lab.github.io" || location.origin === "https://chameleonjp.com");
  // Only local matches switch. Online room IDs and any pending V1 keys keep
  // their original transport. Removing the page attribute stops new V2 starts.
  function dailyCountsAvailable() {
    try {
      return document.currentScript?.dataset?.counts === 'daily-v2' &&
        typeof window.indexedDB?.open === 'function' && !!window.IDBKeyRange;
    } catch { return false; }
  }
  const batchLocalStartsEnabled = dailyCountsAvailable();
  const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const minute = 60_000;
  const pilotModes = new Set(["cpu", "pvp"]);
  let warnedAboutUnknownMode = false;
  const pending = new Map();
  const ingress = new Map();
  const visibleOnDisk = new Set(), unreadableLocal = new Set();
  const backup = enabled ? createPlayStartBackup(window) : undefined;
  const backupRows = new Map(), backupWrites = new Map(), backupConflicts = new Set();
  let backupRead, backupPumpPending = false, backupClosing = false;
  let backupReadFailures = 0, backupRetryAt = 0;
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
      unreadableLocal.clear();
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key === null) continue;
        const map = key.startsWith(prefix) ? pending : key.startsWith(batchPrefix) ? ingress : null;
        if (!map) continue;
        const id = key.slice(map === pending ? prefix.length : batchPrefix.length);
        let stored;
        try { stored = localStorage.getItem(key); }
        catch { unreadableLocal.add(key); report('start_receipt_read_deferred'); continue; }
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
        if (observed.has(previous) || unreadableLocal.has(previous)) continue;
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
    const key = (batch ? batchPrefix : prefix) + id;
    const raw = batch ? JSON.stringify(play) : String(time);
    try {
      localStorage.setItem(key, raw);
      if (localStorage.getItem(key) !== raw) throw new Error("journal readback failed");
      visibleOnDisk.add(key);
    } catch {
      report("storage_write_failed");
      if (backup && !backupWrites.has(key)) {
        backupWrites.set(key, backup.put(key, raw)
          .then(() => backupRows.set(key, raw))
          .catch(() => report("start_backup_write_failed"))
          .finally(() => backupWrites.delete(key)));
      }
    }
    if (batch) try { localStorage.setItem(batchUsedKey, "1"); } catch {}
  }

  async function recoverBackup() {
    backupRead ??= (async () => {
      await Promise.all([...backupWrites.values()]);
      const rows = new Map(await backup.list());
      backupConflicts.clear();
      for (const [key] of backupRows) {
        if (rows.has(key) || visibleOnDisk.has(key)) continue;
        const batch = key.startsWith(batchPrefix);
        (batch ? ingress : pending).delete(key.slice((batch ? batchPrefix : prefix).length));
        backupRows.delete(key);
      }
      for (const [key, raw] of rows) {
        if (typeof key !== "string" || typeof raw !== "string") continue;
        const batch = key.startsWith(batchPrefix);
        if (!batch && !key.startsWith(prefix)) continue;
        const id = key.slice((batch ? batchPrefix : prefix).length);
        if (!uuidV4.test(id)) continue;
        try {
          const play = batch ? JSON.parse(raw) : Number(raw);
          const time = batch ? play?.time : play;
          if (!raw.trim() || !Number.isSafeInteger(time) || time < 0 || (batch && !pilotModes.has(play.mode))) continue;
          const journal = batch ? ingress : pending;
          const current = journal.get(id);
          let onDisk = null;
          let storage;
          try { storage = window.localStorage; } catch {}
          if (storage) {
            try { onDisk = storage.getItem(key); }
            catch {
              backupConflicts.add(key);
              report('start_receipt_read_deferred');
            }
          }
          if ((onDisk !== null && onDisk !== raw) ||
              (current !== undefined && (batch ? JSON.stringify(current) : String(current)) !== raw)) {
            backupConflicts.add(key);
            report("start_backup_identity_conflict"); continue;
          }
          journal.set(id, play);
          backupRows.set(key, raw);
          if (batch) hasUsedBatch = true;
        } catch { report("start_backup_invalid"); }
      }
      backupReadFailures = 0;
      backupRetryAt = 0;
      return true;
    })().catch(() => {
      const waits = [15_000, 30_000, 60_000];
      backupRetryAt = Date.now() + waits[backupReadFailures];
      backupReadFailures = Math.min(backupReadFailures + 1, waits.length - 1);
      report("start_backup_read_failed");
      return false;
    }).finally(() => { backupRead = undefined; });
    return backupRead;
  }

  async function forget(id, batch, expected) {
    const key = (batch ? batchPrefix : prefix) + id;
    const retained = backupRows.get(key);
    if (retained !== undefined) {
      if (retained !== expected) { report("start_backup_identity_conflict"); return false; }
      try { await backup.removeIfEqual(key, retained); backupRows.delete(key); }
      catch { report("start_backup_cleanup_failed"); return false; }
    }
    (batch ? ingress : pending).delete(id);
    try {
      if (localStorage.getItem(key) === expected) localStorage.removeItem(key);
      visibleOnDisk.delete(key);
    } catch {}
    return true;
  }

  function deferLegacy(next) {
    retryState = next;
    try { localStorage.setItem(legacyRetryKey, JSON.stringify(next)); } catch {}
  }

  function canSendLegacy(now, closing) {
    return now >= retryState.due || (closing && retryState.initial === true && retryState.attempts === 0);
  }

  // A ten-second poll can collapse ten seconds of jitter into a single tick.
  // Spread full refusals across minutes, even when Retry-After moves the floor.
  function refusedStartDelay(attempts, serverWait) {
    const minimum = Math.min(12, 2 ** attempts) * minute;
    const ceiling = Math.min(15 * minute, 3 * minimum);
    const floor = Math.max(minimum, serverWait);
    const spread = Math.min(60 * minute - floor, Math.max(minute, ceiling - floor));
    return floor + Math.floor(Math.random() * spread);
  }

  // This is the individual-ID receiver, not the opt-in cumulative v2 pilot.
  // If the list route is absent, use singles on subsequent eligible attempts.
  let listUnavailableUntil = 0;
  async function sendOneLegacy(closing) {
    // Other tabs may already have acknowledged the stored entry. The native
    // v1 endpoint also deduplicates requests that race or lose their response.
    recover();
    const now = Date.now();
    if (navigator.onLine === false || !canSendLegacy(now, closing)) return;
    const group = [];
    for (const [id, startedAt] of [...pending].sort((a, b) => a[1] - b[1])) {
      const key = prefix + id;
      if (backupConflicts.has(key) || unreadableLocal.has(key)) continue;
      if (backupRows.has(key) && await backup.read(key) !== backupRows.get(key)) {
        backupRows.delete(key);
        pending.delete(id);
        continue;
      }
      group.push([id, startedAt]);
      if (now < listUnavailableUntil || group.length === 16) break;
    }
    if (!group.length) return;
    const ids = group.map(([id]) => id.toLowerCase());
    const multiple = group.length > 1;
    let acknowledged = new Set();
    let retrySeconds = 0;
    let allRefused = false;
    // Only the never-attempted initial wait can be shortened on pagehide.
    // Clear the marker synchronously before fetch so no close/reload can
    // bypass either this reservation, the successful cooldown, or backoff.
    const reserved = { attempts: retryState.attempts, due: now + minute };
    deferLegacy(reserved);
    const controller = typeof globalThis.AbortController === "function" ? new globalThis.AbortController() : null;
    let deadlineTimer;
    const deadline = new Promise((_, reject) => {
      deadlineTimer = setTimeout(() => {
        reject(new Error("Legacy start deadline"));
        controller?.abort();
      }, 8000);
    });
    try {
      acknowledged = await Promise.race([deadline, (async () => {
        const response = await fetch(multiple ? endpoint.replace(/_v1$/, "_list_v1") : endpoint, {
          method: "POST",
          headers: {apikey: apiKey, "Content-Type": "application/json"},
          body: JSON.stringify(multiple ? {p_play_ids: ids, p_game_slug: slug}
            : {p_play_id: group[0][0], p_game_slug: slug}),
          credentials: "omit",
          redirect: "error",
          keepalive: true,
          signal: controller?.signal
        });
        const header = response.headers?.get("retry-after") ?? "";
        if (/^\d+$/.test(header)) retrySeconds = Number(header);
        else if (header) retrySeconds = Math.max(0, (Date.parse(header) - Date.now()) / 1000) || 0;
        if (multiple && response.status === 404) listUnavailableUntil = Date.now() + 60 * minute;
        if (!response.ok) {
          allRefused = response.status === 429;
          return new Set();
        }
        const result = await response.json();
        if (!multiple) {
          allRefused = result === false;
          return new Set(result === true ? ids : []);
        }
        if (!Array.isArray(result) || result.length > ids.length ||
            new Set(result).size !== result.length || result.some(id => !ids.includes(id))) {
          report("start_list_invalid");
          return new Set();
        }
        allRefused = result.length === 0;
        return new Set(result);
      })()]);
    } catch {
      // Network/timeout and the v1 boolean false are both ambiguous; keep it.
    } finally {
      clearTimeout(deadlineTimer);
    }
    for (const [id, startedAt] of group) {
      if (acknowledged.has(id.toLowerCase())) await forget(id, false, String(startedAt));
    }
    if (acknowledged.size === new Set(ids).size && !retrySeconds) {
      deferLegacy({ attempts: 0, due: Math.max(reserved.due, Date.now() + minute) });
    } else {
      const attempts = Math.min(8, reserved.attempts + 1);
      const backoff = Math.min(15 * minute, minute * 2 ** (attempts - 1));
      const serverWait = Math.min(3600, retrySeconds) * 1000;
      const wait = allRefused ? refusedStartDelay(attempts, serverWait)
        : Math.max(backoff + Math.floor(Math.random() * 10_000), serverWait);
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
    const drainable = () => [...ingress].filter(([id]) => !backupConflicts.has(batchPrefix + id) && !unreadableLocal.has(batchPrefix + id));
    ingressClosePending ||= closing;
    batchPump = (async () => {
      const batch = await loadBatch();
      let attemptedClose = false;
      do {
        let moved = false;
        // IDB awaits yield to another start. Drain it before the close-time send:
        // the journal is only a backup and localStorage may be unavailable.
        while (drainable().length) {
          for (const [id, {time, mode}] of drainable()) {
            // Both new and existing IDs are durable after record resolves.
            await batch.record(slug, id, time, mode);
            const key = batchPrefix + id;
            if (visibleOnDisk.has(key)) try { localStorage.setItem(batchUsedKey, "1"); } catch {}
            if (!await forget(id, true, JSON.stringify({time, mode}))) throw new Error("Could not clear acknowledged start backup");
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
      } while (drainable().length || ingressClosePending);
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
    if (backup) {
      backupClosing ||= closing;
      if (backupPumpPending) return;
      if (navigator.onLine !== false && Date.now() < backupRetryAt) {
        clearTimeout(timer);
        timer = setTimeout(pump, Math.max(1000, backupRetryAt - Date.now()));
        return;
      }
      backupPumpPending = true;
      void recoverBackup().then(ok => {
        backupPumpPending = false;
        if (!ok) {
          clearTimeout(timer);
          timer = undefined;
          if (navigator.onLine !== false) timer = setTimeout(pump, Math.max(1000, backupRetryAt - Date.now()));
          return;
        }
        const closeRequested = backupClosing;
        backupClosing = false;
        pumpRecovered(closeRequested);
      });
      return;
    }
    pumpRecovered(closing);
  }

  function pumpRecovered(closing) {
    clearTimeout(timer);
    timer = undefined;
    recover();
    void drainLegacy(closing).catch(() => report("legacy_send_deferred"));
    void drainIngress(closing);
    if (!closing) discoverDurableBatch();
    if (!closing && (pending.size || ingress.size || unreadableLocal.size || batchRetryAt > Date.now())) {
      const delay = pending.size || ingress.size || unreadableLocal.size ? 10_000 : Math.max(0, batchRetryAt - Date.now());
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
