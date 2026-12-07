"""Exercise room lifetime, duplicate joins and reloads against a running local Worker."""
import os
import re
from datetime import datetime, timedelta, timezone
from playwright.sync_api import sync_playwright, expect
from online import HOME, STATE, cell, wait_top_view
from published_limit import creating_room, verify_daily_limit


def home(browser):
    context = browser.new_context(viewport={"width":402, "height":700})
    page = context.new_page()
    page.goto(HOME)
    page.locator('[data-mode="online"]').click()
    return page


def create(page, size=6):
    page.locator(f'[data-size="{size}"]').click()
    with creating_room(page):
        page.locator("#createRoomBtn").click()
        page.locator("#onlinePickWhiteBtn").click()
        expect(page.locator("#onlineWaitModal")).to_be_visible(timeout=10000)
    return re.search(r'\d{4}', page.locator("#onlineWaitRoomId").inner_text()).group()


def join(page, code):
    page.locator("#roomIdInput").fill(code)
    page.locator("#joinRoomBtn").click()


def edge_cases(chromium, webkit):
    host, guest = home(chromium), home(webkit)
    code = create(host, 8)
    host.reload()
    expect(host.locator("#onlineWaitRoomId")).to_contain_text(code)
    expect(host.locator("#onlineWaitModal")).to_be_visible()
    join(guest, code)
    expect(guest.locator("#turnText")).to_have_text("あなたの番です")
    assert guest.evaluate(STATE)["boardSize"] == 8
    late = home(chromium)
    join(late, code)
    expect(late.locator("#onlineStatusNote")).to_have_text("このルームには入室できません")
    guest.locator("#viewToggleBtn").click()
    wait_top_view(guest)
    guest.mouse.click(*cell(guest, 0, 3))
    guest.wait_for_function("window.OthellolCore.exportState().moveIndex === 1")
    host.wait_for_function("window.OthellolCore.exportState().moveIndex === 1")
    expected = guest.evaluate(STATE)
    # The move number and turn still match. A full state must also repair the ink.
    host.evaluate("session.board[27] = 0.3456")
    assert host.evaluate(STATE)["hash"] != expected["hash"]
    guest.reload()
    expect(guest.locator("#gameHud")).to_be_visible(timeout=12000)
    guest.wait_for_function("window.OthellolCore.exportState().moveIndex === 1")
    assert expected == guest.evaluate(STATE) == host.evaluate(STATE)
    expect(guest.locator("#turnText")).to_have_text("相手の番です")
    guest.locator("#pauseBtn").click()
    expect(guest.locator("#restartBtn")).to_be_hidden()
    guest.locator("#retireBtn").click()
    expect(guest.locator("#homeScreen")).to_be_visible()
    expect(host.locator("#resultTitle")).to_have_text("白の勝ち")
    host.locator("#stayRoomBtn").click()
    expect(host.locator("#onlineWaitModal")).to_be_visible()
    expect(host.locator("#onlineWaitRoomId")).to_contain_text(code)
    # In this isolated room list, use the random-room button for the second match.
    late.locator("#refreshRandomIdBtn").click()
    expect(late.locator("#randomIdValue")).to_have_text(code)
    late.locator("#randomRoomBtn").click()
    expect(late.locator("#turnText")).to_have_text("あなたの番です")
    assert late.evaluate(STATE)["moveIndex"] == 0
    assert late.evaluate(STATE)["boardSize"] == 8
    # The guest can leave even after reopening the tab, while the host is absent.
    host_context = host.context
    host.close()
    late.reload()
    expect(late.locator("#reconnectPanel")).to_be_visible()
    late.locator("#pauseBtn").click()
    expect(late.locator("#retireBtn")).to_have_text("降参して退出")
    late.locator("#retireBtn").click()
    expect(late.locator("#homeScreen")).to_be_visible()
    expect(late.locator("#resumeOnlineBtn")).to_be_hidden()
    from reconnect import return_to_match
    host = return_to_match(host_context)
    expect(host.locator("#resultModal")).to_be_visible()
    expect(host.locator("#resultTitle")).to_have_text("白の勝ち")
    expect(host.locator("#stayRoomBtn")).to_be_visible()
    host.locator("#stayRoomBtn").click()
    expect(host.locator("#onlineWaitRoomId")).to_contain_text(code)
    join(guest, code)
    expect(guest.locator("#turnText")).to_have_text("あなたの番です")
    guest_context = guest.context
    guest.close()
    expect(host.locator("#reconnectPanel")).to_be_visible()
    host.locator("#pauseBtn").click()
    host.locator("#retireBtn").click()
    expect(host.locator("#resultModal")).to_be_visible()
    host.locator("#stayRoomBtn").click(click_count=2)
    expect(host.locator("#onlineWaitModal")).to_be_visible()
    join(late, code)
    expect(late.locator("#turnText")).to_have_text("あなたの番です")
    guest = return_to_match(guest_context)
    expect(guest.locator("#resultModal")).to_be_visible()
    expect(guest.locator("#resultTitle")).to_have_text("黒の勝ち")
    expect(guest.locator("#stayRoomBtn")).to_be_hidden()
    expect(late.locator("#reconnectPanel")).to_be_hidden()
    late.locator("#pauseBtn").click()
    late.locator("#retireBtn").click()
    expect(host.locator("#resultModal")).to_be_visible()
    guest.locator("#resultHomeBtn").click()
    host.locator("#resultHomeBtn").click()
    code = create(host)
    host.locator("#onlineWaitHomeBtn").click()
    join(guest, code)
    expect(guest.locator("#onlineStatusNote")).to_have_text("このルームには入室できません")
    print("Waiting reload, third seat, board size, mid-game reload, resignation and canceled room passed",flush=True)
    for page in (host, guest, late):
        page.context.close()


