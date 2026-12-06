"use strict";

const CafeTheme = (function () {
  const storageKey = "liquid_reversi_theme";
  const resultModal = document.getElementById("resultModal");
  const labels = {
    blackInk: "cafeBlack", whiteInk: "cafeWhite",
    blackShort: "cafeBlack", whiteShort: "cafeWhite",
    blackWins: "cafeBlackWins", whiteWins: "cafeWhiteWins",
  };

  function restore() {
    const requested = new URLSearchParams(location.search).get("theme");
    try {
      session.themeMode = localStorage.getItem(storageKey) === "cafe" ? "cafe" : "ink";
    } catch {}
    if (requested === "ink" || requested === "cafe") {
      session.themeMode = requested;
      try {
        localStorage.setItem(storageKey, requested);
      } catch {}
    }

    const cafe = session.themeMode === "cafe";
    document.documentElement.dataset.theme = session.themeMode;
    const link = document.getElementById("cafeThemeLink");
    const destination = new URL(location.href);
    destination.searchParams.set("theme", cafe ? "ink" : "cafe");
    link.href = destination.href;
    if (requested !== "cafe" && requested !== "ink") {
      link.addEventListener("click", event => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        // Give Back an explicit theme after the destination saves its preference.
        const current = new URL(location.href);
        current.searchParams.set("theme", session.themeMode);
        history.replaceState(history.state, "", current);
      });
    }
    document.getElementById("emblemCanvas").hidden = cafe;
    document.getElementById("cafeEmblemCanvas").hidden = !cafe;
    document.getElementById("cafeCurrentBlend").hidden = !cafe;
    document.getElementById("cafeTasting").hidden = !cafe;
    document.getElementById("cafeShowBoardBtn").hidden = !cafe;
  }

  function bindLabels() {
    const root = document.documentElement;
    const cafe = session.themeMode === "cafe";
    const entries = {
      cafeThemeLink: cafe ? "cafeExit" : "cafeEnter",
      cafeShowBoardBtn: "cafeShowBoard",
      cafeReopenResultBtn: "cafeViewResult"
    };
    if (cafe) {
      Object.assign(entries, {
        homeSub: "cafeSubtitle",
        colorBlackTitle: "cafeBlack",
        colorWhiteTitle: "cafeWhite",
        onlinePickBlackLabel: "cafeBlack",
        onlinePickWhiteLabel: "cafeWhite",
        playAgainBtn: "cafeAgain",
        resultHomeBtn: "cafeHome"
      });
    }
    function applyLabels() {
      for (const [id, key] of Object.entries(entries)) {
        document.getElementById(id).textContent = Language.t(key);
      }
    }
    applyLabels();
    new MutationObserver(applyLabels).observe(root, {attributeFilter: ["lang"]});
  }

  function text(key, vars) {
    return Language.t(session.themeMode === "cafe" ? labels[key] ?? key : key, vars);
  }

  function resultVisible() {
    return session.themeMode === "cafe" && resultModal.classList.contains("visible");
  }

  return {restore, bindLabels, text, resultVisible};
})();
