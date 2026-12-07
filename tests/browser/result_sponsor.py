"""Exercise the result placement using only local files and a simulated ad response."""
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
GAME = "https://chameleonjp-lab.github.io/liquid_reversi/"
TAG = "https://adm.shinobi.jp/s/8f5abe825e142cfc1c7d573a4c3bd335"


def check(browser, cafe=False):
    requests = []
    response = "filled"
    with browser.new_context(viewport={"width": 402, "height": 700}, has_touch=True) as context:
        def serve(route):
            url = route.request.url
            if url == TAG:
                requests.append(url)
                if response == "empty":
                    route.fulfill(content_type="application/javascript", body="/* no fill */")
                elif response == "blocked":
                    route.abort()
                else:
                    route.fulfill(content_type="application/javascript", body=(
                        """document.write('<a href="https://example.invalid/" """
                        """style="display:block;width:300px;height:250px">Test creative</a>');"""
                    ))
            elif url.startswith(GAME):
                path = urlsplit(url).path.removeprefix("/liquid_reversi/") or "index.html"
                route.fulfill(path=ROOT / path)
            else:
                route.abort()

        context.route("**/*", serve)
        page = context.new_page()
        page.add_init_script("""try {
          localStorage.setItem("liquid_reversi_low_graphics", "1");
          localStorage.setItem("othellol_water_lang", "ja");
        } catch {}""")
        # Opening or sharing the wrapper directly must not run the provider's code.
        page.goto(GAME + "assets/result-sponsor.html")
        assert not requests
        page.goto(GAME + ("?theme=cafe" if cafe else ""))
        page.locator('[data-mode="pvp"]').tap()
        page.locator("#startGameBtn").tap()
        page.locator("#pauseBtn").tap()
        assert not requests
        page.locator("#retireBtn").tap()
        slot = page.locator("#resultSponsor")
        frame = page.frame_locator("#resultSponsor iframe")
        expect(frame.get_by_text("Test creative")).to_be_visible()
        expect(slot).to_be_in_viewport(ratio=1)
        expect(page.locator("#resultSponsorLabel")).to_have_text("広告")
        assert frame.get_by_text("Test creative").evaluate("""() => {
          try { return parent.document === null; } catch (error) { return error.name === "SecurityError"; }
        }""")
        assert len(requests) == 1
        page.set_viewport_size({"width": 320, "height": 568})
        expect(frame.get_by_text("Test creative")).to_be_visible()
        assert slot.evaluate("element => element.scrollWidth <= element.clientWidth")
        page.set_viewport_size({"width": 874, "height": 402})
        expect(frame.get_by_text("Test creative")).to_be_visible()
        if cafe:
            page.locator("#cafeShowBoardBtn").tap()
            expect(slot.locator("iframe")).to_have_count(0)
            page.locator("#cafeReopenResultBtn").tap()
            expect(slot).to_be_hidden()
        else:
            expect(page.locator("#resultHomeBtn")).to_be_in_viewport(ratio=1)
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
            expect(slot).to_be_hidden(timeout=21000)
            assert len(requests) == 3
            page.locator("#playAgainBtn").tap()
            expect(page.locator("#pauseBtn")).to_be_visible()


if __name__ == "__main__":
    with sync_playwright() as pw:
        for engine in (pw.chromium, pw.webkit):
            options = {"executable_path": os.getenv("CHROMIUM_PATH")} if engine == pw.chromium else {}
            with engine.launch(**options) as browser:
                check(browser)
                check(browser, cafe=True)
                print(engine.name, "result ads, blocked ads, replay, home and sharing passed", flush=True)
