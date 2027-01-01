import { expect, test, type Page } from '@playwright/test';
import { begin, drag, long, meet, scene, strict, tap } from './helpers';

const heard = (page: Page) => page.evaluate(() => [...(window as any).speaker.heard] as string[]);

test('every sound can be heard, ends, and does not crackle', async ({ page }) => {
  await page.goto('/');
  const all = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const { mixer, perform } = await load('/src/ui/sound/index.ts'), { RECIPES } = await load('/src/ui/sound/recipes.ts');
    await (await load('/src/ui/sound/clip.ts')).loadClip();
    const out: { name: string; peak: number; loud: number; tail: number }[] = [];
    for (const name of Object.keys(RECIPES)) {
      const ctx = new OfflineAudioContext(2, 44100 * 5, 44100);
      perform(ctx, mixer(ctx), name, { whole: true, pitch: 150 }, 0.01);
      const d = (await ctx.startRendering()).getChannelData(0), top = (a: number, b: number) => d.slice(a * 44100, b * 44100).reduce((m, v) => Math.max(m, Number.isFinite(v) ? Math.abs(v) : 99), 0);
      // The loudest tenth of a second.
      let loud = 0;
      for (let i = 0; i + 4410 < d.length; i += 2205) loud = Math.max(loud, Math.sqrt(d.slice(i, i + 4410).reduce((a, v) => a + v * v, 0) / 4410));
      out.push({ name, peak: top(0, 5), loud, tail: top(4.5, 5) });
    }
    return out;
  });
  if (process.env.LEVELS) console.log(all.map(s => `${s.name.padEnd(16)} peak ${s.peak.toFixed(3)} loud ${s.loud.toFixed(4)}`).join('\n'));
  for (const s of all) {
    expect(s.peak, s.name).toBeGreaterThan(0.008);
    expect(s.peak, s.name).toBeLessThan(1);
    expect(s.tail, s.name).toBeLessThan(0.002);
  }
  const loud = (n: string) => all.find(s => s.name === n)!.loud;
  expect(loud('slup')).toBeLessThan(loud('thonk.ground') / 4);
  expect(loud('hum')).toBeLessThan(loud('gun.rifle') / 2);
});

test('hear a unit picked up, set down and shooting, then mute it all', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [24, 30], '1-0': [24, 12], '1-1': [34, 12] });
  await expect.poll(() => page.evaluate(() => (window as any).speaker.on)).toBe(true);
  await drag(page, [24, 30], [24, 26]);
  await expect.poll(() => heard(page)).toEqual(expect.arrayContaining(['slup', 'thonk.ground']));
  await page.getByRole('button', { name: 'Confirm' }).click();
  // Nothing hits. A unit that is hurt may be pushed, and the game would wait for that instead of the next drag.
  await page.evaluate(async () => { const load = (p: string) => import(/* @vite-ignore */ p); (await load('/src/engine/rng.ts')).riggedDice.push(...Array(40).fill(1)); });
  await page.locator('[data-act=fire]').first().click();
  await expect.poll(() => heard(page)).toContain('gun.rifle');
  const mute = page.getByRole('button', { name: 'Mute sound' });
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  const before = (await heard(page)).length;
  await drag(page, [34, 12], [34, 15]);
  await expect(page.locator('.note')).toContainText('Advance');
  expect((await heard(page)).length).toBe(before);
  // Still muted after a reload.
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  expect(await heard(page)).toEqual([]);
  await mute.click();
  await expect.poll(() => page.evaluate(() => (window as any).speaker.on)).toBe(true);
  clean();
});

