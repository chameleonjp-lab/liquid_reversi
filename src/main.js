"use strict";

(function () {
  const graphicsKey = "liquid_reversi_low_graphics";
  const graphicsInput = document.getElementById("lowGraphics");
  let homeFluidReady = false;

  function restoreGraphics() {
    try {
      graphicsInput.checked = localStorage.getItem(graphicsKey) === "1";
    } catch {}
  }

  function applyGraphics() {
    session.lowGraphics = graphicsInput.checked;
    document.documentElement.toggleAttribute("data-low-graphics", session.lowGraphics);
    if (session.lowGraphics) {
      BoardView.stopAnimation();
      FlatBoard.drawHome();
      return;
    }

    try {
      if (!homeFluidReady) {
        HomeFluid.initHomeFluid();
        homeFluidReady = true;
      }
      HomeFluid.resizeHomeFluid();
    } catch (error) {
      console.error("[LiquidOthello] Home fluid init failed:", error);
    }

    BoardView.init();
    BoardView.syncDataTexture();
    BoardView.startAnimation();
  }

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
    BoardView.bind();
    Results.bindCafeReview();
    GameUI.updateHud();
    GameUI.updateCanvasInteractivity();

    restoreGraphics();
    applyGraphics();
    graphicsInput.addEventListener("change", () => {
      try {
        localStorage.setItem(graphicsKey, graphicsInput.checked ? "1" : "0");
      } catch {}
      applyGraphics();
    });

    OnlineRoom.restore();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
