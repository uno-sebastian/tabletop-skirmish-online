import { expect, test } from 'vitest';
import { newGame } from '../../src/engine/game';
import { nameTwins, plainName } from '../../src/engine/twins';
import { BUILTIN } from '../../src/data/teams';

const names = (s: ReturnType<typeof newGame>, p: number) => s.units.filter(u => u.owner === p).map(u => u.def.name);

test('units with the same name get Greek letters, others keep theirs', () => {
  const mire = BUILTIN.find(t => t.id === 'mire')!, before = mire.units.map(u => u.name), s = newGame([mire, mire], ['A', 'B'], 1);
  for (const p of [0, 1]) {
    expect(names(s, p).filter(n => n.startsWith('Skitterlings'))).toEqual(['Skitterlings α', 'Skitterlings β']);
    expect(names(s, p)).toContain('Bog Lurker');
    expect(new Set(names(s, p)).size).toBe(mire.units.length);
  }
  // The team itself is not touched, and a rematch starts from its own names.
  expect(mire.units.map(u => u.name)).toEqual(before);
  expect(s.units.filter(u => u.owner === 0).map(u => plainName(u, s.units))).toEqual(before);
  const again = structuredClone(s);
  nameTwins(again.units);
  expect(again).toEqual(s);
});
test('more twins than letters still differ, and a letter the player typed stays', () => {
  const d = BUILTIN[0].units[0], many = Array.from({ length: 30 }, () => ({ owner: 0 as const, def: { ...d, name: 'Scout' } }));
  nameTwins(many);
  expect(new Set(many.map(u => u.def.name)).size).toBe(30);
  expect(many.every(u => plainName(u, many) === 'Scout')).toBe(true);
  const own = [{ owner: 0 as const, def: { ...d, name: 'Team Ω β' } }];
  nameTwins(own);
  expect(plainName(own[0], own)).toBe('Team Ω β');
});
