"""Check café navigation, a full game and a room shared with the ink theme."""
import os
import re
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright

from board_viewport import FIND_BOARD
from online import HOME, STATE, cell, wait_board, wait_top_view


def watch_errors(page, errors):
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda message: errors.append(message.text)
            if message.type == "error" and "THREE.WebGLProgram" in message.text else None)


def assert_cup_moves(page, canvas_id):
    # Sample just the inner liquid at phone resolution. Changes to steam or a
    # single flickering pixel should not qualify as visible mixing.
    sample = """id => {
      const canvas = document.getElementById(id);
      const w = canvas.width, ctx = canvas.getContext('2d');
      const pixels = ctx.getImageData(0, 0, w, w).data;
      const grid = [];
      for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) {
        const ix = Math.floor(w * (.30 + x * .019));
        const iy = Math.floor(w * (.32 + y * .019));
        grid.push(pixels[4 * (iy*w + ix)]);
      }
      return grid;
    }"""
    first = page.evaluate(sample, canvas_id)
    page.wait_for_function("""([id, first]) => {
      const now = (""" + sample + """)(id);
      return now.filter((v, i) => Math.abs(v - first[i]) >= 16).length >= now.length * .15;
    }""", arg=[canvas_id, first], timeout=7500)


def check_offline(browser):
    with browser.new_context(viewport={"width": 375, "height": 667}, has_touch=True, is_mobile=True) as context:
        page = context.new_page()
        errors = []
        watch_errors(page, errors)
        page.add_init_script("""(() => {
          window.cupSamples = 0;
          const draw = CanvasRenderingContext2D.prototype.drawImage;
          CanvasRenderingContext2D.prototype.drawImage = function(source, ...args) {
            if (this.canvas.id === 'cafeResultCup' && !source.isConnected && source.width === 256 && source.height === 256) {
              window.cupSamples++;
            }
            return draw.call(this, source, ...args);
          };
          navigator.canShare = () => false;
        })();""")
        page.goto(HOME)
        cafe_link, lang = (page.locator("#" + key) for key in ("cafeThemeLink", "langBtn"))
        expect(cafe_link).to_have_text("☕️ホッと一息")
        assert cafe_link.bounding_box()["x"] > 220 and lang.bounding_box()["x"] < 28
        cafe_link.tap()
        expect(page.locator("html")).to_have_attribute("data-theme", "cafe")
        expect(page.locator("#cafeEmblemCanvas")).to_be_visible()
        page.go_back()
        expect(page.locator("html")).to_have_attribute("data-theme", "ink")
        cafe_link.tap()
        expect(page).to_have_url(re.compile(r"[?&]theme=cafe$"))
        page.goto(HOME)
        expect(page.locator("html")).to_have_attribute("data-theme", "cafe")

        lang.tap()
        page.locator('[data-lang="en"]').tap()
        expect(cafe_link).to_have_text("Back to Ink")
        cafe_link.tap()
        expect(cafe_link).to_have_text("☕️Coffee Bleak")
        cafe_link.tap()
        lang.tap()
        page.locator('[data-lang="ja"]').tap()
        expect(page.locator("#colorBlackTitle")).to_have_text("ブラックコーヒー")
        expect(page.locator("#colorWhiteTitle")).to_have_text("スチームミルク")
        title = page.locator("#homeTitle")
        assert title.evaluate("""e => {
          const range = document.createRange();
          range.selectNodeContents(e);
          return range.getClientRects().length === 1;
        }""")

        backing_fits = """id => {
          const c = document.getElementById(id);
          return c.width === Math.round(parseFloat(getComputedStyle(c).width) * 2) && c.height === c.width;
        }"""
        page.wait_for_function(backing_fits, arg="cafeEmblemCanvas")
        assert_cup_moves(page, "cafeEmblemCanvas")
        page.evaluate("""() => {
          window.fluidPass = null;
          const before = THREE.Scene.prototype.onBeforeRender;
          THREE.Scene.prototype.onBeforeRender = function(renderer, scene, camera, ...args) {
            if (camera.isOrthographicCamera && renderer.getRenderTarget()?.width === 256) {
              const layers = this.children;
              const grid = layers[0]?.material.uniforms?.uBoardTex?.value.image.data;
              const dir = camera.getWorldDirection(new THREE.Vector3());
              fluidPass = {onlyFluid: layers.length === 1 && !!grid, overhead: dir.y < -.99999,
                fullBoard: (camera.right - camera.left) / camera.zoom === session.boardSize,
                finalBoard: !!grid && session.board.subarray(0, session.boardSize ** 2).every((value, i) => {
                  const k = (Math.floor(i / session.boardSize) * 10 + i % session.boardSize) * 4;
                  return value < 0 ? grid[k] === 0 : grid[k] > 0 && grid[k + 1] === Math.round(value * 255);
                })};
            }
            before.call(this, renderer, scene, camera, ...args);
          };
        }""")
        page.locator('[data-mode="pvp"]').tap()
        page.locator("#startGameBtn").tap()
        # Capture the opening layout through the share renderer. The board and
        # the exposed porcelain base should both occupy a visible area.
        colors = page.evaluate("""() => {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 200;
          const ctx = canvas.getContext('2d');
          if (!BoardView.captureResultBoard(ctx, 200, 0, .5)) return null;
          const data = ctx.getImageData(0, 0, 200, 200).data;
          let green = 0, porcelain = 0;
          for (let i = 0; i < data.length; i += 4) {
            const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
            if (g > 60 && g > r * 1.8 && g > b * 1.2) green++;
            if (r > 180 && g > 175 && b > 165 && r >= b && r - b < 25) porcelain++;
          }
          return {green, porcelain};
        }""")
        assert colors and colors["green"] > 1500 and colors["porcelain"] > 700, colors
        expect(page.locator("#cafeCurrentBlend")).to_have_text("奇跡の黄金比カフェオレ")
        expect(page.locator("#turnText")).to_contain_text("ブラックコーヒー")
        page.locator("#viewToggleBtn").tap()
        wait_top_view(page)
        cells = [i for i in range(36) if i not in (14, 15, 20, 21)]
        for move, index in enumerate(cells, start=1):
            page.touchscreen.tap(*cell(page, *divmod(index, 6)))
            wait_board(page, move)
        assert page.evaluate("""() => {
          const core = window.OthellolCore;
          const played = core.exportState();
          let expected = core.createInitialState(6);
          for (const {r, c, p} of played.history) expected = core.applyMove(expected, r, c, p).nextState;
          return expected.hash === 'f16f92e6' && played.cells.every((value, i) => value === expected.cells[i]);
        }""")
        page.touchscreen.tap(180, 350)
        expect(page.locator("#cafeNoteNumber")).to_have_text("TASTING NOTE No.046")
        expect(page.locator("#cafeDrinkName")).to_have_text("ダブルノート・オレ")
        assert len(page.locator("#cafeBaristaComment").text_content().split("\n")) == 2
        assert page.evaluate("""() => document.elementFromPoint(5, 5).closest('#resultModal') !== null
          && getComputedStyle(document.getElementById('homeFluidCanvas')).display === 'block'""")
        page.wait_for_function("cupSamples > 2")
        assert all(page.evaluate("fluidPass").values()), page.evaluate("fluidPass")
        assert_cup_moves(page, "cafeResultCup")
        share = page.locator("#resultShareBtn")
        expect(share).to_be_enabled(timeout=15000)
        share.tap()
        intent = parse_qs(urlparse(page.locator("#resultSharePost").get_attribute("href")).query)
        assert intent["url"][0].endswith("?theme=cafe") and "ダブルノート・オレ" in intent["text"][0]
        expect(page.locator("#resultShareDownload")).to_be_visible()

        for width, height in [(375, 667), (402, 700), (874, 402), (402, 570), (700, 320)]:
            page.set_viewport_size({"width": width, "height": height})
            page.locator("#cafeShowBoardBtn").tap()
            expect(page.locator("#resultModal")).to_be_hidden()
            expect(page.locator("#homeFluidCanvas")).to_be_hidden()
            expect(page.locator(".cell-label").first).to_be_visible()
            samples = page.evaluate("cupSamples")
            page.locator("#cafeReopenResultBtn").tap()
            expect(page.locator("#cafeReopenResultBtn")).to_be_hidden()
            expect(page.locator("#cafeNoteNumber")).to_be_visible()
            page.wait_for_function("n => cupSamples > n + 2", arg=samples)
            page.wait_for_function(backing_fits, arg="cafeResultCup")

        page.locator("#playAgainBtn").tap()
        expect(page.locator("#resultModal")).to_be_hidden()
        assert page.evaluate(STATE)["moveIndex"] == 0
        page.locator("#pauseBtn").tap()
        page.locator("#retireBtn").tap()
        page.locator("#resultHomeBtn").tap()
        expect(page.locator("#cafeEmblemCanvas")).to_be_visible()
        assert not errors, errors


