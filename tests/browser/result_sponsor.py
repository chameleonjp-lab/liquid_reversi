"""Exercise the result placement using only local files and a simulated ad response."""
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
GAME = "https://chameleonjp-lab.github.io/liquid_reversi/"
TAG = "https://adm.shinobi.jp/s/8f5abe825e142cfc1c7d573a4c3bd335"


def check(browser, theme="ink", game=GAME):
    nested = game != GAME
    cafe = theme != "ink"
    requests = []
    response = "delayed"
    with browser.new_context(viewport={"width": 402, "height": 700}, has_touch=True) as context:
        def serve(route):
            url = route.request.url
            if url == TAG:
                requests.append(url)
                if response == "empty":
                    # The provider reserved the right size, but the image never loaded.
                    route.fulfill(content_type="application/javascript", body=(
                        """document.write('<a href="https://example.invalid/"><img """
                        """width="300" height="250" src="https://example.invalid/missing"></a>');"""
                        """document.write('<iframe width="300" height="250" src="about:blank"></iframe>');"""
                    ))
                elif response == "delayed" and nested:
                    route.fulfill(content_type="application/javascript", body="""
                        const frame = document.createElement('iframe');
                        frame.style.border = "0";
                        frame.width = 320; frame.height = 50;
                        document.body.append(frame);
                        const doc = frame.contentWindow.document;
                        doc.open();
                        doc.write('<body style="margin:0"><img width="320" height="50" aria-label="Test creative">');
                        doc.close();
                    """)
                elif response == "delayed":
                    route.fulfill(content_type="application/javascript", body=(
                        """window.addEventListener("load", () => setTimeout(() => {
                          const image = new Image();
                          image.setAttribute("aria-label", "Test creative");
                          document.body.append(image);
                        }, 0));"""
                    ))
                elif response == "blocked":
                    route.abort()
                else:
                    route.fulfill(content_type="application/javascript", body=(
                        """document.write('<a href="https://example.invalid/" """
                        """style="display:block;width:300px;height:250px">Test creative</a>');"""
                    ))
            elif url == "https://example.invalid/creative.svg":
                route.fulfill(content_type="image/svg+xml", body=(
                    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="250">'
                    '<rect width="300" height="250" fill="green"/></svg>'
                ))
            elif url.startswith(game):
                path = urlsplit(url).path.removeprefix("/liquid_reversi/") or "index.html"
                if nested and path == "index.html":
                    body = (ROOT / path).read_text().replace(GAME, game)
                    route.fulfill(body=body, content_type="text/html")
                else:
                    route.fulfill(path=ROOT / path)
            else:
                route.abort()

        context.route("**/*", serve)
        page = context.new_page()
        page.add_init_script("""if (window === top) {
          window.creativeReady = false;
          window.addEventListener("message", event => {
            if (event.data?.type === "result-sponsor-rendered") window.creativeReady = true;
          });
        }
        try {
          localStorage.setItem("liquid_reversi_low_graphics", "1");
          localStorage.setItem("othellol_water_lang", "ja");
        } catch {}""")
        # Opening or sharing the wrapper directly must not run the provider's code.
        page.goto(game + "assets/result-sponsor.html")
        assert not requests
        page.goto(game + "?theme=" + theme)
        page.locator('[data-mode="pvp"]').tap()
        page.locator("#startGameBtn").tap()
        page.locator("#pauseBtn").tap()
        assert not requests
        page.locator("#retireBtn").tap()
        slot = page.locator("#resultSponsor")
        frame = page.frame_locator("#resultSponsor iframe").frame_locator("iframe")
        target = frame.frame_locator("iframe") if nested else frame
        creative = target.locator("img[aria-label='Test creative']")
        board = page.locator("#resultBoardWindow")
        panel = page.locator("#resultModal .modal-box")
        home = page.locator("#resultHomeBtn")
        share = page.locator("#resultShareBtn")
        expect(home).to_be_in_viewport(ratio=1)
        expect(share).to_be_in_viewport(ratio=1)
        board_before = board.bounding_box()
        card_before = panel.bounding_box()
        assert board_before["height"] >= 315, board_before
        assert card_before["height"] <= 270, card_before
        review = page.locator("#cafeShowBoardBtn")
        expect(review).to_be_in_viewport(ratio=1)
        if cafe:
            assert 46 <= page.locator("#cafeResultCup").bounding_box()["width"] <= 72
        expect(creative).to_be_attached()
        expect(slot).to_have_attribute("data-pending", "true")
        expect(slot.locator("iframe")).to_have_attribute("sandbox", "allow-same-origin allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation")
        assert slot.locator("iframe").evaluate('f => f.src.startsWith("data:text/html,") || f.src.startsWith("data:text/html;charset=utf-8,")')
        assert not slot.locator("iframe").evaluate("f => f.hasAttribute('srcdoc')")
        assert panel.evaluate("e => e.scrollHeight <= e.clientHeight + 1"), "pending ad creates scroll space"
        assert not page.evaluate("creativeReady"), "A pending image was counted as rendered"
        # The delivered banner uses scheme-relative asset URLs in a blank frame.
        creative.evaluate('image => { image.src = "//example.invalid/creative.svg"; }')
        page.wait_for_function("creativeReady", timeout=5000)
        expect(creative).to_be_visible()
        expect(slot).not_to_have_attribute("data-pending", "true")
        size = slot.locator("iframe").bounding_box()
        assert (size["width"], size["height"]) == ((320, 50) if nested else (300, 250)), size
        assert slot.evaluate("""ad => {
          const buttons = ['resultShareBtn','resultHomeBtn','cafeShowBoardBtn','playAgainBtn']
            .map(id => document.getElementById(id));
          return buttons.every(button =>
            Boolean(button.compareDocumentPosition(ad) & Node.DOCUMENT_POSITION_FOLLOWING)
            && ad.getBoundingClientRect().top - button.getBoundingClientRect().bottom >= 16);
        }""")
        assert board.bounding_box() == board_before
        assert board.bounding_box()["y"] + board.bounding_box()["height"] <= panel.bounding_box()["y"]
        expect(home).to_be_in_viewport(ratio=1)
        if nested:
            # Never rely on scrolling the card to discover a phone banner.
            for w, h in [(402, 874), (390, 844), (430, 932), (874, 402)]:
                page.set_viewport_size({"width": w, "height": h})
                expect(creative).to_be_in_viewport(ratio=0.99)
                assert panel.evaluate("e => e.scrollTop === 0 && e.scrollHeight <= e.clientHeight + 1")
            page.set_viewport_size({"width": 402, "height": 700})
        slot.scroll_into_view_if_needed()
        expect(creative).to_be_in_viewport(ratio=0.95)
        panel.evaluate("e => e.scrollTop = 0")
        expect(page.locator("#resultSponsorLabel")).to_have_text("広告")
        assert creative.evaluate("""() => {
          try { void top.document; return false; } catch {}
          try { void localStorage.length; return false; } catch {}
          return origin === "null";
        }""")
        assert len(requests) == 1
        page.set_viewport_size({"width": 320, "height": 568})
        expect(creative).to_be_visible()
        assert slot.evaluate("element => element.scrollWidth <= element.clientWidth")
        # A temporary narrow viewport may hide the creative, not request a new one.
        page.set_viewport_size({"width": 290, "height": 568})
        expect(slot).to_be_hidden()
        expect(slot.locator("iframe")).to_have_count(1)
        assert len(requests) == 1
        for width, height, minimum_board in ((568, 320, 225), (700, 402, 350)):
            page.set_viewport_size({"width": width, "height": height})
            # A loaded iframe can remain visible across the rotation while CSS still
            # reports the previous size; wait for the new viewport and board geometry.
            page.wait_for_function("""([width, height, minimum]) =>
              window.innerWidth === width && window.innerHeight === height &&
              document.getElementById('resultBoardWindow').getBoundingClientRect().width >= minimum
            """, arg=[width, height, minimum_board])
            expect(creative).to_be_visible()
            board_box, card_box = board.bounding_box(), panel.bounding_box()
            assert board_box["width"] >= minimum_board, board_box
            assert board_box["x"] + board_box["width"] <= card_box["x"]
            expect(home).to_be_in_viewport(ratio=1)
        def current_result():
            return [page.locator(selector).text_content() for selector in ("#resultTitle", "#resultBlackVal", "#resultWhiteVal")]
        before_review = current_result()
        review.tap()
        expect(page.locator("#cafeReopenResultBtn")).to_be_in_viewport(ratio=1)
        expect(slot).to_be_hidden()
        expect(slot.locator("iframe")).to_have_count(1)
        page.locator("#cafeReopenResultBtn").tap()
        expect(creative).to_be_visible()
        expect(panel).to_be_focused()
        assert current_result() == before_review
        assert len(requests) == 1, "Reviewing the same result must not request another ad"
        page.locator("#playAgainBtn").tap()
        expect(slot.locator("iframe")).to_have_count(0)
        response = "blocked"
        page.locator("#pauseBtn").tap()
        page.locator("#retireBtn").tap()
        expect(page.locator("#resultTitle")).to_be_visible()
        page.wait_for_function("""() => !document.getElementById('resultSponsor').querySelector('iframe')
                                    && document.getElementById('resultSponsor').hidden""")
        assert len(requests) == 2
        page.locator("#resultShareBtn").tap()
        expect(page.locator("#resultSharePost")).to_be_visible()
        page.locator("#resultHomeBtn").tap()
        expect(page.locator("#startGameBtn")).to_be_visible()
        if not cafe:
            # When the tag succeeds with no inventory, release the reserved space.
            response = "empty"
            page.locator("#startGameBtn").tap()
            page.locator("#pauseBtn").tap()
            page.locator("#retireBtn").tap()
            expect(slot.locator("iframe")).to_have_count(1)
            expect(slot).to_have_attribute("data-pending", "true")
            expect(frame.locator("iframe[src='about:blank']")).to_be_attached()
            expect(home).to_be_in_viewport(ratio=1)
            assert panel.evaluate("e => e.scrollHeight <= e.clientHeight + 1")
            expect(slot).to_be_hidden(timeout=21000)
            assert len(requests) == 3
            page.locator("#playAgainBtn").tap()
            expect(page.locator("#pauseBtn")).to_be_visible()


if __name__ == "__main__":
    with sync_playwright() as pw:
        for engine in (pw.chromium, pw.webkit):
            options = {"executable_path": os.getenv("CHROMIUM_PATH"), "args": ["--no-sandbox"]} if engine == pw.chromium else {}
            with engine.launch(**options) as browser:
                check(browser)
                check(browser, theme="cafe")
                check(browser, theme="matcha")
                check(browser, theme="cafe", game="https://chameleonjp.com/liquid_reversi/")
                print(engine.name, "result ads, blocked ads, replay, home and sharing passed", flush=True)
