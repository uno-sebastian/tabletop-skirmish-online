import { expect, test, type Browser, type Page } from '@playwright/test';
import { autoplay, begin, fling, long, markers, spot, state, strict, tidy } from './helpers';

test.afterEach(tidy);

/** Two separate browsers' worth of storage, over real WebRTC, with a local matchmaking server. */
async function table(browser: Browser, dice: 'off' | 'throw' = 'off') {
  const host = await (await browser.newContext()).newPage(), guest = await (await browser.newContext()).newPage();
  const checks = [strict(host, dice), strict(guest, dice)];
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
  // Both players' tables start up at once here, which takes a slow machine a while.
  await expect(guest.locator('.bar')).toContainText('Hal', { timeout: long(20_000) });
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

/** Puts these units on an empty table, in round 1, for both players. It is the host's turn. */
async function clash(host: Page, guest: Page, units: Record<string, [number, number]>) {
  await begin(host);
  await begin(guest);
  await host.evaluate(units => {
    const g = (window as any).game, s = g.state;
    Object.assign(s, { terrain: [], phase: 'play', round: 1, turn: 0, first: 0, objectivesTotal: 1, objectives: [{ x: 40, y: 40, owner: null }] });
    for (const u of s.units) {
      const at = units[u.id];
      u.status = at ? 'board' : 'dead';
      u.models = at ? Array.from({ length: u.def.models }, (_, i) => ({ x: at[0] + i * 1.1, y: at[1], w: 0 })) : [];
    }
    // Any step sends the state on to the guest.
    g.send({ t: 'activate', unit: Object.keys(units).find(id => id[0] === '0' && id !== '0-0'), action: 'hold' });
    if (g.state.active) g.send({ t: 'end' });
  }, units);
  await expect.poll(async () => (await state(guest)).round).toBe(1);
}
const lead = (page: Page, id: string) => page.evaluate(id => { const m = (window as any).table.minis.get(`${id}/0`); return { x: m.group.position.x, y: m.group.position.z }; }, id);

test('each player sees what the other picks up, moves and thinks better of', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser);
  await join(guest, code);
  await clash(host, guest, { '0-0': [24, 34], '0-1': [40, 44], '1-0': [24, 8], '1-1': [6, 4] });
  // The host has acted, so it is the guest's turn.
  await expect.poll(() => guest.evaluate(() => (window as any).game.state.turn)).toBe(1);
  await expect(guest.locator('.prompt')).toContainText('hoose a unit');
  // Called to the table, by eye and by ear.
  await expect(guest.locator('.turn')).toHaveText('Your turn');
  expect(await guest.evaluate(() => (window as any).speaker.heard.includes('turn'))).toBe(true);
  await expect(guest.locator('.turn')).toBeHidden();
  await expect(host.locator('.turn')).toBeHidden();
  // On both screens the units are still on their way to where they were put, which takes a while on a slow device.
  for (const p of [host, guest]) await p.evaluate(() => (window as any).table.settled());
  const was = await lead(host, '1-0'), before = (await state(host)).seq;
  const a = await spot(guest, 24, 8), b = await spot(guest, 26, 11);
  await guest.mouse.move(a.x, a.y);
  await guest.mouse.down();
  await guest.mouse.move(b.x, b.y, { steps: 6 });
  await expect.poll(async () => (await lead(host, '1-0')).y).toBeGreaterThan(was.y + 1.5);
  await expect(host.locator('.tape-tag')).toContainText('Advance');
  // Back on its place.
  await guest.mouse.down({ button: 'right' });
  await guest.mouse.up({ button: 'right' });
  await guest.mouse.up();
  await expect.poll(async () => Math.abs((await lead(host, '1-0')).y - was.y)).toBeLessThan(0.1);
  expect((await state(host)).seq).toBe(before);
  clean();
});

