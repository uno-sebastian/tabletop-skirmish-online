import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { scene, strict, tap } from './helpers';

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

test('give a unit an aura, pick who else gets its rule, and see it on them in a match', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Teams' }).click();
  await page.getByRole('button', { name: 'New team' }).click();
  await page.getByLabel('Team name').fill('Choir');
  for (const [i, n] of ['Leader', 'Guard', 'Scouts'].entries()) {
    await page.getByRole('button', { name: 'Add unit' }).click();
    await page.locator(`[data-f="${i}.name"]`).fill(n);
  }
  await page.locator('[data-f="0.rules"]').fill('Stealth Aura');
  await expect(page.locator('[data-err="0.rules"]')).toContainText('Auras have their own button');
  await page.locator('[data-f="0.rules"]').fill('');
  await page.locator('[data-ed="addr"][data-i="0"]').click();
  await page.locator('[data-f="0.aura.0.n"]').selectOption('Evasive');
  const price = () => page.locator('[data-sug="2"]').textContent(), before = Number(await price());
  await page.locator('[data-f="0.aura.0.0"]').selectOption({ label: '3. Scouts' });
  await expect.poll(async () => Number(await price())).toBeGreaterThan(before);
  // A new name shows in the lists of the others too.
  await page.locator('[data-f="2.name"]').fill('Rangers');
  await expect(page.locator('[data-f="0.aura.0.0"] option:checked')).toHaveText('3. Rangers');
  await page.getByRole('button', { name: 'Save team' }).click();

  await page.reload();
  await page.getByRole('button', { name: 'Teams' }).click();
  const team = page.locator('.team', { hasText: 'Choir' });
  await team.locator('summary').first().click();
  await expect(team.locator('.card').first()).toContainText('Evasive Aura');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.locator('#t0').selectOption({ label: await page.locator('#t0 option', { hasText: 'Choir' }).textContent() as string });
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [10, 10], '0-1': [20, 10], '0-2': [30, 10], '1-0': [24, 40] });
  const card = page.locator('.detail .card');
  await tap(page, 30, 10);
  await expect(card).toContainText('Rangers');
  await expect(card).toContainText('Evasive from an aura');
  await tap(page, 20, 10);
  await expect(card).toContainText('Guard');
  await expect(card).not.toContainText('aura');
  clean();
});

test('write spells for a Caster and keep them', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Teams' }).click();
  await page.getByRole('button', { name: 'New team' }).click();
  await page.getByLabel('Team name').fill('Hex Club');
  await page.getByRole('button', { name: 'Add unit' }).click();
  await expect(page.getByText('Your Casters will use')).toHaveCount(0);
  await page.locator('[data-f="0.rules"]').fill('Hero, Caster(2)');
  await page.locator('[data-f="0.rules"]').blur();
  await page.getByRole('button', { name: 'Start from the common spells' }).click();
  await page.locator('[data-f="spell.0.name"]').fill('<i>Hex</i>');
  await page.locator('[data-f="spell.0.kind"]').selectOption('curse');
  await page.locator('[data-f="spell.0.gives"]').selectOption('Slow');
  await page.locator('[data-f="spell.0.targets"]').fill('2');
  const count = await page.locator('[data-ed="dels"]').count();
  await page.locator('[data-ed="dels"]').last().click();
  await page.getByRole('button', { name: 'Save team' }).click();

  await page.reload();
  await page.getByRole('button', { name: 'Teams' }).click();
  const team = page.locator('.team', { hasText: 'Hex Club' });
  await team.locator('summary').first().click();
  await team.getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('[data-f="spell.0.name"]')).toHaveValue('<i>Hex</i>');
  await expect(page.locator('[data-f="spell.0.kind"]')).toHaveValue('curse');
  await expect(page.locator('[data-f="spell.0.gives"]')).toHaveValue('Slow');
  await expect(page.locator('[data-f="spell.0.targets"]')).toHaveValue('2');
  await expect(page.locator('[data-ed="dels"]')).toHaveCount(count - 1);
  clean();
});
