"""Use two browsers and the server's real 60-second deadline (no clock overrides)."""
import os
import re
import time
from playwright.sync_api import sync_playwright, expect
from online import HOME, STATE, cell
from room_edges import home, create, join


def counter(page):
    expect(page.locator("#reconnectLabel")).to_have_text("相手の再接続を待っています")
    expect(page.locator("#reconnectPanel")).to_be_visible(timeout=12000)
    text = page.locator("#reconnectSeconds").inner_text()
    return int(re.fullmatch(r"残り(\d+)秒", text).group(1))


def begin(a, b, ready=None):
    host, guest = home(a), home(b)
    code = create(host, 8)
    join(guest, code)
    expect(guest.locator("#gameHud")).to_be_visible(timeout=18000)
    expect(guest.locator("#turnText")).to_have_text("あなたの番です")
    expect(guest.locator("#canvas-container")).to_have_class(re.compile(r"interactive"))
    guest.wait_for_function("document.querySelectorAll('.cell-label')[27]?.getBoundingClientRect().width > 0")
    if ready:
        ready(host, guest)
    guest.mouse.click(*cell(guest,2,3))
    for p in [host,guest]:
        p.wait_for_function("window.OthellolCore.exportState().moveIndex === 1 && session.gameState === 'PLAYING'")
    assert host.evaluate(STATE) == guest.evaluate(STATE)
    return host, guest


def return_to_match(context):
    page = context.new_page()
    page.goto(HOME)
    page.locator('[data-mode="online"]').click()
    page.locator("#resumeOnlineBtn").click()
    return page


def exercise(chromium, webkit, ready=None):
    host, guest = begin(chromium, webkit, ready)
    state = host.evaluate(STATE)
    guest_context = guest.context
    guest.close()
    first = counter(host)
    assert 55 <= first <= 60, first
    expect(host.locator("#canvas-container")).not_to_have_class(re.compile(r"interactive"))
    frozen = host.locator("#turnClockValue").inner_text()
    host.mouse.click(*cell(host,5,4))
    host.wait_for_function("parseInt(document.querySelector('#reconnectSeconds').textContent.match(/\\d+/)[0]) < " + str(first))
    assert host.evaluate(STATE) == state
    assert host.locator("#turnClockValue").inner_text() == frozen
    guest = return_to_match(guest_context)
    expect(host.locator("#reconnectPanel")).to_be_hidden()
    guest.wait_for_function("window.OthellolCore.exportState().moveIndex === 1 && session.gameState === 'PLAYING'")
    assert host.evaluate(STATE) == guest.evaluate(STATE) == state
    expect(host.locator("#turnText")).to_have_text("あなたの番です")
    expect(guest.locator("#turnText")).to_have_text("相手の番です")
    if ready:
        ready(host, guest)
    host.mouse.click(*cell(host,5,4))
    for p in [host,guest]:
        p.wait_for_function("window.OthellolCore.exportState().moveIndex === 2")
    assert host.evaluate(STATE) == guest.evaluate(STATE)
    print("Return before timeout: first countdown",first,"; board/turn restored, next move synchronized", flush=True)

    # Now disconnect white. Black should win even if the ink percentages favor white.
    host_context = host.context
    host.close()
    start = time.monotonic()
    first = counter(guest)
    assert 55 <= first <= 60, first
    expect(guest.locator("#resultModal")).to_be_visible(timeout=69000)
    elapsed = time.monotonic() - start
    assert 58 <= elapsed < 69, elapsed
    expect(guest.locator("#resultTitle")).to_have_text("黒の勝ち")
    expect(guest.locator("#resultMeta")).to_contain_text("通信切断")
    expect(guest.locator("#reconnectPanel")).to_be_hidden()
    loser = return_to_match(host_context)
    expect(loser.locator("#resultTitle")).to_have_text("黒の勝ち")
    expect(loser.locator("#resultModal")).to_be_visible()
    assert loser.evaluate(STATE) == guest.evaluate(STATE)
    print(f"Timeout: black won after {elapsed:.1f}s; white's late return saw the same result.",flush=True)
    host_context.close()
    guest_context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        c=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),args=["--no-sandbox","--enable-unsafe-swiftshader"])
        w=pw.webkit.launch()
        exercise(c,w)