test('each player sees and hears the other think of a spell, and then cast it', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser);
  await join(guest, code);
  await host.evaluate(() => {
    const s = (window as any).game.state, u = s.units.find((k: any) => k.id === '1-0');
    u.def.rules = [{ n: 'Caster', v: 1 }];
    u.tokens = 3;
    for (const k of s.units) if (k !== u) k.tokens = 0;
    s.spells[1] = ['Static Lash', 'Clear Sight'].map((name, i) => ({ name, cost: 1, kind: i ? 'bless' : 'hits', range: 18, targets: 1, hits: i ? 0 : 1, rules: [], gives: i ? 'Precise' : '' }));
  });
  await clash(host, guest, { '0-0': [24, 20], '0-1': [40, 44], '1-0': [24, 8], '1-1': [6, 4] });
  await expect.poll(() => guest.evaluate(() => (window as any).game.state.turn)).toBe(1);
  await expect(guest.locator('.turn')).toBeHidden();
  for (const p of [host, guest]) await p.evaluate(() => (window as any).table.settled());
  const sparks = (p: Page) => p.evaluate(() => (window as any).table.sparks.count), bursts = (p: Page) => p.evaluate(() => (window as any).table.sparks.bursts);
  const heard = (p: Page) => p.evaluate(() => (window as any).speaker.heard.filter((s: string) => /^(muse|cast)/.test(s)));
  const at = await spot(guest, 24, 8), before = (await state(host)).seq;
  await guest.mouse.click(at.x, at.y);
  await guest.getByRole('button', { name: /^Static Lash/ }).click();
  await expect.poll(() => sparks(host)).toBeGreaterThan(5);
  await expect.poll(() => heard(host)).toEqual(['muse.harm']);
  // Only a thought so far.
  expect([(await state(host)).seq, await bursts(host)]).toEqual([before, 0]);
  await guest.locator('.prompt').getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => sparks(host)).toBe(0);
  await guest.getByRole('button', { name: /^Clear Sight/ }).click();
  await expect.poll(() => heard(host)).toEqual(['muse.harm', 'muse.gift']);
  await guest.locator('[data-act=pick]').first().click();
  await guest.locator('[data-act=cast]').click();
  await expect.poll(() => bursts(host)).toBe(1);
  await expect.poll(() => bursts(guest)).toBe(1);
  await expect.poll(() => heard(host)).toEqual(['muse.harm', 'muse.gift', 'cast.gift']);
  await expect.poll(async () => (await state(host)).start).toMatchObject({ unit: '1-0', cast: [1] });
  // The guest's unit still has to act.
  await expect(guest.locator('.modes button')).toHaveCount(4);
  clean();
});

test('the other player sees a Caster walk part of its move and cast from there', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser);
  await join(guest, code);
  await host.evaluate(() => {
    const s = (window as any).game.state, u = s.units.find((k: any) => k.id === '1-0');
    u.def.rules = [{ n: 'Caster', v: 1 }];
    for (const k of s.units) k.tokens = k === u ? 3 : 0;
    s.spells[1] = [{ name: 'Static Lash', cost: 1, kind: 'hits', range: 12, targets: 1, hits: 1, rules: [], gives: '' }];
  });
  await clash(host, guest, { '0-0': [24, 24], '0-1': [40, 44], '1-0': [24, 8], '1-1': [6, 4] });
  await expect.poll(() => guest.evaluate(() => (window as any).speaker.heard.includes('turn')), { timeout: long(25_000) }).toBe(true);
  await expect(guest.locator('.turn')).toBeHidden();
  for (const p of [host, guest]) await p.evaluate(() => (window as any).table.settled());
  const a = await spot(guest, 24, 8);
  await guest.mouse.click(a.x, a.y);
  await expect(guest.locator('[data-act=spell]')).toBeDisabled();
  await guest.getByRole('button', { name: /^Advance/ }).click();
  const b = await spot(guest, 24, 12);
  await guest.mouse.click(b.x, b.y);
  await guest.locator('[data-act=spell]').click();
  // Both the plan and the sparks are there before anything is decided.
  await expect.poll(() => host.evaluate(() => (window as any).table.sparks.count)).toBeGreaterThan(5);
  await expect.poll(async () => (await lead(host, '1-0')).y).toBeCloseTo((await lead(guest, '1-0')).y, 0);
  expect((await state(host)).start).toBeNull();
  await guest.locator('[data-act=cast]').click();
  await expect.poll(async () => (await state(host)).start).toMatchObject({ unit: '1-0', cast: [0] });
  const used = (await state(host)).start.used;
  expect(Math.abs(used - 4)).toBeLessThan(0.4);
  await expect.poll(() => host.evaluate(() => (window as any).table.sparks.bursts)).toBe(1);
  await expect(guest.locator('.modes button').filter({ hasText: 'Hold' })).toBeDisabled();
  await expect(guest.locator('.modes button').filter({ hasText: 'Rush' })).toContainText('left');
  clean();
});

