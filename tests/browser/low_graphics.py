"""Check low graphics on a mobile-sized viewport without WebGL."""
import os
import re
from urllib.parse import urljoin

from playwright.sync_api import expect, sync_playwright

from online import HOME, STATE, cell, wait_board, wait_top_view


TRACE = """() => {
    window.graphicsTrace = {gl: 0, boardDraws: 0};
    navigator.canShare = () => false;
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (type.includes('webgl')) graphicsTrace.gl++;
        return getContext.call(this, type, ...args);
    };
    const ctx = CanvasRenderingContext2D.prototype;
    const isBoard = context => context.canvas.parentElement?.id === 'canvas-container';
    const {arc, beginPath, fillRect, fillText, stroke} = ctx;
    let piece;
    ctx.fillRect = function (x, y, width, height) {
        if (isBoard(this)) {
            graphicsTrace.boardDraws++;
            if (width === this.canvas.width && height === this.canvas.height) {
                Object.assign(graphicsTrace, {pieces: [], gauges: 0, labels: [], outlines: 0});
            } else if (piece && width < piece.radius * 1.5 && height < piece.radius) {
                graphicsTrace.gauges++;
            }
        }
        return fillRect.call(this, x, y, width, height);
    };
    ctx.beginPath = function () {
        if (isBoard(this)) piece = null;
        return beginPath.call(this);
    };
    ctx.arc = function (x, y, radius, ...args) {
        if (isBoard(this) && radius > 6) {
            piece = {x, y, radius};
            graphicsTrace.pieces.push(piece);
        }
        return arc.call(this, x, y, radius, ...args);
    };
    ctx.stroke = function () {
        if (isBoard(this) && piece) graphicsTrace.outlines++;
        return stroke.call(this);
    };
    ctx.fillText = function (text, x, y, ...args) {
        if (isBoard(this) && piece) {
            const m = this.measureText(text);
            const halfWidth = Math.min(m.width, args[0]) / 2;
            const halfHeight = Math.max(m.actualBoundingBoxAscent, m.actualBoundingBoxDescent);
            graphicsTrace.labels.push({
                text, inside: Math.hypot(halfWidth + Math.abs(piece.x - x),
                    halfHeight + Math.abs(piece.y - y)) <= piece.radius
            });
        }
        return fillText.call(this, text, x, y, ...args);
    };
}"""


def point(page, row, col):
    return page.evaluate("""([row, col]) => {
        const {x, y, width, height} = document.getElementById('boardArea').getBoundingClientRect();
        const size = Math.min(width - 24, height - 16);
        const step = size / session.boardSize;
        return [x + (width - size) / 2 + (col + .5) * step,
                y + (height - size) / 2 + (row + .5) * step];
    }""", [row, col])


def assert_idle(page):
    page.wait_for_timeout(150)
    before = page.evaluate("graphicsTrace.boardDraws")
    page.wait_for_timeout(250)
    assert page.evaluate("graphicsTrace.boardDraws") == before


def assert_header(page):
    lang, graphics, matcha, cafe = [
        page.locator(selector).bounding_box()
        for selector in ("#langBtn", "#homeGraphicsBtn", "#matchaThemeLink", "#cafeThemeLink")
    ]
    emblem = page.locator(".emblem-wrap").bounding_box()
    assert lang["x"] + lang["width"] < graphics["x"]
    for left, right in ((graphics, matcha), (matcha, cafe)):
        assert 0 < right["x"] - (left["x"] + left["width"]) <= 8, (left, right)
    assert cafe["x"] + cafe["width"] <= page.viewport_size["width"]
    assert max(box["y"] + box["height"] for box in (lang, graphics, matcha, cafe)) <= emblem["y"]


