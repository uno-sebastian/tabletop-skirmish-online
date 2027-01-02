import { expect, test, type Page } from '@playwright/test';
import { autoplay, begin, drag, fling, hold, long, markers, meet, scene, spot, state, stays, strict, sweep, tap, twice } from './helpers';

for (const foe of ['official', 'tactical']) test(`beat or lose to the ${foe} AI, resuming halfway`, async ({ page }) => {
  // The AI takes its time to think, each turn of the match.
  test.setTimeout(long(150_000));
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the AI' }).click();
  await page.getByLabel('Opponent').selectOption(foe);
  await page.getByRole('button', { name: 'Start game' }).click();
  await autoplay(page);
  await expect.poll(async () => (await state(page)).round, { timeout: long(40_000) }).toBeGreaterThan(0);
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  expect((await state(page)).round).toBeGreaterThan(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wargame.save.v1')!).ai)).toBe(foe);
  await autoplay(page);
  const end = page.locator('.finale');
  await expect(end.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: long(100_000) });
  const winner = (await state(page)).winner;
  await expect(end.locator('h2')).toHaveText(winner === 0 ? 'Victory' : winner === 1 ? 'Defeat' : 'A draw');
  // The miniatures turn for a while, here in fast motion. Then nothing is drawn any more, however long this stays open.
  await expect(end.locator('.float canvas')).toBeVisible();
  await page.evaluate(() => {
    const w = window as any, raf = window.requestAnimationFrame, gl = WebGL2RenderingContext.prototype as any;
    window.requestAnimationFrame = f => raf.call(window, t => f(t * 20));
    w.drawn = 0;
    for (const how of ['drawElements', 'drawArrays']) { const draw = gl[how]; gl[how] = function (...a: unknown[]) { w.drawn++; return draw.apply(this, a); }; }
  });
  const drawn = (ms: number) => page.evaluate(async ms => { const w = window as any, was = w.drawn; await new Promise(ok => setTimeout(ok, ms)); return w.drawn - was; }, ms);
  // A machine without a graphics card can take longer than one look for a single picture.
  await expect.poll(() => drawn(300), { timeout: long(5_000) }).toBeGreaterThan(0);
  await expect.poll(() => drawn(500), { timeout: long(15_000) }).toBe(0);
  await end.getByRole('button', { name: 'Look at the table' }).click();
  await expect(end).toHaveCount(0);
  await expect(page.locator('.prompt').getByRole('button', { name: 'Play again' })).toBeVisible();
  clean();
});

test('choose how hard the computer plays, which the saved game remembers', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the AI' }).click();
  const foe = page.getByLabel('Opponent');
  // Easiest first, but the official rules are the default.
  await expect(foe.locator('option').first()).toHaveText('Easy');
  await expect(foe).toHaveValue('official');
  const blurbs = new Set<string>();
  for (const id of ['easy', 'cautious', 'aggressive', 'tactical', 'easy']) {
    await foe.selectOption(id);
    blurbs.add((await page.locator('.foe-blurb').textContent())!);
  }
  expect(blurbs.size).toBe(4);
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('wargame.save.v1')!).ai)).toBe('easy');
  clean();
});

test('the menu remembers the teams, the map and the other choices', async ({ page }) => {
  const clean = strict(page), open = async (name: string) => { await page.goto('/'); await page.getByRole('button', { name }).click(); };
  await open('Play the AI');
  // Both teams are chosen at the same height.
  const top = async (id: string) => (await page.locator(id).boundingBox())!.y;
  expect(Math.abs(await top('#t0') - await top('#t1'))).toBeLessThan(1);
  await page.locator('#t0').selectOption('cinder');
  await page.locator('#t1').selectOption('meridian');
  await page.getByLabel('Opponent').selectOption('official');
  await page.getByLabel('Bonus when tied').check();
  await page.getByLabel('Let me undo my moves').check();
  await page.locator('.maps label', { hasText: 'Pilgrims' }).click();
  await page.locator('.layouts label', { hasText: 'Spec-Ops' }).click();
  // Kept at once, without starting a game.
  await open('Play the AI');
  await expect(page.locator('#t0')).toHaveValue('cinder');
  await expect(page.locator('#t1')).toHaveValue('meridian');
  await expect(page.getByLabel('Bonus when tied')).toBeChecked();
  await expect(page.getByLabel('Bonus when behind')).not.toBeChecked();
  await expect(page.getByLabel('Let me undo my moves')).toBeChecked();
  await expect(page.getByRole('radio', { name: /^Pilgrims/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /^Spec-Ops/ })).toBeChecked();
  await open('Host a game');
  await expect(page.locator('#t0')).toHaveValue('cinder');
  await expect(page.getByRole('radio', { name: /^Pilgrims/ })).toBeChecked();
  // A team or a map that is gone makes way for the usual one.
  await page.evaluate(() => { localStorage.setItem('wargame.team', 'gone'); localStorage.setItem('wargame.map', 'gone'); });
  await open('Single device');
  await expect(page.locator('#t0')).toHaveValue('meridian');
  await expect(page.getByRole('radio', { name: /Random/ })).toBeChecked();
  clean();
});

test('make the official AI harder with the challenge bonuses', async ({ page }) => {
  const clean = strict(page), saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('wargame.save.v1')!).state.challenge);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the AI' }).click();
  const extras = page.getByRole('group', { name: 'Make it harder' }), boxes = extras.getByRole('checkbox');
  await expect(boxes).toHaveCount(4);
  for (const b of await boxes.all()) await expect(b).not.toBeChecked();
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  // They are OPR's rules for its own AI, so no other opponent gets them, even when ticked.
  await page.getByLabel('Opponent').selectOption('tactical');
  await expect(page.getByLabel('Extra activations')).toBeHidden();
  await expect(page.getByLabel('Let me undo my moves')).toBeVisible();
  await page.getByRole('button', { name: 'Start game' }).click();
  expect(await saved()).toBeNull();
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the AI' }).click();
  // The opponent is remembered, and so are the boxes that were ticked.
  await expect(page.getByLabel('Opponent')).toHaveValue('tactical');
  await page.getByLabel('Opponent').selectOption('official');
  await expect(boxes.nth(0)).toBeChecked();
  await expect(boxes.nth(2)).not.toBeChecked();
  for (const name of ['Extra activations', 'Bonus when tied', 'Bonus when behind']) await extras.getByLabel(name).check();
  await page.getByRole('button', { name: 'Start game' }).click();
  expect(await saved()).toEqual({ side: 1, activations: true, tied: true, losing: true, left: 0 });
  // The player holds an objective, so the computer is behind. The first unit to act ends the player's turn, and a 6 is 3 units.
  await page.evaluate(() => {
    const s = (window as any).game.state;
    Object.assign(s, { terrain: [], phase: 'play', round: 2, turn: 0, first: 0, seq: s.seq + 1, objectives: [{ x: 24, y: 40, owner: 0 }] });
    s.units.forEach((u: any) => {
      const n = +u.id.split('-')[1];
      u.status = n < 4 ? 'board' : 'dead';
      u.models = n < 4 ? Array.from({ length: u.def.models }, (_, i) => ({ x: 6 + n * 10 + i * 1.1, y: u.owner ? 5 : 43, w: 0 })) : [];
      u.def.weapons = [];
    });
    localStorage.setItem('wargame.save.v1', JSON.stringify({ mode: 'ai', state: s, ai: 'official' }));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await page.locator('.table[data-ready]').waitFor();
  await expect(page.locator('.perk')).toHaveText('Computer +1 to hit and block');
  await page.evaluate(async () => {
    const { riggedDice } = await import(/* @vite-ignore */ '/src/engine/rng.ts' as string);
    riggedDice.push(6);
    (window as any).game.send({ t: 'activate', unit: '0-0', action: 'hold' });
  });
  await expect(page.locator('.perk')).toContainText('to activate', { timeout: long(15_000) });
  const acted = () => page.evaluate(() => { const s = (window as any).game.state; return [s.turn, s.units.filter((u: any) => u.owner === 1 && u.activated).length]; });
  await expect.poll(acted, { timeout: long(30_000) }).toEqual([0, 3]);
  await expect(page.locator('.log')).toContainText('activates 3 units in a row');
  clean();
});

test('move and shoot with the mouse', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [24, 30], '1-0': [24, 12] });
  await tap(page, 24, 30);
  await page.getByRole('button', { name: /^Advance/ }).click();
  await tap(page, 24, 40);
  await expect(page.locator('.error')).toContainText('Out of reach');
  await tap(page, 24, 26);
  await expect(page.locator('.note')).toContainText('Advance 4.0"');
  // Plain text among the choices, not a card like a message from the other player.
  expect(await page.locator('.prompt .note').evaluate(el => { const s = getComputedStyle(el); return [s.animationName, s.boxShadow, s.borderLeftWidth]; })).toEqual(['none', 'none', '0px']);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.locator('.prompt')).toContainText('shoot with');
  await page.locator('[data-act=fire]').click();
  await expect(page.locator('.log')).toContainText('Master Carbine at Brood Matriarch');
  clean();
});

test('a click before the first frame is drawn still finds the unit', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.addInitScript(() => new MutationObserver((_, seen) => {
    const el = document.querySelector<HTMLElement>('.table[data-ready] canvas');
    if (!el) return;
    seen.disconnect();
    const at = (window as any).table.screen({ x: 24, y: 30 }), e = { bubbles: true, clientX: at.x, clientY: at.y, isPrimary: true, pointerId: 1 };
    el.setPointerCapture = () => {}; // Only real pointers can be captured.
    el.dispatchEvent(new PointerEvent('pointerdown', e));
    el.dispatchEvent(new PointerEvent('pointerup', e));
  }).observe(document, { subtree: true, childList: true, attributes: true }));
  await scene(page, { '0-0': [24, 30], '1-0': [24, 12] });
  await expect(page.getByRole('button', { name: /^Hold/ })).toBeVisible();
  clean();
});

test('pick a unit up to move, charge and measure', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [24, 30], '1-0': [30, 22] });
  // How far it is carried decides the action.
  await drag(page, [24, 30], [20, 28]);
  await expect(page.locator('.note')).toContainText(/Advance 4\.\d"/);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await drag(page, [24, 30], [16, 28]);
  await expect(page.locator('.note')).toContainText(/Rush 8\.\d"/);
  await page.keyboard.press('Escape');
  await drag(page, [24, 30], [4, 10]);
  await expect(page.locator('.error')).toContainText('Out of reach');
  await expect(page.locator('.note')).toHaveCount(0);

  await page.getByRole('button', { name: 'Measure' }).click();
  await drag(page, [24, 30], [30, 22]);
  // 10" between centres, less half of each base.
  await expect(page.locator('.tape-tag')).toHaveText('8.4", in sight');
  await page.getByRole('button', { name: 'Measure' }).click();

  await drag(page, [24, 30], [30, 22]);
  await expect(page.locator('.note')).toContainText('Charge Brood Matriarch');
  // Nothing else is asked, and Cancel brings back all the options.
  await expect(page.locator('.prompt button')).toHaveText(['Confirm', 'Cancel']);
  await page.getByRole('button', { name: 'Cancel' }).click();
  // With one enemy within reach the button picks it.
  await page.getByRole('button', { name: /^Charge/ }).click();
  await expect(page.locator('.note')).toContainText('Charge Brood Matriarch');
  await expect(page.locator('.prompt button')).toHaveText(['Confirm', 'Cancel']);
  expect((await state(page)).units[0].models[0]).toMatchObject({ x: 24, y: 30 });
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.locator('.log')).toContainText('charges Brood Matriarch');
  clean();
});

