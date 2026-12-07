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
    # The 10x10 case checks the clock in low graphics; 6x6 and 8x8 still
    # exercise both browsers with the original high-graphics path.
    if size == 10:
        for p in (host, guest):
            p.evaluate("localStorage.setItem('liquid_reversi_low_graphics', '1')")
            p.reload()
            assert p.evaluate("session.lowGraphics")
            p.locator('[data-mode="online"]').click()
    if landscape:
        host.set_viewport_size({"width":874,"height":402})
    for p in (host, guest):
        p.evaluate("""() => {
          window.alertSeconds = [];
          window.criticalFrameHistory = [];
          const frame = document.getElementById("turnWarningFrame");
          const clock = document.getElementById("onlineTurnClock");
          const value = document.getElementById("turnClockValue");
          new MutationObserver(() => {
            if (frame.hidden || !frame.getClientRects().length) return;
            const [m, s] = value.textContent.split(":").map(Number);
            criticalFrameHistory.push({seconds: m * 60 + s,
              critical: clock.classList.contains("critical"),
              pointerEvents: getComputedStyle(frame).pointerEvents});
          }).observe(frame, {attributes: true, attributeFilter: ["hidden"]});
          const alert = LiquidAudio.playTurnAlert;
          LiquidAudio.playTurnAlert = () => {
            alertSeconds.push(Number(document.querySelector('#turnClockValue').textContent.split(':')[1]));
            alert();
          };
        }""")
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
    for p in (host, guest):
        p.wait_for_function("criticalFrameHistory.length > 0", timeout=7000)
        first = p.evaluate("criticalFrameHistory[0]")
        assert 1 <= first["seconds"] <= 5, first
        assert first["critical"] and first["pointerEvents"] == "none", first
    for p in [host,guest]:
        expect(p.locator("#resultModal")).to_be_visible(timeout=15000)
        expect(p.locator("#rulesModal")).to_be_hidden()
        expect(p.locator("#resultTitle")).to_have_text("白の勝ち")
        expect(p.locator("#resultMeta")).to_contain_text("タイムアップ (0:00)")
        expect(p.locator("#turnWarningFrame")).to_be_hidden()
        assert p.evaluate("alertSeconds") == list(range(10, 0, -1))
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
        for size,limit in [(6,20),(8,20),(10,20)]:
            exercise(c,w,size,limit,landscape=(size==6))
