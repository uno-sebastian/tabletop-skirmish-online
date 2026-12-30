import { expect, test } from '@playwright/test';
import { begin, state } from './helpers';

// FIXME: an open dialog blocks clicks on everything outside it, so the note's buttons don't work until it is closed.
test.fixme('an error is told on top of everything, and kept with the game for a report', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  // Nothing to report, so nothing about it.
  await expect(page.locator('footer')).toContainText('Unofficial fan project');
  await expect(page.getByRole('button', { name: /^Problem reports/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  // The welcome is a dialog, which would cover anything that isn't on top as well.
  await expect(page.locator('.intro')).toBeVisible();
  const fail = (text: string) => page.evaluate(t => { setTimeout(() => { throw new Error(t); }); }, text);
  await fail('Boom <img src=x onerror=alert(1)>');
  const note = page.getByRole('alert');
  await expect(note).toContainText('Something went wrong');
  await expect(note).toContainText('Boom <img src=x');
  await expect(note.locator('img')).toHaveCount(0);
  await note.getByRole('button', { name: 'Copy report' }).click();
  await expect(note.getByRole('button', { name: 'Copied' })).toBeVisible();
  const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied).toMatchObject({ error: 'Error: Boom <img src=x onerror=alert(1)>', times: 1, game: { mode: 'hotseat' } });
  expect(copied.game.state).toEqual(await state(page));
  await note.getByRole('button', { name: 'Close' }).click();
  await expect(note).toHaveCount(0);
  // The game goes on.
  await begin(page);
  await expect(page.locator('.intro')).toHaveCount(0);

  await page.goto('/');
  await page.getByRole('button', { name: 'Problem reports (1)' }).click();
  const report = page.locator('.problem');
  await expect(report).toHaveCount(1);
  await expect(report.locator('summary')).toContainText('Boom <img src=x');
  await expect(report.locator('img')).toHaveCount(0);
  const file = page.waitForEvent('download');
  await report.getByRole('button', { name: 'Save as a file' }).click();
  expect((await file).suggestedFilename()).toMatch(/^problem-[\d-]+\.json$/);
  await page.getByRole('button', { name: 'Delete all reports' }).click();
  await expect(report).toHaveCount(0);
  await expect(page.locator('main, #app').first()).toContainText('There are none.');
  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Problem reports/ })).toHaveCount(0);
});
