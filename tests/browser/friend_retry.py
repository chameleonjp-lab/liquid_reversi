"""Two browsers, failed first connection, explicit and bounded retry agreement."""
import os
import re
from playwright.sync_api import sync_playwright, expect
from friend_links import HOME, PROBE, shared

# Keep the first answer from the native peer. Later retries use the native transport.
BLOCK_FIRST = """
(() => {
  if (!/^https?:$/.test(location.protocol)) return;
  const original = RTCPeerConnection.prototype.setRemoteDescription;
  RTCPeerConnection.prototype.setRemoteDescription = function(desc) {
    if (desc.type === 'answer' && !window.answerBlocked) {
      window.answerBlocked = true;
      return Promise.resolve();
    }
    return original.call(this,desc);
  };
})();
"""


def run(pw):
    firefox = pw.firefox.launch()
    chromium = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"), args=[
        "--allow-loopback-in-peer-connection", "--disable-features=WebRtcHideLocalIpsWithMdns"])
    hosts = firefox.new_context(locale="en-US")
    guests = chromium.new_context(locale="en-US", viewport={"width":402,"height":700})
    for context in (hosts, guests):
        context.add_init_script(PROBE)
        context.add_init_script("if (location.protocol.startsWith('http')) localStorage.setItem('othellol_water_lang', 'en')")
        context.route("**/rooms?rules=1",lambda r:r.fulfill(json=[]))
    host = hosts.new_page()
    host.add_init_script(BLOCK_FIRST)
    host.goto(HOME)
    host.locator('[data-mode="online"]').click()
    host.locator("#friendCreate").click()
    guest = guests.new_page()
    guest.goto(shared(host))
    expect(guest.locator("#friendShare")).to_be_visible()
    assert guest.evaluate("!session.friendMatch.canMove() && starts.length === 0")
    first_answer = shared(guest)
    # Both sides see a useful next step even if no peer message can cross.
    host.locator("#friendManual summary").click()
    host.locator("#friendReply").fill(first_answer)
    host.locator("#friendApply").click()
    expect(host.locator("#friendRetry")).to_be_visible(timeout=35_000)
    expect(guest.locator("#friendStatus")).to_contain_text(re.compile("unconfirmed|Direct connection failed"),timeout=4000)
    assert guest.evaluate("starts.length === 0")
    host.locator("#friendRetry").click()
    retry_url = shared(host)
    guest.goto(retry_url)
    expect(guest.locator("#friendRetry")).to_have_text("Agree and create reply")
    expect(guest.locator("#friendShare")).to_be_hidden()
    assert guest.evaluate("friendIce.length <= 1 && starts.length === 0")
    guest.locator("#friendRetry").click()
    consent = shared(guest)
    assert guest.evaluate("session.gameState === STATE.ONLINE_WAIT && starts.length === 0")
    # Reopen the answer in an entirely different browser from the inviter.
    wrong = guests.new_page()
    wrong.goto(consent)
    expect(wrong.locator("#friendOriginal")).to_be_visible()
    wrong.close()
    host.locator("#friendManual summary").click()
    host.locator("#friendReply").fill(consent)
    host.locator("#friendApply").click()
    for page in (host,guest):
        page.bring_to_front()
        expect(page.locator("#gameHud")).to_be_visible(timeout=32_000)
    assert host.evaluate("starts.length") == 1
    assert guest.evaluate("starts.length") == 0
    host.evaluate("session.friendMatch.move(0,0)")
    guest.wait_for_function("session.canonicalMoveLog.length === 1")
    assert host.evaluate("OthellolCore.exportState()") == guest.evaluate("OthellolCore.exportState()")
    print("Firefox and Chromium connected after the explicit two-link retry; the failed attempt did not count.")
    firefox.close()
    chromium.close()


if __name__ == "__main__":
    with sync_playwright() as p:
        run(p)
