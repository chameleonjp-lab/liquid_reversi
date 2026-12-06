"""Play two real games. Start the two services described in README first.
Requires Python Playwright, Chromium and WebKit. CHROMIUM_PATH can select system Chromium.
"""
import os
import re
from playwright.sync_api import sync_playwright, expect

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


def play(host_browser, guest_browser, listed, host_black, after_move=None):
    contexts = [b.new_context(viewport={"width":402, "height":700}, locale="ja-JP")
                for b in (host_browser, guest_browser)]
    host, guest = pages = [c.new_page() for c in contexts]
    errors = []
    for p in pages:
        p.on("pageerror", lambda err: errors.append(str(err)))
        p.goto(HOME)
        p.locator('[data-mode="online"]').click()
    host.locator("#createRoomBtn").click()
    host.locator("#onlinePickBlackBtn" if host_black else "#onlinePickWhiteBtn").click()
    expect(host.locator("#onlineWaitModal")).to_be_visible(timeout=20000)
    code = re.search(r'\d{4}', host.locator("#onlineWaitRoomId").inner_text()).group()
    if listed:
        guest.locator("#refreshRandomIdBtn").click()
        expect(guest.locator("#randomIdValue")).to_have_text(code)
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
    indices = [i for i in range(36) if i not in (14,15,20,21)]
    for n, i in enumerate(indices):
        active, other = (black, white) if n%2 == 0 else (white, black)
        for p in pages:
            wait_board(p,n)
        expect(active.locator("#turnText")).to_have_text("あなたの番です")
        expect(other.locator("#turnText")).to_have_text("相手の番です")
        if n == 0:
            other.mouse.click(*cell(other, *divmod(i,6)))
            assert other.evaluate(STATE)["moveIndex"] == 0
        active.mouse.click(*cell(active, *divmod(i,6)))
        for p in pages:
            wait_board(p,n+1)
        assert host.evaluate(STATE) == guest.evaluate(STATE)
        if after_move:
            after_move(n + 1, host, guest)
    assert host.evaluate(STATE)["hash"] == "f16f92e6"
    for p in pages:
        p.mouse.click(200,350)
        expect(p.locator("#resultModal")).to_be_visible()
    scores = [[p.locator("#"+key).inner_text() for key in ("resultTitle","resultBlackVal","resultWhiteVal")] for p in pages]
    assert scores[0] == scores[1]
    assert not errors, errors
    print("Finished", len(indices), "moves on both screens:", scores[0], flush=True)
    for c in contexts:
        c.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        chromium = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),
            args=["--no-sandbox","--enable-unsafe-swiftshader","--disable-background-timer-throttling"])
        webkit = pw.webkit.launch()
        play(chromium, webkit, False, True)
        play(webkit, chromium, True, False)