test('dice rattle and duel aloud, and the AI hums', async ({ page }) => {
  const clean = strict(page, 'auto');
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [24, 20], '1-0': [24, 12] });
  await tap(page, 24, 20);
  await page.getByRole('button', { name: /^Hold/ }).click();
  await page.locator('[data-act=fire]').first().click();
  await expect.poll(() => heard(page), { timeout: long(20_000) }).toEqual(expect.arrayContaining(['die.felt', 'gun.rifle']));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the AI' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await begin(page);
  await page.evaluate(() => {
    const g = (window as any).game;
    // Place objectives until the AI has had a turn.
    (window as any).bot = setInterval(async () => {
      if (g.state.phase !== 'objectives' || g.state.turn !== 0) return;
      const load = (p: string) => import(/* @vite-ignore */ p), { official } = await load('/src/ai/official.ts');
      try { g.send(official.choose(g.state)); } catch { /* Not our turn any more. */ }
    }, 100);
  });
  await expect.poll(() => heard(page), { timeout: long(20_000) }).toEqual(expect.arrayContaining(['hum', 'thonk.ground']));
  clean();
});

test('climbing up goes straight up the wall, rung by rung', async ({ page }) => {
  const clean = strict(page, 'auto');
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [24, 34], '1-0': [6, 4] }, [{ kind: 'high', x: 24, y: 28, hw: 3, hh: 3, round: false, h: 3 }]);
  await tap(page, 24, 34);
  await page.getByRole('button', { name: /^Rush/ }).click();
  await tap(page, 24, 29);
  // Trying out the spot glides the unit there. On a slow device that takes a while, and it is not the climb.
  await page.evaluate(() => (window as any).table.settled());
  await page.evaluate(() => {
    const { table } = window as any, track: number[][] = (window as any).track = [], animate = table.animate.bind(table);
    // Moves in small steps and notes each one. A slow device draws only a few frames of the whole climb.
    table.animate = (dt: number) => {
      const n = Math.max(1, Math.ceil(dt / 0.02));
      for (let i = 0; i < n; i++) { animate(dt / n); const p = table.minis.get('0-0/0').group.position; track.push([p.y, p.z]); }
    };
  });
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => (await heard(page)).filter(s => s === 'climb.wood').length, { timeout: long(15_000) }).toBeGreaterThan(2);
  await page.evaluate(() => (window as any).table.settled());
  const track: number[][] = await page.evaluate(() => (window as any).track), half = track.filter(([y]) => y > 0.8 && y < 2.8);
  expect(half.length).toBeGreaterThan(3);
  // Halfway up it is outside, in one spot.
  const walk = half.filter(([, z]) => z > 30.5), zs = walk.map(([, z]) => z);
  expect(walk.length).toBeGreaterThan(3);
  expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(0.05);
  clean();
});

for (const on of [true, false]) test(`a loss ${on ? 'can come with a scream, once' : 'usually comes without a scream'}`, async ({ page }) => {
  const clean = strict(page, 'auto');
  if (on) await page.addInitScript(() => localStorage.setItem('wargame.test.scream', 'on'));
  await meet(page, { '0-0': [24, 30], '1-1': [24, 20], '1-0': [44, 4] }, [6, 6, 6, 6, 1, 1, 1, 1], 0);
  await expect.poll(() => page.evaluate(() => (window as any).speaker.on)).toBe(true);
  // One hit for each of the four, and none is blocked. The shooter's own rule, Unpredictable Shooter, would first take 9 s to roll for and read.
  await page.evaluate(() => {
    const g = (window as any).game, unit = (id: string) => g.state.units.find((u: any) => u.id === id);
    unit('0-0').def.rules = [];
    unit('0-0').def.quality = 2;
    unit('0-0').def.weapons = [{ name: 'Test Rifle', range: 24, attacks: 4, rules: [{ n: 'AP', v: 6 }] }];
    unit('1-1').def.tough = 1;
    g.send({ t: 'activate', unit: '0-0', action: 'hold' });
    g.send({ t: 'shoot', weapon: 0, target: '1-1' });
  });
  await expect(page.locator('.fall')).toBeVisible({ timeout: long(25_000) });
  // Nothing gives it away before the miniatures break.
  expect(await heard(page)).not.toContain('scream');
  await expect.poll(async () => (await heard(page)).filter(s => s.startsWith('wreck.')).length, { timeout: long(8000) }).toBeGreaterThan(1);
  expect((await heard(page)).filter(s => s === 'scream')).toHaveLength(on ? 1 : 0);
  clean();
});
