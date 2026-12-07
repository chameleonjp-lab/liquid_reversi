// A room only needs the ordered cells to restore the deterministic ink simulation.
import rules from "../src/game/rules.js";

export function newRoomLog(boardSize, ruleMode) {
  if (ruleMode !== "fair") return newLog(boardSize);
  return newLog(boardSize, {
    ruleMode, seed: crypto.getRandomValues(new Int32Array(1))[0],
    handicapCell: rules.fixedFairHandicapCell(boardSize)
  });
}

export function newLog(boardSize, options) {
  const log = {boardSize, turn:1, moveIndex:0, trail:[], tag:0};
  if (options?.ruleMode === "fair") {
    const {ruleMode, seed, handicapCell, turn} = rules.createCanonicalState(boardSize, options);
    Object.assign(log, {ruleMode, seed, handicapCell, turn});
  }
  return log;
}

export function moveLimit(log) {
  return log.boardSize ** 2 - (log.ruleMode === "fair" ? 5 : 4);
}

export function compact(board) {
  if (board.trail) return board;
  const log = newLog(board.boardSize, board);
  for (const {r, c} of board.history) appendMove(log, r, c, log.turn);
  return log;
}

export function appendMove(log, r, c, color) {
  const n = log.boardSize;
  if (color !== log.turn || !Number.isInteger(r) || !Number.isInteger(c) ||
      r < 0 || c < 0 || r >= n || c >= n) return false;
  const middle = n / 2;
  const cell = r * n + c;
  if (((r === middle || r === middle - 1) && (c === middle || c === middle - 1)) ||
      (log.handicapCell?.r === r && log.handicapCell.c === c) || log.trail.includes(cell)) return false;
  log.trail.push(cell);
  log.tag = rules.nextMoveTag(log.tag, cell);
  log.moveIndex++;
  log.turn = 1 - color;
  return true;
}

export function restoreBoard(log, previous) {
  const n = log.boardSize;
  let state = previous ?? rules.createCanonicalState(n, log);
  for (let i = state.moveIndex; i < log.moveIndex; i++) {
    const cell = log.trail[i];
    state = rules.applyCanonicalMove(state, Math.floor(cell / n), cell % n, state.turn).nextState;
  }
  return state;
}
