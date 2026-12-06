"use strict";

const CpuOpponent = (function () {
  // Reusable AI buffers (max depth 10)
  var aiBufPool = [];
  for (var d = 0; d < 12; d++) aiBufPool.push(new Float32Array(100));

  // =========================================================
  // AI Engine (Iterative Deepening Alpha-Beta + Endgame Exact)
  // =========================================================
  function evaluateBoard(buf, N, aiPlayer) {
    var total = N * N;
    var filled = 0;
    var blackSum = 0.0;
    var ownMajority = 0;
    var oppMajority = 0;
    var anchorScore = 0.0;
    var sign = aiPlayer === 1 ? 1.0 : -1.0;

    for (var r = 0; r < N; r++) {
      for (var c = 0; c < N; c++) {
        var v = buf[r * N + c];
        if (v < 0.0) continue;
        filled++;
        blackSum += v;
        var centered = (v - 0.5) * 2.0 * sign; // +1 own pure, -1 opp pure
        if (centered > BoardRules.EPS) ownMajority++;
        else if (centered < -BoardRules.EPS) oppMajority++;

        var isCorner = (r === 0 || r === N - 1) && (c === 0 || c === N - 1);
        var isEdge = (r === 0 || r === N - 1 || c === 0 || c === N - 1);
        if (isCorner) anchorScore += centered * 0.55;
        else if (isEdge) anchorScore += centered * 0.16;
      }
    }

    var remaining = total - filled;
    var avgDiff = (blackSum / Math.max(1, filled) - 0.5) * 2.0 * sign;

    if (remaining === 0) {
      if (Math.abs(avgDiff) < BoardRules.DRAW_EPS) return 0.0;
      return (avgDiff > 0 ? 10000.0 : -10000.0) + avgDiff * 1000.0;
    }

    var progress = filled / total;
    var ratioWeight = 18.0 + progress * progress * 42.0;
    var majWeight = 1.6 * (1.0 - progress * 0.45);
    return avgDiff * ratioWeight + (ownMajority - oppMajority) * majWeight + anchorScore * (1.0 - progress * 0.35);
  }

  function getCandidateMoves(buf, N, player) {
    var moves = [];
    for (var r = 0; r < N; r++) {
      for (var c = 0; c < N; c++) {
        if (buf[r * N + c] >= 0.0) continue;
        var hasAdj = false;
        for (var d = 0; d < 8; d++) {
          var nr = r + BoardRules.DIRS_8[d][0];
          var nc = c + BoardRules.DIRS_8[d][1];
          if (nr >= 0 && nr < N && nc >= 0 && nc < N && buf[nr * N + nc] >= 0.0) {
            hasAdj = true;
            break;
          }
        }
        moves.push({ r: r, c: c, adj: hasAdj, score: 0 });
      }
    }
    // Prefer moves near existing liquid, while always keeping pure corner tactics available
    var adjOrCorner = moves.filter(function (m) {
      var isCorner = (m.r === 0 || m.r === N - 1) && (m.c === 0 || m.c === N - 1);
      return m.adj || isCorner;
    });
    return adjOrCorner.length > 0 ? adjOrCorner : moves;
  }

  function computeBestCpuMove(buf, N, aiPlayer, difficulty, ruleMode) {
    var candidates = getCandidateMoves(buf, N, aiPlayer);
    if (candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0];

    var nextBuf = aiBufPool[0];
    for (var i = 0; i < candidates.length; i++) {
      var m = candidates[i];
      BoardRules.applyMoveToBuffer(buf, nextBuf, N, m.r, m.c, aiPlayer, ruleMode);
      m.score = evaluateBoard(nextBuf, N, aiPlayer);
    }
    candidates.sort(function (a, b) { return b.score - a.score; });

    // Level 1: Normal
    if (difficulty === 1) {
      var topK = Math.min(4, candidates.length);
      var pick = Math.floor(Math.random() * topK);
      return candidates[pick];
    }

    var stats = BoardRules.computeBoardStats(buf, N);
    var remaining = stats.remaining;

    // Level 2: Strong
    if (difficulty === 2) {
      var beam2 = remaining <= 7 ? candidates.length : Math.min(12, candidates.length);
      var depth2 = remaining <= 6 ? remaining : 2;
      var bestMove2 = candidates[0];
      var bestVal2 = -1e9;
      for (var j = 0; j < beam2; j++) {
        var mv = candidates[j];
        BoardRules.applyMoveToBuffer(buf, aiBufPool[1], N, mv.r, mv.c, aiPlayer, ruleMode);
        var val = alphaBeta(aiBufPool[1], N, depth2 - 1, -1e9, 1e9, 1 - aiPlayer, aiPlayer, 2, 10, Infinity, ruleMode);
        if (val > bestVal2) {
          bestVal2 = val;
          bestMove2 = mv;
        }
      }
      return bestMove2;
    }

    // Level 3: Strongest (Iterative Deepening with 320ms deadline + exact endgame)
    var deadline = performance.now() + 320;
    var bestOverall = candidates[0];
    var maxDepth = remaining <= 6 ? remaining : 4;
    var rootBeam = remaining <= 8 ? candidates.length : Math.min(14, candidates.length);

    for (var depth = 2; depth <= maxDepth; depth++) {
      var timedOut = false;
      var curBest = candidates[0];
      var curBestVal = -1e9;
      var alpha = -1e9;
      var beta = 1e9;

      for (var idx = 0; idx < rootBeam; idx++) {
        if (performance.now() > deadline) {
          timedOut = true;
          break;
        }
        var cm = candidates[idx];
        BoardRules.applyMoveToBuffer(buf, aiBufPool[1], N, cm.r, cm.c, aiPlayer, ruleMode);
        var sc = alphaBeta(aiBufPool[1], N, depth - 1, alpha, beta, 1 - aiPlayer, aiPlayer, 2, remaining <= 8 ? 100 : 8, deadline, ruleMode);
        if (sc === null) {
          timedOut = true;
          break;
        }
        if (sc > curBestVal) {
          curBestVal = sc;
          curBest = cm;
        }
        if (curBestVal > alpha) alpha = curBestVal;
      }

      if (!timedOut) {
        bestOverall = curBest;
        // Move best to front for next iteration
        var bi = candidates.indexOf(bestOverall);
        if (bi > 0) {
          candidates.splice(bi, 1);
          candidates.unshift(bestOverall);
        }
      } else {
        break;
      }
    }
    return bestOverall;
  }

  function alphaBeta(buf, N, depth, alpha, beta, turnPlayer, aiPlayer, poolIdx, innerBeam, deadline, ruleMode) {
    if (performance.now() > deadline) return null;
    var stats = BoardRules.computeBoardStats(buf, N);
    if (depth <= 0 || stats.remaining === 0) {
      return evaluateBoard(buf, N, aiPlayer);
    }

    var moves = getCandidateMoves(buf, N, turnPlayer);
    var maximizing = turnPlayer === aiPlayer;
    var childBuf = aiBufPool[Math.min(poolIdx, aiBufPool.length - 1)];

    // Quick move ordering
    if (moves.length > innerBeam) {
      for (var i = 0; i < moves.length; i++) {
        BoardRules.applyMoveToBuffer(buf, childBuf, N, moves[i].r, moves[i].c, turnPlayer, ruleMode);
        moves[i].score = evaluateBoard(childBuf, N, aiPlayer);
      }
      moves.sort(function (a, b) {
        return maximizing ? (b.score - a.score) : (a.score - b.score);
      });
    }

    var limit = Math.min(moves.length, innerBeam);
    if (maximizing) {
      var value = -1e9;
      for (var k = 0; k < limit; k++) {
        BoardRules.applyMoveToBuffer(buf, childBuf, N, moves[k].r, moves[k].c, turnPlayer, ruleMode);
        var res = alphaBeta(childBuf, N, depth - 1, alpha, beta, 1 - turnPlayer, aiPlayer, poolIdx + 1, innerBeam, deadline, ruleMode);
        if (res === null) return null;
        if (res > value) value = res;
        if (value > alpha) alpha = value;
        if (alpha >= beta) break;
      }
      return value;
    } else {
      var valueMin = 1e9;
      for (var k2 = 0; k2 < limit; k2++) {
        BoardRules.applyMoveToBuffer(buf, childBuf, N, moves[k2].r, moves[k2].c, turnPlayer, ruleMode);
        var res2 = alphaBeta(childBuf, N, depth - 1, alpha, beta, 1 - turnPlayer, aiPlayer, poolIdx + 1, innerBeam, deadline, ruleMode);
        if (res2 === null) return null;
        if (res2 < valueMin) valueMin = res2;
        if (valueMin < beta) beta = valueMin;
        if (alpha >= beta) break;
      }
      return valueMin;
    }
  }

  return {
    computeBestCpuMove
  };
})();
