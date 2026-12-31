import { expect, test } from 'vitest';
import { fits, place, whole, type Box, type Round } from '../../src/ui/table/peep';

const PAGE: Box = { left: 0, top: 0, right: 1280, bottom: 800 }, DOCK: Box = { left: 370, top: 480, right: 910, bottom: 790 }, PANEL: Box = { left: 930, top: 70, right: 1270, bottom: 790 };

test.each([[-400, 300], [2000, 300], [640, -500], [640, 1500], [-9000, -9000]])('a window for something at %i, %i is at the edge, on its side', (x, y) => {
  const w = place({ x, y }, 160, PAGE, [], [])!, edge = Math.min(w.x, w.y, 1280 - w.x, 800 - w.y);
  expect(edge).toBeCloseTo(160 / 2 + 18, 5);
  if (Math.abs(x - 640) > 1) expect(Math.sign(w.x - 640)).toBe(Math.sign(x - 640));
});

test.each([[1280, 800, 12], [1280, 800, 30], [390, 844, 10]])('on a page of %i by %i, windows for %i dice cover neither each other nor the choices', (right, bottom, n) => {
  const page = { left: 0, top: 0, right, bottom }, blocks = right > 1000 ? [DOCK, PANEL] : [{ left: 6, top: 560, right: 384, bottom: 838 }], taken: Round[] = [];
  for (let i = 0; i < n; i++) {
    // All of them close together, which is the hardest.
    const to = { x: -200 - (i % 3) * 20, y: 300 + i }, w = [100, 76, 56].map(s => place(to, s, page, blocks, taken)).find(Boolean)!;
    expect(w).toBeTruthy();
    expect(fits(w, page, blocks, taken)).toBe(true);
    for (const o of taken) expect(Math.hypot(o.x - w.x, o.y - w.y)).toBeGreaterThan((o.size + w.size) / 2);
    taken.push(w);
  }
});

test('without room there is no window', () => {
  expect(place({ x: -50, y: 0 }, 160, { left: 0, top: 0, right: 150, bottom: 700 }, [], [])).toBeNull();
  expect(place({ x: -50, y: 0 }, 100, PAGE, [PAGE], [])).toBeNull();
});

test('a die is only seen when all of it is, however large it is drawn', () => {
  expect(whole({ x: 640, y: 300 }, 100, PAGE, [DOCK, PANEL])).toBe(true);
  // Its middle is well inside, but its top is cut off, or nearly.
  expect(whole({ x: 640, y: 40 }, 100, PAGE, [])).toBe(false);
  expect(whole({ x: 640, y: 95 }, 100, PAGE, [])).toBe(false);
  expect(whole({ x: 640, y: 110 }, 100, PAGE, [])).toBe(true);
  // A small one may lie closer to the edge.
  expect(whole({ x: 640, y: 40 }, 20, PAGE, [])).toBe(true);
  // Partly behind the choices.
  expect(whole({ x: 640, y: 440 }, 100, PAGE, [DOCK])).toBe(false);
  expect(whole({ x: 640, y: 440 }, 100, PAGE, [])).toBe(true);
  expect(whole({ x: -5000, y: 300 }, 100, PAGE, [])).toBe(false);
});
