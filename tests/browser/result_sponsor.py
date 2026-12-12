"""Exercise the actual result views with local responses, never paid impressions."""
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ORIGINAL = "https://chameleonjp-lab.github.io/liquid_reversi/"
GAME = "https://chameleonjp.com/liquid_reversi/"
TAG = "https://adm.shinobi.jp/s/8f5abe825e142cfc1c7d573a4c3bd335"
BANNER = """
const child = document.createElement('iframe');
child.style.border = '0';
child.width = 320;
child.height = 50;
document.currentScript.parentElement.append(child);
const doc = child.contentWindow.document;
doc.open();
doc.write('<body style="margin:0"><script src="//example.invalid/banner.js"></script>');
doc.close();
"""
# Use a div with a background. The old detector never saw this visible creative.
DRAW = """document.write('<div id="sample" style="width:320px;height:50px;background:#1450a4;color:white">Test banner</div>')"""
FINISH = """() => {
  let state = OthellolCore.exportState();
  const n = state.boardSize;
  for (let i = 0; i < n*n; i++) {
    if (state.cells[i] < 0) state = OthellolCore.applyMove(state, Math.floor(i/n), i%n, state.turn).nextState;
  }
  return OthellolCore.syncFromNetworkState(state);
}"""


def start_online(page, sockets, rule, size, reason):
    if rule == "fair":
        page.locator("#onlineFairRule").check()
    page.locator("#createRoomBtn").tap()
    page.locator("#onlinePickBlackBtn").tap()
    for _ in range(100):
        if sockets:
            break
        page.wait_for_timeout(20)
    assert len(sockets) == 1
    state = dict(code="1234", role="host", color=1, winner=None, turnMs=20000,
                 round="17811f46-44ed-4342-a37d-ea55b91d17f1",
                 board=page.evaluate("([n,ruleMode]) => BoardRules.createCanonicalState(n, {ruleMode})", [size, rule]))
    for phase in ("waiting", "playing"):
        sockets[0].send(json.dumps(dict(state, phase=phase)))
    page.wait_for_function("session.gameState === STATE.PLAYING")
    expect(page.locator("#resultSponsor iframe")).to_have_count(0)
    sockets[0].send(json.dumps(dict(state, phase="finished", winner=None if reason == "abandoned" else 1,
                                    reason=reason)))


