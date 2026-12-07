"use strict";

importScripts("./rules.js?v=5", "./cpu.js?v=7");

self.onmessage = ({data}) => {
  const {board, size, player, difficulty, ruleMode} = data;
  self.postMessage(CpuOpponent.computeBestCpuMove(board, size, player, difficulty, ruleMode));
};