def retired_invite_and_reopened_rooms(browser):
    with browser.new_context(locale="ja-JP") as context:
        context.add_init_script("""if (location.protocol.startsWith('http')) {
            localStorage.setItem('liquid_reversi_low_graphics', '1');
            localStorage.setItem('liquid-reversi-daily-limit-until', String(Date.now() + 60000));
        }""")
        page = context.new_page()
        sockets = []
        statuses = iter([500, 200, 200])
        page.route("**/rooms?rules=1", lambda route: route.fulfill(status=next(statuses), json=[]))
        page.on("websocket", lambda ws: sockets.append(ws.url))
        with page.expect_response("**/rooms?rules=1"):
            page.goto(HOME + "/?theme=cafe#friend=obsolete")
        assert page.evaluate("location.hash === '' && !document.querySelector('#cafeThemeLink').hash")
        expect(page.locator("#friendSection, #friendDialog")).to_have_count(0)
        expect(page.locator("#roomIdInput")).to_be_visible()
        expect(page.locator("#createRoomBtn")).to_be_disabled()
        expect(page.locator("#onlineDailyLimitNote")).to_be_visible()
        with page.expect_response("**/rooms?rules=1"):
            page.locator("#refreshRandomIdBtn").click()
        expect(page.locator("#createRoomBtn")).to_be_enabled()
        expect(page.locator("#onlineDailyLimitNote")).to_be_hidden()
        assert page.evaluate("localStorage.getItem('liquid-reversi-daily-limit-until') === null")
        page.locator('[data-mode="cpu"]').click()
        with page.expect_response("**/rooms?rules=1"):
            page.evaluate("location.hash = 'friend=old-reply'")
        expect(page.locator("#roomIdInput")).to_be_visible()
        assert page.evaluate("location.hash === ''")
        assert not sockets


def cancel_during_join(chromium, webkit):
    host = home(chromium)
    guest = home(webkit)
    # Deliver the host's start notification late. The guest gets it on time.
    host.evaluate("""() => {
      const prop=Object.getOwnPropertyDescriptor(WebSocket.prototype,'onmessage');
      Object.defineProperty(WebSocket.prototype,'onmessage',{ ...prop, set(fn) {
        prop.set.call(this,e=>{ if (e.data.startsWith('{') && JSON.parse(e.data).phase === 'playing')
          setTimeout(()=>fn.call(this,e),10000); else fn.call(this,e); });
      } });
    }""")
    code = create(host)
    join(guest, code)
    expect(guest.locator("#turnText")).to_have_text("あなたの番です")
    host.locator("#onlineWaitHomeBtn").click()
    expect(guest.locator("#resultModal")).to_be_visible(timeout=4500)
    expect(guest.locator("#resultTitle")).to_have_text("黒の勝ち")
    print("Concurrent guest entry and host cancellation resolved on both screens",flush=True)
    host.context.close()
    guest.context.close()


def limit_while_choosing_color(browser):
    with browser.new_context(timezone_id="Asia/Tokyo", locale="ja-JP") as context:
        page = context.new_page()
        page.goto(HOME)
        page.clock.install()
        pending = []
        page.route("**/rooms?rules=1", lambda route: pending.append(route))
        page.locator('[data-mode="online"]').click()
        page.locator("#createRoomBtn").click()
        expect(page.locator("#onlineColorModal")).to_be_visible()
        tomorrow = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
        payload = {"resetAt": int(tomorrow.timestamp() * 1000)}
        assert len(pending) == 1
        page.clock.fast_forward(9_000)
        pending[0].fulfill(status=503, json=payload)
        expect(page.locator("#onlineColorModal")).to_be_hidden()
        expect(page.locator("#joinRoomBtn")).to_be_focused()

        # Use the actual game's limited UI. Only the verification request is
        # intercepted so these PR checks never need the production allowance.
        endpoint = "https://liquid-reversi-online.chameleonjp-lab.workers.dev/rooms?rules=1"
        def answer(status, body):
            return lambda route: route.fulfill(status=status, json=body,
                headers={"Access-Control-Allow-Origin": "*"})
        page.route(endpoint, answer(503, payload))
        assert verify_daily_limit(page) == tomorrow.isoformat()
        for status, body in [(500, payload), (503, {"error":"unavailable"}), (503, {"resetAt":1}), (200, [])]:
            page.unroute(endpoint)
            page.route(endpoint, answer(status, body))
            try:
                verify_daily_limit(page)
            except AssertionError:
                continue
            raise AssertionError(f"An unrelated response {status} {body} was accepted as the daily limit")


if __name__ == "__main__":
    with sync_playwright() as pw:
        chromium = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),
            args=["--no-sandbox","--enable-unsafe-swiftshader"])
        webkit = pw.webkit.launch()
        retired_invite_and_reopened_rooms(webkit)
        limit_while_choosing_color(chromium)
        cancel_during_join(chromium, webkit)
        edge_cases(chromium, webkit)
