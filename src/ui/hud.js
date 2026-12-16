"use strict";

const GameUI = (function () {
  function triggerButtonLiquidEffect(btn, clientX, clientY) {
    if (!btn || session.lowGraphics) return;
    btn.classList.remove("liquid-jelly");
    void btn.offsetWidth;
    btn.classList.add("liquid-jelly");

    var rect = btn.getBoundingClientRect();
    var rx = (clientX != null ? clientX : rect.left + rect.width * 0.5) - rect.left;
    var ry = (clientY != null ? clientY : rect.top + rect.height * 0.5) - rect.top;
    var size = Math.max(rect.width, rect.height);
    var rip = document.createElement("span");
    rip.className = "btn-liquid-ripple";
    rip.style.width = size + "px";
    rip.style.height = size + "px";
    rip.style.left = rx + "px";
    rip.style.top = ry + "px";
    btn.appendChild(rip);

    var removed = false;
    function cleanup() {
      if (!removed) {
        removed = true;
        if (rip.parentNode) rip.parentNode.removeChild(rip);
      }
    }
    rip.addEventListener("animationend", cleanup);
    setTimeout(cleanup, 650);
  }

  function updateGraphicsLabel() {
    document.getElementById("homeGraphicsBtn").textContent = Language.t(session.lowGraphics ? "graphicsLow" : "graphicsHigh");
  }

  function refreshHomeSelections() {
    var sizeBtns = document.querySelectorAll("[data-size]");
    for (var i = 0; i < sizeBtns.length; i++) {
      var s = parseInt(sizeBtns[i].getAttribute("data-size"), 10);
      sizeBtns[i].classList.toggle("liquid-pill-active", s === session.boardSize);
    }
    var modeBtns = document.querySelectorAll("[data-mode]");
    for (var j = 0; j < modeBtns.length; j++) {
      var m = modeBtns[j].getAttribute("data-mode");
      modeBtns[j].classList.toggle("liquid-pill-active", m === session.gameMode);
    }
    var diffBtns = document.querySelectorAll("[data-diff]");
    for (var k = 0; k < diffBtns.length; k++) {
      var d = parseInt(diffBtns[k].getAttribute("data-diff"), 10);
      diffBtns[k].classList.toggle("liquid-pill-active", d === session.cpuDifficulty);
    }
    var colBtns = document.querySelectorAll("[data-color]");
    for (var c = 0; c < colBtns.length; c++) {
      var col = parseInt(colBtns[c].getAttribute("data-color"), 10);
      colBtns[c].classList.remove("liquid-ink-black-active", "liquid-ink-white-active");
      if (col === session.humanColor) {
        colBtns[c].classList.add(col === 1 ? "liquid-ink-black-active" : "liquid-ink-white-active");
      }
    }
    for (const button of document.querySelectorAll("[data-rule]")) {
      const active = button.dataset.rule === session.homeRuleMode;
      button.classList.toggle("liquid-pill-active", active);
      button.setAttribute("aria-pressed", active);
    }
    const fair = session.homeRuleMode === "fair";
    document.getElementById("colorBlackSub").textContent = Language.t(fair ? "fairBlackOrder" : "firstMove");
    document.getElementById("colorWhiteSub").textContent = Language.t(fair ? "fairWhiteOrder" : "secondMove");

    var isCpu = session.gameMode === "cpu";
    var isOnline = session.gameMode === "online";
    document.getElementById("cpuDiffSection").style.display = isCpu ? "block" : "none";
    document.getElementById("playerColorSection").style.display = isOnline ? "none" : "block";
    var onlineSec = document.getElementById("onlineSection");
    if (onlineSec) onlineSec.style.display = isOnline ? "block" : "none";
    document.getElementById("homeRuleChoices").hidden = isOnline;
    var startBtnEl = document.getElementById("startGameBtn");
    if (startBtnEl) startBtnEl.style.display = isOnline ? "none" : "block";
    if (!isOnline) {
      var noteEl = document.getElementById("onlineStatusNote");
      if (noteEl) noteEl.classList.remove("visible");
    }
  }

  function formatCellPercentage(displayRatio, committedRatio = displayRatio) {
    const displayed = Math.round(displayRatio * 100);
    const displaySide = Math.sign(BoardRules.floatToQ(displayRatio) - 5000);
    const committedSide = Math.sign(BoardRules.floatToQ(committedRatio) - 5000);
    // A moving texture may lag, but a label must not signal the wrong side of 50%.
    const pct = displaySide === committedSide ? displayed : Math.round(committedRatio * 100);
    if (pct !== 50 || committedSide === 0) return pct + "%";
    return (committedSide < 0 ? "<" : ">") + "50%";
  }

  function updateHud() {
    var stats = BoardRules.computeBoardStats(session.board, session.boardSize);
    var fmt = BoardRules.formatPctPair(stats.blackPct);

    document.getElementById("blackPctText").textContent = CafeTheme.text("blackShort") + " " + fmt.bStr + "%";
    document.getElementById("whitePctText").textContent = CafeTheme.text("whiteShort") + " " + fmt.wStr + "%";
    document.getElementById("blackRatioBar").style.width = stats.blackPct.toFixed(2) + "%";
    const quietFinish = session.ruleMode === "fair" && stats.remaining === 1 &&
      [STATE.PLAYING, STATE.ANIMATING, STATE.PAUSED].includes(session.gameState);
    document.getElementById("remainingText").textContent = quietFinish ?
      Language.t("fairFinalMove") : Language.t("remaining", { n: stats.remaining });

    if (CafeTheme.isDrink()) {
      document.getElementById("cafeCurrentBlend").textContent =
        CafeTheme.note(stats, document.documentElement.lang).name;
    }
    var turnDot = document.getElementById("turnDot");
    var turnText = document.getElementById("turnText");
    const online = session.gameMode === "online";
    const menuLabel = Language.t(online ? "modeOnlineTitle" : "pauseTitle");
    document.getElementById("pauseBtn").setAttribute("aria-label", menuLabel);
    document.getElementById("pauseModalTitle").textContent = menuLabel;
    document.getElementById("pcShortcutHint").hidden = online;
    const finished = session.gameState === STATE.RESULT_WAIT || session.gameState === STATE.GAMEOVER;
    const pill = turnText.parentElement;
    pill.classList.toggle("online-your-turn", online && !finished && session.currentTurn === session.humanColor);
    pill.classList.toggle("online-their-turn", online && !finished && session.currentTurn !== session.humanColor);
    document.getElementById("restartBtn").hidden = online;
    document.getElementById("playAgainBtn").hidden = online;
    document.getElementById("stayRoomBtn").hidden = !online || !OnlineRoom.canStay();
    document.getElementById("stayRoomBtn").disabled = online && OnlineRoom.stayPending;
    document.getElementById("retireBtn").textContent = Language.t(online && OnlineRoom.isGuest ? "resignExit" : "retire");
    if (finished) {
      turnDot.className = "ink-dot " + (stats.blackPct >= stats.whitePct ? "black" : "white");
      turnText.textContent = Language.t("gameOver");
    } else {
      turnDot.className = "ink-dot " + (session.currentTurn === 1 ? "black" : "white");
      var inkName = CafeTheme.text(session.currentTurn === 1 ? "blackInk" : "whiteInk");
      if (session.gameMode === "cpu") {
        if (session.currentTurn === session.humanColor) {
          turnText.textContent = Language.t("turnYour", { ink: inkName });
        } else {
          turnText.textContent = Language.t("turnCpu", { ink: inkName, diff: Language.getDiffName(session.cpuDifficulty) });
        }
      } else if (online) {
        turnText.textContent = Language.t(session.currentTurn === session.humanColor ? "yourTurn" : "theirTurn");
        if (CafeTheme.isDrink()) turnText.textContent += " · " + inkName;
      } else {
        turnText.textContent = Language.t("turnPvp", {ink: inkName});
      }
    }

    var viewBtn = document.getElementById("viewToggleBtn");
    viewBtn.textContent = session.isTopDownView ? Language.t("viewTop") : Language.t("viewOblique");
    viewBtn.classList.toggle("liquid-pill-active", session.isTopDownView);

    var pctBtn = document.getElementById("pctToggleBtn");
    pctBtn.textContent = session.showPercentages ? Language.t("pctOn") : Language.t("pctOff");
    pctBtn.classList.toggle("liquid-pill-active", session.showPercentages);

    var waitBanner = document.getElementById("resultWaitBanner");
    waitBanner.classList.toggle("visible", session.gameState === STATE.RESULT_WAIT);
  }

  function updateCanvasInteractivity() {
    var container = document.getElementById("canvas-container");
    var canTap = !session.rulesOpen && !session.langModalOpen && ((session.gameState === STATE.PLAYING && (session.gameMode !== "online" || OnlineRoom.canMove())) || session.gameState === STATE.RESULT_WAIT);
    container.classList.toggle("interactive", canTap);
    if (!canTap) BoardView.hideHover();
  }

  return {
    triggerButtonLiquidEffect,
    updateGraphicsLabel,
    refreshHomeSelections,
    formatCellPercentage,
    updateHud,
    updateCanvasInteractivity
  };
})();
