import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';

/** The commit this is built from, so that a problem report says which code it is about. */
function commit() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try { return `${execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()}, own build`; } catch { return 'own build'; }
}

// Relative base so the build works at any GitHub Pages path without knowing the repo name.
export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(commit()) },
  // Errors on the published site then point to the real code. The code is public anyway.
  build: { sourcemap: true },
  // Browser tests run beside your dev server, so they need their own cache.
  cacheDir: process.env.VITE_PEER ? 'node_modules/.vite-e2e' : 'node_modules/.vite',
  test: { testTimeout: 120_000, include: ['tests/**/*.test.ts'] },
});
