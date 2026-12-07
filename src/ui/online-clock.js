"use strict";

const OnlineClock = (() => {
  const el = id => document.getElementById(id);
  let countdown, turnEndsAt, warningTurn, lowestAlertSecond = 11;
  function show(phase, turnMs, turn, remainingMs) {
    clearInterval(countdown);
    const panel = el("reconnectPanel");
    panel.hidden = phase !== "reconnecting";
    const clock = el("onlineTurnClock");
    clock.hidden = turnMs == null;
    turnEndsAt = phase === "playing" && !clock.hidden ? performance.now() + turnMs : null;
    if (turn !== warningTurn) {
      warningTurn = turn;
      lowestAlertSecond = 11;
    }
    const frame = el("turnWarningFrame");
    if (turnEndsAt == null) {
      clock.classList.remove("urgent", "critical");
      frame.hidden = true;
    }
    if (panel.hidden && clock.hidden) return;
    const until = performance.now() + (remainingMs ?? 0);
    function tick() {
      if (!panel.hidden) {
        const seconds = Math.max(0, Math.ceil((until - performance.now()) / 1000));
        el("reconnectSeconds").textContent = Language.t("reconnectSeconds", {n:seconds});
      }
      if (!clock.hidden) {
        const ms = turnEndsAt == null ? turnMs : turnEndsAt - performance.now();
        const secs = Math.max(0, Math.ceil(ms / 1000));
        el("turnClockValue").textContent = Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0");
        clock.classList.toggle("urgent", turnEndsAt != null && secs <= 10 && secs > 0);
        const critical = turnEndsAt != null && secs > 0 && secs <= 5;
        clock.classList.toggle("critical", critical);
        frame.hidden = !critical;
        if (turnEndsAt != null && secs > 0 && secs < lowestAlertSecond) {
          lowestAlertSecond = secs;
          if (!document.hidden) LiquidAudio.playTurnAlert();
        }
        if (secs === 0) GameUI.updateCanvasInteractivity();
      }
    }
    tick();
    countdown = setInterval(tick, 200);
  }
  return {show, hasTime:() => turnEndsAt == null || performance.now() < turnEndsAt};
})();
