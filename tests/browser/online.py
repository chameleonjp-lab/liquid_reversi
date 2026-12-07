"""Play two real games. Start the two services described in README first.
Requires Python Playwright, Chromium and WebKit. CHROMIUM_PATH can select system Chromium.
"""
import os
import re
from playwright.sync_api import sync_playwright, expect
from published_limit import creating_room

HOME = os.getenv("GAME_URL", "http://127.0.0.1:5173")
STATE = "() => window.OthellolCore.exportState()"


def wait_board(page, index):
    page.wait_for_function(
        "n => window.OthellolCore.exportState().moveIndex === n && "
        "['PLAYING','RESULT_WAIT'].includes(session.gameState)", arg=index, timeout=20000)


def cell(page, row, col):
    # Use the four visible central labels as landmarks in the overhead view.
    return page.evaluate("""([row,col]) => {
      const labels = document.querySelectorAll('.cell-label');
      const n = session.boardSize, m = n/2-1;
      function xy(r,c) { const b=labels[r*n+c].getBoundingClientRect();
        return [b.x+b.width/2,b.y+b.height/2]; }
      const a=xy(m,m), b=xy(m,m+1), d=xy(m+1,m);
      return a.map((v,i)=>v+(col-m)*(b[i]-v)+(row-m)*(d[i]-v));
    }""", [row, col])


def wait_top_view(page):
    # The near and far rows have the same width once the overhead camera settles.
    page.wait_for_function("""() => {
        const labels = document.querySelectorAll('.cell-label');
        const n = session.boardSize, i = (n / 2 - 1) * (n + 1);
        const cells = [i, i + 1, i + n, i + n + 1].map(index => labels[index]);
        if (!session.isTopDownView || !cells.every(el => el?.offsetWidth)) return false;
        // Use each label's projected center before WebKit rounds its transformed badge edges.
        const [a, b, c, d] = cells.map(el => parseFloat(el.style.left));
        return Math.abs((b - a) - (d - c)) < 0.15;
    }""", timeout=25000)


def play(host_browser, guest_browser, listed, host_black, after_move=None, fair=False, before_close=None):
    contexts = [b.new_context(viewport={"width":402, "height":700}, locale="ja-JP")
                for b in (host_browser, guest_browser)]
    host, guest = pages = [c.new_page() for c in contexts]
    errors = []
    for p in pages:
        p.on("pageerror", lambda err: errors.append(str(err)))
        p.goto(HOME)
        p.locator('[data-mode="online"]').click()
    if fair:
        host.locator("#onlineFairRule").check()
    with creating_room(host):
        host.locator("#createRoomBtn").click()
    if fair:
        expect(host.locator("#onlinePickWhiteSub")).to_have_text("先攻（1手目）")
    with creating_room(host):
        host.locator("#onlinePickBlackBtn" if host_black else "#onlinePickWhiteBtn").click()
        expect(host.locator("#onlineWaitModal")).to_be_visible(timeout=20000)
    code = re.search(r'\d{4}', host.locator("#onlineWaitRoomId").inner_text()).group()
    if fair:
        expect(host.locator("#onlineWaitRule")).to_be_visible()
    if listed:
        guest.locator("#refreshRandomIdBtn").click()
        expect(guest.locator("#randomIdValue")).to_have_text(code)
        if fair:
            expect(guest.locator("#randomIdLabel")).to_have_text("勝率公平ルール")
        guest.locator("#randomRoomBtn").click()
    else:
        guest.locator("#roomIdInput").fill(code)
        guest.locator("#joinRoomBtn").click()
    for p in pages:
        expect(p.locator("#gameHud")).to_be_visible(timeout=20000)
        expect(p.locator("#onlineColorModal")).to_be_hidden()
        p.locator("#viewToggleBtn").click()
    print("Joined by", "list" if listed else "code", "host black =", host_black, flush=True)
    for p in pages:
        wait_top_view(p)
    black, white = (host, guest) if host_black else (guest, host)
    opening = host.evaluate(STATE)
    assert opening == guest.evaluate(STATE)
    assert opening["ruleMode"] == ("fair" if fair else "standard")
    if fair:
        assert opening["handicapCell"] == {"r": 0, "c": 3}
    first, second = (white, black) if fair else (black, white)
    indices = [i for i, cell_q in enumerate(opening["cells"]) if cell_q < 0]
    assert len(indices) == (31 if fair else 32)
    for n, i in enumerate(indices):
        active, other = (first, second) if n % 2 == 0 else (second, first)
        for p in pages:
            wait_board(p,n)
        expect(active.locator("#turnText")).to_have_text("あなたの番です")
        expect(other.locator("#turnText")).to_have_text("相手の番です")
        if fair and n == len(indices) - 1:
            expect(active.locator("#remainingText")).to_have_text("最終手（静かな着水）")
        if n == 0:
            other.mouse.click(*cell(other, *divmod(i,6)))
            assert other.evaluate(STATE)["moveIndex"] == 0
        active.mouse.click(*cell(active, *divmod(i,6)))
        for p in pages:
            wait_board(p,n+1)
        assert host.evaluate(STATE) == guest.evaluate(STATE)
        if after_move:
            after_move(n + 1, host, guest)
    if not fair:
        assert host.evaluate(STATE)["hash"] == "f16f92e6"
    for p in pages:
        p.mouse.click(200,350)
        expect(p.locator("#resultModal")).to_be_visible()
        expect(p.locator("#resultMeta")).to_contain_text("勝率公平ルール" if fair else "リバーシ式ルール")
    scores = [[p.locator("#"+key).inner_text() for key in ("resultTitle","resultBlackVal","resultWhiteVal")] for p in pages]
    assert scores[0] == scores[1]
    assert not errors, errors
    print("Finished", len(indices), "moves on both screens:", scores[0], flush=True)
    try:
        if before_close:
            before_close(host, guest)
    finally:
        for c in contexts:
            c.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        chromium = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),
            args=["--no-sandbox","--enable-unsafe-swiftshader","--disable-background-timer-throttling"])
        webkit = pw.webkit.launch()
        play(chromium, webkit, False, True)
        play(webkit, chromium, True, False)
