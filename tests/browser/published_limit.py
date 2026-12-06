"""Verify the published game's daily-limit state if a real room cannot be created."""
import os
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import TimeoutError as PlaywrightTimeout, expect, sync_playwright


class PublishedDailyLimit(Exception):
    pass


LISTING = "https://liquid-reversi-online.chameleonjp-lab.workers.dev/rooms?rules=1"


def verify_daily_limit(page, response=None):
    # Independent of browser storage. A disabled button, offline server, or
    # arbitrary 503 is insufficient evidence to accept the limited state.
    if response is None:
        response = page.evaluate("""async listing => {
          const response = await fetch(listing, {cache: 'no-store'});
          return {status: response.status, payload: await response.json()};
        }""", LISTING)
    assert response["status"] == 503, response
    reset = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
    stamp = int(reset.timestamp() * 1000)
    assert response["payload"] == {"resetAt": stamp}, response
    formatted = page.evaluate("""stamp => new Intl.DateTimeFormat(document.documentElement.lang, {
      year:'numeric', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', timeZoneName:'short'
    }).format(stamp)""", stamp)
    notice = page.locator("#onlineDailyLimitNote")
    expect(notice).to_be_visible()
    expect(notice).to_contain_text(formatted)
    expect(notice).to_contain_text("本日のオンライン対戦の利用上限に達しました")
    expect(page.locator("#createRoomBtn")).to_be_disabled()
    expect(page.locator("#randomRoomBtn")).to_be_disabled()
    sockets = []
    page.on("websocket", lambda ws: sockets.append(ws.url))
    page.locator("#joinRoomBtn").click()
    expect(page.locator("#onlineDailyLimitDialog")).to_be_visible()
    expect(page.locator("#onlineDailyLimitText")).to_have_text(notice.inner_text())
    page.locator("#onlineDailyLimitClose").click()
    expect(page.locator("#onlineDailyLimitDialog")).to_be_hidden()
    assert not sockets, "Joining opened a connection during the declared daily limit"
    return reset.isoformat()


@contextmanager
def creating_room(page):
    url = urlsplit(os.getenv("GAME_URL", ""))
    published = (url.scheme, url.netloc, url.path.rstrip("/")) == (
        "https", "chameleonjp-lab.github.io", "/liquid_reversi")
    note = page.locator("#onlineDailyLimitNote")
    if published and note.is_visible():
        raise PublishedDailyLimit(verify_daily_limit(page))
    try:
        yield
    except (AssertionError, PlaywrightTimeout):
        if published and note.is_visible():
            raise PublishedDailyLimit(verify_daily_limit(page))
        raise


def check_public_listing(page):
    page.goto(os.environ["GAME_URL"])
    with page.expect_response(lambda response: response.url == LISTING, timeout=35_000) as listing:
        page.locator('[data-mode="online"]').click()
    response = listing.value
    body = response.json()
    if response.status == 200:
        assert isinstance(body, list), "The live room listing must be an array"
        expect(page.locator("#createRoomBtn")).to_be_enabled()
        return True
    reset = verify_daily_limit(page, {"status": response.status, "payload": body})
    message = f"The production daily limit is active until {reset}. Verified the public join notice. Live matches are deferred."
    print("::warning::" + message, flush=True)
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a") as summary:
            print(message, file=summary)
    return False


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"),
                                     args=["--enable-unsafe-swiftshader"])
        with browser.new_context(locale="ja-JP", timezone_id="Asia/Tokyo") as context:
            available = check_public_listing(context.new_page())
        browser.close()
    if os.getenv("GITHUB_OUTPUT"):
        with Path(os.environ["GITHUB_OUTPUT"]).open("a") as output:
            print("available=" + str(available).lower(), file=output)
