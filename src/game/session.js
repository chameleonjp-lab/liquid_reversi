"use strict";

const STATE = {
  HOME: "HOME",
  ONLINE_SETUP: "ONLINE_SETUP",
  ONLINE_WAIT: "ONLINE_WAIT",
  PLAYING: "PLAYING",
  ANIMATING: "ANIMATING",
  PAUSED: "PAUSED",
  RESULT_WAIT: "RESULT_WAIT",
  GAMEOVER: "GAMEOVER"
};

const session = {
  themeMode: "ink",
  lowGraphics: false,
  boardSize: 6,
  gameMode: "cpu",      // "cpu" | "pvp" | "online"
  cpuDifficulty: 2,     // 1 | 2 | 3 | 4
  humanColor: 1,        // 1=Black, 0=White
  homeRuleMode: "standard",
  ruleMode: "standard",
  fairMatchSeed: 0,
  fairHandicapCell: null,
  currentTurn: 1,       // 1=Black, 0=White
  gameState: STATE.HOME,
  prePauseState: STATE.PLAYING,
  gameSessionId: 0,
  cpuTimerId: null,
  showPercentages: true,
  isTopDownView: false,
  rulesOpen: false,
  surrenderWinner: null, // null | 0 | 1 when ended via surrender
  friendMatch: null,
  onlineRoomId: "0000",

  // Board buffers
  board: new Float32Array(100),
  displayBoard: new Float32Array(100),
  prevBoard: new Float32Array(100),
  cellAge: new Float32Array(100),
  cellEnergy: new Float32Array(100),
  cellBounce: new Float32Array(100),
  cellMixProgress: new Float32Array(100),
  moveWorkBuf: new Float32Array(100),

  langModalOpen: false,
  homeActive: true,
  canonicalMoveLog: [],
};
