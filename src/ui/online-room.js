"use strict";

const OnlineRoom = (() => {
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  const service = local ? location.protocol + "//" + location.hostname + ":8787" :
    "https://liquid-reversi-online.chameleonjp-lab.workers.dev";
  const el = id => document.getElementById(id);
  const storageKey = "liquid-reversi-seat-v1";
  let socket, seat, latest, timer, deadline, pending = false, connected = false;
  let started = false, attempts = 0, listRequest = 0;

  function saveSeat(value) {
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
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
  async function refresh() {
    const id = ++listRequest;
    const button = el("randomRoomBtn");
    button.disabled = true;
    el("randomIdValue").textContent = "…";
    try {
      const response = await fetch(service + "/rooms", {cache:"no-store", signal:AbortSignal.timeout(8000)});
      if (!response.ok) throw Error();
      const codes = await response.json();
      if (id !== listRequest || seat || session.gameMode !== "online") return;
      const code = codes.find(code => /^\d{4}$/.test(code));
      button.disabled = !code;
      el("randomIdValue").textContent = code || Language.t("noRooms");
    } catch {
      if (id === listRequest) el("randomIdValue").textContent = Language.t("networkError");
    }
  }
  function reset() {
    clearTimeout(timer);
    clearTimeout(deadline);
    const old = socket;
    socket = null;
    if (old && old.readyState === WebSocket.OPEN && latest?.phase === "waiting")
      old.send(JSON.stringify({type:"leave"}));
    if (old && old.readyState < WebSocket.CLOSING) old.close();
    seat = latest = null;
    pending = connected = started = false;
    attempts = 0;
    saveSeat(null);
    el("joinRoomBtn").disabled = false;
    el("createRoomBtn").disabled = false;
    notice(null);
  }
  function canMove() {
    return connected && !pending && latest?.phase === "playing" &&
      latest.color === latest.board.turn && session.canonicalMoveLog.length === latest.board.moveIndex;
  }
  function sync(animate) {
    if (!latest || latest.phase === "waiting") return;
    if (!started) {
      session.boardSize = latest.board.boardSize;
      session.humanColor = latest.color;
      el("onlineColorModal").classList.remove("visible");
      el("onlineWaitModal").classList.remove("visible");
      Match.startGame();
      started = true;
    }
    const board = latest.board;
    if (session.gameState === STATE.ANIMATING) return;
    const displayed = session.canonicalMoveLog.length;
    if (animate && board.moveIndex === displayed + 1 && session.gameState === STATE.PLAYING) {
      const move = board.history[displayed];
      Match.executeMove(move.r, move.c, move.p, session.gameSessionId);
      return;
    }
    if (displayed !== board.moveIndex || session.currentTurn !== board.turn) {
      window.OthellolCore.syncFromNetworkState(board);
    }
    if (latest.winner !== null && session.gameState !== STATE.GAMEOVER) {
      session.surrenderWinner = latest.winner;
      Results.showResultModal();
    }
    GameUI.updateHud();
    GameUI.updateCanvasInteractivity();
  }
  function open(action, query = "") {
    const address = service.replace(/^http/, "ws") + "/" + action +
      (action === "create" ? query : "/" + seat.code);
    const ws = new WebSocket(address, ["liquid-v1", seat.key]);
    socket = ws;
    deadline = setTimeout(() => { if (socket === ws && !connected) ws.close(); }, 10000);
    ws.onmessage = event => {
      if (ws !== socket) return;
      const state = JSON.parse(event.data);
      clearTimeout(deadline);
      attempts = 0;
      connected = true;
      pending = false;
      latest = state;
      seat.code = state.code;
      saveSeat(seat);
      notice(null);
      session.onlineRoomId = state.code;
      if (state.phase === "waiting") {
        session.gameState = STATE.ONLINE_WAIT;
        el("onlineColorModal").classList.remove("visible");
        el("onlineWaitRoomId").textContent = Language.t("onlineRoomIdLine", {id:state.code});
        el("onlineWaitModal").classList.add("visible");
      } else sync(true);
    };
    ws.onclose = event => {
      if (ws !== socket) return;
      clearTimeout(deadline);
      connected = pending = false;
      GameUI.updateCanvasInteractivity();
      if (latest?.phase === "finished") return;
      attempts++;
      if (event.code === 4004 || event.code === 4002 || !seat.code || (!latest && action === "join" && attempts > 3)) {
        const message = event.code === 4004 ? "roomUnavailable" : "networkError";
        Match.returnToHome();
        notice(message);
        return;
      }
      notice("connecting");
      // If the initial join reply was lost, the same seat may claim its place again.
      timer = setTimeout(() => open(action === "join" && !latest ? "join" : "resume"), Math.min(30000, 1000 * 2 ** Math.min(attempts - 1, 5)));
    };
  }
  function begin(action, code, color) {
    if (seat) return;
    if (action === "join" && !/^\d{4}$/.test(code)) { notice("roomIdPlaceholder"); return; }
    if (!BoardView.threeReady && !BoardView.initThreeScene()) return;
    LiquidAudio.ensureAudio();
    seat = {code, key:"seat-" + Array.from(crypto.getRandomValues(new Uint8Array(16)),
      n => n.toString(16).padStart(2,"0")).join("")};
    ++listRequest;
    el("joinRoomBtn").disabled = el("createRoomBtn").disabled = el("randomRoomBtn").disabled = true;
    el("onlineColorModal").classList.remove("visible");
    notice("connecting");
    open(action, "?size=" + session.boardSize + "&color=" + color);
  }
  function bind() {
    el("roomIdInput").addEventListener("input", e => {
      e.target.value = e.target.value.normalize("NFKC").replace(/[^0-9]/g, "").slice(0,4);
    });
    el("roomIdInput").addEventListener("keydown", e => { if (e.key === "Enter") el("joinRoomBtn").click(); });
    el("createRoomBtn").onclick = () => el("onlineColorModal").classList.add("visible");
    el("onlinePickBlackBtn").onclick = () => begin("create", null, 1);
    el("onlinePickWhiteBtn").onclick = () => begin("create", null, 0);
    el("onlineCancelColorBtn").onclick = () => el("onlineColorModal").classList.remove("visible");
    el("onlineWaitHomeBtn").onclick = Match.returnToHome;
    el("joinRoomBtn").onclick = () => begin("join", el("roomIdInput").value);
    el("randomRoomBtn").onclick = () => begin("join", el("randomIdValue").textContent);
    el("refreshRandomIdBtn").onclick = refresh;
  }
  function restore() {
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(storageKey)); } catch {}
    if (!saved || !/^\d{4}$/.test(saved.code) || !/^seat-[a-f0-9]{32}$/.test(saved.key)) return;
    seat = saved;
    session.gameMode = "online";
    GameUI.refreshHomeSelections();
    el("joinRoomBtn").disabled = el("createRoomBtn").disabled = true;
    notice("connecting");
    open("resume");
  }
  function move(r, c) {
    if (!canMove() || socket.readyState !== WebSocket.OPEN) return;
    pending = true;
    socket.send(JSON.stringify({type:"move", r, c, index:latest.board.moveIndex}));
    GameUI.updateCanvasInteractivity();
  }
  function resign() {
    if (connected && latest?.phase === "playing" && socket.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({type:"resign"}));
  }
  return {bind, restore, refresh, reset, move, resign, canMove, afterImpact:() => sync(false)};
})();
