"use strict";

const OnlineRoom = (() => {
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  const service = local ? location.protocol + "//" + location.hostname + ":8787" :
    "https://liquid-reversi-online.chameleonjp-lab.workers.dev";
  const el = id => document.getElementById(id);
  const storageKey = "liquid-reversi-seat-v1";
  const dailyLimitKey = "liquid-reversi-daily-limit-until";
  let socket, seat, latest, timer, deadline, pending = false, connected = false;
  let started = false, attempts = 0, listRequest = 0, listController;

  const lastSeatKey = storageKey + "-recent";
  let heartbeat, lastReply = 0, reconnectAt = null;

  let directMove, receipt, recoveryTimer;
  let leaving = false, leaveTimer, listedRoom;
  let dailyLimitUntil = 0, dailyLimitTimer, dailyLimitReturnFocus;

  function dailyLimitActive() {
    return dailyLimitUntil > Date.now();
  }
  function refreshDailyLimitNotice() {
    const active = dailyLimitActive();
    const note = el("onlineDailyLimitNote");
    const date = active ? new Intl.DateTimeFormat(document.documentElement.lang, {
      year:"numeric", month:"short", day:"numeric", hour:"2-digit", minute:"2-digit", timeZoneName:"short",
    }).format(dailyLimitUntil) : "";
    note.textContent = active ? Language.t("onlineDailyLimit", {time:date}) : "";
    el("onlineDailyLimitText").textContent = note.textContent;
    note.classList.toggle("visible", active);
    if (!active) closeDailyLimitDialog();
    el("joinRoomBtn").disabled = Boolean(seat);
    el("createRoomBtn").disabled = active || Boolean(seat);
    el("resumeOnlineBtn").disabled = active;
    if (active) {
      el("randomRoomBtn").disabled = true;
      const colors = el("onlineColorModal");
      const choosingColor = colors.classList.contains("visible");
      colors.classList.remove("visible");
      if (choosingColor && !seat) el("joinRoomBtn").focus();
    }
  }
  function noteDailyLimit(resetAt) {
    const delay = resetAt - Date.now();
    if (!Number.isSafeInteger(resetAt) || !(delay > 0 && delay <= 24 * 60 * 60_000)) return false;
    dailyLimitUntil = resetAt;
    try { localStorage.setItem(dailyLimitKey, String(resetAt)); } catch {}
    clearTimeout(dailyLimitTimer);
    dailyLimitTimer = setTimeout(refreshDailyLimitNotice, delay);
    refreshDailyLimitNotice();
    return true;
  }
  function showDailyLimitDialog() {
    const dialog = el("onlineDailyLimitDialog");
    if (dialog.classList.contains("visible")) return;
    dailyLimitReturnFocus = document.activeElement;
    dialog.classList.add("visible");
    el("onlineDailyLimitClose").focus();
  }
  function closeDailyLimitDialog() {
    const dialog = el("onlineDailyLimitDialog");
    if (!dialog.classList.contains("visible")) return;
    dialog.classList.remove("visible");
    if (dailyLimitReturnFocus?.isConnected) dailyLimitReturnFocus.focus();
    dailyLimitReturnFocus = null;
  }
  function leaveForDailyLimit(resetAt, action) {
    if (!noteDailyLimit(resetAt)) return false;
    // Preserve any previous recovery record before returning to the home screen.
    seat = null;
    Match.returnToHome();
    if (action === "join") showDailyLimitDialog();
    return true;
  }

  function sendControl(message) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }
  const peer = createPeerLink(sendControl, move => {
    if (!move || latest?.phase !== "playing" || latest.color === latest.board.turn ||
        move.index !== latest.board.moveIndex || !Number.isInteger(move.r) || !Number.isInteger(move.c)) return;
    directMove = move;
    applyReceipt();
  });
  function clearDelivery() {
    clearTimeout(recoveryTimer);
    directMove = receipt = null;
  }
  function applyReceipt() {
    if (!receipt || !directMove || !latest) return;
    const {board, tag} = latest;
    const {index, r, c} = directMove;
    if (receipt.state.index !== index + 1 || index !== board.moveIndex ||
        BoardRules.nextMoveTag(tag, r * board.boardSize + c) !== receipt.state.tag) return;
    const move = BoardRules.applyCanonicalMove(board, r, c, board.turn);
    if (!move.ok) return;
    const {state, arrived} = receipt;
    if (state.turnMs != null) state.turnMs = Math.max(0, state.turnMs - (performance.now() - arrived));
    acceptState({...state, board:move.nextState});
  }
  function acceptState(state) {
    clearDelivery();
    if (state.phase === "finished") clearInterval(heartbeat);
    showCountdown(state);
    clearTimeout(deadline);
    attempts = 0;
    connected = true;
    pending = false;
    latest = state;
    seat.code = state.code;
    seat.requestedRule = state.board.ruleMode ?? "standard";
    seat.role = state.role || seat.role || (state.phase === "waiting" ? "host" : null);
    if (state.round && state.round !== seat.round) {
      if (seat.role === "host") {
        // A tab restoring an older round can receive the current round after
        // another tab already saw it. Adopt that tab's receipt (or its cleared
        // queue marker) only for this exact referee round and seat.
        const known = recentSeat();
        if (known?.role === "host" && known.key === seat.key &&
            known.code === state.code && known.round === state.round) {
          seat.pendingPlayId = known.pendingPlayId;
        } else if (seat.round) {
          // The referee gives every match a fresh UUID. For a rematch this
          // gives two restoring host tabs the same receipt even when their
          // shared navigation hint was overwritten or cannot be persisted.
          const matchId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
            .test(state.round) ? state.round.toLowerCase() : null;
          seat.pendingPlayId = matchId ?? seat.pendingPlayId ?? crypto.randomUUID?.();
        }
      }
      seat.round = state.round;
      delete seat.again;
      started = false;
    }
    // Only the host receives the waiting state. The saved ID also covers a tab
    // closed during the wait and reopened after the guest joined.
    if (state.phase === "waiting") seat.pendingPlayId ??= crypto.randomUUID?.();
    if (state.phase !== "waiting" && seat.pendingPlayId) {
      LabPlayCount.record(seat.pendingPlayId);
      delete seat.pendingPlayId;
    }
    saveSeat(seat);
    notice(null);
    session.onlineRoomId = state.code;
    if (state.phase === "waiting") {
      LiquidAudio.stopResultAudio();
      ResultsShare.clear();
      Results.closeBoardReview();
      el("resultModal").classList.remove("visible");
      el("gameHud").classList.remove("visible", "hud-hidden-result");
      el("resultWaitBanner").classList.remove("visible");
      HomeFluid.setVisible(true);
      el("homeScreen").classList.remove("hidden");
      session.gameState = STATE.ONLINE_WAIT;
      GameUI.updateCanvasInteractivity();
      el("onlineColorModal").classList.remove("visible");
      el("onlineWaitRule").hidden = state.board.ruleMode !== "fair";
      el("onlineWaitRoomId").textContent = Language.t("onlineRoomIdLine", {id:state.code});
      el("onlineWaitModal").classList.add("visible");
    } else sync(true);
    peer.setRoom(state.link || null, state.offerer);
  }
  function recentSeat() {
    try {
      const value = JSON.parse(localStorage.getItem(lastSeatKey));
      if (value?.expires > Date.now() && /^\d{4}$/.test(value.code) && /^seat-[a-f0-9]{32}$/.test(value.key)) return value;
    } catch {}
    return null;
  }
  function showCountdown(state) {
    OnlineClock.show(state?.phase, state?.turnMs, state && state.round + ":" + state.board.moveIndex, state?.remainingMs);
  }
  function saveSeat(value) {
    try {
      if (value) {
        sessionStorage.setItem(storageKey, JSON.stringify(value));
        localStorage.setItem(lastSeatKey, JSON.stringify({...value, expires:Date.now() + 135 * 60000}));
      } else {
        sessionStorage.removeItem(storageKey);
        if (seat && recentSeat()?.key === seat.key) localStorage.removeItem(lastSeatKey);
      }
    } catch {}
  }
  function notice(key) {
    for (const id of ["onlineStatusNote", "onlineConnectionNote"]) {
      const node = el(id);
      node.textContent = key ? Language.t(key) : "";
      node.classList.toggle("visible", Boolean(key));
    }
    el("onlineWaitSub").textContent = Language.t(key || "onlineWaitSub");
  }
  function refreshRuleLabels() {
    const fair = el("onlineFairRule").checked;
    el("onlinePickBlackSub").textContent = Language.t(fair ? "fairBlackOrder" : "firstMove");
    el("onlinePickWhiteSub").textContent = Language.t(fair ? "fairWhiteOrder" : "secondMove");
    el("randomRoomBtn").title = listedRoom ? Language.t(listedRoom.ruleMode === "fair" ? "fairRule" : "standardRule") : "";
    el("randomIdLabel").textContent = Language.t(listedRoom?.ruleMode === "fair" ? "fairRule" : "randomIdLabel");
  }
  async function refresh(recheckLimit = false) {
    const id = ++listRequest;
    listController?.abort();
    el("resumeOnlineBtn").hidden = !recentSeat() || Boolean(seat);
    const button = el("randomRoomBtn");
    button.disabled = true;
    listedRoom = null;
    refreshRuleLabels();
    if (dailyLimitActive() && !recheckLimit) {
      el("randomIdValue").textContent = "—";
      return;
    }
    el("randomIdValue").textContent = "…";
    const controller = new AbortController();
    listController = controller;
    // On slow connections the server's limit notice can arrive after eight seconds.
    // A manual refresh still cancels the previous request immediately.
    const timeout = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await fetch(service + "/rooms?rules=1", {cache:"no-store", signal:controller.signal});
      if (response.status === 503) {
        const result = await response.json();
        if (id !== listRequest || seat || session.gameMode !== "online") return;
        if (noteDailyLimit(result.resetAt)) {
          el("randomIdValue").textContent = "—";
          return;
        }
      }
      if (!response.ok) throw Error();
      const rooms = await response.json();
      if (id !== listRequest || seat || session.gameMode !== "online") return;
      listedRoom = rooms.map(room => typeof room === "string" ? {code:room} : room)
        .find(room => /^\d{4}$/.test(room?.code));
      if (recheckLimit && dailyLimitActive()) {
        dailyLimitUntil = 0;
        clearTimeout(dailyLimitTimer);
        try { localStorage.removeItem(dailyLimitKey); } catch {}
        refreshDailyLimitNotice();
      }
      button.disabled = !listedRoom || dailyLimitActive();
      refreshRuleLabels();
      el("randomIdValue").textContent = listedRoom?.code || Language.t("noRooms");
    } catch {
      if (id === listRequest) el("randomIdValue").textContent = Language.t("networkError");
    } finally {
      clearTimeout(timeout);
      if (listController === controller) listController = null;
    }
  }
  function reset() {
    clearDelivery();
    peer.setRoom(null);
    clearTimeout(timer);
    clearTimeout(deadline);
    clearInterval(heartbeat);
    showCountdown(null);
    const old = socket;
    socket = null;
    if (old && old.readyState === WebSocket.OPEN && latest?.phase === "waiting")
      old.send(JSON.stringify({type:"leave"}));
    if (old && old.readyState < WebSocket.CLOSING) old.close();
    saveSeat(null);
    seat = latest = null;
    clearTimeout(leaveTimer);
    leaving = pending = connected = started = false;
    attempts = 0;
    refreshDailyLimitNotice();
    notice(null);
  }
  function canMove() {
    return connected && !pending && !leaving && latest?.phase === "playing" &&
      OnlineClock.hasTime() &&
      latest.color === latest.board.turn && session.canonicalMoveLog.length === latest.board.moveIndex;
  }
  function sync(animate) {
    if (!latest || latest.phase === "waiting") return;
    if (!started) {
      session.boardSize = latest.board.boardSize;
      session.humanColor = latest.color;
      el("onlineColorModal").classList.remove("visible");
      el("onlineWaitModal").classList.remove("visible");
      Match.startGame(latest.board);
      started = true;
    }
    const board = latest.board;
    if (session.gameState === STATE.ANIMATING) return;
    const displayed = session.canonicalMoveLog.length;
    if (animate && board.moveIndex === displayed + 1 && session.gameState === STATE.PLAYING) {
      const move = board.history[displayed];
      if (move.p === session.currentTurn && session.board[move.r * board.boardSize + move.c] < 0) {
        Match.executeMove(move.r, move.c, move.p, session.gameSessionId);
        return;
      }
    }
    if (window.OthellolCore.exportState().hash !== board.hash) {
      window.OthellolCore.syncFromNetworkState(board);
    }
    if ((latest.winner !== null || latest.reason === "abandoned") && session.gameState !== STATE.GAMEOVER) {
      session.surrenderWinner = latest.winner;
      Results.showResultModal();
    }
    GameUI.updateHud();
    GameUI.updateCanvasInteractivity();
  }
  function open(action, query = "") {
    const path = action === "create" && seat.requestedRule === "fair" ? "/fair/create" : "/" + action;
    const address = service.replace(/^http/, "ws") + path + (action === "create" ? query : "/" + seat.code);
    const endpoint = new URL(address);
    endpoint.searchParams.set("presence", "1");
    endpoint.searchParams.set("rules", "1");
    if (action === "join" && seat.requestedRule) endpoint.searchParams.set("expectRule", seat.requestedRule);
    if (action === "resume" && seat.again) endpoint.searchParams.set("again", seat.again);
    if (window.RTCPeerConnection) endpoint.searchParams.set("peer", "1");
    const ws = new WebSocket(endpoint, ["liquid-v1", seat.key]);
    socket = ws;
    reconnectAt = null;
    ws.onopen = () => {
      if (ws !== socket) return;
      lastReply = performance.now();
      clearInterval(heartbeat);
      heartbeat = setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (performance.now() - lastReply > 22000) ws.close(4001, "reconnect");
        else ws.send("ping");
      }, 5000);
    };
    deadline = setTimeout(() => { if (socket === ws && !connected) ws.close(); }, 10000);
    ws.onmessage = event => {
      if (ws !== socket) return;
      lastReply = performance.now();
      if (event.data === "pong") return;
      const state = JSON.parse(event.data);
      if (state.type === "daily-limit" && leaveForDailyLimit(state.resetAt, action)) return;
      if (leaving && state.phase === "finished") {
        Match.returnToHome();
        return;
      }
      if (state.type === "signal") { peer.signal(state); return; }
      if (state.type === "receipt") {
        receipt = {state, arrived:performance.now()};
        clearTimeout(recoveryTimer);
        // The referee and the peer use independent connections. Either can arrive first.
        recoveryTimer = setTimeout(() => sendControl({type:"sync", link:latest?.link}), 500);
        applyReceipt();
      } else {
        const board = state.board;
        const expectedRule = latest ? latest.board.ruleMode ?? "standard" : seat.requestedRule;
        const sameRound = latest && state.round === latest.round;
        if (!BoardRules.validateRoomBoard(board) ||
            (expectedRule && (board.ruleMode ?? "standard") !== expectedRule) ||
            (sameRound && board.ruleMode === "fair" && (board.seed !== latest.board.seed ||
              board.handicapCell.r !== latest.board.handicapCell.r || board.handicapCell.c !== latest.board.handicapCell.c))) {
          ws.close(4004, "rule mismatch");
          return;
        }
        acceptState(state);
      }
    };
    ws.onclose = event => {
      if (ws !== socket) return;
      if (event.code === 4006 && leaveForDailyLimit(Number(event.reason), action)) return;
      if (leaving) { Match.returnToHome(); return; }
      peer.setRoom(null);
      clearDelivery();
      clearTimeout(deadline);
      clearInterval(heartbeat);
      showCountdown(null);
      connected = pending = false;
      GameUI.updateCanvasInteractivity();
      if (latest?.phase === "finished" && !seat.again) return;
      attempts++;
      if (event.code === 4004 || event.code === 4002 || !seat.code || (!latest && action === "join" && attempts > 3)) {
        const message = event.code === 4004 ? "roomUnavailable" : "networkError";
        // Another tab has resumed this seat and owns the shared recovery record.
        if (event.code === 4002) seat = null;
        Match.returnToHome();
        notice(message);
        return;
      }
      notice("connecting");
      // If the initial join reply was lost, the same seat may claim its place again.
      const retry = () => open(action === "join" && !latest ? "join" : "resume");
      reconnectAt = retry;
      timer = setTimeout(retry, Math.min(3000, 500 * 2 ** Math.min(attempts, 3)));
    };
  }
  function begin(action, code, color, requestedRule) {
    if (seat) return;
    if (dailyLimitActive()) {
      if (action === "join") showDailyLimitDialog();
      return;
    }
    if (action === "join" && !/^\d{4}$/.test(code)) { notice("roomIdPlaceholder"); return; }
    if (!BoardView.init()) return;
    LiquidAudio.ensureAudio();
    seat = {code, requestedRule, role:action === "create" ? "host" : "guest", key:"seat-" + Array.from(crypto.getRandomValues(new Uint8Array(16)),
      n => n.toString(16).padStart(2,"0")).join("")};
    if (action === "create") seat.pendingPlayId = crypto.randomUUID?.();
    ++listRequest;
    el("resumeOnlineBtn").hidden = true;
    el("joinRoomBtn").disabled = el("createRoomBtn").disabled = el("randomRoomBtn").disabled = true;
    el("onlineColorModal").classList.remove("visible");
    notice("connecting");
    open(action, "?size=" + session.boardSize + "&color=" + color);
  }
  function bind() {
    window.addEventListener("pageshow", refreshDailyLimitNotice);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refreshDailyLimitNotice();
    });
    window.addEventListener("storage", event => {
      if (event.key === dailyLimitKey) noteDailyLimit(Number(event.newValue));
    });
    el("onlineDailyLimitClose").onclick = closeDailyLimitDialog;
    const dailyLimitDialog = el("onlineDailyLimitDialog");
    dailyLimitDialog.addEventListener("click", e => {
      if (e.target === dailyLimitDialog) closeDailyLimitDialog();
    });
    dailyLimitDialog.addEventListener("keydown", e => {
      if (e.key === "Escape") closeDailyLimitDialog();
      if (e.key === "Tab") e.preventDefault();
    });
    const retryNow = () => {
      if (seat && reconnectAt && socket?.readyState === WebSocket.CLOSED) {
        clearTimeout(timer);
        reconnectAt();
      }
    };
    window.addEventListener("online", retryNow);
    window.addEventListener("offline", () => {
      if (socket?.readyState === WebSocket.OPEN) socket.close(4001, "offline");
    });
    el("resumeOnlineBtn").onclick = () => {
      const saved = recentSeat();
      if (saved && !seat) resume(saved);
    };
    el("roomIdInput").addEventListener("input", e => {
      e.target.value = e.target.value.normalize("NFKC").replace(/[^0-9]/g, "").slice(0,4);
    });
    el("roomIdInput").addEventListener("keydown", e => { if (e.key === "Enter") el("joinRoomBtn").click(); });
    el("createRoomBtn").onclick = () => el("onlineColorModal").classList.add("visible");
    el("onlineFairRule").addEventListener("change", refreshRuleLabels);
    function create(color) {
      begin("create", null, color, el("onlineFairRule").checked ? "fair" : "standard");
    }
    el("onlinePickBlackBtn").onclick = () => create(1);
    el("onlinePickWhiteBtn").onclick = () => create(0);
    el("onlineCancelColorBtn").onclick = () => el("onlineColorModal").classList.remove("visible");
    el("stayRoomBtn").onclick = () => {
      if (!canStay() || seat.again) return;
      seat.again = latest.round;
      saveSeat(seat);
      el("stayRoomBtn").disabled = true;
      connected = false;
      const old = socket;
      open("resume");
      if (old && old.readyState < WebSocket.CLOSING) old.close();
    };
    el("onlineWaitHomeBtn").onclick = Match.returnToHome;
    el("joinRoomBtn").onclick = () => begin("join", el("roomIdInput").value);
    el("randomRoomBtn").onclick = () => {
      if (listedRoom) begin("join", listedRoom.code, undefined, listedRoom.ruleMode ?? "standard");
    };
    el("refreshRandomIdBtn").onclick = () => refresh(true);
  }
  function restore() {
    try { noteDailyLimit(Number(localStorage.getItem(dailyLimitKey))); } catch {}
    if (dailyLimitActive()) return;
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(storageKey)); } catch {}
    if (!saved || !/^\d{4}$/.test(saved.code) || !/^seat-[a-f0-9]{32}$/.test(saved.key)) return;
    resume(saved);
  }
  function resume(saved) {
    seat = {code:saved.code, key:saved.key, requestedRule:saved.requestedRule, pendingPlayId:saved.pendingPlayId, role:saved.role, round:saved.round, again:saved.again};
    ++listRequest;
    el("resumeOnlineBtn").hidden = true;
    el("randomRoomBtn").disabled = true;
    session.gameMode = "online";
    GameUI.refreshHomeSelections();
    el("joinRoomBtn").disabled = el("createRoomBtn").disabled = true;
    notice("connecting");
    open("resume");
  }
  function move(r, c) {
    if (!canMove() || socket.readyState !== WebSocket.OPEN) return;
    pending = true;
    const move = {r, c, index:latest.board.moveIndex};
    const link = peer.send(move);
    if (link) directMove = move;
    sendControl({type:"move", ...move, link});
    GameUI.updateCanvasInteractivity();
  }
  function resign() {
    if (!seat || !["playing", "reconnecting"].includes(latest?.phase)) return;
    if (leaving) return;
    if (seat.role === "guest") {
      if (!connected || socket?.readyState !== WebSocket.OPEN) { Match.returnToHome(); return; }
      // Allow the referee to acknowledge the resignation before closing the socket.
      leaving = true;
      leaveTimer = setTimeout(Match.returnToHome, 2000);
    }
    sendControl({type:"resign"});
  }
  function canStay() {
    return latest?.phase === "finished" && latest.role === "host" && Boolean(latest.round);
  }
  return {bind, restore, refresh, refreshRuleLabels, reset, move, resign, canMove, canStay,
    refreshDailyLimitNotice,
    get stayPending() { return Boolean(seat?.again); },
    get busy() { return Boolean(seat); },
    get isGuest() { return seat?.role === "guest"; },
    get finishReason() { return latest?.reason; }, afterImpact:() => sync(false)};
})();
