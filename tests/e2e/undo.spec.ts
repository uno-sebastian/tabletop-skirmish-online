import { expect, test, type Page } from '@playwright/test';
import { long, state, strict, tap } from './helpers';

/** A match against the AI in round `round`, with one unit a side at these spots. */
async function duel(page: Page, me: [number, number], foe: [number, number], round = 1) {
  await page.evaluate(({ me, foe, round }) => {
    const s = (window as any).game.state;
    Object.assign(s, { seq: s.seq + 1, terrain: [], phase: 'play', round, turn: 0, first: 0, objectives: [{ x: 40, y: 24, owner: null }] });
    for (const u of s.units) {
      const at = u.id === '0-0' ? me : u.id === '1-0' ? foe : null;
      u.status = at ? 'board' : 'dead';
      u.models = at ? [{ x: at[0], y: at[1], w: 0 }] : [];
    }
    localStorage.setItem('wargame.save.v1', JSON.stringify({ mode: 'ai', state: s, ai: 'official' }));
  }, { me, foe, round });
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await page.locator('.table[data-ready]').waitFor();
}
const rush = async (page: Page, from: [number, number], to: [number, number]) => {
  await tap(page, ...from);
  await page.getByRole('button', { name: /^Rush/ }).click();
  await tap(page, ...to);
  await page.getByRole('button', { name: 'Confirm' }).click();
};

test('take moves back against the AI, along with its answer', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the AI' }).click();
  await expect(page.getByLabel('Let me undo my moves')).not.toBeChecked();
  await page.getByLabel('Let me undo my moves').check();
  await page.getByRole('button', { name: 'Start game' }).click();
  await duel(page, [10, 40], [10, 4]);
  const back = page.locator('.tools').getByRole('button', { name: 'Take back' });
  await expect(back).toBeDisabled();
  const start = await state(page), after = async () => { await expect.poll(async () => (await state(page)).round, { timeout: long(10_000) }).toBe(2); await expect(back).toBeEnabled({ timeout: long(10_000) }); };
  await rush(page, [10, 40], [10, 32]);
  await after();
  const first = await state(page);
  await back.click();
  expect(await state(page)).toEqual(start);
  await expect(back).toBeDisabled();
  const where = () => page.evaluate(() => { const p = (window as any).table.minis.get('0-0/0').group.position; return [p.x, p.z]; });
  expect((await where())[1]).toBeCloseTo(40, 1);
  // Also what a reload would bring back.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wargame.save.v1')!).state.seq)).toBe(start.seq);
  // The same move leads to the same game, and the keyboard works too.
  await rush(page, [10, 40], [10, 32]);
  await after();
  expect(await state(page)).toEqual(first);
  await page.keyboard.press('Control+z');
  expect(await state(page)).toEqual(start);
  // Turned off, there is nothing to press, but the game still remembers.
  await rush(page, [10, 40], [10, 32]);
  await after();
  await page.getByRole('button', { name: 'Undo: On' }).click();
  await expect(back).toHaveCount(0);
  await page.keyboard.press('Control+z');
  expect((await state(page)).round).toBe(2);
  await page.getByRole('button', { name: 'Undo: Off' }).click();
  await back.click();
  expect(await state(page)).toEqual(start);
  clean();
});