test('deploy by dragging a unit from the shelf', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.locator('.table[data-ready]').waitFor();
  await page.evaluate(() => {
    const g = (window as any).game, s = g.state;
    g.state = { ...s, seq: s.seq + 1, terrain: [], phase: 'deploy', turn: 0 };
    localStorage.setItem('wargame.save.v1', JSON.stringify({ mode: 'hotseat', state: g.state }));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await page.locator('.table[data-ready]').waitFor();
  const home = await page.evaluate(() => { const g = (window as any).table.minis.get('0-0/0').goal; return [g.x, g.z] as [number, number]; });
  await drag(page, home, [24, 24]);
  await expect(page.locator('.error')).toContainText('Deploy within 12"');
  await drag(page, home, [24, 42]);
  await page.getByRole('button', { name: 'Confirm' }).click();
  const u = (await state(page)).units[0];
  expect(u.status).toBe('board');
  expect(Math.hypot(u.models[0].x - 24, u.models[0].y - 42)).toBeLessThan(1);
  clean();
});

test('against the AI, deploy everything freely and then confirm', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the AI' }).click();
  await page.locator('#t0').selectOption('mire');
  await page.getByLabel('Opponent').selectOption('tactical');
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.locator('.table[data-ready]').waitFor();
  const resume = async () => {
    await page.reload();
    await page.getByRole('button', { name: 'Resume game' }).click();
    await page.locator('.table[data-ready]').waitFor();
  };
  await page.evaluate(() => {
    const s = (window as any).game.state;
    // The board is a random one. Something tall in front of a place would catch the mouse, so one piece stays, out of the way.
    Object.assign(s, { seq: s.seq + 1, terrain: [{ ...s.terrain[0], x: 8, y: 24 }], phase: 'deploy', turn: 0, objectives: [{ x: 24, y: 24, owner: null }], objectivesTotal: 1 });
    localStorage.setItem('wargame.save.v1', JSON.stringify({ mode: 'ai', state: s, ai: 'tactical' }));
  });
  await resume();
  const home = async (id: string) => {
    await page.evaluate(() => (window as any).table.settled());
    return page.evaluate(id => { const g = (window as any).table.minis.get(`${id}/0`).goal; return [g.x, g.z] as [number, number]; }, id);
  };
  const unit = async (id: string) => (await state(page)).units.find((u: any) => u.id === id);
  const prompt = page.locator('.prompt'), confirm = prompt.getByRole('button', { name: 'Confirm' });
  await expect(prompt).toContainText('Deploy all your units');
  // Nothing is chosen for the player, and any unit can go first.
  expect(await page.evaluate(() => (window as any).table.view.marks.rings.size)).toBeGreaterThan(1);
  expect(await page.evaluate(() => [...(window as any).table.view.marks.rings.values()].includes('sel'))).toBe(false);
  await expect(confirm).toBeDisabled();
  const all = (await state(page)).units.filter((u: any) => u.owner === 0), named = (n: string) => all.find((u: any) => u.def.rules.some((r: any) => r.n === n)).id;
  const lurker = named('Ambush'), others = all.map((u: any) => u.id).filter((id: string) => id !== lurker), last = others.at(-1);
  await drag(page, await home(last), [24, 24]);
  await expect(page.locator('.error')).toContainText('Deploy within 12"');
  expect((await unit(last)).status).toBe('waiting');
  // It stays there, marked, until it is moved to a better place.
  const lies = async (id: string) => { const [x, y] = await home(id); return [Math.round(x), Math.round(y)]; }, note = prompt.locator('.note');
  expect(await lies(last)).toEqual([24, 24]);
  await expect(note).toHaveText(`${all.length - 1} units left to place, 1 unit in improper place`);
  await expect(page.locator('.badge')).toHaveText('Not here');
  await drag(page, await home(last), [24, 42]);
  expect((await unit(last)).status).toBe('board');
  await expect(note).toHaveText(`${all.length - 1} units left to place`);
  // One dropped on top of another is put right once that has moved away, and stepping back undoes both.
  const [other] = others;
  // As far away as it is still too close, so that the mouse can tell them apart.
  const near = await page.evaluate(async id => {
    const load = (p: string) => import(/* @vite-ignore */ p), { canDeploy } = await load('/src/engine/movement.ts'), s = (window as any).game.state, u = s.units.find((u: any) => u.id === id);
    let x = 24;
    while (!canDeploy(s, u, { x: x + 0.5, y: 42 })) x += 0.5;
    return x;
  }, other);
  await drag(page, await home(other), [near, 42]);
  await expect(note).toHaveText(`${all.length - 2} units left to place, 1 unit in improper place`);
  expect((await unit(other)).status).toBe('waiting');
  await drag(page, await home(last), [36, 42]);
  await expect(note).toHaveText(`${all.length - 2} units left to place`);
  expect((await unit(other)).status).toBe('board');
  await page.locator('[data-act=practice]').click();
  await page.getByRole('button', { name: 'Take back' }).click();
  await expect(note).toHaveText(`${all.length - 2} units left to place, 1 unit in improper place`);
  expect((await unit(last)).models[0].x).toBeCloseTo(24, 0);
  // From a good place to a bad one: its old place is free again.
  await drag(page, await home(last), [24, 20]);
  expect((await unit(last)).status).toBe('waiting');
  expect(await lies(last)).toEqual([24, 20]);
  expect((await unit(other)).status).toBe('board');
  await drag(page, await home(other), [24, 52]);
  await expect(note).toHaveText(`${all.length - 1} units left to place, 1 unit in improper place`);
  await drag(page, await home(last), [24, 42]);
  await expect(note).toHaveText(`${all.length - 1} units left to place`);
  // Move it, by dragging and by clicking, then put it back on the shelf.
  await drag(page, await home(last), [30, 40]);
  expect((await unit(last)).models[0].x).toBeCloseTo(30, 0);
  await tap(page, ...await home(last));
  await tap(page, 20, 40);
  expect((await unit(last)).models[0].x).toBeCloseTo(20, 0);
  await drag(page, await home(last), [20, 52]);
  expect((await unit(last)).status).toBe('waiting');

  const hold = prompt.locator(`[data-act=keep][data-id="${lurker}"]`);
  await hold.click();
  await expect(hold).toHaveAttribute('aria-pressed', 'true');
  await hold.click();
  expect((await unit(lurker)).status).toBe('waiting');
  await hold.click();
  for (const [i, id] of others.entries()) await drag(page, await home(id), [5 + (i % 5) * 9, 45 - Math.floor(i / 5) * 5]);
  expect((await state(page)).units.filter((u: any) => u.owner === 0 && u.status === 'waiting')).toEqual([]);
  // An unconfirmed layout survives a reload, and the AI has not moved.
  await resume();
  expect((await unit(others[0])).status).toBe('board');
  expect((await state(page)).units.some((u: any) => u.owner === 1 && u.status !== 'waiting')).toBe(false);
  await confirm.click();
  await expect.poll(async () => (await state(page)).units.filter((u: any) => u.owner === 1 && u.status === 'waiting').length, { timeout: long(20_000) }).toBe(0);
  expect((await unit(lurker)).status).toBe('reserve');
  clean();
});

test('throw the dice by hand, without giving away the result', async ({ page }) => {
  const clean = strict(page, 'throw');
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [24, 30], '1-0': [24, 14] });
  await tap(page, 24, 30);
  await hold(page);
  await page.locator('[data-act=fire]').click();
  const tray = page.locator('.tray');
  await expect(tray).toContainText('Master Carbine at Brood Matriarch');
  await expect(tray).toContainText('3 dice, 3+ to succeed');
  await expect(page.locator('.log')).not.toContainText('Master Carbine');
  await expect(tray).not.toContainText(/\d hits?/);
  const die = await page.evaluate(() => (window as any).tray.where() as { x: number; y: number });
  // A click only picks them up and puts them down again.
  await page.mouse.click(die.x, die.y);
  await expect(tray).toContainText('Let go while you are still moving');
  await expect(tray).toHaveClass(/hand/);
  // Dropped dice need a moment to come to rest.
  await expect.poll(() => page.evaluate(async () => {
    const w = () => (window as any).tray.where(), a = w();
    await new Promise(r => setTimeout(r, 150));
    return Math.hypot(w().x - a.x, w().y - a.y);
  })).toBeLessThan(0.5);
  const at = await page.evaluate(() => (window as any).tray.where() as { x: number; y: number });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await expect(tray).toHaveClass(/held/);
  await page.mouse.move(at.x + 60, at.y - 120, { steps: 5 });
  await fling(page, at.x + 260, at.y - 20);
  await expect(tray).not.toHaveClass(/hand|held/);
  await expect(async () => {
    // Now and then a die ends up tilted, and has to be thrown again.
    if (await tray.getByText('Throw it again').isVisible()) await tray.getByRole('button', { name: 'Throw for me' }).click({ timeout: long(1000) });
    await expect(tray).toContainText(/Master Carbine at Brood Matriarch, \d hits?/, { timeout: long(1500) });
  }).toPass({ timeout: long(20_000) });
  // Any more rolls can be skipped, and then the log has everything.
  await expect(async () => {
    if (await tray.getByRole('button', { name: 'Skip' }).isVisible()) await tray.getByRole('button', { name: 'Skip' }).click({ timeout: long(2_500) });
    await expect(page.locator('.log')).toContainText('Master Carbine', { timeout: long(300) });
  }).toPass({ timeout: long(15_000) });
  clean();
});

test('players always throw their own dice, whatever was chosen before', async ({ page }) => {
  const clean = strict(page, 'throw');
  // There used to be a setting, and a device with less motion had dice off.
  await page.addInitScript(() => localStorage.setItem('wargame.dice', 'off'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [24, 30], '1-0': [24, 14] });
  await expect(page.locator('.tools')).toContainText('Measure');
  await expect(page.locator('.tools')).not.toContainText('Dice');
  await tap(page, 24, 30);
  await hold(page);
  await page.locator('[data-act=fire]').click();
  const tray = page.locator('.tray');
  await expect(tray).toHaveClass(/hand/);
  await tray.getByRole('button', { name: 'Throw for me' }).click();
  await expect(tray).toContainText(/Master Carbine at Brood Matriarch, \d hits?/, { timeout: long(20_000) });
  clean();
});

test('cast a spell, and resist it', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.locator('#t0').selectOption('cinder');
  await page.locator('#t1').selectOption('mire');
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [24, 30, 2], '1-0': [24, 20, 3] }, [], 1);
  await tap(page, 24, 20);
  await hold(page);
  const dots = (p: number) => page.locator(`.tag.p${p} .orbs s:not(.none)`);
  await expect(dots(0)).toHaveCount(2);
  await expect(dots(1)).toHaveCount(3);
  await expect(page.locator('.prompt')).toContainText('It has 3 spell tokens left');
  await page.getByRole('button', { name: /^Stinging Swarm/ }).click();
  // The only target is picked already.
  await expect(page.locator('[data-act=pick]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-act=cast]')).toHaveText('Cast, needs 4+');
  await expect(page.locator('.prompt')).toContainText('You can spend 2 more: Brood Matriarch has 2.');
  await page.getByRole('button', { name: '1 extra' }).click();
  await expect(page.locator('[data-act=cast]')).toHaveText('Cast, needs 3+');
  await page.locator('[data-act=cast]').click();
  await expect(page.locator('.prompt')).toContainText('resist the spell?');
  await expect(page.getByRole('button', { name: /^Let it through/ })).toContainText('works on 3+');
  await expect(page.locator('.prompt')).not.toContainText('%');
  await expect(page.locator('.prompt')).toContainText(/You can spend 2 tokens: .+ has 2\./);
  await expect(page.getByRole('button', { name: /^Spend 1/ })).toContainText('1 left');
  // The spell fizzles, so the unit that resists lives and keeps its label.
  await page.evaluate(async dice => { (await import(/* @vite-ignore */ '/src/engine/rng.ts' as string)).riggedDice.push(...dice); }, [1]);
  await page.getByRole('button', { name: /^Spend 2/ }).click();
  await expect(page.locator('.log')).toContainText('spends 2 to resist');
  await expect(dots(0)).toHaveCount(0);
  await expect(page.locator('.tag.p0 .orbs .none')).toHaveCount(1);
  await expect(page.locator('.log')).toContainText('Brood Matriarch casts Stinging Swarm');
  expect((await state(page)).units.map((u: any) => u.tokens).filter(Boolean)).toEqual([1]);
  clean();
});

