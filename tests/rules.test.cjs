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

const rules = require("../src/game/rules.js");

for (const [size, candidates] of [[6, 16], [8, 44], [10, 80]]) {
  test(`${size}×${size} fair opening is seeded and uses only the allowed cells`, () => {
    const middle = size / 2;
    const reached = new Set();
    for (let seed = 0; seed < candidates; seed++) {
      const state = rules.createCanonicalState(size, {ruleMode:"fair", seed});
      const {r, c} = state.handicapCell;
      assert.equal(state.turn, 0);
      assert.equal(state.cells[r * size + c], 10000);
      assert.equal(state.cells.filter(x => x < 0).length, size ** 2 - 5);
      assert.ok(!([0, size - 1].includes(r) && [0, size - 1].includes(c)));
      assert.ok(r < middle - 2 || r > middle + 1 || c < middle - 2 || c > middle + 1);
      assert.ok(rules.validateSnapshot(state));
      assert.equal(rules.validateSnapshot({...state, seed:seed + 65536}), false);
      assert.equal(rules.validateSnapshot({...state, ruleMode:"standard", seed:0, handicapCell:null}), false);
      assert.equal(rules.applyCanonicalMove(state, r, c, 0).reason, "cell_occupied");
      reached.add(r * size + c);
    }
    assert.equal(reached.size, candidates);
  });
}

test("the last fair drop mixes only adjacent ink and stays exactly color-symmetric", () => {
  const size = 6, r = 2, c = 2, idx = r * size + c;
  const cells = new Array(36).fill(10000);
  cells[idx] = -1;
  cells[idx + 2] = 0; // Anchor at the end of a potential white surge.
  cells[idx - 1] = 9998; // Includes a half-integer when mixed by 25%.
  const play = (grid, turn, ruleMode) => rules.applyCanonicalMove({
    boardSize:size, cells:grid, turn, ruleMode, seed:0, handicapCell:{r:0,c:1}
  }, r, c, turn);
  const white = play(cells, 0, "fair");
  const standard = play(cells, 0, "standard");
  assert.equal(white.surgeCount, 0);
  assert.equal(white.nextState.cells[idx], 2500);
  assert.equal(white.nextState.cells[idx - 1], 7498);
  assert.equal(white.nextState.cells[idx + 1], 7500);
  assert.equal(white.nextState.cells[idx + 2], 0);
  assert.equal(white.nextState.cells[idx + size + 1], 10000);
  assert.ok(standard.surgeCount > 0);
  const reversed = cells.map(v => v < 0 ? v : 10000 - v);
  const black = play(reversed, 1, "fair");
  assert.deepEqual(black.nextState.cells, white.nextState.cells.map(v => 10000 - v));
  const floatResult = new Float32Array(36);
  assert.equal(rules.applyMoveToBuffer(Float32Array.from(cells, rules.qToFloat),
    floatResult, size, r, c, 0, "fair"), 0);
  assert.deepEqual(Array.from(floatResult, rules.floatToQ), white.nextState.cells);

  cells[35] = -1;
  const penultimateFair = play(cells, 0, "fair");
  const penultimateStandard = play(cells, 0, "standard");
  assert.ok(penultimateFair.surgeCount > 0);
  assert.equal(penultimateFair.surgeCount, penultimateStandard.surgeCount);
  assert.deepEqual(penultimateFair.nextState.cells, penultimateStandard.nextState.cells);
});

test("all fifteen languages supply the new labels without Japanese kana in other packs", () => {
  const ctx = vm.createContext({});
  const directory = path.join(__dirname, "../src/i18n");
  vm.runInContext(readFileSync(path.join(directory, "language.js"), "utf8"), ctx);
  for (const lang of ["ja","en","es","pt","zh-CN","fr","de","ko","ru","it","zh-TW","id","tr","vi","th"]) {
    vm.runInContext(readFileSync(path.join(directory, "locales", `${lang}.js`), "utf8"), ctx);
    const pack = vm.runInContext('Language.packs[' + JSON.stringify(lang) + ']', ctx);
    for (const key of ["ruleSelection","standardRule","fairRule","onlineFairRule","fairBlackOrder","fairWhiteOrder","fairFinalMove","fairRuleHelp"]) {
      assert.ok(pack[key], lang + " " + key);
      if (lang !== "ja") assert.doesNotMatch(pack[key], /[\u3040-\u30ff]/);
    }
  }
});

test("room snapshots bind the animation history to the ink on the board", () => {
  for (const ruleMode of ["standard", "fair"]) {
    let board = rules.createCanonicalState(6, {ruleMode, seed:14});
    for (const c of [0, 2, 3]) board = rules.applyCanonicalMove(board, 0, c, board.turn).nextState;
    assert.ok(rules.validateRoomBoard(board));
    for (const history of [undefined, [], [null, ...board.history.slice(1)],
      [board.history[0], board.history[0], board.history[2]],
      [{...board.history[0], p:null}, ...board.history.slice(1)],
      [{...board.history[0], c:4}, ...board.history.slice(1)]]) {
      assert.equal(rules.validateRoomBoard({...board, history}), false);
    }
    if (ruleMode === "standard") {
      const {ruleMode: ignored, handicapCell, seed, ...legacy} = board;
      assert.ok(rules.validateRoomBoard(legacy));
    }
  }
});
