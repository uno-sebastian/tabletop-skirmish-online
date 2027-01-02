import { expect, type Browser, type Page } from '@playwright/test';

/**
 * Fails the test on any page error. Dice and movement are shown instantly unless `dice` says otherwise, so tests
 * don't wait for animations.
 */
export function strict(page: Page, dice: 'off' | 'auto' | 'throw' = 'off') {
  page.addInitScript(d => { localStorage.setItem('wargame.test.dice', d); localStorage.setItem('wargame.test.scream', 'off'); localStorage.setItem('wargame.panel', 'open'); }, dice);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  return () => expect(errors).toEqual([]);
}

/**
 * Closes every page a test opened by itself. Playwright only closes the one it hands out, and the others would go on drawing
 * their tables behind the tests that follow, which made those several times slower in CI.
 */
export const tidy = async ({ browser }: { browser: Browser }) => { await Promise.all(browser.contexts().map(c => c.close())); };

/** Makes this page play its own side with the official AI, through the same session the buttons use. */
export const autoplay = (page: Page) => page.evaluate(async () => {
  const load = (p: string) => import(/* @vite-ignore */ p);
  const { official } = await load('/src/ai/official.ts');
  const { actor } = await load('/src/engine/game.ts');
  const w = window as any;
  let sent = -1;
  w.bot = setInterval(() => {
    // The AI waits for the welcome to be closed.
    document.querySelector<HTMLElement>('[data-act=begin]')?.click();
    // Reads fast.
    document.querySelector<HTMLElement>('.feat:not([hidden])')?.click();
    const g = w.game;
    if (g.state.phase === 'over' || g.notice || sent === g.state.seq) return;
    if (g.me !== null && actor(g.state) !== g.me) return;
    sent = g.state.seq;
    g.send(official.choose(g.state));
  }, 15);
});

export const state = (page: Page) => page.evaluate(() => (window as any).game.state);

/** Closes the welcome before a match. */
export const begin = (page: Page) => page.getByRole('button', { name: 'Bring it on' }).click();
/** Settles on this many objectives, which comes before anyone places one. */
export const markers = (page: Page, n = 4) => page.getByRole('button', { name: `Play with ${n} objectives` }).click();

/** Lets the selected unit hold. */
export async function hold(page: Page) {
  await page.getByRole('button', { name: /^Hold/ }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
}
/** Clicks the board at a position in inches. */
export async function tap(page: Page, x: number, y: number) {
  const p = await spot(page, x, y);
  await page.mouse.click(p.x, p.y);
}
export const spot = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => (window as any).table.screen({ x, y }) as { x: number; y: number }, [x, y]);

