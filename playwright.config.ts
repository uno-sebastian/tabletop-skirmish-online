import { defineConfig } from '@playwright/test';

// Uses an installed browser, so nothing is downloaded. Set E2E_BROWSER=msedge to use Edge.
// E2E_SOFT=1 draws without the graphics card, as CI machines do.
const CI = !!process.env.CI, SOFT = CI || !!process.env.E2E_SOFT;
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: CI ? 1 : 4,
  // CI machines draw the table without a graphics card, which is several times slower.
  timeout: CI ? 300_000 : 60_000,
  expect: { timeout: CI ? 20_000 : 5_000 },
  use: {
    baseURL: 'http://localhost:5199', channel: process.env.E2E_BROWSER ?? 'chrome', trace: 'retain-on-failure', viewport: { width: 1280, height: 800 },
    // The table needs WebGL, which machines without a graphics card only have in software.
    launchOptions: { args: ['--enable-unsafe-swiftshader', ...(SOFT ? ['--use-angle=swiftshader'] : [])] },
  },
  webServer: [
    { command: 'npx peerjs --port 9100 --path /', url: 'http://localhost:9100/', reuseExistingServer: false },
    { command: 'npx vite --port 5199 --strictPort --bypass-lock', url: 'http://localhost:5199', env: { VITE_PEER: 'localhost:9100' }, reuseExistingServer: false },
  ],
});
