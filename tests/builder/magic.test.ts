import { expect, test } from 'vitest';
import { Sparks, tintOf, type Spot } from '../../src/ui/table/magic';
import { COMMON_SPELLS } from '../../src/engine/spells';
import { BUILTIN } from '../../src/data/teams';

const spot: Spot = { x: 10, y: 0, z: 12, r: 0.5, tall: 1.6 };
/** Lets some seconds pass, a sixtieth at a time. Returns the most sparks there were. */
function run(s: Sparks, seconds: number, spots: Spot[] = [], tint = '#ffffff') {
  let most = 0;
  for (let i = 0; i < seconds * 60; i++) { s.tick(1 / 60, spots, tint); most = Math.max(most, s.count); }
  return most;
}

test('a few sparks rise while a spell is being thought of, and far more burst out when it is cast', () => {
  const a = new Sparks(() => false), b = new Sparks(() => false);
  const thinking = run(a, 3, [spot]);
  expect(thinking).toBeGreaterThan(10);
  b.burst([spot], '#ffffff');
  expect(run(b, 0.1)).toBeGreaterThan(thinking * 1.2);
  expect([a.bursts, b.bursts]).toEqual([0, 1]);
  // Both die down by themselves, and then the table has nothing left to draw.
  for (const s of [a, b]) { run(s, 3); expect(s.count).toBe(0); expect(s.mesh.visible).toBe(false); expect(s.tick(1 / 60, [], '')).toBe(false); }
});

test('with less motion they shine in place, and go out at once', () => {
  const s = new Sparks(() => true), at = () => Array.from(s.mesh.geometry.getAttribute('at').array.slice(0, 36));
  expect(s.tick(1 / 60, [spot], '#ffffff')).toBe(true);
  const was = at();
  // Nothing changes, so nothing is drawn again.
  expect(s.tick(1 / 60, [spot], '#ffffff')).toBe(false);
  expect(at()).toEqual(was);
  expect(s.tick(1 / 60, [], '')).toBe(true);
  expect(s.count).toBe(0);
  s.burst([spot], '#ffffff');
  expect(run(s, 0.5)).toBeGreaterThan(9);
  run(s, 1);
  expect(s.count).toBe(0);
});

test('a whole unit casting at once stays within what can be drawn', () => {
  const s = new Sparks(() => false), unit = Array.from({ length: 5 }, (_, i) => ({ ...spot, x: 10 + i }));
  for (let i = 0; i < 5; i++) s.burst(unit, '#ffffff');
  expect(run(s, 1, unit)).toBeLessThanOrEqual(480);
});

test('every spell has a color', () => {
  for (const x of [...COMMON_SPELLS, ...BUILTIN.flatMap(t => t.spells ?? [])]) expect(tintOf(x), x.name).toMatch(/^#[0-9a-f]{6}$/);
});
