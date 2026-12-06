const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {test} = require("node:test");
const vm = require("node:vm");

const context = vm.createContext({});
for (const file of ["../src/game/rules.js", "../src/game/cafe-notes.js"]) {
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
