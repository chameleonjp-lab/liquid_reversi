"use strict";

const FriendRoom = (() => {
  const el = id => document.getElementById(id);
  const dialog = el("friendDialog");
  const busName = "liquid-reversi-friends-v1";
  const retired = new Map(); // IDs only, in this tab, for the invitation lifetime.
  let bus, current, relay, status, shareKey, shareUrl, returnFocus, noticeTimer;
  function translate() {
    for (const n of document.querySelectorAll("[data-friend-text]"))
      n.textContent = CafeTheme.text(n.dataset.friendText);
    el("friendStatus").textContent = status ? Language.t(status) : "";
    el("friendShare").textContent = shareKey ? Language.t(shareKey) : "";
    el("friendCopy").setAttribute("aria-label", Language.t(shareKey || "friendCreate"));
    el("friendClose").textContent = Language.t(current?.host && !current.started ? "friendCancel" : "backHome");
  }
  function show(message, action = null, url = null) {
    status = message;
    shareKey = action;
    shareUrl = url;
    el("friendShare").hidden = !url;
    el("friendCopy").hidden = true;
    el("friendCopy").value = "";
    translate();
    if (!dialog.open) {
      returnFocus = document.activeElement;
      dialog.showModal();
    }
  }
  function closeDialog() {
    dialog.close();
    shareUrl = null;
    el("friendCopy").value = "";
    if (returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
  }
  function remember(s) {
    for (const [id, exp] of retired) if (exp < Date.now()) retired.delete(id);
    if (s.host) retired.set(s.invite.id, s.invite.exp);
  }
  function dispose() {
    const s = current;
    current = null;
    if (!s) return;
    remember(s);
    clearTimeout(s.timer);
    s.abort.abort();
    s.match?.close();
    s.pc?.close();
  }
  function stopRelay() {
    if (!relay) return;
    clearInterval(relay.interval);
    clearTimeout(relay.expiry);
    relay = null;
  }
  function reset() {
    clearTimeout(noticeTimer);
    el("onlineConnectionNote").classList.remove("visible");
    stopRelay();
    dispose();
    closeDialog();
  }
  function fail(s, key) {
    if (current !== s || s.started) return;
    dispose();
    show(key);
  }
  function arm(s, delay, message) {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => fail(s, message), Math.max(0, delay));
  }
  function setup(invite, host) {
    const s = {invite, host, abort:new AbortController(), accepted:false, started:false};
    current = s;
    try {
      if (!BoardView.init()) throw Error();
      const pc = s.pc = new RTCPeerConnection({iceServers:[]});
      function available() {
        return navigator.onLine && s.channel?.readyState === "open" &&
          !["disconnected", "failed", "closed"].includes(pc.iceConnectionState);
      }
      function send(message) {
        if (!available()) return false;
        try { s.channel.send(JSON.stringify(message)); return true; } catch { return false; }
      }
      s.match = createFriendMatch({invite, host, send, available, onStart() {
        s.started = true;
        remember(s);
        clearTimeout(s.timer);
        closeDialog();
      }, onFailure:() => fail(s, "friendFailed")});
      function attach(ch) {
        if (s.channel || ch.label !== "liquid-friend-v1" || current !== s) { ch.close(); return; }
        s.channel = ch;
        ch.onmessage = ({data}) => {
          if (current !== s || typeof data !== "string" || data.length > 24_000) return;
          try { s.match.receive(JSON.parse(data)); } catch { if (!s.started) fail(s, "friendFailed"); else s.match.pause(); }
        };
        ch.onopen = () => {
          if (current !== s) return;
          // The inviter’s existing deadline runs from acceptance, including this handshake.
          if (!host) arm(s, 30_000, "friendFailed");
          s.match.opened();
        };
        ch.onclose = () => {
          if (current !== s) return;
          if (s.started) s.match.pause();
          else fail(s, "friendFailed");
        };
      }
      pc.oniceconnectionstatechange = () => {
        if (current === s && s.started && !available()) s.match.pause();
      };
      if (host) attach(pc.createDataChannel("liquid-friend-v1"));
      else pc.ondatachannel = ({channel}) => attach(channel);
      arm(s, invite.exp - Date.now(), "friendStale");
    } catch { fail(s, "friendFailed"); }
    return s;
  }
  async function prepare(invite, host) {
    if (current || session.gameState !== STATE.HOME) return;
    show("friendPreparing");
    const s = setup(invite, host);
    if (current !== s) return;
    try {
      if (!host) await s.pc.setRemoteDescription({type:"offer", sdp:invite.sdp});
      const sdp = await FriendSignal.gather(s.pc, s.abort.signal);
      if (current !== s) return;
      const url = FriendSignal.link({...invite, type:host ? "offer" : "answer", sdp});
      show(host ? "friendWaitOffer" : "friendWaitAnswer", host ? "friendShareOffer" : "friendShareAnswer", url);
    } catch (e) { fail(s, e.message === "friendStale" ? e.message : "friendFailed"); }
  }
  function create() {
    if (current || relay || session.gameState !== STATE.HOME || session.gameMode !== "online" || OnlineRoom.busy) return;
    LiquidAudio.ensureAudio();
    prepare({v:1, id:crypto.randomUUID(), exp:Date.now() + FriendSignal.lifetime,
      settings:{size:session.boardSize, color:Number(el("friendColor").value), rule:el("friendRule").value}}, true);
  }
  async function accept(s, data, token) {
    if (s.accepted || data.exp !== s.invite.exp || data.exp <= Date.now() ||
        ["size", "color", "rule"].some(k => data.settings[k] !== s.invite.settings[k])) return "friendStale";
    s.accepted = true;
    s.token = token;
    arm(s, 30_000, "friendFailed");
    show("connecting");
    try {
      await s.pc.setRemoteDescription({type:"answer", sdp:data.sdp});
      if (current !== s) return "friendStale";
      s.delivered = true;
      return "friendAccepted";
    } catch { fail(s, "friendInvalid"); return "friendInvalid"; }
  }
  async function onBus({data:m}) {
    if (m?.kind === "receipt") {
      if (relay && m.id === relay.data.id && m.token === relay.token &&
          ["friendAccepted", "friendStale", "friendInvalid"].includes(m.status)) {
        stopRelay();
        show(m.status);
      }
      return;
    }
    if (m?.kind !== "answer" || typeof m.token !== "string" || m.token.length !== 36) return;
    const data = m.data;
    const s = current;
    if (!s?.host || s.invite.id !== data?.id) {
      if (retired.has(data?.id)) bus.postMessage({kind:"receipt", id:data.id, token:m.token, status:"friendStale"});
      return;
    }
    let result;
    try {
      FriendSignal.validate(data);
      if (data.type !== "answer") return;
      if (s.token === m.token) {
        if (!s.delivered) return;
        result = "friendAccepted";
      } else result = await accept(s, data, m.token);
    } catch { result = "friendInvalid"; }
    bus.postMessage({kind:"receipt", id:data.id, token:m.token, status:result});
  }
  function forward(data) {
    stopRelay();
    if (!bus) { show("friendMissing"); return; }
    const r = relay = {data, token:crypto.randomUUID(), until:Date.now() + 12_000};
    function attempt() {
      if (Date.now() >= r.data.exp) { stopRelay(); show("friendStale"); return; }
      if (Date.now() >= r.until) {
        clearInterval(r.interval);
        show("friendMissing");
        r.expiry = setTimeout(() => { if (r === relay) { stopRelay(); show("friendStale"); } }, r.data.exp - Date.now());
        return;
      }
      bus.postMessage({kind:"answer", data:r.data, token:r.token});
    }
    show("connecting");
    r.interval = setInterval(attempt, 400);
    attempt();
  }
  function receive(data) {
    if (!data) return;
    if (current) {
      const owner = current;
      const matches = data.type === "answer" && owner.host && owner.invite.id === data.id;
      if (matches && !owner.accepted) {
        void accept(owner, data, crypto.randomUUID()).then(result => {
          if (result === "friendStale" && current === owner) { status = result; translate(); }
        });
      } else if (!owner.started) {
        status = data.error || "friendStale";
        translate();
      } else {
        const note = el("onlineConnectionNote");
        note.textContent = Language.t(data.error || "friendStale");
        note.classList.add("visible");
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => note.classList.remove("visible"), 4000);
      }
      return;
    }
    if (session.gameState !== STATE.HOME || OnlineRoom.busy) return;
    stopRelay();
    session.gameMode = "online";
    GameUI.refreshHomeSelections();
    if (data.error || retired.has(data.id)) { show(data.error || "friendStale"); return; }
    if (data.type === "answer") forward(data);
    else void prepare(data, false);
  }
  async function share() {
    const url = shareUrl;
    if (!url) return;
    if (navigator.share) {
      try { await navigator.share({url}); return; }
      catch (e) { if (e.name === "AbortError" || url !== shareUrl) return; }
    }
    try {
      await navigator.clipboard.writeText(url);
      if (url === shareUrl) { status = "friendCopied"; translate(); }
    } catch {
      if (url !== shareUrl) return;
      const field = el("friendCopy");
      field.value = url;
      field.hidden = false;
      field.focus();
      field.select();
    }
  }
  function bind() {
    try { bus = new BroadcastChannel(busName); bus.onmessage = onBus; } catch {}
    el("friendCreate").onclick = create;
    el("friendShare").onclick = share;
    el("friendClose").onclick = reset;
    dialog.addEventListener("cancel", e => { e.preventDefault(); reset(); });
    window.addEventListener("hashchange", () => receive(FriendSignal.read()));
    window.addEventListener("offline", () => current?.match?.pause());
    window.addEventListener("pagehide", e => { if (!e.persisted) dispose(); });
  }
  return {bind, receive, reset, translate};
})();
