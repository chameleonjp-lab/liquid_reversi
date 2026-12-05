// A room only needs the ordered cells to restore the deterministic ink simulation.
import rules from "../src/game/rules.js";

export function newLog(boardSize) {
  return {boardSize, turn:1, moveIndex:0, trail:[], tag:0};
}

export function compact(board) {
  if (board.trail) return board;
  const log = newLog(board.boardSize);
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
      log.trail.includes(cell)) return false;
  log.trail.push(cell);
  log.tag = rules.nextMoveTag(log.tag, cell);
  log.moveIndex++;
  log.turn = 1 - color;
  return true;
}

export function restoreBoard(log, previous) {
  const n = log.boardSize;
  let state = previous ?? rules.createCanonicalState(n);
  for (let i = state.moveIndex; i < log.moveIndex; i++) {
    const cell = log.trail[i];
    state = rules.applyCanonicalMove(state, Math.floor(cell / n), cell % n, state.turn).nextState;
  }
  return state;
}