def check(browser, theme, mode, rule, size, difficulty=3, reason="clock", game=GAME, lifecycle=False):
    requests, sockets, errors = [], [], []
    response = "banner"
    with browser.new_context(viewport={"width": 402, "height": 874}, is_mobile=True, has_touch=True) as context:
        def serve(route):
            url = route.request.url
            if url == TAG:
                requests.append(url)
                if response == "blocked":
                    return route.abort()
                body = BANNER if response == "banner" else response
                return route.fulfill(content_type="application/javascript", body=body)
            if url == "https://example.invalid/banner.js":
                return route.fulfill(content_type="application/javascript", body=DRAW)
            if url == "https://example.invalid/photo.svg":
                return route.fulfill(content_type="image/svg+xml", body=(
                    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="250">'
                    '<rect width="300" height="250" fill="green"/></svg>'
                ))
            if url.startswith(game):
                path = urlsplit(url).path.removeprefix("/liquid_reversi/") or "index.html"
                if path == "index.html":
                    body = (ROOT / path).read_text().replace(ORIGINAL, game)
                    return route.fulfill(body=body, content_type="text/html")
                return route.fulfill(path=ROOT / path)
            if url.endswith("/rooms"):
                return route.fulfill(json=[], headers={"access-control-allow-origin": "*"})
            return route.abort()

        context.route("**/*", serve)
        context.route_web_socket("**/*", lambda ws: sockets.append(ws))
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script("""if (window === top) {
          localStorage.setItem("liquid_reversi_low_graphics", "1");
          localStorage.setItem("othellol_water_lang", "ja");
        }""")
        if lifecycle:
            page.goto(game + "assets/result-sponsor.html")
            assert not requests, "Opening the placement directly must not request an ad"
        page.goto(game + "?theme=" + theme)
        page.locator(f'[data-size="{size}"]').tap()
        page.locator(f'[data-mode="{mode}"]').tap()
        if mode == "online":
            start_online(page, sockets, rule, size, reason)
        else:
            if mode == "cpu":
                page.locator(f'[data-diff="{difficulty}"]').tap()
            page.locator(f'[data-rule="{rule}"]').tap()
            page.locator("#startGameBtn").tap()
            assert not requests
            if lifecycle or (mode == "cpu" and rule == "fair"):
                page.locator("#pauseBtn").tap()
                assert not requests
                page.locator("#retireBtn").tap()
            else:
                assert page.evaluate(FINISH)
                assert not requests
                page.keyboard.press("Enter")

        slot = page.locator("#resultSponsor")
        outer = slot.locator("iframe")
        panel = page.locator("#resultModal .modal-box")
        board = page.locator("#resultBoardWindow")
        home = page.locator("#resultHomeBtn")
        share = page.locator("#resultShareBtn")
        review = page.locator("#cafeShowBoardBtn")
        target = outer.content_frame.frame_locator("iframe").frame_locator("iframe").locator("#sample")
        expect(page.locator("#resultModal")).to_be_visible()
        assert page.evaluate("[session.themeMode, session.gameMode, session.ruleMode, session.boardSize]") == [theme, mode, rule, size]
        if mode == "cpu":
            assert page.evaluate("session.cpuDifficulty") == difficulty
        if mode == "online":
            assert page.evaluate("OnlineRoom.finishReason") == reason
        expect(outer).to_have_count(1)
        expect(page.locator("#resultSponsorLabel")).to_have_text("広告")
        expect(target).to_be_in_viewport(ratio=0.99)
        expect(slot).to_have_css("opacity", "1")
        assert slot.evaluate("""ad => {
          const buttons = Array.from(document.querySelectorAll('#resultModal button')).filter(b => !b.hidden);
          return buttons.every(button =>
            Boolean(button.compareDocumentPosition(ad) & Node.DOCUMENT_POSITION_FOLLOWING)
            && ad.getBoundingClientRect().top - button.getBoundingClientRect().bottom >= 16);
        }""")
        assert panel.evaluate("e => e.scrollTop === 0 && e.scrollHeight <= e.clientHeight + 1")
        assert board.bounding_box()["y"] + board.bounding_box()["height"] <= panel.bounding_box()["y"]
        for button in (home, share, review):
            expect(button).to_be_in_viewport(ratio=1)
        if theme != "ink":
            assert 46 <= page.locator("#cafeResultCup").bounding_box()["width"] <= 72
        assert target.bounding_box() == outer.bounding_box()
        assert target.evaluate("""() => {
          try { void top.document; return false; } catch {}
          try { void localStorage.length; return false; } catch {}
          return origin === "null";
        }""")
        assert outer.evaluate("f => f.src.startsWith('data:text/html;charset=utf-8,') && !f.hasAttribute('srcdoc')")
        expect(outer).to_have_attribute("sandbox", "allow-same-origin allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation")
        assert requests == [TAG]
        assert not errors, errors
        if not lifecycle:
            return

        for w, h in [(390, 844), (430, 932), (874, 402), (402, 700), (320, 568),
                     (331, 568), (341, 584), (520, 320), (549, 325), (568, 320), (700, 402)]:
            page.set_viewport_size({"width": w, "height": h})
            page.wait_for_function("""([w,h]) => {
                const rect = document.getElementById('gameViewport').getBoundingClientRect();
                return Math.round(rect.width) === w && Math.round(rect.height) === h;
            }""", arg=[w, h])
            expect(home).to_be_in_viewport(ratio=1)
            expect(outer).to_be_visible()
            assert slot.evaluate("e => e.scrollWidth <= e.clientWidth")
            if w > h:
                box = board.bounding_box()
                assert box["width"] >= min(w - 343, 350), box
                assert box["x"] + box["width"] <= panel.bounding_box()["x"]
            elif h == 700:
                assert board.bounding_box()["height"] >= 315
            if w <= h or h >= 402:
                expect(target).to_be_in_viewport(ratio=0.99)
            slot.scroll_into_view_if_needed()
            expect(target).to_be_in_viewport(ratio=0.99)
            panel.evaluate("e => e.scrollTop = 0")
        page.set_viewport_size({"width": 290, "height": 568})
        expect(slot).to_be_hidden()
        expect(outer).to_have_count(1)
        page.set_viewport_size({"width": 402, "height": 874})
        expect(target).to_be_in_viewport(ratio=0.99)

        def current_result():
            return [page.locator(s).text_content() for s in ("#resultTitle", "#resultBlackVal", "#resultWhiteVal")]
        before_review = current_result()
        review.tap()
        expect(slot).to_be_hidden()
        expect(outer).to_have_count(1)
        page.locator("#cafeReopenResultBtn").tap()
        expect(panel).to_be_focused()
        expect(target).to_be_in_viewport(ratio=0.99)
        assert current_result() == before_review
        assert requests == [TAG], "Rotation and board review must reuse the placement"
        page.locator("#playAgainBtn").tap()
        expect(outer).to_have_count(0)
        response = "blocked"
        page.locator("#pauseBtn").tap()
        page.locator("#retireBtn").tap()
        expect(page.locator("#resultTitle")).to_be_visible()
        page.wait_for_function("""() => !document.querySelector('#resultSponsor iframe')
                                    && document.getElementById('resultSponsor').hidden""")
        assert len(requests) == 2
        share.tap()
        expect(page.locator("#resultSharePost")).to_be_visible()
        home.tap()
        expect(page.locator("#startGameBtn")).to_be_visible()
        if theme == "ink":
            # Do not rely on a particular child structure or discard a slow ad.
            response = """const container = document.createElement('div');
                document.body.append(container);
                window.deliver = () => {
                  const img = new Image();
                  img.style.display = 'block';
                  img.src = '//example.invalid/photo.svg';
                  container.append(img);
                };"""
            page.locator("#startGameBtn").tap()
            page.locator("#pauseBtn").tap()
            page.locator("#retireBtn").tap()
            wrapper = outer.content_frame.frame_locator("iframe")
            expect(wrapper.locator("body > div")).to_be_attached()
            expect(outer).to_be_in_viewport(ratio=0.99)
            page.wait_for_timeout(15500)
            expect(outer).to_be_in_viewport(ratio=0.99)
            wrapper.locator("body").evaluate("() => window.deliver()")
            expect(outer).to_have_attribute("width", "300")
            expect(outer).to_have_attribute("height", "250")
            outer.scroll_into_view_if_needed()
            expect(wrapper.locator("img")).to_be_in_viewport(ratio=0.99)
            assert requests == [TAG] * 3
            page.locator("#playAgainBtn").tap()
            response = ""
            page.locator("#pauseBtn").tap()
            page.locator("#retireBtn").tap()
            expect(outer).to_have_count(1)
            expect(slot).to_be_hidden(timeout=21000)
            assert requests == [TAG] * 4
            expect(home).to_be_in_viewport(ratio=1)
        assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        for engine in (pw.chromium, pw.webkit):
            options = {"executable_path": os.getenv("CHROMIUM_PATH"), "args": ["--no-sandbox"]} if engine == pw.chromium else {}
            with engine.launch(**options) as browser:
                for i, theme in enumerate(("ink", "cafe", "matcha")):
                    for j, mode in enumerate(("cpu", "pvp", "online")):
                        for k, rule in enumerate(("standard", "fair")):
                            size = (6, 8, 10)[(i+j+k) % 3]
                            difficulty = (2*i+k) % 4 + 1
                            reason = ("clock", "disconnect", "abandoned", None)[(i+k) % 4]
                            print(engine.name, theme, mode, rule, size, flush=True)
                            check(browser, theme, mode, rule, size, difficulty, reason,
                                  lifecycle=mode == "pvp" and rule == "standard")
                check(browser, "ink", "pvp", "standard", 6, game=ORIGINAL)
                print(engine.name, "result placements passed", flush=True)
