"""Check the home layout, links, mouse waves, one-finger controls, and pinch suppression."""
import os
import re
from datetime import datetime, timezone
from playwright.sync_api import expect, sync_playwright
from cpu_difficulty import check as check_cpu_difficulty
from board_viewport import check as check_board_viewport
from online import HOME, STATE, cell, wait_board

LAB = "https://chameleonjp-lab.github.io/chameleonjp_lab/#directoryTitle"


def observe_home_fluid(page):
    page.evaluate("""() => {
        window.homeFluidEvents = [];
        for (const name of ['addHomeRipple', 'updateHomePointerMove']) {
            const original = HomeFluid[name];
            HomeFluid[name] = (x, y, value) => {
                homeFluidEvents.push([name, x, y]);
                return original(x, y, value);
            };
        }
    }""")


def check_desktop_waves(browser):
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    page.goto(HOME)
    observe_home_fluid(page)
    page.evaluate("document.addEventListener('contextmenu', event => event.preventDefault())")
    page.mouse.move(40, 180, steps=5)
    page.mouse.down()
    assert page.evaluate("homeFluidEvents") == []
    page.mouse.move(160, 240, steps=5)
    page.mouse.up()
    page.mouse.click(160, 240, button="right")
    assert page.evaluate("homeFluidEvents") == []

    if browser.browser_type.name == "chromium":
        mouse = page.context.new_cdp_session(page)
        try:
            # Deliver the release across the page without an intervening move event.
            mouse.send("Input.dispatchMouseEvent", {
                "type": "mousePressed", "x": 40, "y": 180, "button": "left", "buttons": 1, "clickCount": 1,
            })
            mouse.send("Input.dispatchMouseEvent", {
                "type": "mouseReleased", "x": 160, "y": 240, "button": "left", "buttons": 0, "clickCount": 1,
            })
        finally:
            mouse.detach()
        assert page.evaluate("homeFluidEvents") == []

    page.mouse.click(220, 200)
    page.mouse.move(340, 250, steps=5)
    page.mouse.down(button="right")
    page.mouse.down(button="left")
    assert page.evaluate("homeFluidEvents") == [["addHomeRipple", 220, 200]]
    page.mouse.up(button="left")
    page.mouse.up(button="right")

    page.locator("#homeRulesBtn").press("Enter")
    expect(page.locator("#rulesModal")).to_be_visible()
    assert page.evaluate("homeFluidEvents") == [["addHomeRipple", 220, 200], ["addHomeRipple", 340, 250]]
    page.close()


def check_touch_waves(page):
    observe_home_fluid(page)
    page.touchscreen.tap(30, 80)
    assert page.evaluate("homeFluidEvents") == [["addHomeRipple", 30, 80]]
    page.evaluate("""() => {
        document.body.dispatchEvent(new PointerEvent('pointermove', {
            bubbles: true, pointerType: 'touch', buttons: 1, clientX: 40, clientY: 90,
        }));
    }""")
    touch_events = [["addHomeRipple", 30, 80], ["updateHomePointerMove", 40, 90]]
    page.mouse.move(50, 100)
    assert page.evaluate("homeFluidEvents") == touch_events
    page.mouse.click(50, 100)
    assert page.evaluate("homeFluidEvents") == [*touch_events, ["addHomeRipple", 50, 100]]


