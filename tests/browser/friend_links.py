"""Play through invite, reply in a second tab, moves and results over native WebRTC."""
import base64
import json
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
    contexts = [engine.new_context(locale="ja-JP", viewport={"width": 402, "height": 700}) for engine in (browser, webkit)]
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
    expect(guest.locator("#friendShare")).to_be_visible()
    assert guest.evaluate("session.gameState === STATE.ONLINE_WAIT && !session.friendMatch.canMove()")
    expect(guest.locator("#onlineTurnClock")).to_be_hidden()
    assert guest.evaluate("session.boardSize === 8 && session.ruleMode === 'fair' && starts.length === 0")
    answer = shared(guest)
    expect(guest.locator("#friendStatus")).to_have_text("返答リンクを送りました。この盤面を開いたまま、招待した人の接続を待ってください。")
    tab = contexts[0].new_page()
    tab.goto(answer)
    expect(tab.locator("#friendStatus")).to_have_text("返答を受け付けました。元のゲーム画面に戻ってください。")
    host.bring_to_front()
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
    expect(host.locator("#turnWarningFrame")).to_be_visible(timeout=6500)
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
    # Reuse the actual link data only in memory. Never print link contents.
    def edited(url, **changes):
        base, raw = url.split("#friend=")
        data = json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)))
        encoded = base64.urlsafe_b64encode(json.dumps({**data, **changes}).encode()).decode().rstrip("=")
        return base + "#friend=" + encoded

    foreign = contexts[1].new_page()
    foreign.clock.install()
    foreign.goto(answer)
    foreign.clock.fast_forward(13_000)
    expect(foreign.locator("#friendStatus")).to_contain_text("招待を作った端末")
    foreign.goto(edited(offer, exp=1))
    expect(foreign.locator("#friendStatus")).to_contain_text("この招待は使えません")
    foreign.goto(HOME + "/#friend=broken")
    expect(foreign.locator("#friendStatus")).to_contain_text("リンクを読み込めませんでした")
    foreign.close()

    host.locator("#resultHomeBtn").click()
    host.locator('[data-size="6"]').click()
    host.locator("#friendRule").select_option("standard")
    host.locator("#friendColor").select_option("1")
    host.locator("#friendCreate").click()
    second_offer = shared(host)
    guest.locator("#resultHomeBtn").click()
    guest.goto(second_offer)
    second_answer = shared(guest)
    host.locator("#friendClose").click()
    tab.goto(second_answer)
    expect(tab.locator("#friendStatus")).to_contain_text("この招待は使えません")
    assert host.evaluate("starts.length") == 1

    host.locator("#friendCreate").click()
    guest.locator("#friendClose").click()
    guest.goto(shared(host))
    third_answer = shared(guest)
    # Hash navigation into the original tab exercises the same-tab answer path.
    host.evaluate("url => { location.hash = new URL(url).hash; }", third_answer)
    for page in (host, guest):
        expect(page.locator("#gameHud")).to_be_visible(timeout=32_000)
    for n in range(32):
        active = (host, guest)[n % 2]
        active.wait_for_function("session.friendMatch.canMove()")
        if n == 0:
            target = active.evaluate("""() => {
              const b = document.querySelector('#boardArea').getBoundingClientRect();
              for (let y=b.top+4; y<b.bottom; y+=6) for (let x=b.left+4; x<b.right; x+=6)
                if (FlatBoard.cellAtPointer({clientX:x, clientY:y}) === 0) return [x,y];
            }""")
            active.mouse.click(*target)
        else:
            active.evaluate("""() => {
              const i=session.board.indexOf(-1); session.friendMatch.move(Math.floor(i/6),i%6);
            }""")
        for page in (host,guest):
            page.wait_for_function("n=>session.canonicalMoveLog.length===n", arg=n + 1)
    for page in (host, guest):
        expect(page.locator("#resultModal")).to_be_visible()
        assert page.evaluate("session.friendMatch.finishReason") == "board"
    assert host.evaluate("OthellolCore.exportState()") == guest.evaluate("OthellolCore.exportState()")
    assert host.locator("#resultTitle").inner_text() == guest.locator("#resultTitle").inner_text()
    assert host.evaluate("starts.length") == 2 and guest.evaluate("starts.length") == 0
    host.close()
    tab.clock.install()
    tab.goto(third_answer)
    tab.clock.fast_forward(13_000)
    expect(tab.locator("#friendStatus")).to_contain_text("元の画面を閉じた場合")
    french = webkit.new_context(locale="fr-FR")
    french.add_init_script("if(location.protocol==='http:')localStorage.setItem('liquid_reversi_low_graphics','1')")
    landing = french.new_page()
    landing.goto(HOME + "/#friend=broken")
    expect(landing.locator("html")).to_have_attribute("lang", "fr")
    expect(landing.locator("#friendStatus")).to_contain_text("Le lien est illisible")
    french.close()
    assert not errors, errors
    webkit.close()
    browser.close()
    print("Native host-only WebRTC: two profiles, acknowledged cross-tab reply, matching boards, moves, resignation and one start.")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        run(playwright)
