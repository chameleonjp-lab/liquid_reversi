"use strict";

const Results = (function () {
  const resultModal = document.getElementById("resultModal");
  const reviewButton = document.getElementById("cafeShowBoardBtn");
  const reopenButton = document.getElementById("cafeReopenResultBtn");

  function bindCafeReview() {
    if (session.themeMode !== "cafe") return;
    resultModal.setAttribute("role", "dialog");
    resultModal.setAttribute("aria-modal", "true");
    resultModal.setAttribute("aria-labelledby", "cafeDrinkName");
    resultModal.querySelector(".modal-box").tabIndex = -1;
    resultModal.addEventListener("pointerdown", event => {
      HomeFluid.addHomeRipple(event.clientX, event.clientY, 1.35);
    });
    reviewButton.addEventListener("click", () => toggleBoardReview(true));
    reopenButton.addEventListener("click", () => toggleBoardReview(false));
    reopenButton.addEventListener("keydown", event => {
      if (event.key === "Escape") toggleBoardReview(false);
    });
  }

  function isReviewingBoard() {
    return !reopenButton.hidden;
  }

  function closeBoardReview() {
    reopenButton.hidden = true;
  }

  function openResultPanel() {
    resultModal.classList.add("visible");
    if (session.themeMode !== "cafe") return;
    const panel = resultModal.querySelector(".modal-box");
    panel.scrollTop = 0;
    panel.focus({preventScroll: true});
  }

  function toggleBoardReview(viewBoard) {
    if (session.themeMode !== "cafe" || session.gameState !== STATE.GAMEOVER) return;
    reopenButton.hidden = !viewBoard;
    if (viewBoard) {
      resultModal.classList.remove("visible");
      reopenButton.focus({preventScroll: true});
    } else {
      openResultPanel();
    }
    BoardView.updateCameraTarget(true);
    BoardView.updateCellLabels();
  }

  function refreshResultModalText() {
    var stats = BoardRules.computeBoardStats(session.board, session.boardSize);
    var fmt = BoardRules.formatPctPair(stats.blackPct);
    var diff = stats.blackPct - stats.whitePct;

    var titleEl = document.getElementById("resultTitle");
    const reason = session.gameMode === "online" ? (session.friendMatch || OnlineRoom).finishReason : null;
    const winner = reason === "abandoned" ? null : session.surrenderWinner ??
      (Math.abs(diff) < BoardRules.DRAW_EPS ? null : diff > 0 ? 1 : 0);
    if (reason === "abandoned") {
      titleEl.textContent = Language.t("noContest");
    } else if (winner === null) {
      titleEl.textContent = Language.t("draw");
    } else {
      titleEl.textContent = CafeTheme.text(winner === 1 ? "blackWins" : "whiteWins");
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
      bLabel.textContent = CafeTheme.text("blackInk") + " (" + (session.humanColor === 1 ? Language.t("you") : cpuLabel) + ")";
      wLabel.textContent = CafeTheme.text("whiteInk") + " (" + (session.humanColor === 0 ? Language.t("you") : cpuLabel) + ")";
    } else {
      metaEl.textContent = Language.t(session.friendMatch ? "friendTitle" : session.gameMode === "online" ? "modeOnlineTitle" : "modePvpTitle") + " · " + session.boardSize + "×" + session.boardSize + surrSuffix;
      bLabel.textContent = CafeTheme.text("blackInk");
      wLabel.textContent = CafeTheme.text("whiteInk");
      if (session.gameMode === "online") (session.humanColor === 1 ? bLabel : wLabel).textContent += " (" + Language.t("you") + ")";
    }

    metaEl.textContent += " · " + ruleLabel;
    document.getElementById("resultBlackVal").textContent = fmt.bStr + "%";
    document.getElementById("resultWhiteVal").textContent = fmt.wStr + "%";
    let tasting = null;
    if (session.themeMode === "cafe") {
      tasting = CafeNotes.at(stats, document.documentElement.lang);
      document.getElementById("cafeNoteNumber").textContent = "TASTING NOTE No." + tasting.number;
      document.getElementById("cafeDrinkName").textContent = tasting.name;
      document.getElementById("cafeBaristaComment").textContent = tasting.comment;
    }
    ResultsShare.prepare(stats.blackPct / 100, winner, cpuLabel, tasting);
    return winner;
  }

  function showResultModal() {
    if (session.gameState === STATE.GAMEOVER || (session.friendMatch && !session.friendMatch.finishReason)) return;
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

    openResultPanel();
  }

  return {
    bindCafeReview,
    isReviewingBoard,
    closeBoardReview,
    toggleBoardReview,
    refreshResultModalText,
    showResultModal
  };
})();
