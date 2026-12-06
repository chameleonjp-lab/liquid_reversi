import assert from "node:assert/strict";
import { test } from "node:test";
import { advance, resumeSeat, startTurn } from "../worker/match-time.mjs";

function game(size = 6) {
  const room = {phase:"playing", hostColor:1, board:{turn:0, boardSize:size}, expires:8000000};
  startTurn(room, 0);
  return room;
}
const both = {host:Infinity, guest:Infinity};

test("a delayed alarm freezes the time that remained when contact was lost", () => {
  const room = game();
  advance(room, {...both, host:18000}, 20500);
  assert.equal(room.phase, "playing");
  assert.equal(room.turnLeft, 2000);
  assert.equal(room.missing.host, 80500);
  assert.equal(resumeSeat(room, "host", 80499), true);
  assert.equal(room.turnDue, 82499);
  assert.equal(advance(room, both, 82498), false);
  advance(room, both, 82499);
  assert.equal(room.reason, "clock");
  assert.equal(room.winner, 1);
});

test("an expired turn takes precedence over a later or simultaneous loss", () => {
  for (const at of [20000, 20001]) {
    const room = game();
    advance(room, {...both, host:at}, 20100);
    assert.equal(room.reason, "clock");
    assert.equal(room.winner, 1);
  }
});

test("neither reconnecting the present seat nor a late reconnect extends the grace period", () => {
  const room = game();
  advance(room, {...both, host:5000}, 5000);
  assert.equal(resumeSeat(room, "guest", 45000), false);
  assert.equal(room.missing.host, 65000);
  assert.equal(resumeSeat(room, "host", 65000), true);
  assert.equal(room.reason, "disconnect");
  assert.equal(room.winner, 0);
});

test("both seats keep their own deadline and only an on-time returning player can win", () => {
  for (const returnsInTime of [false,true]) {
    const room = game();
    advance(room, {...both, host:5000}, 5000);
    advance(room, {host:5000,guest:10000}, 10000);
    advance(room, {host:5000,guest:10000}, 65000);
    assert.equal(room.phase,"playing");
    resumeSeat(room,"host",66000);
    assert.equal(room.phase,"playing");
    resumeSeat(room,"guest",returnsInTime ? 69999 : 70000);
    assert.equal(room.reason,returnsInTime ? "disconnect" : "abandoned");
    assert.equal(room.winner,returnsInTime ? 0 : null);
  }
});

test("each accepted move starts exactly one full turn for every supported size", () => {
  for (const size of [6,8,10]) {
    const limit = 20000;
    const room = game(size);
    assert.equal(room.turnDue, limit);
    startTurn(room, 7500);
    assert.equal(room.turnDue, 7500 + limit);
    assert.equal(room.turnLeft,null);
  }
});
