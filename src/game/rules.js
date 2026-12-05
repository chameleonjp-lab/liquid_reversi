"use strict";

const BoardRules = (function () {
  var DIRS_8 = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
  var DIRS_4 = [[-1,0],[1,0],[0,-1],[0,1]];
  var EPS = 1e-6;
  var DRAW_EPS = 1e-9;
  // =========================================================
  // Core Deterministic Rules Engine (Fixed-Point Integer SCALE=10000)
  // Bit-identical across Mobile, PC, AI, and future Online Multiplayer
  // =========================================================
  var CORE_PROTOCOL_VERSION = "1.0.0";
  var Q_SCALE = 10000;
  var Q_HALF = 5000;
  var qSrcWork = new Int32Array(100);
  var qDstWork = new Int32Array(100);

  function floatToQ(v) {
    if (v < 0.0) return -1;
    var q = Math.round(v * Q_SCALE);
    return q < 0 ? 0 : (q > Q_SCALE ? Q_SCALE : q);
  }

  function qToFloat(q) {
    return q < 0 ? -1.0 : (q / Q_SCALE);
  }

  // Exact symmetric integer division (round-half-to-even)
  // Guarantees exact Black/White symmetry: blendQ(10000 - a, 10000 - b, wA, wB, denom) === 10000 - blendQ(a, b, wA, wB, denom)
  function blendQ(a, b, wA, wB, denom) {
    var num = a * wA + b * wB;
    var half = denom >> 1;
    var q = Math.floor(num / denom);
    var rem = num - q * denom;
    if (rem > half) return q + 1;
    if (rem < half) return q;
    return (q & 1) === 1 ? q + 1 : q;
  }

  function initQBuffer(qBuf, N) {
    qBuf.fill(-1);
    var m = N >> 1;
    qBuf[(m - 1) * N + (m - 1)] = 0;
    qBuf[(m - 1) * N + m] = Q_SCALE;
    qBuf[m * N + (m - 1)] = Q_SCALE;
    qBuf[m * N + m] = 0;
  }

  function applyMoveToQBuffer(srcQ, dstQ, N, r, c, player) {
    var total = N * N;
    for (var i = 0; i < total; i++) dstQ[i] = srcQ[i];
    var idx = r * N + c;
    var pQ = player === 1 ? Q_SCALE : 0;
    dstQ[idx] = pQ;

    // 1. Primary adjacent erosion (simultaneous Jacobi integer update)
    var adjSum = 0;
    var adjCnt = 0;
    for (var k = 0; k < 4; k++) {
      var nr = r + DIRS_4[k][0];
      var nc = c + DIRS_4[k][1];
      if (nr >= 0 && nr < N && nc >= 0 && nc < N) {
        var nIdx = nr * N + nc;
        var nv = srcQ[nIdx];
        if (nv >= 0) {
          adjSum += nv;
          adjCnt++;
          dstQ[nIdx] = blendQ(nv, pQ, 1, 1, 2);
        }
      }
    }
    if (adjCnt > 0) {
      dstQ[idx] = blendQ(pQ, adjSum, adjCnt, 1, 2 * adjCnt);
    }

    // 2. Secondary gentle diffusion (2 steps orthogonally, 14%)
    for (var k2 = 0; k2 < 4; k2++) {
      var mr = r + DIRS_4[k2][0];
      var mc = c + DIRS_4[k2][1];
      var rr = r + DIRS_4[k2][0] * 2;
      var cc = c + DIRS_4[k2][1] * 2;
      if (rr >= 0 && rr < N && cc >= 0 && cc < N) {
        var mIdx = mr * N + mc;
        var tIdx = rr * N + cc;
        if (srcQ[mIdx] >= 0 && srcQ[tIdx] >= 0) {
          dstQ[tIdx] = blendQ(dstQ[tIdx], pQ, 86, 14, 100);
        }
      }
    }

    // 3. 8-direction Liquid Surge (exact integer majority > 5000 / < 5000)
    var surgeCount = 0;
    for (var d = 0; d < 8; d++) {
      var dr = DIRS_8[d][0];
      var dc = DIRS_8[d][1];
      var cr = r + dr;
      var cc2 = c + dc;
      var line = [];
      var foundAnchor = false;
      while (cr >= 0 && cr < N && cc2 >= 0 && cc2 < N) {
        var ci = cr * N + cc2;
        var v = srcQ[ci];
        if (v < 0) break;
        var isOwn = player === 1 ? (v > Q_HALF) : (v < Q_HALF);
        var isOpp = player === 1 ? (v < Q_HALF) : (v > Q_HALF);
        if (isOpp) {
          line.push(ci);
        } else if (isOwn) {
          if (line.length > 0) foundAnchor = true;
          break;
        } else {
          break;
        }
        cr += dr;
        cc2 += dc;
      }
      if (foundAnchor) {
        for (var j = 0; j < line.length; j++) {
          var li = line[j];
          dstQ[li] = blendQ(dstQ[li], pQ, 35, 65, 100);
          surgeCount++;
        }
      }
    }

    // Strict integer clamp [0, Q_SCALE]
    for (var q = 0; q < total; q++) {
      if (dstQ[q] >= 0) {
        if (dstQ[q] < 0) dstQ[q] = 0;
        else if (dstQ[q] > Q_SCALE) dstQ[q] = Q_SCALE;
      }
    }
    return surgeCount;
  }

  // Deterministic FNV-1a 32-bit state hash for online Mobile <-> PC parity verification
  function computeStateHash(qCells, N, turn, moveIndex) {
    var h = 0x811c9dc5;
    function mix(val) {
      h ^= (val & 0xffff);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    mix(N);
    mix(turn);
    mix(moveIndex || 0);
    var total = N * N;
    for (var i = 0; i < total; i++) {
      mix(qCells[i] + 1);
    }
    return ("00000000" + (h >>> 0).toString(16)).slice(-8);
  }

  function initBoardBuffer(buf, N) {
    initQBuffer(qSrcWork, N);
    buf.fill(-1);
    var total = N * N;
    for (var i = 0; i < total; i++) buf[i] = qToFloat(qSrcWork[i]);
  }

  function applyMoveToBuffer(src, dst, N, r, c, player) {
    var total = N * N;
    for (var i = 0; i < total; i++) qSrcWork[i] = floatToQ(src[i]);
    var surgeCount = applyMoveToQBuffer(qSrcWork, qDstWork, N, r, c, player);
    for (var j = 0; j < total; j++) dst[j] = qToFloat(qDstWork[j]);
    return surgeCount;
  }

  function computeBoardStats(buf, N) {
    var total = N * N;
    var filled = 0;
    var blackSumQ = 0;
    for (var i = 0; i < total; i++) {
      if (buf[i] >= 0.0) {
        filled++;
        blackSumQ += floatToQ(buf[i]);
      }
    }
    var blackPct = filled > 0 ? (blackSumQ / (filled * Q_SCALE)) * 100.0 : 50.0;
    var whitePct = 100.0 - blackPct;
    return {
      filled: filled,
      remaining: total - filled,
      blackSumQ: blackSumQ,
      blackSum: blackSumQ / Q_SCALE,
      blackPct: blackPct,
      whitePct: whitePct
    };
  }

  function formatPctPair(blackPct) {
    var whitePct = 100.0 - blackPct;
    var diff = Math.abs(blackPct - whitePct);
    var digits = (diff > DRAW_EPS && diff < 0.1) ? 2 : 1;
    var bStr = blackPct.toFixed(digits);
    var wStr = (100 - parseFloat(bStr)).toFixed(digits);
    while (diff > DRAW_EPS && bStr === wStr && digits < 4) {
      digits++;
      bStr = blackPct.toFixed(digits);
      wStr = (100 - parseFloat(bStr)).toFixed(digits);
    }
    return { bStr: bStr, wStr: wStr };
  }

  // =========================================================
  // Online Multiplayer Ready Deterministic Core API (Mobile <-> PC Parity)
  // =========================================================
  // Both ends can check a direct move against the referee's compact receipt.
  function nextMoveTag(previous, cell) {
    return Math.imul(previous ^ (cell + 1), 0x01000193) >>> 0;
  }

  function createCanonicalState(size) {
    var N = (size === 6 || size === 8 || size === 10) ? size : 6;
    var cells = new Int32Array(N * N);
    initQBuffer(cells, N);
    return {
      version: CORE_PROTOCOL_VERSION,
      boardSize: N,
      turn: 1,
      moveIndex: 0,
      cells: Array.prototype.slice.call(cells),
      history: [],
      hash: computeStateHash(cells, N, 1, 0)
    };
  }

  function applyCanonicalMove(state, r, c, player) {
    if (!state || !state.cells) return { ok: false, reason: "invalid_state" };
    var N = state.boardSize;
    if (r < 0 || r >= N || c < 0 || c >= N) return { ok: false, reason: "out_of_bounds" };
    var p = player === 1 ? 1 : 0;
    if (p !== state.turn) return { ok: false, reason: "wrong_turn" };
    var idx = r * N + c;
    if (state.cells[idx] >= 0) return { ok: false, reason: "cell_occupied" };

    var src = new Int32Array(state.cells);
    var dst = new Int32Array(N * N);
    var surgeCount = applyMoveToQBuffer(src, dst, N, r, c, p);
    var nextMoveIndex = (state.moveIndex || 0) + 1;
    var nextTurn = 1 - p;
    var nextHistory = (state.history || []).concat([{ r: r, c: c, p: p }]);
    var nextHash = computeStateHash(dst, N, nextTurn, nextMoveIndex);
    return {
      ok: true,
      surgeCount: surgeCount,
      hash: nextHash,
      nextState: {
        version: CORE_PROTOCOL_VERSION,
        boardSize: N,
        turn: nextTurn,
        moveIndex: nextMoveIndex,
        cells: Array.prototype.slice.call(dst),
        history: nextHistory,
        hash: nextHash
      }
    };
  }

  function replayCanonicalMoves(size, moves) {
    var st = createCanonicalState(size);
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      var res = applyCanonicalMove(st, m.r, m.c, m.p);
      if (!res.ok) return { ok: false, failedAt: i, reason: res.reason };
      st = res.nextState;
    }
    return { ok: true, state: st };
  }

  return {
    DIRS_8,
    EPS,
    DRAW_EPS,
    CORE_PROTOCOL_VERSION,
    Q_SCALE,
    floatToQ,
    qToFloat,
    computeStateHash,
    initBoardBuffer,
    applyMoveToBuffer,
    computeBoardStats,
    formatPctPair,
    nextMoveTag,
    createCanonicalState,
    applyCanonicalMove,
    replayCanonicalMoves
  };
})();

// Wrangler bundles this same rules engine for authoritative online moves.
if (typeof module !== "undefined" && module.exports) module.exports = BoardRules;
