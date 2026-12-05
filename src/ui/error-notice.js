"use strict";

const ErrorNotice = (function () {
  function showError(msg) {
    var ov = document.getElementById("errorOverlay");
    var el = document.getElementById("errorMessage");
    if (el) el.textContent = String(msg || "Unknown error");
    if (ov) ov.classList.add("visible");
  }
  window.onerror = function (message, source, lineno) {
    console.error("[LiquidOthello]", message, source, lineno);
    return false;
  };

  return {
    showError
  };
})();
