"use strict";

const RoomPreview = (function () {
  function bindRoomControls() {
    function generateRandomRoomId() {
      return ("0000" + Math.floor(Math.random() * 10000)).slice(-4);
    }
    function showOnlinePreviewNote(msg) {
      var note = document.getElementById("onlineStatusNote");
      if (!note) return;
      note.textContent = msg;
      note.classList.add("visible");
    }
    var roomIdInputEl = document.getElementById("roomIdInput");
    if (roomIdInputEl) {
      roomIdInputEl.addEventListener("input", function () {
        this.value = this.value.replace(/[^0-9]/g, "").slice(0, 4);
      });
    }
    var refreshIdBtn = document.getElementById("refreshRandomIdBtn");
    if (refreshIdBtn) {
      refreshIdBtn.addEventListener("click", function () {
        var valEl = document.getElementById("randomIdValue");
        if (valEl) valEl.textContent = generateRandomRoomId();
      });
    }
    function enterOnlineRoomCreate() {
      LiquidAudio.ensureAudio();
      if (!BoardView.threeReady) {
        try {
          if (!BoardView.initThreeScene()) return;
        } catch (err) {
          ErrorNotice.showError("3D描画の初期化に失敗しました: " + (err && err.message ? err.message : err));
          return;
        }
      }
      var randEl = document.getElementById("randomIdValue");
      var rawId = randEl ? randEl.textContent.replace(/[^0-9]/g, "") : "";
      session.onlineRoomId = rawId.length === 4 ? rawId : generateRandomRoomId();

      session.gameSessionId++;
      Match.clearPendingTimers();
      LiquidAudio.stopResultAudio();
      BoardView.clearDrop();
      session.surrenderWinner = null;
      HomeFluid.setVisible(false);
      session.gameState = STATE.ONLINE_SETUP;

      document.getElementById("homeScreen").classList.add("hidden");

      document.getElementById("gameHud").classList.add("visible");
      document.getElementById("gameHud").classList.remove("hud-hidden-result");
      document.getElementById("pauseModal").classList.remove("visible");
      document.getElementById("resultModal").classList.remove("visible");
      document.getElementById("onlineWaitModal").classList.remove("visible");

      BoardRules.initBoardBuffer(session.board, session.boardSize);
      session.displayBoard.set(session.board);
      session.prevBoard.set(session.board);
      session.cellAge.fill(10.0);
      session.cellEnergy.fill(0.0);
      session.cellBounce.fill(0.0);
      session.cellMixProgress.fill(1.0);
      BoardView.rebuildBoardMeshes(session.boardSize);
      BoardView.syncDataTexture();
      BoardView.updateCameraTarget(true);
      GameUI.updateHud();
      GameUI.updateCanvasInteractivity();
      BoardView.updateCellLabels();

      document.getElementById("onlineColorModal").classList.add("visible");
    }

    function selectOnlineRoomColor(color) {
      session.humanColor = color === 1 ? 1 : 0;
      session.gameState = STATE.ONLINE_WAIT;
      document.getElementById("onlineColorModal").classList.remove("visible");
      var waitIdEl = document.getElementById("onlineWaitRoomId");
      if (waitIdEl) waitIdEl.textContent = Language.t("onlineRoomIdLine", { id: session.onlineRoomId || "0000" });
      document.getElementById("onlineWaitModal").classList.add("visible");
      GameUI.updateCanvasInteractivity();
    }

    var createRoomBtn = document.getElementById("createRoomBtn");
    if (createRoomBtn) {
      createRoomBtn.addEventListener("click", enterOnlineRoomCreate);
    }
    var pickBlackBtn = document.getElementById("onlinePickBlackBtn");
    if (pickBlackBtn) {
      pickBlackBtn.addEventListener("click", function () { selectOnlineRoomColor(1); });
    }
    var pickWhiteBtn = document.getElementById("onlinePickWhiteBtn");
    if (pickWhiteBtn) {
      pickWhiteBtn.addEventListener("click", function () { selectOnlineRoomColor(0); });
    }
    var cancelColorBtn = document.getElementById("onlineCancelColorBtn");
    if (cancelColorBtn) {
      cancelColorBtn.addEventListener("click", Match.returnToHome);
    }
    var waitHomeBtn = document.getElementById("onlineWaitHomeBtn");
    if (waitHomeBtn) {
      waitHomeBtn.addEventListener("click", Match.returnToHome);
    }
    var joinRoomBtn = document.getElementById("joinRoomBtn");
    if (joinRoomBtn) {
      joinRoomBtn.addEventListener("click", function () {
        showOnlinePreviewNote(Language.t("onlinePreviewMsg"));
      });
    }
  }

  return {
    bindRoomControls
  };
})();
