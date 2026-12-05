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
      turn: session.currentTurn,
      moveIndex: session.canonicalMoveLog.length,
      cells: Array.prototype.slice.call(qCells),
      history: session.canonicalMoveLog.slice(),
      hash: BoardRules.computeStateHash(qCells, N, session.currentTurn, session.canonicalMoveLog.length)
    };
  }

  function syncFromNetworkState(snapshot) {
    if (!snapshot || !snapshot.cells) return false;
    var N = snapshot.boardSize;
    if (N !== 6 && N !== 8 && N !== 10) return false;
    if (snapshot.cells.length !== N * N) return false;

    var qArr = new Int32Array(snapshot.cells);
    var expectedHash = BoardRules.computeStateHash(qArr, N, snapshot.turn, snapshot.moveIndex || 0);
    if (snapshot.hash && snapshot.hash !== expectedHash) return false;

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
    session.currentTurn = snapshot.turn === 1 ? 1 : 0;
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
