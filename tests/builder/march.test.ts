import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { legs, steps } from '../../src/ui/table/march';

const deck = (h: number) => (x: number) => (x > 4 && x < 8 ? h : 0);
const v = (x: number, y: number) => new Vector3(x, y, 0);

test('a walk goes straight up a wall and straight down again, and only that counts as climbing', () => {
  for (const [h, climbs] of [[4, 2], [2, 1]]) {
    const path = steps([v(0, 0), v(12, 0)], deck(h)), all = legs(path, 0.1);
    expect(path[0].x).toBe(0);
    expect(path.at(-1)!.x).toBe(12);
    // Never sloping through the building.
    path.slice(1).forEach((b, i) => expect(Math.abs(b.y - path[i].y) < 0.01 || Math.abs(b.x - path[i].x) < 0.01).toBe(true));
    expect(Math.max(...path.map(p => p.y))).toBe(h);
    // A drop of 2" is only a hop.
    expect(all.filter(l => l.climb)).toHaveLength(climbs);
    expect(all.reduce((s, l) => s + l.time, 0)).toBeGreaterThan(1.2 + h * 0.28 - 0.01);
  }
});
test('flat ground and rubble take no climbing', () => {
  const path = steps([v(0, 0), v(5, 0.3), v(12, 0)], x => (x > 4 && x < 8 ? 0.3 : 0));
  expect(path).toHaveLength(3);
  expect(legs(path, 0.1).some(l => l.climb)).toBe(false);
});