test('cast a spell before choosing an action, with sparks that say so', async ({ page }) => {
  const clean = strict(page);
  // The spell fizzles, so the target lives.
  await meet(page, { '0-0': [24, 30, 2], '0-1': [30, 30], '1-0': [24, 20], '1-1': [6, 4] }, [1], 0, 'hotseat');
  const sparks = () => page.evaluate(() => (window as any).table.sparks.count), heard = () => page.evaluate(() => (window as any).speaker.heard.filter((s: string) => /^(muse|cast)/.test(s)));
  const spell = page.locator('[data-act=spell]'), actions = page.locator('.modes button');
  await tap(page, 24, 30);
  await expect(spell).toHaveCount(1);
  await expect(actions).toHaveCount(4);
  // Above the actions.
  expect((await spell.boundingBox())!.y).toBeLessThan((await actions.first().boundingBox())!.y);
  expect(await sparks()).toBe(0);

  // Thinking of it, and thinking better of it.
  await spell.click();
  await expect.poll(sparks).toBeGreaterThan(5);
  expect(await heard()).toEqual(['muse.harm']);
  await expect(page.locator('[data-act=cast]')).toHaveText('Cast, needs 4+');
  await page.locator('.prompt').getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(sparks).toBe(0);
  await expect(actions).toHaveCount(4);
  // Choosing another unit or an action puts it away too.
  await spell.click();
  await tap(page, 30, 30);
  await expect(page.locator('.prompt h2')).toContainText('Scrap Gang');
  await expect(spell).toHaveCount(0);
  await tap(page, 24, 30);
  await expect(actions).toHaveCount(4);

  await spell.click();
  await page.locator('[data-act=cast]').click();
  await expect(page.locator('.log')).toContainText('which fizzles');
  expect(await page.evaluate(() => (window as any).table.sparks.bursts)).toBe(1);
  expect(await heard()).toContain('cast.harm');
  const s = await state(page);
  expect([s.active, s.turn, s.start.unit]).toEqual([null, 0, '0-0']);
  // It goes on to act, and no other unit can. It has tried its only spell.
  await expect(actions).toHaveCount(4);
  await expect(spell).toBeDisabled();
  await tap(page, 30, 30);
  await expect(page.locator('.prompt h2')).toContainText('Crew Boss');
  await page.getByRole('button', { name: /^Advance/ }).click();
  await tap(page, 24, 33);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => (await state(page)).active?.stage).toBe('shoot');
  clean();
});

test('spells stay in view while an action is chosen, and can be cast until the first shot', async ({ page }) => {
  const clean = strict(page);
  await meet(page, { '0-0': [24, 30, 2], '0-1': [30, 30], '1-0': [24, 20], '1-1': [6, 4] }, [1], 0, 'hotseat');
  const spell = page.locator('[data-act=spell]'), actions = page.locator('.modes button'), cancel = page.locator('.prompt').getByRole('button', { name: 'Cancel' }), shot = (n: string) => process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null;
  await tap(page, 24, 30);
  await expect(spell).toBeEnabled();
  await page.getByRole('button', { name: /^Hold/ }).click();
  await expect(spell).toBeVisible();
  await expect(spell).toBeDisabled();
  await shot('early-hold');
  await cancel.click();
  await expect(spell).toBeEnabled();
  // While it may still be on the move it can cast.
  for (const name of [/^Advance/, /^Rush/]) {
    await page.getByRole('button', { name }).click();
    await expect(spell).toBeEnabled();
    await cancel.click();
    await expect(page.locator('.modes [aria-pressed=true]')).toHaveCount(0);
    await expect(actions).toHaveCount(4);
  }
  await page.getByRole('button', { name: /^Advance/ }).click();
  await tap(page, 24, 29);
  await expect(page.getByRole('button', { name: 'Confirm' })).toBeInViewport({ ratio: 1 });
  await expect(spell).toBeEnabled();
  await shot('early-advance');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.locator('.prompt h2')).toContainText('ast with');
  await expect(spell).toBeEnabled();
  await page.getByRole('button', { name: 'Go on to shooting' }).click();
  // No shot has been fired, so nothing is lost yet.
  await expect(page.locator('.prompt h2')).toContainText('hoot with');
  await expect(spell).toBeEnabled();
  await shot('early-shoot');
  await spell.click();
  await expect(page.locator('[data-act=weapon]')).toHaveCount(0);
  await cancel.click();
  await spell.click();
  await page.locator('[data-act=cast]').click();
  await expect(page.locator('.log')).toContainText('which fizzles');
  await expect(page.locator('.prompt h2')).toContainText('hoot with');
  await expect(spell).toBeDisabled();
  clean();
});

test('casting in the middle of a move uses up that much of it, and gray buttons say why', async ({ page }) => {
  const clean = strict(page);
  await meet(page, { '0-0': [24, 40, 3], '0-1': [34, 44], '1-0': [24, 20], '1-1': [6, 4] }, [1, 1, 1], 0, 'hotseat');
  // Two more spells like the one it has, and one that it can't pay for.
  await page.evaluate(() => { const l = (window as any).game.state.spells[0], x = l[0]; l.push({ ...x, name: 'Second' }, { ...x, name: 'Dear', cost: 6 }); x.cost = l[1].cost = 1; });
  const spell = (n: string | RegExp) => page.locator('[data-act=spell]').filter({ hasText: n }), mode = (n: RegExp) => page.locator('.modes button').filter({ hasText: n }), excuse = page.locator('.excuse'), shot = (n: string) => process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null;
  const at = async () => (await state(page)).units.find((u: any) => u.id === '0-0').models[0].y, heard = () => page.evaluate(() => (window as any).speaker.heard.filter((s: string) => /^muse/.test(s)).length);
  await tap(page, 24, 40);
  await expect(excuse).toBeHidden();
  await spell('Dear').click({ force: true });
  await expect(excuse).toHaveText('Not enough spell tokens');
  await shot('why-spell');
  expect(await heard()).toBe(0);
  // Out of range from here, but not from where it is going.
  await expect(spell('Second')).toBeDisabled();
  await spell('Second').click({ force: true });
  await expect(excuse).toHaveText('No target in range and in sight');
  await mode(/^Advance/).click();
  await expect(excuse).toBeHidden();
  await tap(page, 24, 37);
  await expect(page.locator('.note').first()).toContainText('Advance 3.0"');
  await expect(spell('Second')).toBeEnabled();
  await spell('Second').click();
  await expect(page.locator('.prompt')).toContainText('Casting moves it 3.0" first');
  await shot('cast-from');
  // Nothing has happened yet, and Cancel goes back to the planned move.
  expect(await at()).toBe(40);
  await page.locator('.prompt').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Confirm' })).toBeVisible();
  await spell('Second').click();
  await page.locator('[data-act=cast]').click();
  await expect(page.locator('.log')).toContainText('Crew Boss moves 3.0"');
  await expect(page.locator('.log')).toContainText('casts Second');
  expect(await at()).toBeCloseTo(37);
  // Half of its Advance is left, and it can't hold any more.
  await expect(mode(/^Advance/)).toContainText('3" left');
  await expect(mode(/^Rush/)).toContainText('9" left');
  await expect(mode(/^Charge/)).toContainText('9" left');
  await mode(/^Hold/).click({ force: true });
  await expect(excuse).toHaveText('It has already moved');
  await shot('why-hold');
  await expect(page.getByRole('button', { name: 'Confirm' })).toHaveCount(0);

  // Further than an Advance, and another spell.
  await mode(/^Rush/).click();
  await expect(page.locator('.note').first()).toContainText('Stop here');
  await tap(page, 24, 32);
  await expect(page.locator('.note').first()).toContainText('Rush 5.0"');
  await page.locator('[data-act=spell]:not([data-why])').click();
  await page.locator('[data-act=cast]').click();
  await expect.poll(at).toBeCloseTo(32);
  await expect(mode(/^Rush/)).toContainText('4" left');
  await expect(mode(/^Advance/)).toBeDisabled();
  await mode(/^Advance/).click({ force: true });
  await expect(excuse).toHaveText('Not enough movement');
  // It goes away by itself.
  await expect(excuse).toBeHidden({ timeout: long(6000) });
  await mode(/^Rush/).click();
  await shot('stop-here');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => (await state(page)).turn).toBe(1);
  expect(await at()).toBeCloseTo(32);
  clean();
});

test('a Caster with nobody to shoot is told that going on ends its activation', async ({ page }) => {
  const clean = strict(page);
  await meet(page, { '0-0': [24, 30, 2], '0-1': [30, 30], '1-0': [24, 14], '1-1': [6, 4] }, [], 0, 'hotseat');
  await tap(page, 24, 30);
  await page.getByRole('button', { name: /^Rush/ }).click();
  await tap(page, 24, 27);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.locator('[data-act=spell]')).toBeEnabled();
  await page.locator('.prompt').getByRole('button', { name: 'End activation' }).click();
  await expect.poll(async () => (await state(page)).turn).toBe(1);
  clean();
});

test('jump between platforms', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  const deck = (x: number) => ({ kind: 'high', x, y: 24, hw: 3, hh: 2, round: false, h: 4 });
  await scene(page, { '0-0': [22, 24], '1-0': [24, 6] }, [deck(20), deck(28)]);
  await tap(page, 22, 24);
  await page.getByRole('button', { name: /^Advance/ }).click();
  await tap(page, 27, 24);
  await expect(page.locator('.note')).toContainText(/Needs a jump: roll 2\+ on all 2 dice, or fall 4"/);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.locator('.log')).toContainText(/Captain jumps/);
  clean();
});

test('a unit moves or teleports first, and then does the rest of its turn', async ({ page }) => {
  const clean = strict(page);
  // Each side has one more unit out of the way, so the match goes on.
  await meet(page, { '0-0': [10, 20], '0-1': [24, 20], '1-0': [24, 44], '1-1': [10, 44] }, [4], 0, 'hotseat', 'hits', { '0-0': 'Bounding', '0-1': 'Teleport' });
  const where = async (id: string) => { const u = (await state(page)).units.find((x: any) => x.id === id); return [u.models[0].x, u.models[0].y].map(n => +n.toFixed(1)); };
  const act = (name: RegExp) => page.locator('.prompt').getByRole('button', { name });

  await tap(page, 10, 20);
  await expect(act(/^Teleport first/)).toHaveCount(0);
  await act(/^Move first D3\+1"/).click();
  // A 4 on the die is a 2, and 1 more.
  await expect(page.locator('.prompt')).toContainText('up to 3"');
  await tap(page, 10, 27);
  await expect(page.locator('.note')).toContainText('3.0"');
  await act(/^Confirm/).click();
  await expect.poll(() => where('0-0')).toEqual([10, 23]);
  // Only once, and nobody else can take over.
  await expect(act(/^Advance/)).toBeEnabled();
  await expect(act(/^Move first/)).toHaveCount(0);
  await tap(page, 24, 20);
  await expect(act(/^Teleport first/)).toHaveCount(0);
  await tap(page, 10, 23);
  await hold(page);
  await expect.poll(async () => (await state(page)).turn).toBe(1);

  await tap(page, 24, 44);
  await hold(page);
  await expect.poll(async () => (await state(page)).turn).toBe(0);
  await tap(page, 24, 20);
  await act(/^Teleport first/).click();
  await tap(page, 24, 25);
  await expect(page.locator('.note')).toContainText('then it must rush');
  await act(/^Confirm/).click();
  await expect.poll(() => where('0-1')).toEqual([24, 25]);
  for (const name of [/^Hold/, /^Advance/, /^Charge/]) await expect(act(name)).toBeDisabled();
  await act(/^Rush/).click();
  await tap(page, 24, 30);
  await act(/^Confirm/).click();
  await expect.poll(() => where('0-1')).toEqual([24, 30]);
  clean();
});

/** A new game on one device with no scenery, past the welcome. */
async function bare(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.locator('.intro')).toContainText('Let the match begin');
  await begin(page);
  await expect(page.locator('.intro')).toHaveCount(0);
}

test('objectives: slow clicks only try spots, dragging adjusts, a double click places', async ({ page }) => {
  const clean = strict(page);
  await bare(page);
  await page.evaluate(() => { const s = (window as any).game.state; localStorage.setItem('wargame.save.v1', JSON.stringify({ mode: 'hotseat', state: { ...s, terrain: [] } })); });
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await begin(page);
  await page.locator('.table[data-ready]').waitFor();
  await markers(page);
  const placed = async () => (await state(page)).objectives.length;
  const shown = () => page.evaluate(() => (window as any).table.view.marks.objective as { x: number; y: number } | null);
  await expect(page.locator('.prompt')).toContainText('double-click');
  // Any flag from beside the board can be dragged on. Dropped where it can't go, it returns.
  const flags = () => page.evaluate(() => (window as any).table.flags.map((f: any) => [f.goal.x, f.goal.z]) as [number, number][]), total = (await state(page)).objectivesTotal;
  expect((await flags()).map(f => f[0] < 0)).toEqual(Array(total).fill(true));
  await drag(page, (await flags())[1], [24, 42]);
  expect(await shown()).toBeNull();
  expect((await flags()).every(f => f[0] < 0)).toBe(true);
  await drag(page, (await flags())[2], [20, 30]);
  expect((await shown())!.x).toBeCloseTo(20, 0);
  expect((await flags()).filter(f => f[0] < 0)).toHaveLength(total - 1);
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(await shown()).toBeNull();
  await tap(page, 24, 24);
  await page.waitForTimeout(600);
  await tap(page, 24, 24);
  await page.waitForTimeout(100);
  expect(await placed()).toBe(0);
  await tap(page, 24, 44);
  await expect(page.locator('.error')).toContainText('glowing area');
  await drag(page, [24, 24], [30, 20]);
  expect((await shown())!.x).toBeCloseTo(30, 0);
  // Dropped in a deployment zone, or called off with the right button, it goes back.
  await drag(page, [30, 20], [30, 44]);
  expect((await shown())!.y).toBeCloseTo(20, 0);
  const a = await spot(page, 30, 20), b = await spot(page, 12, 26);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await expect(page.locator('.hold-tag')).toHaveText('Right-click to return it to its place');
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  await page.mouse.up();
  await expect(page.locator('.hold-tag')).toBeHidden();
  expect((await shown())!.x).toBeCloseTo(30, 0);
  expect(await placed()).toBe(0);
  await twice(page, b.x, b.y);
  await expect.poll(placed).toBe(1);
  expect((await state(page)).objectives[0].x).toBeCloseTo(12, 0);
  clean();
});

