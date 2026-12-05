"""Exercise network restoration and losing both connections."""
import os
import re
import time
from playwright.sync_api import sync_playwright, expect
from reconnect import begin, counter, return_to_match
from online import STATE, cell


def exercise(chromium, webkit):
    host, guest = begin(chromium, webkit)
    state = host.evaluate(STATE)
    host.wait_for_function("document.querySelector('#turnClockValue').textContent === '0:34'", timeout=10000)
    host.context.set_offline(True)
    first = counter(guest)
    frozen = guest.locator("#turnClockValue").inner_text()
    guest.wait_for_function(r"""n => Number(document.querySelector('#reconnectSeconds').textContent.match(/\d+/)[0]) < n-1""",arg=first)
    assert guest.locator("#turnClockValue").inner_text() == frozen
    host.context.set_offline(False)
    expect(guest.locator("#reconnectPanel")).to_be_hidden(timeout=12000)
    expect(host.locator("#canvas-container")).to_have_class(re.compile(r"interactive"))
    assert host.evaluate(STATE) == guest.evaluate(STATE) == state
    assert 0 < int(host.locator("#turnClockValue").inner_text().split(":")[1]) <= int(frozen.split(":")[1])
    host.mouse.click(*cell(host,5,4))
    for p in (host,guest):
        p.wait_for_function("window.OthellolCore.exportState().moveIndex === 2")
        assert int(p.locator("#turnClockValue").inner_text().split(":")[1]) >= 37
    print("Network restored in the same tab; frozen clock resumed at",frozen,"and reset only after a move.",flush=True)

    hctx,gctx = host.context,guest.context
    host.close()
    counter(guest)
    guest.close()
    # No browser is connected when the real server deadlines expire.
    time.sleep(61)
    for ctx in (hctx,gctx):
        page=return_to_match(ctx)
        expect(page.locator("#resultModal")).to_be_visible()
        expect(page.locator("#resultTitle")).to_have_text("対局不成立")
        ctx.close()
    print("Both seats absent beyond their own deadlines: no contest on both returning browsers.",flush=True)


if __name__ == "__main__":
    with sync_playwright() as pw:
        c=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),args=["--no-sandbox","--enable-unsafe-swiftshader"])
        w=pw.webkit.launch()
        exercise(c,w)
