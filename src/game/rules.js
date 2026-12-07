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

  function isFairHandicapCell(N, cell) {
    if (!cell || !Number.isInteger(cell.r) || !Number.isInteger(cell.c)) return false;
    var {r, c} = cell;
    if (r < 0 || c < 0 || r >= N || c >= N) return false;
    var m = N >> 1;
    var corner = (r === 0 || r === N - 1) && (c === 0 || c === N - 1);
    var center = r >= m - 2 && r <= m + 1 && c >= m - 2 && c <= m + 1;
    return !corner && !center;
  }

  function fixedFairSeed(N) {
    // Use a seed that older clients can replay without an explicit handicap cell.
    // In the original row-major list: 6×6 index 2 = (0,3); 8×8 / 10×10 index 7 / 9 = (1,1).
    return N === 6 ? 2 : N - 1;
  }

  function pickFairHandicapCell(N, seed) {
    var candidates = [];
    for (var r = 0; r < N; r++) {
      for (var c = 0; c < N; c++) {
        var cell = {r, c};
        if (isFairHandicapCell(N, cell)) candidates.push(cell);
      }
    }
    return candidates[Math.abs(seed | 0) % candidates.length];
  }

  function initQBuffer(qBuf, N, handicapCell) {
    qBuf.fill(-1);
    var m = N >> 1;
    qBuf[(m - 1) * N + (m - 1)] = 0;
    qBuf[(m - 1) * N + m] = Q_SCALE;
    qBuf[m * N + (m - 1)] = Q_SCALE;
    qBuf[m * N + m] = 0;
    if (handicapCell) qBuf[handicapCell.r * N + handicapCell.c] = Q_SCALE;
  }

  function applyMoveToQBuffer(srcQ, dstQ, N, r, c, player, ruleMode) {
    var total = N * N;
    var remaining = 0;
    for (var i = 0; i < total; i++) {
      dstQ[i] = srcQ[i];
      if (ruleMode === "fair" && srcQ[i] < 0) remaining++;
    }
    var quietFinish = ruleMode === "fair" && remaining === 1;
    var ownWeight = quietFinish ? 3 : 1;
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
          dstQ[nIdx] = blendQ(nv, pQ, ownWeight, 1, ownWeight + 1);
        }
      }
    }
    if (adjCnt > 0) {
      dstQ[idx] = blendQ(pQ, adjSum, ownWeight * adjCnt, 1, (ownWeight + 1) * adjCnt);
    }

    if (quietFinish) return 0;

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
  function computeStateHash(qCells, N, turn, moveIndex, ruleMode, seed, handicapCell) {
    var h = 0x811c9dc5;
    function mix(val) {
      h ^= (val & 0xffff);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    mix(N);
    mix(turn);
    mix(moveIndex || 0);
    // Standard games keep the hash used by older clients and saved replays.
    if (ruleMode === "fair") {
      mix(1);
      mix(seed);
      mix(seed >>> 16);
      var cell = handicapCell || pickFairHandicapCell(N, seed);
      mix(cell.r * N + cell.c + 1);
    }
    var total = N * N;
    for (var i = 0; i < total; i++) {
      mix(qCells[i] + 1);
    }
    return ("00000000" + (h >>> 0).toString(16)).slice(-8);
  }

  function initBoardBuffer(buf, N, handicapCell) {
    initQBuffer(qSrcWork, N, handicapCell);
    buf.fill(-1);
    var total = N * N;
    for (var i = 0; i < total; i++) buf[i] = qToFloat(qSrcWork[i]);
  }

  function applyMoveToBuffer(src, dst, N, r, c, player, ruleMode) {
    var total = N * N;
    for (var i = 0; i < total; i++) qSrcWork[i] = floatToQ(src[i]);
    var surgeCount = applyMoveToQBuffer(qSrcWork, qDstWork, N, r, c, player, ruleMode);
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

  function createCanonicalState(size, options = {}) {
    var N = (size === 6 || size === 8 || size === 10) ? size : 6;
    var cells = new Int32Array(N * N);
    var ruleMode = options.ruleMode === "fair" ? "fair" : "standard";
    var seed = ruleMode === "fair" ? options.seed | 0 : 0;
    var handicapCell = null;
    if (ruleMode === "fair") {
      var selected = isFairHandicapCell(N, options.handicapCell)
        ? options.handicapCell : pickFairHandicapCell(N, seed);
      handicapCell = {r:selected.r, c:selected.c};
    }
    var turn = ruleMode === "fair" ? 0 : 1;
    initQBuffer(cells, N, handicapCell);
    return {
      version: CORE_PROTOCOL_VERSION,
      boardSize: N,
      ruleMode,
      seed,
      handicapCell,
      turn,
      moveIndex: 0,
      cells: Array.from(cells),
      history: [],
      hash: computeStateHash(cells, N, turn, 0, ruleMode, seed, handicapCell)
    };
  }

  function validateSnapshot(state) {
    if (!state || ![6, 8, 10].includes(state.boardSize) ||
        ![0, 1].includes(state.turn) ||
        (state.ruleMode !== undefined && !["standard", "fair"].includes(state.ruleMode))) return false;
    var {boardSize:N, cells, history, turn, moveIndex = 0, ruleMode, seed, handicapCell} = state;
    if (!Array.isArray(cells) || cells.length !== N * N ||
        !cells.every(v => Number.isInteger(v) && v >= -1 && v <= Q_SCALE)) return false;
    if (!Number.isInteger(moveIndex) || moveIndex < 0 ||
        (history != null && (!Array.isArray(history) || history.length !== moveIndex))) return false;
    if (ruleMode === "fair") {
      if (!state.hash || !Number.isInteger(seed) || seed !== (seed | 0) ||
          !isFairHandicapCell(N, handicapCell) || cells[handicapCell.r * N + handicapCell.c] < 0) return false;
    } else if (handicapCell != null || (seed != null && seed !== 0)) return false;
    return !state.hash || state.hash === computeStateHash(cells, N, turn, moveIndex, ruleMode, seed, handicapCell);
  }

  // A board hash covers the ink, but the animation also consumes the move history.
  function validateRoomBoard(board) {
    if (!board?.hash || !validateSnapshot(board) || !Array.isArray(board.history)) return false;
    var fair = board.ruleMode === "fair";
    var maxMoves = board.boardSize ** 2 - (fair ? 5 : 4);
    if (board.history.length > maxMoves || board.history.length !== board.moveIndex) return false;
    var replay = replayCanonicalMoves(board.boardSize, board.history, board);
    return replay.ok && replay.state.hash === board.hash &&
      replay.state.cells.every((ink, i) => ink === board.cells[i]);
  }

  function applyCanonicalMove(state, r, c, player) {
    if (!state || !state.cells) return { ok: false, reason: "invalid_state" };
    var N = state.boardSize;
    if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r >= N || c < 0 || c >= N)
      return { ok: false, reason: "out_of_bounds" };
    var p = player;
    if ((p !== 0 && p !== 1) || p !== state.turn) return { ok: false, reason: "wrong_turn" };
    var idx = r * N + c;
    if (state.cells[idx] >= 0) return { ok: false, reason: "cell_occupied" };

    var src = new Int32Array(state.cells);
    var dst = new Int32Array(N * N);
    var ruleMode = state.ruleMode ?? "standard";
    var seed = state.seed ?? 0;
    var handicapCell = state.handicapCell ?? null;
    var surgeCount = applyMoveToQBuffer(src, dst, N, r, c, p, ruleMode);
    var nextMoveIndex = (state.moveIndex || 0) + 1;
    var nextTurn = 1 - p;
    var nextHistory = (state.history || []).concat([{ r: r, c: c, p: p }]);
    var nextHash = computeStateHash(dst, N, nextTurn, nextMoveIndex, ruleMode, seed, handicapCell);
    return {
      ok: true,
      surgeCount: surgeCount,
      hash: nextHash,
      nextState: {
        version: CORE_PROTOCOL_VERSION,
        boardSize: N,
        ruleMode,
        seed,
        handicapCell,
        turn: nextTurn,
        moveIndex: nextMoveIndex,
        cells: Array.prototype.slice.call(dst),
        history: nextHistory,
        hash: nextHash
      }
    };
  }

  function replayCanonicalMoves(size, moves, options) {
    var st = createCanonicalState(size, options);
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      if (!m) return { ok: false, failedAt: i, reason: "invalid_move" };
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
    isFairHandicapCell,
    pickFairHandicapCell,
    fixedFairSeed,
    validateSnapshot,
    validateRoomBoard,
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