def check_daily_limit(browser):
    now = datetime(2026, 12, 6, 23, 59, 30, tzinfo=timezone.utc)
    reset = datetime(2026, 12, 7, tzinfo=timezone.utc)
    reset_at = int(reset.timestamp() * 1000)
    now_ms = int(now.timestamp() * 1000)
    quota_clock = f"""(() => {{
        let fakeNow = {now_ms};
        Date.now = () => fakeNow;
        const originalSetTimeout = window.setTimeout;
        let limitReset;
        window.setTimeout = (callback, delay, ...args) => {{
            if (delay === {reset_at - now_ms}) {{
                limitReset = callback;
                return originalSetTimeout(() => {{}}, delay);
            }}
            return originalSetTimeout(callback, delay, ...args);
        }};
        window.reachLimitReset = (runTimer = true) => {{
            fakeNow = {reset_at};
            if (runTimer) limitReset();
        }};
    }})();"""
    with browser.new_context(
        viewport={"width": 402, "height": 660}, has_touch=True, timezone_id="Asia/Tokyo"
    ) as context:
        page = context.new_page()
        page.add_init_script(quota_clock)
        requested = []

        def limited_rooms(route):
            requested.append(route.request.url)
            route.fulfill(
                status=503, json={"resetAt": reset_at},
                headers={"Access-Control-Allow-Origin": "*"},
            )

        page.route(re.compile(r"/rooms\?rules=1$"), limited_rooms)
        page.goto(HOME)
        assert not requested
        page.locator('[data-mode="online"]').tap()
        note = page.locator("#onlineDailyLimitNote")
        expect(note).to_contain_text("本日のオンライン対戦の利用上限に達しました")
        expect(note).to_contain_text("09:00")
        expect(note).to_be_in_viewport(ratio=1)
        expect(page.locator("#createRoomBtn")).to_be_disabled()
        page.locator("#joinRoomBtn").tap()
        dialog = page.locator("#onlineDailyLimitDialog")
        expect(dialog).to_be_visible()
        expect(page.locator("#onlineDailyLimitText")).to_be_in_viewport(ratio=1)
        expect(dialog).to_contain_text("09:00")
        page.locator("#onlineDailyLimitClose").tap()
        expect(dialog).to_be_hidden()
        assert len(requested) == 1
        with page.expect_response("**/rooms?rules=1"):
            page.locator("#refreshRandomIdBtn").tap()
        assert len(requested) == 2
        page.reload()
        assert len(requested) == 2
        with page.expect_response("**/rooms?rules=1"):
            page.locator('[data-mode="online"]').tap()
        expect(note).to_contain_text("09:00")
        assert len(requested) == 3
        page.evaluate("reachLimitReset()")
        expect(note).to_be_hidden()
        expect(page.locator("#createRoomBtn")).to_be_enabled()
        expect(page.locator("#joinRoomBtn")).to_be_enabled()
        assert len(requested) == 3

    with browser.new_context(
        viewport={"width": 402, "height": 700}, has_touch=True, timezone_id="UTC",
        user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 "
                   "(KHTML, like Gecko) Mobile/15E148 Twitter for iPhone",
    ) as context:
        page = context.new_page()
        page.add_init_script(quota_clock)
        page.add_init_script("""
            localStorage.setItem('othellol_water_lang', 'en');
            AbortSignal.timeout = undefined;
            if (window.HTMLDialogElement) HTMLDialogElement.prototype.showModal = undefined;
        """)
        page.route(re.compile(r"/rooms\?rules=1$"), lambda route: route.fulfill(
            json=[], headers={"Access-Control-Allow-Origin": "*"}
        ))
        page.add_init_script(f"""window.WebSocket = class {{
            static OPEN = 1;
            static CLOSING = 2;
            static CLOSED = 3;
            constructor(url) {{
                window.attemptedRoom = new URL(url).pathname;
                this.readyState = WebSocket.CLOSED;
                queueMicrotask(() => this.onclose({{code:4006, reason:"{reset_at}"}}));
            }}
        }};""")
        page.goto(HOME)
        page.locator('[data-mode="online"]').tap()
        expect(page.locator("#randomIdValue")).to_have_text("None open")
        page.locator("#roomIdInput").fill("1234")
        page.locator("#joinRoomBtn").tap()
        note = page.locator("#onlineDailyLimitNote")
        expect(note).to_contain_text("Today's online play limit has been reached.")
        expect(note).to_contain_text("UTC")
        expect(page.locator("#onlineDailyLimitDialog")).to_be_visible()
        expect(page.locator("#createRoomBtn")).to_be_disabled()
        assert page.evaluate("attemptedRoom") == "/join/1234"
        page.evaluate("reachLimitReset(false); window.dispatchEvent(new Event('pageshow'));")
        expect(note).to_be_hidden()
        expect(page.locator("#onlineDailyLimitDialog")).to_be_hidden()
        expect(page.locator("#createRoomBtn")).to_be_enabled()


