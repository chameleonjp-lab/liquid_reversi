"use strict";

(() => {
  // Only the registered game should request paid impressions.
  const published = new URL(document.querySelector('link[rel="canonical"]').href);
  const hosts = ["https://chameleonjp-lab.github.io", "https://chameleonjp.com"];
  if (!hosts.includes(location.origin) || location.origin !== published.origin ||
      published.pathname !== "/liquid_reversi/" || new URL(".", location.href).pathname !== published.pathname) return;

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
    if (width < (frame ? Number(frame.width) : 320)) {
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
    frame.width = 320;
    frame.height = 250;
    // AdMax writes to its own blank child frame. Only a data: document with
    // a unique opaque origin may use these flags. Never load a site URL or srcdoc.
    frame.setAttribute("sandbox", "allow-same-origin allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation");
    const pending = frame;
    fetch("./assets/result-sponsor.html?v=3", {mode: "same-origin", redirect: "error"})
      .then(response => {
        if (!response.ok) throw new Error("Placement unavailable");
        return response.text();
      })
      .then(html => {
        if (frame !== pending) return;
        // A blank creative inherits the URL of the tag's document. Nest the
        // tag inside the opaque wrapper so // asset links resolve to HTTPS.
        const tag = document.createElement("iframe");
        tag.title = pending.title;
        tag.srcdoc = html;
        const wrapper = `<!doctype html><meta charset="utf-8"><base href="${location.origin}/">
          <style>body{margin:0}iframe{border:0;display:block;width:100vw;height:100vh}</style>
          <script>function reportSponsor(value){parent.postMessage(value,"${location.origin}")}</script>
          <body>${tag.outerHTML}`;
        pending.src = "data:text/html;charset=utf-8," + encodeURIComponent(wrapper);
      })
      .catch(() => { if (frame === pending) removeFrame(); });
    slot.dataset.pending = "true";
    slot.setAttribute("aria-hidden", "true");
    slot.hidden = false;
    slot.append(frame);
    loadTimeout = setTimeout(removeFrame, 15000);
  }

  window.addEventListener("message", event => {
    if (!frame || !slot.dataset.pending || shownForGame !== session.gameSessionId ||
        event.source !== frame.contentWindow || event.origin !== "null") return;
    if (event.data?.type === "result-sponsor-rendered") {
      const {width, height} = event.data;
      if (!((width === 320 && (height === 50 || height === 100)) || (width === 300 && height === 250))) return;
      clearTimeout(loadTimeout);
      frame.width = width;
      frame.height = height;
      delete slot.dataset.pending;
      slot.removeAttribute("aria-hidden");
      update();
    }
    if (event.data === "result-sponsor-unavailable") removeFrame();
  });
  new MutationObserver(update).observe(modal, {attributes: true, attributeFilter: ["class"]});
  new MutationObserver(update).observe(document.documentElement, {attributes: true, attributeFilter: ["lang"]});
  new ResizeObserver(update).observe(panel);
  document.addEventListener("visibilitychange", update);
})();