test('both players hear the music of a spell while one may resist it and while its die is rolled', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser, 'throw');
  await join(guest, code);
  await host.evaluate(() => {
    const s = (window as any).game.state;
    for (const k of s.units) k.tokens = 0;
    for (const id of ['0-0', '1-0']) { const u = s.units.find((k: any) => k.id === id); u.def.rules = [{ n: 'Caster', v: 1 }]; u.tokens = 2; }
    s.spells[1] = [{ name: 'Static Lash', cost: 1, kind: 'hits', range: 18, targets: 1, hits: 1, rules: [], gives: '' }];
  });
  await clash(host, guest, { '0-0': [24, 20], '0-1': [40, 44], '1-0': [24, 8], '1-1': [6, 4] });
  await expect.poll(() => guest.evaluate(() => (window as any).game.state.turn)).toBe(1);
  const music = (p: Page) => p.evaluate(() => (window as any).speaker.scene as string), both = async () => [await music(host), await music(guest)];
  // The units taken off for this test get a slide first, and it rings once that is over.
  await expect.poll(() => guest.evaluate(() => (window as any).speaker.heard.includes('turn')), { timeout: long(25_000) }).toBe(true);
  expect(await both()).toEqual(['calm', 'calm']);
  await guest.evaluate(() => (window as any).game.send({ t: 'cast', unit: '1-0', spell: 0, targets: ['0-0'], boost: 0 }));
  await expect(host.locator('.prompt')).toContainText('Resist the spell?', { timeout: long(15_000) });
  await expect.poll(both).toEqual(['magic', 'magic']);
  // However long the other player takes to decide.
  await host.waitForTimeout(2500);
  expect(await both()).toEqual(['magic', 'magic']);
  await host.getByRole('button', { name: /^Spend 1/ }).click();
  // The die waits in the hand of whoever casts.
  await expect(guest.locator('.tray')).toHaveClass(/hand/, { timeout: long(15_000) });
  await expect(host.locator('.tray')).toBeVisible({ timeout: long(15_000) });
  await host.waitForTimeout(2500);
  expect(await both()).toEqual(['magic', 'magic']);
  clean();
});

test('dice thrown over the battlefield are seen and heard by the other player', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser, 'throw');
  await join(guest, code);
  await clash(host, guest, { '0-0': [24, 30], '0-1': [40, 44], '1-0': [24, 20], '1-1': [6, 4] });
  await expect.poll(() => guest.evaluate(() => (window as any).game.state.turn)).toBe(1);
  await guest.evaluate(() => { const g = (window as any).game; g.send({ t: 'activate', unit: '1-1', action: 'hold' }); });
  await expect.poll(() => host.evaluate(() => { const s = (window as any).game.state; return s.active ? 'active' : s.turn; })).not.toBe(1);
  if ((await state(host)).active) await guest.evaluate(() => (window as any).game.send({ t: 'end' }));
  await expect.poll(async () => (await state(host)).turn).toBe(0);
  await host.evaluate(() => { const g = (window as any).game; g.send({ t: 'activate', unit: '0-0', action: 'hold' }); const w = g.state.units.find((u: any) => u.id === '0-0').def.weapons.findIndex((x: any) => x.range >= 18); g.send({ t: 'shoot', weapon: w, target: '1-0' }); });
  const tray = host.locator('.tray'), theirs = guest.locator('.tray');
  await expect(tray).toHaveClass(/hand/, { timeout: long(15_000) });
  await expect(theirs).toBeVisible({ timeout: long(15_000) });
  // The guest can't throw them, and nothing is given away until the host does.
  await expect(theirs.getByRole('button', { name: 'Throw for me' })).toBeHidden();
  await expect(guest.locator('.prompt')).toContainText('Hal rolls');
  const stage = (p: Page) => p.evaluate(() => (window as any).tray.now?.stage), busy = (p: Page) => p.evaluate(() => (window as any).table.dice.busy);
  await guest.waitForTimeout(1000);
  expect(await stage(guest)).toBe('hand');
  const die = await host.evaluate(() => (window as any).tray.where()), over = await spot(host, 24, 25);
  await host.mouse.move(die.x, die.y);
  await host.mouse.down();
  await host.mouse.move(over.x, over.y, { steps: 8 });
  await expect.poll(() => busy(guest)).toBe(true);
  expect(await stage(guest)).toBe('hand');
  await guest.evaluate(() => { (window as any).speaker.heard.length = 0; });
  await host.mouse.move(over.x - 60, over.y, { steps: 4 });
  await fling(host, over.x + 60, over.y + 10);
  await expect.poll(() => stage(guest), { intervals: [30] }).toBe('away');
  await expect.poll(() => guest.evaluate(() => (window as any).speaker.heard.some((x: any) => /die\./.test(JSON.stringify(x))))).toBe(true);
  await expect(theirs).toContainText(/\d hits?|again/, { timeout: long(15_000) });
  clean();
});

