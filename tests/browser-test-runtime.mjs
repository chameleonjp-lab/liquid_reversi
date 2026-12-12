import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function browserTestRoot(entry, override) {
  return resolve(override || fileURLToPath(new URL('..', entry)));
}

export function loadPlaywright(entry, moduleName = process.env.PLAYWRIGHT_MODULE || 'playwright') {
  const require = createRequire(entry);
  let source;
  try {
    source = require.resolve(moduleName);
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    throw new Error(
      'Playwright is not available. Follow the isolated browser setup in .github/workflows/pages.yml, '
      + 'then set PLAYWRIGHT_MODULE to the installed Playwright module path.',
      { cause: error },
    );
  }
  return require(source);
}
