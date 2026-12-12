"""Two real browser engines. An optional local STUN endpoint only discovers addresses.
Usage: python transports.py direct|relay game|fair|clock|reconnect|loss
"""
import json
import os
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright, expect
import online
import reconnect
import turn_clock
from published_limit import PublishedDailyLimit

# Observe the real transports. In the switch test, hold connection setup until after move one.
PROBE = r"""
(() => {
  const t = window.wire = {channels:[], sent:[], received:[], receipts:[], board:[], sync:0, ice:[]};
  let held = [];
  t.release = () => { const queue=held || []; held=null; for (const send of queue) send(); };
  if (!HOLD) t.release();
  const WS = WebSocket;
  window.WebSocket = class extends WS {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', ({data}) => {
        if (data === 'pong') return;
        const m=JSON.parse(data);
        if (m.type === 'receipt') t.receipts.push(m.index);
        if (m.board) t.board.push(m.board.moveIndex);
      });
    }
    send(data) {
      if (data !== 'ping') {
        const m=JSON.parse(data);
        if (m.type === 'signal') t.ice.push(m.kind);
        if (m.type === 'signal' && held) { held.push(()=>super.send(data)); return; }
        if (m.type === 'sync') t.sync++;
      }
      super.send(data);
    }
  };
  if (RELAY) { window.RTCPeerConnection=undefined; return; }
  const PC=RTCPeerConnection, remoteStun=STUN;
  function track(channel) {
    t.channels.push(channel);
    channel.addEventListener('message', e=>t.received.push(JSON.parse(e.data).index));
    const send=channel.send.bind(channel);
    channel.send = data => {
      const move=JSON.parse(data);
      if (t.dropNext) { t.dropNext=false; return; }
      t.sent.push(move.index);
      send(data);
    };
  }
  window.RTCPeerConnection=class extends PC {
    constructor(config) {
      if (remoteStun) config={...config, iceServers:[{urls:remoteStun}]};
      super(config);
      this.addEventListener('datachannel', e=>track(e.channel));
    }
    createDataChannel(...args) { const ch=super.createDataChannel(...args); track(ch); return ch; }
  };
})();
"""


class Browser:
    def __init__(self, engine, relay=False, hold=False):
        self.engine = engine
        self.play_starts = []
        self.other_lab_requests = []
        self.script = (PROBE.replace("HOLD", json.dumps(hold))
                       .replace("RELAY", json.dumps(relay))
                       .replace("STUN", json.dumps(os.getenv("TEST_STUN_URL"))))

    def new_context(self, **kwargs):
        context = self.engine.new_context(**kwargs)
        # Published-site smoke matches must not change the public play total.
        def isolate_supabase(route):
            req = route.request
            if req.method == "POST" and req.url.endswith("/rest/v1/rpc/lab_record_play_start_v1"):
                self.play_starts.append(req.post_data_json)
                route.fulfill(json=True)
            else:
                # Abort unknown requests (including a mistakenly enabled batch RPC).
                self.other_lab_requests.append((req.method, req.url.split("?", 1)[0]))
                route.abort()
        context.route("https://*.supabase.co/**", isolate_supabase)
        # Automated matches must never request a paid impression.
        context.route("**/assets/result-sponsor.html*", lambda route: route.abort())
        context.route("https://adm.shinobi.jp/**", lambda route: route.abort())
        context.add_init_script(self.script)
        return context


def connected(page):
    try:
        page.wait_for_function("wire.channels.some(ch=>ch.readyState==='open')", timeout=16000)
    except Exception:
        print("Connection setup:", page.evaluate("({events:wire.ice,channels:wire.channels.map(c=>c.readyState)})"),flush=True)
        raise