test('messages stand in the battle log where they were said, and flags glide to where the other player holds them', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser);
  await join(guest, code);
  await begin(host);
  await begin(guest);
  for (const p of [host, guest]) await p.locator('.table[data-ready]').waitFor();
  const turn = async () => ((await state(host)).turn === 0 ? [host, guest] : [guest, host]);
  await markers((await turn())[0]);
  for (const p of [host, guest]) await expect.poll(async () => (await state(p)).objectivesTotal).toBe(4);
  // Who places the first one is rolled for after that.
  const [me, foe] = await turn();
  const total = (await state(host)).objectivesTotal;
  const flag = (p: Page, i = 0) => p.evaluate(i => { const f = (window as any).table.flags[i], a = f.group.position; return { x: a.x, y: a.z, still: !f.move && !f.chase }; }, i);
  const count = (p: Page) => p.evaluate(() => (window as any).table.flags.length);
  // All of them stand beside the board at first, on both screens.
  expect([await count(me), await count(foe)]).toEqual([total, total]);
  for (const p of [me, foe]) { const f = await flag(p, total - 1); expect(f.x < 0 || f.x > 48).toBe(true); }
  await me.locator('.say input').fill('Here goes');
  await me.keyboard.press('Enter');
  await expect(foe.locator('.log li').first()).toContainText('Here goes');
  const to = await me.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p), { official } = await load('/src/ai/official.ts');
    return official.choose((window as any).game.state).to as { x: number; y: number };
  });
  const home = await me.evaluate(() => { const g = (window as any).table.flags[0].goal; return (window as any).table.screen({ x: g.x, y: g.z }) as { x: number; y: number }; }), at = await spot(me, to.x, to.y);
  // Notes every place it is seen in, to tell gliding from jumping.
  await foe.evaluate(() => {
    const w = window as any, seen: number[][] = w.seen = [];
    const look = () => { const a = w.table.flags[0].group.position; seen.push([a.x, a.z]); requestAnimationFrame(look); };
    look();
  });
  await me.mouse.move(home.x, home.y);
  await me.mouse.down();
  await me.mouse.move(at.x, at.y, { steps: 8 });
  await expect.poll(async () => { const f = await flag(foe); return Math.hypot(f.x - to.x, f.y - to.y); }).toBeLessThan(1.5);
  expect((await state(foe)).objectives).toHaveLength(0);
  await me.mouse.up();
  await me.getByRole('button', { name: 'Place it here' }).click();
  await expect.poll(async () => (await state(foe)).objectives.length).toBe(1);
  await expect.poll(async () => (await flag(foe)).still).toBe(true);
  expect(await count(foe)).toBe(total);
  const path = await foe.evaluate(() => (window as any).seen as number[][]), whole = Math.hypot(path[0][0] - to.x, path[0][1] - to.y);
  expect(path.filter((p, i) => i && Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) > 0.02).length).toBeGreaterThan(4);
  expect(whole).toBeGreaterThan(4);
  clean();
});

