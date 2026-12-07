"""Play through invite, reply in a second tab, moves and results over native WebRTC."""
import os
import re
from playwright.sync_api import sync_playwright, expect

HOME = os.getenv("GAME_URL", "http://127.0.0.1:5173")
PROBE = """
(() => {
if (!/^https?:$/.test(location.protocol)) return;
localStorage.setItem('liquid_reversi_low_graphics','1');
Object.defineProperty(navigator,'share',{value:async ({url})=>{window.shared=url}});
window.friendIce=[];
const NativePeer=window.RTCPeerConnection;
window.RTCPeerConnection=class extends NativePeer {
  constructor(config){super(config); window.friendIce.push(config.iceServers);}
};
window.starts=[];
document.addEventListener('DOMContentLoaded',()=>{
  LabPlayCount.record=id=>{window.starts.push(id);throw Error('offline counter')};
});
})();
"""


def shared(page):
    page.locator("#friendShare").click(timeout=16_000)
    return page.evaluate("window.shared")


def run(pw):
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"), args=[
        "--no-sandbox", "--allow-loopback-in-peer-connection", "--disable-features=WebRtcHideLocalIpsWithMdns"])
    webkit = pw.webkit.launch()
    contexts = [engine.new_context(viewport={"width": 402, "height": 700}) for engine in (browser, webkit)]
    errors, requests = [], []
    for context in contexts:
        context.add_init_script(PROBE)
        context.route("**/rooms?rules=1", lambda route: route.fulfill(json=[]))
        context.on("request", lambda req: requests.append(req.url.split("#", 1)[0]))
        def watch(page):
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.on("websocket", lambda _: errors.append("unexpected room socket"))
        context.on("page", watch)
    host, guest = [c.new_page() for c in contexts]
    host.goto(HOME)
    host.locator('[data-mode="online"]').click()
    host.locator('[data-size="8"]').click()
    host.locator("#friendRule").select_option("fair")
    host.locator("#friendColor").select_option("0")
    for width, height in [(874, 402), (402, 700)]:
        host.set_viewport_size({"width": width, "height": height})
        host.locator("#friendCreate").scroll_into_view_if_needed()
        expect(host.locator("#friendCreate")).to_be_in_viewport(ratio=1)
    host.locator("#friendCreate").click()
    offer = shared(host)
    before_join = len(requests)
    guest.goto(offer)
    answer = shared(guest)
    tab = contexts[0].new_page()
    tab.goto(answer)
    expect(tab.locator("#friendStatus")).to_have_text("返答を受け付けました。元のゲーム画面に戻ってください。")
    for page in (host, guest):
        expect(page.locator("#gameHud")).to_be_visible(timeout=32_000)
        assert page.evaluate("friendIce.length === 1 && friendIce[0].length === 0")
        assert page.evaluate("location.hash === '' && !document.querySelector('#cafeThemeLink').hash")
    assert host.evaluate("starts.length") == 1 and guest.evaluate("starts.length") == 0
    assert host.evaluate("session.boardSize===8 && session.humanColor===0 && session.ruleMode==='fair'")
    assert guest.evaluate("session.boardSize===8 && session.humanColor===1 && session.ruleMode==='fair'")
    assert host.evaluate("OthellolCore.exportState()") == guest.evaluate("OthellolCore.exportState()")
    tab.goto(answer)
    expect(tab.locator("#friendStatus")).to_contain_text("この招待は使えません")
    for index, active in enumerate((host, guest, host)):
        active.wait_for_function("session.friendMatch.canMove()")
        active.evaluate("""() => {
          const i=session.board.indexOf(-1);
          session.friendMatch.move(Math.floor(i/session.boardSize),i%session.boardSize);
        }""")
        for page in (host, guest):
            page.wait_for_function("n=>session.canonicalMoveLog.length===n", arg=index + 1)
        assert host.evaluate("OthellolCore.exportState()") == guest.evaluate("OthellolCore.exportState()")
    expect(host.locator("#onlineTurnClock")).to_have_class(re.compile("urgent"), timeout=14_000)
    expect(host.locator("#turnWarningFrame")).to_be_visible(timeout=6500)
    contexts[1].set_offline(True)
    for page in (guest, host):
        expect(page.locator("#reconnectPanel")).to_be_visible(timeout=6500)
        expect(page.locator("#turnWarningFrame")).to_be_hidden()
    clock_before = host.locator("#turnClockValue").inner_text()
    host.wait_for_timeout(1300)
    assert clock_before == host.locator("#turnClockValue").inner_text()
    contexts[1].set_offline(False)
    for page in (host, guest):
        expect(page.locator("#reconnectPanel")).to_be_hidden(timeout=5000)
    assert host.evaluate("OthellolCore.exportState()") == guest.evaluate("OthellolCore.exportState()")
    guest.locator("#pauseBtn").click()
    guest.locator("#retireBtn").click()
    for page in (host, guest):
        expect(page.locator("#resultModal")).to_be_visible()
        expect(page.locator("#onlineTurnClock")).to_be_hidden()
        expect(page.locator("#turnWarningFrame")).to_be_hidden()
    assert host.locator("#resultTitle").inner_text() == guest.locator("#resultTitle").inner_text()
    assert host.evaluate("starts.length") == 1
    assert not [r for r in requests[before_join:] if not r.startswith(HOME) or "/rooms" in r]
    assert not errors, errors
    webkit.close()
    browser.close()
    print("Native host-only WebRTC: two profiles, acknowledged cross-tab reply, matching boards, moves, resignation and one start.")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        run(playwright)