test('a planned move marks who it could hit, and the right button calls it off', async ({ page }) => {
  const clean = strict(page);
  await bare(page);
  await scene(page, { '0-0': [24, 30], '1-0': [30, 22], '1-3': [24, 2] });
  await expect(page.locator('.badge')).toHaveCount(0);
  const a = await spot(page, 24, 30), b = await spot(page, 22, 28);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await expect(page.locator('.badge')).toHaveCount(1);
  await expect(page.locator('.badge')).toHaveAttribute('data-kind', 'melee ranged');
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  await page.mouse.up();
  await expect(page.locator('.badge')).toHaveCount(0);
  await expect(page.locator('.note')).toHaveCount(0);
  expect(await page.evaluate(() => { const g = (window as any).table.minis.get('0-0/0').goal; return [g.x, g.z]; })).toEqual([24, 30]);
  clean();
});

test('choosing a unit shows who it could shoot from where it stands', async ({ page }) => {
  const clean = strict(page);
  await bare(page);
  await scene(page, { '0-0': [24, 30], '1-0': [24, 20], '1-3': [24, 2] });
  const rings = () => page.evaluate(() => (window as any).table.view.marks.circles.map((c: any) => [Math.round(c.at.x), Math.round(c.at.y)]));
  const range = await page.evaluate(() => Math.max(...(window as any).game.state.units.find((u: any) => u.id === '0-0').def.weapons.map((w: any) => w.range)));
  expect(range).toBeGreaterThan(10);
  expect(range).toBeLessThan(26);
  await tap(page, 24, 30);
  await expect(page.locator('.badge')).toHaveCount(1);
  await expect(page.locator('.badge')).toHaveAttribute('data-kind', /ranged/);
  expect((await rings())[0]).toEqual([24, 30]);
  await page.screenshot({ path: 'test-results/reach.png' });
  // Each sign says what it means when the pointer is on it.
  for (const [mark, says] of [['.mark:not(.melee)', /^Could be shot from there Your unit has/], ['.mark.melee', /^Could be charged instead Your unit can/]] as const) {
    const m = (await page.locator(`.badge ${mark}`).boundingBox())!;
    await page.mouse.move(m.x + m.width / 2, m.y + m.height / 2);
    await expect(page.locator('.tip')).toHaveText(says);
  }
  // A charge or a rush means no shooting.
  await page.getByRole('button', { name: /^Rush/ }).click();
  await expect(page.locator('.badge[data-kind*=ranged]')).toHaveCount(0);
  expect(await rings()).toEqual([]);
  // The rings go along with a planned advance.
  await page.getByRole('button', { name: /^Advance/ }).click();
  await tap(page, 22, 28);
  await expect(page.locator('.badge')).toHaveAttribute('data-kind', /ranged/);
  expect((await rings())[0]).toEqual([22, 28]);
  for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
  await expect(page.locator('.badge')).toHaveCount(0);
  expect(await rings()).toEqual([]);
  clean();
});

test('leaving asks first, and the battle log hides from its own corner', async ({ page }) => {
  const clean = strict(page);
  await bare(page);
  await page.locator('.panel').getByRole('button', { name: 'Hide' }).click();
  await expect(page.locator('.log')).toBeHidden();
  await page.getByRole('button', { name: 'Show battle log' }).click();
  await expect(page.locator('.log')).toBeVisible();
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.sure')).toHaveCount(0);
  await expect(page.locator('.table')).toBeVisible();
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('button', { name: 'Leave the match' }).click();
  await expect(page.getByRole('button', { name: 'Resume game' })).toBeVisible();
  clean();
});

test('throw dice past the edge of the table, which keeps them, and block with the hits in view', async ({ page }) => {
  const clean = strict(page, 'throw');
  await bare(page);
  // A seed that hits, so that there is something to block.
  await page.evaluate(() => { (window as any).game.state.rng = 5; });
  await scene(page, { '0-0': [5, 30], '1-0': [5, 16] });
  const eye = () => page.evaluate(() => (window as any).table.camera.position.toArray().map(Math.round));
  const seat = await eye();
  await tap(page, 5, 30);
  await hold(page);
  await page.locator('[data-act=fire]').click();
  await expect(page.locator('.banner')).toContainText('Brood Matriarch');
  // The camera is in place before the banner, with both units clear of where the tray will be.
  const view = await eye();
  expect(view).not.toEqual(seat);
  const tray = page.locator('.tray');
  await expect(tray).toHaveClass(/hand/);
  await expect(page.locator('.banner')).toBeHidden();
  const die = await page.evaluate(() => (window as any).tray.where() as { x: number; y: number });
  expect(await eye()).toEqual(view);
  const box = (await tray.boundingBox())!;
  for (const y of [30, 16]) {
    const p = await spot(page, 5, y);
    expect(p.x).toBeGreaterThan(0);
    expect(p.x).toBeLessThan(1280);
    expect(p.y).toBeGreaterThan(60);
    expect(p.y).toBeLessThan(box.y);
  }
  await expect(page.locator('.tag.duel')).toHaveCount(2);
  await expect(page.locator('.badge')).toHaveText(['Shooting', 'Target']);
  const from = await spot(page, 4, 23), to = await spot(page, -6, 23);
  await page.mouse.move(die.x, die.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y, { steps: 8 });
  await expect(tray).toHaveClass(/away/);
  // The dice need a moment to catch up with the hand.
  await page.waitForTimeout(300);
  await fling(page, to.x, to.y);
  await expect.poll(() => page.evaluate(() => (window as any).tray.now?.stage)).toBe('away');
  // They bounce back from the edge, so all of them are still there.
  const ends = await page.evaluate(() => { const { thrown } = (window as any).table.dice.flying, n = thrown.dice; return Array.from({ length: n }, (_, i) => [0, 2].map(k => thrown.data[((thrown.frames - 1) * n + i) * 7 + k])).flat(); });
  expect(Math.min(...ends)).toBeGreaterThan(0);
  expect(Math.max(...ends)).toBeLessThan(48);
  await expect(async () => {
    const go = page.getByRole('button', { name: 'Throw for me' });
    if (await go.isVisible()) await go.click({ timeout: long(2_500) });
    await expect(page.locator('.clash .exchange')).toHaveCount(1, { timeout: long(300) });
  }).toPass({ timeout: long(25_000) });
  const line = (await state(page)).log.find((l: any) => l.text.includes('Master Carbine at'));
  await expect(page.locator('.clash .exchange').first().locator('.die')).toHaveCount(line.dice.length);
  await expect(page.locator('.clash .exchange').first().locator('.die.ok')).toHaveCount(line.dice.filter((d: number) => d >= line.need).length);
  // The block dice are laid out just as they fell, before anything happens to them. Then the hits and the blocks fight it out.
  await page.evaluate(() => {
    const seen: string[] = (window as any).seen = [];
    const look = () => {
      const tray = document.querySelector('.tray')!, rows = [...tray.querySelectorAll('.exchange')].map(r => `${r.querySelector('p')!.textContent}|${[...r.querySelectorAll('.die')].map(d => d.getAttribute('class')!.replace(/ ?now| ?die ?/g, '')).join(',')}`);
      const now = [tray.classList.contains('duel') ? 'duel' : 'still', ...rows].join(' # ');
      if (seen[seen.length - 1] !== now) seen.push(now);
      requestAnimationFrame(look);
    };
    look();
  });
  await expect(async () => {
    const go = page.getByRole('button', { name: 'Throw for me' });
    if (await go.isVisible()) await go.click({ timeout: long(2_500) });
    await expect(tray).toHaveClass(/duel/, { timeout: long(300) });
  }).toPass({ timeout: long(25_000) });
  await expect(page.locator('.clash .exchange')).toHaveCount(2, { timeout: long(10_000) });
  await expect(page.locator('.clash .exchange').nth(1)).toContainText(/wounds? through/, { timeout: long(10_000) });
  const seen: string[] = await page.evaluate(() => (window as any).seen), blocks = seen.map(s => s.split(' # ')).filter(s => s.length === 3);
  expect(blocks[0][0]).toBe('still');
  expect(blocks[0][2]).toMatch(/blocks( \(cover\))?\|,*$/);
  expect(blocks.find(s => s[0] === 'duel')![2]).toMatch(/\|,*$/);
  // Each block that holds crosses off a hit, and each that fails is crossed off itself.
  const [, hits, last] = blocks[blocks.length - 1], count = (s: string, w: string) => s.split('|')[1].split(',').filter(x => x === w).length;
  expect(count(last, 'ok') + count(last, 'no cut')).toBe(last.split(',').length);
  expect(count(hits, 'no stopped')).toBe(count(last, 'ok'));
  await expect(async () => {
    // Heavy losses are followed by a morale test, which is thrown by hand as well.
    const go = page.getByRole('button', { name: 'Throw for me' });
    if (await go.isVisible()) await go.click({ timeout: long(2_500) });
    expect(await eye()).toEqual(seat);
  }).toPass({ timeout: long(25_000) });
  await expect(page.locator('.tag.duel')).toHaveCount(0);
  clean();
});

test('dice knock over miniatures and scenery, which are then put back', async ({ page }) => {
  const clean = strict(page);
  await bare(page);
  await scene(page, { '0-0': [24, 34], '0-1': [21, 20], '1-0': [23, 20], '1-1': [25, 20], '1-2': [27, 20] }, [
    { kind: 'high', x: 24, y: 15, hw: 2.5, hh: 1.25, round: false, h: 2 }, { kind: 'woods', x: 16, y: 18, hw: 3, hh: 3, round: true, h: 0 }, { kind: 'ruin', x: 33, y: 18, hw: 3, hh: 3, round: false, h: 0 }]);
  await page.evaluate(() => (window as any).table.settled());
  const result = await page.evaluate(async () => {
    const { table, tray } = window as any, look = () => {
      const out: Record<string, number[]> = {};
      for (const [k, m] of table.minis) out[k] = [...m.group.position.toArray(), ...m.group.quaternion.toArray()];
      table.scenery.group.children.forEach((g: any, i: number) => { out[`t${i}`] = [...g.position.toArray(), ...g.quaternion.toArray(), ...g.children.flatMap((c: any) => (c.isInstancedMesh ? [...c.instanceMatrix.array] : []))]; });
      return out;
    };
    const before = look(), changed = new Set<string>();
    for (const x of [24, 16, 33]) {
      table.dice.pick(8, tray.geo, tray.skins[0], tray.skins[0], x, 30);
      await new Promise(r => setTimeout(r, 300));
      let done = false;
      table.dice.play(table.dice.fling([1, 2, 3, 4, 5, 6, 1, 2], { x: 0, z: -34 }, true)).then(() => { done = true; });
      while (!done) {
        const now = look();
        for (const k in now) if (now[k].some((v, i) => Math.abs(v - before[k][i]) > 0.1)) changed.add(k);
        await new Promise(r => requestAnimationFrame(r));
      }
    }
    const after = look();
    return { changed: [...changed], left: Object.keys(before).filter(k => before[k].some((v, i) => Math.abs(v - after[k][i]) > 1e-6)), busy: table.dice.busy };
  });
  expect(result.changed.filter(k => k[0] !== 't').length).toBeGreaterThan(1);
  expect(result.changed.filter(k => k[0] === 't').length).toBeGreaterThan(0);
  expect(result.left).toEqual([]);
  expect(result.busy).toBe(false);
  clean();
});

