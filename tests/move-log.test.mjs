import assert from "node:assert/strict";
import {test} from "node:test";
import rules from "../src/game/rules.js";
import {newLog, compact, appendMove, restoreBoard} from "../worker/move-log.mjs";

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
