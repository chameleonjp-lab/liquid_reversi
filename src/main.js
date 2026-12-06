"use strict";

(function () {
  function init() {
    BoardRules.initBoardBuffer(session.board, session.boardSize);
    session.displayBoard.set(session.board);
    session.prevBoard.set(session.board);
    session.cellAge.fill(10.0);
    session.cellMixProgress.fill(1.0);

    CafeTheme.restore();
    Language.restoreLanguage();
    Language.buildLanguageGrid();
    Language.applyLanguage();
    CafeTheme.bindLabels();
    GameUI.refreshHomeSelections();
    Controls.bindEvents();
    Results.bindCafeReview();
    GameUI.updateHud();
    GameUI.updateCanvasInteractivity();

    try {
      HomeFluid.initHomeFluid();
    } catch (fluidErr) {
      console.error("[LiquidOthello] Home fluid init failed:", fluidErr);
    }

    try {
      BoardView.initThreeScene();
      BoardView.syncDataTexture();
    } catch (threeErr) {
      console.error("[LiquidOthello] Three.js init error:", threeErr);
    }

    OnlineRoom.restore();
    requestAnimationFrame(BoardView.animate);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