test('a defeated unit gets a slide: triumph for its enemy, sorrow for its owner', async ({ page }) => {
  const clean = strict(page, 'auto');
  await bare(page);
  for (const me of [0, 1]) {
    await page.evaluate(() => {
      const s = (window as any).game.state;
      Object.assign(s, { active: null, pending: [], winner: null });
      for (const u of s.units) Object.assign(u, { activated: false, shaken: false, fatigued: false, hurt: 0 });
      s.units.find((u: any) => u.id === '0-0').def.weapons.forEach((w: any) => { w.attacks = 12; });
      Object.assign(s.units.find((u: any) => u.id === '1-0').def, { tough: 1, defense: 6, rules: [] });
    });
    await scene(page, { '0-0': [24, 30], '1-0': [24, 18], '1-1': [44, 4] });
    await page.evaluate(me => { const g = (window as any).game; g.me = me; }, me);
    await page.evaluate(() => { const g = (window as any).game; g.send({ t: 'activate', unit: '0-0', action: 'hold' }); });
    await page.evaluate(() => { const g = (window as any).game; g.send({ t: 'shoot', weapon: g.state.units.find((u: any) => u.id === '0-0').def.weapons.findIndex((w: any) => w.range > 0), target: '1-0' }); });
    expect((await state(page)).units.find((u: any) => u.id === '1-0').status).toBe('dead');
    // The result stays a secret until the dice have fought it out.
    await expect(page.locator('.bout')).toBeVisible();
    await expect(page.locator('.fall')).toHaveCount(0);
    const slide = page.locator(me ? '.fall.lost' : '.fall.won');
    await expect(slide).toBeVisible({ timeout: long(25_000) });
    await expect(slide).toContainText(me ? 'Your unit' : 'Enemy unit');
    await expect(slide).toContainText('Brood Matriarch');
    await expect(slide.locator('.float canvas')).toBeVisible();
    await expect(page.locator('.badge')).toHaveText(['Shooting']);
    await slide.click({ force: true }); // It never stops moving.
    await expect(slide).toBeHidden({ timeout: long(1000) });
  }
  clean();
});

test('losing one miniature gets a slide too', async ({ page }) => {
  const clean = strict(page, 'auto');
  await bare(page);
  await page.evaluate(() => {
    const s = (window as any).game.state;
    s.rng = 3;
    // One attack can remove at most one of three.
    const gun = s.units.find((u: any) => u.id === '0-0').def.weapons.find((w: any) => w.range > 0);
    Object.assign(gun, { attacks: 1, rules: [{ n: 'AP', v: 6 }] });
    s.units.find((u: any) => u.id === '0-0').def.quality = 2;
  });
  const squad = (await state(page)).units.find((u: any) => u.owner === 1 && u.def.models > 1);
  await scene(page, { '0-0': [24, 30], [squad.id]: [24, 18], '1-0': [44, 4] });
  await page.evaluate(id => {
    const g = (window as any).game, u = g.state.units.find((k: any) => k.id === id);
    u.models = [0, 1.3, 2.6].map(d => ({ x: 24 + d, y: 18, w: 0 }));
    Object.assign(u.def, { tough: 1, models: 3 });
    g.send({ t: 'activate', unit: '0-0', action: 'hold' });
    g.send({ t: 'shoot', weapon: g.state.units.find((k: any) => k.id === '0-0').def.weapons.findIndex((w: any) => w.range > 0), target: id });
  }, squad.id);
  expect((await state(page)).units.find((u: any) => u.id === squad.id).models).toHaveLength(2);
  const slide = page.locator('.fall.part'), readable = stays(page, '.fall.part', 2500);
  await expect(slide).toBeVisible({ timeout: long(25_000) });
  await expect(slide).toContainText('1 down, 2 left');
  // The two that are left stand behind the one that falls.
  await expect(slide.locator('.float canvas[data-lost="1"][data-left="2"]')).toBeVisible();
  // Long enough to read.
  expect(await readable).toBe(true);
  await slide.click({ force: true }); // It never stops moving.
  await expect(slide).toBeHidden({ timeout: long(1000) });
  clean();
});

for (const me of [0, 1]) test(`a unit that routs runs off the slide and the table: ${me ? 'its owner' : 'its enemy'} watches`, async ({ page }) => {
  const clean = strict(page, 'auto');
  // Two hits, two failed blocks, and a failed morale test for the half that is left.
  await meet(page, { '0-0': [24, 26], '1-1': [23, 20], '1-0': [44, 4] }, [6, 6, 1, 1, 1], 0, 'hotseat');
  await page.evaluate(me => {
    const g = (window as any).game, boss = g.state.units.find((u: any) => u.id === '0-0').def;
    boss.weapons = [...boss.weapons.filter((w: any) => w.range), { name: 'Wrench', range: 0, attacks: 2, rules: [] }];
    g.me = me;
    // Which miniatures have been seen running, and whether any was seen falling over.
    const seen: { ran: Set<string>; fell: Set<string> } = (window as any).seen = { ran: new Set<string>(), fell: new Set<string>() };
    const look = () => {
      for (const [k, m] of (window as any).table.minis) { if (m.flight) seen.ran.add(k); else if (m.dying) seen.fell.add(k); }
      requestAnimationFrame(look);
    };
    look();
    g.send({ t: 'activate', unit: '0-0', action: 'charge', target: '1-1' });
    if (g.state.pending[0]?.t === 'strikeBack') g.send({ t: 'strikeBack', yes: false });
  }, me);
  const s = await state(page);
  expect(s.log.some((l: any) => /Skitterlings.* routs$/.test(l.text))).toBe(true);
  // First a slide for the two that were killed.
  const part = page.locator('.fall.part'), slide = page.locator('.fall.whole.fled'), whole = stays(page, '.fall.whole.fled', 3000);
  await expect(part).toBeVisible({ timeout: long(30_000) });
  await part.click({ force: true });
  await expect(slide).toBeVisible({ timeout: long(30_000) });
  await expect(slide).toHaveClass(me ? /lost/ : /won/);
  await expect(slide).toContainText(me ? 'Your unit ran away' : 'Enemy unit ran away');
  await expect(slide.locator('.float canvas[data-ran="2"][data-lost="2"]')).toBeVisible();
  // It stays until they have all run out of the picture.
  expect(await whole).toBe(true);
  await expect(slide).toBeHidden({ timeout: long(8000) });
  await expect.poll(() => page.evaluate(() => [...(window as any).table.minis.keys()].filter((k: string) => k.startsWith('1-1/'))), { timeout: long(10_000) }).toEqual([]);
  expect(await page.evaluate(() => [...(window as any).seen.ran].sort())).toEqual(['1-1/0', '1-1/1']);
  expect(await page.evaluate(() => [...(window as any).seen.fell].filter((k: string) => k === '1-1/0' || k === '1-1/1'))).toEqual([]);
  clean();
});

test('dice out on the battlefield can be flicked across the tray, and go back in after a rest over it', async ({ page }) => {
  const clean = strict(page, 'throw');
  await bare(page);
  await scene(page, { '0-0': [24, 30], '1-0': [24, 16] });
  await tap(page, 24, 30);
  await hold(page);
  await page.locator('[data-act=fire]').click();
  const tray = page.locator('.tray');
  await expect(tray).toHaveClass(/hand/);
  await expect(page.locator('.banner')).toBeHidden();
  const out = () => page.evaluate(() => (window as any).table.dice.holding as boolean), die = await page.evaluate(() => (window as any).tray.where() as { x: number; y: number });
  const box = (await tray.boundingBox())!, mid = box.y + box.height / 2, left = box.x - 120, right = box.x + box.width + 120;
  await page.mouse.move(die.x, die.y);
  await page.mouse.down();
  await page.mouse.move(left, mid, { steps: 6 });
  await expect.poll(out).toBe(true);
  // Right across the tray and out on the other side: they stay out all the way.
  await page.evaluate(() => {
    const w = window as any, ways: { over: boolean; out: boolean }[] = w.ways = [];
    addEventListener('pointermove', e => { const r = document.querySelector('.tray')!.getBoundingClientRect(); ways.push({ over: e.clientX > r.left && e.clientX < r.right, out: w.table.dice.holding }); });
  });
  await sweep(page, { x: left, y: mid }, { x: right, y: mid });
  const ways: { over: boolean; out: boolean }[] = await page.evaluate(() => (window as any).ways);
  expect(ways.some(w => w.over)).toBe(true);
  expect(ways.filter(w => !w.out)).toEqual([]);
  // Held still over the tray, they go back in.
  await page.mouse.move(box.x + box.width / 2, mid, { steps: 4 });
  await expect.poll(out, { timeout: long(3000) }).toBe(false);
  await expect(tray).toHaveClass(/held/);
  // And out again. This time they are let go in the middle of a swing over the tray, and are thrown over the battlefield.
  await page.mouse.move(left, mid, { steps: 6 });
  await expect.poll(out).toBe(true);
  await page.mouse.move(left + 40, mid, { steps: 2 });
  await fling(page, box.x + box.width / 2, mid - 60);
  await expect.poll(() => page.evaluate(() => (window as any).tray.now?.stage)).toBe('away');
  await expect(async () => {
    if (await tray.getByText('Throw it again').isVisible()) await tray.getByRole('button', { name: 'Throw for me' }).click({ timeout: long(1000) });
    await expect(tray).toContainText(/\d hits?/, { timeout: long(1500) });
  }).toPass({ timeout: long(20_000) });
  clean();
});

test('game words open info boxes on top of each other, five at most', async ({ page }) => {
  const clean = strict(page);
  await bare(page);
  await scene(page, { '0-0': [24, 30], '1-0': [24, 12] }, [{ kind: 'rubble', x: 10, y: 24, hw: 2, hh: 2 }]);
  await tap(page, 24, 30);
  const box = page.locator('.gloss');
  await page.locator('.card .term[data-term=AP]').first().hover();
  await expect(box).toHaveCount(1);
  await expect(box).toContainText('AP(1)');
  // Moving into the box keeps it, and its words open the next one.
  await box.locator('.term').first().hover();
  await expect(box).toHaveCount(2);
  await page.mouse.move(600, 300);
  await expect(box).toHaveCount(0);
  await page.locator('.card .term[data-term=AP]').first().click();
  for (let n = 1; n < 5; n++) { await box.last().locator('.term').first().click(); await expect(box).toHaveCount(n + 1); }
  await expect(box.last().locator('.term')).toHaveCount(0);
  // No box leads back to one that is already open.
  const titles = await box.locator('b').allTextContents();
  expect(new Set(titles).size).toBe(5);
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(4);
  await expect(page.locator('.tag.sel')).toHaveCount(1); // Escape was for the box, not for the unit.
  await tap(page, 40, 40);
  await expect(box).toHaveCount(0);
  await tap(page, 10, 24);
  await expect(box).toContainText('difficult ground');
  clean();
});

test('info boxes work by touch, also on words inside buttons', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).tap();
  await page.getByRole('button', { name: 'Start game' }).tap();
  await page.getByRole('button', { name: 'Bring it on' }).tap();
  const box = page.locator('.gloss');
  await scene(page, { '0-0': [24, 30], '1-0': [24, 12] });
  await page.locator('.table').tap({ position: await spot(page, 24, 30) });
  await page.locator('.prompt .term[role=button]').first().tap();
  await expect(box).toHaveCount(1);
  await box.locator('.term').first().tap();
  await expect(box).toHaveCount(2);
  for (const b of await box.all()) { const r = (await b.boundingBox())!; expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + r.width).toBeLessThanOrEqual(390); expect(r.y + r.height).toBeLessThanOrEqual(844); }
  await box.last().getByRole('button', { name: /^Close/ }).tap();
  await expect(box).toHaveCount(1);
  await box.getByRole('button', { name: /^Close/ }).tap();
  await expect(box).toHaveCount(0);
  // A long press explains the word instead of pressing the button.
  const word = page.locator('[data-act=mode] .term[data-term=Rush]').first();
  await word.scrollIntoViewIfNeeded();
  const at = (await word.boundingBox())!, p = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
  await expect(box).toHaveCount(1);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(box).toContainText('12 inches');
  await expect(page.locator('[data-act=mode][data-id=rush]')).toHaveAttribute('aria-pressed', 'false');
  clean();
});

