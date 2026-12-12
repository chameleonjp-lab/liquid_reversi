const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

const commands = markdown =>
  [...markdown.matchAll(/`node[ \t]+(?:--test[ \t]+)?([^ \t\r\n`]+\.(?:mjs|cjs|js))`/gu)]
    .map(([, script]) => script);

test('test-path discovery keeps non-tests paths and rejects nested traversal', () => {
  assert.deepEqual(commands('`node scripts/missing-maintenance.mjs` `node --test ./tests/example.cjs`'),
    ['scripts/missing-maintenance.mjs', './tests/example.cjs']);
  assert.deepEqual(commands('`node --test`'), [], 'auto-discovery does not name a file');
  const escaped = commands('`node --test ../tests/example.cjs`');
  assert.equal(escaped.length, 1, 'an unsafe path must not disappear from review');
  assert.equal(path.resolve(root, escaped[0]).startsWith(root + path.sep), false);
});

test('documented local Node test commands point to checked-in scripts', () => {
  for (const name of ['README.md', 'docs/play-start-batch-pilot.md']) {
    const markdown = fs.readFileSync(path.join(root, name), 'utf8');
    // Only plain root-relative Node test invocations in these two documents.
    const entries = commands(markdown);
    if (name.endsWith('play-start-batch-pilot.md')) {
      assert.ok(entries.length >= 3, 'the documented isolated test commands are missing');
    }
    for (const script of entries) {
      const target = path.resolve(root, script);
      assert.ok(target.startsWith(root + path.sep), `${name}: path leaves the repository`);
      assert.ok(fs.statSync(target, {throwIfNoEntry: false})?.isFile(), `${name}: missing ${script}`);
    }
  }
});
