"use strict";

const Controls = (function () {
  function bindEvents() {
    const blockPinch = event => {
      if (event.touches.length > 1) event.preventDefault();
    };
    for (const type of ["touchstart", "touchmove"])
      document.addEventListener(type, blockPinch, {passive:false, capture:true});
    for (const type of ["gesturestart", "gesturechange", "gestureend"])
      document.addEventListener(type, event => event.preventDefault(), {passive:false});

    document.addEventListener("wheel", event => {
      if (event.ctrlKey) event.preventDefault();
    }, {passive:false});

    // Keep button effects on press. Mouse ripples on the home background wait for a click.
    const mouseClickDistance = 6;
    let homeMouseDown = null;

    function rememberHomeMouseDown(e) {
      homeMouseDown = session.homeActive && e.pointerType === "mouse" && e.button === 0
        ? { x: e.clientX, y: e.clientY }
        : null;
    }

    function isNearHomeMouseDown(e) {
      return homeMouseDown !== null &&
        Math.hypot(e.clientX - homeMouseDown.x, e.clientY - homeMouseDown.y) <= mouseClickDistance;
    }

    document.addEventListener("pointerdown", function (e) {
      rememberHomeMouseDown(e);
      if (session.homeActive && e.pointerType !== "mouse") {
        HomeFluid.addHomeRipple(e.clientX, e.clientY, 1.35);
      }
      var btn = e.target && e.target.closest ? e.target.closest(".game-btn") : null;
      if (btn) {
        LiquidAudio.playButtonLiquidSound(btn);
        if (!session.lowGraphics) {
          var cx = e.clientX, cy = e.clientY;
          requestAnimationFrame(function () {
            GameUI.triggerButtonLiquidEffect(btn, cx, cy);
          });
        }
      }
    });
    document.addEventListener("pointermove", function (e) {
      if (e.pointerType === "mouse") {
        // With another button held, pressing the left button arrives as a pointermove.
        if (e.button === 0 && (e.buttons & 1)) {
          rememberHomeMouseDown(e);
        } else if (!isNearHomeMouseDown(e)) {
          homeMouseDown = null;
        }
      } else if (session.homeActive && e.buttons > 0) {
        HomeFluid.updateHomePointerMove(e.clientX, e.clientY, true);
      }
    }, { passive: true });
    document.addEventListener("pointercancel", function () {
      homeMouseDown = null;
    }, { passive: true });

    document.addEventListener("touchmove", function (e) {
      if (session.homeActive && e.touches && e.touches.length > 0) {
        var t0 = e.touches[0];
        HomeFluid.updateHomePointerMove(t0.clientX, t0.clientY, true);
      }
    }, { passive: true });

    // Use the original press to distinguish mouse clicks from taps on WebKit.
    // Run before a home button's click handler can close the home screen.
    document.addEventListener("click", function (e) {
      if (session.homeActive && e.button === 0 && e.detail > 0 && isNearHomeMouseDown(e)) {
        HomeFluid.addHomeRipple(e.clientX, e.clientY, 1.35);
      }
      homeMouseDown = null;
    }, { capture: true });

    document.addEventListener("click", function (e) {
      if (e.detail !== 0) return; // Only keyboard activation (Enter/Space); pointer taps already played on pointerdown
      var btn = e.target && e.target.closest ? e.target.closest(".game-btn") : null;
      if (btn) {
        LiquidAudio.playButtonLiquidSound(btn);
      }
    });

    var closeErrBtn = document.getElementById("closeErrorBtn");
    if (closeErrBtn) {
      closeErrBtn.addEventListener("click", function () {
        document.getElementById("errorOverlay").classList.remove("visible");
      });
    }
    var rulesModalEl = document.getElementById("rulesModal");
    if (rulesModalEl) {
      rulesModalEl.addEventListener("click", function (e) {
        if (e.target === rulesModalEl) {
          session.rulesOpen = false;
          rulesModalEl.classList.remove("visible");
          GameUI.updateCanvasInteractivity();
        }
      });
    }

    // Home option buttons
    var sizeBtns = document.querySelectorAll("[data-size]");
    for (var i = 0; i < sizeBtns.length; i++) {
      sizeBtns[i].addEventListener("click", function () {
        session.boardSize = parseInt(this.getAttribute("data-size"), 10);
        BoardRules.initBoardBuffer(session.board, session.boardSize);
        session.displayBoard.set(session.board);
        session.prevBoard.set(session.board);
        BoardView.rebuildBoardMeshes(session.boardSize);
        BoardView.syncDataTexture();
        BoardView.updateCameraTarget(false);
        GameUI.refreshHomeSelections();
      });
    }
    var modeBtns = document.querySelectorAll("[data-mode]");
    for (var j = 0; j < modeBtns.length; j++) {
      modeBtns[j].addEventListener("click", function () {
        if (session.gameMode === "online") OnlineRoom.reset();
        session.gameMode = this.getAttribute("data-mode");
        if (session.gameMode === "online") OnlineRoom.refresh();
        GameUI.refreshHomeSelections();
      });
    }
    var diffBtns = document.querySelectorAll("[data-diff]");
    for (var k = 0; k < diffBtns.length; k++) {
      diffBtns[k].addEventListener("click", function () {
        session.cpuDifficulty = parseInt(this.getAttribute("data-diff"), 10);
        GameUI.refreshHomeSelections();
      });
    }
    var colBtns = document.querySelectorAll("[data-color]");
    for (var c = 0; c < colBtns.length; c++) {
      colBtns[c].addEventListener("click", function () {
        session.humanColor = parseInt(this.getAttribute("data-color"), 10);
        GameUI.refreshHomeSelections();
      });
    }

    for (const button of document.querySelectorAll("[data-rule]")) {
      button.addEventListener("click", () => {
        session.homeRuleMode = button.dataset.rule;
        GameUI.refreshHomeSelections();
      });
    }
    document.getElementById("startGameBtn").addEventListener("click", () => Match.startGame());

    OnlineRoom.bind();
    document.getElementById("homeRulesBtn").addEventListener("click", function () {
      session.rulesOpen = true;
      document.getElementById("rulesModal").classList.add("visible");
      GameUI.updateCanvasInteractivity();
    });
    document.getElementById("hudRulesBtn").addEventListener("click", function () {
      session.rulesOpen = true;
      document.getElementById("rulesModal").classList.add("visible");
      GameUI.updateCanvasInteractivity();
    });
    document.getElementById("closeRulesBtn").addEventListener("click", function () {
      session.rulesOpen = false;
      document.getElementById("rulesModal").classList.remove("visible");
      GameUI.updateCanvasInteractivity();
    });

    document.getElementById("viewToggleBtn").addEventListener("click", function () {
      session.isTopDownView = !session.isTopDownView;
      BoardView.updateCameraTarget(false);
      GameUI.updateHud();
    });
    document.getElementById("pctToggleBtn").addEventListener("click", function () {
      session.showPercentages = !session.showPercentages;
      GameUI.updateHud();
      BoardView.updateCellLabels();
    });

    document.getElementById("pauseBtn").addEventListener("click", function () {
      if (session.gameState === STATE.HOME || session.gameState === STATE.GAMEOVER || session.gameState === STATE.ONLINE_SETUP || session.gameState === STATE.ONLINE_WAIT) return;
      if (session.gameMode === "online") {
        document.getElementById("pauseModal").classList.add("visible");
        return;
      }
      session.prePauseState = session.gameState;
      session.gameState = STATE.PAUSED;
      BoardView.pauseClock();
      Match.clearPendingTimers();
      document.getElementById("pauseModal").classList.add("visible");
      GameUI.updateCanvasInteractivity();
    });
    document.getElementById("resumeBtn").addEventListener("click", function () {
      if (session.gameMode === "online") {
        document.getElementById("pauseModal").classList.remove("visible");
        return;
      }
      if (session.gameState !== STATE.PAUSED) return;
      BoardView.resumeClock();
      session.gameState = session.prePauseState;
      document.getElementById("pauseModal").classList.remove("visible");
      GameUI.updateCanvasInteractivity();
      if (session.gameState === STATE.PLAYING && session.gameMode === "cpu" && session.currentTurn !== session.humanColor) {
        Match.scheduleCpuTurn(session.gameSessionId);
      }
    });
    document.getElementById("restartBtn").addEventListener("click", Match.resetGame);
    document.getElementById("retireBtn").addEventListener("click", () => session.gameMode === "online" ? (session.friendMatch || OnlineRoom).resign() : Match.surrenderGame());
    document.getElementById("playAgainBtn").addEventListener("click", Match.resetGame);
    document.getElementById("resultHomeBtn").addEventListener("click", Match.returnToHome);
    document.getElementById("resultShareBtn").addEventListener("click", ResultsShare.share);

    // Language modal button & close
    var langBtnEl = document.getElementById("langBtn");
    if (langBtnEl) {
      langBtnEl.addEventListener("click", function () {
        session.langModalOpen = true;
        document.getElementById("langModal").classList.add("visible");
        GameUI.updateCanvasInteractivity();
      });
    }
    var closeLangEl = document.getElementById("closeLangBtn");
    if (closeLangEl) {
      closeLangEl.addEventListener("click", function () {
        session.langModalOpen = false;
        document.getElementById("langModal").classList.remove("visible");
        GameUI.updateCanvasInteractivity();
      });
    }
    var langModalEl = document.getElementById("langModal");
    if (langModalEl) {
      langModalEl.addEventListener("click", function (e) {
        if (e.target === langModalEl) {
          session.langModalOpen = false;
          langModalEl.classList.remove("visible");
          GameUI.updateCanvasInteractivity();
        }
      });
    }

    // PC Keyboard Shortcuts
    document.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var k = e.key;
      if (k === "Escape") {
        if (session.langModalOpen) {
          session.langModalOpen = false;
          document.getElementById("langModal").classList.remove("visible");
          GameUI.updateCanvasInteractivity();
          return;
        }
        if (session.rulesOpen) {
          session.rulesOpen = false;
          document.getElementById("rulesModal").classList.remove("visible");
          GameUI.updateCanvasInteractivity();
          return;
        }
        if (document.getElementById("pauseModal").classList.contains("visible")) {
          document.getElementById("resumeBtn").click();
          return;
        }
        if (session.gameState === STATE.PLAYING || session.gameState === STATE.ANIMATING || session.gameState === STATE.RESULT_WAIT) {
          document.getElementById("pauseBtn").click();
          return;
        }
      }
      if (session.gameState === STATE.HOME || session.gameState === STATE.ONLINE_SETUP || session.gameState === STATE.ONLINE_WAIT || session.rulesOpen || session.langModalOpen) return;
      if ((k === " " || k === "Enter") && session.gameState === STATE.RESULT_WAIT) {
        e.preventDefault();
        Results.showResultModal();
        return;
      }
      if (session.gameState === STATE.PAUSED || session.gameState === STATE.GAMEOVER) return;
      if (k === "v" || k === "V") {
        session.isTopDownView = !session.isTopDownView;
        LiquidAudio.playButtonLiquidSound(document.getElementById("viewToggleBtn"));
        BoardView.updateCameraTarget(false);
        GameUI.updateHud();
      } else if (k === "p" || k === "P") {
        session.showPercentages = !session.showPercentages;
        LiquidAudio.playButtonLiquidSound(document.getElementById("pctToggleBtn"));
        GameUI.updateHud();
        BoardView.updateCellLabels();
      } else if (k === "r" || k === "R") {
        session.rulesOpen = true;
        LiquidAudio.playButtonLiquidSound(document.getElementById("hudRulesBtn"));
        document.getElementById("rulesModal").classList.add("visible");
        GameUI.updateCanvasInteractivity();
      }
    });

    window.addEventListener("resize", function () {
      HomeFluid.resizeHomeFluid();
      BoardView.resizeBoard();
    });
  }

  return {
    bindEvents
  };
})();