test('a unit waits at the edge while the dice decide its jump', async ({ page }) => {
  const clean = strict(page, 'auto');
  await bare(page);
  const deck = (x: number) => ({ kind: 'high', x, y: 24, hw: 3, hh: 2, round: false, h: 4 });
  // Whoever falls lands on the objective in the middle, and stands on its base.
  for (const [rng, height] of [[1, 0.14], [5, 4]]) {
    await page.evaluate(rng => { (window as any).game.state.rng = rng; }, rng);
    await scene(page, { '0-0': [21, 24], '1-0': [24, 6] }, [deck(20), deck(28)]);
    await tap(page, 21, 24);
    await page.getByRole('button', { name: /^Advance/ }).click();
    await tap(page, 26, 24);
    await page.getByRole('button', { name: 'Confirm' }).click();
    const where = () => page.evaluate(() => { const p = (window as any).table.minis.get('0-0/0').group.position; return { x: p.x, y: p.y }; });
    await expect(page.locator('.tray')).toContainText('Warden Captain jumps');
    const edge = await where();
    expect(edge.x).toBeLessThan(23.1);
    expect(edge.y).toBeCloseTo(4, 1);
    await expect.poll(async () => (await where()).x, { timeout: long(15_000) }).toBeGreaterThan(23.3);
    await expect.poll(async () => (await where()).y, { timeout: long(15_000) }).toBeCloseTo(height, 1);
    expect(await page.evaluate(() => (window as any).speaker.heard)).toContain('jump');
    await page.evaluate(() => { (window as any).speaker.heard.length = 0; });
    await expect(page.locator('.tray')).not.toHaveClass(/hand|away/);
    await page.evaluate(() => { const s = (window as any).game.state; Object.assign(s, { active: null, pending: [] }); for (const u of s.units) Object.assign(u, { activated: false, shaken: false, hurt: 0 }); });
  }
  clean();
});

test('choose a map with the mouse or the keyboard, and keep it after a reload', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await expect(page.getByRole('radio', { name: /Random/ })).toBeChecked();
  await page.getByRole('radio', { name: /Random/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: /^Pilgrims/ })).toBeChecked();
  await page.locator('.maps label', { hasText: 'Overgrown quarter' }).click();
  await page.locator('.maps label', { hasText: 'Container yard' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.locator('.intro')).toContainText('Map: Container yard');
  await begin(page);
  const before = await state(page);
  expect(before.map).toBe('yard');
  await expect(page.locator('.legend')).toContainText('Container');
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await page.locator('.table[data-ready]').waitFor();
  expect((await state(page)).terrain).toEqual(before.terrain);
  clean();
});

test('choose where the sides start: every map shows it, and the match begins with it', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await expect(page.getByRole('radio', { name: /^Standard/ })).toBeChecked();
  const card = page.locator('.maps label', { hasText: 'Winterwatch' });
  await expect(card.locator('.flag')).toHaveCount(0);
  await page.locator('.layouts label', { hasText: 'Spec-Ops' }).click();
  await expect(card.locator('.flag')).toHaveCount(5);
  await card.click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.locator('.intro')).toContainText('5 objectives are in place already');
  await begin(page);
  const s = await state(page);
  expect([s.map, s.layout, s.phase, s.objectives.length]).toEqual(['city-3', 'quarters', 'deploy', 5]);
  await expect(page.locator('.dock')).toContainText('in your colored zone');
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await page.locator('.table[data-ready]').waitFor();
  expect((await state(page)).layout).toBe('quarters');
  clean();
});

test('a match fetches only its own models, and the next one only what is new', async ({ page }) => {
  const clean = strict(page), got: string[] = [];
  page.on('request', r => { const f = r.resourceType() === 'fetch' && new URL(r.url()).pathname.match(/\/models\/(.+)\.obj$/); if (f) got.push(f[1]); });
  const play = async (a: string, b: string) => {
    await page.getByRole('button', { name: 'Single device' }).click();
    await page.locator('#t0').selectOption(a);
    await page.locator('#t1').selectOption(b);
    await page.locator('.maps label', { hasText: 'Crash site' }).click();
    await page.getByRole('button', { name: 'Start game' }).click();
    await page.locator('.table[data-ready]').waitFor();
    // Everything had arrived by the time the table said it was ready.
    expect(await page.evaluate(() => { const t = (window as any).table, all = [...t.minis.values()]; return all.length > 5 && all.every((m: any) => m.group.children.every((o: any) => o.geometry !== t.shared.pawn)); })).toBe(true);
    return got.splice(0).sort();
  };
  await page.goto('/');
  expect(await play('meridian', 'mire')).toEqual([
    'enforcer-1', 'enforcer-2', 'enforcer-3', 'exoknight', 'krogg', 'mytoan-1', 'mytoan-2', 'mytoan-3', 'peacekeeper', 'praetor', 'slasher', 'slisk-1', 'slisk-2',
    ...['container-4x1.5', 'container-5x1.5', 'container-6x1.5', 'deck', 'mine-1', 'mine-2', 'mine-3', 'reactor', 'robot', 'rock-a', 'rock-b', 'rubble-1', 'rubble-2', 'rubble-3', 'rubble-4',
      'saucer', 'shell', 'tanks'].map(f => `terrain/${f}`)]);
  await begin(page);
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  await page.getByRole('button', { name: 'Leave the match' }).click();
  expect(await play('mire', 'canopy')).toEqual(['pontiff', 'understrider']);
  clean();
});

for (const [name, own] of [['Pine ridge', 'Pine woods'], ['Crash site', 'Container']]) test(`${name} is previewed in its place in the list, and opens with its landmarks`, async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  const card = page.locator('.maps label', { hasText: name }), outer = (await card.boundingBox())!, plan = (await card.locator('.plan').boundingBox())!;
  expect(plan.x).toBeGreaterThan(outer.x); expect(plan.y).toBeGreaterThan(outer.y);
  expect(plan.x + plan.width).toBeLessThan(outer.x + outer.width / 2); expect(plan.y + plan.height).toBeLessThan(outer.y + outer.height);
  await card.click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await begin(page);
  await expect(page.locator('.legend')).toContainText('Landmark');
  await expect(page.locator('.legend')).toContainText(own);
  await page.locator('.table[data-ready]').waitFor();
  clean();
});
test('pointing at a spell explains the spell, not its tokens', async ({ page }) => {
  const clean = strict(page);
  await meet(page, { '0-0': [40, 44], '1-0': [24, 20, 3], '0-1': [24, 30] }, [], 1, 'hotseat');
  await tap(page, 24, 20);
  await hold(page);
  const spell = page.locator('[data-act=spell]').first(), name = await page.evaluate(() => (window as any).game.state.spells[1][0].name);
  await spell.locator('small').hover();
  await expect(page.locator('.peek')).toContainText(name);
  await expect(page.locator('.peek')).toContainText(/within \d+".*hits?/);
  await page.waitForTimeout(400);
  await expect(page.locator('.gloss')).toHaveCount(0);
  clean();
});

test('a player who does nothing is told that it is their turn', async ({ page }) => {
  const clean = strict(page);
  await meet(page, { '0-0': [24, 30], '1-0': [24, 8] }, [], 0);
  const nudge = page.locator('.nudge');
  // The time counts from the last thing the player did, not from whenever the table was ready.
  await page.keyboard.press('Shift');
  await page.waitForTimeout(6000);
  await expect(nudge).toBeHidden();
  await expect(nudge).toHaveText("It's your turn", { timeout: long(8000) });
  await expect(nudge).toBeVisible();
  await tap(page, 24, 30);
  await expect(nudge).toBeHidden();
  clean();
});

test('a banner tells when a round is over, once the last move has been seen', async ({ page }) => {
  const clean = strict(page, 'auto');
  await meet(page, { '0-0': [10, 40], '1-0': [38, 8] }, [], 0, 'hotseat');
  const banner = page.locator('.banner');
  for (const [from, to] of [[[10, 40], [10, 34]], [[38, 8], [38, 14]]] as const) {
    await expect(banner).toBeHidden();
    await tap(page, from[0], from[1]);
    await page.getByRole('button', { name: /^Rush/ }).click();
    await tap(page, to[0], to[1]);
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.locator('.tag .tick')).toHaveCount(from[0] === 10 ? 1 : 0, { timeout: long(10_000) });
  }
  const lasts = stays(page, '.recess', 3000);
  await expect(banner).toContainText('Round 1 is over', { timeout: long(10_000) });
  // It covers the table, says how things stand, and gives time to read that.
  await expect(page.locator('.recess')).toBeVisible();
  await expect(banner).toContainText('Click to continue');
  if (process.env.SHOTS) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.SHOTS}/round.png` }); }
  expect(await lasts).toBe(true);
  await expect(banner).toContainText('Round 2 of 4 begins');
  expect(await page.evaluate(() => (window as any).table.minis.get('1-0/0').group.position.z)).toBeCloseTo(14, 0);
  await banner.click();
  await expect(banner).toBeHidden();
  // Dice that throw themselves don't call for anyone.
  expect(await page.evaluate(() => (window as any).speaker.heard)).not.toContain('ready');
  clean();
});

test('choices and dice share one place, in the middle at the foot of the page', async ({ page }) => {
  const clean = strict(page, 'throw');
  await page.addInitScript(() => localStorage.setItem('wargame.panel', 'shut'));
  await meet(page, { '0-0': [24, 30], '0-1': [30, 34], '1-0': [24, 18] }, [], 0);
  const middle = async (sel: string) => { const b = (await page.locator(sel).boundingBox())!; return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height)]; };
  const at = await middle('.prompt');
  expect(at[0]).toBe(640);
  await tap(page, 24, 30);
  await hold(page);
  expect(await middle('.prompt')).toEqual(at);
  // Still the same turn, so nobody is called to the table.
  await expect(page.locator('.turn')).toBeHidden();
  await page.locator('[data-act=fire]').first().click();
  await expect(page.locator('.tray')).toHaveClass(/hand/, { timeout: long(15_000) });
  await expect(page.locator('.prompt')).toBeHidden();
  expect(await middle('.tray')).toEqual(at);
  // The dice call for their player, once.
  expect(await page.evaluate(() => (window as any).speaker.heard.filter((s: string) => s === 'ready').length)).toBe(1);
  clean();
});

for (const [w, h, panel] of [[1280, 800, 'open'], [1280, 800, 'shut'], [1000, 760, 'open'], [390, 844, 'shut']] as const) test(`every message and choice is at the bottom center, ${w} wide with the battle log ${panel}`, async ({ page }) => {
  const clean = strict(page);
  await page.addInitScript(p => localStorage.setItem('wargame.panel', p), panel);
  await page.setViewportSize({ width: w, height: h });
  await meet(page, { '0-0': [24, 30], '1-0': [24, 18] }, [], 0);
  // Whatever tells or asks the player something belongs in the dock. The others are the table, its tools, what covers the page for a moment, and boxes that belong to what is pointed at or pressed.
  expect(await page.locator('.game > *').evaluateAll(l => l.filter(e => e.tagName !== 'DIALOG').map(e => e.classList[0]))).toEqual(
    ['table', 'bar', 'tools', 'dock', 'show-panel', 'panel', 'notes', 'banner', 'turn', 'tip', 'excuse', 'peek']);
  // Each kind of message in turn, on top of the choices and not over them.
  const at = await page.evaluate(async () => {
    const q = (s: string) => document.querySelector<HTMLElement>(s)!, out: Record<string, number[]> = {}, frame = () => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const box = (e: Element) => { for (const a of e.getAnimations({ subtree: true })) a.finish(); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.top, r.bottom, r.left, r.right]; };
    out.prompt = box(q('.prompt'));
    for (const s of ['.nudge', '.feat', '.ponder']) {
      const el = q(s);
      el.innerHTML = '<p>Something to read</p>';
      el.hidden = false;
      out[s] = box(el);
      el.hidden = true;
    }
    const { showProblem } = await import(/* @vite-ignore */ '/src/ui/problems.ts' as string);
    showProblem({ error: 'Boom', at: '', last: '', times: 1 });
    await frame();
    out.crash = box(q('.crash'));
    q('.crash').remove();
    const notes = q('.notes');
    notes.innerHTML = '<div class="note p1"><p>Hello</p></div>';
    notes.popover = 'manual';
    notes.showPopover();
    out.notes = box(notes);
    notes.hidePopover();
    out.panel = box(q('.panel'));
    return out;
  });
  const { panel: side, prompt, ...messages } = at;
  expect(Math.abs(prompt[0] - w / 2)).toBeLessThan(1);
  expect(h - prompt[2]).toBeLessThan(16);
  if (panel === 'open') expect(prompt[4]).toBeLessThanOrEqual(side[3]);
  for (const [name, m] of Object.entries(messages)) {
    expect(Math.abs(m[0] - w / 2), name).toBeLessThan(1);
    expect(m[2], name).toBeLessThanOrEqual(prompt[1] + 1);
    expect(prompt[1] - m[2], name).toBeLessThan(24);
  }
  // A unit's card leaves the choices in view.
  if (w > 960) {
    await tap(page, 24, 30);
    // Pressing closes the card, so it takes a move after the click to open it, however the frames fall.
    const p = await spot(page, 24, 30);
    await page.mouse.move(p.x + 2, p.y);
    await expect(page.locator('.peek')).toBeVisible();
    const [card, dock] = [(await page.locator('.peek').boundingBox())!, (await page.locator('.dock').boundingBox())!];
    expect(card.y + card.height <= dock.y || card.x >= dock.x + dock.width || card.x + card.width <= dock.x).toBe(true);
  }
  clean();
});

/** Takes the camera close to a place on the table, so that most of the rest is out of view. */
const closeTo = (page: Page, x: number, z: number) => page.evaluate(([x, z]) => {
  const t = (window as any).table, rel = t.camera.position.clone().sub(t.orbit.target).setLength(26);
  t.fly = t.back = null;
  t.orbit.target.set(x, 0, z);
  t.camera.position.copy(t.orbit.target).add(rel);
}, [x, z]);
const peeps = (page: Page) => page.evaluate(() => (window as any).table.peeps.list as { key: string; x: number; y: number; size: number }[]);

test('an enemy unit that moves out of view is shown in a round window, and the player\'s own is not', async ({ page }) => {
  const clean = strict(page);
  await meet(page, { '0-0': [40, 42], '0-1': [6, 40], '1-0': [6, 8] }, []);
  await page.evaluate(() => { (window as any).game.send = () => {}; });
  await closeTo(page, 40, 42);
  await page.waitForTimeout(300);
  expect(await peeps(page)).toEqual([]);
  const walk = (id: string, x: number, y: number) => page.evaluate(([id, x, y]) => {
    const w = window as any, t = w.table, s = structuredClone(t.view.state), u = s.units.find((k: any) => k.id === id), a = u.models[0];
    u.models = u.models.map((m: any) => ({ ...m, x: m.x + +x - a.x, y: m.y + +y - a.y }));
    t.sync(s, t.view.marks);
  }, [id, x, y] as const);
  await walk('0-1', 12, 36);
  await page.waitForTimeout(200);
  expect(await peeps(page)).toEqual([]);
  await walk('1-0', 14, 12);
  await expect.poll(async () => (await peeps(page)).map(p => p.key), { intervals: [30] }).toEqual(['1-0']);
  const [w] = await peeps(page);
  expect(w.size).toBeLessThanOrEqual(160);
  // Not just an empty circle: the picture has many colours.
  expect(await page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('.peep canvas')!, d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, set = new Set<number>(); for (let i = 0; i < d.length; i += 40) set.add(d[i] >> 3); return set.size; })).toBeGreaterThan(6);
  await expect(page.locator('.peep')).toHaveCount(0, { timeout: long(6000) });
  clean();
});

test('a die that is only partly in view gets a window too, and one that is all in view does not', async ({ page }) => {
  const clean = strict(page, 'throw');
  await meet(page, { '0-0': [40, 42], '1-0': [6, 8] }, [], 0);
  await closeTo(page, 24, 24);
  await page.waitForTimeout(300);
  // Puts a die where its middle is this far below the top of the table, in pixels, and asks how wide it is there.
  const lay = (down: number) => page.evaluate(async down => {
    const { table } = window as any, box = table.renderer.domElement.getBoundingClientRect(), p = table.camera.position.clone();
    let best = 1e9, z = 0;
    for (let i = -60; i < 48; i += 0.05) { p.set(24, 0.6, i); const y = table.seen(p).y - box.top; if (Math.abs(y - down) < best) { best = Math.abs(y - down); z = i; } }
    p.set(24, 0.6, z);
    Object.defineProperty(table.dice, 'thrown', { configurable: true, get: () => [{ position: p, scale: { x: 1.25 } }] });
    return 1.25 * table.seen(p).k as number;
  }, down);
  const wide = await lay(300);
  await page.waitForTimeout(400);
  expect(await peeps(page)).toEqual([]);
  expect(wide).toBeGreaterThan(20);
  // Its middle is in view, but its far side is not. The window leaves the rest of it free.
  await lay(14);
  await expect.poll(async () => (await peeps(page)).map(p => p.key)).toEqual(['die 0']);
  /** Is there one window, for the first die, that covers no part of this one? */
  const clear = (i: number) => page.evaluate(i => {
    const { table } = window as any, d = table.dice.thrown[i], at = table.seen(d.position), l = table.peeps.list;
    return l.length === 1 && l[0].key === 'die 0' && Math.hypot(l[0].x - at.x, l[0].y - at.y) > l[0].size / 2 + 0.86 * d.scale.x * at.k;
  }, i);
  expect(await clear(0)).toBe(true);
  // One that comes to lie under an open window makes it move.
  await page.evaluate(() => {
    const { table } = window as any, w = table.peeps.list[0], cut = table.dice.thrown[0], p = cut.position.clone();
    // Under its lower edge, so that all of it is in view.
    const to = { x: w.x, y: w.y + w.size / 2 };
    let best = 1e9, x = 0, z = 0;
    for (let i = -20; i < 68; i += 0.5) for (let j = -60; j < 60; j += 0.5) { p.set(i, 0.6, j); const s = table.seen(p), d = Math.hypot(s.x - to.x, s.y - to.y); if (d < best) { best = d; x = i; z = j; } }
    p.set(x, 0.6, z);
    const both = [cut, { position: p, scale: { x: 1.25 } }];
    Object.defineProperty(table.dice, 'thrown', { configurable: true, get: () => both });
  });
  await expect.poll(() => clear(1)).toBe(true);
  expect(await clear(0)).toBe(true);
  await lay(300);
  await expect(page.locator('.peep')).toHaveCount(0);
  clean();
});

test('each die that lands out of view gets its own small window, clear of the others and of the choices', async ({ page }) => {
  const clean = strict(page, 'throw');
  await meet(page, { '0-0': [40, 42], '1-0': [6, 8] }, [], 0);
  await closeTo(page, 38, 40);
  await page.evaluate(() => {
    const { table, tray } = window as any;
    table.dice.pick(5, tray.geo, tray.skins[0], tray.skins[0], 12, 14);
    const thrown = table.dice.fling([1, 2, 3, 4, 5], { x: 6, z: -6 }, true);
    void table.dice.play(thrown);
  });
  await expect.poll(async () => (await peeps(page)).length, { intervals: [30] }).toBe(5);
  const list = await peeps(page), dock = (await page.locator('.prompt').boundingBox())!;
  list.forEach((a, i) => {
    expect(a.size).toBeLessThanOrEqual(100);
    expect(a.y + a.size / 2 < dock.y || a.x + a.size / 2 < dock.x || a.x - a.size / 2 > dock.x + dock.width).toBe(true);
    for (const b of list.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan((a.size + b.size) / 2);
  });
  if (process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS}/peep-dice.png` }); }
  await expect(page.locator('.peep')).toHaveCount(0, { timeout: long(8000) });
  clean();
});