test('players send each other messages, which are read, answered and put away', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser);
  await join(guest, code);
  // The host's welcome is still open, and must not hide what the guest says.
  await begin(guest);
  await guest.getByLabel('Message Hal').fill('  Good luck! <b>You will need it</b> ');
  await guest.getByRole('button', { name: 'Send' }).click();
  await expect(guest.locator('.say small')).toHaveText('Sent');
  await expect(guest.getByLabel('Message Hal')).toHaveValue('');
  // It pops up only for the other player, but both have it in the battle log, as plain text.
  await expect(guest.locator('.log .said')).toHaveText('Gia Good luck! <b>You will need it</b>');
  await expect(host.locator('.log .said.p1')).toHaveText('Gia Good luck! <b>You will need it</b>');
  await expect(guest.locator('.note[class*=" p"]')).toHaveCount(0);
  const note = host.locator('.notes .note');
  await expect(note.locator('p')).toHaveText('Good luck! <b>You will need it</b>');
  await expect(note.locator('> b')).toHaveText('Gia');
  expect(await note.evaluate(el => getComputedStyle(el).borderLeftWidth)).toBe('6px');
  expect(await host.evaluate(() => (window as any).speaker.heard.includes('note'))).toBe(true);
  // It lies on top of the welcome.
  expect(await note.evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).toBe(true);
  await begin(host);
  await host.locator('.panel').getByRole('button', { name: /hide|close/i }).first().click();
  await expect(host.getByLabel('Message Gia')).toBeHidden();
  // Reply opens the battle log and is ready to type.
  await note.getByRole('button', { name: 'Reply' }).click();
  await expect(note).toHaveCount(0);
  await expect(host.getByLabel('Message Gia')).toBeFocused();
  await host.keyboard.type('And you');
  await host.keyboard.press('Enter');
  const answer = guest.locator('.notes .note');
  await expect(answer).toContainText('And you');
  await expect(guest.locator('.log .said')).toHaveText(['Hal And you', 'Gia Good luck! <b>You will need it</b>']);
  await answer.getByRole('button', { name: 'Close' }).click();
  await expect(guest.locator('.notes')).toBeHidden();
  // Answering while a dialog is open closes it, as nothing can be typed behind it.
  await guest.getByLabel('Message Hal').fill('Ready?');
  await guest.keyboard.press('Enter');
  await expect(note).toContainText('Ready?');
  await host.getByRole('button', { name: 'Leave' }).click();
  await note.getByRole('button', { name: 'Reply' }).click();
  await expect(host.locator('.sure')).toHaveCount(0);
  await expect(host.getByLabel('Message Gia')).toBeFocused();
  // Nobody is there to read it any more.
  await host.getByRole('button', { name: 'Leave' }).click();
  await host.getByRole('button', { name: 'Leave the match' }).click();
  await expect(guest.locator('.say button')).toBeDisabled();
  clean();
});

/** How loud the other player's microphone comes in, at most, within a second and a half. */
const loudness = (p: Page) => p.evaluate(async () => {
  const a = (window as any).speaker.caller as HTMLAudioElement | null;
  if (!a?.srcObject) return 0;
  const ctx = new AudioContext(), ear = ctx.createAnalyser(), data = new Float32Array(ear.fftSize);
  ctx.createMediaStreamSource(a.srcObject as MediaStream).connect(ear);
  let most = 0;
  for (let i = 0; i < 75; i++) { await new Promise(ok => setTimeout(ok, 20)); ear.getFloatTimeDomainData(data); most = Math.max(most, ...data.map(Math.abs)); }
  await ctx.close();
  return most;
});
const caller = (p: Page) => p.evaluate(() => { const a = (window as any).speaker.caller as HTMLAudioElement | null; return a && { paused: a.paused, muted: a.muted, volume: a.volume }; });

