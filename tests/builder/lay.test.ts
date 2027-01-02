import { ConeGeometry } from 'three';
import { describe, expect, test } from 'vitest';
import type { Pt } from '../../src/engine/types';
import { CLOTH, LEAN, POLE, PUCK, layersOf, makeRoom, restOn, type Lie, type Stander } from '../../src/ui/table/lay';

const at = { x: 20, y: 20 }, FLAG = 0.85;
/** How far a base hangs over (above zero) or sinks into the ground at the worst place. */
const sunk = (r: number, height: (p: Pt) => number) => {
  const l = restOn(at, r, height);
  let worst = -Infinity;
  for (let d = 0; d <= 1; d += 0.1) for (let a = 0; a < 6.28; a += 0.2) { const x = Math.cos(a) * d * r, y = Math.sin(a) * d * r; worst = Math.max(worst, height({ x: at.x + x, y: at.y + y }) - (l.h + l.ax * x + l.ay * y)); }
  return worst;
};
const disc = (x: number, h = PUCK) => (p: Pt) => (Math.hypot(p.x - at.x - x, p.y - at.y) <= FLAG ? h : 0);

describe('a base at rest', () => {
  test('lies flat on flat ground and in the middle of a marker', () => {
    expect(restOn(at, 0.5, () => 0)).toEqual({ h: 0, ax: 0, ay: 0 });
    expect(restOn(at, 0.5, disc(0))).toEqual({ h: PUCK, ax: 0, ay: 0 });
  });
  test('tilts away from a marker that it is only half on', () => {
    for (const r of [0.5, 0.63, 0.98]) {
      const l = restOn(at, r, disc(1.1));
      expect(l.h).toBeGreaterThan(0.03);
      expect(l.h).toBeLessThan(PUCK);
      expect(l.ax).toBeGreaterThan(0.03);
      expect(Math.abs(l.ay)).toBeLessThan(0.02);
      expect(Math.hypot(l.ax, l.ay)).toBeLessThanOrEqual(LEAN);
    }
  });
  test('never sinks into what is below it, and never leans too much', () => {
    for (let i = 0; i < 60; i++) {
      // Three boulders of different height somewhere below it, smooth on top.
      const rocks = [0, 1, 2].map(k => ({ x: at.x + Math.sin(i * 7.3 + k * 2.1) * 0.9, y: at.y + Math.cos(i * 3.7 + k * 4.3) * 0.9, h: 0.15 + ((i * 13 + k * 29) % 20) / 100 }));
      const height = (p: Pt) => Math.max(0, ...rocks.map(r => r.h * (1 - Math.hypot(p.x - r.x, p.y - r.y) ** 2 / 0.25)));
      for (const r of [0.5, 0.98]) {
        expect(sunk(r, height)).toBeLessThan(0.06);
        const l = restOn(at, r, height);
        expect(Math.hypot(l.ax, l.ay)).toBeLessThanOrEqual(LEAN + 1e-9);
        expect(l.h).toBeLessThanOrEqual(0.35);
      }
    }
  });
});

/** Where the pole stands and where the cloth ends, worked out apart from the code. */
const flag = (l: Lie, side: number) => {
  const turn = (x: number, y: number) => ({ x: at.x + l.dx + x * Math.cos(l.turn) + y * Math.sin(l.turn), y: at.y + l.dy - x * Math.sin(l.turn) + y * Math.cos(l.turn) });
  return { pole: turn(0, side * POLE), cloth: Array.from({ length: 12 }, (_, i) => turn(CLOTH.from + (CLOTH.to - CLOTH.from) * i / 11, side * POLE)) };
};
const free = (l: Lie, side: number, all: Stander[]) => {
  const f = flag(l, side);
  return all.every(m => Math.hypot(f.pole.x - m.x, f.pole.y - m.y) >= m.r && (m.tall < 1.7 || f.cloth.every(c => Math.hypot(c.x - m.x, c.y - m.y) >= m.r - 0.01)));
};
const anywhere = () => true;

