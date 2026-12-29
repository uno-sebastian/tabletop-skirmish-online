import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { strict } from './helpers';

test('build a team, keep it after a reload, export, delete, import and play it', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Teams' }).click();
  await page.getByRole('button', { name: 'New team' }).click();
  await page.getByRole('button', { name: 'Save team' }).click();
  await expect(page.locator('[data-err=save]')).toContainText('Add at least one unit');

  await page.getByLabel('Team name').fill('<b>Test</b> Squad');
  await page.getByRole('button', { name: 'Add unit' }).click();
  await page.locator('[data-f="0.name"]').fill('Guard');
  await page.locator('[data-f="0.rules"]').fill('Fearless, Nonsense');
  await expect(page.locator('[data-err="0.rules"]')).toContainText('Nonsense');
  await expect(page.locator('[data-f="0.0.count"]')).toHaveCount(0);
  await page.locator('[data-f="0.models"]').fill('3');
  await page.locator('[data-f="0.models"]').blur();
  await expect(page.locator('[data-f="0.0.count"]')).toHaveValue('3');
  await page.locator('[data-f="0.0.rules"]').fill('AP(1), Rending');
  const hint = await page.locator('[data-sug="0"]').textContent();
  await page.getByRole('button', { name: /Suggest points/ }).click();
  await expect(page.locator('[data-f="0.points"]')).toHaveValue(hint!);

  await page.locator('[data-f="0.quality"]').fill('9');
  await page.getByRole('button', { name: 'Save team' }).click();
  await expect(page.locator('.editor')).toBeVisible(); // Refused.
  await page.locator('[data-f="0.quality"]').fill('4');
  await page.getByRole('button', { name: 'Save team' }).click();

  await page.reload();
  await page.getByRole('button', { name: 'Teams' }).click();
  const team = page.locator('.team', { hasText: '<b>Test</b> Squad' });
  await team.locator('summary').click();
  await expect(team).toContainText('Fearless');
  await expect(team).toContainText('AP(1), Rending');

  const [file] = await Promise.all([page.waitForEvent('download'), team.getByRole('button', { name: 'Export' }).click()]);
  const json = readFileSync((await file.path())!, 'utf8');
  page.on('dialog', d => d.accept());
  await team.getByRole('button', { name: 'Delete' }).click();
  await expect(team).toHaveCount(0);
  await page.locator('input[type=file]').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"nope":1}') });
  await expect(page.locator('.error')).toContainText('not a team');
  await page.locator('input[type=file]').setInputFiles({ name: 'team.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  await expect(team).toHaveCount(1);

  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.locator('#t0').selectOption({ label: await page.locator('#t0 option', { hasText: 'Squad' }).textContent() as string });
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.locator('.bar')).toContainText('<b>Test</b> Squad');
  clean();
});
