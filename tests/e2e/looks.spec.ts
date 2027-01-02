import { expect, test } from '@playwright/test';
import { hold, long, meet, scene, spot, state, strict, sweep, tap } from './helpers';

test('choose colors, which swap when they clash and stay for the next game', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the AI' }).click();
  const mine = page.locator('.p0 .colors'), theirs = page.locator('.p1 .colors');
  await expect(mine.getByRole('radio')).toHaveCount(9);
  await expect(mine.getByRole('radio', { name: 'Blue' })).toBeChecked();
  await expect(theirs.getByRole('radio', { name: 'Red' })).toBeChecked();
  await mine.getByTitle('Red').click();
  await expect(theirs.getByRole('radio', { name: 'Blue' })).toBeChecked();
  await mine.getByTitle('Green').click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.locator('.corner.p0')).toHaveCSS('background-color', 'rgb(47, 122, 58)');
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await expect(page.locator('.side.p0 b')).toHaveCSS('background-color', 'rgb(47, 122, 58)');
  await expect(page.locator('.side.p1 b')).toHaveCSS('background-color', 'rgb(34, 102, 180)');
  clean();
});

for (const dice of ['off', 'auto'] as const) test(`a confirmed move is walked from the start, and then the unit is marked as done, with dice ${dice}`, async ({ page }) => {
  const clean = strict(page, dice);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [24, 40], '1-0': [6, 4] });
  await expect(page.locator('.tag .tick')).toHaveCount(0);
  await tap(page, 24, 40);
  await expect.poll(() => page.evaluate(() => (window as any).speaker.heard)).toContain('select');
  await page.getByRole('button', { name: /^Rush/ }).click();
  await tap(page, 24, 30);
  await page.evaluate(() => (window as any).table.settled());
  // Watches where the unit is in each frame from here on.
  await page.evaluate(() => {
    const w = window as any;
    w.track = [];
    const look = () => { w.track.push(w.table.minis.get('0-0/0').group.position.z); requestAnimationFrame(look); };
    look();
    w.speaker.heard.length = 0;
  });
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.locator('.tag .tick')).toHaveCount(1, { timeout: long(10_000) });
  await page.evaluate(() => (window as any).table.settled());
  const track: number[] = await page.evaluate(() => (window as any).track), end = (await state(page)).units[0].models[0].y;
  expect(Math.max(...track)).toBeGreaterThan(38);
  expect(track.at(-1)).toBeCloseTo(end, 1);
  // It passes through the middle rather than jumping there.
  expect(track.filter(z => z > end + 1 && z < 39).length).toBeGreaterThan(2);
  expect(await page.evaluate(() => (window as any).speaker.heard)).toEqual(expect.arrayContaining(['step.ground', 'thonk.ground']));
  expect((await spot(page, 24, end)).y).toBeGreaterThan(0);
  clean();
});

