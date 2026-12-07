"use strict";

(() => {
  // Only the registered game should request paid impressions.
  const published = new URL(document.querySelector('link[rel="canonical"]').href);
  if (location.origin !== published.origin || new URL(".", location.href).pathname !== published.pathname) return;

  const modal = document.getElementById("resultModal");
  const slot = document.getElementById("resultSponsor");
  const panel = slot.parentElement;
  const label = document.getElementById("resultSponsorLabel");
  const labels = {
    ja: "広告", en: "Advertisement", es: "Publicidad", pt: "Publicidade", "zh-CN": "广告",
    fr: "Publicité", de: "Werbung", ko: "광고", ru: "Реклама", it: "Pubblicità",
    "zh-TW": "廣告", id: "Iklan", tr: "Reklam", vi: "Quảng cáo", th: "โฆษณา"
  };
  let shownForGame = null;
  let frame = null;
  let loadTimeout;

  function removeFrame() {
    clearTimeout(loadTimeout);
    frame?.remove();
    frame = null;
    slot.hidden = true;
    delete slot.dataset.pending;
    slot.removeAttribute("aria-hidden");
  }

  function update() {
    const style = getComputedStyle(panel);
    const width = panel.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    if (!modal.classList.contains("visible")) {
      // Moving between the finished board and its results is not a new ad request.
      if (!Results.isReviewingBoard()) removeFrame();
      return;
    }
    if (frame && shownForGame !== session.gameSessionId) removeFrame();
    if (width < 300) {
      // Keep an already loaded creative off-screen, not squeezed into a smaller box.
      slot.hidden = true;
      return;
    }
    if (frame) slot.hidden = false;
    label.textContent = labels[document.documentElement.lang] || labels.en;
    if (frame) frame.title = label.textContent;
    if (document.hidden || shownForGame === session.gameSessionId) return;

    shownForGame = session.gameSessionId;
    frame = document.createElement("iframe");
    frame.title = label.textContent;
    frame.width = 300;
    frame.height = 250;
    frame.setAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation");
    frame.referrerPolicy = "origin";
    frame.src = "./assets/result-sponsor.html?v=2";
    slot.dataset.pending = "true";
    slot.setAttribute("aria-hidden", "true");
    slot.hidden = false;
    slot.append(frame);
    loadTimeout = setTimeout(removeFrame, 15000);
  }

  window.addEventListener("message", event => {
    if (!frame || shownForGame !== session.gameSessionId ||
        event.source !== frame.contentWindow || event.origin !== "null") return;
    if (event.data === "result-sponsor-rendered") {
      clearTimeout(loadTimeout);
      delete slot.dataset.pending;
      slot.removeAttribute("aria-hidden");
    }
    if (event.data === "result-sponsor-unavailable") removeFrame();
  });
  new MutationObserver(update).observe(modal, {attributes: true, attributeFilter: ["class"]});
  new MutationObserver(update).observe(document.documentElement, {attributes: true, attributeFilter: ["lang"]});
  new ResizeObserver(update).observe(panel);
  document.addEventListener("visibilitychange", update);
})();