test('the enemy rolls in a gray tray, as large as the player\'s own', async ({ page }) => {
  const clean = strict(page, 'throw');
  await page.addInitScript(() => localStorage.setItem('wargame.panel', 'shut'));
  await meet(page, { '0-0': [24, 30], '1-0': [24, 20] }, [], 0);
  const roll = (p: number) => page.evaluate(p => { void (window as any).tray.roll({ p, dice: [5, 3, 6], need: 4, who: p ? 'Computer rolls' : 'You roll', why: 'A test', text: 'A test', key: [9999, 1], remote: !!p }, !p); }, p);
  const tray = page.locator('.tray'), size = async () => { const b = (await page.locator('.felt').boundingBox())!; return [b.width, b.height, (await tray.boundingBox())!.width]; };
  await roll(0);
  await expect(tray.locator('strong')).toHaveCount(0);
  const mine = await size();
  const page0 = page.viewportSize()!;
  expect(mine[0] / page0.width).toBeCloseTo(0.33, 2);
  expect(mine[1] / page0.height).toBeCloseTo(1 / 3, 2);
  await roll(1);
  await expect(tray.locator('strong')).toHaveText('The enemy is rolling');
  await expect(tray).toHaveClass(/foe/);
  expect(await size()).toEqual(mine);
  // Grey: no channel stands out in the felt.
  const [r, g, b] = await page.evaluate(() => (window as any).tray.felt.color.toArray() as number[]);
  expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.03);
  if (process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS}/tray-foe.png` }); }
  await roll(0);
  expect(await size()).toEqual(mine);
  await expect(tray.locator('strong')).toHaveCount(0);
  await expect(tray).not.toHaveClass(/foe/);
  expect(await page.evaluate(() => (window as any).tray.felt.color.getHexString())).toBe('27352f');
  if (process.env.SHOTS) { await page.waitForTimeout(800); await page.screenshot({ path: `${process.env.SHOTS}/tray-mine.png` }); }
  clean();
});

test('on a phone the tray is as wide as the page and half as high', async ({ page }) => {
  const clean = strict(page, 'throw');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('wargame.panel', 'shut'));
  await meet(page, { '0-0': [24, 30], '1-0': [24, 20] }, [], 0);
  await page.evaluate(() => { void (window as any).tray.roll({ p: 0, dice: [5, 3, 6, 1, 2, 4], need: 4, who: 'You roll', why: 'A test', text: 'A test', key: [9999, 1], remote: false }, true); });
  const felt = (await page.locator('.felt').boundingBox())!;
  expect(felt.x).toBeCloseTo(0, 0);
  expect(felt.width).toBeCloseTo(390, 0);
  expect(felt.height).toBeCloseTo(422, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  if (process.env.SHOTS) { await page.waitForTimeout(800); await page.screenshot({ path: `${process.env.SHOTS}/tray-phone.png` }); }
  clean();
});

test('the player picks the number of objectives, or rolls for it, against the AI too', async ({ page }) => {
  const clean = strict(page);
  const fresh = async () => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Play the AI' }).click();
    await page.getByRole('button', { name: 'Start game' }).click();
    await begin(page);
    await expect(page.locator('.prompt')).toContainText(/how many objectives/i);
    expect((await state(page)).objectivesTotal).toBe(0);
  };
  await fresh();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/markers.png` });
  await markers(page, 5);
  expect((await state(page)).objectivesTotal).toBe(5);
  await fresh();
  await page.getByRole('button', { name: 'Roll for it' }).click();
  await expect(page.locator('.log')).toContainText(/Number of objectives, D3\+2: [345]/);
  expect([3, 4, 5]).toContain((await state(page)).objectivesTotal);
  clean();
});

test('a unit goes into a building, is seen in there, and comes out again', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  const hab = { kind: 'high', x: 24, y: 24, hw: 2.25, hh: 3.28, h: 4, art: 'hab', turn: 0 };
  await scene(page, { '0-0': [30, 26], '1-0': [24, 8] }, [hab]);
  const open = () => page.evaluate(() => (window as any).table.scenery.lids.size), at = () => page.evaluate(() => { const g = (window as any).table.minis.get('0-0/0').goal; return [g.x, g.y, g.z]; });
  await tap(page, 30, 26);
  await page.getByRole('button', { name: /^Rush/ }).click();
  await tap(page, 24, 25);
  await expect(page.locator('.note')).toContainText('into the building');
  expect(await open()).toBe(1);
  // From there it takes the stairs and the ladder, and stays on the same spot. Whatever can't be reached is grey.
  const go = (name: string) => page.locator('.climbs').getByRole('button', { name }), shot = (n: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null);
  const [x0, , z0] = await at();
  await shot('storey-0');
  await expect(go('Go down')).toHaveCount(0);
  await go('Go up').click();
  expect((await at())[1]).toBeCloseTo(2.12, 1);
  expect(Math.hypot((await at())[0] - x0, (await at())[2] - z0)).toBeLessThan(1.05);
  await expect(page.locator('.note')).toContainText('floor 2');
  await expect(go('Go up')).toHaveCount(0);
  await shot('storey-1');
  await go('Climb').click();
  expect((await at())[1]).toBeCloseTo(4, 0);
  expect(await open()).toBe(0);
  await shot('storey-2');
  // The roof is remembered, so dragging or clicking around stays up there.
  await tap(page, 25, 23.5);
  expect((await at())[1]).toBeCloseTo(4, 0);
  await go('Go down').click();
  await go('Go down').click();
  await expect(go('Go down')).toHaveCount(0);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => (await state(page)).units[0].inside).toBe(0);
  await expect(page.locator('.tag', { hasText: 'Inside' })).toHaveCount(1);
  expect((await at())[1]).toBeLessThan(0.3);
  if (await page.getByRole('button', { name: 'End activation' }).count()) await page.getByRole('button', { name: 'End activation' }).click();
  await page.evaluate(() => { const g = (window as any).game, s = g.state; s.turn = 0; s.active = null; s.units[0].activated = false; localStorage.setItem('wargame.save.v1', JSON.stringify({ mode: 'hotseat', state: s })); });
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await page.locator('.table[data-ready]').waitFor();
  expect(await open()).toBe(1);
  await page.locator('.tag', { hasText: 'Inside' }).waitFor();
  const [x, , z] = await at(), p = await page.evaluate(([x, z]) => { const t = (window as any).table, m = t.minis.get('0-0/0'), v = m.group.position.clone(); v.y += 0.6; const k = t.seen(v); return { x: k.x, y: k.y }; }, [x, z]);
  await page.mouse.click(p.x, p.y);
  await page.getByRole('button', { name: /^Rush/ }).click();
  await tap(page, 31, 28);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => 'inside' in (await state(page)).units[0]).toBe(false);
  expect(await open()).toBe(0);
  clean();
});

