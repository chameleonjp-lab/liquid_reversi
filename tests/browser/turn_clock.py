"""Check each turn limit with real browsers and real elapsed time."""
import json
import os
import re
import time
from playwright.sync_api import sync_playwright, expect
from room_edges import home, create, join


def seconds(page):
    minutes, seconds = page.locator("#turnClockValue").inner_text().split(":")
    return int(minutes)*60 + int(seconds)


def exercise(a, b, size, limit, landscape=False, ready=None):
    host, guest = home(a), home(b)
    if landscape:
        host.set_viewport_size({"width":874,"height":402})
    times = {}
    def observe(frame):
        if not isinstance(frame, str) or not frame.startswith("{"):
            return
        phase = json.loads(frame).get("phase")
        if phase:
            times.setdefault(phase, time.monotonic())
    host.on("websocket", lambda ws: ws.on("framereceived", observe))
    code = create(host, size)
    join(guest, code)
    for p in [host, guest]:
        clock = p.locator("#onlineTurnClock")
        expect(clock).to_be_visible(timeout=18000)
        assert limit-4 <= seconds(p) <= limit
        clock_box, menu = clock.bounding_box(), p.locator(".hud-row").bounding_box()
        assert abs(clock_box['x']-menu['x']) < 1
        assert menu['y']+menu['height'] <= clock_box['y'] <= menu['y']+menu['height']+12
    if ready:
        ready(host, guest)
    if size == 6:
        host.locator("#hudRulesBtn").click()
        expect(host.locator("#rulesModal")).to_be_visible()
    for p in [host,guest]:
        expect(p.locator("#onlineTurnClock")).to_have_class(re.compile(r'urgent'),timeout=(limit-10+3)*1000)
        assert seconds(p) <= 10
        assert p.locator("#onlineTurnClock").evaluate("e=>getComputedStyle(e).animationName") == "turn-clock-pulse"
    for p in [host,guest]:
        expect(p.locator("#resultModal")).to_be_visible(timeout=15000)
        expect(p.locator("#rulesModal")).to_be_hidden()
        expect(p.locator("#resultTitle")).to_have_text("白の勝ち")
        expect(p.locator("#resultMeta")).to_contain_text("タイムアップ (0:00)")
    # Measure from the first playable state. Joining also includes DNS and the handshake.
    elapsed = times["finished"] - times["playing"]
    assert abs(elapsed - limit) < 2, elapsed
    print(f"{size}x{size}: {limit}s, urgent at 10s, white won on both screens after {elapsed:.1f}s.",flush=True)
    host.context.close()
    guest.context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        c=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),args=["--no-sandbox","--enable-unsafe-swiftshader"])
        w=pw.webkit.launch()
        for size,limit in [(6,20),(8,40),(10,60)]:
            exercise(c,w,size,limit,landscape=(size==6))