def check_compact_result(browser):
    with browser.new_context(viewport={"width": 402, "height": 700}, reduced_motion="reduce") as context:
        page = context.new_page()
        page.add_init_script("navigator.canShare = () => false;")
        page.goto(HOME + "?theme=cafe")
        assert_cup_moves(page, "cafeEmblemCanvas")
        page.evaluate(FIND_BOARD)
        page.locator('[data-mode="pvp"]').click()
        page.locator("#startGameBtn").click()
        page.locator("#pauseBtn").click()
        page.locator("#retireBtn").click()
        panel = page.get_by_role("dialog").locator(".modal-box")
        expect(panel).to_be_focused()
        assert_cup_moves(page, "cafeResultCup")
        share = page.locator("#resultShareBtn")
        expect(share).to_be_enabled(timeout=15000)
        share.click()
        fallback = page.locator("#resultShareFallback")
        expect(fallback).to_be_visible()

        page.set_viewport_size({"width": 670, "height": 240})
        expect(page.locator("#gameViewport")).to_have_css("height", "240px")
        assert panel.evaluate("""panel => {
          panel.scrollTop = 0;
          const box = panel.getBoundingClientRect();
          const first = [document.getElementById('cafeNoteNumber'), document.getElementById('resultTitle')];
          return panel.scrollHeight > panel.clientHeight &&
            first.every(el => el.getBoundingClientRect().top >= box.top);
        }""")
        assert fallback.evaluate("""element => {
          const panel = element.closest('.modal-box');
          panel.scrollTop = panel.scrollHeight;
          return element.getBoundingClientRect().bottom <= panel.getBoundingClientRect().bottom + 1;
        }""")

        # Check a short portrait and a landscape that puts the button beside the board.
        for width, height in [(375, 340), (844, 310)]:
            page.set_viewport_size({"width": width, "height": height})
            expect(page.locator("#gameViewport")).to_have_css("height", f"{height}px")
            page.locator("#cafeShowBoardBtn").click()
            reopen = page.locator("#cafeReopenResultBtn")
            expect(reopen).to_be_focused()
            expect(page.locator("#gameHud")).to_be_hidden()
            page.wait_for_function("""() => {
              const button = document.getElementById('cafeReopenResultBtn').getBoundingClientRect();
              const area = document.getElementById('gameViewport').getBoundingClientRect();
              const corners = [-3, 3].flatMap(x => [-3, 3].map(z => boardPoint(x, z)));
              const xs = corners.map(([x]) => x);
              const ys = corners.map(([, y]) => y);
              const left = Math.min(...xs), right = Math.max(...xs);
              const top = Math.min(...ys), bottom = Math.max(...ys);
              return area.left <= left && right <= area.right && area.top <= top && bottom <= area.bottom &&
                (right <= button.left || button.right <= left || bottom <= button.top || button.bottom <= top);
            }""")
            page.keyboard.press("Shift+Tab")
            assert page.evaluate("!document.activeElement.closest('#gameHud')")
            reopen.click()
            expect(panel).to_be_focused()
            assert panel.evaluate("el => el.scrollTop") == 0

        expect(page.locator("#playAgainBtn")).to_be_visible()
        page.locator("#playAgainBtn").click()
        expect(page.locator("#gameHud")).to_be_visible()
        expect(page.locator("#cafeReopenResultBtn")).to_be_hidden()


