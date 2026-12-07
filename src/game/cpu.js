"use strict";

const CpuOpponent = (function () {
  // Reusable AI buffers (max depth 10)
  var aiBufPool = [];
  for (var d = 0; d < 12; d++) aiBufPool.push(new Float32Array(100));

  // =========================================================
  // AI Engine (Iterative Deepening Alpha-Beta + Endgame Exact)
  // =========================================================
  function evaluateBoardClassic(buf, N, aiPlayer) {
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

  function isCornerOrC(r, c, N) {
    const last = N - 1;
    return ((r === 0 || r === last) && (c <= 1 || c >= last - 1)) ||
           ((c === 0 || c === last) && (r <= 1 || r >= last - 1));
  }

  function evaluateBoardCornerMaster(buf, N, aiPlayer) {
    const last = N - 1;
    const middle = N / 2;
    let score = 0;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const idx = r * N + c;
        const ink = buf[idx];
        if (ink < 0) continue;
        const net = (ink * 2 - 1) * (aiPlayer === 1 ? 1 : -1);
        const edgeRow = r === 0 || r === last;
        const edgeCol = c === 0 || c === last;
        if (edgeRow && edgeCol) {
          score += 3.4 * net;
          if (net === 0) continue;
          const owner = Math.sign(net);
          // Compare exact rule units at the 60%, 62% and 68% thresholds.
          const black = BoardRules.floatToQ(ink);
          const purity = Math.max(black, BoardRules.Q_SCALE - black);
          score += owner * (4.8 + (purity / BoardRules.Q_SCALE - 0.5) * 4.5 + 1.4);
          const locked = buf[idx + (r === 0 ? N : -N)] >= 0 &&
                         buf[idx + (c === 0 ? 1 : -1)] >= 0;
          if (locked) score += owner * (2.6 + (purity >= 6800 ? 1.3 : 0));
          else if (owner > 0 && purity <= 6000) score -= 1.6;
          else if (owner < 0 && purity <= 6200) score += 1.8;
        } else if (edgeRow || edgeCol) {
          score += net * 1.1 + Math.sign(net) * 0.45;
        } else {
          const center = (r === middle || r === middle - 1) && (c === middle || c === middle - 1);
          score += net * (center ? 1.4 : 0.75);
        }
      }
    }
    // Both colors may play on every empty cell, so their mobility difference is zero.
    return score;
  }

  function selectCornerBeam(moves, width, N) {
    if (moves.length <= width) return moves;
    let free = width;
    for (const move of moves) {
      if (isCornerOrC(move.r, move.c, N)) free--;
    }
    // Keep score order. If more than nine critical replies exist, keep every one.
    return moves.filter(move => {
      if (isCornerOrC(move.r, move.c, N)) return true;
      if (free <= 0) return false;
      free--;
      return true;
    });
  }

  function terminalScore(blackSumQ, N, aiPlayer) {
    const margin = (2 * blackSumQ - N * N * BoardRules.Q_SCALE) * (aiPlayer === 1 ? 1 : -1);
    return Math.sign(margin) * 10000 + margin / (N * N);
  }

  function getCandidateMoves(buf, N, allEmpty) {
    var moves = [];
    for (var r = 0; r < N; r++) {
      for (var c = 0; c < N; c++) {
        if (buf[r * N + c] >= 0.0) continue;
        if (allEmpty) {
          moves.push({ r, c, score: 0 });
          continue;
        }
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
    if (allEmpty) return moves;
    // Prefer moves near existing liquid, while always keeping pure corner tactics available
    var adjOrCorner = moves.filter(function (m) {
      var isCorner = (m.r === 0 || m.r === N - 1) && (m.c === 0 || m.c === N - 1);
      return m.adj || isCorner;
    });
    return adjOrCorner.length > 0 ? adjOrCorner : moves;
  }

  function computeBestCpuMove(buf, N, aiPlayer, difficulty, ruleMode = "standard") {
    const demon = difficulty === 4;
    // Leave a frame within the 340 ms budget for the last update and worker scheduling.
    const demonBudgetMs = 340;
    const returnMarginMs = 16;
    var deadline = demon ? performance.now() + demonBudgetMs - returnMarginMs : Infinity;
    const evaluate = demon ? evaluateBoardCornerMaster : evaluateBoardClassic;
    var candidates = getCandidateMoves(buf, N, demon);
    if (candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0];

    var nextBuf = aiBufPool[0];
    var bestOrdered = candidates[0];
    for (var i = 0; i < candidates.length; i++) {
      if (demon && performance.now() >= deadline) return bestOrdered;
      var m = candidates[i];
      BoardRules.applyMoveToBuffer(buf, nextBuf, N, m.r, m.c, aiPlayer, ruleMode);
      m.score = evaluate(nextBuf, N, aiPlayer);
      if (demon && m.score > bestOrdered.score) bestOrdered = m;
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

    // Level 3 uses its original limits. Level 4 also protects corner and C moves.
    if (!demon) deadline = performance.now() + 320;
    var exact = remaining <= (demon ? 7 : 6);
    var maxDepth = exact ? remaining : (demon ? Math.min(10, remaining) : 4);
    if (demon && !exact) candidates = selectCornerBeam(candidates, 16, N);
    var rootBeam = demon || remaining <= 8 ? candidates.length : Math.min(14, candidates.length);
    var innerBeam = demon ? (exact ? Infinity : 9) : (remaining <= 8 ? 100 : 8);
    var bestOverall = candidates[0];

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
        var sc = alphaBeta(aiBufPool[1], N, depth - 1, alpha, beta, 1 - aiPlayer, aiPlayer, 2, innerBeam, deadline, ruleMode, demon);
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

  function alphaBeta(buf, N, depth, alpha, beta, turnPlayer, aiPlayer, poolIdx, innerBeam, deadline, ruleMode, demon = false) {
    if (performance.now() > deadline) return null;
    var stats = BoardRules.computeBoardStats(buf, N);
    const evaluate = demon ? evaluateBoardCornerMaster : evaluateBoardClassic;
    if (depth <= 0 || stats.remaining === 0) {
      if (demon && stats.remaining === 0) return terminalScore(stats.blackSumQ, N, aiPlayer);
      return evaluate(buf, N, aiPlayer);
    }

    var moves = getCandidateMoves(buf, N, demon);
    var maximizing = turnPlayer === aiPlayer;
    var childBuf = aiBufPool[Math.min(poolIdx, aiBufPool.length - 1)];

    // Quick move ordering
    if (moves.length > innerBeam) {
      for (var i = 0; i < moves.length; i++) {
        if (demon && performance.now() >= deadline) return null;
        BoardRules.applyMoveToBuffer(buf, childBuf, N, moves[i].r, moves[i].c, turnPlayer, ruleMode);
        moves[i].score = evaluate(childBuf, N, aiPlayer);
      }
      moves.sort(function (a, b) {
        return maximizing ? (b.score - a.score) : (a.score - b.score);
      });
      if (demon) moves = selectCornerBeam(moves, innerBeam, N);
    }

    var limit = demon ? moves.length : Math.min(moves.length, innerBeam);
    if (maximizing) {
      var value = -1e9;
      for (var k = 0; k < limit; k++) {
        BoardRules.applyMoveToBuffer(buf, childBuf, N, moves[k].r, moves[k].c, turnPlayer, ruleMode);
        var res = alphaBeta(childBuf, N, depth - 1, alpha, beta, 1 - turnPlayer, aiPlayer, poolIdx + 1, innerBeam, deadline, ruleMode, demon);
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
        var res2 = alphaBeta(childBuf, N, depth - 1, alpha, beta, 1 - turnPlayer, aiPlayer, poolIdx + 1, innerBeam, deadline, ruleMode, demon);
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