test('players talk to each other, and turn themselves or the other one off', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser);
  for (const p of [host, guest]) await p.context().grantPermissions(['microphone']);
  await join(guest, code);
  await begin(host);
  const mic = (p: Page) => p.locator('.tools [data-act=mic]');
  await expect(mic(host)).toHaveText('Mic: Off');
  await mic(host).click();
  await expect(mic(host)).toHaveText('Mic: On', { timeout: long(15_000) });
  await expect(host.locator('.side.p0 .live')).toBeVisible();
  // The guest is told, even with the welcome still open, and hears it without having to do anything.
  await expect(guest.locator('.side.p0 .live')).toBeVisible();
  const note = guest.locator('.notes .note');
  await expect(note).toContainText('Hal');
  await expect(note).toContainText('turned on their microphone');
  await expect.poll(() => caller(guest)).toEqual({ paused: false, muted: false, volume: 1 });
  await expect.poll(() => loudness(guest), { timeout: long(15_000) }).toBeGreaterThan(0.01);
  expect(await caller(host)).toBeNull();
  // And answers.
  await note.getByRole('button', { name: 'Talk back' }).click();
  await expect(note).toHaveCount(0);
  await expect(mic(guest)).toHaveText('Mic: On', { timeout: long(15_000) });
  await expect.poll(() => loudness(host), { timeout: long(15_000) }).toBeGreaterThan(0.01);
  await expect(host.locator('.notes .note')).toHaveCount(0);
  if (process.env.SHOTS) for (const [n, p] of [['host', host], ['guest', guest]] as const) await p.screenshot({ path: `${process.env.SHOTS}/voice-${n}.png` });
  // The game's own sounds are another matter.
  await host.getByRole('button', { name: 'Mute sound' }).click();
  expect(await caller(host)).toEqual({ paused: false, muted: false, volume: 1 });
  await host.getByRole('button', { name: 'Mute Gia' }).click();
  expect((await caller(host))!.muted).toBe(true);
  await host.getByRole('button', { name: 'Mute Gia' }).click();
  // How loud the other one is can be set right beside the microphone, and is the same as in the settings.
  const slider = host.getByRole('slider', { name: 'Volume of Gia' });
  await host.getByRole('button', { name: 'Mute Gia' }).click();
  const at = (await slider.boundingBox())!;
  await host.mouse.move(at.x + at.width - 9, at.y + at.height / 2);
  await host.mouse.down();
  await host.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 4 });
  // Somebody else's move draws the page again, which must not take the slider away.
  await guest.evaluate(() => (window as any).game.live({ k: 'say', text: 'Louder?' }));
  await expect(host.locator('.notes .note')).toContainText('Louder?');
  await host.mouse.up();
  await expect(host.locator('.tools .hear output')).toHaveText('50%');
  // Moving it also ends the mute, and the keys work the table again.
  expect(await caller(host)).toEqual({ paused: false, muted: false, volume: 0.5 });
  await expect(slider).not.toBeFocused();
  if (process.env.SHOTS) await host.screenshot({ path: `${process.env.SHOTS}/voice-slider.png` });
  await host.getByRole('button', { name: 'Settings', exact: true }).click();
  await host.locator('.levels summary').click();
  await expect(host.locator('.levels [data-group=voice]')).toHaveValue('50');
  await host.locator('.levels [data-group=voice]').fill('80');
  expect((await caller(host))!.volume).toBe(0.8);
  await host.getByRole('button', { name: 'Close settings' }).click();
  await expect(slider).toHaveValue('80');
  // The voice makes a little room for the bell of "Your turn".
  await host.getByRole('button', { name: 'Mute sound' }).click();
  await expect.poll(() => host.evaluate(() => (window as any).speaker.on)).toBe(true);
  expect(await host.evaluate(() => { const s = (window as any).speaker; s.play('turn'); return s.caller.volume; })).toBeCloseTo(0.8 * 0.85);
  await expect.poll(async () => (await caller(host))!.volume).toBe(0.8);
  // Off is really off.
  const track = await host.evaluateHandle(() => (window as any).game.voice.stream.getTracks()[0] as MediaStreamTrack);
  await mic(host).click();
  await expect(mic(host)).toHaveText('Mic: Off');
  expect(await track.evaluate(t => t.readyState)).toBe('ended');
  await expect(guest.locator('.side.p0 .live')).toHaveCount(0);
  await expect.poll(() => caller(guest)).toBeNull();
  await expect(mic(guest)).toHaveText('Mic: On');
  // It ends with the game.
  await host.getByRole('button', { name: 'Leave' }).click();
  await host.getByRole('button', { name: 'Leave the match' }).click();
  await expect(guest.locator('.prompt')).toContainText('The host left the game');
  await expect(mic(guest)).toHaveText('Mic: Off');
  await expect(mic(guest)).toBeDisabled();
  expect(await caller(host)).toBeNull();
  clean();
});

