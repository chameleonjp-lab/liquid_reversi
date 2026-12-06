import assert from "node:assert/strict";
import {test} from "node:test";
import rules from "../src/game/rules.js";
import {newLog, compact, moveLimit, appendMove, restoreBoard} from "../worker/move-log.mjs";

for (const n of [6, 8, 10]) {
  test(n + "x" + n + ": every accepted cell, migration and recovery match the ink rules", () => {
    let state = rules.createCanonicalState(n);
    const log = newLog(n);
    for (let i = 0; i < n * n; i++) {
      const r = Math.floor(i / n), c = i % n;
      const next = rules.applyCanonicalMove(state, r, c, state.turn);
      assert.equal(appendMove(log, r, c, state.turn), next.ok);
      if (!next.ok) continue;
      state = next.nextState;
      assert.deepEqual(restoreBoard(log), state);
      assert.deepEqual(compact(state), log);
      assert.equal(appendMove(log, r, c, state.turn), false);
      assert.equal(appendMove(log, 0, 0, 1 - state.turn), false);
    }
    assert.equal(log.moveIndex, n * n - 4);
  });
}

for (const size of [6, 8, 10]) {
  test(`${size}×${size} fair rooms restore after each move and finish one move earlier`, () => {
    const options = {ruleMode:"fair", seed:-2147483648};
    const log = newLog(size, options);
    let board = rules.createCanonicalState(size, options);
    assert.equal(log.turn, 0);
    assert.deepEqual(restoreBoard(log), board);
    assert.equal(appendMove(log, log.handicapCell.r, log.handicapCell.c, log.turn), false);
    for (let index = 0; index < size ** 2; index++) {
      if (board.cells[index] >= 0) continue;
      const r = Math.floor(index / size), c = index % size;
      assert.ok(appendMove(log, r, c, board.turn));
      const next = rules.applyCanonicalMove(board, r, c, board.turn).nextState;
      const savedLog = JSON.parse(JSON.stringify(log));
      assert.deepEqual(restoreBoard(savedLog, board), next);
      assert.deepEqual(restoreBoard(savedLog), next);
      board = next;
    }
    assert.equal(log.moveIndex, moveLimit(log));
    assert.equal(log.moveIndex, size ** 2 - 5);
    assert.deepEqual(compact(board), log);
    assert.deepEqual(rules.replayCanonicalMoves(size, board.history, options).state, board);
  });
}
