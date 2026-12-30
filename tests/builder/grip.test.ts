import { expect, test } from 'vitest';
import { DWELL, GAIN, Grip } from '../../src/ui/table/grip';

const TRAY = { left: 400, right: 900, top: 500, bottom: 780 }, PAGE = { w: 1280, h: 800 }, free = () => true;
/** Moves the pointer from here in one direction, at this speed in pixels a second, until the hand crosses the edge. Returns how far past it the hand had to go. */
function cross(from: [number, number], way: [number, number], speed: number) {
  const g = new Grip({ x: from[0], y: from[1], t: 0 });
  for (let t = 10; t < 20_000; t += 10) {
    const d = speed * t / 1000;
    g.move({ x: from[0] + way[0] * d, y: from[1] + way[1] * d, t }, TRAY, PAGE, free);
    if (g.board) return Math.abs(TRAY.top - g.at.y);
  }
  return Infinity;
}

test('in the tray the dice go further than the pointer', () => {
  const g = new Grip({ x: 600, y: 700, t: 0 });
  g.move({ x: 650, y: 690, t: 16 }, TRAY, PAGE, free);
  expect(g.at.x).toBeCloseTo(600 + 50 * GAIN);
  expect(g.at.y).toBeCloseTo(700 - 10 * GAIN);
  expect(g.seen(TRAY)).toEqual({ x: g.at.x, y: g.at.y });
});
test('a slow hand has to pull the dice out of the tray further than a fast one', () => {
  const slow = cross([650, 640], [0, -1], 60), quick = cross([650, 640], [0, -1], 1200);
  expect(slow).toBeGreaterThan(90);
  expect(slow).toBeLessThan(130);
  expect(quick).toBeLessThan(45);
});
test('until then the edge holds the dice back', () => {
  const g = new Grip({ x: 650, y: 520, t: 0 });
  for (let i = 1; i <= 30; i++) g.move({ x: 650, y: 520 - i, t: i * 40 }, TRAY, PAGE, free);
  expect(g.board).toBe(false);
  expect(g.at.y).toBeLessThan(470);
  expect(g.seen(TRAY).y).toBeGreaterThan(g.at.y + 10);
  expect(g.seen(TRAY).y).toBeLessThan(500);
});
/** Dice held over the battlefield, above the tray. */
const out = () => { const g = new Grip({ x: 650, y: 300, t: 0 }); g.board = true; return g; };
test('a swing across the tray leaves the dice out, in any direction, and they stay under the pointer', () => {
  for (const [x, y] of [[0, 1], [0.7, 0.7], [-0.7, 0.7]]) for (const speed of [300, 900, 2500]) {
    const g = out();
    for (let t = 10; t * speed / 1000 < 460; t += 10) {
      g.move({ x: 650 + x * speed * t / 1000, y: 300 + y * speed * t / 1000, t }, TRAY, PAGE, free);
      expect(g.rest(t + 5, TRAY)).toBe(false);
      expect(g.board).toBe(true);
      expect(g.seen(TRAY)).toEqual({ x: g.at.x, y: g.at.y });
    }
  }
});
test('winding up over the tray and flicking back out never lets it take the dice', () => {
  const g = out();
  // To and fro over the edge, twice a second.
  for (let t = 10; t < 4000; t += 10) { g.move({ x: 650, y: 560 + Math.sin(t / 1000 * Math.PI * 4) * 150, t }, TRAY, PAGE, free); expect(g.board).toBe(true); }
});
test('a hand that comes to rest over the tray puts them back in, even without another move', () => {
  const g = out();
  for (let t = 10; t <= 300; t += 10) g.move({ x: 650, y: 300 + t, t }, TRAY, PAGE, free);
  // A hand is never quite still.
  for (let t = 310; t <= 400; t += 10) g.move({ x: 650 + (t % 20) / 5, y: 600, t }, TRAY, PAGE, free);
  expect(g.board).toBe(true);
  expect(g.rest(400 + DWELL, TRAY)).toBe(true);
  expect(g.board).toBe(false);
});
test('resting anywhere else changes nothing', () => {
  const g = out();
  for (let t = 10; t <= 5000; t += 10) g.move({ x: 650, y: 400, t }, TRAY, PAGE, free);
  expect(g.rest(9000, TRAY)).toBe(false);
  // Pulled out slowly, the pointer itself may still be in the tray while the dice are already past its edge.
  const slow = new Grip({ x: 650, y: 640, t: 0 });
  let t = 0;
  while (!slow.board && t < 9000) { t += 10; slow.move({ x: 650, y: 640 - t * 0.06, t }, TRAY, PAGE, free); }
  expect(slow.last.y).toBeGreaterThan(TRAY.top - 1);
  expect(slow.rest(t + 5000, TRAY)).toBe(false);
});
test('dice can\'t come out where there is no battlefield', () => {
  const g = new Grip({ x: 650, y: 640, t: 0 });
  for (let i = 1; i <= 20; i++) g.move({ x: 650, y: 640 - i * 20, t: i * 10 }, TRAY, PAGE, () => false);
  expect(g.board).toBe(false);
});
test('over the battlefield the dice end up under the pointer', () => {
  const g = new Grip({ x: 300, y: 300, t: 0 });
  g.board = true;
  g.trail[0].x = 100;
  for (let i = 1; i <= 60; i++) g.move({ x: 300 + (i % 2) * 20, y: 300, t: i * 16 }, TRAY, PAGE, free);
  expect(Math.abs(g.at.x - 300)).toBeLessThan(3);
});
test('the hand never gets lost outside of the window', () => {
  const g = new Grip({ x: 650, y: 700, t: 0 });
  for (let i = 1; i <= 50; i++) g.move({ x: 650, y: 700 + i * 20, t: i * 16 }, TRAY, PAGE, free);
  expect(g.at.y).toBeLessThanOrEqual(PAGE.h + 120);
});
