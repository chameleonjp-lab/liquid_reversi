"use strict";

importScripts("./rules.js?v=4", "./cpu.js?v=6");

self.onmessage = ({data}) => {
  const {board, size, player, difficulty, ruleMode} = data;
  self.postMessage(CpuOpponent.computeBestCpuMove(board, size, player, difficulty, ruleMode));
};
