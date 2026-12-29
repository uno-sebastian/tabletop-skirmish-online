import { expect, type Page } from '@playwright/test';

/** Fails the test on any page error. */
export function strict(page: Page) {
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
    const g = w.game;
    if (g.state.phase === 'over' || g.notice || sent === g.state.seq) return;
    if (g.me !== null && actor(g.state) !== g.me) return;
    sent = g.state.seq;
    g.send(official.choose(g.state));
  }, 15);
});

export const state = (page: Page) => page.evaluate(() => (window as any).game.state);

/** Clicks the board at a position in inches. */
export async function tap(page: Page, x: number, y: number) {
  const p = await page.evaluate(([bx, by]) => {
    const svg = document.querySelector('.table svg') as SVGSVGElement;
    const q = new DOMPoint(bx, by).matrixTransform(svg.getScreenCTM()!);
    return { x: q.x, y: q.y };
  }, [x, y]);
  await page.mouse.click(p.x, p.y);
}
