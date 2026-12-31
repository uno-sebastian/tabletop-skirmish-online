import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** The commit this is built from, so that a problem report says which code it is about. */
function commit() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try { return `${execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()}, own build`; } catch { return 'own build'; }
}

/**
 * Publishes the models gzipped, because GitHub Pages sends `.obj` files as they are. Their neutral ending keeps servers from
 * saying `Content-Encoding: gzip`, which would make the browser unpack them itself. `unpack` in `assets.ts` reads both kinds,
 * so the dev server just sends the `.obj` files.
 */
const packedModels = (): Plugin => ({
  name: 'packed-models', apply: 'build', enforce: 'pre',
  load(id) {
    const file = id.match(/^(.*\/([^/]+)\.obj)\?url$/);
    if (!file) return null;
    const ref = this.emitFile({ type: 'asset', name: `${file[2]}.bin`, source: gzipSync(readFileSync(file[1]), { level: 9 }) });
    return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
  },
});

// Relative base so the build works at any GitHub Pages path without knowing the repo name.
export default defineConfig({
  base: './',
  plugins: [packedModels()],
  define: { __BUILD__: JSON.stringify(commit()) },
  // Errors on the published site then point to the real code. The code is public anyway.
  build: { sourcemap: true },
  // Browser tests run beside your dev server, so they need their own cache.
  cacheDir: process.env.VITE_PEER ? 'node_modules/.vite-e2e' : 'node_modules/.vite',
  test: { testTimeout: 120_000, include: ['tests/**/*.test.ts'] },
});
