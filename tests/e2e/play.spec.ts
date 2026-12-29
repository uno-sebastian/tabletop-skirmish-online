import { expect, test } from '@playwright/test';
import { autoplay, state, strict, tap } from './helpers';

for (const foe of ['official', 'tactical']) test(`beat or lose to the ${foe} AI, resuming halfway`, async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the AI' }).click();
  await page.getByLabel('Opponent').selectOption(foe);
  await page.getByRole('button', { name: 'Start game' }).click();
  await autoplay(page);
  await expect.poll(async () => (await state(page)).round, { timeout: 40_000 }).toBeGreaterThan(0);
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  expect((await state(page)).round).toBeGreaterThan(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wargame.save.v1')!).ai)).toBe(foe);
  await autoplay(page);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: 50_000 });
  clean();
});

test('move and shoot with the mouse', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  // Put two units on a bare board so the clicks are predictable.
  await page.evaluate(() => {
    const g = (window as any).game, s = g.state;
    s.terrain.length = 0; s.phase = 'play'; s.round = 1; s.turn = 0; s.first = 0; s.seq++;
    s.objectives = [{ x: 24, y: 24, owner: null }];
    for (const u of s.units) { u.status = 'reserve'; }
    const put = (id: string, x: number, y: number) => { const u = s.units.find((k: any) => k.id === id); u.status = 'board'; u.models = [{ x, y, w: 0 }]; };
    put('0-0', 24, 30); put('1-0', 24, 12);
    // Any click redraws from the edited state.
    localStorage.setItem('wargame.save.v1', JSON.stringify({ mode: 'hotseat', state: s }));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await tap(page, 24, 30);
  await page.getByRole('button', { name: /^Advance/ }).click();
  await tap(page, 24, 40);
  await expect(page.locator('.error')).toContainText('Out of reach');
  await tap(page, 24, 26);
  await expect(page.locator('.note')).toContainText('4.0"');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.locator('.prompt')).toContainText('shoot with');
  await page.locator('[data-act=fire]').click();
  await expect(page.locator('.log')).toContainText('Master Carbine at Brood Matriarch');
  clean();
});
