import { expect, test, type Locator, type Page } from '@playwright/test';
import { long, meet, state, strict, tap } from './helpers';

/** What the page showed and played at each change, noted by the page itself so that nothing is missed. */
interface Note { t: number; card: string; tray: string; heard: string[]; seq: number; hp: number }

/** Notes are taken once a frame, so what is on the page now is only in them after the next one. A slow device takes a while to get there. */
const notes = (page: Page): Promise<Note[]> => page.evaluate(() => new Promise(ok => requestAnimationFrame(() => ok((window as any).notes))));
const card = (page: Page) => page.locator('.feat');

// The target dies of the spell, or lives and is then attacked in the same step. The call-out needs as much room and time either way.
const ENDS = { kills: [6, 1, 3, 3], 'is blocked': [6, 5, 6, 6], fizzles: [1] };
for (const dice of ['off', 'auto'] as const) for (const [what, rolls] of Object.entries(ENDS)) test(`the computer casts a spell that ${what}, with dice ${dice}`, async ({ page }) => {
  const clean = strict(page, dice), works = what !== 'fizzles';
  await meet(page, { '0-0': [24, 30], '1-0': [24, 22, 1] }, rolls);
  await expect(card(page)).toContainText('Brood Matriarch', { timeout: long(15_000) });
  await expect(card(page)).toContainText('casts it on');
  await expect(card(page)).toContainText(works ? 'It works!' : 'It fizzles', { timeout: long(15_000) });
  // Both units are pointed out while there is something to read.
  await expect(card(page).getByRole('button', { name: 'Continue' })).toBeVisible({ timeout: long(20_000) });
  await expect(page.locator('.role.sign')).toHaveCount(2);
  await expect(page.locator('.role.sign').first()).toBeVisible();
  // Nothing to choose, so there is no box for it.
  await expect(page.locator('.prompt')).toBeHidden();
  const seq = (await state(page)).seq;
  // Nothing covers them. With dice off the camera is the player's own business.
  if (dice === 'auto') await expect.poll(async () => {
    const at = async (l: Locator) => (await l.boundingBox())!, bar = await at(page.locator('.bar')), dock = await at(page.locator('.dock'));
    return Promise.all((await page.locator('.role.sign').all()).map(async l => { const r = await at(l); return r.y >= bar.y + bar.height && r.y + r.height <= dock.y; }));
  }, { timeout: long(4000) }).toEqual([true, true]);
  await page.waitForTimeout(1000);
  await expect(card(page)).toBeVisible();
  expect((await state(page)).seq).toBe(seq);
  // It goes away by itself, and then play goes on.
  await expect(card(page)).toBeHidden({ timeout: long(12_000) });
  const all = await notes(page), first = all.findIndex(n => n.card.includes('casts it on')), told = all.findIndex(n => /works|fizzles/.test(n.card)), end = all.findIndex((n, i) => i > told && !n.card);
  expect(end).toBeGreaterThan(told);
  expect(all[end].t - all.slice(0, end).find(n => n.card.includes('Continue'))!.t).toBeGreaterThan(2400);
  const effect = (n: Note) => n.heard.some(s => /^(spell|bless|curse|fizzle)/.test(s));
  if (dice === 'auto') {
    // First it is only announced, and nobody can tell what will come of it, by eye or by ear.
    expect(told).toBeGreaterThan(first);
    expect(all[told].t - all[first].t).toBeGreaterThan(1200);
    for (const n of all.slice(first, told)) { expect(n.card).toMatch(/Needs \d\+ to work/); expect(n.card + n.tray).not.toMatch(/It works|fizzle/); expect(effect(n)).toBe(false); }
    if (!works) expect(all[told].tray).toContain('which fizzles');
    expect(all[told].heard.some(s => s.startsWith('cast.'))).toBe(true);
  }
  await expect.poll(async () => (await notes(page)).some(effect)).toBe(true);
  clean();
});

test('a spell that is being resisted is marked, and the player can read on at their own pace', async ({ page }) => {
  const clean = strict(page);
  await meet(page, { '0-0': [24, 30, 2], '1-0': [24, 22, 1] }, [6]);
  await expect(page.locator('.prompt')).toContainText('Resist the spell?', { timeout: long(15_000) });
  await expect.poll(async () => (await page.locator('.role.sign.wait').allTextContents()).sort()).toEqual(['Casting', 'Target']);
  await page.getByRole('button', { name: /^Spend 2/ }).click();
  await expect(card(page)).toContainText('spends 2 to resist');
  await expect(card(page)).toContainText('It works!');
  // A click is enough to go on.
  await card(page).click();
  await expect(card(page)).toBeHidden();
  await expect(page.locator('.role.sign')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).speaker.heard)).toEqual(expect.arrayContaining(['ward']));
  clean();
});

test('your own spell is told while you may already act, and your next step puts it away', async ({ page }) => {
  const clean = strict(page);
  await meet(page, { '0-0': [24, 30, 6], '0-1': [28, 30], '1-0': [24, 14] }, [6], 0, 'hotseat');
  await tap(page, 24, 30);
  await page.getByRole('button', { name: /^Hold/ }).click();
  await page.locator('[data-act=spell]:not([disabled])').first().click();
  if (await page.locator('[data-act=pick][aria-pressed=true]').count() === 0) await page.locator('[data-act=pick]').first().click();
  await page.locator('[data-act=cast]').click();
  await expect(card(page)).toContainText('It works!');
  await page.locator('[data-act=end]').click();
  await expect(card(page)).toBeHidden();
  clean();
});

for (const dice of ['off', 'auto'] as const) test(`the computer heals a unit, with dice ${dice}`, async ({ page }) => {
  const clean = strict(page, dice);
  // It has nobody to fight, and has lost 2 wounds itself.
  await meet(page, { '0-0': [6, 44], '1-0': [30, 8, 0, 2] }, [3], 1, 'ai', 'hits', { '1-0': 'Mend' });
  await expect(card(page)).toContainText('Mend', { timeout: long(30_000) });
  await expect(card(page)).toContainText('heals itself');
  await expect(card(page)).toContainText('Gets 2 wounds back.');
  await expect(page.locator('.role.sign', { hasText: '+2 wounds' })).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => (window as any).speaker.heard)).toContain('mend');
  clean();
});

test('a special rule is called out once its dice have landed, and not before', async ({ page }) => {
  const clean = strict(page, 'auto');
  await meet(page, { '0-0': [24, 30], '1-0': [24, 20] }, [6, 6, 6, 1, 1, 1, 6, 1, 6], 0, 'ai', 'hits', { '1-0': 'Regeneration' });
  await tap(page, 24, 30);
  await page.getByRole('button', { name: /^Hold/ }).click();
  await page.locator('[data-act=fire]').first().click();
  await expect(card(page)).toContainText('Regeneration', { timeout: long(25_000) });
  await expect(card(page)).toContainText(/ignore/i);
  await expect(page.locator('.role.sign')).not.toHaveCount(0);
  const all = await notes(page), first = all.find(n => n.card.includes('Regeneration'))!;
  expect(first.tray).toMatch(/ignores \d/);
  clean();
});
