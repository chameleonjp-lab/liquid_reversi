const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {test} = require("node:test");
const vm = require("node:vm");

const context = vm.createContext({});
for (const file of ["../src/game/rules.js", "../src/game/cafe-notes.js", "../src/game/matcha-notes.js"]) {
  vm.runInContext(readFileSync(require.resolve(file), "utf8"), context, {filename: file});
}

test("each whole-percent blend has a distinct name and a two-line tasting note", () => {
  assert.equal(vm.runInContext("CAFE_NOTES.length", context), 101);
  for (const lang of ["ja", "en"]) {
    const names = new Set();
    for (let i = 0; i <= 100; i++) {
      const note = vm.runInContext(`CafeNotes.at({filled: 1, blackSumQ: ${i * 100}}, "${lang}")`, context);
      assert.equal(note.number, String(i).padStart(3, "0"));
      assert.ok(note.name && !names.has(note.name), note.name);
      names.add(note.name);
      assert.doesNotMatch(note.name + note.comment, /[%％]/u);
      const lines = note.comment.split("\n");
      assert.equal(lines.length, 2);
      assert.ok(lines.every(line => Array.from(line).length > 0 && Array.from(line).length <= 20), note.comment);
    }
  }
});

test("every exact half point rounds up using the integer board score", () => {
  const actual = vm.runInContext(`Array.from({length: 100}, (_, i) =>
    CafeNotes.at({filled: 1, blackSumQ: 100 * i + 50}, "ja").number)`, context);
  assert.deepEqual(Array.from(actual), Array.from({length: 100}, (_, i) => String(i + 1).padStart(3, "0")));
});

test("matcha note sequence is complete and strictly formatted", () => {
  assert.equal(vm.runInContext("MATCHA_NOTES.length", context), 101);
  assert.equal(vm.runInContext("new Set(MATCHA_NOTES.map(row => row[0])).size", context), 101);
  for (let i=0; i<=100; i++) {
    const note = vm.runInContext(`MatchaNotes.at({filled:1,blackSumQ:${i*100}},"ja")`, context);
    assert.equal(note.number, String(i).padStart(3,"0"));
    assert.doesNotMatch(note.name+note.comment, /[%％]/);
    assert.equal(note.comment.split("\n").length,2);
    for (const line of note.comment.split("\n")) assert.ok([...line].length <= 20);
  }
  assert.equal(vm.runInContext(`MatchaNotes.at({filled:1,blackSumQ:5000},"ja").name`,context),"黄金比・王道抹茶ラテ");
  assert.equal(vm.runInContext(`MatchaNotes.at({filled:1,blackSumQ:9950},"ja").number`,context),"100");
});

test("all matcha languages have seven usable tasting bands and explicit UI text", () => {
  const langVm = vm.createContext({Language:{packs:Object.create(null)}});
  const codes = ["ja","en","es","pt","zh-CN","fr","de","ko","ru","it","zh-TW","id","tr","vi","th"];
  for (const code of codes) langVm.Language.packs[code] = {};
  vm.runInContext(require("node:fs").readFileSync(require("node:path").join(__dirname,"../src/i18n/matcha-locales.js"),"utf8"),langVm);
  for (const code of codes) {
    assert.equal(Object.keys(langVm.Language.packs[code]).length,9);
    for (const value of Object.values(langVm.Language.packs[code])) assert.ok(value.trim());
    if (code === "ja") continue;
    for (const point of [0,10,25,40,60,75,90,100]) {
      const n=vm.runInContext(`MatchaNotes.at({filled:1,blackSumQ:${point*100}},${JSON.stringify(code)})`,context);
      assert.ok(n.name.trim() && n.comment.trim());
      assert.doesNotMatch(n.name+n.comment,/[%％]/);
      const lines=n.comment.split("\n");
      assert.equal(lines.length,2,code);
      assert.ok(lines.every(line=>line.length>0 && [...line].length<=20),code);
    }
  }
});
