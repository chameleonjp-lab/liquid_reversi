"use strict";

const Match = (function () {
  let cpuWorker = null;

  function clearPendingTimers() {
    if (cpuWorker) {
      cpuWorker.terminate();
      cpuWorker = null;
    }
    if (session.cpuTimerId !== null) {
      clearTimeout(session.cpuTimerId);
      session.cpuTimerId = null;
    }
  }

  function startGame(onlineBoard, waiting = false) {
    if (!waiting) LiquidAudio.ensureAudio();
    if (!BoardView.init()) return;
    session.gameSessionId++;
    clearPendingTimers();
    HomeFluid.setVisible(false);
    document.getElementById("homeScreen").classList.add("hidden");

    document.getElementById("gameHud").classList.add("visible");
    document.getElementById("pauseModal").classList.remove("visible");
    document.getElementById("resultModal").classList.remove("visible");

    BoardView.rebuildBoardMeshes(session.boardSize);
    resetGame(onlineBoard, waiting);
  }

  function resetGame(onlineBoard, waiting = false) {
    LiquidAudio.stopResultAudio();
    ResultsShare.clear();
    if (session.themeMode === "cafe") Results.closeBoardReview();
    session.gameSessionId++;
    clearPendingTimers();
    BoardView.clearDrop();

    session.canonicalMoveLog = [];
    var isOnline = session.gameMode === "online";
    session.ruleMode = isOnline ? onlineBoard?.ruleMode ?? "standard" : session.homeRuleMode;
    session.fairMatchSeed = 0;
    session.fairHandicapCell = null;
    if (session.ruleMode === "fair") {
      if (isOnline) {
        session.fairMatchSeed = onlineBoard.seed;
        session.fairHandicapCell = onlineBoard.handicapCell;
      } else {
        const fixed = session.gameMode === "cpu" && session.cpuDifficulty === 4;
        session.fairMatchSeed = fixed ? BoardRules.fixedFairSeed(session.boardSize) :
          crypto.getRandomValues(new Int32Array(1))[0];
        session.fairHandicapCell = BoardRules.pickFairHandicapCell(session.boardSize, session.fairMatchSeed);
      }
    }
    BoardRules.initBoardBuffer(session.board, session.boardSize, session.fairHandicapCell);
    session.displayBoard.set(session.board);
    session.prevBoard.set(session.board);
    session.cellAge.fill(10.0);
    session.cellEnergy.fill(0.0);
    session.cellBounce.fill(0.0);
    session.cellMixProgress.fill(1.0);
    BoardView.resetRipples();

    session.surrenderWinner = null;
    session.currentTurn = session.ruleMode === "fair" ? 0 : 1;
    session.gameState = waiting ? STATE.ONLINE_WAIT : STATE.PLAYING;
    document.getElementById("gameHud").classList.remove("hud-hidden-result");
    document.getElementById("pauseModal").classList.remove("visible");
    document.getElementById("resultModal").classList.remove("visible");

    BoardView.syncDataTexture();
    GameUI.updateHud();
    BoardView.updateCameraTarget(true);
    GameUI.updateCanvasInteractivity();

    if (session.gameMode === "cpu" || session.gameMode === "pvp") LabPlayCount.recordLocal(session.gameMode);
    if (session.gameMode === "cpu" && session.currentTurn !== session.humanColor) {
      scheduleCpuTurn(session.gameSessionId);
    }
  }

  function returnToHome() {
    const wasFriend = Boolean(session.friendMatch);
    if (wasFriend) FriendRoom.reset();
    else if (session.gameMode === "online") OnlineRoom.reset();
    showHomeScreen();
    if (session.gameMode === "online") OnlineRoom.refresh();
  }

  function showHomeScreen() {
    LiquidAudio.stopResultAudio();
    ResultsShare.clear();
    if (session.themeMode === "cafe") Results.closeBoardReview();
    session.gameSessionId++;
    clearPendingTimers();
    BoardView.clearDrop();
    session.surrenderWinner = null;
    session.gameState = STATE.HOME;
    HomeFluid.setVisible(true);
    document.getElementById("pauseModal").classList.remove("visible");
    document.getElementById("resultModal").classList.remove("visible");
    document.getElementById("onlineColorModal").classList.remove("visible");
    document.getElementById("onlineWaitModal").classList.remove("visible");
    document.getElementById("gameHud").classList.remove("visible");
    document.getElementById("gameHud").classList.remove("hud-hidden-result");
    document.getElementById("resultWaitBanner").classList.remove("visible");
    document.getElementById("homeScreen").classList.remove("hidden");

    HomeFluid.resizeHomeFluid();
    GameUI.updateCanvasInteractivity();
    BoardView.updateCellLabels();
    GameUI.refreshHomeSelections();
  }

  function scheduleCpuTurn(sessionId) {
    if (session.cpuTimerId !== null || cpuWorker?.onmessage) clearPendingTimers();
    session.cpuTimerId = setTimeout(function () {
      session.cpuTimerId = null;
      const player = session.currentTurn;
      function canPlay() {
        return sessionId === session.gameSessionId && session.gameState === STATE.PLAYING &&
          session.gameMode === "cpu" && player !== session.humanColor && session.currentTurn === player;
      }
      function play(move) {
        if (move && canPlay()) executeMove(move.r, move.c, player, sessionId);
      }
      function playLocally() {
        if (canPlay()) play(CpuOpponent.computeBestCpuMove(
          session.board, session.boardSize, player, session.cpuDifficulty, session.ruleMode));
      }
      if (!canPlay()) return;
      if (session.cpuDifficulty === 1 || typeof Worker !== "function") {
        playLocally();
        return;
      }

      // Reuse the search buffers across turns; cancellation discards any in-flight reply.
      try {
        cpuWorker ??= new Worker("./src/game/cpu-worker.js?v=2");
        const worker = cpuWorker;
        worker.onmessage = ({data}) => {
          if (worker !== cpuWorker) return;
          worker.onmessage = null;
          worker.onerror = null;
          play(data);
        };
        worker.onerror = event => {
          event.preventDefault();
          if (worker !== cpuWorker) return;
          clearPendingTimers();
          playLocally();
        };
        worker.postMessage({board: session.board, size: session.boardSize, player,
          difficulty: session.cpuDifficulty, ruleMode: session.ruleMode});
      } catch {
        clearPendingTimers();
        playLocally();
      }
    }, 340);
  }

  function executeMove(r, c, player, sessionId) {
    if (session.gameState !== STATE.PLAYING) return;
    var N = session.boardSize;
    var idx = r * N + c;
    if (session.board[idx] >= 0.0) return;

    session.gameState = STATE.ANIMATING;
    GameUI.updateCanvasInteractivity();

    BoardView.startDrop(r, c, player, sessionId, N);
  }

  function finishDropImpact(anim) {
    if (anim.sessionId !== session.gameSessionId) return;
    var N = session.boardSize;
    var r = anim.r;
    var c = anim.c;
    var idx = r * N + c;

    var total = N * N;
    var surgeCount = BoardRules.applyMoveToBuffer(session.board, session.moveWorkBuf, N, r, c, anim.player, session.ruleMode);

    // Trigger fluid physics animations ONLY on cells whose logical board value actually changed
    session.cellAge[idx] = 0.0;
    session.cellEnergy[idx] = 1.0;
    session.cellBounce[idx] = 1.0;
    session.cellMixProgress[idx] = 0.0;
    session.prevBoard[idx] = anim.player === 1 ? 1.0 : 0.0;

    for (var i = 0; i < total; i++) {
      if (i !== idx && session.moveWorkBuf[i] >= 0.0 && Math.abs(session.moveWorkBuf[i] - session.board[i]) > 1e-5) {
        session.prevBoard[i] = session.displayBoard[i] >= 0.0 ? session.displayBoard[i] : session.board[i];
        session.cellEnergy[i] = Math.min(1.0, session.cellEnergy[i] + 0.85);
        session.cellBounce[i] = 0.65;
        session.cellMixProgress[i] = 0.0;
      }
    }
    session.board.set(session.moveWorkBuf);
    session.canonicalMoveLog.push({ r: r, c: c, p: anim.player });

    BoardView.addRipple(c + 0.5, r + 0.5, surgeCount > 0 ? 1.35 : 0.95);
    BoardView.spawnSplash(anim.wx, anim.wz, anim.player);
    LiquidAudio.playDropSound(surgeCount > 0);

    var stats = BoardRules.computeBoardStats(session.board, N);
    if (stats.remaining === 0) {
      if (session.gameMode === "online" || session.ruleMode === "fair") session.currentTurn = 1 - anim.player;
      session.gameState = STATE.RESULT_WAIT;
      GameUI.updateHud();
      GameUI.updateCanvasInteractivity();
      return;
    }

    session.currentTurn = 1 - session.currentTurn;
    session.gameState = STATE.PLAYING;
    GameUI.updateHud();
    GameUI.updateCanvasInteractivity();

    if (session.gameMode === "cpu" && session.currentTurn !== session.humanColor) {
      scheduleCpuTurn(session.gameSessionId);
    }
  }

  function surrenderGame() {
    if (session.gameState === STATE.HOME || session.gameState === STATE.GAMEOVER) return;
    if (session.gameState === STATE.PAUSED) {
      BoardView.resumeClock();
    }
    session.gameSessionId++;
    clearPendingTimers();
    BoardView.clearDrop();
    session.surrenderWinner = session.gameMode === "cpu" ? (1 - session.humanColor) : (1 - session.currentTurn);
    Results.showResultModal();
  }

  return {
    clearPendingTimers,
    startGame,
    resetGame,
    returnToHome,
    showHomeScreen,
    scheduleCpuTurn,
    executeMove,
    finishDropImpact,
    surrenderGame
  };
})();
