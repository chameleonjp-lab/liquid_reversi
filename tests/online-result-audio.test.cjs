const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");

function onlineResult({ink = 50, color = 1, winner = null, reason = null}) {
  const sounds = [];
  const node = {classList: {add() {}, remove() {}}};
  const context = vm.createContext({
    BoardRules: {
      DRAW_EPS: 1e-9,
      computeBoardStats: () => ({blackPct:ink, whitePct:100-ink}),
      formatPctPair: () => ({bStr:String(ink), wStr:String(100-ink)})
    },
    OnlineRoom: {finishReason:reason},
    LiquidAudio: {
      playVictoryFanfare: (...args) => sounds.push(["win", args[2]]),
      playDefeatSound: mode => sounds.push(["loss", mode]),
      playDrawSound: () => sounds.push(["draw"])
    },
    session: {themeMode:"ink", gameMode:"online", humanColor:color, surrenderWinner:winner},
    STATE: {GAMEOVER:"over"},
    BoardView: {hideHover() {}, updateCellLabels() {}, updateCameraTarget() {}},
    GameUI: {updateHud() {}, updateCanvasInteractivity() {}},
    Language: {t: key => key},
    ResultsShare: {prepare() {}},
    document: {getElementById: () => node}
  });
  for (const file of ["../src/game/cafe-theme.js", "../src/ui/results.js"]) {
    vm.runInContext(readFileSync(require.resolve(file), "utf8"), context);
  }
  vm.runInContext("Results.showResultModal(); Results.showResultModal();", context);
  return sounds;
}

test("online outcome plays once, from each player's perspective", () => {
  for (const color of [0,1]) {
    assert.deepEqual(onlineResult({color, ink:46}), [[color === 0 ? "win" : "loss", "online"]]);
    for (const reason of ["clock", "disconnect", "resign"]) {
      assert.deepEqual(onlineResult({color, ink:12, winner:1, reason}),
        [[color === 1 ? "win" : "loss", "online"]]);
    }
    assert.deepEqual(onlineResult({color}), [["draw"]]);
    assert.deepEqual(onlineResult({color, ink:12, reason:"abandoned"}), [["draw"]]);
  }
});
