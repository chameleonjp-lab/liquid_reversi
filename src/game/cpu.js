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

  const strong = { evaluate: evaluateBoardClassic, budget: 320, exact: 6, rootBeam: 14, innerBeam: 8, depth: 4 };
  const master = { evaluate: evaluateBoardCornerMaster, budget: 340, exact: 7, rootBeam: 16, innerBeam: 9, depth: 10 };

  function selectBeam(moves, width, N, protectCorners) {
    if (moves.length <= width) return moves;
    if (!protectCorners) return moves.slice(0, width);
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

  function terminalScore(buf, N, aiPlayer) {
    const {blackSumQ} = BoardRules.computeBoardStats(buf, N);
    const margin = (2 * blackSumQ - N * N * BoardRules.Q_SCALE) * (aiPlayer === 1 ? 1 : -1);
    return Math.sign(margin) * 10000 + margin / (N * N);
  }

  function orderMoves(moves, buf, child, N, turn, aiPlayer, evaluate, ruleMode, deadline) {
    for (const move of moves) {
      if (performance.now() >= deadline) return false;
      BoardRules.applyMoveToBuffer(buf, child, N, move.r, move.c, turn, ruleMode);
      move.score = evaluate(child, N, aiPlayer);
    }
    const direction = turn === aiPlayer ? -1 : 1;
    moves.sort((a, b) => direction * (a.score - b.score));
    return true;
  }

  function computeBestCpuMove(buf, N, aiPlayer, difficulty, ruleMode = "standard") {
    const config = difficulty === 3 ? master : strong;
    // Leave a small margin for the current board update and the return to the caller.
    const deadline = difficulty === 1 ? Infinity : performance.now() + config.budget - 2;
    const remaining = BoardRules.computeBoardStats(buf, N).remaining;
    const exact = difficulty !== 1 && remaining <= config.exact;
    let candidates = getCandidateMoves(buf, N, exact || difficulty === 3);
    if (candidates.length < 2) return candidates[0] || null;
    if (!orderMoves(candidates, buf, aiBufPool[0], N, aiPlayer, aiPlayer, config.evaluate, ruleMode, deadline)) {
      return candidates[0];
    }
    if (difficulty === 1) {
      return candidates[Math.floor(Math.random() * Math.min(4, candidates.length))];
    }

    // The former Master opens its full beam with eight or fewer cells left.
    const fullBeam = exact || (difficulty === 2 && remaining <= 8);
    if (!fullBeam) candidates = selectBeam(candidates, config.rootBeam, N, difficulty === 3);
    let best = candidates[0];
    const maxDepth = exact ? remaining : Math.min(config.depth, remaining);
    for (let depth = 2; depth <= maxDepth; depth++) {
      let bestScore = -Infinity;
      let depthBest = best;
      for (const move of candidates) {
        if (performance.now() >= deadline) return best;
        BoardRules.applyMoveToBuffer(buf, aiBufPool[0], N, move.r, move.c, aiPlayer, ruleMode);
        const value = alphaBeta(aiBufPool[0], N, depth - 1, bestScore, Infinity, 1 - aiPlayer,
          aiPlayer, 1, remaining - 1, config, fullBeam, deadline, ruleMode);
        if (value === null) return best;
        if (value > bestScore) {
          bestScore = value;
          depthBest = move;
        }
      }
      best = depthBest;
      const idx = candidates.indexOf(best);
      if (idx > 0) candidates.unshift(candidates.splice(idx, 1)[0]);
    }
    return best;
  }

  function alphaBeta(buf, N, depth, alpha, beta, turn, aiPlayer, poolIdx, remaining, config, fullBeam, deadline, ruleMode) {
    if (performance.now() >= deadline) return null;
    if (remaining === 0) return terminalScore(buf, N, aiPlayer);
    if (depth === 0) return config.evaluate(buf, N, aiPlayer);

    const child = aiBufPool[poolIdx];
    let moves = getCandidateMoves(buf, N, fullBeam || config === master);
    if (!fullBeam && moves.length > config.innerBeam) {
      if (!orderMoves(moves, buf, child, N, turn, aiPlayer, config.evaluate, ruleMode, deadline)) return null;
      moves = selectBeam(moves, config.innerBeam, N, config === master);
    }
    const maximizing = turn === aiPlayer;
    let best = maximizing ? -Infinity : Infinity;
    for (const move of moves) {
      BoardRules.applyMoveToBuffer(buf, child, N, move.r, move.c, turn, ruleMode);
      const value = alphaBeta(child, N, depth - 1, alpha, beta, 1 - turn, aiPlayer, poolIdx + 1,
        remaining - 1, config, fullBeam, deadline, ruleMode);
      if (value === null) return null;
      if (maximizing) {
        best = Math.max(best, value);
        alpha = Math.max(alpha, best);
      } else {
        best = Math.min(best, value);
        beta = Math.min(beta, best);
      }
      if (alpha >= beta) break;
    }
    return best;
  }

  return { computeBestCpuMove };
})();
