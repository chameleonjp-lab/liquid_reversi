"use strict";

const Language = (function () {
  var I18N = Object.create(null);
  var LANG_ORDER = ["ja","en","es","pt","zh-CN","fr","de","ko","ru","it","zh-TW","id","tr","vi","th"];
  var currentLang = "ja";

  function restoreLanguage(useBrowserLanguage = false) {
    try {
      var savedLang = localStorage.getItem("othellol_water_lang");
      if (savedLang && I18N[savedLang]) { currentLang = savedLang; return; }
    } catch (e) {}
    if (useBrowserLanguage) {
      for (const tag of navigator.languages || [navigator.language]) {
        try {
          const locale = new Intl.Locale(tag);
          const code = locale.language === "zh" ?
            (locale.maximize().script === "Hant" ? "zh-TW" : "zh-CN") : locale.language;
          if (I18N[code]) { currentLang = code; return; }
        } catch {}
      }
    }
  }

  function t(key, vars) {
    var pack = I18N[currentLang] || I18N.ja;
    var val = pack[key] !== undefined ? pack[key] : (I18N.ja[key] !== undefined ? I18N.ja[key] : key);
    if (vars && typeof val === "string") {
      for (var k in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, k)) {
          val = val.split("{" + k + "}").join(String(vars[k]));
        }
      }
    }
    return val;
  }

  function getDiffName(lv) {
    return t("diff" + lv);
  }

  function applyLanguage() {
    document.documentElement.lang = currentLang;
    document.title = t("docTitle");

    var map = {
      homeTitle: "title",
      homeSub: "subtitle",
      secBoardSize: "secBoardSize",
      sizeSub6: "sizeSub6",
      sizeSub8: "sizeSub8",
      sizeSub10: "sizeSub10",
      secMode: "secMode",
      modeCpuTitle: "modeCpuTitle",
      modeCpuSub: "modeCpuSub",
      modePvpTitle: "modePvpTitle",
      modePvpSub: "modePvpSub",
      modeOnlineTitle: "modeOnlineTitle",
      modeOnlineSub: "modeOnlineSub",
      resumeOnlineBtn: "resumeMatch",
      turnClockLabel: "turnClock",
      reconnectLabel: "reconnectWait",
      createRoomBtn: "createRoom",
      joinRoomBtn: "joinRoom",
      randomIdLabel: "randomIdLabel",
      refreshRandomIdBtn: "refreshId",
      onlineColorTitle: "onlinePickColorTitle",
      onlinePickBlackLabel: "blackInk",
      onlinePickWhiteLabel: "whiteInk",
      onlineCancelColorBtn: "backHome",
      onlineWaitTitle: "onlineWaitTitle",
      onlineWaitSub: "onlineWaitSub",
      onlineWaitHomeBtn: "backHome",
      onlineDailyLimitTitle: "modeOnlineTitle",
      onlineDailyLimitClose: "close",
      secDiff: "secDiff",
      diffLabel1: "diff1",
      diffLabel2: "diff2",
      diffLabel3: "diff3",
      diffLabel4: "diff4",
      secRules: "hudRules",
      secColor: "secColor",
      colorBlackTitle: "blackInk",
      colorWhiteTitle: "whiteInk",
      startGameBtn: "startGame",
      standardRuleBtn: "standardRule",
      fairRuleBtn: "fairRule",
      onlineFairRuleLabel: "onlineFairRule",
      onlineWaitRule: "fairRule",
      homeRulesBtn: "viewRules",
      otherGamesBtn: "otherGames",
      stayRoomBtn: "stayRoom",
      hudRulesBtn: "hudRules",
      resultWaitBanner: "tapForResult",
      pcShortcutHint: "pcHint",
      pauseModalTitle: "pauseTitle",
      resumeBtn: "resume",
      restartBtn: "restart",
      retireBtn: "retire",
      rulesModalTitle: "rulesTitle",
      closeRulesBtn: "close",
      langModalTitle: "langTitle",
      closeLangBtn: "close",
      playAgainBtn: "playAgain",
      resultHomeBtn: "backHome",
      resultShareBtn: "shareResult",
      resultShareDownload: "saveResultImage",
      resultSharePost: "openXDraft",
      errorTitle: "errorTitle",
      closeErrorBtn: "close"
    };
    for (var id in map) {
      var el = document.getElementById(id);
      if (el) el.textContent = t(map[id]);
    }

    var roomInputEl = document.getElementById("roomIdInput");
    if (roomInputEl) roomInputEl.placeholder = t("roomIdPlaceholder");

    // Rebuild Rules list safely via DOM nodes
    var rulesList = document.getElementById("rulesList");
    if (rulesList) {
      rulesList.innerHTML = "";
      var items = [
        [t("standardRule") + "　", t("standardRuleHelp")],
        [t("fairRule") + "　", t("fairRuleHelp")],
        [t("secDiff") + "　", t("cpuRuleHelp")],
        ...t("rules")
      ];
      if (Array.isArray(items)) {
        for (var i = 0; i < items.length; i++) {
          var li = document.createElement("li");
          var st = document.createElement("strong");
          st.textContent = items[i][0];
          li.appendChild(st);
          li.appendChild(document.createTextNode(items[i][1]));
          rulesList.appendChild(li);
        }
      }
    }

    // Highlight active language in grid
    var lBtns = document.querySelectorAll("[data-lang]");
    for (var j = 0; j < lBtns.length; j++) {
      lBtns[j].classList.toggle("liquid-pill-active", lBtns[j].getAttribute("data-lang") === currentLang);
    }

    GameUI.updateGraphicsLabel();
    GameUI.refreshHomeSelections();
    FriendRoom.translate();
    OnlineRoom.refreshRuleLabels();
    OnlineRoom.refreshDailyLimitNotice();
    GameUI.updateHud();
    var waitIdEl = document.getElementById("onlineWaitRoomId");
    if (waitIdEl) waitIdEl.textContent = t("onlineRoomIdLine", { id: session.onlineRoomId || "0000" });
    if (session.gameState === STATE.GAMEOVER) {
      Results.refreshResultModalText();
    }
  }

  function buildLanguageGrid() {
    var grid = document.getElementById("langGrid");
    if (!grid) return;
    grid.innerHTML = "";
    for (var i = 0; i < LANG_ORDER.length; i++) {
      var code = LANG_ORDER[i];
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "game-btn lang-opt-btn";
      btn.setAttribute("data-lang", code);
      btn.textContent = I18N[code].native;
      btn.addEventListener("click", (function (c) {
        return function () {
          currentLang = c;
          try { localStorage.setItem("othellol_water_lang", c); } catch (e) {}
          applyLanguage();
          session.langModalOpen = false;
          document.getElementById("langModal").classList.remove("visible");
          GameUI.updateCanvasInteractivity();
        };
      })(code));
      grid.appendChild(btn);
    }
  }

  return {
    restoreLanguage,
    t,
    getDiffName,
    applyLanguage,
    buildLanguageGrid,
    packs: I18N
  };
})();
