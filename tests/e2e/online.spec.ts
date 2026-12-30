import { expect, test, type Browser, type Page } from '@playwright/test';
import { autoplay, begin, long, state, strict } from './helpers';

/** Two separate browsers' worth of storage, over real WebRTC, with a local matchmaking server. */
async function table(browser: Browser) {
  const host = await (await browser.newContext()).newPage(), guest = await (await browser.newContext()).newPage();
  const checks = [strict(host), strict(guest)];
  await host.goto('/');
  await host.getByRole('button', { name: 'Host a game' }).click();
  await host.getByLabel('Your name').fill('Hal');
  await host.locator('.maps label', { hasText: 'Overgrown quarter' }).click();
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
  await expect(guest.locator('.intro')).toContainText('Overgrown quarter');
  await autoplay(host);
  await autoplay(guest);
  await expect(host.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: long(45_000) });
  // The last losses each get their slide first.
  await expect(guest.locator('.finale')).toContainText('The host can start another game', { timeout: long(20_000) });
  // One side's victory is the other's defeat.
  expect([await host.locator('.finale h2').textContent(), await guest.locator('.finale h2').textContent()].sort().join()).toMatch(/^(Defeat,Victory|A draw,A draw)$/);
  const [a, b] = [await state(host), await state(guest)];
  expect({ ...b, rng: 0 }).toEqual({ ...a, rng: 0 });
  await host.evaluate(() => clearInterval((window as any).bot));
  await guest.evaluate(() => clearInterval((window as any).bot));
  await host.getByRole('button', { name: 'Play again' }).click();
  await expect.poll(async () => (await state(guest)).phase).toBe('objectives');
  // The same map again.
  expect((await state(guest)).map).toBe('quarter');
  expect((await state(guest)).terrain).toEqual(b.terrain);
  clean();
});

test('leaving ends the game for the other player', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser);
  await join(guest, code);
  await begin(host);
  await host.getByRole('button', { name: 'Leave' }).click();
  await expect(host.locator('.sure')).toContainText('end for both players');
  await host.getByRole('button', { name: 'Keep playing' }).click();
  await expect(host.locator('.sure')).toHaveCount(0);
  await host.getByRole('button', { name: 'Leave' }).click();
  await host.getByRole('button', { name: 'Leave the match' }).click();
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
  await expect(page.locator('.error')).toContainText('No game found', { timeout: long(15_000) });
});
