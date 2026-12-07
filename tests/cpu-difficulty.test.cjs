const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const rules = require("../src/game/rules.js");
const cpuSource = readFileSync(path.join(__dirname, "../src/game/cpu.js"), "utf8");

function loadEngine(ruleMode, clock = performance) {
  const checkedRules = {...rules, applyMoveToBuffer(src, dst, size, r, c, player, mode) {
    assert.equal(mode, ruleMode);
    return rules.applyMoveToBuffer(src, dst, size, r, c, player, mode);
  }};
  return new Function("BoardRules", "performance", cpuSource + "\nreturn CpuOpponent;")(checkedRules, clock);
}

function position(size, ruleMode, remaining, seed = 314) {
  let state = rules.createCanonicalState(size, {ruleMode, seed: 17});
  while (state.cells.filter(ink => ink < 0).length > remaining) {
    const empty = state.cells.map((v, i) => v < 0 ? i : -1).filter(i => i >= 0);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const index = empty[seed % empty.length];
    state = rules.applyCanonicalMove(state, Math.floor(index / size), index % size, state.turn).nextState;
  }
  return {board: Float32Array.from(state.cells, rules.qToFloat), turn: state.turn};
}

// Independent full-width minimax. At a leaf the official ink total decides the result.
function optimalMoves(board, size, player, ruleMode) {
  const next = new Float32Array(board.length);
  let best = -Infinity;
  const cells = [];
  for (let i = 0; i < board.length; i++) {
    if (board[i] >= 0) continue;
    rules.applyMoveToBuffer(board, next, size, Math.floor(i / size), i % size, player, ruleMode);
    const score = -optimalMoves(next, size, 1 - player, ruleMode).score;
    if (score > best) cells.length = 0;
    if (score >= best) {
      best = score;
      cells.push(i);
    }
  }
  if (!cells.length) {
    const sum = rules.computeBoardStats(board, size).blackSumQ;
    best = (2 * sum - board.length * rules.Q_SCALE) * (player === 1 ? 1 : -1);
  }
  return {score: best, cells};
}

for (const ruleMode of ["standard", "fair"]) {
  test(ruleMode + " search obeys the rule, returns legal moves at timeout, and preserves the board", () => {
    for (const size of [6, 8, 10]) {
      const {board, turn} = position(size, ruleMode, size * size);
      const before = board.slice();
      for (const difficulty of [1, 2, 3, 4]) {
        let now = 0;
        const engine = loadEngine(ruleMode, {now: () => now++});
        const move = engine.computeBestCpuMove(board, size, turn, difficulty, ruleMode);
        assert.equal(board[move.r * size + move.c], -1);
        assert.deepEqual(board, before);
        if (difficulty >= 3) assert.ok(now <= (difficulty === 3 ? 323 : 340));
      }
    }
  });

  test(ruleMode + " Demon retakes a weak corner from the adjoining edge", () => {
    const seed = ruleMode === "standard" ? 52 : 6;
    const {board, turn} = position(6, ruleMode, 9, seed);
    assert.equal(turn, 0);
    assert.ok(board[0] > 0.5 && board[0] <= 0.62);
    const engine = loadEngine(ruleMode, {now: () => 0});
    const move = engine.computeBestCpuMove(board, 6, turn, 4, ruleMode);
    assert.equal(move.r * 6 + move.c, 1);
    const after = new Float32Array(36);
    rules.applyMoveToBuffer(board, after, 6, move.r, move.c, turn, ruleMode);
    assert.ok(after[0] < 0.5);
  });

  test(ruleMode + " six- and seven-move endings match exhaustive play on every board size", () => {
    const engine = loadEngine(ruleMode);
    for (const size of [6, 8, 10]) {
      for (const [difficulty, remaining] of [[2, 6], [3, 6], [4, 7]]) {
        const {board, turn} = position(size, ruleMode, remaining);
        const optimal = optimalMoves(board, size, turn, ruleMode);
        const move = engine.computeBestCpuMove(board, size, turn, difficulty, ruleMode);
        assert.ok(optimal.cells.includes(move.r * size + move.c), [ruleMode, size, difficulty, move.r, move.c].join("/"));
      }
    }
  });
}
