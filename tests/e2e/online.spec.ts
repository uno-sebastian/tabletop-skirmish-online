import { expect, test, type Browser, type Page } from '@playwright/test';
import { autoplay, state, strict } from './helpers';

/** Two separate browsers' worth of storage, over real WebRTC, with a local matchmaking server. */
async function table(browser: Browser) {
  const host = await (await browser.newContext()).newPage(), guest = await (await browser.newContext()).newPage();
  const checks = [strict(host), strict(guest)];
  await host.goto('/');
  await host.getByRole('button', { name: 'Host a game' }).click();
  await host.getByLabel('Your name').fill('Hal');
  await host.getByRole('button', { name: 'Get a code' }).click();
  const code = (await host.locator('.code').textContent())!;
  return { host, guest, code, clean: () => checks.forEach(c => c()) };
}
async function join(guest: Page, code: string) {
  await guest.goto(`/#join=${code}`);
  await expect(guest.getByLabel('Game code')).toHaveValue(code);
  await guest.getByLabel('Your name').fill('Gia');
  await guest.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(guest.locator('.bar')).toContainText('Hal');
}

test('host and guest play a whole game and then a rematch', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser);
  await join(guest, code);
  await autoplay(host);
  await autoplay(guest);
  await expect(host.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: 45_000 });
  await expect(guest.locator('.prompt')).toContainText('The host can start another game');
  const [a, b] = [await state(host), await state(guest)];
  expect({ ...b, rng: 0 }).toEqual({ ...a, rng: 0 });
  await host.evaluate(() => clearInterval((window as any).bot));
  await guest.evaluate(() => clearInterval((window as any).bot));
  await host.getByRole('button', { name: 'Play again' }).click();
  await expect.poll(async () => (await state(guest)).phase).toBe('objectives');
  clean();
});

test('leaving ends the game for the other player', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser);
  await join(guest, code);
  host.on('dialog', d => d.accept());
  await host.getByRole('button', { name: 'Leave' }).click();
  await expect(guest.locator('.prompt')).toContainText('The host left the game');
  clean();
});

test('wrong and incomplete codes are explained', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Join a game' }).click();
  await page.getByLabel('Game code').fill('abc');
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(page.locator('.error')).toContainText('6 letters and numbers');
  await page.getByLabel('Game code').fill('zzzzzz');
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  // The matchmaking server waits about 5 seconds before giving up on a code.
  await expect(page.locator('.error')).toContainText('No game found', { timeout: 15_000 });
});