test('a conversation goes on by itself after the connection was lost', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser);
  for (const p of [host, guest]) await p.context().grantPermissions(['microphone']);
  await join(guest, code);
  await begin(host);
  await begin(guest);
  const mic = (p: Page) => p.locator('.tools [data-act=mic]');
  for (const p of [host, guest]) await mic(p).click();
  for (const p of [host, guest]) await expect(mic(p)).toHaveText('Mic: On', { timeout: long(15_000) });
  // Everything between the two breaks off, as when the network goes away.
  await guest.evaluate(() => { const { peer, id } = (window as any).game.voice.partner; for (const c of [...peer.connections[id]]) c.close(); });
  await expect(mic(guest)).toHaveText('Mic: Connecting');
  for (const p of [host, guest]) {
    await expect(mic(p)).toHaveText('Mic: On', { timeout: long(20_000) });
    await expect(p.locator('.side .live')).toHaveCount(2);
    await expect.poll(() => loudness(p), { timeout: long(15_000) }).toBeGreaterThan(0.01);
  }
  clean();
});

test('without leave to use the microphone the game goes on and says why', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser);
  await join(guest, code);
  await begin(host);
  await host.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }; });
  await host.locator('.tools [data-act=mic]').click();
  await expect(host.locator('.notes .note')).toContainText('did not allow the microphone');
  await expect(host.locator('.tools [data-act=mic]')).toHaveText('Mic: Off');
  await expect(guest.locator('.side .live')).toHaveCount(0);
  await expect(host.locator('.prompt')).toBeVisible();
  clean();
});

test('a game that was left can be resumed with a new code, and the guest gets the same side back', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser);
  await join(guest, code);
  await autoplay(host);
  await autoplay(guest);
  await expect.poll(async () => (await state(host)).round, { timeout: long(30_000) }).toBeGreaterThan(0);
  for (const p of [host, guest]) await p.evaluate(() => clearInterval((window as any).bot));
  await host.waitForTimeout(500);
  const was = await state(host);
  await host.getByRole('button', { name: 'Leave' }).click();
  await expect(host.locator('.sure')).toContainText('It is saved');
  await host.getByRole('button', { name: 'Leave the match' }).click();
  await expect(guest.locator('.prompt')).toContainText('The host left the game');
  // From here on it is the last round, so that the end is not far off.
  was.round = await host.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p), { ROUNDS } = await load('/src/engine/types.ts'), k = 'wargame.online.v1';
    localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)!), round: ROUNDS }));
    return ROUNDS as number;
  });
  // Even after the page was closed.
  await host.reload();
  const resume = host.getByRole('button', { name: 'Resume online game' });
  await expect(resume).toContainText('Gia');
  await resume.click();
  await expect(host.locator('.code')).toHaveText(/^\w{6}$/);
  const again = (await host.locator('.code').textContent())!;
  expect(again).not.toBe(code);
  await guest.goto('/');
  await guest.goto(`/#join=${again}`);
  // Another team makes no difference.
  await guest.locator('#t0').selectOption('cinder');
  await guest.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(guest.locator('.bar')).toContainText('Hal', { timeout: long(20_000) });
  expect(await state(host)).toEqual(was);
  expect(await state(guest)).toEqual({ ...was, rng: 0 });
  // And it goes on to the end, after which there is nothing left to resume.
  await autoplay(host);
  await autoplay(guest);
  await expect(host.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: long(45_000) });
  expect(await host.evaluate(() => localStorage.getItem('wargame.online.v1'))).toBeNull();
  clean();
});

