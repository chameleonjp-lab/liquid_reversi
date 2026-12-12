const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

test('documented local Node test commands point to checked-in scripts', () => {
  for (const name of ['README.md', 'docs/play-start-batch-pilot.md']) {
    const markdown = fs.readFileSync(path.join(root, name), 'utf8');
    // Only plain root-relative Node test invocations in these two documents.
    const entries = [...markdown.matchAll(/`node\s+(?:--test\s+)?((?:test|tests)\/[\w./-]+\.(?:mjs|cjs|js))`/gu)];
    if (name.endsWith('play-start-batch-pilot.md')) {
      assert.ok(entries.length >= 3, 'the documented isolated test commands are missing');
    }
    for (const [, script] of entries) {
      const target = path.resolve(root, script);
      assert.ok(target.startsWith(root + path.sep), `${name}: path leaves the repository`);
      assert.ok(fs.statSync(target, {throwIfNoEntry: false})?.isFile(), `${name}: missing ${script}`);
    }
  }
});