def check(browser):
    context = browser.new_context(
        viewport={"width": 402, "height": 700}, device_scale_factor=3,
        is_mobile=True, has_touch=True, locale="ja-JP"
    )
    context.route("**/rest/v1/rpc/lab_record_play_start_v1", lambda route: route.fulfill(json=True))
    context.add_init_script(f"({TRACE})()")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(HOME)
    quality = page.locator("#homeGraphicsBtn")
    expect(quality).to_have_text("画質：高")
    assert_header(page)
    quality.tap()
    expect(quality).to_have_text("画質：低")
    page.reload()
    expect(quality).to_have_text("画質：低")
    expect(page.locator("#homeFluidCanvas")).to_be_hidden()
    assert page.evaluate("graphicsTrace.gl") == 0
    assert page.locator("#homeTitle").evaluate("(el) => getComputedStyle(el).animationName") == "none"

    page.set_viewport_size({"width": 402, "height": 660})
    page.locator("#cafeThemeLink").tap()
    expect(page.locator("html")).to_have_attribute("data-theme", "cafe")
    expect(quality).to_have_text("画質：低")
    assert_header(page)
    expect(page.locator("#otherGamesBtn")).to_be_in_viewport(ratio=1)
    page.locator("#cafeThemeLink").tap()
    expect(page.locator("html")).to_have_attribute("data-theme", "ink")

    page.locator("#langBtn").tap()
    page.locator('[data-lang="en"]').tap()
    expect(quality).to_have_text("Quality: Low")
    page.set_viewport_size({"width": 320, "height": 640})
    assert_header(page)
    for theme, size, viewport in [
        ("ink", 6, (402, 700)), ("ink", 8, (375, 667)), ("cafe", 10, (852, 393)),
    ]:
        page.set_viewport_size({"width": viewport[0], "height": viewport[1]})
        page.goto(urljoin(HOME, f"?theme={theme}"))
        expect(quality).to_have_text("Quality: Low")
        assert_header(page)
        page.locator(f'[data-size="{size}"]').tap()
        page.locator('[data-mode="pvp"]').tap()
        page.locator("#startGameBtn").tap()
        expect(quality).to_be_hidden()
        quality.evaluate("(button) => button.click()")
        assert page.evaluate("session.lowGraphics && session.isTopDownView")
        canvas = page.locator("#canvas-container canvas")
        expect(canvas).to_be_visible()
        page.wait_for_function("graphicsTrace.boardDraws > 0")
        assert canvas.evaluate("(el) => el.width === Math.round(el.getBoundingClientRect().width)")
        assert_idle(page)
        assert page.evaluate("graphicsTrace.gl") == 0

        initial = page.evaluate(STATE)
        row, col = size // 2 - 1, size // 2 - 2
        page.touchscreen.tap(*point(page, row, col))
        wait_board(page, 1)
        actual = page.evaluate(STATE)
        expected = page.evaluate("([before, row, col]) => OthellolCore.applyMove(before, row, col, before.turn)", [initial, row, col])
        assert actual["hash"] == expected["hash"]
        scale = page.evaluate("OthellolCore.SCALE")
        assert any(0 < q < scale for q in actual["cells"])
        page.wait_for_function("graphicsTrace.pieces?.length === 5")
        layers = page.evaluate("graphicsTrace")
        cell_width = point(page, 0, 1)[0] - point(page, 0, 0)[0]
        assert all(abs(piece["radius"] * 2 - cell_width) < .01 for piece in layers["pieces"]), layers
        assert layers["outlines"] == 0
        assert layers["gauges"] > 0
        assert len(layers["labels"]) == 5 and all(label["inside"] for label in layers["labels"]), layers
        assert "100%" in [label["text"] for label in layers["labels"]]

        for visible in (False, True):
            before = page.evaluate("graphicsTrace.boardDraws")
            page.locator("#pctToggleBtn").tap()
            page.wait_for_function("count => graphicsTrace.boardDraws > count", arg=before)
            layers = page.evaluate("graphicsTrace")
            assert (layers["gauges"] > 0) == visible and bool(layers["labels"]) == visible
        assert_idle(page)

        page.locator("#pauseBtn").tap()
        page.locator("#retireBtn").tap()
        expect(page.locator("#resultModal")).to_be_visible()
        page.locator("#resultShareBtn").click()
        expect(page.locator("#resultShareDownload")).to_be_visible()
        if theme == "cafe":
            expect(page.locator("#homeFluidCanvas")).to_be_hidden()
            assert page.locator("#cafeResultCup").evaluate(
                "(el) => el.getContext('2d').getImageData(el.width * .46, el.height * .35, 1, 1).data[3]"
            ) == 255
            page.locator("#cafeShowBoardBtn").click()
            expect(page.locator("#resultModal")).to_be_hidden()
            page.locator("#cafeReopenResultBtn").click()
            expect(page.locator("#resultModal")).to_be_visible()
        assert_idle(page)
        assert page.evaluate("graphicsTrace.gl") == 0

    page.locator("#resultHomeBtn").click()
    page.locator('[data-size="6"]').click()
    page.locator('[data-mode="cpu"]').click()
    page.locator('[data-diff="1"]').click()
    page.locator("#startGameBtn").click()
    page.touchscreen.tap(*point(page, 0, 0))
    wait_board(page, 2)
    page.locator("#pauseBtn").click()
    page.locator("#retireBtn").click()
    page.locator("#resultHomeBtn").click()

    quality.tap()
    expect(quality).to_have_text("Quality: High")
    page.wait_for_function("graphicsTrace.gl > 0")
    expect(page.locator("#homeFluidCanvas")).to_be_visible()
    page.locator('[data-mode="pvp"]').click()
    page.locator("#startGameBtn").click()
    assert not page.evaluate("session.isTopDownView")
    page.locator("#viewToggleBtn").click()
    if not page.evaluate("session.showPercentages"):
        page.locator("#pctToggleBtn").click()
    wait_top_view(page)
    page.touchscreen.tap(*cell(page, 0, 0))
    wait_board(page, 1)
    assert not errors, errors
    context.close()