for (const [picked, hosts, guests] of [
  [['Green', 'Violet'], 'rgb(47, 122, 58)', 'rgb(138, 59, 162)'],
  [['Blue', 'Blue'], 'rgb(73, 94, 117)', 'rgb(34, 102, 180)'],
  [['Black', 'Black'], 'rgb(18, 20, 23)', 'rgb(80, 85, 93)'],
] as const) test(`both screens show the same colors, ${picked.join(' against ')}, and each player's own dice size`, async ({ browser }) => {
  const host = await (await browser.newContext()).newPage(), guest = await (await browser.newContext()).newPage(), checks = [strict(host), strict(guest)];
  await host.addInitScript(() => localStorage.setItem('wargame.dice', localStorage.getItem('wargame.dice') ?? '50'));
  await guest.addInitScript(() => localStorage.setItem('wargame.dice', localStorage.getItem('wargame.dice') ?? '12'));
  await host.goto('/');
  await host.getByRole('button', { name: 'Host a game' }).click();
  await host.getByLabel('Your name').fill('Hal');
  await host.getByTitle(picked[0]).click();
  await host.getByRole('button', { name: 'Get a code' }).click();
  const code = (await host.locator('.code').textContent())!;
  await guest.goto(`/#join=${code}`);
  await guest.getByLabel('Your name').fill('Gia');
  await guest.getByTitle(picked[1]).click();
  await guest.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(guest.locator('.bar')).toContainText('Hal', { timeout: long(20_000) });
  for (const p of [host, guest]) {
    await expect(p.locator('.side.p0 b')).toHaveCSS('background-color', hosts);
    await expect(p.locator('.side.p1 b')).toHaveCSS('background-color', guests);
  }
  const sizes = (p: Page) => p.evaluate(() => [0, 1].map(k => (window as any).tray.mm(k)));
  expect([await sizes(host), await sizes(guest)]).toEqual([[50, 12], [50, 12]]);
  await begin(guest);
  await guest.getByRole('button', { name: 'Settings', exact: true }).click();
  await guest.locator('.settings-box').getByRole('button', { name: 'Normal' }).click();
  await expect.poll(() => sizes(host)).toEqual([50, 16]);
  expect(await sizes(guest)).toEqual([50, 16]);
  if (process.env.SHOTS && picked[0] === picked[1]) { await guest.keyboard.press('Escape'); await guest.screenshot({ path: `${process.env.SHOTS}/same-${picked[0]}.png` }); }
  checks.forEach(c => c());
});

test('the host decides on inches or centimeters for both, and the guest gets their own back afterwards', async ({ browser }) => {
  const { host, guest, code, clean } = await table(browser), deploy = (p: Page) => p.locator('.either'), open = (p: Page) => p.getByRole('button', { name: 'Settings', exact: true }).click();
  await guest.addInitScript(() => localStorage.setItem('wargame.measures', 'cm'));
  await join(guest, code);
  await begin(host);
  await begin(guest);
  // Any length on the page will do.
  await guest.evaluate(() => { const p = document.createElement('p'); p.className = 'length'; p.textContent = 'It is 6" long'; document.querySelector('.game')!.append(p); });
  const length = guest.locator('.length');
  await expect(length).toHaveText('It is 6" long');
  await open(guest);
  await expect(guest.getByRole('radio', { name: 'Inches' })).toBeChecked();
  await expect(guest.getByRole('radio', { name: 'Centimeters' })).toBeDisabled();
  await expect(deploy(guest)).toContainText('The host chose this');
  await open(host);
  await deploy(host).locator('label', { hasText: 'Centimeters' }).click();
  await expect(length).toHaveText('It is 15 cm long');
  await expect(guest.getByRole('radio', { name: 'Centimeters' })).toBeChecked();
  await deploy(host).locator('label', { hasText: 'Inches' }).click();
  await expect(length).toHaveText('It is 6" long');
  await guest.keyboard.press('Escape');
  await guest.getByRole('button', { name: 'Leave' }).click();
  await guest.getByRole('button', { name: 'Leave the match' }).click();
  await guest.getByRole('button', { name: 'Change settings' }).click();
  await expect(guest.getByRole('radio', { name: 'Centimeters' })).toBeChecked();
  clean();
});
