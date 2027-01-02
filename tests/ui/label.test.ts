import { expect, test } from 'vitest';
import { orbs, purse } from '../../src/ui/label';
import { spendTokens } from '../../src/engine/spells';
import { scene } from '../helpers';

const caster = { rules: 'Caster(2)' };
/** U0 casts. Of the other side, U1 and U2 are near enough to resist, U3 is not. */
const table = () => {
  const s = scene({ p: 0, at: { x: 4, y: 4 }, ...caster }, { p: 1, at: { x: 4, y: 18 }, ...caster }, { p: 1, at: { x: 4, y: 10 }, ...caster }, { p: 1, at: { x: 40, y: 40 }, ...caster });
  [3, 1, 2, 5].forEach((n, i) => { s.units[i].tokens = n; });
  return s;
};

test('says whose tokens can be spent, and whose are too far away', () => {
  const s = table(), name = (i: number) => s.units[i].def.name;
  expect(purse(s, s.units[0], 1)).toBe(`You can spend 3 tokens: ${name(2)} has 2, ${name(1)} has 1. The closest pays first. Too far away to help, over 18": ${name(3)} with 5.`);
  // And so it does.
  spendTokens(s, s.units[0], 1, 2);
  expect(s.units.map(u => u.tokens)).toEqual([3, 1, 0, 5]);
  expect(purse(s, s.units[0], 1)).toContain(`You can spend 1 token: ${name(1)} has 1. Too far`);
});

test('the price of the spell is taken off first', () => {
  const s = table(), u = s.units[0];
  expect(purse(s, u, 0, 1)).toBe(`You can spend 2 more: ${u.def.name} has 2.`);
});

test('only Casters get dots, one for each token', () => {
  const s = table(), u = s.units[0], dots = () => orbs(u).match(/<s>/g)?.length ?? 0;
  expect(dots()).toBe(3);
  u.tokens = 0;
  expect(orbs(u)).toContain('class="none"');
  // A state from another player can hold any number.
  u.tokens = 1e9;
  expect(dots()).toBe(6);
  u.tokens = 0; u.def.rules = [];
  expect(orbs(u)).toBe('');
});
