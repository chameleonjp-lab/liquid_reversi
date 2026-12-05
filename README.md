# 液体オセロ

リキッドリバーシ

黒と白のインクを空いているマスに置き、最後に盤面を占めるインクの割合を競います。6×6・8×8・10×10の盤面で、コンピューター対戦または同じ端末での2人対戦を遊べます。オンラインの項目では、ルーム番号の表示、色の選択、待機画面を試せます。通信対戦は未実装です。

## 起動する

フォルダ一式を同じ場所に置き、ブラウザで [index.html](./index.html) を開きます。ビルドや外部サービスの設定は不要です。3D描画には、同梱した Three.js r128 を使用します。

## 修正する場所

| 変えたい内容 | 編集先 |
| --- | --- |
| インクの混ざり方、勝敗に使う割合、棋譜の再現 | [game/rules.js](./src/game/rules.js) |
| コンピューターの手の選び方、難易度 | [game/cpu.js](./src/game/cpu.js) |
| 初期設定、手番、対戦の開始・やり直し・投了 | [game/session.js](./src/game/session.js)・[game/match.js](./src/game/match.js) |
| 盤面やカメラの動き、液体の質感、ホームの波紋 | [render](./src/render/) の `board.js`・`board-shaders.js`・`home-fluid.js` |
| ボタンの配置、画面サイズ別の見た目 | [index.html](./index.html)・[styles](./styles/) |
| タップやキー操作、対戦中の表示、結果、ルーム画面 | [ui](./src/ui/) の `controls.js`・`hud.js`・`results.js`・`room-preview.js` |
| タイトルやルールの文言 | [i18n/locales](./src/i18n/locales/) 内の各言語のファイル。日本語は [ja.js](./src/i18n/locales/ja.js) |
| ボタン音、着手音、勝敗の音 | [audio/sounds.js](./src/audio/sounds.js) |

原本のゲーム内タイトル「オセロルウォーター」と言語設定の保存先を引き継いでいます。各言語のファイルは起動時に読み込まれ、[main.js](./src/main.js) が保存済みの言語を復元して画面を開きます。

## ルール変更後の確認

Node.js が使える環境では、リポジトリ直下で `node --test` を実行できます。原本と同じ順番で盤面を埋めて、3種類の盤面の最終状態とインク量を確認します。[game/snapshots.js](./src/game/snapshots.js) は、棋譜の再生と盤面の読み書きに使う `window.OthellolCore` の窓口です。