def check_mixed_online(browser):
    with browser.new_context(viewport={"width": 402, "height": 700}) as cafe, \
         browser.new_context(viewport={"width": 402, "height": 700}) as ink:
        host, guest = cafe.new_page(), ink.new_page()
        errors = []
        for page, theme in [(host, "cafe"), (guest, "ink")]:
            watch_errors(page, errors)
            page.goto(HOME + "?theme=" + theme)
            page.locator('[data-mode="online"]').click()
        host.locator("#createRoomBtn").click()
        expect(host.locator("#onlinePickBlackLabel")).to_have_text("ブラックコーヒー")
        host.locator("#onlinePickBlackBtn").click()
        expect(host.locator("#onlineWaitRoomId")).to_be_visible(timeout=20000)
        room_code = re.search(r"\d{4}", host.locator("#onlineWaitRoomId").inner_text()).group()
        guest.locator("#roomIdInput").fill(room_code)
        guest.locator("#joinRoomBtn").click()
        for page in (host, guest):
            expect(page.locator("#gameHud")).to_be_visible(timeout=20000)
            page.locator("#viewToggleBtn").click()
            wait_top_view(page)
        assert host.evaluate(STATE) == guest.evaluate(STATE)
        host.mouse.click(*cell(host, 0, 0))
        for page in (host, guest):
            wait_board(page, 1)
        guest.mouse.click(*cell(guest, 0, 1))
        for page in (host, guest):
            wait_board(page, 2)
        assert host.evaluate(STATE) == guest.evaluate(STATE)
        expect(host.locator("#blackPctText")).to_contain_text("ブラックコーヒー")
        expect(guest.locator("#blackPctText")).to_contain_text("黒")

        host.locator("#pauseBtn").click()
        host.locator("#retireBtn").click()
        expect(host.locator("#stayRoomBtn")).to_be_enabled(timeout=20000)
        expect(host.locator("#stayRoomBtn")).to_be_visible()
        assert host.evaluate("""() => {
          document.getElementById('stayRoomBtn').click();
          document.getElementById('cafeShowBoardBtn').click();
          return !document.getElementById('cafeReopenResultBtn').hidden;
        }""")
        expect(host.locator("#onlineWaitRoomId")).to_contain_text(room_code)
        expect(host.locator("#cafeReopenResultBtn")).to_have_attribute("hidden", "")
        assert not errors, errors


