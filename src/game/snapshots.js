"use strict";

(function () {
  function exportCurrentState() {
    var N = session.boardSize;
    var total = N * N;
    var qCells = new Int32Array(total);
    for (var i = 0; i < total; i++) qCells[i] = BoardRules.floatToQ(session.board[i]);
    return {
      version: BoardRules.CORE_PROTOCOL_VERSION,
      boardSize: N,
      ruleMode: session.ruleMode,
      seed: session.fairMatchSeed,
      handicapCell: session.fairHandicapCell,
      turn: session.currentTurn,
      moveIndex: session.canonicalMoveLog.length,
      cells: Array.prototype.slice.call(qCells),
      history: session.canonicalMoveLog.slice(),
      hash: BoardRules.computeStateHash(qCells, N, session.currentTurn, session.canonicalMoveLog.length,
        session.ruleMode, session.fairMatchSeed, session.fairHandicapCell)
    };
  }

  function syncFromNetworkState(snapshot) {
    if (!BoardRules.validateSnapshot(snapshot)) return false;
    var N = snapshot.boardSize;
    var qArr = snapshot.cells;

    if (session.boardSize !== N) {
      session.boardSize = N;
      BoardView.rebuildBoardMeshes(N);
    }
    session.board.fill(-1);
    for (var i = 0; i < N * N; i++) session.board[i] = BoardRules.qToFloat(qArr[i]);
    session.displayBoard.set(session.board);
    session.prevBoard.set(session.board);
    session.cellAge.fill(10.0);
    session.cellEnergy.fill(0.0);
    session.cellBounce.fill(0.0);
    session.cellMixProgress.fill(1.0);
    session.ruleMode = snapshot.ruleMode ?? "standard";
    session.fairMatchSeed = snapshot.seed ?? 0;
    session.fairHandicapCell = snapshot.handicapCell ? {...snapshot.handicapCell} : null;
    session.currentTurn = snapshot.turn;
    session.canonicalMoveLog = Array.isArray(snapshot.history) ? snapshot.history.slice() : [];

    var stats = BoardRules.computeBoardStats(session.board, N);
    session.gameState = stats.remaining === 0 ? STATE.RESULT_WAIT : STATE.PLAYING;
    BoardView.syncDataTexture();
    BoardView.updateCameraTarget(false);
    GameUI.updateHud();
    GameUI.updateCanvasInteractivity();
    BoardView.updateCellLabels();
    return true;
  }

  window.OthellolCore = {
    PROTOCOL_VERSION: BoardRules.CORE_PROTOCOL_VERSION,
    SCALE: BoardRules.Q_SCALE,
    createInitialState: BoardRules.createCanonicalState,
    applyMove: BoardRules.applyCanonicalMove,
    replayMoves: BoardRules.replayCanonicalMoves,
    computeStateHash: BoardRules.computeStateHash,
    exportState: exportCurrentState,
    syncFromNetworkState: syncFromNetworkState,
    serialize: function (st) { return JSON.stringify(st); },
    deserialize: function (str) { return JSON.parse(str); }
  };
})();
