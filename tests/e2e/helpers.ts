import { expect, type Page } from '@playwright/test';

/**
 * Fails the test on any page error. Dice and movement are shown instantly unless `dice` says otherwise, so tests
 * don't wait for animations.
 */
export function strict(page: Page, dice: 'off' | 'auto' | 'throw' = 'off') {
  page.addInitScript(d => { localStorage.setItem('wargame.dice', d); localStorage.setItem('wargame.panel', 'open'); }, dice);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  return () => expect(errors).toEqual([]);
}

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
  const a = await spot(page, ...from), b = await spot(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

/** Swings the mouse there and lets go at once. Waiting for the page in between would look like the hand had stopped. */
export const fling = (page: Page, x: number, y: number) => Promise.all([page.mouse.move(x, y), page.mouse.up()]);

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