def check_mixed_online(browser):
    with browser.new_context(viewport={"width": 402, "height": 700}) as low, \
            browser.new_context(viewport={"width": 402, "height": 700}) as full:
        low.add_init_script(f"({TRACE})()")
        low.add_init_script("localStorage.setItem('liquid_reversi_low_graphics', '1')")
        host, guest = [context.new_page() for context in (low, full)]
        errors = []
        for page in (host, guest):
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(HOME)
            page.locator('[data-mode="online"]').click()

        host.locator('[data-size="8"]').click()
        host.locator("#createRoomBtn").click()
        host.locator("#onlinePickBlackBtn").click()
        expect(host.locator("#onlineWaitRoomId")).to_be_visible(timeout=20000)
        code = re.search(r"\d{4}", host.locator("#onlineWaitRoomId").inner_text()).group()
        guest.locator("#roomIdInput").fill(code)
        guest.locator("#joinRoomBtn").click()
        for page in (host, guest):
            expect(page.locator("#gameHud")).to_be_visible(timeout=20000)
        assert host.evaluate("session.isTopDownView")
        guest.locator("#viewToggleBtn").click()
        wait_top_view(guest)

        for move, (page, coordinates) in enumerate([(host, point(host, 0, 0)), (guest, cell(guest, 0, 1))], 1):
            page.mouse.click(*coordinates)
            for player in (host, guest):
                wait_board(player, move)
            assert host.evaluate(STATE) == guest.evaluate(STATE)
        assert host.evaluate("graphicsTrace.gl") == 0
        assert_idle(host)
        assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH"),
            args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
        )
        webkit = playwright.webkit.launch()
        for browser in (chromium, webkit):
            check(browser)
            check_mixed_online(browser)
            browser.close()
        print("Low graphics checked in Chromium and WebKit.")
