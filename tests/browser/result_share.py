"""Check the result image and both sharing paths without posting to X."""
import os
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright

from online import HOME, cell, wait_board, wait_top_view


def check(browser):
    context = browser.new_context(viewport={"width": 402, "height": 700}, has_touch=True)
    page = context.new_page()
    page.add_init_script("""
      window.shareMode = "cancel";
      window.resultImageText = [];
      const fillText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
        if (!this.canvas.isConnected && this.canvas.width === 720 && this.canvas.height === 884) {
          resultImageText.push(text);
        }
        return fillText.call(this, text, ...args);
      };
      navigator.canShare = data => shareMode !== "unsupported" && data.files.length === 1;
      navigator.share = async data => {
        window.shareData = data;
        if (shareMode === "cancel") throw new DOMException("Cancelled", "AbortError");
        if (shareMode === "fail") throw new DOMException("Unavailable", "NotAllowedError");
      };
    """)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(HOME)
    page.locator('[data-size="6"]').tap()
    page.locator('[data-mode="pvp"]').tap()
    page.locator('[data-color="0"]').tap()
    page.locator("#startGameBtn").tap()
    assert page.evaluate("session.humanColor === 0 && session.currentTurn === 1")
    if not page.evaluate("session.isTopDownView"):
        page.locator("#viewToggleBtn").tap()
    wait_top_view(page)

    cells = [index for index in range(36) if index not in (14, 15, 20, 21)]
    for move, index in enumerate(cells, start=1):
        page.touchscreen.tap(*cell(page, *divmod(index, 6)))
        wait_board(page, move)
    # The CI tap lands over the replay button after the panel appears.
    # On touch engines that hit-test again for click, it must not start a replay.
    page.touchscreen.tap(200, 350)
    expect(page.locator("#resultModal")).to_be_visible()
    assert page.evaluate("session.gameState === STATE.GAMEOVER && session.canonicalMoveLog.length === 32")
    share = page.locator("#resultShareBtn")
    fallback = page.locator("#resultShareFallback")
    expect(share).to_be_enabled(timeout=15000)
    expect(share).to_be_visible()

    share.tap()
    expect(share).to_be_enabled()
    expect(fallback).to_be_hidden()
    payload = page.evaluate("""async () => {
      const file = shareData.files[0];
      const url = URL.createObjectURL(file);
      try {
        const bitmap = new Image();
        bitmap.src = url;
        await bitmap.decode();
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(bitmap, 0, 0);
        const pixels = ctx.getImageData(160, 230, 400, 400).data;
        let light = 0;
        let darkInk = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i] > 145 && pixels[i+1] > 145 && pixels[i+2] > 145) light++;
          if (pixels[i] > pixels[i+1] - 10 && pixels[i+1] < 100 && pixels[i+2] < 100) darkInk++;
        }
        return {name:file.name, type:file.type, width:bitmap.width, height:bitmap.height,
          text:shareData.text, light, darkInk};
      } finally {
        URL.revokeObjectURL(url);
      }
    }""")
    assert (payload["name"], payload["type"], payload["width"], payload["height"]) == (
        "liquid-reversi-result.png", "image/png", 720, 884
    )
    assert payload["light"] > 4000 and payload["darkInk"] > 4000, payload
    result_titles = {"白の勝ち": "白（私）の勝ち", "黒の勝ち": "黒（相手）の勝ち", "引き分け": "引き分け"}
    assert result_titles[page.locator("#resultTitle").inner_text()] in payload["text"]
    assert "黒（相手）" in payload["text"] and "白（私）" in payload["text"]
    assert page.locator("#resultBlackVal").inner_text() in payload["text"]
    assert page.locator("#resultWhiteVal").inner_text() in payload["text"]
    canonical = page.locator('link[rel="canonical"]').get_attribute("href")
    assert payload["text"].endswith(canonical)

    page.evaluate('window.shareMode = "fail"')
    share.tap()
    expect(fallback).to_be_visible()
    download = page.locator("#resultShareDownload")
    expect(download).to_be_visible()
    href = download.get_attribute("href")
    assert page.evaluate("""async url => (await fetch(url)).blob().then(b => b.type)""", href) == "image/png"
    intent = urlparse(page.locator("#resultSharePost").get_attribute("href"))
    params = parse_qs(intent.query)
    assert (intent.netloc, intent.path, params["url"]) == ("x.com", "/intent/tweet", [canonical])
    assert params["text"] == [payload["text"].removesuffix("\n" + canonical)]

    page.locator("#playAgainBtn").tap()
    expect(fallback).to_be_hidden()
    assert page.evaluate("""url => fetch(url).then(() => false, () => true)""", href)
    page.set_viewport_size({"width": 874, "height": 402})
    page.locator("#viewToggleBtn").tap()
    page.locator("#pauseBtn").tap()
    page.locator("#retireBtn").tap()
    expect(share).to_be_in_viewport(ratio=1)
    expect(page.locator("#resultHomeBtn")).to_be_in_viewport(ratio=1)
    page.evaluate('window.shareMode = "unsupported"')
    share.tap()
    expect(fallback).to_be_visible()
    expect(download).to_be_visible()
    assert download.get_attribute("href") != href
    check_player_labels(page, share)
    check_result_tap_is_not_replay(page)
    assert not errors, errors
    context.close()


