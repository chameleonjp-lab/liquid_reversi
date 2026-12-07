"use strict";

// The inviter owns each turn deadline. Both sides derive a move independently
// and compare the resulting board before the inviter commits it.
function createFriendMatch({invite, host, send, available, onStart, onFailure}) {
  const turnTime = 20_000, recoveryTime = 20_000, silenceLimit = 4_000;
  const {size, color, rule} = invite.settings;
  const boardOptions = {ruleMode:rule, seed:rule === "fair" ? BoardRules.fixedFairSeed(size) : 0};
  let board = BoardRules.createCanonicalState(size, boardOptions);
  let phase = "opening", reason = null, winner = null, staged = null, requested = false;
  let wantedMove = null, outcome = null, finishSentAt = 0;
  let deadline = 0, frozen = turnTime, recoverBy = 0, lastSeen = 0, lastBeat = 0, interval;
  let recovery = 0, snapshotSent = 0, stagedAt = 0;
  const mine = host ? color : 1 - color;
  const openingKey = JSON.stringify([invite.id, size, rule, color, board.hash]);
  const now = () => performance.now();
  function remaining() { return Math.max(0, Math.min(turnTime, deadline - now())); }
  function clock() {
    const paused = phase === "reconnecting";
    OnlineClock.show(phase, paused ? frozen : phase === "playing" ? remaining() : null,
      invite.id + ":" + board.moveIndex, paused ? Math.max(0, recoverBy - now()) : null);
  }
  function sync(animate = false) {
    if (animate && session.gameState === STATE.PLAYING &&
        session.canonicalMoveLog.length + 1 === board.moveIndex) {
      const m = board.history.at(-1);
      Match.executeMove(m.r, m.c, m.p, session.gameSessionId);
    } else {
      if (session.gameState === STATE.ANIMATING) BoardView.clearDrop();
      if (session.gameState === STATE.ANIMATING || OthellolCore.exportState().hash !== board.hash)
        OthellolCore.syncFromNetworkState(board);
      GameUI.updateHud();
      GameUI.updateCanvasInteractivity();
    }
  }
  function configureBoard() {
    session.gameMode = "online";
    session.friendMatch = api;
    session.boardSize = size;
    session.humanColor = mine;
  }
  function preview() {
    configureBoard();
    Match.startGame(board, true);
  }
  function start() {
    if (phase !== "opening") return;
    const previewing = session.friendMatch === api && session.gameState === STATE.ONLINE_WAIT;
    configureBoard();
    document.getElementById("gameViewport").classList.add("friend-playing");
    phase = "playing";
    deadline = now() + turnTime;
    onStart();
    if (previewing) {
      session.gameState = STATE.PLAYING;
      BoardView.updateCameraTarget(true);
      GameUI.updateHud();
      GameUI.updateCanvasInteractivity();
    } else Match.startGame(board);
    clock();
    if (host) {
      try { LabPlayCount.record(invite.id); } catch { /* Counting is independent of play. */ }
    }
  }
  function end(why, side) {
    if (phase === "finished") return;
    phase = "finished";
    reason = why;
    winner = side;
    clearInterval(interval);
    clock();
    sync();
    session.surrenderWinner = winner;
    Results.showResultModal();
  }
  function offerResult(why, side) {
    outcome = {reason:why, winner:side, hash:board.hash};
    frozen = remaining();
    phase = "finishing";
    finishSentAt = now();
    clock();
    GameUI.updateCanvasInteractivity();
    send({type:"outcome", ...outcome});
  }
  function validOutcome(m) {
    return m.hash === board.hash && (m.reason === "board" ?
      !board.cells.includes(-1) && m.winner === null :
      ["clock", "resign"].includes(m.reason) && [0, 1].includes(m.winner));
  }
  function canMove() {
    return phase === "playing" && available() && !staged && !requested && remaining() > 0 &&
      session.gameState === STATE.PLAYING && board.turn === mine && session.canonicalMoveLog.length === board.moveIndex;
  }
  function stage(r, c) {
    const move = BoardRules.applyCanonicalMove(board, r, c, board.turn);
    if (!move.ok) return false;
    staged = move.nextState;
    stagedAt = now();
    return true;
  }
  function propose(r, c) {
    if (remaining() <= 0) { offerResult("clock", 1 - board.turn); return; }
    if (staged || !stage(r, c)) return;
    frozen = remaining();
    send({type:"proposal", base:board.hash, index:board.moveIndex, r, c, hash:staged.hash});
  }
  function move(r, c) {
    if (!canMove() || !Number.isInteger(r) || !Number.isInteger(c) ||
        r < 0 || c < 0 || r >= size || c >= size || board.cells[r * size + c] !== -1) return;
    if (host) propose(r, c);
    else {
      requested = true;
      wantedMove = {r, c};
      send({type:"request", base:board.hash, index:board.moveIndex, r, c});
    }
    GameUI.updateCanvasInteractivity();
  }
  function commit() {
    board = staged;
    staged = null;
    requested = false;
    deadline = now() + turnTime;
    if (host) send({type:"commit", hash:board.hash});
    if (!board.cells.includes(-1)) {
      if (host) offerResult("board", null);
      else { sync(); OnlineClock.show(); }
    } else {
      clock();
      sync(true);
    }
  }
  function pause(announce = true) {
    if (phase !== "playing" && phase !== "finishing") return;
    if (phase === "playing" && !(host && staged)) frozen = remaining();
    phase = "reconnecting";
    recoverBy = now() + recoveryTime;
    staged = null;
    requested = false;
    if (host) recovery++;
    snapshotSent = 0;
    sync();
    clock();
    if (announce) send(host ? {type:"pause", recovery} : {type:"recover", recovery:recovery + 1});
  }
  function resume(ms) {
    phase = "playing";
    deadline = now() + ms;
    lastSeen = now();
    clock();
    GameUI.updateCanvasInteractivity();
    if (host && outcome) offerResult(outcome.reason, outcome.winner);
  }
  function checkBoard(other) {
    return other && other.boardSize === size && other.ruleMode === rule &&
      other.seed === boardOptions.seed && BoardRules.validateRoomBoard(other) &&
      (rule !== "fair" || (other.handicapCell.r === board.handicapCell.r && other.handicapCell.c === board.handicapCell.c));
  }
  function sendSnapshot() {
    send({type:"snapshot", recovery, board, ms:frozen});
    snapshotSent = now();
  }
  function validTime(ms) { return Number.isFinite(ms) && ms >= 0 && ms <= turnTime; }
  function receive(m) {
    if (!available() || !m || typeof m.type !== "string") return;
    if (phase === "finished") {
      // A disconnect may hide the final confirmation after the peer acknowledged it.
      if (host && outcome && reason !== "abandoned" && ["recover", "receiptResult", "beat"].includes(m.type))
        send({type:"end", ...outcome});
      return;
    }
    if (phase === "reconnecting" && now() >= recoverBy) { end("abandoned", null); return; }
    lastSeen = now();
    if (phase === "opening") {
      if (m.key !== openingKey) { onFailure(); return; }
      if (host && m.type === "ready" && !document.hidden) {
        if (send({type:"start", key:openingKey})) start();
      } else if (!host && m.type === "hello") {
        heardHello = true;
        if (!document.hidden) send({type:"ready", key:openingKey});
      }
      else if (!host && m.type === "start") start();
      return;
    }
    if (m.type === "end" && !host && outcome && validOutcome(m) &&
        m.reason === outcome.reason && m.winner === outcome.winner) {
      end(m.reason, m.winner);
      return;
    }
    if (m.type === "outcome" && !host && phase !== "reconnecting" && validOutcome(m)) {
      outcome = {reason:m.reason, winner:m.winner, hash:m.hash};
      frozen = remaining();
      phase = "finishing";
      finishSentAt = now();
      clock();
      GameUI.updateCanvasInteractivity();
      send({type:"receiptResult", ...outcome});
      return;
    }
    if (host && phase === "finishing" && m.type === "receiptResult" && validOutcome(m) &&
        m.reason === outcome.reason && m.winner === outcome.winner) {
      send({type:"end", ...outcome});
      end(outcome.reason, outcome.winner);
      return;
    }
    if (m.type === "pause" && !host && m.recovery > recovery) { pause(false); return; }
    if (m.type === "recover" && host) {
      if (phase !== "reconnecting" && m.recovery > recovery) pause(false);
      if (phase === "reconnecting") sendSnapshot();
      return;
    }
    if (m.type === "snapshot" && !host && Number.isSafeInteger(m.recovery) && (m.recovery > recovery || (phase === "reconnecting" && m.recovery === recovery)) &&
        validTime(m.ms) && checkBoard(m.board)) {
      pause(false);
      recovery = m.recovery;
      board = m.board;
      frozen = m.ms;
      snapshotSent = now();
      sync();
      clock();
      send({type:"restored", recovery, hash:board.hash});
      return;
    }
    if (phase === "reconnecting") {
      if (m.recovery === recovery && m.hash === board.hash && available()) {
        if (host && m.type === "restored") {
          send({type:"resume", recovery, hash:board.hash, ms:frozen});
          resume(frozen);
        } else if (!host && m.type === "resume" && validTime(m.ms)) resume(m.ms);
      }
      return;
    }
    if (phase !== "playing") return;
    if (m.type === "beat") {
      if (!host && m.hash === board.hash && validTime(m.ms) && !staged) {
        deadline = now() + m.ms;
        clock();
      }
      return;
    }
    if (m.type === "resign" && host) { offerResult("resign", mine); return; }
    if (m.type === "request" && host && board.turn !== mine && m.index === board.moveIndex && m.base === board.hash) {
      propose(m.r, m.c);
    } else if (m.type === "proposal" && !host && !staged && m.index === board.moveIndex && m.base === board.hash) {
      if (board.turn === mine && (!requested || wantedMove.r !== m.r || wantedMove.c !== m.c)) return;
      if (stage(m.r, m.c) && m.hash === staged.hash) send({type:"receipt", hash:staged.hash});
      else pause();
    } else if (staged && staged.hash === m.hash &&
        ((m.type === "receipt" && host) || (m.type === "commit" && !host))) commit();
  }
  let heardHello = false;
  function greet() {
    if (phase !== "opening" || !available() || document.hidden) return;
    if (host || heardHello) send({type:host ? "hello" : "ready", key:openingKey});
  }
  function tick() {
    if (phase === "opening") {
      if (now() - lastBeat >= 1000) { lastBeat = now(); greet(); }
      return;
    }
    if (phase === "finished") return;
    if (phase === "finishing" && (!available() || now() - finishSentAt > silenceLimit)) pause();
    if (phase === "playing" && (!available() || now() - lastSeen > silenceLimit || (staged && now() - stagedAt > silenceLimit))) pause();
    if (phase === "reconnecting" && now() >= recoverBy) { end("abandoned", null); return; }
    if (phase === "playing" && host && !staged && remaining() <= 0) { offerResult("clock", 1 - board.turn); return; }
    if (!available() || now() - lastBeat < 800) return;
    lastBeat = now();
    if (phase === "reconnecting") {
      if (host) { if (now() - snapshotSent > 900) sendSnapshot(); }
      else send({type:"recover", recovery:recovery + (snapshotSent ? 0 : 1)});
    } else send({type:"beat", hash:board.hash, ms:remaining()});
  }
  function opened() {
    if (interval != null) return;
    lastBeat = lastSeen = now();
    interval = setInterval(tick, 150);
    greet();
  }
  function close() {
    clearInterval(interval);
    if (session.friendMatch === api) {
      OnlineClock.show();
      session.friendMatch = null;
      document.getElementById("gameViewport").classList.remove("friend-playing");
    }
  }
  const api = {opened, greet, preview, receive, pause, close, move, canMove, afterImpact:() => sync(),
    get finishReason() { return reason; },
    resign() {
      if (phase !== "playing") return;
      if (host) offerResult("resign", 1 - mine);
      else send({type:"resign"});
    }};
  return api;
}