for (const dice of ['off', 'auto'] as const) test(`take back a shot that won the match, with dice ${dice}`, async ({ page }) => {
  const clean = strict(page, dice);
  await page.addInitScript(() => localStorage.setItem('wargame.undo', 'on'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the AI' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.evaluate(() => {
    const s = (window as any).game.state;
    Object.assign(s.units.find((u: any) => u.id === '1-0').def, { tough: 1, defense: 6, rules: [] });
    s.units.find((u: any) => u.id === '0-0').def.weapons.forEach((w: any) => { w.attacks = 14; });
  });
  await duel(page, [24, 30], [24, 16]);
  await tap(page, 24, 30);
  await page.getByRole('button', { name: /^Hold/ }).click();
  await page.locator('[data-act=fire]').first().click();
  const end = page.locator('.finale');
  // The slide for the loss can be clicked away.
  await expect(async () => {
    const slide = page.locator('.banner.holds .fall');
    if (await slide.isVisible()) await slide.click({ force: true, timeout: 500 });
    await expect(end).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: long(40_000) });
  await end.getByRole('button', { name: 'Take back last move' }).click();
  await expect(end).toHaveCount(0);
  const s = await state(page);
  expect(s.phase).toBe('play');
  expect(s.active.stage).toBe('shoot');
  expect(s.units.find((u: any) => u.id === '1-0').status).toBe('board');
  await expect(page.locator('[data-act=fire]').first()).toBeVisible();
  // The enemy is standing again, and no late slide or ending shows up.
  await expect.poll(() => page.evaluate(() => (window as any).table.minis.get('1-0/0').dying)).toBeFalsy();
  await page.waitForTimeout(1500);
  await expect(page.locator('.banner')).toBeHidden();
  await expect(end).toHaveCount(0);
  // One more step: before the unit was activated.
  await page.locator('.tools').getByRole('button', { name: 'Take back' }).click();
  expect((await state(page)).active).toBeNull();
  clean();
});

test('no undo with two players', async ({ page }) => {
  const clean = strict(page);
  await page.addInitScript(() => localStorage.setItem('wargame.undo', 'on'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await expect(page.getByLabel('Let me undo my moves')).toHaveCount(0);
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.locator('.tools [data-act=measure]')).toBeVisible();
  await expect(page.locator('[data-act=undo], [data-act=practice]')).toHaveCount(0);
  clean();
});

test('the computer is seen to think: words, then a doodle, then its hum, then it calls out, and only then does it act', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the AI' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await duel(page, [10, 40], [10, 4]);
  // Notes when each thing first happens.
  await page.evaluate(() => {
    const w = window as any, t: Record<string, number> = w.times = {}, el = document.querySelector('.ponder')!, seq = w.game.state.seq;
    const note = (k: string, on: boolean) => { if (on) t[k] ??= performance.now(); };
    const look = () => {
      note('words', !el.hasAttribute('hidden')); note('face', el.classList.contains('face')); note('arm', el.classList.contains('hum'));
      note('sound', w.speaker.heard.includes('hum')); note('act', w.game.state.seq > seq + 1); note('gone', !!t.words && el.hasAttribute('hidden'));
      note('cry', el.classList.contains('cry')); note('voice', w.speaker.heard.some((s: string) => s.startsWith('cry.')));
    };
    // At once when the bubble changes, as a slow machine may not draw for a while. The rest is only seen from frame to frame.
    new MutationObserver(look).observe(el, { attributes: true });
    const frame = () => { look(); requestAnimationFrame(frame); };
    frame();
  });
  await expect(page.locator('.ponder')).toBeHidden();
  await rush(page, [10, 40], [10, 32]);
  await expect(page.locator('.ponder')).toContainText('Computer is thinking');
  await expect.poll(() => page.evaluate(() => Object.keys((window as any).times).length), { timeout: long(10_000) }).toBe(8);
  const t = await page.evaluate(() => (window as any).times);
  // Timers may be late, so only the order and rough gaps are certain.
  expect(t.face - t.words).toBeGreaterThan(350);
  expect(t.arm - t.face).toBeGreaterThan(350);
  expect(Math.abs(t.sound - t.arm)).toBeLessThan(200);
  expect(t.act - t.arm).toBeGreaterThan(700);
  expect(t.cry - t.arm).toBeGreaterThan(700);
  expect(Math.abs(t.voice - t.cry)).toBeLessThan(200);
  // It calls out first, and is still there when it starts to act.
  expect(t.act - t.cry).toBeGreaterThan(300);
  expect(t.gone).toBeGreaterThan(t.act);
  clean();
});
