import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { browserTestRoot, loadPlaywright } from './browser-test-runtime.mjs';

test('browser fixtures use the real checkout path with space, Japanese and literal %', () => {
  const checkout = join(tmpdir(), '検証 Liquid 100%');
  const entry = pathToFileURL(join(checkout, 'tests', 'fixture.browser.mjs'));
  assert.equal(browserTestRoot(entry), checkout);
  assert.equal(browserTestRoot(entry, './another checkout'), resolve('./another checkout'));
});

test('missing Playwright points to the isolated CI setup before launching a browser', () => {
  assert.throws(() => loadPlaywright(import.meta.url, './not-installed-playwright.cjs'), error => {
    assert.match(error.message, /\.github\/workflows\/pages\.yml.*PLAYWRIGHT_MODULE/);
    assert.equal(error.cause?.code, 'MODULE_NOT_FOUND');
    return true;
  });
});

test('the resolver accepts an explicit module path including spaces and Japanese', () => {
  const dir = mkdtempSync(join(tmpdir(), '検証 Liquid '));
  const fixture = join(dir, 'playwright fixture.cjs');
  writeFileSync(fixture, 'module.exports = { chromium: { name: "chromium" }, webkit: { name: "webkit" } };');
  const resolved = loadPlaywright(import.meta.url, fixture);
  assert.equal(resolved.chromium.name, 'chromium');
  assert.equal(resolved.webkit.name, 'webkit');
});
