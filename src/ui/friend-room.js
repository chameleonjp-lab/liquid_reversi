"use strict";

const FriendRoom = (() => {
  const el = id => document.getElementById(id);
  const dialog = el("friendDialog");
  const busName = "liquid-reversi-friends-v1";
  const retired = new Map(); // IDs only, in this tab, for the invitation lifetime.
  let bus, current, relay, status, shareKey, shareUrl, returnFocus, noticeTimer;
  let failedHost, incomingLink, retryOffer, consentTick;
  function translate() {
    for (const n of document.querySelectorAll("[data-friend-text]"))
      n.textContent = CafeTheme.text(n.dataset.friendText);
    el("friendStatus").textContent = status ? Language.t(status) : "";
    el("friendShare").textContent = shareKey ? Language.t(shareKey) : "";
    el("friendCopy").setAttribute("aria-label", Language.t(shareKey || "friendCreate"));
    el("friendRetry").textContent = Language.t(retryOffer ? "friendAgree" : "friendRetry");
    el("friendReply").setAttribute("aria-label", Language.t("friendManual"));
    el("friendClose").textContent = Language.t(current?.host && !current.started ? "friendCancel" : "backHome");
  }
  function show(message, action = null, url = null) {
    status = message;
    shareKey = action;
    shareUrl = url;
    el("friendShare").hidden = !url;
    el("friendOriginal").hidden = !incomingLink;
    el("friendRetry").hidden = !(retryOffer || failedHost);
    el("friendManual").hidden = !(current?.host && !current.accepted && url);
    if (el("friendManual").hidden) {
      el("friendManual").open = false;
      el("friendReply").value = "";
    }
    el("friendCopy").hidden = true;
    el("friendCopy").value = "";
    translate();
    if (!dialog.open) {
      returnFocus = document.activeElement;
      if (el("gameViewport").classList.contains("friend-preview")) dialog.show();
      else dialog.showModal();
    }
  }
  function closeDialog() {
    dialog.close();
    el("friendReply").value = "";
    el("friendManual").open = false;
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
    clearTimeout(s.feedbackTimer);
    s.abort.abort();
    s.match?.close();
    s.pc?.close();
    if (el("gameViewport").classList.contains("friend-preview")) {
      el("gameViewport").classList.remove("friend-preview");
      Match.showHomeScreen();
    }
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
    stopConsentClock();
    failedHost = retryOffer = incomingLink = null;
    dispose();
    closeDialog();
  }
  function fail(s, key) {
    if (current !== s || s.started) return;
    if (s.host && key === "friendFailed") failedHost = s.invite;
    stopConsentClock();
    dispose();
    closeDialog();
    show(key === "friendFailed" && !s.host ? "friendGuestFailed" : key);
  }
  function arm(s, delay, message) {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => fail(s, message), Math.max(0, delay));
  }
  function setup(invite, host) {
    const s = {invite, host, abort:new AbortController(), accepted:false, started:false};
    current = s;
    try {
      if (!window.RTCPeerConnection) { fail(s, "friendUnsupported"); return s; }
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
        clearTimeout(s.feedbackTimer);
        stopConsentClock();
        failedHost = incomingLink = null;
        el("gameViewport").classList.remove("friend-preview");
        closeDialog();
      }, onFailure:() => fail(s, "friendFailed")});
      function attach(ch) {
        if (s.channel || ch.label !== "liquid-friend-v1" || current !== s) { ch.close(); return; }
        s.channel = ch;
        ch.onmessage = ({data}) => {
          if (current !== s || typeof data !== "string" || data.length > 24_000) return;
          try { s.match.receive(JSON.parse(data)); } catch { if (!s.started) fail(s, "friendFailed"); else s.match.pause(); }
        };
        function opened() {
          if (current !== s || s.opened) return;
          // The inviter’s existing deadline runs from acceptance, including this handshake.
          if (!host) arm(s, 30_000, "friendFailed");
          s.opened = true;
          s.match.opened();
        }
        ch.onopen = opened;
        if (ch.readyState === "open") opened();
        ch.onclose = () => {
          if (current !== s) return;
          if (s.started) s.match.pause();
          else fail(s, "friendFailed");
        };
      }
      pc.oniceconnectionstatechange = () => {
        if (current !== s) return;
        if (s.started && !available()) s.match.pause();
        else if (!s.started && pc.iceConnectionState === "failed" && (s.accepted || s.sentAt)) fail(s, "friendFailed");
      };
      if (host) attach(pc.createDataChannel("liquid-friend-v1"));
      else pc.ondatachannel = ({channel}) => attach(channel);
      arm(s, invite.exp - Date.now(), "friendStale");
    } catch { fail(s, "friendFailed"); }
    return s;
  }
  async function prepare(invite, host) {
    if (current || session.gameState !== STATE.HOME) return;
    const s = setup(invite, host);
    if (current !== s) return;
    try {
      if (!host) {
        if (dialog.open) closeDialog();
        el("gameViewport").classList.add("friend-preview");
        s.match.preview();
      }
      show("friendPreparing");
      if (host && invite.retry) watchConsent(invite, true);
      if (!host) await s.pc.setRemoteDescription({type:"offer", sdp:invite.sdp});
      const sdp = await FriendSignal.gather(s.pc, s.abort.signal);
      if (current !== s) return;
      const url = FriendSignal.link({...invite, type:host ? "offer" : "answer", sdp});
      const waiting = host ? (invite.retry ? "friendRetryWait" : "friendWaitOffer") : "friendWaitAnswer";
      if (host && invite.retry && invite.retry.until <= Date.now()) return;
      show(waiting, invite.retry ? (host ? "friendRetryShare" : "friendAgreeShare") :
        (host ? "friendShareOffer" : "friendShareAnswer"), url);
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
    const retry = s.invite.retry;
    if (Boolean(retry) !== Boolean(data.retry) ||
        (retry && (retry.parent !== data.retry.parent || retry.until !== data.retry.until))) return "friendStale";
    stopConsentClock();
    failedHost = null;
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
        if (m.status === "friendAccepted") incomingLink = null;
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
    if (data.type === "offer" && data.retry && current && !current.host && !current.started &&
        data.retry.parent === (current.invite.retry?.parent ?? current.invite.id) &&
        data.id !== current.invite.id && data.exp > current.invite.exp && data.retry.until > Date.now()) reset();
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
    stopConsentClock();
    failedHost = retryOffer = incomingLink = null;
    session.gameMode = "online";
    GameUI.refreshHomeSelections();
    if (data.error || retired.has(data.id)) { show(data.error || "friendStale"); return; }
    incomingLink = FriendSignal.link(data);
    if (data.type === "answer") forward(data);
    else if (data.retry) {
      retryOffer = data;
      show("friendRetryAsk");
      watchConsent(data, false);
    } else void prepare(data, false);
  }
  function stopConsentClock() {
    clearInterval(consentTick);
    el("friendConsentTime").hidden = true;
  }
  function watchConsent(invite, host) {
    stopConsentClock();
    const counter = el("friendConsentTime");
    function tick() {
      const left = Math.max(0, Math.ceil((invite.retry.until - Date.now()) / 1000));
      counter.hidden = false;
      counter.textContent = Language.t("friendConsentTime", {n:left});
      if (left) return;
      stopConsentClock();
      if (host && current?.invite === invite && !current.accepted) {
        // A reply explicitly agreed to in time can still arrive from the messenger.
        failedHost = invite;
        show("friendConsentClosed", null);
        el("friendManual").hidden = false;
      } else if (retryOffer === invite) {
        retryOffer = incomingLink = null;
        show("friendConsentLate");
      }
    }
    consentTick = setInterval(tick, 250);
    tick();
  }
  function retry() {
    if (retryOffer) {
      const data = retryOffer;
      const agreed = Date.now();
      if (agreed < data.retry.until - 30_000 || agreed >= data.retry.until) {
        reset(); show("friendConsentLate"); return;
      }
      reset();
      incomingLink = FriendSignal.link(data);
      void prepare({...data, retry:{...data.retry, agreed}}, false);
    } else if (failedHost) {
      const previous = failedHost;
      reset();
      const now = Date.now();
      void prepare({v:2, id:crypto.randomUUID(), exp:now + FriendSignal.lifetime, settings:previous.settings,
        retry:{parent:previous.retry?.parent ?? previous.id, until:now + 30_000}}, true);
    }
  }
  function checkGuest(s) {
    if (!s || current !== s || s.host || s.started || !s.sentAt) return;
    if (s.pc.iceConnectionState === "failed") { fail(s, "friendFailed"); return; }
    if (Date.now() - s.sentAt >= 30_000) {
      status = "friendUnconfirmed";
      translate();
    }
  }
  function sharedReply(s, sentAt = Date.now()) {
    if (!s || s.host || s.started || current !== s) return;
    if (!s.sentAt) {
      s.sentAt = sentAt;
      s.feedbackTimer = setTimeout(() => checkGuest(s), Math.max(0, s.sentAt + 30_000 - Date.now()));
    }
    checkGuest(s);
  }
  async function copy(url, original) {
    if (!url) return;
    const active = current;
    const stillShown = () => url === (original ? incomingLink : shareUrl);
    try {
      await navigator.clipboard.writeText(url);
      if (stillShown()) {
        status = original ? "friendOriginalCopied" : "friendCopied";
        translate();
        if (!original) sharedReply(active);
      }
    } catch {
      if (!stillShown()) return;
      const field = el("friendCopy");
      field.value = url;
      field.hidden = false;
      field.focus();
      field.select();
    }
  }
  async function share() {
    const url = shareUrl, active = current;
    if (!url) return;
    if (navigator.share) {
      const openedAt = Date.now();
      try {
        await navigator.share({url});
        if (url === shareUrl && active && !active.host) {
          status = "friendSent";
          translate();
          sharedReply(active, openedAt);
        }
        return;
      } catch (e) { if (e.name === "AbortError" || url !== shareUrl) return; }
    }
    await copy(url, false);
  }
  function bind() {
    try { bus = new BroadcastChannel(busName); bus.onmessage = onBus; } catch {}
    el("friendCreate").onclick = create;
    el("friendShare").onclick = share;
    el("friendOriginal").onclick = () => copy(incomingLink, true);
    el("friendRetry").onclick = retry;
    el("friendApply").onclick = () => {
      const field = el("friendReply");
      const data = FriendSignal.readReply(field.value);
      field.value = "";
      receive(data);
    };
    el("friendCopy").addEventListener("copy", () => {
      if (el("friendCopy").value === shareUrl) sharedReply(current);
    });
    function wake() {
      if (document.hidden) return;
      checkGuest(current);
      current?.match?.greet();
    }
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("pageshow", wake);
    el("friendClose").onclick = reset;
    dialog.addEventListener("cancel", e => { e.preventDefault(); reset(); });
    window.addEventListener("hashchange", () => receive(FriendSignal.read()));
    window.addEventListener("offline", () => current?.match?.pause());
    window.addEventListener("pagehide", e => { if (!e.persisted) dispose(); });
  }
  return {bind, receive, reset, translate};
})();
