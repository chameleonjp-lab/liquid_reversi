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
  const placement = {width: 320, height: 50};
  let shownForGame = null;
  let frame = null;
  let pendingURL = null;

  function removeFrame() {
    frame?.remove();
    frame = null;
    pendingURL = null;
    slot.hidden = true;
  }

  async function loadPlacement(pending) {
    try {
      const response = await fetch("./assets/result-sponsor.html?v=4", {mode: "same-origin", redirect: "error"});
      if (!response.ok) throw new Error("Placement unavailable");
      const html = await response.text();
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
      pendingURL = "data:text/html;charset=utf-8," + encodeURIComponent(wrapper);
      update();
    } catch {
      if (frame === pending) removeFrame();
    }
  }

  function update() {
    if (frame && shownForGame !== session.gameSessionId) removeFrame();
    if (!modal.classList.contains("visible")) {
      // Moving between the finished board and its results is not a new ad request.
      if (!Results.isReviewingBoard()) removeFrame();
      return;
    }
    const style = getComputedStyle(panel);
    const width = panel.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    if (width < (frame ? Number(frame.width) : placement.width)) {
      slot.hidden = true;
      return;
    }
    label.textContent = labels[document.documentElement.lang] || labels.en;
    if (frame) {
      frame.title = label.textContent;
      slot.hidden = false;
      // A player can switch to board review while the local file is loading.
      if (pendingURL && !document.hidden) {
        frame.src = pendingURL;
        pendingURL = null;
      }
      return;
    }
    if (document.hidden || shownForGame === session.gameSessionId) return;

    shownForGame = session.gameSessionId;
    frame = document.createElement("iframe");
    frame.title = label.textContent;
    frame.width = placement.width;
    frame.height = placement.height;
    // AdMax writes to its own blank child frame. Only a data: document with
    // a unique opaque origin may use these flags. Never load a site URL or srcdoc.
    frame.setAttribute("sandbox", "allow-same-origin allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation");
    // Give the provider a visible, full-size viewport from the first layout.
    // Late and viewability-triggered ads must not depend on a ready signal.
    slot.append(frame);
    slot.hidden = false;
    loadPlacement(frame);
  }

  window.addEventListener("message", event => {
    if (!frame || shownForGame !== session.gameSessionId ||
        event.source !== frame.contentWindow || event.origin !== "null") return;
    if (event.data?.type === "result-sponsor-size") {
      const {width, height} = event.data;
      if (!((width === 320 && (height === 50 || height === 100)) || (width === 300 && height === 250))) return;
      frame.width = width;
      frame.height = height;
      update();
    }
    if (event.data === "result-sponsor-unavailable") removeFrame();
  });
  new MutationObserver(update).observe(modal, {attributes: true, attributeFilter: ["class"]});
  new MutationObserver(update).observe(document.documentElement, {attributes: true, attributeFilter: ["lang"]});
  new ResizeObserver(update).observe(panel);
  document.addEventListener("visibilitychange", update);
})();