def game(a,b,direct,listed=False,fair=False):
    moves = 31 if fair else 32
    def check(n, host, guest):
        if n == 1:
            for page in (host,guest):
                assert page.evaluate("wire.board.includes(1) && !wire.receipts.length")
                if direct:
                    page.evaluate("wire.release()")
            if direct:
                connected(host)
                connected(guest)
        if n == moves:
            for page in (host,guest):
                wire=page.evaluate("({receipts:wire.receipts, recv:wire.received, sent:wire.sent, sync:wire.sync, board:wire.board})")
                assert wire["receipts"] == (list(range(2,moves+1)) if direct else []),wire
                if direct:
                    assert sorted(wire["recv"]+wire["sent"]) == list(range(1,moves)),wire
                    assert wire["sync"] == 0 and max(wire["board"]) == 1,wire
                else:
                    assert not wire["recv"] and not wire["sent"],wire
                    assert all(i in wire["board"] for i in range(moves+1)),wire
            print("Verified actual direct moves:" ,moves-1 if direct else 0, "of", moves,flush=True)
    def verify_start(host, guest):
        if not online.HOME.startswith("https://chameleonjp-lab.github.io/"):
            return
        for page in (host, guest):
            # Install the clock only after the full game/result checks. The room
            # protocol and actual clocks above remain unmodified.
            page.clock.install()
            page.clock.fast_forward(61_000)
            # Its pre-existing real timer isn't managed by the just-installed
            # clock. Simulate reconnect to explicitly wake the same outbox.
            page.evaluate("window.dispatchEvent(new Event('online'))")
        prefix = "liquid-reversi:pending-start:"
        # Wait for the intercepted v1 response to be acknowledged by the real
        # outbox, not only for the POST to reach the Playwright route handler.
        host.wait_for_function("prefix => !Object.keys(localStorage).some(k => k.startsWith(prefix))",
                               arg=prefix, timeout=8_000)
        assert guest.evaluate("prefix => !Object.keys(localStorage).some(k => k.startsWith(prefix))", prefix)
        assert len(a.play_starts) == 1 and not b.play_starts, (len(a.play_starts), len(b.play_starts))
        assert not a.other_lab_requests and not b.other_lab_requests, (a.other_lab_requests, b.other_lab_requests)
        assert a.play_starts[0]["p_game_slug"] == "liquid_reversi"

    online.play(a,b,listed=listed,host_black=True,after_move=check,fair=fair,before_close=verify_start)


def loss(a,b):
    host,guest=reconnect.begin(a,b)
    for p in (host,guest):
        connected(p)
    host.evaluate("wire.dropNext=true")
    host.mouse.click(*online.cell(host,5,4))
    for p in (host,guest):
        online.wait_board(p,2)
    assert guest.evaluate("wire.sync") == 1
    assert host.evaluate(online.STATE) == guest.evaluate(online.STATE)
    # The browser still reported the black-holed channel open. Recovery must
    # switch both seats automatically, without waiting for a second lost move.
    for p in (host,guest):
        p.wait_for_function("wire.channels.every(c=>c.readyState==='closed')", timeout=2500)
    guest.mouse.click(*online.cell(guest,4,5))
    for p in (host,guest):
        online.wait_board(p,3)
        assert p.evaluate("wire.board.includes(3)")
        expect(p.locator("#reconnectPanel")).to_be_hidden()
    assert host.evaluate(online.STATE) == guest.evaluate(online.STATE)
    guest.reload()
    for p in (host,guest):
        connected(p)
    host.evaluate("wire.channels.at(-1).close()")
    guest.wait_for_function("wire.channels.every(c=>c.readyState==='closed')")
    host.mouse.click(*online.cell(host,2,4))
    for p in (host,guest):
        online.wait_board(p,4)
        assert p.evaluate("wire.board.includes(4)")
        expect(p.locator("#reconnectPanel")).to_be_hidden()
    assert host.evaluate(online.STATE) == guest.evaluate(online.STATE)
    print("Lost move recovered once; both used server for move 3. Rejoined with a new direct channel; closed it and played move 4 over server.",flush=True)


def run(mode, scenario):
    assert mode in ('direct','relay')
    direct = mode == 'direct'
    with sync_playwright() as pw:
        c=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=['--no-sandbox','--enable-unsafe-swiftshader','--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns'])
        w=pw.webkit.launch()
        a=Browser(c,hold=scenario in ('game','fair'))
        b=Browser(w,relay=not direct and scenario not in ('game','fair'))
        def check_route(*pages):
            for page in pages:
                if direct:
                    connected(page)
                else:
                    assert page.evaluate('wire.channels.length') == 0

        if scenario in ('game','fair'):
            # On public sites join only the room created by this test.
            use_list = not direct and not os.getenv("GAME_URL")
            game(a,b,direct,listed=use_list,fair=scenario=='fair')
        elif scenario=='loss':
            loss(a,b)
        elif scenario=='reconnect':
            reconnect.exercise(a,b,ready=check_route)
        elif scenario=='clock':
            for n,t in [(6,20),(8,20),(10,20)]:
                turn_clock.exercise(a,b,n,t,landscape=n==6,ready=check_route)
        else:
            raise ValueError(scenario)


if __name__ == "__main__":
    mode, scenario = sys.argv[1:]
    try:
        run(mode, scenario)
    except PublishedDailyLimit as limit:
        message = (f"Production {mode}/{scenario} could not finish. Verified the daily limit and "
                   f"join notice. Online play is expected to resume at {limit}.")
        print("::warning::" + message, flush=True)
        if os.getenv("GITHUB_STEP_SUMMARY"):
            with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a") as summary:
                print("- " + message, file=summary)