def check(browser):
    ctx = browser.new_context(
        viewport={"width": 402, "height": 660}, is_mobile=True, has_touch=True, locale="ja-JP"
    )
    page = ctx.new_page()
    page.goto(HOME)
    check_touch_waves(page)
    rules, other = page.locator("#homeRulesBtn"), page.locator("#otherGamesBtn")
    expect(other).to_have_attribute("href", LAB)
    expect(other).to_have_text("その他のゲーム")
    lang = page.locator("#langBtn")
    title = page.locator("#homeTitle")
    expect(title).to_have_text("リキッドリバーシ")
    rule_group = page.get_by_role("group", name="ルール", exact=True)
    standard_choice = rule_group.get_by_role("button", name="リバーシ式ルール")
    fair_choice = rule_group.get_by_role("button", name="勝率公平ルール")
    expect(standard_choice).to_have_attribute("aria-pressed", "true")
    expect(fair_choice).to_have_attribute("aria-pressed", "false")
    for width, height in [(375, 667), (402, 660), (402, 700), (874, 402)]:
        page.set_viewport_size({"width": width, "height": height})
        title_lines = title.evaluate("""e => {
            const text = document.createRange();
            text.selectNodeContents(e);
            return Array.from(text.getClientRects(), ({ left, right }) => [left, right]);
        }""")
        assert len(title_lines) == 1, (width, height, title_lines)
        assert title_lines[0][0] >= 0 and title_lines[0][1] <= width, (width, height, title_lines)
        start, first, second = [p.bounding_box() for p in [page.locator("#startGameBtn"), rules, other]]
        heading = page.locator("#secRules").bounding_box()
        standard, fair = standard_choice.bounding_box(), fair_choice.bounding_box()
        color = page.locator("#secColor").bounding_box()
        assert heading["y"] + heading["height"] < standard["y"]
        assert fair["y"] == standard["y"] and fair["x"] > standard["x"]
        assert standard["y"] + standard["height"] < color["y"]
        assert abs(first["y"] - (start["y"] + start["height"]) - 10) < 1
        assert first["y"] + first["height"] < second["y"]
        assert abs(first["width"] - second["width"]) < 1
        assert rules.evaluate("b => getComputedStyle(b).fontSize") == other.evaluate("b => getComputedStyle(b).fontSize")
        assert page.locator(".home-controls").evaluate("e => getComputedStyle(e).backgroundColor") == "rgba(0, 0, 0, 0)"
        if height > width:
            scroll_height, visible_height = page.locator(".home-scroll").evaluate("e => [e.scrollHeight, e.clientHeight]")
            assert scroll_height <= visible_height + 1, (width, height, scroll_height, visible_height)
            expect(other).to_be_in_viewport(ratio=1)
            title_size = page.locator("#homeTitle").evaluate("e => parseFloat(getComputedStyle(e).fontSize)")
            assert abs(title_size - width * 0.072 * 1.5) < 0.1

    lang_position = lang.bounding_box()
    assert lang_position["x"] < 32 and lang_position["y"] < 20
    other.scroll_into_view_if_needed()
    assert page.locator(".home-scroll").evaluate("e => e.scrollTop > 0")
    expect(other).to_be_in_viewport(ratio=1)
    assert lang.bounding_box() == lang_position
    lang.tap()
    expect(page.locator("#langModal")).to_be_visible()
    page.locator('[data-lang="en"]').tap()
    expect(page.locator("#homeTitle")).to_have_text("Liquid Reversi")
    translated_rules = page.get_by_role("group", name="Rules", exact=True)
    expect(translated_rules.get_by_role("button", name="Reversi-style Rules")).to_be_visible()
    expect(translated_rules.get_by_role("button", name="Fair Balance")).to_be_visible()
    lang.tap()
    page.locator('[data-lang="ja"]').tap()
    expect(other).to_have_text("その他のゲーム")
    page.set_viewport_size({"width": 402, "height": 700})
    page.locator('[data-mode="online"]').tap()
    expect(page.locator("#homeRuleChoices")).to_be_hidden()
    expect(page.get_by_role("checkbox", name="勝率公平ルールを適用する？")).to_be_visible()
    page.locator('[data-mode="cpu"]').tap()
    expect(standard_choice).to_be_in_viewport(ratio=1)
    expect(fair_choice).to_be_in_viewport(ratio=1)
    for count in (2, 3):
        assert page.evaluate("""n => ['touchstart','touchmove'].every(type => {
            const event = new Event(type, {bubbles:true, cancelable:true});
            Object.defineProperty(event, 'touches', {value:Array(n).fill({clientX:30,clientY:30})});
            return !document.body.dispatchEvent(event);
        })""", count)
    rules.tap()
    expect(page.locator("#rulesModal")).to_be_visible()
    expect(page.locator("#rulesList")).to_contain_text("1手20秒")
    page.locator("#closeRulesBtn").tap()
    # Follow the actual link without relying on the remote site in this test.
    page.route(LAB.split("#")[0], lambda route: route.fulfill(body='<h1 id="directoryTitle">公開中ゲーム</h1>',content_type="text/html"))
    other.tap()
    expect(page).to_have_url(LAB)
    page.go_back()
    page.locator('[data-size="6"]').tap()
    page.locator('[data-mode="pvp"]').tap()
    page.locator("#startGameBtn").tap()
    if not page.evaluate("session.isTopDownView"):
        page.locator("#viewToggleBtn").tap()
    page.wait_for_function("document.querySelectorAll('.cell-label')[14]?.getBoundingClientRect().width > 0")
    point = cell(page, 1, 1)
    for count in (2, 3):
        page.evaluate("""([x, y, n]) => {
            const target = document.querySelector('#canvas-container canvas');
            for (const type of ['pointerdown','pointerup'])
              for (let i = 0; i < n; i++) target.dispatchEvent(new PointerEvent(type, {
                bubbles:true, pointerType:'touch', pointerId:i+1, isPrimary:i===0, clientX:x+i, clientY:y
              }));
        }""", [*point, count])
    if browser.browser_type.name == "chromium":
        session = ctx.new_cdp_session(page)
        x, y = point
        for count in (2, 3):
            for event, distance in [("touchStart", 6), ("touchMove", 30), ("touchMove", 4)]:
                touches = [{"id": i + 1, "x": x + i * distance, "y": y + i * distance}
                           for i in range(count)]
                session.send("Input.dispatchTouchEvent", {"type": event, "touchPoints": touches})
            session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            assert page.evaluate("visualViewport.scale") == 1
        session.detach()
    assert page.evaluate(STATE)["moveIndex"] == 0
    page.touchscreen.tap(*point)
    page.wait_for_function("window.OthellolCore.exportState().moveIndex === 1")
    page.locator("#pauseBtn").tap()
    page.locator("#retireBtn").tap()
    expect(page.locator("#resultMeta")).to_contain_text("リバーシ式ルール")
    expect(page.locator("#resultShareBtn")).to_be_enabled(timeout=15000)
    page.locator("#resultHomeBtn").tap()
    expect(page.locator("#homeScreen")).to_be_visible()
    page.locator('[data-mode="cpu"]').tap()
    fair_choice.tap()
    expect(fair_choice).to_have_attribute("aria-pressed", "true")
    expect(standard_choice).to_have_attribute("aria-pressed", "false")
    expect(page.locator("#colorBlackSub")).to_have_text("先置き・後攻")
    page.locator('[data-color="1"]').tap()
    page.locator("#startGameBtn").tap()
    wait_board(page, 1)
    opening = page.evaluate(STATE)
    assert opening["ruleMode"] == "fair" and opening["history"][0]["p"] == 0
    assert opening["turn"] == 1
    ctx.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        for browser in (pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"),
                        args=["--no-sandbox", "--enable-unsafe-swiftshader"]), pw.webkit.launch()):
            check_cpu_difficulty(browser)
            check_desktop_waves(browser)
            print(browser.browser_type.name, "home waves respond only to mouse clicks", flush=True)
            check_daily_limit(browser)
            print(browser.browser_type.name, "daily limit notice shows local time and clears after reset", flush=True)
            check(browser)
            print(browser.browser_type.name, "home layout, links, 2/3 fingers and a normal tap passed", flush=True)
            check_board_viewport(browser)
            print(browser.browser_type.name, "all three boards fit and the edge cells accept taps", flush=True)
            browser.close()
