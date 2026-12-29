import { defineConfig } from 'vitest/config';

// Relative base so the build works at any GitHub Pages path without knowing the repo name.
export default defineConfig({
  base: './',
  // Browser tests run beside your dev server, so they need their own cache.
  cacheDir: process.env.VITE_PEER ? 'node_modules/.vite-e2e' : 'node_modules/.vite',
  test: { testTimeout: 120_000, include: ['tests/**/*.test.ts'] },
});
