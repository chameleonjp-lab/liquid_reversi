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

  function clearOldInvite() {
    if (!location.hash.startsWith("#friend=")) return false;
    history.replaceState(history.state, "", location.pathname + location.search);
    return true;
  }

  function init() {
    BoardRules.initBoardBuffer(session.board, session.boardSize);
    session.displayBoard.set(session.board);
    session.prevBoard.set(session.board);
    session.cellAge.fill(10.0);
    session.cellMixProgress.fill(1.0);

    // Discard connection details from retired invitations before constructing any share links.
    const oldInvite = clearOldInvite();
    if (oldInvite) session.gameMode = "online";
    CafeTheme.restore();
    Language.restoreLanguage(oldInvite);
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

    OnlineRoom.restore();
    if (oldInvite && !OnlineRoom.busy) OnlineRoom.refresh(true);
    window.addEventListener("hashchange", () => {
      if (clearOldInvite() && session.gameState === STATE.HOME && !OnlineRoom.busy) {
        document.querySelector('[data-mode="online"]').click();
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
