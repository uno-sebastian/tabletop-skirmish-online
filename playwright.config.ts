import { defineConfig } from '@playwright/test';

// Uses an installed browser, so nothing is downloaded. Set E2E_BROWSER=msedge to use Edge.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  timeout: 60_000,
  use: { baseURL: 'http://localhost:5199', channel: process.env.E2E_BROWSER ?? 'chrome', trace: 'retain-on-failure' },
  webServer: [
    { command: 'npx peerjs --port 9100 --path /', url: 'http://localhost:9100/', reuseExistingServer: false },
    { command: 'npx vite --port 5199 --strictPort --bypass-lock', url: 'http://localhost:5199', env: { VITE_PEER: 'localhost:9100' }, reuseExistingServer: false },
  ],
});
