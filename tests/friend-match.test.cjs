const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const {readFileSync} = require("node:fs");
const rules = require("../src/game/rules.js");
const code = readFileSync(require.resolve("../src/ui/friend-match.js"), "utf8");

// Simulate time and delivery independently so a frame or receipt can be
// interrupted without making the test depend on a particular network or clock.
function pair(size = 6, rule = "standard", color = 1) {
  let time = 100, online = true, queue = [];
  const peers = [true, false].map(host => {
    const session = {}, timers = new Set();
    const peer = {session, timers, starts:0};
    const noop = () => {};
    function display(state) {
      peer.board = state;
      session.currentTurn = state.turn;
      session.gameState = state.cells.includes(-1) ? "PLAYING" : "RESULT_WAIT";
      session.canonicalMoveLog = state.history;
    }
    const ctx = {
      session, BoardRules:rules, performance:{now:() => time},
      setInterval(fn) { timers.add(fn); return fn; }, clearInterval:fn => timers.delete(fn),
      STATE:{PLAYING:"PLAYING", ANIMATING:"ANIMATING"},
      document:{getElementById:() => ({classList:{add:noop, remove:noop}})},
      OnlineClock:{show(phase, ms, key, wait) { peer.clock = {phase, ms, key, wait}; }},
      Match:{startGame:display, executeMove(r, c, p) { display(rules.applyCanonicalMove(peer.board, r, c, p).nextState); }},
      OthellolCore:{exportState:() => peer.board, syncFromNetworkState:display},
      GameUI:{updateHud:noop, updateCanvasInteractivity:noop},
      Results:{showResultModal() { session.gameState = "GAMEOVER"; }},
      LabPlayCount:{record() { peer.starts++; throw Error("offline accounting"); }},
      options:{host, invite:{id:"example",settings:{size,rule,color}}, available:() => online,
        onStart:noop, onFailure:() => assert.fail("handshake mismatch"),
        send(m) { if (online) queue.push([host ? 1 : 0, structuredClone(m)]); return online; }}
    };
    peer.match = vm.runInNewContext(code + "\ncreateFriendMatch(options)",ctx);
    return peer;
  });
  function flush() {
    let messages = 0;
    while (queue.length) {
      assert.ok(messages++ < 50, "protocol must become idle after delivery");
      const [dest, m] = queue.shift();
      peers[dest].match.receive(m);
    }
  }
  for (const peer of peers) peer.match.opened();
  flush();
  return {peers, flush,
    line(up) { online = up; if (!up) peers.forEach(p => p.match.pause()); },
    advance(ms) {
      for (let dt = 0; dt < ms; dt += 100) {
        time += Math.min(100, ms - dt);
        for (const p of peers) for (const fn of p.timers) fn();
        flush();
      }
    }};
}

for (const size of [6,8,10]) for (const rule of ["standard","fair"]) {
  test(`friend ${size} ${rule}: same board after every receipt and all outcomes`, () => {
    const {peers, flush} = pair(size,rule,0);
    const [host,guest] = peers;
    for (;;) {
      assert.deepEqual(host.board,guest.board);
      const i = host.board.cells.indexOf(-1);
      if (i === -1) break;
      const active = peers.find(p => p.match.canMove());
      assert.ok(active);
      active.match.move(Math.floor(i / size),i % size);
      active.match.move(Math.floor(i / size),i % size);
      assert.equal(active.match.canMove(),false);
      flush();
    }
    for (const p of peers) {
      assert.equal(p.match.finishReason,"board");
      assert.equal(p.session.gameState,"GAMEOVER");
      assert.equal(p.clock.ms,null);
    }
    assert.equal(host.starts,1);
    assert.equal(guest.starts,0);
    for (const who of [0,1]) {
      const game = pair(size,rule,0);
      game.peers[who].match.resign();
      game.flush();
      assert.ok(game.peers.every(p => p.match.finishReason === "resign" && p.session.surrenderWinner === 1 - who));
    }
    const clock = pair(size,rule,0);
    const winner = 1 - clock.peers[0].board.turn;
    clock.advance(20_000);
    assert.ok(clock.peers.every(p => p.match.finishReason === "clock" && p.session.surrenderWinner === winner));
  });
}

test("disconnected turn freezes, resumes only after matching board, then expires without a winner", () => {
  const game = pair(), [host,guest] = game.peers;
  game.advance(9_000);
  game.line(false);
  for (const p of game.peers) {
    assert.equal(p.clock.phase,"reconnecting");
    assert.equal(p.clock.wait,20_000);
    assert.ok(Math.abs(p.clock.ms - 11_000) < 1000);
    assert.equal(p.match.canMove(),false);
  }
  game.advance(16_000);
  assert.ok(game.peers.every(p => p.match.finishReason === null));
  game.line(true);
  game.advance(1000);
  assert.ok(host.match.canMove());
  assert.ok(host.clock.ms <= 11_000);
  assert.deepEqual(host.board,guest.board);
  host.match.move(0,0);
  game.flush();
  assert.equal(guest.board.moveIndex,1);
  game.line(false);
  game.advance(20_100);
  assert.ok(game.peers.every(p => p.match.finishReason === "abandoned" && p.session.surrenderWinner === null));
  assert.equal(host.starts,1);
  assert.equal(guest.starts,0);
});

test("wrong turn, occupied cell and stale receipt never commit a move", () => {
  const game = pair(), [host,guest] = game.peers;
  guest.match.move(0,0);
  host.match.move(2,2);
  host.match.receive({type:"request", r:0,c:0, index:0,base:host.board.hash});
  host.match.receive({type:"receipt",hash:"old"});
  game.flush();
  assert.equal(host.board.moveIndex,0);
  assert.equal(guest.board.moveIndex,0);
});