/** Drags from one place on the board to another. */
export async function drag(page: Page, from: [number, number], to: [number, number]) {
  // A unit put back a moment ago may still be on its way.
  await page.evaluate(() => (window as any).table.settled());
  // Nor can the mouse aim while the camera is moving.
  await page.waitForFunction(() => !(window as any).table.fly);
  const a = await spot(page, ...from), b = await spot(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

/** Swings the mouse there and lets go at once. Waiting for the page in between would look like the hand had stopped. */
export const fling = (page: Page, x: number, y: number) => Promise.all([page.mouse.move(x, y), page.mouse.up()]);

/**
 * Moves the mouse from one place on the page to another as a hand does: steadily, whether or not the page keeps up. Waiting for
 * the page at each step would look like a hand that rests now and then, as a slow machine can take longer than the game's limits.
 */
export async function sweep(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 25) {
  const sent: Promise<void>[] = [];
  for (let i = 1; i <= steps; i++) {
    sent.push(page.mouse.move(from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps));
    await new Promise(ok => setTimeout(ok, 40));
  }
  await Promise.all(sent);
}

/** Two clicks in quick succession. Playwright's own waits for the page in between, which can be too slow for a double click. */
export const twice = (page: Page, x: number, y: number) => Promise.all([
  page.mouse.move(x, y), page.mouse.down({ clickCount: 1 }), page.mouse.up({ clickCount: 1 }), page.mouse.down({ clickCount: 2 }), page.mouse.up({ clickCount: 2 }),
]);

/**
 * Whether something that is yet to appear is still there this many milliseconds later. Call it before, and await it after. The
 * page keeps the time itself, because a test can notice late that something has appeared.
 */
export function stays(page: Page, selector: string, ms: number): Promise<boolean> {
  const answer = page.evaluate(([selector, ms]) => new Promise<boolean>(ok => {
    const there = () => !!document.querySelector(selector)?.checkVisibility();
    const look = () => { if (there()) setTimeout(() => ok(there()), ms); else requestAnimationFrame(look); };
    look();
  }), [selector, ms] as const);
  // If the test fails before it asks, that is the failure to report.
  answer.catch(() => {});
  return answer;
}

/** For things that take many frames. CI machines draw several times slower. */
export const long = (ms: number) => (process.env.CI ? ms * 4 : ms);

/** Restarts the open game in round 1 with only these units, at [x, y, spell tokens], on this terrain. */
export async function scene(page: Page, units: Record<string, number[]>, terrain: object[] = [], turn = 0) {
  await page.evaluate(({ units, terrain, turn }) => {
    const s = (window as any).game.state;
    Object.assign(s, { terrain, phase: 'play', round: 1, turn, first: turn, seq: s.seq + 1, objectives: [{ x: 24, y: 24, owner: null }] });
    for (const u of s.units) {
      const at = units[u.id];
      u.status = at ? 'board' : 'reserve';
      if (at) { u.models = [{ x: at[0], y: at[1], w: 0 }]; u.tokens = at[2] ?? 0; }
    }
    localStorage.setItem('wargame.save.v1', JSON.stringify({ mode: 'hotseat', state: s }));
  }, { units, terrain, turn });
  await page.reload();
  await page.getByRole('button', { name: 'Resume game' }).click();
  await page.locator('.table[data-ready]').waitFor();
}

/**
 * A match against the AI, with these units at [x, y, spell tokens, wounds] and exactly these dice. The computer is Mire Brood,
 * whose Matriarch casts, and it is the turn of `turn`. Each side knows one spell, of this `kind`.
 * `rules` gives units one more special rule.
 */
export async function meet(page: Page, units: Record<string, number[]>, dice: number[], turn = 1, mode = 'ai', kind = 'hits', rules: Record<string, string> = {}) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the AI' }).click();
  await page.locator('#t0').selectOption('cinder');
  await page.locator('#t1').selectOption('mire');
  await page.getByRole('button', { name: 'Start game' }).click();
  await page.evaluate(({ units, turn, mode, kind, rules }) => {
    const s = (window as any).game.state;
    Object.assign(s, { seq: s.seq + 1, terrain: [], phase: 'play', round: 1, turn, first: turn, objectives: [{ x: 40, y: 40, owner: null }] });
    // One spell each, so there is no doubt about which it will be.
    s.spells = s.spells.map((l: any[]) => l.filter(x => x.kind === kind).sort((a, b) => a.cost - b.cost).slice(0, 1));
    for (const u of s.units) {
      const at = units[u.id];
      u.status = at ? 'board' : 'dead';
      u.models = at ? Array.from({ length: u.def.models }, (_, i) => ({ x: at[0] + i * 1.1, y: at[1], w: i === u.def.models - 1 ? at[3] ?? 0 : 0 })) : [];
      u.tokens = at?.[2] ?? 0;
      if (rules[u.id]) u.def.rules.push({ n: rules[u.id] });
    }
    localStorage.setItem('wargame.save.v1', JSON.stringify({ mode, state: s, ai: 'official' }));
  }, { units, turn, mode, kind, rules });
  await page.reload();
  await page.evaluate(async dice => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    (await load('/src/engine/rng.ts')).riggedDice.push(...dice);
    const w = window as any, notes: any[] = w.notes = [];
    const look = () => {
      const el = document.querySelector<HTMLElement>('.feat'), tray = document.querySelector<HTMLElement>('.tray');
      if (el && tray && w.game) {
        const n = { card: el.hidden ? '' : el.innerText.replace(/\s+/g, ' '), tray: tray.hidden ? '' : tray.querySelector<HTMLElement>('header')!.innerText.replace(/\s+/g, ' '), seq: w.game.state.seq }, last = notes[notes.length - 1];
        if (!last || last.card !== n.card || last.tray !== n.tray || last.seq !== n.seq) notes.push({ ...n, t: performance.now(), heard: [...w.speaker.heard] });
      }
      requestAnimationFrame(look);
    };
    look();
  }, dice);
  await page.getByRole('button', { name: 'Resume game' }).click();
  await page.locator('.table[data-ready]').waitFor();
}