test('sound levels in the settings: sliders for each kind of sound, which are kept', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [24, 30], '1-0': [24, 12] });
  const box = page.locator('.settings-box .levels'), dice = box.getByLabel('Dice throws');
  const open = async () => { await page.getByRole('button', { name: 'Settings', exact: true }).click(); await expect(dice).toBeHidden(); await box.getByText('Sound levels').click(); };
  await open();
  await expect(box.getByRole('slider')).toHaveCount(30);
  const heard = () => page.evaluate(() => (window as any).speaker.heard as string[]);
  await expect.poll(() => page.evaluate(() => (window as any).speaker.on)).toBe(true);
  await dice.fill('50');
  await expect(box.locator('label', { hasText: 'Dice throws' }).locator('output')).toHaveText('50%');
  await expect.poll(heard).toContain('die.felt');
  await box.getByLabel('Placement thud').fill('0');
  expect(await heard()).not.toContain('thonk.ground');
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await open();
  await expect(dice).toHaveValue('50');
  // How loud everything is has nothing to do with it.
  await page.getByRole('slider', { name: 'Volume', exact: true }).fill('80');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/levels.png` });
  await box.getByRole('button', { name: 'Reset all to 100%' }).click();
  await expect(box.getByLabel('Placement thud')).toHaveValue('100');
  await expect(box.locator('label', { hasText: 'Dice throws' }).locator('output')).toHaveText('100%');
  expect(await page.evaluate(() => ['all', 'dice'].map(g => (window as any).speaker.level(g)))).toEqual([0.8, 1]);
  await box.getByRole('slider').first().press('Escape');
  await expect(box).toBeHidden();
  clean();
});

test('resting on a unit, or on a button for one, shows what it can do', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [24, 30], '1-0': [24, 14] });
  const card = page.locator('.peek'), over = async (x: number, y: number) => { const p = await spot(page, x, y); await page.mouse.move(p.x, p.y); };
  // Any unit, with nothing selected.
  await over(24, 30);
  await expect(card).toContainText('Warden Captain');
  await expect(card).toContainText('Master Carbine');
  await over(24, 14);
  await expect(card).toContainText('Brood Matriarch');
  await expect(card.locator('.powers dt').first()).toBeVisible();
  await expect(card).not.toContainText('from Warden Captain');
  await over(10, 22); // The card is on the other side.
  await expect(card).toBeHidden();
  // An enemy to shoot at: on the table, and on its button.
  await tap(page, 24, 30);
  await hold(page);
  await over(24, 14);
  await expect(card).toContainText('from Warden Captain, in sight');
  const target = page.locator('[data-act=fire]').first();
  // Its wounds are the number in its label, and are not spelled out again.
  await expect(target.locator('.unit i')).toHaveText(/^\d+$/);
  await expect(target).not.toContainText('wounds left');
  await expect(page.locator('.prompt')).not.toContainText('about');
  await target.hover();
  // Beside the choices, not over the other buttons or the table's near edge.
  await expect.poll(async () => {
    const [a, b] = [await card.boundingBox(), await page.locator('.prompt').boundingBox()];
    return !!a && !!b && a.x >= b.x + b.width && a.x < b.x + b.width + 40;
  }).toBe(true);
  await expect(card).toContainText('Brood Matriarch');
  // The way there leads over other things, but the card waits, and its words can be looked up.
  const word = card.locator('.stats .term').first(), box = page.locator('.gloss');
  const from = (await target.boundingBox())!, to = (await word.boundingBox())!;
  await sweep(page, { x: from.x + from.width / 2, y: from.y + from.height / 2 }, { x: to.x + 5, y: to.y + 5 });
  await expect(box).toHaveCount(1);
  await page.waitForTimeout(900);
  await expect(card).toContainText('Brood Matriarch');
  // The same on the way into the box, and in it.
  await box.hover();
  await page.waitForTimeout(900);
  await expect(box).toHaveCount(1);
  await expect(card).toBeVisible();
  await page.mouse.move(640, 5);
  await expect(card).toBeHidden();
  await expect(box).toHaveCount(0);
  // Also from a unit on the table.
  await over(24, 14);
  await expect(card).toContainText('Brood Matriarch');
  await card.locator('.stats .term').last().hover();
  await expect(box).toHaveCount(1);
  await page.waitForTimeout(900);
  await expect(card).toBeVisible();
  await target.hover();
  await target.click();
  await expect(card).toBeHidden();
  clean();
});

test('a unit looks the same everywhere: health on its color, its name, and a letter for twins', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [24, 30], '1-0': [24, 14], '1-1': [18, 18], '1-2': [30, 18] });
  const twins = (await state(page)).units.filter((u: any) => u.def.name.startsWith('Skitterlings'));
  expect(twins.map((u: any) => u.def.name)).toEqual(['Skitterlings α', 'Skitterlings β']);
  for (const u of twins) await expect(page.locator('.tag.p1', { hasText: u.def.name })).toHaveText(/^1Skitterlings/);
  await tap(page, 24, 30);
  await hold(page);
  const fire = page.locator('[data-act=fire]'), label = (n: string) => fire.locator('.unit.p1', { hasText: n });
  await expect(label('Skitterlings α').locator('i')).toHaveText('1');
  await expect(label('Skitterlings β')).toHaveCount(1);
  await expect(label('Skitterlings β').locator('i')).toHaveCSS('background-color', 'rgb(184, 58, 38)');
  await expect(label('Brood Matriarch').locator('b')).toHaveText('Brood Matriarch');
  await label('Skitterlings β').hover();
  await expect(page.locator('.peek h3 .unit')).toHaveText('1Skitterlings β');
  // The log says which one too.
  await label('Skitterlings β').click();
  await expect(page.locator('.log')).toContainText('at Skitterlings β,');
  await page.locator('[data-act=tab][data-id=units]').click();
  await expect(page.locator('.roster .unit', { hasText: 'Skitterlings α' })).toHaveCount(1);
  clean();
});

test('settings open over the menu and the game, count at once and are kept', async ({ page }) => {
  const clean = strict(page, 'throw'), box = page.locator('.settings-box'), shot = (n: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null);
  await page.goto('/');
  // Grey, unlike the line over the games.
  const line = (s: string) => page.locator(s).evaluate(e => getComputedStyle(e).borderTopColor);
  expect(await line('.menu .settings')).toBe('rgb(122, 130, 142)');
  await shot('menu');
  await page.getByRole('button', { name: 'Change settings' }).click();
  await expect(box.locator('.dice-size output')).toHaveText('Normal, 16 mm');
  await box.getByRole('button', { name: 'Mini' }).click();
  await expect(box.locator('.dice-size output')).toHaveText('Mini, 12 mm');
  await box.getByLabel('Your name').fill('Zed');
  await box.getByTitle('Green').click();
  await shot('settings-menu');
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await meet(page, { '0-0': [24, 30], '1-0': [24, 20] }, [], 0);
  await expect(page.locator('.side.p0 b')).toHaveCSS('background-color', 'rgb(47, 122, 58)');
  const size = () => page.evaluate(() => (window as any).tray.dice[0].scale.x as number);
  await page.evaluate(() => { void (window as any).tray.roll({ p: 0, dice: [5, 3, 6], need: 4, who: 'You roll', why: 'A test', text: 'A test', key: [9999, 1] }, true); });
  await expect.poll(size).toBeCloseTo(0.75, 2);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(box.getByLabel('Your name')).toHaveCount(0);
  // Dice that wait to be thrown change right away.
  await box.getByRole('slider', { name: /Dice size/ }).press('End');
  await expect(box.locator('.dice-size output')).toHaveText('Jumbo, 50 mm');
  await expect.poll(size).toBeCloseTo(3.125, 2);
  await shot('settings-game');
  await box.getByText('Less motion').click();
  await expect(page.locator('html')).toHaveClass(/calm/);
  await box.getByText('Less motion').click();
  await box.getByRole('checkbox', { name: /^Sound/ }).uncheck();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await expect(page.getByRole('button', { name: 'Mute sound' })).toHaveAttribute('aria-pressed', 'true');
  await shot('jumbo');
  // Now and then a die ends up tilted, and has to be thrown again.
  await expect.poll(async () => {
    const stage = await page.evaluate(() => (window as any).tray.now?.stage ?? 'over');
    if (stage === 'hand') await page.getByRole('button', { name: 'Throw for me' }).click();
    return stage;
  }, { timeout: long(25_000) }).toMatch(/sort|read|told|over/);
  await page.waitForTimeout(900);
  await shot('jumbo-sorted');
  expect(await page.evaluate(() => ['dice', 'sound', 'player'].map(k => localStorage.getItem(`wargame.${k}`)).slice(0, 2))).toEqual(['50', 'off']);
  clean();
});

test('health, spell tokens and the checkmark say what they are under the pointer', async ({ page }) => {
  const clean = strict(page);
  await meet(page, { '0-0': [24, 30, 2], '0-1': [14, 30], '1-0': [24, 14] }, [], 0, 'hotseat');
  const tip = page.locator('.tip'), tag = page.locator('.tag.p0', { has: page.locator('.orbs s:not(.none)') });
  const over = async (l: ReturnType<typeof page.locator>) => { const b = (await l.boundingBox())!; await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); };
  await page.evaluate(() => (window as any).table.settled());
  await over(tag.locator('i'));
  await expect(tip).toHaveText(/^Health \d+ of \d+ wounds left$/);
  await over(tag.locator('.orbs'));
  await expect(tip).toHaveText('Spell tokens 2 of 6, to spend on spells');
  await page.mouse.move(640, 5);
  await expect(tip).toBeHidden();
  await page.evaluate(() => (window as any).game.send({ t: 'activate', unit: '0-1', action: 'rush', to: { x: 14, y: 32 } }));
  await expect(page.locator('.tag .tick')).toHaveCount(1);
  await page.evaluate(() => (window as any).table.settled());
  await over(page.locator('.tag .tick'));
  await expect(tip).toHaveText('Turn done Has acted this round');
  // The same in the list of units and on buttons.
  if (await page.locator('.show-panel').isVisible()) await page.locator('.show-panel').click();
  await page.getByRole('button', { name: 'Units' }).click();
  await over(page.locator('.roster .unit i').first());
  await expect(tip).toContainText('Health');
  await over(page.locator('.roster .tick'));
  await expect(tip).toContainText('Turn done');
  await page.mouse.move(640, 5);
  await expect(tip).toBeHidden();
  clean();
});

test('a marker lies under whoever stands on it and turns its flag away, and a little flag says who is in range', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  // The objective is at 24, 24.
  await scene(page, { '0-0': [24, 29], '1-0': [6, 4] });
  const look = () => page.evaluate(() => {
    const t = (window as any).table, m = t.minis.get('0-0/0'), f = t.flags[0], a = m.group.position, b = f.group.position, r = f.group.rotation.y, side = t.side ? 0.6 : -0.6;
    const ring = t.tokens.children[0].geometry; ring.computeBoundingBox();
    const box = ring.boundingBox;
    return { x: a.x, y: a.y, z: a.z, r: m.r, flag: [b.x, b.z], pole: Math.hypot(b.x + side * Math.sin(r) - a.x, b.z + side * Math.cos(r) - a.z), turn: r, ring: [(box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2] };
  });
  const sign = page.locator('.tag .pennant'), tip = page.locator('.tip'), home = { flag: [24, 24], turn: 0 };
  const same = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 1));
  await page.evaluate(() => (window as any).table.settled());
  await expect(sign).toHaveCount(0);
  expect(await look()).toMatchObject(home);

  // In the hand it passes over the marker, which doesn't care. The little flag comes and goes with the distance.
  const from = await spot(page, 24, 29), to = await spot(page, 24, 23.6), near = await spot(page, 24, 27);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(near.x, near.y, { steps: 5 });
  await expect(sign).toHaveCount(1);
  await page.mouse.move(from.x, from.y + 12, { steps: 5 });
  await expect(sign).toHaveCount(0);
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await expect(sign).toHaveCount(1);
  await expect.poll(async () => (await look()).y).toBeCloseTo(0.7, 2);
  expect(await look()).toMatchObject(home);

  // Set down, it stands on the marker, and the flag is out of its way. What counts as in range stays where it was.
  await page.mouse.up();
  await expect.poll(async () => { const l = await look(); return l.y > 0.05 && l.y < 0.2 && l.pole >= l.r; }).toBe(true);
  await page.evaluate(() => (window as any).table.settled());
  same((await look()).ring, [24, 24]);
  await expect(sign).toHaveCount(1);
  const b = (await sign.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await expect(tip).toHaveText(/^In range of objective 1 Within 3", so it counts/);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.locator('.tag .tick')).toHaveCount(1, { timeout: long(10_000) });
  // The little flag stands between the name and the checkmark.
  expect(await page.locator('.tag', { has: page.locator('.tick') }).evaluate(e => [...e.children].map(c => c.getAttribute('class') ?? c.tagName))).toEqual(['I', 'B', 'pennant', 'tick']);
  expect((await state(page)).objectives[0]).toMatchObject({ x: 24, y: 24 });

  // Once it has gone, the marker lies as before.
  await page.evaluate(() => { const w = window as any, s = w.game.state, n = structuredClone(s); n.units.find((u: any) => u.id === '0-0').models[0].y = 32; w.table.sync(n, w.table.view.marks); });
  await expect.poll(async () => { const l = await look(); return [...l.flag, l.turn].map(v => Math.round(v * 20) / 20 || 0); }, { timeout: long(8_000) }).toEqual([24, 24, 0]);
  await expect(sign).toHaveCount(0);
  clean();
});

test('a unit is carried over rubble as if it was not there, and then stands on the stones', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [10, 35], '1-0': [6, 4] }, [{ kind: 'rubble', x: 10, y: 32, hw: 2, hh: 2, round: false }]);
  const look = () => page.evaluate(() => { const m = (window as any).table.minis.get('0-0/0'), g = m.group; return { y: g.position.y, goal: m.goal.y, lean: Math.hypot(g.rotation.x, g.rotation.z) }; });
  const from = await spot(page, 10, 35), to = await spot(page, 10, 32);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await expect.poll(look).toEqual({ y: 0.7, goal: 0.7, lean: 0 });
  await page.mouse.up();
  await expect.poll(async () => { const l = await look(); return l.goal > 0.05 && l.goal < 0.45 && Math.abs(l.y - l.goal) < 0.001 && l.lean < 0.25; }).toBe(true);
  clean();
});

test('a unit can stand in woods: only the plants in its way are lifted off the disk, and they come back', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [10, 35], '1-0': [30, 20] }, ['', 'pine', 'shrubs'].map((art, i) => ({ kind: 'woods', x: 10 + i * 10, y: i ? 20 : 31, hw: 2.5, hh: 2.5, round: true, h: 0, ...(art ? { art } : {}) })));
  /** How many plants of each wood are gone, or on their way. */
  const gone = () => page.evaluate(() => [...(window as any).table.scenery.flora.values()].map((l: any[]) => l.filter(p => p.away > 0).length));
  const all: number[] = await page.evaluate(() => [...(window as any).table.scenery.flora.values()].map((l: any[]) => l.length));
  // The enemy stands among the shrubs already. None of the others are touched.
  const [a, b, c] = await gone();
  expect([a, b]).toEqual([0, 0]);
  expect(c).toBeGreaterThan(0);
  expect(c).toBeLessThan(all[2]);
  const from = await spot(page, 10, 35), to = await spot(page, 10, 31);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await expect.poll(() => page.evaluate(() => (window as any).table.minis.get('0-0/0').goal.y)).toBeCloseTo(0.7, 1);
  expect((await gone())[0]).toBe(0);
  await page.mouse.up();
  await expect.poll(async () => (await gone())[0]).toBeGreaterThan(0);
  expect((await gone())[0]).toBeLessThan(all[0]);
  // Nothing that is left touches the unit, and dice can't hit what is gone.
  const left = await page.evaluate(() => {
    const t = (window as any).table, m = t.minis.get('0-0/0'), plants: any[] = t.scenery.flora.get(0);
    return { near: Math.min(...plants.filter(p => !p.goal).map(p => Math.hypot(p.x - m.goal.x, p.z - m.goal.z))) - m.r, props: t.scenery.props().filter((p: any) => p.key.startsWith('t0.') && p.gone()).length };
  });
  expect(left.near).toBeGreaterThan(0);
  expect(left.props).toBe(0);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => (await state(page)).units[0].models[0].y).toBeLessThan(32);
  await page.evaluate(() => (window as any).table.settled());
  expect((await gone())[0]).toBeGreaterThan(0);
  await page.evaluate(() => { const w = window as any, n = structuredClone(w.game.state); n.units.find((u: any) => u.id === '0-0').models[0].y = 40; w.table.sync(n, w.table.view.marks); });
  await expect.poll(async () => (await gone())[0], { timeout: long(8_000) }).toBe(0);
  clean();
});
