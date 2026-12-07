"use strict";

(function () {
  const graphicsKey = "liquid_reversi_low_graphics";
  const graphicsButton = document.getElementById("homeGraphicsBtn");
  let homeFluidReady = false;
  let highTopDown = session.isTopDownView;

  function savedLowGraphics() {
    try {
      return localStorage.getItem(graphicsKey) === "1";
    } catch {
      return false;
    }
  }

  function applyGraphics(low) {
    if (low && !session.lowGraphics) highTopDown = session.isTopDownView;
    session.isTopDownView = low || highTopDown;
    session.lowGraphics = low;
    document.documentElement.toggleAttribute("data-low-graphics", low);
    GameUI.updateGraphicsLabel();
    if (low) {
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

    const friendLink = FriendSignal.read();
    CafeTheme.restore();
    Language.restoreLanguage(Boolean(friendLink));
    Language.buildLanguageGrid();
    Language.applyLanguage();
    CafeTheme.bindLabels();
    GameUI.refreshHomeSelections();
    Controls.bindEvents();
    BoardView.bind();
    Results.bindCafeReview();
    GameUI.updateHud();
    GameUI.updateCanvasInteractivity();

    applyGraphics(savedLowGraphics());
    graphicsButton.addEventListener("click", () => {
      if (session.gameState !== STATE.HOME) return;
      const low = !session.lowGraphics;
      applyGraphics(low);
      try {
        localStorage.setItem(graphicsKey, low ? "1" : "0");
      } catch {}
    });

    FriendRoom.bind();
    if (friendLink) FriendRoom.receive(friendLink);
    else OnlineRoom.restore();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
