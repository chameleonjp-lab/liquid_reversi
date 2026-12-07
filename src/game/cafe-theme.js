"use strict";

const CafeTheme = (function () {
  const storageKey = "liquid_reversi_theme";
  const resultModal = document.getElementById("resultModal");
  const labels = {
    blackInk: "cafeBlack", whiteInk: "cafeWhite",
    blackShort: "cafeBlack", whiteShort: "cafeWhite",
    blackWins: "cafeBlackWins", whiteWins: "cafeWhiteWins",
  };

  const themes = new Set(["ink", "cafe", "matcha"]);
  const matchaLabels = {
    blackInk:"matchaBlack", whiteInk:"matchaWhite",
    blackShort:"matchaBlack", whiteShort:"matchaWhite",
    blackWins:"matchaBlackWins", whiteWins:"matchaWhiteWins",
  };
  const isDrink = () => session.themeMode !== "ink";
  const isMatcha = () => session.themeMode === "matcha";
  function note(stats, lang) {
    return (isMatcha() ? MatchaNotes : CafeNotes).at(stats, lang);
  }

  function restore() {
    const requested = new URLSearchParams(location.search).get("theme");
    try {
      const stored = localStorage.getItem(storageKey);
      session.themeMode = themes.has(stored) ? stored : "ink";
    } catch {}
    if (themes.has(requested)) {
      session.themeMode = requested;
      try {
        localStorage.setItem(storageKey, requested);
      } catch {}
    }

    document.documentElement.dataset.theme = session.themeMode;
    document.documentElement.toggleAttribute("data-drink-theme", isDrink());
    for (const [id, mode] of [["cafeThemeLink","cafe"],["matchaThemeLink","matcha"]]) {
      const link = document.getElementById(id);
      const active = session.themeMode === mode;
      const destination = new URL(location.href);
      destination.searchParams.set("theme", active ? "ink" : mode);
      link.href = destination.href;
      if (active) link.setAttribute("aria-current", "true");
      if (!themes.has(requested)) {
        link.addEventListener("click", event => {
          if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
          const current = new URL(location.href);
          current.searchParams.set("theme", session.themeMode);
          history.replaceState(history.state, "", current);
        });
      }
    }
    document.getElementById("emblemCanvas").hidden = isDrink();
    for (const id of ["cafeEmblemCanvas","cafeCurrentBlend","cafeTasting","cafeShowBoardBtn"])
      document.getElementById(id).hidden = !isDrink();
  }

  function bindLabels() {
    const root = document.documentElement;
    const cafe = session.themeMode === "cafe";
    const entries = {
      cafeThemeLink: cafe ? "cafeExit" : "cafeEnter",
      matchaThemeLink: isMatcha() ? "cafeExit" : "matchaEnter",
      cafeShowBoardBtn: isMatcha() ? "matchaShowBoard" : "cafeShowBoard",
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
    if (isMatcha()) {
      Object.assign(entries, {
        homeSub:"matchaSubtitle", colorBlackTitle:"matchaBlack", colorWhiteTitle:"matchaWhite",
        onlinePickBlackLabel:"matchaBlack", onlinePickWhiteLabel:"matchaWhite",
        playAgainBtn:"matchaAgain", resultHomeBtn:"cafeHome",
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
    const themeLabels = isMatcha() ? matchaLabels : isDrink() ? labels : {};
    return Language.t(themeLabels[key] ?? key, vars);
  }

  function resultVisible() {
    return isDrink() && resultModal.classList.contains("visible");
  }

  return {restore, bindLabels, text, resultVisible, isDrink, isMatcha, note};
})();
