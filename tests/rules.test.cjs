const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const context = vm.createContext({ window: {} });
for (const file of ["rules.js", "snapshots.js"]) {
  const source = readFileSync(path.join(__dirname, "../src/game", file), "utf8");
  vm.runInContext(source, context, { filename: file });
}
const core = context.window.OthellolCore;

// The original game produced these values when filling every empty cell in row order.
for (const [size, openingHash, endHash, blackInk] of [
  [6, "69bb0694", "f16f92e6", 165460],
  [8, "21ef838a", "acd9f98d", 306367],
  [10, "7aeaffd8", "01334039", 490283],
]) {
  test(`${size}×${size} の初期配置、終局、棋譜の再現`, () => {
    let state = core.createInitialState(size);
    assert.equal(state.hash, openingHash);

    for (let i = 0; i < state.cells.length; i++) {
      if (state.cells[i] >= 0) continue;
      const move = core.applyMove(state, Math.floor(i / size), i % size, state.turn);
      assert.equal(move.ok, true);
      state = move.nextState;
    }

    assert.equal(state.hash, endHash);
    assert.equal(state.moveIndex, size * size - 4);
    assert.equal(state.cells.reduce((sum, cell) => sum + cell, 0), blackInk);
    assert.deepEqual(core.replayMoves(size, state.history).state, state);
  });
}
