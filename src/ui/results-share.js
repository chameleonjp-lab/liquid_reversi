"use strict";

const ResultsShare = (function () {
  const button = document.getElementById("resultShareBtn");
  const fallback = document.getElementById("resultShareFallback");
  const download = document.getElementById("resultShareDownload");
  const post = document.getElementById("resultSharePost");
  function getGameUrl() {
    const url = new URL(document.querySelector('link[rel="canonical"]').href);
    if (CafeTheme.isDrink()) url.searchParams.set("theme", session.themeMode);
    return url.href;
  }
  let preview = null;

  function clear() {
    if (preview?.imageUrl) URL.revokeObjectURL(preview.imageUrl);
    preview = null;
    download.removeAttribute("href");
    post.removeAttribute("href");
    fallback.hidden = download.hidden = true;
    button.setAttribute("aria-expanded", "false");
    button.disabled = false;
  }

  function prepare(blackRatio, winner, cpuLabel, tasting) {
    clear();
    const title = tasting?.name ?? Language.t("title");
    const mode = document.getElementById("resultMeta").textContent;
    const opponent = cpuLabel ?? Language.t("shareOpponent");
    const sides = ["whiteShort", "blackShort"].map((key, index) => {
      const color = CafeTheme.text(key);
      const player = session.humanColor === index ? Language.t("shareMe") : opponent;
      return Language.t("shareSide", {color, player});
    });
    const outcome = winner !== null ? Language.t("shareWin", {side:sides[winner]}) :
      document.getElementById("resultTitle").textContent;
    const scores = [sides[1] + " " + document.getElementById("resultBlackVal").textContent,
      sides[0] + " " + document.getElementById("resultWhiteVal").textContent];
    const sharedTitle = CafeTheme.isMatcha() ? Language.t("matchaModeTitle") + " · " + title : title;
    const text = [sharedTitle + " · " + outcome, mode, scores.join(" · ")].join("\n");
    const intent = new URL("https://x.com/intent/tweet");
    const gameUrl = getGameUrl();
    intent.search = new URLSearchParams({text, url: gameUrl});
    post.href = intent.href;

    const result = {text, gameUrl, file: null, imageUrl: null};
    preview = result;
    button.disabled = true;
    requestAnimationFrame(() => {
      if (result !== preview) return;
      try {
        const canvas = document.createElement("canvas");
        const width = 720;
        const boardTop = 67;
        canvas.width = width;
        canvas.height = boardTop + width + 97;
        const ctx = canvas.getContext("2d");
        if (!ctx || !BoardView.captureResultBoard(ctx, width, boardTop, blackRatio)) {
          button.disabled = false;
          return;
        }

        ctx.fillStyle = CafeTheme.isMatcha() ? "#122e17" : tasting ? "#1b100b" : "#06130d";
        ctx.fillRect(0, 0, width, boardTop);
        ctx.fillRect(0, boardTop + width, width, canvas.height);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = CafeTheme.isMatcha() ? "#fbf7ec" : tasting ? "#fff2dd" : "#effff6";
        ctx.font = "700 34px system-ui, sans-serif";
        ctx.fillText(sharedTitle, width / 2, boardTop / 2, width - 48);
        ctx.font = "700 32px system-ui, sans-serif";
        ctx.fillText(outcome, width / 2, boardTop + width + 20, width - 48);
        ctx.fillStyle = CafeTheme.isMatcha() ? "#d6e3d2" : tasting ? "#efc28f" : "#b7ebd0";
        ctx.font = "600 27px system-ui, sans-serif";
        ctx.fillText(scores.join("  ·  "), width / 2, boardTop + width + 53, width - 48);
        ctx.font = "500 20px system-ui, sans-serif";
        ctx.fillText(mode, width / 2, boardTop + width + 79, width - 48);

        canvas.toBlob(blob => {
          if (result !== preview) return;
          if (blob) result.file = new File([blob], "liquid-reversi-result.png", {type: blob.type});
          button.disabled = false;
        }, "image/png");
      } catch (error) {
        console.warn("[LiquidReversi] Could not create the result image", error);
        button.disabled = false;
      }
    });
  }

  async function share() {
    const result = preview;
    if (!result) return;
    if (result.file && navigator.share && navigator.canShare) {
      const data = {text: result.text + "\n" + result.gameUrl, files: [result.file]};
      try {
        if (navigator.canShare(data)) {
          button.disabled = true;
          await navigator.share(data);
          return;
        }
      } catch (error) {
        if (error.name === "AbortError") return;
      } finally {
        if (result === preview) button.disabled = false;
      }
    }
    if (result !== preview) return;
    if (result.file) {
      result.imageUrl ??= URL.createObjectURL(result.file);
      download.href = result.imageUrl;
      download.hidden = false;
    }
    fallback.hidden = false;
    button.setAttribute("aria-expanded", "true");
    (download.hidden ? post : download).focus();
  }

  return {prepare, share, clear};
})();
