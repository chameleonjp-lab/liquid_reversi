"use strict";

const Results = (function () {
  function refreshResultModalText() {
    var stats = BoardRules.computeBoardStats(session.board, session.boardSize);
    var fmt = BoardRules.formatPctPair(stats.blackPct);
    var diff = stats.blackPct - stats.whitePct;

    var titleEl = document.getElementById("resultTitle");
    const reason = session.gameMode === "online" ? OnlineRoom.finishReason : null;
    if (reason === "abandoned") {
      titleEl.textContent = Language.t("noContest");
    } else if (session.surrenderWinner !== null) {
      titleEl.textContent = session.surrenderWinner === 1 ? Language.t("blackWins") : Language.t("whiteWins");
    } else if (Math.abs(diff) < BoardRules.DRAW_EPS) {
      titleEl.textContent = Language.t("draw");
    } else {
      titleEl.textContent = diff > 0 ? Language.t("blackWins") : Language.t("whiteWins");
    }

    var metaEl = document.getElementById("resultMeta");
    var bLabel = document.getElementById("resultBlackLabel");
    var wLabel = document.getElementById("resultWhiteLabel");
    var surrSuffix = reason === "clock" ? (" · " + Language.t("turnTimeout") + " (0:00)") :
      reason === "disconnect" || reason === "abandoned" ? (" · " + Language.t("disconnectTag")) :
      session.surrenderWinner !== null ? (" · " + Language.t("surrenderedTag")) : "";
    if (session.gameMode === "cpu") {
      var diffText = Language.t("cpuTag", { diff: Language.getDiffName(session.cpuDifficulty) });
      metaEl.textContent = diffText + " · " + session.boardSize + "×" + session.boardSize + surrSuffix;
      bLabel.textContent = Language.t("blackInk") + " (" + (session.humanColor === 1 ? Language.t("you") : diffText) + ")";
      wLabel.textContent = Language.t("whiteInk") + " (" + (session.humanColor === 0 ? Language.t("you") : diffText) + ")";
    } else {
      metaEl.textContent = Language.t(session.gameMode === "online" ? "modeOnlineTitle" : "modePvpTitle") + " · " + session.boardSize + "×" + session.boardSize + surrSuffix;
      bLabel.textContent = Language.t("blackInk");
      wLabel.textContent = Language.t("whiteInk");
      if (session.gameMode === "online") (session.humanColor === 1 ? bLabel : wLabel).textContent += " (" + Language.t("you") + ")";
    }

    document.getElementById("resultBlackVal").textContent = fmt.bStr + "%";
    document.getElementById("resultWhiteVal").textContent = fmt.wStr + "%";
    return diff;
  }

  function showResultModal() {
    if (session.gameState === STATE.GAMEOVER) return;
    session.gameState = STATE.GAMEOVER;
    BoardView.hideHover();
    if (session.gameMode === "online") {
      session.rulesOpen = session.langModalOpen = false;
      document.getElementById("rulesModal").classList.remove("visible");
      document.getElementById("langModal").classList.remove("visible");
    }
    document.getElementById("pauseModal").classList.remove("visible");
    document.getElementById("gameHud").classList.add("hud-hidden-result");
    GameUI.updateHud();
    GameUI.updateCanvasInteractivity();
    BoardView.updateCellLabels();
    BoardView.updateCameraTarget(false);

    var diff = refreshResultModalText();
    if (session.gameMode === "online" && OnlineRoom.finishReason === "abandoned") {
      LiquidAudio.playDrawSound();
    } else if (session.surrenderWinner !== null) {
      if (session.gameMode === "online") {
        if (session.surrenderWinner === session.humanColor) LiquidAudio.playVictoryFanfare(session.boardSize, session.cpuDifficulty, session.gameMode);
        else LiquidAudio.playDefeatSound();
      } else if (session.gameMode === "cpu") {
        LiquidAudio.playDefeatSound();
      } else {
        LiquidAudio.playDrawSound();
      }
    } else if (Math.abs(diff) < BoardRules.DRAW_EPS) {
      LiquidAudio.playDrawSound();
    } else {
      var winnerColor = diff > 0 ? 1 : 0;
      if (session.gameMode === "cpu") {
        if (winnerColor === session.humanColor) {
          LiquidAudio.playVictoryFanfare(session.boardSize, session.cpuDifficulty, session.gameMode);
        } else {
          LiquidAudio.playDefeatSound();
        }
      } else {
        LiquidAudio.playVictoryFanfare(session.boardSize, session.cpuDifficulty, session.gameMode);
      }
    }

    document.getElementById("resultModal").classList.add("visible");
  }

  return {
    refreshResultModalText,
    showResultModal
  };
})();
