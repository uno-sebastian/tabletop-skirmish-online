import { createServer, type AddressInfo } from 'node:net';
import { defineConfig } from '@playwright/test';

/**
 * A free port, so that tests in several worktrees can run at once. Playwright reads this file again in each of its workers,
 * which inherit the environment and so find the same one.
 */
const port = async (name: string) => process.env[name] ??= await new Promise<string>((ok, no) => {
  const s = createServer().on('error', no).listen(0, () => { const { port } = s.address() as AddressInfo; s.close(() => ok(String(port))); });
});
const PAGE = await port('E2E_PORT'), PEER = await port('E2E_PEER_PORT');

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
    baseURL: `http://localhost:${PAGE}`, channel: process.env.E2E_BROWSER ?? 'chrome', trace: 'retain-on-failure', viewport: { width: 1280, height: 800 },
    // The table needs WebGL, which machines without a graphics card only have in software.
    // Voice chat gets a microphone that beeps, and never the real one.
    launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', ...(SOFT ? ['--use-angle=swiftshader'] : [])] },
  },
  webServer: [
    { command: `npx peerjs --port ${PEER} --path /`, url: `http://localhost:${PEER}/`, reuseExistingServer: false },
    { command: `npx vite --port ${PAGE} --strictPort --bypass-lock`, url: `http://localhost:${PAGE}`, env: { VITE_PEER: `localhost:${PEER}` }, reuseExistingServer: false },
  ],
});