def check_result_tap_is_not_replay(page):
    page.set_viewport_size({"width": 402, "height": 700})
    replay = page.locator("#playAgainBtn")
    target = replay.bounding_box()
    point = [target["x"] + target["width"] / 2, target["y"] + target["height"] / 2]
    # The share-label fixtures above temporarily use synthetic online results.
    page.evaluate('session.gameMode = "pvp"')
    replay.tap()
    page.evaluate("""() => {
      session.gameState = STATE.RESULT_WAIT;
      GameUI.updateCanvasInteractivity();
    }""")
    # Exercise the compatibility re-hit-test deliberately on both engines.
    # On the old implementation pointerup opens the overlay, so the following
    # click hits its replay button instead of the board and starts another game.
    trace = page.evaluate("""([x,y]) => {
      const hit = () => document.elementFromPoint(x, y);
      const init = {bubbles:true,cancelable:true,clientX:x,clientY:y,
        pointerType:"touch",pointerId:19,isPrimary:true,button:0};
      const start = hit();
      start.dispatchEvent(new PointerEvent("pointerdown",init));
      start.dispatchEvent(new PointerEvent("pointerup",init));
      const target = hit();
      const afterRelease = session.gameState;
      target.dispatchEvent(new MouseEvent("click",init));
      return {afterRelease, clickTarget:target.closest("button")?.id ?? "",
        afterClick:session.gameState};
    }""", point)
    assert trace == {"afterRelease": "RESULT_WAIT", "clickTarget": "", "afterClick": "GAMEOVER"}, trace
    expect(page.locator("#resultModal")).to_be_visible()
    expect(replay).to_be_visible()
    replay.tap()
    expect(page.locator("#resultModal")).to_be_hidden()


def check_player_labels(page, share):
    cases = [
        ("cpu", 0, 0.25, None, None, "白（私）の勝ち", "黒（強者 CPU）", "白（私）"),
        ("cpu", 1, 0.75, 0, None, "白（悪魔 CPU）の勝ち", "黒（私）", "白（悪魔 CPU）"),
        ("online", 1, 0.25, 1, "clock", "黒（私）の勝ち", "黒（私）", "白（相手）"),
        ("online", 0, 0.25, 1, "clock", "黒（相手）の勝ち", "黒（相手）", "白（私）"),
        ("cpu", 1, 0.5, None, None, "引き分け", "黒（私）", "白（強者 CPU）"),
        ("online", 0, 0.25, None, "abandoned", "対局不成立", "黒（相手）", "白（私）"),
    ]
    for mode, color, ratio, winner, reason, outcome, black, white in cases:
        page.evaluate("""([mode, color, ratio, winner, reason, difficulty]) => {
          session.cpuDifficulty = difficulty;
          window.shareMode = "success";
          window.shareData = null;
          window.resultImageText = [];
          session.gameMode = mode;
          session.humanColor = color;
          session.board.fill(ratio);
          session.surrenderWinner = winner;
          Object.defineProperty(OnlineRoom, "finishReason", {value: reason, configurable: true});
          Results.refreshResultModalText();
        }""", [mode, color, ratio, winner, reason, 4 if "悪魔" in outcome else 2])
        # WebKit encodes a fresh high-quality PNG for each synthetic result.
        # Keep the real image, native-share payload and cancellation checks;
        # the runner's shared 5-second locator default is not a product SLA.
        expect(share).to_be_enabled(timeout=15000)
        share.tap()
        payload = page.evaluate("""() => ({
          imageLines: resultImageText,
          text: shareData.text,
          type: shareData.files[0].type
        })""")
        assert payload["type"] == "image/png", payload
        assert payload["imageLines"][1] == outcome, payload
        assert black in payload["imageLines"][2] and white in payload["imageLines"][2], payload
        assert outcome in payload["text"] and black in payload["text"] and white in payload["text"], payload
        if reason == "clock":
            assert "タイムアップ" in payload["imageLines"][3], payload


if __name__ == "__main__":
    with sync_playwright() as pw:
        for browser in (
            pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"),
                               args=["--no-sandbox", "--enable-unsafe-swiftshader"]),
            pw.webkit.launch(),
        ):
            check(browser)
            print(browser.browser_type.name, "result image, cancellation, fallback and replay passed", flush=True)
            browser.close()
