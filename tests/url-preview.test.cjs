const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('URL preview points to the shipped JPEG without private metadata', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const tag = key => {
    const results = [...html.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]+)"\s*\/?\s*>/g)]
      .filter(match => match[1] === key);
    assert.equal(results.length, 1, key);
    return results[0][2];
  };
  const preview = new URL(tag('og:image'));
  assert.equal(preview.href, tag('twitter:image'));
  assert.equal(preview.origin, 'https://chameleonjp-lab.github.io');
  assert.equal(preview.pathname, '/liquid_reversi/assets/liquid-reversi-share.jpg');
  assert.equal(preview.search, '?v=3');
  assert.equal(tag('twitter:card'), 'summary_large_image');
  assert.equal(tag('og:image:type'), 'image/jpeg');

  const jpeg = fs.readFileSync(path.join(root, 'assets', 'liquid-reversi-share.jpg'));
  assert.equal(jpeg.readUInt16BE(0), 0xffd8);
  let i = 2, size, scans = 0, finished = false;
  while (i < jpeg.length) {
    assert.equal(jpeg[i++], 0xff, 'JPEG marker prefix');
    while (jpeg[i] === 0xff) i++;
    const marker = jpeg[i++];
    if (marker === 0xd9) {
      assert.equal(i, jpeg.length, 'no appended bytes');
      finished = true;
      break;
    }
    const length = jpeg.readUInt16BE(i), end = i + length;
    assert.ok(length >= 2 && end <= jpeg.length, 'valid JPEG segment');
    assert.ok(!(marker >= 0xe1 && marker <= 0xef) && marker !== 0xfe, 'no EXIF, XMP, IPTC or comment segments');
    if (marker === 0xc0 || marker === 0xc2) {
      size = [jpeg.readUInt16BE(i + 5), jpeg.readUInt16BE(i + 3)];
    }
    i = end;
    if (marker === 0xda) {
      scans++;
      while (i < jpeg.length) {
        if (jpeg[i] !== 0xff) { i++; continue; }
        const after = jpeg[i + 1];
        if (after === 0 || (after >= 0xd0 && after <= 0xd7)) { i += 2; continue; }
        break;
      }
    }
  }
  assert.ok(finished && scans > 0, 'complete JPEG image');
  assert.deepEqual(size, ['og:image:width', 'og:image:height'].map(key => Number(tag(key))));
});