describe('an objective makes room', () => {
  const big = (x: number, y: number, r = 0.5): Stander => ({ x: at.x + x, y: at.y + y, r, tall: 2.4, wide: r, layers: [r] });
  test('it stays as it is while nobody is in the way', () => {
    expect(makeRoom(at, -1, [], anywhere)).toEqual({ dx: 0, dy: 0, turn: 0 });
    expect(makeRoom(at, -1, [big(0, 2)], anywhere)).toEqual({ dx: 0, dy: 0, turn: 0 });
  });
  test('it turns its flag away first, and is not pushed for that', () => {
    for (const side of [1, -1]) {
      const m = [big(0.3, side * 0.9)], l = makeRoom(at, side, m, anywhere);
      expect([l.dx, l.dy]).toEqual([0, 0]);
      expect(l.turn).not.toBe(0);
      expect(free(l, side, m)).toBe(true);
    }
  });
  test('it turns away from arms that reach past a base, but is not pushed for them', () => {
    const m = [{ ...big(0.9, 0.2, 0.6), wide: 1.3 }], l = makeRoom(at, -1, m, anywhere), f = flag(l, -1), far = Math.hypot(f.pole.x - m[0].x, f.pole.y - m[0].y);
    expect(makeRoom(at, -1, [big(0.9, 0.2, 0.6)], anywhere).turn).not.toBe(l.turn);
    expect([l.dx, l.dy]).toEqual([0, 0]);
    expect(far).toBeGreaterThan(1.3);
  });
  test('a wide base on top of it pushes it aside, no further than it has to', () => {
    const m = [big(0, 0, 0.98)], l = makeRoom(at, -1, m, anywhere);
    expect(free(l, -1, m)).toBe(true);
    expect(Math.hypot(l.dx, l.dy)).toBeCloseTo(0.5, 1);
  });
  test('it finds room in a crowd, wherever that stands', () => {
    for (const r of [0.5, 0.63, 0.98]) for (let i = 0; i < 40; i++) {
      const x = Math.sin(i * 5.1) * 1.2, y = Math.cos(i * 2.3) * 1.2, s = 2 * r + 0.2;
      const m = [[0, 0], [1, 0], [0.5, 0.866], [-0.5, 0.866], [-1, 0], [-0.5, -0.866], [0.5, -0.866]].slice(0, r > 0.9 ? 3 : 7).map(([a, b]) => big(x + a * s, y + b * s, r));
      // Both players look from their own side.
      for (const side of [1, -1]) {
        const l = makeRoom(at, side, m.map(k => ({ ...k, tall: 1.5 })), anywhere);
        expect(free(l, side, m.map(k => ({ ...k, tall: 1.5 }))), `${r} ${i}`).toBe(true);
        expect(Math.hypot(l.dx, l.dy)).toBeLessThan(1);
      }
    }
  });
  test('it is only pushed to where it fits', () => {
    const m = [big(0, 0, 0.98)], l = makeRoom(at, -1, m, p => p.x < at.x - 0.3);
    expect(l.dx).toBeLessThan(-0.3);
    expect(free(l, -1, m)).toBe(true);
    // Walled in on all sides it has to stay.
    expect(makeRoom(at, -1, m, () => false)).toEqual({ dx: 0, dy: 0, turn: 0 });
  });
});

test('a shape is measured layer by layer, also where it has no corners', () => {
  // A fir: two inches high and one wide at the foot.
  const l = layersOf(new ConeGeometry(1, 2, 24), 1, 1, 1);
  expect(l).toHaveLength(9);
  expect(l[0]).toBeCloseTo(1, 1);
  expect(l[4]).toBeCloseTo(0.5, 1);
  expect(l[8]).toBeCloseTo(0, 1);
  // Lifted up by an inch, and twice as wide.
  const up = layersOf(new ConeGeometry(1, 2, 24), 2, 1, 2);
  expect(up.slice(0, 4)).toEqual([0, 0, 0, 0]);
  expect(up[4]).toBeCloseTo(2, 1);
});