def check_matcha(browser):
    with browser.new_context(viewport={"width":360, "height":700}, has_touch=True, is_mobile=True) as context:
        # No paid impression or real share in a browser test.
        context.route("https://adm.shinobi.jp/**", lambda route: route.abort())
        page = context.new_page()
        errors = []
        watch_errors(page, errors)
        page.add_init_script("navigator.canShare = () => false")
        page.goto(HOME + "?theme=ink")
        matcha, cafe, quality = (page.locator("#"+id) for id in ("matchaThemeLink","cafeThemeLink","homeGraphicsBtn"))
        def header():
            boxes = [control.bounding_box() for control in (quality, matcha, cafe)]
            assert all(box["height"] >= 44 for box in boxes)
            assert all(a["x"] + a["width"] <= b["x"] + .5 for a,b in zip(boxes, boxes[1:])), boxes
            assert boxes[-1]["x"] + boxes[-1]["width"] <= 360, boxes
        header()
        page.set_viewport_size({"width":320,"height":568})
        page.wait_for_function("innerWidth === 320 && document.documentElement.scrollWidth === 320")
        expect(matcha).to_be_in_viewport(ratio=1)
        page.set_viewport_size({"width":360,"height":700})
        expect(matcha).to_have_text("🍵抹茶ラテ")
        matcha.tap()
        expect(page.locator("html")).to_have_attribute("data-theme","matcha")
        expect(page.locator("#colorBlackTitle")).to_have_text("宇治抹茶")
        assert_cup_moves(page, "cafeEmblemCanvas")
        page.goto(HOME)
        expect(page.locator("html")).to_have_attribute("data-theme","matcha")
        for code in ["ja","en","es","pt","zh-CN","fr","de","ko","ru","it","zh-TW","id","tr","vi","th"]:
            page.locator('[data-lang="'+code+'"]').evaluate("el => el.click()")
            expect(page.locator("#colorBlackTitle")).to_have_text(page.evaluate('Language.t("matchaBlack")'))
            header()
        page.locator('[data-lang="ja"]').evaluate("el => el.click()")
        expect(page.locator("#cafeCurrentBlend")).to_have_text("黄金比・王道抹茶ラテ")
        page.locator('[data-mode="pvp"]').tap()
        page.locator("#startGameBtn").tap()
        page.locator("#pauseBtn").tap()
        page.locator("#retireBtn").tap()
        expect(page.locator("#resultModal")).to_be_visible()
        expect(page.locator("#resultTitle")).to_contain_text("スチームミルク")
        expect(page.locator("#cafeDrinkName")).to_have_text("黄金比・王道抹茶ラテ")
        for code in ["en","de","zh-TW","th","ja"]:
            page.locator('[data-lang="'+code+'"]').evaluate("el => el.click()")
            expect(page.locator("#resultTitle")).to_have_text(page.evaluate('Language.t("matchaWhiteWins")'))
            lines = page.locator("#cafeBaristaComment").text_content().split("\n")
            assert len(lines) == 2 and all(0 < len(line) <= 20 for line in lines), (code, lines)
        assert_cup_moves(page, "cafeResultCup")
        expect(page.locator("#playAgainBtn")).to_have_text("もう一度点てる")
        page.locator("#resultShareBtn").tap(timeout=20000)
        intent = parse_qs(urlparse(page.locator("#resultSharePost").get_attribute("href")).query)
        assert intent["url"][0].endswith("?theme=matcha") and "黄金比・王道抹茶ラテ" in intent["text"][0]
        page.locator("#cafeShowBoardBtn").tap()
        expect(page.locator("#resultModal")).to_be_hidden()
        page.locator("#cafeReopenResultBtn").tap()
        expect(page.locator("#resultModal")).to_be_visible()
        page.set_viewport_size({"width":700,"height":402})
        expect(page.locator("#cafeResultCup")).to_be_visible()
        page.locator("#resultHomeBtn").tap()
        quality.tap()
        expect(page.locator("html")).to_have_attribute("data-low-graphics","")
        expect(page.locator("#cafeEmblemCanvas")).to_be_visible()
        cafe.tap()
        expect(page.locator("html")).to_have_attribute("data-theme","cafe")
        assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        for engine in (pw.chromium, pw.webkit):
            browser = engine.launch(executable_path=os.getenv("CHROMIUM_PATH"),
                                    args=["--enable-unsafe-swiftshader"]) if engine.name == "chromium" else engine.launch()
            check_offline(browser)
            check_compact_result(browser)
            check_matcha(browser)
            print(engine.name, "full game, compact results, keyboard focus, live cup and share passed", flush=True)
            if engine.name == "chromium":
                check_mixed_online(browser)
                print(engine.name, "mixed themes sync and board review clears on return to the room", flush=True)
            browser.close()
