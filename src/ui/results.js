"use strict";

const Results = (function () {
  function refreshResultModalText() {
    var stats = BoardRules.computeBoardStats(session.board, session.boardSize);
    var fmt = BoardRules.formatPctPair(stats.blackPct);
    var diff = stats.blackPct - stats.whitePct;

    var titleEl = document.getElementById("resultTitle");
    const reason = session.gameMode === "online" ? OnlineRoom.finishReason : null;
    const winner = reason === "abandoned" ? null : session.surrenderWinner ??
      (Math.abs(diff) < BoardRules.DRAW_EPS ? null : diff > 0 ? 1 : 0);
    if (reason === "abandoned") {
      titleEl.textContent = Language.t("noContest");
    } else if (winner === null) {
      titleEl.textContent = Language.t("draw");
    } else {
      titleEl.textContent = Language.t(winner === 1 ? "blackWins" : "whiteWins");
    }

    var metaEl = document.getElementById("resultMeta");
    var bLabel = document.getElementById("resultBlackLabel");
    var wLabel = document.getElementById("resultWhiteLabel");
    const ruleLabel = Language.t(session.ruleMode === "fair" ? "fairRule" : "standardRule");
    var surrSuffix = reason === "clock" ? (" · " + Language.t("turnTimeout") + " (0:00)") :
      reason === "disconnect" || reason === "abandoned" ? (" · " + Language.t("disconnectTag")) :
      session.surrenderWinner !== null ? (" · " + Language.t("surrenderedTag")) : "";
    const cpuLabel = session.gameMode === "cpu"
      ? Language.t("cpuTag", {diff: Language.getDiffName(session.cpuDifficulty)}) : null;
    if (cpuLabel !== null) {
      metaEl.textContent = cpuLabel + " · " + session.boardSize + "×" + session.boardSize + surrSuffix;
      bLabel.textContent = Language.t("blackInk") + " (" + (session.humanColor === 1 ? Language.t("you") : cpuLabel) + ")";
      wLabel.textContent = Language.t("whiteInk") + " (" + (session.humanColor === 0 ? Language.t("you") : cpuLabel) + ")";
    } else {
      metaEl.textContent = Language.t(session.gameMode === "online" ? "modeOnlineTitle" : "modePvpTitle") + " · " + session.boardSize + "×" + session.boardSize + surrSuffix;
      bLabel.textContent = Language.t("blackInk");
      wLabel.textContent = Language.t("whiteInk");
      if (session.gameMode === "online") (session.humanColor === 1 ? bLabel : wLabel).textContent += " (" + Language.t("you") + ")";
    }

    metaEl.textContent += " · " + ruleLabel;
    document.getElementById("resultBlackVal").textContent = fmt.bStr + "%";
    document.getElementById("resultWhiteVal").textContent = fmt.wStr + "%";
    ResultsShare.prepare(stats.blackPct / 100, winner, cpuLabel);
    return winner;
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

    const winner = refreshResultModalText();
    if (winner === null) {
      LiquidAudio.playDrawSound();
    } else if (session.gameMode === "pvp" && session.surrenderWinner !== null) {
      LiquidAudio.playDrawSound();
    } else if (session.gameMode !== "pvp" && winner !== session.humanColor) {
      LiquidAudio.playDefeatSound(session.gameMode);
    } else {
      LiquidAudio.playVictoryFanfare(session.boardSize, session.cpuDifficulty, session.gameMode);
    }

    document.getElementById("resultModal").classList.add("visible");
  }

  return {
    refreshResultModalText,
    showResultModal
  };
})();