test('only stories within reach are offered, and the choice is forgotten after leaving', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  const hab = { kind: 'high', x: 24, y: 24, hw: 2.25, hh: 3.28, h: 4, art: 'hab', turn: 0 };
  await scene(page, { '0-0': [30, 26], '1-0': [24, 8] }, [hab]);
  const y = () => page.evaluate(() => (window as any).table.minis.get('0-0/0').goal.y), go = (name: string) => page.locator('.climbs').getByRole('button', { name });
  await tap(page, 30, 26);
  await page.getByRole('button', { name: /^Advance/ }).click();
  // Straight in at the door, with too little left for the stairs.
  await tap(page, 23.5, 25.5);
  expect(await y()).toBeLessThan(0.3);
  await expect(go('Go up')).toHaveAttribute('aria-disabled', 'true');
  // A forced click doesn't wait for the buttons to be put beside the unit, which happens in the next frame.
  await expect(page.locator('.climbs')).toHaveAttribute('style', /translate/);
  await go('Go up').click({ force: true });
  expect(await y()).toBeLessThan(0.3);
  await expect(go('Go up')).toHaveAccessibleName(/Not enough movement/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/grey.png` });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: /^Rush/ }).click();
  await tap(page, 23.5, 25.5);
  await go('Go up').click();
  expect(await y()).toBeCloseTo(2.12, 1);
  await tap(page, 30, 28);
  expect(await y()).toBeLessThan(0.1);
  await tap(page, 23.5, 25.5);
  expect(await y()).toBeCloseTo(2.12, 1);
  await tap(page, 30, 28);
  await page.waitForTimeout(4200);
  await tap(page, 23.5, 25.5);
  expect(await y()).toBeLessThan(0.3);
  // Beside the wall, the ladder leads straight to the roof.
  await tap(page, 27.2, 23);
  await expect(page.locator('.climbs button')).toHaveCount(1);
  await go('Climb').click();
  expect(await y()).toBeCloseTo(4, 0);
  clean();
});

for (const mode of ['ai', 'hotseat']) test(`a unit is deployed on any floor of a building, ${mode}`, async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: mode === 'ai' ? 'Play the AI' : 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.evaluate(mode => {
    const s = (window as any).game.state;
    Object.assign(s, { phase: 'deploy', turn: 0, first: 0, seq: s.seq + 1, objectivesTotal: 3, objectives: [{ x: 24, y: 24, owner: null }], terrain: [{ kind: 'high', x: 24, y: 42, hw: 2.25, hh: 3.28, h: 4, art: 'hab', turn: 0 }] });
    for (const u of s.units) u.def.rules = [];
    localStorage.setItem('wargame.save.v1', JSON.stringify({ mode, state: s, ai: 'official' }));
  }, mode);
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await page.locator('.table[data-ready]').waitFor();
  const id = await page.evaluate(() => (window as any).game.state.units.find((u: any) => u.owner === 0 && u.def.tough < 6).id as string);
  const mini = () => page.evaluate(id => { const m = (window as any).table.minis.get(`${id}/0`); return { x: m.goal.x, y: m.goal.y, z: m.goal.z, inside: m.inside }; }, id);
  const unit = async () => (await state(page)).units.find((u: any) => u.id === id), go = (name: string) => page.locator('.climbs').getByRole('button', { name });
  const h = await mini();
  await drag(page, [h.x, h.z], [23.5, 43]);
  await expect.poll(async () => (await mini()).inside).toBe(0);
  expect((await mini()).y).toBeLessThan(0.3);
  await go('Go up').click();
  await expect.poll(async () => (await mini()).y).toBeCloseTo(2.12, 1);
  if (process.env.SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS}/deploy-${mode}.png` }); }
  await expect(go('Go up')).toHaveCount(0);
  await go('Climb').click();
  await expect.poll(mini).toMatchObject({ y: expect.closeTo(4, 0), inside: null });
  await go('Go down').click();
  await expect.poll(async () => (await mini()).y).toBeCloseTo(2.12, 1);
  if (mode === 'hotseat') {
    await expect(page.locator('.note')).toContainText('floor 2');
    expect((await unit()).status).toBe('waiting');
    await page.getByRole('button', { name: 'Confirm' }).click();
  }
  await expect.poll(async () => { const u = await unit(); return [u.status, u.inside, u.floor]; }).toEqual(['board', 0, 1]);
  if (mode === 'ai') {
    // Out again, and back on the shelf.
    await page.waitForTimeout(600);
    const p = await page.evaluate(id => { const t = (window as any).table, m = t.minis.get(`${id}/0`), v = m.group.position.clone(); v.y += 0.6; const k = t.seen(v); return { x: k.x, y: k.y }; }, id), q = await spot(page, 12, 42);
    await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(q.x + 20, q.y, { steps: 5 }); await page.mouse.move(q.x, q.y, { steps: 3 }); await page.mouse.up();
    await expect.poll(async () => { const u = await unit(); return [u.status, 'inside' in u, 'floor' in u]; }).toEqual(['board', false, false]);
    await expect(page.locator('.climbs button')).toHaveCount(0);
  }
  clean();
});

test('distances can be shown in centimeters, in the menu and during a game', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  const choose = async (name: string) => { await page.locator('.either label', { hasText: name }).click(); await expect(page.getByRole('radio', { name })).toBeChecked(); await page.getByRole('button', { name: 'Close settings' }).click(); };
  await page.getByRole('button', { name: 'Change settings' }).click();
  await choose('Centimeters');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [30, 26], '1-0': [24, 8] });
  await tap(page, 30, 26);
  await expect(page.getByRole('button', { name: /^Advance/ })).toContainText('15 cm');
  await tap(page, 40, 40);
  await expect(page.locator('body')).not.toContainText(/\d"/);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await choose('Inches');
  await tap(page, 30, 26);
  await expect(page.getByRole('button', { name: /^Advance/ })).toContainText('6"');
  clean();
});

test('another floor is offered only if there is room close to the same spot', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await scene(page, { '0-0': [28.5, 26], '0-1': [24, 24] }, [{ kind: 'high', x: 24, y: 24, hw: 2.25, hh: 3.28, h: 4, art: 'hab', turn: 0 }]);
  const crowd = (at: number[][]) => page.evaluate(at => {
    const s = structuredClone((window as any).game.state), u = s.units.find((k: any) => k.id === '0-1');
    Object.assign(u, { inside: 0, floor: 1, models: at.map(([x, y]) => ({ x, y, w: 0 })) });
    s.seq++;
    localStorage.setItem('wargame.save.v1', JSON.stringify({ mode: 'hotseat', state: s }));
  }, at);
  const up = page.locator('.climbs').getByRole('button', { name: 'Go up' });
  for (const [at, why] of [[[[23.2, 25.5], [24.8, 25.5], [24, 23.9]], 'No room there'], [[[24, 21.8]], '']] as const) {
    await crowd(at as unknown as number[][]);
    await page.reload();
    await page.getByRole('button', { name: 'Resume game' }).click();
    await page.locator('.table[data-ready]').waitFor();
    await tap(page, 28.5, 26);
    await page.getByRole('button', { name: /^Rush/ }).click();
    await tap(page, 24, 25.5);
    if (why) await expect(up).toHaveAccessibleName(new RegExp(why)); else await expect(up).not.toHaveAttribute('aria-disabled', 'true');
  }
  clean();
});

test('a unit too big for the door only knows the roof', async ({ page }) => {
  const clean = strict(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.evaluate(() => { (window as any).game.state.units.find((u: any) => u.id === '0-0').def.tough = 6; });
  await scene(page, { '0-0': [30.5, 24], '1-0': [24, 8] }, [{ kind: 'high', x: 24, y: 24, hw: 2.25, hh: 3.28, h: 4, art: 'hab', turn: 0 }]);
  const mini = () => page.evaluate(() => { const m = (window as any).table.minis.get('0-0/0'); return [m.goal.y, m.inside]; });
  await tap(page, 30.5, 24);
  await page.getByRole('button', { name: /^Rush/ }).click();
  const at = await page.evaluate(() => (window as any).table.screen({ x: 24, y: 24 }));
  await page.mouse.click(at.x, at.y);
  await expect.poll(mini).toEqual([expect.closeTo(4, 0), null]);
  await expect(page.locator('.climbs button')).toHaveCount(0);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => { const u = (await state(page)).units[0]; return [u.activated, u.inside ?? null]; }).toEqual([true, null]);
  clean();
});

test('a unit that is too wide for a gap goes through it one by one', async ({ page }) => {
  const clean = strict(page, process.env.SHOTS ? 'auto' : 'off');
  await page.goto('/');
  await page.getByRole('button', { name: 'Single device' }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  // A rock and a wall 1.5" apart, woods beside them, and five models in front.
  const wall = { kind: 'block', hw: 0.48, hh: 2.17, h: 2.17, art: 'wall', turn: 1 };
  await scene(page, { '0-0': [23.5, 27], '1-0': [44, 4] }, [
    { kind: 'block', x: 21.5, y: 23.5, hw: 1.7, hh: 1.7, h: 3.28, round: true, art: 'robot', turn: 0 },
    { ...wall, x: 25.18, y: 23.5 }, { ...wall, x: 25.18, y: 27.84 }, { ...wall, x: 25.18, y: 19.16 },
    { kind: 'woods', x: 17.3, y: 24, hw: 2.5, hh: 2.5, round: true, art: 'pine' },
  ]);
  await page.evaluate(() => {
    const k = 'wargame.save.v1', g = JSON.parse(localStorage.getItem(k)!), u = g.state.units.find((u: any) => u.id === '0-0');
    Object.assign(u.def, { models: 5, tough: 1, rules: [] });
    u.models = [[0, 0], [1, 0], [0.5, 0.866], [-0.5, 0.866], [-1, 0]].map(([x, y]) => ({ x: 22.5 + x * 1.2, y: 27.5 + y * 1.2, w: 0 }));
    localStorage.setItem(k, JSON.stringify(g));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await page.locator('.table[data-ready]').waitFor();
  const shot = (n: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null);
  await shot('gap-0');
  await drag(page, [22.5, 27.5], [22.5, 19]);
  await expect(page.locator('.note')).toContainText('Rush');
  for (let i = 0; i < 4; i++) { await shot(`gap-walk-${i}`); if (process.env.SHOTS) await page.waitForTimeout(350); }
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(async () => (await state(page)).units[0].models.every((m: any) => m.y < 21.5)).toBe(true);
  clean();
});

test('Hold has to be confirmed, like every other action', async ({ page }) => {
  const clean = strict(page);
  await meet(page, { '0-0': [24, 30], '1-0': [24, 14] }, [], 0, 'hotseat');
  const button = page.getByRole('button', { name: /^Hold/ }), stage = async () => (await state(page)).active?.stage ?? null;
  await tap(page, 24, 30);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.prompt .note')).toHaveText('Hold here, then shoot');
  expect(await stage()).toBeNull();
  // A click on the unit isn't a second click on a spot for it to go to.
  await tap(page, 24, 30);
  expect(await stage()).toBeNull();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await button.click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  // Another action takes its place, and the other way round.
  await button.click();
  await page.getByRole('button', { name: /^Advance/ }).click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Confirm' })).toHaveCount(0);
  await hold(page);
  await expect.poll(stage).toBe('shoot');
  clean();
});
